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

const guestPdaInviteModule = loadTs('./netlify/functions/guest-pda-invite.ts');
const guestPdaInviteHandler = guestPdaInviteModule.default;

const guestDealInviteModule = loadTs('./netlify/functions/guest-deal-invite.ts');
const guestDealInviteHandler = guestDealInviteModule.default;

const guestRecapInviteModule = loadTs('./netlify/functions/guest-recap-invite.ts');
const guestRecapInviteHandler = guestRecapInviteModule.default;

const brokerFixturesModule = loadTs('./netlify/functions/broker-fixtures.ts');
const brokerFixturesHandler = brokerFixturesModule.default;

const ownerAuthModule = loadTs('./netlify/functions/owner-auth.ts');
const ownerAuthHandler = ownerAuthModule.default;

function sha256(str) {
  return crypto.createHash('sha256').update(String(str || '').trim()).digest('hex');
}

async function setupTestDb() {
  const pglite = new PGlite();

  await pglite.exec(`
    CREATE TABLE organizations (
      id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
      name text NOT NULL,
      org_type text NOT NULL,
      subscription_status text NOT NULL DEFAULT 'TRIAL',
      vetting_status text NOT NULL DEFAULT 'PENDING',
      trial_ends_at timestamptz NOT NULL DEFAULT NOW() + INTERVAL '14 days'
    );

    CREATE TABLE users (
      id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
      organization_id uuid REFERENCES organizations(id),
      email text NOT NULL,
      password_hash text NOT NULL,
      full_name text NOT NULL,
      role text NOT NULL,
      is_active boolean NOT NULL DEFAULT true
    );

    CREATE TABLE guest_invites (
      id serial PRIMARY KEY,
      token_hash text NOT NULL,
      invite_type text NOT NULL CHECK (invite_type IN ('SUBMIT_CARGO', 'QUOTE_CARGO', 'DEAL_ROOM', 'RECAP_OWNER', 'PDA_REQUEST')),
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

    CREATE TABLE broker_fixtures (
      id serial PRIMARY KEY,
      broker_user_id text NOT NULL,
      cargo_route_id text,
      company_id bigint,
      counterparty_name text NOT NULL,
      counterparty_email text,
      client_name text,
      client_email text,
      client_is_registered boolean DEFAULT false,
      charterer_email text,
      charterer_name text,
      recap_owner_email text,
      owner_email text,
      final_recap_email text,
      vessel_name text,
      linked_vessel_name text,
      vessel_imo text,
      linked_vessel_imo text,
      load_port text NOT NULL,
      discharge_port text NOT NULL,
      cargo_type text,
      quantity_mt numeric,
      freight_rate_usd numeric,
      freight_rate numeric,
      rate_basis text DEFAULT 'PER_MT',
      commission_pct numeric DEFAULT 1.25,
      status text DEFAULT 'OPEN',
      owner_recap_status text DEFAULT 'PENDING',
      owner_recap_notes text,
      owner_recap_responded_at timestamptz,
      timeline_events_json jsonb DEFAULT '[]'::jsonb,
      charterer_cargo_id text,
      deal_invite_id integer,
      recap_owner_invite_id integer,
      created_at timestamptz NOT NULL DEFAULT NOW(),
      updated_at timestamptz NOT NULL DEFAULT NOW()
    );

    CREATE TABLE cargo_inquiries (
      id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
      position_id uuid,
      owner_org_id uuid,
      charterer_org_id uuid,
      broker_fixture_id text,
      pol_name text,
      pod_name text,
      cargo_product text,
      cargo_qty_mt numeric,
      client_email text,
      status text DEFAULT 'PENDING',
      mandate_status text DEFAULT 'PENDING',
      mandate_proof_data text,
      mandate_proof_name text,
      mandate_doc_sha256 text,
      created_at timestamptz NOT NULL DEFAULT NOW(),
      updated_at timestamptz NOT NULL DEFAULT NOW()
    );

    CREATE TABLE open_cargoes (
      id serial PRIMARY KEY,
      invite_id integer,
      commodity text,
      tonnage numeric,
      pol_name text,
      pod_name text,
      status text DEFAULT 'OPEN'
    );

    CREATE TABLE charter_dossiers (
      id serial PRIMARY KEY,
      reference text
    );

    CREATE TABLE fixture_recaps (
      id serial PRIMARY KEY,
      fixture_id text NOT NULL,
      workflow_stage text DEFAULT 'DRAFT',
      version integer DEFAULT 1,
      recap_text text,
      broker_draft_json jsonb,
      owner_proposal_json jsonb,
      owner_proposed_at timestamptz,
      owner_cp_verified_at timestamptz,
      owner_cp_remarks text,
      charterer_cp_verified_at timestamptz,
      charterer_cp_remarks text,
      created_at timestamptz NOT NULL DEFAULT NOW(),
      updated_at timestamptz NOT NULL DEFAULT NOW()
    );
  `);

  setTestPool(pglite);
  return pglite;
}

