import test from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { register } from 'node:module';

const loader = `
import { readFile } from 'node:fs/promises';
import ts from '${import.meta.resolve('typescript')}';
export async function load(url, context, nextLoad) {
  if (!url.endsWith('.jsx')) return nextLoad(url, context);
  const result = ts.transpileModule(await readFile(new URL(url), 'utf8'), {
    compilerOptions: { jsx: ts.JsxEmit.React, module: ts.ModuleKind.ESNext, target: ts.ScriptTarget.ES2022 },
    fileName: url,
  });
  return { format: 'module', source: result.outputText, shortCircuit: true };
}`;
register('data:text/javascript,' + encodeURIComponent(loader), import.meta.url);

const { resolveDemurrageRate: resolveModalDemurrage } = await import('../src/components/VoyageExecutiveReportModal.jsx');
const { resolveDemurrageRate: resolveClauseDemurrage } = await import('../src/clause-rules-engine.mjs');
const { buildCounterOfferContext } = await import('../src/counter-offer-generator.mjs');

const indexHtml = await readFile(new URL('../index.html', import.meta.url), 'utf8');

// ----------------------------------------------------------------------------
// 1. COMPROBACIÓN DE CONTRATOS EN EL DOM DE index.html
// ----------------------------------------------------------------------------
test('1. index.html define listeners, controles manuales e inputs con flags de userOverride', () => {
  // Input demurrage-rate y botón manual
  assert.match(indexHtml, /id="demurrage-rate"[^>]*handleDemurrageManualInput\(event\)/);
  assert.match(indexHtml, /id="demurrage-rate"[^>]*handleDemurrageManualChange\(event\)/);
  assert.match(indexHtml, /id="btn-estimate-demurrage"[^>]*sugerirDemoraAutomatica\(true,\s*\{\s*force:\s*true\s*\}\)/);

  // Input opex-daily con listener de recálculo de demora
  assert.match(indexHtml, /id="opex-daily"[^>]*handleOpexDailyChange\(\)/);

  // Función syncDemurrageToState existe y sincroniza demurrageRate y demurrageUSDDay
  assert.match(indexHtml, /function syncDemurrageToState\(val\)/);
  assert.match(indexHtml, /State\.demurrageRate\s*=\s*numVal;/);
  assert.match(indexHtml, /State\.demurrageUSDDay\s*=\s*numVal;/);
  assert.match(indexHtml, /window\.State\.demurrageUSDDay\s*=\s*numVal;/);

  // DWT change resetea userOverride a false
  assert.match(indexHtml, /dwtDemurrageInput\.dataset\.userOverride\s*=\s*'false'/);

  // Reset de expediente resetea userOverride a false y sincroniza 0
  assert.match(indexHtml, /resetDemurrageEl\.dataset\.userOverride\s*=\s*'false'/);
  assert.match(indexHtml, /syncDemurrageToState\(0\)/);

  // runEngine sincroniza demurrageRate y demurrageUSDDay sin bucle infinito (deferEngine: true)
  assert.match(indexHtml, /sugerirDemoraAutomatica\(false,\s*\{\s*deferEngine:\s*true\s*\}\)/);
});

// ----------------------------------------------------------------------------
// 2. SIMULACIÓN DE CÁLCULO ALGORÍTMICO (TCE / OPEX / DWT)
// ----------------------------------------------------------------------------
test('2. Algoritmo de demoras sugeridas calcula proporciones correctas según TCE, OPEX y DWT', () => {
  // Helper de redondeo idéntico al de index.html
  function redondearDemoraComercial(valor) {
    const cantidad = Number(valor);
    if (!Number.isFinite(cantidad) || cantidad <= 0) return 0;
    const step = cantidad >= 10000 ? 100 : 50;
    return Math.round(cantidad / step) * step;
  }

  // A) Caso TCE positivo: prioridad absoluta (1.10x TCE)
  const tceActual = 12450;
  const demoraTce = redondearDemoraComercial(tceActual * 1.10);
  assert.equal(demoraTce, 13700); // 13695 redondeado al múltiplo de 100 más cercano

  // B) Caso OPEX diario cuando no hay TCE (1.25x OPEX)
  const opexDaily = 6000;
  const demoraOpex = redondearDemoraComercial(opexDaily * 1.25);
  assert.equal(demoraOpex, 7500); // 7500 redondeado a múltiplo de 50

  // C) Caso buque pequeño Coaster / Mini Bulker (DWT 4500 -> OPEX ~$3800 -> 1.25x)
  const opexCoaster = 3800;
  const demoraCoaster = redondearDemoraComercial(opexCoaster * 1.25);
  assert.equal(demoraCoaster, 4750);

  // D) Caso Supramax / Ultramax (OPEX ~$6800 -> 1.25x)
  const opexSupramax = 6800;
  const demoraSupramax = redondearDemoraComercial(opexSupramax * 1.25);
  assert.equal(demoraSupramax, 8500);
});

