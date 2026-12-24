import test from 'node:test';
import assert from 'node:assert/strict';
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

const sharePdaOwnerModule = loadTs('./netlify/functions/share-pda-owner.ts');
const sharePdaOwnerHandler = sharePdaOwnerModule.default;

async function setupTestDb() {
  const pglite = new PGlite();

  await pglite.exec(`
    CREATE TABLE IF NOT EXISTS broker_fixtures (
      id serial PRIMARY KEY,
      broker_user_id text NOT NULL DEFAULT 'user_1',
      cargo_route_id text,
      company_id bigint,
      reference text,
      fixture_reference text,
      expediente_ref text,
      counterparty_name text NOT NULL DEFAULT 'Counterparty',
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
      freight_rate_usd numeric,
      status text NOT NULL DEFAULT 'INDICATION',
      timeline_events_json jsonb DEFAULT '[]'::jsonb,
      created_at timestamptz NOT NULL DEFAULT now(),
      updated_at timestamptz NOT NULL DEFAULT now()
    );

    CREATE TABLE IF NOT EXISTS pda_owner_shares (
      id serial PRIMARY KEY,
      fixture_id text NOT NULL,
      pda_source_id text,
      port_role varchar(10) NOT NULL,
      port_name text NOT NULL,
      owner_email text NOT NULL,
      owner_name text,
      visibility_mode varchar(30) NOT NULL DEFAULT 'BLIND_ZERO_LEAK',
      payload_json jsonb NOT NULL,
      shared_by_user_id text,
      email_sent boolean NOT NULL DEFAULT false,
      created_at timestamptz NOT NULL DEFAULT now()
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
// TEST 1: zipFunction confirma routes: [] en share-pda-owner.ts y netlify.toml
// -----------------------------------------------------------------------------
test('1. zipFunction confirma routes: [] en share-pda-owner.ts y redirecciones en netlify.toml', async () => {
  const { zipFunction } = await import('/opt/buildhome/node-deps/node_modules/@netlify/zip-it-and-ship-it/dist/main.js');

  const zipShare = await zipFunction('netlify/functions/share-pda-owner.ts', '/tmp/fn-test-share-pda');
  assert.ok(Array.isArray(zipShare.routes), 'routes debe ser un array');
  assert.equal(zipShare.routes.length, 0, 'share-pda-owner.ts NO debe exportar export const config con routes');

  const tomlContent = readFileSync('netlify.toml', 'utf8');
  assert.ok(tomlContent.includes('/api/share-pda-owner'), 'netlify.toml debe redirigir /api/share-pda-owner');
  assert.ok(tomlContent.includes('/.netlify/functions/share-pda-owner'), 'netlify.toml debe apuntar a /.netlify/functions/share-pda-owner');
});

// -----------------------------------------------------------------------------
// TEST 2: BLIND_ZERO_LEAK elimina estrictamente agency_name, email, telefono y PDF
// -----------------------------------------------------------------------------
test('2. BLIND_ZERO_LEAK: payload_json, GET y email NO contienen datos de consignatario ni PDF y attachments es undefined', async () => {
  const db = await setupTestDb();

  const fixRes = await db.query(
    `INSERT INTO broker_fixtures (load_port, discharge_port, reference, owner_email)
     VALUES ('Valencia', 'Genoa', 'FIX-VAL-001', 'armador@shipping.com')
     RETURNING id;`
  );
  const fixtureId = String(fixRes.rows[0].id);

  // Mock global fetch for Resend email dispatch
  const originalFetch = globalThis.fetch;
  let capturedResendPayload = null;

  globalThis.fetch = async (url, opts) => {
    if (String(url).includes('api.resend.com')) {
      capturedResendPayload = JSON.parse(opts.body);
      return {
        ok: true,
        status: 200,
        json: async () => ({ id: 're_mock_12345' }),
      };
    }
    return originalFetch(url, opts);
  };

  process.env.RESEND_API_KEY = 're_test_dummy_key_123';

  try {
    const postReq = new Request('http://localhost/api/share-pda-owner', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        fixture_id: fixtureId,
        pda_source_id: 'pda_src_1',
        port_role: 'POL',
        port_name: 'Valencia',
        owner_email: 'armador@shipping.com',
        owner_name: 'Naviera Mediterráneo',
        visibility_mode: 'BLIND_ZERO_LEAK',
        total_pda_usd: 14250,
        currency: 'USD',
        estimated_turnaround_days: 2.5,
        breakdown: {
          port_dues_usd: 4000,
          pilotage_usd: 2500,
          towage_usd: 4500,
          mooring_usd: 1250,
          agency_fee_usd: 2000,
        },
        notes: 'Gastos estándar de escala sin recargos nocturnos',
        // Datos confidenciales de la agencia (DEBEN SER FILTRADOS):
        agency_name: 'Agencia Portuaria Secreta S.L.',
        agency_email: 'contacto@agenciasecreta.com',
        contact_name: 'Juan Pérez Agente',
        contact_phone: '+34600112233',
        company_id: '999888',
        office_address: 'Muelle de Levante s/n',
        website: 'https://agenciasecreta.com',
        has_pdf: true,
        pdf_file_name: 'Proforma_Oficial_AgenciaSecreta.pdf',
        pdf_data_url: 'data:application/pdf;base64,JVBERi0xLjQKJcTl8uXr...',
      }),
    });

    const res = await sharePdaOwnerHandler(postReq, {});
    assert.equal(res.status, 200);

    const body = await res.json();
    assert.equal(body.ok, true);
    assert.equal(body.email_sent, true);
    assert.equal(body.share.visibility_mode, 'BLIND_ZERO_LEAK');

    // 1. Verificar payload_json retornado y en BD
    const returnedPayload = body.share.payload_json;
    assert.equal(returnedPayload.total_pda_usd, 14250);
    assert.equal(returnedPayload.port_role, 'POL');
    assert.equal(returnedPayload.port_name, 'Valencia');
    assert.equal(returnedPayload.breakdown.towage_usd, 4500);

    // Blindaje Zero-Leak: PROHIBIDO incluir estos campos
    assert.equal(returnedPayload.agency_name, undefined, 'agency_name no debe existir en payload_json');
    assert.equal(returnedPayload.agency_email, undefined, 'agency_email no debe existir en payload_json');
    assert.equal(returnedPayload.contact_name, undefined, 'contact_name no debe existir en payload_json');
    assert.equal(returnedPayload.contact_phone, undefined, 'contact_phone no debe existir en payload_json');
    assert.equal(returnedPayload.company_id, undefined, 'company_id no debe existir en payload_json');
    assert.equal(returnedPayload.pdf_data_url, undefined, 'pdf_data_url no debe existir en payload_json');
    assert.equal(returnedPayload.pdf_file_name, undefined, 'pdf_file_name no debe existir en payload_json');

    // 2. Verificar BD persistencia
    const dbRow = await db.query(`SELECT * FROM pda_owner_shares WHERE fixture_id = $1;`, [fixtureId]);
    assert.equal(dbRow.rows.length, 1);
    const dbPayload = typeof dbRow.rows[0].payload_json === 'string'
      ? JSON.parse(dbRow.rows[0].payload_json)
      : dbRow.rows[0].payload_json;

    assert.equal(dbPayload.agency_name, undefined);
    assert.equal(dbPayload.agency_email, undefined);
    assert.equal(dbPayload.pdf_data_url, undefined);

    // 3. Verificar GET /api/share-pda-owner
    const getReq = new Request(`http://localhost/api/share-pda-owner?fixture_id=${fixtureId}`);
    const getRes = await sharePdaOwnerHandler(getReq, {});
    assert.equal(getRes.status, 200);
    const getData = await getRes.json();
    assert.equal(getData.ok, true);
    assert.equal(getData.shares.length, 1);
    const getPayload = getData.shares[0].payload_json;
    assert.equal(getPayload.agency_name, undefined);
    assert.equal(getPayload.agency_email, undefined);
    assert.equal(getPayload.pdf_data_url, undefined);
    assert.equal(getPayload.total_pda_usd, 14250);

    // 4. Verificar correo Resend enviado y attachments undefined
    assert.ok(capturedResendPayload, 'Resend payload debe haber sido capturado');
    assert.equal(capturedResendPayload.attachments, undefined, 'En BLIND_ZERO_LEAK attachments debe ser estrictamente undefined');

    const emailHtml = capturedResendPayload.html;
    const emailSubject = capturedResendPayload.subject;

    assert.ok(!emailHtml.includes('Agencia Portuaria Secreta'), 'Email NO debe contener nombre de la agencia');
    assert.ok(!emailHtml.includes('contacto@agenciasecreta.com'), 'Email NO debe contener email de la agencia');
    assert.ok(!emailHtml.includes('Juan Pérez Agente'), 'Email NO debe contener contacto de la agencia');
    assert.ok(!emailHtml.includes('+34600112233'), 'Email NO debe contener teléfono de la agencia');
    assert.ok(!emailHtml.includes('data:application/pdf'), 'Email NO debe contener base64 del PDF');
    assert.ok(!emailSubject.includes('Agencia Portuaria Secreta'), 'Asunto NO debe contener nombre de agencia');
    assert.ok(emailHtml.includes('Modo Ciego Zero-Leak'), 'Email debe certificar Modo Ciego Zero-Leak');
    assert.ok(emailHtml.includes('$14,250.00 USD'), 'Email debe contener el total exacto');

    // 5. Verificar share_summary_text
    const summary = body.share_summary_text;
    assert.ok(!summary.includes('Agencia Portuaria Secreta'));
    assert.ok(!summary.includes('contacto@agenciasecreta.com'));
    assert.ok(summary.includes('$14,250.00 USD'));
    assert.ok(summary.includes('Ciego Zero-Leak'));

    // 6. Verificar timeline_events_json en broker_fixtures
    const fixCheck = await db.query(`SELECT timeline_events_json FROM broker_fixtures WHERE id = $1;`, [fixtureId]);
    const timeline = fixCheck.rows[0].timeline_events_json;
    const shareEvent = timeline.find((e) => e.type === 'PDA_SHARED_WITH_OWNER');
    assert.ok(shareEvent, 'timeline_events_json debe registrar PDA_SHARED_WITH_OWNER');
    assert.equal(shareEvent.visibility_mode, 'BLIND_ZERO_LEAK');
    assert.equal(shareEvent.total_pda_usd, 14250);
  } finally {
    globalThis.fetch = originalFetch;
    delete process.env.RESEND_API_KEY;
  }
});

