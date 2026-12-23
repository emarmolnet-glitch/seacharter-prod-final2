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

const guestDealInviteModule = loadTs('./netlify/functions/guest-deal-invite.ts');
const guestDealInviteHandler = guestDealInviteModule.default;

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
      id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
      broker_fixture_id text,
      pol_name text NOT NULL,
      pod_name text NOT NULL,
      cargo_product text NOT NULL,
      cargo_qty_mt numeric NOT NULL,
      charterer_email text,
      client_email text,
      owner_email text,
      counterparty_email text,
      laycan_start text,
      laycan_end text,
      status text NOT NULL DEFAULT 'PENDING',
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

test('1. POST /api/guest-deal-invite (UPLOAD_MANDATE) guarda mandato con SHA-256, pasa mandate_verified a true, registra MANDATE_UPLOADED_TO_VAULT y rechaza MIME invalido o > 4 MB con 400', async () => {
  const db = await setupTestDb();

  const dealToken = 'deal-token-mandate-upload-1';
  const dealTokenHash = sha256(dealToken);

  await db.query(`
    INSERT INTO guest_invites (
      id, token_hash, invite_type, expediente_id, company_name, invited_role,
      invited_email, status, expires_at
    ) VALUES (
      101, $1, 'DEAL_ROOM', '1001', 'Charterer Trading SL', 'CHARTERER',
      'charterer@trading.com', 'OPENED', NOW() + INTERVAL '2 days'
    );
  `, [dealTokenHash]);

  await db.query(`
    INSERT INTO broker_fixtures (
      id, broker_user_id, counterparty_name, counterparty_email,
      load_port, discharge_port, cargo_type, quantity_mt, freight_rate_usd,
      status, blind_status, charterer_cargo_id, deal_invite_id, timeline_events_json
    ) VALUES (
      1001, 'broker-99', 'Owner Maritime Corp', 'owner@maritime.com',
      'Castellón', 'Arzew', 'Fertilizantes', 5000, 29.50,
      'ON_SUBS', 'accepted_by_charterer', NULL, 101, '[]'::jsonb
    );
  `);

  // Subcaso A: Rechazar MIME inválido con 400
  const reqInvalidMime = new Request('http://localhost/api/guest-deal-invite', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({
      token: dealToken,
      action: 'UPLOAD_MANDATE',
      file_name: 'virus_script.exe',
      mime_type: 'application/x-msdownload',
      data_url: 'data:application/x-msdownload;base64,TVqQAAMAAAAEAAAA//8AALgAAAAAAAAAQAAaAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAA',
    }),
  });
  const resInvalidMime = await guestDealInviteHandler(reqInvalidMime, {});
  assert.equal(resInvalidMime.status, 400);
  const jsonInvalidMime = await resInvalidMime.json();
  assert.equal(jsonInvalidMime.ok, false);

  // Subcaso B: Rechazar archivo > 4 MB con 400
  const bigBuffer = Buffer.alloc(4.5 * 1024 * 1024, 0x41); // 4.5 MB
  const reqBigFile = new Request('http://localhost/api/guest-deal-invite', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({
      token: dealToken,
      action: 'UPLOAD_MANDATE',
      file_name: 'mandato_muy_grande.pdf',
      mime_type: 'application/pdf',
      data_url: `data:application/pdf;base64,${bigBuffer.toString('base64')}`,
    }),
  });
  const resBigFile = await guestDealInviteHandler(reqBigFile, {});
  assert.equal(resBigFile.status, 400);
  const jsonBigFile = await resBigFile.json();
  assert.equal(jsonBigFile.ok, false);

  // Subcaso C: Subida exitosa de mandato PDF válido
  const validPdfBuffer = Buffer.from('%PDF-1.4\n1 0 obj\n<< /Type /Catalog >>\nendobj\ntrailer\n<< /Root 1 0 R >>\n%%EOF');
  const expectedSha256 = crypto.createHash('sha256').update(validPdfBuffer).digest('hex');

  const reqValid = new Request('http://localhost/api/guest-deal-invite', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({
      token: dealToken,
      action: 'UPLOAD_MANDATE',
      file_name: 'Mandato_Comercial_Oficial_2026.pdf',
      mime_type: 'application/pdf',
      data_url: `data:application/pdf;base64,${validPdfBuffer.toString('base64')}`,
    }),
  });
  const resValid = await guestDealInviteHandler(reqValid, {});
  assert.equal(resValid.status, 200);
  const jsonValid = await resValid.json();
  assert.equal(jsonValid.ok, true);
  assert.equal(jsonValid.mandate_verified, true);
  assert.equal(jsonValid.sha256, expectedSha256);
  assert.equal(jsonValid.sha256_prefix, expectedSha256.slice(0, 12));

  // Verificar en BD que cargo_inquiries se guardó con SHA-256 y VERIFIED
  const inqCheck = await db.query(
    `SELECT * FROM cargo_inquiries WHERE broker_fixture_id = '1001';`
  );
  assert.equal(inqCheck.rows.length, 1);
  const inqRow = inqCheck.rows[0];
  assert.equal(inqRow.mandate_status, 'VERIFIED');
  assert.equal(inqRow.mandate_doc_sha256, expectedSha256);
  assert.equal(inqRow.pol_name, 'Castellón');
  assert.equal(inqRow.pod_name, 'Arzew');
  assert.equal(inqRow.cargo_product, 'Fertilizantes');
  assert.equal(Number(inqRow.cargo_qty_mt), 5000);
  assert.ok(inqRow.mandate_proof_data.startsWith('data:application/pdf;base64,'));

  // Verificar que se registró MANDATE_UPLOADED_TO_VAULT en timeline_events_json
  const fixCheck = await db.query(`SELECT timeline_events_json FROM broker_fixtures WHERE id = 1001;`);
  const events = fixCheck.rows[0].timeline_events_json;
  const uploadEvent = events.find((e) => e.type === 'MANDATE_UPLOADED_TO_VAULT');
  assert.ok(uploadEvent, 'Debe existir evento MANDATE_UPLOADED_TO_VAULT en timeline_events_json');
  assert.equal(uploadEvent.uploaded_by_role, 'CHARTERER');
  assert.equal(uploadEvent.sha256_prefix, expectedSha256.slice(0, 12));

  // Verificar GET de guest-deal-invite ahora retorna mandate_verified: true, invited_email e invited_role
  const getReq = new Request(`http://localhost/api/guest-deal-invite?token=${encodeURIComponent(dealToken)}`);
  const getRes = await guestDealInviteHandler(getReq, {});
  assert.equal(getRes.status, 200);
  const getJson = await getRes.json();
  assert.equal(getJson.mandate_verified, true);
  assert.equal(getJson.invited_email, 'charterer@trading.com');
  assert.equal(getJson.invited_role, 'CHARTERER');

  // Subcaso D: Si charterer_cargo_id era 'CRG-888', tras UPLOAD_MANDATE sigue siendo 'CRG-888' y mandate_verified pasa a true
  const dealToken888 = 'deal-token-crg-888';
  const dealTokenHash888 = sha256(dealToken888);

  await db.query(`
    INSERT INTO guest_invites (
      id, token_hash, invite_type, expediente_id, company_name, invited_role,
      invited_email, status, expires_at
    ) VALUES (
      188, $1, 'DEAL_ROOM', '1088', 'Cargador Directo SL', 'CHARTERER',
      'cargador@directo.com', 'OPENED', NOW() + INTERVAL '2 days'
    );
  `, [dealTokenHash888]);

  await db.query(`
    INSERT INTO broker_fixtures (
      id, broker_user_id, counterparty_name, counterparty_email,
      load_port, discharge_port, cargo_type, quantity_mt, freight_rate_usd,
      status, blind_status, charterer_cargo_id, deal_invite_id, timeline_events_json
    ) VALUES (
      1088, 'broker-99', 'Armador Barco SA', 'barco@armador.com',
      'Tarragona', 'Argel', 'Trigo', 3000, 25.00,
      'ON_SUBS', 'accepted_by_charterer', 'CRG-888', 188, '[]'::jsonb
    );
  `);

  const req888 = new Request('http://localhost/api/guest-deal-invite', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({
      token: dealToken888,
      action: 'UPLOAD_MANDATE',
      file_name: 'mandato_crg_888.pdf',
      mime_type: 'application/pdf',
      data_url: `data:application/pdf;base64,${validPdfBuffer.toString('base64')}`,
    }),
  });
  const res888 = await guestDealInviteHandler(req888, {});
  assert.equal(res888.status, 200);
  const json888 = await res888.json();
  assert.equal(json888.ok, true);
  assert.equal(json888.mandate_verified, true);

  // Verificar que charterer_cargo_id sigue siendo exactamente 'CRG-888'
  const fixCheck888 = await db.query(`SELECT charterer_cargo_id FROM broker_fixtures WHERE id = 1088;`);
  assert.equal(fixCheck888.rows[0].charterer_cargo_id, 'CRG-888');

  // Verificar que GET retorna mandate_verified: true
  const getReq888 = new Request(`http://localhost/api/guest-deal-invite?token=${encodeURIComponent(dealToken888)}`);
  const getRes888 = await guestDealInviteHandler(getReq888, {});
  assert.equal(getRes888.status, 200);
  const getJson888 = await getRes888.json();
  assert.equal(getJson888.mandate_verified, true);
});

