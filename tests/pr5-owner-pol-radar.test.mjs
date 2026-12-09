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

const dbModule = loadTs('./db/index.ts');
const { setTestPool } = dbModule;
const authHelper = loadTs('./netlify/functions/_shared/owner-auth-helper.ts');
const polRadarModule = loadTs('./netlify/functions/owner-pol-radar.ts');
const { queryPolRadar, classifyReadiness, default: radarHandler } = polRadarModule;

// ---------------------------------------------------------------------------
// 1. Inactivation of Demo Seeds & Neutral Fallbacks
// ---------------------------------------------------------------------------
test('1. ensureSeedData is disabled by default when ENABLE_DEMO_SEED is not set', async () => {
  const originalEnv = process.env.ENABLE_DEMO_SEED;
  try {
    delete process.env.ENABLE_DEMO_SEED;
    const mockPool = {
      query: async () => {
        throw new Error('pool.query should not be called when demo seed is disabled');
      }
    };
    const result = await authHelper.ensureSeedData(mockPool);
    assert.equal(result, false, 'ensureSeedData must return false when disabled');
  } finally {
    if (originalEnv !== undefined) {
      process.env.ENABLE_DEMO_SEED = originalEnv;
    }
  }
});

test('2. extractOwnerSession does not fall back to demo org when ENABLE_DEMO_SEED is unset and no session is provided', async () => {
  const originalEnv = process.env.ENABLE_DEMO_SEED;
  try {
    delete process.env.ENABLE_DEMO_SEED;
    const req = new Request('https://example.com/api/v1/owner/fleet');
    const session = await authHelper.extractOwnerSession(req);
    // When demo is disabled, if there are active users in DB it returns real user, but never DEMO_OWNER_USER_ID or DEMO_OWNER_ORG_ID
    if (session) {
      assert.notEqual(session.userId, authHelper.DEMO_OWNER_USER_ID, 'Must not return demo user ID');
      assert.notEqual(session.organizationId, authHelper.DEMO_OWNER_ORG_ID, 'Must not return demo org ID');
    }
  } finally {
    if (originalEnv !== undefined) {
      process.env.ENABLE_DEMO_SEED = originalEnv;
    }
  }
});

test('3. No demo fallback strings exist in owner inquiries backend', () => {
  const inquiriesCode = readFileSync(path.resolve('./netlify/functions/owner-inquiries.ts'), 'utf8');
  assert.equal(inquiriesCode.includes('Naviera Atlántico Sur SL'), false, 'Naviera Atlántico Sur SL must be removed');
  assert.equal(inquiriesCode.includes('Glencore'), false, 'Glencore must be removed');
});

// ---------------------------------------------------------------------------
// 2. Database Safety Guard Verification
// ---------------------------------------------------------------------------
test('4. db/index.ts guard blocks mutation queries in test environment when ALLOW_LIVE_DB_TESTS is unset', async () => {
  const dbModule = loadTs('./db/index.ts');
  const pool = dbModule.getPool();

  const originalAllow = process.env.ALLOW_LIVE_DB_TESTS;
  delete process.env.ALLOW_LIVE_DB_TESTS;

  try {
    await assert.rejects(
      async () => {
        await pool.query('INSERT INTO maritime_companies (company_name) VALUES ($1)', ['Test Company']);
      },
      /SAFETY_GUARD/,
      'Mutation queries to live database must be blocked by safety guard'
    );
  } finally {
    if (originalAllow !== undefined) {
      process.env.ALLOW_LIVE_DB_TESTS = originalAllow;
    }
  }
});

// ---------------------------------------------------------------------------
// 3. Unit Test: classifyReadiness
// ---------------------------------------------------------------------------
test('5. classifyReadiness correctly maps the 4 readiness categories', () => {
  // 1. PORTAL_OWNER
  const portalOwner = classifyReadiness({ portal_position_id: 'pos-123', desk_email: 'some@email.com' });
  assert.equal(portalOwner, 'PORTAL_OWNER');

  // 2. CRM_EMAIL_READY
  const crmEmail = classifyReadiness({ desk_email: 'chartering@fleet.com', mc_company_name: 'Fleet SA' });
  assert.equal(crmEmail, 'CRM_EMAIL_READY');

  const crmWhatsapp = classifyReadiness({ whatsapp_phone: '+34600112233', mc_company_name: 'Fleet SA' });
  assert.equal(crmWhatsapp, 'CRM_EMAIL_READY');

  // 3. CRM_OWNER_NO_EMAIL
  const crmNoEmail = classifyReadiness({ mc_company_name: 'Fleet Without Email', owner_manager: 'Fleet Manager' });
  assert.equal(crmNoEmail, 'CRM_OWNER_NO_EMAIL');

  // 4. UNLINKED
  const unlinked1 = classifyReadiness({});
  assert.equal(unlinked1, 'UNLINKED');

  const unlinkedUnknownManager = classifyReadiness({ owner_manager: 'UNKNOWN' });
  assert.equal(unlinkedUnknownManager, 'UNLINKED');
});

