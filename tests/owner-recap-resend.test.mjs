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

const sendOwnerRecapModule = loadTs('./netlify/functions/send-owner-recap.ts');
const sendOwnerRecapHandler = sendOwnerRecapModule.default;

const guestRecapInviteModule = loadTs('./netlify/functions/guest-recap-invite.ts');
const guestRecapInviteHandler = guestRecapInviteModule.default;

const brokerFixturesModule = loadTs('./netlify/functions/broker-fixtures.ts');
const brokerFixturesHandler = brokerFixturesModule.default;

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
      recap_owner_sent_at timestamptz,
      recap_owner_email text,
      recap_owner_invite_id integer,
      owner_recap_status text,
      owner_recap_notes text,
      owner_recap_responded_at timestamptz,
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
      sent_to_owner_at timestamptz,
      owner_proposed_at timestamptz,
      sent_to_charterer_at timestamptz,
      created_at timestamptz DEFAULT NOW(),
      updated_at timestamptz DEFAULT NOW()
    );

    CREATE TABLE cargo_inquiries (
      id text PRIMARY KEY,
      broker_fixture_id text,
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
  `);

  setTestPool(pglite);
  return pglite;
}

test('1. POST /api/send-owner-recap con armador invitado crea token RECAP_OWNER, dispara Resend y garantiza ZERO-LEAK', async () => {
  const db = await setupTestDb();

  // Insert broker user
  await db.query(`
    INSERT INTO users (id, email, full_name, role, is_active)
    VALUES ('broker-101', 'broker.maritimo@seacharter.com', 'Alberto Bróker', 'BROKER', true);
  `);

  // Insert fixture with NDA_UNLOCKED event in timeline_events_json
  const ndaUnlockedEvent = {
    type: 'NDA_UNLOCKED',
    at: new Date().toISOString(),
    broker_name: 'SeaCharter Mediterranean Desk',
    broker_contact_name: 'Alberto Bróker',
    broker_email: 'alberto@seacharter.com',
    broker_phone: '+34 912 345 678',
  };

  const fixRes = await db.query(`
    INSERT INTO broker_fixtures (
      id, broker_user_id, counterparty_name, counterparty_email,
      load_port, discharge_port, cargo_type, quantity_mt,
      laycan_start, laycan_end, owner_quoted_rate_usd, client_offer_rate_usd, freight_rate_usd,
      rate_basis, status, client_email, client_name, timeline_events_json
    ) VALUES (
      256, 'broker-101', 'Naviera Baleares SL', 'armador@navierabaleares.com',
      'Valencia', 'Casablanca', 'Clinker en granel', 12500,
      '2026-08-15', '2026-08-25', 18.50, 22.00, 18.50,
      'PER_MT', 'ON_SUBS', 'secreto.cargador@importexport.com', 'Cargador Privado SA',
      $1::jsonb
    ) RETURNING id;
  `, [JSON.stringify([ndaUnlockedEvent])]);

  // Insert fixture_recaps draft
  await db.query(`
    INSERT INTO fixture_recaps (
      fixture_id, workflow_stage, broker_draft_json, recap_text
    ) VALUES (
      '256', 'DRAFT',
      '{"freightRateUsd": 18.50, "freightTerms": "FIOST 1/1", "loadRate": "3000 MT/d", "dischargeRate": "2500 MT/d", "notes": "Sin comisiones ocultas"}'::jsonb,
      'Borrador inicial de recap'
    );
  `);

  // Mock Resend fetch
  let resendPayload = null;
  const originalFetch = global.fetch;
  global.fetch = async (url, options) => {
    if (String(url).includes('api.resend.com')) {
      resendPayload = JSON.parse(options.body);
      return new Response(JSON.stringify({ id: 'msg_recap_test_123' }), {
        status: 200,
        headers: { 'Content-Type': 'application/json' },
      });
    }
    return originalFetch(url, options);
  };

  process.env.RESEND_API_KEY = 're_test_mock_api_key';

  try {
    const req = new Request('http://localhost/api/send-owner-recap', {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        'x-role': 'BROKER',
        'x-user-id': 'broker-101',
      },
      body: JSON.stringify({
        fixtureId: 256,
        ownerEmailOverride: 'armador@navierabaleares.com',
        recapNotes: 'Favor confirmar nominación de buque con grúas de 25t.',
      }),
    });

    const res = await sendOwnerRecapHandler(req, {});
    assert.equal(res.status, 200);
    const body = await res.json();

    assert.equal(body.ok, true);
    assert.equal(body.email_sent, true);
    assert.equal(body.is_registered, false);
    assert.equal(body.owner_email, 'armador@navierabaleares.com');
    assert.ok(body.cta_url.includes('/recap-invite?token='));

    // Check token in guest_invites
    const rawToken = new URL(body.cta_url).searchParams.get('token');
    assert.ok(rawToken);
    const tokenHash = sha256(rawToken);

    const invRes = await db.query(`SELECT * FROM guest_invites WHERE token_hash = $1 LIMIT 1;`, [tokenHash]);
    assert.equal(invRes.rows.length, 1);
    const invite = invRes.rows[0];
    assert.equal(invite.invite_type, 'RECAP_OWNER');
    assert.equal(invite.invited_role, 'OWNER');
    assert.equal(invite.expediente_id, '256');
    assert.equal(invite.status, 'SENT');
    assert.equal(invite.use_count, 0);

    // Verify database row update
    const fixRow = (await db.query(`SELECT * FROM broker_fixtures WHERE id = 256;`)).rows[0];
    assert.equal(fixRow.recap_owner_email, 'armador@navierabaleares.com');
    assert.equal(fixRow.owner_recap_status, 'PENDING');
    assert.ok(fixRow.recap_owner_sent_at);
    assert.equal(fixRow.recap_owner_invite_id, invite.id);

    // Verify fixture_recaps was updated to SENT_TO_OWNER_FOR_RECAP
    const frRow = (await db.query(`SELECT workflow_stage FROM fixture_recaps WHERE fixture_id = '256';`)).rows[0];
    assert.equal(frRow.workflow_stage, 'SENT_TO_OWNER_FOR_RECAP');

    // Verify Resend email content and ZERO-LEAK guarantees
    assert.ok(resendPayload);
    assert.deepEqual(resendPayload.to, ['armador@navierabaleares.com']);
    assert.ok(resendPayload.subject.includes('OFF-256'));

    const html = resendPayload.html;
    // Must display owner rate ($18.50), NOT client rate ($22.00)
    assert.match(html, /\$18\.50/);
    assert.doesNotMatch(html, /\$22\.00/);

    // Must display broker profile from NDA_UNLOCKED
    assert.match(html, /SeaCharter Mediterranean Desk/);
    assert.match(html, /Alberto Bróker/);
    assert.match(html, /alberto@seacharter\.com/);
    assert.match(html, /\+34 912 345 678/);

    // STRICT ZERO-LEAK: Must NEVER leak client / charterer direct contact
    assert.doesNotMatch(html, /secreto\.cargador@importexport\.com/i);
    assert.doesNotMatch(html, /Cargador Privado/i);
  } finally {
    global.fetch = originalFetch;
    delete process.env.RESEND_API_KEY;
  }
});

test('2. POST /api/send-owner-recap con armador registrado en users genera enlace de plataforma', async () => {
  const db = await setupTestDb();

  // Insert registered owner in users
  await db.query(`
    INSERT INTO users (id, email, full_name, role, is_active)
    VALUES ('owner-reg-55', 'armador.registrado@naviera.com', 'Juan Armador', 'OWNER', true);
  `);

  // Insert fixture
  await db.query(`
    INSERT INTO broker_fixtures (
      id, broker_user_id, counterparty_name, counterparty_email,
      load_port, discharge_port, cargo_type, quantity_mt,
      freight_rate_usd, rate_basis, status
    ) VALUES (
      257, 'broker-101', 'Naviera Registrada SA', 'armador.registrado@naviera.com',
      'Tarragona', 'Argel', 'Cereal', 8000,
      19.00, 'PER_MT', 'ON_SUBS'
    );
  `);

  const req = new Request('http://localhost/api/send-owner-recap', {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      'x-role': 'BROKER',
      'x-user-id': 'broker-101',
    },
    body: JSON.stringify({
      fixtureId: 257,
      ownerEmailOverride: 'armador.registrado@naviera.com',
    }),
  });

  const res = await sendOwnerRecapHandler(req, {});
  assert.equal(res.status, 200);
  const body = await res.json();

  assert.equal(body.ok, true);
  assert.equal(body.is_registered, true);
  assert.ok(body.cta_url.includes('/?tab=owner&fixture=257'));
});

test('3. GET /api/guest-recap-invite devuelve borrador con laycan ISO limpio y sin fugas del cargador', async () => {
  const db = await setupTestDb();

  // Create RECAP_OWNER invite
  const rawToken = crypto.randomBytes(32).toString('hex');
  const tokenHash = sha256(rawToken);

  await db.query(`
    INSERT INTO guest_invites (
      token_hash, invite_type, expediente_id, company_name,
      invited_email, invited_role, max_uses, use_count, status, expires_at
    ) VALUES (
      $1, 'RECAP_OWNER', '258', 'Naviera del Estrecho SL',
      'chartering@estrecho.com', 'OWNER', 100, 0, 'SENT', NOW() + INTERVAL '30 days'
    );
  `, [tokenHash]);

  // Insert fixture
  await db.query(`
    INSERT INTO broker_fixtures (
      id, broker_user_id, counterparty_name, counterparty_email,
      load_port, discharge_port, cargo_type, quantity_mt,
      laycan_start, laycan_end, freight_rate_usd, owner_quoted_rate_usd, client_offer_rate_usd,
      rate_basis, status, client_email, client_name
    ) VALUES (
      258, 'broker-101', 'Naviera del Estrecho SL', 'chartering@estrecho.com',
      'Huelva', 'Génova', 'Yeso en granel', 15000,
      '2026-09-01', '2026-09-10', 16.25, 16.25, 20.50,
      'PER_MT', 'ON_SUBS', 'cargador.oculto@fletador.com', 'Fletador Secreto SL'
    );
  `);

  const req = new Request(`http://localhost/api/guest-recap-invite?token=${rawToken}`, { method: 'GET' });
  const res = await guestRecapInviteHandler(req, {});
  assert.equal(res.status, 200);
  const data = await res.json();

  assert.equal(data.ok, true);
  assert.equal(data.company_name, 'Naviera del Estrecho SL');
  assert.equal(data.owner_email, 'chartering@estrecho.com');

  const op = data.operation;
  assert.equal(op.offer_ref, 'OFF-258');
  assert.equal(op.load_port, 'Huelva');
  assert.equal(op.discharge_port, 'Génova');
  assert.equal(op.laycan, '2026-09-01 - 2026-09-10');
  assert.equal(op.rate_usd, 16.25);
  assert.equal(op.rate_basis, 'PER_MT');
  assert.equal(op.owner_recap_status, 'PENDING');

  // STRICT ZERO-LEAK: No client details in response
  assert.equal(data.client_email, undefined);
  assert.equal(data.client_phone, undefined);
  assert.equal(data.charterer_email, undefined);
  assert.equal(op.client_email, undefined);
  assert.equal(op.client_offer_rate_usd, undefined);

  // Invite status marked OPENED without incrementing use_count
  const invRow = (await db.query(`SELECT status, use_count, opened_at FROM guest_invites WHERE token_hash = $1;`, [tokenHash])).rows[0];
  assert.equal(invRow.status, 'OPENED');
  assert.equal(invRow.use_count, 0);
  assert.ok(invRow.opened_at);
});

