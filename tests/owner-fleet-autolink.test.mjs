import test from 'node:test';
import assert from 'node:assert/strict';
import nodeCrypto from 'node:crypto';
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

const dbModule = loadTs('./db/index.ts');
const { setTestPool } = dbModule;

const authHandler = loadTs('./netlify/functions/owner-auth.ts').default;
const fleetHandler = loadTs('./netlify/functions/owner-fleet.ts').default;
const circularDbModule = loadTs('./netlify/functions/_shared/circular-offers-db.ts');
const { resetTableEnsuredCache } = circularDbModule;
const syncModule = loadTs('./netlify/functions/_shared/owner-fleet-sync.ts');
const { resolveVerifiedCompanyFromInvites, syncVerifiedOwnerFleet, normalizeCompanyName } = syncModule;

async function setupTestDb() {
  const pglite = new PGlite();

  await pglite.exec(`
    CREATE TABLE IF NOT EXISTS organizations (
      id text PRIMARY KEY,
      name text NOT NULL,
      org_type text NOT NULL,
      subscription_status text DEFAULT 'TRIAL',
      vetting_status text DEFAULT 'PENDING',
      linked_company_id text,
      tax_id_vat text,
      fiscal_address text,
      contact_email text,
      country_code char(2),
      trial_days integer DEFAULT 15,
      trial_ends_at timestamptz DEFAULT (NOW() + INTERVAL '15 days'),
      created_at timestamptz DEFAULT now()
    );

    CREATE TABLE IF NOT EXISTS users (
      id text PRIMARY KEY,
      organization_id text NOT NULL,
      email text NOT NULL,
      password_hash text,
      full_name text,
      role text NOT NULL,
      is_active boolean DEFAULT true,
      created_at timestamptz DEFAULT now()
    );

    CREATE TABLE IF NOT EXISTS vessels_master (
      id serial PRIMARY KEY,
      imo_number bigint NOT NULL,
      vessel_name text NOT NULL,
      dwt numeric,
      vessel_type text,
      draft_meters numeric,
      flag text,
      year_built integer,
      gross_tonnage numeric,
      net_tonnage numeric,
      loa_meters numeric,
      beam_meters numeric,
      has_gears boolean DEFAULT true,
      mmsi text,
      last_port text,
      current_destination text,
      latitude double precision,
      longitude double precision,
      owner_company_id integer,
      owner_manager text,
      source_payload jsonb
    );

    CREATE TABLE IF NOT EXISTS owner_vessel_positions (
      id text PRIMARY KEY,
      organization_id text NOT NULL,
      imo_number text NOT NULL,
      open_port text NOT NULL,
      open_date date NOT NULL,
      public_zone_label text,
      dwt_range_label text,
      commercial_status text NOT NULL DEFAULT 'OPEN',
      is_public_anonymized boolean NOT NULL DEFAULT true,
      notes text,
      updated_at timestamptz NOT NULL DEFAULT now()
    );

    CREATE TABLE IF NOT EXISTS maritime_companies (
      id integer PRIMARY KEY,
      company_name text NOT NULL,
      normalized_name text,
      domain text,
      desk_email text,
      fallback_email text,
      fleet_count integer DEFAULT 0,
      country_code char(2),
      phone text,
      whatsapp_phone text
    );

    CREATE TABLE IF NOT EXISTS circular_offers (
      id serial PRIMARY KEY,
      token_hash text UNIQUE,
      circular_ref text,
      fixture_id text,
      cargo_id text,
      broker_user_id text,
      broker_email text,
      lang text DEFAULT 'en',
      shipowner_company_id text,
      shipowner_name text NOT NULL,
      shipowner_email text NOT NULL,
      circular_snapshot_json jsonb DEFAULT '{}'::jsonb,
      vessel_name text,
      vessel_imo text,
      vessel_dwt numeric,
      freight_rate numeric,
      status text NOT NULL DEFAULT 'INVITED',
      created_at timestamptz DEFAULT now(),
      updated_at timestamptz DEFAULT now()
    );

    CREATE TABLE IF NOT EXISTS voyages_tracking (
      id serial PRIMARY KEY,
      contract_ref text,
      current_status text,
      current_phase integer,
      vessel_name text,
      imo_number text,
      mmsi text,
      cargo_name text,
      cargo_quantity_mt numeric,
      pol_name text,
      pod_name text,
      dynamic_eta_at timestamptz,
      route_progress_pct numeric,
      demurrage_usd numeric,
      port_costs_usd numeric,
      closed_at timestamptz,
      owner_org_id text,
      charterer_org_id text,
      ais_latitude double precision,
      ais_longitude double precision,
      ais_updated_at timestamptz,
      remaining_distance_nm numeric,
      average_speed_knots numeric,
      updated_at timestamptz DEFAULT now()
    );

    CREATE TABLE IF NOT EXISTS broker_fixtures (
      id serial PRIMARY KEY,
      broker_user_id text DEFAULT 'broker_1',
      cargo_route_id text,
      client_email text,
      final_recap_email text,
      recap_owner_email text,
      counterparty_email text,
      client_is_registered boolean DEFAULT false,
      updated_at timestamptz DEFAULT now()
    );

    CREATE TABLE IF NOT EXISTS guest_invites (
      id serial PRIMARY KEY,
      expediente_id text,
      invited_email text
    );
  `);

  setTestPool(pglite);
  resetTableEnsuredCache();
  return pglite;
}

// ---------------------------------------------------------------------------
// TEST 1: Armador invitado con 10 buques en vessels_master
// ---------------------------------------------------------------------------
test('1. Armador invitado con 10 buques en vessels_master: se registra/inicia sesión con el correo exacto de circular_offers (shipowner_company_id = 4040) -> 10 buques exactos y cero duplicados en segundo login', async () => {
  const db = await setupTestDb();

  // Insertar 10 buques reales en vessels_master pertenecientes a la naviera company_id = 4040
  for (let i = 1; i <= 10; i++) {
    const imo = 9800000 + i;
    await db.query(`
      INSERT INTO vessels_master (
        imo_number, vessel_name, dwt, vessel_type, draft_meters, flag, year_built,
        last_port, current_destination, latitude, longitude, owner_company_id, owner_manager
      ) VALUES (
        $1, $2, $3, 'General Cargo', 6.8, 'IE', 2018,
        'Rotterdam', 'Bilbao', 43.35, -3.05, 4040, 'ARKLOW SHIPPING ULC'
      );
    `, [imo, `ARKLOW VESSEL ${i}`, 5000 + i * 500]);
  }

  // Insertar invitación de bróker en circular_offers vinculada al shipowner_company_id '4040'
  await db.query(`
    INSERT INTO circular_offers (
      token_hash, circular_ref, shipowner_company_id, shipowner_name, shipowner_email, status
    ) VALUES (
      'token_hash_arklow_1', 'CIRC-ARKLOW-4040', '4040', 'Arklow Shipping', 'chartering@arklow.ie', 'INVITED'
    );
  `);

  // Paso 1.1: Registro del armador invitado
  const regReq = new Request('http://localhost/api/v1/owner/auth/register', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({
      email: 'chartering@arklow.ie',
      password: 'password123',
      role: 'OWNER',
      company_name: 'Arklow Shipping ULC',
    }),
  });

  const regRes = await authHandler(regReq, {});
  const regData = await regRes.json();

  assert.equal(regRes.status, 200, `Register should succeed: ${JSON.stringify(regData)}`);
  assert.equal(regData.success, true);
  assert.equal(regData.user.role, 'OWNER');
  assert.equal(regData.synced_vessels_count, 10, 'Debe sincronizar exactamente 10 buques en alta');

  const armadorOrgId = regData.organization.id;
  const armadorUserId = regData.user.id;

  // Comprobar persistencia de linked_company_id en organizations
  const orgDb = await db.query('SELECT linked_company_id FROM organizations WHERE id = $1;', [armadorOrgId]);
  assert.equal(orgDb.rows[0].linked_company_id, '4040', 'Debe persistir linked_company_id 4040 en organizations');

  // Comprobar que en owner_vessel_positions existen exactamente 10 buques para esta organización
  const posCount1 = await db.query('SELECT COUNT(*)::integer AS total FROM owner_vessel_positions WHERE organization_id = $1;', [armadorOrgId]);
  assert.equal(posCount1.rows[0].total, 10, 'Deben existir 10 buques en la tabla owner_vessel_positions');

  // Paso 1.2: Segundo inicio de sesión del mismo armador (idempotencia estricta sin duplicados)
  const loginReq = new Request('http://localhost/api/v1/owner/auth/login', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({
      email: 'chartering@arklow.ie',
      password: 'password123',
      role: 'OWNER',
    }),
  });

  const loginRes = await authHandler(loginReq, {});
  const loginData = await loginRes.json();

  assert.equal(loginRes.status, 200);
  assert.equal(loginData.success, true);
  assert.equal(loginData.synced_vessels_count, 10);

  // Comprobar que el segundo login NO duplicó buques
  const posCount2 = await db.query('SELECT COUNT(*)::integer AS total FROM owner_vessel_positions WHERE organization_id = $1;', [armadorOrgId]);
  assert.equal(posCount2.rows[0].total, 10, 'El segundo login jamás debe duplicar buques (siguen siendo exactamente 10)');

  // Paso 1.3: Consulta a Torre de Control (/api/v1/owner/fleet)
  const fleetReq = new Request('http://localhost/api/v1/owner/fleet', {
    method: 'GET',
    headers: {
      'Authorization': `Bearer ${armadorUserId}`,
      'x-user-id': armadorUserId,
    },
  });

  const fleetRes = await fleetHandler(fleetReq, {});
  const fleetData = await fleetRes.json();

  assert.equal(fleetRes.status, 200);
  assert.equal(fleetData.success, true);
  assert.equal(fleetData.fleet.length, 10, 'Torre de Control debe devolver los 10 buques reales del armador');

  const firstVessel = fleetData.fleet[0];
  assert.ok(firstVessel.vesselName.includes('ARKLOW VESSEL'));
  assert.equal(firstVessel.vesselType, 'General Cargo');
  assert.equal(firstVessel.flag, 'IE');
  assert.equal(firstVessel.latitude, 43.35);
  assert.equal(firstVessel.longitude, -3.05);
  assert.equal(firstVessel.statusCategory, 'UNCONFIRMED');
  assert.equal(firstVessel.isOpenConfirmed, false);
});

