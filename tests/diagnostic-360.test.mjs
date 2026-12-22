/**
 * tests/diagnostic-360.test.mjs
 * Suite de verificación para la vista 'Diagnóstico 360°' y su motor puro:
 *  1. Control estricto de confidencialidad por rol:
 *     - OWN y BRK exponen TCE Diario ($/día) y Comisión (%).
 *     - CHR omite estrictamente TCE Diario y % de Comisión (ni en modelo ni en DOM renderizado).
 *  2. Reglas deterministas:
 *     - CRÍTICO (flete < break-even)
 *     - ZONA DE CIERRE (brecha <= $2.00/MT con freightOwner > freightCharterer)
 *     - CIERRE INMEDIATO (freightCharterer >= freightOwner >= breakEven)
 *     - LASTRE (0 NM de lastre)
 *     - BUQUE (Mini-Bulker / DWT < 15,000 MT en ruta > 3,500 NM)
 *     - Restricción portuaria ('Sin nav. nocturna')
 *  3. Parser de monedas y números con separadores de miles (parseLocaleCurrency).
 *  4. Tema Claro Oficial 100% SeaCharter y layout ancho completo con padding KPI.
 *  5. Blindaje de integridad y rutas relativas portables (sin rutas hardcoded /opt/build/repo).
 */

import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import {
  buildDiagnostic360,
  buildDiagnostic360PrintDocument,
  exportDiagnostic360,
  normalizeDiagnosticRole,
  renderDiagnostic360Html,
  parseLocaleCurrency,
  parseLocaleNumber
} from '../src/utils/diagnostic360Engine.mjs';

test('1. Helper parseLocaleCurrency interpreta correctamente miles, decimales y sufijos', () => {
  assert.equal(parseLocaleCurrency('$78,450'), 78450);
  assert.equal(parseLocaleCurrency('$184,200.50'), 184200.5);
  assert.equal(parseLocaleCurrency('78.450'), 78450);
  assert.equal(parseLocaleCurrency('78.450,50'), 78450.5);
  assert.equal(parseLocaleCurrency('$78.4k'), 78400);
  assert.equal(parseLocaleCurrency('$1.5M'), 1500000);
  assert.equal(parseLocaleCurrency('24.50'), 24.5);
  assert.equal(parseLocaleCurrency('24,50'), 24.5);
  assert.equal(parseLocaleCurrency(0), 0);
  assert.equal(parseLocaleCurrency(null), 0);
  assert.equal(parseLocaleCurrency(''), 0);
});

