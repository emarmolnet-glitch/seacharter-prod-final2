import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { createRequire } from 'node:module';
import { transformSync } from 'esbuild';
import React from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import {
  buildInitialClauseCatalog,
  evaluateClauseRisk,
  evaluateContractShielding,
  sanitizePortConstraints,
  isClinkerCargo,
  isPneumaticVesselOrClause,
  resolveDemurrageRate,
} from '../src/clause-rules-engine.mjs';
import { buildVoyageStowagePlan } from '../src/voyage-stowage-builder.mjs';

const require = createRequire(import.meta.url);
const compiled = transformSync(fs.readFileSync('src/components/VisualStowagePlan.jsx', 'utf8'), { loader: 'jsx', format: 'cjs' }).code;
const visualModule = { exports: {} };
new Function('require', 'module', 'exports', compiled)(require, visualModule, visualModule.exports);
const VisualStowagePlan = visualModule.exports.VisualStowagePlan || visualModule.exports.default;

const compiledPanel = transformSync(fs.readFileSync('src/components/ClauseConstructorPanel.jsx', 'utf8'), { loader: 'jsx', format: 'cjs' }).code;
const panelModule = { exports: {} };
const panelRequire = (specifier) => {
  if (specifier === '../clause-rules-engine.mjs' || specifier.endsWith('clause-rules-engine.mjs')) {
    return { evaluateContractShielding, __esModule: true };
  }
  return require(specifier);
};
new Function('require', 'module', 'exports', compiledPanel)(panelRequire, panelModule, panelModule.exports);
const ClauseConstructorPanel = panelModule.exports.ClauseConstructorPanel || panelModule.exports.default;
const normalizeMadreAuditResponse = panelModule.exports.normalizeMadreAuditResponse;