// -----------------------------------------------------------------------------
// TEST 1: POST /api/guest-pda-invite (SUBMIT_PDA) emite PDA_SUBMITTED a DataBridge
// -----------------------------------------------------------------------------
test('1. POST /api/guest-pda-invite envía PDA_SUBMITTED a DataBridge con has_pdf, response_hours y x-api-key', async () => {
  const db = await setupTestDb();
  process.env.DATABRIDGE_API_URL = 'https://mock-databridge.test';
  process.env.DATABRIDGE_INTERNAL_API_KEY = 'test-secret-databridge-key';

  const rawToken = 'test_token_pda_pda_11111111111111111111111111111111';
  const tokenHash = sha256(rawToken);

  const fixRes = await db.query(`
    INSERT INTO broker_fixtures (
      broker_user_id, counterparty_name, load_port, discharge_port, cargo_type, quantity_mt,
      timeline_events_json
    ) VALUES (
      'broker_99', 'Cargador Test', 'Algeciras', 'Rotterdam', 'Steel Coils', 12000,
      $1::jsonb
    ) RETURNING id;
  `, [JSON.stringify([
    {
      type: 'PDA_INVITE_SENT',
      at: new Date(Date.now() - 3600 * 1000 * 3).toISOString(),
      agency_email: 'agencia@algeciras.com',
      port: 'Algeciras',
      port_role: 'POL',
    }
  ])]);
  const fixtureId = fixRes.rows[0].id;

  await db.query(`
    INSERT INTO guest_invites (
      token_hash, invite_type, expediente_id, company_id, company_name, invited_email,
      invited_role, protect_agency_nomination, max_uses, use_count, status, expires_at, created_at
    ) VALUES (
      $1, 'PDA_REQUEST', $2, 45, 'Marítima del Estrecho S.L.', 'agencia@algeciras.com',
      'AGENT', true, 10, 0, 'SENT', NOW() + INTERVAL '2 days', NOW() - INTERVAL '3 hours'
    );
  `, [tokenHash, String(fixtureId)]);

  const calls = [];
  const originalFetch = globalThis.fetch;
  globalThis.fetch = async (url, opts) => {
    calls.push({ url: String(url), opts, body: JSON.parse(opts.body || '{}') });
    return {
      status: 200,
      ok: true,
      json: async () => ({
        ok: true,
        data: {
          company_id: 'COMP-45',
          trust_rating: 4.8,
          verification_tier: 'VERIFIED_AGENT',
          verified_events_count: 14,
        },
      }),
    };
  };

  try {
    const fakePdf = Buffer.from('%PDF-1.4 Fake PDF Content');
    const pdfDataUrl = `data:application/pdf;base64,${fakePdf.toString('base64')}`;

    const req = new Request('http://localhost/api/guest-pda-invite', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        token: rawToken,
        action: 'SUBMIT_PDA',
        agency_name: 'Marítima del Estrecho S.L.',
        contact_name: 'Juan Pérez',
        contact_phone: '+34 956 123 456',
        office_address: 'Muelle Isla Verde, Algeciras',
        website: 'https://maritimaestrecho.com',
        port_base: 'Algeciras',
        total_pda_usd: 12500,
        currency: 'USD',
        estimated_turnaround_days: 2.5,
        pdf_file_name: 'PDA_Algeciras_Estimada.pdf',
        pdf_mime_type: 'application/pdf',
        pdf_data_url: pdfDataUrl,
      }),
    });

    const res = await guestPdaInviteHandler(req, {});
    assert.equal(res.status, 200);
    const body = await res.json();
    assert.equal(body.ok, true);

    // Validar llamada a DataBridge
    assert.equal(calls.length, 1, 'Debe haber llamado a DataBridge una vez');
    const call = calls[0];
    assert.equal(call.url, 'https://mock-databridge.test/api/reputation-events');
    assert.equal(call.opts.headers['x-api-key'], 'test-secret-databridge-key');
    assert.equal(call.body.source_app, 'SEACHARTER');
    assert.equal(call.body.event_type, 'PDA_SUBMITTED');
    assert.equal(call.body.role, 'AGENT');
    assert.equal(call.body.expediente_ref, `OFF-${fixtureId}`);
    assert.equal(call.body.company_id, '45');
    assert.equal(call.body.email, 'agencia@algeciras.com');
    assert.equal(call.body.company_name, 'Marítima del Estrecho S.L.');
    assert.equal(call.body.contact_name, 'Juan Pérez');
    assert.equal(call.body.metadata.has_pdf, true);
    assert.equal(call.body.metadata.port, 'Algeciras');
    assert.equal(call.body.metadata.port_role, 'POL');
    assert.ok(call.body.metadata.response_hours >= 0);

    // Validar que se guardó databridge_trust_rating en broker_fixtures timeline
    const checkDb = await db.query(`SELECT timeline_events_json FROM broker_fixtures WHERE id = $1;`, [fixtureId]);
    const events = checkDb.rows[0].timeline_events_json;
    const lastEvent = events[events.length - 1];
    assert.equal(lastEvent.type, 'PDA_QUOTE_SUBMITTED');
    assert.equal(lastEvent.databridge_trust_rating, 4.8);
    assert.equal(lastEvent.databridge_verification_tier, 'VERIFIED_AGENT');
  } finally {
    globalThis.fetch = originalFetch;
  }
});