// -----------------------------------------------------------------------------
// TEST 3: FULL_OFFICIAL incluye agencia, contacto y adjunta PDF en Resend
// -----------------------------------------------------------------------------
test('3. FULL_OFFICIAL: incluye nombre de agencia, contacto y adjunta PDF en Resend con base64 limpio', async () => {
  const db = await setupTestDb();

  const fixRes = await db.query(
    `INSERT INTO broker_fixtures (load_port, discharge_port, reference, owner_email)
     VALUES ('Algeciras', 'Rotterdam', 'FIX-ALG-002', 'armador@rotterdam.com')
     RETURNING id;`
  );
  const fixtureId = String(fixRes.rows[0].id);

  const originalFetch = globalThis.fetch;
  let capturedResendPayload = null;

  globalThis.fetch = async (url, opts) => {
    if (String(url).includes('api.resend.com')) {
      capturedResendPayload = JSON.parse(opts.body);
      return {
        ok: true,
        status: 200,
        json: async () => ({ id: 're_mock_official_678' }),
      };
    }
    return originalFetch(url, opts);
  };

  process.env.RESEND_API_KEY = 're_test_dummy_key_456';

  try {
    const rawPdfBase64 = 'JVBERi0xLjQKJcTl8uXrSamplePdfContent12345';
    const postReq = new Request('http://localhost/api/share-pda-owner', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        fixture_id: fixtureId,
        port_role: 'POD',
        port_name: 'Rotterdam',
        owner_email: 'armador@rotterdam.com',
        owner_name: 'Rotterdam Bulk Lines',
        visibility_mode: 'FULL_OFFICIAL',
        total_pda_usd: 28500,
        currency: 'USD',
        estimated_turnaround_days: 3,
        breakdown: {
          port_dues_usd: 12000,
          pilotage_usd: 4500,
          towage_usd: 8000,
          mooring_usd: 1500,
          agency_fee_usd: 2500,
        },
        agency_name: 'Rotterdam Port Agency B.V.',
        agency_email: 'ops@rotterdamagency.nl',
        contact_name: 'Klaas Jansen',
        contact_phone: '+3110293847',
        has_pdf: true,
        pdf_file_name: 'PDA_Rotterdam_Official.pdf',
        pdf_data_url: `data:application/pdf;base64,${rawPdfBase64}`,
      }),
    });

    const res = await sharePdaOwnerHandler(postReq, {});
    assert.equal(res.status, 200);

    const body = await res.json();
    assert.equal(body.ok, true);
    assert.equal(body.share.visibility_mode, 'FULL_OFFICIAL');

    const payload = body.share.payload_json;
    assert.equal(payload.agency_name, 'Rotterdam Port Agency B.V.');
    assert.equal(payload.agency_email, 'ops@rotterdamagency.nl');
    assert.equal(payload.contact_name, 'Klaas Jansen');
    assert.equal(payload.contact_phone, '+3110293847');
    assert.equal(payload.has_pdf, true);
    assert.equal(payload.pdf_file_name, 'PDA_Rotterdam_Official.pdf');

    // Email Resend y attachment
    assert.ok(capturedResendPayload, 'Resend payload capturado');
    assert.ok(Array.isArray(capturedResendPayload.attachments), 'attachments debe ser un array en FULL_OFFICIAL');
    assert.equal(capturedResendPayload.attachments.length, 1);
    assert.equal(capturedResendPayload.attachments[0].filename, 'PDA_Rotterdam_Official.pdf');
    assert.equal(capturedResendPayload.attachments[0].content, rawPdfBase64, 'content debe ser base64 limpio');

    const emailHtml = capturedResendPayload.html;
    assert.ok(emailHtml.includes('Rotterdam Port Agency B.V.'), 'Email oficial debe contener nombre de agencia');
    assert.ok(emailHtml.includes('ops@rotterdamagency.nl'), 'Email oficial debe contener email de agencia');
    assert.ok(emailHtml.includes('+3110293847'), 'Email oficial debe contener teléfono');
    assert.ok(emailHtml.includes('adjunta en formato PDF'), 'Email oficial debe mencionar el PDF adjunto');

    // GET
    const getReq = new Request(`http://localhost/api/share-pda-owner?fixture_id=${fixtureId}`);
    const getRes = await sharePdaOwnerHandler(getReq, {});
    const getData = await getRes.json();
    assert.equal(getData.shares[0].payload_json.agency_name, 'Rotterdam Port Agency B.V.');
  } finally {
    globalThis.fetch = originalFetch;
    delete process.env.RESEND_API_KEY;
  }
});

