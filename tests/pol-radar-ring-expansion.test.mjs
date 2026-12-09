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
const polRadarModule = loadTs('./netlify/functions/owner-pol-radar.ts');
const { queryPolRadar, default: radarHandler } = polRadarModule;

async function setupDatabase() {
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
      is_active boolean DEFAULT true
    );

    CREATE TABLE owner_vessel_positions (
      id text PRIMARY KEY,
      imo_number bigint,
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
      id serial PRIMARY KEY,
      imo_number bigint,
      mmsi bigint,
      vessel_name text,
      latitude numeric,
      longitude numeric,
      speed numeric,
      service_speed_knots numeric,
      navigational_status text,
      destination text,
      draught text,
      last_seen_at timestamptz DEFAULT now(),
      updated_at timestamptz DEFAULT now()
    );

    -- Ports setup: POL (Algeciras), Lisbon (~240-260 NM away), and Las Palmas (~620 NM away)
    INSERT INTO ports_master (unlocode, port_name, country_code, lat, lon, berth_draft_m)
    VALUES 
      ('ESALG', 'Algeciras', 'ES', 36.14, -5.45, 14.5),
      ('PTLIS', 'Lisbon', 'PT', 38.71, -9.14, 15.0),
      ('ESLPA', 'Las Palmas', 'ES', 28.14, -15.42, 16.0);

    -- Organizations & Users for Auth Tests
    INSERT INTO organizations (id, name, legal_name, org_type, subscription_status, vetting_status)
    VALUES
      ('710ffd09-8d0f-4a04-9c61-68f04ce8e868', 'Rodahmar Operations', 'Rodahmar Operations SL', 'SUPER_ADMIN', 'ACTIVE', 'VERIFIED'),
      ('810ffd09-8d0f-4a04-9c61-68f04ce8e868', 'Charterer Active Corp', 'Charterer Active Corp', 'CHARTERER', 'ACTIVE', 'VERIFIED'),
      ('910ffd09-8d0f-4a04-9c61-68f04ce8e868', 'Iberian Shipowners SL', 'Iberian Shipowners SL', 'OWNER', 'ACTIVE', 'VERIFIED');

    INSERT INTO users (id, organization_id, email, full_name, role, is_active)
    VALUES
      ('11111111-1111-1111-1111-111111111111', '710ffd09-8d0f-4a04-9c61-68f04ce8e868', 'admin@rodahmar.com', 'Admin Super', 'SUPER_ADMIN', true),
      ('33333333-3333-3333-3333-333333333333', '810ffd09-8d0f-4a04-9c61-68f04ce8e868', 'charterer@corp.com', 'Charterer User', 'CHARTERER', true),
      ('22222222-2222-2222-2222-222222222222', '910ffd09-8d0f-4a04-9c61-68f04ce8e868', 'owner@iberianship.com', 'Owner User', 'OWNER', true);

    -- Maritime Company
    INSERT INTO maritime_companies (id, company_name, desk_email, phone)
    VALUES (201, 'Atlantic Dry Bulk', 'chartering@atlanticbulk.com', '+351210000000');
  `);

  return pglite;
}

test('1. Automatic Ring Expansion: 0 vessels at <150 NM but candidate at 260 NM expands to Ring 2 (350 NM)', async () => {
  const pglite = await setupDatabase();
  setTestPool(pglite);

  try {
    // Insert a vessel near Lisbon (approx 260 NM from Algeciras)
    // Algeciras: 36.14, -5.45 -> Lisbon: 38.71, -9.14. Distance ~240-260 NM.
    await pglite.exec(`
      INSERT INTO vessels_master (
        id, imo_number, mmsi, vessel_name, vessel_type, dwt, draft_meters, 
        service_speed_knots, latitude, longitude, owner_company_id, status
      ) VALUES (
        101, 9811111, 255800111, 'ATLANTIC PIONEER', 'Supramax Bulk Carrier', 56000, 12.0,
        12.0, 38.70, -9.10, 201, 'ACTIVE'
      );
    `);

    // Query POL Algeciras
    const result = await queryPolRadar({
      pol: 'ESALG',
      poolOverride: pglite,
    });

    assert.equal(result.success, true);
    assert.equal(result.expanded_search, true, 'expanded_search must be true when Ring 1 is empty');
    assert.equal(result.search_ring, 2, 'search_ring must be 2 (Zone/Corridor)');
    assert.equal(result.effective_radius_nm, 350, 'effective_radius_nm must expand to 350 NM');
    assert.equal(result.vessels.length, 1);

    const v = result.vessels[0];
    assert.equal(v.search_ring, 2);
    assert.ok(v.distance_nm_to_pol > 150 && v.distance_nm_to_pol <= 350, `Distance ${v.distance_nm_to_pol} NM must be in Ring 2`);
    assert.equal(v.nearest_port_name, 'Lisbon', 'nearest_port_name must resolve to Lisbon');
    assert.equal(v.nearest_port_country, 'PT');
    assert.ok(typeof v.estimated_ballast_days === 'number' && v.estimated_ballast_days > 0, 'estimated_ballast_days must be calculated');

    // Expected ballast days at ~250 NM / (12 kn * 24h) = ~0.9 days
    assert.ok(v.estimated_ballast_days >= 0.7 && v.estimated_ballast_days <= 1.2);

    // Verify nearby_ports_summary
    assert.ok(Array.isArray(result.nearby_ports_summary));
    assert.equal(result.nearby_ports_summary.length, 1);
    const summaryPort = result.nearby_ports_summary[0];
    assert.equal(summaryPort.port_name, 'Lisbon');
    assert.equal(summaryPort.country_code, 'PT');
    assert.equal(summaryPort.vessel_count, 1);
    assert.equal(summaryPort.min_distance_nm, v.distance_nm_to_pol);
    assert.equal(summaryPort.min_ballast_days, v.estimated_ballast_days);
  } finally {
    setTestPool(null);
  }
});

test('2. Automatic Ring Expansion: 0 vessels in Ring 1 & Ring 2, candidate at 480 NM expands to Ring 3 (600 NM)', async () => {
  const pglite = await setupDatabase();
  setTestPool(pglite);

  try {
    // Vessel between Madeira and Canaries (~480 NM from Algeciras)
    await pglite.exec(`
      INSERT INTO vessels_master (
        id, imo_number, mmsi, vessel_name, vessel_type, dwt, draft_meters, 
        service_speed_knots, latitude, longitude, owner_company_id, status
      ) VALUES (
        102, 9822222, 255800222, 'OCEAN WANDERER', 'Ultramax Bulk Carrier', 63000, 13.0,
        null, 31.0, -12.0, 201, 'ACTIVE'
      );
    `);

    const result = await queryPolRadar({
      pol: 'ESALG',
      poolOverride: pglite,
    });

    assert.equal(result.success, true);
    assert.equal(result.expanded_search, true);
    assert.equal(result.search_ring, 3, 'search_ring must be 3 (Ballast positioning)');
    assert.equal(result.effective_radius_nm, 600, 'effective_radius_nm must expand to 600 NM');
    assert.equal(result.vessels.length, 1);

    const v = result.vessels[0];
    assert.equal(v.search_ring, 3);
    assert.ok(v.distance_nm_to_pol > 350 && v.distance_nm_to_pol <= 600);
    // When no service_speed_knots is given, reference speed of 12.0 knots must be used:
    // ~480 NM / (12 * 24) = ~1.7 days
    assert.ok(v.estimated_ballast_days >= 1.4 && v.estimated_ballast_days <= 2.2);
    assert.ok(v.nearest_port_name != null);
  } finally {
    setTestPool(null);
  }
});

test('3. Confidentiality in Charterer Mode (CHARTERER): Ring 2/3 candidates never leak IMO, MMSI, vessel name, or owner', async () => {
  const pglite = await setupDatabase();
  setTestPool(pglite);

  try {
    // Candidate in Ring 2 (~250 NM)
    await pglite.exec(`
      INSERT INTO vessels_master (
        id, imo_number, mmsi, vessel_name, vessel_type, dwt, draft_meters, 
        service_speed_knots, latitude, longitude, owner_company_id, owner_manager, status
      ) VALUES (
        103, 9833333, 255800333, 'TOP SECRET BULKER', 'Panamax Bulk Carrier', 75000, 14.2,
        12.5, 38.70, -9.10, 201, 'Atlantic Dry Bulk Management', 'ACTIVE'
      );
    `);

    const reqCharterer = new Request('https://test.local/api/v1/owner/pol-radar?pol=ESALG', {
      headers: { 'x-user-id': '33333333-3333-3333-3333-333333333333' },
    });

    const res = await radarHandler(reqCharterer);
    assert.equal(res.status, 200);

    const data = await res.json();
    assert.equal(data.success, true);
    assert.equal(data.blindMode, true, 'Charterer mode must enforce blindMode: true');
    assert.equal(data.expanded_search, true);
    assert.equal(data.search_ring, 2);
    assert.equal(data.effective_radius_nm, 350);
    assert.ok(data.vessels.length > 0);

    const v = data.vessels[0];
    // Strict Anonymity Checks (Zero Leaks)
    assert.equal(v.vessel_name, 'Buque Verificado #1');
    assert.strictEqual(v.imo_number, null, 'IMO must be null in blind mode');
    assert.strictEqual(v.mmsi, null, 'MMSI must be null in blind mode');
    assert.strictEqual(v.owner_manager, null, 'owner_manager must be null');
    assert.strictEqual(v.owner_name, null, 'owner_name must be null');
    assert.strictEqual(v.owner_company_name, null, 'owner_company_name must be null');
    assert.strictEqual(v.contact_email, null, 'contact_email must be null');
    assert.strictEqual(v.contact_phone, null, 'contact_phone must be null');

    // Permitted operational and ring expansion fields
    assert.equal(v.search_ring, 2);
    assert.equal(v.nearest_port_name, 'Lisbon');
    assert.equal(v.nearest_port_country, 'PT');
    assert.ok(v.distance_nm_to_pol > 150);
    assert.ok(v.estimated_ballast_days > 0);
    assert.ok(v.dwt === 75000);
  } finally {
    setTestPool(null);
  }
});

test('4. SUPER_ADMIN receives 200 OK with expansion metadata in both Charterer Mode (blind) and Owner Mode (unblinded)', async () => {
  const pglite = await setupDatabase();
  setTestPool(pglite);

  try {
    await pglite.exec(`
      INSERT INTO vessels_master (
        id, imo_number, mmsi, vessel_name, vessel_type, dwt, draft_meters, 
        service_speed_knots, latitude, longitude, owner_company_id, owner_manager, status
      ) VALUES (
        104, 9844444, 255800444, 'AUDITED FLAGSHIP', 'Capesize Bulk Carrier', 180000, 18.0,
        13.0, 38.70, -9.10, 201, 'Atlantic Dry Bulk Management', 'ACTIVE'
      );
    `);

    // A) SUPER_ADMIN in Owner Mode (default, without blind flag)
    const reqOwnerMode = new Request('https://test.local/api/v1/owner/pol-radar?pol=ESALG', {
      headers: { 'x-user-id': '11111111-1111-1111-1111-111111111111' },
    });
    const resOwnerMode = await radarHandler(reqOwnerMode);
    assert.equal(resOwnerMode.status, 200);

    const dataOwnerMode = await resOwnerMode.json();
    assert.equal(dataOwnerMode.success, true);
    assert.equal(dataOwnerMode.blindMode, false);
    assert.equal(dataOwnerMode.expanded_search, true);
    assert.equal(dataOwnerMode.search_ring, 2);
    assert.equal(dataOwnerMode.effective_radius_nm, 350);
    assert.equal(dataOwnerMode.vessels[0].vessel_name, 'AUDITED FLAGSHIP');
    assert.equal(dataOwnerMode.vessels[0].imo_number, '9844444');
    assert.equal(dataOwnerMode.vessels[0].nearest_port_name, 'Lisbon');

    // B) SUPER_ADMIN in Charterer Mode (with blind=1)
    const reqChartererMode = new Request('https://test.local/api/v1/owner/pol-radar?pol=ESALG&blind=1', {
      headers: { 'x-user-id': '11111111-1111-1111-1111-111111111111' },
    });
    const resChartererMode = await radarHandler(reqChartererMode);
    assert.equal(resChartererMode.status, 200);

    const dataChartererMode = await resChartererMode.json();
    assert.equal(dataChartererMode.success, true);
    assert.equal(dataChartererMode.blindMode, true);
    assert.equal(dataChartererMode.expanded_search, true);
    assert.equal(dataChartererMode.search_ring, 2);
    assert.equal(dataChartererMode.effective_radius_nm, 350);
    assert.equal(dataChartererMode.vessels[0].vessel_name, 'Buque Verificado #1');
    assert.strictEqual(dataChartererMode.vessels[0].imo_number, null);
    assert.equal(dataChartererMode.vessels[0].nearest_port_name, 'Lisbon');
  } finally {
    setTestPool(null);
  }
});

test('5. Owner Mode (OWNER) receives 200 OK with unblinded access and ring expansion metadata', async () => {
  const pglite = await setupDatabase();
  setTestPool(pglite);

  try {
    await pglite.exec(`
      INSERT INTO vessels_master (
        id, imo_number, mmsi, vessel_name, vessel_type, dwt, draft_meters, 
        service_speed_knots, latitude, longitude, owner_company_id, owner_manager, status
      ) VALUES (
        105, 9855555, 255800555, 'MEDITERRANEAN CARRIER', 'Handysize Bulk Carrier', 35000, 10.5,
        11.5, 38.70, -9.10, 201, 'Atlantic Dry Bulk Management', 'ACTIVE'
      );
    `);

    const reqOwner = new Request('https://test.local/api/v1/owner/pol-radar?pol=ESALG', {
      headers: { 'x-user-id': '22222222-2222-2222-2222-222222222222' },
    });
    const resOwner = await radarHandler(reqOwner);
    assert.equal(resOwner.status, 200);

    const data = await resOwner.json();
    assert.equal(data.success, true);
    assert.equal(data.blindMode, false);
    assert.equal(data.expanded_search, true);
    assert.equal(data.search_ring, 2);
    assert.equal(data.effective_radius_nm, 350);
    assert.equal(data.vessels[0].vessel_name, 'MEDITERRANEAN CARRIER');
    assert.equal(data.vessels[0].imo_number, '9855555');
    assert.equal(data.vessels[0].nearest_port_name, 'Lisbon');
    assert.ok(data.vessels[0].estimated_ballast_days > 0);
  } finally {
    setTestPool(null);
  }
});
