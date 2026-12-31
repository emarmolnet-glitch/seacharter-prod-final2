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

const recapWorkflowModule = loadTs('./netlify/functions/recap-workflow.ts');
const recapWorkflowHandler = recapWorkflowModule.default;

async function setupTestDb() {
  const pglite = new PGlite();

  await pglite.exec(`
    CREATE TABLE organizations (
      id text PRIMARY KEY,
      name text NOT NULL,
      org_type text NOT NULL,
      subscription_status text DEFAULT 'ACTIVE',
      trial_ends_at timestamptz,
      vetting_status text DEFAULT 'VERIFIED',
      tax_id_vat text,
      fiscal_address text,
      contact_email text,
      country_code char(2),
      linked_company_id text
    );

    CREATE TABLE users (
      id text PRIMARY KEY,
      organization_id text REFERENCES organizations(id),
      email text NOT NULL,
      full_name text,
      role text NOT NULL,
      is_active boolean DEFAULT true
    );

    CREATE TABLE cargo_inquiries (
      id uuid PRIMARY KEY,
      owner_org_id text,
      charterer_org_id text,
      status text NOT NULL DEFAULT 'PENDING',
      channel_mode text DEFAULT 'DIRECT',
      target_channel text DEFAULT 'BOTH',
      source_type text,
      broker_fixture_id text,
      pol_name text,
      pod_name text,
      cargo_product text,
      cargo_qty_mt numeric,
      freight_terms text,
      laycan_start text,
      laycan_end text,
      load_rate_mt_day integer,
      discharge_rate_mt_day integer,
      load_laytime_terms text,
      discharge_laytime_terms text,
      client_name text,
      client_contact_name text,
      client_email text,
      client_phone text,
      charterer_contact_snapshot jsonb,
      charterer_vetting_status text DEFAULT 'VERIFIED',
      charterer_kyc_status text DEFAULT 'VERIFIED',
      vetting_snapshot_json jsonb,
      created_at timestamptz DEFAULT NOW()
    );

    CREATE TABLE fixture_recaps (
      id serial PRIMARY KEY,
      fixture_id text,
      inquiry_id uuid,
      channel_mode text DEFAULT 'BROKER',
      workflow_stage text NOT NULL,
      recap_type text DEFAULT 'CLOSED_LOOP_WORKFLOW',
      version integer DEFAULT 1,
      recap_text text,
      charterer_details_json jsonb,
      broker_draft_json jsonb,
      owner_proposal_json jsonb,
      final_recap_json jsonb,
      sent_to_owner_at timestamptz,
      owner_proposed_at timestamptz,
      sent_to_charterer_at timestamptz,
      charterer_accepted_at timestamptz,
      charterer_cp_remarks text,
      owner_cp_remarks text,
      charterer_cp_verified_at timestamptz,
      owner_cp_verified_at timestamptz,
      cp_draft_generated_at timestamptz,
      cp_sent_for_verification_at timestamptz,
      cp_final_issued_at timestamptz,
      cp_document_text text,
      charter_party_number text,
      charter_party_json jsonb,
      created_by_broker_user_id text,
      created_at timestamptz DEFAULT NOW(),
      updated_at timestamptz DEFAULT NOW()
    );

    CREATE TABLE broker_fixtures (
      id serial PRIMARY KEY,
      broker_user_id text,
      freight_rate_usd numeric,
      laydays_start_at timestamptz,
      cancelling_at timestamptz,
      demurrage_usd numeric,
      linked_vessel_name text,
      linked_vessel_imo text,
      dwt numeric,
      quantity_mt numeric
    );
  `);

  setTestPool(pglite);
  return pglite;
}

