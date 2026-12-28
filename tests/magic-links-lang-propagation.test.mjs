import test from 'node:test';
import assert from 'node:assert/strict';
import crypto from 'node:crypto';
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

const sendCircularEmailModule = loadTs('./netlify/functions/send-circular-email.ts');
const sendCircularHandler = sendCircularEmailModule.default;

const sendClientOfferModule = loadTs('./netlify/functions/send-client-offer.ts');
const sendClientOfferHandler = sendClientOfferModule.default;

const sendCpVerificationModule = loadTs('./netlify/functions/send-cp-verification.ts');
const sendCpVerificationHandler = sendCpVerificationModule.default;

const sendFinalRecapModule = loadTs('./netlify/functions/send-final-recap.ts');
const sendFinalRecapHandler = sendFinalRecapModule.default;

const sendOwnerRecapModule = loadTs('./netlify/functions/send-owner-recap.ts');
const sendOwnerRecapHandler = sendOwnerRecapModule.default;

const sendPdaInviteModule = loadTs('./netlify/functions/send-pda-invite.ts');
const sendPdaInviteHandler = sendPdaInviteModule.default;

async function setupTestDb() {
  const pglite = new PGlite();

  await pglite.exec(`
    CREATE TABLE IF NOT EXISTS users (
      id text PRIMARY KEY,
      organization_id text,
      email text,
      full_name text,
      role text,
      is_active boolean
    );

    CREATE TABLE IF NOT EXISTS guest_invites (
      id serial PRIMARY KEY,
      token_hash text NOT NULL,
      invite_type text NOT NULL,
      expediente_id text,
      company_id integer,
      company_name text,
      invited_role text,
      invited_email text NOT NULL,
      protect_agency_nomination boolean NOT NULL DEFAULT false,
      max_uses integer NOT NULL DEFAULT 1,
      use_count integer NOT NULL DEFAULT 0,
      status text NOT NULL DEFAULT 'SENT',
      expires_at timestamptz NOT NULL,
      opened_at timestamptz,
      submitted_at timestamptz,
      created_by text,
      created_at timestamptz NOT NULL DEFAULT NOW()
    );

    CREATE TABLE IF NOT EXISTS open_cargoes (
      id serial PRIMARY KEY,
      pol_name text,
      pod_name text,
      tonnage numeric,
      status text,
      created_at timestamptz DEFAULT NOW(),
      cargo_source text,
      company_name text,
      charterer_name text,
      email text,
      phone text,
      contact_name text,
      commodity text,
      laycan_from date,
      laycan_to date,
      load_rate numeric,
      discharge_rate numeric,
      terms text,
      invite_id integer
    );

    CREATE TABLE IF NOT EXISTS cargo_inquiries (
      id text PRIMARY KEY,
      broker_fixture_id text,
      cargo_product text,
      cargo_qty_mt numeric,
      pol_name text,
      pod_name text,
      laycan_start date,
      laycan_end date,
      status text,
      mandate_proof_data text,
      mandate_proof_name text,
      mandate_status text,
      mandate_doc_sha256 text,
      vetting_snapshot_json jsonb,
      charterer_contact_snapshot jsonb,
      created_at timestamptz DEFAULT NOW()
    );

    CREATE TABLE IF NOT EXISTS broker_fixtures (
      id serial PRIMARY KEY,
      broker_user_id text NOT NULL,
      cargo_route_id text,
      company_id bigint,
      counterparty_name text NOT NULL,
      counterparty_email text,
      owner_email text,
      owner_name text,
      vessel_name text,
      linked_vessel_name text,
      vessel_imo text,
      linked_vessel_imo text,
      load_port text NOT NULL,
      discharge_port text NOT NULL,
      cargo_type text,
      quantity_mt numeric,
      laycan_start date,
      laycan_end date,
      freight_rate_usd numeric,
      owner_quoted_rate_usd numeric,
      client_offer_rate_usd numeric,
      client_offer_sent_at timestamptz,
      client_offer_notes text,
      rate_basis text NOT NULL DEFAULT 'PER_MT',
      status text NOT NULL DEFAULT 'INDICATION',
      blind_status text,
      charterer_cargo_id text,
      expediente_id text,
      invite_id integer,
      client_email text,
      client_name text,
      charterer_name text,
      client_is_registered boolean DEFAULT false,
      client_response_status text,
      client_counter_rate_usd numeric,
      client_counter_notes text,
      client_responded_at timestamptz,
      deal_invite_id integer,
      timeline_events_json jsonb DEFAULT '[]'::jsonb,
      recap_owner_sent_at timestamptz,
      recap_owner_email text,
      recap_owner_invite_id integer,
      owner_recap_status text,
      owner_recap_notes text,
      owner_recap_responded_at timestamptz,
      final_recap_sent_at timestamptz,
      final_recap_email text,
      charterer_recap_status text,
      charterer_recap_notes text,
      charterer_recap_responded_at timestamptz,
      nda_unlocked_at timestamptz,
      created_at timestamptz NOT NULL DEFAULT now(),
      updated_at timestamptz NOT NULL DEFAULT now()
    );

    CREATE TABLE IF NOT EXISTS fixture_recaps (
      id serial PRIMARY KEY,
      fixture_id integer,
      contract_ref text,
      charter_party_number text,
      workflow_stage text,
      owner_proposal_json jsonb,
      charterer_proposal_json jsonb,
      broker_draft_json jsonb,
      editor_state_json jsonb,
      custom_cp_document_text text,
      cp_document_text text,
      owner_cp_verified_at timestamptz,
      owner_cp_remarks text,
      charterer_cp_verified_at timestamptz,
      charterer_cp_remarks text,
      cp_sent_for_verification_at timestamptz,
      sent_to_owner_at timestamptz,
      sent_to_charterer_at timestamptz,
      created_at timestamptz NOT NULL DEFAULT now(),
      updated_at timestamptz NOT NULL DEFAULT now()
    );

    CREATE TABLE IF NOT EXISTS circular_offers (
      id serial PRIMARY KEY,
      token_hash text UNIQUE,
      circular_ref text,
      fixture_id integer,
      cargo_id integer,
      broker_user_id text,
      broker_email text,
      lang text,
      shipowner_company_id text,
      shipowner_name text,
      shipowner_email text,
      circular_snapshot_json jsonb,
      status text,
      source text,
      expires_at timestamptz,
      created_at timestamptz,
      updated_at timestamptz
    );
  `);

  const mockPool = {
    async query(sqlText, params = []) {
      const res = await pglite.query(sqlText, params);
      return {
        rows: res.rows || [],
        rowCount: res.rows ? res.rows.length : 0,
      };
    },
  };

  setTestPool(mockPool);
  return mockPool;
}