// -----------------------------------------------------------------------------
// TEST 2: POST UPLOAD_MANDATE (deal-invite y broker-fixtures) y owner-auth register
// -----------------------------------------------------------------------------
test('2. UPLOAD_MANDATE envía MANDATE_VERIFIED y owner-auth register envía ACCOUNT_REGISTERED', async () => {
  const db = await setupTestDb();
  process.env.DATABRIDGE_API_URL = 'https://mock-databridge.test';
  process.env.DATABRIDGE_INTERNAL_API_KEY = 'test-secret-databridge-key';

  const calls = [];
  const originalFetch = globalThis.fetch;
  globalThis.fetch = async (url, opts) => {
    calls.push({ url: String(url), opts, body: JSON.parse(opts.body || '{}') });
    return {
      status: 200,
      ok: true,
      json: async () => ({ ok: true, data: { synced: true } }),
    };
  };

  try {
    // 2.1 UPLOAD_MANDATE en guest-deal-invite
    const rawDealToken = 'test_deal_token_mandate_2222222222222222222222';
    const dealTokenHash = sha256(rawDealToken);

    const fixRes = await db.query(`
      INSERT INTO broker_fixtures (
        broker_user_id, counterparty_name, client_name, client_email, load_port, discharge_port
      ) VALUES (
        'broker_1', 'Cargador Mandato', 'Cargador Mandato S.A.', 'charterer@mandato.com', 'Valencia', 'Génova'
      ) RETURNING id;
    `);
    const fixtureId = fixRes.rows[0].id;

    await db.query(`
      INSERT INTO guest_invites (
        token_hash, invite_type, expediente_id, company_name, invited_email,
        invited_role, status, expires_at
      ) VALUES (
        $1, 'DEAL_ROOM', $2, 'Cargador Mandato S.A.', 'charterer@mandato.com',
        'CHARTERER', 'SENT', NOW() + INTERVAL '2 days'
      );
    `, [dealTokenHash, String(fixtureId)]);

    const fakePdf = Buffer.from('%PDF-1.4 Fake Mandate Document');
    const pdfDataUrl = `data:application/pdf;base64,${fakePdf.toString('base64')}`;

    const dealReq = new Request('http://localhost/api/guest-deal-invite', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        token: rawDealToken,
        action: 'UPLOAD_MANDATE',
        file_name: 'Mandato_Comercial_Firmado.pdf',
        mime_type: 'application/pdf',
        data_url: pdfDataUrl,
      }),
    });

    const dealRes = await guestDealInviteHandler(dealReq, {});
    assert.equal(dealRes.status, 200);
    const dealBody = await dealRes.json();
    assert.equal(dealBody.ok, true);

    const mandateCall = calls.find((c) => c.body.event_type === 'MANDATE_VERIFIED');
    assert.ok(mandateCall, 'Debe emitir MANDATE_VERIFIED a DataBridge');
    assert.equal(mandateCall.body.role, 'CHARTERER');
    assert.equal(mandateCall.body.expediente_ref, `OFF-${fixtureId}`);
    assert.equal(mandateCall.body.email, 'charterer@mandato.com');
    assert.equal(mandateCall.body.company_name, 'Cargador Mandato S.A.');
    assert.equal(mandateCall.body.metadata.mandate_verified, true);

    // 2.2 Registro de usuario en owner-auth
    const regReq = new Request('http://localhost/api/owner-auth/register?ref=OFF-' + fixtureId, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        email: 'charterer@mandato.com',
        password: 'SecurePassword123!',
        role: 'CHARTERER',
        full_name: 'Carlos Fletador',
        company_name: 'Cargador Mandato S.A.',
      }),
    });

    const regRes = await ownerAuthHandler(regReq, {});
    assert.equal(regRes.status, 200);
    const regBody = await regRes.json();
    assert.equal(regBody.success, true);

    const regCall = calls.find((c) => c.body.event_type === 'ACCOUNT_REGISTERED');
    assert.ok(regCall, 'Debe emitir ACCOUNT_REGISTERED a DataBridge');
    assert.equal(regCall.body.role, 'CHARTERER');
    assert.equal(regCall.body.email, 'charterer@mandato.com');
    assert.equal(regCall.body.company_name, 'Cargador Mandato S.A.');
    assert.equal(regCall.body.contact_name, 'Carlos Fletador');
    assert.equal(regCall.body.expediente_ref, `OFF-${fixtureId}`);
  } finally {
    globalThis.fetch = originalFetch;
  }
});