test('2. Control estricto de confidencialidad por rol (OWN, BRK, CHR)', () => {
  const baseSnapshot = {
    vesselName: 'ATLANTIC STAR',
    vesselType: 'Handysize',
    dwt: '32,000',
    draft: 10.2,
    cargoQty: '28,000',
    cargoType: 'Trigo a granel',
    loadRate: 4000,
    dischargeRate: 3500,
    pol: 'Santos',
    pod: 'Rotterdam',
    distanceLaden: 5400,
    distanceBallast: 800,
    distanceTotal: 6200,
    seaDays: 19.5,
    portDays: 15.0,
    totalDays: 34.5,
    speed: 12.5,
    consSea: 18.0,
    consPort: 2.5,
    bunkerTotal: '$185,000',
    opexDaily: '$5,800',
    opexTotal: '$200,100',
    pdaTotal: '$65,000',
    breakEven: '26.50',
    freightOwner: '29.00',
    freightCharterer: '28.00',
    tceDaily: '$12,450',
    commissionPct: '2.5%'
  };

  // --- ROL ARMADOR (OWN) ---
  const modelOwn = buildDiagnostic360(baseSnapshot, 'OWN');
  assert.equal(modelOwn.role, 'OWN');
  assert.equal(modelOwn.showOwnerBrokerFinancials, true);
  assert.equal(modelOwn.kpis.financials.tceDaily, 12450);
  assert.equal(modelOwn.kpis.financials.commissionPct, 2.5);

  const htmlOwn = renderDiagnostic360Html(modelOwn);
  assert.match(htmlOwn, /TCE Diario:/);
  assert.match(htmlOwn, /\$12,450 \/ día/);
  assert.match(htmlOwn, /Comisión/);
  assert.match(htmlOwn, /2\.50%/);
  assert.match(htmlOwn, /OPEX Estimado:/);

  // --- ROL BROKER (BRK) ---
  const modelBrk = buildDiagnostic360(baseSnapshot, 'BRK');
  assert.equal(modelBrk.role, 'BRK');
  assert.equal(modelBrk.showOwnerBrokerFinancials, true);
  assert.equal(modelBrk.kpis.financials.tceDaily, 12450);
  assert.equal(modelBrk.kpis.financials.commissionPct, 2.5);

  const htmlBrk = renderDiagnostic360Html(modelBrk);
  assert.match(htmlBrk, /TCE Diario:/);
  assert.match(htmlBrk, /\$12,450 \/ día/);
  assert.match(htmlBrk, /Comisión/);

  // --- ROL FLETADOR / CARGADOR (CHR) ---
  const modelChr = buildDiagnostic360(baseSnapshot, 'CHR');
  assert.equal(modelChr.role, 'CHR');
  assert.equal(modelChr.showOwnerBrokerFinancials, false);

  // Verificación estricta: tceDaily y commissionPct NO deben existir en el modelo
  assert.equal(modelChr.kpis.financials.tceDaily, undefined);
  assert.equal(modelChr.kpis.financials.commissionPct, undefined);
  assert.equal(modelChr.kpis.consumptionsCosts.opexDaily, undefined);
  assert.equal(modelChr.kpis.consumptionsCosts.opexTotal, undefined);

  // Verificación en HTML renderizado: NINGUNA mención a TCE Diario ni Comisión ni OPEX
  const htmlChr = renderDiagnostic360Html(modelChr);
  assert.doesNotMatch(htmlChr, /TCE Diario/i);
  assert.doesNotMatch(htmlChr, /12,450 \/ día/);
  assert.doesNotMatch(htmlChr, /Comisión Broker/i);
  assert.doesNotMatch(htmlChr, /OPEX Estimado/i);

  // Métricas de Fletador deben estar presentes
  assert.match(htmlChr, /POSICIÓN DE FLETE Y COSTE/);
  assert.match(htmlChr, /Coste Total Flete:/);
  assert.match(htmlChr, /Ahorro Potencial:/);
  assert.match(htmlChr, /Break-Even Ref:/);
});

test('3. Disparo de regla determinista CRÍTICO (flete < break-even)', () => {
  const criticalSnapshot = {
    dwt: 35000,
    breakEven: '30.00',
    freightOwner: '32.00',
    freightCharterer: '25.00', // $5.00 por debajo del break-even
    distanceLaden: 2000,
    distanceBallast: 300
  };

  const model = buildDiagnostic360(criticalSnapshot, 'OWN');
  assert.equal(model.verdict.status, 'critico');
  assert.equal(model.verdict.title, 'RIESGO DE PÉRDIDA · CORREGIR ANTES DE OFERTAR');

  const critRec = model.recommendations.find(r => r.tag === 'CRÍTICO');
  assert.ok(critRec, 'Debe emitir recomendación con tag CRÍTICO');
  assert.equal(critRec.severity, 'critico');
  assert.match(critRec.detail, /déficit directo de -\$5\.00\/MT/);
  assert.match(critRec.detail, /break-even \(\$30\.00\/MT\)/);
  assert.equal(critRec.targetModule, 7);
  assert.match(critRec.actionLabel, /Mód\. 7/);
});

test('4. Disparo de regla determinista CIERRE INMEDIATO cuando target fletador >= oferta armador', () => {
  const immediateClosingSnapshot = {
    dwt: 35000,
    breakEven: 20.00,
    freightOwner: 24.00,
    freightCharterer: 25.50, // Fletador paga más o igual que la oferta del armador
    distanceLaden: 2000,
    distanceBallast: 400
  };

  const model = buildDiagnostic360(immediateClosingSnapshot, 'OWN');
  assert.equal(model.verdict.status, 'ok', 'Veredicto debe ser positivo');

  const rec = model.recommendations.find(r => r.tag === 'CIERRE INMEDIATO');
  assert.ok(rec, 'Debe emitir recomendación con tag CIERRE INMEDIATO');
  assert.equal(rec.severity, 'info');
  assert.match(rec.detail, /cubre completamente la oferta del armador/);
  assert.equal(rec.targetModule, 10);

  // Asegurar que NO se dispara BRECHA AMPLIA
  const wideRec = model.recommendations.find(r => r.tag === 'BRECHA AMPLIA');
  assert.equal(wideRec, undefined, 'No debe disparar BRECHA AMPLIA cuando charterer >= owner');
});

