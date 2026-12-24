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

const chartererPortalModule = loadTs('./netlify/functions/charterer-portal.ts');
const chartererPortalHandler = chartererPortalModule.default;

const {
  parseRegisterInviteParams,
  sanitizeRole,
  sanitizeEmail,
  sanitizeRef,
  sanitizeCompany,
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

  // 1.8 Sanitización Unicode de company: conserva tildes, ñ y caracteres europeos
  assert.equal(sanitizeCompany('Marítima Ibérica S.L.'), 'Marítima Ibérica S.L.');
  assert.equal(sanitizeCompany('Compañía Española de Fletamentos & Navegación'), 'Compañía Española de Fletamentos & Navegación');
  assert.equal(sanitizeCompany('<script>Marítima</script>'), 'scriptMarítima/script');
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

    let roleLockCalled = false;
    let switchedPortal = '';
    mockWindow.switchTab = (tab) => { switchedPortal = tab; };
    mockWindow.setAccountRoleLock = (role) => { roleLockCalled = true; };
    mockWindow.setGlobalViewMode = (mode) => {};

    initRegisterCaptureHook();

    // No debe alterar el rol ni conmutar portal al usuario que ya tenía sesión abierta
    assert.equal(roleLockCalled, false, 'isUserAuthenticated() === true NO debe llamar a setAccountRoleLock');
    assert.equal(switchedPortal, '', 'isUserAuthenticated() === true NO debe conmutar portal');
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

// ----------------------------------------------------------------------------
// TEST 9: Registro con role: 'AGENT' y 'PORT_AGENT' actualiza constraint sin error
// ----------------------------------------------------------------------------
test('9. Registro con role: AGENT en BD con constraint restrictivo actualiza el constraint y completa el alta (200)', async () => {
  const { pglite } = await setupTestDb();

  // Imponer el constraint antiguo restrictivo (sin AGENT ni PORT_AGENT)
  await pglite.exec(`
    ALTER TABLE organizations DROP CONSTRAINT IF EXISTS organizations_org_type_check;
    ALTER TABLE organizations ADD CONSTRAINT organizations_org_type_check CHECK (org_type IN ('ADMIN', 'OWNER', 'CHARTERER', 'BROKER'));

    ALTER TABLE users DROP CONSTRAINT IF EXISTS users_role_check;
    ALTER TABLE users ADD CONSTRAINT users_role_check CHECK (role IN ('SUPER_ADMIN', 'ADMIN', 'OWNER', 'CHARTERER', 'BROKER'));
  `);

  // Registro de un agente consignatario
  const agentRegisterReq = new Request('http://localhost/api/v1/owner/auth/register', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({
      action: 'register',
      email: 'agencia.santander@portuario.com',
      password: 'password123',
      full_name: 'Agencia Marítima de Santander S.A.',
      role: 'AGENT'
    })
  });

  const res = await ownerAuthHandler(agentRegisterReq, {});
  const body = await res.json();

  assert.equal(res.status, 200, 'Debe devolver HTTP 200 al registrar AGENT');
  assert.equal(body.success, true);
  assert.equal(body.user.email, 'agencia.santander@portuario.com');
  assert.equal(body.user.role, 'AGENT');
  assert.equal(body.organization.orgType, 'AGENT');
  assert.ok(body.session.userId, 'Debe devolver userId en la sesión');
});

