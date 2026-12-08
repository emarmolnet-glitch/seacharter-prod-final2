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
const { default: radarHandler, computeAgeBracket, isIacsClassed, buildGearSpecs } = polRadarModule;

const i18nModule = await import('../src/i18n/commercialPortalI18n.mjs');
const { tPortal, COMMERCIAL_PORTAL_TRANSLATIONS } = i18nModule;

// ---------------------------------------------------------------------------
// 1. In-Memory PGlite: blind_specs sanitized construction & rounding in blind mode
// ---------------------------------------------------------------------------
test('1. In blindMode=true with active CHARTERER, candidates return sanitized blind_specs with correct rounding and classifications', async () => {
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

    CREATE TABLE vessels_master (
      id serial PRIMARY KEY,
      imo_number bigint,
      mmsi bigint,
      vessel_name text,
      vessel_type text,
      dwt numeric,
      draft_meters numeric,
      has_gears boolean,
      gear_details text,
      flag text,
      service_speed_knots numeric,
      latitude numeric,
      longitude numeric,
      year_built int,
      loa_meters numeric,
      beam_meters numeric,
      holds_count int,
      hatches_count int,
      grain_capacity numeric,
      bale_capacity numeric,
      classification_society text,
      box_shaped boolean,
      status text,
      owner_company_id integer,
      owner_manager text,
      current_destination text,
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

    INSERT INTO ports_master (unlocode, port_name, country_code, lat, lon)
    VALUES ('ESALG', 'Algeciras', 'ES', 36.1408, -5.4562);

    INSERT INTO organizations (id, name, org_type, subscription_status, trial_ends_at, vetting_status)
    VALUES ('org-charterer-1', 'Active Charterer Inc', 'CHARTERER', 'ACTIVE', null, 'VERIFIED');

    INSERT INTO users (id, organization_id, email, full_name, role, is_active)
    VALUES ('33333333-3333-3333-3333-333333333333', 'org-charterer-1', 'charterer@test.com', 'Charterer Desk', 'CHARTERER', true);

    -- Candidate 1: Geared Handymax with DNV class
    INSERT INTO vessels_master (
      id, imo_number, mmsi, vessel_name, vessel_type, dwt, draft_meters,
      has_gears, gear_details, flag, service_speed_knots, latitude, longitude,
      year_built, loa_meters, beam_meters, holds_count, hatches_count,
      grain_capacity, bale_capacity, classification_society, box_shaped, status
    ) VALUES (
      1, 9111111, 224111111, 'MED STAR', 'Bulk Carrier', 45000, 10.5,
      true, '4 x 30t SWL Cranes (Liebherr)', 'Panama', 12.0, 36.1423, -5.4128,
      2018, 189.9, 32.2, 5, 5,
      58340, 56210, 'DNV', true, 'ACTIVE'
    );

    -- Candidate 2: Gearless coaster with non-IACS class
    INSERT INTO vessels_master (
      id, imo_number, mmsi, vessel_name, vessel_type, dwt, draft_meters,
      has_gears, gear_details, flag, service_speed_knots, latitude, longitude,
      year_built, loa_meters, beam_meters, holds_count, hatches_count,
      grain_capacity, bale_capacity, classification_society, box_shaped, status
    ) VALUES (
      2, 9222222, 224222222, 'IBERIAN FEEDER', 'General Cargo', 8500, 6.2,
      false, 'Gearless cellular', 'Cyprus', 11.5, 36.2189, -5.3341,
      2005, 119.4, 18.8, 2, 2,
      11250, 10890, 'Non-IACS Maritime Registry', false, 'ACTIVE'
    );
  `);

  setTestPool(pglite);

  const req = new Request('https://test.local/api/v1/owner/pol-radar?pol=ESALG', {
    headers: { 'x-user-id': '33333333-3333-3333-3333-333333333333' },
  });

  const res = await radarHandler(req);
  assert.equal(res.status, 200);

  const data = await res.json();
  assert.equal(data.success, true);
  assert.equal(data.blindMode, true);
  assert.equal(data.vessels.length, 2);

  const v1 = data.vessels.find((v) => v.id === 1);
  assert.ok(v1, 'Vessel 1 must be present');
  assert.ok(v1.blind_specs, 'Vessel 1 must have blind_specs');

  // LOA and Beam rounded to nearest integer (189.9 -> 190, 32.2 -> 32)
  assert.strictEqual(v1.blind_specs.loa_approx_m, 190);
  assert.strictEqual(v1.blind_specs.beam_approx_m, 32);
  assert.strictEqual(v1.blind_specs.draft_max_m, 10.5);

  // Grain and Bale rounded to nearest 100 (58340 -> 58300, 56210 -> 56200)
  assert.strictEqual(v1.blind_specs.grain_cbm_approx, 58300);
  assert.strictEqual(v1.blind_specs.bale_cbm_approx, 56200);

  // Holds and hatches
  assert.strictEqual(v1.blind_specs.holds_count, 5);
  assert.strictEqual(v1.blind_specs.hatches_count, 5);

  // Gear specs: Geared boolean and generic SWL summary without manufacturer names
  assert.strictEqual(v1.blind_specs.geared, true);
  assert.strictEqual(v1.blind_specs.gear_summary, 'Geared (4 x 30t SWL)');
  assert.doesNotMatch(v1.blind_specs.gear_summary, /Liebherr|MacGregor/i, 'No manufacturer names allowed');

  // Age bracket (built in 2018): age in 2026 is 8 -> '< 10'
  assert.strictEqual(v1.blind_specs.age_bracket, '< 10');

  // IACS Classed: DNV is IACS -> true
  assert.strictEqual(v1.blind_specs.iacs_classed, true);
  assert.strictEqual(v1.blind_specs.box_shaped, true);

  // Candidate 2 checks
  const v2 = data.vessels.find((v) => v.id === 2);
  assert.ok(v2, 'Vessel 2 must be present');
  assert.strictEqual(v2.blind_specs.loa_approx_m, 119);
  assert.strictEqual(v2.blind_specs.beam_approx_m, 19);
  assert.strictEqual(v2.blind_specs.geared, false);
  assert.strictEqual(v2.blind_specs.gear_summary, 'Gearless');
  assert.strictEqual(v2.blind_specs.grain_cbm_approx, 11300);
  assert.strictEqual(v2.blind_specs.bale_cbm_approx, 10900);
  assert.strictEqual(v2.blind_specs.age_bracket, '> 20'); // built in 2005 -> 21 yrs in 2026 -> '> 20'
  assert.strictEqual(v2.blind_specs.iacs_classed, false);
  assert.strictEqual(v2.blind_specs.box_shaped, false);
});

// ---------------------------------------------------------------------------
// 2. Strict Zero-Leak: No exact or identifying technical fields leaked in blind mode
// ---------------------------------------------------------------------------
test('2. Strict Zero-Leak: json payload in blind mode never leaks exact year_built, loa_meters, beam_meters, classification_society, imo, mmsi or contacts', async () => {
  const pglite = new PGlite();

  await pglite.exec(`
    CREATE TABLE ports_master (id serial PRIMARY KEY, unlocode text, port_name text, country_code text, lat numeric, lon numeric, berth_draft_m numeric);
    CREATE TABLE organizations (id text PRIMARY KEY, name text, org_type text, subscription_status text, trial_ends_at timestamptz, vetting_status text);
    CREATE TABLE users (id text PRIMARY KEY, organization_id text, email text, full_name text, role text, is_active boolean);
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
      latitude numeric,
      longitude numeric,
      year_built int,
      loa_meters numeric,
      beam_meters numeric,
      grain_capacity numeric,
      bale_capacity numeric,
      classification_society text,
      owner_manager text,
      status text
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
    CREATE TABLE owner_vessel_positions (id text PRIMARY KEY, imo_number text, organization_id text, updated_at timestamptz);

    INSERT INTO ports_master (unlocode, port_name, lat, lon) VALUES ('ESALG', 'Algeciras', 36.1408, -5.4562);
    INSERT INTO organizations (id, name, org_type, subscription_status, vetting_status) VALUES ('org-c2', 'Charterer Corp', 'CHARTERER', 'ACTIVE', 'VERIFIED');
    INSERT INTO users (id, organization_id, email, full_name, role, is_active) VALUES ('22222222-2222-2222-2222-222222222222', 'org-c2', 'c@corp.com', 'User C2', 'CHARTERER', true);

    INSERT INTO vessels_master (
      id, imo_number, mmsi, vessel_name, vessel_type, dwt, draft_meters,
      has_gears, flag, latitude, longitude, year_built, loa_meters, beam_meters,
      grain_capacity, bale_capacity, classification_society, owner_manager, status
    ) VALUES (
      10, 9384756, 224998877, 'EQUASIS TARGET', 'Bulk Carrier', 38000, 9.8,
      true, 'Panama', 36.14, -5.45, 2012, 179.88, 28.45,
      48235, 46112, 'Lloyds Register', 'Secret Shipowner Ltd', 'ACTIVE'
    );
  `);

  setTestPool(pglite);

  const req = new Request('https://test.local/api/v1/owner/pol-radar?pol=ESALG', {
    headers: { 'x-user-id': '22222222-2222-2222-2222-222222222222' },
  });

  const res = await radarHandler(req);
  assert.equal(res.status, 200);

  const data = await res.json();
  const v = data.vessels[0];

  // Anonymous vessel name
  assert.strictEqual(v.vessel_name, 'Buque Verificado #1');

  // Direct confidential fields must be NULL
  assert.strictEqual(v.imo_number, null);
  assert.strictEqual(v.mmsi, null);
  assert.strictEqual(v.flag, null);
  assert.strictEqual(v.owner_manager, null);
  assert.strictEqual(v.owner_name, null);
  assert.strictEqual(v.contact_email, null);

  // Exact technical fields must NEVER exist on the vessel object
  assert.strictEqual(v.year_built, undefined, 'year_built must not be leaked');
  assert.strictEqual(v.built_year, undefined, 'built_year must not be leaked');
  assert.strictEqual(v.loa_meters, undefined, 'loa_meters must not be leaked');
  assert.strictEqual(v.loa, undefined, 'loa must not be leaked');
  assert.strictEqual(v.beam_meters, undefined, 'beam_meters must not be leaked');
  assert.strictEqual(v.beam, undefined, 'beam must not be leaked');
  assert.strictEqual(v.grain_capacity, undefined, 'grain_capacity must not be leaked');
  assert.strictEqual(v.bale_capacity, undefined, 'bale_capacity must not be leaked');
  assert.strictEqual(v.classification_society, undefined, 'classification_society must not be leaked');
  assert.strictEqual(v.class_society, undefined, 'class_society must not be leaked');
  assert.strictEqual(v.shipyard, undefined, 'shipyard must not be leaked');
  assert.strictEqual(v.builder, undefined, 'builder must not be leaked');

  // JSON payload string check: verify exact identifying values are absent from JSON
  const jsonStr = JSON.stringify(data);
  assert.ok(!jsonStr.includes('9384756'), 'IMO number must not appear in JSON payload');
  assert.ok(!jsonStr.includes('224998877'), 'MMSI must not appear in JSON payload');
  assert.ok(!jsonStr.includes('EQUASIS TARGET'), 'Vessel real name must not appear in JSON payload');
  assert.ok(!jsonStr.includes('Secret Shipowner Ltd'), 'Owner name must not appear in JSON payload');
  assert.ok(!jsonStr.includes('179.88'), 'Exact LOA must not appear in JSON payload');
  assert.ok(!jsonStr.includes('28.45'), 'Exact Beam must not appear in JSON payload');
  assert.ok(!jsonStr.includes('48235'), 'Exact grain capacity must not appear in JSON payload');
  assert.ok(!jsonStr.includes('Lloyds Register'), 'Exact class society name must not appear in JSON payload');
});

// ---------------------------------------------------------------------------
// 3. Schema Compatibility: Graceful 200 OK when optional technical columns are missing
// ---------------------------------------------------------------------------
test('3. Schema Compatibility: Responds 200 OK without errors when vessels_master lacks optional columns', async () => {
  const pglite = new PGlite();

  // Create a minimal table WITHOUT loa_meters, beam_meters, year_built, holds_count, etc.
  await pglite.exec(`
    CREATE TABLE ports_master (id serial PRIMARY KEY, unlocode text, port_name text, country_code text, lat numeric, lon numeric, berth_draft_m numeric);
    CREATE TABLE organizations (id text PRIMARY KEY, name text, org_type text, subscription_status text, trial_ends_at timestamptz, vetting_status text);
    CREATE TABLE users (id text PRIMARY KEY, organization_id text, email text, full_name text, role text, is_active boolean);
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
      latitude numeric,
      longitude numeric,
      status text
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
    CREATE TABLE owner_vessel_positions (id text PRIMARY KEY, imo_number text, organization_id text, updated_at timestamptz);

    INSERT INTO ports_master (unlocode, port_name, lat, lon) VALUES ('ESALG', 'Algeciras', 36.1408, -5.4562);
    INSERT INTO organizations (id, name, org_type, subscription_status, vetting_status) VALUES ('org-c3', 'Charterer Corp', 'CHARTERER', 'ACTIVE', 'VERIFIED');
    INSERT INTO users (id, organization_id, email, full_name, role, is_active) VALUES ('33333333-4444-5555-6666-777777777777', 'org-c3', 'c3@corp.com', 'User C3', 'CHARTERER', true);

    INSERT INTO vessels_master (
      id, imo_number, mmsi, vessel_name, vessel_type, dwt, draft_meters,
      has_gears, flag, latitude, longitude, status
    ) VALUES (
      20, 9555555, 224555555, 'MINIMAL VESSEL', 'General Cargo', 15000, 7.5,
      true, 'Malta', 36.14, -5.45, 'ACTIVE'
    );
  `);

  setTestPool(pglite);

  const req = new Request('https://test.local/api/v1/owner/pol-radar?pol=ESALG', {
    headers: { 'x-user-id': '33333333-4444-5555-6666-777777777777' },
  });

  const res = await radarHandler(req);
  assert.equal(res.status, 200, 'Must respond with 200 OK despite missing optional columns');

  const data = await res.json();
  assert.equal(data.success, true);
  assert.equal(data.blindMode, true);
  assert.equal(data.vessels.length, 1);

  const v = data.vessels[0];
  assert.ok(v.blind_specs);
  assert.strictEqual(v.blind_specs.loa_approx_m, null);
  assert.strictEqual(v.blind_specs.beam_approx_m, null);
  assert.strictEqual(v.blind_specs.age_bracket, null);
  assert.strictEqual(v.blind_specs.iacs_classed, null);
  assert.strictEqual(v.blind_specs.holds_count, null);
  assert.strictEqual(v.blind_specs.hatches_count, null);
  assert.strictEqual(v.blind_specs.geared, true);
});

// ---------------------------------------------------------------------------
// 4. Static Verification on ShipperPortalWorkspace.jsx & commercialPortalI18n.mjs
// ---------------------------------------------------------------------------
test('4. Static Verification: ShipperPortalWorkspace.jsx uses tPortal title fix, modal translations exist, and zero DataBridge or IMO references in modal', () => {
  const shipperPortalSource = readFileSync(path.resolve('src/components/ShipperPortalWorkspace.jsx'), 'utf8');

  // PR 8 Pending Fix: card title uses tPortal(v.vessel_name || `Buque Verificado #${idx + 1}`, lang)
  assert.match(
    shipperPortalSource,
    /tPortal\(v\.vessel_name\s*\|\|\s*`Buque Verificado #\$\{idx \+ 1\}`,\s*lang\)/,
    'Card title must use tPortal(v.vessel_name || `Buque Verificado #${idx + 1}`, lang)'
  );

  // Modal header uses same format
  assert.match(
    shipperPortalSource,
    /tPortal\(\s*activeBlindSpecVessel\.vessel\?\.vessel_name\s*\|\|\s*`Buque Verificado #\$\{\(activeBlindSpecVessel\.idx \?\? 0\) \+ 1\}`,\s*lang\s*\)/,
    'Modal header must use tPortal(activeBlindSpecVessel.vessel?.vessel_name || ...)'
  );

  // activeBlindSpecVessel state
  assert.match(shipperPortalSource, /activeBlindSpecVessel/, 'Must define activeBlindSpecVessel state');

  // Two clear buttons in radar cards
  assert.match(shipperPortalSource, /Ver Ficha Técnica/, 'Must have Ver Ficha Técnica button');
  assert.match(shipperPortalSource, /Solicitar Cotización/, 'Must have Solicitar Cotización button');

  // Technical Spec modal blocks exist
  assert.match(shipperPortalSource, /Posición y Estado Operativo/, 'Block 1 title must exist');
  assert.match(shipperPortalSource, /Dimensiones de Muelle \(aprox\.\)/, 'Block 2 title must exist');
  assert.match(shipperPortalSource, /Equipo y Capacidad de Carga/, 'Block 3 title must exist');
  assert.match(shipperPortalSource, /Perfil de Seguro y Vetting/, 'Block 4 title must exist');
  assert.match(shipperPortalSource, /Eslora aprox\. \(LOA\)/, 'LOA spec must exist');
  assert.match(shipperPortalSource, /Manga aprox\. \(Beam\)/, 'Beam spec must exist');
  assert.match(shipperPortalSource, /Grúas \/ Gear/, 'Gear spec must exist');
  assert.match(shipperPortalSource, /Bodegas \/ Escotillas/, 'Holds spec must exist');
  assert.match(shipperPortalSource, /Capacidad Grain aprox\./, 'Grain capacity spec must exist');
  assert.match(shipperPortalSource, /Capacidad Bale aprox\./, 'Bale capacity spec must exist');
  assert.match(shipperPortalSource, /Tramo de Edad/, 'Age bracket spec must exist');
  assert.match(shipperPortalSource, /Clasificación/, 'Classification spec must exist');

  // Modal footer CTA button closes modal and requests quote without duplicate emoji in key
  assert.match(shipperPortalSource, /<span>\{tPortal\('Solicitar Cotización para este Buque',\s*lang\)\}<\/span>/, 'CTA button text must use clean key without duplicate emoji');
  assert.match(shipperPortalSource, /tPortal\('📦 En lastre \(est\. AIS\)',\s*lang\)/, 'Modal block 1 must use standard BALLAST key');
  assert.match(shipperPortalSource, /setActiveBlindSpecVessel\(null\)/, 'Must be able to close modal');

  // i18n Dictionary verification: all keys translate properly
  assert.equal(tPortal('Buque Verificado #1', 'en'), 'Verified Vessel #1');
  assert.equal(tPortal('Buque Verificado #12', 'en'), 'Verified Vessel #12');
  assert.equal(tPortal('Ver Ficha Técnica', 'en'), 'Technical Specs');
  assert.equal(tPortal('📋 Ver Ficha Técnica', 'en'), '📋 Technical Specs');
  assert.equal(tPortal('Posición y Estado Operativo', 'en'), 'Position & Operational Status');
  assert.equal(tPortal('Dimensiones de Muelle (aprox.)', 'en'), 'Berth Dimensions (approx.)');
  assert.equal(tPortal('Equipo y Capacidad de Carga', 'en'), 'Gear & Cargo Capacity');
  assert.equal(tPortal('Perfil de Seguro y Vetting', 'en'), 'Insurance & Vetting Profile');
  assert.equal(tPortal('Consultar en oferta', 'en'), 'Available upon quote');
  assert.equal(tPortal('Available upon quote', 'es'), 'Consultar en oferta');
  assert.equal(tPortal('IACS Verificada', 'en'), 'IACS Verified');
  assert.equal(tPortal('Por confirmar', 'en'), 'To be confirmed');
  assert.equal(tPortal('< 10 años', 'en'), '< 10 years');
  assert.equal(tPortal('10–15 años', 'en'), '10–15 years');
  assert.equal(tPortal('15–20 años', 'en'), '15–20 years');
  assert.equal(tPortal('> 20 años', 'en'), '> 20 years');
  assert.equal(tPortal('Gearless', 'en'), 'Gearless');
  assert.equal(tPortal('Geared', 'en'), 'Geared');
  assert.equal(tPortal('Bodega Box / Abierta', 'en'), 'Box-Shaped / Open Hold');
  assert.equal(tPortal('Cerrar', 'en'), 'Close');
  assert.equal(tPortal('✉️ Solicitar Cotización para este Buque', 'en'), '✉️ Request Quote for this Vessel');

  // Strict restriction: Extract the modal JSX and verify zero references to DataBridge or IMO
  const modalMatch = shipperPortalSource.match(/MODAL CIEGO DE FICHA TÉCNICA DEL BUQUE[\s\S]*?<\/div>,\s*document\.body\s*\)/);
  assert.ok(modalMatch, 'Modal code block must exist');
  const modalCode = modalMatch[0];

  assert.doesNotMatch(modalCode, /DataBridge/i, 'No DataBridge reference allowed in technical specs modal');
  assert.doesNotMatch(modalCode, /\bIMO\b/, 'No IMO reference allowed in technical specs modal');
});

