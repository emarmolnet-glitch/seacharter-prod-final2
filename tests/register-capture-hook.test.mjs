import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import path from 'node:path';
import esbuild from 'esbuild';

const require = createRequire(import.meta.url);
const { PGlite } = require('@electric-sql/pglite');

const moduleCache = new Map();

function loadTs(relPath) {
  let fullPath = path.resolve(relPath);
  if (path.extname(fullPath) === '') {
    fullPath += '.ts';
  } else if (fullPath.endsWith('.js')) {
    fullPath = fullPath.replace(/\.js$/, '.ts');
  }
  if (moduleCache.has(fullPath)) {
    return moduleCache.get(fullPath);
  }
  const code = readFileSync(fullPath, 'utf8');
  const compiled = esbuild.transformSync(code, { loader: 'ts', format: 'cjs' }).code;
  const mod = { exports: {} };
  moduleCache.set(fullPath, mod.exports);
  const customRequire = (p) => {
    if (p.startsWith('.')) {
      const resolved = path.resolve(path.dirname(fullPath), p);
      return loadTs(resolved);
    }
    return require(p);
  };
  const fn = new Function('module', 'exports', 'require', compiled);
  fn(mod, mod.exports, customRequire);
  moduleCache.set(fullPath, mod.exports);
  return mod.exports;
}

// Cargar módulos requeridos
const dbModule = loadTs('./db/index.ts');
const { setTestPool } = dbModule;

const ownerAuthModule = loadTs('./netlify/functions/owner-auth.ts');
const ownerAuthHandler = ownerAuthModule.default;

const {
  parseRegisterInviteParams,
  sanitizeRole,
  sanitizeEmail,
  sanitizeRef,
  ALLOWED_ROLES,
  DEFAULT_ROLE
} = await import('../src/utils/registerInviteParams.mjs');

async function setupTestDb() {
  const pglite = new PGlite();

  await pglite.exec(`
    CREATE TABLE IF NOT EXISTS organizations (
      id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
      name text NOT NULL,
      org_type text NOT NULL,
      subscription_status text NOT NULL DEFAULT 'TRIAL',
      trial_ends_at timestamptz,
      vetting_status text NOT NULL DEFAULT 'PENDING',
      tax_id_vat text,
      fiscal_address text,
      contact_email text,
      country_code char(2),
      databridge_company_id integer,
      kyc_level smallint DEFAULT 0 NOT NULL,
      kyc_status text DEFAULT 'UNVERIFIED' NOT NULL,
      kyc_valid_until date
    );

    CREATE TABLE IF NOT EXISTS users (
      id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
      organization_id uuid NOT NULL,
      email text NOT NULL UNIQUE,
      password_hash text NOT NULL,
      full_name text,
      role text NOT NULL,
      is_active boolean DEFAULT true NOT NULL,
      created_at timestamptz DEFAULT now() NOT NULL
    );

    CREATE TABLE IF NOT EXISTS broker_fixtures (
      id serial PRIMARY KEY,
      broker_user_id text NOT NULL,
      cargo_route_id text,
      company_id bigint,
      counterparty_name text NOT NULL DEFAULT 'Counterparty',
      counterparty_email text,
      client_email text,
      client_name text,
      client_is_registered boolean DEFAULT false,
      recap_owner_email text,
      final_recap_email text,
      load_port text NOT NULL DEFAULT 'Santander',
      discharge_port text NOT NULL DEFAULT 'Rotterdam',
      rate_basis text NOT NULL DEFAULT 'PER_MT',
      status text NOT NULL DEFAULT 'INDICATION',
      created_at timestamptz NOT NULL DEFAULT now(),
      updated_at timestamptz NOT NULL DEFAULT now()
    );

    CREATE TABLE IF NOT EXISTS guest_invites (
      id serial PRIMARY KEY,
      token_hash text NOT NULL,
      invite_type text NOT NULL,
      expediente_id text,
      company_id integer,
      company_name text,
      invited_role text,
      invited_email text NOT NULL,
      protect_agency_nomination boolean NOT NULL DEFAULT false,
      max_uses integer NOT NULL DEFAULT 1,
      use_count integer NOT NULL DEFAULT 0,
      status text NOT NULL DEFAULT 'SENT',
      expires_at timestamptz NOT NULL DEFAULT (now() + interval '7 days'),
      opened_at timestamptz,
      submitted_at timestamptz,
      created_by text,
      created_at timestamptz NOT NULL DEFAULT now()
    );
  `);

  const mockPool = {
    query: async (sql, params) => {
      try {
        const res = await pglite.query(sql, params);
        return {
          rows: res.rows || [],
          rowCount: res.rowCount ?? (res.rows ? res.rows.length : 0),
        };
      } catch (err) {
        console.error('[MockPool] SQL error:', err, 'SQL was:', sql);
        throw err;
      }
    },
    end: async () => {},
    on: () => {},
  };

  setTestPool(mockPool);
  return { pglite, pool: mockPool };
}