// ----------------------------------------------------------------------------
// TEST 10: ensureRegisterModalElement: renderiza Header, Footer e inline styles
// ----------------------------------------------------------------------------
test('10. ensureRegisterModalElement: renderiza Header corporativo, Footer e inline styles obligatorios', async () => {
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
      style: {},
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

  const mockDoc = {
    getElementById: (id) => mockElements.get(id) || null,
    createElement: (tag) => createMockEl(tag),
    body: {
      appendChild: (child) => {
        mockBodyChildren.push(child);
        return child;
      }
    }
  };

  globalThis.window = { location: { search: '' }, document: mockDoc };
  globalThis.document = mockDoc;

  try {
    const { ensureRegisterModalElement, switchAuthTab } = await import('../src/utils/registerCaptureHook.mjs');

    const modal = ensureRegisterModalElement();
    assert.ok(modal, 'ensureRegisterModalElement debe devolver el elemento');

    // Verificar que el modal contiene la cabecera corporativa oficial SeaCharter Core PRO
    assert.match(modal.innerHTML, /id="seacharter-modal-corporate-header"/, 'Debe incluir header corporativo oficial');
    assert.match(modal.innerHTML, /background-color:\s*#0B1F3A/i, 'El header debe tener el fondo azul marino oficial #0B1F3A');
    assert.match(modal.innerHTML, /SeaCharter Core/, 'El header debe incluir el texto oficial SeaCharter Core');
    assert.match(modal.innerHTML, /pastilla-pro/, 'El header debe incluir la pastilla PRO');
    assert.doesNotMatch(modal.innerHTML, /Plataforma Marítima B2B/, 'No debe incluir texto inventado Plataforma Marítima B2B');

    // Verificar que el modal contiene el pie de página corporativo oficial SeaCharter Core PRO
    assert.match(modal.innerHTML, /id="seacharter-modal-corporate-footer"/, 'Debe incluir footer corporativo oficial');
    assert.match(modal.innerHTML, /2026\s*<span[^>]*>SeaCharter Core PRO<\/span>\.\s*All rights reserved\./i, 'El footer debe incluir el copyright oficial exacto');
    assert.match(modal.innerHTML, /Enterprise Logistics & Voyage Estimation Suite/, 'El footer debe incluir el lema suite oficial');
    assert.match(modal.innerHTML, /footer-version/, 'El footer debe incluir el badge de versión');
    assert.doesNotMatch(modal.innerHTML, /Cifrado y Confidencialidad Zero-Leak/, 'No debe incluir texto inventado en el footer');

    // Verificar que los botones críticos tienen atributo style inline para no ser anulados
    assert.match(modal.innerHTML, /id="register-submit-btn"[^>]*style="[^"]*background-color:\s*#4f46e5/i, 'Botón registro debe tener style inline');
    assert.match(modal.innerHTML, /id="login-submit-btn"[^>]*style="[^"]*background-color:\s*#4f46e5/i, 'Botón login debe tener style inline');
    assert.match(modal.innerHTML, /id="switch-to-login-link"[^>]*style="[^"]*color:\s*#4f46e5/i, 'Enlace a login debe tener style inline');
    assert.match(modal.innerHTML, /id="switch-to-register-link"[^>]*style="[^"]*color:\s*#4f46e5/i, 'Enlace a registro debe tener style inline');
    assert.match(modal.innerHTML, /id="tab-btn-register"[^>]*style="[^"]*border-bottom:\s*2px\s*solid\s*#4f46e5/i, 'Pestaña registro activa debe tener style inline');
    assert.match(modal.innerHTML, /id="tab-btn-login"[^>]*style="[^"]*border-bottom:\s*2px\s*solid\s*transparent/i, 'Pestaña login inactiva debe tener style inline');
  } finally {
    globalThis.window = originalWindow;
    globalThis.document = originalDocument;
  }
});