// ---------------------------------------------------------------------------
// 5. Fallback to h15_technical_sheet in source_payload
// ---------------------------------------------------------------------------
test('5. Fallback to h15_technical_sheet in source_payload populates blind_specs when columns and top-level payload are null', async () => {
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

    CREATE TABLE vessels_master (
      id serial PRIMARY KEY,
      imo_number bigint,
      mmsi bigint,
      vessel_name text,
      vessel_type text,
      dwt numeric,
      draft_meters numeric,
      flag text,
      latitude numeric,
      longitude numeric,
      source_payload jsonb,
      status text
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
      organization_id text,
      updated_at timestamptz
    );

    INSERT INTO ports_master (unlocode, port_name, country_code, lat, lon, berth_draft_m)
    VALUES ('ESALG', 'Algeciras', 'ES', 36.1408, -5.4562, 16.5);

    INSERT INTO organizations (id, name, org_type, subscription_status, vetting_status)
    VALUES ('org-charterer-h15', 'Charterer H15 Org', 'CHARTERER', 'ACTIVE', 'VERIFIED');

    INSERT INTO users (id, organization_id, email, full_name, role, is_active)
    VALUES ('55555555-5555-5555-5555-555555555555', 'org-charterer-h15', 'charterer-h15@example.com', 'Charterer H15', 'CHARTERER', true);

    INSERT INTO vessels_master (
      id, imo_number, mmsi, vessel_name, vessel_type, dwt, draft_meters,
      latitude, longitude, source_payload, status
    ) VALUES (
      1, 9999991, 222222221, 'MV H15 Carrier', 'Bulk Carrier', 38000, 10.4,
      36.20, -5.30,
      '{"h15_technical_sheet": {"loa_meters": 179.9, "beam_meters": 28.4, "year_built": 2018, "has_gears": true, "cranes_swl": "4x30 MT SWL", "holds_count": 5, "hatches_count": 5, "grain_cbm": 48220, "bale_cbm": 46110, "class_society": "DNV", "box_shaped": true}}'::jsonb,
      'ACTIVE'
    );
  `);

  setTestPool(pglite);

  const req = new Request('https://test.local/api/v1/owner/pol-radar?pol=ESALG&radius_nm=300', {
    headers: {
      'x-user-id': '55555555-5555-5555-5555-555555555555',
    },
  });

  const res = await radarHandler(req);
  assert.equal(res.status, 200);

  const data = await res.json();
  assert.equal(data.success, true);
  assert.equal(data.blindMode, true);
  assert.equal(data.vessels.length, 1);

  const v = data.vessels[0];
  assert.ok(v.blind_specs, 'blind_specs must be generated from h15_technical_sheet');
  assert.strictEqual(v.blind_specs.loa_approx_m, 180, 'LOA from h15 should be rounded to 180');
  assert.strictEqual(v.blind_specs.beam_approx_m, 28, 'Beam from h15 should be rounded to 28');
  assert.strictEqual(v.blind_specs.geared, true);
  assert.strictEqual(v.blind_specs.gear_summary, 'Geared (4 x 30t SWL)');
  assert.strictEqual(v.blind_specs.holds_count, 5);
  assert.strictEqual(v.blind_specs.hatches_count, 5);
  assert.strictEqual(v.blind_specs.grain_cbm_approx, 48200);
  assert.strictEqual(v.blind_specs.bale_cbm_approx, 46100);
  assert.strictEqual(v.blind_specs.iacs_classed, true);
  assert.strictEqual(v.blind_specs.box_shaped, true);
});
