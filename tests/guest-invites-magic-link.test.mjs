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

const helperModule = loadTs('./netlify/functions/_shared/guest-invite-helper.ts');
const {
  validateGuestInvite,
  findBlindCargoAcrossTables,
  resolvePortSpecs,
  countOtherActiveCargoes,
} = helperModule;

const quoteHandlerModule = loadTs('./netlify/functions/guest-quote-invite.ts');
const quoteInviteHandler = quoteHandlerModule.default;

const cargoHandlerModule = loadTs('./netlify/functions/guest-cargo-invite.ts');
const cargoInviteHandler = cargoHandlerModule.default;

const ownerInquiriesModule = loadTs('./netlify/functions/owner-inquiries.ts');
const ownerInquiriesHandler = ownerInquiriesModule.default;

const brokerFixturesModule = loadTs('./netlify/functions/broker-fixtures.ts');
const brokerFixturesHandler = brokerFixturesModule.default;

import {
  normalizeCargoRef,
  isCargoMatchingFixture,
  getOffersForCargo,
  formatOfferBadgeLabel,
} from '../src/utils/cargoOfferMatchingHelper.mjs';

function sha256(str) {
  return crypto.createHash('sha256').update(String(str || '').trim()).digest('hex');
}

async function setupTestDb() {
  const pglite = new PGlite();

  await pglite.exec(`
    CREATE TABLE guest_invites (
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
      status text NOT NULL CHECK (status IN ('SENT', 'OPENED', 'SUBMITTED', 'EXPIRED', 'REVOKED')),
      expires_at timestamptz NOT NULL,
      opened_at timestamptz,
      submitted_at timestamptz,
      created_by text,
      created_at timestamptz NOT NULL DEFAULT NOW()
    );

    CREATE TABLE charter_dossiers (
      id text PRIMARY KEY,
      account_key text NOT NULL DEFAULT 'default',
      reference text NOT NULL,
      pol text,
      pod text,
      cargo_name text,
      cargo_volume double precision,
      charterer text,
      internal_notes text,
      status text NOT NULL DEFAULT 'BORRADOR',
      session_payload jsonb NOT NULL,
      created_at timestamptz NOT NULL DEFAULT NOW(),
      updated_at timestamptz NOT NULL DEFAULT NOW()
    );

    CREATE TABLE open_cargoes (
      id serial PRIMARY KEY,
      pol_name text,
      pod_name text,
      tonnage numeric,
      status text,
      created_at timestamptz DEFAULT NOW(),
      cargo_source text,
      kyc_status text,
      shipper_plan_tier text,
      has_photos boolean,
      has_h18 boolean,
      company_name text,
      charterer_name text,
      email text,
      phone text,
      contact_name text,
      vat_id text,
      target_channel text,
      commodity text,
      stowage_factor numeric,
      laycan_from date,
      laycan_to date,
      load_rate numeric,
      discharge_rate numeric,
      terms text,
      geared_required boolean,
      protect_agency_nomination boolean,
      broker_commission_pct numeric,
      notes text,
      invite_id integer
    );

    CREATE TABLE broker_private_orders (
      id text PRIMARY KEY,
      broker_user_id text NOT NULL,
      pol_name text NOT NULL,
      pol_country text,
      pod_name text NOT NULL,
      pod_country text,
      corridor text,
      cargo_product text NOT NULL,
      cargo_qty_mt numeric NOT NULL,
      load_rate_mt_day numeric,
      discharge_rate_mt_day numeric,
      laytime_pol text,
      laytime_pod text,
      laydays_start_at date,
      cancelling_at date,
      loading_terms text,
      freight_target numeric,
      commission_pct numeric,
      charterer_name text,
      company_name text,
      email text,
      phone text,
      contact_name text,
      notes text,
      status text NOT NULL DEFAULT 'ACTIVE',
      created_at timestamptz NOT NULL DEFAULT NOW(),
      updated_at timestamptz NOT NULL DEFAULT NOW()
    );

    CREATE TABLE ports_master (
      id serial PRIMARY KEY,
      port_name text NOT NULL,
      country_code text NOT NULL,
      unlocode text,
      berth_draft_m double precision,
      channel_draft_high_m double precision,
      channel_draft_low_m double precision,
      max_loa_m double precision,
      max_beam_m double precision,
      geared_vessel_required boolean,
      terminales_json jsonb,
      priority_tier smallint DEFAULT 1
    );

    CREATE TABLE IF NOT EXISTS organizations (
      id text PRIMARY KEY,
      name text,
      org_type text,
      subscription_status text,
      trial_ends_at timestamptz,
      vetting_status text,
      tax_id_vat text,
      fiscal_address text,
      contact_email text,
      country_code text,
      kyc_level integer,
      kyc_status text,
      kyc_valid_until timestamptz,
      databridge_company_id text
    );

    CREATE TABLE IF NOT EXISTS users (
      id text PRIMARY KEY,
      organization_id text,
      email text,
      full_name text,
      role text,
      is_active boolean
    );

    CREATE TABLE IF NOT EXISTS cargo_inquiries (
      id text PRIMARY KEY,
      position_id text,
      owner_org_id text,
      charterer_org_id text,
      cargo_product text,
      cargo_qty_mt numeric,
      pol_name text,
      pod_name text,
      laycan_start date,
      laycan_end date,
      load_rate_mt_day numeric,
      discharge_rate_mt_day numeric,
      load_laytime_terms text,
      discharge_laytime_terms text,
      freight_terms text,
      vetting_snapshot_json jsonb,
      status text,
      charterer_response_status text,
      counter_offer_rate numeric,
      counter_offer_notes text,
      counter_offer_at timestamptz,
      accepted_by_charterer_at timestamptz,
      contact_unlocked_at timestamptz,
      contact_unlocked_by text,
      owner_contact_snapshot jsonb,
      charterer_contact_snapshot jsonb,
      created_at timestamptz DEFAULT NOW(),
      mandate_proof_name text,
      mandate_proof_mime text,
      mandate_proof_size numeric,
      target_channel text,
      source_type text,
      broker_fixture_id text,
      broker_user_id text,
      broker_display_name text,
      mandate_type text,
      mandate_doc_sha256 text,
      mandate_status text,
      mandate_proof_data text
    );

    CREATE TABLE IF NOT EXISTS owner_vessel_positions (
      id text PRIMARY KEY,
      imo_number bigint,
      open_port text,
      open_date date,
      commercial_status text,
      dwt_range_label text
    );

    CREATE TABLE IF NOT EXISTS vessels_master (
      id serial PRIMARY KEY,
      imo_number bigint,
      vessel_name text,
      dwt numeric,
      vessel_type text,
      draft_meters numeric
    );

    INSERT INTO organizations (id, name, org_type, subscription_status, vetting_status) VALUES
      ('org-broker-1', 'Brokerage Desk', 'BROKER', 'ACTIVE', 'VERIFIED'),
      ('org-owner-1', 'Naviera Pro SL', 'OWNER', 'ACTIVE', 'VERIFIED');

    INSERT INTO users (id, organization_id, email, full_name, role, is_active) VALUES
      ('user-broker-1', 'org-broker-1', 'broker@desk.com', 'Broker Test', 'BROKER', true),
      ('user-owner-1', 'org-owner-1', 'owner@naviera.com', 'Armador Test', 'OWNER', true);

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
      estimated_comm_usd numeric,
      status text NOT NULL CHECK (status IN ('INDICATION', 'FIRM_OFFER', 'COUNTER', 'ON_SUBS', 'FIXED', 'FAILED')),
      is_blind_offer boolean NOT NULL DEFAULT true,
      offer_expires_at timestamptz,
      notes text,
      cargo_source text,
      charterer_cargo_id text,
      expediente_id text,
      invite_id integer,
      created_at timestamptz NOT NULL DEFAULT NOW(),
      updated_at timestamptz NOT NULL DEFAULT NOW()
    );
  `);

  setTestPool(pglite);
  return pglite;
}

