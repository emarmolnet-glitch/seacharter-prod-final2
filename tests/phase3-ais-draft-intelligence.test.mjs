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

const aisModule = loadTs('./netlify/functions/_shared/ais-draft-intelligence.ts');
const {
  classifyVesselAisIntelligence,
  normalizeAisDestination,
  computeFleetAisSummary,
  buildVesselOpenSuggestion,
} = aisModule;

const fleetHandler = loadTs('./netlify/functions/owner-fleet.ts').default;

test('1. Clasificación de calado: >=80% -> LADEN, 68-79% -> PART_LADEN, <68% -> BALLAST, 0 / null / >1.15*max -> UNKNOWN', () => {
  // Case A: 85% -> LADEN
  const resLaden = classifyVesselAisIntelligence({
    currentDraught: 8.5,
    maxDraft: 10.0,
  });
  assert.equal(resLaden.loadCondition, 'LADEN');
  assert.equal(resLaden.draftPct, 85);
  assert.equal(resLaden.currentDraught, 8.5);
  assert.equal(resLaden.maxDraft, 10.0);

  // Exact 80% boundary
  const res80 = classifyVesselAisIntelligence({
    currentDraught: 8.0,
    maxDraft: 10.0,
  });
  assert.equal(res80.loadCondition, 'LADEN');
  assert.equal(res80.draftPct, 80);

  // Case B: 72% -> PART_LADEN
  const resPartLaden = classifyVesselAisIntelligence({
    currentDraught: 7.2,
    maxDraft: 10.0,
  });
  assert.equal(resPartLaden.loadCondition, 'PART_LADEN');
  assert.equal(resPartLaden.draftPct, 72);

  // Exact 68% boundary
  const res68 = classifyVesselAisIntelligence({
    currentDraught: 6.8,
    maxDraft: 10.0,
  });
  assert.equal(res68.loadCondition, 'PART_LADEN');
  assert.equal(res68.draftPct, 68);

  // Case C: 60% -> BALLAST
  const resBallast = classifyVesselAisIntelligence({
    currentDraught: 6.0,
    maxDraft: 10.0,
  });
  assert.equal(resBallast.loadCondition, 'BALLAST');
  assert.equal(resBallast.draftPct, 60);

  // Case D: Zero draught (corrupt AIS 0m) -> UNKNOWN, draftPct null
  const resZero = classifyVesselAisIntelligence({
    currentDraught: 0,
    maxDraft: 10.0,
  });
  assert.equal(resZero.loadCondition, 'UNKNOWN');
  assert.equal(resZero.draftPct, null);
  assert.equal(resZero.currentDraught, null);

  // Case E: Missing draught (null / undefined) -> UNKNOWN
  const resNull = classifyVesselAisIntelligence({
    currentDraught: null,
    maxDraft: 10.0,
  });
  assert.equal(resNull.loadCondition, 'UNKNOWN');
  assert.equal(resNull.draftPct, null);

  // Case F: Corrupt draught exceeding 1.15 * maxDraft (e.g. 99.9m or 12.0m on a 10m vessel) -> UNKNOWN
  const resExcess = classifyVesselAisIntelligence({
    currentDraught: 12.5,
    maxDraft: 10.0,
  });
  assert.equal(resExcess.loadCondition, 'UNKNOWN');
  assert.equal(resExcess.draftPct, null);
  assert.equal(resExcess.currentDraught, null);

  // Case G: String with "m" or comma (e.g. "8,2 m")
  const resString = classifyVesselAisIntelligence({
    currentDraught: '8,2 m',
    maxDraft: '10.0',
  });
  assert.equal(resString.loadCondition, 'LADEN');
  assert.equal(resString.draftPct, 82);
  assert.equal(resString.currentDraught, 8.2);
});