test('2. Zero-Leak pre-cierre: con status = ON_SUBS, GET guest-recap-invite devuelve mandate_verified: true y mandate_release.available === false (sin datos confidenciales), y POST DOWNLOAD_MANDATE_VAULT responde 403', async () => {
  const db = await setupTestDb();

  const recapToken = 'recap-token-pre-cierre-2';
  const recapTokenHash = sha256(recapToken);

  await db.query(`
    INSERT INTO guest_invites (
      id, token_hash, invite_type, expediente_id, company_name, invited_role,
      invited_email, status, expires_at
    ) VALUES (
      201, $1, 'RECAP_OWNER', '2001', 'Armadora del Mediterráneo SA', 'OWNER',
      'owner@armadora.com', 'OPENED', NOW() + INTERVAL '2 days'
    );
  `, [recapTokenHash]);

  const mandateSha = 'abcdef0123456789abcdef0123456789abcdef0123456789abcdef0123456789';
  const secretBase64 = 'data:application/pdf;base64,JVBERi0xLjQKJcTl8uXr...CONFIDENTIAL_MANDATE...';
  const mandateUuid2 = 'f47ac10b-58cc-4372-a567-0e02b2c3d479';

  await db.query(`
    INSERT INTO cargo_inquiries (
      id, broker_fixture_id, pol_name, pod_name, cargo_product, cargo_qty_mt, mandate_status, mandate_proof_data, mandate_proof_name, mandate_doc_sha256
    ) VALUES (
      $1::uuid, '2001', 'Valencia', 'Génova', 'Azulejos', 6000, 'VERIFIED', $2, 'Mandato_Privado_Cargador.pdf', $3
    );
  `, [mandateUuid2, secretBase64, mandateSha]);

  await db.query(`
    INSERT INTO broker_fixtures (
      id, broker_user_id, counterparty_name, counterparty_email,
      load_port, discharge_port, cargo_type, quantity_mt, freight_rate_usd,
      status, blind_status, charterer_cargo_id, recap_owner_invite_id, timeline_events_json
    ) VALUES (
      2001, 'broker-88', 'Armadora del Mediterráneo SA', 'owner@armadora.com',
      'Valencia', 'Génova', 'Azulejos', 6000, 26.00,
      'ON_SUBS', 'broker_identified_unlocked', $1, 201, '[]'::jsonb
    );
  `, [mandateUuid2]);

  await db.query(`
    INSERT INTO fixture_recaps (
      id, fixture_id, workflow_stage, version, charter_party_number
    ) VALUES (
      201, '2001', 'CP_SENT_FOR_VERIFICATION', 1, 'CP-2026-2001'
    );
  `);

  // Subcaso A: GET antes del cierre (status = ON_SUBS)
  const getReq = new Request(`http://localhost/api/guest-recap-invite?token=${encodeURIComponent(recapToken)}`);
  const getRes = await guestRecapInviteHandler(getReq, {});
  assert.equal(getRes.status, 200);
  const getJson = await getRes.json();

  assert.equal(getJson.mandate_verified, true);
  assert.equal(getJson.invited_email, 'owner@armadora.com');
  assert.equal(getJson.invited_role, 'OWNER');
  assert.ok(getJson.mandate_release);
  assert.equal(getJson.mandate_release.available, false);

  // ZERO-LEAK estricto: PROHIBIDO incluir mandate_proof_data, mandate_proof_name ni mandate_doc_sha256
  assert.equal(getJson.mandate_proof_data, undefined);
  assert.equal(getJson.mandate_proof_name, undefined);
  assert.equal(getJson.mandate_doc_sha256, undefined);
  const rawString = JSON.stringify(getJson);
  assert.ok(!rawString.includes('CONFIDENTIAL_MANDATE'));
  assert.ok(!rawString.includes('Mandato_Privado_Cargador'));

  // Subcaso B: POST DOWNLOAD_MANDATE_VAULT antes del cierre responde 403 Forbidden
  const downloadReq = new Request('http://localhost/api/guest-recap-invite', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({
      token: recapToken,
      action: 'DOWNLOAD_MANDATE_VAULT',
    }),
  });
  const downloadRes = await guestRecapInviteHandler(downloadReq, {});
  assert.equal(downloadRes.status, 403);
  const downloadJson = await downloadRes.json();
  assert.equal(downloadJson.ok, false);
});