// =============================================================================
// 1. send-circular-email.ts: Propagación de &lang=en
// =============================================================================
test('1. send-circular-email propaga &lang=en en Magic Links únicamente cuando lang === "en"', async () => {
  await setupTestDb();

  // 1.1 Preview en inglés
  const reqPreviewEn = new Request('https://seacharter.com/api/send-circular-email', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({
      preview_only: true,
      lang: 'en',
      ref: 'CIR-2026-EN',
      loadPort: 'BARCELONA',
      dischargePort: 'ALEXANDRIA',
      cargoType: 'Steel Coils',
      quantityMt: 8000,
    }),
  });
  const resPreviewEn = await sendCircularHandler(reqPreviewEn, {});
  const dataPreviewEn = await resPreviewEn.json();
  assert.equal(dataPreviewEn.ok, true);
  assert.match(dataPreviewEn.email_html, /\/circular-offer\?token=preview(&|&amp;)lang=en/);

  // 1.2 Preview en español
  const reqPreviewEs = new Request('https://seacharter.com/api/send-circular-email', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({
      preview_only: true,
      lang: 'es',
      ref: 'CIR-2026-ES',
      loadPort: 'BARCELONA',
      dischargePort: 'ALEXANDRIA',
      cargoType: 'Bobinas de Acero',
      quantityMt: 8000,
    }),
  });
  const resPreviewEs = await sendCircularHandler(reqPreviewEs, {});
  const dataPreviewEs = await resPreviewEs.json();
  assert.equal(dataPreviewEs.ok, true);
  assert.match(dataPreviewEs.email_html, /\/circular-offer\?token=preview/);
  assert.doesNotMatch(dataPreviewEs.email_html, /\/circular-offer\?token=preview[^"]*lang=/);
  assert.doesNotMatch(dataPreviewEs.email_text, /\/circular-offer\?token=preview[^\s]*lang=/);

  // 1.3 Despacho con token individual (EN)
  const reqSendEn = new Request('https://seacharter.com/api/send-circular-email', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({
      lang: 'en',
      ref: 'CIR-2026-INDIV-EN',
      loadPort: 'GOTHENBURG',
      dischargePort: 'BILBAO',
      cargoType: 'Timber',
      quantityMt: 5000,
      recipients: [{ email: 'owner.en@fleet.co.uk', name: 'UK Fleet' }],
    }),
  });
  const resSendEn = await sendCircularHandler(reqSendEn, {});
  const dataSendEn = await resSendEn.json();
  assert.equal(dataSendEn.ok, true);
  assert.equal(dataSendEn.results.length, 1);
  assert.match(dataSendEn.results[0].offer_url, /\/circular-offer\?token=[a-f0-9]{64}&lang=en$/);

  // 1.4 Despacho con token individual (ES)
  const reqSendEs = new Request('https://seacharter.com/api/send-circular-email', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({
      lang: 'es',
      ref: 'CIR-2026-INDIV-ES',
      loadPort: 'VALENCIA',
      dischargePort: 'GENOVA',
      cargoType: 'Azulejos',
      quantityMt: 4000,
      recipients: [{ email: 'armador.es@naviera.es', name: 'Naviera ES' }],
    }),
  });
  const resSendEs = await sendCircularHandler(reqSendEs, {});
  const dataSendEs = await resSendEs.json();
  assert.equal(dataSendEs.ok, true);
  assert.equal(dataSendEs.results.length, 1);
  assert.match(dataSendEs.results[0].offer_url, /\/circular-offer\?token=[a-f0-9]{64}$/);
  assert.doesNotMatch(dataSendEs.results[0].offer_url, /lang=/);
});

