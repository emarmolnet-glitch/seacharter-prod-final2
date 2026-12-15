import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync, existsSync } from 'node:fs';
import path from 'node:path';
import { createRequire } from 'node:module';

const require = createRequire(import.meta.url);
const esbuild = require('esbuild');

function loadModule(relPath) {
  const fullPath = path.resolve(relPath);
  let code = readFileSync(fullPath, 'utf8');
  code = code.replace(/import\s+["'][^"']+\.css["'];?/g, '');
  const compiled = esbuild.transformSync(code, { loader: 'ts', format: 'cjs' }).code;
  const mod = { exports: {} };
  const customRequire = (p) => {
    if (p.endsWith('.css')) return {};
    if (p.startsWith('.')) {
      let resolved = path.resolve(path.dirname(fullPath), p);
      if (resolved.endsWith('.js') && !existsSync(resolved) && existsSync(resolved.replace(/\.js$/, '.ts'))) {
        resolved = resolved.replace(/\.js$/, '.ts');
      }
      if (existsSync(resolved)) {
        return loadModule(resolved);
      }
      if (existsSync(resolved + '.js')) return loadModule(resolved + '.js');
      if (existsSync(resolved + '.ts')) return loadModule(resolved + '.ts');
      if (existsSync(resolved + '.mjs')) return loadModule(resolved + '.mjs');
    }
    return require(p);
  };

  const mockDoc = globalThis.document || {
    addEventListener: () => {},
    removeEventListener: () => {},
    getElementById: () => null,
    querySelectorAll: () => []
  };
  const mockWin = globalThis.window || {
    addEventListener: () => {},
    removeEventListener: () => {},
    dispatchEvent: () => {},
    document: mockDoc,
    localStorage: { getItem: () => null, setItem: () => {} }
  };
  globalThis.document = mockDoc;
  globalThis.window = mockWin;

  const fn = new Function('module', 'exports', 'require', 'window', 'document', 'globalThis', compiled);
  fn(mod, mod.exports, customRequire, mockWin, mockDoc, globalThis);
  return mod.exports;
}

const portH16Module = loadModule('./src/port-h16-entry.js');
const voyageCostEngine = loadModule('./voyage-cost-engine.js');
const indexHtmlSource = readFileSync('./index.html', 'utf8');
const modalSource = readFileSync('./src/components/VoyageExecutiveReportModal.jsx', 'utf8');

const {
  isFreelyConvertibleCurrency,
  hasExchangeControlOrPaymentDelays,
  buildCountryComplianceCardHtml,
  buildRouteCountryComplianceSectionHtml,
  buildRouteCountryComplianceTextSummary,
  getCountryCompliancePreference,
  setCountryCompliancePreference,
  extractCountryCode
} = portH16Module;

// Perfiles de prueba estándar
const mockCubaRisk = {
  country_code: 'CU',
  country_name_es: 'Cuba',
  country_name_en: 'Cuba',
  risk_level: 'EMBARGO',
  ofac_regime: 'OFAC Comprehensive Cuban Assets Control Regulations',
  eu_regime: 'NONE',
  un_regime: 'NONE',
  uk_ofsi_regime: 'NONE',
  jwc_war_risk: false,
  jwc_notes: null,
  maritime_restrictions: 'Aviso de embargo integral OFAC: regla de los 180 días para puertos de EE. UU.',
  banking_pi_impact: 'Bloqueo total en transacciones denominadas en USD. Clubes de P&I occidentales exigen debida diligencia extrema.',
  sensitive_cargoes: ['Níquel', 'Combustibles'],
  recommended_bimco_clauses: ['BIMCO Sanctions Clause for Voyage Charter Parties 2020'],
  summary_es: 'Embargo integral OFAC.',
  audit_status: 'VERIFIED',
  last_verified_at: '2026-06-01T00:00:00Z'
};