test('1. Caso (a): inquiry_id sin fila previa en fixture_recaps -> auto-inicializa workflow de forma idempotente y nomina OK', async () => {
  const db = await setupTestDb();

  const ownerOrgId = '77777777-1111-2222-3333-444444444444';
  const ownerUserId = '88888888-1111-2222-3333-444444444444';
  const inquiryId = '99999999-1111-2222-3333-444444444444';

  // Registrar organización y usuario del armador
  await db.query(`
    INSERT INTO organizations (id, name, org_type)
    VALUES ($1, 'Naviera del Cantábrico S.A.', 'OWNER');
  `, [ownerOrgId]);

  await db.query(`
    INSERT INTO users (id, organization_id, email, full_name, role)
    VALUES ($1, $2, 'armador@cantabrico.com', 'Capitán Armador', 'OWNER');
  `, [ownerUserId, ownerOrgId]);

  // Insertar consulta en estado elegible (CONTACT_UNLOCKED)
  await db.query(`
    INSERT INTO cargo_inquiries (
      id, owner_org_id, status, pol_name, pod_name, cargo_product, cargo_qty_mt,
      laycan_start, laycan_end, client_name, client_email
    ) VALUES (
      $1, $2, 'CONTACT_UNLOCKED', 'Gijón', 'Casablanca', 'Clinker en granel', 12000,
      '2027-01-10', '2027-01-20', 'Cementos del Magreb', 'ops@cementosmagreb.com'
    );
  `, [inquiryId, ownerOrgId]);

  // Verificar que NO existe workflow previo
  const beforeCheck = await db.query(`SELECT count(*) FROM fixture_recaps WHERE inquiry_id = $1;`, [inquiryId]);
  assert.equal(Number(beforeCheck.rows[0].count), 0, 'No debe haber filas previas en fixture_recaps');

  // Ejecutar petición de nominación del armador
  const req = new Request('http://localhost/api/v1/recap-workflow', {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      'x-role': 'OWNER',
      'x-user-id': ownerUserId,
      'x-organization-id': ownerOrgId,
    },
    body: JSON.stringify({
      action: 'owner_submit_final_recap',
      inquiry_id: inquiryId,
      owner_proposal: {
        vesselName: 'M/V CANTABRICO EXPRESS',
        vesselImo: '9876543',
        flag: 'España',
        dwt: 14500,
        demurrageRateUsd: 5000,
      },
    }),
  });

  const response = await recapWorkflowHandler(req, {});
  assert.equal(response.status, 200, 'Debe devolver HTTP 200 OK');

  const json = await response.json();
  assert.equal(json.success, true, 'success debe ser true');
  assert.ok(json.workflow, 'Debe devolver el objeto workflow actualizado');
  assert.equal(json.workflow.inquiry_id, inquiryId, 'El workflow debe estar enlazado al inquiry_id');
  assert.equal(json.workflow.workflow_stage, 'FINAL_RECAP_SENT_TO_CHARTERER', 'En canal DIRECT pasa a FINAL_RECAP_SENT_TO_CHARTERER');

  // Verificar que se insertó exactamente 1 registro en la base de datos
  const afterCheck = await db.query(`SELECT * FROM fixture_recaps WHERE inquiry_id = $1;`, [inquiryId]);
  assert.equal(afterCheck.rows.length, 1, 'Debe haberse creado exactamente 1 registro');
  const createdWf = afterCheck.rows[0];
  assert.equal(createdWf.charterer_details_json?.companyName, 'Cementos del Magreb', 'Hereda los datos del cargador');
  assert.equal(createdWf.charterer_details_json?.pol, 'Gijón', 'Hereda el puerto de carga');
  assert.equal(createdWf.owner_proposal_json?.vesselName, 'M/V CANTABRICO EXPRESS', 'Registra la propuesta del armador');
});