// =============================================================================
// 2. send-client-offer.ts: Propagación de &lang=en
// =============================================================================
test('2. send-client-offer propaga &lang=en en Magic Link deal-invite cuando lang === "en"', async () => {
  const db = await setupTestDb();

  await db.query(`
    INSERT INTO broker_fixtures (
      id, broker_user_id, counterparty_name, load_port, discharge_port, cargo_type, quantity_mt, freight_rate_usd, rate_basis, status
    ) VALUES (
      101, 'broker-1', 'Armador Test', 'Antwerp', 'Valencia', 'Wheat', 3000, 22.00, 'PER_MT', 'FIRM_OFFER'
    );
  `);

  // 2.1 Caso EN: añade &lang=en
  const reqEn = new Request('http://localhost/api/send-client-offer', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', 'x-role': 'BROKER' },
    body: JSON.stringify({
      fixtureId: 101,
      offerRateUsd: 25.00,
      lang: 'en',
      recipientEmailOverride: 'guest.charterer.en@cargo.com',
    }),
  });
  const resEn = await sendClientOfferHandler(reqEn, {});
  const dataEn = await resEn.json();
  assert.equal(dataEn.ok, true);
  assert.match(dataEn.cta_url, /\/deal-invite\?token=[a-f0-9]{64}&lang=en$/);

  // 2.2 Caso ES (por defecto): mantiene URL intacta
  const reqEs = new Request('http://localhost/api/send-client-offer', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', 'x-role': 'BROKER' },
    body: JSON.stringify({
      fixtureId: 101,
      offerRateUsd: 25.00,
      recipientEmailOverride: 'guest.charterer.es@cargo.com',
    }),
  });
  const resEs = await sendClientOfferHandler(reqEs, {});
  const dataEs = await resEs.json();
  assert.equal(dataEs.ok, true);
  assert.match(dataEs.cta_url, /\/deal-invite\?token=[a-f0-9]{64}$/);
  assert.doesNotMatch(dataEs.cta_url, /lang=/);
});

