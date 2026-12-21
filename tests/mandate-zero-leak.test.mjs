import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import {
  buildSanitizedMandateProof,
  isDefinitiveRecapFinalized,
  computeStableCustodyHash,
} from '../src/utils/mandateProofZeroLeak.mjs';

const require = createRequire(import.meta.url);

test('Mandate Proof Zero-Leak: Gracefully handles legacy records without mandate (null/undefined/empty)', () => {
  const emptyNull = buildSanitizedMandateProof({
    cargoMandate: null,
    viewerRole: 'OWNER',
    workflowStage: 'PENDING',
  });

  assert.equal(emptyNull.hasMandate, false);
  assert.equal(emptyNull.isOriginalUnlocked, false);
  assert.equal(emptyNull.status, null);
  assert.equal(emptyNull.custodyHash, null);
  assert.equal(emptyNull.originalUrl, undefined);
  assert.equal(emptyNull.downloadUrl, undefined);

  const emptyObj = buildSanitizedMandateProof({
    cargoMandate: {},
    viewerRole: 'BROKER',
    workflowStage: 'PENDING',
  });

  assert.equal(emptyObj.hasMandate, false);
  assert.equal(emptyObj.isOriginalUnlocked, false);
  assert.equal(emptyObj.status, null);
});

test('Mandate Proof Zero-Leak: Propagation to Owner in prior states (PENDING, QUOTED, COUNTER, ON_SUBS) guarantees ZERO LEAKS', () => {
  const sampleMandate = {
    id: 'inq-987-xyz',
    mandate_proof_name: 'CONTRATO_CONFIDENCIAL_SHIPPER_CORP_S_A.pdf',
    mandate_proof_data: 'data:application/pdf;base64,JVBERi0xLjQKJcTl8uXr...',
    mandate_proof_mime: 'application/pdf',
    mandate_proof_size: 2048576,
    mandate_doc_sha256: 'a1b2c3d4e5f67890abcdef1234567890abcdef12',
    charterer_name: 'Confidential Grain Shipper SA',
    contact_email: 'ceo@confidentialshipper.com',
    created_at: '2026-12-21T10:00:00.000Z',
  };

  const priorStages = ['PENDING', 'QUOTED', 'QUOTED_TO_BROKER', 'COUNTER', 'ON_SUBS', 'CP_DRAFT_SENT'];

  for (const stage of priorStages) {
    const proof = buildSanitizedMandateProof({
      cargoMandate: sampleMandate,
      viewerRole: 'OWNER',
      workflowStage: stage,
      routeScope: { polName: 'Tubarao', podName: 'Qingdao', cargoQtyMt: 65000 },
    });

    // Zero-Leak verification assertions
    assert.equal(proof.hasMandate, true, `Should indicate hasMandate: true in stage ${stage}`);
    assert.equal(proof.isOriginalUnlocked, false, `Must be locked for Owner in stage ${stage}`);
    assert.equal(proof.documentType, 'Mandato de Carga / Prueba Documental');
    assert.equal(proof.fileNameRedacted, 'Mandato_Custodiado_ZeroLeak.pdf');
    assert.equal(proof.unlockPolicy, 'DEFINITIVE_RECAP_ONLY');
    assert.equal(proof.verifiedScope, 'Tubarao → Qingdao · 65,000 MT');
    assert.equal(proof.custodyHash, 'a1b2c3d4e5f6');

    // Strict leak checks: no original filenames, URLs, base64 or confidential shipper details
    assert.equal(proof.originalUrl, undefined);
    assert.equal(proof.downloadUrl, undefined);
    assert.equal(proof.fileData, undefined);
    assert.equal(proof.dataUrl, undefined);
    assert.equal(proof.base64, undefined);
    assert.equal(proof.originalFileName, undefined);
    assert.equal(proof.fileName, undefined);
    assert.equal(proof.charterer_name, undefined);
    assert.equal(proof.contact_email, undefined);

    const jsonString = JSON.stringify(proof);
    assert.ok(!jsonString.includes('CONTRATO_CONFIDENCIAL'));
    assert.ok(!jsonString.includes('JVBERi0xLjQK'));
    assert.ok(!jsonString.includes('Confidential Grain Shipper'));
    assert.ok(!jsonString.includes('ceo@confidentialshipper.com'));
  }
});