// ---------------------------------------------------------------------------
// TEST 1: Validación de tokens
// ---------------------------------------------------------------------------
test('1. Validación de tokens: rechaza inexistente, caducado, revocado, agotado y cruce de tipos', async () => {
  const pglite = await setupTestDb();

  const rawValidQuote = 'valid-quote-token-123';
  const rawExpired = 'expired-token-456';
  const rawRevoked = 'revoked-token-789';
  const rawExhausted = 'exhausted-token-999';
  const rawSubmit = 'valid-submit-token-abc';

  const futureDate = new Date(Date.now() + 86400000).toISOString();
  const pastDate = new Date(Date.now() - 86400000).toISOString();

  // Seed invites
  await pglite.query(`
    INSERT INTO guest_invites (token_hash, invite_type, expediente_id, invited_email, status, max_uses, use_count, expires_at)
    VALUES
      ($1, 'QUOTE_CARGO', 'RDM/2026-100', 'owner@carrier.com', 'SENT', 1, 0, $2),
      ($3, 'QUOTE_CARGO', 'RDM/2026-101', 'owner@carrier.com', 'SENT', 1, 0, $4),
      ($5, 'QUOTE_CARGO', 'RDM/2026-102', 'owner@carrier.com', 'REVOKED', 1, 0, $2),
      ($6, 'QUOTE_CARGO', 'RDM/2026-103', 'owner@carrier.com', 'SUBMITTED', 1, 1, $2),
      ($7, 'SUBMIT_CARGO', NULL, 'broker@mandate.com', 'SENT', 5, 0, $2);
  `, [
    sha256(rawValidQuote), futureDate,
    sha256(rawExpired), pastDate,
    sha256(rawRevoked),
    sha256(rawExhausted),
    sha256(rawSubmit)
  ]);

  // A) Token inexistente
  const resNonExistent = await validateGuestInvite(pglite, 'non-existent-token', 'QUOTE_CARGO');
  assert.equal(resNonExistent.ok, false);
  assert.equal(resNonExistent.status, 404);

  // B) Token caducado
  const resExpired = await validateGuestInvite(pglite, rawExpired, 'QUOTE_CARGO');
  assert.equal(resExpired.ok, false);
  assert.equal(resExpired.status, 410);

  // C) Token revocado
  const resRevoked = await validateGuestInvite(pglite, rawRevoked, 'QUOTE_CARGO');
  assert.equal(resRevoked.ok, false);
  assert.equal(resRevoked.status, 410);

  // D) Token agotado (use_count >= max_uses)
  const resExhausted = await validateGuestInvite(pglite, rawExhausted, 'QUOTE_CARGO');
  assert.equal(resExhausted.ok, false);
  assert.equal(resExhausted.status, 410);

  // E) Cruce de tipos: SUBMIT_CARGO en QUOTE_CARGO y viceversa
  const resCross1 = await validateGuestInvite(pglite, rawSubmit, 'QUOTE_CARGO');
  assert.equal(resCross1.ok, false);
  assert.equal(resCross1.status, 410);

  const resCross2 = await validateGuestInvite(pglite, rawValidQuote, 'SUBMIT_CARGO');
  assert.equal(resCross2.ok, false);
  assert.equal(resCross2.status, 410);

  // F) Token válido funciona
  const resValid = await validateGuestInvite(pglite, rawValidQuote, 'QUOTE_CARGO');
  assert.equal(resValid.ok, true);
  assert.equal(resValid.invite.expediente_id, 'RDM/2026-100');
});