test('2. Caso (b): Reintento concurrente de nominación -> idempotente, sin duplicar registros en fixture_recaps', async () => {
  const db = await setupTestDb();

  const ownerOrgId = '77777777-2222-2222-3333-444444444444';
  const ownerUserId = '88888888-2222-2222-3333-444444444444';
  const inquiryId = '99999999-2222-2222-3333-444444444444';

  await db.query(`
    INSERT INTO organizations (id, name, org_type)
    VALUES ($1, 'Naviera Mediterráneo SL', 'OWNER');
  `, [ownerOrgId]);

  await db.query(`
    INSERT INTO users (id, organization_id, email, full_name, role)
    VALUES ($1, $2, 'armador2@mediterraneo.com', 'Director de Flota', 'OWNER');
  `, [ownerUserId, ownerOrgId]);

  await db.query(`
    INSERT INTO cargo_inquiries (
      id, owner_org_id, status, pol_name, pod_name, cargo_product, cargo_qty_mt, client_name
    ) VALUES (
      $1, $2, 'CONTACT_UNLOCKED', 'Valencia', 'Alejandría', 'Trigo en grano', 25000, 'Agro Export'
    );
  `, [inquiryId, ownerOrgId]);

  // Simular 5 peticiones simultáneas/concurrentes con Promise.all
  const createConcurrentReq = (idx) => new Request('http://localhost/api/v1/recap-workflow', {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      'x-role': 'OWNER',
      'x-user-id': ownerUserId,
      'x-organization-id': ownerOrgId,
    },
    body: JSON.stringify({
      action: 'owner_submit_final_recap',
      inquiry_id: inquiryId,
      owner_proposal: {
        vesselName: `M/V MED RUNNER ${idx}`,
        vesselImo: '9123456',
        demurrageRateUsd: 4500,
      },
    }),
  });

  const responses = await Promise.all([
    recapWorkflowHandler(createConcurrentReq(1), {}),
    recapWorkflowHandler(createConcurrentReq(2), {}),
    recapWorkflowHandler(createConcurrentReq(3), {}),
    recapWorkflowHandler(createConcurrentReq(4), {}),
    recapWorkflowHandler(createConcurrentReq(5), {}),
  ]);

  for (const res of responses) {
    assert.equal(res.status, 200, 'Todas las peticiones concurrentes deben resolver HTTP 200 OK');
    const json = await res.json();
    assert.equal(json.success, true);
  }

  // Verificar que NO existen duplicados en fixture_recaps para este inquiry_id
  const rows = await db.query(`SELECT * FROM fixture_recaps WHERE inquiry_id = $1;`, [inquiryId]);
  assert.equal(rows.rows.length, 1, 'No debe haber filas duplicadas en fixture_recaps a pesar de la concurrencia');
});

test('3. Caso (c): owner_org_id ajeno -> 403 Forbidden (Aislamiento Zero-Leak)', async () => {
  const db = await setupTestDb();

  const legitOwnerOrgId = '11111111-aaaa-bbbb-cccc-000000000001';
  const attackerOwnerOrgId = '22222222-aaaa-bbbb-cccc-000000000002';
  const attackerUserId = '33333333-aaaa-bbbb-cccc-000000000003';
  const inquiryId = '44444444-aaaa-bbbb-cccc-000000000004';

  // Registrar dos organizaciones distintas
  await db.query(`
    INSERT INTO organizations (id, name, org_type)
    VALUES
      ($1, 'Organización Legítima Armador A', 'OWNER'),
      ($2, 'Organización Competidora Armador B', 'OWNER');
  `, [legitOwnerOrgId, attackerOwnerOrgId]);

  // Usuario atacante pertenece a attackerOwnerOrgId
  await db.query(`
    INSERT INTO users (id, organization_id, email, full_name, role)
    VALUES ($1, $2, 'attacker@competitor.com', 'Armador B', 'OWNER');
  `, [attackerUserId, attackerOwnerOrgId]);

  // Consulta pertenece a legitOwnerOrgId
  await db.query(`
    INSERT INTO cargo_inquiries (
      id, owner_org_id, status, pol_name, pod_name, cargo_product, cargo_qty_mt
    ) VALUES (
      $1, $2, 'CONTACT_UNLOCKED', 'Huelva', 'Rotterdam', 'Mineral de Cobre', 8000
    );
  `, [inquiryId, legitOwnerOrgId]);

  // Intentar nominar con las credenciales de la otra organización
  const req = new Request('http://localhost/api/v1/recap-workflow', {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      'x-role': 'OWNER',
      'x-user-id': attackerUserId,
      'x-organization-id': attackerOwnerOrgId,
    },
    body: JSON.stringify({
      action: 'owner_submit_final_recap',
      inquiry_id: inquiryId,
      owner_proposal: {
        vesselName: 'M/V SPY VESSEL',
        vesselImo: '9000000',
      },
    }),
  });

  const response = await recapWorkflowHandler(req, {});
  assert.equal(response.status, 403, 'Debe devolver HTTP 403 Forbidden cuando el owner_org_id no coincide');

  const json = await response.json();
  assert.equal(json.success, false);
  assert.match(json.error, /Acceso denegado/i);

  // Verificar que NINGÚN registro fue creado en fixture_recaps
  const recapsCheck = await db.query(`SELECT count(*) FROM fixture_recaps WHERE inquiry_id = $1;`, [inquiryId]);
  assert.equal(Number(recapsCheck.rows[0].count), 0, 'No debe haberse creado ningún registro');
});