// ---------------------------------------------------------------------------
// TEST 2: Anti-suplantación (Zero-Leak)
// ---------------------------------------------------------------------------
test('2. Anti-suplantación: un usuario NO invitado en circular_offers que se registra escribiendo company_name: ARKLOW SHIPPING ULC (o con gmail.com) obtiene 0 buques', async () => {
  const db = await setupTestDb();

  // Insertar buques de Arklow en vessels_master (company_id 4040)
  for (let i = 1; i <= 5; i++) {
    await db.query(`
      INSERT INTO vessels_master (imo_number, vessel_name, dwt, owner_company_id, owner_manager)
      VALUES ($1, $2, 6000, 4040, 'ARKLOW SHIPPING ULC');
    `, [9810000 + i, `ARKLOW VESSEL ${i}`]);
  }

  // Intento 2.1: Atacante registra cuenta escribiendo company_name = 'ARKLOW SHIPPING ULC' pero con correo NO invitado
  const fakeReq1 = new Request('http://localhost/api/v1/owner/auth/register', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({
      email: 'attacker@imposter-domain.com',
      password: 'password123',
      role: 'OWNER',
      company_name: 'ARKLOW SHIPPING ULC',
    }),
  });

  const fakeRes1 = await authHandler(fakeReq1, {});
  const fakeData1 = await fakeRes1.json();

  assert.equal(fakeRes1.status, 200);
  assert.equal(fakeData1.synced_vessels_count, 0, 'No debe vincular buques por el mero nombre escrito en company_name');
  assert.equal(fakeData1.organization.linked_company_id, null);

  const fakeOrgId1 = fakeData1.organization.id;
  const fakePos1 = await db.query('SELECT COUNT(*)::integer AS total FROM owner_vessel_positions WHERE organization_id = $1;', [fakeOrgId1]);
  assert.equal(fakePos1.rows[0].total, 0, 'El impostor debe tener 0 buques en la BD');

  // Intento 2.2: Usuario con gmail.com intentando suplantar la empresa ya registrada en organizations -> HTTP 403 IMPERSONATION_BLOCKED
  const fakeReq2 = new Request('http://localhost/api/v1/owner/auth/register', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({
      email: 'random.person@gmail.com',
      password: 'password123',
      role: 'OWNER',
      company_name: 'ARKLOW SHIPPING ULC',
    }),
  });

  const fakeRes2 = await authHandler(fakeReq2, {});
  const fakeData2 = await fakeRes2.json();

  assert.equal(fakeRes2.status, 403, 'Dominio público intentando suplantar empresa registrada en organizations debe recibir HTTP 403');
  assert.equal(fakeData2.code, 'IMPERSONATION_BLOCKED');

  const fakePos2 = await db.query('SELECT COUNT(*)::integer AS total FROM users WHERE email = $1;', ['random.person@gmail.com']);
  assert.equal(fakePos2.rows[0].total, 0, 'No debe crearse usuario para el intento de suplantación');

  // Comprobar que en Torre de Control ven exactamente 0 buques y flujo limpio
  const fakeFleetReq = new Request('http://localhost/api/v1/owner/fleet', {
    method: 'GET',
    headers: {
      'Authorization': `Bearer ${fakeData1.user.id}`,
      'x-user-id': fakeData1.user.id,
    },
  });

  const fakeFleetRes = await fleetHandler(fakeFleetReq, {});
  const fakeFleetData = await fakeFleetRes.json();
  assert.equal(fakeFleetData.success, true);
  assert.equal(fakeFleetData.fleet.length, 0, 'Torre de Control debe mostrar 0 buques al usuario no verificado');
});

// ---------------------------------------------------------------------------
// TEST 3: Aislamiento estricto entre tenants
// ---------------------------------------------------------------------------
test('3. Aislamiento entre tenants: Armador A (10 buques) y Armador B (3 buques) solo ven sus propios buques en Torre de Control; fuga cruzada = 0', async () => {
  const db = await setupTestDb();

  // Flota A: 10 buques para company_id 4040
  for (let i = 1; i <= 10; i++) {
    await db.query(`
      INSERT INTO vessels_master (imo_number, vessel_name, dwt, owner_company_id, owner_manager)
      VALUES ($1, $2, 5000 + $3, 4040, 'NAV A');
    `, [9900000 + i, `FLEET-A-VESSEL-${i}`, i * 100]);
  }

  // Flota B: 3 buques para company_id 5050
  for (let i = 1; i <= 3; i++) {
    await db.query(`
      INSERT INTO vessels_master (imo_number, vessel_name, dwt, owner_company_id, owner_manager)
      VALUES ($1, $2, 8000 + $3, 5050, 'NAV B');
    `, [9950000 + i, `FLEET-B-VESSEL-${i}`, i * 200]);
  }

  // Invitaciones de bróker en circular_offers
  await db.query(`
    INSERT INTO circular_offers (token_hash, circular_ref, shipowner_company_id, shipowner_name, shipowner_email, status)
    VALUES
      ('hash_a', 'CIRC-A', '4040', 'Armador A Corp', 'owner.a@company-a.com', 'INVITED'),
      ('hash_b', 'CIRC-B', '5050', 'Armador B Ltd', 'owner.b@company-b.com', 'INVITED');
  `);

  // Registro Armador A
  const regReqA = new Request('http://localhost/api/v1/owner/auth/register', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({
      email: 'owner.a@company-a.com',
      password: 'password123',
      role: 'OWNER',
      company_name: 'Armador A Corp',
    }),
  });
  const resA = await authHandler(regReqA, {});
  const dataA = await resA.json();
  assert.equal(dataA.synced_vessels_count, 10);

  // Registro Armador B
  const regReqB = new Request('http://localhost/api/v1/owner/auth/register', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({
      email: 'owner.b@company-b.com',
      password: 'password123',
      role: 'OWNER',
      company_name: 'Armador B Ltd',
    }),
  });
  const resB = await authHandler(regReqB, {});
  const dataB = await resB.json();
  assert.equal(dataB.synced_vessels_count, 3);

  // Torre de Control para Armador A
  const fleetReqA = new Request('http://localhost/api/v1/owner/fleet', {
    method: 'GET',
    headers: {
      'Authorization': `Bearer ${dataA.user.id}`,
      'x-user-id': dataA.user.id,
    },
  });
  const fleetResA = await fleetHandler(fleetReqA, {});
  const fleetDataA = await fleetResA.json();

  assert.equal(fleetDataA.fleet.length, 10);
  assert.ok(fleetDataA.fleet.every((v) => v.vesselName.startsWith('FLEET-A-')), 'Armador A solo debe ver buques de FLEET-A');

  // Torre de Control para Armador B
  const fleetReqB = new Request('http://localhost/api/v1/owner/fleet', {
    method: 'GET',
    headers: {
      'Authorization': `Bearer ${dataB.user.id}`,
      'x-user-id': dataB.user.id,
    },
  });
  const fleetResB = await fleetHandler(fleetReqB, {});
  const fleetDataB = await fleetResB.json();

  assert.equal(fleetDataB.fleet.length, 3);
  assert.ok(fleetDataB.fleet.every((v) => v.vesselName.startsWith('FLEET-B-')), 'Armador B solo debe ver buques de FLEET-B');

  // Verificar explícitamente fuga cruzada = 0
  const aImos = new Set(fleetDataA.fleet.map((v) => v.imoNumber));
  const bImos = new Set(fleetDataB.fleet.map((v) => v.imoNumber));
  const intersection = [...aImos].filter((imo) => bImos.has(imo));
  assert.equal(intersection.length, 0, 'Fuga cruzada entre tenant A y tenant B debe ser exactamente 0');
});

// ---------------------------------------------------------------------------
// TEST 4: Sincronización por IMO explícito ofertado en circular_offers
// ---------------------------------------------------------------------------
test('4. Sincronización por IMO explícito: buque ofertado en circular_offers se sincroniza en owner_vessel_positions', async () => {
  const db = await setupTestDb();

  // Buque en vessels_master sin owner_company_id (o con otro id)
  await db.query(`
    INSERT INTO vessels_master (imo_number, vessel_name, dwt, vessel_type, flag)
    VALUES (9777123, 'SPECIAL BULKER', 32000, 'Handysize', 'PA');
  `);

  // Oferta circular con vessel_imo explícito
  await db.query(`
    INSERT INTO circular_offers (token_hash, circular_ref, shipowner_name, shipowner_email, vessel_name, vessel_imo, status)
    VALUES ('hash_spec_imo', 'CIRC-SPEC-1', 'Special Owner', 'special@owner.com', 'SPECIAL BULKER', '9777123', 'INVITED');
  `);

  const regReq = new Request('http://localhost/api/v1/owner/auth/register', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({
      email: 'special@owner.com',
      password: 'password123',
      role: 'OWNER',
      company_name: 'Special Shipping',
    }),
  });

  const regRes = await authHandler(regReq, {});
  const regData = await regRes.json();
  assert.equal(regRes.status, 200);
  assert.equal(regData.synced_vessels_count, 1, 'Debe sincronizar el buque ofertado');

  const posDb = await db.query('SELECT imo_number FROM owner_vessel_positions WHERE organization_id = $1;', [regData.organization.id]);
  assert.equal(posDb.rows.length, 1);
  assert.equal(posDb.rows[0].imo_number, '9777123');
});