// -----------------------------------------------------------------------------
// TEST 4: GET /api/share-pda-owner prioriza fixture_id y NO mezcla con fixture B
// -----------------------------------------------------------------------------
test('4. GET /api/share-pda-owner?fixture_id=A&owner_email=... prioriza fixture_id y NO devuelve PDAs de fixture B del mismo armador', async () => {
  const db = await setupTestDb();

  const sameOwnerEmail = 'owner.same@fleetcorp.com';

  // Insertar fixture A y fixture B
  const fixA = await db.query(`INSERT INTO broker_fixtures (load_port, discharge_port, reference, owner_email) VALUES ('Huelva', 'Antwerp', 'FIX-A', $1) RETURNING id;`, [sameOwnerEmail]);
  const fixB = await db.query(`INSERT INTO broker_fixtures (load_port, discharge_port, reference, owner_email) VALUES ('Taranto', 'Gijon', 'FIX-B', $1) RETURNING id;`, [sameOwnerEmail]);
  const fixtureIdA = String(fixA.rows[0].id);
  const fixtureIdB = String(fixB.rows[0].id);

  // Insertar PDA para fixture A
  await db.query(`
    INSERT INTO pda_owner_shares (fixture_id, port_role, port_name, owner_email, visibility_mode, payload_json)
    VALUES ($1, 'POL', 'Huelva', $2, 'BLIND_ZERO_LEAK', $3);
  `, [fixtureIdA, sameOwnerEmail, JSON.stringify({ total_pda_usd: 11000, port_name: 'Huelva', port_role: 'POL' })]);

  // Insertar PDA para fixture B (mismo armador, distinto expediente)
  await db.query(`
    INSERT INTO pda_owner_shares (fixture_id, port_role, port_name, owner_email, visibility_mode, payload_json)
    VALUES ($1, 'POD', 'Gijon', $2, 'BLIND_ZERO_LEAK', $3);
  `, [fixtureIdB, sameOwnerEmail, JSON.stringify({ total_pda_usd: 25000, port_name: 'Gijon', port_role: 'POD' })]);

  // Consulta enviando ambos fixture_id=A y owner_email=sameOwnerEmail
  const getReq = new Request(`http://localhost/api/share-pda-owner?fixture_id=${fixtureIdA}&owner_email=${sameOwnerEmail}`);
  const getRes = await sharePdaOwnerHandler(getReq, {});
  assert.equal(getRes.status, 200);

  const data = await getRes.json();
  assert.equal(data.ok, true);

  // DEBE devolver únicamente la PDA de fixture A, NUNCA la de fixture B
  assert.equal(data.shares.length, 1, 'Debe devolver exactamente 1 PDA correspondiente a fixture A');
  assert.equal(data.shares[0].fixture_id, fixtureIdA);
  assert.equal(data.shares[0].port_name, 'Huelva');
  assert.ok(!data.shares.some((s) => s.fixture_id === fixtureIdB), 'NO debe incluir PDAs de fixture B');
});