// ---------------------------------------------------------------------------
// TEST 2: Resolución multi-tabla en QUOTE_CARGO
// ---------------------------------------------------------------------------
test('2. Resolución multi-tabla en QUOTE_CARGO: resuelve en charter_dossiers, open_cargoes y broker_private_orders sin filtrar datos del cargador', async () => {
  const pglite = await setupTestDb();

  // Seed 1: charter_dossiers with secret charterer data
  await pglite.query(`
    INSERT INTO charter_dossiers (id, reference, pol, pod, cargo_name, cargo_volume, charterer, internal_notes, session_payload)
    VALUES (
      'dossier-uuid-1', 'RDM/2026-3001', 'Sfax (TN)', 'Dakar (SN)', 'Clinker in bulk', 12000,
      'Confidential Charterer Inc', 'Private negotiations - internal only',
      '{"pol_name": "Sfax (TN)", "pod_name": "Dakar (SN)", "cargoName": "Clinker in bulk", "cargoQuantityMt": 12000, "laydaysStartAt": "2026-10-01", "cancellingAt": "2026-10-10", "terms": "FIOS 1/1", "loadingRate": 2500, "dischargeRate": 2000, "charterer_phone": "+12345678"}'::jsonb
    );
  `);

  // Seed 2: open_cargoes with confidential contact info
  const ocInsert = await pglite.query(`
    INSERT INTO open_cargoes (pol_name, pod_name, tonnage, status, commodity, terms, load_rate, discharge_rate, company_name, email, phone, contact_name)
    VALUES ('Valencia (ES)', 'Oran (DZ)', 8500, 'OPEN', 'Fertilizer in Big Bags', 'FILO', 1500, 1200, 'Secret Shipper SL', 'shipper@secret.com', '+34600112233', 'Don Secreto')
    RETURNING id;
  `);
  const ocId = ocInsert.rows[0].id;

  // Seed 3: broker_private_orders with private charterer info
  await pglite.query(`
    INSERT INTO broker_private_orders (id, broker_user_id, pol_name, pod_name, cargo_product, cargo_qty_mt, load_rate_mt_day, discharge_rate_mt_day, loading_terms, charterer_name, email, phone, contact_name)
    VALUES ('bpo-uuid-3333', 'broker-99', 'Bari (IT)', 'Piraeus (GR)', 'Wheat in Bulk', 15000, 3000, 2500, 'FIOS', 'Mega Grain Trader SA', 'trader@megagrain.com', '+39080123456', 'Private Contact');
  `);

  // Test resolution from charter_dossiers
  const cargoFromDossier = await findBlindCargoAcrossTables(pglite, 'RDM/2026-3001');
  assert.ok(cargoFromDossier);
  assert.equal(cargoFromDossier.source_table, 'charter_dossiers');
  assert.equal(cargoFromDossier.reference, 'RDM/2026-3001');
  assert.equal(cargoFromDossier.commodity, 'Clinker in bulk');
  assert.equal(cargoFromDossier.tonnage, 12000);
  assert.equal(cargoFromDossier.pol, 'Sfax (TN)');
  assert.equal(cargoFromDossier.pod, 'Dakar (SN)');
  assert.equal(cargoFromDossier.terms, 'FIOS 1/1');
  assert.equal(cargoFromDossier.load_rate, 2500);
  // Zero-Leak check:
  assert.equal(cargoFromDossier.charterer, undefined);
  assert.equal(cargoFromDossier.charterer_name, undefined);
  assert.equal(cargoFromDossier.email, undefined);
  assert.equal(cargoFromDossier.phone, undefined);
  assert.equal(cargoFromDossier.contact_name, undefined);

  // Test resolution from open_cargoes (by id or OC- prefix)
  const cargoFromOpen = await findBlindCargoAcrossTables(pglite, `OC-${ocId}`);
  assert.ok(cargoFromOpen);
  assert.equal(cargoFromOpen.source_table, 'open_cargoes');
  assert.equal(cargoFromOpen.reference, `OC-${ocId}`);
  assert.equal(cargoFromOpen.commodity, 'Fertilizer in Big Bags');
  assert.equal(cargoFromOpen.tonnage, 8500);
  assert.equal(cargoFromOpen.pol, 'Valencia (ES)');
  assert.equal(cargoFromOpen.terms, 'FILO');
  // Zero-Leak check:
  assert.equal(cargoFromOpen.company_name, undefined);
  assert.equal(cargoFromOpen.email, undefined);
  assert.equal(cargoFromOpen.phone, undefined);
  assert.equal(cargoFromOpen.contact_name, undefined);

  // Test resolution from broker_private_orders
  const cargoFromBpo = await findBlindCargoAcrossTables(pglite, 'bpo-uuid-3333');
  assert.ok(cargoFromBpo);
  assert.equal(cargoFromBpo.source_table, 'broker_private_orders');
  assert.equal(cargoFromBpo.commodity, 'Wheat in Bulk');
  assert.equal(cargoFromBpo.tonnage, 15000);
  assert.equal(cargoFromBpo.pol, 'Bari (IT)');
  assert.equal(cargoFromBpo.pod, 'Piraeus (GR)');
  // Zero-Leak check:
  assert.equal(cargoFromBpo.charterer_name, undefined);
  assert.equal(cargoFromBpo.email, undefined);
  assert.equal(cargoFromBpo.phone, undefined);
  assert.equal(cargoFromBpo.contact_name, undefined);
});