// =============================================================================
// 3. send-cp-verification.ts: Propagación de &lang=en
// =============================================================================
test('3. send-cp-verification propaga &lang=en en owner_cta_url y client_cta_url cuando lang === "en"', async () => {
  const db = await setupTestDb();

  await db.query(`
    INSERT INTO broker_fixtures (
      id, broker_user_id, counterparty_name, owner_email, client_email, client_name, load_port, discharge_port, cargo_type, quantity_mt, freight_rate_usd, rate_basis, status
    ) VALUES (
      201, 'broker-1', 'Armador Cantabrico', 'owner@cantabrico.com', 'charterer@agro.com', 'Agro Iberica', 'Santander', 'Rotterdam', 'Fertilizante', 4000, 24.00, 'PER_MT', 'FIRM_OFFER'
    );
  `);

  await db.query(`
    INSERT INTO fixture_recaps (
      id, fixture_id, contract_ref, workflow_stage
    ) VALUES (
      201, 201, 'CP-2026-TEST', 'RECAP_ACCEPTED_BY_CHARTERER'
    );
  `);

  // 3.1 Caso EN: añade &lang=en en ambos
  const reqEn = new Request('http://localhost/api/send-cp-verification', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', 'x-role': 'BROKER' },
    body: JSON.stringify({
      fixtureId: 201,
      recapId: 201,
      lang: 'en',
    }),
  });
  const resEn = await sendCpVerificationHandler(reqEn, {});
  const dataEn = await resEn.json();
  assert.equal(dataEn.ok, true);
  assert.match(dataEn.owner_cta_url, /\/recap-invite\?token=[a-f0-9]{64}&lang=en$/);
  assert.match(dataEn.client_cta_url, /\/deal-invite\?token=[a-f0-9]{64}&lang=en$/);

  // 3.2 Caso ES (por defecto): intacto
  const reqEs = new Request('http://localhost/api/send-cp-verification', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', 'x-role': 'BROKER' },
    body: JSON.stringify({
      fixtureId: 201,
      recapId: 201,
    }),
  });
  const resEs = await sendCpVerificationHandler(reqEs, {});
  const dataEs = await resEs.json();
  assert.equal(dataEs.ok, true);
  assert.match(dataEs.owner_cta_url, /\/recap-invite\?token=[a-f0-9]{64}$/);
  assert.doesNotMatch(dataEs.owner_cta_url, /lang=/);
  assert.match(dataEs.client_cta_url, /\/deal-invite\?token=[a-f0-9]{64}$/);
  assert.doesNotMatch(dataEs.client_cta_url, /lang=/);
});

// =============================================================================
// 4. send-final-recap.ts: Propagación de &lang=en
// =============================================================================
test('4. send-final-recap propaga &lang=en en deal-invite cuando lang === "en"', async () => {
  const db = await setupTestDb();

  await db.query(`
    INSERT INTO broker_fixtures (
      id, broker_user_id, counterparty_name, client_email, client_name, load_port, discharge_port, cargo_type, quantity_mt, freight_rate_usd, rate_basis, status
    ) VALUES (
      301, 'broker-1', 'Naviera Sol', 'charterer.recap@trader.com', 'Trader International', 'Tarragona', 'Argel', 'Trigo', 6000, 21.00, 'PER_MT', 'ON_SUBS'
    );
  `);

  // 4.1 Caso EN
  const reqEn = new Request('http://localhost/api/send-final-recap', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', 'x-role': 'BROKER' },
    body: JSON.stringify({
      fixtureId: 301,
      lang: 'en',
    }),
  });
  const resEn = await sendFinalRecapHandler(reqEn, {});
  const dataEn = await resEn.json();
  assert.equal(dataEn.ok, true);
  assert.match(dataEn.cta_url, /\/deal-invite\?token=[a-f0-9]{64}&lang=en$/);

  // 4.2 Caso ES
  const reqEs = new Request('http://localhost/api/send-final-recap', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', 'x-role': 'BROKER' },
    body: JSON.stringify({
      fixtureId: 301,
      lang: 'es',
    }),
  });
  const resEs = await sendFinalRecapHandler(reqEs, {});
  const dataEs = await resEs.json();
  assert.equal(dataEs.ok, true);
  assert.match(dataEs.cta_url, /\/deal-invite\?token=[a-f0-9]{64}$/);
  assert.doesNotMatch(dataEs.cta_url, /lang=/);
});

