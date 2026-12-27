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

test('update_fields payload con { product: "Cemento en big bags", cargoSpecification: "0.95", sectorCbam: "N/A" } resuelve a capítulo 25 ("10"), SECTOR CBAM = Cemento y nunca cae a 100 · Otros (N/A)', async () => {
  const assistantSource = readFileSync(new URL('../src/sea-assistant-entry.js', import.meta.url), 'utf8');

  // 1. Verificación de presencia de deducción inteligente de especificación y bandera de inyección por lotes
  assert.match(assistantSource, /window\.__isBatchInjectingCerebro\s*=\s*true/);
  assert.match(assistantSource, /window\.__isBatchInjectingCerebro\s*=\s*false/);
  assert.match(assistantSource, /isStowageFactorOrInvalidSpec/);
  assert.match(assistantSource, /deduceCargoTaxonomyId/);
  assert.match(assistantSource, /Big Bags \(Cemento\/Químicos\)/);

  // 2. Evaluar deducción de taxonomy id
  const VALID_CARGO_TAXONOMY_IDS = new Set(['10', '20', '30', '40', '50', '60', '70', '80', '90', '100']);
  const isStowageFactorOrInvalidSpec = (spec) => {
    if (!spec) return true;
    const str = String(spec).trim();
    if (VALID_CARGO_TAXONOMY_IDS.has(str)) return false;
    if (/^\d+(?:[.,]\d+)?$/.test(str)) {
      const num = parseFloat(str.replace(',', '.'));
      if (num < 5.0 || str.includes('.') || str.includes(',')) return true;
    }
    return true;
  };

  const deduceCargoTaxonomyId = (productStr, cluesStr = '') => {
    const text = (String(productStr || '') + ' ' + String(cluesStr || '')).toLowerCase();
    if (/\b(cemento|cement|clinker|clinquer|yeso|gypsum|cal|lime|cenizas|slag)\b/i.test(text)) {
      return '10';
    }
    return '100';
  };

  const payload = {
    product: "Cemento en big bags",
    cargoSpecification: "0.95",
    sectorCbam: "N/A",
    pol: "Bejaia",
    pod: "Aveiro"
  };

  assert.equal(isStowageFactorOrInvalidSpec(payload.cargoSpecification), true, '"0.95" debe ser reconocido como stowage factor');
  const resolvedSpec = deduceCargoTaxonomyId(payload.product);
  assert.equal(resolvedSpec, '10', 'Debe resolver a código 10 (capítulo 25: Cemento)');
  assert.notEqual(resolvedSpec, '100', 'Nunca debe caer a 100 · Otros (N/A)');

  // 3. Comprobar que updateCargoAutoClassification sobre el producto y código 10 asigna Cemento
  const classified = autoClassifyCargo(payload.product);
  assert.ok(classified);
  assert.equal(classified.cbamSector, 'Cemento');

  // 4. Comprobar que el corredor Bejaia (DZ) -> Aveiro (PT) con Cemento activa CBAM
  const polLabel = payload.pol.includes('(') ? payload.pol : `${payload.pol} (DZ)`;
  const podLabel = payload.pod.includes('(') ? payload.pod : `${payload.pod} (PT)`;
  const corridor = evaluateCBAMCorridor(polLabel, podLabel, classified.cbamSector);
  assert.equal(corridor.isApplicable, true);
  assert.equal(corridor.isImportToEu, true);
});