// ----------------------------------------------------------------------------
// TEST 1: Parsing y sanitización de registerInviteParams.mjs
// ----------------------------------------------------------------------------
test('1. registerInviteParams.mjs: valida whitelist de roles, neutraliza XSS y maneja fallbacks', () => {
  // 1.1 Acepta roles en whitelist (case-insensitive)
  assert.equal(sanitizeRole('CHARTERER'), 'CHARTERER');
  assert.equal(sanitizeRole('owner'), 'OWNER');
  assert.equal(sanitizeRole(' Broker '), 'BROKER');

  // 1.2 Fallback seguro ante roles desconocidos o vacíos
  assert.equal(sanitizeRole('SUPER_ADMIN'), DEFAULT_ROLE);
  assert.equal(sanitizeRole('HACKER_ROLE'), DEFAULT_ROLE);
  assert.equal(sanitizeRole(''), DEFAULT_ROLE);
  assert.equal(sanitizeRole(null), DEFAULT_ROLE);

  // 1.3 Parsing completo de query string estándar
  const parsedValid = parseRegisterInviteParams('?register=1&role=OWNER&email=armador%40naviera.com&ref=CR-2026-001');
  assert.equal(parsedValid.isRegister, true);
  assert.equal(parsedValid.role, 'OWNER');
  assert.equal(parsedValid.email, 'armador@naviera.com');
  assert.equal(parsedValid.ref, 'CR-2026-001');
  assert.equal(parsedValid.hasRef, true);

  // 1.4 Acepta register=true (booleano)
  const parsedBool = parseRegisterInviteParams('?register=true&role=BROKER&email=broker%40maritimo.es');
  assert.equal(parsedBool.isRegister, true);
  assert.equal(parsedBool.role, 'BROKER');
  assert.equal(parsedBool.email, 'broker@maritimo.es');
  assert.equal(parsedBool.hasRef, false);

  // 1.5 register=0 o ausente devuelve isRegister=false
  assert.equal(parseRegisterInviteParams('?register=0').isRegister, false);
  assert.equal(parseRegisterInviteParams('?other=param').isRegister, false);
  assert.equal(parseRegisterInviteParams('').isRegister, false);

  // 1.6 Neutralización de payloads XSS en email
  const xssEmail = '<script>alert("pwned")</script>cargador@empresa.com';
  assert.equal(sanitizeEmail(xssEmail), '');
  assert.equal(sanitizeEmail('bad"email@test.com'), '');
  assert.equal(sanitizeEmail('bad\'email@test.com'), '');

  // 1.7 Sanitización estricta de ref: solo alfanuméricos, guiones, barras y espacios (máx 64 chars)
  const xssRef = 'CR/2026-99<script>alert(1)</script>';
  assert.equal(sanitizeRef(xssRef), 'CR/2026-99scriptalert1/script');
  assert.doesNotMatch(sanitizeRef(xssRef), /[<>]/);

  const safeComplexRef = 'RDM/2026-0101 A';
  assert.equal(sanitizeRef(safeComplexRef), 'RDM/2026-0101 A');

  // Límite de longitud máxima 64
  const longRef = 'A'.repeat(100);
  assert.equal(sanitizeRef(longRef).length, 64);
});