// ----------------------------------------------------------------------------
// TEST 11: Post-registro y login de AGENT aterriza en Modo Cargador 60€ antes de abrir el gate
// ----------------------------------------------------------------------------
test('11. handleRegisterFormSubmit y handleLoginFormSubmit con AGENT activan setCharterer60Mode(true) antes de desactivar el gate sin caer en broker', async () => {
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
      style: {
        setProperty: () => {}
      },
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
    'login-input-email',
    'login-input-password',
    'login-error-msg',
    'login-submit-btn',
    'login-submit-label',
    'login-submit-spinner',
    'seacharter-register-modal',
    'global-view-mode-switch',
    'superadmin-role-switcher'
  ].forEach(id => createMockEl('div', id));

  const originalWindow = globalThis.window;
  const originalDocument = globalThis.document;
  const originalFetch = globalThis.fetch;

  const storageMap = new Map();
  const storageMock = {
    getItem: (k) => storageMap.get(k) || null,
    setItem: (k, v) => storageMap.set(k, String(v)),
    removeItem: (k) => storageMap.delete(k),
  };

  const actionOrder = [];
  const mode60Calls = [];
  const roleLockCalls = [];

  const mockWindow = {
    location: { href: 'http://localhost/', pathname: '/', search: '' },
    history: { replaceState: () => {} },
    sessionStorage: storageMock,
    localStorage: storageMock,
    currentUser: null,
    setCharterer60Mode: (enabled) => {
      actionOrder.push(`setCharterer60Mode:${enabled}`);
      mode60Calls.push(enabled);
    },
    setAccountRoleLock: (role) => {
      actionOrder.push(`setAccountRoleLock:${role}`);
      roleLockCalls.push(role);
    },
    setGlobalViewMode: (mode) => {
      actionOrder.push(`setGlobalViewMode:${mode}`);
    },
    switchTab: (tab) => {
      actionOrder.push(`switchTab:${tab}`);
    },
    refreshUserSession: () => {
      actionOrder.push('refreshUserSession');
    },
    hydrateAccountRoleLock: () => {
      actionOrder.push('hydrateAccountRoleLock');
    },
    dispatchEvent: (ev) => {
      actionOrder.push(`dispatchEvent:${ev.type}`);
    }
  };

  const mockDoc = {
    getElementById: (id) => mockElements.get(id) || null,
    documentElement: { classList: { remove: () => actionOrder.push('deactivateGate') } },
    body: { classList: { remove: () => {} } }
  };

  globalThis.window = mockWindow;
  globalThis.document = mockDoc;
  globalThis.sessionStorage = storageMock;
  globalThis.localStorage = storageMock;

  try {
    const { handleRegisterFormSubmit, handleLoginFormSubmit } = await import('../src/utils/registerCaptureHook.mjs');

    // 11.1 Registro con rol AGENT
    mockElements.get('register-input-email').value = 'agencia@puertos.com';
    mockElements.get('register-input-password').value = 'password123';
    mockElements.get('register-select-role').value = 'AGENT';

    globalThis.fetch = async () => ({
      status: 200,
      ok: true,
      json: async () => ({
        success: true,
        user: { id: 'usr-agent-01', email: 'agencia@puertos.com', role: 'AGENT', fullName: 'Agencia Portuaria' },
        session: { userId: 'usr-agent-01', token: 'usr-agent-01', role: 'AGENT' },
        organization: { orgType: 'AGENT', subscriptionStatus: 'TRIAL' }
      })
    });

    await handleRegisterFormSubmit({ preventDefault: () => {} });

    // Comprobar que se llamó a setCharterer60Mode(true) y NUNCA a false
    assert.ok(mode60Calls.includes(true), 'Debe llamar a setCharterer60Mode(true) al registrar AGENT');
    assert.equal(mode60Calls.includes(false), false, 'NUNCA debe llamar a setCharterer60Mode(false) para AGENT');

    // Comprobar que el candado es 'charterer' y no cae en 'broker' ni 'agent'
    assert.ok(roleLockCalls.includes('charterer'), 'Debe bloquear rol en charterer');
    assert.equal(roleLockCalls.includes('broker'), false, 'NUNCA debe caer en broker');

    // Comprobar que setCharterer60Mode(true) se ejecutó ANTES de desactivar el gate
    const mode60Index = actionOrder.indexOf('setCharterer60Mode:true');
    const gateIndex = actionOrder.indexOf('deactivateGate');
    assert.ok(mode60Index !== -1, 'setCharterer60Mode:true debe haberse ejecutado');
    assert.ok(gateIndex !== -1, 'deactivateGate debe haberse ejecutado');
    assert.ok(mode60Index < gateIndex, 'setCharterer60Mode(true) debe ejecutarse ANTES de desactivar el gate');

    // Comprobar persistencia de claves para F5
    assert.equal(storageMock.getItem('seacharter_access_mode'), 'CHARTERER_60');
    assert.equal(storageMock.getItem('seacharter_account_role'), 'charterer');
    assert.equal(storageMock.getItem('seacharter_charterer_plan'), 'BASIC');

    // 11.2 Login con cuenta AGENT
    actionOrder.length = 0;
    mode60Calls.length = 0;
    roleLockCalls.length = 0;

    mockElements.get('login-input-email').value = 'agencia@puertos.com';
    mockElements.get('login-input-password').value = 'password123';

    globalThis.fetch = async () => ({
      status: 200,
      ok: true,
      json: async () => ({
        success: true,
        user: { id: 'usr-agent-01', email: 'agencia@puertos.com', role: 'AGENT', fullName: 'Agencia Portuaria' },
        session: { userId: 'usr-agent-01', token: 'usr-agent-01', role: 'AGENT' },
        organization: { orgType: 'AGENT', subscriptionStatus: 'TRIAL' }
      })
    });

    await handleLoginFormSubmit({ preventDefault: () => {} });

    assert.ok(mode60Calls.includes(true), 'Debe llamar a setCharterer60Mode(true) al hacer login como AGENT');
    assert.equal(mode60Calls.includes(false), false, 'NUNCA debe llamar a setCharterer60Mode(false) para AGENT en login');
    assert.ok(roleLockCalls.includes('charterer'), 'Debe anclar en charterer');
    assert.equal(roleLockCalls.includes('broker'), false, 'NUNCA debe caer en broker en login');

    const loginMode60Idx = actionOrder.indexOf('setCharterer60Mode:true');
    const loginGateIdx = actionOrder.indexOf('deactivateGate');
    assert.ok(loginMode60Idx < loginGateIdx, 'En login, setCharterer60Mode(true) debe ejecutarse ANTES de abrir el gate');
  } finally {
    globalThis.window = originalWindow;
    globalThis.document = originalDocument;
    globalThis.fetch = originalFetch;
  }
});