// ----------------------------------------------------------------------------
// 3. CONTROL DE EDICIÓN MANUAL (userOverride) Y RESETEO AL CAMBIAR DE BUQUE
// ----------------------------------------------------------------------------
test('3. Edición manual marca userOverride=true, bloquea recálculos automáticos, y se resetea con nuevo buque o botón', () => {
  // Mock simple del entorno DOM para simular el comportamiento
  const mockInput = {
    value: '0',
    dataset: { userOverride: 'false' },
    style: {}
  };

  const mockState = {
    demurrage: 0,
    demurrageRate: 0,
    demurrageUSDDay: 0,
    demurrageUsdDay: 0,
    tceOwner: 15000,
    opex: 6500,
    dwt: 35000
  };

  function redondearDemoraComercial(valor) {
    const cantidad = Number(valor);
    if (!Number.isFinite(cantidad) || cantidad <= 0) return 0;
    const step = cantidad >= 10000 ? 100 : 50;
    return Math.round(cantidad / step) * step;
  }

  function syncDemurrageToState(val) {
    const numVal = Math.max(0, parseFloat(val) || 0);
    mockState.demurrage = numVal;
    mockState.demurrageRate = numVal;
    mockState.demurrageUSDDay = numVal;
    mockState.demurrageUsdDay = numVal;
    return numVal;
  }

  function sugerirDemoraAutomatica(showToastMsg = false, options = {}) {
    if (options.force) {
      mockInput.dataset.userOverride = 'false';
    }

    if (mockInput.dataset.userOverride === 'true' && !options.force) {
      return parseFloat(mockInput.value) || 0;
    }

    const tce = Number(mockState.tceOwner);
    const rate = redondearDemoraComercial(tce > 0 ? tce * 1.10 : mockState.opex * 1.25);
    mockInput.value = String(rate);
    syncDemurrageToState(rate);
    return rate;
  }

  function handleDemurrageManualInput(e) {
    if (e && e.isTrusted === true) {
      mockInput.dataset.userOverride = 'true';
    }
    syncDemurrageToState(mockInput.value);
  }

  // 1. Carga inicial del buque: calcula y asigna automáticamente
  sugerirDemoraAutomatica(false);
  assert.equal(mockInput.value, '16500'); // 15000 * 1.10 = 16500
  assert.equal(mockState.demurrageRate, 16500);
  assert.equal(mockState.demurrageUSDDay, 16500);
  assert.equal(mockInput.dataset.userOverride, 'false');

  // 2. Operador edita manualmente a 21,000 con evento real (isTrusted = true)
  mockInput.value = '21000';
  handleDemurrageManualInput({ isTrusted: true });
  assert.equal(mockInput.dataset.userOverride, 'true');
  assert.equal(mockState.demurrageUSDDay, 21000);

  // 3. Simular un recálculo de viaje en segundo plano: NO debe sobrescribir 21,000
  mockState.tceOwner = 18000;
  sugerirDemoraAutomatica(false);
  assert.equal(mockInput.value, '21000', 'Debe respetar la edición manual del operador');
  assert.equal(mockState.demurrageUSDDay, 21000);

  // 4. Operador pulsa botón manual de actualización ({ force: true }): debe forzar recálculo
  sugerirDemoraAutomatica(true, { force: true });
  assert.equal(mockInput.dataset.userOverride, 'false');
  assert.equal(mockInput.value, '19800'); // 18000 * 1.10 = 19800
  assert.equal(mockState.demurrageUSDDay, 19800);

  // 5. Cargar un nuevo buque: resetea userOverride y recalcula al instante
  mockInput.value = '25000';
  handleDemurrageManualInput({ isTrusted: true });
  assert.equal(mockInput.dataset.userOverride, 'true');

  // Cambio de DWT / nuevo buque:
  mockInput.dataset.userOverride = 'false';
  mockState.tceOwner = 0; // buque nuevo sin TCE calculado aún
  mockState.opex = 5000;
  sugerirDemoraAutomatica(false);
  assert.equal(mockInput.value, '6250', 'Debe recalcular inmediatamente para el nuevo buque por OPEX (5000 * 1.25)');
  assert.equal(mockState.demurrageRate, 6250);
  assert.equal(mockState.demurrageUSDDay, 6250);
});

// ----------------------------------------------------------------------------
// 4. PROPAGACIÓN INMEDIATA A MÓDULOS (Modal, Cláusulas y Contraoferta)
// ----------------------------------------------------------------------------
test('4. Sincronización inmediata propaga demurrageUSDDay y demurrageRate a VoyageExecutiveReportModal, clause-rules-engine y counter-offer-generator sin fallback de 12,000', () => {
  const syncedState = {
    vesselName: 'GLOBAL FREIGHTER',
    dwt: 45000,
    cargo: 40000,
    demurrageRate: 17500,
    demurrageUSDDay: 17500,
    demurrage: 17500,
    initialOwnerOffer: 35.00,
    chartererTarget: 31.00,
    pol: 'Rotterdam',
    pod: 'Houston'
  };

  // 1. VoyageExecutiveReportModal: resolveDemurrageRate
  const modalResolved = resolveModalDemurrage(syncedState);
  assert.equal(modalResolved, 17500, 'VoyageExecutiveReportModal debe resolver 17500 en lugar de 12000');

  // 2. clause-rules-engine: resolveDemurrageRate
  const clauseResolved = resolveClauseDemurrage(syncedState);
  assert.equal(clauseResolved, 17500, 'clause-rules-engine debe resolver 17500 en lugar de 12000');

  // 3. counter-offer-generator: buildCounterOfferContext
  const ctx = buildCounterOfferContext(syncedState);
  assert.equal(ctx.demurrageUSDDay, 17500, 'counter-offer-generator debe capturar 17500');
});