const mockLibyaRisk = {
  country_code: 'LY',
  country_name_es: 'Libia',
  country_name_en: 'Libya',
  risk_level: 'CRITICAL',
  ofac_regime: 'Libya Sanctions Executive Orders',
  eu_regime: 'EU Council Regulation (EU) 2016/44',
  un_regime: 'UNSCR 1970 / 1973',
  uk_ofsi_regime: 'Libya (Sanctions) (EU Exit) Regulations 2020',
  jwc_war_risk: true,
  jwc_notes: 'JWLA-030 Listed Area: Libyan territorial waters and ports',
  maritime_restrictions: 'Prohibición de cargar crudo sin autorización expresa de NOC reconocida.',
  banking_pi_impact: 'Doble filtro y demoras sistemáticas en transferencias financieras en USD/EUR.',
  sensitive_cargoes: ['Crudo', 'Productos refinados'],
  recommended_bimco_clauses: ['BIMCO CONWARTIME 2013', 'BIMCO VOYWAR 2013'],
  summary_es: 'Alto riesgo de seguridad y sanciones marítimas activas.',
  audit_status: 'VERIFIED',
  last_verified_at: '2026-06-01T00:00:00Z'
};

const mockAlgeriaRisk = {
  country_code: 'DZ',
  country_name_es: 'Argelia',
  country_name_en: 'Algeria',
  risk_level: 'LOW',
  ofac_regime: 'NONE',
  eu_regime: 'NONE',
  un_regime: 'NONE',
  uk_ofsi_regime: 'NONE',
  jwc_war_risk: false,
  jwc_notes: null,
  maritime_restrictions: 'Controles aduaneros y fitosanitarios estrictos en puerto.',
  banking_pi_impact: 'Exigencia de domiciliación bancaria previa y control de divisas del Banco Central de Argelia.',
  sensitive_cargoes: [],
  recommended_bimco_clauses: [],
  summary_es: 'Riesgo operativo y cambiario medio.',
  audit_status: 'VERIFIED',
  last_verified_at: '2026-06-01T00:00:00Z'
};

const mockGambiaRisk = {
  country_code: 'GM',
  country_name_es: 'Gambia',
  country_name_en: 'The Gambia',
  risk_level: 'LOW',
  ofac_regime: 'NONE',
  eu_regime: 'NONE',
  un_regime: 'NONE',
  uk_ofsi_regime: 'NONE',
  jwc_war_risk: false,
  jwc_notes: null,
  maritime_restrictions: 'Restricciones de calado en río Gambia y operaciones de lanchaje.',
  banking_pi_impact: 'Operaciones en divisa local no convertible (dalasi); demoras de pago por disponibilidad limitada de divisas.',
  sensitive_cargoes: [],
  recommended_bimco_clauses: [],
  summary_es: 'Riesgo de pago por divisa no convertible.',
  audit_status: 'VERIFIED',
  last_verified_at: '2026-06-01T00:00:00Z'
};

const mockSpainRisk = {
  country_code: 'ES',
  country_name_es: 'España',
  country_name_en: 'Spain',
  risk_level: 'LOW',
  ofac_regime: 'NONE',
  eu_regime: 'NONE',
  un_regime: 'NONE',
  uk_ofsi_regime: 'NONE',
  jwc_war_risk: false,
  jwc_notes: null,
  maritime_restrictions: 'Sin restricciones marítimas ni sanciones internacionales en vigor.',
  banking_pi_impact: 'Operatividad bancaria plena en EUR/USD con cobertura P&I estándar.',
  sensitive_cargoes: [],
  recommended_bimco_clauses: [],
  summary_es: 'Riesgo bajo.',
  audit_status: 'VERIFIED',
  last_verified_at: '2026-06-01T00:00:00Z'
};