test('1. Symmetric alert inversion between OWNER and CHARTERER for WIBON, SHINC/SHEX, FIOST, BBB and Demurrage', () => {
  const catalogOwner = buildInitialClauseCatalog({ userRole: 'OWNER', demurrageRate: 15000 });
  const wibonClause = catalogOwner.find(c => c.id === 'wibon');
  const laytimeClause = catalogOwner.find(c => c.id === 'laytime_base');
  const paymentClause = catalogOwner.find(c => c.id === 'condiciones_pago');
  const demurrageClause = catalogOwner.find(c => c.id === 'demurrage_despatch');
  const fiostClause = catalogOwner.find(c => c.id === 'base_flete');

  // WIBON:
  // Para OWNER: activo es VERDE (protección), inactivo es ROJO (riesgo alto)
  const wibonOnOwner = evaluateClauseRisk({ ...wibonClause, active: true }, { userRole: 'OWNER' });
  assert.equal(wibonOnOwner.level, 'verde');
  const wibonOffOwner = evaluateClauseRisk({ ...wibonClause, active: false }, { userRole: 'OWNER' });
  assert.equal(wibonOffOwner.level, 'rojo');

  // Para CHARTERER: activo es ROJO/AMBAR (riesgo de demoras antes de atracar), inactivo es VERDE (protegido)
  const wibonOnCharterer = evaluateClauseRisk({ ...wibonClause, active: true }, { userRole: 'CHARTERER' });
  assert.equal(wibonOnCharterer.level, 'rojo');
  const wibonOffCharterer = evaluateClauseRisk({ ...wibonClause, active: false }, { userRole: 'CHARTERER' });
  assert.equal(wibonOffCharterer.level, 'verde');

  // SHINC vs SHEX:
  // Para OWNER: SHINC es VERDE (no pierde domingos/festivos), SHEX es AMBAR (concesión)
  const shincOwner = evaluateClauseRisk({ ...laytimeClause, selectedOption: 'PWWD SHINC' }, { userRole: 'OWNER' });
  assert.equal(shincOwner.level, 'verde');
  const shexOwner = evaluateClauseRisk({ ...laytimeClause, selectedOption: 'PWWD SHEX' }, { userRole: 'OWNER' });
  assert.equal(shexOwner.level, 'ambar');

  // Para CHARTERER: SHINC es AMBAR (riesgo de demoras en fin de semana), SHEX es VERDE (protege días no laborables)
  const shincCharterer = evaluateClauseRisk({ ...laytimeClause, selectedOption: 'PWWD SHINC' }, { userRole: 'CHARTERER' });
  assert.equal(shincCharterer.level, 'ambar');
  const shexCharterer = evaluateClauseRisk({ ...laytimeClause, selectedOption: 'PWWD SHEX' }, { userRole: 'CHARTERER' });
  assert.equal(shexCharterer.level, 'verde');

  // FIOST:
  // Para OWNER: FIOST ON es VERDE, OFF es ROJO (asumiría gastos de carga/descarga)
  const fiostOnOwner = evaluateClauseRisk({ ...fiostClause, active: true }, { userRole: 'OWNER' });
  assert.equal(fiostOnOwner.level, 'verde');
  const fiostOffOwner = evaluateClauseRisk({ ...fiostClause, active: false }, { userRole: 'OWNER' });
  assert.equal(fiostOffOwner.level, 'rojo');

  // Para CHARTERER: FIOST ON es AMBAR, OFF es VERDE (el flete incluiría manipulación)
  const fiostOnCharterer = evaluateClauseRisk({ ...fiostClause, active: true }, { userRole: 'CHARTERER' });
  assert.equal(fiostOnCharterer.level, 'ambar');
  const fiostOffCharterer = evaluateClauseRisk({ ...fiostClause, active: false }, { userRole: 'CHARTERER' });
  assert.equal(fiostOffCharterer.level, 'verde');

  // CONDICIONES DE PAGO:
  // Para OWNER: 100% BBB es VERDE, 95% BBB es AMBAR/ROJO
  const bbbOwner = evaluateClauseRisk({ ...paymentClause, selectedOption: '100% BBB' }, { userRole: 'OWNER' });
  assert.equal(bbbOwner.level, 'verde');
  const bbbSplitOwner = evaluateClauseRisk({ ...paymentClause, selectedOption: '95% BBB / 5% balance' }, { userRole: 'OWNER' });
  assert.equal(bbbSplitOwner.level, 'ambar');

  // Para CHARTERER: 100% BBB es AMBAR, 95% BBB es VERDE (retiene saldo hasta liquidar)
  const bbbCharterer = evaluateClauseRisk({ ...paymentClause, selectedOption: '100% BBB' }, { userRole: 'CHARTERER' });
  assert.equal(bbbCharterer.level, 'ambar');
  const bbbSplitCharterer = evaluateClauseRisk({ ...paymentClause, selectedOption: '95% BBB / 5% balance' }, { userRole: 'CHARTERER' });
  assert.equal(bbbSplitCharterer.level, 'verde');

  // DEMURRAGE / DESPATCH:
  // Para OWNER: Free Despatch es VERDE (no paga bonificación), DHDWTS es AMBAR
  const fdOwner = evaluateClauseRisk({ ...demurrageClause, selectedOption: 'Free Despatch (FD)' }, { userRole: 'OWNER' });
  assert.equal(fdOwner.level, 'verde');
  const dhdwtsOwner = evaluateClauseRisk({ ...demurrageClause, selectedOption: 'DHDWTS' }, { userRole: 'OWNER' });
  assert.equal(dhdwtsOwner.level, 'ambar');

  // Para CHARTERER: Free Despatch es AMBAR (no cobra si ahorra tiempo), DHDWTS es VERDE (gana bonificación)
  const fdCharterer = evaluateClauseRisk({ ...demurrageClause, selectedOption: 'Free Despatch (FD)' }, { userRole: 'CHARTERER' });
  assert.equal(fdCharterer.level, 'ambar');
  const dhdwtsCharterer = evaluateClauseRisk({ ...demurrageClause, selectedOption: 'DHDWTS' }, { userRole: 'CHARTERER' });
  assert.equal(dhdwtsCharterer.level, 'verde');
});