// -----------------------------------------------------------------------------
// TEST 3: POST guest-recap-invite: CONFIRM_NOMINATION y VERIFY_CP_OWNER
// -----------------------------------------------------------------------------
test('3. POST /api/guest-recap-invite envía VESSEL_NOMINATED y CP_VERIFIED', async () => {
  const db = await setupTestDb();
  process.env.DATABRIDGE_API_URL = 'https://mock-databridge.test';
  process.env.DATABRIDGE_INTERNAL_API_KEY = 'test-secret-databridge-key';

  const rawRecapToken = 'test_recap_token_events_333333333333333333333333';
  const recapTokenHash = sha256(rawRecapToken);

  const fixRes = await db.query(`
    INSERT INTO broker_fixtures (
      broker_user_id, counterparty_name, load_port, discharge_port
    ) VALUES (
      'broker_recap', 'Armador Atlántico', 'Bilbao', 'Rotterdam'
    ) RETURNING id;
  `);
  const fixtureId = fixRes.rows[0].id;

  await db.query(`
    INSERT INTO guest_invites (
      token_hash, invite_type, expediente_id, company_name, invited_email,
      invited_role, status, expires_at
    ) VALUES (
      $1, 'RECAP_OWNER', $2, 'Naviera del Norte', 'armador@navieranorte.com',
      'OWNER', 'SENT', NOW() + INTERVAL '2 days'
    );
  `, [recapTokenHash, String(fixtureId)]);

  const calls = [];
  const originalFetch = globalThis.fetch;
  globalThis.fetch = async (url, opts) => {
    calls.push({ url: String(url), opts, body: JSON.parse(opts.body || '{}') });
    return {
      status: 200,
      ok: true,
      json: async () => ({ ok: true, data: { synced: true } }),
    };
  };

  try {
    // 3.1 CONFIRM_NOMINATION
    const nomReq = new Request('http://localhost/api/guest-recap-invite', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        token: rawRecapToken,
        action: 'CONFIRM_NOMINATION',
        vessel_name: 'M/V ATLANTIC VOYAGER',
        vessel_imo: '9123456',
        eta_pol: '2026-12-30',
      }),
    });

    const nomRes = await guestRecapInviteHandler(nomReq, {});
    assert.equal(nomRes.status, 200);

    const nomCall = calls.find((c) => c.body.event_type === 'VESSEL_NOMINATED');
    assert.ok(nomCall, 'Debe emitir VESSEL_NOMINATED');
    assert.equal(nomCall.body.role, 'OWNER');
    assert.equal(nomCall.body.expediente_ref, `OFF-${fixtureId}`);
    assert.equal(nomCall.body.email, 'armador@navieranorte.com');
    assert.equal(nomCall.body.company_name, 'Naviera del Norte');

    // 3.2 VERIFY_CP_OWNER
    const cpReq = new Request('http://localhost/api/guest-recap-invite', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        token: rawRecapToken,
        action: 'VERIFY_CP_OWNER',
        decision: 'VERIFIED',
      }),
    });

    const cpRes = await guestRecapInviteHandler(cpReq, {});
    assert.equal(cpRes.status, 200);

    const cpCall = calls.find((c) => c.body.event_type === 'CP_VERIFIED');
    assert.ok(cpCall, 'Debe emitir CP_VERIFIED');
    assert.equal(cpCall.body.role, 'OWNER');
    assert.equal(cpCall.body.expediente_ref, `OFF-${fixtureId}`);
    assert.equal(cpCall.body.email, 'armador@navieranorte.com');
    assert.equal(cpCall.body.company_name, 'Naviera del Norte');
  } finally {
    globalThis.fetch = originalFetch;
  }
});