test('5. Disparo de regla determinista ZONA DE CIERRE (brecha <= $2.00/MT con owner > charterer)', () => {
  const closingZoneSnapshot = {
    dwt: 35000,
    breakEven: 20.00,
    freightOwner: 25.50,
    freightCharterer: 24.00, // Brecha = $1.50 <= $2.00
    distanceLaden: 2000,
    distanceBallast: 500
  };

  const model = buildDiagnostic360(closingZoneSnapshot, 'OWN');
  const rec = model.recommendations.find(r => r.tag === 'ZONA DE CIERRE');
  assert.ok(rec, 'Debe emitir recomendación con tag ZONA DE CIERRE');
  assert.match(rec.detail, /solo \$1\.50\/MT/);
  assert.match(rec.detail, /split/i);
  assert.equal(rec.targetModule, 10);
  assert.match(rec.actionLabel, /Mód\. 10/);
});

test('6. Disparo de regla determinista BRECHA AMPLIA (brecha > $2.00/MT con owner > charterer)', () => {
  const wideGapSnapshot = {
    dwt: 35000,
    breakEven: 20.00,
    freightOwner: 29.00,
    freightCharterer: 24.00, // Brecha = $5.00 > $2.00
    distanceLaden: 2000,
    distanceBallast: 500
  };

  const model = buildDiagnostic360(wideGapSnapshot, 'OWN');
  const rec = model.recommendations.find(r => r.tag === 'BRECHA AMPLIA');
  assert.ok(rec, 'Debe emitir recomendación con tag BRECHA AMPLIA');
  assert.match(rec.detail, /\$5\.00\/MT/);
  assert.match(rec.detail, /ritmos de carga\/descarga/i);
  assert.equal(rec.targetModule, 10);
  assert.match(rec.actionLabel, /Mód\. 10/);
});

test('7. Disparo de regla determinista LASTRE en 0 NM', () => {
  const zeroBallastSnapshot = {
    dwt: 30000,
    breakEven: 22.00,
    freightOwner: 25.00,
    freightCharterer: 24.50,
    distanceLaden: 1800,
    distanceBallast: 0 // 0 NM de lastre
  };

  const model = buildDiagnostic360(zeroBallastSnapshot, 'OWN');
  assert.equal(model.verdict.status, 'atencion');

  const ballastRec = model.recommendations.find(r => r.tag === 'LASTRE');
  assert.ok(ballastRec, 'Debe emitir recomendación con tag LASTRE');
  assert.match(ballastRec.detail, /0 NM de lastre/);
  assert.equal(ballastRec.targetModule, 1);
  assert.match(ballastRec.actionLabel, /Mód\. 1/);
});

test('8. Disparo de regla determinista BUQUE pequeño en travesía oceánica (> 3,500 NM)', () => {
  const smallVesselLongVoyage = {
    dwt: 8500, // < 15,000 MT
    vesselType: 'Mini-Bulker',
    breakEven: 40.00,
    freightOwner: 45.00,
    freightCharterer: 44.00,
    distanceLaden: 4200, // > 3,500 NM
    distanceBallast: 400
  };

  const model = buildDiagnostic360(smallVesselLongVoyage, 'OWN');
  assert.equal(model.verdict.status, 'atencion');

  const vesselRec = model.recommendations.find(r => r.tag === 'BUQUE');
  assert.ok(vesselRec, 'Debe emitir recomendación con tag BUQUE');
  assert.match(vesselRec.detail, /4,600 NM/);
  assert.equal(vesselRec.targetModule, 2);
  assert.match(vesselRec.actionLabel, /Mód\. 2/);
});