const mockPortugalRisk = {
  country_code: 'PT',
  country_name_es: 'Portugal',
  country_name_en: 'Portugal',
  risk_level: 'LOW',
  ofac_regime: 'NONE',
  eu_regime: 'NONE',
  un_regime: 'NONE',
  uk_ofsi_regime: 'NONE',
  jwc_war_risk: false,
  jwc_notes: null,
  maritime_restrictions: 'Sin restricciones marítimas ni sanciones internacionales en vigor.',
  banking_pi_impact: 'Operatividad bancaria plena en EUR/USD con cobertura P&I estándar.',
  sensitive_cargoes: [],
  recommended_bimco_clauses: [],
  summary_es: 'Riesgo bajo.',
  audit_status: 'VERIFIED',
  last_verified_at: '2026-06-01T00:00:00Z'
};

test('1. Oferta con POD Cuba (CU) o Libia (LY) con checkbox activado: incluye ficha de embargo/JWC, matriz OFAC/UE/ONU/UK y cláusulas BIMCO sin alterar flete ni TCE', () => {
  // A. Renderizado HTML Cuba (CU)
  const cuCard = buildCountryComplianceCardHtml(mockCubaRisk, 'POD', { lang: 'es' });
  assert.ok(cuCard.includes('EMBARGO'), 'Debe incluir badge de EMBARGO para Cuba');
  assert.ok(cuCard.includes('OFAC (EE. UU.)'), 'Debe incluir encabezado OFAC');
  assert.ok(cuCard.includes('Unión Europea'), 'Debe incluir encabezado UE');
  assert.ok(cuCard.includes('ONU'), 'Debe incluir encabezado ONU');
  assert.ok(cuCard.includes('UK OFSI'), 'Debe incluir encabezado UK OFSI');
  assert.ok(cuCard.includes('180'), 'Debe citar regla de 180 días');
  assert.ok(cuCard.includes('BIMCO Sanctions Clause'), 'Debe incluir cláusula BIMCO Sanctions');
  assert.ok(cuCard.includes('break-inside: avoid'), 'Debe incluir break-inside: avoid');

  // B. Renderizado HTML Libia (LY)
  const lyCard = buildCountryComplianceCardHtml(mockLibyaRisk, 'POD', { lang: 'es' });
  assert.ok(lyCard.includes('CRÍTICO') || lyCard.includes('CRITICAL'), 'Debe incluir badge de riesgo CRÍTICO');
  assert.ok(lyCard.includes('JWC WAR RISK'), 'Debe incluir badge JWC WAR RISK');
  assert.ok(lyCard.includes('CONWARTIME') || lyCard.includes('VOYWAR'), 'Debe incluir cláusulas BIMCO de guerra');

  // C. Sección completa POL ES -> POD CU
  const sectionHtml = buildRouteCountryComplianceSectionHtml(mockSpainRisk, mockCubaRisk, { lang: 'es', enabled: true });
  assert.ok(sectionHtml.includes('CUMPLIMIENTO REGULATORIO, SANCIONES Y CONDICIONES DE PAGO'), 'Debe tener título de sección');
  assert.ok(sectionHtml.includes('Cuba (CU)'), 'Debe incluir ficha de Cuba');
  assert.ok(sectionHtml.includes('España (ES)'), 'Debe incluir ficha de España');

  // D. Invarianza estricta en motor de costes
  const engine = voyageCostEngine.default || voyageCostEngine;
  const baseInput = {
    pol: 'Castellón (ES)',
    pod: 'La Habana (CU)',
    cargo: 10000,
    cargoQty: 10000,
    distBallast: 100,
    distLaden: 4200,
    speedSea: 11,
    consSea: 12,
    consPort: 1.8,
    priceSea: 620,
    pricePort: 650,
    portCosts: 35000,
    dailyOpex: 4000,
    loadRate: 2000,
    dischargeRate: 1500,
    commissionPct: 3.75,
    marginPct: 15
  };

  const financialsClean = engine.calculateVoyageFinancials(baseInput);
  const financialsWithCompliance = engine.calculateVoyageFinancials({
    ...baseInput,
    polCountryRisk: mockSpainRisk,
    podCountryRisk: mockCubaRisk
  });

  assert.equal(financialsClean.finalFreightRate, financialsWithCompliance.finalFreightRate, 'Freight rate must be invariant');
  assert.equal(financialsClean.tce, financialsWithCompliance.tce, 'TCE must be invariant');
  assert.equal(financialsClean.bunkerCostTotal, financialsWithCompliance.bunkerCostTotal, 'Bunker cost must be invariant');
  assert.equal(financialsClean.totalVoyageExpenses, financialsWithCompliance.totalVoyageExpenses, 'Voyage expenses must be invariant');
});