// -----------------------------------------------------------------------------
// TEST 4: Resiliencia Total: error 500 o caída de red de DataBridge no rompe SeaCharter
// -----------------------------------------------------------------------------
test('4. Resiliencia Total: Si DataBridge devuelve 500 o falla la red, SeaCharter responde 200 OK', async () => {
  const db = await setupTestDb();
  process.env.DATABRIDGE_API_URL = 'https://mock-databridge.test';

  const rawToken = 'test_token_pda_resilience_4444444444444444444444444';
  const tokenHash = sha256(rawToken);

  const fixRes = await db.query(`
    INSERT INTO broker_fixtures (
      broker_user_id, counterparty_name, load_port, discharge_port
    ) VALUES (
      'broker_fail', 'Test Fixture', 'Santander', 'Amberes'
    ) RETURNING id;
  `);
  const fixtureId = fixRes.rows[0].id;

  await db.query(`
    INSERT INTO guest_invites (
      token_hash, invite_type, expediente_id, company_name, invited_email,
      invited_role, status, expires_at
    ) VALUES (
      $1, 'PDA_REQUEST', $2, 'Agencia Resiliente', 'ops@resiliente.com',
      'AGENT', 'SENT', NOW() + INTERVAL '2 days'
    );
  `, [tokenHash, String(fixtureId)]);

  const originalFetch = globalThis.fetch;
  // Simular caída completa de DataBridge (HTTP 500 o error de red)
  globalThis.fetch = async () => {
    throw new Error('DataBridge Service Unavailable (Connection Refused)');
  };

  try {
    const req = new Request('http://localhost/api/guest-pda-invite', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        token: rawToken,
        action: 'SUBMIT_PDA',
        agency_name: 'Agencia Resiliente',
        total_pda_usd: 8500,
      }),
    });

    const res = await guestPdaInviteHandler(req, {});
    assert.equal(res.status, 200, 'Debe responder 200 OK aunque DataBridge esté caído');
    const body = await res.json();
    assert.equal(body.ok, true);

    // Verificar que la PDA sí se guardó en Neon/PGlite
    const checkDb = await db.query(`SELECT timeline_events_json FROM broker_fixtures WHERE id = $1;`, [fixtureId]);
    assert.equal(checkDb.rows[0].timeline_events_json.length, 1);
    assert.equal(checkDb.rows[0].timeline_events_json[0].total_pda_usd, 8500);
  } finally {
    globalThis.fetch = originalFetch;
  }
});