// =============================================================================
// 5. send-owner-recap.ts: Propagación de &lang=en
// =============================================================================
test('5. send-owner-recap propaga &lang=en en recap-invite cuando lang === "en"', async () => {
  const db = await setupTestDb();

  await db.query(`
    INSERT INTO broker_fixtures (
      id, broker_user_id, counterparty_name, owner_email, owner_name, load_port, discharge_port, cargo_type, quantity_mt, freight_rate_usd, rate_basis, status
    ) VALUES (
      401, 'broker-1', 'Naviera Baleares', 'owner.recap@navierabaleares.com', 'Naviera Baleares SL', 'Palma', 'Barcelona', 'General Cargo', 1500, 18.00, 'PER_MT', 'INDICATION'
    );
  `);

  // 5.1 Caso EN
  const reqEn = new Request('http://localhost/api/send-owner-recap', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', 'x-role': 'BROKER' },
    body: JSON.stringify({
      fixtureId: 401,
      lang: 'en',
    }),
  });
  const resEn = await sendOwnerRecapHandler(reqEn, {});
  const dataEn = await resEn.json();
  assert.equal(dataEn.ok, true);
  assert.match(dataEn.cta_url, /\/recap-invite\?token=[a-f0-9]{64}&lang=en$/);

  // 5.2 Caso ES
  const reqEs = new Request('http://localhost/api/send-owner-recap', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', 'x-role': 'BROKER' },
    body: JSON.stringify({
      fixtureId: 401,
      lang: 'es',
    }),
  });
  const resEs = await sendOwnerRecapHandler(reqEs, {});
  const dataEs = await resEs.json();
  assert.equal(dataEs.ok, true);
  assert.match(dataEs.cta_url, /\/recap-invite\?token=[a-f0-9]{64}$/);
  assert.doesNotMatch(dataEs.cta_url, /lang=/);
});

// =============================================================================
// 6. send-pda-invite.ts: Propagación de &lang=en
// =============================================================================
test('6. send-pda-invite propaga &lang=en en pda-invite cuando lang === "en" e intacto en "es"', async () => {
  const db = await setupTestDb();

  await db.query(`
    INSERT INTO broker_fixtures (
      id, broker_user_id, counterparty_name, load_port, discharge_port, cargo_type, quantity_mt, status
    ) VALUES (
      501, 'broker-1', 'Agencia Test', 'Castellon', 'Alexandria', 'Azulejos', 5000, 'INDICATION'
    );
  `);

  // 6.1 Preview EN
  const reqPreviewEn = new Request('http://localhost/api/send-pda-invite', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', 'x-role': 'BROKER' },
    body: JSON.stringify({
      preview_only: true,
      lang: 'en',
      portName: 'Castellon',
      portRole: 'POL',
    }),
  });
  const resPreviewEn = await sendPdaInviteHandler(reqPreviewEn, {});
  const dataPreviewEn = await resPreviewEn.json();
  assert.equal(dataPreviewEn.ok, true);
  assert.match(dataPreviewEn.pda_cta_url, /\/pda-invite\?token=preview&lang=en$/);

  // 6.2 Preview ES
  const reqPreviewEs = new Request('http://localhost/api/send-pda-invite', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', 'x-role': 'BROKER' },
    body: JSON.stringify({
      preview_only: true,
      lang: 'es',
      portName: 'Castellon',
      portRole: 'POL',
    }),
  });
  const resPreviewEs = await sendPdaInviteHandler(reqPreviewEs, {});
  const dataPreviewEs = await resPreviewEs.json();
  assert.equal(dataPreviewEs.ok, true);
  assert.match(dataPreviewEs.pda_cta_url, /\/pda-invite\?token=preview$/);
  assert.doesNotMatch(dataPreviewEs.pda_cta_url, /lang=/);

  // 6.3 Envío real EN
  const reqSendEn = new Request('http://localhost/api/send-pda-invite', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', 'x-role': 'BROKER' },
    body: JSON.stringify({
      fixtureId: 501,
      agencyEmail: 'agent.en@portcastellon.com',
      agencyName: 'Port Agency Castellon',
      portRole: 'POL',
      lang: 'en',
      sendEmail: false,
    }),
  });
  const resSendEn = await sendPdaInviteHandler(reqSendEn, {});
  const dataSendEn = await resSendEn.json();
  assert.equal(dataSendEn.ok, true);
  assert.match(dataSendEn.pda_cta_url, /\/pda-invite\?token=[a-f0-9]{64}&lang=en$/);

  // 6.4 Envío real ES
  const reqSendEs = new Request('http://localhost/api/send-pda-invite', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', 'x-role': 'BROKER' },
    body: JSON.stringify({
      fixtureId: 501,
      agencyEmail: 'agente.es@portcastellon.es',
      agencyName: 'Consignataria Castellon',
      portRole: 'POL',
      lang: 'es',
      sendEmail: false,
    }),
  });
  const resSendEs = await sendPdaInviteHandler(reqSendEs, {});
  const dataSendEs = await resSendEs.json();
  assert.equal(dataSendEs.ok, true);
  assert.match(dataSendEs.pda_cta_url, /\/pda-invite\?token=[a-f0-9]{64}$/);
  assert.doesNotMatch(dataSendEs.pda_cta_url, /lang=/);
});