test('Mandate Proof Zero-Leak: Immediate unlock for Broker and Shipper regardless of stage', () => {
  const sampleMandate = {
    id: 'inq-456-abc',
    mandate_proof_name: 'mandato_oficial_cargador.pdf',
    mandate_proof_data: 'data:application/pdf;base64,JVBERi0xLj...',
    mandate_proof_mime: 'application/pdf',
    mandate_proof_size: 1048576,
    created_at: '2026-12-20T14:30:00.000Z',
  };

  const brokerProof = buildSanitizedMandateProof({
    cargoMandate: sampleMandate,
    viewerRole: 'BROKER',
    workflowStage: 'PENDING',
    routeScope: { polName: 'Santos', podName: 'Rotterdam', cargoQtyMt: 25000 },
  });

  assert.equal(brokerProof.hasMandate, true);
  assert.equal(brokerProof.isOriginalUnlocked, true);
  assert.equal(brokerProof.downloadUrl, '/api/v1/owner/inquiries/inq-456-abc/proof');
  assert.equal(brokerProof.originalFileName, 'mandato_oficial_cargador.pdf');
  assert.equal(brokerProof.mimeType, 'application/pdf');
  assert.equal(brokerProof.fileSize, 1048576);

  const shipperProof = buildSanitizedMandateProof({
    cargoMandate: sampleMandate,
    viewerRole: 'SHIPPER',
    workflowStage: 'PENDING',
    routeScope: { polName: 'Santos', podName: 'Rotterdam', cargoQtyMt: 25000 },
  });

  assert.equal(shipperProof.hasMandate, true);
  assert.equal(shipperProof.isOriginalUnlocked, true);
  assert.equal(shipperProof.downloadUrl, '/api/v1/owner/inquiries/inq-456-abc/proof');
});

test('Mandate Proof Zero-Leak: Owner unlocks original ONLY upon definitive recap (CP_FINAL_ISSUED / FIXED)', () => {
  const sampleMandate = {
    id: 'inq-789-fixed',
    mandate_proof_name: 'Mandato_Firma_Cargador_Fletamento.pdf',
    mandate_proof_data: 'data:application/pdf;base64,JVBERi0xLj...',
    mandate_proof_mime: 'application/pdf',
    mandate_proof_size: 512000,
    created_at: '2026-12-21T09:00:00.000Z',
  };

  const definitiveStages = ['CP_FINAL_ISSUED', 'FIXED', 'CP_ISSUED_FINAL'];

  for (const stage of definitiveStages) {
    const ownerProof = buildSanitizedMandateProof({
      cargoMandate: sampleMandate,
      viewerRole: 'OWNER',
      workflowStage: stage,
      routeScope: { polName: 'New Orleans', podName: 'Alexandria', cargoQtyMt: 45000 },
    });

    assert.equal(ownerProof.hasMandate, true);
    assert.equal(ownerProof.isOriginalUnlocked, true, `Owner must unlock in stage ${stage}`);
    assert.equal(ownerProof.downloadUrl, '/api/v1/owner/inquiries/inq-789-fixed/proof');
    assert.equal(ownerProof.originalFileName, 'Mandato_Firma_Cargador_Fletamento.pdf');
    assert.equal(ownerProof.verifiedScope, 'New Orleans → Alexandria · 45,000 MT');
  }
});

test('Mandate Proof Zero-Leak: Broker validation status propagation', () => {
  const unvalidatedMandate = {
    mandate_proof_name: 'mandate.pdf',
    mandate_status: 'UPLOADED',
  };

  const res1 = buildSanitizedMandateProof({
    cargoMandate: unvalidatedMandate,
    viewerRole: 'OWNER',
    workflowStage: 'PENDING',
  });
  assert.equal(res1.status, 'UPLOADED');

  const validatedMandate = {
    mandate_proof_name: 'mandate.pdf',
    mandate_status: 'VERIFIED_BY_BROKER',
  };

  const res2 = buildSanitizedMandateProof({
    cargoMandate: validatedMandate,
    viewerRole: 'OWNER',
    workflowStage: 'PENDING',
  });
  assert.equal(res2.status, 'VERIFIED_BY_BROKER');
});