// ---------------------------------------------------------------------------
// TEST 3: Transacción QUOTE_CARGO
// ---------------------------------------------------------------------------
test('3. Transacción QUOTE_CARGO: marca OPENED en GET, guarda oferta en broker_fixtures con CHECK status=SUBMITTED y bloquea segundo POST cuando max_uses=1', async () => {
  const pglite = await setupTestDb();

  const rawToken = 'quote-atomic-test-token';
  const futureDate = new Date(Date.now() + 86400000).toISOString();

  // Seed ports_master with real verified specs
  await pglite.query(`
    INSERT INTO ports_master (port_name, country_code, unlocode, berth_draft_m, channel_draft_high_m, max_loa_m, max_beam_m, geared_vessel_required)
    VALUES
      ('Sfax', 'TN', 'TNSFA', 10.5, 11.2, 185.0, 28.0, true),
      ('Dakar', 'SN', 'SNDKR', 12.0, 13.0, 220.0, 32.2, false);
  `);

  // Seed dossier & invite
  await pglite.query(`
    INSERT INTO charter_dossiers (id, reference, pol, pod, cargo_name, cargo_volume, session_payload)
    VALUES ('dos-atomic-1', 'RDM/2026-9999', 'Sfax (TN)', 'Dakar (SN)', 'Cement Clinker', 14000,
      '{"pol_name": "Sfax", "pod_name": "Dakar", "terms": "FIOS", "laydaysStartAt": "2026-11-01", "cancellingAt": "2026-11-08"}'::jsonb
    );
  `);

  await pglite.query(`
    INSERT INTO guest_invites (token_hash, invite_type, expediente_id, company_id, company_name, invited_role, invited_email, status, max_uses, use_count, expires_at)
    VALUES ($1, 'QUOTE_CARGO', 'RDM/2026-9999', 42, 'Naviera del Mediterraneo SA', 'CARRIER', 'chartering@naviera.com', 'SENT', 1, 0, $2);
  `, [sha256(rawToken), futureDate]);

  // A) GET request: Marks OPENED, returns blind cargo and port specs
  const getReq = new Request(`https://seacharter.local/api/guest-quote-invite?token=${encodeURIComponent(rawToken)}`, {
    method: 'GET',
  });
  const getRes = await quoteInviteHandler(getReq, {});
  assert.equal(getRes.status, 200);

  const getData = await getRes.json();
  assert.equal(getData.ok, true);
  assert.equal(getData.invite.company_name, 'Naviera del Mediterraneo SA');
  assert.equal(getData.cargo.reference, 'RDM/2026-9999');
  assert.equal(getData.cargo.commodity, 'Cement Clinker');
  assert.equal(getData.pol_specs.berth_draft_m, 10.5);
  assert.equal(getData.pol_specs.geared_vessel_required, true);
  assert.equal(getData.pod_specs.berth_draft_m, 12.0);

  // Verify status updated from SENT to OPENED in database
  const statusCheck = await pglite.query('SELECT status, opened_at FROM guest_invites WHERE token_hash = $1', [sha256(rawToken)]);
  assert.equal(statusCheck.rows[0].status, 'OPENED');
  assert.ok(statusCheck.rows[0].opened_at);

  // B) POST request: First submission succeeds
  const postReq1 = new Request('https://seacharter.local/api/guest-quote-invite', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({
      token: rawToken,
      vessel_name: 'MV MEDITERRANEAN LEADER',
      imo_number: '9512345',
      freight_rate: 31.50,
      rate_basis: 'PER_MT',
      currency: 'USD',
      laycan_ready: '02-05 Nov 2026',
      terms: 'FIOS',
      validity_hours: 24,
      remarks: '1SP 1SB AAAA, 12 hrs SHINC',
      respondent_email: 'chartering@naviera.com',
      subject_to_recap_accepted: true,
    }),
  });

  const postRes1 = await quoteInviteHandler(postReq1, {});
  assert.equal(postRes1.status, 200);
  const postData1 = await postRes1.json();
  assert.equal(postData1.ok, true);
  assert.match(postData1.offer_ref, /^OFF-\d+$/);

  // Verify guest_invites updated to status 'SUBMITTED' (respecting CHECK constraint)
  const inviteAfterPost = await pglite.query('SELECT status, use_count, submitted_at FROM guest_invites WHERE token_hash = $1', [sha256(rawToken)]);
  assert.equal(inviteAfterPost.rows[0].status, 'SUBMITTED');
  assert.equal(inviteAfterPost.rows[0].use_count, 1);
  assert.ok(inviteAfterPost.rows[0].submitted_at);

  // Verify broker_fixtures has the quotation saved under GUEST_INVITE
  const fixRes = await pglite.query('SELECT * FROM broker_fixtures WHERE expediente_id = $1', ['RDM/2026-9999']);
  assert.equal(fixRes.rows.length, 1);
  const fixture = fixRes.rows[0];
  assert.equal(fixture.cargo_source, 'GUEST_INVITE');
  assert.equal(fixture.vessel_name, 'MV MEDITERRANEAN LEADER');
  assert.equal(fixture.vessel_imo, '9512345');
  assert.equal(Number(fixture.freight_rate_usd), 31.5);
  assert.equal(fixture.rate_basis, 'PER_MT');
  assert.equal(fixture.status, 'FIRM_OFFER');
  assert.equal(fixture.is_blind_offer, true);
  assert.ok(fixture.notes.includes('Subject to Recap / Stem'));

  // C) POST request #2: Rejected with HTTP 410 because max_uses = 1 is exhausted
  const postReq2 = new Request('https://seacharter.local/api/guest-quote-invite', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({
      token: rawToken,
      vessel_name: 'MV SECOND VESSEL',
      imo_number: '9999999',
      freight_rate: 30.00,
      subject_to_recap_accepted: true,
    }),
  });

  const postRes2 = await quoteInviteHandler(postReq2, {});
  assert.equal(postRes2.status, 410);
  const postData2 = await postRes2.json();
  assert.equal(postData2.ok, false);

  // D) Validaciones de entrada: rechaza sin subject_to_recap_accepted o con flete <= 0
  const invalidReq1 = new Request('https://seacharter.local/api/guest-quote-invite', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({
      token: rawToken,
      vessel_name: 'MV TEST',
      imo_number: '1234567',
      freight_rate: 30.00,
      subject_to_recap_accepted: false,
    }),
  });
  const invalidRes1 = await quoteInviteHandler(invalidReq1, {});
  assert.equal(invalidRes1.status, 400);

  const invalidReq2 = new Request('https://seacharter.local/api/guest-quote-invite', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({
      token: rawToken,
      vessel_name: 'MV TEST',
      imo_number: '1234567',
      freight_rate: 0,
      subject_to_recap_accepted: true,
    }),
  });
  const invalidRes2 = await quoteInviteHandler(invalidReq2, {});
  assert.equal(invalidRes2.status, 400);
});