// =============================================================================
// 7. pda-invite.html: Normalización en EN de CARGA / DESCARGA / A convenir
// =============================================================================
test('7. pda-invite.html traduce CARGA -> Loading, DESCARGA -> Discharge y A convenir -> To be agreed en inglés', () => {
  const htmlContent = readFileSync(path.resolve('pda-invite.html'), 'utf8');

  // Verify renderScaleData function exists and handles normalization
  assert.match(htmlContent, /function renderScaleData\(scale\)/);
  assert.match(htmlContent, /Loading/);
  assert.match(htmlContent, /Discharge/);
  assert.match(htmlContent, /To be agreed/);

  // Extract renderScaleData and i18n definition to execute under test
  const fnStart = htmlContent.indexOf('function renderScaleData(scale) {');
  assert.ok(fnStart !== -1, 'renderScaleData start must be found');
  const fnEnd = htmlContent.indexOf('function renderSuccessData', fnStart);
  assert.ok(fnEnd !== -1, 'renderSuccessData start must be found');
  const renderScaleDataCode = htmlContent.slice(fnStart, fnEnd);

  const i18nStart = htmlContent.indexOf('var i18n = {');
  assert.ok(i18nStart !== -1, 'i18n start must be found');
  const i18nEnd = htmlContent.indexOf('};', htmlContent.indexOf('fallbackTba: \'To be agreed\'', i18nStart)) + 2;
  const i18nCode = htmlContent.slice(i18nStart, i18nEnd);

  function runRender(scale, lang) {
    const dom = {
      'scale-port': { textContent: '' },
      'scale-role-badge': { textContent: '' },
      'scale-operation': { textContent: '' },
      'scale-commodity': { textContent: '' },
      'scale-tonnage': { textContent: '' },
      'scale-laycan': { textContent: '' },
      'scale-ref': { textContent: '' },
    };

    const documentMock = {
      getElementById(id) {
        return dom[id] || { textContent: '' };
      },
    };

    const runner = new Function('document', 'currentLang', 'scale', `
      ${i18nCode}
      ${renderScaleDataCode}
      renderScaleData(scale);
    `);

    runner(documentMock, lang, scale);
    return dom;
  }

  // 7.1 EN: CARGA -> Loading
  const enCarga = runRender({ port: 'Valencia', port_role: 'POL', operation: 'CARGA', laycan_formatted: 'A convenir' }, 'en');
  assert.equal(enCarga['scale-operation'].textContent, 'Loading');
  assert.equal(enCarga['scale-role-badge'].textContent, 'POL · Loading');
  assert.equal(enCarga['scale-laycan'].textContent, 'To be agreed');

  // 7.2 EN: Carga (mixed case) -> Loading
  const enCargaMixed = runRender({ port: 'Valencia', port_role: 'POL', operation: 'Carga', laycan_formatted: 'a convenir' }, 'en');
  assert.equal(enCargaMixed['scale-operation'].textContent, 'Loading');
  assert.equal(enCargaMixed['scale-laycan'].textContent, 'To be agreed');

  // 7.3 EN: DESCARGA -> Discharge
  const enDescarga = runRender({ port: 'Barcelona', port_role: 'POD', operation: 'DESCARGA', laycan_formatted: '2026-11-01 / 2026-11-05' }, 'en');
  assert.equal(enDescarga['scale-operation'].textContent, 'Discharge');
  assert.equal(enDescarga['scale-role-badge'].textContent, 'POD · Discharge');
  assert.equal(enDescarga['scale-laycan'].textContent, '2026-11-01 / 2026-11-05');

  // 7.4 EN: Descarga (mixed case) -> Discharge
  const enDescargaMixed = runRender({ port: 'Barcelona', port_role: 'POD', operation: 'Descarga', laycan_formatted: 'A CONVENIR' }, 'en');
  assert.equal(enDescargaMixed['scale-operation'].textContent, 'Discharge');
  assert.equal(enDescargaMixed['scale-laycan'].textContent, 'To be agreed');

  // 7.5 EN: Valor no estándar respetado tal cual
  const enBunkering = runRender({ port: 'Ceuta', port_role: 'WPT', operation: 'BUNKERING', laycan_formatted: 'Prompt' }, 'en');
  assert.equal(enBunkering['scale-operation'].textContent, 'BUNKERING');
  assert.equal(enBunkering['scale-laycan'].textContent, 'Prompt');

  // 7.6 ES: CARGA y A convenir se mantienen exactamente en español
  const esCarga = runRender({ port: 'Valencia', port_role: 'POL', operation: 'CARGA', laycan_formatted: 'A convenir' }, 'es');
  assert.equal(esCarga['scale-operation'].textContent, 'CARGA');
  assert.equal(esCarga['scale-role-badge'].textContent, 'POL · CARGA');
  assert.equal(esCarga['scale-laycan'].textContent, 'A convenir');

  // 7.7 ES: DESCARGA se mantiene exactamente en español
  const esDescarga = runRender({ port: 'Barcelona', port_role: 'POD', operation: 'DESCARGA', laycan_formatted: 'A convenir' }, 'es');
  assert.equal(esDescarga['scale-operation'].textContent, 'DESCARGA');
  assert.equal(esDescarga['scale-role-badge'].textContent, 'POD · DESCARGA');
  assert.equal(esDescarga['scale-laycan'].textContent, 'A convenir');
});