test('4. POST /api/guest-recap-invite con CONFIRM_NOMINATION y REQUEST_AMENDMENT actualiza broker_fixtures y timeline', async () => {
  const db = await setupTestDb();

  const rawToken = crypto.randomBytes(32).toString('hex');
  const tokenHash = sha256(rawToken);

  await db.query(`
    INSERT INTO guest_invites (
      token_hash, invite_type, expediente_id, company_name,
      invited_email, invited_role, max_uses, use_count, status, expires_at
    ) VALUES (
      $1, 'RECAP_OWNER', '259', 'Naviera Ibérica SA',
      'ops@navieraiberica.com', 'OWNER', 100, 0, 'SENT', NOW() + INTERVAL '30 days'
    );
  `, [tokenHash]);

  await db.query(`
    INSERT INTO broker_fixtures (
      id, broker_user_id, counterparty_name, counterparty_email,
      load_port, discharge_port, cargo_type, quantity_mt,
      freight_rate_usd, rate_basis, status
    ) VALUES (
      259, 'broker-101', 'Naviera Ibérica SA', 'ops@navieraiberica.com',
      'Bilbao', 'Rotterdam', 'Bobinas de Acero', 6500,
      25.00, 'PER_MT', 'ON_SUBS'
    );
  `);

  await db.query(`
    INSERT INTO fixture_recaps (
      fixture_id, workflow_stage
    ) VALUES (
      '259', 'SENT_TO_OWNER_FOR_RECAP'
    );
  `);

  // Subtest 4a: CONFIRM_NOMINATION requires vessel_name
  const reqBad = new Request('http://localhost/api/guest-recap-invite', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({
      token: rawToken,
      action: 'CONFIRM_NOMINATION',
      vessel_name: '',
    }),
  });
  const resBad = await guestRecapInviteHandler(reqBad, {});
  assert.equal(resBad.status, 400);

  // Subtest 4b: CONFIRM_NOMINATION succeeds with vessel
  const reqConfirm = new Request('http://localhost/api/guest-recap-invite', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({
      token: rawToken,
      action: 'CONFIRM_NOMINATION',
      vessel_name: 'M/V IBERIAN PHOENIX',
      vessel_imo: '9812345',
      eta_pol: '2026-09-02',
      notes: 'Buque equipado con 2 grúas de 30 MT.',
    }),
  });
  const resConfirm = await guestRecapInviteHandler(reqConfirm, {});
  assert.equal(resConfirm.status, 200);
  const confData = await resConfirm.json();
  assert.equal(confData.ok, true);
  assert.equal(confData.owner_recap_status, 'OWNER_CONFIRMED');

  // Verify broker_fixtures row
  const rowConfirm = (await db.query(`SELECT * FROM broker_fixtures WHERE id = 259;`)).rows[0];
  assert.equal(rowConfirm.vessel_name, 'M/V IBERIAN PHOENIX');
  assert.equal(rowConfirm.vessel_imo, '9812345');
  assert.equal(rowConfirm.owner_recap_status, 'OWNER_CONFIRMED');
  assert.equal(rowConfirm.owner_recap_notes, 'Buque equipado con 2 grúas de 30 MT.');
  assert.ok(rowConfirm.owner_recap_responded_at);

  const eventsConf = rowConfirm.timeline_events_json || [];
  assert.ok(eventsConf.some(e => e.type === 'OWNER_RECAP_CONFIRMED' && e.vessel_name === 'M/V IBERIAN PHOENIX'));

  // Verify fixture_recaps synced
  const frConfirm = (await db.query(`SELECT * FROM fixture_recaps WHERE fixture_id = '259';`)).rows[0];
  assert.equal(frConfirm.workflow_stage, 'OWNER_RECAP_PROPOSED');
  assert.equal(frConfirm.owner_proposal_json.vesselName, 'M/V IBERIAN PHOENIX');

  // Subtest 4c: REQUEST_AMENDMENT requires notes and updates status
  const reqAmend = new Request('http://localhost/api/guest-recap-invite', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({
      token: rawToken,
      action: 'REQUEST_AMENDMENT',
      notes: 'Solicitamos 12 horas de notice time en lugar de 6 horas.',
    }),
  });
  const resAmend = await guestRecapInviteHandler(reqAmend, {});
  assert.equal(resAmend.status, 200);
  const amendData = await resAmend.json();
  assert.equal(amendData.ok, true);
  assert.equal(amendData.owner_recap_status, 'AMENDMENT_REQUESTED');

  const rowAmend = (await db.query(`SELECT owner_recap_status, owner_recap_notes, timeline_events_json FROM broker_fixtures WHERE id = 259;`)).rows[0];
  assert.equal(rowAmend.owner_recap_status, 'AMENDMENT_REQUESTED');
  assert.equal(rowAmend.owner_recap_notes, 'Solicitamos 12 horas de notice time en lugar de 6 horas.');
  assert.ok(rowAmend.timeline_events_json.some(e => e.type === 'OWNER_RECAP_AMENDMENT'));

  // Subtest 4d: Verify broker-fixtures GET returns all recap columns
  const bfReq = new Request('http://localhost/api/broker-fixtures?charterer_cargo_id=259', { method: 'GET' });
  const bfRes = await brokerFixturesHandler(bfReq, {});
  assert.equal(bfRes.status, 200);
  const bfData = await bfRes.json();
  const fItem = bfData.fixtures.find(f => Number(f.id) === 259);
  assert.ok(fItem);
  assert.equal(fItem.owner_recap_status, 'AMENDMENT_REQUESTED');
  assert.equal(fItem.owner_recap_notes, 'Solicitamos 12 horas de notice time en lugar de 6 horas.');
  assert.ok('recap_owner_sent_at' in fItem);
  assert.ok('recap_owner_email' in fItem);
  assert.ok('owner_recap_responded_at' in fItem);
});