test('9. Disparo de regla determinista PUERTO (Sin nav. nocturna)', () => {
  const portRestrictedSnapshot = {
    dwt: 30000,
    breakEven: 20.00,
    freightOwner: 24.00,
    freightCharterer: 23.50,
    distanceLaden: 1500,
    distanceBallast: 300,
    polRestrictions: ['Sin nav. nocturna']
  };

  const model = buildDiagnostic360(portRestrictedSnapshot, 'OWN');
  assert.equal(model.verdict.status, 'atencion');

  const portRec = model.recommendations.find(r => r.tag === 'PUERTO');
  assert.ok(portRec, 'Debe emitir recomendación con tag PUERTO');
  assert.match(portRec.detail, /Sin navegación nocturna/);
  assert.equal(portRec.targetModule, 4);
  assert.match(portRec.actionLabel, /Mód\. 4/);
});

test('10. Omitir texto de mercancía si es valor puramente numérico (ej. "(10)")', () => {
  const numericCargoSnapshot = {
    vesselName: 'TEST SHIP',
    dwt: 25000,
    cargoQty: 20000,
    cargoType: '10' // Select value numérico no deseado
  };

  const html = renderDiagnostic360Html(buildDiagnostic360(numericCargoSnapshot, 'OWN'));
  assert.doesNotMatch(html, /\(10\)/, 'No debe mostrar paréntesis numérico (10)');

  const textCargoSnapshot = {
    vesselName: 'TEST SHIP',
    dwt: 25000,
    cargoQty: 20000,
    cargoType: 'Clinker'
  };

  const htmlText = renderDiagnostic360Html(buildDiagnostic360(textCargoSnapshot, 'OWN'));
  assert.match(htmlText, /\(Clinker\)/, 'Debe mostrar el nombre de la mercancía si es texto');
});

test('11. Template Diagnóstico 360° es 100% Tema Claro y cuenta con padding KPI anti-recortes', () => {
  const snapshot = {
    vesselName: 'NORDIC BULKER',
    vesselType: 'Supramax',
    dwt: 58000,
    draft: 12.8,
    cargoQty: 52000,
    loadRate: 6000,
    dischargeRate: 5000,
    pol: 'New Orleans',
    pod: 'Alexandria',
    distanceLaden: 5600,
    distanceBallast: 500,
    seaDays: 18.0,
    portDays: 12.0,
    speed: 13.0,
    consSea: 24.0,
    bunkerTotal: 78450,
    breakEven: 32.00,
    freightOwner: 36.00,
    freightCharterer: 35.00,
    tceDaily: 16800,
    commissionPct: 2.5
  };

  const html = renderDiagnostic360Html(buildDiagnostic360(snapshot, 'OWN'));

  // CERO cajas oscuras
  assert.doesNotMatch(html, /bg-slate-800/i, 'No debe contener bg-slate-800');
  assert.doesNotMatch(html, /bg-slate-900/i, 'No debe contener bg-slate-900');
  assert.doesNotMatch(html, /bg-slate-950/i, 'No debe contener bg-slate-950');
  assert.doesNotMatch(html, /bg-[a-z]+-950/i, 'No debe contener ninguna clase bg-*-950');
  assert.doesNotMatch(html, /bg-[a-z]+-900/i, 'No debe contener ninguna clase bg-*-900');

  // Tarjetas blancas con padding explícito y anti-recorte
  assert.match(html, /bg-white/);
  assert.match(html, /border-slate-200/);
  assert.match(html, /p-4 md:p-5 min-w-0 overflow-hidden/);
  assert.match(html, /shrink-0 tabular-nums whitespace-nowrap/);
  assert.match(html, /\$78,450/);
});

