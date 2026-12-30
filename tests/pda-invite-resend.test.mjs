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

const sendPdaInviteModule = loadTs('./netlify/functions/send-pda-invite.ts');
const sendPdaInviteHandler = sendPdaInviteModule.default;

const guestPdaInviteModule = loadTs('./netlify/functions/guest-pda-invite.ts');
const guestPdaInviteHandler = guestPdaInviteModule.default;

import { ALLOWED_ROLES, sanitizeRole } from '../src/utils/registerInviteParams.mjs';

function sha256(str) {
  return crypto.createHash('sha256').update(String(str || '').trim()).digest('hex');
}

async function setupTestDb() {
  const pglite = new PGlite();

  await pglite.exec(`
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
      client_email text,
      client_name text,
      timeline_events_json jsonb DEFAULT '[]'::jsonb,
      created_at timestamptz NOT NULL DEFAULT now(),
      updated_at timestamptz NOT NULL DEFAULT now()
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

// -----------------------------------------------------------------------------
// TEST 1: POST /api/send-pda-invite
// -----------------------------------------------------------------------------
test('1. POST /api/send-pda-invite genera token PDA_REQUEST, botón Outlook compatible y estricto Zero-Leak', async () => {
  const db = await setupTestDb();

  // Insert test fixture with private rates and counterparty emails that must NEVER leak
  await db.query(`
    INSERT INTO broker_fixtures (
      id, broker_user_id, counterparty_name, counterparty_email, owner_email,
      client_email, client_name, vessel_name, vessel_imo, load_port, discharge_port,
      cargo_type, quantity_mt, laycan_start, laycan_end, freight_rate_usd,
      owner_quoted_rate_usd, client_offer_rate_usd
    ) VALUES (
      501, 'broker_test_1', 'Armadores del Cantábrico', 'secret_owner@naviera.com', 'owner_private@naviera.com',
      'secret_client@fletador.com', 'Cargador Confidencial S.A.', 'M/V ATLANTIC PIONEER', '9876543',
      'Valencia', 'Rotterdam', 'Trigo a granel', 12500, '2026-11-10', '2026-11-20',
      32.50, 28.00, 31.00
    );
  `);

  // Mock Resend email dispatch
  const originalFetch = globalThis.fetch;
  let sentEmails = [];
  process.env.RESEND_API_KEY = 're_test_dummy_key';
  process.env.RESEND_FROM_EMAIL = 'SeaCharter PRO <test@resend.dev>';

  globalThis.fetch = async (url, opts) => {
    if (String(url).includes('api.resend.com/emails')) {
      const payload = JSON.parse(opts.body);
      sentEmails.push(payload);
      return new Response(JSON.stringify({ id: 'resend_pda_123' }), { status: 200 });
    }
    return originalFetch(url, opts);
  };

  try {
    // 1.1 Intentar con rol no autorizado (ej: CHARTERER) -> debe devolver 403
    const unauthReq = new Request('http://localhost/api/send-pda-invite', {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        'x-role': 'CHARTERER',
      },
      body: JSON.stringify({
        fixtureId: 501,
        portRole: 'POL',
        agencyEmail: 'agencia@puerto-valencia.es',
      }),
    });
    const unauthRes = await sendPdaInviteHandler(unauthReq, {});
    assert.equal(unauthRes.status, 403, 'Rol CHARTERER debe ser rechazado con 403');

    // 1.2 Envío autorizado por BROKER
    const req = new Request('http://localhost/api/send-pda-invite', {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        'x-role': 'BROKER',
      },
      body: JSON.stringify({
        fixtureId: 501,
        portRole: 'POL',
        portName: 'Valencia',
        agencyName: 'Agencia Marítima Levante S.L.',
        agencyEmail: 'consignaciones@agencia-levante.es',
        protectAgencyNomination: true,
        notes: 'Prever prácticos en muelle norte, 2 remolcadores obligatorios.',
        vesselSpecs: {
          dwt: 14200,
          gt: 8900,
          loa: 135.5,
          draft: 8.2,
        },
      }),
    });

    const res = await sendPdaInviteHandler(req, {});
    const data = await res.json();

    assert.equal(res.status, 200);
    assert.equal(data.ok, true);
    assert.equal(data.email_sent, true);
    assert.ok(data.pda_cta_url.includes('/pda-invite?token='));
    assert.ok(data.invite_id);

    // Verificar en BD que se creó en guest_invites con invite_type = 'PDA_REQUEST'
    const invRes = await db.query(`SELECT * FROM guest_invites WHERE id = $1;`, [data.invite_id]);
    assert.equal(invRes.rows.length, 1);
    const invite = invRes.rows[0];
    assert.equal(invite.invite_type, 'PDA_REQUEST');
    assert.equal(invite.invited_role, 'AGENT');
    assert.equal(invite.invited_email, 'consignaciones@agencia-levante.es');
    assert.equal(invite.protect_agency_nomination, true);
    assert.equal(invite.max_uses, 20);
    assert.equal(invite.status, 'SENT');

    // Verificar timeline_events_json en broker_fixtures
    const fixRes = await db.query(`SELECT timeline_events_json FROM broker_fixtures WHERE id = 501;`);
    const events = fixRes.rows[0].timeline_events_json;
    const pdaSentEv = events.find((e) => e.type === 'PDA_INVITE_SENT');
    assert.ok(pdaSentEv, 'Debe registrarse evento PDA_INVITE_SENT');
    assert.equal(pdaSentEv.port, 'Valencia');
    assert.equal(pdaSentEv.port_role, 'POL');
    assert.equal(pdaSentEv.agency_name, 'Agencia Marítima Levante S.L.');
    assert.equal(pdaSentEv.agency_email, 'consignaciones@agencia-levante.es');

    // Verificar email despachado a Resend: Outlook compatible y STRICT ZERO-LEAK
    assert.equal(sentEmails.length, 1);
    const email = sentEmails[0];
    assert.equal(email.to[0], 'consignaciones@agencia-levante.es');
    assert.ok(email.subject.includes('Valencia'));
    assert.ok(email.subject.includes('POL'));

    // Botón compatible con Outlook
    assert.ok(email.html.includes('<table border="0" cellspacing="0" cellpadding="0" align="center"'));
    assert.ok(email.html.includes('bgcolor="#0284c7"'));
    assert.ok(email.html.includes(data.pda_cta_url));

    // STRICT ZERO-LEAK: Jamás divulgar fletes, márgenes ni correos privados
    assert.ok(!email.html.includes('32.50'), 'No debe filtrar freight_rate_usd');
    assert.ok(!email.html.includes('28.00'), 'No debe filtrar owner_quoted_rate_usd');
    assert.ok(!email.html.includes('31.00'), 'No debe filtrar client_offer_rate_usd');
    assert.ok(!email.html.includes('secret_owner@naviera.com'), 'No debe filtrar owner_email');
    assert.ok(!email.html.includes('secret_client@fletador.com'), 'No debe filtrar client_email');
    assert.ok(!email.html.includes('Cargador Confidencial S.A.'), 'No debe filtrar client_name');

    // Debe contener datos de escala permitidos
    assert.ok(email.html.includes('Valencia'));
    assert.ok(email.html.includes('Trigo a granel') || email.html.includes('General Cargo'));
    assert.ok(email.html.includes('12,500 MT'));
    assert.ok(email.html.includes('M/V ATLANTIC PIONEER'));
    assert.ok(email.html.includes('9876543'));
  } finally {
    globalThis.fetch = originalFetch;
  }
});

// -----------------------------------------------------------------------------
// TEST 2: GET /api/guest-pda-invite
// -----------------------------------------------------------------------------
test('2. GET /api/guest-pda-invite devuelve solo datos de escala Zero-Leak y 410 si expiró', async () => {
  const db = await setupTestDb();

  await db.query(`
    INSERT INTO broker_fixtures (
      id, broker_user_id, counterparty_name, counterparty_email,
      load_port, discharge_port, cargo_type, quantity_mt, laycan_start, laycan_end,
      vessel_name, freight_rate_usd, client_email
    ) VALUES (
      602, 'broker_test', 'Armador Secreto', 'armador@secreto.com',
      'Tarragona', 'Alejandría', 'Harina de soja', 8000, '2026-12-01', '2026-12-10',
      'TBN', 45.00, 'cargador@secreto.com'
    );
  `);

  // Caso 2.1: Token válido
  const rawTokenValid = 'pda_token_valid_1234567890abcdef1234567890abcdef';
  const hashValid = sha256(rawTokenValid);

  await db.query(`
    INSERT INTO guest_invites (
      token_hash, invite_type, expediente_id, company_name, invited_email,
      invited_role, protect_agency_nomination, max_uses, use_count, status, expires_at
    ) VALUES (
      $1, 'PDA_REQUEST', '602', 'Consignatarios del Mediterráneo', 'ops@consignatarios-med.com',
      'AGENT', true, 20, 0, 'SENT', NOW() + INTERVAL '10 days'
    );
  `, [hashValid]);

  const getReq = new Request(`http://localhost/api/guest-pda-invite?token=${rawTokenValid}`, {
    method: 'GET',
  });
  const getRes = await guestPdaInviteHandler(getReq, {});
  const getData = await getRes.json();

  assert.equal(getRes.status, 200);
  assert.equal(getData.ok, true);
  assert.equal(getData.port, 'Tarragona');
  assert.equal(getData.port_role, 'POL');
  assert.equal(getData.operation, 'Carga');
  assert.equal(getData.commodity, 'Harina de soja');
  assert.equal(getData.quantity_mt, 8000);
  assert.equal(getData.protect_agency_nomination, true);
  assert.equal(getData.invited_email, 'ops@consignatarios-med.com');
  assert.equal(getData.invited_role, 'AGENT');
  assert.equal(getData.has_submitted_pda, false);

  // Buque no nominado (TBN) se expone de forma segura como 'M/V TBN'
  assert.equal(getData.vessel_specs.vessel_name, 'M/V TBN');
  assert.equal(getData.vessel_specs.vessel_imo, null);

  // STRICT ZERO-LEAK en el JSON retornado
  assert.equal(getData.freight_rate_usd, undefined);
  assert.equal(getData.client_email, undefined);
  assert.equal(getData.counterparty_email, undefined);

  // Caso 2.2: Token inexistente -> 404
  const notFoundReq = new Request('http://localhost/api/guest-pda-invite?token=non_existent_token_999', { method: 'GET' });
  const notFoundRes = await guestPdaInviteHandler(notFoundReq, {});
  assert.equal(notFoundRes.status, 404);

  // Caso 2.3: Token expirado -> 410
  const rawTokenExpired = 'pda_token_expired_1234567890abcdef1234567890abcdef';
  const hashExpired = sha256(rawTokenExpired);

  await db.query(`
    INSERT INTO guest_invites (
      token_hash, invite_type, expediente_id, company_name, invited_email,
      invited_role, protect_agency_nomination, max_uses, use_count, status, expires_at
    ) VALUES (
      $1, 'PDA_REQUEST', '602', 'Agencia Expirada', 'expired@agencia.com',
      'AGENT', false, 20, 0, 'SENT', NOW() - INTERVAL '1 day'
    );
  `, [hashExpired]);

  const expiredReq = new Request(`http://localhost/api/guest-pda-invite?token=${rawTokenExpired}`, { method: 'GET' });
  const expiredRes = await guestPdaInviteHandler(expiredReq, {});
  assert.equal(expiredRes.status, 410, 'Token caducado debe responder con 410');
});