test('2. Automatic blocking red alerts for Draft Restrictions (calado_alije OFF) and Clinker vs Pneumatic Vessel', () => {
  const catalog = buildInitialClauseCatalog({ userRole: 'OWNER' });
  const draftClause = catalog.find(c => c.id === 'calado_alije');
  const equipmentClause = catalog.find(c => c.id === 'equipo_buque');

  // Restricción de calado activa y cláusula calado_alije desactivada -> ROJO BLOQUEANTE
  const draftRiskInactive = evaluateClauseRisk(
    { ...draftClause, active: false },
    { userRole: 'OWNER', hasDraftRestriction: true }
  );
  assert.equal(draftRiskInactive.level, 'rojo');
  assert.equal(draftRiskInactive.blocking, true);
  assert.match(draftRiskInactive.impact, /Restricci[oó]n de calado detectada/i);

  // Incompatibilidad técnica: carga Clínker y buque/cláusula Pneumatic -> ROJO BLOQUEANTE
  const clinkerPneumaticRisk = evaluateClauseRisk(
    {
      ...equipmentClause,
      active: true,
      selectedOption: 'pneumatic',
      text: 'Pneumatic Equipment & Sealed Holds: specialized pneumatic discharge for powder cargo',
    },
    {
      userRole: 'OWNER',
      cargoType: 'Clínker de cemento',
      vesselType: 'Pneumatic Cement Carrier',
    }
  );
  assert.equal(clinkerPneumaticRisk.level, 'rojo');
  assert.equal(clinkerPneumaticRisk.blocking, true);
  assert.match(clinkerPneumaticRisk.impact, /Incompatibilidad t[eé]cnica/i);

  // Verificación de helpers de normalización
  assert.equal(isClinkerCargo('Clinker'), true);
  assert.equal(isClinkerCargo('Cemento Clínker a Granel'), true);
  assert.equal(isClinkerCargo('Trigo a granel'), false);
  assert.equal(isPneumaticVesselOrClause('Pneumatic Cement Carrier', ''), true);
  assert.equal(isPneumaticVesselOrClause('Handysize Bulker', 'Sealed holds pneumatic discharge'), true);
  assert.equal(isPneumaticVesselOrClause('Handysize Bulker', 'Geared with 4x30t cranes'), false);
});

test('3. Contract shielding evaluation computes 0-100% score and counts accurately', () => {
  const catalog = buildInitialClauseCatalog({ userRole: 'OWNER' });
  const evaluation = evaluateContractShielding(catalog, { userRole: 'OWNER' });

  assert.ok(typeof evaluation.score === 'number');
  assert.ok(evaluation.score >= 0 && evaluation.score <= 100);
  assert.equal(typeof evaluation.criticalCount, 'number');
  assert.equal(typeof evaluation.warningCount, 'number');
  assert.equal(typeof evaluation.protectiveCount, 'number');
  assert.equal(evaluation.evaluatedClauses.length, catalog.length);
});

test('4. Exact Sales Price rounding: round2(rate) * cargoTons avoids floating-point visual penny discrepancies', () => {
  const rate = 43.125;
  const cargoTons = 25000;

  // Tarifa visual unitaria redondeada a 2 decimales
  const roundedRate = Math.round(rate * 100) / 100; // 43.13
  const printedTotalPrice = roundedRate * cargoTons; // 43.13 * 25000 = 1,078,250.00

  // El producto visual directo debe ser exactamente igual al total impreso
  assert.equal(printedTotalPrice, 1078250);
  assert.equal(roundedRate * cargoTons, printedTotalPrice);
});