test('12. Blindaje de integridad y rutas relativas portables (sin /opt/build/repo hardcoded)', () => {
  const indexUrl = new URL('../index.html', import.meta.url);
  assert.ok(fs.existsSync(indexUrl), 'index.html debe existir en ruta relativa');
  const indexContent = fs.readFileSync(indexUrl, 'utf-8');

  // Botón de vista Diagnóstico 360° en el selector
  assert.ok(indexContent.includes('id="btn-calc-view-diag360"'), 'El botón btn-calc-view-diag360 debe existir en index.html');
  assert.ok(indexContent.includes('Diagnóstico 360°'), 'El texto Diagnóstico 360° debe existir en index.html');

  // Contenedor a ancho completo (w-full max-w-none) colocado como hermano directo de technical-workspace
  assert.ok(indexContent.includes('id="diagnostic-360-dashboard"'), 'El contenedor diagnostic-360-dashboard debe existir');
  assert.ok(indexContent.includes('max-w-none'), 'diagnostic-360-dashboard debe tener max-w-none');

  // IDs de los 10 módulos del Modo Técnico intactos
  const requiredModuleSelectors = [
    'id="route-header-title"',              // Módulo 1
    'id="vessel-header-title"',             // Módulo 2
    'id="costs-header-title"',              // Módulo 3
    'id="eta-radar"',                       // Módulo 4
    'id="btn-market-report"',               // Módulo 5
    'id="summary-header-title"',            // Módulo 6
    'id="freight-analysis-title"',          // Módulo 7
    'estimator-commercial-close',           // Módulo 8
    'id="stress-test-panel"',               // Módulo 9
    'id="charterer-negotiation-simulator"'  // Módulo 10
  ];

  for (const selector of requiredModuleSelectors) {
    assert.ok(
      indexContent.includes(selector),
      `El selector del módulo técnico ${selector} debe permanecer intacto en index.html`
    );
  }

  // Comprobar que cerebro-ia.js existe usando URL relativa portable
  const cerebroUrl = new URL('../netlify/functions/cerebro-ia.js', import.meta.url);
  assert.ok(fs.existsSync(cerebroUrl), 'netlify/functions/cerebro-ia.js debe existir');
});

test('13. buildDiagnostic360PrintDocument genera documento A4 aislado sin GENCON ni MADRE y con confidencialidad por rol', () => {
  const snapshot = {
    vesselName: 'GLOBAL GLORY',
    vesselType: 'Ultramax',
    dwt: 63500,
    draft: 13.2,
    cargoQty: 60000,
    cargoType: 'Cereales',
    loadRate: 8000,
    dischargeRate: 6000,
    pol: 'Rosario',
    pod: 'Bejaia',
    distanceLaden: 5800,
    distanceBallast: 600,
    seaDays: 19.5,
    portDays: 17.5,
    totalDays: 37.0,
    speed: 12.5,
    consSea: 22.0,
    bunkerTotal: 210000,
    opexDaily: 5500,
    opexTotal: 203500,
    pdaTotal: 72000,
    breakEven: 31.50,
    freightOwner: 35.00,
    freightCharterer: 34.00,
    tceDaily: 14200,
    commissionPct: 2.5,
    polRestrictions: ['Ventana de marea'],
    podRestrictions: ['Sin nav. nocturna']
  };

  // --- Modo OWN / BRK ---
  const modelOwn = buildDiagnostic360(snapshot, 'OWN');
  const printDocOwn = buildDiagnostic360PrintDocument(modelOwn, 'RDM/2026-1395');

  assert.match(printDocOwn, /<!DOCTYPE html>/i);
  assert.match(printDocOwn, /@page\s*\{\s*size:\s*A4\s*portrait;\s*margin:\s*10mm;\s*\}/);
  assert.match(printDocOwn, /SeaCharter Core PRO · Ficha Diagnóstico 360°/);
  assert.match(printDocOwn, /RDM\/2026-1395/);
  assert.match(printDocOwn, /Armador \(Shipowner\)/);
  assert.match(printDocOwn, /TCE Diario:/);
  assert.match(printDocOwn, /\$14,200 \/ día/);
  assert.match(printDocOwn, /OPEX Estimado:/);
  assert.match(printDocOwn, /Sin nav\. nocturna/);

  // Asegurar que NO contiene botones de UI
  assert.doesNotMatch(printDocOwn, /jumpToTechnicalModule/);
  assert.doesNotMatch(printDocOwn, /Ajustar Mód/);

  // Asegurar que NO contiene residuos de GENCON ni Auditoría MADRE
  assert.doesNotMatch(printDocOwn, /GENCON/i);
  assert.doesNotMatch(printDocOwn, /ASBATANKVOY/i);
  assert.doesNotMatch(printDocOwn, /Auditoría MADRE/i);
  assert.doesNotMatch(printDocOwn, /madre-offcanvas/i);

  // --- Modo CHR (Confidencialidad Estricta) ---
  const modelChr = buildDiagnostic360(snapshot, 'CHR');
  const printDocChr = buildDiagnostic360PrintDocument(modelChr, 'RDM/2026-1395');

  assert.match(printDocChr, /Fletador \/ Cargador/);
  assert.match(printDocChr, /Coste Flete Total:/);
  assert.match(printDocChr, /Ahorro Potencial:/);

  // ESTRICTAMENTE OMITIDO EN CHR
  assert.doesNotMatch(printDocChr, /TCE Diario/i);
  assert.doesNotMatch(printDocChr, /14,200 \/ día/);
  assert.doesNotMatch(printDocChr, /Comisión/i);
  assert.doesNotMatch(printDocChr, /OPEX Estimado/i);
});