// ---------------------------------------------------------------------------
// 4. In-Memory PGlite Integration Test for Real POL Radar
// ---------------------------------------------------------------------------
test('6. Real POL Radar queries PGlite in-memory, calculates distances, and categorizes readiness', async () => {
  const pglite = new PGlite();

  // Create minimal schema matching production using exec() for multi-statement DDL
  await pglite.exec(`
    CREATE TABLE ports_master (
      id serial PRIMARY KEY,
      unlocode text,
      port_name text,
      country_code text,
      lat numeric,
      lon numeric,
      berth_draft_m numeric
    );

    CREATE TABLE maritime_companies (
      id serial PRIMARY KEY,
      company_name text,
      desk_email text,
      fallback_email text,
      phone text,
      whatsapp_phone text,
      contact_person text,
      country_code text,
      company_role text,
      status text
    );

    CREATE TABLE vessels_master (
      id serial PRIMARY KEY,
      imo_number bigint,
      mmsi bigint,
      vessel_name text,
      vessel_type text,
      dwt numeric,
      draft_meters numeric,
      has_gears boolean,
      flag text,
      service_speed_knots numeric,
      latitude numeric,
      longitude numeric,
      last_port text,
      current_destination text,
      owner_manager text,
      owner_company_id integer,
      status text,
      audit_status text,
      fecha_ultima_actualizacion timestamptz DEFAULT now(),
      detected_at timestamptz DEFAULT now(),
      updated_at timestamptz DEFAULT now()
    );

    CREATE TABLE ais_vessels (
      mmsi text,
      imo_number text,
      vessel_name text,
      latitude numeric,
      longitude numeric,
      speed numeric,
      service_speed_knots numeric,
      destination text,
      draught text,
      navigational_status text,
      last_seen_at timestamptz,
      updated_at timestamptz DEFAULT now()
    );

    CREATE TABLE organizations (
      id text PRIMARY KEY,
      name text,
      legal_name text,
      org_type text
    );

    CREATE TABLE users (
      id text PRIMARY KEY,
      email text,
      organization_id text,
      role text,
      is_active boolean
    );

    CREATE TABLE owner_vessel_positions (
      id text PRIMARY KEY,
      imo_number text,
      open_port text,
      open_date date,
      commercial_status text,
      organization_id text,
      updated_at timestamptz DEFAULT now()
    );
  `);

  // Insert Port: Algeciras (ESALG, lat 36.13, lon -5.44)
  await pglite.exec(`
    INSERT INTO ports_master (unlocode, port_name, country_code, lat, lon, berth_draft_m)
    VALUES ('ESALG', 'Algeciras', 'ES', 36.13, -5.44, 14.5);
  `);

  // Insert Companies
  await pglite.exec(`
    INSERT INTO maritime_companies (id, company_name, desk_email, fallback_email, phone, whatsapp_phone)
    VALUES
      (101, 'Atlas Bulk Carriers', 'chartering@atlasbulk.com', null, '+34600100100', '+34600100100'),
      (102, 'Iberian Dry Cargo SA', null, null, '+34600200200', null);
  `);

  // Insert Owner Portal Organization & Active User
  await pglite.exec(`
    INSERT INTO organizations (id, name, org_type)
    VALUES ('org-portal-1', 'Naviera Real Hispanica', 'OWNER');

    INSERT INTO users (id, email, organization_id, role, is_active)
    VALUES ('user-portal-1', 'armador@realhispanica.com', 'org-portal-1', 'OWNER', true);

    INSERT INTO owner_vessel_positions (id, imo_number, open_port, commercial_status, organization_id)
    VALUES ('pos-v1', '9111111', 'Algeciras', 'OPEN', 'org-portal-1');
  `);

  // Insert Vessels
  // Vessel 1: Close to Algeciras (~2.5 NM) - Has Portal Position -> PORTAL_OWNER
  await pglite.exec(`
    INSERT INTO vessels_master (imo_number, vessel_name, vessel_type, dwt, draft_meters, service_speed_knots, latitude, longitude, status)
    VALUES (9111111, 'SEA PORTAL PRO', 'Handysize Bulk Carrier', 35000, 10.2, 12.0, 36.10, -5.40, 'ACTIVE');

    INSERT INTO vessels_master (imo_number, vessel_name, vessel_type, dwt, draft_meters, service_speed_knots, latitude, longitude, owner_company_id, status)
    VALUES (9222222, 'ATLAS TRADER', 'Supramax Bulk Carrier', 58000, 12.5, 13.0, 36.20, -5.30, 101, 'ACTIVE');

    INSERT INTO vessels_master (imo_number, vessel_name, vessel_type, dwt, draft_meters, service_speed_knots, latitude, longitude, owner_company_id, status)
    VALUES (9333333, 'IBERIAN STAR', 'Ultramax Bulk Carrier', 63000, 13.2, 12.5, 36.15, -5.50, 102, 'ACTIVE');

    INSERT INTO vessels_master (imo_number, vessel_name, vessel_type, dwt, draft_meters, service_speed_knots, latitude, longitude, status)
    VALUES (9444444, 'FREE SPIRIT', 'Panamax Bulk Carrier', 75000, 14.1, 11.5, 36.12, -5.42, 'ACTIVE');

    INSERT INTO vessels_master (imo_number, vessel_name, vessel_type, dwt, draft_meters, latitude, longitude, status)
    VALUES (9555555, 'DISCARDED ONE', 'Bulk Carrier', 40000, 10.0, 36.13, -5.44, 'DISCARDED');

    INSERT INTO vessels_master (imo_number, vessel_name, vessel_type, dwt, draft_meters, latitude, longitude, status)
    VALUES (9666666, 'ZERO ZERO VESSEL', 'Bulk Carrier', 45000, 10.5, 0, 0, 'ACTIVE');

    INSERT INTO vessels_master (imo_number, vessel_name, vessel_type, dwt, draft_meters, latitude, longitude, status)
    VALUES (9777777, 'FAR HORIZON', 'Capesize', 180000, 18.0, 10.0, 10.0, 'ACTIVE');
  `);

  // Run queryPolRadar around Algeciras (radius 350 NM)
  const result = await queryPolRadar({
    pol: 'ESALG',
    radiusNm: 350,
    poolOverride: pglite
  });

  assert.equal(result.success, true, 'Radar query must succeed');
  assert.equal(result.vessels.length, 4, 'Exactly 4 valid candidates within radius');

  // Verify vessels are ordered by distance_nm ASC
  for (let i = 0; i < result.vessels.length - 1; i++) {
    assert.ok(
      result.vessels[i].distance_nm <= result.vessels[i + 1].distance_nm,
      `Vessel ${i} must have distance <= vessel ${i + 1}`
    );
  }

  // Find candidate items
  const v1 = result.vessels.find((v) => String(v.imo_number) === '9111111');
  const v2 = result.vessels.find((v) => String(v.imo_number) === '9222222');
  const v3 = result.vessels.find((v) => String(v.imo_number) === '9333333');
  const v4 = result.vessels.find((v) => String(v.imo_number) === '9444444');

  assert.ok(v1, 'Vessel 1 must be present');
  assert.ok(v2, 'Vessel 2 must be present');
  assert.ok(v3, 'Vessel 3 must be present');
  assert.ok(v4, 'Vessel 4 must be present');

  // Verify Readiness Classification
  assert.equal(v1.dispatch_readiness, 'PORTAL_OWNER', 'Vessel 1 must be PORTAL_OWNER');
  assert.equal(v2.dispatch_readiness, 'CRM_EMAIL_READY', 'Vessel 2 must be CRM_EMAIL_READY');
  assert.equal(v2.desk_email, 'chartering@atlasbulk.com');
  assert.equal(v3.dispatch_readiness, 'CRM_OWNER_NO_EMAIL', 'Vessel 3 must be CRM_OWNER_NO_EMAIL');
  assert.equal(v4.dispatch_readiness, 'UNLINKED', 'Vessel 4 must be UNLINKED');

  // Verify ballast days & distance calculations
  assert.ok(v1.distance_nm > 0 && v1.distance_nm < 10, 'Distance should be ~2-3 NM');
  assert.ok(v1.ballast_days >= 0, 'Ballast days must be computed');

  // Verify summary counters
  assert.equal(result.summary.total_candidates, 4);
  assert.equal(result.summary.portal_owner_count, 1);
  assert.equal(result.summary.crm_email_ready_count, 1);
  assert.equal(result.summary.crm_owner_no_email_count, 1);
  assert.equal(result.summary.unlinked_count, 1);

  // Test strict radius filter: 5 NM (Vessel 2 at ~8 NM must be excluded)
  const resultTight = await queryPolRadar({
    lat: 36.13,
    lon: -5.44,
    radiusNm: 5,
    poolOverride: pglite
  });
  assert.equal(resultTight.success, true);
  assert.equal(resultTight.vessels.length, 3, 'Only 3 vessels within 5 NM');
  assert.equal(resultTight.vessels.some((v) => String(v.imo_number) === '9222222'), false);

  // Test direct query on ports table
  const portsRes = await pglite.query(`
    SELECT id, unlocode, port_name, country_code, lat, lon, berth_draft_m
    FROM ports_master
    WHERE port_name ILIKE $1 OR unlocode ILIKE $1
  `, ['%Alge%']);

  assert.equal(portsRes.rows.length, 1);
  assert.equal(portsRes.rows[0].unlocode, 'ESALG');
});