test('5. Empaquetado zipFunction para send-owner-recap y guest-recap-invite devuelve Routes: [] (sin 404 de Netlify Edge)', async () => {
  const { zipFunction } = await import('/opt/buildhome/node-deps/node_modules/@netlify/zip-it-and-ship-it/dist/main.js');

  const sendZip = await zipFunction('netlify/functions/send-owner-recap.ts', '/tmp/fn-test');
  assert.ok(Array.isArray(sendZip.routes));
  assert.equal(sendZip.routes.length, 0, 'send-owner-recap no debe tener export const config con routes');

  const guestZip = await zipFunction('netlify/functions/guest-recap-invite.ts', '/tmp/fn-test');
  assert.ok(Array.isArray(guestZip.routes));
  assert.equal(guestZip.routes.length, 0, 'guest-recap-invite no debe tener export const config con routes');
});

test('6. send-owner-recap: Botón compatible con Outlook de escritorio y resolución de laycan fallback', async () => {
  const db = await setupTestDb();

  // Caso A: Fixture sin laycan_start/end en broker_fixtures, pero con broker_draft_json en fixture_recaps
  await db.query(`
    INSERT INTO broker_fixtures (
      id, broker_user_id, counterparty_name, counterparty_email,
      load_port, discharge_port, cargo_type, quantity_mt,
      laycan_start, laycan_end, freight_rate_usd, rate_basis
    ) VALUES (
      301, 'broker-200', 'Naviera Cantábrico SL', 'armador@cantabrico.com',
      'Santander', 'Rotterdam', 'Acero', 8000,
      NULL, NULL, 24.50, 'PER_MT'
    );
  `);

  await db.query(`
    INSERT INTO fixture_recaps (
      fixture_id, workflow_stage, broker_draft_json
    ) VALUES (
      '301', 'DRAFT',
      '{"laycanStart": "2026-10-05", "laycanEnd": "2026-10-12"}'::jsonb
    );
  `);

  let capturedPayload = null;
  const originalFetch = global.fetch;
  global.fetch = async (url, options) => {
    if (String(url).includes('api.resend.com')) {
      capturedPayload = JSON.parse(options.body);
      return new Response(JSON.stringify({ id: 'msg_outlook_test_301' }), {
        status: 200,
        headers: { 'Content-Type': 'application/json' },
      });
    }
    return originalFetch(url, options);
  };

  process.env.RESEND_API_KEY = 're_test_mock_api_key';

  try {
    const req = new Request('http://localhost/api/send-owner-recap', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', 'x-role': 'BROKER' },
      body: JSON.stringify({ fixtureId: 301 }),
    });

    const res = await sendOwnerRecapHandler(req, {});
    assert.equal(res.status, 200);
    const data = await res.json();
    assert.equal(data.ok, true);

    assert.ok(capturedPayload);
    const html = capturedPayload.html;

    // Verificar botón con tabla HTML compatible con Outlook de escritorio
    assert.match(html, /<td[^>]*bgcolor="#1E40AF"[^>]*style="[^"]*background-color:\s*#1E40AF;[^"]*border-radius:\s*8px;[^"]*padding:\s*14px 28px;[^"]*"/i);
    assert.match(html, /<a[^>]*style="[^"]*color:\s*#FFFFFF;[^"]*font-weight:\s*700;[^"]*text-decoration:\s*none;[^"]*display:\s*inline-block;[^"]*"/i);

    // Verificar resolución de laycan desde fixture_recaps.broker_draft_json
    assert.match(html, /2026-10-05 - 2026-10-12/);

    // Caso B: Fixture sin laycan en broker_fixtures ni en fixture_recaps, pero en cargo_inquiries
    capturedPayload = null;
    await db.query(`
      INSERT INTO broker_fixtures (
        id, broker_user_id, counterparty_name, counterparty_email,
        load_port, discharge_port, cargo_type, quantity_mt,
        laycan_start, laycan_end, freight_rate_usd, rate_basis, charterer_cargo_id
      ) VALUES (
        302, 'broker-200', 'Naviera Galicia SL', 'armador@galicia.com',
        'Vigo', 'Liverpool', 'Granito', 5000,
        NULL, NULL, 30.00, 'PER_MT', 'cargo-inq-777'
      );
    `);

    await db.query(`
      INSERT INTO cargo_inquiries (
        id, broker_fixture_id, laycan_start, laycan_end
      ) VALUES (
        'cargo-inq-777', '302', '2026-11-01', '2026-11-10'
      );
    `);

    const req2 = new Request('http://localhost/api/send-owner-recap', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', 'x-role': 'BROKER' },
      body: JSON.stringify({ fixtureId: 302 }),
    });

    const res2 = await sendOwnerRecapHandler(req2, {});
    assert.equal(res2.status, 200);
    assert.ok(capturedPayload);
    assert.match(capturedPayload.html, /2026-11-01 - 2026-11-10/);
  } finally {
    global.fetch = originalFetch;
  }
});

