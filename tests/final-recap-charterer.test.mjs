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

const sendFinalRecapModule = loadTs('./netlify/functions/send-final-recap.ts');
const sendFinalRecapHandler = sendFinalRecapModule.default;

const guestDealInviteModule = loadTs('./netlify/functions/guest-deal-invite.ts');
const guestDealInviteHandler = guestDealInviteModule.default;

const brokerFixturesModule = loadTs('./netlify/functions/broker-fixtures.ts');
const brokerFixturesHandler = brokerFixturesModule.default;

const { buildNegotiationChecklist } = await import('../src/utils/negotiationChecklist.mjs');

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
      timeline_events_json jsonb DEFAULT '[]'::jsonb,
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
      recap_text text,
      broker_draft_json jsonb,
      owner_proposal_json jsonb,
      final_recap_json jsonb,
      charterer_cp_remarks text,
      charterer_accepted_at timestamptz,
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
      id serial PRIMARY KEY,
      commodity text,
      tonnage numeric,
      pol_name text,
      pod_name text,
      laycan_from date,
      laycan_to date,
      terms text,
      load_rate numeric,
      discharge_rate numeric,
      invite_id integer,
      created_at timestamptz DEFAULT NOW()
    );
  `);

  setTestPool(pglite);
  return pglite;
}

test('1. POST /api/send-final-recap con cargador invitado crea token DEAL_ROOM, botón Outlook, buque nominado y ZERO-LEAK', async () => {
  const db = await setupTestDb();

  // Insert broker user
  await db.query(`
    INSERT INTO users (id, email, full_name, role, is_active)
    VALUES ('broker-901', 'broker.final@seacharter.com', 'Roberto Bróker', 'BROKER', true);
  `);

  // Insert fixture in ON_SUBS with client email and secret owner quote
  await db.query(`
    INSERT INTO broker_fixtures (
      id, broker_user_id, counterparty_name, counterparty_email, owner_email,
      vessel_name, vessel_imo, load_port, discharge_port, cargo_type, quantity_mt,
      laycan_start, laycan_end, freight_rate_usd, owner_quoted_rate_usd, client_offer_rate_usd,
      rate_basis, status, blind_status, client_email, client_name
    ) VALUES (
      401, 'broker-901', 'Armador Secreto SA', 'secret.owner@naviera.com', 'secret.owner@naviera.com',
      'MV Mediterranean Star', '9456123', 'Sagunto', 'Casablanca', 'Clinker en granel', 12000,
      '2026-11-01', '2026-11-10', 28.50, 24.00, 28.50,
      'PER_MT', 'ON_SUBS', 'broker_identified_unlocked', 'fletador.agricola@cargador.com', 'Agrícola del Mediterráneo SL'
    );
  `);

  await db.query(`
    INSERT INTO fixture_recaps (
      fixture_id, workflow_stage, recap_text, final_recap_json
    ) VALUES (
      '401', 'OWNER_RECAP_PROPOSED', 'Borrador acordado',
      '{"vesselName": "MV Mediterranean Star", "vesselImo": "9456123", "rateUsd": 28.50}'::jsonb
    );
  `);

  let capturedResendPayload = null;
  const originalFetch = global.fetch;
  global.fetch = async (url, options) => {
    if (String(url).includes('api.resend.com')) {
      capturedResendPayload = JSON.parse(options.body);
      return new Response(JSON.stringify({ id: 'msg_final_recap_401' }), {
        status: 200,
        headers: { 'Content-Type': 'application/json' },
      });
    }
    return originalFetch(url, options);
  };

  process.env.RESEND_API_KEY = 're_mock_final_recap_key';

  try {
    const req = new Request('http://localhost/api/send-final-recap', {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        'x-role': 'BROKER',
        'x-user-id': 'broker-901',
      },
      body: JSON.stringify({
        fixtureId: 401,
        recapNotes: 'Favor confirmar antes de las 18:00 LT para emitir la Charter Party formal.',
      }),
    });

    const res = await sendFinalRecapHandler(req, {});
    assert.equal(res.status, 200);
    const data = await res.json();
    assert.equal(data.ok, true);
    assert.equal(data.email_sent, true);
    assert.equal(data.is_registered, false);
    assert.equal(data.client_email, 'fletador.agricola@cargador.com');
    assert.ok(data.cta_url.includes('/deal-invite?token='));

    // Check token in guest_invites
    const invRows = (await db.query(`SELECT * FROM guest_invites WHERE invite_type = 'DEAL_ROOM' ORDER BY id DESC;`)).rows;
    assert.equal(invRows.length, 1);
    const invite = invRows[0];
    assert.equal(invite.invited_role, 'CHARTERER');
    assert.equal(invite.invited_email, 'fletador.agricola@cargador.com');
    assert.equal(invite.expediente_id, '401');
    assert.equal(invite.max_uses, 100);
    assert.equal(invite.use_count, 0);
    assert.equal(invite.status, 'SENT');

    // Check broker_fixtures updated
    const fixRow = (await db.query(`SELECT * FROM broker_fixtures WHERE id = 401;`)).rows[0];
    assert.ok(fixRow.final_recap_sent_at);
    assert.equal(fixRow.final_recap_email, 'fletador.agricola@cargador.com');
    assert.equal(fixRow.charterer_recap_status, 'PENDING');
    assert.equal(fixRow.deal_invite_id, invite.id);

    // Check timeline event
    const events = fixRow.timeline_events_json;
    const sentEvent = events.find(e => e.type === 'FINAL_RECAP_SENT_TO_CHARTERER');
    assert.ok(sentEvent);
    assert.equal(sentEvent.client_email, 'fletador.agricola@cargador.com');
    assert.equal(sentEvent.vessel_name, 'MV Mediterranean Star');

    // Check fixture_recaps workflow_stage updated
    const frRow = (await db.query(`SELECT * FROM fixture_recaps WHERE fixture_id = '401';`)).rows[0];
    assert.equal(frRow.workflow_stage, 'FINAL_RECAP_SENT_TO_CHARTERER');
    assert.ok(frRow.sent_to_charterer_at);

    // Validate Resend HTML email
    assert.ok(capturedResendPayload);
    const html = capturedResendPayload.html;

    // Outlook button table
    assert.match(html, /<td[^>]*bgcolor="#047857"[^>]*style="[^"]*background-color:\s*#047857;[^"]*border-radius:\s*8px;[^"]*padding:\s*14px 28px;[^"]*"/i);
    assert.match(html, /Revisar Recap Definitivo y Confirmar Cierre/);

    // Buque nominado y su IMO visibles para el cargador
    assert.match(html, /MV Mediterranean Star/);
    assert.match(html, /9456123/);

    // ZERO-LEAK GUARANTEE LADO CARGADOR: PROHIBIDO exponer owner email, counterparty email, o tarifa interna del armador ($24.00)
    assert.doesNotMatch(html, /secret\.owner@naviera\.com/);
    assert.doesNotMatch(html, /\$24\.00/);
    assert.match(html, /\$28\.50/);
  } finally {
    global.fetch = originalFetch;
  }
});

test('2. POST /api/send-final-recap con cargador registrado en users genera enlace de plataforma', async () => {
  const db = await setupTestDb();

  // Insert registered charterer user
  await db.query(`
    INSERT INTO users (id, email, full_name, role, is_active)
    VALUES ('charterer-55', 'fletador.pro@tradingcorp.com', 'Elena Fletamentos', 'CHARTERER', true);
  `);

  await db.query(`
    INSERT INTO broker_fixtures (
      id, broker_user_id, counterparty_name, load_port, discharge_port,
      freight_rate_usd, client_offer_rate_usd, client_email, client_name, status
    ) VALUES (
      402, 'broker-901', 'Armador Bilbao', 'Bilbao', 'Rotterdam',
      32.00, 32.00, 'fletador.pro@tradingcorp.com', 'Elena Fletamentos', 'ON_SUBS'
    );
  `);

  const originalFetch = global.fetch;
  global.fetch = async () => new Response(JSON.stringify({ id: 'msg_402' }), { status: 200, headers: { 'Content-Type': 'application/json' } });

  try {
    const req = new Request('http://localhost/api/send-final-recap', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', 'x-role': 'BROKER' },
      body: JSON.stringify({ fixtureId: 402 }),
    });

    const res = await sendFinalRecapHandler(req, {});
    assert.equal(res.status, 200);
    const data = await res.json();
    assert.equal(data.ok, true);
    assert.equal(data.is_registered, true);
    assert.ok(data.cta_url.includes('/?tab=charterer&fixture=402'));
  } finally {
    global.fetch = originalFetch;
  }
});

test('3. GET /api/guest-deal-invite pre/post NDA y Zero-Leak', async () => {
  const db = await setupTestDb();
  const rawToken = 'deal_room_token_alpha_1234567890';
  const tokenHash = sha256(rawToken);

  await db.query(`
    INSERT INTO guest_invites (
      id, token_hash, invite_type, expediente_id, invited_email, max_uses, use_count, status, expires_at
    ) VALUES (
      10, '${tokenHash}', 'DEAL_ROOM', '403', 'cargador@test.com', 100, 0, 'SENT', NOW() + INTERVAL '10 days'
    );
  `);

  // Fixture pre-NDA: nda_unlocked_at is NULL and blind_status = 'charterer_accepted'
  await db.query(`
    INSERT INTO broker_fixtures (
      id, broker_user_id, counterparty_name, counterparty_email, owner_email,
      vessel_name, vessel_imo, load_port, discharge_port, cargo_type, quantity_mt,
      freight_rate_usd, owner_quoted_rate_usd, client_offer_rate_usd,
      status, blind_status, client_email, final_recap_sent_at, charterer_recap_status
    ) VALUES (
      403, 'broker-901', 'Armador Oculto', 'owner.secret@mar.com', 'owner.secret@mar.com',
      'MV Secret Carrier', '9112233', 'Gijón', 'Amberes', 'Carbón', 15000,
      22.00, 18.00, 22.00,
      'ON_SUBS', 'charterer_accepted', 'cargador@test.com', NOW(), 'PENDING'
    );
  `);

  // Subtest 3a: PRE-NDA -> final_recap MUST BE null and vessel name / IMO MUST NOT BE exposed
  const preReq = new Request(`http://localhost/api/guest-deal-invite?token=${rawToken}`, { method: 'GET' });
  const preRes = await guestDealInviteHandler(preReq, {});
  assert.equal(preRes.status, 200);
  const preData = await preRes.json();
  assert.equal(preData.ok, true);
  assert.equal(preData.nda_unlocked, false);
  assert.equal(preData.final_recap, null, 'Con nda_unlocked=false, final_recap debe ser estrictamente null');
  assert.equal(preData.offer.vessel_name, undefined);
  assert.equal(preData.offer.vessel_imo, undefined);

  // Subtest 3b: POST-NDA -> nda_unlocked_at set -> final_recap populated
  await db.query(`
    UPDATE broker_fixtures
    SET nda_unlocked_at = NOW(),
        blind_status = 'broker_identified_unlocked'
    WHERE id = 403;
  `);

  const postReq = new Request(`http://localhost/api/guest-deal-invite?token=${rawToken}`, { method: 'GET' });
  const postRes = await guestDealInviteHandler(postReq, {});
  assert.equal(postRes.status, 200);
  const postData = await postRes.json();
  assert.equal(postData.ok, true);
  assert.equal(postData.nda_unlocked, true);
  assert.ok(postData.final_recap, 'Con NDA desbloqueado y final_recap_sent_at, final_recap debe devolverse');

  const fr = postData.final_recap;
  assert.equal(fr.vessel_name, 'MV Secret Carrier');
  assert.equal(fr.vessel_imo, '9112233');
  assert.equal(fr.rate_usd, 22.00);
  assert.equal(fr.charterer_recap_status, 'PENDING');

  // ZERO-LEAK check on final_recap: strictly no counterparty_email, owner_email or owner_quoted_rate_usd
  assert.equal(fr.counterparty_email, undefined);
  assert.equal(fr.owner_email, undefined);
  assert.equal(fr.owner_quoted_rate_usd, undefined);

  // Check timeline milestones
  const steps = postData.timeline.map(t => t.step);
  assert.ok(steps.includes(6), 'Timeline debe incluir hito 6: FINAL_RECAP_SENT');
  assert.ok(steps.includes(7), 'Timeline debe incluir hito 7: CHARTERER_RECAP_RESPONSE');
});