// ---------------------------------------------------------------------------
// 5. Extended PR5 Hardening Tests
// ---------------------------------------------------------------------------
test('7. Multiple rows in ais_vessels do not duplicate candidates (CTE DISTINCT ON deduplication)', async () => {
  const pglite = new PGlite();

  await pglite.exec(`
    CREATE TABLE ports_master (
      id serial PRIMARY KEY,
      unlocode text,
      port_name text,
      country_code text,
      lat numeric,
      lon numeric,
      berth_draft_m numeric
    );

    CREATE TABLE maritime_companies (
      id serial PRIMARY KEY,
      company_name text,
      desk_email text,
      fallback_email text,
      phone text,
      whatsapp_phone text,
      contact_person text,
      country_code text,
      company_role text,
      status text
    );

    CREATE TABLE vessels_master (
      id serial PRIMARY KEY,
      imo_number bigint,
      mmsi bigint,
      vessel_name text,
      vessel_type text,
      dwt numeric,
      draft_meters numeric,
      has_gears boolean,
      flag text,
      service_speed_knots numeric,
      latitude numeric,
      longitude numeric,
      last_port text,
      current_destination text,
      owner_manager text,
      owner_company_id integer,
      status text,
      audit_status text,
      fecha_ultima_actualizacion timestamptz DEFAULT now(),
      detected_at timestamptz DEFAULT now(),
      updated_at timestamptz DEFAULT now()
    );

    CREATE TABLE ais_vessels (
      mmsi text,
      imo_number text,
      vessel_name text,
      latitude numeric,
      longitude numeric,
      speed numeric,
      service_speed_knots numeric,
      destination text,
      draught text,
      navigational_status text,
      last_seen_at timestamptz,
      updated_at timestamptz DEFAULT now()
    );

    CREATE TABLE organizations (
      id text PRIMARY KEY,
      name text,
      legal_name text,
      org_type text
    );

    CREATE TABLE owner_vessel_positions (
      id text PRIMARY KEY,
      imo_number text,
      open_port text,
      open_date date,
      commercial_status text,
      organization_id text,
      updated_at timestamptz DEFAULT now()
    );
  `);

  await pglite.exec(`
    INSERT INTO ports_master (unlocode, port_name, country_code, lat, lon, berth_draft_m)
    VALUES ('ESALG', 'Algeciras', 'ES', 36.13, -5.44, 14.5);

    INSERT INTO vessels_master (id, imo_number, mmsi, vessel_name, vessel_type, dwt, draft_meters, service_speed_knots, latitude, longitude, status)
    VALUES (1, 9111111, 224001111, 'VESSEL DEDUP TEST', 'Bulk Carrier', 35000, 10.0, 12.0, 36.10, -5.40, 'ACTIVE');

    -- Insert 3 distinct historical AIS rows for the exact same vessel
    INSERT INTO ais_vessels (imo_number, mmsi, vessel_name, latitude, longitude, speed, destination, last_seen_at)
    VALUES
      ('9111111', '224001111', 'VESSEL DEDUP TEST', 36.10, -5.40, 11.8, 'ALGECIRAS', '2026-12-08 10:00:00Z'),
      ('9111111', '224001111', 'VESSEL DEDUP TEST', 36.11, -5.41, 12.2, 'ALGECIRAS', '2026-12-08 11:00:00Z'),
      ('9111111', '224001111', 'VESSEL DEDUP TEST', 36.12, -5.42, 12.5, 'ALGECIRAS', '2026-12-08 12:00:00Z');
  `);

  const res = await queryPolRadar({
    pol: 'ESALG',
    radiusNm: 100,
    poolOverride: pglite
  });

  assert.equal(res.success, true);
  assert.equal(res.vessels.length, 1, 'Candidate list must have exactly 1 vessel without cartesian duplication');
  assert.equal(res.vessels[0].imo_number, '9111111');
  assert.equal(res.vessels[0].speed_knots, 12.0); // service_speed_knots takes precedence or latest AIS
});