// ----------------------------------------------------------------------------
// TEST 2: Integración PGlite: vinculación automática Zero-Leak al registrar
// ----------------------------------------------------------------------------
test('2. Integración PGlite: al registrar a cargador@empresa.com, actualiza client_is_registered=true SOLO en sus fixtures (Zero-Leak)', async () => {
  const { pglite } = await setupTestDb();

  // Insertar fixtures de prueba:
  // Fixture A: client_email = cargador@empresa.com (debe actualizarse)
  // Fixture B: final_recap_email = cargador@empresa.com (debe actualizarse)
  // Fixture C: client_email = otro_cliente@tercero.com (NUNCA debe modificarse - Zero Leak estricto)
  await pglite.exec(`
    INSERT INTO broker_fixtures (broker_user_id, cargo_route_id, client_email, client_is_registered)
    VALUES ('usr-broker-1', 'CR-2026-101', 'cargador@empresa.com', false);

    INSERT INTO broker_fixtures (broker_user_id, cargo_route_id, final_recap_email, client_is_registered)
    VALUES ('usr-broker-1', 'CR-2026-102', 'cargador@empresa.com', false);

    INSERT INTO broker_fixtures (broker_user_id, cargo_route_id, client_email, client_is_registered)
    VALUES ('usr-broker-1', 'CR-OTHER-999', 'otro_cliente@tercero.com', false);

    INSERT INTO guest_invites (token_hash, invite_type, expediente_id, invited_email, status)
    VALUES ('dummyhash123', 'DEAL_ROOM', 'CR-2026-101', 'cargador@empresa.com', 'SENT');
  `);

  // Ejecutar petición de registro
  const req = new Request('http://localhost/api/v1/owner/auth/register', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({
      action: 'register',
      email: 'cargador@empresa.com',
      password: 'password123',
      full_name: 'Director de Fletamentos',
      role: 'CHARTERER',
      ref: 'CR-2026-101'
    })
  });

  const res = await ownerAuthHandler(req, {});
  const body = await res.json();

  assert.equal(res.status, 200);
  assert.equal(body.success, true);
  assert.equal(body.user.email, 'cargador@empresa.com');
  assert.equal(body.user.role, 'CHARTERER');
  assert.ok(body.session.userId, 'Debe devolver userId en la sesión');
  assert.equal(body.claimed_ref, 'CR-2026-101', 'Debe reclamar el ref si coincide con sus expedientes');
  assert.ok(Number(body.linked_expedientes_count) >= 2, 'Debe contabilizar al menos los 2 fixtures e invite');

  // Verificar estado en base de datos: Zero-Leak estricto
  const fixturesRes = await pglite.query(`SELECT cargo_route_id, client_email, final_recap_email, client_is_registered FROM broker_fixtures ORDER BY id ASC;`);
  const rows = fixturesRes.rows;

  // Fixture A: cargador
  assert.equal(rows[0].cargo_route_id, 'CR-2026-101');
  assert.equal(rows[0].client_is_registered, true, 'Fixture 1 de cargador@empresa.com debe tener client_is_registered = true');

  // Fixture B: cargador por final_recap_email
  assert.equal(rows[1].cargo_route_id, 'CR-2026-102');
  assert.equal(rows[1].client_is_registered, true, 'Fixture 2 de cargador@empresa.com debe tener client_is_registered = true');

  // Fixture C: tercero (ZERO LEAK)
  assert.equal(rows[2].cargo_route_id, 'CR-OTHER-999');
  assert.equal(rows[2].client_is_registered, false, 'Fixture de otro_cliente@tercero.com NUNCA debe marcarse como registrado');
});