// ---------------------------------------------------------------------------
// TEST 5: No sobreescritura de linked_company_id si la organización ya tenía uno
// ---------------------------------------------------------------------------
test('5. Idempotencia y protección de linked_company_id: no sobrescribe si la organización ya tenía un company_id asignado', async () => {
  const db = await setupTestDb();

  await db.query(`
    INSERT INTO vessels_master (imo_number, vessel_name, dwt, owner_company_id)
    VALUES (9111222, 'PRE-EXISTING VESSEL', 12000, 7777);
  `);

  // Armador ya registrado previamente con linked_company_id = '7777'
  const orgId = 'org-preexisting-7777';
  const userId = 'usr-preexisting-7777';

  await db.query(`
    INSERT INTO organizations (id, name, org_type, linked_company_id)
    VALUES ($1, 'Pre-Existing Org', 'OWNER', '7777');
  `, [orgId]);

  const salt5 = nodeCrypto.randomBytes(16).toString('hex');
  const key5 = nodeCrypto.scryptSync('password123', salt5, 64).toString('hex');
  const hash5 = `scrypt:${salt5}:${key5}`;

  await db.query(`
    INSERT INTO users (id, organization_id, email, password_hash, role, is_active)
    VALUES ($1, $2, 'preexisting@owner.com', $3, 'OWNER', true);
  `, [userId, orgId, hash5]);

  // Nueva invitación que trae otro company_id ('8888')
  await db.query(`
    INSERT INTO circular_offers (token_hash, circular_ref, shipowner_company_id, shipowner_name, shipowner_email, status)
    VALUES ('hash_pre_7777', 'CIRC-PRE-1', '8888', 'Pre Owner', 'preexisting@owner.com', 'INVITED');
  `);

  const loginReq = new Request('http://localhost/api/v1/owner/auth/login', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({
      email: 'preexisting@owner.com',
      password: 'password123',
      role: 'OWNER',
    }),
  });

  const loginRes = await authHandler(loginReq, {});
  const loginData = await loginRes.json();
  assert.equal(loginRes.status, 200);

  // Comprobar que en organizations sigue siendo '7777' (no sobrescrito)
  const orgCheck = await db.query('SELECT linked_company_id FROM organizations WHERE id = $1;', [orgId]);
  assert.equal(orgCheck.rows[0].linked_company_id, '7777', 'linked_company_id no debe ser sobrescrito');
});

// ---------------------------------------------------------------------------
// TEST 6: Verificación de NO exportación de config = { path: ... }
// ---------------------------------------------------------------------------
test('6. Verificación de seguridad de arquitectura: ninguna función Netlify exporta config = { path: ... }', () => {
  const filesToCheck = [
    './netlify/functions/owner-auth.ts',
    './netlify/functions/owner-fleet.ts',
    './netlify/functions/owner-positions.ts',
    './netlify/functions/owner-pol-radar.ts',
    './netlify/functions/charterer-portal.ts',
    './netlify/functions/charterer-kyc-onboarding.ts',
    './netlify/functions/_shared/owner-fleet-sync.ts',
  ];

  for (const relPath of filesToCheck) {
    const fullPath = path.resolve(relPath);
    const content = readFileSync(fullPath, 'utf8');
    assert.doesNotMatch(
      content,
      /export\s+const\s+config\s*:\s*Config\s*=\s*\{\s*path/i,
      `El archivo ${relPath} no debe exportar config = { path: ... }`
    );
    assert.doesNotMatch(
      content,
      /export\s+const\s+config\s*=\s*\{\s*path/i,
      `El archivo ${relPath} no debe exportar config = { path: ... }`
    );
  }
});

// ---------------------------------------------------------------------------
// TEST 7: Caso real de Neon (shipowner_company_id NULL, resolución por maritime_companies)
// ---------------------------------------------------------------------------
test('7. Caso real de Neon: invitación en circular_offers con shipowner_company_id: null y shipowner_name: ARKLOW SHIPPING ULC + fila en maritime_companies (id: 4040) + 10 buques en vessels_master -> al registrarse resuelve linked_company_id = 4040 y sincroniza los 10 buques exactos', async () => {
  const db = await setupTestDb();

  // Fila en maritime_companies (ID #4040)
  await db.query(`
    INSERT INTO maritime_companies (id, company_name, normalized_name, domain, desk_email)
    VALUES (4040, 'ARKLOW SHIPPING ULC', 'arklow shipping ulc', 'arklow.ie', 'chartering@arklow.ie');
  `);

  // 10 buques reales en vessels_master asignados a owner_company_id = 4040
  for (let i = 1; i <= 10; i++) {
    await db.query(`
      INSERT INTO vessels_master (
        imo_number, vessel_name, dwt, vessel_type, draft_meters, flag, year_built,
        owner_company_id, owner_manager
      ) VALUES (
        $1, $2, $3, 'General Cargo', 6.8, 'IE', 2020,
        4040, 'ARKLOW SHIPPING ULC'
      );
    `, [9850000 + i, `ARKLOW REAL ${i}`, 6000 + i * 200]);
  }

  // Invitación real de bróker en circular_offers: shipowner_company_id es NULL, pero contiene shipowner_name asignado por el bróker
  await db.query(`
    INSERT INTO circular_offers (
      token_hash, circular_ref, shipowner_company_id, shipowner_name, shipowner_email, status
    ) VALUES (
      'token_neon_real_hash_1', 'CIRC-REAL-NEON-88', NULL, 'ARKLOW SHIPPING ULC', 'ops@arklow.ie', 'INVITED'
    );
  `);

  // Registro del armador con ops@arklow.ie
  const regReq = new Request('http://localhost/api/v1/owner/auth/register', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({
      email: 'ops@arklow.ie',
      password: 'password123',
      role: 'OWNER',
      company_name: 'Naviera Temporal Registrada',
    }),
  });

  const regRes = await authHandler(regReq, {});
  const regData = await regRes.json();

  assert.equal(regRes.status, 200);
  assert.equal(regData.success, true);
  assert.equal(regData.synced_vessels_count, 10, 'Debe sincronizar exactamente 10 buques resolviendo company_id 4040');

  // Comprobar que en organizations se guardó linked_company_id = '4040'
  const orgDb = await db.query('SELECT linked_company_id FROM organizations WHERE id = $1;', [regData.organization.id]);
  assert.equal(orgDb.rows[0].linked_company_id, '4040', 'Debe persistir linked_company_id 4040 resuelto desde maritime_companies');

  // Comprobar que Torre de Control muestra los 10 buques reales
  const fleetReq = new Request('http://localhost/api/v1/owner/fleet', {
    method: 'GET',
    headers: {
      'Authorization': `Bearer ${regData.user.id}`,
      'x-user-id': regData.user.id,
    },
  });
  const fleetRes = await fleetHandler(fleetReq, {});
  const fleetData = await fleetRes.json();

  assert.equal(fleetRes.status, 200);
  assert.equal(fleetData.fleet.length, 10);
  assert.ok(fleetData.fleet.every((v) => v.vesselName.startsWith('ARKLOW REAL ')));
});

// ---------------------------------------------------------------------------
// TEST 8: Verificación de public/_redirects
// ---------------------------------------------------------------------------
test('8. Verificación de public/_redirects: contiene las 4 rutas /api/v1/owner/fleet y /api/v1/owner/positions estrictamente ANTES de /api/*', () => {
  const redirectsPath = path.resolve('./public/_redirects');
  const content = readFileSync(redirectsPath, 'utf8');

  const requiredRoutes = [
    '/api/v1/owner/fleet /.netlify/functions/owner-fleet 200!',
    '/api/v1/owner/fleet/* /.netlify/functions/owner-fleet 200!',
    '/api/v1/owner/positions /.netlify/functions/owner-positions 200!',
    '/api/v1/owner/positions/* /.netlify/functions/owner-positions 200!',
    '/api/v1/owner/pol-radar /.netlify/functions/owner-pol-radar 200!',
    '/api/v1/owner/pol-radar/* /.netlify/functions/owner-pol-radar 200!',
    '/api/v1/charterer/kyc-onboarding /.netlify/functions/charterer-kyc-onboarding 200!',
    '/api/v1/charterer /.netlify/functions/charterer-portal 200!',
    '/api/v1/charterer/* /.netlify/functions/charterer-portal 200!',
  ];

  for (const route of requiredRoutes) {
    assert.ok(content.includes(route), `public/_redirects debe contener la regla: ${route}`);
  }

  // Verificar que todas las 4 rutas aparecen estrictamente ANTES del fallback general /api/*
  const catchAllIndex = content.indexOf('/api/*');
  assert.ok(catchAllIndex > -1, 'public/_redirects debe contener /api/*');

  for (const route of requiredRoutes) {
    const routeIndex = content.indexOf(route);
    assert.ok(
      routeIndex > -1 && routeIndex < catchAllIndex,
      `La regla ${route} debe estar estrictamente ANTES de /api/*`
    );
  }
});

// ---------------------------------------------------------------------------
// TEST 9: Priorización de ficha con flota real ante duplicados en maritime_companies (caso Neon id: 36506 vs 4040)
// ---------------------------------------------------------------------------
test('9. Priorización de ficha con flota real ante duplicados en maritime_companies: id 36506/36507 (fleet_count=0) vs id 4040 (fleet_count=39) resuelve 4040 y sincroniza 10 buques', async () => {
  const db = await setupTestDb();

  // Insertar filas duplicadas en maritime_companies, reproduciendo la situación real de Neon
  await db.query(`
    INSERT INTO maritime_companies (id, company_name, normalized_name, domain, fleet_count)
    VALUES
      (36506, 'Arklow Shipping ULC', 'arklow shipping ulc', 'arklow.ie', 0),
      (36507, 'ARKLOW SHIPPING ULC', 'arklow shipping ulc', 'arklow.ie', 0),
      (36508, 'ARKLOW SHIPPING ULC', 'arklow shipping ulc', 'arklow.ie', 0),
      (4040, 'ARKLOW SHIPPING ULC', 'arklow shipping ulc', 'arklow.ie', 39);
  `);

  // Insertar 10 buques en vessels_master vinculados a owner_company_id = 4040
  for (let i = 1; i <= 10; i++) {
    await db.query(`
      INSERT INTO vessels_master (
        imo_number, vessel_name, dwt, vessel_type, draft_meters, flag, year_built,
        owner_company_id, owner_manager
      ) VALUES (
        $1, $2, $3, 'General Cargo', 6.8, 'IE', 2021,
        4040, 'ARKLOW SHIPPING ULC'
      );
    `, [9860000 + i, `ARKLOW DUPLICATE TEST ${i}`, 7000 + i * 100]);
  }

  // Invitación en circular_offers con shipowner_company_id = NULL y shipowner_name = 'ARKLOW SHIPPING ULC'
  await db.query(`
    INSERT INTO circular_offers (
      token_hash, circular_ref, shipowner_company_id, shipowner_name, shipowner_email, status
    ) VALUES (
      'token_dup_test_hash', 'CIRC-DUP-4040', NULL, 'ARKLOW SHIPPING ULC', 'fleet.director@arklow.ie', 'INVITED'
    );
  `);

  // Verificar resolución directa con resolveVerifiedCompanyFromInvites
  const directResolved = await resolveVerifiedCompanyFromInvites(db, 'fleet.director@arklow.ie', 'CIRC-DUP-4040');
  assert.equal(directResolved.verifiedCompanyId, '4040', 'resolveVerifiedCompanyFromInvites debe priorizar id 4040 sobre 36506/36507');

  // Registro del usuario
  const regReq = new Request('http://localhost/api/v1/owner/auth/register', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({
      email: 'fleet.director@arklow.ie',
      password: 'password123',
      role: 'OWNER',
      company_name: 'Naviera Libre en Formulario',
    }),
  });

  const regRes = await authHandler(regReq, {});
  const regData = await regRes.json();

  assert.equal(regRes.status, 200);
  assert.equal(regData.success, true);
  assert.equal(regData.organization.linked_company_id, '4040', 'organizations.linked_company_id debe ser 4040 y NUNCA 36506');
  assert.equal(regData.synced_vessels_count, 10, 'Debe sincronizar los 10 buques asociados a company_id 4040');

  // Consulta de Torre de Control (/api/v1/owner/fleet)
  const fleetReq = new Request('http://localhost/api/v1/owner/fleet', {
    method: 'GET',
    headers: {
      'Authorization': `Bearer ${regData.user.id}`,
      'x-user-id': regData.user.id,
    },
  });

  const fleetRes = await fleetHandler(fleetReq, {});
  const fleetData = await fleetRes.json();

  assert.equal(fleetRes.status, 200);
  assert.equal(fleetData.success, true);
  assert.equal(fleetData.fleet.length, 10, 'Torre de Control debe devolver los 10 buques');
  assert.ok(fleetData.fleet.every((v) => v.vesselName.startsWith('ARKLOW DUPLICATE TEST ')));

  // También probar auto-resolución directa en Torre de Control cuando positions.length === 0 y linked_company_id era NULL
  const org2Id = '77777777-7777-4777-a777-777777777777';
  const user2Id = '88888888-8888-4888-a888-888888888888';
  await db.query(`
    INSERT INTO organizations (id, name, org_type, linked_company_id)
    VALUES ($1, 'Direct Tower Org', 'OWNER', NULL);
  `, [org2Id]);

  await db.query(`
    INSERT INTO users (id, organization_id, email, password_hash, role, is_active)
    VALUES ($1, $2, 'direct.tower@arklow.ie', 'scrypt:salt:dummy', 'OWNER', true);
  `, [user2Id, org2Id]);

  await db.query(`
    INSERT INTO circular_offers (token_hash, circular_ref, shipowner_company_id, shipowner_name, shipowner_email, status)
    VALUES ('token_direct_tower_hash', 'CIRC-DIRECT-TOWER', NULL, 'ARKLOW SHIPPING ULC', 'direct.tower@arklow.ie', 'INVITED');
  `);

  const directFleetReq = new Request('http://localhost/api/v1/owner/fleet', {
    method: 'GET',
    headers: {
      'Authorization': `Bearer ${user2Id}`,
      'x-user-id': user2Id,
    },
  });

  const directFleetRes = await fleetHandler(directFleetReq, {});
  const directFleetData = await directFleetRes.json();

  assert.equal(directFleetRes.status, 200);
  assert.equal(directFleetData.fleet.length, 10, 'Torre de Control debe auto-resolver y sincronizar la flota en primera entrada');

  const org2Check = await db.query('SELECT linked_company_id FROM organizations WHERE id = $1;', [org2Id]);
  assert.equal(org2Check.rows[0].linked_company_id, '4040', 'organizations.linked_company_id debe ser auto-persistido con 4040');
});