test('4. POST /api/guest-deal-invite: ACCEPT_FINAL_RECAP, REQUEST_FINAL_RECAP_AMENDMENT y token caducado 410', async () => {
  const db = await setupTestDb();
  const rawToken = 'token_deal_test_post_action_999';
  const tokenHash = sha256(rawToken);

  await db.query(`
    INSERT INTO guest_invites (
      id, token_hash, invite_type, expediente_id, invited_email, max_uses, use_count, status, expires_at
    ) VALUES (
      20, '${tokenHash}', 'DEAL_ROOM', '404', 'cargador@deal.com', 100, 0, 'SENT', NOW() + INTERVAL '5 days'
    );
  `);

  await db.query(`
    INSERT INTO broker_fixtures (
      id, broker_user_id, counterparty_name, load_port, discharge_port,
      freight_rate_usd, client_offer_rate_usd, status, blind_status, client_email,
      final_recap_sent_at, charterer_recap_status
    ) VALUES (
      404, 'broker-901', 'Armador Levante', 'Valencia', 'Génova',
      25.00, 25.00, 'ON_SUBS', 'broker_identified_unlocked', 'cargador@deal.com',
      NOW(), 'PENDING'
    );
  `);

  await db.query(`
    INSERT INTO fixture_recaps (
      fixture_id, workflow_stage
    ) VALUES (
      '404', 'FINAL_RECAP_SENT_TO_CHARTERER'
    );
  `);

  // Subtest 4a: REQUEST_FINAL_RECAP_AMENDMENT requires notes
  const noNotesReq = new Request('http://localhost/api/guest-deal-invite', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ token: rawToken, action: 'REQUEST_FINAL_RECAP_AMENDMENT', notes: '' }),
  });
  const noNotesRes = await guestDealInviteHandler(noNotesReq, {});
  assert.equal(noNotesRes.status, 400);

  // Subtest 4b: REQUEST_FINAL_RECAP_AMENDMENT with valid notes
  const amendReq = new Request('http://localhost/api/guest-deal-invite', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({
      token: rawToken,
      action: 'REQUEST_FINAL_RECAP_AMENDMENT',
      notes: 'Solicitamos cambiar laytime SHINC a SHEX en destino.',
    }),
  });
  const amendRes = await guestDealInviteHandler(amendReq, {});
  assert.equal(amendRes.status, 200);
  const amendData = await amendRes.json();
  assert.equal(amendData.ok, true);
  assert.equal(amendData.charterer_recap_status, 'AMENDMENT_REQUESTED');

  const fixAmend = (await db.query(`SELECT charterer_recap_status, charterer_recap_notes FROM broker_fixtures WHERE id = 404;`)).rows[0];
  assert.equal(fixAmend.charterer_recap_status, 'AMENDMENT_REQUESTED');
  assert.equal(fixAmend.charterer_recap_notes, 'Solicitamos cambiar laytime SHINC a SHEX en destino.');

  // Subtest 4c: ACCEPT_FINAL_RECAP -> status = 'FIXED', workflow_stage = 'RECAP_ACCEPTED_BY_CHARTERER'
  const acceptReq = new Request('http://localhost/api/guest-deal-invite', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({
      token: rawToken,
      action: 'ACCEPT_FINAL_RECAP',
      notes: 'Recap aceptado sin reservas. Clean Fixture.',
    }),
  });
  const acceptRes = await guestDealInviteHandler(acceptReq, {});
  assert.equal(acceptRes.status, 200);
  const acceptData = await acceptRes.json();
  assert.equal(acceptData.ok, true);
  assert.equal(acceptData.charterer_recap_status, 'CHARTERER_CONFIRMED');

  const fixAccepted = (await db.query(`SELECT status, blind_status, charterer_recap_status, charterer_recap_notes FROM broker_fixtures WHERE id = 404;`)).rows[0];
  assert.equal(fixAccepted.status, 'FIXED');
  assert.equal(fixAccepted.blind_status, 'fixed');
  assert.equal(fixAccepted.charterer_recap_status, 'CHARTERER_CONFIRMED');
  assert.equal(fixAccepted.charterer_recap_notes, 'Recap aceptado sin reservas. Clean Fixture.');

  const frAccepted = (await db.query(`SELECT workflow_stage, charterer_accepted_at FROM fixture_recaps WHERE fixture_id = '404';`)).rows[0];
  assert.equal(frAccepted.workflow_stage, 'RECAP_ACCEPTED_BY_CHARTERER');
  assert.ok(frAccepted.charterer_accepted_at);

  // Subtest 4d: Token expirado devuelve 410 en POST
  await db.query(`
    UPDATE guest_invites
    SET expires_at = NOW() - INTERVAL '1 hour'
    WHERE id = 20;
  `);

  const expiredReq = new Request('http://localhost/api/guest-deal-invite', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ token: rawToken, action: 'ACCEPT_FINAL_RECAP' }),
  });
  const expiredRes = await guestDealInviteHandler(expiredReq, {});
  assert.equal(expiredRes.status, 410);
});