// ----------------------------------------------------------------------------
// TEST 3: Registro normal sin ref y login existente funcionan sin regresión
// ----------------------------------------------------------------------------
test('3. Registro normal sin ref y login habitual funcionan idénticos sin regresión', async () => {
  const { pglite } = await setupTestDb();

  // 3.1 Registro limpio de armador sin parámetro ref
  const registerReq = new Request('http://localhost/api/v1/owner/auth/register', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({
      action: 'register',
      email: 'capitan@naviera-cantabria.es',
      password: 'mypassword',
      full_name: 'Cap. Juan Martínez',
      role: 'OWNER'
    })
  });

  const regRes = await ownerAuthHandler(registerReq, {});
  const regBody = await regRes.json();

  assert.equal(regRes.status, 200);
  assert.equal(regBody.success, true);
  assert.equal(regBody.user.email, 'capitan@naviera-cantabria.es');
  assert.equal(regBody.user.role, 'OWNER');
  assert.equal(regBody.organization.subscriptionStatus, 'TRIAL', 'Alta nueva debe asignar TRIAL, nunca ACTIVE gratis');
  assert.equal(regBody.organization.vettingStatus, 'PENDING', 'Alta nueva debe asignar vetting PENDING');
  assert.ok(regBody.organization.trialEndsAt, 'Alta nueva debe asignar fecha de fin de trial');
  assert.equal(regBody.claimed_ref, null);
  assert.equal(regBody.linked_expedientes_count, 0);

  // 3.2 Login normal para el usuario recién creado
  const loginReq = new Request('http://localhost/api/v1/owner/auth/login', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({
      email: 'capitan@naviera-cantabria.es',
      role: 'OWNER'
    })
  });

  const loginRes = await ownerAuthHandler(loginReq, {});
  const loginBody = await loginRes.json();

  assert.equal(loginRes.status, 200);
  assert.equal(loginBody.success, true);
  assert.equal(loginBody.session.email, 'capitan@naviera-cantabria.es');
  assert.equal(loginBody.session.role, 'OWNER');
});

// ----------------------------------------------------------------------------
// TEST 4: zipFunction confirma routes: [] en funciones modificadas
// ----------------------------------------------------------------------------
test('4. Empaquetado zipFunction sobre netlify/functions/owner-auth.ts devuelve routes: []', async () => {
  const { zipFunction } = await import('/opt/buildhome/node-deps/node_modules/@netlify/zip-it-and-ship-it/dist/main.js');

  const zipResult = await zipFunction('netlify/functions/owner-auth.ts', '/tmp/fn-test-owner-auth');
  assert.ok(Array.isArray(zipResult.routes), 'routes debe ser un array');
  assert.equal(zipResult.routes.length, 0, 'owner-auth.ts no debe exportar export const config con routes');
});

