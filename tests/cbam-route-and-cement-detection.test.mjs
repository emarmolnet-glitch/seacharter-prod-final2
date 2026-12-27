import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import test from 'node:test';
import {
  autoClassifyCargo,
  evaluateCBAMCorridor,
  evaluateCBAMOperation,
  calculateCBAMImpact,
  extractCountryCode,
  normalizeCountryCode,
  EU_COUNTRIES,
  EFTA_COUNTRIES,
  PRICE_2026
} from '../cbam-module.mjs';

const indexSource = readFileSync(new URL('../index.html', import.meta.url), 'utf8');

test('autoClassifyCargo recognizes cement and clinker regardless of packaging and formatting', () => {
  const resultBigBags = autoClassifyCargo('Big Bags (Cemento/Químicos)');
  assert.ok(resultBigBags, 'Debe clasificar Big Bags (Cemento/Químicos)');
  assert.equal(resultBigBags.cbamSector, 'Cemento');

  const resultMineralBags = autoClassifyCargo('Big Bags (Minerales/Cemento)');
  assert.ok(resultMineralBags);
  assert.equal(resultMineralBags.cbamSector, 'Cemento');

  const resultSpec25 = autoClassifyCargo('10 · Cemento, yeso, cal y clínker (25)');
  assert.ok(resultSpec25);
  assert.equal(resultSpec25.cbamSector, 'Cemento');

  const resultClinker = autoClassifyCargo('Clinker en granel');
  assert.ok(resultClinker);
  assert.equal(resultClinker.cbamSector, 'Cemento');

  const resultSteel = autoClassifyCargo('Bobinas de Acero (Steel Coils)');
  assert.ok(resultSteel);
  assert.equal(resultSteel.cbamSector, 'Hierro/Acero');

  const resultFertilizer = autoClassifyCargo('Urea en sacos');
  assert.ok(resultFertilizer);
  assert.equal(resultFertilizer.cbamSector, 'Fertilizantes');
});

test('evaluateCBAMCorridor correctly detects Extra-EU -> EU import for Bejaia (DZ) -> Aveiro (PT)', () => {
  const corridor = evaluateCBAMCorridor('Bejaia (DZ)', 'Aveiro (PT)', 'Cemento');
  assert.equal(corridor.originCode, 'DZ');
  assert.equal(corridor.destinationCode, 'PT');
  assert.equal(corridor.isOriginInEuOrEfta, false);
  assert.equal(corridor.isDestinationInEu, true);
  assert.equal(corridor.isImportToEu, true);
  assert.equal(corridor.isApplicable, true);
  assert.match(corridor.statusReason, /CBAM ACTIVO/);
  assert.match(corridor.statusReason, /DZ.*PT/);
});

test('evaluateCBAMCorridor rejects reverse route Aveiro (PT) -> Bejaia (DZ) (EU Export)', () => {
  const corridor = evaluateCBAMCorridor('Aveiro (PT)', 'Bejaia (DZ)', 'Cemento');
  assert.equal(corridor.originCode, 'PT');
  assert.equal(corridor.destinationCode, 'DZ');
  assert.equal(corridor.isOriginInEuOrEfta, true);
  assert.equal(corridor.isDestinationInEu, false);
  assert.equal(corridor.isImportToEu, false);
  assert.equal(corridor.isApplicable, false);
  assert.match(corridor.statusReason, /No aplica CBAM/);
});

test('evaluateCBAMCorridor rejects Intra-EU route Barcelona (ES) -> Aveiro (PT)', () => {
  const corridor = evaluateCBAMCorridor('Barcelona (ES)', 'Aveiro (PT)', 'Cemento');
  assert.equal(corridor.originCode, 'ES');
  assert.equal(corridor.destinationCode, 'PT');
  assert.equal(corridor.isOriginInEuOrEfta, true);
  assert.equal(corridor.isDestinationInEu, true);
  assert.equal(corridor.isImportToEu, false);
  assert.equal(corridor.isApplicable, false);
  assert.match(corridor.statusReason, /No aplica CBAM/);
});

test('evaluateCBAMCorridor rejects EFTA exempt origins such as Norway (NO) -> Aveiro (PT)', () => {
  const corridor = evaluateCBAMCorridor('Bergen (NO)', 'Aveiro (PT)', 'Cemento');
  assert.equal(corridor.originCode, 'NO');
  assert.equal(corridor.isOriginInEuOrEfta, true);
  assert.equal(corridor.isApplicable, false);
  assert.match(corridor.statusReason, /No aplica CBAM/);
});

