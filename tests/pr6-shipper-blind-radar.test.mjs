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
const { default: radarHandler } = polRadarModule;

// ---------------------------------------------------------------------------
// 1. In-Memory PGlite Test: Anti-Bypass, Sanitize & Coordinate Rounding
// ---------------------------------------------------------------------------
test('1. Blind Mode Sanitization: flag, destination, timestamps, contacts, and 0.05° coordinate rounding', async () => {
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
      org_type text,
      subscription_status text,
      trial_ends_at timestamptz,
      vetting_status text
    );

    CREATE TABLE users (
      id text PRIMARY KEY,
      organization_id text,
      email text,
      full_name text,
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

    -- Port
    INSERT INTO ports_master (unlocode, port_name, country_code, lat, lon)
    VALUES ('ESALG', 'Algeciras', 'ES', 36.1408, -5.4562);

    -- Organizations
    INSERT INTO organizations (id, name, org_type, subscription_status, trial_ends_at)
    VALUES 
      ('org-admin', 'SeaCharter Admin Org', 'SUPER_ADMIN', 'ACTIVE', null),
      ('org-charterer-active', 'Charterer Active Corp', 'CHARTERER', 'ACTIVE', null),
      ('org-charterer-trial-valid', 'Charterer Trial Valid Corp', 'CHARTERER', 'TRIAL', now() + interval '7 days'),
      ('org-charterer-trial-expired', 'Charterer Trial Expired Corp', 'CHARTERER', 'TRIAL', now() - interval '2 days'),
      ('org-owner-portal', 'Portal Owner Naviera SL', 'OWNER', 'ACTIVE', null);

    -- Users
    INSERT INTO users (id, organization_id, email, full_name, role, is_active)
    VALUES
      ('11111111-1111-1111-1111-111111111111', 'org-admin', 'admin@seacharter.com', 'Admin User', 'SUPER_ADMIN', true),
      ('33333333-3333-3333-3333-333333333333', 'org-charterer-active', 'charterer@active.com', 'Charterer Act', 'CHARTERER', true),
      ('44444444-4444-4444-4444-444444444444', 'org-charterer-trial-valid', 'trial@valid.com', 'Charterer TV', 'CHARTERER', true),
      ('55555555-5555-5555-5555-555555555555', 'org-charterer-trial-expired', 'trial@expired.com', 'Charterer TE', 'CHARTERER', true);

    -- Maritime Companies
    INSERT INTO maritime_companies (id, company_name, desk_email, phone, whatsapp_phone)
    VALUES 
      (201, 'Confidential Shipping SA', 'chartering@confidential.com', '+34911223344', '+34699887766'),
      (202, 'Iberian Maritime Co', null, null, null);

    -- Vessels with exact decimal coordinates to test 0.05° rounding
    -- Vessel 1: Linked to maritime company with email -> CRM_EMAIL_READY
    INSERT INTO vessels_master (
      id, imo_number, mmsi, vessel_name, vessel_type, dwt, draft_meters,
      flag, service_speed_knots, latitude, longitude, current_destination,
      owner_company_id, owner_manager, status, audit_status
    ) VALUES (
      1, 9123456, 224111222, 'MED PROSPECTOR', 'Bulk Carrier', 45000, 10.5,
      'Panama', 12.5, 36.1423, -5.4128, 'GIBRALTAR ROAD',
      201, 'Confidential Shipping SA', 'ACTIVE', 'VERIFIED'
    );

    -- Vessel 2: Position in owner_vessel_positions -> PORTAL_OWNER
    INSERT INTO vessels_master (
      id, imo_number, mmsi, vessel_name, vessel_type, dwt, draft_meters,
      flag, service_speed_knots, latitude, longitude, current_destination,
      owner_manager, status, audit_status
    ) VALUES (
      2, 9234567, 224333444, 'IBERIAN EXPLORER', 'General Cargo', 12000, 6.8,
      'Liberia', 11.0, 36.2189, -5.3341, 'ALGECIRAS ANCH',
      'Unlinked Manager', 'ACTIVE', 'VERIFIED'
    );

    INSERT INTO owner_vessel_positions (id, imo_number, open_port, commercial_status, organization_id)
    VALUES ('pos-1', '9234567', 'Algeciras', 'OPEN', 'org-owner-portal');

    -- Vessel 3: Unlinked market vessel -> UNLINKED
    INSERT INTO vessels_master (
      id, imo_number, mmsi, vessel_name, vessel_type, dwt, draft_meters,
      flag, service_speed_knots, latitude, longitude, current_destination,
      owner_manager, status, audit_status
    ) VALUES (
      3, 9345678, 224555666, 'ATLANTIC TRADER', 'Container Ship', 28000, 8.9,
      'Malta', 13.0, 36.0874, -5.4789, 'CEUTA',
      null, 'ACTIVE', 'VERIFIED'
    );
  `);

  setTestPool(pglite);

  try {
    // -----------------------------------------------------------------------
    // Case 1: CHARTERER with ACTIVE subscription -> 200, blindMode: true
    // -----------------------------------------------------------------------
    const reqCharterer = new Request('https://test.local/api/v1/owner/pol-radar?pol=ESALG', {
      headers: { 'x-user-id': '33333333-3333-3333-3333-333333333333' }
    });
    const resCharterer = await radarHandler(reqCharterer);
    assert.equal(resCharterer.status, 200);

    const dataCharterer = await resCharterer.json();
    assert.equal(dataCharterer.success, true);
    assert.equal(dataCharterer.blindMode, true);
    assert.ok(Array.isArray(dataCharterer.vessels));
    assert.equal(dataCharterer.vessels.length, 3);

    for (const v of dataCharterer.vessels) {
      // Identity & Contact data MUST be completely stripped
      assert.match(v.vessel_name, /^Buque Verificado #\d+$/);
      assert.strictEqual(v.imo_number, null, 'imo_number must be null in blind mode');
      assert.strictEqual(v.mmsi, null, 'mmsi must be null in blind mode');
      assert.strictEqual(v.owner_manager, null, 'owner_manager must be null in blind mode');
      assert.strictEqual(v.owner_name, null, 'owner_name must be null in blind mode');
      assert.strictEqual(v.owner_company_name, null, 'owner_company_name must be null in blind mode');
      assert.strictEqual(v.owner_company_id, null, 'owner_company_id must be null in blind mode');
      assert.strictEqual(v.contact_email, null, 'contact_email must be null in blind mode');
      assert.strictEqual(v.contact_phone, null, 'contact_phone must be null in blind mode');
      assert.strictEqual(v.desk_email, null, 'desk_email must be null in blind mode');
      assert.strictEqual(v.fallback_email, null, 'fallback_email must be null in blind mode');
      assert.strictEqual(v.phone, null, 'phone must be null in blind mode');
      assert.strictEqual(v.whatsapp_phone, null, 'whatsapp_phone must be null in blind mode');
      assert.strictEqual(v.contact_person, null, 'contact_person must be null in blind mode');

      // PR 6 additions: flag, current_destination, position_updated_at, draught sanitized
      assert.strictEqual(v.flag, null, 'flag must be null in blind mode');
      assert.strictEqual(v.current_destination, null, 'current_destination must be null in blind mode');
      assert.strictEqual(v.position_updated_at, null, 'position_updated_at must be null in blind mode');
      assert.strictEqual(v.current_draught_m, null, 'current_draught_m must be null in blind mode');
      assert.strictEqual(v.load_ratio, null, 'load_ratio must be null in blind mode');
      assert.ok(['BALLAST', 'PARTIAL', 'LADEN', 'UNKNOWN'].includes(v.load_condition), 'load_condition must be preserved in blind mode');

      // Coordinates MUST be rounded to multiples of 0.05
      assert.ok(v.latitude !== null && !isNaN(v.latitude));
      assert.ok(v.longitude !== null && !isNaN(v.longitude));
      const latRemainder = Math.abs(Math.round(v.latitude * 100) % 5);
      const lonRemainder = Math.abs(Math.round(v.longitude * 100) % 5);
      assert.equal(latRemainder, 0, `latitude ${v.latitude} must be a multiple of 0.05`);
      assert.equal(lonRemainder, 0, `longitude ${v.longitude} must be a multiple of 0.05`);

      // Operational metrics MUST be preserved and exact
      assert.ok(typeof v.distance_nm === 'number' && v.distance_nm > 0);
      assert.ok(typeof v.ballast_days === 'number' && v.ballast_days >= 0);
      assert.ok(typeof v.dwt === 'number' && v.dwt > 0);
      assert.ok(typeof v.draft_meters === 'number' && v.draft_meters > 0);
      assert.ok(typeof v.vessel_type === 'string');
      assert.ok(typeof v.is_anchored === 'boolean');
      assert.ok(['PORTAL_OWNER', 'CRM_EMAIL_READY', 'CRM_OWNER_NO_EMAIL', 'UNLINKED'].includes(v.dispatch_readiness));

      // readiness_label MUST be safe and categorized
      assert.ok(['Armador en Portal', 'Red Directa SeaCharter', 'Mercado AIS'].includes(v.readiness_label));
      if (v.dispatch_readiness === 'PORTAL_OWNER') {
        assert.equal(v.readiness_label, 'Armador en Portal');
      } else if (v.dispatch_readiness === 'CRM_EMAIL_READY') {
        assert.equal(v.readiness_label, 'Red Directa SeaCharter');
      } else {
        assert.equal(v.readiness_label, 'Mercado AIS');
      }
    }

    // -----------------------------------------------------------------------
    // Case 2: CHARTERER with valid TRIAL -> 200, blindMode: true
    // -----------------------------------------------------------------------
    const reqTrialValid = new Request('https://test.local/api/v1/owner/pol-radar?pol=ESALG', {
      headers: { 'x-user-id': '44444444-4444-4444-4444-444444444444' }
    });
    const resTrialValid = await radarHandler(reqTrialValid);
    assert.equal(resTrialValid.status, 200);
    const dataTrialValid = await resTrialValid.json();
    assert.equal(dataTrialValid.blindMode, true);

    // -----------------------------------------------------------------------
    // Case 3: CHARTERER with expired TRIAL -> 403, SUBSCRIPTION_REQUIRED
    // -----------------------------------------------------------------------
    const reqTrialExpired = new Request('https://test.local/api/v1/owner/pol-radar?pol=ESALG', {
      headers: { 'x-user-id': '55555555-5555-5555-5555-555555555555' }
    });
    const resTrialExpired = await radarHandler(reqTrialExpired);
    assert.equal(resTrialExpired.status, 403);
    const dataTrialExpired = await resTrialExpired.json();
    assert.equal(dataTrialExpired.code, 'SUBSCRIPTION_REQUIRED');

    // -----------------------------------------------------------------------
    // Case 4: SUPER_ADMIN without blind param -> blindMode: false (unblinded)
    // -----------------------------------------------------------------------
    const reqAdminNormal = new Request('https://test.local/api/v1/owner/pol-radar?pol=ESALG', {
      headers: { 'x-user-id': '11111111-1111-1111-1111-111111111111' }
    });
    const resAdminNormal = await radarHandler(reqAdminNormal);
    assert.equal(resAdminNormal.status, 200);
    const dataAdminNormal = await resAdminNormal.json();
    assert.equal(dataAdminNormal.blindMode, false);
    assert.equal(dataAdminNormal.vessels[0].vessel_name, 'MED PROSPECTOR');
    assert.equal(dataAdminNormal.vessels[0].imo_number, '9123456');
    assert.equal(dataAdminNormal.vessels[0].contact_email, 'chartering@confidential.com');
    assert.equal(dataAdminNormal.vessels[0].flag, 'Panama');

    // -----------------------------------------------------------------------
    // Case 5: SUPER_ADMIN with ?blind=1 (or view=charterer) -> blindMode: true
    // -----------------------------------------------------------------------
    const reqAdminBlind = new Request('https://test.local/api/v1/owner/pol-radar?pol=ESALG&blind=1', {
      headers: { 'x-user-id': '11111111-1111-1111-1111-111111111111' }
    });
    const resAdminBlind = await radarHandler(reqAdminBlind);
    assert.equal(resAdminBlind.status, 200);
    const dataAdminBlind = await resAdminBlind.json();
    assert.equal(dataAdminBlind.blindMode, true);
    assert.equal(dataAdminBlind.vessels[0].vessel_name, 'Buque Verificado #1');
    assert.strictEqual(dataAdminBlind.vessels[0].imo_number, null);
    assert.strictEqual(dataAdminBlind.vessels[0].contact_email, null);
    assert.strictEqual(dataAdminBlind.vessels[0].flag, null);
    assert.strictEqual(dataAdminBlind.vessels[0].current_destination, null);

    const reqAdminViewCharterer = new Request('https://test.local/api/v1/owner/pol-radar?pol=ESALG&view=charterer', {
      headers: { 'x-user-id': '11111111-1111-1111-1111-111111111111' }
    });
    const resAdminViewCharterer = await radarHandler(reqAdminViewCharterer);
    assert.equal(resAdminViewCharterer.status, 200);
    const dataAdminView = await resAdminViewCharterer.json();
    assert.equal(dataAdminView.blindMode, true);

  } finally {
    setTestPool(null);
  }
});

// ---------------------------------------------------------------------------
// 2. Static Analysis Test on src/components/ShipperPortalWorkspace.jsx
// ---------------------------------------------------------------------------
test('2. Static Verification on ShipperPortalWorkspace.jsx: blind=1 sent, SUBSCRIPTION_REQUIRED handled, zero-leak confidentiality', () => {
  const componentPath = path.resolve('src/components/ShipperPortalWorkspace.jsx');
  const source = readFileSync(componentPath, 'utf8');

  // 1. Must synchronize session with sessionRef
  assert.match(source, /sessionRef\s*=\s*useRef\(/, 'Must define sessionRef with useRef');
  assert.match(source, /sessionRef\.current\s*=\s*session/, 'Must synchronize sessionRef.current with session');

  // 2. Radar fetch calls must send blind=1
  assert.match(source, /['"`][^'"`]*\/api\/v1\/owner\/pol-radar[^'"`]*blind=1/i, 'Must send blind=1 to /api/v1/owner/pol-radar');

  // 3. Radar fetch calls must include credentials: 'include' and auth headers without stale closures
  assert.match(source, /credentials:\s*['"]include['"]/, 'Must specify credentials: include');
  assert.match(source, /['"]x-user-id['"]/, 'Must send x-user-id header');
  assert.match(source, /['"]Authorization['"]:\s*`Bearer \${/, 'Must send Authorization Bearer header');

  // 4. Must handle 403 SUBSCRIPTION_REQUIRED for the paywall
  assert.match(source, /SUBSCRIPTION_REQUIRED/, 'Must handle SUBSCRIPTION_REQUIRED code');

  // 5. Must define tab 'radar' with dedicated button
  assert.match(source, /Radar de Tonelaje \(POL\)/, 'Must display Radar de Tonelaje (POL) tab');
  assert.match(source, /setActiveTab\(['"]radar['"]\)/, 'Must allow switching to radar tab');

  // 6. Must render the Paywall benefits when subscription is required
  assert.match(source, /Buques disponibles cerca del POL/i, 'Must list benefit: Buques disponibles cerca del POL');
  assert.match(source, /Días de lastre estimados/i, 'Must list benefit: Días de lastre estimados');
  assert.match(source, /Compatibilidad de calado/i, 'Must list benefit: Compatibilidad de calado');
  assert.match(source, /Double Opt-In/i, 'Must list benefit: Double Opt-In');
  assert.match(source, /data-upgrade-hook="charterer-plan-upgrade"/, 'Must have plan upgrade hook');

  // 7. Must provide quote request button with technical reference pre-filled
  assert.match(source, /Solicitar Cotización/, 'Must provide Solicitar Cotización button');
  assert.match(source, /Interés en tonelaje verificado/, 'Must prefill candidate reference in technical notes');

  // 8. STRICT CONFIDENTIALITY: Must NEVER render prohibited identity or contact fields
  assert.doesNotMatch(source, /desk_email/, 'Forbidden desk_email must not exist in component');
  assert.doesNotMatch(source, /contact_email/, 'Forbidden contact_email must not exist in component');
  assert.doesNotMatch(source, /whatsapp_phone/, 'Forbidden whatsapp_phone must not exist in component');

  // 9. Operational toggles and badges
  assert.match(source, /radarOnlyAnchored/, 'Must maintain radarOnlyAnchored state');
  assert.match(source, /radarOnlyBallast/, 'Must maintain radarOnlyBallast state');
  assert.match(source, /onlyAnchored/, 'Must pass onlyAnchored query param');
  assert.match(source, /onlyBallast/, 'Must pass onlyBallast query param');
  assert.match(source, /En lastre \(est\. AIS\)/, 'Must render En lastre badge');
  assert.match(source, /en lastre est\./, 'Must prefill candidate reference with ballast status');
});

// ---------------------------------------------------------------------------
// 3. Draught Safe Parsing, Ballast Ratio & onlyBallast/onlyAnchored Filters
// ---------------------------------------------------------------------------
test('3. Safe draught parsing, empty/ballast detection, and onlyBallast/onlyAnchored filters', async () => {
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
      full_name text,
      role text,
      is_active boolean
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

    CREATE TABLE owner_vessel_positions (
      id text PRIMARY KEY,
      imo_number text,
      open_port text,
      commercial_status text,
      organization_id text,
      updated_at timestamptz DEFAULT now()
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

    -- Seed Base
    INSERT INTO ports_master (unlocode, port_name, country_code, lat, lon)
    VALUES ('ESALG', 'Algeciras', 'ES', 36.1408, -5.4562);

    INSERT INTO organizations (id, name, org_type, subscription_status)
    VALUES ('org-admin', 'Admin Org', 'SUPER_ADMIN', 'ACTIVE');

    INSERT INTO users (id, organization_id, email, role, is_active)
    VALUES ('11111111-1111-1111-1111-111111111111', 'org-admin', 'admin@seacharter.com', 'SUPER_ADMIN', true);

    -- Vessels: Master
    -- 1. BALLAST candidate (draught "6.5 m" / draft_meters 10.0 = 0.65 <= 0.73)
    INSERT INTO vessels_master (id, imo_number, vessel_name, vessel_type, dwt, draft_meters, latitude, longitude, status, audit_status)
    VALUES (101, 9100001, 'BALLAST VESSEL', 'Bulk Carrier', 35000, 10.0, 36.15, -5.42, 'ACTIVE', 'VERIFIED');

    -- 2. PARTIAL candidate (draught "7,8" / draft_meters 10.0 = 0.78 -> PARTIAL)
    INSERT INTO vessels_master (id, imo_number, vessel_name, vessel_type, dwt, draft_meters, latitude, longitude, status, audit_status)
    VALUES (102, 9100002, 'PARTIAL VESSEL', 'General Cargo', 25000, 10.0, 36.16, -5.43, 'ACTIVE', 'VERIFIED');

    -- 3. LADEN + ANCHORED candidate (draught "9.5" / draft_meters 10.0 = 0.95 -> LADEN, speed 0.1, anchored)
    INSERT INTO vessels_master (id, imo_number, vessel_name, vessel_type, dwt, draft_meters, latitude, longitude, status, audit_status)
    VALUES (103, 9100003, 'LADEN ANCHORED', 'Tanker', 50000, 10.0, 36.17, -5.44, 'ACTIVE', 'VERIFIED');

    -- 4. DIRTY DRAUGHT "N/A" -> UNKNOWN
    INSERT INTO vessels_master (id, imo_number, vessel_name, vessel_type, dwt, draft_meters, latitude, longitude, status, audit_status)
    VALUES (104, 9100004, 'DIRTY NA VESSEL', 'Bulk Carrier', 40000, 10.0, 36.18, -5.45, 'ACTIVE', 'VERIFIED');

    -- 5. OUT OF BOUNDS DRAUGHT "0.2" (<= 0.5) -> UNKNOWN
    INSERT INTO vessels_master (id, imo_number, vessel_name, vessel_type, dwt, draft_meters, latitude, longitude, status, audit_status)
    VALUES (105, 9100005, 'LOW DRAUGHT VESSEL', 'Bulk Carrier', 40000, 10.0, 36.19, -5.46, 'ACTIVE', 'VERIFIED');

    -- 6. OUT OF BOUNDS DRAUGHT "999" (> 35) -> UNKNOWN
    INSERT INTO vessels_master (id, imo_number, vessel_name, vessel_type, dwt, draft_meters, latitude, longitude, status, audit_status)
    VALUES (106, 9100006, 'HIGH DRAUGHT VESSEL', 'Bulk Carrier', 40000, 10.0, 36.20, -5.47, 'ACTIVE', 'VERIFIED');

    -- Corresponding AIS records
    INSERT INTO ais_vessels (imo_number, vessel_name, latitude, longitude, draught, speed, navigational_status)
    VALUES
      ('9100001', 'BALLAST VESSEL', 36.15, -5.42, '6.5 m', 12.0, 'under way using engine'),
      ('9100002', 'PARTIAL VESSEL', 36.16, -5.43, '7,8', 11.5, 'under way using engine'),
      ('9100003', 'LADEN ANCHORED', 36.17, -5.44, '9.5', 0.1, 'at anchor'),
      ('9100004', 'DIRTY NA VESSEL', 36.18, -5.45, 'N/A', 10.0, 'under way'),
      ('9100005', 'LOW DRAUGHT VESSEL', 36.19, -5.46, '0.2', 10.0, 'under way'),
      ('9100006', 'HIGH DRAUGHT VESSEL', 36.20, -5.47, '999', 10.0, 'under way');
  `);

  setTestPool(pglite);

  try {
    // A. Query All: verify parsing and load_condition calculation
    const reqAll = new Request('https://test.local/api/v1/owner/pol-radar?pol=ESALG', {
      headers: { 'x-user-id': '11111111-1111-1111-1111-111111111111' }
    });
    const resAll = await radarHandler(reqAll);
    assert.equal(resAll.status, 200);
    const dataAll = await resAll.json();
    assert.equal(dataAll.success, true);
    assert.equal(dataAll.vessels.length, 6);

    const vBallast = dataAll.vessels.find((v) => String(v.imo_number) === '9100001');
    assert.ok(vBallast);
    assert.equal(vBallast.current_draught_m, 6.5);
    assert.equal(vBallast.load_ratio, 0.65);
    assert.equal(vBallast.load_condition, 'BALLAST');

    const vPartial = dataAll.vessels.find((v) => String(v.imo_number) === '9100002');
    assert.ok(vPartial);
    assert.equal(vPartial.current_draught_m, 7.8);
    assert.equal(vPartial.load_ratio, 0.78);
    assert.equal(vPartial.load_condition, 'PARTIAL');

    const vLaden = dataAll.vessels.find((v) => String(v.imo_number) === '9100003');
    assert.ok(vLaden);
    assert.equal(vLaden.current_draught_m, 9.5);
    assert.equal(vLaden.load_ratio, 0.95);
    assert.equal(vLaden.load_condition, 'LADEN');
    assert.equal(vLaden.is_anchored, true);

    const vDirty = dataAll.vessels.find((v) => String(v.imo_number) === '9100004');
    assert.ok(vDirty);
    assert.strictEqual(vDirty.current_draught_m, null);
    assert.equal(vDirty.load_condition, 'UNKNOWN');

    const vLow = dataAll.vessels.find((v) => String(v.imo_number) === '9100005');
    assert.ok(vLow);
    assert.strictEqual(vLow.current_draught_m, null);
    assert.equal(vLow.load_condition, 'UNKNOWN');

    const vHigh = dataAll.vessels.find((v) => String(v.imo_number) === '9100006');
    assert.ok(vHigh);
    assert.strictEqual(vHigh.current_draught_m, null);
    assert.equal(vHigh.load_condition, 'UNKNOWN');

    // Summary counts
    assert.equal(dataAll.summary.ballast_count, 1);
    assert.equal(dataAll.summary.anchored_count, 1);

    // B. Filter: onlyBallast=1
    const reqBallastOnly = new Request('https://test.local/api/v1/owner/pol-radar?pol=ESALG&onlyBallast=1', {
      headers: { 'x-user-id': '11111111-1111-1111-1111-111111111111' }
    });
    const resBallastOnly = await radarHandler(reqBallastOnly);
    assert.equal(resBallastOnly.status, 200);
    const dataBallastOnly = await resBallastOnly.json();
    assert.equal(dataBallastOnly.vessels.length, 1);
    assert.equal(dataBallastOnly.vessels[0].load_condition, 'BALLAST');
    assert.equal(String(dataBallastOnly.vessels[0].imo_number), '9100001');

    // C. Filter: onlyAnchored=1
    const reqAnchoredOnly = new Request('https://test.local/api/v1/owner/pol-radar?pol=ESALG&onlyAnchored=1', {
      headers: { 'x-user-id': '11111111-1111-1111-1111-111111111111' }
    });
    const resAnchoredOnly = await radarHandler(reqAnchoredOnly);
    assert.equal(resAnchoredOnly.status, 200);
    const dataAnchoredOnly = await resAnchoredOnly.json();
    assert.equal(dataAnchoredOnly.vessels.length, 1);
    assert.equal(dataAnchoredOnly.vessels[0].is_anchored, true);
    assert.equal(String(dataAnchoredOnly.vessels[0].imo_number), '9100003');

    // D. Blind mode preservation of load_condition while sanitizing current_draught_m & load_ratio
    const reqBlind = new Request('https://test.local/api/v1/owner/pol-radar?pol=ESALG&blind=1', {
      headers: { 'x-user-id': '11111111-1111-1111-1111-111111111111' }
    });
    const resBlind = await radarHandler(reqBlind);
    assert.equal(resBlind.status, 200);
    const dataBlind = await resBlind.json();
    assert.equal(dataBlind.blindMode, true);
    for (const v of dataBlind.vessels) {
      assert.strictEqual(v.current_draught_m, null, 'current_draught_m must be null in blind mode');
      assert.strictEqual(v.load_ratio, null, 'load_ratio must be null in blind mode');
      assert.ok(['BALLAST', 'PARTIAL', 'LADEN', 'UNKNOWN'].includes(v.load_condition));
    }
    const blindBallast = dataBlind.vessels.find((v) => v.load_condition === 'BALLAST');
    assert.ok(blindBallast, 'Must have at least one BALLAST vessel in blind mode');
    assert.strictEqual(blindBallast.current_draught_m, null);
    assert.strictEqual(blindBallast.load_ratio, null);
  } finally {
    setTestPool(null);
  }
});

// ---------------------------------------------------------------------------
// 4. Live AIS Priority (7-day window) & "At anchor" Recognition
// ---------------------------------------------------------------------------
test('4. Prioritizes live AIS coordinate within 7 days, ignores stale AIS >7d, and recognizes AT ANCHOR', async () => {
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
      full_name text,
      role text,
      is_active boolean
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

    CREATE TABLE owner_vessel_positions (
      id text PRIMARY KEY,
      imo_number text,
      open_port text,
      commercial_status text,
      organization_id text,
      updated_at timestamptz DEFAULT now()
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

    INSERT INTO ports_master (unlocode, port_name, country_code, lat, lon)
    VALUES ('ESALG', 'Algeciras', 'ES', 36.1408, -5.4562);

    INSERT INTO organizations (id, name, org_type, subscription_status)
    VALUES ('org-admin', 'Admin Org', 'SUPER_ADMIN', 'ACTIVE');

    INSERT INTO users (id, organization_id, email, role, is_active)
    VALUES ('11111111-1111-1111-1111-111111111111', 'org-admin', 'admin@seacharter.com', 'SUPER_ADMIN', true);

    -- Vessel 1: In vessels_master has old coordinates in Algeciras (36.14, -5.45),
    -- but live AIS shows it is currently in Rotterdam (51.92, 4.47) seen 2 days ago.
    -- It should NOT appear in Algeciras radar (distance > 350 NM).
    INSERT INTO vessels_master (id, imo_number, vessel_name, vessel_type, dwt, draft_meters, latitude, longitude, status)
    VALUES (201, 9200001, 'ROTTERDAM LIVE VESSEL', 'Bulk Carrier', 35000, 10.0, 36.14, -5.45, 'ACTIVE');

    INSERT INTO ais_vessels (imo_number, vessel_name, latitude, longitude, speed, navigational_status, last_seen_at)
    VALUES ('9200001', 'ROTTERDAM LIVE VESSEL', 51.92, 4.47, 12.0, 'Under way using engine', now() - interval '2 days');

    -- Vessel 2: In vessels_master has coordinates in Algeciras (36.14, -5.45),
    -- has ancient AIS in Rotterdam from 20 days ago (> 7 days).
    -- Should fall back to vessels_master coordinates and appear in Algeciras.
    INSERT INTO vessels_master (id, imo_number, vessel_name, vessel_type, dwt, draft_meters, latitude, longitude, status)
    VALUES (202, 9200002, 'STALE AIS VESSEL', 'General Cargo', 15000, 7.0, 36.15, -5.44, 'ACTIVE');

    INSERT INTO ais_vessels (imo_number, vessel_name, latitude, longitude, speed, navigational_status, last_seen_at)
    VALUES ('9200002', 'STALE AIS VESSEL', 51.92, 4.47, 12.0, 'Under way using engine', now() - interval '20 days');

    -- Vessel 3: Anchored with navigational_status 'At anchor' and 'AT ANCHOR'
    INSERT INTO vessels_master (id, imo_number, vessel_name, vessel_type, dwt, draft_meters, latitude, longitude, status)
    VALUES (203, 9200003, 'ANCHORED MIXED CASE VESSEL', 'Tanker', 50000, 12.0, 36.16, -5.43, 'ACTIVE');

    INSERT INTO ais_vessels (imo_number, vessel_name, latitude, longitude, speed, navigational_status, last_seen_at)
    VALUES ('9200003', 'ANCHORED MIXED CASE VESSEL', 36.16, -5.43, 0.2, 'At anchor', now() - interval '1 hour');

    -- Vessel 4: Ballast threshold test exactly at 0.73 (7.3 / 10.0 = 0.73 -> BALLAST)
    INSERT INTO vessels_master (id, imo_number, vessel_name, vessel_type, dwt, draft_meters, latitude, longitude, status)
    VALUES (204, 9200004, 'EXACT 73 BALLAST VESSEL', 'Bulk Carrier', 40000, 10.0, 36.17, -5.42, 'ACTIVE');

    INSERT INTO ais_vessels (imo_number, vessel_name, latitude, longitude, speed, draught, navigational_status, last_seen_at)
    VALUES ('9200004', 'EXACT 73 BALLAST VESSEL', 36.17, -5.42, 11.0, '7.3 m', 'AT ANCHOR', now());
  `);

  setTestPool(pglite);

  try {
    const req = new Request('https://test.local/api/v1/owner/pol-radar?pol=ESALG', {
      headers: { 'x-user-id': '11111111-1111-1111-1111-111111111111' }
    });
    const res = await radarHandler(req);
    assert.equal(res.status, 200);
    const data = await res.json();
    assert.equal(data.success, true);

    // Vessel 201 (Rotterdam live) MUST NOT be present because live AIS placed it in Rotterdam (>350 NM)
    const vLive = data.vessels.find((v) => String(v.imo_number) === '9200001');
    assert.strictEqual(vLive, undefined, 'Vessel with live AIS in another port must not saturate Algeciras radar');

    // Vessel 202 (Stale AIS 20 days ago) falls back to vessels_master (Algeciras) and is included
    const vStale = data.vessels.find((v) => String(v.imo_number) === '9200002');
    assert.ok(vStale, 'Vessel with stale AIS >7d must fall back to vessels_master');
    assert.equal(vStale.source_bucket, 'vessels_master');

    // Vessel 203 (navigational_status 'At anchor') is recognized as is_anchored = true
    const vAnchor = data.vessels.find((v) => String(v.imo_number) === '9200003');
    assert.ok(vAnchor);
    assert.equal(vAnchor.is_anchored, true, 'At anchor must be recognized as anchored');

    // Vessel 204 (ratio 7.3/10.0 = 0.73) is classified as BALLAST and AT ANCHOR as is_anchored = true
    const v73 = data.vessels.find((v) => String(v.imo_number) === '9200004');
    assert.ok(v73);
    assert.equal(v73.load_ratio, 0.73);
    assert.equal(v73.load_condition, 'BALLAST', 'Ratio 0.73 must be classified as BALLAST');
    assert.equal(v73.is_anchored, true, 'AT ANCHOR must be recognized as anchored');
  } finally {
    setTestPool(null);
  }
});