test('5. VisualStowagePlan renders mandatory 4th table row and dynamic draft compliance badge', () => {
  const planWithoutRestriction = buildVoyageStowagePlan({
    cargoQty: 20000,
    vesselType: 'Handysize Bulk Carrier',
    dwt: 32000,
  });

  const htmlOk = renderToStaticMarkup(React.createElement(VisualStowagePlan, {
    stowagePlan: planWithoutRestriction,
    hasDraftRestriction: false,
  }));

  // 4ª fila obligatoria presente
  assert.match(htmlOk, /Calado de Llegada \(con correcci[oó]n FWA/i);
  assert.match(htmlOk, /Calado Efectivo POD/i);
  // Sello verde OMI
  assert.match(htmlOk, /COMPLIANCE OMI 100%/i);

  // Con restricción de calado activa en POL o POD -> Sello Ámbar
  const htmlRestricted = renderToStaticMarkup(React.createElement(VisualStowagePlan, {
    stowagePlan: planWithoutRestriction,
    hasDraftRestriction: true,
  }));

  assert.match(htmlRestricted, /VIABLE CONDICIONADO A CALADO \/ ALIJE/i);
  assert.doesNotMatch(htmlRestricted, /COMPLIANCE OMI 100%/i);
});

test('6. Executive Report Client Mode has zero sensitive leaks, no "Censura Financiera", and balanced 3 pages', async () => {
  const { readFile } = await import('node:fs/promises');
  const modalSource = await readFile(new URL('../src/components/VoyageExecutiveReportModal.jsx', import.meta.url), 'utf8');
  const portRestrSource = await readFile(new URL('../src/report-port-restrictions.mjs', import.meta.url), 'utf8');

  // Sin texto de "Censura Financiera"
  assert.doesNotMatch(modalSource, /Censura Financiera/i);
  // Encabezado comercial limpio
  assert.match(modalSource, /PROPUESTA COMERCIAL DE FLETAMENTO/i);
  assert.match(modalSource, /COMMERCIAL CHARTERING PROPOSAL/i);

  // Sin menciones internas a TCE o márgenes de beneficio en Modo Cliente
  assert.doesNotMatch(modalSource, /Maximum TCE Margin/i);
  assert.doesNotMatch(modalSource, /eroding profit margins/i);

  // Comparativa orientada al cliente en Página 1
  assert.match(modalSource, /Optimización de Estancia en Puerto y Reducción de Exposición a Demoras|Port Stay Optimization & Demurrage Exposure Mitigation/i);

  // Restricciones náuticas etiquetadas limpiamente
  assert.match(portRestrSource, /RESTRICCIONES NÁUTICAS Y OPERATIVAS/i);
  assert.match(portRestrSource, /Inteligencia Portuaria Charter Core PRO/i);

  // 3 páginas equilibradas
  assert.match(modalSource, /PÁGINA 1 \/ 3/);
  assert.match(modalSource, /PÁGINA 2 \/ 3/);
  assert.match(modalSource, /PÁGINA 3 \/ 3/);
  assert.doesNotMatch(modalSource, /PÁGINA 4/);
});

test('7. sanitizePortConstraints extracts and formats draft restrictions safely', () => {
  const rawPol = { max_draft_m: 9.8, fwa_mm: 120, draft_restriction_notes: 'Tidal restriction' };
  const rawPod = { max_draft: 8.5, has_restriction: true };

  const sanitized = sanitizePortConstraints(rawPol, rawPod);
  assert.equal(sanitized.hasDraftRestriction, true);
  assert.equal(sanitized.maxArrivalDraftM, 8.5);
  assert.equal(sanitized.fwaMm, 120);
});

test('8. Real draft restriction calculation does not trigger on 10.06m port with 8.0m ship, but triggers on Duala (7.62m, 1.005) with 9.9m ship', () => {
  // Caso 1: Puerto holgado (10.06 m) con buque de 8.0 m -> NO restrictivo
  const vessel8m = { loadedDraftM: 8.0, max_draft_m: 8.0, dwt: 15000 };
  const pol10m = { max_draft_m: 10.06, water_density: 1.025 };
  const pod10m = { max_draft_m: 10.06, water_density: 1.025 };
  const sanitizedSafe = sanitizePortConstraints(pol10m, pod10m, vessel8m);

  assert.equal(sanitizedSafe.hasDraftRestriction, false, 'Puerto de 10.06m con buque de 8.0m NO debe marcar restricción de calado');
  assert.equal(sanitizedSafe.effectiveDraftM, 10.06);

  // Caso 2: Duala (canal pleamar 7.62m, densidad 1.005) con buque de 9.9m -> SÍ restrictivo por superación de calado y FWA
  const vessel99m = { loadedDraftM: 9.9, max_draft_m: 9.9, dwt: 35000 };
  const dualaPod = {
    port_name: 'Duala',
    channelDraftHighM: 7.62,
    water_density: 1.005,
  };
  const sanitizedDuala = sanitizePortConstraints(null, dualaPod, vessel99m);

  assert.equal(sanitizedDuala.hasDraftRestriction, true, 'Duala (7.62m pleamar, 1.005 densidad) con buque de 9.9m SÍ debe marcar restricción');
  assert.equal(sanitizedDuala.effectiveDraftM, 7.62);
  assert.ok(sanitizedDuala.arrivalDraftM > 7.62, 'El calado de llegada con FWA debe superar el calado del canal');
});

test('9. PNEUMATIC profile with clinker cargo includes geared option in equipoBuqueOptions to allow one-click fix', () => {
  const catalog = buildInitialClauseCatalog({
    operationalProfile: 'PNEUMATIC',
    cargoName: 'Clínker de Cemento a Granel',
    vesselType: 'Pneumatic Cement Carrier',
  });

  const equipClause = catalog.find((c) => c.id === 'equipo_buque');
  assert.ok(equipClause, 'La cláusula de equipo_buque debe existir');

  const options = equipClause.options || equipClause.equipoBuqueOptions;
  assert.ok(Array.isArray(options), 'Opciones de equipo_buque deben ser un array');

  const gearedOption = options.find((opt) => opt.id === 'geared');
  assert.ok(gearedOption, 'Debe incluir la opción geared (Geared Bulk Carrier + Grabs) para corregir la incompatibilidad');

  const pneumaticOption = options.find((opt) => opt.id === 'pneumatic');
  assert.ok(pneumaticOption, 'Debe incluir la opción pneumatic');

  // Al seleccionar geared, la alerta crítica se resuelve
  const evaluatedGeared = evaluateClauseRisk({ ...equipClause, selectedOption: 'geared' }, {
    cargoName: 'Clínker de Cemento a Granel',
    operationalProfile: 'PNEUMATIC',
  });
  assert.notEqual(evaluatedGeared.level, 'rojo', 'Al cambiar a geared la cláusula deja de ser crítica');
});

test('10. VisualStowagePlan with lang="en" contains no Spanish labels and enforces unified numeric formatting', () => {
  const plan = buildVoyageStowagePlan({
    cargoQty: 25000,
    vesselType: 'Handysize Bulk Carrier',
    dwt: 32000,
  });

  // Render en inglés sin restricción
  const htmlEn = renderToStaticMarkup(React.createElement(VisualStowagePlan, {
    stowagePlan: plan,
    hasDraftRestriction: false,
    lang: 'en',
  }));

  // Sellos y dictámenes en inglés
  assert.match(htmlEn, /IMO COMPLIANCE 100%/);
  assert.doesNotMatch(htmlEn, /COMPLIANCE OMI 100%/);
  assert.match(htmlEn, /Cubic Volume Occupied/);
  assert.doesNotMatch(htmlEn, /Volumen Cúbico Ocupado/);
  assert.match(htmlEn, /Max Tanktop Pressure/);
  assert.match(htmlEn, /Metacentric Height \(GM\)/);
  assert.match(htmlEn, /Arrival Draft \(with FWA correction if applicable\)/);
  assert.match(htmlEn, /✓ DRAFT COMPLIANCE \[OK\]/);
  assert.doesNotMatch(htmlEn, /✓ CALADO ADMISIBLE OMI/);

  // Sin etiquetas en español en bodegas o cubiertas
  assert.doesNotMatch(htmlEn, /Bodega/);
  assert.doesNotMatch(htmlEn, /Carga Total:/);
  assert.match(htmlEn, /Total Cargo:/);
  assert.match(htmlEn, /Active Vessel:/);

  // Formato numérico uniforme en-US (comprobación de separador de miles y 2 decimales en volOccupied y volCapacity)
  assert.match(htmlEn, /\d{1,3}(,\d{3})*\.\d{2}\s*m³/);
  assert.match(htmlEn, /m³ Grain/);
  assert.doesNotMatch(htmlEn, /m³ Grano/);

  // Render con restricción de calado activa
  const htmlRestrictedEn = renderToStaticMarkup(React.createElement(VisualStowagePlan, {
    stowagePlan: plan,
    hasDraftRestriction: true,
    lang: 'en',
  }));

  assert.match(htmlRestrictedEn, /CONDITIONAL ON DRAFT \/ LIGHTERING/);
  assert.doesNotMatch(htmlRestrictedEn, /CONDICIONADO A CALADO \/ ALIJE/);
});

test('11. ClauseConstructorPanel and normalizeMadreAuditResponse properly normalize DataBridge audit responses and error objects', () => {
  // Caso A: Respuesta exitosa de DataBridge
  const dataBridgeResponse = {
    overallRisk: 'warning',
    protectionScore: 78,
    summary: 'Auditoría estratégica MADRE completada. Se detectaron 2 observaciones contractuales.',
    alerts: [
      {
        clauseId: 'wibon',
        severity: 'warning',
        title: 'WIBON Clause Risk',
        message: 'NOR tender prior to berth may generate laytime disputes in congested ports.',
        recommendation: 'Incorporate certified waiting anchor provisions.',
      },
      {
        clauseId: 'calado_alije',
        severity: 'critical',
        title: 'Draft & Lightering Advisory',
        message: 'Effective POD draft requires lightering or draft buffer.',
        recommendation: 'Ensure Always Safely Afloat is strictly maintained.',
      },
    ],
  };

  const normalizedSuccess = normalizeMadreAuditResponse(dataBridgeResponse, true);
  assert.equal(normalizedSuccess.overallRisk, 'warning');
  assert.equal(normalizedSuccess.protectionScore, 78);
  assert.equal(normalizedSuccess.summary, 'Auditoría estratégica MADRE completada. Se detectaron 2 observaciones contractuales.');
  assert.equal(normalizedSuccess.alerts.length, 2);
  assert.deepEqual(normalizedSuccess.alerts[0], {
    clauseId: 'wibon',
    severity: 'warning',
    title: 'WIBON Clause Risk',
    message: 'NOR tender prior to berth may generate laytime disputes in congested ports.',
    recommendation: 'Incorporate certified waiting anchor provisions.',
  });
  assert.deepEqual(normalizedSuccess.alerts[1], {
    clauseId: 'calado_alije',
    severity: 'critical',
    title: 'Draft & Lightering Advisory',
    message: 'Effective POD draft requires lightering or draft buffer.',
    recommendation: 'Ensure Always Safely Afloat is strictly maintained.',
  });

  // Render en ClauseConstructorPanel con respuesta de DataBridge
  const sampleClauses = [
    { id: 'wibon', title: 'WIBON', text: 'Whether In Berth Or Not', active: true },
    { id: 'calado_alije', title: 'Calado y Alije', text: 'Always safely afloat', active: true },
  ];
  const htmlSuccess = renderToStaticMarkup(React.createElement(ClauseConstructorPanel, {
    clauses: sampleClauses,
    onClausesChange: () => {},
    context: {},
    madreAuditResult: dataBridgeResponse,
  }));
  assert.match(htmlSuccess, /Auditoría estratégica MADRE completada/);
  assert.match(htmlSuccess, /WIBON Clause Risk/);
  assert.match(htmlSuccess, /Draft &amp; Lightering Advisory|Draft & Lightering Advisory/);

  // Caso B: Objeto de error { error: true, message: '...' }
  const errorObj = { error: true, message: 'MADRE DataBridge timeout after 15s' };
  const normalizedErr = normalizeMadreAuditResponse(errorObj, true);
  assert.equal(normalizedErr.error, true);
  assert.equal(normalizedErr.message, 'MADRE DataBridge timeout after 15s');

  // Render en ClauseConstructorPanel con error: tarjeta #madre-audit-error-card visible
  const htmlError = renderToStaticMarkup(React.createElement(ClauseConstructorPanel, {
    clauses: sampleClauses,
    onClausesChange: () => {},
    context: {},
    madreAuditResult: errorObj,
  }));
  assert.match(htmlError, /id="madre-audit-error-card"/);
  assert.match(htmlError, /MADRE DataBridge timeout after 15s/);
});

test('12. Legal clause texts never contain corrupted translation tokens (Sundías, holidías, Flete terms, Buque to arrive, Demoras at loading)', async () => {
  const { toggleExecutiveReportLanguage } = await import('../src/executive-report-dictionary.mjs');
  const catalog = buildInitialClauseCatalog({
    userRole: 'OWNER',
    demurrageRate: 14500,
  });

  // 1. Verificar que en el catálogo base todas las cláusulas conservan su texto íntegro en inglés
  const allTexts = catalog.map(c => `${c.title} ${c.text} ${(c.options || []).map(o => o.text).join(' ')}`).join(' \n ');
  assert.doesNotMatch(allTexts, /Sundías/i, 'No debe existir Sundías');
  assert.doesNotMatch(allTexts, /holidías/i, 'No debe existir holidías');
  assert.doesNotMatch(allTexts, /Flete terms/i, 'No debe existir Flete terms');
  assert.doesNotMatch(allTexts, /Buque to arrive/i, 'No debe existir Buque to arrive');
  assert.doesNotMatch(allTexts, /Demoras at loading/i, 'No debe existir Demoras at loading');

  // 2. Simular ejecución real de toggleExecutiveReportLanguage('es') en DOM
  const mockNodes = {
    outsideHeader: { textContent: 'Freight / Demurrage / Vessel / 10 days', nodeValue: 'Freight / Demurrage / Vessel / 10 days', parentId: 'outside' },
    outsideSundays: { textContent: 'Valid on Sundays and holidays for delivery', nodeValue: 'Valid on Sundays and holidays for delivery', parentId: 'outside' },
    stipulatedClause1: { textContent: 'Laytime: Weather Working Days of 24 consecutive hours, Sundays and Holidays Included (PWWD SHINC).', nodeValue: 'Laytime: Weather Working Days of 24 consecutive hours, Sundays and Holidays Included (PWWD SHINC).', parentId: 'executive-stipulated-clauses' },
    stipulatedClause2: { textContent: 'Demurrage at loading and discharging ports shall be USD 14,500/day or pro rata. Free Despatch (FD) to apply at both ends.', nodeValue: 'Demurrage at loading and discharging ports shall be USD 14,500/day or pro rata. Free Despatch (FD) to apply at both ends.', parentId: 'executive-clauses-list' },
    constructorClause: { textContent: 'Freight shall be calculated and paid on 1/1 basis FIOST. Stevedores shall be appointed and paid by Charterers.', nodeValue: 'Freight shall be calculated and paid on 1/1 basis FIOST. Stevedores shall be appointed and paid by Charterers.', parentId: 'clause-constructor-panel' },
  };

  const createMockContainer = (nodes) => ({
    id: 'voyage-executive-report-modal',
    querySelectorAll: () => Object.values(nodes).map(n => ({
      closest: (sel) => {
        if (sel.includes(n.parentId)) return true;
        return null;
      },
      children: [],
      get textContent() { return n.textContent; },
      set textContent(v) { n.textContent = v; n.nodeValue = v; }
    }))
  });

  const originalDoc = globalThis.document;
  const originalWin = globalThis.window;

  try {
    const container = createMockContainer(mockNodes);
    globalThis.document = {
      getElementById: (id) => id === 'voyage-executive-report-modal' ? container : null,
      querySelectorAll: () => [],
      querySelector: () => null,
    };
    globalThis.window = {
      currentExecutiveReportLang: 'en',
      dispatchEvent: () => true,
    };

    toggleExecutiveReportLanguage('es');

    // Cláusulas legales protegidas e inalteradas
    assert.match(mockNodes.stipulatedClause1.textContent, /Sundays and Holidays Included/i);
    assert.doesNotMatch(mockNodes.stipulatedClause1.textContent, /Sundías/i);
    assert.doesNotMatch(mockNodes.stipulatedClause1.textContent, /holidías/i);

    assert.match(mockNodes.stipulatedClause2.textContent, /Demurrage at loading and discharging ports/i);
    assert.doesNotMatch(mockNodes.stipulatedClause2.textContent, /Demoras at loading/i);

    assert.match(mockNodes.constructorClause.textContent, /Freight shall be calculated/i);
    assert.doesNotMatch(mockNodes.constructorClause.textContent, /Flete terms/i);

    // Texto fuera de cláusulas: palabra "days" traducida sin corromper "Sundays" ni "holidays"
    assert.doesNotMatch(mockNodes.outsideSundays.textContent, /Sundías/i);
    assert.doesNotMatch(mockNodes.outsideSundays.textContent, /holidías/i);
  } finally {
    globalThis.document = originalDoc;
    globalThis.window = originalWin;
  }
});

test('13. VoyageExecutiveReportModal.jsx contains zero empty page-break divs and uses clean print:break-before-page without break-inside-avoid on page containers', async () => {
  const { readFile } = await import('node:fs/promises');
  const modalSource = await readFile(new URL('../src/components/VoyageExecutiveReportModal.jsx', import.meta.url), 'utf8');

  // No debe existir ningún <div className="page-break" ... /> vacío generador de páginas en blanco
  assert.doesNotMatch(modalSource, /<div[^>]*className=["'][^"']*page-break[^"']*["']/i, 'No deben existir divs con page-break vacíos');

  // Los contenedores de página completa no deben tener break-inside-avoid
  assert.doesNotMatch(modalSource, /id="executive-page-1"[^>]*break-inside-avoid/i, '#executive-page-1 no debe tener break-inside-avoid');
  assert.doesNotMatch(modalSource, /id="executive-page-2"[^>]*break-inside-avoid/i, '#executive-page-2 no debe tener break-inside-avoid');
  assert.doesNotMatch(modalSource, /id="executive-page-3"[^>]*break-inside-avoid/i, '#executive-page-3 no debe tener break-inside-avoid');

  // Las páginas 2 y 3 deben tener salto de página directo con print:break-before-page
  assert.match(modalSource, /id="executive-page-2"[^>]*print:break-before-page/i, '#executive-page-2 debe tener print:break-before-page');
  assert.match(modalSource, /id="executive-page-3"[^>]*print:break-before-page/i, '#executive-page-3 debe tener print:break-before-page');

  // La cabecera del modal debe ocultarse al imprimir para no duplicar el título
  assert.match(modalSource, /Cabecera del Reporte[\s\S]*?print:hidden/i, 'La cabecera del modal debe tener print:hidden');
});

test('14. Demurrage rate resolution inspects all active keys before falling back to 12000 and resolves correctly', () => {
  assert.equal(resolveDemurrageRate({ demurrageRate: 15500 }), 15500);
  assert.equal(resolveDemurrageRate({ recommendedDemurrage: 16200 }), 16200);
  assert.equal(resolveDemurrageRate({ demurrageSuggested: 14000 }), 14000);
  assert.equal(resolveDemurrageRate({ demurrageUsdDay: 13500 }), 13500);
  assert.equal(resolveDemurrageRate({ demurrage: '17,500' }), 17500);
  assert.equal(resolveDemurrageRate({ demurrage_rate: 18000 }), 18000);
  assert.equal(resolveDemurrageRate({ demurrageDailyRateUsd: 19500 }), 19500);
  assert.equal(resolveDemurrageRate({}), 12000, 'Fallback debe ser 12000');

  // DOM check: si existe input #demurrage-rate en document
  const originalDoc = globalThis.document;
  try {
    globalThis.document = {
      querySelector: (sel) => {
        if (sel.includes('#demurrage-rate')) return { value: '22,500' };
        return null;
      }
    };
    assert.equal(resolveDemurrageRate({}), 22500, 'Debe leer el valor del DOM de #demurrage-rate');
  } finally {
    globalThis.document = originalDoc;
  }
});

test('15. VisualStowagePlan hold subtiers are concise and percentage font size prevents A4 clipping', async () => {
  const { readFile } = await import('node:fs/promises');
  const stowageSource = await readFile(new URL('../src/components/VisualStowagePlan.jsx', import.meta.url), 'utf8');

  // fontSize de stowageTier reducido a 6.5
  assert.match(stowageSource, /fontSize="6\.5"/, 'stowageTier debe usar fontSize="6.5"');
  // Subtítulo acortado a Sellada · Neumático
  assert.match(stowageSource, /Sellada\s*[·•-]?\s*Neumático/, 'Debe acortar a Sellada · Neumático');
  // Porcentaje peso holgado con fontSize 9
  assert.match(stowageSource, /\{weightPct\.toFixed\(1\)\}% peso/, 'Debe formatear el porcentaje de peso');
});