// -----------------------------------------------------------------------------
// TEST 3: POST /api/guest-pda-invite (action: 'SUBMIT_PDA')
// -----------------------------------------------------------------------------
test('3. POST /api/guest-pda-invite acepta PDA sin PDF y con PDF, valida MIME / 4 MB, calcula response_hours y rechaza token expirado con 410', async () => {
  const db = await setupTestDb();

  await db.query(`
    INSERT INTO broker_fixtures (
      id, broker_user_id, counterparty_name, load_port, discharge_port,
      cargo_type, quantity_mt, timeline_events_json
    ) VALUES (
      703, 'broker_test', 'Armador 703', 'Bilbao', 'Hamburgo',
      'Bobinas de acero', 6000,
      '[{"type": "PDA_INVITE_SENT", "port": "Bilbao", "port_role": "POL", "agency_email": "ops@bilbao-agency.com"}]'::jsonb
    );
  `);

  // Caso 3.1: Envío válido de PDA sin PDF (has_pdf: false)
  const rawToken1 = 'token_pda_submit_no_pdf_11111111111111111111111111';
  const hash1 = sha256(rawToken1);

  await db.query(`
    INSERT INTO guest_invites (
      token_hash, invite_type, expediente_id, company_name, invited_email,
      invited_role, protect_agency_nomination, max_uses, use_count, status, expires_at, created_at
    ) VALUES (
      $1, 'PDA_REQUEST', '703', 'Bilbao Agency Services', 'ops@bilbao-agency.com',
      'AGENT', false, 20, 0, 'SENT', NOW() + INTERVAL '10 days', NOW() - INTERVAL '3 hours'
    );
  `, [hash1]);

  const req1 = new Request('http://localhost/api/guest-pda-invite', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({
      token: rawToken1,
      action: 'SUBMIT_PDA',
      agency_name: 'Bilbao Agency Services S.L.',
      contact_name: 'Mikel Agirre',
      contact_phone: '+34 944 000 000',
      total_pda_usd: 12500.50,
      currency: 'USD',
      estimated_turnaround_days: 2,
      port_dues_usd: 4000,
      pilotage_usd: 2500,
      towage_usd: 3000,
      mooring_usd: 1000,
      agency_fee_usd: 2000,
      notes: 'Estimación calculada con 2 turnos de estiba en Muelle Vizcaya.',
    }),
  });

  const res1 = await guestPdaInviteHandler(req1, {});
  const data1 = await res1.json();

  assert.equal(res1.status, 200);
  assert.equal(data1.ok, true);
  assert.equal(data1.has_pdf, false);
  assert.equal(data1.total_pda_usd, 12500.50);
  assert.ok(data1.response_hours >= 2.9, 'response_hours debe reflejar las ~3 horas transcurridas');

  // Verificar que guest_invites se marcó como SUBMITTED
  const invCheck1 = await db.query(`SELECT status, use_count, submitted_at FROM guest_invites WHERE token_hash = $1;`, [hash1]);
  assert.equal(invCheck1.rows[0].status, 'SUBMITTED');
  assert.equal(invCheck1.rows[0].use_count, 1);
  assert.ok(invCheck1.rows[0].submitted_at);

  // Caso 3.2: Envío válido de PDA CON PDF adjunto (has_pdf: true + sha256)
  const rawToken2 = 'token_pda_submit_with_pdf_22222222222222222222222222';
  const hash2 = sha256(rawToken2);

  await db.query(`
    INSERT INTO guest_invites (
      token_hash, invite_type, expediente_id, company_name, invited_email,
      invited_role, protect_agency_nomination, max_uses, use_count, status, expires_at, created_at
    ) VALUES (
      $1, 'PDA_REQUEST', '703', 'Bilbao Agency Services', 'ops@bilbao-agency.com',
      'AGENT', false, 20, 0, 'SENT', NOW() + INTERVAL '10 days', NOW() - INTERVAL '1 hour'
    );
  `, [hash2]);

  const samplePdfBytes = Buffer.from('%PDF-1.4 sample pdf content for agency pda quotation test %EOF');
  const samplePdfBase64 = samplePdfBytes.toString('base64');
  const samplePdfDataUrl = `data:application/pdf;base64,${samplePdfBase64}`;
  const expectedPdfSha256 = crypto.createHash('sha256').update(samplePdfBytes).digest('hex');

  const req2 = new Request('http://localhost/api/guest-pda-invite', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({
      token: rawToken2,
      action: 'SUBMIT_PDA',
      agency_name: 'Bilbao Agency Services S.L.',
      total_pda_usd: 13200.00,
      pdf_file_name: 'Proforma_Escala_Bilbao_703.pdf',
      pdf_mime_type: 'application/pdf',
      pdf_data_url: samplePdfDataUrl,
    }),
  });

  const res2 = await guestPdaInviteHandler(req2, {});
  const data2 = await res2.json();

  assert.equal(res2.status, 200);
  assert.equal(data2.ok, true);
  assert.equal(data2.has_pdf, true);
  assert.equal(data2.pdf_file_name, 'Proforma_Escala_Bilbao_703.pdf');

  // Verificar que el evento en timeline tiene sha256 y data URL
  const fixCheck2 = await db.query(`SELECT timeline_events_json FROM broker_fixtures WHERE id = 703;`);
  const submittedEvents = fixCheck2.rows[0].timeline_events_json.filter((e) => e.type === 'PDA_QUOTE_SUBMITTED');
  const lastEvent = submittedEvents[submittedEvents.length - 1];
  assert.equal(lastEvent.has_pdf, true);
  assert.equal(lastEvent.pdf_sha256, expectedPdfSha256);
  assert.equal(lastEvent.pdf_sha256_prefix, expectedPdfSha256.slice(0, 16));
  assert.equal(lastEvent.pdf_data_url, samplePdfDataUrl);

  // Caso 3.3: Rechazo de MIME inválido con 400
  const reqBadMime = new Request('http://localhost/api/guest-pda-invite', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({
      token: rawToken2,
      action: 'SUBMIT_PDA',
      agency_name: 'Agencia Test',
      total_pda_usd: 10000,
      pdf_data_url: 'data:application/x-msdownload;base64,TVqQAAMAAAAEAAAA//8AALgA',
    }),
  });
  const resBadMime = await guestPdaInviteHandler(reqBadMime, {});
  assert.equal(resBadMime.status, 400, 'MIME inválido debe ser rechazado con 400');

  // Caso 3.4: Rechazo de archivo superior a 4 MB con 400
  const largeBuffer = Buffer.alloc(4.2 * 1024 * 1024, 'a');
  const largeDataUrl = `data:application/pdf;base64,${largeBuffer.toString('base64')}`;

  const reqTooLarge = new Request('http://localhost/api/guest-pda-invite', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({
      token: rawToken2,
      action: 'SUBMIT_PDA',
      agency_name: 'Agencia Test',
      total_pda_usd: 10000,
      pdf_data_url: largeDataUrl,
    }),
  });
  const resTooLarge = await guestPdaInviteHandler(reqTooLarge, {});
  assert.equal(resTooLarge.status, 400, 'Archivo > 4 MB debe ser rechazado con 400');

  // Caso 3.5: Token expirado en POST -> 410
  const rawTokenExp = 'token_pda_submit_expired_33333333333333333333333333';
  const hashExp = sha256(rawTokenExp);

  await db.query(`
    INSERT INTO guest_invites (
      token_hash, invite_type, expediente_id, company_name, invited_email,
      invited_role, protect_agency_nomination, max_uses, use_count, status, expires_at
    ) VALUES (
      $1, 'PDA_REQUEST', '703', 'Agencia Caducada', 'ops@caducada.com',
      'AGENT', false, 20, 0, 'SENT', NOW() - INTERVAL '2 days'
    );
  `, [hashExp]);

  const reqExpired = new Request('http://localhost/api/guest-pda-invite', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({
      token: rawTokenExp,
      action: 'SUBMIT_PDA',
      agency_name: 'Agencia Caducada',
      total_pda_usd: 5000,
    }),
  });
  const resExpired = await guestPdaInviteHandler(reqExpired, {});
  assert.equal(resExpired.status, 410, 'Token caducado en POST debe responder con 410');
});

// -----------------------------------------------------------------------------
// TEST 4: registerInviteParams.mjs admite 'AGENT'
// -----------------------------------------------------------------------------
test('4. registerInviteParams.mjs acepta "AGENT" en la whitelist', () => {
  assert.ok(ALLOWED_ROLES.includes('AGENT'), 'ALLOWED_ROLES debe incluir "AGENT"');
  assert.equal(sanitizeRole('AGENT'), 'AGENT');
  assert.equal(sanitizeRole('agent'), 'AGENT');
  assert.equal(sanitizeRole(' AGENT '), 'AGENT');
  assert.equal(sanitizeRole('UNKNOWN_ROLE'), 'CHARTERER');
});

// -----------------------------------------------------------------------------
// TEST 5: zipFunction confirma routes: [] en send-pda-invite y guest-pda-invite
// -----------------------------------------------------------------------------
test('5. zipFunction confirma routes: [] en send-pda-invite.ts y guest-pda-invite.ts', async () => {
  const { zipFunction } = await import('/opt/buildhome/node-deps/node_modules/@netlify/zip-it-and-ship-it/dist/main.js');

  const zipSend = await zipFunction('netlify/functions/send-pda-invite.ts', '/tmp/fn-test-send-pda');
  assert.ok(Array.isArray(zipSend.routes), 'routes debe ser un array');
  assert.equal(zipSend.routes.length, 0, 'send-pda-invite.ts no debe exportar export const config con routes');

  const zipGuest = await zipFunction('netlify/functions/guest-pda-invite.ts', '/tmp/fn-test-guest-pda');
  assert.ok(Array.isArray(zipGuest.routes), 'routes debe ser un array');
  assert.equal(zipGuest.routes.length, 0, 'guest-pda-invite.ts no debe exportar export const config con routes');
});

// -----------------------------------------------------------------------------
// TEST 6: Flujo completo E2E (Crear invitación -> GET datos Zero-Leak -> SUBMIT_PDA)
// -----------------------------------------------------------------------------
test('6. Flujo completo E2E: send-pda-invite -> guest-pda-invite GET -> SUBMIT_PDA POST (con y sin fixture_id)', async () => {
  const db = await setupTestDb();

  // Insertar fixture inicial para prueba con fixture_id
  await db.query(`
    INSERT INTO broker_fixtures (
      id, broker_user_id, counterparty_name, counterparty_email,
      vessel_name, vessel_imo, load_port, discharge_port, cargo_type, quantity_mt,
      freight_rate_usd, owner_quoted_rate_usd, client_offer_rate_usd
    ) VALUES (
      801, 'broker_e2e', 'Cargill Ocean', 'owner_secret@cargill.com',
      'M/V NORDIC BULKER', '9123456', 'Algeciras', 'Genoa', 'Mineral de Hierro', 25000,
      21.50, 19.00, 20.50
    );
  `);

  // Paso 6.1: Crear invitación con fixture_id y parámetros snake_case
  const sendReq = new Request('http://localhost/api/send-pda-invite', {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      'x-role': 'BROKER',
      'x-user-id': 'broker_e2e',
    },
    body: JSON.stringify({
      fixture_id: 801,
      port_role: 'POL',
      port_name: 'Algeciras',
      agency_name: 'Marítima del Sur S.A.',
      agency_email: 'pda@maritimadelsur.es',
      protect_agency_nomination: true,
      vessel_specs: {
        vesselName: 'M/V NORDIC BULKER',
        vesselImo: '9123456',
        dwt: 28000,
        loa: 165,
        draft: 9.8,
      },
      notes: 'Requiere remolcadores y practicaje de entrada en muelle este',
    }),
  });

  const sendRes = await sendPdaInviteHandler(sendReq, {});
  const sendData = await sendRes.json();

  assert.equal(sendRes.status, 200);
  assert.equal(sendData.ok, true);
  assert.ok(sendData.invite_url, 'Debe devolver invite_url');
  assert.ok(sendData.invite_url.includes('/pda-invite?token='));

  const rawToken = new URL(sendData.invite_url).searchParams.get('token');
  assert.ok(rawToken, 'Token extraído correctamente');

  // Paso 6.2: Consignatario abre GET /api/guest-pda-invite?token=...
  const getReq = new Request(`http://localhost/api/guest-pda-invite?token=${rawToken}`, {
    method: 'GET',
  });
  const getRes = await guestPdaInviteHandler(getReq, {});
  const getData = await getRes.json();

  assert.equal(getRes.status, 200);
  assert.equal(getData.ok, true);
  assert.equal(getData.fixture_id, 801);
  assert.equal(getData.port, 'Algeciras');
  assert.equal(getData.port_role, 'POL');
  assert.equal(getData.operation, 'Carga');
  assert.equal(getData.commodity, 'Mineral de Hierro');
  assert.equal(getData.protect_agency_nomination, true);
  assert.equal(getData.has_submitted_pda, false);
  // Zero-Leak: no debe tener campos de flete ni emails de armadores
  assert.equal(getData.freight_rate_usd, undefined);
  assert.equal(getData.owner_quoted_rate_usd, undefined);
  assert.equal(getData.client_email, undefined);

  // Paso 6.3: Consignatario envía SUBMIT_PDA
  const submitReq = new Request('http://localhost/api/guest-pda-invite', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({
      token: rawToken,
      action: 'SUBMIT_PDA',
      agency_name: 'Marítima del Sur S.A.',
      contact_name: 'Carlos Mendoza',
      contact_phone: '+34 956 000 111',
      total_pda_usd: 14500,
      currency: 'USD',
      estimated_turnaround_days: 2.5,
      port_dues_usd: 6200,
      pilotage_usd: 3100,
      towage_usd: 3400,
      mooring_usd: 800,
      agency_fee_usd: 1000,
      notes: 'Cotización sujeta a disponibilidad de atraque.',
    }),
  });

  const submitRes = await guestPdaInviteHandler(submitReq, {});
  const submitData = await submitRes.json();

  assert.equal(submitRes.status, 200);
  assert.equal(submitData.ok, true);
  assert.equal(submitData.total_pda_usd, 14500);

  // Paso 6.4: Al volver a consultar GET, se comprueba que has_submitted_pda es true
  const getReqAfter = new Request(`http://localhost/api/guest-pda-invite?token=${rawToken}`, {
    method: 'GET',
  });
  const getResAfter = await guestPdaInviteHandler(getReqAfter, {});
  const getDataAfter = await getResAfter.json();

  assert.equal(getDataAfter.ok, true);
  assert.equal(getDataAfter.has_submitted_pda, true);
  assert.equal(getDataAfter.submitted_pda.total_pda_usd, 14500);

  // Paso 6.5: Caso Estimación SIN fixture_id (crea borrador automático)
  const draftReq = new Request('http://localhost/api/send-pda-invite', {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      'x-role': 'BROKER',
      'x-user-id': 'broker_draft_test',
    },
    body: JSON.stringify({
      port_role: 'POD',
      port_name: 'Cartagena',
      agency_name: 'Agencia Portuaria Cartagena',
      agency_email: 'pda@cartagena-port.es',
      protect_agency_nomination: false,
      cargo_type: 'Fertilizantes',
      quantity_mt: 8000,
      vessel_specs: {
        vesselName: 'M/V TBN',
        dwt: 9000,
        loa: 120,
        draft: 7.5,
      },
    }),
  });

  const draftRes = await sendPdaInviteHandler(draftReq, {});
  const draftData = await draftRes.json();

  assert.equal(draftRes.status, 200);
  assert.equal(draftData.ok, true);
  assert.ok(draftData.fixture_id, 'Debe haber creado un borrador ligero en broker_fixtures con fixture_id');
  assert.ok(draftData.invite_url, 'Debe devolver invite_url para el borrador');

  const draftRawToken = new URL(draftData.invite_url).searchParams.get('token');
  const draftGetReq = new Request(`http://localhost/api/guest-pda-invite?token=${draftRawToken}`, {
    method: 'GET',
  });
  const draftGetRes = await guestPdaInviteHandler(draftGetReq, {});
  const draftGetData = await draftGetRes.json();

  assert.equal(draftGetRes.status, 200);
  assert.equal(draftGetData.ok, true);
  assert.equal(draftGetData.port, 'Cartagena');
  assert.equal(draftGetData.port_role, 'POD');
  assert.equal(draftGetData.operation, 'Descarga');
});