test('2. Oferta con POD Argelia (DZ) o Gambia (GM): incluye bloque de riesgo de pago / control bancario o divisa local no convertible y recomendación de pago en USD/EUR', () => {
  // A. Detección de divisa no convertible
  assert.equal(isFreelyConvertibleCurrency('DZ'), false, 'Argelia (DZ) debe ser detectada como divisa no convertible');
  assert.equal(isFreelyConvertibleCurrency('GM'), false, 'Gambia (GM) debe ser detectada como divisa no convertible');
  assert.equal(isFreelyConvertibleCurrency('AR'), false, 'Argentina (AR) debe ser detectada como divisa no convertible');
  assert.equal(isFreelyConvertibleCurrency('ES'), true, 'España (ES) es divisa convertible (EUR)');
  assert.equal(isFreelyConvertibleCurrency('US'), true, 'Estados Unidos (US) es divisa convertible (USD)');

  // B. Detección de control cambiario o demoras bancarias
  assert.equal(hasExchangeControlOrPaymentDelays(mockAlgeriaRisk), true, 'Argelia debe detectar control de banco central');
  assert.equal(hasExchangeControlOrPaymentDelays(mockGambiaRisk), true, 'Gambia debe detectar demoras de pago por divisa no convertible');

  // C. Ficha ejecutiva para Argelia (DZ)
  const dzCard = buildCountryComplianceCardHtml(mockAlgeriaRisk, 'POD', { lang: 'es' });
  assert.ok(
    dzCard.includes('DIVISA NO CONVERTIBLE') || dzCard.includes('MEDIO'),
    'Debe mostrar badge de divisa no convertible o aviso medio para DZ'
  );
  assert.ok(
    dzCard.includes('Liquidación contractual recomendada en divisa libremente convertible (USD o EUR)'),
    'Debe incluir recomendación expresa de cobro en USD o EUR en cuenta internacional'
  );
  assert.match(
    dzCard,
    /BIMCO Freight Payment (&|&amp;) Currency Clause/,
    'Debe añadir automáticamente cláusula de divisa/pago BIMCO'
  );

  // D. Ficha ejecutiva para Gambia (GM)
  const gmCard = buildCountryComplianceCardHtml(mockGambiaRisk, 'POD', { lang: 'es' });
  assert.ok(
    gmCard.includes('DIVISA NO CONVERTIBLE'),
    'Debe mostrar badge de divisa no convertible para Gambia'
  );
  assert.ok(
    gmCard.includes('Liquidación contractual recomendada en divisa libremente convertible (USD o EUR)'),
    'Debe incluir recomendación expresa de cobro en USD o EUR para Gambia'
  );
});