// -----------------------------------------------------------------------------
// TEST 5: data-solid-action="true" y contraste en Modo Claro
// -----------------------------------------------------------------------------
test('5. BrokerDeskWorkspace y OwnerPortalWorkspace incluyen data-solid-action="true" para contraste en modo claro', () => {
  const brokerCode = readFileSync('src/components/BrokerDeskWorkspace.jsx', 'utf8');

  assert.ok(brokerCode.includes('handleOpenSharePdaModal'), 'BrokerDeskWorkspace debe definir handleOpenSharePdaModal');
  assert.ok(brokerCode.includes('handleSendPdaToOwner'), 'BrokerDeskWorkspace debe definir handleSendPdaToOwner');
  assert.ok(brokerCode.includes('getPdaShareBadge'), 'BrokerDeskWorkspace debe definir getPdaShareBadge');
  assert.ok(brokerCode.includes('BLIND_ZERO_LEAK'), 'BrokerDeskWorkspace debe incluir opción BLIND_ZERO_LEAK');
  assert.ok(brokerCode.includes('FULL_OFFICIAL'), 'BrokerDeskWorkspace debe incluir opción FULL_OFFICIAL');
  assert.ok(brokerCode.includes('Enviar al Armador'), 'BrokerDeskWorkspace debe mostrar botón Enviar al Armador');
  assert.ok(brokerCode.includes('Compartida con Armador · Ciego'), 'BrokerDeskWorkspace debe mostrar badge de compartido ciego');
  assert.ok(brokerCode.includes('Compartida · Oficial'), 'BrokerDeskWorkspace debe mostrar badge de compartido oficial');

  // data-solid-action en botón principal del modal
  assert.ok(
    brokerCode.includes('data-solid-action="true"') && brokerCode.includes('handleSendPdaToOwner'),
    'Botón handleSendPdaToOwner debe tener data-solid-action="true"'
  );

  const ownerCode = readFileSync('src/components/OwnerPortalWorkspace.jsx', 'utf8');

  assert.ok(ownerCode.includes('fetchSharedPdasForInquiry'), 'OwnerPortalWorkspace debe consultar /api/share-pda-owner');
  assert.ok(ownerCode.includes('handleApplySharedPdaToCalculator'), 'OwnerPortalWorkspace debe definir handleApplySharedPdaToCalculator');
  assert.ok(ownerCode.includes('pda-pol') && ownerCode.includes('pda-pod'), 'handleApplySharedPdaToCalculator debe inyectar a pda-pol o pda-pod');
  assert.ok(ownerCode.includes('Aplicar a mi Calculadora'), 'OwnerPortalWorkspace debe tener botón Aplicar a mi Calculadora');
  assert.ok(ownerCode.includes('calculator:state-updated'), 'OwnerPortalWorkspace debe disparar calculator:state-updated');

  // data-solid-action en botón Aplicar a mi Calculadora
  assert.ok(
    ownerCode.includes('data-solid-action="true"') && ownerCode.includes('handleApplySharedPdaToCalculator'),
    'Botón Aplicar a mi Calculadora debe tener data-solid-action="true"'
  );

  // Verificar migración limpia e idempotente
  const migCode = readFileSync('netlify/database/migrations/20261224120000_add_pda_owner_shares/migration.sql', 'utf8');
  assert.ok(migCode.includes('CREATE TABLE IF NOT EXISTS "pda_owner_shares"'), 'Migración add_pda_owner_shares debe usar IF NOT EXISTS');
  assert.ok(migCode.includes('CREATE INDEX IF NOT EXISTS "idx_pda_owner_shares_fixture_id"'), 'Migración add_pda_owner_shares debe usar IF NOT EXISTS en index fixture_id');
});