// -----------------------------------------------------------------------------
// TEST 7: buildPdaRequestTemplateText normaliza DWT, LOA, Draft a TBN cuando son 0 o vacíos
// -----------------------------------------------------------------------------
test('7. buildPdaRequestTemplateText muestra TBN cuando DWT, LOA o Draft son 0 o vacíos', () => {
  const wsCode = readFileSync('src/components/BrokerDeskWorkspace.jsx', 'utf8');
  const compiled = esbuild.transformSync(wsCode, { loader: 'jsx', format: 'cjs' }).code;
  const mod = { exports: {} };
  const fn = new Function('module', 'exports', 'require', compiled);
  fn(mod, mod.exports, (p) => {
    if (p === 'react') return { useState: () => [null, () => {}], useEffect: () => {}, useRef: () => ({ current: null }) };
    return {};
  });

  const { buildPdaRequestTemplateText } = mod.exports;
  assert.equal(typeof buildPdaRequestTemplateText, 'function');

  // Caso 7.1: Valores 0 o vacíos -> TBN
  const textZero = buildPdaRequestTemplateText({
    portName: 'Castellón',
    operation: 'LOADING',
    vesselName: 'M/V TBN',
    vesselDwt: 0,
    vesselLoa: '0',
    vesselDraft: '',
    vesselGt: '0',
    vesselNrt: 0,
    lang: 'ES',
  });

  assert.ok(!textZero.includes('0 MT'), 'No debe mostrar "0 MT"');
  assert.ok(!textZero.includes('0 m'), 'No debe mostrar "0 m"');
  assert.ok(textZero.includes('DWT / Calado Máx.: TBN / TBN'), 'Debe mostrar TBN / TBN');
  assert.ok(textZero.includes('Eslora (LOA): TBN'), 'Debe mostrar Eslora (LOA): TBN');

  // Caso 7.2: Valores válidos -> formato formateado
  const textValid = buildPdaRequestTemplateText({
    portName: 'Tarragona',
    operation: 'DISCHARGING',
    vesselName: 'M/V BLUE OCEAN',
    vesselDwt: 32000,
    vesselLoa: '175.5',
    vesselDraft: '9.2',
    lang: 'EN',
  });

  assert.ok(textValid.includes('32,000 MT'), 'Debe formatear DWT a 32,000 MT');
  assert.ok(textValid.includes('175.5 m'), 'Debe mostrar LOA a 175.5 m');
  assert.ok(textValid.includes('9.2 m'), 'Debe mostrar Calado a 9.2 m');
});

// -----------------------------------------------------------------------------
// TEST 8: Selector de Consignatarios DataBridge & Persistencia de company_id
// -----------------------------------------------------------------------------
test('8. POST /api/send-pda-invite persiste company_id y BrokerDeskWorkspace contiene el selector híbrido', async () => {
  const db = await setupTestDb();

  await db.query(`
    INSERT INTO broker_fixtures (
      id, broker_user_id, counterparty_name, counterparty_email,
      vessel_name, load_port, discharge_port, cargo_type, quantity_mt
    ) VALUES (
      850, 'broker_company_test', 'Owner Co', 'owner@example.com',
      'M/V TEST BULK', 'Valencia', 'Rotterdam', 'Wheat', 10000
    );
  `);

  const req = new Request('http://localhost/api/send-pda-invite', {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      'x-role': 'BROKER',
      'x-user-id': 'broker_company_test',
    },
    body: JSON.stringify({
      fixture_id: 850,
      port_role: 'POL',
      port_name: 'Valencia',
      agency_name: 'Marmedsa Valencia Agency S.A.',
      agency_email: 'pda.valencia@marmedsa.com',
      company_id: 4288,
      protect_agency_nomination: true,
    }),
  });

  const res = await sendPdaInviteHandler(req, {});
  const data = await res.json();

  assert.equal(res.status, 200);
  assert.equal(data.ok, true);
  assert.ok(data.invite_id);

  // Verificar que company_id se insertó en guest_invites
  const invRes = await db.query(`SELECT company_id, company_name, invited_email FROM guest_invites WHERE id = $1;`, [data.invite_id]);
  assert.equal(invRes.rows.length, 1);
  assert.equal(invRes.rows[0].company_id, 4288, 'company_id debe ser 4288');
  assert.equal(invRes.rows[0].company_name, 'Marmedsa Valencia Agency S.A.');
  assert.equal(invRes.rows[0].invited_email, 'pda.valencia@marmedsa.com');

  // Verificar que BrokerDeskWorkspace contiene los textos y elementos del selector híbrido
  const wsCode = readFileSync('src/components/BrokerDeskWorkspace.jsx', 'utf8');
  assert.ok(
    wsCode.includes('Seleccionar Consignatario (DataBridge'),
    'Debe contener la etiqueta del selector híbrido de consignatarios DataBridge'
  );
  assert.ok(
    wsCode.includes('— Escribir consignatario manualmente (no registrado) —'),
    'Debe contener la opción por defecto para entrada manual'
  );
  assert.ok(
    wsCode.includes('<optgroup'),
    'Debe estructurar las opciones en grupos (<optgroup>)'
  );
  assert.ok(
    wsCode.includes('loadDataBridgeAgentsForPort'),
    'Debe implementar la carga y filtrado de agentes DataBridge por puerto'
  );
  assert.ok(
    wsCode.includes('handleSelectDataBridgeAgent'),
    'Debe implementar el handler de selección y autocompletado'
  );
  assert.ok(
    wsCode.includes('pdaInviteCompanyIdMap'),
    'Debe almacenar company_id en pdaInviteCompanyIdMap'
  );
});