test('4. Consulta en estado inelegible (DECLINED o REJECTED) -> 400 Bad Request', async () => {
  const db = await setupTestDb();

  const ownerOrgId = '11111111-dddd-bbbb-cccc-000000000001';
  const ownerUserId = '22222222-dddd-bbbb-cccc-000000000002';
  const inquiryDeclinedId = '33333333-dddd-bbbb-cccc-000000000003';

  await db.query(`
    INSERT INTO organizations (id, name, org_type)
    VALUES ($1, 'Armador Norte SL', 'OWNER');
  `, [ownerOrgId]);

  await db.query(`
    INSERT INTO users (id, organization_id, email, full_name, role)
    VALUES ($1, $2, 'owner@norte.com', 'Armador Norte', 'OWNER');
  `, [ownerUserId, ownerOrgId]);

  await db.query(`
    INSERT INTO cargo_inquiries (
      id, owner_org_id, status, pol_name, pod_name, cargo_product, cargo_qty_mt
    ) VALUES (
      $1, $2, 'DECLINED', 'Bilbao', 'Antwerp', 'Bobinas de Acero', 5000
    );
  `, [inquiryDeclinedId, ownerOrgId]);

  const req = new Request('http://localhost/api/v1/recap-workflow', {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      'x-role': 'OWNER',
      'x-user-id': ownerUserId,
      'x-organization-id': ownerOrgId,
    },
    body: JSON.stringify({
      action: 'owner_submit_final_recap',
      inquiry_id: inquiryDeclinedId,
      owner_proposal: {
        vesselName: 'M/V STEEL TRADER',
        vesselImo: '9111111',
      },
    }),
  });

  const response = await recapWorkflowHandler(req, {});
  assert.equal(response.status, 400, 'Debe devolver HTTP 400 cuando la consulta está en estado DECLINED');

  const json = await response.json();
  assert.equal(json.success, false);
  assert.match(json.error, /no está en un estado elegible/i);
});

test('5. inquiry_id inexistente en cargo_inquiries -> 404 Not Found', async () => {
  const db = await setupTestDb();

  const ownerOrgId = '11111111-eeee-bbbb-cccc-000000000001';
  const ownerUserId = '22222222-eeee-bbbb-cccc-000000000002';
  const nonExistentInquiryId = '99999999-eeee-bbbb-cccc-999999999999';

  await db.query(`
    INSERT INTO organizations (id, name, org_type)
    VALUES ($1, 'Armador Este SL', 'OWNER');
  `, [ownerOrgId]);

  await db.query(`
    INSERT INTO users (id, organization_id, email, full_name, role)
    VALUES ($1, $2, 'owner@este.com', 'Armador Este', 'OWNER');
  `, [ownerUserId, ownerOrgId]);

  const req = new Request('http://localhost/api/v1/recap-workflow', {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      'x-role': 'OWNER',
      'x-user-id': ownerUserId,
      'x-organization-id': ownerOrgId,
    },
    body: JSON.stringify({
      action: 'owner_submit_final_recap',
      inquiry_id: nonExistentInquiryId,
      owner_proposal: {
        vesselName: 'M/V GHOST SHIP',
        vesselImo: '9222222',
      },
    }),
  });

  const response = await recapWorkflowHandler(req, {});
  assert.equal(response.status, 404, 'Debe devolver HTTP 404 cuando inquiry_id no existe en cargo_inquiries');

  const json = await response.json();
  assert.equal(json.success, false);
});

