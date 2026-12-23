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

const sendClientOfferModule = loadTs('./netlify/functions/send-client-offer.ts');
const sendClientOfferHandler = sendClientOfferModule.default;

const guestDealInviteModule = loadTs('./netlify/functions/guest-deal-invite.ts');
const guestDealInviteHandler = guestDealInviteModule.default;

const brokerFixturesModule = loadTs('./netlify/functions/broker-fixtures.ts');
const brokerFixturesHandler = brokerFixturesModule.default;

import { buildNegotiationChecklist } from '../src/utils/negotiationChecklist.mjs';

function sha256(str) {
  return crypto.createHash('sha256').update(String(str || '').trim()).digest('hex');
}

async function setupTestDb() {
  const pglite = new PGlite();

  await pglite.exec(`
    CREATE TABLE guest_invites (
      id serial PRIMARY KEY,
      token_hash text NOT NULL,
      invite_type text NOT NULL CHECK (invite_type IN ('SUBMIT_CARGO', 'QUOTE_CARGO', 'DEAL_ROOM')),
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

    CREATE TABLE open_cargoes (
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

    CREATE TABLE cargo_inquiries (
      id text PRIMARY KEY,
      broker_fixture_id text,
      cargo_product text,
      cargo_qty_mt numeric,
      pol_name text,
      pod_name text,
      status text,
      mandate_proof_data text,
      mandate_proof_name text,
      mandate_status text,
      mandate_doc_sha256 text,
      vetting_snapshot_json jsonb,
      charterer_contact_snapshot jsonb,
      created_at timestamptz DEFAULT NOW()
    );

    CREATE TABLE broker_fixtures (
      id serial PRIMARY KEY,
      broker_user_id text NOT NULL,
      cargo_route_id text,
      company_id bigint,
      counterparty_name text NOT NULL,
      counterparty_email text,
      vessel_name text,
      vessel_imo text,
      load_port text NOT NULL,
      discharge_port text NOT NULL,
      cargo_type text,
      quantity_mt numeric,
      laycan_start date,
      laycan_end date,
      freight_rate_usd numeric,
      freight_rate numeric,
      rate_basis text NOT NULL CHECK (rate_basis IN ('PER_MT', 'LUMPSUM', 'TCE_DAY')),
      commission_pct numeric NOT NULL DEFAULT 0,
      status text NOT NULL CHECK (status IN ('INDICATION', 'FIRM_OFFER', 'COUNTER', 'ON_SUBS', 'FIXED', 'FAILED')),
      is_blind_offer boolean NOT NULL DEFAULT true,
      offer_expires_at timestamptz,
      notes text,
      cargo_source text,
      charterer_cargo_id text,
      expediente_id text,
      invite_id integer,
      blind_status text,
      client_offer_sent_at timestamptz,
      client_offer_rate_usd numeric,
      client_offer_notes text,
      client_email text,
      client_name text,
      client_is_registered boolean DEFAULT false,
      client_response_status text CHECK (client_response_status IS NULL OR client_response_status IN ('PENDING', 'ACCEPTED_ON_SUBS', 'COUNTER_OFFER', 'DECLINED')),
      client_counter_rate_usd numeric,
      client_counter_notes text,
      client_responded_at timestamptz,
      deal_invite_id integer,
      nda_unlocked_at timestamptz,
      timeline_events_json jsonb DEFAULT '[]'::jsonb,
      created_at timestamptz NOT NULL DEFAULT NOW(),
      updated_at timestamptz NOT NULL DEFAULT NOW()
    );

    INSERT INTO users (id, email, full_name, role, is_active) VALUES
      ('usr-reg-1', 'registered.shipper@acme.com', 'Acme Registered Director', 'CHARTERER', true);
  `);

  setTestPool(pglite);
  return pglite;
}

