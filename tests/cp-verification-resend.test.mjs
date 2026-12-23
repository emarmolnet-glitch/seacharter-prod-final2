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

const sendCpVerificationModule = loadTs('./netlify/functions/send-cp-verification.ts');
const sendCpVerificationHandler = sendCpVerificationModule.default;

const guestRecapInviteModule = loadTs('./netlify/functions/guest-recap-invite.ts');
const guestRecapInviteHandler = guestRecapInviteModule.default;

const guestDealInviteModule = loadTs('./netlify/functions/guest-deal-invite.ts');
const guestDealInviteHandler = guestDealInviteModule.default;

function sha256(str) {
  return crypto.createHash('sha256').update(String(str || '').trim()).digest('hex');
}

async function setupTestDb() {
  const pglite = new PGlite();

  await pglite.exec(`
    CREATE TABLE guest_invites (
      id serial PRIMARY KEY,
      token_hash text NOT NULL,
      invite_type text NOT NULL CHECK (invite_type IN ('SUBMIT_CARGO', 'QUOTE_CARGO', 'DEAL_ROOM', 'RECAP_OWNER')),
      expediente_id text,
      company_id integer,
      company_name text,
      invited_role text,
      invited_email text NOT NULL,
      protect_agency_nomination boolean NOT NULL DEFAULT false,
      max_uses integer NOT NULL DEFAULT 1,
      use_count integer NOT NULL DEFAULT 0,
      status text NOT NULL CHECK (status IN ('SENT', 'OPENED', 'SUBMITTED', 'EXPIRED', 'REVOKED')),
      expires_at timestamptz NOT NULL,
      opened_at timestamptz,
      submitted_at timestamptz,
      created_by text,
      created_at timestamptz NOT NULL DEFAULT NOW()
    );

    CREATE TABLE users (
      id text PRIMARY KEY,
      organization_id text,
      email text,
      full_name text,
      role text,
      is_active boolean
    );

    CREATE TABLE broker_fixtures (
      id serial PRIMARY KEY,
      broker_user_id text NOT NULL,
      cargo_route_id text,
      company_id bigint,
      counterparty_name text NOT NULL,
      counterparty_email text,
      owner_email text,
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
      rate_basis text NOT NULL DEFAULT 'PER_MT',
      status text NOT NULL DEFAULT 'INDICATION',
      blind_status text,
      charterer_cargo_id text,
      client_email text,
      client_name text,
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

    CREATE TABLE fixture_recaps (
      id serial PRIMARY KEY,
      fixture_id text,
      inquiry_id text,
      channel_mode text DEFAULT 'BROKER',
      workflow_stage text NOT NULL,
      recap_type text DEFAULT 'CLOSED_LOOP_WORKFLOW',
      version integer DEFAULT 1,
      charter_party_number text,
      charter_party_json jsonb,
      cp_document_text text,
      recap_text text,
      broker_draft_json jsonb,
      owner_proposal_json jsonb,
      final_recap_json jsonb,
      charterer_details_json jsonb,
      cp_draft_generated_at timestamptz,
      cp_sent_for_verification_at timestamptz,
      owner_cp_verified_at timestamptz,
      owner_cp_remarks text,
      charterer_cp_verified_at timestamptz,
      charterer_cp_remarks text,
      cp_final_issued_at timestamptz,
      sent_to_owner_at timestamptz,
      owner_proposed_at timestamptz,
      sent_to_charterer_at timestamptz,
      created_at timestamptz DEFAULT NOW(),
      updated_at timestamptz DEFAULT NOW()
    );

    CREATE TABLE cargo_inquiries (
      id text PRIMARY KEY,
      broker_fixture_id text,
      charterer_email text,
      client_email text,
      owner_email text,
      counterparty_email text,
      laycan_start text,
      laycan_end text,
      mandate_proof_data text,
      mandate_proof_name text,
      mandate_status text,
      mandate_doc_sha256 text,
      vetting_snapshot_json jsonb,
      created_at timestamptz DEFAULT NOW()
    );

    CREATE TABLE open_cargoes (
      id text PRIMARY KEY,
      invite_id text,
      commodity text,
      tonnage numeric,
      pol_name text,
      pod_name text,
      laycan_from date,
      laycan_to date,
      terms text,
      load_rate text,
      discharge_rate text,
      created_at timestamptz DEFAULT NOW()
    );
  `);

  setTestPool(pglite);
  return pglite;
}