test('6. Carga directa con target_channel = "BOTH", channel_mode = NULL, broker_fixture_id = NULL auto-inicializa en channel_mode = "DIRECT" y workflow_stage = "FINAL_RECAP_SENT_TO_CHARTERER"', async () => {
  const db = await setupTestDb();

  const ownerOrgId = '55555555-ffff-2222-3333-000000000001';
  const ownerUserId = '66666666-ffff-2222-3333-000000000002';
  const directInquiryId = '77777777-ffff-2222-3333-000000000003';

  await db.query(`
    INSERT INTO organizations (id, name, org_type)
    VALUES ($1, 'Naviera del Estrecho S.A.', 'OWNER');
  `, [ownerOrgId]);

  await db.query(`
    INSERT INTO users (id, organization_id, email, full_name, role)
    VALUES ($1, $2, 'chartering@estrecho.com', 'Armador Estrecho', 'OWNER');
  `, [ownerUserId, ownerOrgId]);

  // Insertar carga directa con target_channel = 'BOTH', channel_mode = NULL, broker_fixture_id = NULL
  await db.query(`
    INSERT INTO cargo_inquiries (
      id, owner_org_id, status, target_channel, channel_mode, broker_fixture_id,
      pol_name, pod_name, cargo_product, cargo_qty_mt, client_name, client_email
    ) VALUES (
      $1, $2, 'CONTACT_UNLOCKED', 'BOTH', NULL, NULL,
      'Algeciras', 'Tánger Med', 'Chatarra Pesada HMS 1/2', 8500, 'Iberia Scrap Trading', 'trading@iberiascrap.com'
    );
  `, [directInquiryId, ownerOrgId]);

  const req = new Request('http://localhost/api/v1/recap-workflow', {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      'x-role': 'OWNER',
      'x-user-id': ownerUserId,
      'x-organization-id': ownerOrgId,
    },
    body: JSON.stringify({
      action: 'owner_submit_final_recap',
      inquiry_id: directInquiryId,
      owner_proposal: {
        vesselName: 'M/V TANGER CARRIER',
        vesselImo: '9345678',
        flag: 'Panamá',
        dwt: 9200,
        demurrageRateUsd: 4200,
        freightRateUsd: 18.50,
      },
    }),
  });

  const response = await recapWorkflowHandler(req, {});
  assert.equal(response.status, 200, 'Debe devolver HTTP 200 OK');

  const json = await response.json();
  assert.equal(json.success, true);
  assert.ok(json.workflow, 'Debe retornar el objeto workflow');

  // Comprobar que se resolvió como DIRECT y avanzó directamente a FINAL_RECAP_SENT_TO_CHARTERER
  assert.equal(json.workflow.channel_mode, 'DIRECT', 'channel_mode debe resolverse como DIRECT');
  assert.equal(json.workflow.workflow_stage, 'FINAL_RECAP_SENT_TO_CHARTERER', 'workflow_stage debe ser FINAL_RECAP_SENT_TO_CHARTERER');

  // Comprobar persistencia en la base de datos
  const wfRowRes = await db.query(`SELECT * FROM fixture_recaps WHERE inquiry_id = $1;`, [directInquiryId]);
  assert.equal(wfRowRes.rows.length, 1);
  const wfRow = wfRowRes.rows[0];
  assert.equal(wfRow.channel_mode, 'DIRECT');
  assert.equal(wfRow.workflow_stage, 'FINAL_RECAP_SENT_TO_CHARTERER');
  assert.ok(wfRow.final_recap_json, 'final_recap_json debe estar poblado con la propuesta del armador');
  assert.equal(wfRow.final_recap_json.vesselName, 'M/V TANGER CARRIER');
  assert.ok(wfRow.sent_to_charterer_at, 'sent_to_charterer_at debe tener fecha y hora asignada');
});