test('8. Vessel with imo_number = NULL and valid mmsi returns imo_number: null and fallback name', async () => {
  const pglite = new PGlite();

  await pglite.exec(`
    CREATE TABLE ports_master (
      id serial PRIMARY KEY,
      unlocode text,
      port_name text,
      country_code text,
      lat numeric,
      lon numeric,
      berth_draft_m numeric
    );

    CREATE TABLE maritime_companies (
      id serial PRIMARY KEY,
      company_name text,
      desk_email text,
      fallback_email text,
      phone text,
      whatsapp_phone text,
      contact_person text,
      country_code text,
      company_role text,
      status text
    );

    CREATE TABLE vessels_master (
      id serial PRIMARY KEY,
      imo_number bigint,
      mmsi bigint,
      vessel_name text,
      vessel_type text,
      dwt numeric,
      draft_meters numeric,
      has_gears boolean,
      flag text,
      service_speed_knots numeric,
      latitude numeric,
      longitude numeric,
      last_port text,
      current_destination text,
      owner_manager text,
      owner_company_id integer,
      status text,
      audit_status text,
      fecha_ultima_actualizacion timestamptz DEFAULT now(),
      detected_at timestamptz DEFAULT now(),
      updated_at timestamptz DEFAULT now()
    );

    CREATE TABLE ais_vessels (
      mmsi text,
      imo_number text,
      vessel_name text,
      latitude numeric,
      longitude numeric,
      speed numeric,
      service_speed_knots numeric,
      destination text,
      draught text,
      navigational_status text,
      last_seen_at timestamptz,
      updated_at timestamptz DEFAULT now()
    );

    CREATE TABLE organizations (
      id text PRIMARY KEY,
      name text,
      legal_name text,
      org_type text
    );

    CREATE TABLE owner_vessel_positions (
      id text PRIMARY KEY,
      imo_number text,
      open_port text,
      open_date date,
      commercial_status text,
      organization_id text,
      updated_at timestamptz DEFAULT now()
    );
  `);

  await pglite.exec(`
    INSERT INTO ports_master (unlocode, port_name, country_code, lat, lon, berth_draft_m)
    VALUES ('ESALG', 'Algeciras', 'ES', 36.13, -5.44, 14.5);

    -- Vessel without IMO, but with MMSI and no explicit vessel_name
    INSERT INTO vessels_master (id, imo_number, mmsi, vessel_name, vessel_type, dwt, draft_meters, service_speed_knots, latitude, longitude, status)
    VALUES (99, NULL, 224000111, NULL, 'General Cargo', 12000, 6.5, 11.0, 36.14, -5.42, 'ACTIVE');
  `);

  const res = await queryPolRadar({
    lat: 36.13,
    lon: -5.44,
    radiusNm: 50,
    poolOverride: pglite
  });

  assert.equal(res.success, true);
  assert.equal(res.vessels.length, 1);
  const v = res.vessels[0];

  assert.strictEqual(v.imo_number, null, 'imo_number must be strictly null (not string "null")');
  assert.equal(v.mmsi, '224000111');
  assert.equal(v.vessel_name, 'Buque MMSI 224000111', 'vessel_name must fallback to Buque MMSI <mmsi>');
});