test('1. Flujo Paso 2 -> Paso 3: Oferta GUEST_INVITE permanece en Paso 2 y solo avanza a Paso 3 tras POST /api/send-client-offer', async () => {
  const db = await setupTestDb();

  // Create parent invite (SUBMIT_CARGO)
  const parentInv = await db.query(`
    INSERT INTO guest_invites (token_hash, invite_type, company_name, invited_role, invited_email, max_uses, use_count, status, expires_at)
    VALUES ('hash-parent-1', 'SUBMIT_CARGO', 'AgroExport Direct', 'CHARTERER', 'guest.shipper@agro.com', 10, 1, 'OPENED', NOW() + INTERVAL '30 days')
    RETURNING id;
  `);
  const parentId = parentInv.rows[0].id;

  // Create cargo CRG-86
  await db.query(`
    INSERT INTO open_cargoes (id, pol_name, pod_name, tonnage, commodity, email, company_name, invite_id)
    VALUES (86, 'Rotterdam', 'Bilbao', 4500, 'Fertilizantes Granel', 'guest.shipper@agro.com', 'AgroExport Direct', $1);
  `, [parentId]);

  // Insert OFF-256 with cargo_source = 'GUEST_INVITE' and client_offer_sent_at = NULL
  const fixRes = await db.query(`
    INSERT INTO broker_fixtures (
      id, broker_user_id, counterparty_name, counterparty_email, vessel_name, vessel_imo,
      load_port, discharge_port, cargo_type, quantity_mt, freight_rate_usd, rate_basis,
      status, cargo_source, charterer_cargo_id, expediente_id, invite_id, blind_status
    ) VALUES (
      256, 'DataBridge CRM', 'Naviera Confidencial', 'armador@seacharter.com', 'M/V Nordic Star', '9234567',
      'Rotterdam', 'Bilbao', 'Fertilizantes Granel', 4500, 26.50, 'PER_MT',
      'FIRM_OFFER', 'GUEST_INVITE', 'CRG-86', '86', $1, 'owner_quoted'
    ) RETURNING *;
  `, [parentId]);
  const fixtureOff256 = fixRes.rows[0];

  // Verify initial checklist state: MUST be Step 2/6, NOT Step 3/6!
  const initialChecklist = buildNegotiationChecklist({
    role: 'BROKER',
    fixture: fixtureOff256,
  });

  assert.equal(initialChecklist.currentStepNumber, 2, 'Debe mantenerse en Paso 2/6');
  assert.equal(initialChecklist.currentStageLabel, 'Cotización del Armador recibida · Pendiente de envío al cliente');
  assert.equal(initialChecklist.steps[1].status, 'COMPLETED', 'Paso 2 debe estar completado');
  assert.equal(initialChecklist.steps[2].status, 'IN_PROGRESS', 'Paso 3 debe estar en progreso/pendiente');

  // Verify broker-fixtures API returns new columns
  const getReq = new Request('http://localhost/api/broker-fixtures?chartererCargoId=CRG-86', { method: 'GET' });
  const getRes = await brokerFixturesHandler(getReq, {});
  const getData = await getRes.json();
  assert.equal(getData.success, true);
  const foundFixture = getData.fixtures.find(f => String(f.id) === '256');
  assert.ok(foundFixture);
  assert.equal(foundFixture.client_offer_sent_at, null);
  assert.equal(foundFixture.client_response_status, null);
});

test('2. Enrutamiento inteligente: usuario inscrito genera enlace de plataforma, invitado crea DEAL_ROOM en guest_invites', async () => {
  const db = await setupTestDb();

  // Test Case A: Registered user
  await db.query(`
    INSERT INTO broker_fixtures (
      id, broker_user_id, counterparty_name, load_port, discharge_port, cargo_type, quantity_mt, freight_rate_usd, rate_basis, status, cargo_source
    ) VALUES (
      301, 'broker-1', 'Armador A', 'Antwerp', 'Valencia', 'Trigo', 3000, 22.00, 'PER_MT', 'FIRM_OFFER', 'GUEST_INVITE'
    );
  `);

  const regReq = new Request('http://localhost/api/send-client-offer', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', 'x-role': 'BROKER' },
    body: JSON.stringify({
      fixtureId: 301,
      offerRateUsd: 23.50,
      recipientEmailOverride: 'registered.shipper@acme.com',
    }),
  });

  const regRes = await sendClientOfferHandler(regReq, {});
  const regData = await regRes.json();
  assert.equal(regData.ok, true);
  assert.equal(regData.is_registered, true);
  assert.match(regData.cta_url, /\/\?tab=charterer&ref=.*&fixture=301/);

  // Test Case B: Non-registered guest email
  await db.query(`
    INSERT INTO broker_fixtures (
      id, broker_user_id, counterparty_name, load_port, discharge_port, cargo_type, quantity_mt, freight_rate_usd, rate_basis, status, cargo_source
    ) VALUES (
      302, 'broker-1', 'Armador B', 'Gijon', 'Lisbon', 'Acero', 5000, 18.00, 'PER_MT', 'FIRM_OFFER', 'GUEST_INVITE'
    );
  `);

  const guestReq = new Request('http://localhost/api/send-client-offer', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', 'x-role': 'BROKER' },
    body: JSON.stringify({
      fixtureId: 302,
      offerRateUsd: 19.00,
      recipientEmailOverride: 'unregistered.guest@cargo.org',
    }),
  });

  const guestRes = await sendClientOfferHandler(guestReq, {});
  const guestData = await guestRes.json();
  assert.equal(guestData.ok, true);
  assert.equal(guestData.is_registered, false);
  assert.match(guestData.cta_url, /\/deal-invite\?token=[a-f0-9]{64}/);

  // Verify guest_invites record was created with invite_type = 'DEAL_ROOM'
  const invRows = await db.query(`SELECT * FROM guest_invites WHERE invite_type = 'DEAL_ROOM' AND expediente_id = '302'`);
  assert.equal(invRows.rows.length, 1);
  assert.equal(invRows.rows[0].status, 'SENT');
  assert.equal(invRows.rows[0].invited_email, 'unregistered.guest@cargo.org');
});