// ---------------------------------------------------------------------------
// TEST 10: Eliminación de fuga a Naviera Atlántico Sur SL en login + autocuración
// ---------------------------------------------------------------------------
test('10. Eliminación de fuga a Naviera Atlántico Sur SL en login + autocuración de linked_company_id obsoleto (36506 -> 4040)', async () => {
  const db = await setupTestDb();

  // 1. Insertar cuenta demo/seed 'Naviera Atlántico Sur SL' en la BD
  const DEMO_OWNER_ORG_ID = '821aee12-9e1b-4f12-a123-55f04ce8e999';
  const DEMO_OWNER_USER_ID = '22222222-2222-2222-2222-222222222222';
  await db.query(`
    INSERT INTO organizations (id, name, org_type, subscription_status, vetting_status)
    VALUES ($1, 'Naviera Atlántico Sur SL', 'OWNER', 'ACTIVE', 'VERIFIED');
  `, [DEMO_OWNER_ORG_ID]);

  await db.query(`
    INSERT INTO users (id, organization_id, email, password_hash, full_name, role, is_active)
    VALUES ($1, $2, 'owner@atlanticosur.com', 'scrypt:salt:demo', 'Cap. Fernando Morales (Armador)', 'OWNER', true);
  `, [DEMO_OWNER_USER_ID, DEMO_OWNER_ORG_ID]);

  // Insertar 6 buques demo para Naviera Atlántico Sur SL
  for (let d = 1; d <= 6; d++) {
    await db.query(`
      INSERT INTO owner_vessel_positions (
        id, organization_id, imo_number, open_port, open_date, commercial_status, public_zone_label
      ) VALUES (
        $1, $2, $3, 'Ceuta', '2026-12-25', 'OPEN', 'Demo Med Zone'
      );
    `, [`demo-pos-${d}`, DEMO_OWNER_ORG_ID, `910000${d}`]);
  }

  // 2. Insertar registros en maritime_companies: ID 36506 (fleet_count = 0) e ID 4040 (fleet_count = 39)
  await db.query(`
    INSERT INTO maritime_companies (id, company_name, normalized_name, domain, fleet_count)
    VALUES
      (36506, 'ARKLOW SHIPPING ULC', 'arklow shipping ulc', 'chartercorepro.com', 0),
      (4040, 'ARKLOW SHIPPING ULC', 'arklow shipping ulc', 'chartercorepro.com', 39);
  `);

  // 3. Insertar 10 buques reales en vessels_master para owner_company_id = 4040
  for (let i = 1; i <= 10; i++) {
    await db.query(`
      INSERT INTO vessels_master (
        imo_number, vessel_name, dwt, vessel_type, draft_meters, flag, year_built,
        owner_company_id, owner_manager
      ) VALUES (
        $1, $2, $3, 'General Cargo', 6.8, 'IE', 2022,
        4040, 'ARKLOW SHIPPING ULC'
      );
    `, [9880000 + i, `ARKLOW VOYAGER ${i}`, 8500]);
  }

  // 4. Crear usuario real en Neon con linked_company_id obsoleto '36506' (0 buques)
  const realOrgId = '99999999-9999-4999-a999-999999999999';
  const realUserId = 'aaaaaaaa-aaaa-4aaa-aaaa-aaaaaaaaaaaa';
  await db.query(`
    INSERT INTO organizations (id, name, org_type, linked_company_id, subscription_status)
    VALUES ($1, 'ARKLOW SHIPPING ULC', 'OWNER', '36506', 'TRIAL');
  `, [realOrgId]);

  const salt10 = nodeCrypto.randomBytes(16).toString('hex');
  const key10 = nodeCrypto.scryptSync('password123', salt10, 64).toString('hex');
  const hash10 = `scrypt:${salt10}:${key10}`;

  await db.query(`
    INSERT INTO users (id, organization_id, email, password_hash, full_name, role, is_active)
    VALUES ($1, $2, 'prueba.arklow1@chartercorepro.com', $3, 'Arklow User Real', 'OWNER', true);
  `, [realUserId, realOrgId, hash10]);

  // Invitación verificada en circular_offers para este email
  await db.query(`
    INSERT INTO circular_offers (token_hash, circular_ref, shipowner_company_id, shipowner_name, shipowner_email, status)
    VALUES ('token_arklow_real_1', 'CIRC-ARKLOW-REAL', NULL, 'ARKLOW SHIPPING ULC', 'prueba.arklow1@chartercorepro.com', 'INVITED');
  `);

  // 5. Iniciar sesión con prueba.arklow1@chartercorepro.com
  const loginReq = new Request('http://localhost/api/v1/owner/auth/login', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({
      email: 'prueba.arklow1@chartercorepro.com',
      password: 'password123',
      role: 'OWNER',
    }),
  });

  const loginRes = await authHandler(loginReq, {});
  const loginData = await loginRes.json();

  assert.equal(loginRes.status, 200);
  assert.equal(loginData.success, true);
  assert.equal(loginData.organization.name, 'ARKLOW SHIPPING ULC', 'NUNCA debe devolver Naviera Atlántico Sur SL');
  assert.equal(loginData.organization.id, realOrgId, 'Debe corresponder a la organización real del usuario');
  assert.equal(loginData.organization.linked_company_id, '4040', 'Debe autocurar linked_company_id obsoleto 36506 a 4040');
  assert.equal(loginData.synced_vessels_count, 10, 'Debe sincronizar los 10 buques reales');

  // 6. Consultar Torre de Control (/api/v1/owner/fleet) como el usuario autenticado
  const fleetReq = new Request('http://localhost/api/v1/owner/fleet', {
    method: 'GET',
    headers: {
      'Authorization': `Bearer ${realUserId}`,
      'x-user-id': realUserId,
    },
  });

  const fleetRes = await fleetHandler(fleetReq, {});
  const fleetData = await fleetRes.json();

  assert.equal(fleetRes.status, 200);
  assert.equal(fleetData.success, true);
  assert.equal(fleetData.organizationId, realOrgId);
  assert.equal(fleetData.fleet.length, 10, 'Torre de Control debe mostrar 10 buques');
  assert.ok(fleetData.fleet.every((v) => v.vesselName.startsWith('ARKLOW VOYAGER ')));

  // Verificar que NO existe ningún buque de Naviera Atlántico Sur SL en la flota del usuario
  assert.ok(!fleetData.fleet.some((v) => ['KRISTELLA', 'PAWNEE'].includes(v.vesselName)));

  // 7. En modo demo, un x-user-id inexistente/obsoleto resuelve la cuenta demo correspondiente con HTTP 200 y NUNCA cae en ARKLOW SHIPPING ULC
  const fakeUserReq = new Request('http://localhost/api/v1/owner/fleet', {
    method: 'GET',
    headers: {
      'x-user-id': '00000000-0000-0000-0000-000000000000',
      'Authorization': 'Bearer 00000000-0000-0000-0000-000000000000',
      'x-role': 'OWNER',
    },
  });

  const fakeUserRes = await fleetHandler(fakeUserReq, {});
  assert.equal(fakeUserRes.status, 200, 'Un candidateId obsoleto en modo demo resuelve DEMO_OWNER_ORG_ID con 200 OK');
  const fakeUserData = await fakeUserRes.json();
  assert.equal(fakeUserData.organizationId, DEMO_OWNER_ORG_ID, 'Debe resolver DEMO_OWNER_ORG_ID');
  assert.notEqual(fakeUserData.organizationId, realOrgId, 'NUNCA debe devolver ARKLOW SHIPPING ULC');
  assert.ok(!fakeUserData.fleet.some((v) => v.vesselName.startsWith('ARKLOW VOYAGER ')), 'NUNCA debe devolver buques de ARKLOW');

  // 8. Verificar que una petición sin Authorization, sin x-user-id y sin cookie (solo x-role: OWNER o nada)
  // resuelve la cuenta demo correspondiente y NUNCA devuelve ARKLOW SHIPPING ULC ni ninguno de sus 10 buques reales
  const unauthRoleReq = new Request('http://localhost/api/v1/owner/fleet', {
    method: 'GET',
    headers: {
      'x-role': 'OWNER',
    },
  });
  const unauthRoleRes = await fleetHandler(unauthRoleReq, {});
  const unauthRoleData = await unauthRoleRes.json().catch(() => ({}));
  assert.equal(unauthRoleRes.status, 200);
  assert.equal(unauthRoleData.organizationId, DEMO_OWNER_ORG_ID, 'Debe resolver DEMO_OWNER_ORG_ID');
  assert.notEqual(unauthRoleData.organizationId, realOrgId, 'Petición sin auth no debe devolver org de cliente real');
  assert.notEqual(unauthRoleData.organization?.name, 'ARKLOW SHIPPING ULC');
  assert.ok(
    !(unauthRoleData.fleet || []).some((v) => v.vesselName.startsWith('ARKLOW VOYAGER ')),
    'Petición sin auth no debe contener ningún buque de ARKLOW'
  );

  const emptyReq = new Request('http://localhost/api/v1/owner/fleet', {
    method: 'GET',
  });
  const emptyRes = await fleetHandler(emptyReq, {});
  const emptyData = await emptyRes.json().catch(() => ({}));
  assert.equal(emptyRes.status, 200);
  assert.equal(emptyData.organizationId, DEMO_OWNER_ORG_ID);
  assert.notEqual(emptyData.organizationId, realOrgId);
  assert.notEqual(emptyData.organization?.name, 'ARKLOW SHIPPING ULC');
  assert.ok(
    !(emptyData.fleet || []).some((v) => v.vesselName.startsWith('ARKLOW VOYAGER ')),
    'Petición vacía no debe contener buques de ARKLOW'
  );
});