// ----------------------------------------------------------------------------
// TEST 5: Hook frontend: apertura modal con precarga segura y franja textContent
// ----------------------------------------------------------------------------
test('5. registerCaptureHook.js: abre modal si no está autenticado, escapa ref con textContent y redirige si ya está autenticado', async () => {
  // Mock DOM environment
  const mockElements = new Map();
  const mockBodyChildren = [];

  const createMockEl = (tag, id = '') => {
    const el = {
      tagName: tag.toUpperCase(),
      id,
      className: '',
      classList: {
        _classes: new Set(),
        add(c) { this._classes.add(c); },
        remove(c) { this._classes.delete(c); },
        contains(c) { return this._classes.has(c); },
      },
      attributes: new Map(),
      setAttribute(k, v) { this.attributes.set(k, String(v)); },
      getAttribute(k) { return this.attributes.get(k); },
      value: '',
      textContent: '',
      children: [],
      appendChild(child) { this.children.push(child); return child; },
      querySelector(selector) {
        if (selector.startsWith('#')) {
          const targetId = selector.slice(1);
          return mockElements.get(targetId) || null;
        }
        return null;
      }
    };
    if (id) mockElements.set(id, el);
    return el;
  };

  const originalWindow = globalThis.window;
  const originalDocument = globalThis.document;
  const originalSessionStorage = globalThis.sessionStorage;
  const originalLocalStorage = globalThis.localStorage;

  const mockStorage = new Map();
  const storageMock = {
    getItem: (k) => mockStorage.get(k) || null,
    setItem: (k, v) => mockStorage.set(k, String(v)),
    removeItem: (k) => mockStorage.delete(k),
    clear: () => mockStorage.clear()
  };

  let replacedUrl = '';
  const mockWindow = {
    location: {
      search: '?register=1&role=OWNER&email=armador%40flota.com&ref=CR-REF-777',
      href: 'http://localhost/?register=1&role=OWNER&email=armador%40flota.com&ref=CR-REF-777',
      pathname: '/',
    },
    history: {
      replaceState: (_state, _title, url) => { replacedUrl = url; }
    },
    sessionStorage: storageMock,
    localStorage: storageMock,
    document: null
  };

  const mockDoc = {
    getElementById: (id) => mockElements.get(id) || null,
    createElement: (tag) => {
      const el = createMockEl(tag);
      return el;
    },
    body: {
      appendChild: (child) => {
        mockBodyChildren.push(child);
        // Map any elements with IDs inside modal
        [
          'register-close-btn',
          'register-ref-banner-container',
          'register-ref-banner',
          'register-ref-banner-text',
          'seacharter-register-form',
          'register-error-msg',
          'register-input-email',
          'register-input-password',
          'register-input-fullname',
          'register-select-role',
          'register-input-ref',
          'register-submit-btn',
          'register-submit-label',
          'register-submit-spinner',
          'register-header-icon',
          'seacharter-register-modal-title'
        ].forEach((id) => {
          if (!mockElements.has(id)) {
            createMockEl('div', id);
          }
        });
        return child;
      }
    }
  };
  mockWindow.document = mockDoc;

  globalThis.window = mockWindow;
  globalThis.document = mockDoc;
  globalThis.sessionStorage = storageMock;
  globalThis.localStorage = storageMock;
  globalThis.sessionStorage = storageMock;
  globalThis.localStorage = storageMock;

  try {
    const hookModule = await import('../src/utils/registerCaptureHook.mjs');
    const { openRegisterModal, isUserAuthenticated, initRegisterCaptureHook, navigateToRolePortal } = hookModule;

    // 5.1 No autenticado: isUserAuthenticated() debe ser false
    assert.equal(isUserAuthenticated(), false);

    // 5.2 Al abrir modal de registro con ref:
    openRegisterModal({
      role: 'OWNER',
      email: 'armador@flota.com',
      ref: 'CR-REF-777'
    });

    const emailEl = mockDoc.getElementById('register-input-email');
    assert.equal(emailEl.value, 'armador@flota.com');

    const roleEl = mockDoc.getElementById('register-select-role');
    assert.equal(roleEl.value, 'OWNER');

    const refEl = mockDoc.getElementById('register-input-ref');
    assert.equal(refEl.value, 'CR-REF-777');

    const bannerTextEl = mockDoc.getElementById('register-ref-banner-text');
    assert.equal(
      bannerTextEl.textContent,
      'Activando acceso para el expediente CR-REF-777 · Al crear tu cuenta vincularemos automáticamente tu historial asociado a este correo.'
    );

    // 5.3 Payload con XSS en ref: se sanitiza y se asigna como texto plano (sin etiquetas HTML)
    openRegisterModal({
      role: 'CHARTERER',
      email: 'safe@test.com',
      ref: '<script>alert("xss")</script>REF-01'
    });

    assert.equal(
      bannerTextEl.textContent,
      'Activando acceso para el expediente scriptalertxss/scriptREF-01 · Al crear tu cuenta vincularemos automáticamente tu historial asociado a este correo.'
    );
    assert.doesNotMatch(bannerTextEl.textContent, /[<>]/);

    // 5.4 Si el usuario ya está autenticado:
    storageMock.setItem('seacharter_authenticated', 'true');
    storageMock.setItem('seacharter_user_id', 'usr-active-123');
    assert.equal(isUserAuthenticated(), true);

    let switchedPortal = '';
    mockWindow.switchTab = (tab) => { switchedPortal = tab; };
    mockWindow.setAccountRoleLock = (role) => {};
    mockWindow.setGlobalViewMode = (mode) => {};

    initRegisterCaptureHook();

    // Redirige al portal correspondiente sin reabrir el modal
    assert.equal(switchedPortal, 'OWNER');
    assert.equal(replacedUrl, '/');
  } finally {
    globalThis.window = originalWindow;
    globalThis.document = originalDocument;
    globalThis.sessionStorage = originalSessionStorage;
    globalThis.localStorage = originalLocalStorage;
  }
});