test('14. exportDiagnostic360 utiliza iframe aislado y NO invoca window.print() sobre la ventana principal', () => {
  let mainWindowPrintCalled = false;
  let iframePrintCalled = false;
  let iframeAppended = false;

  const originalWindow = globalThis.window;
  const originalDocument = globalThis.document;

  const fakeIframe = {
    style: {},
    contentWindow: {
      document: {
        open() {},
        write(html) {
          assert.match(html, /<!DOCTYPE html>/i);
          assert.match(html, /Ficha Diagnóstico 360°/);
        },
        close() {},
        readyState: 'complete'
      },
      focus() {},
      print() {
        iframePrintCalled = true;
      }
    }
  };

  const fakeDoc = {
    getElementById(id) {
      if (id === 'diag360-print-frame') return null;
      return null;
    },
    querySelector() { return null; },
    createElement(tag) {
      if (tag === 'iframe') return fakeIframe;
      return {};
    },
    body: {
      appendChild(el) {
        if (el === fakeIframe) iframeAppended = true;
      },
      removeChild() {},
      innerText: 'RDM/2026-TEST'
    }
  };

  globalThis.window = {
    print() {
      mainWindowPrintCalled = true;
    },
    getGlobalViewMode() { return 'OWN'; },
    State: { contractRef: 'RDM/2026-TEST' }
  };
  globalThis.document = fakeDoc;

  try {
    exportDiagnostic360(fakeDoc);

    // Debe haberse insertado el iframe y disparado el print del iframe
    assert.equal(iframeAppended, true, 'Debe adjuntar el iframe al body');
    // Esperar al setTimeout(..., 100) que lanza iframe.contentWindow.print()
    return new Promise((resolve) => {
      setTimeout(() => {
        assert.equal(mainWindowPrintCalled, false, 'NO debe llamar a window.print() sobre la ventana principal');
        assert.equal(iframePrintCalled, true, 'Debe invocar el print del iframe aislado');
        resolve();
      }, 150);
    });
  } finally {
    globalThis.window = originalWindow;
    globalThis.document = originalDocument;
  }
});

test('15. parseLocaleNumber interpreta metros "m" sin confundirlo con millones "M"', () => {
  assert.equal(parseLocaleNumber('11.60 m'), 11.6);
  assert.equal(parseLocaleNumber('7.60 m'), 7.6);
  assert.equal(parseLocaleNumber('9.40 m'), 9.4);
  assert.equal(parseLocaleNumber('-1.80 m'), -1.8);
  assert.equal(parseLocaleNumber('10,000 MT'), 10000);
  assert.equal(parseLocaleNumber('5,420 NM'), 5420);
  assert.equal(parseLocaleNumber('12.5 kn'), 12.5);

  // Asegurar que parseLocaleCurrency endurecido tampoco convierte "7.60 m" en millones
  assert.equal(parseLocaleCurrency('7.60 m'), 7.6);
  assert.equal(parseLocaleCurrency('11.60 m'), 11.6);
  assert.equal(parseLocaleCurrency('10,000 MT'), 10000);
});