// ---------------------------------------------------------------------------
// TEST 11: Modo Demo 1-Clic: x-role SUPER_ADMIN, OWNER y CHARTERER responden 200 OK
// ---------------------------------------------------------------------------
test('11. Modo Demo 1-Clic: x-role SUPER_ADMIN, OWNER y CHARTERER responden 200 OK sin fuga de datos reales', async () => {
  const db = await setupTestDb();

  const ADMIN_ORG_ID = '710ffd09-8d0f-4a04-9c61-68f04ce8e868';
  const SUPER_ADMIN_USER_ID = '11111111-1111-1111-1111-111111111111';
  const DEMO_OWNER_ORG_ID = '821aee12-9e1b-4f12-a123-55f04ce8e999';
  const DEMO_CHARTERER_ORG_ID = '932bff23-0f2c-5a23-b234-66a15de9f111';
  const REAL_CLIENT_ORG_ID = 'real-client-org-1234';

  await db.query(`
    INSERT INTO organizations (id, name, org_type, subscription_status, vetting_status)
    VALUES 
      ($1, 'Rodahmar Maritime Operations SL', 'ADMIN', 'ACTIVE', 'VERIFIED'),
      ($2, 'Naviera Atlántico Sur SL', 'OWNER', 'ACTIVE', 'VERIFIED'),
      ($3, 'Glencore Agriculture B.V.', 'CHARTERER', 'ACTIVE', 'VERIFIED'),
      ($4, 'Cliente Confidencial Real SA', 'OWNER', 'ACTIVE', 'VERIFIED')
    ON CONFLICT (id) DO NOTHING;
  `, [ADMIN_ORG_ID, DEMO_OWNER_ORG_ID, DEMO_CHARTERER_ORG_ID, REAL_CLIENT_ORG_ID]);

  await db.query(`
    INSERT INTO users (id, organization_id, email, password_hash, full_name, role, is_active)
    VALUES 
      ($1, $2, 'admin@rodahmar.com', 'scrypt:admin', 'Rodahmar Super Admin', 'SUPER_ADMIN', true),
      ('user-demo-own', $3, 'owner@atlanticosur.com', 'scrypt:demo', 'Armador Demo', 'OWNER', true),
      ('user-demo-chr', $4, 'charterer@glencore.com', 'scrypt:demo', 'Fletador Demo', 'CHARTERER', true),
      ('user-real-client', $5, 'real@client.com', 'scrypt:real', 'Cliente Real Confidencial', 'OWNER', true)
    ON CONFLICT (id) DO NOTHING;
  `, [SUPER_ADMIN_USER_ID, ADMIN_ORG_ID, DEMO_OWNER_ORG_ID, DEMO_CHARTERER_ORG_ID, REAL_CLIENT_ORG_ID]);

  // Insertar un buque del cliente real para verificar que jamás se fuga en modo demo
  await db.query(`
    INSERT INTO vessels_master (imo_number, vessel_name, dwt, vessel_type, draft_meters, owner_company_id)
    VALUES (9999991, 'BUQUE CONFIDENCIAL REAL', 35000, 'Bulk Carrier', 10.2, 8888);
  `);
  await db.query(`
    INSERT INTO owner_vessel_positions (id, organization_id, imo_number, open_port, open_date, commercial_status)
    VALUES ('pos-real-confidential', $1, 9999991, 'Rotterdam', '2026-12-30', 'OPEN');
  `, [REAL_CLIENT_ORG_ID]);

  // a) Modo demo x-role: SUPER_ADMIN responde HTTP 200 en /api/v1/owner/auth/me y /api/v1/owner/fleet
  const demoAdminMeReq = new Request('http://localhost/api/v1/owner/auth/me', {
    method: 'GET',
    headers: { 'x-role': 'SUPER_ADMIN' },
  });
  const demoAdminMeRes = await authHandler(demoAdminMeReq, {});
  const demoAdminMeData = await demoAdminMeRes.json();
  assert.equal(demoAdminMeRes.status, 200, 'x-role: SUPER_ADMIN en modo demo debe responder HTTP 200');
  assert.equal(demoAdminMeData.success, true);
  assert.equal(demoAdminMeData.user.role, 'SUPER_ADMIN');

  const demoAdminFleetReq = new Request('http://localhost/api/v1/owner/fleet', {
    method: 'GET',
    headers: { 'x-role': 'SUPER_ADMIN' },
  });
  const demoAdminFleetRes = await fleetHandler(demoAdminFleetReq, {});
  const demoAdminFleetData = await demoAdminFleetRes.json();
  assert.equal(demoAdminFleetRes.status, 200, 'x-role: SUPER_ADMIN en modo demo debe responder HTTP 200 en /fleet');
  assert.equal(demoAdminFleetData.success, true);
  assert.ok(!demoAdminFleetData.fleet.some((v) => v.vesselName === 'BUQUE CONFIDENCIAL REAL'));

  // b) Modo demo x-role: OWNER responde HTTP 200 devolviendo DEMO_OWNER_ORG_ID y NUNCA datos reales
  const demoOwnerFleetReq = new Request('http://localhost/api/v1/owner/fleet', {
    method: 'GET',
    headers: { 'x-role': 'OWNER' },
  });
  const demoOwnerFleetRes = await fleetHandler(demoOwnerFleetReq, {});
  const demoOwnerFleetData = await demoOwnerFleetRes.json();
  assert.equal(demoOwnerFleetRes.status, 200, 'x-role: OWNER en modo demo debe responder HTTP 200');
  assert.equal(demoOwnerFleetData.success, true);
  assert.equal(demoOwnerFleetData.organizationId, DEMO_OWNER_ORG_ID);
  assert.notEqual(demoOwnerFleetData.organizationId, REAL_CLIENT_ORG_ID);
  assert.ok(!demoOwnerFleetData.fleet.some((v) => v.vesselName === 'BUQUE CONFIDENCIAL REAL'));

  // c) Modo demo x-role: CHARTERER responde HTTP 200 en /api/v1/owner/auth/me
  const demoChrReq = new Request('http://localhost/api/v1/owner/auth/me', {
    method: 'GET',
    headers: { 'x-role': 'CHARTERER' },
  });
  const demoChrRes = await authHandler(demoChrReq, {});
  const demoChrData = await demoChrRes.json();
  assert.equal(demoChrRes.status, 200, 'x-role: CHARTERER en modo demo debe responder HTTP 200');
  assert.equal(demoChrData.success, true);
  assert.equal(demoChrData.user.role, 'CHARTERER');
  assert.equal(demoChrData.organization.id, DEMO_CHARTERER_ORG_ID);
  assert.notEqual(demoChrData.organization.id, REAL_CLIENT_ORG_ID);

  // d) Si se desactiva explícitamente el modo demo (DISABLE_DEMO_FALLBACK='true'), las peticiones sin credenciales responden 401
  process.env.DISABLE_DEMO_FALLBACK = 'true';
  try {
    const disabledDemoReq = new Request('http://localhost/api/v1/owner/fleet', {
      method: 'GET',
      headers: { 'x-role': 'OWNER' },
    });
    const disabledDemoRes = await fleetHandler(disabledDemoReq, {});
    assert.equal(disabledDemoRes.status, 401, 'Con DISABLE_DEMO_FALLBACK=true debe responder 401');
  } finally {
    delete process.env.DISABLE_DEMO_FALLBACK;
  }
});