// -----------------------------------------------------------------------------
// TEST SUITE: CP VERIFICATION RESEND & BILATERAL CIRCUIT
// -----------------------------------------------------------------------------

test('1. Envío bilateral con botón Outlook y ZERO-LEAK estricto (tarifas y emails nunca cruzados)', async () => {
  const db = await setupTestDb();

  // Create fixture with distinct owner and client values
  await db.query(`
    INSERT INTO broker_fixtures (
      id, broker_user_id, counterparty_name, counterparty_email,
      recap_owner_email, client_email, client_name,
      vessel_name, vessel_imo, load_port, discharge_port, cargo_type, quantity_mt,
      laycan_start, laycan_end,
      owner_quoted_rate_usd, client_offer_rate_usd, freight_rate_usd,
      rate_basis, status, timeline_events_json
    ) VALUES (
      601, 'broker-001', 'Naviera Cantábrico S.A.', 'owner-secret@cantabrico.com',
      'owner-secret@cantabrico.com', 'charterer-vip@agroiberia.com', 'Agroiberia Commodities',
      'M/V ATLANTIC PIONEER', '9876543', 'Bilbao', 'Rotterdam', 'Trigo a Granel', 15000,
      '2026-10-01', '2026-10-10',
      24.50, 31.00, 28.00,
      'PER_MT', 'ON_SUBS', '[]'::jsonb
    );
  `);

  // Insert existing fixture_recaps record
  await db.query(`
    INSERT INTO fixture_recaps (
      id, fixture_id, workflow_stage, charter_party_number, broker_draft_json, final_recap_json
    ) VALUES (
      101, '601', 'CP_DRAFT_READY', 'CP-2026-601',
      '{"freightRateUsd": 24.50, "rateBasis": "PER_MT", "freightTerms": "FIOST 1/1", "demurrageRateUsd": 5000, "despatchRateUsd": 2500}'::jsonb,
      '{"freightRateUsd": 31.00, "rateBasis": "PER_MT", "terms": "FIOST 1/1"}'::jsonb
    );
  `);

  // Mock global.fetch for Resend API calls
  const originalFetch = global.fetch;
  const dispatchedEmails = [];

  global.fetch = async (url, options = {}) => {
    if (String(url).includes('api.resend.com/emails')) {
      const payload = JSON.parse(options.body);
      dispatchedEmails.push(payload);
      return {
        ok: true,
        status: 200,
        json: async () => ({ id: 'resend-msg-' + Math.random().toString(36).substring(2) }),
        text: async () => JSON.stringify({ id: 'resend-msg-ok' }),
      };
    }
    return originalFetch(url, options);
  };

  process.env.RESEND_API_KEY = 're_test_mock_12345';
  process.env.RESEND_FROM_EMAIL = 'SeaCharter Core PRO <ops@resend.dev>';
  process.env.PUBLIC_APP_URL = 'https://app.seacharter.com';

  try {
    const req = new Request('http://localhost/api/send-cp-verification', {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        'x-role': 'BROKER',
      },
      body: JSON.stringify({
        fixtureId: 601,
        recapId: 101,
        target: 'BOTH',
        notes: 'Cláusula de limpieza de bodegas adjunta en anexo.',
      }),
    });

    const res = await sendCpVerificationHandler(req, {});
    assert.equal(res.status, 200);
    const body = await res.json();

    assert.equal(body.ok, true);
    assert.equal(body.contract_ref, 'CP-2026-601');
    assert.equal(body.owner_email_sent, true);
    assert.equal(body.client_email_sent, true);
    assert.equal(body.owner_pdf_attached, true, 'owner_pdf_attached debe ser true');
    assert.equal(body.client_pdf_attached, true, 'client_pdf_attached debe ser true');
    assert.ok(body.owner_cta_url.includes('/recap-invite?token='));
    assert.ok(body.client_cta_url.includes('/deal-invite?token='));

    // Check Resend calls: exactly 2 emails
    assert.equal(dispatchedEmails.length, 2);

    const ownerEmail = dispatchedEmails.find(e => e.to.includes('owner-secret@cantabrico.com'));
    const clientEmail = dispatchedEmails.find(e => e.to.includes('charterer-vip@agroiberia.com'));

    assert.ok(ownerEmail, 'Debe despachar email al armador');
    assert.ok(clientEmail, 'Debe despachar email al cargador');

    // Attachments PDF en Resend
    assert.ok(Array.isArray(ownerEmail.attachments) && ownerEmail.attachments.length === 1, 'Armador debe tener adjunto PDF');
    assert.equal(ownerEmail.attachments[0].filename, 'Borrador_CP_GENCON94_CP-2026-601.pdf');
    const ownerPdfBuf = Buffer.from(ownerEmail.attachments[0].content, 'base64');
    assert.equal(ownerPdfBuf.slice(0, 5).toString(), '%PDF-', 'El adjunto del armador debe ser un PDF válido (%PDF-)');

    assert.ok(Array.isArray(clientEmail.attachments) && clientEmail.attachments.length === 1, 'Cargador debe tener adjunto PDF');
    assert.equal(clientEmail.attachments[0].filename, 'Borrador_CP_GENCON94_CP-2026-601.pdf');
    const clientPdfBuf = Buffer.from(clientEmail.attachments[0].content, 'base64');
    assert.equal(clientPdfBuf.slice(0, 5).toString(), '%PDF-', 'El adjunto del cargador debe ser un PDF válido (%PDF-)');

    // Button compatibility with Outlook
    assert.match(ownerEmail.html, /<table[^>]*border="0"[^>]*cellspacing="0"[^>]*cellpadding="0"/, 'Botón de Outlook en tabla para armador');
    assert.match(clientEmail.html, /<table[^>]*border="0"[^>]*cellspacing="0"[^>]*cellpadding="0"/, 'Botón de Outlook en tabla para cargador');
    assert.match(ownerEmail.html, /bgcolor="#2563EB"/, 'Botón CTA con bgcolor=#2563EB para compatibilidad con Outlook');
    assert.match(clientEmail.html, /bgcolor="#2563EB"/, 'Botón CTA con bgcolor=#2563EB para compatibilidad con Outlook');
    assert.match(ownerEmail.html, /#0B1F3A/, 'Cabecera #0B1F3A presente en armador');
    assert.match(clientEmail.html, /#0B1F3A/, 'Cabecera #0B1F3A presente en cargador');

    // STRICT ZERO-LEAK ASSERTIONS:
    // 1. Armador email:
    assert.match(ownerEmail.html, /\$24\.50/, 'Armador recibe su propia tarifa ($24.50)');
    assert.doesNotMatch(ownerEmail.html, /31\.00/, 'ZERO-LEAK: Armador NUNCA debe ver la tarifa del cargador ($31.00)');
    assert.doesNotMatch(ownerEmail.html, /charterer-vip@agroiberia\.com/, 'ZERO-LEAK: Armador NUNCA debe ver el email del cargador');
    assert.match(ownerEmail.html, /M\/V ATLANTIC PIONEER/, 'Formato limpio de buque');
    assert.doesNotMatch(ownerEmail.html, /M\/V M\/V/, 'No duplicar prefijo M/V');

    // 2. Cargador email:
    assert.match(clientEmail.html, /\$31\.00/, 'Cargador recibe su propia tarifa ($31.00)');
    assert.doesNotMatch(clientEmail.html, /24\.50/, 'ZERO-LEAK: Cargador NUNCA debe ver la tarifa del armador ($24.50)');
    assert.doesNotMatch(clientEmail.html, /owner-secret@cantabrico\.com/, 'ZERO-LEAK: Cargador NUNCA debe ver el email del armador');

    // Check DB updates
    const frRow = (await db.query(`SELECT workflow_stage, cp_sent_for_verification_at FROM fixture_recaps WHERE id = 101;`)).rows[0];
    assert.equal(frRow.workflow_stage, 'CP_SENT_FOR_VERIFICATION');
    assert.ok(frRow.cp_sent_for_verification_at);

    // Verify timeline in broker_fixtures
    const fixRow = (await db.query(`SELECT timeline_events_json, status FROM broker_fixtures WHERE id = 601;`)).rows[0];
    assert.equal(fixRow.status, 'ON_SUBS', 'NO debe alterar ni retroceder el status');
    const events = fixRow.timeline_events_json;
    const cpEvent = events.find(e => e.type === 'CP_SENT_FOR_VERIFICATION');
    assert.ok(cpEvent);
    assert.equal(cpEvent.contract_ref, 'CP-2026-601');
    assert.equal(cpEvent.target, 'BOTH');
  } finally {
    global.fetch = originalFetch;
  }
});

test('2. Caja ámbar según mandate_verified (false vs true) y NO retroceder status FIXED', async () => {
  const db = await setupTestDb();

  // Caso A: Mandato NO verificado (mandate_verified === false) -> renderiza caja ámbar
  await db.query(`
    INSERT INTO broker_fixtures (
      id, broker_user_id, counterparty_name, recap_owner_email, client_email,
      vessel_name, load_port, discharge_port, freight_rate_usd, status
    ) VALUES (
      602, 'broker-001', 'Armador Test', 'armador@test.com', 'cargador@test.com',
      'M/V NORDIC STAR', 'Algeciras', 'Génova', 18.00, 'FIXED'
    );
  `);

  const originalFetch = global.fetch;
  let sentHtmls = [];

  global.fetch = async (url, options = {}) => {
    if (String(url).includes('api.resend.com/emails')) {
      const payload = JSON.parse(options.body);
      sentHtmls.push(payload.html);
      return {
        ok: true,
        status: 200,
        json: async () => ({ id: 'resend-ok' }),
        text: async () => JSON.stringify({ id: 'resend-ok' }),
      };
    }
    return originalFetch(url, options);
  };

  try {
    const req = new Request('http://localhost/api/send-cp-verification', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', 'x-role': 'BROKER' },
      body: JSON.stringify({ fixtureId: 602, target: 'BOTH' }),
    });

    const res = await sendCpVerificationHandler(req, {});
    const body = await res.json();
    assert.equal(body.mandate_verified, false);

    // Caja ámbar en tabla Outlook presente en ambos correos con texto bilateral diferenciado
    assert.ok(sentHtmls.length >= 2);
    const ownerMsg = sentHtmls[0];
    const clientMsg = sentHtmls[1];

    assert.match(ownerMsg, /bgcolor="#FFFBEB"/, 'Caja ámbar en tabla Outlook con bgcolor="#FFFBEB" para armador');
    assert.match(ownerMsg, /Aviso — Operación sin mandato adjunto verificado/, 'Texto bilateral de mandato para armador');
    assert.match(ownerMsg, /facultad para exigir respaldo adicional o rechazar la operativa/, 'Cláusula de protección para armador');

    assert.match(clientMsg, /bgcolor="#FFFBEB"/, 'Caja ámbar en tabla Outlook con bgcolor="#FFFBEB" para cargador');
    assert.match(clientMsg, /Aviso — Operación sin mandato de carga verificado/, 'Texto bilateral de mandato para cargador');
    assert.match(clientMsg, /bajo su decisión exclusiva como solicitante/, 'Cláusula de riesgo exclusiva del cargador');

    // Verificar que broker_fixtures.status permanece en 'FIXED'
    const fixAfter = (await db.query(`SELECT status FROM broker_fixtures WHERE id = 602;`)).rows[0];
    assert.equal(fixAfter.status, 'FIXED', 'Status FIXED debe preservarse intacto sin retroceso');

    // Caso B: Mandato verificado en cargo_inquiries -> NO renderiza caja ámbar
    sentHtmls = [];
    await db.query(`
      INSERT INTO cargo_inquiries (
        id, broker_fixture_id, mandate_status, mandate_proof_data
      ) VALUES (
        'inq-603', '603', 'VERIFIED', 'data:application/pdf;base64,JVBERi0xLjQ...'
      );
    `);
    await db.query(`
      INSERT INTO broker_fixtures (
        id, broker_user_id, counterparty_name, recap_owner_email, client_email,
        vessel_name, load_port, discharge_port, freight_rate_usd, status, charterer_cargo_id
      ) VALUES (
        603, 'broker-001', 'Armador Verified', 'armador3@test.com', 'cargador3@test.com',
        'M/V MEDITERRANEAN SEA', 'Valencia', 'Marsella', 22.00, 'FIXED', 'inq-603'
      );
    `);

    const reqVerified = new Request('http://localhost/api/send-cp-verification', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', 'x-role': 'BROKER' },
      body: JSON.stringify({ fixtureId: 603, target: 'BOTH' }),
    });

    const resVerified = await sendCpVerificationHandler(reqVerified, {});
    const bodyVerified = await resVerified.json();
    assert.equal(bodyVerified.mandate_verified, true);
    assert.doesNotMatch(sentHtmls[0], /bgcolor="#FFFBEB"/, 'Caja ámbar NO debe incluirse cuando mandate_verified === true');
    assert.doesNotMatch(sentHtmls[0], /Aviso — Operación sin mandato/, 'Aviso NO debe incluirse cuando mandate_verified === true');
    assert.doesNotMatch(sentHtmls[0], /JVBERi0xLjQ/, 'ZERO-LEAK: Nunca filtrar datos de archivo/hash de mandato al armador');
  } finally {
    global.fetch = originalFetch;
  }
});