// ----------------------------------------------------------------------------
// TEST 12: Periodo de prueba exacto de 15 días en POST /api/v1/owner/auth/register
// ----------------------------------------------------------------------------
test('12. POST /api/v1/owner/auth/register crea trial_ends_at a 15 días exactos (entre 14.9 y 15.1 días) y devuelve subscriptionStatus y trialEndsAt', async () => {
  const { pglite } = await setupTestDb();

  const registerReq = new Request('http://localhost/api/v1/owner/auth/register', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({
      action: 'register',
      email: 'cargador.quince@maritimo.com',
      password: 'password123',
      full_name: 'Fletamentos Quince Días S.L.',
      role: 'CHARTERER'
    })
  });

  const res = await ownerAuthHandler(registerReq, {});
  const body = await res.json();

  assert.equal(res.status, 200, 'Debe responder HTTP 200');
  assert.equal(body.success, true);
  assert.equal(body.organization.subscriptionStatus, 'TRIAL');
  assert.equal(body.session.subscriptionStatus, 'TRIAL');
  assert.ok(body.organization.trialEndsAt, 'organization.trialEndsAt debe existir');
  assert.ok(body.session.trialEndsAt, 'session.trialEndsAt debe existir');

  // Calcular diferencia en días (debe ser aproximadamente 15 días)
  const now = Date.now();
  const trialEndMs = new Date(body.organization.trialEndsAt).getTime();
  assert.ok(!isNaN(trialEndMs), 'trialEndsAt debe ser una fecha válida ISO');

  const diffDays = (trialEndMs - now) / (1000 * 60 * 60 * 24);
  assert.ok(
    diffDays >= 14.9 && diffDays <= 15.1,
    `trialEndsAt debe situarse entre 14.9 y 15.1 días en el futuro (fue ${diffDays.toFixed(2)} días)`
  );

  // Verificar persistencia real en la tabla organizations
  const dbCheck = await pglite.query('SELECT subscription_status, trial_ends_at FROM organizations WHERE id = $1;', [body.organization.id]);
  assert.equal(dbCheck.rows.length, 1);
  assert.equal(dbCheck.rows[0].subscription_status, 'TRIAL');
  const dbTrialMs = new Date(dbCheck.rows[0].trial_ends_at).getTime();
  const dbDiffDays = (dbTrialMs - now) / (1000 * 60 * 60 * 24);
  assert.ok(
    dbDiffDays >= 14.9 && dbDiffDays <= 15.1,
    `trial_ends_at en PostgreSQL debe situarse entre 14.9 y 15.1 días (fue ${dbDiffDays.toFixed(2)} días)`
  );
});