// -----------------------------------------------------------------------------
// TEST 9: Muro de registro bloqueante en /?register=1 sin sesión y acceso público /pda-invite
// -----------------------------------------------------------------------------
test('9. /?register=1 activa el muro bloqueante sin sesión y /pda-invite?token= sigue accesible libremente', async () => {
  const { parseRegisterInviteParams, sanitizeRole } = await import('../src/utils/registerInviteParams.mjs');
  const hookModule = await import('../src/utils/registerCaptureHook.mjs');
  const { isUserAuthenticated, openRegisterModal, activateRegisterGate, deactivateRegisterGate } = hookModule;

  // 9.1 Verificar parseo de query string con role=AGENT, email codificado, ref con slash y company con +
  const testUrl = '?register=1&role=AGENT&email=pda.prueba%40sogemco.dz&company=Sogemco+SpA&ref=RDM%2F2026-8116';
  const parsed = parseRegisterInviteParams(testUrl);
  assert.equal(parsed.isRegister, true);
  assert.equal(parsed.role, 'AGENT');
  assert.equal(parsed.email, 'pda.prueba@sogemco.dz', 'email con %40 debe decodificarse a @');
  assert.equal(parsed.ref, 'RDM/2026-8116', 'ref con %2F debe decodificarse a /');
  assert.equal(parsed.company, 'Sogemco SpA', 'company con + debe convertirse a espacio');

  // 9.2 Simular entorno DOM sin sesión
  const mockStorage = new Map();
  const storageMock = {
    getItem: (k) => mockStorage.get(k) || null,
    setItem: (k, v) => mockStorage.set(k, String(v)),
    removeItem: (k) => mockStorage.delete(k),
    clear: () => mockStorage.clear(),
  };

  const mockElements = new Map();
  const createMockEl = (tag, id = '') => {
    const el = {
      tagName: tag.toUpperCase(),
      id,
      className: '',
      classList: {
        _classes: new Set(),
        add(c) { this._classes.add(c); },
        remove(c) { this._classes.delete(c); },
        contains(c) { return this._classes.has(c); },
      },
      attributes: new Map(),
      setAttribute(k, v) { this.attributes.set(k, String(v)); },
      getAttribute(k) { return this.attributes.get(k); },
      value: '',
      textContent: '',
      children: [],
      appendChild(child) { this.children.push(child); return child; },
      querySelector(selector) {
        if (selector.startsWith('#')) {
          return mockElements.get(selector.slice(1)) || null;
        }
        return null;
      },
      remove() {
        if (id) mockElements.delete(id);
      }
    };
    if (id) mockElements.set(id, el);
    return el;
  };

  const docEl = createMockEl('html');
  const bodyEl = createMockEl('body');
  const headEl = createMockEl('head');

  bodyEl.appendChild = (child) => {
    [
      'register-close-btn',
      'register-ref-banner-container',
      'register-ref-banner',
      'register-ref-banner-text',
      'seacharter-register-form',
      'seacharter-login-form',
      'register-error-msg',
      'login-error-msg',
      'register-input-email',
      'login-input-email',
      'register-input-password',
      'login-input-password',
      'register-input-fullname',
      'register-select-role',
      'register-input-ref',
      'register-submit-btn',
      'register-submit-label',
      'register-submit-spinner',
      'login-submit-btn',
      'login-submit-label',
      'login-submit-spinner',
      'register-header-icon',
      'seacharter-register-modal-title',
      'tab-btn-register',
      'tab-btn-login',
      'switch-to-login-link',
      'switch-to-register-link',
    ].forEach((id) => {
      if (!mockElements.has(id)) {
        createMockEl('div', id);
      }
    });
    return child;
  };

  const origWindow = globalThis.window;
  const origDocument = globalThis.document;
  const origSession = globalThis.sessionStorage;
  const origLocal = globalThis.localStorage;

  const mockDoc = {
    documentElement: docEl,
    body: bodyEl,
    head: headEl,
    getElementById: (id) => mockElements.get(id) || null,
    createElement: (tag) => createMockEl(tag),
  };

  const mockWindow = {
    location: {
      search: '?register=1&role=AGENT&email=pda@agencia.com&ref=OFF-256&company=Agencia%20Levante%20S.L.',
      href: 'http://localhost/?register=1&role=AGENT&email=pda@agencia.com&ref=OFF-256&company=Agencia%20Levante%20S.L.',
      pathname: '/',
    },
    history: { replaceState: () => {} },
    sessionStorage: storageMock,
    localStorage: storageMock,
    document: mockDoc,
  };

  globalThis.window = mockWindow;
  globalThis.document = mockDoc;
  globalThis.sessionStorage = storageMock;
  globalThis.localStorage = storageMock;

  try {
    // Sin sesión: isUserAuthenticated es false
    assert.equal(isUserAuthenticated(), false);

    // Activación del muro bloqueante
    activateRegisterGate();
    assert.ok(docEl.classList.contains('seacharter-register-gate-active'), 'Debe añadir clase seacharter-register-gate-active');

    // Apertura del muro con datos precargados
    openRegisterModal(parsed);

    const emailInput = mockDoc.getElementById('register-input-email');
    assert.equal(emailInput.value, 'pda.prueba@sogemco.dz');

    const loginEmailInput = mockDoc.getElementById('login-input-email');
    assert.equal(loginEmailInput.value, 'pda.prueba@sogemco.dz');

    const roleSelect = mockDoc.getElementById('register-select-role');
    assert.equal(roleSelect.value, 'AGENT');

    const refInput = mockDoc.getElementById('register-input-ref');
    assert.equal(refInput.value, 'RDM/2026-8116');

    const fullnameInput = mockDoc.getElementById('register-input-fullname');
    assert.equal(fullnameInput.value, 'Sogemco SpA');

    const bannerText = mockDoc.getElementById('register-ref-banner-text');
    assert.ok(bannerText.textContent.includes('RDM/2026-8116'));

    // Verificar que index.html y App.jsx contienen las salvaguardas del gate
    const indexHtml = readFileSync('index.html', 'utf8');
    assert.ok(indexHtml.includes('seacharter-register-gate-active'), 'index.html debe incluir el escudo bloqueante temprano');
    assert.ok(indexHtml.includes('registerCaptureHook.js'), 'index.html debe cargar registerCaptureHook.js');

    const appJsx = readFileSync('src/App.jsx', 'utf8');
    assert.ok(appJsx.includes('seacharter-register-gate-active'), 'App.jsx debe bloquear el render del workspace ante el gate');

    const pdaHtml = readFileSync('pda-invite.html', 'utf8');
    assert.ok(pdaHtml.includes('succ-agent-capture-cta'), 'pda-invite.html debe contener el botón CTA de captación');
    assert.ok(pdaHtml.includes('&company='), 'pda-invite.html debe construir el enlace con &company=');
    assert.ok(pdaHtml.includes('&ref='), 'pda-invite.html debe construir el enlace con &ref=');

    deactivateRegisterGate();
    assert.ok(!docEl.classList.contains('seacharter-register-gate-active'));
  } finally {
    globalThis.window = origWindow;
    globalThis.document = origDocument;
    globalThis.sessionStorage = origSession;
    globalThis.localStorage = origLocal;
  }
});

// -----------------------------------------------------------------------------
// TEST 10: send-pda-invite emite PDA_REQUESTED con campos requeridos y 200 ante fallo DataBridge
// -----------------------------------------------------------------------------
test('10. send-pda-invite dispara PDA_REQUESTED con company_id, port_name, port_role y expediente_ref, y responde 200 aunque DataBridge falle', async () => {
  const db = await setupTestDb();

  await db.query(`
    INSERT INTO broker_fixtures (
      id, broker_user_id, counterparty_name, load_port, discharge_port,
      cargo_type, quantity_mt
    ) VALUES (
      901, 'broker_test_10', 'Naviera Test 10', 'Valencia', 'Rotterdam',
      'Cereal', 15000
    );
  `);

  const originalFetch = globalThis.fetch;
  const interceptedEvents = [];
  let simulateDataBridgeFailure = true;

  globalThis.fetch = async (url, opts) => {
    const urlStr = String(url);
    if (urlStr.includes('api.resend.com/emails')) {
      return new Response(JSON.stringify({ id: 'resend_ok_10' }), { status: 200 });
    }
    if (urlStr.includes('/api/reputation-events')) {
      const payload = JSON.parse(opts.body);
      interceptedEvents.push(payload);
      if (simulateDataBridgeFailure) {
        // Simular fallo de DataBridge (error 500 o caída de servicio)
        return new Response(JSON.stringify({ ok: false, error: 'DataBridge Internal Error 500' }), { status: 500 });
      }
      return new Response(JSON.stringify({ ok: true, data: { company_id: payload.company_id } }), { status: 200 });
    }
    return originalFetch(url, opts);
  };

  try {
    // Caso 10.1: Envío con DataBridge fallando -> debe responder 200 ok
    const req = new Request('http://localhost/api/send-pda-invite', {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        'x-role': 'BROKER',
        'x-user-id': 'broker_test_10',
      },
      body: JSON.stringify({
        fixture_id: 901,
        port_role: 'POL',
        port_name: 'Valencia',
        agency_name: 'Agencia Portuaria Valencia S.L.',
        agency_email: 'ops@valencia-agency.es',
        company_id: 4288,
        protect_agency_nomination: true,
      }),
    });

    const res = await sendPdaInviteHandler(req, {});
    const data = await res.json();

    assert.equal(res.status, 200, 'Debe devolver 200 incluso si DataBridge falla');
    assert.equal(data.ok, true);
    assert.ok(data.invite_url);

    // Verificar que el evento PDA_REQUESTED fue emitido con todos sus campos
    assert.equal(interceptedEvents.length, 1);
    const ev = interceptedEvents[0];
    assert.equal(ev.source_app, 'SEACHARTER');
    assert.equal(ev.event_type, 'PDA_REQUESTED');
    assert.equal(ev.company_id, 4288);
    assert.equal(typeof ev.company_id, 'number');
    assert.equal(ev.email, 'ops@valencia-agency.es');
    assert.equal(ev.company_name, 'Agencia Portuaria Valencia S.L.');
    assert.equal(ev.port_base, 'Valencia');
    assert.equal(ev.expediente_ref, 'FIX-901');
    assert.deepEqual(ev.metadata, {
      port: 'Valencia',
      port_name: 'Valencia',
      port_role: 'POL',
      fixture_id: 901,
      invite_id: data.invite_id,
      protect_agency_nomination: true,
    });
  } finally {
    globalThis.fetch = originalFetch;
  }
});

// -----------------------------------------------------------------------------
// TEST 11: guest-pda-invite (SUBMIT_PDA) emite PDA_SUBMITTED con campos requeridos y allow_profile_update
// -----------------------------------------------------------------------------
test('11. guest-pda-invite (SUBMIT_PDA) dispara PDA_SUBMITTED con total_pda_usd, has_pdf, response_hours >= 0.1 y allow_profile_update: true', async () => {
  const db = await setupTestDb();

  await db.query(`
    INSERT INTO broker_fixtures (
      id, broker_user_id, counterparty_name, load_port, discharge_port,
      cargo_type, quantity_mt, timeline_events_json
    ) VALUES (
      902, 'broker_test_11', 'Armador 902', 'Algeciras', 'Genoa',
      'Acero', 8000,
      '[{"type": "PDA_INVITE_SENT", "port": "Algeciras", "port_role": "POL", "agency_email": "ops@algeciras-agency.es"}]'::jsonb
    );
  `);

  const rawToken = 'token_test_11_abcdef1234567890abcdef1234567890';
  const tokenHash = sha256(rawToken);

  // Creado hace 10 segundos -> response_hours debe ser como mínimo 0.1
  await db.query(`
    INSERT INTO guest_invites (
      token_hash, invite_type, expediente_id, company_id, company_name, invited_email,
      invited_role, protect_agency_nomination, max_uses, use_count, status, expires_at, created_at
    ) VALUES (
      $1, 'PDA_REQUEST', '902', 6120, 'Algeciras Agency Hub', 'ops@algeciras-agency.es',
      'AGENT', true, 20, 0, 'SENT', NOW() + INTERVAL '10 days', NOW() - INTERVAL '10 seconds'
    );
  `, [tokenHash]);

  const originalFetch = globalThis.fetch;
  const interceptedEvents = [];

  globalThis.fetch = async (url, opts) => {
    const urlStr = String(url);
    if (urlStr.includes('/api/reputation-events')) {
      const payload = JSON.parse(opts.body);
      interceptedEvents.push(payload);
      return new Response(JSON.stringify({
        ok: true,
        data: {
          company_id: payload.company_id,
          trust_rating: 4.85,
          verification_tier: 'TIER_1',
          verified_events_count: 14,
        },
      }), { status: 200 });
    }
    return originalFetch(url, opts);
  };

  try {
    const samplePdfBytes = Buffer.from('%PDF-1.4 test proforma pda document %EOF');
    const samplePdfBase64 = samplePdfBytes.toString('base64');
    const samplePdfDataUrl = `data:application/pdf;base64,${samplePdfBase64}`;

    const req = new Request('http://localhost/api/guest-pda-invite', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        token: rawToken,
        action: 'SUBMIT_PDA',
        agency_name: 'Algeciras Agency Hub S.A.',
        contact_name: 'María Delgado',
        contact_phone: '+34 956 999 888',
        port_base: 'Algeciras',
        office_address: 'Av. Virgen del Carmen 45',
        total_pda_usd: 16800.50,
        currency: 'USD',
        pdf_file_name: 'PDA_Algeciras_902.pdf',
        pdf_mime_type: 'application/pdf',
        pdf_data_url: samplePdfDataUrl,
      }),
    });

    const res = await guestPdaInviteHandler(req, {});
    const data = await res.json();

    assert.equal(res.status, 200);
    assert.equal(data.ok, true);
    assert.equal(data.has_pdf, true);
    assert.ok(data.response_hours >= 0.1, `response_hours (${data.response_hours}) debe ser >= 0.1`);

    assert.equal(interceptedEvents.length, 1);
    const ev = interceptedEvents[0];
    assert.equal(ev.source_app, 'SEACHARTER');
    assert.equal(ev.event_type, 'PDA_SUBMITTED');
    assert.equal(ev.company_id, 6120);
    assert.equal(typeof ev.company_id, 'number');
    assert.equal(ev.email, 'ops@algeciras-agency.es');
    assert.equal(ev.company_name, 'Algeciras Agency Hub S.A.');
    assert.equal(ev.contact_name, 'María Delgado');
    assert.equal(ev.contact_phone, '+34 956 999 888');
    assert.equal(ev.port_base, 'Algeciras');
    assert.equal(ev.office_address, 'Av. Virgen del Carmen 45');
    assert.equal(ev.expediente_ref, 'FIX-902');
    assert.equal(ev.allow_profile_update, true);

    // Verificar metadata exacta
    assert.equal(ev.metadata.port, 'Algeciras');
    assert.equal(ev.metadata.port_name, 'Algeciras');
    assert.equal(ev.metadata.port_role, 'POL');
    assert.equal(ev.metadata.total_pda_usd, 16800.50);
    assert.equal(ev.metadata.amount, 16800.50);
    assert.equal(ev.metadata.has_pdf, true);
    assert.equal(ev.metadata.has_attachment, true);
    assert.ok(ev.metadata.response_hours >= 0.1, 'metadata.response_hours debe ser >= 0.1');
    assert.equal(ev.metadata.allow_profile_update, true);
    assert.deepEqual(ev.metadata.updated_fields, {
      contact_name: 'María Delgado',
      contact_phone: '+34 956 999 888',
      port_base: 'Algeciras',
      office_address: 'Av. Virgen del Carmen 45',
    });
  } finally {
    globalThis.fetch = originalFetch;
  }
});