test('7. POST /api/guest-recap-invite: Valida expires_at <= Date.now() devolviendo 410 igual que en GET', async () => {
  const db = await setupTestDb();

  const expiredToken = 'expired_recap_token_test_1234567890abcdef';
  const expiredHash = sha256(expiredToken);

  await db.query(`
    INSERT INTO guest_invites (
      id, token_hash, invite_type, expediente_id, company_name,
      invited_email, invited_role, max_uses, use_count, status,
      expires_at, created_at
    ) VALUES (
      991, $1, 'RECAP_OWNER', '256', 'Armador Caducado SA',
      'caducado@armador.com', 'OWNER', 10, 0, 'SENT',
      NOW() - INTERVAL '2 hours', NOW() - INTERVAL '10 days'
    );
  `, [expiredHash]);

  // GET con token caducado devuelve 410
  const getReq = new Request(`http://localhost/api/guest-recap-invite?token=${expiredToken}`, { method: 'GET' });
  const getRes = await guestRecapInviteHandler(getReq, {});
  assert.equal(getRes.status, 410);
  const getData = await getRes.json();
  assert.equal(getData.ok, false);
  assert.equal(getData.error, 'Este enlace ha caducado.');

  // POST con token caducado debe devolver también 410
  const postReq = new Request('http://localhost/api/guest-recap-invite', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({
      token: expiredToken,
      action: 'CONFIRM_NOMINATION',
      vessel_name: 'M/V TIME EXPIRED',
    }),
  });
  const postRes = await guestRecapInviteHandler(postReq, {});
  assert.equal(postRes.status, 410);
  const postData = await postRes.json();
  assert.equal(postData.ok, false);
  assert.equal(postData.error, 'Este enlace ha caducado.');
});