// ---------------------------------------------------------------------------
// TEST 12: Normalización de razones sociales internacionales y no-colisión
// ---------------------------------------------------------------------------
test('12. Normalización de razón social internacional (CNAN MED SPA -> CNAN MED con variantes) sin colisionar con CNAN EL DJAZAIR', () => {
  // Variantes de CNAN MED
  assert.equal(normalizeCompanyName('CNAN MED SPA'), 'CNAN MED');
  assert.equal(normalizeCompanyName('CNAN-MED'), 'CNAN MED');
  assert.equal(normalizeCompanyName('CNAN MED S.P.A.'), 'CNAN MED');
  assert.equal(normalizeCompanyName('CNAN MED S.P.A'), 'CNAN MED');
  assert.equal(normalizeCompanyName('CNAN-MED SPA'), 'CNAN MED');
  assert.equal(normalizeCompanyName('cnan med spa'), 'CNAN MED');
  assert.equal(normalizeCompanyName('CNAN_MED_S.P.A.'), 'CNAN MED');

  // Razón social hermana independiente
  assert.equal(normalizeCompanyName('CNAN EL DJAZAIR'), 'CNAN EL DJAZAIR');

  // Verificación estricta de NO colisión
  assert.notEqual(
    normalizeCompanyName('CNAN MED SPA'),
    normalizeCompanyName('CNAN EL DJAZAIR'),
    'CNAN MED SPA jamás debe colisionar con la empresa hermana CNAN EL DJAZAIR'
  );

  // Verificación de sufijos legales internacionales adicionales
  assert.equal(normalizeCompanyName('TOTAL ENERGIES SARL'), 'TOTAL ENERGIES');
  assert.equal(normalizeCompanyName('CMA CGM SAS'), 'CMA CGM');
  assert.equal(normalizeCompanyName('MEDITERRANEAN SHIPPING COMPANY SRL'), 'MEDITERRANEAN SHIPPING');
  assert.equal(normalizeCompanyName('NAVIERA ATLANTICO SUR SL'), 'NAVIERA ATLANTICO SUR');
  assert.equal(normalizeCompanyName('NAVIERA DEL NORTE S.L.'), 'NAVIERA DEL NORTE');
  assert.equal(normalizeCompanyName('ARKLOW SHIPPING ULC'), 'ARKLOW SHIPPING');
  assert.equal(normalizeCompanyName('NORDEN AS'), 'NORDEN');
  assert.equal(normalizeCompanyName('MAERSK LINE A/S'), 'MAERSK LINE');
  assert.equal(normalizeCompanyName('OLDENDORFF CARRIERS GMBH'), 'OLDENDORFF CARRIERS');
  assert.equal(normalizeCompanyName('VOPAK B.V.'), 'VOPAK');
  assert.equal(normalizeCompanyName('GLENCORE PLC'), 'GLENCORE');
  assert.equal(normalizeCompanyName('HAPAG-LLOYD AG'), 'HAPAG LLOYD');
});

// ---------------------------------------------------------------------------
// TEST 13: Disparo idempotente de autolink bajo demanda en /fleet (0 buques)
// ---------------------------------------------------------------------------
test('13. Disparo idempotente de autolink bajo demanda en GET /api/v1/owner/fleet para CNAN MED SPA con 0 buques iniciales', async () => {
  const db = await setupTestDb();

  // 1. Insertar las 5 unidades reales de CNAN MED SPA en vessels_master (owner_company_id = 1173)
  const cnanVessels = [
    { imo: 9760615, name: 'TAMANRASSET', type: 'CONTAINER SHIP', dwt: 23354 },
    { imo: 9845051, name: 'CIRTA', type: 'CONTAINER SHIP', dwt: 22970 },
    { imo: 9845063, name: 'DJANET', type: 'Container Ship', dwt: 22700 },
    { imo: 9685085, name: 'TITTERI', type: 'GENERAL CARGO', dwt: 11815 },
    { imo: 9393230, name: 'GOURAYA', type: 'GENERAL CARGO', dwt: 9822 },
  ];

  for (const v of cnanVessels) {
    await db.query(`
      INSERT INTO vessels_master (
        imo_number, vessel_name, dwt, vessel_type, draft_meters, flag, year_built,
        owner_company_id, owner_manager
      ) VALUES (
        $1, $2, $3, $4, 8.5, 'DZ', 2017, 1173, 'CNAN MED SPA'
      );
    `, [v.imo, v.name, v.dwt, v.type]);
  }

  // 2. Insertar buques de la empresa hermana CNAN EL DJAZAIR (owner_company_id = 3183)
  for (let i = 1; i <= 3; i++) {
    await db.query(`
      INSERT INTO vessels_master (
        imo_number, vessel_name, dwt, vessel_type, draft_meters, flag, year_built,
        owner_company_id, owner_manager
      ) VALUES (
        $1, $2, 12000, 'Bulk Carrier', 7.5, 'DZ', 2015, 3183, 'CNAN EL DJAZAIR'
      );
    `, [9500000 + i, `CNAN EL DJAZAIR ${i}`]);
  }

  // 3. Fichas en maritime_companies
  await db.query(`
    INSERT INTO maritime_companies (id, company_name, normalized_name, domain, fleet_count)
    VALUES
      (1173, 'CNAN MED SPA', 'CNAN MED SPA', 'cnanmed.dz', 5),
      (3183, 'CNAN EL DJAZAIR', 'CNAN EL DJAZAIR', 'cnaneldjazair.dz', 3);
  `);

  // 4. Crear organización y usuario CNAN MED SPA con 0 buques y linked_company_id = null
  const cnanOrgId = 'ba243bc0-aca2-4a25-a82a-7d0dacbe9968';
  const cnanUserId = '66539101-0324-4241-85d9-a7705149cba8';

  await db.query(`
    INSERT INTO organizations (id, name, org_type, linked_company_id, subscription_status, vetting_status)
    VALUES ($1, 'CNAN MED SPA', 'OWNER', NULL, 'TRIAL', 'PENDING');
  `, [cnanOrgId]);

  const saltCnan = nodeCrypto.randomBytes(16).toString('hex');
  const keyCnan = nodeCrypto.scryptSync('password123', saltCnan, 64).toString('hex');
  const hashCnan = `scrypt:${saltCnan}:${keyCnan}`;

  await db.query(`
    INSERT INTO users (id, organization_id, email, password_hash, full_name, role, is_active)
    VALUES ($1, $2, 'prueba.cnanmed1@chartercorepro.com', $3, 'CNAN MED SPA Operaciones', 'OWNER', true);
  `, [cnanUserId, cnanOrgId, hashCnan]);

  // Verificar estado inicial: 0 buques en owner_vessel_positions
  const initPositions = await db.query('SELECT COUNT(*)::integer AS total FROM owner_vessel_positions WHERE organization_id = $1;', [cnanOrgId]);
  assert.equal(initPositions.rows[0].total, 0, 'Inicialmente la organización tiene 0 buques');

  // 5. PRIMERA LLAMADA: GET /api/v1/owner/fleet dispara el autolink bajo demanda
  const fleetReq1 = new Request('http://localhost/api/v1/owner/fleet', {
    method: 'GET',
    headers: {
      'Authorization': `Bearer ${cnanUserId}`,
      'x-user-id': cnanUserId,
    },
  });

  const fleetRes1 = await fleetHandler(fleetReq1, {});
  const fleetData1 = await fleetRes1.json();

  assert.equal(fleetRes1.status, 200);
  assert.equal(fleetData1.success, true);
  assert.equal(fleetData1.fleet.length, 5, 'Debe devolver los 5 buques de CNAN MED SPA sin excluir por tipo de buque');

  const returnedNames = fleetData1.fleet.map((v) => v.vesselName).sort();
  assert.deepEqual(
    returnedNames,
    ['CIRTA', 'DJANET', 'GOURAYA', 'TAMANRASSET', 'TITTERI'].sort(),
    'Deben coincidir exactamente los 5 buques de CNAN MED SPA'
  );

  // Verificar que NO absorbió ningún buque de la empresa hermana CNAN EL DJAZAIR
  assert.ok(
    !fleetData1.fleet.some((v) => v.vesselName.includes('EL DJAZAIR')),
    'No debe absorber buques de la empresa hermana CNAN EL DJAZAIR'
  );

  // Verificar persistencia de linked_company_id = '1173'
  const orgAfter = await db.query('SELECT linked_company_id FROM organizations WHERE id = $1;', [cnanOrgId]);
  assert.equal(orgAfter.rows[0].linked_company_id, '1173', 'Debe persistir linked_company_id 1173');

  // Verificar que owner_vessel_positions contiene exactamente 5 registros
  const posAfter1 = await db.query('SELECT COUNT(*)::integer AS total FROM owner_vessel_positions WHERE organization_id = $1;', [cnanOrgId]);
  assert.equal(posAfter1.rows[0].total, 5, 'owner_vessel_positions debe tener 5 buques');

  // 6. SEGUNDA LLAMADA: Idempotencia estricta sin duplicar buques
  const fleetReq2 = new Request('http://localhost/api/v1/owner/fleet', {
    method: 'GET',
    headers: {
      'Authorization': `Bearer ${cnanUserId}`,
      'x-user-id': cnanUserId,
    },
  });

  const fleetRes2 = await fleetHandler(fleetReq2, {});
  const fleetData2 = await fleetRes2.json();

  assert.equal(fleetRes2.status, 200);
  assert.equal(fleetData2.fleet.length, 5, 'La segunda llamada debe devolver exactamente los mismos 5 buques');

  const posAfter2 = await db.query('SELECT COUNT(*)::integer AS total FROM owner_vessel_positions WHERE organization_id = $1;', [cnanOrgId]);
  assert.equal(posAfter2.rows[0].total, 5, 'La segunda llamada no debe duplicar buques en la base de datos');
});

