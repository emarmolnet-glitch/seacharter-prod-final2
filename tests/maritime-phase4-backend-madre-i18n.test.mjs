import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import path from 'node:path';
import esbuild from 'esbuild';

import {
  resolveRequestLang,
  tBackend,
  normalizeLanguageCode,
  BACKEND_MESSAGES_EN,
  BACKEND_DYNAMIC_PATTERNS
} from '../netlify/functions/_shared/backend-i18n.js';

const require = createRequire(import.meta.url);

const cerebroSource = readFileSync(new URL('../netlify/functions/cerebro-ia.js', import.meta.url), 'utf8');
const { code: cerebroCjs } = esbuild.transformSync(cerebroSource, { format: 'cjs' });
const cerebroMod = { exports: {} };
const cerebroFn = new Function('module', 'exports', 'require', cerebroCjs);
cerebroFn(cerebroMod, cerebroMod.exports, () => ({}));
const { buildDssStrategicAuditResponse } = cerebroMod.exports;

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
  const fn = new Function('module', 'exports', 'require', compiled);
  fn(mod, mod.exports, customRequire);
  return mod.exports;
}

const chartererHandler = loadTs('./netlify/functions/charterer-portal.ts').default;
const ownerInquiriesHandler = loadTs('./netlify/functions/owner-inquiries.ts').default;
const kycOnboardingHandler = loadTs('./netlify/functions/charterer-kyc-onboarding.ts').default;

const madreChatSource = readFileSync(new URL('../netlify/functions/madre-chat.ts', import.meta.url), 'utf8');
const { code: madreChatCode } = esbuild.transformSync(madreChatSource, { loader: 'ts', format: 'esm' });
const { buildStrategicPayload, buildLocalVerdict } = await import(`data:text/javascript;base64,${Buffer.from(madreChatCode).toString('base64')}`);

const drawerSource = readFileSync(new URL('../src/components/GlobalMadreDrawer.jsx', import.meta.url), 'utf8');
const chatAssistantSource = readFileSync(new URL('../netlify/functions/chat-assistant.js', import.meta.url), 'utf8');

// ---------------------------------------------------------------------------
// 1. Language Resolution and Translation Helper (backend-i18n)
// ---------------------------------------------------------------------------
test('1. resolveRequestLang respects strict precedence and safe fallback to es', () => {
  // 1a. Priority 1: body.lang
  assert.equal(resolveRequestLang(null, { lang: 'en' }), 'en');
  assert.equal(resolveRequestLang(null, { lang: 'en-US' }), 'en');
  assert.equal(resolveRequestLang(new Request('http://localhost/api?lang=en', { headers: { 'x-lang': 'en' } }), { lang: 'es' }), 'es');

  // 1b. Priority 2: body.uiLanguage
  assert.equal(resolveRequestLang(null, { uiLanguage: 'en' }), 'en');
  assert.equal(resolveRequestLang(null, { uiLanguage: 'EN' }), 'en');
  assert.equal(resolveRequestLang(new Request('http://localhost/api?lang=en'), { uiLanguage: 'es' }), 'es');

  // 1c. Priority 3: url.searchParams.get('lang')
  assert.equal(resolveRequestLang(new Request('http://localhost/api?lang=en'), {}), 'en');
  assert.equal(resolveRequestLang(new Request('http://localhost/api?lang=en', { headers: { 'x-lang': 'es' } }), {}), 'en');

  // 1d. Priority 4: header x-lang
  assert.equal(resolveRequestLang(new Request('http://localhost/api', { headers: { 'x-lang': 'en' } }), {}), 'en');
  assert.equal(resolveRequestLang(new Request('http://localhost/api', { headers: { 'x-lang': 'en', 'accept-language': 'es' } }), {}), 'en');

  // 1e. Priority 5: header accept-language
  assert.equal(resolveRequestLang(new Request('http://localhost/api', { headers: { 'accept-language': 'en-GB,en;q=0.9' } }), {}), 'en');

  // 1f. Safe fallback to 'es' for empty, invalid or non-en
  assert.equal(resolveRequestLang(null, null), 'es');
  assert.equal(resolveRequestLang(null, {}), 'es');
  assert.equal(resolveRequestLang(null, { lang: 'fr' }), 'es');
  assert.equal(resolveRequestLang(null, { lang: 'de' }), 'es');
  assert.equal(resolveRequestLang(new Request('http://localhost/api'), {}), 'es');
});