test('3. Oferta España (ES) → Portugal (PT): muestra el resumen compacto verde de 1-2 líneas sin ruido visual', () => {
  // A. Tarjetas compactas individuales
  const esCard = buildCountryComplianceCardHtml(mockSpainRisk, 'POL', { lang: 'es' });
  const ptCard = buildCountryComplianceCardHtml(mockPortugalRisk, 'POD', { lang: 'es' });

  assert.ok(esCard.includes('country-compliance-compact'), 'España debe producir tarjeta compacta verde');
  assert.ok(esCard.includes('Sin restricciones activas · Sin zona JWC War Risk · Operativa y divisa estándar'), 'Debe contener texto compacto estandarizado');
  assert.ok(!esCard.includes('background: #fef2f2'), 'No debe contener fondos rojos ni alertas de embargo');
  assert.ok(!esCard.includes('OFAC (EE. UU.)'), 'No debe mostrar matriz pesada en ruta LOW convertible');

  assert.ok(ptCard.includes('country-compliance-compact'), 'Portugal debe producir tarjeta compacta verde');
  assert.ok(ptCard.includes('Sin restricciones activas · Sin zona JWC War Risk · Operativa y divisa estándar'), 'Debe contener texto compacto estandarizado');

  // B. Sección combinada para ES -> PT
  const sectionHtml = buildRouteCountryComplianceSectionHtml(mockSpainRisk, mockPortugalRisk, { lang: 'es', enabled: true });
  assert.ok(sectionHtml.includes('España (ES)'), 'Debe incluir España');
  assert.ok(sectionHtml.includes('Portugal (PT)'), 'Debe incluir Portugal');
  assert.ok(sectionHtml.includes('country-compliance-compact'), 'Debe componer tarjetas compactas');
  assert.ok(!sectionHtml.includes('country-compliance-card'), 'No debe incluir tarjetas pesadas para ruta LOW');

  // C. Resumen copiable de texto para email
  const textSummary = buildRouteCountryComplianceTextSummary(mockSpainRisk, mockPortugalRisk, { lang: 'es', enabled: true });
  assert.ok(textSummary.includes('Sin restricciones activas · Sin zona JWC War Risk · Operativa y divisa estándar'), 'Resumen de texto debe ser limpio y compacto');
});

test('4. Checkbox desactivado: omite completamente el anexo de la oferta', () => {
  // A. buildRouteCountryComplianceSectionHtml con enabled: false devuelve string vacío
  const disabledHtml = buildRouteCountryComplianceSectionHtml(mockSpainRisk, mockCubaRisk, { lang: 'es', enabled: false });
  assert.equal(disabledHtml, '', 'Cuando está desactivado, el HTML de la sección debe ser estrictamente vacío');

  // B. buildRouteCountryComplianceTextSummary con enabled: false devuelve string vacío
  const disabledText = buildRouteCountryComplianceTextSummary(mockSpainRisk, mockCubaRisk, { lang: 'es', enabled: false });
  assert.equal(disabledText, '', 'Cuando está desactivado, el resumen de texto debe ser estrictamente vacío');
});