test('3. Resend email dispatch & ZERO-LEAK estricto: HTML limpio con botón CTA y cero fugas de armador o buque', async () => {
  const db = await setupTestDb();

  await db.query(`
    INSERT INTO broker_fixtures (
      id, broker_user_id, counterparty_name, counterparty_email, vessel_name, vessel_imo,
      load_port, discharge_port, cargo_type, quantity_mt, freight_rate_usd, rate_basis, status, cargo_source
    ) VALUES (
      401, 'broker-1', 'Naviera Ultra Secreta SL', 'owner.secret@naviera.com', 'M/V Poseidon Leader', '9876543',
      'Tarragona', 'Genova', 'Polímeros', 2000, 35.00, 'PER_MT', 'FIRM_OFFER', 'GUEST_INVITE'
    );
  `);

  let interceptedResendPayload = null;
  const originalFetch = globalThis.fetch;
  globalThis.fetch = async (url, options) => {
    if (String(url).includes('api.resend.com/emails')) {
      interceptedResendPayload = JSON.parse(options.body);
      return new Response(JSON.stringify({ id: 'resend-msg-12345' }), { status: 200, headers: { 'Content-Type': 'application/json' } });
    }
    return originalFetch(url, options);
  };

  process.env.RESEND_API_KEY = 're_test_dummy_key_123';

  try {
    const req = new Request('http://localhost/api/send-client-offer', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', 'x-role': 'BROKER' },
      body: JSON.stringify({
        fixtureId: 401,
        offerRateUsd: 36.50,
        recipientEmailOverride: 'cliente.directo@quimica.es',
        notes: 'Oferta firme sujeta a laycan estrecho.',
      }),
    });

    const res = await sendClientOfferHandler(req, {});
    const data = await res.json();
    assert.equal(data.ok, true);
    assert.equal(data.email_sent, true);
    assert.equal(data.email_id, 'resend-msg-12345');

    assert.ok(interceptedResendPayload, 'Resend payload must have been sent');
    assert.equal(interceptedResendPayload.to[0], 'cliente.directo@quimica.es');
    const html = interceptedResendPayload.html;

    // ZERO-LEAK Verification: MUST NOT LEAK owner, email, vessel or IMO
    assert.doesNotMatch(html, /Naviera Ultra Secreta/i);
    assert.doesNotMatch(html, /owner\.secret@naviera\.com/i);
    assert.doesNotMatch(html, /Poseidon Leader/i);
    assert.doesNotMatch(html, /9876543/);

    // Verify presence of corporate styling and button CTA
    assert.match(html, /#0B1F3A/);
    assert.match(html, /Tarragona/);
    assert.match(html, /Genova/);
    assert.match(html, /\$36\.50/);
    assert.match(html, /Ver Oferta y Cronograma de Operación/);
    assert.match(html, /href=".*\/deal-invite\?token=/);
  } finally {
    globalThis.fetch = originalFetch;
    delete process.env.RESEND_API_KEY;
  }
});

test('4. GET /api/guest-deal-invite: devuelve cronograma, saldo de 9/10 oportunidades (priorizando SUBMIT_CARGO frente a QUOTE_CARGO de fixture.invite_id) y datos ciegos', async () => {
  const db = await setupTestDb();

  // 1. Create parent invite of the cargo (SUBMIT_CARGO, max_uses = 10, use_count = 1 -> remaining = 9)
  const pRes = await db.query(`
    INSERT INTO guest_invites (token_hash, invite_type, company_name, invited_role, invited_email, max_uses, use_count, status, expires_at, created_at)
    VALUES ('hash-submit-cargo-p2', 'SUBMIT_CARGO', 'Grupo Logístico Mediterráneo', 'CHARTERER', 'ops@glm.com', 10, 1, 'OPENED', NOW() + INTERVAL '30 days', NOW() - INTERVAL '2 days')
    RETURNING id;
  `);
  const submitCargoInviteId = pRes.rows[0].id;

  // 2. Create owner quote invite (QUOTE_CARGO, max_uses = 1, use_count = 1)
  const qRes = await db.query(`
    INSERT INTO guest_invites (token_hash, invite_type, company_name, invited_role, invited_email, max_uses, use_count, status, expires_at, created_at)
    VALUES ('hash-quote-cargo-owner', 'QUOTE_CARGO', 'Armador Secreto SA', 'OWNER', 'armador.secreto@ocean.com', 1, 1, 'SUBMITTED', NOW() + INTERVAL '30 days', NOW() - INTERVAL '1 day')
    RETURNING id;
  `);
  const quoteCargoInviteId = qRes.rows[0].id;

  // 3. Create cargo in open_cargoes with invite_id = submitCargoInviteId (SUBMIT_CARGO) and terms = 'FIOS 2/2'
  await db.query(`
    INSERT INTO open_cargoes (id, pol_name, pod_name, tonnage, commodity, terms, email, company_name, invite_id)
    VALUES (95, 'Cartagena', 'Savona', 8000, 'Clinker', 'FIOS 2/2', 'ops@glm.com', 'Grupo Logístico Mediterráneo', $1);
  `, [submitCargoInviteId]);

  // 4. Create fixture where fixture.invite_id points to quoteCargoInviteId (QUOTE_CARGO, max_uses = 1)
  // and charterer_cargo_id = '95' pointing to open_cargoes
  const fRes = await db.query(`
    INSERT INTO broker_fixtures (
      id, broker_user_id, counterparty_name, counterparty_email, vessel_name, vessel_imo,
      load_port, discharge_port, cargo_type, quantity_mt, freight_rate_usd, rate_basis, status,
      invite_id, charterer_cargo_id, expediente_id, client_offer_sent_at, client_offer_rate_usd, client_offer_notes
    ) VALUES (
      501, 'broker-1', 'Armador Secreto SA', 'armador.secreto@ocean.com', 'M/V Ocean Pride', '9554433',
      'Cartagena', 'Savona', 'Clinker', 8000, 17.50, 'PER_MT', 'FIRM_OFFER',
      $1, '95', '95', NOW() - INTERVAL '4 hours', 18.00, 'Condiciones FIOST 2500/2000'
    ) RETURNING id;
  `, [quoteCargoInviteId]);

  // Create DEAL_ROOM token
  const rawToken = 'test-token-deal-room-501-abcdef1234567890';
  const tokenHash = sha256(rawToken);
  await db.query(`
    INSERT INTO guest_invites (
      token_hash, invite_type, expediente_id, company_name, invited_email, invited_role,
      max_uses, use_count, status, expires_at
    ) VALUES (
      $1, 'DEAL_ROOM', '501', 'Grupo Logístico Mediterráneo', 'ops@glm.com', 'CHARTERER',
      100, 0, 'SENT', NOW() + INTERVAL '30 days'
    );
  `, [tokenHash]);

  const req = new Request(`http://localhost/api/guest-deal-invite?token=${rawToken}`, { method: 'GET' });
  const res = await guestDealInviteHandler(req, {});
  assert.equal(res.status, 200);

  const data = await res.json();
  assert.equal(data.ok, true);
  assert.equal(data.company_name, 'Grupo Logístico Mediterráneo');

  // Opportunities check: MUST resolve from SUBMIT_CARGO (10 max, 1 used -> 9 remaining), NOT from quote_cargo (1 max)
  assert.deepEqual(data.opportunities, { used: 1, max: 10, remaining: 9 });

  // Cargo & Offer check (ZERO-LEAK and terms propagation)
  assert.equal(data.cargo.pol, 'Cartagena');
  assert.equal(data.cargo.pod, 'Savona');
  assert.equal(data.cargo.terms, 'FIOS 2/2');
  assert.equal(data.offer.terms, 'FIOS 2/2', 'offer.terms debe tomar cargoData.terms en lugar de FIOST 1/1 fijo');
  assert.equal(data.offer.rate_usd, 18.00);
  assert.equal(data.offer.notes, 'Condiciones FIOST 2500/2000');

  // Strictly ZERO owner or vessel leak
  assert.equal(data.offer.counterparty_name, undefined);
  assert.equal(data.offer.counterparty_email, undefined);
  assert.equal(data.offer.vessel_name, undefined);
  assert.equal(data.offer.vessel_imo, undefined);

  // Timeline milestones check
  assert.ok(Array.isArray(data.timeline));
  assert.equal(data.timeline.length, 4);
  assert.equal(data.timeline[0].id, 'INVITE_SENT');
  assert.equal(data.timeline[1].id, 'CARGO_SUBMITTED');
  assert.equal(data.timeline[2].id, 'OFFER_RECEIVED');
  assert.equal(data.timeline[3].id, 'CLIENT_RESPONSE');
  assert.equal(data.timeline[3].status, 'IN_PROGRESS');

  // Verify status updated to OPENED without incrementing use_count
  const tokenState = await db.query(`SELECT status, use_count, opened_at FROM guest_invites WHERE token_hash = $1`, [tokenHash]);
  assert.equal(tokenState.rows[0].status, 'OPENED');
  assert.equal(tokenState.rows[0].use_count, 0);
  assert.ok(tokenState.rows[0].opened_at);
});

test('5. POST /api/guest-deal-invite: ACCEPT y COUNTER respetan CHECK constraints de Neon y no descuentan usos', async () => {
  const db = await setupTestDb();

  // Create parent invite (SUBMIT_CARGO) with use_count = 1
  const pRes = await db.query(`
    INSERT INTO guest_invites (token_hash, invite_type, company_name, invited_role, invited_email, max_uses, use_count, status, expires_at)
    VALUES ('hash-p3', 'SUBMIT_CARGO', 'Minerales Ibéricos', 'CHARTERER', 'chartering@minerals.com', 10, 1, 'OPENED', NOW() + INTERVAL '30 days')
    RETURNING id;
  `);
  const parentId = pRes.rows[0].id;

  // Create fixture 601
  await db.query(`
    INSERT INTO broker_fixtures (
      id, broker_user_id, counterparty_name, load_port, discharge_port, cargo_type, quantity_mt, freight_rate_usd, rate_basis, status,
      invite_id, client_offer_sent_at, client_offer_rate_usd
    ) VALUES (
      601, 'broker-1', 'Armador X', 'Huelva', 'Dunkirk', 'Cobre Concentrado', 6000, 28.00, 'PER_MT', 'FIRM_OFFER',
      $1, NOW(), 28.50
    );
  `, [parentId]);

  const rawTokenAccept = 'token-accept-test-601-000000000000000000';
  await db.query(`
    INSERT INTO guest_invites (token_hash, invite_type, expediente_id, invited_email, max_uses, use_count, status, expires_at)
    VALUES ($1, 'DEAL_ROOM', '601', 'chartering@minerals.com', 100, 0, 'OPENED', NOW() + INTERVAL '30 days');
  `, [sha256(rawTokenAccept)]);

  // 1. ACCEPT action
  const acceptReq = new Request('http://localhost/api/guest-deal-invite', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ token: rawTokenAccept, action: 'ACCEPT' }),
  });

  const acceptRes = await guestDealInviteHandler(acceptReq, {});
  const acceptData = await acceptRes.json();
  assert.equal(acceptData.ok, true);
  assert.equal(acceptData.client_response_status, 'ACCEPTED_ON_SUBS');

  // Verify broker_fixtures updated with valid CHECK constraints
  const fixAccept = await db.query(`SELECT status, client_response_status, blind_status, client_responded_at FROM broker_fixtures WHERE id = 601`);
  assert.equal(fixAccept.rows[0].status, 'ON_SUBS');
  assert.equal(fixAccept.rows[0].client_response_status, 'ACCEPTED_ON_SUBS');
  assert.equal(fixAccept.rows[0].blind_status, 'charterer_accepted');
  assert.ok(fixAccept.rows[0].client_responded_at);

  // Verify parent invite was NOT decremented or altered
  const parentCheck = await db.query(`SELECT use_count, max_uses FROM guest_invites WHERE id = $1`, [parentId]);
  assert.equal(parentCheck.rows[0].use_count, 1);

  // Checklist verification for Step 4
  const updatedFix = (await db.query(`SELECT * FROM broker_fixtures WHERE id = 601`)).rows[0];
  const checklistAccept = buildNegotiationChecklist({ role: 'BROKER', fixture: updatedFix });
  assert.equal(checklistAccept.currentStepNumber, 4);
  assert.equal(checklistAccept.currentStageLabel, 'Cliente Aceptó (On Subs) · Bóveda NDA');

  // 2. COUNTER action on fixture 602
  await db.query(`
    INSERT INTO broker_fixtures (
      id, broker_user_id, counterparty_name, load_port, discharge_port, cargo_type, quantity_mt, freight_rate_usd, rate_basis, status,
      invite_id, client_offer_sent_at, client_offer_rate_usd
    ) VALUES (
      602, 'broker-1', 'Armador Y', 'Algeciras', 'Rotterdam', 'Coque', 4000, 21.00, 'PER_MT', 'FIRM_OFFER',
      $1, NOW(), 21.00
    );
  `, [parentId]);

  const rawTokenCounter = 'token-counter-test-602-11111111111111111';
  await db.query(`
    INSERT INTO guest_invites (token_hash, invite_type, expediente_id, invited_email, max_uses, use_count, status, expires_at)
    VALUES ($1, 'DEAL_ROOM', '602', 'chartering@minerals.com', 100, 0, 'OPENED', NOW() + INTERVAL '30 days');
  `, [sha256(rawTokenCounter)]);

  const counterReq = new Request('http://localhost/api/guest-deal-invite', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({
      token: rawTokenCounter,
      action: 'COUNTER',
      counter_rate_usd: 19.25,
      counter_notes: 'Ajuste solicitado por presupuesto del fletador',
    }),
  });

  const counterRes = await guestDealInviteHandler(counterReq, {});
  const counterData = await counterRes.json();
  assert.equal(counterData.ok, true);
  assert.equal(counterData.client_response_status, 'COUNTER_OFFER');

  const fixCounter = await db.query(`SELECT status, client_response_status, client_counter_rate_usd, client_counter_notes FROM broker_fixtures WHERE id = 602`);
  assert.equal(fixCounter.rows[0].status, 'COUNTER');
  assert.equal(fixCounter.rows[0].client_response_status, 'COUNTER_OFFER');
  assert.equal(Number(fixCounter.rows[0].client_counter_rate_usd), 19.25);
  assert.equal(fixCounter.rows[0].client_counter_notes, 'Ajuste solicitado por presupuesto del fletador');

  const fixCounterRow = (await db.query(`SELECT * FROM broker_fixtures WHERE id = 602`)).rows[0];
  const checklistCounter = buildNegotiationChecklist({ role: 'BROKER', fixture: fixCounterRow });
  assert.equal(checklistCounter.currentStepNumber, 3);
  assert.equal(checklistCounter.currentStageLabel, 'Contraoferta del Cliente ($19.25/MT)');
});