test('2. tBackend translates required messages to EN and preserves ES without mutating business state', () => {
  // Preservation in Spanish ('es')
  const esMsg1 = 'El tipo o nombre de mercancía es obligatorio.';
  const esMsg2 = 'Acceso denegado: Un usuario fletador/cargador solo puede acceder a su propia organización (HTTP 403 Forbidden).';
  const esMsg3 = 'Base de plancha en POL no válida: "FOO". Valores admitidos: SHINC, SHEX';

  assert.equal(tBackend(esMsg1, 'es'), esMsg1);
  assert.equal(tBackend(esMsg2, 'es'), esMsg2);
  assert.equal(tBackend(esMsg3, 'es'), esMsg3);

  // Translation in English ('en')
  assert.equal(tBackend(esMsg1, 'en'), 'Commodity type or name is required.');
  assert.equal(tBackend(esMsg2, 'en'), 'Access denied: A charterer user can only access their own organization (HTTP 403 Forbidden).');
  assert.equal(
    tBackend(esMsg3, 'en'),
    'Invalid laytime basis at POL: "FOO". Allowed values: SHINC, SHEX'
  );

  // Dynamic template messages
  const dynDecision = 'Decisión no válida: "INVALID". Se requiere "QUOTED" o "REJECTED".';
  assert.equal(tBackend(dynDecision, 'en'), 'Invalid decision: "INVALID". Required "QUOTED" or "REJECTED".');

  const dynDocType = 'Tipo de documento no válido: "UNKNOWN". Tipos admitidos: TAX_ID_CERT, LEGAL_REP_ID';
  assert.equal(tBackend(dynDocType, 'en'), 'Invalid document type: "UNKNOWN". Allowed types: TAX_ID_CERT, LEGAL_REP_ID');

  const dynFileSize = 'El archivo TAX_ID_CERT supera el límite de 1.5 MB (2.40 MB).';
  assert.equal(tBackend(dynFileSize, 'en'), 'File TAX_ID_CERT exceeds 1.5 MB limit (2.40 MB).');

  const dynServerError = 'Error interno de servidor: Timeout de base de datos';
  assert.equal(tBackend(dynServerError, 'en'), 'Internal server error: Timeout de base de datos');
});

// ---------------------------------------------------------------------------
// 2. Portal & KYC Backend Handlers (charterer-portal, owner-inquiries, kyc)
// ---------------------------------------------------------------------------
test('3. Backend endpoints return English validation errors when lang === en while maintaining HTTP status', async () => {
  // 3a. charterer-portal: invalid body / missing fields with Accept-Language: en
  const chartReqEn = new Request('http://localhost/api/v1/charterer/inquiries', {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      'Accept-Language': 'en',
    },
    body: JSON.stringify({
      cargo_product: '',
      cargo_qty_mt: 5000,
    }),
  });

  const chartResEn = await chartererHandler(chartReqEn, {});
  assert.equal(chartResEn.status, 400);
  const chartJsonEn = await chartResEn.json();
  assert.equal(chartJsonEn.success, false);
  assert.equal(chartJsonEn.error, 'Commodity type or name is required.');

  // With lang in Spanish (default)
  const chartReqEs = new Request('http://localhost/api/v1/charterer/inquiries', {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
    },
    body: JSON.stringify({
      cargo_product: '',
      cargo_qty_mt: 5000,
    }),
  });

  const chartResEs = await chartererHandler(chartReqEs, {});
  assert.equal(chartResEs.status, 400);
  const chartJsonEs = await chartResEs.json();
  assert.equal(chartJsonEs.success, false);
  assert.equal(chartJsonEs.error, 'El tipo o nombre de mercancía es obligatorio.');

  // 3b. charterer-kyc-onboarding: payload too large or invalid json
  const kycReqEn = new Request('http://localhost/api/v1/charterer/kyc-onboarding', {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      'x-lang': 'en',
    },
    body: 'invalid-json{{{',
  });

  const kycResEn = await kycOnboardingHandler(kycReqEn, {});
  assert.equal(kycResEn.status, 400);
  const kycJsonEn = await kycResEn.json();
  assert.equal(kycJsonEn.success, false);
  assert.equal(kycJsonEn.error, 'Invalid JSON request body (HTTP 400)');

  // kyc with Spanish
  const kycReqEs = new Request('http://localhost/api/v1/charterer/kyc-onboarding', {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
    },
    body: 'invalid-json{{{',
  });

  const kycResEs = await kycOnboardingHandler(kycReqEs, {});
  assert.equal(kycResEs.status, 400);
  const kycJsonEs = await kycResEs.json();
  assert.equal(kycJsonEs.success, false);
  assert.equal(kycJsonEs.error, 'Cuerpo de solicitud JSON no válido (HTTP 400)');

  // 3c. owner-inquiries decision: missing inquiry ID with x-lang: en
  const ownerReqEn = new Request('http://localhost/api/v1/owner/inquiries', {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      'x-lang': 'en',
    },
    body: JSON.stringify({}),
  });

  const ownerResEn = await ownerInquiriesHandler(ownerReqEn, {});
  assert.equal(ownerResEn.status, 400);
  const ownerJsonEn = await ownerResEn.json();
  assert.equal(ownerJsonEn.success, false);
  assert.equal(ownerJsonEn.error, 'Must specify the inquiry ID.');

  // owner-inquiries decision with Spanish
  const ownerReqEs = new Request('http://localhost/api/v1/owner/inquiries', {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
    },
    body: JSON.stringify({}),
  });

  const ownerResEs = await ownerInquiriesHandler(ownerReqEs, {});
  assert.equal(ownerResEs.status, 400);
  const ownerJsonEs = await ownerResEs.json();
  assert.equal(ownerJsonEs.success, false);
  assert.equal(ownerJsonEs.error, 'Debe especificar el ID de la consulta.');
});