test('3. Liberacion al cierre: con status = FIXED (o CP_FINAL_ISSUED), GET devuelve mandate_release.available === true y POST DOWNLOAD_MANDATE_VAULT devuelve 200 con archivo y registra MANDATE_ACCESSED_BY_OWNER en timeline_events_json (y 410 si token expiro)', async () => {
  const db = await setupTestDb();

  const recapToken = 'recap-token-cierre-3';
  const recapTokenHash = sha256(recapToken);

  await db.query(`
    INSERT INTO guest_invites (
      id, token_hash, invite_type, expediente_id, company_name, invited_role,
      invited_email, status, expires_at
    ) VALUES (
      301, $1, 'RECAP_OWNER', '3001', 'Armadora Global Shipping', 'OWNER',
      'owner@globalshipping.com', 'OPENED', NOW() + INTERVAL '2 days'
    );
  `, [recapTokenHash]);

  const mandateSha = '11223344556677889900aabbccddeeff11223344556677889900aabbccddeeff';
  const fileDataUrl = 'data:application/pdf;base64,JVBERi0xLjQKJcTl8uXr...MANDATO_LIBERADO_AL_CIERRE...';
  const mandateUuid3 = 'a1b2c3d4-e5f6-4789-abcd-ef0123456789';

  await db.query(`
    INSERT INTO cargo_inquiries (
      id, broker_fixture_id, pol_name, pod_name, cargo_product, cargo_qty_mt, mandate_status, mandate_proof_data, mandate_proof_name, mandate_doc_sha256
    ) VALUES (
      $1::uuid, '3001', 'Santander', 'Rotterdam', 'Acero', 8000, 'VERIFIED', $2, 'Mandato_Comercial_Liberado.pdf', $3
    );
  `, [mandateUuid3, fileDataUrl, mandateSha]);

  await db.query(`
    INSERT INTO broker_fixtures (
      id, broker_user_id, counterparty_name, counterparty_email,
      load_port, discharge_port, cargo_type, quantity_mt, freight_rate_usd,
      status, blind_status, charterer_cargo_id, recap_owner_invite_id, timeline_events_json
    ) VALUES (
      3001, 'broker-77', 'Armadora Global Shipping', 'owner@globalshipping.com',
      'Santander', 'Rotterdam', 'Acero', 8000, 31.00,
      'FIXED', 'fixed', $1, 301, '[]'::jsonb
    );
  `, [mandateUuid3]);

  await db.query(`
    INSERT INTO fixture_recaps (
      id, fixture_id, workflow_stage, version, charter_party_number
    ) VALUES (
      301, '3001', 'CP_FINAL_ISSUED', 1, 'CP-2026-3001'
    );
  `);

  // Subcaso A: GET tras el cierre devuelve available: true y sha256_prefix
  const getReq = new Request(`http://localhost/api/guest-recap-invite?token=${encodeURIComponent(recapToken)}`);
  const getRes = await guestRecapInviteHandler(getReq, {});
  assert.equal(getRes.status, 200);
  const getJson = await getRes.json();

  assert.equal(getJson.mandate_verified, true);
  assert.equal(getJson.invited_email, 'owner@globalshipping.com');
  assert.equal(getJson.invited_role, 'OWNER');
  assert.ok(getJson.mandate_release);
  assert.equal(getJson.mandate_release.available, true);
  assert.equal(getJson.mandate_release.sha256_prefix, mandateSha.slice(0, 12));

  // No enviar base64 pesado en GET
  assert.equal(getJson.mandate_proof_data, undefined);

  // Subcaso B: POST DOWNLOAD_MANDATE_VAULT devuelve 200 con archivo y registra evento
  const downloadReq = new Request('http://localhost/api/guest-recap-invite', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({
      token: recapToken,
      action: 'DOWNLOAD_MANDATE_VAULT',
    }),
  });
  const downloadRes = await guestRecapInviteHandler(downloadReq, {});
  assert.equal(downloadRes.status, 200);
  const downloadJson = await downloadRes.json();
  assert.equal(downloadJson.ok, true);
  assert.equal(downloadJson.file_name, 'Mandato_Comercial_Liberado.pdf');
  assert.equal(downloadJson.data_url, fileDataUrl);
  assert.equal(downloadJson.sha256, mandateSha);

  // Verificar que se registró MANDATE_ACCESSED_BY_OWNER en timeline_events_json
  const fixCheck = await db.query(`SELECT timeline_events_json FROM broker_fixtures WHERE id = 3001;`);
  const events = fixCheck.rows[0].timeline_events_json;
  const accessEvent = events.find((e) => e.type === 'MANDATE_ACCESSED_BY_OWNER');
  assert.ok(accessEvent, 'Debe existir evento MANDATE_ACCESSED_BY_OWNER');
  assert.equal(accessEvent.owner_email, 'owner@globalshipping.com');
  assert.equal(accessEvent.sha256_prefix, mandateSha.slice(0, 12));

  // Subcaso C: Rechazar con 410 si el token expiró
  await db.query(`UPDATE guest_invites SET expires_at = NOW() - INTERVAL '1 hour' WHERE id = 301;`);
  const expiredReq = new Request('http://localhost/api/guest-recap-invite', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({
      token: recapToken,
      action: 'DOWNLOAD_MANDATE_VAULT',
    }),
  });
  const expiredRes = await guestRecapInviteHandler(expiredReq, {});
  assert.equal(expiredRes.status, 410);
});