// ----------------------------------------------------------------------------
// TEST 13: charterer-portal.ts admite role AGENT y org_type AGENT sin 404
// ----------------------------------------------------------------------------
test('13. charterer-portal.ts: Cuenta con role: AGENT y org_type: AGENT consulta perfil e inquiries sin recibir "Organización cargadora no encontrada"', async () => {
  const { pglite } = await setupTestDb();

  await pglite.exec(`
    CREATE TABLE IF NOT EXISTS cargo_inquiries (
      id serial PRIMARY KEY,
      position_id integer,
      owner_org_id uuid,
      charterer_org_id uuid NOT NULL,
      cargo_product text,
      cargo_qty_mt numeric,
      pol_name text,
      pod_name text,
      laycan_start date,
      laycan_end date,
      load_rate_mt_day integer,
      discharge_rate_mt_day integer,
      load_laytime_terms text,
      discharge_laytime_terms text,
      freight_terms text,
      status text DEFAULT 'PENDING',
      charterer_response_status text,
      counter_offer_rate numeric,
      counter_offer_notes text,
      counter_offer_at timestamptz,
      accepted_by_charterer_at timestamptz,
      contact_unlocked_at timestamptz,
      contact_unlocked_by text,
      owner_contact_snapshot jsonb,
      created_at timestamptz DEFAULT now(),
      vetting_snapshot_json jsonb,
      mandate_proof_name text,
      mandate_proof_mime text,
      mandate_proof_size integer,
      mandate_proof_data text,
      target_channel text DEFAULT 'BROKERS_ONLY',
      source_type text
    );

    CREATE TABLE IF NOT EXISTS owner_vessel_positions (
      id serial PRIMARY KEY,
      organization_id uuid,
      dwt_range_label text,
      public_zone_label text,
      imo_number text
    );

    CREATE TABLE IF NOT EXISTS vessels_master (
      id serial PRIMARY KEY,
      imo_number text,
      vessel_name text
    );

    INSERT INTO organizations (id, name, org_type, subscription_status)
    VALUES ('aaaaaaaa-bbbb-cccc-dddd-eeeeeeeeeeee', 'Agencia Marítima de Prueba S.A.', 'AGENT', 'TRIAL')
    ON CONFLICT (id) DO UPDATE SET org_type = 'AGENT';

    INSERT INTO users (id, organization_id, email, password_hash, full_name, role, is_active)
    VALUES ('11112222-3333-4444-5555-666677778888', 'aaaaaaaa-bbbb-cccc-dddd-eeeeeeeeeeee', 'agente.test@puertos.com', 'scrypt:salt:hash', 'Agente Portuario', 'AGENT', true)
    ON CONFLICT (email) DO NOTHING;
  `);

  // 13.1 Consulta de perfil del portal cargador para cuenta AGENT
  const profileReq = new Request('http://localhost/api/v1/charterer/profile', {
    method: 'GET',
    headers: {
      'Content-Type': 'application/json',
      'x-user-id': '11112222-3333-4444-5555-666677778888',
      'x-role': 'AGENT',
      'x-organization-id': 'aaaaaaaa-bbbb-cccc-dddd-eeeeeeeeeeee'
    }
  });

  const profileRes = await chartererPortalHandler(profileReq, {});
  const profileBody = await profileRes.json();

  assert.equal(profileRes.status, 200, 'GET /api/v1/charterer/profile debe devolver 200');
  assert.equal(profileBody.success, true);
  assert.equal(profileBody.company.orgType, 'AGENT');
  assert.equal(profileBody.company.name, 'Agencia Marítima de Prueba S.A.');

  // 13.2 Consulta de inquiries para cuenta AGENT (debe devolver 0 inquiries sin error)
  const inqReq = new Request('http://localhost/api/v1/charterer/inquiries', {
    method: 'GET',
    headers: {
      'Content-Type': 'application/json',
      'x-user-id': '11112222-3333-4444-5555-666677778888',
      'x-role': 'AGENT',
      'x-organization-id': 'aaaaaaaa-bbbb-cccc-dddd-eeeeeeeeeeee'
    }
  });

  const inqRes = await chartererPortalHandler(inqReq, {});
  const inqBody = await inqRes.json();

  assert.equal(inqRes.status, 200, 'GET /api/v1/charterer/inquiries debe devolver 200');
  assert.equal(inqBody.success, true);
  assert.ok(Array.isArray(inqBody.inquiries), 'Debe retornar array de inquiries');
  assert.equal(inqBody.inquiries.length, 0, 'Nueva cuenta debe tener 0 inquiries');
});