// -----------------------------------------------------------------------------
// TEST 5: Zero-Leak en GET: counterparty_trust expone rating sin PII
// -----------------------------------------------------------------------------
test('5. Zero-Leak en GET /api/guest-recap-invite y GET /api/guest-deal-invite expone únicamente counterparty_trust sin PII', async () => {
  const db = await setupTestDb();
  process.env.DATABRIDGE_API_URL = 'https://mock-databridge.test';

  const originalFetch = globalThis.fetch;
  globalThis.fetch = async (url) => {
    const urlStr = String(url);
    if (urlStr.includes('/api/reputation-summary')) {
      return {
        status: 200,
        ok: true,
        json: async () => ({
          ok: true,
          data: {
            trust_rating: 4.9,
            verification_tier: 'TOP_TIER_CHARTERER',
            verified_events_count: 28,
            last_activity_at: '2026-12-20T10:00:00Z',
            // Simular que DataBridge devolviera datos privados que deben ser filtrados:
            company_name: 'EMPRESA PRIVADA CONFIDENCIAL',
            email: 'secret@private.com',
          },
        }),
      };
    }
    return { status: 404, ok: false };
  };

  try {
    // 5.1 GET /api/guest-recap-invite (Armador consulta y recibe confianza del cargador)
    const rawRecapToken = 'recap_token_zl_5555555555555555555555555555';
    const recapTokenHash = sha256(rawRecapToken);

    const fixRes = await db.query(`
      INSERT INTO broker_fixtures (
        broker_user_id, counterparty_name, client_name, client_email, final_recap_email,
        load_port, discharge_port, cargo_type, quantity_mt, freight_rate_usd
      ) VALUES (
        'broker_zl', 'Cargador Secreto S.A.', 'Cargador Secreto S.A.', 'secret@cargador.com', 'secret@cargador.com',
        'Tarragona', 'Salerno', 'Fertilizantes', 5000, 32.5
      ) RETURNING id;
    `);
    const fixtureId = fixRes.rows[0].id;

    await db.query(`
      INSERT INTO guest_invites (
        token_hash, invite_type, expediente_id, company_name, invited_email,
        invited_role, status, expires_at
      ) VALUES (
        $1, 'RECAP_OWNER', $2, 'Armador ZL', 'armador@zl.com',
        'OWNER', 'SENT', NOW() + INTERVAL '2 days'
      );
    `, [recapTokenHash, String(fixtureId)]);

    const recapReq = new Request(`http://localhost/api/guest-recap-invite?token=${rawRecapToken}`, {
      method: 'GET',
    });

    const recapRes = await guestRecapInviteHandler(recapReq, {});
    assert.equal(recapRes.status, 200);
    const recapData = await recapRes.json();

    assert.equal(recapData.ok, true);
    assert.ok(recapData.counterparty_trust, 'Debe incluir counterparty_trust');
    assert.equal(recapData.counterparty_trust.trust_rating, 4.9);
    assert.equal(recapData.counterparty_trust.verification_tier, 'TOP_TIER_CHARTERER');
    assert.equal(recapData.counterparty_trust.verified_events_count, 28);

    // Verificación estricta Zero-Leak: no debe filtrarse el nombre ni el email del cargador
    const recapStr = JSON.stringify(recapData);
    assert.equal(recapStr.includes('secret@cargador.com'), false, 'NO debe filtrar email del cargador');
    assert.equal(recapStr.includes('Cargador Secreto S.A.'), false, 'NO debe filtrar nombre de empresa del cargador');
    assert.equal(recapData.counterparty_trust.company_name, undefined, 'counterparty_trust NO debe contener company_name');
    assert.equal(recapData.counterparty_trust.email, undefined, 'counterparty_trust NO debe contener email');

    // 5.2 GET /api/guest-deal-invite (Cargador consulta y recibe confianza del armador)
    const rawDealToken = 'deal_token_zl_666666666666666666666666666';
    const dealTokenHash = sha256(rawDealToken);

    await db.query(`
      UPDATE broker_fixtures
      SET recap_owner_email = 'armador.confidencial@fleet.com'
      WHERE id = $1;
    `, [fixtureId]);

    await db.query(`
      INSERT INTO guest_invites (
        token_hash, invite_type, expediente_id, company_name, invited_email,
        invited_role, status, expires_at
      ) VALUES (
        $1, 'DEAL_ROOM', $2, 'Cargador ZL', 'cargador@zl.com',
        'CHARTERER', 'SENT', NOW() + INTERVAL '2 days'
      );
    `, [dealTokenHash, String(fixtureId)]);

    const dealReq = new Request(`http://localhost/api/guest-deal-invite?token=${rawDealToken}`, {
      method: 'GET',
    });

    const dealRes = await guestDealInviteHandler(dealReq, {});
    assert.equal(dealRes.status, 200);
    const dealData = await dealRes.json();

    assert.equal(dealData.ok, true);
    assert.ok(dealData.counterparty_trust, 'Debe incluir counterparty_trust');
    assert.equal(dealData.counterparty_trust.trust_rating, 4.9);
    assert.equal(dealData.counterparty_trust.verification_tier, 'TOP_TIER_CHARTERER');

    const dealStr = JSON.stringify(dealData);
    assert.equal(dealStr.includes('armador.confidencial@fleet.com'), false, 'NO debe filtrar email del armador antes de NDA');
  } finally {
    globalThis.fetch = originalFetch;
  }
});

// -----------------------------------------------------------------------------
// TEST 6: zipFunction confirma routes: [] en todas las funciones serverless tocadas
// -----------------------------------------------------------------------------
test('6. zipFunction confirma routes: [] en todas las funciones serverless tocadas', async () => {
  const { zipFunction } = await import('/opt/buildhome/node-deps/node_modules/@netlify/zip-it-and-ship-it/dist/main.js');

  const filesToVerify = [
    'netlify/functions/guest-pda-invite.ts',
    'netlify/functions/guest-deal-invite.ts',
    'netlify/functions/guest-recap-invite.ts',
    'netlify/functions/broker-fixtures.ts',
    'netlify/functions/owner-auth.ts',
    'netlify/functions/guest-quote-invite.ts',
    'netlify/functions/guest-cargo-invite.ts',
  ];

  for (const file of filesToVerify) {
    const tmpDest = `/tmp/fn-zip-${path.basename(file, '.ts')}`;
    const res = await zipFunction(file, tmpDest);
    assert.ok(Array.isArray(res.routes), `${file} debe tener array routes`);
    assert.equal(res.routes.length, 0, `${file} NO debe exportar export const config con routes`);
  }
});