test('9. Candidates return contact_email, owner_company_name, and speed_knots fields', async () => {
  const pglite = new PGlite();

  await pglite.exec(`
    CREATE TABLE ports_master (
      id serial PRIMARY KEY,
      unlocode text,
      port_name text,
      country_code text,
      lat numeric,
      lon numeric,
      berth_draft_m numeric
    );

    CREATE TABLE maritime_companies (
      id serial PRIMARY KEY,
      company_name text,
      desk_email text,
      fallback_email text,
      phone text,
      whatsapp_phone text,
      contact_person text,
      country_code text,
      company_role text,
      status text
    );

    CREATE TABLE vessels_master (
      id serial PRIMARY KEY,
      imo_number bigint,
      mmsi bigint,
      vessel_name text,
      vessel_type text,
      dwt numeric,
      draft_meters numeric,
      has_gears boolean,
      flag text,
      service_speed_knots numeric,
      latitude numeric,
      longitude numeric,
      last_port text,
      current_destination text,
      owner_manager text,
      owner_company_id integer,
      status text,
      audit_status text,
      fecha_ultima_actualizacion timestamptz DEFAULT now(),
      detected_at timestamptz DEFAULT now(),
      updated_at timestamptz DEFAULT now()
    );

    CREATE TABLE ais_vessels (
      mmsi text,
      imo_number text,
      vessel_name text,
      latitude numeric,
      longitude numeric,
      speed numeric,
      service_speed_knots numeric,
      destination text,
      draught text,
      navigational_status text,
      last_seen_at timestamptz,
      updated_at timestamptz DEFAULT now()
    );

    CREATE TABLE organizations (
      id text PRIMARY KEY,
      name text,
      legal_name text,
      org_type text
    );

    CREATE TABLE owner_vessel_positions (
      id text PRIMARY KEY,
      imo_number text,
      open_port text,
      open_date date,
      commercial_status text,
      organization_id text,
      updated_at timestamptz DEFAULT now()
    );
  `);

  await pglite.exec(`
    INSERT INTO ports_master (unlocode, port_name, country_code, lat, lon, berth_draft_m)
    VALUES ('ESALG', 'Algeciras', 'ES', 36.13, -5.44, 14.5);

    INSERT INTO maritime_companies (id, company_name, desk_email, fallback_email, phone, whatsapp_phone)
    VALUES (201, 'Naviera Mediterráneo SL', 'chartering@navmed.es', null, '+34912345678', '+34612345678');

    INSERT INTO vessels_master (id, imo_number, vessel_name, vessel_type, dwt, draft_meters, service_speed_knots, latitude, longitude, owner_company_id, status)
    VALUES (10, 9888888, 'MEDITERRANEAN LEADER', 'Supramax', 55000, 11.5, 13.5, 36.15, -5.40, 201, 'ACTIVE');
  `);

  const res = await queryPolRadar({
    pol: 'ESALG',
    radiusNm: 50,
    poolOverride: pglite
  });

  assert.equal(res.success, true);
  assert.equal(res.vessels.length, 1);
  const v = res.vessels[0];

  assert.equal(v.owner_company_name, 'Naviera Mediterráneo SL');
  assert.equal(v.owner_name, 'Naviera Mediterráneo SL');
  assert.equal(v.contact_email, 'chartering@navmed.es');
  assert.equal(v.contact_phone, '+34912345678');
  assert.equal(v.speed_knots, 13.5);
});

test('10. queryPolRadar accepts both lat/lon and polLat/polLon aliases interchangeably', async () => {
  const pglite = new PGlite();

  await pglite.exec(`
    CREATE TABLE ports_master (
      id serial PRIMARY KEY,
      unlocode text,
      port_name text,
      country_code text,
      lat numeric,
      lon numeric,
      berth_draft_m numeric
    );

    CREATE TABLE maritime_companies (
      id serial PRIMARY KEY,
      company_name text,
      desk_email text,
      fallback_email text,
      phone text,
      whatsapp_phone text,
      contact_person text,
      country_code text,
      company_role text,
      status text
    );

    CREATE TABLE vessels_master (
      id serial PRIMARY KEY,
      imo_number bigint,
      mmsi bigint,
      vessel_name text,
      vessel_type text,
      dwt numeric,
      draft_meters numeric,
      has_gears boolean,
      flag text,
      service_speed_knots numeric,
      latitude numeric,
      longitude numeric,
      last_port text,
      current_destination text,
      owner_manager text,
      owner_company_id integer,
      status text,
      audit_status text,
      fecha_ultima_actualizacion timestamptz DEFAULT now(),
      detected_at timestamptz DEFAULT now(),
      updated_at timestamptz DEFAULT now()
    );

    CREATE TABLE ais_vessels (
      mmsi text,
      imo_number text,
      vessel_name text,
      latitude numeric,
      longitude numeric,
      speed numeric,
      service_speed_knots numeric,
      destination text,
      draught text,
      navigational_status text,
      last_seen_at timestamptz,
      updated_at timestamptz DEFAULT now()
    );

    CREATE TABLE organizations (
      id text PRIMARY KEY,
      name text,
      legal_name text,
      org_type text
    );

    CREATE TABLE owner_vessel_positions (
      id text PRIMARY KEY,
      imo_number text,
      open_port text,
      open_date date,
      commercial_status text,
      organization_id text,
      updated_at timestamptz DEFAULT now()
    );
  `);

  await pglite.exec(`
    INSERT INTO vessels_master (id, imo_number, vessel_name, vessel_type, dwt, draft_meters, service_speed_knots, latitude, longitude, status)
    VALUES (1, 9123456, 'RADAR TESTER', 'Handy', 30000, 9.5, 12.0, 36.13, -5.44, 'ACTIVE');
  `);

  const res1 = await queryPolRadar({
    lat: 36.13,
    lon: -5.44,
    radiusNm: 100,
    poolOverride: pglite
  });

  const res2 = await queryPolRadar({
    polLat: 36.13,
    polLon: -5.44,
    radius: 100,
    poolOverride: pglite
  });

  assert.equal(res1.success, true);
  assert.equal(res2.success, true);
  assert.equal(res1.vessels.length, 1);
  assert.equal(res2.vessels.length, 1);
  assert.equal(res1.vessels[0].id, res2.vessels[0].id);
  assert.equal(res1.vessels[0].distance_nm, res2.vessels[0].distance_nm);
});