// ---------------------------------------------------------------------------
// TEST 14: Anti-suplantación estricta: intruso@gmail.com (0 buques) vs prueba.cnanmed1@chartercorepro.com (5 buques)
// ---------------------------------------------------------------------------
test('14. Anti-suplantación estricta por razón social: intruso@gmail.com obtiene 0 buques y linked_company_id = null; prueba.cnanmed1@chartercorepro.com obtiene 5 buques', async () => {
  const db = await setupTestDb();

  // 1. Ficha en maritime_companies para CNAN MED SPA
  await db.query(`
    INSERT INTO maritime_companies (id, company_name, normalized_name, domain, fleet_count, desk_email)
    VALUES (1173, 'CNAN MED SPA', 'CNAN MED SPA', 'cnanmed.dz', 5, 'commercial@cnanmed.dz');
  `);

  // 2. 5 buques en vessels_master vinculados a company_id = 1173
  const cnanVessels = [
    { imo: 9760615, name: 'TAMANRASSET', type: 'CONTAINER SHIP', dwt: 23354 },
    { imo: 9845051, name: 'CIRTA', type: 'CONTAINER SHIP', dwt: 22970 },
    { imo: 9845063, name: 'DJANET', type: 'Container Ship', dwt: 22700 },
    { imo: 9685085, name: 'TITTERI', type: 'GENERAL CARGO', dwt: 11815 },
    { imo: 9393230, name: 'GOURAYA', type: 'GENERAL CARGO', dwt: 9822 },
  ];

  for (const v of cnanVessels) {
    await db.query(`
      INSERT INTO vessels_master (
        imo_number, vessel_name, dwt, vessel_type, draft_meters, flag, year_built,
        owner_company_id, owner_manager
      ) VALUES (
        $1, $2, $3, $4, 8.5, 'DZ', 2017, 1173, 'CNAN MED SPA'
      );
    `, [v.imo, v.name, v.dwt, v.type]);
  }

  // 3. Intruso con correo público intenta registrarse indicando company_name: 'CNAN MED SPA' -> HTTP 403 IMPERSONATION_BLOCKED
  const intrusoReq = new Request('http://localhost/api/v1/owner/auth/register', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({
      email: 'intruso@gmail.com',
      password: 'password123',
      role: 'OWNER',
      company_name: 'CNAN MED SPA',
    }),
  });

  const intrusoRes = await authHandler(intrusoReq, {});
  const intrusoData = await intrusoRes.json();

  assert.equal(intrusoRes.status, 403, 'Intruso con correo público debe recibir HTTP 403 Forbidden');
  assert.equal(intrusoData.success, false);
  assert.equal(intrusoData.code, 'IMPERSONATION_BLOCKED');
  assert.ok(intrusoData.error.includes('suplantar a una empresa registrada'));

  // Comprobar que en la base de datos no se creó ni usuario ni organización para el intruso
  const uCountIntruso = await db.query('SELECT COUNT(*)::integer AS total FROM users WHERE email = $1;', ['intruso@gmail.com']);
  assert.equal(uCountIntruso.rows[0].total, 0, 'No debe crearse ningún usuario para el intruso');
  const oCountIntruso = await db.query('SELECT COUNT(*)::integer AS total FROM organizations WHERE name = $1;', ['CNAN MED SPA']);
  assert.equal(oCountIntruso.rows[0].total, 0, 'No debe crearse ninguna organización para el intruso');

  // 4. Usuario autorizado en dominio de plataforma (@chartercorepro.com) se registra indicando company_name: 'CNAN MED SPA'
  const legitimateReq = new Request('http://localhost/api/v1/owner/auth/register', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({
      email: 'prueba.cnanmed1@chartercorepro.com',
      password: 'password123',
      role: 'OWNER',
      company_name: 'CNAN MED SPA',
    }),
  });

  const legitimateRes = await authHandler(legitimateReq, {});
  const legitimateData = await legitimateRes.json();

  assert.equal(legitimateRes.status, 200);
  assert.equal(legitimateData.success, true);
  assert.equal(legitimateData.synced_vessels_count, 5, 'Cuenta autorizada en plataforma debe sincronizar los 5 buques');
  assert.equal(legitimateData.organization.linked_company_id, '1173', 'linked_company_id debe ser 1173');

  const legitOrgId = legitimateData.organization.id;
  const legitUserId = legitimateData.user.id;

  // Consulta a Torre de Control
  const legitFleetReq = new Request('http://localhost/api/v1/owner/fleet', {
    method: 'GET',
    headers: {
      'Authorization': `Bearer ${legitUserId}`,
      'x-user-id': legitUserId,
    },
  });

  const legitFleetRes = await fleetHandler(legitFleetReq, {});
  const legitFleetData = await legitFleetRes.json();

  assert.equal(legitFleetRes.status, 200);
  assert.equal(legitFleetData.fleet.length, 5, 'Torre de Control debe mostrar los 5 buques para la cuenta autorizada');

  const legitPositions = await db.query('SELECT COUNT(*)::integer AS total FROM owner_vessel_positions WHERE organization_id = $1;', [legitOrgId]);
  assert.equal(legitPositions.rows[0].total, 5, 'Deben existir exactamente 5 posiciones en la base de datos para la cuenta autorizada');
});

// ---------------------------------------------------------------------------
// TEST 15: Esquema mínimo en maritime_companies sin normalized_name ni domain
// ---------------------------------------------------------------------------
test('15. Esquema mínimo en maritime_companies sin normalized_name ni domain: CNAN MED SPA resuelve id = 1173 y sincroniza 5 buques sin undefined_column', async () => {
  const db = await setupTestDb();

  // Recrear maritime_companies estrictamente con esquema mínimo (sin normalized_name, domain ni fleet_count)
  await db.query(`DROP TABLE IF EXISTS maritime_companies CASCADE;`);
  await db.query(`
    CREATE TABLE maritime_companies (
      id integer PRIMARY KEY,
      company_name text NOT NULL,
      desk_email text,
      website text
    );
  `);

  // Insertar fila para CNAN MED SPA usando website en lugar de domain
  await db.query(`
    INSERT INTO maritime_companies (id, company_name, desk_email, website)
    VALUES (1173, 'CNAN MED SPA', 'commercial@cnanmed.dz', 'https://cnanmed.dz');
  `);

  // 5 buques en vessels_master vinculados a company_id = 1173
  const cnanVessels = [
    { imo: 9760615, name: 'TAMANRASSET', type: 'CONTAINER SHIP', dwt: 23354 },
    { imo: 9845051, name: 'CIRTA', type: 'CONTAINER SHIP', dwt: 22970 },
    { imo: 9845063, name: 'DJANET', type: 'Container Ship', dwt: 22700 },
    { imo: 9685085, name: 'TITTERI', type: 'GENERAL CARGO', dwt: 11815 },
    { imo: 9393230, name: 'GOURAYA', type: 'GENERAL CARGO', dwt: 9822 },
  ];

  for (const v of cnanVessels) {
    await db.query(`
      INSERT INTO vessels_master (
        imo_number, vessel_name, dwt, vessel_type, draft_meters, flag, year_built,
        owner_company_id, owner_manager
      ) VALUES (
        $1, $2, $3, $4, 8.5, 'DZ', 2017, 1173, 'CNAN MED SPA'
      );
    `, [v.imo, v.name, v.dwt, v.type]);
  }

  // Registro con correo de plataforma y empresa CNAN MED SPA
  const regReq = new Request('http://localhost/api/v1/owner/auth/register', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({
      email: 'prueba.cnanmed1@chartercorepro.com',
      password: 'password123',
      role: 'OWNER',
      company_name: 'CNAN MED SPA',
    }),
  });

  const regRes = await authHandler(regReq, {});
  const regData = await regRes.json();

  assert.equal(regRes.status, 200);
  assert.equal(regData.success, true);
  assert.equal(regData.synced_vessels_count, 5, 'Debe sincronizar 5 buques con esquema mínimo');
  assert.equal(regData.organization.linked_company_id, '1173');

  const orgId = regData.organization.id;
  const userId = regData.user.id;

  // Consulta a Torre de Control y verificación de sync_diagnostics
  const fleetReq = new Request('http://localhost/api/v1/owner/fleet', {
    method: 'GET',
    headers: {
      'Authorization': `Bearer ${userId}`,
      'x-user-id': userId,
    },
  });

  const fleetRes = await fleetHandler(fleetReq, {});
  const fleetData = await fleetRes.json();

  assert.equal(fleetRes.status, 200);
  assert.equal(fleetData.success, true);
  assert.equal(fleetData.fleet.length, 5, 'Torre de Control debe devolver los 5 buques');
  assert.ok(fleetData.sync_diagnostics, 'Debe incluir sync_diagnostics');
  assert.equal(fleetData.sync_diagnostics.linked_company_id, '1173');
  assert.equal(fleetData.sync_diagnostics.last_error, null, 'No debe haber errores SQL');

  // Comprobar que en la base de datos se persistieron exactamente las 5 posiciones
  const posCheck = await db.query('SELECT COUNT(*)::integer AS total FROM owner_vessel_positions WHERE organization_id = $1;', [orgId]);
  assert.equal(posCheck.rows[0].total, 5);
});