// -----------------------------------------------------------------------------
// TEST 12: Plantilla corporativa bilingüe DataBridge, selector EN/ES y Outlook CTA
// -----------------------------------------------------------------------------
test('12. Plantilla corporativa bilingüe DataBridge, selector EN/ES, Outlook CTA #0284c7, 1 único img, ausencia de token visible y firma oficial', async () => {
  const db = await setupTestDb();

  await db.query(`
    INSERT INTO broker_fixtures (
      id, broker_user_id, counterparty_name, counterparty_email,
      vessel_name, vessel_imo, load_port, discharge_port, cargo_type, quantity_mt,
      freight_rate_usd, owner_quoted_rate_usd, client_offer_rate_usd
    ) VALUES (
      950, 'broker_corp', 'Empresa Naviera S.A.', 'owner_private@naviera.com',
      'M/V MEDITERRANEAN STAR', '9554433', 'Barcelona', 'Genoa', 'Harina de Trigo', 15000,
      35.00, 31.00, 34.00
    );
  `);

  const originalFetch = globalThis.fetch;
  const sentEmails = [];
  process.env.RESEND_API_KEY = 're_test_dummy_key';
  delete process.env.RESEND_FROM_EMAIL;
  process.env.MAGIC_LINK_BASE_URL = 'https://chartercorepro.com';

  globalThis.fetch = async (url, opts) => {
    if (String(url).includes('api.resend.com/emails')) {
      const payload = JSON.parse(opts.body);
      sentEmails.push(payload);
      return new Response(JSON.stringify({ id: 'resend_pda_corp_test' }), { status: 200 });
    }
    return originalFetch(url, opts);
  };

  try {
    // 12.1 Envío por defecto sin lang -> debe usar 'en' y MAGIC_LINK_BASE_URL
    const reqEn = new Request('http://localhost/api/send-pda-invite', {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        'x-role': 'BROKER',
      },
      body: JSON.stringify({
        fixtureId: 950,
        portRole: 'POL',
        portName: 'Barcelona',
        agencyName: 'Transcoma Port Agency',
        agencyEmail: 'pda@transcoma-agency.es',
        protectAgencyNomination: true,
        expectedRate: 3200,
        estimatedStayDays: 2.7,
        currency: 'EUR',
        vesselSpecs: {
          dwt: 16500,
          gt: 10200,
          nrt: 5800,
          loa: 145,
          beam: 18.2,
          draft: 8.9,
        },
      }),
    });

    const resEn = await sendPdaInviteHandler(reqEn, {});
    const dataEn = await resEn.json();

    assert.equal(resEn.status, 200);
    assert.equal(dataEn.ok, true);
    assert.equal(dataEn.lang, 'en');
    assert.ok(dataEn.pda_cta_url.startsWith('https://chartercorepro.com/pda-invite?token='));

    assert.equal(sentEmails.length, 1);
    const emailEn = sentEmails[0];

    // Remitente corporativo por defecto
    assert.equal(emailEn.from, 'Chartering Desk · Charter Core PRO <chartering@chartercorepro.com>');

    // Asunto en inglés
    assert.equal(emailEn.subject, 'Charter Core PRO — Port PDA Proforma Request · Barcelona (POL) · Ref: OFF-950');

    // Exactamente 1 <img> en todo el HTML
    const imgMatchesEn = emailEn.html.match(/<img\b[^>]*>/gi) || [];
    assert.equal(imgMatchesEn.length, 1, 'Debe haber exactamente un único tag <img> en la cabecera');
    assert.ok(imgMatchesEn[0].includes('width="175"'));
    assert.ok(!imgMatchesEn[0].includes('height="auto"'), 'No debe tener atributo HTML height="auto"');
    assert.ok(imgMatchesEn[0].includes('height:auto;'), 'El style debe contener height:auto;');

    // Badge en la cabecera
    assert.ok(emailEn.html.includes('PDA REQUEST · AGENCY'));
    assert.ok(emailEn.html.includes('background-color:#78350f'));
    assert.ok(emailEn.html.includes('color:#fef3c7'));

    // Cabecera de tabla de datos de escala
    assert.ok(emailEn.html.includes('Port Call & Vessel Particulars'));
    assert.ok(emailEn.html.includes('Summer DWT:'));
    assert.ok(emailEn.html.includes('Net Tonnage (NRT):'));
    assert.ok(emailEn.html.includes('Beam:'));
    assert.ok(emailEn.html.includes('Expected Rate:'));
    assert.ok(emailEn.html.includes('Estimated Port Stay:'));
    assert.ok(emailEn.html.includes('Requested Currency:'));
    assert.ok(!emailEn.html.includes('font-family: monospace'), 'No debe haber fuentes monoespaciadas en los valores de escala');

    // Desglose requerido de costes portuarios (8 partidas + nota)
    assert.ok(emailEn.html.includes('Required Cost Breakdown (PDA)'));
    assert.ok(emailEn.html.includes('Pilotage (Inward, outward and shifting)'));
    assert.ok(emailEn.html.includes('Towage (Tugboat assistance and standby)'));
    assert.ok(emailEn.html.includes('Mooring and Unmooring services'));
    assert.ok(emailEn.html.includes('Port / Harbour Dues & Tonnage Taxes'));
    assert.ok(emailEn.html.includes('Lighthouse & Channel / Fairway Dues'));
    assert.ok(emailEn.html.includes('Agency Fee (Standard Agency Fee)'));
    assert.ok(emailEn.html.includes('ISPS, Security, Customs & Clearance Charges'));
    assert.ok(emailEn.html.includes('Mandatory Port Waste/Garbage (MARPOL) and sanitary dues'));

    // Botón CTA Outlook compatible
    assert.ok(emailEn.html.includes('padding: 20px 0 12px 0;'));
    assert.ok(emailEn.html.includes('bgcolor="#0284c7"'));
    assert.ok(emailEn.html.includes('padding: 12px 26px;'));
    assert.ok(emailEn.html.includes('color: #ffffff !important;'));
    assert.ok(emailEn.html.includes('SUBMIT PORT PDA PROFORMA →'));

    // Hipervínculo corto de respaldo
    assert.ok(emailEn.html.includes('Or open the secure PDA desk link here — or reply directly to this email with your itemized proforma.'));

    // Ausencia de token= en el texto visible del HTML
    const visibleTextEn = emailEn.html.replace(/<[^>]+>/g, ' ');
    assert.ok(!visibleTextEn.includes('token='), 'El texto visible no debe filtrar la URL larga con token=');

    // Firma oficial corporativa
    assert.ok(emailEn.html.includes('Chartering Desk · Charter Core PRO'));
    assert.ok(emailEn.html.includes('SeaCharter Core PRO · LandCharter Core PRO · Reefer Charter Core PRO · DataBridge Core PRO'));
    assert.ok(emailEn.html.includes('Email: <a href="mailto:chartering@chartercorepro.com"'));
    assert.ok(emailEn.html.includes('https://chartercorepro.com'));
    assert.ok(emailEn.html.includes('Tel: +34 936 33 98 56 | Office: Calle Entença, 95, 3.ª planta, 08015 Barcelona (Spain)'));
    assert.ok(emailEn.html.includes('Hours: Monday to Friday, 9:00 to 18:00 (CET)'));
    assert.ok(emailEn.html.includes('Zero-Leak Confidentiality Notice:'));

    // Versión text (texto plano)
    assert.ok(emailEn.text);
    assert.ok(emailEn.text.includes('Charter Core PRO — Port PDA Proforma Request'));
    assert.ok(emailEn.text.includes('PORT CALL & VESSEL PARTICULARS:'));
    assert.ok(emailEn.text.includes('REQUIRED COST BREAKDOWN (PDA):'));
    assert.ok(emailEn.text.includes('Submit Port PDA Proforma:'));
    assert.ok(emailEn.text.includes('Zero-Leak Confidentiality Notice:'));

    // 12.2 Envío explícito en español (lang: "es")
    const reqEs = new Request('http://localhost/api/send-pda-invite', {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        'x-role': 'BROKER',
      },
      body: JSON.stringify({
        fixtureId: 950,
        portRole: 'POL',
        portName: 'Barcelona',
        agencyName: 'Transcoma Port Agency',
        agencyEmail: 'pda@transcoma-agency.es',
        protectAgencyNomination: true,
        lang: 'es',
        expectedRate: 2500,
        estimatedStayDays: 3.2,
        currency: 'USD',
        vesselSpecs: {
          dwt: 16500,
          nrt: 5400,
          beam: 18.0,
        },
      }),
    });

    const resEs = await sendPdaInviteHandler(reqEs, {});
    const dataEs = await resEs.json();

    assert.equal(resEs.status, 200);
    assert.equal(dataEs.ok, true);
    assert.equal(dataEs.lang, 'es');

    assert.equal(sentEmails.length, 2);
    const emailEs = sentEmails[1];

    // Asunto en español
    assert.equal(emailEs.subject, 'Charter Core PRO — Solicitud de Proforma PDA · Barcelona (POL) · Ref: OFF-950');

    // Cabecera de tabla y textos en español
    assert.ok(emailEs.html.includes('Datos de la Escala y Buque'));
    assert.ok(emailEs.html.includes('Desglose de Costes Portuarios Requerido (PDA)'));
    assert.ok(emailEs.html.includes('Practicaje (entrada, salida y enmendadas)'));
    assert.ok(emailEs.html.includes('Remolcadores (asistencia y espera)'));
    assert.ok(emailEs.html.includes('Amarre y desamarre'));
    assert.ok(emailEs.html.includes('COTIZAR PROFORMA PDA →'));
    assert.ok(emailEs.html.includes('O acceda mediante este enlace seguro de mesa — o responda directamente a este correo con su proforma desglosada.'));
    assert.ok(emailEs.html.includes('Aviso breve de confidencialidad Zero-Leak:'));

    // Ausencia de token= en el texto visible
    const visibleTextEs = emailEs.html.replace(/<[^>]+>/g, ' ');
    assert.ok(!visibleTextEs.includes('token='), 'El texto visible en español no debe filtrar token=');

    // Exactamente 1 <img> en español
    const imgMatchesEs = emailEs.html.match(/<img\b[^>]*>/gi) || [];
    assert.equal(imgMatchesEs.length, 1);

    // Versión text en español
    assert.ok(emailEs.text);
    assert.ok(emailEs.text.includes('Charter Core PRO — Solicitud de Proforma PDA'));
    assert.ok(emailEs.text.includes('DATOS DE LA ESCALA Y BUQUE:'));
    assert.ok(emailEs.text.includes('DESGLOSE DE COSTES PORTUARIOS REQUERIDO (PDA):'));
    assert.ok(emailEs.text.includes('Cotizar Proforma PDA:'));
    assert.ok(emailEs.text.includes('Aviso breve de confidencialidad Zero-Leak:'));

    // 12.3 Verificación de selectores en el código fuente de BrokerDeskWorkspace.jsx
    const wsCode = readFileSync('src/components/BrokerDeskWorkspace.jsx', 'utf8');
    assert.ok(wsCode.includes('English (Default)'), 'El frontend debe tener la etiqueta English (Default)');
    assert.ok(wsCode.includes('Español'), 'El frontend debe tener la etiqueta Español');
    assert.ok(wsCode.includes("lang: pdaInviteLangMap[fixId] || 'en'") || wsCode.includes("lang,"));
    assert.ok(wsCode.includes("pdaInviteLangMap"));
  } finally {
    delete process.env.MAGIC_LINK_BASE_URL;
    globalThis.fetch = originalFetch;
  }
});