test('5. Empaquetado zipFunction para send-final-recap devuelve Routes: [] (sin 404 de Netlify Edge)', async () => {
  const { zipFunction } = await import('/opt/buildhome/node-deps/node_modules/@netlify/zip-it-and-ship-it/dist/main.js');

  const sendFinalZip = await zipFunction('netlify/functions/send-final-recap.ts', '/tmp/fn-test');
  assert.ok(Array.isArray(sendFinalZip.routes));
  assert.equal(sendFinalZip.routes.length, 0, 'send-final-recap no debe exportar export const config con routes');
});

test('6. negotiationChecklist.mjs: Hitos 5 y 6 completados cuando charterer_recap_status === CHARTERER_CONFIRMED', () => {
  // Caso PENDING: Step 5 in progress, Step 6 pending
  const checklistPending = buildNegotiationChecklist({
    role: 'BROKER',
    fixture: {
      id: 405,
      status: 'ON_SUBS',
      blind_status: 'broker_identified_unlocked',
      charterer_recap_status: 'PENDING',
      final_recap_sent_at: '2026-12-23T12:00:00Z',
    },
  });

  const step5Pending = checklistPending.steps.find(s => s.id === 5);
  const step6Pending = checklistPending.steps.find(s => s.id === 6);
  assert.equal(step5Pending.status, 'IN_PROGRESS');
  assert.equal(step6Pending.status, 'PENDING');

  // Caso CHARTERER_CONFIRMED: Step 5 and Step 6 COMPLETED
  const checklistConfirmed = buildNegotiationChecklist({
    role: 'BROKER',
    fixture: {
      id: 405,
      status: 'FIXED',
      blind_status: 'fixed',
      charterer_recap_status: 'CHARTERER_CONFIRMED',
      final_recap_sent_at: '2026-12-23T12:00:00Z',
      charterer_recap_responded_at: '2026-12-23T14:00:00Z',
    },
  });

  const step5Confirmed = checklistConfirmed.steps.find(s => s.id === 5);
  const step6Confirmed = checklistConfirmed.steps.find(s => s.id === 6);
  assert.equal(step5Confirmed.status, 'COMPLETED');
  assert.equal(step6Confirmed.status, 'COMPLETED');
});