// ---------------------------------------------------------------------------
// 11. Anchored Vessel Detection (Speed = 0 and Destination = 'BEJAIA ANCH')
// ---------------------------------------------------------------------------
test('11. Anchored vessel with speed = 0 and destination = BEJAIA ANCH is identified as is_anchored: true', async () => {
  const pglite = new PGlite();

  await pglite.exec(`
    CREATE TABLE ports_master (
      id serial PRIMARY KEY,
      unlocode text,
      port_name text,
      country_code text,
      lat numeric,
      lon numeric,
      berth_draft_m numeric
    );

    CREATE TABLE maritime_companies (
      id serial PRIMARY KEY,
      company_name text,
      desk_email text,
      fallback_email text,
      phone text,
      whatsapp_phone text,
      contact_person text,
      country_code text,
      company_role text,
      status text
    );

    CREATE TABLE vessels_master (
      id serial PRIMARY KEY,
      imo_number bigint,
      mmsi bigint,
      vessel_name text,
      vessel_type text,
      dwt numeric,
      draft_meters numeric,
      has_gears boolean,
      flag text,
      service_speed_knots numeric,
      latitude numeric,
      longitude numeric,
      last_port text,
      current_destination text,
      owner_manager text,
      owner_company_id integer,
      status text,
      audit_status text,
      fecha_ultima_actualizacion timestamptz DEFAULT now(),
      detected_at timestamptz DEFAULT now(),
      updated_at timestamptz DEFAULT now()
    );

    CREATE TABLE ais_vessels (
      mmsi text,
      imo_number text,
      vessel_name text,
      latitude numeric,
      longitude numeric,
      speed numeric,
      service_speed_knots numeric,
      destination text,
      draught text,
      navigational_status text,
      last_seen_at timestamptz,
      updated_at timestamptz DEFAULT now()
    );

    CREATE TABLE organizations (
      id text PRIMARY KEY,
      name text,
      legal_name text,
      org_type text
    );

    CREATE TABLE owner_vessel_positions (
      id text PRIMARY KEY,
      imo_number text,
      open_port text,
      open_date date,
      commercial_status text,
      organization_id text,
      updated_at timestamptz DEFAULT now()
    );
  `);

  await pglite.exec(`
    INSERT INTO vessels_master (id, imo_number, vessel_name, vessel_type, dwt, draft_meters, service_speed_knots, latitude, longitude, status)
    VALUES (101, 9991112, 'BEJAIA STAR', 'Bulk Carrier', 35000, 10.0, 12.0, 36.75, 5.08, 'ACTIVE');

    INSERT INTO ais_vessels (imo_number, vessel_name, latitude, longitude, speed, destination, navigational_status, last_seen_at)
    VALUES ('9991112', 'BEJAIA STAR', 36.75, 5.08, 0, 'BEJAIA ANCH', '0', now());
  `);

  const res = await queryPolRadar({
    lat: 36.75,
    lon: 5.08,
    radiusNm: 50,
    poolOverride: pglite
  });

  assert.equal(res.success, true);
  assert.equal(res.vessels.length, 1);
  const vessel = res.vessels[0];
  assert.equal(vessel.imo_number, '9991112');
  assert.equal(vessel.current_speed_knots, 0);
  assert.equal(vessel.current_destination, 'BEJAIA ANCH');
  assert.equal(vessel.is_anchored, true, 'Vessel with speed = 0 and destination = BEJAIA ANCH must be is_anchored: true');
});

