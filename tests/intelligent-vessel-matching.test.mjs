import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import path from 'node:path';
import esbuild from 'esbuild';

const require = createRequire(import.meta.url);

function loadTs(relPath) {
  const fullPath = path.resolve(relPath);
  const code = readFileSync(fullPath, 'utf8');
  const compiled = esbuild.transformSync(code, { loader: 'ts', format: 'cjs' }).code;
  const mod = { exports: {} };
  const customRequire = (p) => {
    if (p.startsWith('.')) {
      const resolved = path.resolve(path.dirname(fullPath), p);
      if (path.extname(resolved) === '') {
        const withTs = resolved + '.ts';
        return loadTs(withTs);
      }
      const withTs = resolved.replace(/\.js$/, '.ts');
      return loadTs(withTs);
    }
    return require(p);
  };
  const fn = new Function('require', 'module', 'exports', compiled);
  fn(customRequire, mod, mod.exports);
  return mod.exports;
}

const chartererPortal = loadTs('netlify/functions/charterer-portal.ts');
const { isLiquidCargo, parseDwtNumber, evaluateVesselCompatibility } = chartererPortal;

test('1. isLiquidCargo correctly classifies dry vs liquid cargoes', () => {
  // Dry cargoes
  assert.equal(isLiquidCargo('Cemento'), false);
  assert.equal(isLiquidCargo('Cement in Big Bags'), false);
  assert.equal(isLiquidCargo('Clinker'), false);
  assert.equal(isLiquidCargo('Wheat in bulk'), false);
  assert.equal(isLiquidCargo('Trigo'), false);
  assert.equal(isLiquidCargo('Granel mineral'), false);
  assert.equal(isLiquidCargo('Steel coils'), false);
  assert.equal(isLiquidCargo('General Cargo'), false);

  // Liquid cargoes
  assert.equal(isLiquidCargo('Crude Oil'), true);
  assert.equal(isLiquidCargo('Petróleo crudo'), true);
  assert.equal(isLiquidCargo('Gasoline'), true);
  assert.equal(isLiquidCargo('Chemical products'), true);
  assert.equal(isLiquidCargo('CPP / Clean Petroleum'), true);
  assert.equal(isLiquidCargo('Bunker Fuel'), true);
  assert.equal(isLiquidCargo('Líquidos químicos'), true);
});

test('2. evaluateVesselCompatibility prioritizes Bulk/General Cargo over Tanker for dry cargo', () => {
  // Dry cargo: 5000 MT Cemento
  const cargoIsLiquid = false;
  const cargoQty = 5000;

  // Bulker OPEN (Tier 1)
  const bulkerOpen = evaluateVesselCompatibility(
    cargoIsLiquid,
    cargoQty,
    'Bulk Carrier',
    8000,
    'OPEN',
    '5k-10k MT Mini-Bulker'
  );
  assert.equal(bulkerOpen.tier, 1, 'Bulker OPEN with sufficient DWT should be Tier 1');
  assert.equal(bulkerOpen.isTypeCompatible, true);
  assert.equal(bulkerOpen.hasSufficientDwt, true);

  // General Cargo in operation (Tier 2)
  const generalCargoOp = evaluateVesselCompatibility(
    cargoIsLiquid,
    cargoQty,
    'GENERAL CARGO SHIP',
    7120,
    'ON_SUBS',
    '5k-10k MT Mini-Bulker'
  );
  assert.equal(generalCargoOp.tier, 2, 'General Cargo in operation with sufficient DWT should be Tier 2');
  assert.equal(generalCargoOp.isTypeCompatible, true);
  assert.equal(generalCargoOp.hasSufficientDwt, true);

  // Tanker OPEN (Tier 4 - Incompatible type for dry cargo)
  const tankerOpen = evaluateVesselCompatibility(
    cargoIsLiquid,
    cargoQty,
    'TANKER',
    46829,
    'OPEN',
    '45k-50k MT Handymax',
    'Tanques limpios y desgasificados'
  );
  assert.equal(tankerOpen.tier, 4, 'Tanker must be Tier 4 (incompatible) for dry cargo');
  assert.equal(tankerOpen.isTypeCompatible, false);
  assert.match(tankerOpen.incompatibilityReason, /no apto para carga seca/i);

  // Chemical Tanker OPEN (Tier 4 - Incompatible type for dry cargo)
  const chemTanker = evaluateVesselCompatibility(
    cargoIsLiquid,
    cargoQty,
    'Chemical/Oil Products Tanker',
    4432,
    'OPEN',
    '2k-6k MT Chemical/Oil Products Tanker'
  );
  assert.equal(chemTanker.tier, 4, 'Chemical tanker must be Tier 4 for dry cargo');
  assert.equal(chemTanker.isTypeCompatible, false);
});

test('3. evaluateVesselCompatibility detects insufficient DWT for dry cargo', () => {
  const cargoIsLiquid = false;
  const cargoQty = 12000; // Requires ~12600 DWT

  // General Cargo with 7120 DWT (Tier 3 - Type OK but DWT insufficient)
  const smallBulker = evaluateVesselCompatibility(
    cargoIsLiquid,
    cargoQty,
    'GENERAL CARGO SHIP',
    7120,
    'OPEN',
    '5k-10k MT Mini-Bulker'
  );
  assert.equal(smallBulker.tier, 3, 'Bulker with insufficient DWT should be Tier 3');
  assert.equal(smallBulker.isTypeCompatible, true);
  assert.equal(smallBulker.hasSufficientDwt, false);
  assert.match(smallBulker.incompatibilityReason, /DWT insuficiente/i);
});

test('4. parseDwtNumber correctly parses numeric and range label DWTs', () => {
  assert.equal(parseDwtNumber(5000), 5000);
  assert.equal(parseDwtNumber(null, '45k-50k MT Handymax'), 45000);
  assert.equal(parseDwtNumber(undefined, '5k-10k MT Mini-Bulker'), 5000);
  assert.equal(parseDwtNumber(0, '7,120 MT'), 7120);
});

test('5. OwnerPortalWorkspace contains fleet vessel selector and compatibility badges', () => {
  const workspaceSrc = readFileSync('src/components/OwnerPortalWorkspace.jsx', 'utf8');
  assert.ok(workspaceSrc.includes('getFleetCompatibilityList'), 'Must have getFleetCompatibilityList helper');
  assert.ok(workspaceSrc.includes('selectedVesselPositions'), 'Must track selectedVesselPositions state');
  assert.ok(workspaceSrc.includes('applyVesselToTechnicalState'), 'Must have applyVesselToTechnicalState helper');
  assert.ok(workspaceSrc.includes('COMPATIBLE_OPERATIONAL'), 'Must handle COMPATIBLE_OPERATIONAL tier');
  assert.ok(workspaceSrc.includes('selected_position_id'), 'Must send selected_position_id on decision');
});