// ---------------------------------------------------------------------------
// TEST 4: Flujo SUBMIT_CARGO multiuso (max_uses = 10) y autocompletado protegido
// ---------------------------------------------------------------------------
test('4. Flujo SUBMIT_CARGO multiuso (max_uses = 10): publica carga, protege nominación, mantiene activo y autocompleta puertos', async () => {
  const pglite = await setupTestDb();

  const rawToken = 'multiuse-cargo-token-10';
  const futureDate = new Date(Date.now() + 86400000).toISOString();

  // Seed ports_master
  await pglite.query(`
    INSERT INTO ports_master (port_name, country_code, unlocode, berth_draft_m)
    VALUES
      ('Valencia', 'ES', 'ESVLC', 16.0),
      ('Vallcarca', 'ES', 'ESVLC', 7.5),
      ('Dakar', 'SN', 'SNDKR', 12.0);
  `);

  // Seed SUBMIT_CARGO invite with max_uses = 10
  await pglite.query(`
    INSERT INTO guest_invites (token_hash, invite_type, company_name, invited_role, invited_email, protect_agency_nomination, max_uses, use_count, status, expires_at)
    VALUES ($1, 'SUBMIT_CARGO', 'Agencia Marítima Ibérica SL', 'BROKER', 'orders@agencia.com', true, 10, 0, 'SENT', $2);
  `, [sha256(rawToken), futureDate]);

  // A) Autocompletado protegido de puertos: requiere token activo y devuelve max 10
  const portReq = new Request(`https://seacharter.local/api/guest-cargo-invite?token=${encodeURIComponent(rawToken)}&port_query=val`, {
    method: 'GET',
  });
  const portRes = await cargoInviteHandler(portReq, {});
  assert.equal(portRes.status, 200);
  const portData = await portRes.json();
  assert.equal(portData.ok, true);
  assert.equal(portData.ports.length, 2);
  assert.equal(portData.ports[0].port_name, 'Valencia');
  assert.equal(portData.ports[0].country_code, 'ES');
  assert.equal(portData.ports[0].berth_draft_m, 16.0);

  // Autocompletado con token inválido es rechazado
  const badPortReq = new Request('https://seacharter.local/api/guest-cargo-invite?token=fake-token&port_query=val', {
    method: 'GET',
  });
  const badPortRes = await cargoInviteHandler(badPortReq, {});
  assert.equal(badPortRes.status, 404);

  // B) GET principal ?token=... marca OPENED si estaba en SENT
  const getCargoInviteReq = new Request(`https://seacharter.local/api/guest-cargo-invite?token=${encodeURIComponent(rawToken)}`, {
    method: 'GET',
  });
  const getCargoInviteRes = await cargoInviteHandler(getCargoInviteReq, {});
  assert.equal(getCargoInviteRes.status, 200);
  const getCargoInviteData = await getCargoInviteRes.json();
  assert.equal(getCargoInviteData.ok, true);
  assert.equal(getCargoInviteData.invite.remaining_uses, 10);
  assert.equal(getCargoInviteData.invite.protect_agency_nomination, true);

  // B) POST publicación de carga #1 (con max_uses = 10)
  const postCargoReq1 = new Request('https://seacharter.local/api/guest-cargo-invite', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({
      token: rawToken,
      commodity: 'Granel Agrícola - Cebada',
      quantity_mt: 18000,
      stowage_factor: 1.35,
      pol_name: 'Valencia (ES)',
      pod_name: 'Dakar (SN)',
      laycan_from: '2026-11-15',
      laycan_to: '2026-11-22',
      load_rate: 3000,
      discharge_rate: 2000,
      terms: 'FIOS',
      geared_required: false,
      protect_agency_nomination: true,
      broker_commission_pct: 1.25,
      notes: 'Cargo ready on quay, direct discharge',
      contact_email: 'chartering@agencia.com',
    }),
  });

  const cargoRes1 = await cargoInviteHandler(postCargoReq1, {});
  assert.equal(cargoRes1.status, 200);
  const cargoData1 = await cargoRes1.json();
  assert.equal(cargoData1.ok, true);
  assert.match(cargoData1.cargo_ref, /^CRG-\d+$/);
  assert.equal(cargoData1.remaining_uses, 9);

  // Verify invite state remains active (NOT submitted yet because use_count < max_uses)
  const inviteState1 = await pglite.query('SELECT status, use_count, max_uses FROM guest_invites WHERE token_hash = $1', [sha256(rawToken)]);
  assert.equal(inviteState1.rows[0].status, 'OPENED');
  assert.equal(inviteState1.rows[0].use_count, 1);

  // Verify cargo saved in open_cargoes with GUEST_INVITE origin and agency nomination (Opción A: status OPEN, target_channel BROKERS_ONLY)
  const openCargoRow = await pglite.query('SELECT * FROM open_cargoes WHERE cargo_source = $1', ['GUEST_INVITE']);
  assert.equal(openCargoRow.rows.length, 1);
  const savedCargo = openCargoRow.rows[0];
  assert.equal(savedCargo.pol_name, 'Valencia (ES)');
  assert.equal(savedCargo.pod_name, 'Dakar (SN)');
  assert.equal(Number(savedCargo.tonnage), 18000);
  assert.equal(savedCargo.commodity, 'Granel Agrícola - Cebada');
  assert.equal(savedCargo.status, 'OPEN');
  assert.equal(savedCargo.target_channel, 'BROKERS_ONLY');
  assert.equal(savedCargo.cargo_source, 'GUEST_INVITE');
  assert.equal(savedCargo.protect_agency_nomination, true);
  assert.equal(Number(savedCargo.broker_commission_pct), 1.25);

  // Verificar consulta de Broker Desk: GET /api/v1/owner/inquiries?viewer=broker devuelve la carga GUEST_INVITE
  const brokerDeskReq = new Request('https://seacharter.local/api/v1/owner/inquiries?viewer=broker&channel=broker', {
    headers: { Accept: 'application/json', 'x-role': 'BROKER' },
  });
  const brokerDeskRes = await ownerInquiriesHandler(brokerDeskReq, {});
  assert.equal(brokerDeskRes.status, 200);
  const brokerDeskData = await brokerDeskRes.json();
  assert.equal(brokerDeskData.success, true);
  const foundGuestCargo = brokerDeskData.inquiries.find((i) => i.cargo_source === 'GUEST_INVITE');
  assert.ok(foundGuestCargo, 'Broker Desk debe incluir la carga GUEST_INVITE en Cargas Disponibles');
  assert.equal(foundGuestCargo.status, 'OPEN');
  assert.equal(foundGuestCargo.target_channel, 'BROKERS_ONLY');
  assert.equal(foundGuestCargo.protect_agency_nomination, true);
  assert.equal(foundGuestCargo.polName, 'Valencia (ES)');
  assert.equal(foundGuestCargo.podName, 'Dakar (SN)');
  assert.equal(foundGuestCargo.cargoQtyMt, 18000);

  // Verificar aislamiento estricto de Portal Armador: GET /api/v1/owner/inquiries (rol OWNER) NUNCA devuelve la carga BROKERS_ONLY
  const ownerPortalReq = new Request('https://seacharter.local/api/v1/owner/inquiries', {
    headers: { Accept: 'application/json', 'x-role': 'OWNER' },
  });
  const ownerPortalRes = await ownerInquiriesHandler(ownerPortalReq, {});
  assert.equal(ownerPortalRes.status, 200);
  const ownerPortalData = await ownerPortalRes.json();
  assert.equal(ownerPortalData.success, true);
  const ownerFoundGuest = (ownerPortalData.inquiries || []).find((i) => i.cargo_source === 'GUEST_INVITE' || i.target_channel === 'BROKERS_ONLY');
  assert.equal(ownerFoundGuest, undefined, 'Portal Armador NUNCA debe ver cargas GUEST_INVITE ni BROKERS_ONLY');

  // C) POST publicación de carga #2 sigue funcionando con el mismo token
  const postCargoReq2 = new Request('https://seacharter.local/api/guest-cargo-invite', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({
      token: rawToken,
      commodity: 'Cemento en Big Bags',
      quantity_mt: 10000,
      pol_name: 'Vallcarca (ES)',
      pod_name: 'Dakar (SN)',
    }),
  });

  const cargoRes2 = await cargoInviteHandler(postCargoReq2, {});
  assert.equal(cargoRes2.status, 200);
  const cargoData2 = await cargoRes2.json();
  assert.equal(cargoData2.ok, true);
  assert.equal(cargoData2.remaining_uses, 8);

  const inviteState2 = await pglite.query('SELECT use_count FROM guest_invites WHERE token_hash = $1', [sha256(rawToken)]);
  assert.equal(inviteState2.rows[0].use_count, 2);
});