test('6. PATCH /api/broker-fixtures: Bróker desbloquea NDA sobre fixture GUEST_INVITE con broker_user_id = DataBridge CRM y blind_status = charterer_accepted sin error', async () => {
  const db = await setupTestDb();

  // Create fixture 701 with cargo_source = 'GUEST_INVITE', broker_user_id = 'DataBridge CRM', blind_status = 'charterer_accepted'
  // In GUEST_INVITE fixtures: counterparty_* stores the shipowner, while client_* stores the charterer
  await db.query(`
    INSERT INTO broker_fixtures (
      id, broker_user_id, counterparty_name, counterparty_email, vessel_name, vessel_imo,
      load_port, discharge_port, cargo_type, quantity_mt, freight_rate_usd, rate_basis,
      status, cargo_source, blind_status, client_response_status, laycan_start, laycan_end,
      client_name, client_email
    ) VALUES (
      701, 'DataBridge CRM', 'Naviera Mediterránea SL', 'armador@naviera.com', 'M/V Mediterranean Star', '9334455',
      'Sevilla', 'Genoa', 'Arroz en Sacas', 3500, 24.50, 'PER_MT',
      'ON_SUBS', 'GUEST_INVITE', 'charterer_accepted', 'ACCEPTED_ON_SUBS', '2026-12-28', '2027-01-01',
      'AgroImport Levante SA', 'chartering@agroimport.es'
    );
  `);

  // Verify negotiation checklist before unlock: Step 4 is current but badge is 'Aceptada · Pendiente NDA' (NOT 'Desbloqueado')
  const preRow = (await db.query(`SELECT * FROM broker_fixtures WHERE id = 701`)).rows[0];
  const preChecklist = buildNegotiationChecklist({ role: 'BROKER', fixture: preRow });
  assert.equal(preChecklist.currentStepNumber, 4);
  assert.equal(preChecklist.steps[3].badge, 'Aceptada · Pendiente NDA', 'Paso 4 debe mostrar chapa pendiente NDA antes del desbloqueo');
  assert.equal(preChecklist.steps[3].status, 'IN_PROGRESS');

  // Verify GET /api/guest-deal-invite safe laycan date formatting (eliminating Mon Dec 28 - Fri Jan 01)
  const tokenDeal701 = 'token-deal-room-701-safe-date-test-12345';
  await db.query(`
    INSERT INTO guest_invites (token_hash, invite_type, expediente_id, invited_email, max_uses, use_count, status, expires_at)
    VALUES ($1, 'DEAL_ROOM', '701', 'chartering@agroimport.es', 10, 0, 'SENT', NOW() + INTERVAL '30 days');
  `, [sha256(tokenDeal701)]);

  const inviteReq = new Request(`http://localhost/api/guest-deal-invite?token=${tokenDeal701}`, { method: 'GET' });
  const inviteRes = await guestDealInviteHandler(inviteReq, {});
  assert.equal(inviteRes.status, 200);
  const inviteData = await inviteRes.json();
  assert.equal(inviteData.cargo.laycan, '2026-12-28 - 2027-01-01', 'El laycan debe formatearse como YYYY-MM-DD - YYYY-MM-DD sin nombres de día en inglés');

  // Verify 400 rejection when broker_name or broker_email is missing and not present in users table
  const invalidNameReq = new Request('http://localhost/api/broker-fixtures', {
    method: 'PATCH',
    headers: {
      'Content-Type': 'application/json',
      'x-role': 'BROKER',
      'x-user-id': 'usr-broker-active-99',
    },
    body: JSON.stringify({
      id: 701,
      broker_user_id: 'usr-broker-active-99',
      action: 'identify_unlock',
      blind_status: 'broker_identified_unlocked',
      status: 'ON_SUBS',
      nda_confirmed: true,
      broker_name: '',
      broker_email: 'carlos@seacharter.com',
    }),
  });
  const invalidNameRes = await brokerFixturesHandler(invalidNameReq, {});
  assert.equal(invalidNameRes.status, 400);
  const invalidNameData = await invalidNameRes.json();
  assert.equal(invalidNameData.success, false);
  assert.equal(invalidNameData.error, 'Debe indicar el nombre de su empresa/mesa bróker y un email corporativo válido antes de desbloquear el NDA.');

  const invalidEmailReq = new Request('http://localhost/api/broker-fixtures', {
    method: 'PATCH',
    headers: {
      'Content-Type': 'application/json',
      'x-role': 'BROKER',
      'x-user-id': 'usr-broker-active-99',
    },
    body: JSON.stringify({
      id: 701,
      broker_user_id: 'usr-broker-active-99',
      action: 'identify_unlock',
      blind_status: 'broker_identified_unlocked',
      status: 'ON_SUBS',
      nda_confirmed: true,
      broker_name: 'SeaCharter Desk',
      broker_email: 'invalid-email-format',
    }),
  });
  const invalidEmailRes = await brokerFixturesHandler(invalidEmailReq, {});
  assert.equal(invalidEmailRes.status, 400);
  const invalidEmailData = await invalidEmailRes.json();
  assert.equal(invalidEmailData.success, false);
  assert.equal(invalidEmailData.error, 'Debe indicar el nombre de su empresa/mesa bróker y un email corporativo válido antes de desbloquear el NDA.');

  // Setup Resend interceptor for NDA unlock email dispatch
  let interceptedResendPayload = null;
  const originalFetch = globalThis.fetch;
  globalThis.fetch = async (url, options) => {
    if (String(url).includes('api.resend.com/emails')) {
      interceptedResendPayload = JSON.parse(options.body);
      return new Response(JSON.stringify({ id: 'resend-unlock-msg-9988' }), {
        status: 200,
        headers: { 'Content-Type': 'application/json' },
      });
    }
    return originalFetch(url, options);
  };
  process.env.RESEND_API_KEY = 're_test_dummy_unlock_key';

  let unlockRes = null;
  let unlockData = null;

  try {
    // Call PATCH /api/broker-fixtures as an active broker to unlock NDA (with HTML chars, without phone)
    const unlockReq = new Request('http://localhost/api/broker-fixtures', {
      method: 'PATCH',
      headers: {
        'Content-Type': 'application/json',
        'x-role': 'BROKER',
        'x-user-id': 'usr-broker-active-99',
      },
      body: JSON.stringify({
        id: 701,
        broker_user_id: 'usr-broker-active-99',
        action: 'identify_unlock',
        blind_status: 'broker_identified_unlocked',
        status: 'ON_SUBS',
        nda_confirmed: true,
        broker_name: 'SeaCharter & Iberia Desk',
        broker_contact_name: 'Carlos <Broker> & Co',
        broker_email: 'carlos@seacharter.com',
        broker_phone: '', // No phone provided
      }),
    });

    unlockRes = await brokerFixturesHandler(unlockReq, {});
    assert.equal(unlockRes.status, 200);
    unlockData = await unlockRes.json();
  } finally {
    globalThis.fetch = originalFetch;
    delete process.env.RESEND_API_KEY;
  }

  // Verify successful unlock response without access denied
  assert.equal(unlockData.success, true);
  assert.notEqual(unlockData.error, 'Fixture not found or access denied');
  assert.equal(unlockData.fixture.blind_status, 'broker_identified_unlocked');
  assert.ok(unlockData.nda_unlocked_at);
  assert.equal(unlockData.email_sent, true);
  assert.equal(unlockData.resend_message_id, 'resend-unlock-msg-9988');

  // Verify Resend email dispatch & ZERO-LEAK strictness
  assert.ok(interceptedResendPayload, 'Resend payload must have been sent on NDA unlock');
  assert.equal(interceptedResendPayload.to[0], 'chartering@agroimport.es');
  const emailHtml = interceptedResendPayload.html;

  // MUST include: reference, route, commodity, tonnage, rate, broker details (HTML-escaped, mailto link)
  assert.match(emailHtml, /OFF-701/);
  assert.match(emailHtml, /Sevilla/);
  assert.match(emailHtml, /Genoa/);
  assert.match(emailHtml, /Arroz en Sacas/);
  assert.match(emailHtml, /\$24\.50/);
  assert.match(emailHtml, /SeaCharter &amp; Iberia Desk/);
  assert.match(emailHtml, /Carlos &lt;Broker&gt; &amp; Co/);
  assert.match(emailHtml, /href="mailto:carlos@seacharter\.com"/);
  assert.match(emailHtml, /href=".*\/deal-invite\?token=/);

  // Phone row must be omitted when empty
  assert.doesNotMatch(emailHtml, /Teléfono:/);

  // ZERO fake / hardcoded fallbacks in email
  assert.doesNotMatch(emailHtml, /Mesa Bróker SeaCharter/);
  assert.doesNotMatch(emailHtml, /Broker de Fletamentos/);
  assert.doesNotMatch(emailHtml, /Chartering Desk SeaCharter/);
  assert.doesNotMatch(emailHtml, /chartering@brokerdesk\.com/);
  assert.doesNotMatch(emailHtml, /chartering@seacharter\.app/);
  assert.doesNotMatch(emailHtml, /\+34 910 00 22 44/);

  // STRICT ZERO-LEAK: Must NEVER leak shipowner name, email or vessel
  assert.doesNotMatch(emailHtml, /Naviera Mediterránea/i);
  assert.doesNotMatch(emailHtml, /armador@naviera\.com/i);
  assert.doesNotMatch(emailHtml, /Mediterranean Star/i);
  assert.doesNotMatch(emailHtml, /9334455/);

  // Verify mutual_contacts prioritizes client_* for charterer and counterparty_* for owner in GUEST_INVITE
  assert.equal(unlockData.mutual_contacts.charterer.company_name, 'AgroImport Levante SA');
  assert.equal(unlockData.mutual_contacts.charterer.contact_email, 'chartering@agroimport.es');
  assert.equal(unlockData.mutual_contacts.owner.company_name, 'Naviera Mediterránea SL');
  assert.equal(unlockData.mutual_contacts.owner.contact_email, 'armador@naviera.com');
  assert.equal(unlockData.mutual_contacts.owner.vessel_name, 'M/V Mediterranean Star');
  assert.equal(unlockData.mutual_contacts.owner.vessel_imo, '9334455');
  assert.equal(unlockData.mutual_contacts.broker.name, 'SeaCharter & Iberia Desk');
  assert.equal(unlockData.mutual_contacts.broker.contact_name, 'Carlos <Broker> & Co');
  assert.equal(unlockData.mutual_contacts.broker.email, 'carlos@seacharter.com');
  assert.equal(unlockData.mutual_contacts.broker.phone, null);

  // Verify database row state
  const postRow = (await db.query(`SELECT blind_status, status, nda_unlocked_at, timeline_events_json FROM broker_fixtures WHERE id = 701`)).rows[0];
  assert.equal(postRow.blind_status, 'broker_identified_unlocked');
  assert.equal(postRow.status, 'ON_SUBS');
  assert.ok(postRow.nda_unlocked_at);

  const events = postRow.timeline_events_json || [];
  const unlockEvent = events.find(e => e.type === 'NDA_UNLOCKED');
  assert.ok(unlockEvent, 'timeline_events_json debe contener un evento NDA_UNLOCKED');
  assert.ok(unlockEvent.at);
  assert.equal(unlockEvent.broker_name, 'SeaCharter & Iberia Desk');
  assert.equal(unlockEvent.broker_contact_name, 'Carlos <Broker> & Co');
  assert.equal(unlockEvent.broker_email, 'carlos@seacharter.com');
  assert.equal(unlockEvent.broker_phone, null);

  // Verify negotiation checklist after unlock: Step 4 is COMPLETED with badge 'Desbloqueado'
  const fullPostRow = (await db.query(`SELECT * FROM broker_fixtures WHERE id = 701`)).rows[0];
  const postChecklist = buildNegotiationChecklist({ role: 'BROKER', fixture: fullPostRow });
  assert.equal(postChecklist.steps[3].badge, 'Desbloqueado', 'Paso 4 debe mostrar chapa Desbloqueado tras ejecutarse el desbloqueo');
  assert.equal(postChecklist.steps[3].status, 'COMPLETED');

  // Verify GET /api/guest-deal-invite returns timeline with NDA_UNLOCKED and broker_contact
  const postInviteReq = new Request(`http://localhost/api/guest-deal-invite?token=${tokenDeal701}`, { method: 'GET' });
  const postInviteRes = await guestDealInviteHandler(postInviteReq, {});
  assert.equal(postInviteRes.status, 200);
  const postInviteData = await postInviteRes.json();

  assert.ok(Array.isArray(postInviteData.timeline));
  assert.equal(postInviteData.timeline.length, 5, 'El timeline debe contener 5 hitos tras desbloquear NDA');
  const ndaMilestone = postInviteData.timeline.find(m => m.id === 'NDA_UNLOCKED');
  assert.ok(ndaMilestone, 'Timeline debe incluir hito NDA_UNLOCKED');
  assert.equal(ndaMilestone.title, 'Bóveda NDA Desbloqueada · Bróker Identificado');
  assert.equal(ndaMilestone.badge, 'Bóveda Abierta');
  assert.equal(ndaMilestone.status, 'COMPLETED');

  assert.ok(postInviteData.broker_contact, 'Debe devolver broker_contact con la identidad del bróker');
  assert.equal(postInviteData.nda_unlocked, true, 'GET /api/guest-deal-invite debe incluir nda_unlocked: true tras desbloqueo');
  assert.equal(postInviteData.broker_contact.company_name, 'SeaCharter & Iberia Desk');
  assert.equal(postInviteData.broker_contact.contact_name, 'Carlos <Broker> & Co');
  assert.equal(postInviteData.broker_contact.email, 'carlos@seacharter.com');
  assert.equal(postInviteData.broker_contact.phone, '');
  assert.notEqual(postInviteData.broker_contact.company_name, 'Chartering Desk SeaCharter');
  assert.notEqual(postInviteData.broker_contact.contact_name, 'Bróker de Fletamentos');
  assert.notEqual(postInviteData.broker_contact.email, 'chartering@seacharter.app');
  assert.notEqual(postInviteData.broker_contact.phone, '+34 910 00 22 44');

  // Strict Zero-Leak check on guest deal invite response: NEVER leak shipowner name or vessel
  assert.equal(postInviteData.offer.counterparty_name, undefined);
  assert.equal(postInviteData.offer.counterparty_email, undefined);
  assert.equal(postInviteData.offer.vessel_name, undefined);
  assert.equal(postInviteData.offer.vessel_imo, undefined);
});
