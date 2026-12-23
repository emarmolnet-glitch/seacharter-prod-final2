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
      vessel_dwt numeric,
      vessel_gt numeric,
      vessel_nrt numeric,
      vessel_loa numeric,
      vessel_beam numeric,
      vessel_draft numeric,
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
    assert.ok(email.html.includes('bgcolor="#2563EB"'));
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
    assert.ok(email.html.includes('Trigo a granel'));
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
      vessel_name, vessel_dwt, freight_rate_usd, client_email
    ) VALUES (
      602, 'broker_test', 'Armador Secreto', 'armador@secreto.com',
      'Tarragona', 'Alejandría', 'Harina de soja', 8000, '2026-12-01', '2026-12-10',
      'TBN', 9500, 45.00, 'cargador@secreto.com'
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