// ----------------------------------------------------------------------------
// TEST 6: Bloqueo de secuestro de cuentas existentes (409 Conflict sin session/cookie)
// ----------------------------------------------------------------------------
test('6. Bloqueo de secuestro: registrar un email existente en users responde 409 Conflict sin emitir session ni Set-Cookie', async () => {
  const { pglite } = await setupTestDb();

  // 6.1 Crear usuario previo existente
  await pglite.exec(`
    INSERT INTO organizations (id, name, org_type, subscription_status)
    VALUES ('11111111-2222-3333-4444-555555555555', 'Armadores Asociados SL', 'OWNER', 'ACTIVE');

    INSERT INTO users (id, organization_id, email, password_hash, full_name, role, is_active)
    VALUES ('22222222-3333-4444-5555-666666666666', '11111111-2222-3333-4444-555555555555', 'victima@armadores.com', 'scrypt:salt:key', 'Usuario Legítimo', 'OWNER', true);
  `);

  // 6.2 Intento de registro con el mismo correo electrónico (ataque de secuestro)
  const hijackReq = new Request('http://localhost/api/v1/owner/auth/register', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({
      action: 'register',
      email: 'victima@armadores.com',
      password: 'newpassword123',
      full_name: 'Atacante',
      role: 'CHARTERER'
    })
  });

  const hijackRes = await ownerAuthHandler(hijackReq, {});
  const hijackBody = await hijackRes.json();

  assert.equal(hijackRes.status, 409, 'Debe devolver HTTP 409 Conflict');
  assert.equal(hijackBody.success, false);
  assert.match(hijackBody.error, /Ya existe una cuenta registrada con este correo electrónico/i);
  assert.equal(hijackBody.session, undefined, 'NO debe emitir objeto session');
  assert.equal(hijackBody.user, undefined, 'NO debe emitir objeto user');
  assert.equal(hijackRes.headers.get('set-cookie'), null, 'NO debe emitir cabecera Set-Cookie');
});

// ----------------------------------------------------------------------------
// TEST 7: Validación de contraseña y hash criptográfico con scrypt
// ----------------------------------------------------------------------------
test('7. Contraseña: exige mínimo 6 caracteres (400) y almacena scrypt:salt:derivedKey en BD (sin texto plano)', async () => {
  const { pglite } = await setupTestDb();

  // 7.1 Contraseña ausente o menor a 6 caracteres devuelve 400
  const shortPassReq = new Request('http://localhost/api/v1/owner/auth/register', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({
      action: 'register',
      email: 'usuario.nuevo@test.com',
      password: '123', // < 6 chars
      role: 'CHARTERER'
    })
  });

  const shortRes = await ownerAuthHandler(shortPassReq, {});
  const shortBody = await shortRes.json();
  assert.equal(shortRes.status, 400, 'Debe rechazar contraseñas menores a 6 caracteres con 400');
  assert.equal(shortBody.success, false);
  assert.match(shortBody.error, /al menos 6 caracteres/i);

  // 7.2 Contraseña válida: se guarda con formato scrypt:salt:derivedKey y sin texto plano
  const plainPassword = 'SuperSecretPassword2026!';
  const validPassReq = new Request('http://localhost/api/v1/owner/auth/register', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({
      action: 'register',
      email: 'seguro@test.com',
      password: plainPassword,
      role: 'CHARTERER'
    })
  });

  const validRes = await ownerAuthHandler(validPassReq, {});
  const validBody = await validRes.json();
  assert.equal(validRes.status, 200);
  assert.equal(validBody.success, true);

  // Verificar hash en la base de datos
  const userRowRes = await pglite.query('SELECT password_hash FROM users WHERE email = $1 LIMIT 1;', ['seguro@test.com']);
  const storedHash = userRowRes.rows[0].password_hash;

  assert.ok(storedHash.startsWith('scrypt:'), 'Debe comenzar con el prefijo scrypt:');
  const parts = storedHash.slice(7).split(':');
  assert.equal(parts.length, 2, 'Debe contener salt y derivedKey');
  assert.equal(parts[0].length, 32, 'Salt debe ser de 16 bytes hex (32 caracteres)');
  assert.equal(parts[1].length, 128, 'derivedKey debe ser de 64 bytes hex (128 caracteres)');
  assert.ok(!storedHash.includes(plainPassword), 'El hash NUNCA debe contener la contraseña en texto plano');
});