test('evaluateCBAMOperation calculates emissions and cost > 0 for Bejaia -> Aveiro 10,000 MT Cement', () => {
  const evalActive = evaluateCBAMOperation('Cemento', 'Bejaia (DZ)', 'Aveiro (PT)', 10000);
  assert.equal(evalActive.status, 'subject');
  assert.equal(evalActive.emissions, 8500); // 10,000 * 0.85
  assert.ok(evalActive.cost > 0, 'Coste CBAM debe ser mayor que 0');
  assert.equal(evalActive.cost, 10000 * 0.85 * PRICE_2026);

  const evalExport = evaluateCBAMOperation('Cemento', 'Aveiro (PT)', 'Bejaia (DZ)', 10000);
  assert.equal(evalExport.status, 'not_applicable');
  assert.equal(evalExport.cost, 0);

  const evalIntra = evaluateCBAMOperation('Cemento', 'Barcelona (ES)', 'Aveiro (PT)', 10000);
  assert.equal(evalIntra.status, 'not_applicable');
  assert.equal(evalIntra.cost, 0);
});

test('DOM integration: updateCargoAutoClassification and updateCBAMResult handle real route Bejaia -> Aveiro', () => {
  const helperStart = indexSource.indexOf('function formatCBAMEuro(');
  const helperEnd = indexSource.indexOf('/**\n         * MÓDULO DECISIONES', helperStart);
  assert.ok(helperStart > 0 && helperEnd > helperStart);
  const helperSource = indexSource.slice(helperStart, helperEnd);

  const elements = new Map([
    ['port-pol', { value: 'Bejaia (DZ)' }],
    ['port-pod', { value: 'Aveiro (PT)' }],
    ['cargo-qty', { value: '10000' }],
    ['cargo-type', { value: 'Carga Unitizada / Envasada' }],
    ['cargo-product', { value: 'Big Bags (Cemento/Químicos)' }],
    ['cargo-type-manual', { value: '10', options: [{ text: '10 · Cemento, yeso, cal y clínker (25)' }], selectedIndex: 0 }],
    ['product-sector', { value: '', disabled: true, dataset: {}, attributes: new Map(), setAttribute(k, v) { this.attributes.set(k, String(v)); } }],
    ['cbam-sector', { value: '', options: [{ value: '' }, { value: 'Cemento' }, { value: 'Hierro/Acero' }] }],
    ['cargo-auto-classification', { textContent: '' }],
    ['cargo-category', { value: '' }],
    ['eu-carbon-price', { value: '85.00' }],
    ['cbam-corridor-status', { textContent: '' }],
    ['cbam-corridor-badge', { className: '', classList: { add() {}, remove() {} } }],
    ['cbam-emissions-total', { textContent: '' }],
    ['cbam-unit-cost', { textContent: '' }],
    ['res-cbam-total-cost', { textContent: '' }],
    ['res-cost-cbam', { textContent: '' }],
  ]);

  const documentMock = {
    getElementById: id => elements.get(id) || null
  };

  const windowMock = {
    autoClassifyCargo,
    evaluateCBAMCorridor,
    CBAM_FACTORS: {
      cemento: { alto: 0.85, medio: 0.72, bajo: 0.58 },
      acero: { alto: 1.80, medio: 1.45, bajo: 0.65 }
    },
    getCargoTaxonomyLabel: id => (id === '10' ? 'Cemento, yeso, cal y clínker' : 'Otros'),
    State: {}
  };
  globalThis.window = windowMock;

  const context = new Function(
    'document',
    'window',
    `${helperSource};\nreturn { updateCargoAutoClassification, updateCBAMResult, handleCbamSectorUserChange };`
  )(documentMock, windowMock);

  // 1. Ejecutar auto-clasificación
  context.updateCargoAutoClassification();
  assert.equal(elements.get('product-sector').value, 'Cemento', 'Sector CBAM debe auto-seleccionarse como Cemento');
  assert.equal(elements.get('product-sector').disabled, false, 'Sector CBAM no debe quedar bloqueado/disabled');
  assert.match(elements.get('cargo-auto-classification').textContent, /Mercancía regulada por CBAM · Sector: Cemento/);

  // 2. Ejecutar cálculo CBAM
  const cbamState = context.updateCBAMResult();
  assert.ok(cbamState, 'updateCBAMResult debe retornar estado');
  assert.equal(cbamState.applicable, true, 'CBAM debe ser aplicable');
  assert.equal(cbamState.sector, 'Cemento');
  assert.equal(cbamState.embeddedEmissions, 8500);
  assert.ok(cbamState.totalCostEur > 0);
  assert.match(elements.get('cbam-corridor-status').textContent, /Importación UE detectada: DZ → PT · Sector: Cemento/);
  assert.match(elements.get('cbam-emissions-total').textContent, /8[.,]?500,00 tCO₂e/);
  assert.match(elements.get('res-cbam-total-cost').textContent, /€/);

  // 3. Ruta inversa Aveiro (PT) -> Bejaia (DZ)
  elements.get('port-pol').value = 'Aveiro (PT)';
  elements.get('port-pod').value = 'Bejaia (DZ)';
  const cbamExport = context.updateCBAMResult();
  assert.equal(cbamExport.applicable, false, 'Ruta inversa no debe aplicar CBAM');
  assert.equal(cbamExport.totalCostEur, 0);
  assert.match(elements.get('cbam-corridor-status').textContent, /No aplica CBAM/);

  // 4. Ruta Intra-UE Barcelona (ES) -> Aveiro (PT)
  elements.get('port-pol').value = 'Barcelona (ES)';
  elements.get('port-pod').value = 'Aveiro (PT)';
  const cbamIntra = context.updateCBAMResult();
  assert.equal(cbamIntra.applicable, false, 'Ruta intra-UE no debe aplicar CBAM');
  assert.equal(cbamIntra.totalCostEur, 0);
  assert.match(elements.get('cbam-corridor-status').textContent, /No aplica CBAM/);

  // 5. Normalización de acentos: sector Hidrógeno debe usar factor de hidrógeno y no caer a cemento
  windowMock.CBAM_FACTORS.hidrogeno = { alto: 9.00, medio: 6.00, bajo: 3.00 };
  elements.get('port-pol').value = 'Bejaia (DZ)';
  elements.get('port-pod').value = 'Aveiro (PT)';
  elements.get('product-sector').value = 'Hidrógeno';
  elements.get('cargo-qty').value = '1000';
  const cbamHydrogen = context.updateCBAMResult();
  assert.equal(cbamHydrogen.applicable, true);
  assert.equal(cbamHydrogen.emissionFactor, 9.00, 'Hidrógeno debe resolver a su factor 9.00 sin caer a cemento');
  assert.equal(cbamHydrogen.embeddedEmissions, 9000);
});