test('7. GET /api/broker-fixtures devuelve las 5 nuevas columnas de charterer recap', async () => {
  const db = await setupTestDb();

  await db.query(`
    INSERT INTO broker_fixtures (
      id, broker_user_id, counterparty_name, load_port, discharge_port,
      final_recap_sent_at, final_recap_email, charterer_recap_status,
      charterer_recap_notes, charterer_recap_responded_at
    ) VALUES (
      406, 'broker-901', 'Cargador Sur', 'Algeciras', 'Tánger',
      NOW(), 'cargador.sur@test.com', 'CHARTERER_CONFIRMED',
      'Confirmado Clean Fixture', NOW()
    );
  `);

  const bfReq = new Request('http://localhost/api/broker-fixtures?charterer_cargo_id=406', { method: 'GET' });
  const bfRes = await brokerFixturesHandler(bfReq, {});
  assert.equal(bfRes.status, 200);
  const bfData = await bfRes.json();
  const fItem = bfData.fixtures.find(f => Number(f.id) === 406);
  assert.ok(fItem);
  assert.equal(fItem.charterer_recap_status, 'CHARTERER_CONFIRMED');
  assert.equal(fItem.final_recap_email, 'cargador.sur@test.com');
  assert.equal(fItem.charterer_recap_notes, 'Confirmado Clean Fixture');
  assert.ok('final_recap_sent_at' in fItem);
  assert.ok('charterer_recap_responded_at' in fItem);
});