test('5. Diagnóstico y Visibilidad CRG-85 en Broker Desk y aislamiento estricto en Portal Armador', async () => {
  const pglite = await setupTestDb();
  setTestPool(pglite);

  // Sembrar carga existente CRG-85 en open_cargoes (conforme descripción de diagnóstico)
  await pglite.query(`
    INSERT INTO open_cargoes (
      id, pol_name, pod_name, tonnage, commodity, status, cargo_source, target_channel,
      kyc_status, shipper_plan_tier, company_name, charterer_name, protect_agency_nomination,
      laycan_from, laycan_to, created_at
    ) VALUES (
      85, 'Bilbao (ES)', 'Casablanca (MA)', 5500, 'Siderúrgico - Bobinas Acero', 'OPEN', 'GUEST_INVITE', 'BROKERS_ONLY',
      'VERIFIED', NULL, 'Metalúrgica del Norte SA', 'Metalúrgica del Norte SA', true,
      '2026-12-01', '2026-12-10', NOW()
    );
  `);

  // A) Broker Desk consulta GET /api/v1/owner/inquiries?viewer=broker con x-role: BROKER
  const brokerReq = new Request('https://seacharter.local/api/v1/owner/inquiries?viewer=broker&channel=broker', {
    headers: { Accept: 'application/json', 'x-role': 'BROKER' },
  });
  const brokerRes = await ownerInquiriesHandler(brokerReq, {});
  assert.equal(brokerRes.status, 200);
  const brokerData = await brokerRes.json();
  assert.equal(brokerData.success, true);

  const crg85 = brokerData.inquiries.find((c) => c.id === 'CRG-85' || c.rawId === 85);
  assert.ok(crg85, 'CRG-85 debe ser devuelta a la Mesa de Bróker');
  assert.equal(crg85.id, 'CRG-85');
  assert.equal(crg85.cargo_source, 'GUEST_INVITE');
  assert.equal(crg85.status, 'OPEN');
  assert.equal(crg85.target_channel, 'BROKERS_ONLY');
  assert.equal(crg85.kyc_status, 'VERIFIED');
  assert.equal(crg85.protect_agency_nomination, true);
  assert.equal(crg85.polName, 'Bilbao (ES)');
  assert.equal(crg85.podName, 'Casablanca (MA)');
  assert.equal(crg85.cargoQtyMt, 5500);
  assert.equal(crg85.laycanStart, '2026-12-01');
  assert.equal(crg85.laycanEnd, '2026-12-10');
  assert.equal(crg85.laydaysStartAt, '2026-12-01');
  assert.equal(crg85.cancellingAt, '2026-12-10');

  // B) Portal Armador consulta GET /api/v1/owner/inquiries con x-role: OWNER
  const ownerReq = new Request('https://seacharter.local/api/v1/owner/inquiries', {
    headers: { Accept: 'application/json', 'x-role': 'OWNER' },
  });
  const ownerRes = await ownerInquiriesHandler(ownerReq, {});
  assert.equal(ownerRes.status, 200);
  const ownerData = await ownerRes.json();
  assert.equal(ownerData.success, true);

  const ownerCrg85 = (ownerData.inquiries || []).find((c) => c.id === 'CRG-85' || c.rawId === 85 || c.target_channel === 'BROKERS_ONLY');
  assert.equal(ownerCrg85, undefined, 'Portal Armador NUNCA debe ver CRG-85 ni cargas con target_channel = BROKERS_ONLY');

  // C) Verificar presencia de badges en el código fuente de BrokerDeskWorkspace.jsx
  const brokerDeskSrc = readFileSync(path.resolve('./src/components/BrokerDeskWorkspace.jsx'), 'utf8');
  assert.match(brokerDeskSrc, /Invitado · Magic Link/, 'Debe incluir la insignia visual Invitado · Magic Link');
  assert.match(brokerDeskSrc, /Agencia Protegida/, 'Debe incluir badge adicional de Agencia Protegida cuando protect_agency_nomination es true');
  assert.match(brokerDeskSrc, /cargo_source === 'GUEST_INVITE'/, 'Debe distinguir explícitamente GUEST_INVITE en BrokerDeskWorkspace');
});