// -----------------------------------------------------------------------------
// TEST 13: POST /api/send-pda-invite con send_email: false (Modo Borrador Outlook .EML)
// -----------------------------------------------------------------------------
test('13. POST /api/send-pda-invite con send_email: false genera token y devuelve email_html corporativo sin invocar Resend', async () => {
  const db = await setupTestDb();

  await db.query(`
    INSERT INTO broker_fixtures (
      id, broker_user_id, counterparty_name, counterparty_email,
      vessel_name, vessel_imo, load_port, discharge_port, cargo_type, quantity_mt
    ) VALUES (
      951, 'broker_eml', 'Empresa Naviera S.A.', 'owner_private@naviera.com',
      'M/V ATLANTIC RUNNER', '9123456', 'Valencia', 'Rotterdam', 'Steel Coils', 10000
    );
  `);

  let resendCalled = false;
  const originalFetch = globalThis.fetch;
  globalThis.fetch = async (url, opts) => {
    if (String(url).includes('api.resend.com')) {
      resendCalled = true;
      return new Response(JSON.stringify({ id: 'resend_fail_should_not_call' }), { status: 200 });
    }
    return originalFetch(url, opts);
  };

  try {
    const req = new Request('http://localhost/api/send-pda-invite', {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        'x-role': 'BROKER',
      },
      body: JSON.stringify({
        fixtureId: 951,
        portRole: 'POL',
        portName: 'Valencia',
        agencyName: 'Agencia Marítima Levante',
        agencyEmail: 'consignatario@puerto-valencia.com',
        send_email: false,
        lang: 'en',
        expectedRate: 2000,
        estimatedStayDays: 5,
        currency: 'EUR',
        vesselSpecs: {
          dwt: 12000,
          gt: 7500,
          nrt: 4200,
          loa: 130,
          beam: 17.5,
          draft: 7.8,
        },
      }),
    });

    const res = await sendPdaInviteHandler(req, {});
    const data = await res.json();

    assert.equal(res.status, 200);
    assert.equal(data.ok, true);
    assert.equal(data.email_sent, false);
    assert.equal(data.email_provider, 'draft');
    assert.equal(resendCalled, false, 'No debe invocar Resend cuando send_email es false');

    assert.ok(data.invite_id);
    assert.ok(data.pda_cta_url.includes('/pda-invite?token='));
    assert.ok(data.email_subject.includes('Valencia'));
    assert.ok(data.email_html.includes('SUBMIT PORT PDA PROFORMA →'));
    assert.ok(data.email_html.includes('Required Cost Breakdown (PDA)'));
    assert.ok(data.email_html.includes('Net Tonnage (NRT):'));
    assert.ok(data.email_html.includes('Beam:'));
    assert.ok(data.email_text.includes('PORT CALL & VESSEL PARTICULARS:'));

    // Verificar en BD que el token se generó con estado SENT y max_uses >= 20
    const invRes = await db.query(`SELECT * FROM guest_invites WHERE id = $1;`, [data.invite_id]);
    assert.equal(invRes.rows.length, 1);
    assert.equal(invRes.rows[0].status, 'SENT');
    assert.equal(invRes.rows[0].max_uses, 20);
  } finally {
    globalThis.fetch = originalFetch;
  }
});

// -----------------------------------------------------------------------------
// TEST 14: Envío Multi-Agente con send_email: true (Zero-Leak individual)
// -----------------------------------------------------------------------------
test('14. Envío multi-agente con send_email: true genera un correo individual y token distinto por agencia sin filtrar destinatarios', async () => {
  const db = await setupTestDb();

  await db.query(`
    INSERT INTO broker_fixtures (
      id, broker_user_id, counterparty_name, counterparty_email,
      vessel_name, vessel_imo, load_port, discharge_port, cargo_type, quantity_mt
    ) VALUES (
      952, 'broker_multi', 'Empresa Naviera S.A.', 'owner_private@naviera.com',
      'M/V GLOBAL EXPLORER', '9765432', 'Algeciras', 'Rotterdam', 'Granel Mineral', 25000
    );
  `);

  const sentDispatches = [];
  const originalFetch = globalThis.fetch;
  process.env.RESEND_API_KEY = 're_test_dummy_key';

  globalThis.fetch = async (url, opts) => {
    if (String(url).includes('api.resend.com/emails')) {
      const payload = JSON.parse(opts.body);
      sentDispatches.push(payload);
      return new Response(JSON.stringify({ id: `resend_multi_${sentDispatches.length}` }), { status: 200 });
    }
    return originalFetch(url, opts);
  };

  try {
    const agencies = [
      { agencyName: 'Agencia A S.A.', agencyEmail: 'agencia_a@algeciras.es' },
      { agencyName: 'Agencia B Consignaciones', agencyEmail: 'agencia_b@algeciras.es' },
      { agencyName: 'Agencia C Shipping', agencyEmail: 'agencia_c@algeciras.es' },
    ];

    const req = new Request('http://localhost/api/send-pda-invite', {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        'x-role': 'BROKER',
      },
      body: JSON.stringify({
        fixtureId: 952,
        portRole: 'POL',
        portName: 'Algeciras',
        agencies,
        send_email: true,
        lang: 'en',
        vesselSpecs: {
          dwt: 28000,
        },
      }),
    });

    const res = await sendPdaInviteHandler(req, {});
    const data = await res.json();

    assert.equal(res.status, 200);
    assert.equal(data.ok, true);
    assert.equal(data.sent_count, 3);
    assert.equal(data.failed_count, 0);
    assert.equal(data.total_count, 3);
    assert.equal(data.results.length, 3);

    // Verificar que se despacharon 3 correos independientes
    assert.equal(sentDispatches.length, 3);

    // ZERO-LEAK VERIFICATION: Cada correo tiene exactamente 1 destinatario en "to" y NINGÚN otro correo en to o bcc
    const tokensCollected = new Set();
    sentDispatches.forEach((email, idx) => {
      assert.equal(email.to.length, 1, 'Cada correo debe tener únicamente su destinatario (Zero-Leak)');
      assert.equal(email.to[0], agencies[idx].agencyEmail);
      assert.ok(!email.bcc || email.bcc.length === 0);

      // Extraer token del correo
      const tokenMatch = email.html.match(/token=([a-f0-9]+)/i);
      assert.ok(tokenMatch, 'El correo debe incluir un magic link con token');
      tokensCollected.add(tokenMatch[1]);
    });

    assert.equal(tokensCollected.size, 3, 'Cada agencia debe recibir un token único');

    // Verificar en BD que hay 3 invitaciones creadas
    const invCountRes = await db.query(`SELECT COUNT(*) as count FROM guest_invites WHERE expediente_id = '952';`);
    assert.equal(Number(invCountRes.rows[0].count), 3);
  } finally {
    globalThis.fetch = originalFetch;
  }
});

// -----------------------------------------------------------------------------
// TEST 15: Envío Multi-Agente con send_email: false (Outlook .EML con Bcc)
// -----------------------------------------------------------------------------
test('15. Envío multi-agente con send_email: false genera 1 token multiuso y devuelve lista de correos para Bcc', async () => {
  const db = await setupTestDb();

  await db.query(`
    INSERT INTO broker_fixtures (
      id, broker_user_id, counterparty_name, counterparty_email,
      vessel_name, vessel_imo, load_port, discharge_port, cargo_type, quantity_mt
    ) VALUES (
      953, 'broker_eml_multi', 'Empresa Naviera S.A.', 'owner_private@naviera.com',
      'M/V NORTHERN SEA', '9332211', 'Tarragona', 'Fos', 'Petcoke', 18000
    );
  `);

  const agencies = [
    { agencyName: 'Agencia Uno', agencyEmail: 'uno@tarragona.es' },
    { agencyName: 'Agencia Dos', agencyEmail: 'dos@tarragona.es' },
  ];

  const req = new Request('http://localhost/api/send-pda-invite', {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      'x-role': 'BROKER',
    },
    body: JSON.stringify({
      fixtureId: 953,
      portRole: 'POL',
      portName: 'Tarragona',
      agencies,
      send_email: false,
      lang: 'es',
    }),
  });

  const res = await sendPdaInviteHandler(req, {});
  const data = await res.json();

  assert.equal(res.status, 200);
  assert.equal(data.ok, true);
  assert.equal(data.email_sent, false);
  assert.equal(data.email_provider, 'draft');
  assert.deepEqual(data.bcc_emails, ['uno@tarragona.es', 'dos@tarragona.es']);
  assert.equal(data.agencies_count, 2);

  // Token multiuso con max_uses >= Math.max(20, 2*5) = 20
  const invRes = await db.query(`SELECT * FROM guest_invites WHERE id = $1;`, [data.invite_id]);
  assert.equal(invRes.rows.length, 1);
  assert.equal(invRes.rows[0].max_uses, 20);
});

// -----------------------------------------------------------------------------
// TEST 16: POST /api/send-pda-invite SIN fixtureId con esquema real de broker_fixtures
// -----------------------------------------------------------------------------
test('16. POST /api/send-pda-invite SIN fixtureId contra esquema real de broker_fixtures (sin vessel_dwt, etc.) crea borrador y devuelve email_html con ARKLOW RESOLVE', async () => {
  const db = await setupTestDb();

  const req = new Request('http://localhost/api/send-pda-invite', {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      'x-role': 'BROKER',
      'x-user-id': 'broker_live_estimate',
    },
    body: JSON.stringify({
      // Sin fixtureId
      portRole: 'POL',
      portName: 'Santander',
      agencyName: 'Bergé Marítima Santander',
      agencyEmail: 'pda@berge-santander.es',
      send_email: false,
      lang: 'en',
      cargo_type: 'Fertilizers in bulk',
      quantity_mt: 6000,
      expectedRate: 2000,
      estimatedStayDays: 3,
      currency: 'EUR',
      vesselSpecs: {
        vesselName: 'ARKLOW RESOLVE',
        vesselImo: '9287314',
        dwt: 4933,
        gt: 2999,
        nrt: 1633,
        loa: 89.95,
        beam: 14.4,
        draft: 6.25,
      },
      notes: '',
    }),
  });

  const res = await sendPdaInviteHandler(req, {});
  const data = await res.json();

  assert.equal(res.status, 200);
  assert.equal(data.ok, true);
  assert.equal(data.email_sent, false);
  assert.equal(data.email_provider, 'draft');
  assert.ok(data.fixture_id, 'Debe haber creado un fixture draft');
  assert.ok(data.pda_cta_url.includes('/pda-invite?token='));
  assert.ok(data.email_html.includes('ARKLOW RESOLVE (IMO: 9287314)'));
  assert.ok(data.email_html.includes('4,933 MT'));
  assert.ok(data.email_html.includes('2,999'));
  assert.ok(data.email_html.includes('1,633'));
  assert.ok(data.email_html.includes('89.95 m'));
  assert.ok(data.email_html.includes('14.4 m'));
  assert.ok(data.email_html.includes('6.25 m'));
  assert.ok(data.email_html.includes('SUBMIT PORT PDA PROFORMA →'));

  // Verificar que el draft se guardó en broker_fixtures
  const fixRes = await db.query(`SELECT * FROM broker_fixtures WHERE id = $1;`, [data.fixture_id]);
  assert.equal(fixRes.rows.length, 1);
  assert.equal(fixRes.rows[0].vessel_name, 'ARKLOW RESOLVE');
  assert.equal(fixRes.rows[0].vessel_imo, '9287314');
  assert.equal(fixRes.rows[0].load_port, 'Santander');
});

// -----------------------------------------------------------------------------
// TEST 17: POST /api/send-pda-invite con preview_only: true
// -----------------------------------------------------------------------------
test('17. POST /api/send-pda-invite con preview_only: true devuelve email_html completo SIN crear filas en broker_fixtures ni en guest_invites ni invocar Resend', async () => {
  const db = await setupTestDb();

  let resendCalled = false;
  const originalFetch = globalThis.fetch;
  globalThis.fetch = async (url, opts) => {
    if (String(url).includes('api.resend.com')) {
      resendCalled = true;
      return new Response(JSON.stringify({ id: 'resend_error_unexpected' }), { status: 200 });
    }
    return originalFetch(url, opts);
  };

  try {
    const req = new Request('http://localhost/api/send-pda-invite', {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        'x-role': 'BROKER',
      },
      body: JSON.stringify({
        preview_only: true,
        send_email: false,
        portRole: 'POD',
        portName: 'Rotterdam',
        agencyName: 'Euro Agency B.V.',
        agencyEmail: 'agency@euro-rotterdam.nl',
        lang: 'en',
        cargoType: 'Wheat in bulk',
        quantityMt: 12000,
        expectedRate: 3500,
        estimatedStayDays: 3.4,
        currency: 'EUR',
        vesselSpecs: {
          vesselName: 'M/V NORDIC BULKER',
          vesselImo: '9458921',
          dwt: 14500,
          gt: 8900,
          nrt: 5100,
          loa: 138,
          beam: 19.5,
          draft: 8.4,
        },
      }),
    });

    const res = await sendPdaInviteHandler(req, {});
    const data = await res.json();

    assert.equal(res.status, 200);
    assert.equal(data.ok, true);
    assert.equal(data.email_sent, false);
    assert.equal(data.email_provider, 'preview');
    assert.equal(resendCalled, false);

    assert.ok(data.email_subject.includes('Rotterdam (POD)'));
    assert.ok(data.email_html.includes('M/V NORDIC BULKER (IMO: 9458921)'));
    assert.ok(data.email_html.includes('SUBMIT PORT PDA PROFORMA →'));
    assert.ok(data.email_html.includes('Required Cost Breakdown (PDA)'));
    assert.ok(data.pda_cta_url.includes('token=preview'));

    // Verificar CERO registros en broker_fixtures y guest_invites
    const fixCount = await db.query(`SELECT COUNT(*) as count FROM broker_fixtures;`);
    assert.equal(Number(fixCount.rows[0].count), 0, 'No debe haber filas en broker_fixtures');

    const invCount = await db.query(`SELECT COUNT(*) as count FROM guest_invites;`);
    assert.equal(Number(invCount.rows[0].count), 0, 'No debe haber filas en guest_invites');
  } finally {
    globalThis.fetch = originalFetch;
  }
});