test('7. Ciclo completo DIRECT avanza hasta CP_FINAL_ISSUED operando únicamente OWNER y CHARTERER (sin rol BROKER) y mensajes referencian al Armador', async () => {
  const db = await setupTestDb();

  const ownerOrgId = 'aaaaaaaa-1111-2222-3333-000000000001';
  const ownerUserId = 'bbbbbbbb-1111-2222-3333-000000000002';
  const chartererOrgId = 'cccccccc-1111-2222-3333-000000000003';
  const chartererUserId = 'dddddddd-1111-2222-3333-000000000004';
  const directInquiryId = 'eeeeeeee-1111-2222-3333-000000000005';

  await db.query(`
    INSERT INTO organizations (id, name, org_type)
    VALUES
      ($1, 'Naviera Cantábrica Direct SL', 'OWNER'),
      ($2, 'Cargadores Vascos SA', 'CHARTERER');
  `, [ownerOrgId, chartererOrgId]);

  await db.query(`
    INSERT INTO users (id, organization_id, email, full_name, role)
    VALUES
      ($1, $2, 'armador.direct@cantabrica.com', 'Armador Directo', 'OWNER'),
      ($3, $4, 'cargador.direct@vascos.com', 'Cargador Directo', 'CHARTERER');
  `, [ownerUserId, ownerOrgId, chartererUserId, chartererOrgId]);

  await db.query(`
    INSERT INTO cargo_inquiries (
      id, owner_org_id, charterer_org_id, status, target_channel, channel_mode, broker_fixture_id,
      pol_name, pod_name, cargo_product, cargo_qty_mt, client_name, client_email
    ) VALUES (
      $1, $2, $3, 'CONTACT_UNLOCKED', 'BOTH', 'DIRECT', NULL,
      'Santander', 'Liverpool', 'Trigo Limpio', 10000, 'Cargadores Vascos SA', 'cargador.direct@vascos.com'
    );
  `, [directInquiryId, ownerOrgId, chartererOrgId]);

  // PASO 1: OWNER nomina buque y emite recap final
  const reqNominate = new Request('http://localhost/api/v1/recap-workflow', {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      'x-role': 'OWNER',
      'x-user-id': ownerUserId,
      'x-organization-id': ownerOrgId,
    },
    body: JSON.stringify({
      action: 'owner_submit_final_recap',
      inquiry_id: directInquiryId,
      owner_proposal: {
        vesselName: 'M/V CANTABRICO STAR',
        vesselImo: '9567890',
        flag: 'España',
        dwt: 12000,
        demurrageRateUsd: 4800,
        freightRateUsd: 22.00,
      },
    }),
  });

  const resNominate = await recapWorkflowHandler(reqNominate, {});
  assert.equal(resNominate.status, 200);
  const dataNominate = await resNominate.json();
  assert.equal(dataNominate.workflow.workflow_stage, 'FINAL_RECAP_SENT_TO_CHARTERER');
  assert.equal(dataNominate.workflow.channel_mode, 'DIRECT');
  const workflowId = dataNominate.workflow.id;

  // PASO 2: CHARTERER acepta el recap
  const reqAccept = new Request('http://localhost/api/v1/recap-workflow', {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      'x-role': 'CHARTERER',
      'x-user-id': chartererUserId,
      'x-organization-id': chartererOrgId,
    },
    body: JSON.stringify({
      action: 'charterer_accept_recap',
      workflow_id: workflowId,
      accepted: true,
      role: 'CHARTERER',
    }),
  });

  const resAccept = await recapWorkflowHandler(reqAccept, {});
  assert.equal(resAccept.status, 200);
  const dataAccept = await resAccept.json();
  assert.equal(dataAccept.workflow.workflow_stage, 'RECAP_ACCEPTED_BY_CHARTERER');

  // PASO 3: OWNER genera y envía borrador de C/P GENCON 94 directamente (sin rol BROKER)
  const reqGenCp = new Request('http://localhost/api/v1/recap-workflow', {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      'x-role': 'OWNER',
      'x-user-id': ownerUserId,
      'x-organization-id': ownerOrgId,
    },
    body: JSON.stringify({
      action: 'broker_generate_and_send_cp',
      workflow_id: workflowId,
      send_for_verification: true,
      role: 'OWNER',
    }),
  });

  const resGenCp = await recapWorkflowHandler(reqGenCp, {});
  assert.equal(resGenCp.status, 200, 'OWNER debe poder generar y enviar C/P en canal DIRECT');
  const dataGenCp = await resGenCp.json();
  assert.equal(dataGenCp.workflow.workflow_stage, 'CP_SENT_FOR_VERIFICATION');

  // PASO 4: CHARTERER verifica C/P con aprobado: true
  const reqVerifChr = new Request('http://localhost/api/v1/recap-workflow', {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      'x-role': 'CHARTERER',
      'x-user-id': chartererUserId,
      'x-organization-id': chartererOrgId,
    },
    body: JSON.stringify({
      action: 'party_verify_cp',
      workflow_id: workflowId,
      party: 'CHARTERER',
      approved: true,
      role: 'CHARTERER',
    }),
  });

  const resVerifChr = await recapWorkflowHandler(reqVerifChr, {});
  assert.equal(resVerifChr.status, 200);

  // PASO 5: OWNER verifica C/P con aprobado: true
  const reqVerifOwn = new Request('http://localhost/api/v1/recap-workflow', {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      'x-role': 'OWNER',
      'x-user-id': ownerUserId,
      'x-organization-id': ownerOrgId,
    },
    body: JSON.stringify({
      action: 'party_verify_cp',
      workflow_id: workflowId,
      party: 'OWNER',
      approved: true,
      role: 'OWNER',
    }),
  });

  const resVerifOwn = await recapWorkflowHandler(reqVerifOwn, {});
  assert.equal(resVerifOwn.status, 200);

  // PASO 6: OWNER emite la C/P final definitiva (sellado digital, cierre) sin rol BROKER
  const reqIssueFinal = new Request('http://localhost/api/v1/recap-workflow', {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      'x-role': 'OWNER',
      'x-user-id': ownerUserId,
      'x-organization-id': ownerOrgId,
    },
    body: JSON.stringify({
      action: 'broker_issue_final_cp',
      workflow_id: workflowId,
      role: 'OWNER',
    }),
  });

  const resIssueFinal = await recapWorkflowHandler(reqIssueFinal, {});
  assert.equal(resIssueFinal.status, 200, 'OWNER debe poder emitir la C/P final en canal DIRECT');
  const dataFinal = await resIssueFinal.json();
  assert.equal(dataFinal.workflow.workflow_stage, 'CP_FINAL_ISSUED', 'Debe alcanzar el estado CP_FINAL_ISSUED');
  assert.ok(dataFinal.workflow.cp_final_issued_at, 'cp_final_issued_at debe estar asignado');

  // Comprobar Zero-Leak: un OWNER de otra organización recibe 403
  const reqForeignOwner = new Request('http://localhost/api/v1/recap-workflow', {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      'x-role': 'OWNER',
      'x-organization-id': '99999999-foreign-org-000000000000',
    },
    body: JSON.stringify({
      action: 'broker_generate_and_send_cp',
      workflow_id: workflowId,
      role: 'OWNER',
    }),
  });

  const resForeign = await recapWorkflowHandler(reqForeignOwner, {});
  assert.equal(resForeign.status, 403, 'OWNER de otra organización debe recibir 403 en canal DIRECT');
});

test('8. En canal DIRECT, los mensajes de notificación y botones en ShipperPortalWorkspace referencian al Armador', () => {
  const shipperSrc = readFileSync(path.resolve('src/components/ShipperPortalWorkspace.jsx'), 'utf8');

  // Notificación tras aceptar recap
  assert.match(
    shipperSrc,
    /isDirect\s*\?\s*['"]El Armador['"]\s*:\s*['"]El bróker['"]/,
    'Debe alternar entre "El Armador" y "El bróker" según el canal en handleChartererAcceptRecap'
  );

  // Botón modal de observaciones
  assert.match(
    shipperSrc,
    /isDirect\s*\?\s*tPortal\(['"]Enviar Observaciones al Armador['"],\s*lang\)\s*:\s*tPortal\(['"]Enviar Observaciones al Bróker['"],\s*lang\)/,
    'Debe alternar "Enviar Observaciones al Armador" vs "Enviar Observaciones al Bróker" según el canal'
  );

  // Mensaje en fase RECAP_ACCEPTED_BY_CHARTERER
  assert.match(
    shipperSrc,
    /El Armador está redactando la Póliza oficial GENCON 1994/,
    'Debe informar que el Armador está redactando la Póliza en canal directo'
  );
});