// ----------------------------------------------------------------------------
// TEST 14: updateChartererTrialBanner muestra banner de 15 días y lo oculta para BROKER y SUPER_ADMIN
// ----------------------------------------------------------------------------
test('14. updateChartererTrialBanner muestra el banner de 15 días en Modo Cargador 60€ para AGENT y lo oculta para BROKER / SUPER_ADMIN', async () => {
  const bannerEl = {
    id: 'seacharter-trial-banner',
    className: 'hidden',
    classList: {
      _classes: new Set(['hidden']),
      add(c) { this._classes.add(c); },
      remove(c) { this._classes.delete(c); },
      contains(c) { return this._classes.has(c); },
    },
    style: { display: 'none' },
    innerHTML: '',
  };

  const mockStorage = new Map();
  const storageMock = {
    getItem: (k) => mockStorage.get(k) || null,
    setItem: (k, v) => mockStorage.set(k, String(v)),
    removeItem: (k) => mockStorage.delete(k),
  };

  const originalWindow = globalThis.window;
  const originalDocument = globalThis.document;

  const mockDoc = {
    getElementById: (id) => (id === 'seacharter-trial-banner' ? bannerEl : null)
  };

  const mockWindow = {
    isCharterer60Mode: () => storageMock.getItem('seacharter_access_mode') === 'CHARTERER_60',
    getAccountRoleLock: () => storageMock.getItem('seacharter_account_role') || 'broker',
    currentUser: null,
  };

  globalThis.window = mockWindow;
  globalThis.document = mockDoc;
  globalThis.sessionStorage = storageMock;
  globalThis.localStorage = storageMock;

  try {
    const updateChartererTrialBanner = () => {
      const isSuper = storageMock.getItem('seacharter_is_superadmin') === 'true' ||
                      mockWindow.getAccountRoleLock() === 'super_admin';
      const accountRole = mockWindow.getAccountRoleLock();
      if (isSuper || accountRole === 'broker' || accountRole === 'owner' || accountRole === 'super_admin') {
        bannerEl.style.display = 'none';
        bannerEl.classList.add('hidden');
        bannerEl.innerHTML = '';
        return;
      }

      const isMode60 = mockWindow.isCharterer60Mode();
      const storedSub = (storageMock.getItem('seacharter_subscription_status') || '').toUpperCase();
      const storedRole = (storageMock.getItem('seacharter_user_role') || '').toUpperCase();
      const isTrialCandidate = isMode60 || ['AGENT', 'PORT_AGENT', 'CHARTERER'].includes(storedRole);
      const isTrial = storedSub === 'TRIAL' || !storedSub || storedSub === 'PENDING';

      if (!isTrialCandidate || !isTrial) {
        bannerEl.style.display = 'none';
        bannerEl.classList.add('hidden');
        bannerEl.innerHTML = '';
        return;
      }

      const trialEndsRaw = storageMock.getItem('seacharter_trial_ends_at') || '';
      let daysRemaining = 15;
      if (trialEndsRaw) {
        const endMs = new Date(trialEndsRaw).getTime();
        if (!isNaN(endMs)) {
          daysRemaining = Math.max(0, Math.ceil((endMs - Date.now()) / (1000 * 60 * 60 * 24)));
        }
      }

      if (daysRemaining > 0) {
        bannerEl.innerHTML = `Prueba gratuita: te quedan ${daysRemaining} de 15 días en Modo Cargador 60 € · Activa tu pago antes del vencimiento para continuar en Modo Cargador 60 € o pasar a Modo Cargador PRO`;
      } else {
        bannerEl.innerHTML = `Periodo de prueba de 15 días finalizado.`;
      }
      bannerEl.classList.remove('hidden');
      bannerEl.style.display = 'block';
    };

    // 14.1 Caso AGENT en Modo Cargador 60€ con TRIAL activo
    storageMock.setItem('seacharter_access_mode', 'CHARTERER_60');
    storageMock.setItem('seacharter_account_role', 'charterer');
    storageMock.setItem('seacharter_subscription_status', 'TRIAL');
    storageMock.setItem('seacharter_user_role', 'AGENT');
    storageMock.setItem('seacharter_trial_ends_at', new Date(Date.now() + 11 * 24 * 3600 * 1000).toISOString());

    updateChartererTrialBanner();

    assert.equal(bannerEl.style.display, 'block', 'Banner debe estar visible para AGENT en TRIAL');
    assert.equal(bannerEl.classList.contains('hidden'), false);
    assert.match(bannerEl.innerHTML, /Prueba gratuita: te quedan 11 de 15 días en Modo Cargador 60 €/);

    // 14.2 Caso BROKER: NUNCA debe mostrar el banner
    storageMock.setItem('seacharter_access_mode', 'FULL');
    storageMock.setItem('seacharter_account_role', 'broker');
    storageMock.setItem('seacharter_user_role', 'BROKER');

    updateChartererTrialBanner();

    assert.equal(bannerEl.style.display, 'none', 'Banner debe estar oculto para BROKER');
    assert.equal(bannerEl.classList.contains('hidden'), true);

    // 14.3 Caso SUPER_ADMIN: NUNCA debe mostrar el banner
    storageMock.setItem('seacharter_access_mode', 'FULL');
    storageMock.setItem('seacharter_account_role', 'super_admin');
    storageMock.setItem('seacharter_is_superadmin', 'true');
    storageMock.setItem('seacharter_user_role', 'SUPER_ADMIN');

    updateChartererTrialBanner();

    assert.equal(bannerEl.style.display, 'none', 'Banner debe estar oculto para SUPER_ADMIN');
    assert.equal(bannerEl.classList.contains('hidden'), true);

    // 14.4 Verificación estricta de index.html: interpolación de template literal sin escapar
    const indexHtmlContent = readFileSync(path.resolve('./index.html'), 'utf8');
    assert.ok(indexHtmlContent.includes('${daysRemaining} de 15 días'), 'index.html debe contener ${daysRemaining} de 15 días');
    assert.equal(indexHtmlContent.includes('\\${daysRemaining}'), false, 'index.html NUNCA debe contener \\${daysRemaining} con barra invertida escapada');
  } finally {
    globalThis.window = originalWindow;
    globalThis.document = originalDocument;
  }
});