test('5. Integración en index.html: presencia del checkbox toggle-exec-country-compliance y contenedor de impresión', () => {
  assert.match(
    indexHtmlSource,
    /id=["']toggle-exec-country-compliance["']/,
    'index.html debe definir el checkbox id="toggle-exec-country-compliance"'
  );
  assert.match(
    indexHtmlSource,
    /Incluir Ficha País \(Sanciones, JWC y Riesgo de Pago POL\/POD\)/,
    'index.html debe incluir la etiqueta oficial "Incluir Ficha País (Sanciones, JWC y Riesgo de Pago POL/POD)"'
  );
  assert.match(
    indexHtmlSource,
    /id=["']print-country-compliance-section["']/,
    'index.html debe contener el contenedor de impresión id="print-country-compliance-section"'
  );
  assert.match(
    indexHtmlSource,
    /handleExecCountryComplianceToggle/,
    'index.html debe definir el handler handleExecCountryComplianceToggle'
  );
});

test('6. Integración en VoyageExecutiveReportModal.jsx: estado includeCompliance, modal checkbox y sección de cumplimiento', () => {
  assert.match(
    modalSource,
    /const\s*\[\s*includeCompliance\s*,\s*setIncludeCompliance\s*\]\s*=/,
    'VoyageExecutiveReportModal debe definir estado includeCompliance'
  );
  assert.match(
    modalSource,
    /id=["']toggle-exec-country-compliance-modal["']/,
    'VoyageExecutiveReportModal debe incluir el toggle id="toggle-exec-country-compliance-modal"'
  );
  assert.match(
    modalSource,
    /id=["']executive-country-compliance-section["']/,
    'VoyageExecutiveReportModal debe renderizar la sección id="executive-country-compliance-section"'
  );
  assert.match(
    modalSource,
    /id=["']btn-copy-executive-offer["']/,
    'VoyageExecutiveReportModal debe incluir el botón id="btn-copy-executive-offer"'
  );
});

test('7. Blindaje Zero-Fake: fetchCountryRisk devuelve null en fallo de red sin guardar falso LOW en cache', async () => {
  const origFetch = globalThis.fetch;
  try {
    globalThis.fetch = async () => ({ ok: false, status: 500, json: async () => ({ error: 'Server error' }) });
    const result = await portH16Module.fetchCountryRisk('XX');
    assert.equal(result, null, 'En error de red o HTTP != 200 debe devolver null');
    assert.equal(portH16Module.countryRiskCache.has('XX'), false, 'No debe cachear el fallo como perfil sintético');
  } finally {
    globalThis.fetch = origFetch;
  }
});

test('8. Cabotaje (ES -> ES o DZ -> DZ) no duplica el texto de maritime_restrictions ni banking_pi_impact', () => {
  const cabotageHtml = buildRouteCountryComplianceSectionHtml(mockAlgeriaRisk, mockAlgeriaRisk, { lang: 'es', enabled: true });
  const matchesMaritime = cabotageHtml.match(/Controles aduaneros y fitosanitarios estrictos en puerto/g);
  assert.equal(matchesMaritime ? matchesMaritime.length : 0, 1, 'No debe duplicar las restricciones marítimas en cabotaje');

  const matchesBanking = cabotageHtml.match(/Exigencia de domiciliación bancaria previa/g);
  assert.equal(matchesBanking ? matchesBanking.length : 0, 1, 'No debe duplicar el impacto bancario en cabotaje');

  // Text summary cabotage check
  const cabotageText = buildRouteCountryComplianceTextSummary(mockAlgeriaRisk, mockAlgeriaRisk, { lang: 'es', enabled: true });
  const matchesTextMaritime = cabotageText.match(/Controles aduaneros y fitosanitarios estrictos en puerto/g);
  assert.equal(matchesTextMaritime ? matchesTextMaritime.length : 0, 1, 'No debe duplicar las restricciones en el resumen de texto');
});

test('9. Modo inglés (lang: "en") en DZ / CU no deja cadenas en español', () => {
  const dzEn = buildCountryComplianceCardHtml(mockAlgeriaRisk, 'POD', { lang: 'en' });
  assert.equal(dzEn.includes('Sin restricciones activas'), false, 'No debe contener "Sin restricciones activas" en inglés');
  assert.ok(dzEn.includes('No active restrictions'), 'Debe contener "No active restrictions" en inglés');
  assert.equal(dzEn.includes('Liquidación contractual recomendada'), false, 'No debe contener "Liquidación contractual recomendada" en inglés');
  assert.ok(dzEn.includes('Contractual settlement recommended'), 'Debe contener "Contractual settlement recommended" en inglés');
  assert.ok(dzEn.includes('Regulatory check:'), 'Debe contener "Regulatory check:" en pie de tarjeta');

  const cuEn = buildCountryComplianceCardHtml(mockCubaRisk, 'POD', { lang: 'en' });
  assert.equal(cuEn.includes('Sin restricciones activas'), false, 'Cuba en inglés no debe contener "Sin restricciones activas"');
  assert.ok(cuEn.includes('No active restrictions'), 'Cuba en inglés debe contener "No active restrictions" para UE/ONU/UK');
});