test('2. Clasificación operativa: Moored (5), At Anchor (1), Underway (0) + fallback por SOG y etiquetas combinadas', () => {
  // Case A: Moored (5)
  const resMoored = classifyVesselAisIntelligence({
    navStatus: 5,
    sog: 0.1,
  });
  assert.equal(resMoored.operationalState, 'MOORED');
  assert.equal(resMoored.statusLabel, 'Atracado · En operativa');

  // Case B: At Anchor (1) with Ballast
  const resAnchored = classifyVesselAisIntelligence({
    navStatus: 1,
    currentDraught: 5.5,
    maxDraft: 10.0,
  });
  assert.equal(resAnchored.operationalState, 'ANCHORED');
  assert.equal(resAnchored.loadCondition, 'BALLAST');
  assert.equal(resAnchored.statusLabel, 'Fondeado · En lastre');

  // Case C: Underway (0) with Laden
  const resUnderway = classifyVesselAisIntelligence({
    navStatus: 0,
    sog: 11.5,
    currentDraught: 8.5,
    maxDraft: 10.0,
  });
  assert.equal(resUnderway.operationalState, 'UNDERWAY');
  assert.equal(resUnderway.loadCondition, 'LADEN');
  assert.equal(resUnderway.statusLabel, 'Navegando · Cargado');

  // Case D: Underway with Part Laden
  const resUnderwayPart = classifyVesselAisIntelligence({
    navStatus: 'underway',
    currentDraught: 7.5,
    maxDraft: 10.0,
  });
  assert.equal(resUnderwayPart.operationalState, 'UNDERWAY');
  assert.equal(resUnderwayPart.loadCondition, 'PART_LADEN');
  assert.equal(resUnderwayPart.statusLabel, 'Navegando · Carga parcial');

  // Case E: Fallback by SOG >= 0.8 when navStatus is null -> UNDERWAY
  const resSogUnderway = classifyVesselAisIntelligence({
    navStatus: null,
    sog: 10.2,
    currentDraught: 6.0,
    maxDraft: 10.0,
  });
  assert.equal(resSogUnderway.operationalState, 'UNDERWAY');
  assert.equal(resSogUnderway.statusLabel, 'Navegando · En lastre');

  // Case F: Fallback by SOG < 0.8 when navStatus is null -> ANCHORED
  const resSogAnchored = classifyVesselAisIntelligence({
    navStatus: null,
    sog: 0.2,
    currentDraught: 8.5,
    maxDraft: 10.0,
  });
  assert.equal(resSogAnchored.operationalState, 'ANCHORED');
  assert.equal(resSogAnchored.statusLabel, 'Fondeado · Cargado');

  // Case G: No SOG and no navStatus -> UNKNOWN
  const resUnknown = classifyVesselAisIntelligence({});
  assert.equal(resUnknown.operationalState, 'UNKNOWN');
  assert.equal(resUnknown.statusLabel, 'Sin telemetría AIS');

  // Case H: Empty string navStatus ("") with sog = null must return UNKNOWN (never UNDERWAY)
  const resEmptyNav = classifyVesselAisIntelligence({
    navStatus: '',
    sog: null,
  });
  assert.equal(resEmptyNav.operationalState, 'UNKNOWN');
  assert.equal(resEmptyNav.statusLabel, 'Sin telemetría AIS');
});

test('3. Normalización de destino AIS: ES BCN, PTAVE, FOR ORDERS, TBN, vacío y prefijos basura', () => {
  // Case A: UN/LOCODE with space "ES BCN"
  const normEsBcn = normalizeAisDestination('ES BCN');
  assert.equal(normEsBcn.cleanDestination, 'Barcelona (ES)');
  assert.equal(normEsBcn.isForOrders, false);

  // Case B: UN/LOCODE without space "PTAVE"
  const normPtAve = normalizeAisDestination('PTAVE');
  assert.equal(normPtAve.cleanDestination, 'Aveiro (PT)');
  assert.equal(normPtAve.isForOrders, false);

  // Case C: Leading punctuation junk ">ES BCN" or "..ROTTERDAM"
  const normJunk = normalizeAisDestination('>ES BCN');
  assert.equal(normJunk.cleanDestination, 'Barcelona (ES)');
  assert.equal(normJunk.rawDestination, '>ES BCN');

  // Case D: "FOR ORDERS" pattern
  const normOrders = normalizeAisDestination('FOR ORDERS');
  assert.equal(normOrders.cleanDestination, 'FOR ORDERS');
  assert.equal(normOrders.isForOrders, true);

  // Case E: "TBN"
  const normTbn = normalizeAisDestination('TBN');
  assert.equal(normTbn.cleanDestination, 'FOR ORDERS');
  assert.equal(normTbn.isForOrders, true);

  // Case F: "AWAIT ORDERS"
  const normAwait = normalizeAisDestination('AWAIT ORDERS');
  assert.equal(normAwait.cleanDestination, 'FOR ORDERS');
  assert.equal(normAwait.isForOrders, true);

  // Case G: Empty / null
  const normEmpty = normalizeAisDestination('');
  assert.equal(normEmpty.cleanDestination, '');
  assert.equal(normEmpty.isForOrders, false);

  const normNull = normalizeAisDestination(null);
  assert.equal(normNull.cleanDestination, '');
  assert.equal(normNull.isForOrders, false);

  // Case H: Custom ports dictionary override
  const customPorts = {
    DZORN: 'Oran Commercial Port (DZ)',
  };
  const normCustom = normalizeAisDestination('DZ ORN', customPorts);
  assert.equal(normCustom.cleanDestination, 'Oran Commercial Port (DZ)');

  // Case I: 5-letter destinations without space and not in code dictionary (e.g. CADIZ, GIJON) must title-case as port names, not split
  const normCadiz = normalizeAisDestination('CADIZ');
  assert.equal(normCadiz.cleanDestination, 'Cadiz');
  const normGijon = normalizeAisDestination('GIJON');
  assert.equal(normGijon.cleanDestination, 'Gijon');
});