// -----------------------------------------------------------------------------
// TEST 18: Copia Automática al Bróker en Resend (BCC + reply_to)
// -----------------------------------------------------------------------------
test('18. Copia automática al bróker vía Resend (BCC + reply_to) en agente único y multi-agente, deduplicación y retorno en JSON', async () => {
  const db = await setupTestDb();

  await db.query(`
    INSERT INTO broker_fixtures (
      id, broker_user_id, counterparty_name, counterparty_email,
      vessel_name, vessel_imo, load_port, discharge_port, cargo_type, quantity_mt
    ) VALUES (
      952, 'broker_copy_test', 'Armador Test', 'owner@armador.com',
      'M/V NORDIC STAR', '9876543', 'Tarragona', 'Genoa', 'Fertilizantes', 8000
    );
  `);

  const originalFetch = globalThis.fetch;
  const sentEmails = [];
  process.env.RESEND_API_KEY = 're_test_copy_key';

  globalThis.fetch = async (url, opts) => {
    if (String(url).includes('api.resend.com/emails')) {
      const payload = JSON.parse(opts.body);
      sentEmails.push(payload);
      return new Response(JSON.stringify({ id: `resend_copy_${sentEmails.length}` }), { status: 200 });
    }
    return originalFetch(url, opts);
  };

  try {
    // 18.1 Agente único: brokerEmail con sendCopyToBroker: true
    const reqSingle = new Request('http://localhost/api/send-pda-invite', {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        'x-role': 'BROKER',
      },
      body: JSON.stringify({
        fixtureId: 952,
        portRole: 'POL',
        portName: 'Tarragona',
        agencyName: 'Agencia Portuaria Tarragona',
        agencyEmail: 'agencia@puerto-tarragona.es',
        brokerEmail: 'broker.desk@chartercorepro.com',
        sendCopyToBroker: true,
        vesselSpecs: {
          vesselName: 'M/V NORDIC STAR',
          vesselImo: '9876543',
          dwt: 9000,
        },
      }),
    });

    const resSingle = await sendPdaInviteHandler(reqSingle, {});
    const dataSingle = await resSingle.json();

    assert.equal(resSingle.status, 200);
    assert.equal(dataSingle.ok, true);
    assert.equal(dataSingle.email_sent, true);
    assert.equal(dataSingle.broker_copy_sent, true, 'broker_copy_sent debe ser true');
    assert.equal(dataSingle.broker_copy_email, 'broker.desk@chartercorepro.com');

    assert.equal(sentEmails.length, 1);
    const sentSingle = sentEmails[0];
    assert.deepEqual(sentSingle.to, ['agencia@puerto-tarragona.es']);
    assert.deepEqual(sentSingle.bcc, ['broker.desk@chartercorepro.com'], 'Debe incluir al bróker en BCC');
    assert.equal(sentSingle.reply_to, 'broker.desk@chartercorepro.com', 'Debe configurar reply_to al bróker');

    // 18.2 Deduplicación: Cuando brokerEmail === agencyEmail
    sentEmails.length = 0;
    const reqDup = new Request('http://localhost/api/send-pda-invite', {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        'x-role': 'BROKER',
      },
      body: JSON.stringify({
        fixtureId: 952,
        portRole: 'POL',
        portName: 'Tarragona',
        agencyName: 'Agencia Propia Test',
        agencyEmail: 'broker.desk@chartercorepro.com',
        brokerEmail: 'broker.desk@chartercorepro.com',
        sendCopyToBroker: true,
      }),
    });

    const resDup = await sendPdaInviteHandler(reqDup, {});
    const dataDup = await resDup.json();

    assert.equal(resDup.status, 200);
    assert.equal(dataDup.ok, true);
    assert.equal(sentEmails.length, 1);
    const sentDup = sentEmails[0];
    assert.deepEqual(sentDup.to, ['broker.desk@chartercorepro.com']);
    assert.equal(sentDup.bcc, undefined, 'NO debe duplicar en BCC si agencyEmail === brokerEmail');
    assert.equal(sentDup.reply_to, 'broker.desk@chartercorepro.com');

    // 18.3 Multi-agente: sendCopyToBroker: true debe enviar copia BCC individual en cada envío
    sentEmails.length = 0;
    const reqMulti = new Request('http://localhost/api/send-pda-invite', {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        'x-role': 'BROKER',
      },
      body: JSON.stringify({
        fixtureId: 952,
        portRole: 'POL',
        portName: 'Tarragona',
        agencies: [
          { agencyEmail: 'agencia1@tarragona.es', agencyName: 'Agencia 1' },
          { agencyEmail: 'agencia2@tarragona.es', agencyName: 'Agencia 2' },
        ],
        broker_email: 'broker.desk@chartercorepro.com',
        send_copy_to_broker: true,
      }),
    });

    const resMulti = await sendPdaInviteHandler(reqMulti, {});
    const dataMulti = await resMulti.json();

    assert.equal(resMulti.status, 200);
    assert.equal(dataMulti.ok, true);
    assert.equal(dataMulti.sent_count, 2);
    assert.equal(dataMulti.broker_copy_sent, true);
    assert.equal(dataMulti.broker_copy_email, 'broker.desk@chartercorepro.com');

    assert.equal(sentEmails.length, 2);
    for (const sentItem of sentEmails) {
      assert.deepEqual(sentItem.bcc, ['broker.desk@chartercorepro.com']);
      assert.equal(sentItem.reply_to, 'broker.desk@chartercorepro.com');
    }
  } finally {
    globalThis.fetch = originalFetch;
  }
});

// -----------------------------------------------------------------------------
// TEST 19: Logo horizontal oficial, height="44", preheader oculto y MSO wrapper
// -----------------------------------------------------------------------------
test('19. Logo horizontal oficial (height="44"), preheader oculto, MSO conditional wrapper y botón CTA bulletproof', async () => {
  const db = await setupTestDb();

  await db.query(`
    INSERT INTO broker_fixtures (
      id, broker_user_id, counterparty_name, counterparty_email,
      vessel_name, vessel_imo, load_port, discharge_port, cargo_type, quantity_mt
    ) VALUES (
      953, 'broker_mso_test', 'Armador MSO', 'owner@mso.com',
      'M/V ATLANTIC MSO', '9112233', 'Bilbao', 'Rotterdam', 'Steel Plates', 12000
    );
  `);

  const req = new Request('http://localhost/api/send-pda-invite', {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      'x-role': 'BROKER',
    },
    body: JSON.stringify({
      fixtureId: 953,
      portRole: 'POL',
      portName: 'Bilbao',
      agencyName: 'Agencia Bilbao S.L.',
      agencyEmail: 'pda@bilbao-agency.com',
      send_email: false,
    }),
  });

  const res = await sendPdaInviteHandler(req, {});
  const data = await res.json();

  assert.equal(res.status, 200);
  assert.equal(data.ok, true);

  const html = data.email_html;

  // 1. Logo URL oficial horizontal (sin bloqueos erróneos)
  assert.ok(html.includes('logo%20charter%20core%20pro.png'), 'Debe apuntar a la URL oficial del logo horizontal');
  assert.ok(html.includes('calm-shortbread-55bcfc.netlify.app'), 'Debe incluir el host oficial calm-shortbread');

  // 2. Preheader oculto para la bandeja de entrada de Outlook/Gmail
  assert.ok(html.includes('mso-hide:all'), 'Debe incluir estilo mso-hide:all para el preheader oculto');
  assert.ok(html.includes('Port PDA Proforma Request · Bilbao (POL)'), 'El preheader debe contener el puerto y rol');
  assert.ok(html.includes('Ref: OFF-953'), 'El preheader debe contener la referencia');

  // 3. MSO Conditional comments para tabla de 600px en Outlook
  assert.ok(html.includes('<!--[if mso]><table role="presentation" align="center" border="0" cellspacing="0" cellpadding="0" width="600"><tr><td width="600"><![endif]-->'), 'Debe contener wrapper condicional MSO para Outlook');
  assert.ok(html.includes('</table><!--[if mso]></td></tr></table><![endif]-->'), 'Debe cerrar el wrapper condicional MSO');

  // 4. Botón CTA Bulletproof con border: 12px solid #0284c7; y color: #ffffff !important;
  assert.ok(html.includes('border: 12px solid #0284c7;'), 'El botón CTA <a> debe incluir border: 12px solid #0284c7');
  assert.ok(html.includes('color: #ffffff !important;'), 'El botón CTA <a> debe incluir color: #ffffff !important;');

  // 5. Exactamente 1 <img> en la cabecera con width="175" height="44" y alt="Charter Core PRO"
  const imgMatches = html.match(/<img\b[^>]*>/gi) || [];
  assert.equal(imgMatches.length, 1, 'Debe haber exactamente un único <img>');
  assert.ok(imgMatches[0].includes('width="175"'), 'El <img> debe incluir width="175"');
  assert.ok(imgMatches[0].includes('height="44"'), 'El <img> debe incluir height="44" para evitar distorsión en Outlook');
  assert.ok(imgMatches[0].includes('alt="Charter Core PRO"'), 'El <img> debe incluir alt="Charter Core PRO"');
  assert.ok(imgMatches[0].includes('width:175px;'), 'El estilo del <img> debe incluir width:175px;');
});

// -----------------------------------------------------------------------------
// TEST 20: Frontend BrokerDeskWorkspace: Control BCC y canal único Resend
// -----------------------------------------------------------------------------
test('20. Frontend BrokerDeskWorkspace: Control de copia BCC con persistencia en localStorage y canal único Resend', () => {
  const wsCode = readFileSync('src/components/BrokerDeskWorkspace.jsx', 'utf8');

  // 1. Control compacto con checkbox "Enviarme copia de confirmación (BCC)"
  assert.ok(wsCode.includes('Enviarme copia de confirmación (BCC)'), 'Debe contener el checkbox Enviarme copia de confirmación (BCC)');
  assert.ok(wsCode.includes('seacharter_broker_copy_email'), 'Debe persistir y leer de seacharter_broker_copy_email en localStorage');

  // 2. Envío de broker_email y send_copy_to_broker en handleSendPdaPortalInviteFromModal
  assert.ok(wsCode.includes('broker_email: pdaRequestData.brokerEmail'), 'Debe enviar broker_email en payload');
  assert.ok(wsCode.includes('send_copy_to_broker: Boolean(pdaRequestData.sendCopyToBroker)'), 'Debe enviar send_copy_to_broker en payload');

  // 3. Envío de laycan en handleSendPdaPortalInviteFromModal
  assert.ok(wsCode.includes('laycan: pdaRequestData.laycan'), 'Debe enviar laycan en payload a send-pda-invite');

  // 4. Aviso de éxito con copia enviada
  assert.ok(wsCode.includes('copia enviada a'), 'Debe mostrar texto "copia enviada a" en aviso de éxito');

  // 5. Botones de acción: Canal único Resend, Vista Previa HTML y eliminación de .EML
  assert.ok(wsCode.includes('Enviar Invitación Portal PDA (Resend)'), 'Debe incluir botón Enviar Invitación Portal PDA (Resend)');
  assert.ok(wsCode.includes('Mostrar Vista Previa HTML'), 'Debe incluir botón Mostrar Vista Previa HTML');
  assert.ok(!wsCode.includes('Abrir en Outlook (.EML HTML)'), 'No debe incluir el botón .EML en el modal PDA');
});