test('3. GET y POST de verificación C/P en guest-recap-invite (Armador) y guest-deal-invite (Cargador)', async () => {
  const db = await setupTestDb();

  const rawOwnerToken = 'owner_cp_token_abc_123';
  const ownerTokenHash = sha256(rawOwnerToken);
  const rawChartererToken = 'charterer_cp_token_xyz_789';
  const chartererTokenHash = sha256(rawChartererToken);

  await db.query(`
    INSERT INTO guest_invites (
      id, token_hash, invite_type, expediente_id, invited_email, invited_role, status, expires_at
    ) VALUES
      (10, $1, 'RECAP_OWNER', '701', 'armador@cantabrico.com', 'OWNER', 'SENT', NOW() + INTERVAL '10 days'),
      (11, $2, 'DEAL_ROOM', '701', 'cargador@agroiberia.com', 'CHARTERER', 'SENT', NOW() + INTERVAL '10 days');
  `, [ownerTokenHash, chartererTokenHash]);

  await db.query(`
    INSERT INTO broker_fixtures (
      id, broker_user_id, counterparty_name, recap_owner_email, client_email,
      vessel_name, vessel_imo, load_port, discharge_port, laycan_start, laycan_end,
      owner_quoted_rate_usd, client_offer_rate_usd, rate_basis, status,
      blind_status, nda_unlocked_at, recap_owner_invite_id, deal_invite_id
    ) VALUES (
      701, 'broker-001', 'Cantábrico Naviera', 'armador@cantabrico.com', 'cargador@agroiberia.com',
      'M/V ATLANTIC EXPRESS', '9123456', 'Santander', 'Amberes', '2026-11-01', '2026-11-10',
      26.00, 32.50, 'PER_MT', 'ON_SUBS',
      'broker_identified_unlocked', NOW(), 10, 11
    );
  `);

  await db.query(`
    INSERT INTO fixture_recaps (
      id, fixture_id, workflow_stage, charter_party_number,
      broker_draft_json, final_recap_json
    ) VALUES (
      201, '701', 'CP_SENT_FOR_VERIFICATION', 'CP-2026-701',
      '{"freightRateUsd": 26.00, "rateBasis": "PER_MT", "freightTerms": "FIOST", "laytimeTerms": "SHINC", "demurrageRateUsd": 4800, "despatchRateUsd": 2400}'::jsonb,
      '{"freightRateUsd": 32.50, "rateBasis": "PER_MT", "terms": "FIOST"}'::jsonb
    );
  `);

  // Subtest 3a: GET /api/guest-recap-invite devuelve cp_verification con tarifa de armador ($26.00)
  const ownerGetReq = new Request(`http://localhost/api/guest-recap-invite?token=${rawOwnerToken}`);
  const ownerGetRes = await guestRecapInviteHandler(ownerGetReq, {});
  assert.equal(ownerGetRes.status, 200);
  const ownerGetData = await ownerGetRes.json();

  assert.ok(ownerGetData.cp_verification, 'Debe devolver cp_verification');
  assert.equal(ownerGetData.cp_verification.contract_ref, 'CP-2026-701');
  assert.equal(ownerGetData.cp_verification.rate_usd, 26.00, 'Tarifa propia del armador');
  assert.equal(ownerGetData.cp_verification.status, 'PENDING');
  assert.equal(ownerGetData.cp_verification.workflow_stage, 'CP_SENT_FOR_VERIFICATION');
  assert.equal(ownerGetData.cp_verification.demurrage_rate_usd, 4800, 'Resuelve demurrage configurado');
  assert.equal(ownerGetData.cp_verification.despatch_rate_usd, 2400, 'Resuelve despatch configurado');
  assert.ok(ownerGetData.cp_verification.cp_document_text && ownerGetData.cp_verification.cp_document_text.includes('GENCON'), 'Debe incluir texto C/P GENCON 94');
  assert.doesNotMatch(ownerGetData.cp_verification.cp_document_text, /cargador@agroiberia\.com/, 'ZERO-LEAK en texto C/P de armador');

  // Subtest 3b: GET /api/guest-deal-invite devuelve cp_verification con tarifa de cargador ($32.50)
  const dealGetReq = new Request(`http://localhost/api/guest-deal-invite?token=${rawChartererToken}`);
  const dealGetRes = await guestDealInviteHandler(dealGetReq, {});
  assert.equal(dealGetRes.status, 200);
  const dealGetData = await dealGetRes.json();

  assert.ok(dealGetData.cp_verification, 'Debe devolver cp_verification para cargador cuando NDA está desbloqueado');
  assert.equal(dealGetData.cp_verification.contract_ref, 'CP-2026-701');
  assert.equal(dealGetData.cp_verification.rate_usd, 32.50, 'Tarifa propia del cargador');
  assert.equal(dealGetData.cp_verification.status, 'PENDING');
  assert.equal(dealGetData.cp_verification.demurrage_rate_usd, 4800, 'Resuelve demurrage configurado para cargador');
  assert.equal(dealGetData.cp_verification.despatch_rate_usd, 2400, 'Resuelve despatch configurado para cargador');
  assert.ok(dealGetData.cp_verification.cp_document_text && dealGetData.cp_verification.cp_document_text.includes('GENCON'), 'Debe incluir texto C/P GENCON 94');
  assert.doesNotMatch(dealGetData.cp_verification.cp_document_text, /armador@cantabrico\.com/, 'ZERO-LEAK en texto C/P de cargador');

  // Subtest 3b-2: Sin demurrage configurado en borrador devuelve null y NUNCA 4500/2250
  const rawOwnerTokenNoDem = 'owner_cp_token_no_dem_999';
  const ownerTokenHashNoDem = sha256(rawOwnerTokenNoDem);
  await db.query(`
    INSERT INTO guest_invites (
      id, token_hash, invite_type, expediente_id, invited_email, invited_role, status, expires_at
    ) VALUES
      (12, $1, 'RECAP_OWNER', '702', 'armador2@cantabrico.com', 'OWNER', 'SENT', NOW() + INTERVAL '10 days');
  `, [ownerTokenHashNoDem]);

  await db.query(`
    INSERT INTO broker_fixtures (
      id, broker_user_id, counterparty_name, recap_owner_email, client_email,
      vessel_name, load_port, discharge_port, laycan_start, laycan_end,
      owner_quoted_rate_usd, status, recap_owner_invite_id
    ) VALUES (
      702, 'broker-001', 'Cantábrico 2', 'armador2@cantabrico.com', 'cargador2@agroiberia.com',
      'M/V ATLANTIC EXPRESS 2', 'Santander', 'Amberes', '2026-11-01', '2026-11-10',
      25.00, 'ON_SUBS', 12
    );
  `);

  await db.query(`
    INSERT INTO fixture_recaps (
      id, fixture_id, workflow_stage, charter_party_number,
      broker_draft_json, final_recap_json
    ) VALUES (
      202, '702', 'CP_SENT_FOR_VERIFICATION', 'CP-2026-702',
      '{"freightRateUsd": 25.00}'::jsonb,
      '{"freightRateUsd": 30.00}'::jsonb
    );
  `);

  const ownerNoDemRes = await guestRecapInviteHandler(new Request(`http://localhost/api/guest-recap-invite?token=${rawOwnerTokenNoDem}`), {});
  const ownerNoDemData = await ownerNoDemRes.json();
  assert.equal(ownerNoDemData.cp_verification.demurrage_rate_usd, null, 'Sin demurrage debe ser null');
  assert.notEqual(ownerNoDemData.cp_verification.demurrage_rate_usd, 4500, 'Sin demurrage nunca debe devolver 4500');
  assert.equal(ownerNoDemData.cp_verification.despatch_rate_usd, null, 'Sin despatch debe ser null');
  assert.notEqual(ownerNoDemData.cp_verification.despatch_rate_usd, 2250, 'Sin despatch nunca debe devolver 2250');

  // Subtest 3c: POST VERIFY_CP_OWNER con REMARKS sin notas -> 400
  const ownerRemarksReqFail = new Request('http://localhost/api/guest-recap-invite', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({
      token: rawOwnerToken,
      action: 'VERIFY_CP_OWNER',
      decision: 'REMARKS',
      notes: '',
    }),
  });
  const ownerRemarksResFail = await guestRecapInviteHandler(ownerRemarksReqFail, {});
  assert.equal(ownerRemarksResFail.status, 400, 'REMARKS sin notas debe responder 400');

  // Subtest 3d: POST VERIFY_CP_OWNER con REMARKS con notas -> 200
  const ownerRemarksReqOk = new Request('http://localhost/api/guest-recap-invite', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({
      token: rawOwnerToken,
      action: 'VERIFY_CP_OWNER',
      decision: 'REMARKS',
      notes: 'Cláusula 14 BIMCO War Risks debe ser la versión 2013.',
    }),
  });
  const ownerRemarksResOk = await guestRecapInviteHandler(ownerRemarksReqOk, {});
  assert.equal(ownerRemarksResOk.status, 200);
  const ownerRemarksData = await ownerRemarksResOk.json();
  assert.equal(ownerRemarksData.status, 'REMARKS');

  // Verificar persistencia en fixture_recaps
  const frAfterRemarks = (await db.query(`SELECT owner_cp_verified_at, owner_cp_remarks FROM fixture_recaps WHERE id = 201;`)).rows[0];
  assert.equal(frAfterRemarks.owner_cp_verified_at, null);
  assert.equal(frAfterRemarks.owner_cp_remarks, 'Cláusula 14 BIMCO War Risks debe ser la versión 2013.');

  // Subtest 3e: POST VERIFY_CP_OWNER con VERIFIED -> 200 y sella timestamp
  const ownerVerifyReq = new Request('http://localhost/api/guest-recap-invite', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({
      token: rawOwnerToken,
      action: 'VERIFY_CP_OWNER',
      decision: 'VERIFIED',
      notes: 'Aprobado sin reservas por el departamento legal.',
    }),
  });
  const ownerVerifyRes = await guestRecapInviteHandler(ownerVerifyReq, {});
  assert.equal(ownerVerifyRes.status, 200);
  const frAfterVerify = (await db.query(`SELECT owner_cp_verified_at, owner_cp_remarks FROM fixture_recaps WHERE id = 201;`)).rows[0];
  assert.ok(frAfterVerify.owner_cp_verified_at, 'Debe registrar timestamp owner_cp_verified_at');

  // Subtest 3f: POST VERIFY_CP_CHARTERER en guest-deal-invite
  // 1) REMARKS sin notas -> 400
  const chartererRemarksFail = new Request('http://localhost/api/guest-deal-invite', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({
      token: rawChartererToken,
      action: 'VERIFY_CP_CHARTERER',
      decision: 'REMARKS',
      notes: '   ',
    }),
  });
  const chFailRes = await guestDealInviteHandler(chartererRemarksFail, {});
  assert.equal(chFailRes.status, 400);

  // 2) VERIFIED -> 200 y actualiza charterer_cp_verified_at
  const chartererVerifyOk = new Request('http://localhost/api/guest-deal-invite', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({
      token: rawChartererToken,
      action: 'VERIFY_CP_CHARTERER',
      decision: 'VERIFIED',
      notes: 'Confirmado por Fletador.',
    }),
  });
  const chVerifyRes = await guestDealInviteHandler(chartererVerifyOk, {});
  assert.equal(chVerifyRes.status, 200);

  const frAfterCh = (await db.query(`SELECT charterer_cp_verified_at, charterer_cp_remarks FROM fixture_recaps WHERE id = 201;`)).rows[0];
  assert.ok(frAfterCh.charterer_cp_verified_at);
  assert.equal(frAfterCh.charterer_cp_remarks, 'Confirmado por Fletador.');

  // Subtest 3g: Token caducado -> 410 en POST
  await db.query(`UPDATE guest_invites SET expires_at = NOW() - INTERVAL '1 day' WHERE id = 10;`);
  const expReq = new Request('http://localhost/api/guest-recap-invite', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({
      token: rawOwnerToken,
      action: 'VERIFY_CP_OWNER',
      decision: 'VERIFIED',
    }),
  });
  const expRes = await guestRecapInviteHandler(expReq, {});
  assert.equal(expRes.status, 410, 'Token caducado en POST debe responder 410');
});