test('4. Integración en PGlite con owner-fleet.ts: devuelve aisIntelligence y fleetAisSummary, degradación a UNKNOWN y aislamiento multi-tenant', async () => {
  const pglite = new PGlite();

  // Create minimal schema for owner-fleet test
  await pglite.exec(`
    CREATE TABLE organizations (
      id text PRIMARY KEY,
      name text NOT NULL,
      org_type text NOT NULL,
      subscription_status text DEFAULT 'ACTIVE',
      vetting_status text DEFAULT 'VERIFIED',
      linked_company_id text,
      trial_ends_at timestamptz DEFAULT (NOW() + INTERVAL '15 days')
    );

    CREATE TABLE users (
      id text PRIMARY KEY,
      organization_id text NOT NULL,
      email text NOT NULL,
      role text NOT NULL,
      full_name text DEFAULT 'Ops User',
      is_active boolean DEFAULT true
    );

    CREATE TABLE owner_vessel_positions (
      id text PRIMARY KEY,
      organization_id text NOT NULL,
      imo_number text NOT NULL,
      open_port text,
      open_date date,
      public_zone_label text,
      dwt_range_label text,
      commercial_status text DEFAULT 'OPEN',
      is_public_anonymized boolean DEFAULT true,
      notes text,
      updated_at timestamptz DEFAULT now()
    );

    CREATE TABLE vessels_master (
      id serial PRIMARY KEY,
      imo_number integer UNIQUE,
      mmsi text,
      vessel_name text,
      vessel_type text,
      dwt integer,
      draft_meters numeric,
      flag text,
      year_built integer,
      gross_tonnage numeric,
      net_tonnage numeric,
      loa_meters numeric,
      beam_meters numeric,
      latitude numeric,
      longitude numeric,
      owner_manager text,
      has_gears boolean,
      current_destination text
    );

    CREATE TABLE ais_vessels (
      imo_number text,
      mmsi text,
      vessel_name text,
      latitude numeric,
      longitude numeric,
      speed numeric,
      navigational_status text,
      destination text,
      draught text,
      eta timestamptz,
      last_seen_at timestamptz,
      updated_at timestamptz DEFAULT now()
    );

    CREATE TABLE ports_master (
      unlocode text PRIMARY KEY,
      port_name text NOT NULL,
      country_code text
    );

    CREATE TABLE voyages_tracking (
      id text PRIMARY KEY,
      owner_org_id text,
      charterer_org_id text,
      imo_number text,
      mmsi text,
      vessel_name text,
      contract_ref text,
      current_status text,
      current_phase integer,
      cargo_name text,
      cargo_quantity_mt numeric,
      pol_name text,
      pod_name text,
      closed_at timestamptz,
      dynamic_eta_at timestamptz,
      route_progress_pct numeric,
      demurrage_usd numeric,
      port_costs_usd numeric,
      ais_latitude numeric,
      ais_longitude numeric,
      ais_updated_at timestamptz,
      remaining_distance_nm numeric,
      average_speed_knots numeric,
      updated_at timestamptz DEFAULT now()
    );
  `);

  // Seed organizations & users
  await pglite.exec(`
    INSERT INTO organizations (id, name, org_type, subscription_status)
    VALUES 
      ('org-alpha', 'Alpha Shipping Ltd', 'OWNER', 'ACTIVE'),
      ('org-beta', 'Beta Bulk Corp', 'OWNER', 'ACTIVE');

    INSERT INTO users (id, organization_id, email, role)
    VALUES 
      ('user-alpha', 'org-alpha', 'ops@alphashipping.com', 'OWNER'),
      ('user-beta', 'org-beta', 'ops@betabulk.com', 'OWNER');
  `);

  // Seed ports_master
  await pglite.exec(`
    INSERT INTO ports_master (unlocode, port_name, country_code)
    VALUES 
      ('ESBCN', 'Barcelona', 'ES'),
      ('PTAVE', 'Aveiro', 'PT');
  `);

  // Seed vessels_master
  await pglite.exec(`
    INSERT INTO vessels_master (imo_number, mmsi, vessel_name, dwt, draft_meters, vessel_type)
    VALUES 
      (9123456, '224111000', 'M/V ALPHA CARRIER', 35000, 10.0, 'Bulk Carrier'),
      (9654321, '224222000', 'M/V ALPHA TRADER', 28000, 8.0, 'General Cargo'),
      (9999999, '224333000', 'M/V ALPHA PIONEER', 20000, 7.5, 'Mini Bulker'),
      (9888888, '224444000', 'M/V BETA VOYAGER', 45000, 11.5, 'Bulk Carrier');
  `);

  // Seed positions
  // Org Alpha has 3 vessels:
  // - 9123456: Telemetry in ais_vessels (LADEN, Underway)
  // - 9654321: Telemetry in ais_vessels (BALLAST, Anchored, stale > 24h)
  // - 9999999: NO Telemetry in ais_vessels (clean UNKNOWN degradation)
  // Org Beta has 1 vessel:
  // - 9888888: Isolated from Org Alpha
  await pglite.exec(`
    INSERT INTO owner_vessel_positions (id, organization_id, imo_number, open_port, open_date, commercial_status)
    VALUES 
      ('pos-1', 'org-alpha', '9123456', 'Barcelona', '2026-12-28', 'OPEN'),
      ('pos-2', 'org-alpha', '9654321', 'Aveiro', '2026-12-30', 'OPEN'),
      ('pos-3', 'org-alpha', '9999999', 'Gijon', '2027-01-05', 'OPEN'),
      ('pos-4', 'org-beta', '9888888', 'Rotterdam', '2026-12-29', 'OPEN');
  `);

  // Seed ais_vessels
  await pglite.exec(`
    INSERT INTO ais_vessels (imo_number, mmsi, vessel_name, latitude, longitude, speed, draught, destination, navigational_status, last_seen_at)
    VALUES 
      ('9123456', '224111000', 'ALPHA CARRIER', 41.35, 2.18, 11.8, '8.5', 'ES BCN', '0', NOW() - INTERVAL '15 minutes'),
      ('9654321', '224222000', 'ALPHA TRADER', 40.64, -8.72, 0.2, '5.2', 'PTAVE', '1', NOW() - INTERVAL '26 hours');
  `);

  setTestPool(pglite);

  // Request fleet as User Alpha
  const reqAlpha = new Request('http://localhost/api/v1/owner/fleet', {
    method: 'GET',
    headers: {
      'x-user-id': 'user-alpha',
      'x-organization-id': 'org-alpha',
      'x-role': 'OWNER',
    },
  });

  const resAlpha = await fleetHandler(reqAlpha, {});
  assert.equal(resAlpha.status, 200, 'Endpoint must return HTTP 200 OK');

  const dataAlpha = await resAlpha.json();
  assert.equal(dataAlpha.success, true);
  assert.equal(dataAlpha.organizationId, 'org-alpha');

  // Verify multi-tenant isolation: exactly 3 vessels, no leak of Org Beta
  assert.equal(dataAlpha.fleet.length, 3, 'Org Alpha must receive exactly its 3 positions');
  const imosReturned = dataAlpha.fleet.map((v) => v.imoNumber);
  assert.ok(imosReturned.includes('9123456'));
  assert.ok(imosReturned.includes('9654321'));
  assert.ok(imosReturned.includes('9999999'));
  assert.ok(!imosReturned.includes('9888888'), 'Org Beta vessel 9888888 must never leak to Org Alpha');

  // Vessel 1: 9123456 (Draught 8.5/10.0 = 85% -> LADEN, speed 11.8 kn, navStatus 0 -> UNDERWAY, cleanDest: Barcelona (ES))
  const v1 = dataAlpha.fleet.find((v) => v.imoNumber === '9123456');
  assert.ok(v1.aisIntelligence, 'Vessel 1 must have aisIntelligence');
  assert.equal(v1.aisIntelligence.loadCondition, 'LADEN');
  assert.equal(v1.aisIntelligence.draftPct, 85);
  assert.equal(v1.aisIntelligence.operationalState, 'UNDERWAY');
  assert.equal(v1.aisIntelligence.cleanDestination, 'Barcelona (ES)');
  assert.equal(v1.aisIntelligence.statusLabel, 'Navegando · Cargado');
  assert.equal(v1.aisIntelligence.isStale, false);

  // Vessel 2: 9654321 (Draught 5.2/8.0 = 65% -> BALLAST, speed 0.2 kn, navStatus 1 -> ANCHORED, cleanDest: Aveiro (PT), stale > 24h)
  const v2 = dataAlpha.fleet.find((v) => v.imoNumber === '9654321');
  assert.ok(v2.aisIntelligence, 'Vessel 2 must have aisIntelligence');
  assert.equal(v2.aisIntelligence.loadCondition, 'BALLAST');
  assert.equal(v2.aisIntelligence.draftPct, 65);
  assert.equal(v2.aisIntelligence.operationalState, 'ANCHORED');
  assert.equal(v2.aisIntelligence.cleanDestination, 'Aveiro (PT)');
  assert.equal(v2.aisIntelligence.statusLabel, 'Fondeado · En lastre');
  assert.equal(v2.aisIntelligence.isStale, true);

  // Vessel 3: 9999999 (No row in ais_vessels -> clean UNKNOWN degradation)
  const v3 = dataAlpha.fleet.find((v) => v.imoNumber === '9999999');
  assert.ok(v3.aisIntelligence, 'Vessel 3 must have aisIntelligence object');
  assert.equal(v3.aisIntelligence.loadCondition, 'UNKNOWN');
  assert.equal(v3.aisIntelligence.draftPct, null);
  assert.equal(v3.aisIntelligence.operationalState, 'UNKNOWN');
  assert.equal(v3.aisIntelligence.statusLabel, 'Sin telemetría AIS');
  assert.equal(v3.aisIntelligence.isStale, true);

  // Check top-level fleetAisSummary
  assert.ok(dataAlpha.fleetAisSummary, 'Response must include top-level fleetAisSummary');
  assert.equal(dataAlpha.fleetAisSummary.total, 3);
  assert.equal(dataAlpha.fleetAisSummary.laden, 1);
  assert.equal(dataAlpha.fleetAisSummary.partLaden, 0);
  assert.equal(dataAlpha.fleetAisSummary.ballast, 1);
  assert.equal(dataAlpha.fleetAisSummary.underway, 1);
  assert.equal(dataAlpha.fleetAisSummary.anchored, 1);
  assert.equal(dataAlpha.fleetAisSummary.moored, 0);
  assert.equal(dataAlpha.fleetAisSummary.unknown, 1);
});