test('8. Regresión BrokerDeskWorkspace: ausencia de toLocaleDateString con timeStyle y formateo seguro', async () => {
  const workspaceCode = readFileSync(path.resolve('src/components/BrokerDeskWorkspace.jsx'), 'utf8');

  // Verificar que NO existe ninguna llamada a toLocaleDateString que combine timeStyle
  const badPattern = /toLocaleDateString\s*\([^)]*timeStyle/g;
  const matches = workspaceCode.match(badPattern);
  assert.equal(matches, null, 'BrokerDeskWorkspace.jsx no debe contener toLocaleDateString con timeStyle');

  // Verificar que formatSafeDateTime está definido y usa toLocaleString con try/catch
  assert.match(workspaceCode, /function\s+formatSafeDateTime/);
  assert.match(workspaceCode, /toLocaleString\s*\(\s*['"]es-ES['"],\s*\{\s*dateStyle:\s*['"]short['"],\s*timeStyle:\s*['"]short['"]\s*\}\s*\)/);

  // Evaluar comportamiento de toLocaleString vs toLocaleDateString en entorno Node/JS
  // toLocaleDateString con timeStyle lanza error
  assert.throws(() => {
    new Date().toLocaleDateString('es-ES', { dateStyle: 'short', timeStyle: 'short' });
  }, /Invalid option/i);

  // toLocaleString con timeStyle funciona sin error
  const sampleIso = '2026-12-23T16:00:00.000Z';
  const formatted = new Date(sampleIso).toLocaleString('es-ES', { dateStyle: 'short', timeStyle: 'short' });
  assert.ok(typeof formatted === 'string' && formatted.length > 0);

  // Test de la función helper segura
  const formatSafeHelper = (dateValue) => {
    if (!dateValue) return '';
    try {
      const d = new Date(dateValue);
      if (isNaN(d.getTime())) return '';
      return d.toLocaleString('es-ES', { dateStyle: 'short', timeStyle: 'short' });
    } catch (_) {
      return '';
    }
  };

  assert.equal(formatSafeHelper(null), '');
  assert.equal(formatSafeHelper(undefined), '');
  assert.equal(formatSafeHelper(''), '');
  assert.equal(formatSafeHelper('invalid-date-xyz'), '');
  assert.ok(formatSafeHelper(sampleIso).includes('/'));
});