test('4. Empaquetado zipFunction sobre send-cp-verification.ts, guest-deal-invite.ts y guest-recap-invite.ts devuelve routes: []', async () => {
  const { zipFunction } = await import('/opt/buildhome/node-deps/node_modules/@netlify/zip-it-and-ship-it/dist/main.js');

  const zipResult = await zipFunction('netlify/functions/send-cp-verification.ts', '/tmp/fn-test-cp');
  assert.ok(Array.isArray(zipResult.routes));
  assert.equal(zipResult.routes.length, 0, 'send-cp-verification no debe exportar export const config con routes');

  const zipDeal = await zipFunction('netlify/functions/guest-deal-invite.ts', '/tmp/fn-test-deal');
  assert.ok(Array.isArray(zipDeal.routes));
  assert.equal(zipDeal.routes.length, 0, 'guest-deal-invite no debe exportar export const config con routes');

  const zipRecap = await zipFunction('netlify/functions/guest-recap-invite.ts', '/tmp/fn-test-recap');
  assert.ok(Array.isArray(zipRecap.routes));
  assert.equal(zipRecap.routes.length, 0, 'guest-recap-invite no debe exportar export const config con routes');
});

test('5. send-cp-verification resuelve laycan desde open_cargoes cuando laycan_start/end son nulos', async () => {
  const db = await setupTestDb();

  await db.query(`
    INSERT INTO open_cargoes (
      id, commodity, tonnage, pol_name, pod_name, laycan_from, laycan_to
    ) VALUES (
      '888', 'Mineral de Hierro', 45000, 'Tubarao', 'Qingdao', '2026-12-28', '2027-01-01'
    );
  `);

  await db.query(`
    INSERT INTO broker_fixtures (
      id, broker_user_id, counterparty_name, recap_owner_email, client_email,
      vessel_name, load_port, discharge_port, freight_rate_usd, status, charterer_cargo_id
    ) VALUES (
      604, 'broker-001', 'Armador Minero', 'armador-min@test.com', 'cargador-min@test.com',
      'M/V IRON ORE CARRIER', 'Tubarao', 'Qingdao', 19.50, 'ON_SUBS', 'CRG-888'
    );
  `);

  const originalFetch = global.fetch;
  const emails = [];
  global.fetch = async (url, options = {}) => {
    if (String(url).includes('api.resend.com/emails')) {
      const p = JSON.parse(options.body);
      emails.push(p);
      return {
        ok: true,
        status: 200,
        json: async () => ({ id: 'ok' }),
        text: async () => JSON.stringify({ id: 'ok' }),
      };
    }
    return originalFetch(url, options);
  };

  try {
    const req = new Request('http://localhost/api/send-cp-verification', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', 'x-role': 'BROKER' },
      body: JSON.stringify({ fixtureId: 604, target: 'BOTH' }),
    });

    const res = await sendCpVerificationHandler(req, {});
    assert.equal(res.status, 200);
    assert.equal(emails.length, 2);

    for (const em of emails) {
      assert.match(em.html, /2026-12-28 - 2027-01-01/, 'Debe resolver el laycan real de open_cargoes');
      assert.doesNotMatch(em.html, /A convenir/, 'No debe mostrar A convenir si está en open_cargoes');
    }
  } finally {
    global.fetch = originalFetch;
  }
});