// =============================================================================
// 8. pda-invite.html: Botón personalizado bilingüe para adjuntar PDA
// =============================================================================
test('8. pda-invite.html cuenta con input file oculto, botón estilizado y etiquetas bilingües', () => {
  const htmlContent = readFileSync(path.resolve('pda-invite.html'), 'utf8');

  // 8.1 Input file con id="input-pdf-file" y class="hidden"
  assert.match(htmlContent, /<input[^>]+id="input-pdf-file"[^>]+class="hidden"[^>]*>/);

  // 8.2 Botón estilizado y etiqueta
  assert.match(htmlContent, /id="btn-select-pda-file"/);
  assert.match(htmlContent, /id="pda-file-name-label"/);

  // 8.3 Claves i18n
  assert.match(htmlContent, /btnChooseFile:\s*'Seleccionar archivo'/);
  assert.match(htmlContent, /fileNoChosen:\s*'Ningún archivo seleccionado'/);
  assert.match(htmlContent, /btnChooseFile:\s*'Choose File'/);
  assert.match(htmlContent, /fileNoChosen:\s*'No file chosen'/);

  // 8.4 Click trigger
  assert.match(htmlContent, /btnSelectFile\.addEventListener\('click',\s*function\(\)\s*\{\s*fileInput\.click\(\);?\s*\}\)/);
});