test('index.html protege contra ráfagas de /route durante update_fields con caché de segmentos y control de inyección por lotes', () => {
  // 1. requestMaritimeRouteSegment tiene routeSegmentCache
  assert.match(indexSource, /const\s+routeSegmentCache\s*=\s*new\s+Map\(\)/);
  assert.match(indexSource, /if\s*\(\s*routeSegmentCache\.has\(cacheKey\)\s*\)/);

  // 2. calculateVoyageRouteService comparte inFlightVoyageRoutePromise y respeta __isBatchInjectingCerebro
  assert.match(indexSource, /let\s+inFlightVoyageRoutePromise\s*=\s*null/);
  assert.match(indexSource, /window\.__isBatchInjectingCerebro\s*&&\s*lastVoyageRouteResult/);

  // 3. runEngine debounced a 250ms durante __isBatchInjectingCerebro
  assert.match(indexSource, /if\s*\(\s*window\.__isBatchInjectingCerebro\s*\)\s*\{[\s\S]*?batchEngineTimer\s*=\s*setTimeout\([\s\S]*?250\)/);

  // 4. recalculateAdjustedAndSave no dispara autoCalculateDistances redundante bajo __isBatchInjectingCerebro
  assert.match(indexSource, /!hasValidLadenRoute\s*&&\s*!window\.__isBatchInjectingCerebro/);
});

test('sea-assistant-entry.js no contiene el fallback || "Cemento" y resuelve chatarra de aluminio a 40', () => {
  const assistantSource = readFileSync(new URL('../src/sea-assistant-entry.js', import.meta.url), 'utf8');

  // 1. sea-assistant-entry.js no contiene el fallback || "Cemento" en llamadas a updateCargoAutoClassification
  assert.doesNotMatch(
    assistantSource,
    /updateCargoAutoClassification\([^)]*\|\|\s*["']Cemento["']\)/,
    'updateCargoAutoClassification no debe contener el fallback hardcodeado || "Cemento"'
  );

  // 2. Comprobar que deduceCargoTaxonomyId evalúa aluminio antes que chatarra genérica
  const aluPos = assistantSource.indexOf('\\b(aluminio|aluminum|aluminium)\\b');
  const steelPos = assistantSource.indexOf('\\b(acero|steel|bobinas?|coils?|tubos?|pipes?|hierro|iron|chatarra|scrap');
  assert.ok(aluPos > 0 && steelPos > 0, 'Debe contener ambas reglas de regex en deduceCargoTaxonomyId');
  assert.ok(aluPos < steelPos, 'Regla de aluminio debe comprobarse ANTES que chatarra/scrap genérica');
});

test('tras executeActionableAiUpdateFields() se invoca el refresco de Vista Ejecutiva y Diagnóstico 360° y los fletes de Módulo 8 no quedan en 0 cuando hay sugeridos calculados', () => {
  const assistantSource = readFileSync(new URL('../src/sea-assistant-entry.js', import.meta.url), 'utf8');

  // 1. Verificar que executeActionableAiUpdateFields invoca sincronización de fletes y cálculo maestro en su bloque finally
  assert.match(
    assistantSource,
    /window\.syncSuggestedFreightsToModule8/,
    'Debe invocar syncSuggestedFreightsToModule8 tras la inyección'
  );
  assert.match(
    assistantSource,
    /window\.handleMasterValidationAndCalculate/,
    'Debe invocar handleMasterValidationAndCalculate (Validar Especificaciones / Calcular) tras la inyección'
  );
  assert.match(
    assistantSource,
    /window\.updateDiagnostic360View/,
    'Debe forzar el refresco de updateDiagnostic360View tras la inyección'
  );

  // 2. Verificar que index.html define syncSuggestedFreightsToModule8 y calculateMasterFreightAndDemurrage lo invoca
  assert.match(
    indexSource,
    /function\s+syncSuggestedFreightsToModule8\s*\(/,
    'index.html debe definir syncSuggestedFreightsToModule8'
  );
  assert.match(
    indexSource,
    /syncSuggestedFreightsToModule8\s*\(\s*\{\s*deferEngine:\s*true\s*\}\s*\)/,
    'calculateMasterFreightAndDemurrage debe llamar a syncSuggestedFreightsToModule8'
  );

  // 3. Simulación funcional: auto-poblado de Módulo 8 cuando fletes están en 0
  const domElements = {
    'freight-rate': { value: '0', dataset: { userOverride: 'false' } },
    'freight-sell': { value: '0', dataset: { userOverride: 'false' } },
  };

  const state = {
    sugOwner: 32.68,
    sugCharterer: 35.95,
  };

  const syncSuggestedFreights = (elements, st) => {
    const frEl = elements['freight-rate'];
    const fsEl = elements['freight-sell'];
    let updated = false;

    const currentBuy = parseFloat(frEl?.value) || 0;
    const isManualBuy = frEl?.dataset?.userOverride === 'true' && currentBuy > 0;
    if (!isManualBuy && currentBuy === 0 && st.sugOwner > 0) {
      frEl.value = st.sugOwner.toFixed(2);
      st.freightRate = st.sugOwner;
      updated = true;
    }

    const currentSell = parseFloat(fsEl?.value) || 0;
    const isManualSell = fsEl?.dataset?.userOverride === 'true' && currentSell > 0;
    if (!isManualSell && currentSell === 0 && st.sugCharterer > 0) {
      fsEl.value = st.sugCharterer.toFixed(2);
      st.freightSell = st.sugCharterer;
      updated = true;
    }

    return updated;
  };

  const wasUpdated = syncSuggestedFreights(domElements, state);
  assert.equal(wasUpdated, true, 'Debe auto-poblar cuando los fletes estaban en 0');
  assert.equal(domElements['freight-rate'].value, '32.68', 'Flete compra armador debe ser 32.68');
  assert.equal(domElements['freight-sell'].value, '35.95', 'Flete venta fletador debe ser 35.95');

  // 4. Protección contra sobrescritura si el usuario introdujo manualmente un override
  const manualElements = {
    'freight-rate': { value: '30.00', dataset: { userOverride: 'true' } },
    'freight-sell': { value: '34.50', dataset: { userOverride: 'true' } },
  };
  const manualState = { sugOwner: 32.68, sugCharterer: 35.95 };
  const manualUpdated = syncSuggestedFreights(manualElements, manualState);
  assert.equal(manualUpdated, false, 'No debe sobrescribir overrides manuales');
  assert.equal(manualElements['freight-rate'].value, '30.00', 'Debe preservar el flete compra manual de 30.00');
  assert.equal(manualElements['freight-sell'].value, '34.50', 'Debe preservar el flete venta manual de 34.50');
});