test('16. Calado incompatible (Aveiro: draft 9.40 m vs podMaxDraft 7.60 m) dispara CALADO CRÍTICO y veredicto critico', () => {
  const aveiroSnapshot = {
    vesselName: 'TBN (Geared Bulk Carrier / Open Holds)',
    dwt: '12,500',
    draft: '9.40 m',
    pol: 'Rotterdam',
    pod: 'Aveiro',
    polMaxDraft: '11.60 m',
    podMaxDraft: '7.60 m',
    breakEven: 25.00,
    freightOwner: 28.00,
    freightCharterer: 27.00
  };

  const model = buildDiagnostic360(aveiroSnapshot, 'OWN');

  // Veredicto global debe ser crítico
  assert.equal(model.verdict.status, 'critico', 'El veredicto debe ser critico');
  assert.equal(model.verdict.title, 'RIESGO DE PÉRDIDA · CORREGIR ANTES DE OFERTAR');

  // Margen en POD debe ser negativo (-1.80 m)
  assert.equal(model.portWeatherIssues.pod.draftMargin, -1.8);
  assert.equal(model.portWeatherIssues.pod.statusBadge, 'CALADO CRÍTICO');
  assert.equal(model.portWeatherIssues.pod.isDraftCritical, true);

  // Recomendación CALADO debe existir
  const draftRec = model.recommendations.find(r => r.tag === 'CALADO');
  assert.ok(draftRec, 'Debe emitir recomendación CALADO');
  assert.equal(draftRec.severity, 'critico');
});

test('17. Sanitización y deduplicación de restricciones portuarias (filtra VERIFIED y deduplica Agua dulce)', () => {
  const snapshotWithNoise = {
    vesselName: 'CARGO SHIP',
    dwt: 20000,
    polRestrictions: ['VERIFIED', 'OPERATIVO OK', 'Agua dulce/salobre 1.005', 'Agua dulce/salobre', 'Ventana de marea', 'Ventana de marea'],
    podRestrictions: ['VERIFIED', 'Sin nav. nocturna', 'Sin nav. nocturna']
  };

  const model = buildDiagnostic360(snapshotWithNoise, 'OWN');

  const polRes = model.portWeatherIssues.pol.restrictions;
  assert.equal(polRes.includes('VERIFIED'), false, 'No debe incluir VERIFIED');
  assert.equal(polRes.includes('OPERATIVO OK'), false, 'No debe incluir OPERATIVO OK');

  // Solo debe haber una mención a agua dulce (la específica)
  const dulceCount = polRes.filter(r => /agua dulce|salobre/i.test(r)).length;
  assert.equal(dulceCount, 1, 'Debe deduplicar Agua dulce');
  assert.equal(polRes.includes('Agua dulce/salobre 1.005'), true);

  // Marea deduplicada
  const mareaCount = polRes.filter(r => /ventana de marea/i.test(r)).length;
  assert.equal(mareaCount, 1, 'Debe deduplicar Ventana de marea');

  // Nocturna deduplicada
  const podRes = model.portWeatherIssues.pod.restrictions;
  const nocturnaCount = podRes.filter(r => /sin nav(?:\.|egaci[oó]n)?\s*nocturna/i.test(r)).length;
  assert.equal(nocturnaCount, 1, 'Debe deduplicar Sin nav. nocturna');
});

test('18. Etiqueta Buque: en Tarjeta 1 cuenta con shrink-0 y valor con min-w-0 truncate', () => {
  const snapshotLongVessel = {
    vesselName: 'TBN',
    vesselType: 'Geared Bulk Carrier / Open Holds (Geared Coaster)',
    dwt: 12000
  };

  const html = renderDiagnostic360Html(buildDiagnostic360(snapshotLongVessel, 'OWN'));

  // Asegurar que la etiqueta Buque: tiene shrink-0
  assert.match(html, /<span class="shrink-0 text-slate-600 font-medium">Buque:<\/span>/);
  // Asegurar que el contenedor del valor tiene truncate min-w-0
  assert.match(html, /<span class="truncate text-right min-w-0" title="TBN \(Geared Bulk Carrier \/ Open Holds \(Geared Coaster\)\)">/);
});