// -----------------------------------------------------------------------------
// TEST 21: POST /api/send-pda-invite prioriza laycan de body sobre fixture o fallback
// -----------------------------------------------------------------------------
test('21. POST /api/send-pda-invite prioriza laycan de body sobre fixture o fallback (muestra fecha real y no TBN / Prompt)', async () => {
  const db = await setupTestDb();

  // Fixture sin laycan_start ni laycan_end
  await db.query(`
    INSERT INTO broker_fixtures (
      id, broker_user_id, counterparty_name, counterparty_email,
      vessel_name, vessel_imo, load_port, discharge_port, cargo_type, quantity_mt,
      laycan_start, laycan_end
    ) VALUES (
      954, 'broker_laycan_test', 'Armador Laycan', 'owner@laycan.com',
      'M/V MEDITERRANEAN LAYCAN', '9123888', 'Algeciras', 'Livorno', 'Cement in bulk', 7500,
      NULL, NULL
    );
  `);

  const req = new Request('http://localhost/api/send-pda-invite', {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      'x-role': 'BROKER',
    },
    body: JSON.stringify({
      fixtureId: 954,
      portRole: 'POL',
      portName: 'Algeciras',
      agencyName: 'Agencia Algeciras S.A.',
      agencyEmail: 'pda@algeciras-agency.es',
      send_email: false,
      laycan: '2026-12-28 / 2027-01-01',
    }),
  });

  const res = await sendPdaInviteHandler(req, {});
  const data = await res.json();

  assert.equal(res.status, 200);
  assert.equal(data.ok, true);

  // Verificar en HTML
  assert.ok(data.email_html.includes('2026-12-28 / 2027-01-01'), 'El correo HTML debe mostrar el laycan real enviado');
  assert.ok(!data.email_html.includes('TBN / Prompt'), 'El correo HTML NO debe caer en TBN / Prompt cuando laycan está presente');

  // Verificar en texto plano
  assert.ok(data.email_text.includes('2026-12-28 / 2027-01-01'), 'El texto plano debe mostrar el laycan real enviado');

  // Caso 2: Envío sin fixtureId (creación de borrador ad-hoc) con laycan informado
  const reqNoFix = new Request('http://localhost/api/send-pda-invite', {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      'x-role': 'BROKER',
    },
    body: JSON.stringify({
      portRole: 'POL',
      portName: 'Sagunto',
      agencyName: 'Agencia Sagunto',
      agencyEmail: 'pda@sagunto-agency.es',
      send_email: false,
      laycan: '2026-12-28 / 2027-01-01',
    }),
  });

  const resNoFix = await sendPdaInviteHandler(reqNoFix, {});
  const dataNoFix = await resNoFix.json();

  assert.equal(resNoFix.status, 200);
  assert.equal(dataNoFix.ok, true);
  assert.ok(dataNoFix.email_html.includes('2026-12-28 / 2027-01-01'), 'HTML sin fixtureId debe mostrar el laycan real');
  assert.ok(!dataNoFix.email_html.includes('TBN / Prompt'), 'HTML sin fixtureId no debe mostrar TBN / Prompt cuando laycan está presente');
});

// -----------------------------------------------------------------------------
// TEST 22: Invitación PDA con IMO: 9163697 (DONGEBORG) hidrata y devuelve dwt, gt, loa y draft
// -----------------------------------------------------------------------------
test('22. Invitación PDA con IMO: 9163697 (DONGEBORG) hidrata y devuelve dwt, gt, loa y draft desde vessels_master (sin sobrescribir dwt con quantity_mt)', async () => {
  const db = await setupTestDb();

  // Crear tabla vessels_master para el test
  await db.query(`
    CREATE TABLE IF NOT EXISTS vessels_master (
      id serial PRIMARY KEY,
      imo_number text,
      vessel_name text,
      dwt double precision,
      draft_meters double precision,
      gross_tonnage numeric,
      net_tonnage numeric,
      loa_meters numeric,
      beam_meters numeric,
      source_payload jsonb DEFAULT '{}'::jsonb
    );
  `);

  // Insertar DONGEBORG (IMO: 9163697) con particulares reales
  await db.query(`
    INSERT INTO vessels_master (
      imo_number, vessel_name, dwt, gross_tonnage, net_tonnage, loa_meters, beam_meters, draft_meters
    ) VALUES (
      '9163697', 'DONGEBORG', 9140, 5998, 3210, 132.2, 15.87, 7.3
    );
  `);

  // Fixture con 4.200 MT de carga (quantity_mt no debe contaminar el DWT del buque)
  await db.query(`
    INSERT INTO broker_fixtures (
      id, broker_user_id, counterparty_name, counterparty_email,
      vessel_name, vessel_imo, load_port, discharge_port, cargo_type, quantity_mt,
      laycan_start, laycan_end
    ) VALUES (
      999, 'broker_dongeborg_test', 'Wagenborg Shipping', 'chartering@wagenborg.nl',
      'DONGEBORG', '9163697', 'Castellón', 'Genoa', 'Arcilla en grano', 4200,
      '2027-01-10', '2027-01-15'
    );
  `);

  // 1. Envío de invitación PDA sin pasar vesselSpecs explícito (debe hidratar desde vessels_master)
  const sendReq = new Request('http://localhost/api/send-pda-invite', {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      'x-role': 'BROKER',
    },
    body: JSON.stringify({
      fixtureId: 999,
      portRole: 'POL',
      portName: 'Castellón',
      agencyName: 'Agencia Portuaria Castellón S.L.',
      agencyEmail: 'pda@consignaciones-castellon.es',
      send_email: false,
      lang: 'en',
    }),
  });

  const sendRes = await sendPdaInviteHandler(sendReq, {});
  const sendData = await sendRes.json();

  assert.equal(sendRes.status, 200);
  assert.equal(sendData.ok, true);

  // Verificar que el correo generado contiene los particulares técnicos hidratados de DONGEBORG
  assert.ok(sendData.email_html.includes('DONGEBORG (IMO: 9163697)'), 'Debe incluir nombre e IMO');
  assert.ok(sendData.email_html.includes('9,140 MT'), 'Debe incluir DWT real del buque (9,140 MT)');
  assert.ok(sendData.email_html.includes('Summer DWT:'), 'Debe incluir la fila de Summer DWT');
  // La fila de Summer DWT debe mostrar 9,140 MT y no 4,200 MT (que es la carga)
  const dwtRowMatch = sendData.email_html.match(/Summer DWT:[\s\S]*?(\d[\d,.]*\s*MT)/i);
  assert.ok(dwtRowMatch, 'Debe encontrarse la celda de Summer DWT en el correo');
  assert.equal(dwtRowMatch[1].trim(), '9,140 MT', 'La celda de Summer DWT debe ser 9,140 MT y no 4,200 MT');
  assert.ok(sendData.email_html.includes('5,998'), 'Debe incluir Gross Tonnage (GT: 5,998)');
  assert.ok(sendData.email_html.includes('3,210'), 'Debe incluir Net Tonnage (NRT/NT: 3,210)');
  assert.ok(sendData.email_html.includes('132.2 m'), 'Debe incluir LOA (132.2 m)');
  assert.ok(sendData.email_html.includes('7.3 m'), 'Debe incluir Draft (7.3 m)');

  // 2. Extraer token y consultar GET /api/guest-pda-invite?token=...
  const rawToken = new URL(sendData.pda_cta_url).searchParams.get('token');
  assert.ok(rawToken, 'Debe haber un token en la URL de invitación');

  const getReq = new Request(`http://localhost/api/guest-pda-invite?token=${rawToken}`, {
    method: 'GET',
  });

  const getRes = await guestPdaInviteHandler(getReq, {});
  const scaleData = await getRes.json();

  assert.equal(getRes.status, 200);
  assert.equal(scaleData.ok, true);

  // Comprobar que vessel_specs está completamente poblado con los datos de vessels_master
  assert.equal(scaleData.vessel_specs.vessel_name, 'DONGEBORG');
  assert.equal(scaleData.vessel_specs.vessel_imo, '9163697');
  assert.equal(scaleData.vessel_specs.dwt, 9140, 'DWT debe ser 9140 del buque');
  assert.notEqual(scaleData.vessel_specs.dwt, 4200, 'DWT NO debe ser 4200 de la carga');
  assert.equal(scaleData.quantity_mt, 4200, 'quantity_mt debe mantener 4200');
  assert.equal(scaleData.vessel_specs.gt, 5998, 'GT debe ser 5998');
  assert.equal(scaleData.vessel_specs.nt, 3210, 'NT debe ser 3210');
  assert.equal(scaleData.vessel_specs.loa, 132.2, 'LOA debe ser 132.2');
  assert.equal(scaleData.vessel_specs.draft, 7.3, 'Draft debe ser 7.3');

  // 3. Caso de fallback automático para invitaciones ya creadas en el pasado sin vessel_specs en el timeline
  const legacyToken = 'legacy_test_token_dongeborg_123';
  const legacyHash = sha256(legacyToken);

  await db.query(`
    INSERT INTO guest_invites (
      token_hash, invite_type, expediente_id, invited_role, invited_email,
      company_name, status, expires_at
    ) VALUES (
      $1, 'PDA_REQUEST', '999', 'AGENT', 'legacy@agency.es',
      'Legacy Port Agency', 'SENT', NOW() + INTERVAL '10 days'
    );
  `, [legacyHash]);

  const legacyGetReq = new Request(`http://localhost/api/guest-pda-invite?token=${legacyToken}`, {
    method: 'GET',
  });

  const legacyGetRes = await guestPdaInviteHandler(legacyGetReq, {});
  const legacyData = await legacyGetRes.json();

  assert.equal(legacyGetRes.status, 200);
  assert.equal(legacyData.ok, true);
  assert.equal(legacyData.vessel_specs.vessel_name, 'DONGEBORG');
  assert.equal(legacyData.vessel_specs.vessel_imo, '9163697');
  assert.equal(legacyData.vessel_specs.dwt, 9140, 'Fallback debe recuperar DWT real');
  assert.notEqual(legacyData.vessel_specs.dwt, 4200, 'Fallback NO debe tomar quantity_mt como DWT');
  assert.equal(legacyData.vessel_specs.gt, 5998, 'Fallback debe recuperar GT');
  assert.equal(legacyData.vessel_specs.loa, 132.2, 'Fallback debe recuperar LOA');
  assert.equal(legacyData.vessel_specs.draft, 7.3, 'Fallback debe recuperar Draft');
});

// -----------------------------------------------------------------------------
// TEST 23: Portal Consignatario pda-invite.html contiene cabeceras técnicas y renderizado
// -----------------------------------------------------------------------------
test('23. Portal Consignatario pda-invite.html contiene LENGTH OVERALL (LOA), MAX DRAFT y formato GT / NT con fallback TBN / On request', async () => {
  const htmlContent = readFileSync(path.resolve('pda-invite.html'), 'utf8');

  // Cabeceras de especificaciones técnicas
  assert.ok(htmlContent.includes('LENGTH OVERALL (LOA)'), 'Debe incluir cabecera LENGTH OVERALL (LOA)');
  assert.ok(htmlContent.includes('MAX DRAFT'), 'Debe incluir cabecera MAX DRAFT');
  assert.ok(htmlContent.includes('id="spec-dwt"'), 'Debe existir contenedor id="spec-dwt"');
  assert.ok(htmlContent.includes('id="spec-gt"'), 'Debe existir contenedor id="spec-gt"');
  assert.ok(htmlContent.includes('id="spec-loa"'), 'Debe existir contenedor id="spec-loa"');
  assert.ok(htmlContent.includes('id="spec-draft"'), 'Debe existir contenedor id="spec-draft"');

  // Lógica de formateo y fallback
  assert.ok(htmlContent.includes('TBN / On request'), 'Debe usar fallback TBN / On request');
  assert.ok(htmlContent.includes("'GT ' + formattedGt"), 'Debe formatear GT si falta NT');
  assert.ok(htmlContent.includes("formattedGt + ' / ' + formattedNt"), 'Debe formatear GT / NT con barra');
  assert.ok(htmlContent.includes("+ ' MT'"), 'Debe agregar unidad MT a DWT');
  assert.ok(htmlContent.includes("+ ' m'"), 'Debe agregar unidad m a LOA y Draft');
});





