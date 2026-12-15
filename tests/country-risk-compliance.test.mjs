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

const countryRiskHandler = loadModule('./netlify/functions/country-risk.ts').default;
const dbIndex = loadModule('./db/index.ts');
const portH16Module = loadModule('./src/port-h16-entry.js');
const voyageCostEngine = loadModule('./voyage-cost-engine.js');

test.after(async () => {
  try {
    const pool = dbIndex.getPool();
    if (pool && typeof pool.end === 'function') {
      await pool.end();
    }
  } catch {}
});

test('CRITICAL RULE: netlify/functions/country-risk.ts PROHIBIDO exportar config.path (Netlify v1/v2 404 guard)', () => {
  const source = readFileSync('./netlify/functions/country-risk.ts', 'utf8');
  assert.equal(/export\s+const\s+config\b/.test(source), false, 'country-risk.ts must NOT export config');
  assert.equal(/config\.path/.test(source), false, 'country-risk.ts must NOT define config.path');
  assert.match(source, /export\s+default\s+async\s+function\s+countryRiskHandler/, 'country-risk.ts must export default async handler');
});

test('Netlify configuration: redirects exist in _redirects, public/_redirects and netlify.toml', () => {
  const redirects = readFileSync('./_redirects', 'utf8');
  const pubRedirects = readFileSync('./public/_redirects', 'utf8');
  const netlifyToml = readFileSync('./netlify.toml', 'utf8');

  assert.match(redirects, /\/api\/country-risk\s+\/\.netlify\/functions\/country-risk\s+200!/, '_redirects contains country-risk redirect');
  assert.match(pubRedirects, /\/api\/country-risk\s+\/\.netlify\/functions\/country-risk\s+200!/, 'public/_redirects contains country-risk redirect');
  assert.match(netlifyToml, /from\s*=\s*"\/api\/country-risk"/, 'netlify.toml contains country-risk redirect');
  assert.match(netlifyToml, /to\s*=\s*"\/\.netlify\/functions\/country-risk"/, 'netlify.toml points to /.netlify/functions/country-risk');
});

test('1. Endpoint GET /api/country-risk?code=CU (Cuba): nivel EMBARGO, aviso OFAC y clausula BIMCO Sanctions', async () => {
  const req = new Request('http://localhost:8889/api/country-risk?code=CU', { method: 'GET' });
  const res = await countryRiskHandler(req);
  assert.equal(res.status, 200);
  const data = await res.json();

  assert.equal(data.country_code, 'CU');
  assert.equal(data.risk_level, 'EMBARGO');
  assert.notEqual(data.ofac_regime, 'NONE');
  assert.match(data.ofac_regime, /OFAC|COMPREHENSIVE/i);
  assert.equal(data.jwc_war_risk, false);
  assert.ok(Array.isArray(data.recommended_bimco_clauses));
  assert.ok(data.recommended_bimco_clauses.some((c) => /BIMCO Sanctions Clause/i.test(c)));
  assert.match(data.maritime_restrictions, /180/);
});

test('2. Endpoint GET /api/country-risk?code=LY (Libia): nivel CRITICAL, JWC WAR RISK y clausulas CONWARTIME 2013 / VOYWAR 2013', async () => {
  const req = new Request('http://localhost:8889/api/country-risk?code=LY', { method: 'GET' });
  const res = await countryRiskHandler(req);
  assert.equal(res.status, 200);
  const data = await res.json();

  assert.equal(data.country_code, 'LY');
  assert.equal(data.risk_level, 'CRITICAL');
  assert.equal(data.jwc_war_risk, true);
  assert.notEqual(data.ofac_regime, 'NONE');
  assert.notEqual(data.eu_regime, 'NONE');
  assert.notEqual(data.un_regime, 'NONE');
  assert.ok(Array.isArray(data.recommended_bimco_clauses));
  assert.ok(data.recommended_bimco_clauses.some((c) => /CONWARTIME/i.test(c)));
  assert.ok(data.recommended_bimco_clauses.some((c) => /VOYWAR/i.test(c)));
});