// ----------------------------------------------------------------------------
// TEST 8: Hook frontend: manejo de error 409 e hidratación de sesión
// ----------------------------------------------------------------------------
test('8. registerCaptureHook.mjs: ante 409 muestra mensaje de cuenta existente y ante 200 hidrata window.currentUser', async () => {
  const mockElements = new Map();
  const createMockEl = (tag, id = '') => {
    const el = {
      tagName: tag.toUpperCase(),
      id,
      className: '',
      classList: {
        _classes: new Set(),
        add(c) { this._classes.add(c); },
        remove(c) { this._classes.delete(c); },
        contains(c) { return this._classes.has(c); },
      },
      attributes: new Map(),
      value: '',
      textContent: '',
      disabled: false,
    };
    if (id) mockElements.set(id, el);
    return el;
  };

  [
    'register-input-email',
    'register-input-password',
    'register-input-fullname',
    'register-select-role',
    'register-input-ref',
    'register-error-msg',
    'register-submit-btn',
    'register-submit-label',
    'register-submit-spinner',
    'seacharter-register-modal'
  ].forEach(id => createMockEl('div', id));

  const originalWindow = globalThis.window;
  const originalDocument = globalThis.document;
  const originalFetch = globalThis.fetch;

  let authEventDetail = null;
  let sessionRefreshed = false;

  const storageMap = new Map();
  const storageMock = {
    getItem: (k) => storageMap.get(k) || null,
    setItem: (k, v) => storageMap.set(k, String(v)),
    removeItem: (k) => storageMap.delete(k),
  };

  const mockWindow = {
    location: { href: 'http://localhost/', pathname: '/' },
    history: { replaceState: () => {} },
    sessionStorage: storageMock,
    localStorage: storageMock,
    currentUser: null,
    refreshUserSession: () => { sessionRefreshed = true; },
    dispatchEvent: (ev) => {
      if (ev.type === 'seacharter:auth-changed') {
        authEventDetail = ev.detail;
      }
    }
  };

  const mockDoc = {
    getElementById: (id) => mockElements.get(id) || null
  };

  globalThis.window = mockWindow;
  globalThis.document = mockDoc;
  globalThis.sessionStorage = storageMock;
  globalThis.localStorage = storageMock;

  try {
    const { handleRegisterFormSubmit } = await import('../src/utils/registerCaptureHook.mjs');

    // 8.1 Simular respuesta 409
    mockElements.get('register-input-email').value = 'existente@empresa.com';
    mockElements.get('register-input-password').value = 'secreto123';
    mockElements.get('register-select-role').value = 'CHARTERER';

    globalThis.fetch = async () => ({
      status: 409,
      ok: false,
      json: async () => ({
        success: false,
        error: 'Ya existe una cuenta registrada con este correo electrónico. Por favor, inicia sesión.'
      })
    });

    await handleRegisterFormSubmit({ preventDefault: () => {} });
    const errorEl = mockElements.get('register-error-msg');
    assert.equal(errorEl.classList.contains('hidden'), false);
    assert.match(errorEl.textContent, /Ya existe una cuenta registrada/i);

    // 8.2 Simular respuesta 200: actualiza window.currentUser y dispara refresco
    globalThis.fetch = async () => ({
      status: 200,
      ok: true,
      json: async () => ({
        success: true,
        user: { id: 'usr-nuevo-99', email: 'nuevo@empresa.com', role: 'CHARTERER', fullName: 'Nuevo Fletador' },
        session: { userId: 'usr-nuevo-99', token: 'usr-nuevo-99' },
        linked_expedientes_count: 1
      })
    });

    await handleRegisterFormSubmit({ preventDefault: () => {} });
    assert.ok(mockWindow.currentUser);
    assert.equal(mockWindow.currentUser.email, 'nuevo@empresa.com');
    assert.equal(sessionRefreshed, true);
    assert.equal(authEventDetail?.user?.email, 'nuevo@empresa.com');
  } finally {
    globalThis.window = originalWindow;
    globalThis.document = originalDocument;
    globalThis.fetch = originalFetch;
  }
});