// ---------------------------------------------------------------------------
// TEST 16: Blindaje Anti-suplantación: test.intruso.cnan99@gmail.com como CNAN MED SPA o CNAN-MED -> HTTP 403 IMPERSONATION_BLOCKED
// ---------------------------------------------------------------------------
test('16. Blindaje Anti-suplantación: test.intruso.cnan99@gmail.com intentando registrarse como CNAN MED SPA o CNAN-MED recibe HTTP 403 IMPERSONATION_BLOCKED y no crea registros en users ni organizations', async () => {
  const db = await setupTestDb();

  // Ficha en maritime_companies para CNAN MED SPA
  await db.query(`
    INSERT INTO maritime_companies (id, company_name, normalized_name, domain, fleet_count, desk_email)
    VALUES (1173, 'CNAN MED SPA', 'CNAN MED SPA', 'cnanmed.dz', 5, 'commercial@cnanmed.dz');
  `);

  // Intento A: test.intruso.cnan99@gmail.com con company_name: 'CNAN MED SPA'
  const reqA = new Request('http://localhost/api/v1/owner/auth/register', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({
      email: 'test.intruso.cnan99@gmail.com',
      password: 'password123',
      role: 'OWNER',
      company_name: 'CNAN MED SPA',
    }),
  });

  const resA = await authHandler(reqA, {});
  const dataA = await resA.json();

  assert.equal(resA.status, 403, 'Debe devolver HTTP 403 Forbidden');
  assert.equal(dataA.success, false);
  assert.equal(dataA.code, 'IMPERSONATION_BLOCKED');
  assert.equal(
    dataA.error,
    'Acceso denegado: Estás intentando entrar en una suite profesional protegida intentando suplantar a una empresa registrada. El alta requiere correo corporativo verificado o invitación oficial (Magic Link).'
  );

  // Verificar que NO se creó ningún registro en users ni organizations
  const usersA = await db.query('SELECT COUNT(*)::integer AS total FROM users WHERE email = $1;', ['test.intruso.cnan99@gmail.com']);
  assert.equal(usersA.rows[0].total, 0, 'No debe crearse ningún registro en users');
  const orgsA = await db.query('SELECT COUNT(*)::integer AS total FROM organizations WHERE name ILIKE $1;', ['%CNAN%']);
  assert.equal(orgsA.rows[0].total, 0, 'No debe crearse ningún registro en organizations');

  // Intento B: test.intruso.cnan99@gmail.com con variante normalizada company_name: 'CNAN-MED'
  const reqB = new Request('http://localhost/api/v1/owner/auth/register', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({
      email: 'test.intruso.cnan99@gmail.com',
      password: 'password123',
      role: 'OWNER',
      company_name: 'CNAN-MED',
    }),
  });

  const resB = await authHandler(reqB, {});
  const dataB = await resB.json();

  assert.equal(resB.status, 403, 'Debe devolver HTTP 403 Forbidden para la variante CNAN-MED');
  assert.equal(dataB.success, false);
  assert.equal(dataB.code, 'IMPERSONATION_BLOCKED');
  assert.equal(
    dataB.error,
    'Acceso denegado: Estás intentando entrar en una suite profesional protegida intentando suplantar a una empresa registrada. El alta requiere correo corporativo verificado o invitación oficial (Magic Link).'
  );

  const usersB = await db.query('SELECT COUNT(*)::integer AS total FROM users WHERE email = $1;', ['test.intruso.cnan99@gmail.com']);
  assert.equal(usersB.rows[0].total, 0);
  const orgsB = await db.query('SELECT COUNT(*)::integer AS total FROM organizations WHERE name ILIKE $1;', ['%CNAN%']);
  assert.equal(orgsB.rows[0].total, 0);

  // Intento C: Otros dominios públicos no autorizados (@hotmail.com, @protonmail.com)
  for (const fakeEmail of ['imposter@hotmail.com', 'stealth@protonmail.com', 'intruder@yahoo.com']) {
    const reqPub = new Request('http://localhost/api/v1/owner/auth/register', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        email: fakeEmail,
        password: 'password123',
        role: 'OWNER',
        company_name: 'CNAN MED SPA',
      }),
    });
    const resPub = await authHandler(reqPub, {});
    const dataPub = await resPub.json();
    assert.equal(resPub.status, 403);
    assert.equal(dataPub.code, 'IMPERSONATION_BLOCKED');
  }
});

// ---------------------------------------------------------------------------
// TEST 17: Manejo limpio de organizations_name_key (23505 -> HTTP 409) sin exponer Postgres raw
// ---------------------------------------------------------------------------
test('17. Manejo limpio de organizations_name_key: duplicar organizations.name desde origen no bloqueado devuelve HTTP 409 sin exponer unique constraint ni organizations_name_key', async () => {
  const db = await setupTestDb();

  // Añadir restricción UNIQUE organizations_name_key
  await db.query('ALTER TABLE organizations ADD CONSTRAINT organizations_name_key UNIQUE (name);');

  // Primer registro legítimo
  const regReq1 = new Request('http://localhost/api/v1/owner/auth/register', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({
      email: 'founder@transmed-iberica.com',
      password: 'password123',
      role: 'OWNER',
      company_name: 'Transmediterranea Iberica SL',
    }),
  });

  const regRes1 = await authHandler(regReq1, {});
  const regData1 = await regRes1.json();
  assert.equal(regRes1.status, 200);
  assert.equal(regData1.success, true);

  // Segundo registro con MISMO company_name desde otro usuario legítimo (mismo dominio corporativo)
  const regReq2 = new Request('http://localhost/api/v1/owner/auth/register', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({
      email: 'operations@transmed-iberica.com',
      password: 'password123',
      role: 'OWNER',
      company_name: 'Transmediterranea Iberica SL',
    }),
  });

  const regRes2 = await authHandler(regReq2, {});
  const regData2 = await regRes2.json();

  assert.equal(regRes2.status, 409, 'Debe devolver HTTP 409 Conflict');
  assert.equal(regData2.success, false);
  assert.equal(
    regData2.error,
    'Esta empresa ya está registrada en SeaCharter Core PRO. Inicia sesión con tu cuenta corporativa o solicita acceso al administrador de tu organización.'
  );

  // NUNCA exponer mensajes crudos de PostgreSQL
  const rawBody = JSON.stringify(regData2);
  assert.equal(rawBody.includes('unique constraint'), false, 'No debe exponer "unique constraint"');
  assert.equal(rawBody.includes('organizations_name_key'), false, 'No debe exponer "organizations_name_key"');
  assert.equal(rawBody.includes('duplicate key value'), false, 'No debe exponer "duplicate key value"');
  assert.equal(rawBody.includes('23505'), false, 'No debe exponer código 23505');
});

// ---------------------------------------------------------------------------
// TEST 18: Registro legítimo de empresa nueva y cuenta @chartercorepro.com devuelve 200
// ---------------------------------------------------------------------------
test('18. Registro legítimo: empresa nueva y cuenta @chartercorepro.com devuelven 200 OK', async () => {
  const db = await setupTestDb();

  // Ficha en maritime_companies para CNAN MED SPA
  await db.query(`
    INSERT INTO maritime_companies (id, company_name, normalized_name, domain, fleet_count, desk_email)
    VALUES (1173, 'CNAN MED SPA', 'CNAN MED SPA', 'cnanmed.dz', 5, 'commercial@cnanmed.dz');
  `);

  // Caso A: Registro con cuenta @chartercorepro.com para CNAN MED SPA
  const reqPlatform = new Request('http://localhost/api/v1/owner/auth/register', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({
      email: 'chartering.test@chartercorepro.com',
      password: 'password123',
      role: 'OWNER',
      company_name: 'CNAN MED SPA',
    }),
  });

  const resPlatform = await authHandler(reqPlatform, {});
  const dataPlatform = await resPlatform.json();

  assert.equal(resPlatform.status, 200, 'Cuenta @chartercorepro.com debe registrarse con 200 OK');
  assert.equal(dataPlatform.success, true);
  assert.equal(dataPlatform.organization.linked_company_id, '1173');

  // Caso B: Registro de una empresa completamente nueva
  const reqNew = new Request('http://localhost/api/v1/owner/auth/register', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({
      email: 'contacto@navieranuevaescandinavia.no',
      password: 'password123',
      role: 'OWNER',
      company_name: 'Naviera Nueva Escandinavia AS',
    }),
  });

  const resNew = await authHandler(reqNew, {});
  const dataNew = await resNew.json();

  assert.equal(resNew.status, 200, 'Empresa nueva debe registrarse con 200 OK');
  assert.equal(dataNew.success, true);
  assert.equal(dataNew.organization.name, 'Naviera Nueva Escandinavia AS');
});