test('3. Endpoint GET /api/country-risk?codes=ES,PT (Espana y Portugal): nivel LOW, sin riesgo de guerra JWC', async () => {
  const req = new Request('http://localhost:8889/api/country-risk?codes=ES,PT', { method: 'GET' });
  const res = await countryRiskHandler(req);
  assert.equal(res.status, 200);
  const data = await res.json();

  assert.ok(Array.isArray(data.countries));
  assert.equal(data.countries.length, 2);

  const es = data.countries.find((c) => c.country_code === 'ES');
  const pt = data.countries.find((c) => c.country_code === 'PT');

  assert.ok(es);
  assert.equal(es.risk_level, 'LOW');
  assert.equal(es.jwc_war_risk, false);
  assert.equal(es.ofac_regime, 'NONE');

  assert.ok(pt);
  assert.equal(pt.risk_level, 'LOW');
  assert.equal(pt.jwc_war_risk, false);
  assert.equal(pt.ofac_regime, 'NONE');
});

test('4. Endpoint GET /api/country-risk?code=DZ (Argelia): nivel MEDIUM para controles aduaneros', async () => {
  const req = new Request('http://localhost:8889/api/country-risk?code=DZ', { method: 'GET' });
  const res = await countryRiskHandler(req);
  assert.equal(res.status, 200);
  const data = await res.json();

  assert.equal(data.country_code, 'DZ');
  assert.equal(data.risk_level, 'MEDIUM');
  assert.equal(data.jwc_war_risk, false);
  assert.match(data.maritime_restrictions, /aduaner/i);
});

test('5. Deteccion visual sin ruido (port-h16-entry.js): banners compactos para riesgo alto y silencio para LOW', () => {
  const { buildCountryRiskBannerHtml } = portH16Module;

  // Ruta LOW: Espana / Portugal
  const lowRiskEs = { country_code: 'ES', risk_level: 'LOW', jwc_war_risk: false, ofac_regime: 'NONE' };
  const bannerEs = buildCountryRiskBannerHtml(lowRiskEs);
  assert.equal(bannerEs, '', 'LOW risk country must produce NO banner (clean UI without noise)');

  // Ruta EMBARGO: Cuba
  const embargoCu = {
    country_code: 'CU',
    risk_level: 'EMBARGO',
    jwc_war_risk: false,
    ofac_regime: 'OFAC_COMPREHENSIVE',
    maritime_restrictions: 'Aviso de embargo integral OFAC: regla 180 días puertos EE. UU.'
  };
  const bannerCu = buildCountryRiskBannerHtml(embargoCu);
  assert.notEqual(bannerCu, '');
  assert.match(bannerCu, /country-risk-banner--embargo/);
  assert.match(bannerCu, /EMBARGO/);
  assert.match(bannerCu, /OFAC/);
  assert.match(bannerCu, /180/);

  // Ruta CRITICAL + JWC: Libia
  const criticalLy = {
    country_code: 'LY',
    risk_level: 'CRITICAL',
    jwc_war_risk: true,
    ofac_regime: 'OFAC_LIBYA',
    eu_regime: 'EU_LIBYA',
    maritime_restrictions: 'Alerta JWC WAR RISK activa.'
  };
  const bannerLy = buildCountryRiskBannerHtml(criticalLy);
  assert.notEqual(bannerLy, '');
  assert.match(bannerLy, /country-risk-banner--critical/);
  assert.match(bannerLy, /CRITICAL/);
  assert.match(bannerLy, /JWC WAR RISK/);

  // Ruta MEDIUM: Argelia
  const mediumDz = {
    country_code: 'DZ',
    risk_level: 'MEDIUM',
    jwc_war_risk: false,
    maritime_restrictions: 'Controles aduaneros y certificación de origen.'
  };
  const bannerDz = buildCountryRiskBannerHtml(mediumDz);
  assert.notEqual(bannerDz, '');
  assert.match(bannerDz, /country-risk-banner--medium/);
  assert.match(bannerDz, /AVISO MEDIO/);
});