test('Mandate Proof Zero-Leak: Backend role bypass closure in owner-inquiries.ts', () => {
  const fnSource = readFileSync(new URL('../netlify/functions/owner-inquiries.ts', import.meta.url), 'utf8');

  // 1. Must define isRealBroker, isRealSuperUser and canActAsBroker from session.role
  assert.match(
    fnSource,
    /const isRealSuperUser\s*=\s*session\.role === 'SUPER_ADMIN'/,
    'owner-inquiries.ts debe verificar isRealSuperUser desde session.role'
  );
  assert.match(
    fnSource,
    /const isRealBroker\s*=\s*session\.role === 'BROKER';/,
    'owner-inquiries.ts debe verificar isRealBroker exclusivamente desde session.role'
  );
  assert.match(
    fnSource,
    /const canActAsBroker\s*=\s*isRealBroker\s*\|\|\s*isRealSuperUser;/,
    'owner-inquiries.ts debe exigir isRealBroker || isRealSuperUser para canActAsBroker'
  );

  // 2. isBrokerViewer must NEVER be granted to an OWNER session spoofing viewer=broker or x-role
  assert.match(
    fnSource,
    /const isBrokerViewer\s*=\s*canActAsBroker\s*&&/,
    'isBrokerViewer debe requerir estrictamente canActAsBroker'
  );

  // 3. validate_mandate must enforce canActAsBroker
  assert.match(
    fnSource,
    /if\s*\(\s*action === 'validate_mandate'[\s\S]*?if\s*\(\s*!canActAsBroker\s*\)\s*\{[\s\S]*?status:\s*403/,
    'validate_mandate debe devolver HTTP 403 si !canActAsBroker'
  );

  // 4. proof endpoint must never allow an OWNER session to bypass recap checks via viewer=broker
  assert.match(
    fnSource,
    /if\s*\(\s*isOwnerSession\s*&&\s*!isRealSuperUser\s*\)\s*\{[\s\S]*?if\s*\(\s*!isDefinitiveRecapFinalized\(workflowStage\)\s*\)\s*\{[\s\S]*?status:\s*403/,
    '/proof debe devolver 403 al Armador antes del Recap definitivo sin permitir bypass de rol'
  );

  // 5. In GET listado, root-level and vettingSnapshot file names must be redacted for Owner before definitive recap
  assert.match(
    fnSource,
    /const returnedProofName\s*=\s*isOriginalUnlocked\s*\?\s*effectiveProofName\s*:\s*null;/,
    'GET listado debe fijar returnedProofName en null si isOriginalUnlocked es falso'
  );
  assert.match(
    fnSource,
    /mandateProofName:\s*returnedProofName,[\s\S]*?mandateProofData:\s*null,/,
    'GET listado debe retornar mandateProofName: returnedProofName y mandateProofData: null'
  );
});

test('Mandate Proof Zero-Leak: Inherited mandate propagation for cloned broker inquiries and existing fixtures', () => {
  const fnSource = readFileSync(new URL('../netlify/functions/owner-inquiries.ts', import.meta.url), 'utf8');

  // 1. Must define resolveInheritedMandate helper
  assert.match(
    fnSource,
    /async function resolveInheritedMandate\(pool:\s*any,\s*row:\s*any,\s*snapshot:\s*any\)/,
    'owner-inquiries.ts debe definir resolveInheritedMandate'
  );

  // 2. Cloned inquiry in link_broker_rfq must copy mandateProofData and link sourceInquiryId
  assert.match(
    fnSource,
    /sourceInquiryId:\s*existing\.id/,
    'link_broker_rfq debe registrar sourceInquiryId de la carga origen'
  );
  assert.match(
    fnSource,
    /parentInquiryId:\s*existing\.id/,
    'link_broker_rfq debe registrar parentInquiryId de la carga origen'
  );
  assert.match(
    fnSource,
    /const inherited\s*=\s*await resolveInheritedMandate\(pool,\s*existing,\s*existing\.vetting_snapshot_json\);/,
    'link_broker_rfq debe resolver herencia de mandato si la carga origen lo tiene enlazado'
  );

  // 3. validate_mandate synchronizes mandate_status = VERIFIED_BY_BROKER across source inquiry and linked inquiries
  assert.match(
    fnSource,
    /UPDATE cargo_inquiries[\s\S]*?SET mandate_status\s*=\s*'VERIFIED_BY_BROKER'[\s\S]*?WHERE\s*\(broker_fixture_id::text\s*=\s*\$1/,
    'validate_mandate debe sincronizar VERIFIED_BY_BROKER a todas las filas vinculadas por fixture'
  );

  // 4. Test logic of inheritance through pure helper
  const inheritedMandateFromSource = {
    id: 'armador-cloned-row-1',
    pol_name: 'Santos',
    pod_name: 'Rotterdam',
    cargo_qty_mt: 25000,
    // Armador row with empty local fields, but with resolved inherited fields
    mandate_proof_data: 'data:application/pdf;base64,JVBERi0xLjQK...',
    mandate_proof_name: 'mandato_cargador_original.pdf',
    mandate_doc_sha256: '9f8e7d6c5b4a3210fedcba',
    mandate_status: 'VERIFIED_BY_BROKER',
    source_inquiry_id: 'shipper-source-row-123',
  };

  const ownerInheritedLocked = buildSanitizedMandateProof({
    cargoMandate: inheritedMandateFromSource,
    viewerRole: 'OWNER',
    workflowStage: 'QUOTED_TO_BROKER',
    routeScope: inheritedMandateFromSource,
  });

  assert.equal(ownerInheritedLocked.hasMandate, true);
  assert.equal(ownerInheritedLocked.status, 'VERIFIED_BY_BROKER');
  assert.equal(ownerInheritedLocked.custodyHash, '9f8e7d6c5b4a');
  assert.equal(ownerInheritedLocked.verifiedScope, 'Santos → Rotterdam · 25,000 MT');
  assert.equal(ownerInheritedLocked.isOriginalUnlocked, false);
  assert.equal(ownerInheritedLocked.originalFileName, undefined);
  assert.equal(ownerInheritedLocked.downloadUrl, undefined);

  const ownerInheritedUnlocked = buildSanitizedMandateProof({
    cargoMandate: inheritedMandateFromSource,
    viewerRole: 'OWNER',
    workflowStage: 'CP_FINAL_ISSUED',
    routeScope: inheritedMandateFromSource,
  });

  assert.equal(ownerInheritedUnlocked.hasMandate, true);
  assert.equal(ownerInheritedUnlocked.isOriginalUnlocked, true);
  assert.equal(ownerInheritedUnlocked.originalFileName, 'mandato_cargador_original.pdf');
  assert.equal(ownerInheritedUnlocked.downloadUrl, '/api/v1/owner/inquiries/armador-cloned-row-1/proof');
});

test('Mandate Proof Zero-Leak: owner-inquiries.ts compiles cleanly with zero duplicate keys or undefined variables', () => {
  const esbuild = require('esbuild');
  const res = esbuild.buildSync({
    entryPoints: ['netlify/functions/owner-inquiries.ts'],
    bundle: false,
    format: 'cjs',
    write: false,
  });

  assert.equal(res.errors.length, 0, 'No debe haber errores de compilación en owner-inquiries.ts');
  assert.equal(res.warnings.length, 0, 'No debe haber warnings ni claves duplicadas en owner-inquiries.ts');

  const fnSource = readFileSync(new URL('../netlify/functions/owner-inquiries.ts', import.meta.url), 'utf8');

  // Verify mandateProofName is defined as returnedProofName
  assert.match(
    fnSource,
    /const mandateProofName = returnedProofName;/,
    'owner-inquiries.ts debe declarar const mandateProofName = returnedProofName;'
  );
  assert.match(
    fnSource,
    /const mandateProofMime = returnedProofMime;/,
    'owner-inquiries.ts debe declarar const mandateProofMime = returnedProofMime;'
  );
  assert.match(
    fnSource,
    /const mandateProofSize = returnedProofSize;/,
    'owner-inquiries.ts debe declarar const mandateProofSize = returnedProofSize;'
  );
});

test('Mandate Proof Zero-Leak: resolveInheritedMandate consulta broker_fixtures para resolver charterer_cargo_id y owner_inquiry_id sin referenciar columnas inexistentes', () => {
  const fnSource = readFileSync(new URL('../netlify/functions/owner-inquiries.ts', import.meta.url), 'utf8');

  // Must query broker_fixtures for charterer_cargo_id
  assert.match(
    fnSource,
    /SELECT charterer_cargo_id[\s\S]*?FROM broker_fixtures[\s\S]*?WHERE id::text = \$1/,
    'resolveInheritedMandate debe consultar broker_fixtures WHERE id::text = $1 para resolver charterer_cargo_id'
  );

  // Must query broker_fixtures for owner_inquiry_id
  assert.match(
    fnSource,
    /SELECT id,\s*charterer_cargo_id,\s*owner_inquiry_id[\s\S]*?FROM broker_fixtures[\s\S]*?WHERE[\s\S]*?owner_inquiry_id::text = \$1/,
    'resolveInheritedMandate debe consultar broker_fixtures resolviendo por owner_inquiry_id'
  );

  // Must NOT reference cargo_inquiry_id in SQL queries on broker_fixtures
  assert.ok(
    !fnSource.includes('cargo_inquiry_id::text'),
    'owner-inquiries.ts NO debe referenciar la columna inexistente cargo_inquiry_id en broker_fixtures'
  );

  // Must query cargo_inquiries with the resolved charterer_cargo_id
  assert.match(
    fnSource,
    /SELECT mandate_proof_data, mandate_proof_name, mandate_proof_mime, mandate_proof_size, mandate_doc_sha256, mandate_status, mandate_type[\s\S]*?FROM cargo_inquiries[\s\S]*?WHERE id::text = \$1/,
    'resolveInheritedMandate debe consultar cargo_inquiries con el charterer_cargo_id para heredar datos del mandato'
  );
});

test('ShipperPortalWorkspace: Formatea flete de Oferta Ciega con unidad USD/MT', () => {
  const shipperSource = readFileSync(new URL('../src/components/ShipperPortalWorkspace.jsx', import.meta.url), 'utf8');

  assert.match(
    shipperSource,
    /USD\/MT/,
    'ShipperPortalWorkspace debe formatear el flete con unidad USD/MT'
  );
});

test('Mandate Proof Zero-Leak: /proof y GET listado resuelven broker_fixtures y fixture_recaps con los tres enlaces antes del 403', () => {
  const fnSource = readFileSync(new URL('../netlify/functions/owner-inquiries.ts', import.meta.url), 'utf8');

  // Must query broker_fixtures by id OR owner_inquiry_id OR charterer_cargo_id
  assert.match(
    fnSource,
    /SELECT id,\s*charterer_cargo_id,\s*owner_inquiry_id[\s\S]*?FROM broker_fixtures[\s\S]*?WHERE id::text = \$1[\s\S]*?OR owner_inquiry_id::text = \$1[\s\S]*?OR charterer_cargo_id::text = \$1/,
    'owner-inquiries.ts debe resolver broker_fixtures por id, owner_inquiry_id o charterer_cargo_id'
  );

  // Must query fixture_recaps with 3 links: inquiry_id = $1::uuid, inquiry_id = $2::uuid, fixture_id::text = $3
  assert.match(
    fnSource,
    /WHERE inquiry_id = \$1::uuid[\s\S]*?OR\s*\(\$2::uuid IS NOT NULL AND inquiry_id = \$2::uuid\)[\s\S]*?OR\s*\(\$3::text <> '' AND fixture_id IS NOT NULL AND fixture_id::text = \$3\)/,
    'fixture_recaps debe consultarse con los tres enlaces posibles (inquiry actual, charterer_cargo_id y fixture_id)'
  );
});

test('Mandate Proof Zero-Leak: owner-inquiries.ts NO consulta status en fixture_recaps ni escribe status = QUOTED_TO_BROKER en cargo_inquiries', () => {
  const fnSource = readFileSync(new URL('../netlify/functions/owner-inquiries.ts', import.meta.url), 'utf8');

  // Must not query non-existent column status from fixture_recaps
  assert.ok(
    !fnSource.includes('SELECT workflow_stage, status FROM fixture_recaps'),
    'owner-inquiries.ts NO debe hacer SELECT workflow_stage, status FROM fixture_recaps'
  );

  // Must query workflow_stage, cp_final_issued_at from fixture_recaps
  assert.match(
    fnSource,
    /SELECT workflow_stage, cp_final_issued_at[\s\S]*?FROM fixture_recaps/,
    'owner-inquiries.ts debe seleccionar workflow_stage y cp_final_issued_at de fixture_recaps'
  );

  // Must not write status = QUOTED_TO_BROKER to cargo_inquiries
  assert.ok(
    !/UPDATE cargo_inquiries\s+SET\s+status\s*=\s*'QUOTED_TO_BROKER'/i.test(fnSource),
    "owner-inquiries.ts NO debe hacer SET status = 'QUOTED_TO_BROKER' sobre cargo_inquiries para no violar cargo_inquiries_status_check"
  );
});