test('8. Aviso Bilateral No Bloqueante en send-final-recap y guest-deal-invite según estado de mandato', async () => {
  const db = await setupTestDb();
  process.env.RESEND_API_KEY = 're_test_mandate_bilateral_charterer';

  // Subcaso A: Fixture sin mandato verificado
  await db.query(`
    INSERT INTO broker_fixtures (
      id, broker_user_id, counterparty_name, counterparty_email,
      client_email, client_name, load_port, discharge_port, cargo_type,
      quantity_mt, freight_rate_usd, rate_basis, charterer_cargo_id
    ) VALUES (
      701, 'broker-901', 'Cargador Sin Mandato', 'cargador.nomandate@test.com',
      'cargador.nomandate@test.com', 'Cargador Sin Mandato', 'Castellón', 'Tánger',
      'Cerámica', 6000, 21.50, 'PER_MT', 'CRG-701'
    );
  `);

  let capturedEmail = null;
  const originalFetch = global.fetch;
  global.fetch = async (url, options) => {
    if (String(url).includes('api.resend.com')) {
      capturedEmail = JSON.parse(options.body);
      return new Response(JSON.stringify({ id: 'msg_no_mandate_charterer_701' }), {
        status: 200,
        headers: { 'Content-Type': 'application/json' },
      });
    }
    return originalFetch(url, options);
  };

  try {
    const req1 = new Request('http://localhost/api/send-final-recap', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', 'x-role': 'BROKER' },
      body: JSON.stringify({
        fixtureId: 701,
        clientEmail: 'cargador.nomandate@test.com',
        clientName: 'Cargador Sin Mandato',
      }),
    });

    const res1 = await sendFinalRecapHandler(req1, {});
    assert.equal(res1.status, 200);
    const data1 = await res1.json();
    assert.equal(data1.ok, true);
    assert.equal(data1.mandate_verified, false);

    // Correo contiene caja ámbar con estilos Outlook y texto de aviso al Cargador
    assert.ok(capturedEmail);
    assert.match(capturedEmail.html, /#FFFBEB/);
    assert.match(capturedEmail.html, /#F59E0B/);
    assert.match(capturedEmail.html, /#92400E/);
    assert.match(capturedEmail.html, /Aviso — Operación sin mandato de carga verificado:/);
    assert.match(capturedEmail.html, /continuar sin mandato acreditado queda bajo su decisión exclusiva como solicitante de la cotización/);

    // Timeline event guarda mandate_verified: false
    const fixCheck = await db.query('SELECT timeline_events_json, deal_invite_id FROM broker_fixtures WHERE id = 701;');
    const events = fixCheck.rows[0].timeline_events_json;
    const finalSentEv = events.find(e => e.type === 'FINAL_RECAP_SENT_TO_CHARTERER');
    assert.ok(finalSentEv);
    assert.equal(finalSentEv.mandate_verified, false);

    // GET /api/guest-deal-invite devuelve mandate_verified: false
    const invId = fixCheck.rows[0].deal_invite_id;
    const rawToken = 'token_deal_mandate_701';
    const tokenHash = sha256(rawToken);
    await db.query(`UPDATE guest_invites SET token_hash = $1 WHERE id = $2;`, [tokenHash, invId]);

    const getRes = await guestDealInviteHandler(new Request(`http://localhost/api/guest-deal-invite?token=${rawToken}`), {});
    assert.equal(getRes.status, 200);
    const getJson = await getRes.json();
    assert.equal(getJson.mandate_verified, false);

    // Subcaso B: Con mandato verificado
    await db.query(`
      INSERT INTO cargo_inquiries (
        id, broker_fixture_id, mandate_status, mandate_proof_data, mandate_doc_sha256
      ) VALUES (
        'CRG-702', '702', 'VERIFIED', 'data:application/pdf;base64,JVBERi0xLjc...', 'abc123sha256custodyhash'
      );
    `);

    await db.query(`
      INSERT INTO broker_fixtures (
        id, broker_user_id, counterparty_name, counterparty_email,
        client_email, client_name, load_port, discharge_port, cargo_type,
        quantity_mt, freight_rate_usd, rate_basis, charterer_cargo_id
      ) VALUES (
        702, 'broker-901', 'Cargador Con Mandato', 'cargador.mandate@test.com',
        'cargador.mandate@test.com', 'Cargador Con Mandato', 'Sagunto', 'Génova',
        'Bobinas', 8000, 19.50, 'PER_MT', 'CRG-702'
      );
    `);

    capturedEmail = null;
    const req2 = new Request('http://localhost/api/send-final-recap', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', 'x-role': 'BROKER' },
      body: JSON.stringify({
        fixtureId: 702,
        clientEmail: 'cargador.mandate@test.com',
        clientName: 'Cargador Con Mandato',
      }),
    });

    const res2 = await sendFinalRecapHandler(req2, {});
    assert.equal(res2.status, 200);
    const data2 = await res2.json();
    assert.equal(data2.ok, true);
    assert.equal(data2.mandate_verified, true);

    // Correo NO contiene la caja ámbar
    assert.ok(capturedEmail);
    assert.doesNotMatch(capturedEmail.html, /Aviso — Operación sin mandato de carga verificado:/);
    assert.doesNotMatch(capturedEmail.html, /#FFFBEB/);

    // GET /api/guest-deal-invite devuelve mandate_verified: true
    const fixCheck2 = await db.query('SELECT deal_invite_id FROM broker_fixtures WHERE id = 702;');
    const rawToken2 = 'token_deal_mandate_702';
    const tokenHash2 = sha256(rawToken2);
    await db.query(`UPDATE guest_invites SET token_hash = $1 WHERE id = $2;`, [tokenHash2, fixCheck2.rows[0].deal_invite_id]);

    const getRes2 = await guestDealInviteHandler(new Request(`http://localhost/api/guest-deal-invite?token=${rawToken2}`), {});
    assert.equal(getRes2.status, 200);
    const getJson2 = await getRes2.json();
    assert.equal(getJson2.mandate_verified, true);
  } finally {
    global.fetch = originalFetch;
    delete process.env.RESEND_API_KEY;
  }
});

test('9. Regresiones de flecos: no persistir TBN (Buque Nominado) en BD y preservar loadRate como texto con unidades', async () => {
  const db = await setupTestDb();
  process.env.RESEND_API_KEY = 're_test_flecos';

  const originalFetch = global.fetch;
  global.fetch = async (url, options) => {
    return new Response(JSON.stringify({ id: 'msg_flecos_test' }), {
      status: 200,
      headers: { 'Content-Type': 'application/json' },
    });
  };

  try {
    // Caso 1: Fixture sin buque nominado real (vessel_name es null)
    await db.query(`
      INSERT INTO broker_fixtures (
        id, broker_user_id, counterparty_name, counterparty_email,
        client_email, client_name, load_port, discharge_port, cargo_type,
        quantity_mt, freight_rate_usd, rate_basis, vessel_name, linked_vessel_name
      ) VALUES (
        801, 'broker-901', 'Cargador Flecos', 'cargador.flecos@test.com',
        'cargador.flecos@test.com', 'Cargador Flecos', 'Sevilla', 'Amberes',
        'Grano', 4500, 26.00, 'PER_MT', NULL, NULL
      );
    `);

    const req = new Request('http://localhost/api/send-final-recap', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', 'x-role': 'BROKER' },
      body: JSON.stringify({
        fixtureId: 801,
        clientEmail: 'cargador.flecos@test.com',
      }),
    });

    const res = await sendFinalRecapHandler(req, {});
    assert.equal(res.status, 200);

    // Verificar en BD que broker_fixtures.vessel_name NO se sobrescribió con 'TBN (Buque Nominado)'
    const fixAfter = await db.query('SELECT vessel_name FROM broker_fixtures WHERE id = 801;');
    assert.notEqual(fixAfter.rows[0].vessel_name, 'TBN (Buque Nominado)');
    assert.equal(fixAfter.rows[0].vessel_name, null);

    // Caso 2: Preservación de load_rate y discharge_rate con unidades (ej. '3000 MT/d') en guest-deal-invite
    const rawToken = 'token_deal_loadrate_units_test';
    const tokenHash = sha256(rawToken);

    await db.query(`
      INSERT INTO guest_invites (
        id, token_hash, invite_type, expediente_id, company_name,
        invited_email, invited_role, max_uses, use_count, status,
        expires_at, created_at
      ) VALUES (
        802, $1, 'DEAL_ROOM', '802', 'Cargador Tasas SA',
        'tasas@cargador.com', 'SHIPPER', 10, 0, 'SENT',
        NOW() + INTERVAL '10 days', NOW()
      );
    `, [tokenHash]);

    await db.query(`
      INSERT INTO broker_fixtures (
        id, broker_user_id, counterparty_name, counterparty_email,
        client_email, client_name, load_port, discharge_port, cargo_type,
        quantity_mt, freight_rate_usd, rate_basis, deal_invite_id,
        nda_unlocked_at, blind_status, final_recap_sent_at
      ) VALUES (
        802, 'broker-901', 'Cargador Tasas SA', 'tasas@cargador.com',
        'tasas@cargador.com', 'Cargador Tasas SA', 'Gijón', 'Róterdam',
        'Carbón', 25000, 15.00, 'PER_MT', 802,
        NOW(), 'broker_identified_unlocked', NOW()
      );
    `);

    await db.query(`
      INSERT INTO fixture_recaps (
        fixture_id, workflow_stage, final_recap_json
      ) VALUES (
        '802', 'FINAL_RECAP_SENT_TO_CHARTERER',
        '{"vesselName": "M/V BULK CARRIER", "loadRate": "3000 MT/d", "dischargeRate": "2500 MT/d"}'::jsonb
      );
    `);

    const dealReq = new Request(`http://localhost/api/guest-deal-invite?token=${rawToken}`, { method: 'GET' });
    const dealRes = await guestDealInviteHandler(dealReq, {});
    assert.equal(dealRes.status, 200);
    const dealData = await dealRes.json();
    assert.equal(dealData.ok, true);
    assert.ok(dealData.final_recap);
    assert.equal(dealData.final_recap.load_rate, '3000 MT/d');
    assert.equal(dealData.final_recap.discharge_rate, '2500 MT/d');
  } finally {
    global.fetch = originalFetch;
    delete process.env.RESEND_API_KEY;
  }
});