// ---------------------------------------------------------------------------
// 12. Role & Subscription Access Control Tests (GET /api/v1/owner/pol-radar)
// ---------------------------------------------------------------------------
test('12. Role-based access control and blind mode confidentiality on GET /api/v1/owner/pol-radar', async () => {
  const pglite = new PGlite();

  // Create isolated in-memory schema matching production
  await pglite.exec(`
    CREATE TABLE organizations (
      id text PRIMARY KEY,
      name text,
      legal_name text,
      org_type text,
      subscription_status text,
      trial_ends_at timestamptz,
      vetting_status text
    );

    CREATE TABLE users (
      id text PRIMARY KEY,
      organization_id text,
      email text,
      password_hash text,
      full_name text,
      role text,
      is_active boolean DEFAULT true
    );

    CREATE TABLE ports_master (
      id serial PRIMARY KEY,
      unlocode text,
      port_name text,
      country_code text,
      lat numeric,
      lon numeric,
      berth_draft_m numeric
    );

    CREATE TABLE maritime_companies (
      id serial PRIMARY KEY,
      company_name text,
      desk_email text,
      fallback_email text,
      phone text,
      whatsapp_phone text,
      contact_person text,
      country_code text,
      company_role text,
      status text
    );

    CREATE TABLE vessels_master (
      id serial PRIMARY KEY,
      imo_number bigint,
      mmsi bigint,
      vessel_name text,
      vessel_type text,
      dwt numeric,
      draft_meters numeric,
      has_gears boolean,
      flag text,
      service_speed_knots numeric,
      latitude numeric,
      longitude numeric,
      last_port text,
      current_destination text,
      owner_manager text,
      owner_company_id integer,
      status text,
      audit_status text,
      fecha_ultima_actualizacion timestamptz DEFAULT now(),
      detected_at timestamptz DEFAULT now(),
      updated_at timestamptz DEFAULT now()
    );

    CREATE TABLE ais_vessels (
      mmsi text,
      imo_number text,
      vessel_name text,
      latitude numeric,
      longitude numeric,
      speed numeric,
      service_speed_knots numeric,
      destination text,
      draught text,
      navigational_status text,
      last_seen_at timestamptz,
      updated_at timestamptz DEFAULT now()
    );

    CREATE TABLE owner_vessel_positions (
      id text PRIMARY KEY,
      imo_number text,
      open_port text,
      open_date date,
      commercial_status text,
      organization_id text,
      updated_at timestamptz DEFAULT now()
    );

    -- Port
    INSERT INTO ports_master (unlocode, port_name, country_code, lat, lon)
    VALUES ('ESALG', 'Algeciras', 'ES', 36.14, -5.45);

    -- Orgs
    INSERT INTO organizations (id, name, org_type, subscription_status)
    VALUES 
      ('710ffd09-8d0f-4a04-9c61-68f04ce8e868', 'Rodahmar Maritime Ops SL', 'SUPER_ADMIN', 'ACTIVE'),
      ('${authHelper.DEMO_OWNER_ORG_ID}', 'Naviera Atlántico Sur SL', 'OWNER', 'ACTIVE'),
      ('${authHelper.DEMO_CHARTERER_ORG_ID}', 'Charterer Active Ltd', 'CHARTERER', 'ACTIVE'),
      ('org-charterer-exp', 'Charterer Expired Ltd', 'CHARTERER', 'EXPIRED'),
      ('org-broker', 'Brokerage Corp', 'BROKER', 'ACTIVE');

    -- Users
    INSERT INTO users (id, organization_id, email, full_name, role, is_active)
    VALUES
      ('11111111-1111-1111-1111-111111111111', '710ffd09-8d0f-4a04-9c61-68f04ce8e868', 'admin@rodahmar.com', 'Rodahmar Admin', 'SUPER_ADMIN', true),
      ('22222222-2222-2222-2222-222222222222', '${authHelper.DEMO_OWNER_ORG_ID}', 'owner@atlanticosur.com', 'Owner User', 'OWNER', true),
      ('33333333-3333-3333-3333-333333333333', '${authHelper.DEMO_CHARTERER_ORG_ID}', 'charterer@active.com', 'Charterer Active', 'CHARTERER', true),
      ('44444444-4444-4444-4444-444444444444', 'org-charterer-exp', 'charterer@expired.com', 'Charterer Expired', 'CHARTERER', true),
      ('55555555-5555-5555-5555-555555555555', 'org-broker', 'broker@brokerage.com', 'Commercial Broker', 'BROKER', true);

    -- Maritime Company & Vessel
    INSERT INTO maritime_companies (id, company_name, desk_email, phone)
    VALUES (10, 'Iberian Shipping', 'ops@iberian.es', '+34600000000');

    INSERT INTO vessels_master (id, imo_number, mmsi, vessel_name, vessel_type, dwt, draft_meters, owner_company_id, owner_manager, status, audit_status, latitude, longitude)
    VALUES (1, 9876543, 224000111, 'MED BULKER', 'Bulk Carrier', 35000, 9.8, 10, 'Iberian Shipping', 'ACTIVE', 'VERIFIED', 36.20, -5.30);
  `);

  setTestPool(pglite);

  try {
    // Test A: Unauthenticated request without valid session credentials returns 401
    const reqUnauth = new Request('https://test.local/api/v1/owner/pol-radar?pol=ESALG');
    const resUnauth = await radarHandler(reqUnauth);
    assert.equal(resUnauth.status, 401);
    const dataUnauth = await resUnauth.json();
    assert.equal(dataUnauth.success, false);
    assert.equal(dataUnauth.error, 'Autenticación requerida.');

    const reqUnauthWithInvalidId = new Request('https://test.local/api/v1/owner/pol-radar?pol=ESALG', {
      headers: { 'x-user-id': '00000000-0000-0000-0000-000000000000' }
    });
    const resUnauthWithInvalidId = await radarHandler(reqUnauthWithInvalidId);
    assert.equal(resUnauthWithInvalidId.status, 401);

    // Test B: OWNER role receives 200 OK with unblinded access and ring expansion metadata
    const reqOwner = new Request('https://test.local/api/v1/owner/pol-radar?pol=ESALG', {
      headers: { 'x-user-id': '22222222-2222-2222-2222-222222222222' }
    });
    const resOwner = await radarHandler(reqOwner);
    assert.equal(resOwner.status, 200);
    const dataOwner = await resOwner.json();
    assert.equal(dataOwner.success, true);
    assert.equal(dataOwner.blindMode, false);
    assert.ok(dataOwner.search_ring !== undefined);
    assert.ok(dataOwner.effective_radius_nm !== undefined);

    // Test C: CHARTERER role with expired subscription receives 403 SUBSCRIPTION_REQUIRED
    const reqExpired = new Request('https://test.local/api/v1/owner/pol-radar?pol=ESALG', {
      headers: { 'x-user-id': '44444444-4444-4444-4444-444444444444' }
    });
    const resExpired = await radarHandler(reqExpired);
    assert.equal(resExpired.status, 403);
    const dataExpired = await resExpired.json();
    assert.equal(dataExpired.success, false);
    assert.equal(dataExpired.code, 'SUBSCRIPTION_REQUIRED');
    assert.equal(dataExpired.error, 'Se requiere suscripción activa para consultar el Radar POL.');

    // Test D: CHARTERER role with active subscription receives blindMode: true and sanitized fields
    const reqCharterer = new Request('https://test.local/api/v1/owner/pol-radar?pol=ESALG', {
      headers: { 'x-user-id': '33333333-3333-3333-3333-333333333333' }
    });
    const resCharterer = await radarHandler(reqCharterer);
    assert.equal(resCharterer.status, 200);
    const dataCharterer = await resCharterer.json();
    assert.equal(dataCharterer.success, true);
    assert.equal(dataCharterer.blindMode, true);
    assert.ok(Array.isArray(dataCharterer.vessels));
    assert.ok(dataCharterer.vessels.length > 0);

    const blindedFirst = dataCharterer.vessels[0];
    assert.equal(blindedFirst.vessel_name, 'Buque Verificado #1');
    assert.strictEqual(blindedFirst.imo_number, null);
    assert.strictEqual(blindedFirst.mmsi, null);
    assert.strictEqual(blindedFirst.owner_manager, null);
    assert.strictEqual(blindedFirst.owner_name, null);
    assert.strictEqual(blindedFirst.owner_company_name, null);
    assert.strictEqual(blindedFirst.owner_company_id, null);
    assert.strictEqual(blindedFirst.contact_email, null);
    assert.strictEqual(blindedFirst.contact_phone, null);
    assert.strictEqual(blindedFirst.desk_email, null);
    assert.strictEqual(blindedFirst.fallback_email, null);
    assert.strictEqual(blindedFirst.phone, null);
    assert.strictEqual(blindedFirst.whatsapp_phone, null);
    assert.strictEqual(blindedFirst.contact_person, null);

    // Intact operational metrics
    assert.ok(blindedFirst.dwt !== undefined);
    assert.ok(blindedFirst.distance_nm !== undefined);
    assert.ok(blindedFirst.ballast_days !== undefined);
    assert.ok(blindedFirst.dispatch_readiness !== undefined);
    assert.ok(blindedFirst.latitude !== undefined);
    assert.ok(blindedFirst.longitude !== undefined);
    assert.ok(dataCharterer.summary !== undefined);

    // Test E: SUPER_ADMIN role receives unblinded real data (blindMode: false)
    const reqAdmin = new Request('https://test.local/api/v1/owner/pol-radar?pol=ESALG', {
      headers: { 'x-user-id': '11111111-1111-1111-1111-111111111111' }
    });
    const resAdmin = await radarHandler(reqAdmin);
    assert.equal(resAdmin.status, 200);
    const dataAdmin = await resAdmin.json();
    assert.equal(dataAdmin.success, true);
    assert.equal(dataAdmin.blindMode, false);
    assert.ok(Array.isArray(dataAdmin.vessels));
    assert.ok(dataAdmin.vessels.length > 0);
    assert.notEqual(dataAdmin.vessels[0].vessel_name, 'Buque Verificado #1');

    // Test F: Ports autocomplete mode is also protected against unauthenticated requests
    const reqPortsUnauth = new Request('https://test.local/api/v1/owner/pol-radar?portsQuery=Algeciras');
    const resPortsUnauth = await radarHandler(reqPortsUnauth);
    assert.equal(resPortsUnauth.status, 401);

    // Test G: Bearer token and cookie authentication methods
    const reqBearer = new Request('https://test.local/api/v1/owner/pol-radar?pol=ESALG', {
      headers: { 'authorization': 'Bearer 33333333-3333-3333-3333-333333333333' }
    });
    const resBearer = await radarHandler(reqBearer);
    assert.equal(resBearer.status, 200);
    const dataBearer = await resBearer.json();
    assert.equal(dataBearer.blindMode, true);

    const reqCookie = new Request('https://test.local/api/v1/owner/pol-radar?pol=ESALG', {
      headers: { 'cookie': 'seacharter_user_id=11111111-1111-1111-1111-111111111111' }
    });
    const resCookie = await radarHandler(reqCookie);
    assert.equal(resCookie.status, 200);
    const dataCookie = await resCookie.json();
    assert.equal(dataCookie.blindMode, false);

    // Test H: Fail-closed for other/unauthorized roles (e.g. BROKER) -> 403 FORBIDDEN
    const reqBroker = new Request('https://test.local/api/v1/owner/pol-radar?pol=ESALG', {
      headers: { 'x-user-id': '55555555-5555-5555-5555-555555555555' }
    });
    const resBroker = await radarHandler(reqBroker);
    assert.equal(resBroker.status, 403);
    const dataBroker = await resBroker.json();
    assert.equal(dataBroker.code, 'FORBIDDEN');
  } finally {
    setTestPool(null);
  }
});