test('5. OwnerPortalWorkspace.jsx declara filtros rápidos de telemetría y bloque compacto de calado/destino', () => {
  const code = readFileSync('./src/components/OwnerPortalWorkspace.jsx', 'utf8');

  // Quick filter pills
  assert.match(code, /fleetAisFilter/, 'OwnerPortalWorkspace must define fleetAisFilter state');
  assert.match(code, /fleetSearchQuery/, 'OwnerPortalWorkspace must define fleetSearchQuery state');
  assert.match(code, /tPortal\('Cargados', lang\)/, 'Must render Cargados pill');
  assert.match(code, /tPortal\('En lastre', lang\)/, 'Must render En lastre pill');
  assert.match(code, /tPortal\('Fondeados \/ Atracados', lang\)/, 'Must render Fondeados / Atracados pill');

  // Compact AIS Telemetry Block
  assert.match(code, /aisIntelligence/, 'Must reference aisIntelligence');
  assert.match(code, /Calado AIS n\/d/, 'Must handle null draft with Calado AIS n/d and never 0m');
  assert.match(code, /FOR ORDERS/, 'Must render FOR ORDERS badge if applicable');
  assert.match(code, /AIS >24h/, 'Must render freshness indicator');
});

test('6. getVesselMapColor asigna colores exactos y OwnerPortalWorkspace sincroniza mapa GIS, leyendas y popups', () => {
  const code = readFileSync('./src/components/OwnerPortalWorkspace.jsx', 'utf8');

  // Verify getVesselMapColor implementation in code
  assert.match(code, /function getVesselMapColor/, 'Must define getVesselMapColor');
  assert.match(code, /#4f46e5/, 'Must use indigo for moored');
  assert.match(code, /#f59e0b/, 'Must use amber for anchored');
  assert.match(code, /#2563eb/, 'Must use blue for ballast');
  assert.match(code, /#10b981/, 'Must use emerald for laden');
  assert.match(code, /#64748b/, 'Must use slate for unknown');

  // Verify explicit contrast styles on pills
  assert.match(code, /backgroundColor:\s*'#0f172a'/, 'Must style active Todos pill with #0f172a');
  assert.match(code, /backgroundColor:\s*'#059669'/, 'Must style active Cargados pill with #059669');
  assert.match(code, /backgroundColor:\s*'#2563eb'/, 'Must style active En lastre pill with #2563eb');
  assert.match(code, /backgroundColor:\s*'#d97706'/, 'Must style active Fondeados pill with #d97706');
  assert.match(code, /rgba\(255,255,255,0\.22\)/, 'Must style active numeric badge with translucent white background');

  // Verify Radar GIS header bar with real AIS counters
  assert.match(code, /Radar GIS Armador:/, 'Must contain Radar GIS Armador header');
  assert.match(code, /fleetAisCounts\.laden/, 'Must display real laden count on GIS header');
  assert.match(code, /fleetAisCounts\.ballast/, 'Must display real ballast count on GIS header');
  assert.match(code, /fleetAisCounts\.anchored/, 'Must display real anchored count on GIS header');
  assert.match(code, /fleetAisCounts\.moored/, 'Must display real moored count on GIS header');

  // Verify map marker synchronization with displayedFleet
  assert.match(code, /mapVesselsForGlobe\(displayedFleet\)/, 'Must synchronize globe with filtered displayedFleet');
  assert.match(code, /globe-radar-tooltip/, 'Must enrich map vessel popup with aisIntelligence');

  // Verify TDZ safety: const displayedFleet = useMemo is declared strictly before its first usage in useEffect/handlers
  const declIndex = code.indexOf('const displayedFleet = useMemo');
  assert.ok(declIndex > 0, 'Must declare const displayedFleet = useMemo');
  const declEndIndex = declIndex + 'const displayedFleet = useMemo'.length;
  const firstUseIndex = code.indexOf('displayedFleet', declEndIndex);
  assert.ok(firstUseIndex > declIndex, 'displayedFleet must be declared strictly before its first usage');
  const priorUseIndex = code.indexOf('displayedFleet');
  assert.equal(priorUseIndex, declIndex + 'const '.length, 'First occurrence of displayedFleet must be its own declaration');
});

test('7. buildVesselOpenSuggestion: clasificación comercial rigurosa y sugerencia de apertura en 1 clic', () => {
  // 1) Buque auto-vinculado con open_port = 'En Tránsito / Open' y AIS LADEN rumbo a FRFOS:
  //    isOpenConfirmed === false, commercialAvailability === 'IN_VOYAGE_AIS' y openSuggestion.suggestedPort === 'Fos-sur-Mer (FR)'
  const intelLaden = classifyVesselAisIntelligence({
    currentDraught: 8.5,
    maxDraft: 10.0,
    sog: 11.2,
    navStatus: 0,
    rawDestination: 'FRFOS',
    eta: '2026-12-28T12:00:00Z',
    aisUpdatedAt: new Date().toISOString(),
  });

  const res1 = buildVesselOpenSuggestion({
    aisIntelligence: intelLaden,
    commercialStatus: 'OPEN',
    openPort: 'En Tránsito / Open',
    notes: 'Flota real vinculada automáticamente desde SeaCharter DataBridge',
    hasActiveVoyage: false,
  });

  assert.equal(res1.isOpenConfirmed, false, 'Buque auto-vinculado con En Tránsito / Open NO debe estar confirmado');
  assert.equal(res1.commercialAvailability, 'IN_VOYAGE_AIS', 'Cargado navegando debe ser IN_VOYAGE_AIS');
  assert.ok(res1.openSuggestion, 'Debe generar openSuggestion');
  assert.equal(res1.openSuggestion.suggestedPort, 'Fos-sur-Mer (FR)', 'Puerto sugerido debe ser Fos-sur-Mer (FR)');
  assert.match(res1.openSuggestion.reason, /cargado rumbo a Fos-sur-Mer \(FR\)/i);
  assert.equal(res1.openSuggestion.confidence, 'HIGH');
  assert.ok(res1.openSuggestion.suggestedDate, 'Debe incluir fecha sugerida estimada tras descarga');

  // 2) Buque auto-vinculado con AIS BALLAST:
  //    commercialAvailability === 'CANDIDATE_OPEN_AIS' y sugerencia activa
  const intelBallast = classifyVesselAisIntelligence({
    currentDraught: 5.0,
    maxDraft: 10.0,
    sog: 9.5,
    navStatus: 0,
    rawDestination: 'TBN',
    eta: null,
    aisUpdatedAt: new Date().toISOString(),
  });

  const res2 = buildVesselOpenSuggestion({
    aisIntelligence: intelBallast,
    commercialStatus: 'UNCONFIRMED',
    openPort: null,
    notes: 'Flota real vinculada automáticamente desde SeaCharter DataBridge',
    hasActiveVoyage: false,
  });

  assert.equal(res2.isOpenConfirmed, false);
  assert.equal(res2.commercialAvailability, 'CANDIDATE_OPEN_AIS', 'En lastre debe ser CANDIDATE_OPEN_AIS');
  assert.ok(res2.openSuggestion, 'Debe tener sugerencia activa');
  assert.equal(res2.openSuggestion.suggestedPort, null, 'TBN debe resolver sugerencia de puerto null para que armador elija');
  assert.match(res2.openSuggestion.reason, /en lastre/i);

  // 3) Buque confirmado manualmente por armador (commercial_status = 'OPEN', open_port = 'Aveiro'):
  //    isOpenConfirmed === true, commercialAvailability === 'OPEN_CONFIRMED', openSuggestion === null
  const res3 = buildVesselOpenSuggestion({
    aisIntelligence: intelLaden,
    commercialStatus: 'OPEN',
    openPort: 'Aveiro',
    notes: null,
    hasActiveVoyage: false,
  });

  assert.equal(res3.isOpenConfirmed, true, 'Debe ser confirmado cuando armador indicó un puerto real');
  assert.equal(res3.commercialAvailability, 'OPEN_CONFIRMED');
  assert.equal(res3.openSuggestion, null, 'No debe sugerir apertura si ya está confirmada');

  // 4) Buque en operativa / viaje activo:
  const res4 = buildVesselOpenSuggestion({
    aisIntelligence: intelLaden,
    commercialStatus: 'OPEN',
    openPort: 'Valencia',
    notes: null,
    hasActiveVoyage: true,
  });
  assert.equal(res4.isOpenConfirmed, false);
  assert.equal(res4.commercialAvailability, 'EN_OPERATIVA');
  assert.equal(res4.openSuggestion, null);
});

test('8. Integración en PGlite con owner-fleet.ts: buques auto-vinculados no salen como OPEN falso y sí incluyen openSuggestion', async () => {
  const pglite = new PGlite();

  await pglite.exec(`
    CREATE TABLE organizations (
      id text PRIMARY KEY,
      name text NOT NULL,
      org_type text NOT NULL,
      subscription_status text NOT NULL,
      trial_ends_at timestamptz,
      vetting_status text DEFAULT 'VERIFIED',
      linked_company_id text
    );

    CREATE TABLE users (
      id text PRIMARY KEY,
      organization_id text NOT NULL,
      email text NOT NULL,
      full_name text,
      role text NOT NULL,
      is_active boolean DEFAULT true
    );

    CREATE TABLE owner_vessel_positions (
      id text PRIMARY KEY,
      organization_id text NOT NULL,
      imo_number text NOT NULL,
      open_port text,
      open_date text,
      commercial_status text DEFAULT 'UNCONFIRMED',
      public_zone_label text,
      dwt_range_label text,
      is_public_anonymized boolean DEFAULT true,
      notes text,
      updated_at timestamptz DEFAULT now()
    );

    CREATE TABLE vessels_master (
      imo_number integer PRIMARY KEY,
      mmsi text,
      vessel_name text,
      vessel_type text,
      dwt integer,
      draft_meters numeric,
      current_destination text
    );

    CREATE TABLE ais_vessels (
      imo_number text,
      mmsi text,
      vessel_name text,
      latitude numeric,
      longitude numeric,
      speed numeric,
      navigational_status text,
      destination text,
      draught text,
      eta timestamptz,
      last_seen_at timestamptz,
      updated_at timestamptz DEFAULT now()
    );

    CREATE TABLE ports_master (
      unlocode text PRIMARY KEY,
      port_name text NOT NULL,
      country_code text
    );

    CREATE TABLE voyages_tracking (
      id text PRIMARY KEY,
      owner_org_id text,
      charterer_org_id text,
      imo_number text,
      mmsi text,
      vessel_name text,
      contract_ref text,
      current_status text,
      current_phase integer,
      cargo_name text,
      cargo_quantity_mt numeric,
      pol_name text,
      pod_name text,
      closed_at timestamptz,
      dynamic_eta_at timestamptz,
      route_progress_pct numeric,
      demurrage_usd numeric,
      port_costs_usd numeric,
      ais_latitude numeric,
      ais_longitude numeric,
      ais_updated_at timestamptz,
      remaining_distance_nm numeric,
      average_speed_knots numeric,
      updated_at timestamptz DEFAULT now()
    );
  `);

  await pglite.exec(`
    INSERT INTO organizations (id, name, org_type, subscription_status)
    VALUES ('org-test', 'Test Owner Corp', 'OWNER', 'ACTIVE');

    INSERT INTO users (id, organization_id, email, role)
    VALUES ('user-test', 'org-test', 'owner@test.com', 'OWNER');

    INSERT INTO ports_master (unlocode, port_name, country_code)
    VALUES ('FRFOS', 'Fos-sur-Mer', 'FR');

    INSERT INTO vessels_master (imo_number, vessel_name, dwt, draft_meters, vessel_type)
    VALUES 
      (9111111, 'M/V AUTO SYNC LADEN', 32000, 10.0, 'Bulker'),
      (9222222, 'M/V CONFIRMED VESSEL', 28000, 8.5, 'General Cargo');

    -- Vessel 1: auto-synced unconfirmed (open_port = 'En Tránsito / Open', notes with DataBridge marker)
    -- Vessel 2: manually confirmed (open_port = 'Aveiro', commercial_status = 'OPEN', notes = null)
    INSERT INTO owner_vessel_positions (id, organization_id, imo_number, open_port, open_date, commercial_status, notes)
    VALUES 
      ('pos-auto', 'org-test', '9111111', 'En Tránsito / Open', '2026-12-26', 'OPEN', 'Flota real vinculada automáticamente desde SeaCharter DataBridge'),
      ('pos-conf', 'org-test', '9222222', 'Aveiro', '2026-12-29', 'OPEN', null);

    INSERT INTO ais_vessels (imo_number, vessel_name, latitude, longitude, speed, draught, destination, navigational_status, eta, last_seen_at)
    VALUES 
      ('9111111', 'AUTO SYNC LADEN', 43.4, 4.9, 12.0, '8.5', 'FRFOS', '0', NOW() + INTERVAL '2 days', NOW() - INTERVAL '10 minutes'),
      ('9222222', 'CONFIRMED VESSEL', 40.6, -8.7, 0.1, '5.0', 'PTAVE', '5', null, NOW() - INTERVAL '30 minutes');
  `);

  setTestPool(pglite);

  const req = new Request('http://localhost/api/v1/owner/fleet', {
    method: 'GET',
    headers: {
      'x-user-id': 'user-test',
      'x-organization-id': 'org-test',
      'x-role': 'OWNER',
    },
  });

  const res = await fleetHandler(req, {});
  assert.equal(res.status, 200);
  const data = await res.json();
  assert.equal(data.success, true);
  assert.equal(data.fleet.length, 2);

  const autoVessel = data.fleet.find((v) => v.imoNumber === '9111111');
  const confVessel = data.fleet.find((v) => v.imoNumber === '9222222');

  // Auto-synced vessel must NOT be OPEN
  assert.equal(autoVessel.isOpenConfirmed, false, 'Auto-synced vessel must have isOpenConfirmed === false');
  assert.equal(autoVessel.commercialAvailability, 'IN_VOYAGE_AIS');
  assert.equal(autoVessel.statusCategory, 'UNCONFIRMED', 'StatusCategory must be UNCONFIRMED, never fake OPEN');
  assert.equal(autoVessel.openPort, null, 'Auto-synced vessel must suppress fictitious En Tránsito / Open and return null');
  assert.equal(autoVessel.openDate, '', 'Auto-synced vessel must suppress fictitious openDate and return empty string');
  assert.ok(autoVessel.openSuggestion, 'Auto-synced vessel must have openSuggestion');
  assert.equal(autoVessel.openSuggestion.suggestedPort, 'Fos-sur-Mer (FR)');

  // Confirmed vessel must be OPEN
  assert.equal(confVessel.isOpenConfirmed, true, 'Confirmed vessel must have isOpenConfirmed === true');
  assert.equal(confVessel.commercialAvailability, 'OPEN_CONFIRMED');
  assert.equal(confVessel.statusCategory, 'OPEN');
  assert.equal(confVessel.openPort, 'Aveiro');
  assert.equal(confVessel.openDate, '2026-12-29');
  assert.equal(confVessel.openSuggestion, null);

  // Stats openCount must only count confirmed open vessels (1, not 2)
  assert.equal(data.stats.openCount, 1, 'Stats openCount must strictly count only confirmed open vessels');
});

test('9. OwnerPortalWorkspace.jsx declara badges comerciales honestos, banner 1-clic y filtro Open estricto', () => {
  const code = readFileSync('./src/components/OwnerPortalWorkspace.jsx', 'utf8');

  // Honest badges
  assert.match(code, /v\.isOpenConfirmed/, 'Must check isOpenConfirmed for green OPEN badge');
  assert.match(code, /En viaje \(AIS\)/, 'Must render En viaje (AIS) badge for IN_VOYAGE_AIS');
  assert.match(code, /Posible Open \(AIS\)/, 'Must render Posible Open (AIS) badge for CANDIDATE_OPEN_AIS');
  assert.match(code, /Sin confirmar/, 'Must render Sin confirmar badge');

  // Unconfirmed availability display
  assert.match(code, /Disponibilidad:.*?Sin confirmar por armador/, 'Must show Disponibilidad: Sin confirmar por armador when not confirmed');

  // 1-Click AIS Suggestion Banner
  assert.match(code, /Sugerencia AIS: ¿Declarar Open en/, 'Must render AIS suggestion banner text');
  assert.match(code, /Confirmar Open/, 'Must render Confirmar Open button');
  assert.match(code, /Ajustar/, 'Must render Ajustar button');
  assert.match(code, /handleConfirmOpenSuggestion/, 'Must define handleConfirmOpenSuggestion');
  assert.match(code, /handleAdjustOpenSuggestion/, 'Must define handleAdjustOpenSuggestion');

  // Filter category
  assert.match(code, /filterCategory === 'OPEN' && \(!v\.isOpenConfirmed \|\| v\.statusCategory !== 'OPEN'\)/, 'Must strictly filter confirmed OPEN vessels');

  // Zero undefined stats references
  assert.doesNotMatch(code, /stats\?\./, 'Must not contain undeclared stats?. references');
  assert.match(code, /fleetStatusCounts/, 'Must declare fleetStatusCounts for filter counters');

  // Globe map popup tooltip: Puerto Open replacement for unconfirmed vessels
  assert.match(code, /txt\.includes\(['"]Puerto Open:['"]\) \|\| txt\.includes\(['"]Open Port:['"]\)/, 'Must detect Puerto Open or Open Port row in globe tooltip');
  assert.match(code, /!vessel\.isOpenConfirmed/, 'Must check !vessel.isOpenConfirmed for globe tooltip');
  assert.match(code, /Sin confirmar por armador/, 'Must render Sin confirmar por armador in globe tooltip when unconfirmed');
});