// ---------------------------------------------------------------------------
// 3. Cerebro.ia Strategic Audit (buildDssStrategicAuditResponse)
// ---------------------------------------------------------------------------
test('4. buildDssStrategicAuditResponse generates English verdicts and strategic reports when lang === en', () => {
  // Case A: High margin favorable operation
  const favorableCtxEn = {
    pol: 'Rotterdam',
    pod: 'Houston',
    cargoQty: 30000,
    commodity: 'Steel Coils',
    fleteUnitario: 45.0,
    breakEvenUnitario: 30.0,
    loadRate: 6000,
    dischargeRate: 3000,
    allInRateGross: 42.0,
    lang: 'en'
  };

  const favorableResEn = buildDssStrategicAuditResponse(favorableCtxEn);
  assert.equal(favorableResEn.success, true);
  assert.equal(favorableResEn.accion_ui, 'renderizar_auditoria_dss');
  assert.equal(favorableResEn.veredicto_general, '🟢 Favorable with Protective Clauses');
  assert.match(favorableResEn.reporte_estrategico, /MADRE Strategic Executive Audit for voyage Rotterdam ➔ Houston/);
  assert.match(favorableResEn.reporte_estrategico, /ALL-IN GROSS Freight/);
  assert.ok(favorableResEn.variables_perjudiciales.every((v) => typeof v === 'string' && !v.includes('Ritmo de descarga')));
  assert.ok(favorableResEn.recomendaciones.every((r) => r.pro && r.contra && !r.pro.includes('Acorta la estancia')));

  // Case B: Moderate risk
  const moderateCtxEn = {
    pol: 'Antwerp',
    pod: 'Algiers',
    cargoQty: 15000,
    fleteUnitario: 32.0,
    breakEvenUnitario: 28.0,
    loadRate: 4000,
    dischargeRate: 2000,
    uiLanguage: 'en'
  };

  const moderateResEn = buildDssStrategicAuditResponse(moderateCtxEn);
  assert.equal(moderateResEn.veredicto_general, '🟡 Moderate Risk - Adjustments Required');

  // Case C: Unfavorable (flete below break-even)
  const unfavorableCtxEn = {
    pol: 'Bilbao',
    pod: 'New Orleans',
    cargoQty: 25000,
    fleteUnitario: 20.0,
    breakEvenUnitario: 25.0,
    lang: 'en'
  };

  const unfavorableResEn = buildDssStrategicAuditResponse(unfavorableCtxEn);
  assert.equal(unfavorableResEn.veredicto_general, '🔴 Unfavorable - Freight Below Break-Even / Operational Risk');

  // Case D: Strict preservation of Spanish when lang is es or omitted
  const spanishCtx = {
    pol: 'Rotterdam',
    pod: 'Houston',
    cargoQty: 30000,
    fleteUnitario: 45.0,
    breakEvenUnitario: 30.0,
    loadRate: 6000,
    dischargeRate: 3000,
    allInRateGross: 42.0,
    lang: 'es'
  };

  const spanishRes = buildDssStrategicAuditResponse(spanishCtx);
  assert.equal(spanishRes.veredicto_general, '🟢 Favorable con Cláusulas Protectoras');
  assert.match(spanishRes.reporte_estrategico, /Auditoría Estratégica Ejecutiva MADRE para la operación/);
  assert.match(spanishRes.variables_perjudiciales[0], /Ritmo de descarga/);
  assert.match(spanishRes.recomendaciones[0].pro, /Acorta la estancia portuaria/);

  // Case E: Numerical calculations and modifications are identical
  assert.equal(favorableResEn.modificaciones_recap.flete, spanishRes.modificaciones_recap.flete);
  assert.equal(favorableResEn.modificaciones_recap.allInRateGross, spanishRes.modificaciones_recap.allInRateGross);
  assert.equal(favorableResEn.modificaciones_recap.dischargeRate, spanishRes.modificaciones_recap.dischargeRate);
  assert.equal(favorableResEn.modificaciones_recap.clausulas, spanishRes.modificaciones_recap.clausulas);
});