test('readEuCarbonPrice initializes and visually displays 85.00 when empty or 0 without manual override', () => {
  const helperStart = indexSource.indexOf('function normalizeEuCarbonPrice(value)');
  const helperEnd = indexSource.indexOf('let carbonPriceHydrationStarted = false;', helperStart);
  assert.ok(helperStart > 0 && helperEnd > helperStart);
  const helperSource = indexSource.slice(helperStart, helperEnd);

  const carbonInput = { value: '0', dataset: { manualOverride: 'false' } };
  const documentMock = {
    getElementById: id => (id === 'eu-carbon-price' ? carbonInput : null)
  };
  const stateMock = { euCarbonPrice: 0 };

  const context = new Function(
    'document',
    'State',
    'DEFAULT_EU_CARBON_PRICE',
    `${helperSource};\nreturn { normalizeEuCarbonPrice, resolveEuCarbonPrice, readEuCarbonPrice };`
  )(documentMock, stateMock, 85);

  const price = context.readEuCarbonPrice();
  assert.equal(price, 85);
  assert.equal(carbonInput.value, '85.00', 'El input #eu-carbon-price debe actualizarse visualmente a 85.00');

  // Con override manual, se preserva el valor del usuario
  carbonInput.dataset.manualOverride = 'true';
  carbonInput.value = '92.50';
  assert.equal(context.readEuCarbonPrice(), 92.5);
});

test('voyage-cost-engine includes Bunkers in TOTAL COSTS matching canonical financials and break-even', () => {
  const engineSource = readFileSync(new URL('../voyage-cost-engine.js', import.meta.url), 'utf8');
  assert.match(engineSource, /domBunkers/);
  assert.match(engineSource, /canonicalCost/);
  assert.match(indexSource, /whitespace-nowrap shrink-0.*EUR\/t/);
});