test('6. Visibilidad de ofertas de invitados (OFF-256 / DataBridge CRM) en Pipeline Fixtures y cruce reactivo con Mercado & Cargas', async () => {
  const pglite = await setupTestDb();
  setTestPool(pglite);

  // Sembrar oferta OFF-256 idéntica a la existente en producción (expediente_id = '86', broker_user_id = 'DataBridge CRM')
  await pglite.query(`
    INSERT INTO broker_fixtures (
      id, broker_user_id, expediente_id, charterer_cargo_id, cargo_route_id, cargo_source,
      counterparty_name, vessel_name, vessel_imo, load_port, discharge_port,
      cargo_type, quantity_mt, freight_rate_usd, freight_rate, rate_basis, commission_pct,
      status, is_blind_offer, invite_id, created_at, updated_at
    ) VALUES (
      256, 'DataBridge CRM', '86', 'CRG-86', 'ROU-86', 'GUEST_INVITE',
      'Guest Carrier Ltd', 'MV AEGEAN BREEZE', '9123456', 'Valencia (ES)', 'Algiers (DZ)',
      'Wheat in Bulk', 6000, 26.50, 26.50, 'PER_MT', 1.25,
      'FIRM_OFFER', true, 101, NOW(), NOW()
    );
  `);

  // 1) El endpoint GET de Pipeline Fixtures debe devolver OFF-256 a un bróker con OTRO userId
  const differentBrokerUserId = 'user-broker-assigned-999';
  const getReq = new Request(`https://seacharter.local/api/broker-fixtures?brokerUserId=${differentBrokerUserId}`, {
    headers: { Accept: 'application/json', 'x-role': 'BROKER', 'x-user-id': differentBrokerUserId },
  });

  const getRes = await brokerFixturesHandler(getReq, {});
  assert.equal(getRes.status, 200);
  const data = await getRes.json();
  assert.equal(data.success, true);
  assert.ok(Array.isArray(data.fixtures));

  const off256 = data.fixtures.find((f) => f.id === 256 || String(f.id) === '256');
  assert.ok(off256, 'OFF-256 (GUEST_INVITE / DataBridge CRM) debe devolverse a cualquier bróker en Pipeline Fixtures');

  // Asegurar que el JSON devuelto incluya todos los campos requeridos
  assert.equal(off256.id, 256);
  assert.equal(off256.expediente_id, '86');
  assert.equal(off256.charterer_cargo_id, 'CRG-86');
  assert.equal(off256.cargo_route_id, 'ROU-86');
  assert.equal(off256.cargo_source, 'GUEST_INVITE');
  assert.equal(off256.counterparty_name, 'Guest Carrier Ltd');
  assert.equal(off256.vessel_name, 'MV AEGEAN BREEZE');
  assert.equal(off256.vessel_imo, '9123456');
  assert.equal(Number(off256.freight_rate_usd), 26.50);
  assert.equal(off256.rate_basis, 'PER_MT');
  assert.equal(off256.status, 'FIRM_OFFER');
  assert.equal(off256.is_blind_offer, true);
  assert.equal(off256.invite_id, 101);
  assert.ok(off256.created_at);

  // 2) Helper de normalización y cruce:
  // Comprobar que normalizeCargoRef compara equivalentemente '86', 'CRG-86', 'OC-86', 'RDM/...' y 'BPO-...'
  assert.equal(normalizeCargoRef('86'), '86');
  assert.equal(normalizeCargoRef('CRG-86'), '86');
  assert.equal(normalizeCargoRef('crg-86'), '86');
  assert.equal(normalizeCargoRef('CRG_86'), '86');
  assert.equal(normalizeCargoRef('OC-86'), '86');
  assert.equal(normalizeCargoRef('oc-86'), '86');
  assert.equal(normalizeCargoRef('RDM/2026-9999'), 'rdm/2026-9999');
  assert.equal(normalizeCargoRef('BPO-45'), 'bpo-45');

  // Comprobar que asocia correctamente CRG-86 (rawId: 86) con expediente_id: '86'
  const cargoCrg86 = {
    id: 'CRG-86',
    rawId: 86,
    polName: 'Valencia (ES)',
    podName: 'Algiers (DZ)',
  };
  assert.equal(isCargoMatchingFixture(cargoCrg86, off256), true, 'CRG-86 debe cruzar con OFF-256 por expediente_id / charterer_cargo_id');

  const offersFor86 = getOffersForCargo(cargoCrg86, data.fixtures);
  assert.equal(offersFor86.length, 1);
  assert.equal(offersFor86[0].id, 256);

  // Formato del aviso monocotización
  const singleLabel = formatOfferBadgeLabel(offersFor86);
  assert.equal(singleLabel, 'Oferta recibida · $26.50/MT · OFF-256 →');

  // Formato del aviso multioferta
  const multiLabel = formatOfferBadgeLabel([
    { id: 256, freight_rate_usd: 26.50, rate_basis: 'PER_MT' },
    { id: 257, freight_rate_usd: 28.00, rate_basis: 'PER_MT' },
  ]);
  assert.equal(multiLabel, '2 Ofertas recibidas (mejor: $26.50/MT) →');

  // 3) Inspección estática de BrokerDeskWorkspace.jsx para asegurar cableado completo
  const brokerDeskSrc = readFileSync(path.resolve('./src/components/BrokerDeskWorkspace.jsx'), 'utf8');
  assert.match(brokerDeskSrc, /normalizeCargoRef/, 'BrokerDeskWorkspace debe importar y usar normalizeCargoRef');
  assert.match(brokerDeskSrc, /handleJumpToOffers/, 'BrokerDeskWorkspace debe implementar handleJumpToOffers');
  assert.match(brokerDeskSrc, /data-fixture-id=/, 'BrokerDeskWorkspace debe marcar filas con data-fixture-id');
  assert.match(brokerDeskSrc, /highlightedFixtureId/, 'BrokerDeskWorkspace debe gestionar highlightedFixtureId para foco visual');
  assert.match(brokerDeskSrc, /scrollIntoView/, 'BrokerDeskWorkspace debe realizar scrollIntoView al saltar a la oferta');
});