test('6. Integracion con Generador de Clausulas y Matriz de Riesgo (voyage-cost-engine.js)', () => {
  const engine = voyageCostEngine.default || voyageCostEngine;

  // Ruta Cuba: disparar EMBARGO y BIMCO Sanctions Clause
  const voyageCuba = {
    pol: 'Cienfuegos (CU)',
    pod: 'Rotterdam (NL)',
    polCountryRisk: {
      country_code: 'CU',
      risk_level: 'EMBARGO',
      jwc_war_risk: false,
      recommended_bimco_clauses: ['BIMCO Sanctions Clause for Voyage Charter Parties 2020']
    }
  };
  const adviceCuba = engine.buildComplianceClauseAdvice(voyageCuba);
  assert.match(adviceCuba, /Aviso de Cumplimiento/);
  assert.match(adviceCuba, /CU\)?:\s*EMBARGO/i);
  assert.match(adviceCuba, /BIMCO Sanctions Clause for Voyage Charter Parties 2020/);

  const riskSectionCuba = engine.renderComplianceRiskSection(voyageCuba);
  assert.match(riskSectionCuba, /compliance-risk-impact/);
  assert.match(riskSectionCuba, /CU\)?:\s*EMBARGO/i);

  // Ruta Libia: disparar CRITICAL, JWC WAR RISK y CONWARTIME / VOYWAR
  const voyageLibia = {
    pol: 'Tripoli (LY)',
    pod: 'Genoa (IT)',
    polCountryRisk: {
      country_code: 'LY',
      risk_level: 'CRITICAL',
      jwc_war_risk: true,
      recommended_bimco_clauses: ['CONWARTIME 2013', 'VOYWAR 2013', 'BIMCO Sanctions Clause for Voyage Charter Parties 2020']
    }
  };
  const adviceLibia = engine.buildComplianceClauseAdvice(voyageLibia);
  assert.match(adviceLibia, /Aviso de Cumplimiento/);
  assert.match(adviceLibia, /LY\)?:\s*CRITICAL/i);
  assert.match(adviceLibia, /CONWARTIME 2013/);
  assert.match(adviceLibia, /VOYWAR 2013/);

  const riskSectionLibia = engine.renderComplianceRiskSection(voyageLibia);
  assert.match(riskSectionLibia, /LY/);
  assert.match(riskSectionLibia, /CRITICAL/);
  assert.match(riskSectionLibia, /JWC WAR RISK/);

  // Ruta Espana -> Portugal: LOW, sin avisos y sin alterar flete ni costes
  const voyageEsPt = {
    pol: 'Valencia (ES)',
    pod: 'Lisboa (PT)',
    polCountryRisk: { country_code: 'ES', risk_level: 'LOW', jwc_war_risk: false, recommended_bimco_clauses: [] },
    podCountryRisk: { country_code: 'PT', risk_level: 'LOW', jwc_war_risk: false, recommended_bimco_clauses: [] }
  };
  const adviceEsPt = engine.buildComplianceClauseAdvice(voyageEsPt);
  assert.equal(adviceEsPt, '', 'Low risk route ES -> PT must NOT produce compliance advice');

  const riskSectionEsPt = engine.renderComplianceRiskSection(voyageEsPt);
  assert.equal(riskSectionEsPt, '', 'Low risk route ES -> PT must NOT produce compliance impact section');
});

test('7. Invarianza de Flete, Consumo y TCE con riesgos de cumplimiento en voyage engine', () => {
  const engine = voyageCostEngine.default || voyageCostEngine;

  const baseVoyageInput = {
    pol: 'Valencia (ES)',
    pod: 'Lisboa (PT)',
    cargo: 5000,
    cargoQty: 5000,
    distBallast: 100,
    distLaden: 400,
    speedSea: 10,
    consSea: 8,
    consPort: 1.5,
    priceSea: 600,
    pricePort: 600,
    portCosts: 15000,
    dailyOpex: 3000,
    loadRate: 1500,
    dischargeRate: 1500,
    commissionPct: 3.75,
    marginPct: 15
  };

  const financialsClean = engine.calculateVoyageFinancials(baseVoyageInput);

  // Same voyage with Cuba (EMBARGO) risk attached
  const financialsWithEmbargo = engine.calculateVoyageFinancials({
    ...baseVoyageInput,
    pol: 'La Habana (CU)',
    polCountryRisk: {
      country_code: 'CU',
      risk_level: 'EMBARGO',
      jwc_war_risk: false,
      recommended_bimco_clauses: ['BIMCO Sanctions Clause for Voyage Charter Parties 2020']
    }
  });

  // Pure financial numbers (flete base, TCE base, combustible, etc.) are strictly invariant
  assert.equal(financialsClean.bunkerCostTotal, financialsWithEmbargo.bunkerCostTotal, 'Bunker cost must be invariant');
  assert.equal(financialsClean.totalSeaDays, financialsWithEmbargo.totalSeaDays, 'Sea days must be invariant');
  assert.equal(financialsClean.totalPortDays, financialsWithEmbargo.totalPortDays, 'Port days must be invariant');
  assert.equal(financialsClean.finalFreightRate, financialsWithEmbargo.finalFreightRate, 'Freight rate must be invariant');
  assert.equal(financialsClean.tce, financialsWithEmbargo.tce, 'TCE must be invariant');
});