test('4. Empaquetado zipFunction confirma routes: [] en guest-deal-invite.ts, guest-recap-invite.ts y broker-fixtures.ts', async () => {
  const { zipFunction } = await import('/opt/buildhome/node-deps/node_modules/@netlify/zip-it-and-ship-it/dist/main.js');

  const zipDeal = await zipFunction('netlify/functions/guest-deal-invite.ts', '/tmp/fn-test-deal');
  assert.deepEqual(zipDeal.routes, [], 'guest-deal-invite.ts no debe exportar rutas personalizadas incompatibles');

  const zipRecap = await zipFunction('netlify/functions/guest-recap-invite.ts', '/tmp/fn-test-recap');
  assert.deepEqual(zipRecap.routes, [], 'guest-recap-invite.ts no debe exportar rutas personalizadas incompatibles');

  const zipBroker = await zipFunction('netlify/functions/broker-fixtures.ts', '/tmp/fn-test-broker');
  assert.deepEqual(zipBroker.routes, [], 'broker-fixtures.ts no debe exportar rutas personalizadas incompatibles');
});

test('5. POST / PATCH broker-fixtures con UPLOAD_MANDATE permite al broker adjuntar mandato, rechaza roles no autorizados con 403 y actualiza cargo_inquiries', async () => {
  const db = await setupTestDb();

  await db.query(`
    INSERT INTO broker_fixtures (
      id, broker_user_id, counterparty_name, counterparty_email,
      load_port, discharge_port, cargo_type, quantity_mt, freight_rate_usd,
      status, blind_status, charterer_cargo_id, timeline_events_json
    ) VALUES (
      5001, 'broker-alpha', 'Client Shipper Corp', 'shipper@corp.com',
      'Bilbao', 'Dunkerque', 'Mineral', 10000, 22.00,
      'ON_SUBS', 'accepted_by_charterer', NULL, '[]'::jsonb
    );
  `);

  // Subcaso A: Rechazar rol no autorizado (ej. OWNER) con 403
  const reqUnauthorized = new Request('http://localhost/api/broker-fixtures', {
    method: 'PATCH',
    headers: { 'Content-Type': 'application/json', 'x-role': 'OWNER' },
    body: JSON.stringify({
      id: 5001,
      action: 'UPLOAD_MANDATE',
      file_name: 'mandato.pdf',
      mime_type: 'application/pdf',
      data_url: 'data:application/pdf;base64,JVBERi0xLjQKJcTl8uXr',
    }),
  });
  const resUnauthorized = await brokerFixturesHandler(reqUnauthorized, {});
  assert.equal(resUnauthorized.status, 403);

  // Subcaso B: Broker autorizado sube mandato
  const testBuffer = Buffer.from('%PDF-1.4\nBROKER_ATTACHED_MANDATE\n%%EOF');
  const expectedSha = crypto.createHash('sha256').update(testBuffer).digest('hex');

  const reqAuthorized = new Request('http://localhost/api/broker-fixtures', {
    method: 'PATCH',
    headers: { 'Content-Type': 'application/json', 'x-role': 'BROKER' },
    body: JSON.stringify({
      id: 5001,
      action: 'UPLOAD_MANDATE',
      file_name: 'Mandato_Recibido_WhatsApp.pdf',
      mime_type: 'application/pdf',
      data_url: `data:application/pdf;base64,${testBuffer.toString('base64')}`,
    }),
  });
  const resAuthorized = await brokerFixturesHandler(reqAuthorized, {});
  assert.equal(resAuthorized.status, 200);
  const jsonAuthorized = await resAuthorized.json();
  assert.equal(jsonAuthorized.success, true);
  assert.equal(jsonAuthorized.mandate_verified, true);
  assert.equal(jsonAuthorized.sha256, expectedSha);

  // Verificar en BD que cargo_inquiries se guardó con SHA-256, VERIFIED y campos NOT NULL
  const inq = await db.query(`SELECT * FROM cargo_inquiries WHERE broker_fixture_id = '5001';`);
  assert.equal(inq.rows.length, 1);
  assert.equal(inq.rows[0].mandate_status, 'VERIFIED');
  assert.equal(inq.rows[0].mandate_doc_sha256, expectedSha);
  assert.equal(inq.rows[0].pol_name, 'Bilbao');
  assert.equal(inq.rows[0].pod_name, 'Dunkerque');
  assert.equal(inq.rows[0].cargo_product, 'Mineral');
  assert.equal(Number(inq.rows[0].cargo_qty_mt), 10000);

  const fix = await db.query(`SELECT timeline_events_json FROM broker_fixtures WHERE id = 5001;`);
  const ev = fix.rows[0].timeline_events_json.find(e => e.type === 'MANDATE_UPLOADED_TO_VAULT');
  assert.ok(ev);
  assert.equal(ev.uploaded_by_role, 'BROKER');
});