// ---------------------------------------------------------------------------
// 4. MADRE (madre-chat, chat-assistant, GlobalMadreDrawer)
// ---------------------------------------------------------------------------
test('5. madre-chat respects uiLanguage and lang in systemInstruction and local fallback verdicts', () => {
  // 5a. buildStrategicPayload with English
  const payloadEn = buildStrategicPayload({
    uiLanguage: 'en',
    scanMode: 'audit_critical',
    mensajeUsuario: 'Review voyage recap',
    contexto_ui: { allInRateGross: 55.0 }
  });

  assert.match(payloadEn.systemInstruction, /100% ENGLISH-SPEAKING MARITIME BROKER/);
  assert.match(payloadEn.systemInstruction, /LANGUAGE DIRECTIVE FOR CRITICAL AUDIT/);

  // 5b. buildStrategicPayload with Spanish
  const payloadEs = buildStrategicPayload({
    uiLanguage: 'es',
    mensajeUsuario: 'Revisar recap',
    contexto_ui: { allInRateGross: 55.0 }
  });

  assert.match(payloadEs.systemInstruction, /100% HISPANOHABLANTE/);
  assert.match(payloadEs.systemInstruction, /DIRECTIVA SUPREMA/);

  // 5c. buildLocalVerdict with English
  const verdictEn = buildLocalVerdict({
    uiLanguage: 'en',
    contexto_ui: {
      cargoQty: 25000,
      breakEvenUnitario: 30.0,
      fleteUnitario: 36.0,
    }
  }, 'upstream_timeout');

  assert.equal(verdictEn.success, true);
  assert.equal(verdictEn.fallback, true);
  assert.match(verdictEn.reply, /MADRE · Provisional local verdict/);
  assert.match(verdictEn.reply, /Freight margin: 16\.7%/);
  assert.match(verdictEn.voiceSummary, /Local verdict: 16\.7% freight margin/);

  // 5d. buildLocalVerdict with Spanish
  const verdictEs = buildLocalVerdict({
    uiLanguage: 'es',
    contexto_ui: {
      cargoQty: 25000,
      breakEvenUnitario: 30.0,
      fleteUnitario: 36.0,
    }
  }, 'upstream_timeout');

  assert.equal(verdictEs.success, true);
  assert.match(verdictEs.reply, /MADRE · Veredicto local provisional/);
  assert.match(verdictEs.reply, /Margen sobre flete: 16\.7%/);
  assert.match(verdictEs.voiceSummary, /Veredicto local: margen del 16\.7% sobre flete/);
});

test('6. GlobalMadreDrawer and chat-assistant propagate and respect uiLanguage and avoid CORS x-lang in DataBridge fetch', () => {
  // 6a. GlobalMadreDrawer passes uiLanguage and lang in body, avoiding x-lang header to prevent CORS preflight rejection
  assert.match(drawerSource, /uiLanguage:\s*currentLang/);
  assert.match(drawerSource, /lang:\s*currentLang/);
  assert.ok(!drawerSource.includes("'x-lang'"), 'GlobalMadreDrawer must NOT send x-lang header to avoid CORS preflight rejection');
  assert.ok(!drawerSource.includes("'Accept-Language'"), 'GlobalMadreDrawer must NOT send Accept-Language header to avoid CORS preflight rejection');
  assert.match(drawerSource, /window\.addEventListener\('language:change'/);
  assert.match(drawerSource, /Network connection error with Central Brain/);

  // 6b. chat-assistant passes uiLanguage into buildSystemInstruction and local decisions
  assert.match(chatAssistantSource, /buildDssStrategicAuditResponse/);
  assert.match(chatAssistantSource, /buildSystemInstruction/);
  assert.match(chatAssistantSource, /uiLanguage/);

  // 6c. madre-voice payload in GlobalMadreDrawer passes British female voice en-GB-Neural2-C and languageCode: en-GB when English
  assert.match(drawerSource, /languageCode:\s*['"]en-GB['"]/);
  assert.match(drawerSource, /voiceName:\s*['"]en-GB-Neural2-C['"]/);
  assert.match(drawerSource, /text:\s*textToSpeak/);
});