test('9. Aviso Bilateral No Bloqueante en send-owner-recap y guest-recap-invite según estado de mandato y ZERO-LEAK', async () => {
  const db = await setupTestDb();
  process.env.RESEND_API_KEY = 're_test_mandate_bilateral_owner';

  // Subcaso A: Fixture sin mandato verificado (sin fila en cargo_inquiries o sin prueba/status)
  await db.query(`
    INSERT INTO broker_fixtures (
      id, broker_user_id, counterparty_name, counterparty_email,
      load_port, discharge_port, cargo_type, quantity_mt,
      freight_rate_usd, rate_basis, charterer_cargo_id
    ) VALUES (
      501, 'broker-101', 'Armador Sin Mandato SL', 'armador.nomandate@test.com',
      'Bilbao', 'Rotterdam', 'Mineral', 10000,
      22.00, 'PER_MT', 'CRG-501'
    );
  `);

  let capturedEmail = null;
  const originalFetch = global.fetch;
  global.fetch = async (url, options) => {
    if (String(url).includes('api.resend.com')) {
      capturedEmail = JSON.parse(options.body);
      return new Response(JSON.stringify({ id: 'msg_no_mandate_501' }), {
        status: 200,
        headers: { 'Content-Type': 'application/json' },
      });
    }
    return originalFetch(url, options);
  };

  try {
    const req1 = new Request('http://localhost/api/send-owner-recap', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', 'x-role': 'BROKER' },
      body: JSON.stringify({
        fixtureId: 501,
        ownerEmail: 'armador.nomandate@test.com',
        ownerName: 'Armador Sin Mandato SL',
      }),
    });

    const res1 = await sendOwnerRecapHandler(req1, {});
    assert.equal(res1.status, 200);
    const data1 = await res1.json();
    assert.equal(data1.ok, true);
    assert.equal(data1.mandate_verified, false);

    // Verificar que el correo contiene la caja ámbar con estilos Outlook y el texto exacto
    assert.ok(capturedEmail);
    assert.match(capturedEmail.html, /#FFFBEB/);
    assert.match(capturedEmail.html, /#F59E0B/);
    assert.match(capturedEmail.html, /#92400E/);
    assert.match(capturedEmail.html, /Aviso — Operación sin mandato adjunto verificado:/);
    assert.match(capturedEmail.html, /la cotización se tramita sin mandato documental acreditado por decisión del solicitante/);

    // ZERO-LEAK estricto: no debe filtrar nombres de archivo, hashes ni datos del cargador
    assert.doesNotMatch(capturedEmail.html, /mandato_prueba/i);
    assert.doesNotMatch(capturedEmail.html, /sha256/i);

    // Verificar timeline_events_json
    const fixCheck = await db.query('SELECT timeline_events_json, recap_owner_invite_id FROM broker_fixtures WHERE id = 501;');
    const events = fixCheck.rows[0].timeline_events_json;
    const recapSentEv = events.find(e => e.type === 'RECAP_SENT_TO_OWNER');
    assert.ok(recapSentEv);
    assert.equal(recapSentEv.mandate_verified, false);

    // Verificar GET /api/guest-recap-invite devuelve mandate_verified: false
    const invId = fixCheck.rows[0].recap_owner_invite_id;
    const invRes = await db.query('SELECT token_hash FROM guest_invites WHERE id = $1;', [invId]);
    assert.ok(invRes.rows.length > 0);

    // Generamos una consulta directa simulando token
    const getInviteReq = new Request(`http://localhost/api/guest-recap-invite?token=dummy_token_501`, { method: 'GET' });
    // Insertamos token_hash conocido para GET
    const rawToken = 'test_recap_token_mandate_501';
    const tokenHash = sha256(rawToken);
    await db.query(`UPDATE guest_invites SET token_hash = $1 WHERE id = $2;`, [tokenHash, invId]);

    const getRes = await guestRecapInviteHandler(new Request(`http://localhost/api/guest-recap-invite?token=${rawToken}`), {});
    assert.equal(getRes.status, 200);
    const getJson = await getRes.json();
    assert.equal(getJson.mandate_verified, false);
    // Garantizar que no se fugan datos del mandato
    assert.equal('mandate_proof_data' in getJson, false);
    assert.equal('mandate_doc_sha256' in getJson, false);

    // Verificar GET /api/broker-fixtures devuelve mandate_verified: false
    const bfReq = new Request('http://localhost/api/broker-fixtures?id=501', { method: 'GET' });
    const bfRes = await brokerFixturesHandler(bfReq, {});
    assert.equal(bfRes.status, 200);
    const bfJson = await bfRes.json();
    const bfItem = bfJson.fixtures.find(f => Number(f.id) === 501);
    assert.ok(bfItem);
    assert.equal(bfItem.mandate_verified, false);

    // Subcaso B: Con mandato verificado (mandate_status = 'VERIFIED' o mandate_proof_data con contenido)
    await db.query(`
      INSERT INTO cargo_inquiries (
        id, broker_fixture_id, mandate_status, mandate_proof_data, mandate_doc_sha256
      ) VALUES (
        'CRG-502', '502', 'VERIFIED', 'data:application/pdf;base64,JVBERi0xLjc...', 'e3b0c44298fc1c149afbf4c8996fb92427ae41e4649b934ca495991b7852b855'
      );
    `);

    await db.query(`
      INSERT INTO broker_fixtures (
        id, broker_user_id, counterparty_name, counterparty_email,
        load_port, discharge_port, cargo_type, quantity_mt,
        freight_rate_usd, rate_basis, charterer_cargo_id
      ) VALUES (
        502, 'broker-101', 'Armador Con Mandato SA', 'armador.mandate@test.com',
        'Valencia', 'Génova', 'Azulejos', 5000,
        28.00, 'PER_MT', 'CRG-502'
      );
    `);

    capturedEmail = null;
    const req2 = new Request('http://localhost/api/send-owner-recap', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', 'x-role': 'BROKER' },
      body: JSON.stringify({
        fixtureId: 502,
        ownerEmail: 'armador.mandate@test.com',
        ownerName: 'Armador Con Mandato SA',
      }),
    });

    const res2 = await sendOwnerRecapHandler(req2, {});
    assert.equal(res2.status, 200);
    const data2 = await res2.json();
    assert.equal(data2.ok, true);
    assert.equal(data2.mandate_verified, true);

    // Correo no debe tener la caja ámbar
    assert.ok(capturedEmail);
    assert.doesNotMatch(capturedEmail.html, /Aviso — Operación sin mandato adjunto verificado:/);
    assert.doesNotMatch(capturedEmail.html, /#FFFBEB/);

    // GET /api/broker-fixtures devuelve mandate_verified: true
    const bfReq2 = new Request('http://localhost/api/broker-fixtures?id=502', { method: 'GET' });
    const bfRes2 = await brokerFixturesHandler(bfReq2, {});
    assert.equal(bfRes2.status, 200);
    const bfJson2 = await bfRes2.json();
    const bfItem2 = bfJson2.fixtures.find(f => Number(f.id) === 502);
    assert.ok(bfItem2);
    assert.equal(bfItem2.mandate_verified, true);
  } finally {
    global.fetch = originalFetch;
    delete process.env.RESEND_API_KEY;
  }
});

test('10. Regresiones de flecos: formatVesselDisplayName y formatLaycanRange con fallback en guest-recap-invite', async () => {
  const { formatVesselDisplayName } = loadTs('./netlify/functions/lib/mandateProofZeroLeak.mjs');

  // formatVesselDisplayName: no duplicar prefijos si ya existen
  assert.equal(formatVesselDisplayName('MV TEST RODAHMAR'), 'MV TEST RODAHMAR');
  assert.equal(formatVesselDisplayName('M/V PACIFIC GLORY'), 'M/V PACIFIC GLORY');
  assert.equal(formatVesselDisplayName('M.V. NORDIC STAR'), 'M.V. NORDIC STAR');
  assert.equal(formatVesselDisplayName('MT ATLANTIC TITAN'), 'MT ATLANTIC TITAN');
  assert.equal(formatVesselDisplayName('M/T BLUE WHALE'), 'M/T BLUE WHALE');
  assert.equal(formatVesselDisplayName('TBN'), 'TBN');
  assert.equal(formatVesselDisplayName('TBN (Buque Nominado)'), 'TBN (Buque Nominado)');
  // Sin prefijo: debe anteponer M/V
  assert.equal(formatVesselDisplayName('RODAHMAR PIONEER'), 'M/V RODAHMAR PIONEER');
  assert.equal(formatVesselDisplayName('ALEXANDRA'), 'M/V ALEXANDRA');
  assert.equal(formatVesselDisplayName(''), '');
  assert.equal(formatVesselDisplayName(null), '');

  // formatLaycanRange con fallback en guest-recap-invite.ts
  const db = await setupTestDb();
  const rawToken = 'token_recap_laycan_fallback_test';
  const tokenHash = sha256(rawToken);

  await db.query(`
    INSERT INTO guest_invites (
      id, token_hash, invite_type, expediente_id, company_name,
      invited_email, invited_role, max_uses, use_count, status,
      expires_at, created_at
    ) VALUES (
      601, $1, 'RECAP_OWNER', '601', 'Armador Fallback SA',
      'armador@fallback.com', 'OWNER', 10, 0, 'SENT',
      NOW() + INTERVAL '10 days', NOW()
    );
  `, [tokenHash]);

  await db.query(`
    INSERT INTO broker_fixtures (
      id, broker_user_id, counterparty_name, counterparty_email,
      load_port, discharge_port, cargo_type, quantity_mt,
      laycan_start, laycan_end, freight_rate_usd, rate_basis
    ) VALUES (
      601, 'broker-101', 'Armador Fallback SA', 'armador@fallback.com',
      'Huelva', 'Lisboa', 'Yeso', 4000,
      NULL, NULL, 19.00, 'PER_MT'
    );
  `);

  await db.query(`
    INSERT INTO fixture_recaps (
      fixture_id, workflow_stage, broker_draft_json
    ) VALUES (
      '601', 'DRAFT',
      '{"laycanStart": null, "laycanEnd": null, "laycan": "2026-10-05 - 2026-10-12"}'::jsonb
    );
  `);

  const req = new Request(`http://localhost/api/guest-recap-invite?token=${rawToken}`, { method: 'GET' });
  const res = await guestRecapInviteHandler(req, {});
  assert.equal(res.status, 200);
  const data = await res.json();
  assert.equal(data.ok, true);
  assert.equal(data.operation.laycan, '2026-10-05 - 2026-10-12');
});
