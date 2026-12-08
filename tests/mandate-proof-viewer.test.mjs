import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import path from 'node:path';
import esbuild from 'esbuild';

const require = createRequire(import.meta.url);

function loadTs(relPath) {
  const fullPath = path.resolve(relPath);
  const code = readFileSync(fullPath, 'utf8');
  const compiled = esbuild.transformSync(code, { loader: 'ts', format: 'cjs' }).code;
  const mod = { exports: {} };
  const customRequire = (p) => {
    if (p.startsWith('.')) {
      const resolved = path.resolve(path.dirname(fullPath), p);
      if (path.extname(resolved) === '') {
        return loadTs(resolved + '.ts');
      }
      return loadTs(resolved.replace(/\.js$/, '.ts'));
    }
    return require(p);
  };
  const fn = new Function('module', 'exports', 'require', compiled);
  fn(mod, mod.exports, customRequire);
  return mod.exports;
}

const authHelper = loadTs('./netlify/functions/_shared/owner-auth-helper.ts');
const chartererHandler = loadTs('./netlify/functions/charterer-portal.ts').default;
const ownerInquiriesHandler = loadTs('./netlify/functions/owner-inquiries.ts').default;

const shipperWorkspaceSource = readFileSync(new URL('../src/components/ShipperPortalWorkspace.jsx', import.meta.url), 'utf8');
const ownerWorkspaceSource = readFileSync(new URL('../src/components/OwnerPortalWorkspace.jsx', import.meta.url), 'utf8');
const i18nSource = readFileSync(new URL('../src/i18n/commercialPortalI18n.mjs', import.meta.url), 'utf8');

// Sample valid and invalid fixtures
const SAMPLE_VALID_PDF_BASE64 = 'data:application/pdf;base64,JVBERi0xLjQKJcTl8uXrCjEgMCBvYmoKPDwgL1R5cGUgL0NhdGFsb2cgL1BhZ2VzIDIgMCBSID4+CmVuZG9iago=';
const SAMPLE_VALID_PNG_BASE64 = 'data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg==';
const SAMPLE_INVALID_SVG_BASE64 = 'data:image/svg+xml;base64,PHN2ZyB4bWxucz0iaHR0cDovL3d3dy53My5vcmcvMjAwMC9zdmciPjxzY3JpcHQ+YWxlcnQoMSk8L3NjcmlwdD48L3N2Zz4=';
const SAMPLE_INVALID_HTML_BASE64 = 'data:text/html;base64,PGh0bWw+PHNjcmlwdD5ldmlsKCk8L3NjcmlwdD48L2h0bWw+';

// ---------------------------------------------------------------------------
// 1. Validation & Persistence of Proof File on POST /api/v1/charterer/inquiries
// ---------------------------------------------------------------------------
test('1. Charterer can upload valid PDF/PNG proof (<= 3MB); rejects forbidden MIME and oversize payloads', async (t) => {
  if (process.env.ALLOW_LIVE_DB_TESTS !== 'true') {
    t.skip('Skipping live Neon DB test (ALLOW_LIVE_DB_TESTS !== "true")');
    return;
  }
  // A. Reject forbidden MIME type (SVG / HTML / Script) -> HTTP 400
  const invalidMimeRes = await chartererHandler(new Request('http://localhost/api/v1/charterer/inquiries', {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      'x-role': 'CHARTERER',
      'x-user-id': authHelper.DEMO_CHARTERER_USER_ID,
    },
    body: JSON.stringify({
      cargo_product: 'Trigo Panificable',
      cargo_qty_mt: 15000,
      pol_name: 'Odessa',
      pod_name: 'Tanger Med',
      load_rate_mt_day: 3500,
      discharge_rate_mt_day: 3000,
      is_active_cargo: true,
      shipper_role: 'BROKER_MANDATE',
      mandate_proof_data: SAMPLE_INVALID_SVG_BASE64,
      mandate_proof_name: 'exploit.svg',
    }),
  }), {});
  assert.equal(invalidMimeRes.status, 400);
  const invalidData = await invalidMimeRes.json();
  assert.equal(invalidData.success, false);
  assert.match(invalidData.error, /Tipo de archivo no permitido|Formato de archivo no permitido|application\/pdf|image\/jpeg|image\/png/i);

  // B. Reject payload exceeding 3 MB -> HTTP 413
  // Generate a fake base64 string > 3 MB (approx 3.2 MB)
  const hugePayload = 'data:application/pdf;base64,' + 'A'.repeat(4.3 * 1024 * 1024);
  const oversizeRes = await chartererHandler(new Request('http://localhost/api/v1/charterer/inquiries', {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      'x-role': 'CHARTERER',
      'x-user-id': authHelper.DEMO_CHARTERER_USER_ID,
    },
    body: JSON.stringify({
      cargo_product: 'Trigo Panificable',
      cargo_qty_mt: 15000,
      pol_name: 'Odessa',
      pod_name: 'Tanger Med',
      load_rate_mt_day: 3500,
      discharge_rate_mt_day: 3000,
      is_active_cargo: true,
      shipper_role: 'BROKER_MANDATE',
      mandate_proof_data: hugePayload,
      mandate_proof_name: 'documento_gigante.pdf',
    }),
  }), {});
  assert.equal(oversizeRes.status, 413);
  const oversizeData = await oversizeRes.json();
  assert.equal(oversizeData.success, false);
  assert.match(oversizeData.error, /3 MB/i);

  if (process.env.ALLOW_LIVE_DB_TESTS !== 'true') {
    console.log('[SAFETY_GUARD] Skipping live database insert in test 1 (ALLOW_LIVE_DB_TESTS !== "true")');
    return;
  }

  // C. Accept valid PDF proof (<= 3 MB) -> HTTP 201
  const validRes = await chartererHandler(new Request('http://localhost/api/v1/charterer/inquiries', {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      'x-role': 'CHARTERER',
      'x-user-id': authHelper.DEMO_CHARTERER_USER_ID,
    },
    body: JSON.stringify({
      cargo_product: 'Cebada Cervecera',
      cargo_qty_mt: 18000,
      pol_name: 'Rouen',
      pod_name: 'Sevilla',
      load_rate_mt_day: 4000,
      discharge_rate_mt_day: 3000,
      is_active_cargo: true,
      shipper_role: 'BROKER_MANDATE',
      mandate_proof_data: SAMPLE_VALID_PDF_BASE64,
      mandate_proof_name: 'Mandato_Exclusivo_Firmado.pdf',
    }),
  }), {});
  assert.equal(validRes.status, 201);
  const validData = await validRes.json();
  assert.equal(validData.success, true);
  assert.equal(validData.inquiry.hasMandateProof, true);
  assert.equal(validData.inquiry.mandateProofName, 'Mandato_Exclusivo_Firmado.pdf');
  assert.equal(validData.inquiry.mandateProofMime, 'application/pdf');
  assert.equal(validData.inquiry.verificationStatus, 'PROOF_ATTACHED');
});

// ---------------------------------------------------------------------------
// 2. Attach Proof to Existing Inquiry via PATCH /api/v1/charterer/inquiries/:id
// ---------------------------------------------------------------------------
test('2. Charterer can attach proof to existing inquiry via PATCH /api/v1/charterer/inquiries/:id', async (t) => {
  if (process.env.ALLOW_LIVE_DB_TESTS !== 'true') {
    t.skip('Skipping live Neon DB test (ALLOW_LIVE_DB_TESTS !== "true")');
    return;
  }
  // Step 1: Create inquiry without proof initially
  const postRes = await chartererHandler(new Request('http://localhost/api/v1/charterer/inquiries', {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      'x-role': 'CHARTERER',
      'x-user-id': authHelper.DEMO_CHARTERER_USER_ID,
    },
    body: JSON.stringify({
      cargo_product: 'Harina de Soja',
      cargo_qty_mt: 10000,
      pol_name: 'Santander',
      pod_name: 'Gijón',
      load_rate_mt_day: 2500,
      discharge_rate_mt_day: 2000,
      is_active_cargo: true,
      shipper_role: 'PRINCIPAL',
    }),
  }), {});
  assert.equal(postRes.status, 201);
  const postData = await postRes.json();
  const inquiryId = postData.inquiryId;
  assert.equal(postData.inquiry.hasMandateProof, false);

  // Step 2: Attach PNG proof via PATCH
  const patchRes = await chartererHandler(new Request(`http://localhost/api/v1/charterer/inquiries/${inquiryId}`, {
    method: 'PATCH',
    headers: {
      'Content-Type': 'application/json',
      'x-role': 'CHARTERER',
      'x-user-id': authHelper.DEMO_CHARTERER_USER_ID,
    },
    body: JSON.stringify({
      mandate_proof_data: SAMPLE_VALID_PNG_BASE64,
      mandate_proof_name: 'LOI_Seller_Official_Stamp.png',
      mandate_proof_mime: 'image/png',
    }),
  }), {});
  assert.equal(patchRes.status, 200);
  const patchData = await patchRes.json();
  assert.equal(patchData.success, true);
  assert.equal(patchData.inquiry.hasMandateProof, true);
  assert.equal(patchData.inquiry.mandateProofName, 'LOI_Seller_Official_Stamp.png');
  assert.equal(patchData.inquiry.mandateProofMime, 'image/png');
  assert.equal(patchData.inquiry.verificationStatus, 'PROOF_ATTACHED');
});

// ---------------------------------------------------------------------------
// 3. Light Lists: GET endpoints omit mandate_proof_data to protect bandwidth
// ---------------------------------------------------------------------------
test('3. GET charterer & owner inquiry lists return metadata only and NEVER return mandate_proof_data', async (t) => {
  if (process.env.ALLOW_LIVE_DB_TESTS !== 'true') {
    t.skip('Skipping live Neon DB test (ALLOW_LIVE_DB_TESTS !== "true")');
    return;
  }
  // Charterer list
  const charListRes = await chartererHandler(new Request('http://localhost/api/v1/charterer/inquiries', {
    headers: {
      'x-role': 'CHARTERER',
      'x-user-id': authHelper.DEMO_CHARTERER_USER_ID,
    },
  }), {});
  assert.equal(charListRes.status, 200);
  const charData = await charListRes.json();
  assert.ok(Array.isArray(charData.inquiries));

  for (const item of charData.inquiries) {
    assert.equal(item.mandate_proof_data, undefined, 'Charterer list item must not contain mandate_proof_data');
    assert.equal(item.dataUrl, undefined, 'Charterer list item must not contain dataUrl');
    assert.equal(typeof item.hasMandateProof, 'boolean');
  }

  // Owner list
  const ownerListRes = await ownerInquiriesHandler(new Request('http://localhost/api/v1/owner/inquiries', {
    headers: { 'x-role': 'OWNER' },
  }), {});
  assert.equal(ownerListRes.status, 200);
  const ownerData = await ownerListRes.json();
  assert.ok(Array.isArray(ownerData.inquiries));

  for (const item of ownerData.inquiries) {
    assert.equal(item.mandate_proof_data, undefined, 'Owner list item must not contain mandate_proof_data');
    assert.equal(item.mandateProofData, undefined, 'Owner list item must not contain mandateProofData');
    assert.equal(item.dataUrl, undefined, 'Owner list item must not contain dataUrl');
    assert.equal(typeof item.hasMandateProof, 'boolean');
  }

  // Verification that hasMandateProof is true ONLY when mandate_proof_data is present and non-empty
  if (process.env.ALLOW_LIVE_DB_TESTS !== 'true') {
    console.log('[SAFETY_GUARD] Skipping live database insert in test 3 (ALLOW_LIVE_DB_TESTS !== "true")');
    return;
  }
  const postWithData = await chartererHandler(new Request('http://localhost/api/v1/charterer/inquiries', {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      'x-role': 'CHARTERER',
      'x-user-id': authHelper.DEMO_CHARTERER_USER_ID,
    },
    body: JSON.stringify({
      cargo_product: 'Carga Con Archivo Real',
      cargo_qty_mt: 5000,
      pol_name: 'Valencia',
      pod_name: 'Genoa',
      load_rate_mt_day: 2000,
      discharge_rate_mt_day: 2000,
      is_active_cargo: true,
      shipper_role: 'PRINCIPAL',
      mandate_proof_data: SAMPLE_VALID_PDF_BASE64,
      mandate_proof_name: 'archivo_real.pdf',
    }),
  }), {});
  const { inquiryId: idWithData } = await postWithData.json();

  const postWithoutData = await chartererHandler(new Request('http://localhost/api/v1/charterer/inquiries', {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      'x-role': 'CHARTERER',
      'x-user-id': authHelper.DEMO_CHARTERER_USER_ID,
    },
    body: JSON.stringify({
      cargo_product: 'Carga Sin Archivo Solo Nombre',
      cargo_qty_mt: 5000,
      pol_name: 'Valencia',
      pod_name: 'Genoa',
      load_rate_mt_day: 2000,
      discharge_rate_mt_day: 2000,
      is_active_cargo: true,
      shipper_role: 'PRINCIPAL',
      mandate_proof_name: 'solo_nombre_sin_archivo.pdf',
    }),
  }), {});
  const { inquiryId: idWithoutData } = await postWithoutData.json();

  const checkOwnerRes = await ownerInquiriesHandler(new Request('http://localhost/api/v1/owner/inquiries', {
    headers: { 'x-role': 'OWNER' },
  }), {});
  const checkOwnerData = await checkOwnerRes.json();
  const inqWithData = checkOwnerData.inquiries.find((i) => i.id === idWithData);
  const inqWithoutData = checkOwnerData.inquiries.find((i) => i.id === idWithoutData);

  assert.ok(inqWithData);
  assert.equal(inqWithData.hasMandateProof, true, 'hasMandateProof must be true when mandate_proof_data is present');
  assert.ok(inqWithoutData);
  assert.equal(inqWithoutData.hasMandateProof, false, 'hasMandateProof must be false when mandate_proof_data is absent');
});

// ---------------------------------------------------------------------------
// 4. On-demand Endpoint: GET /api/v1/owner/inquiries/:id/proof with Anti-Cache
// ---------------------------------------------------------------------------
test('4. On-demand proof endpoint provides proof data to OWNER, enforces Anti-Cache, and blocks unauthorized roles', async (t) => {
  if (process.env.ALLOW_LIVE_DB_TESTS !== 'true') {
    t.skip('Skipping live Neon DB test (ALLOW_LIVE_DB_TESTS !== "true")');
    return;
  }
  // Step 1: Create an inquiry with PDF proof
  const postRes = await chartererHandler(new Request('http://localhost/api/v1/charterer/inquiries', {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      'x-role': 'CHARTERER',
      'x-user-id': authHelper.DEMO_CHARTERER_USER_ID,
    },
    body: JSON.stringify({
      cargo_product: 'Mineral de Hierro',
      cargo_qty_mt: 25000,
      pol_name: 'Bilbao',
      pod_name: 'Rotterdam',
      load_rate_mt_day: 5000,
      discharge_rate_mt_day: 4500,
      is_active_cargo: true,
      shipper_role: 'PRINCIPAL',
      mandate_proof_data: SAMPLE_VALID_PDF_BASE64,
      mandate_proof_name: 'Iron_Ore_Sales_Contract_Redacted.pdf',
    }),
  }), {});
  const { inquiryId } = await postRes.json();
  assert.ok(inquiryId);

  // Step 2: Request proof as OWNER -> Success with Anti-Cache headers
  const proofRes = await ownerInquiriesHandler(new Request(`http://localhost/api/v1/owner/inquiries/${inquiryId}/proof`, {
    headers: { 'x-role': 'OWNER' },
  }), {});
  assert.equal(proofRes.status, 200);
  assert.match(proofRes.headers.get('Cache-Control') || '', /no-store/);

  const proofData = await proofRes.json();
  assert.equal(proofData.success, true);
  assert.equal(proofData.inquiryId, inquiryId);
  assert.equal(proofData.fileName, 'Iron_Ore_Sales_Contract_Redacted.pdf');
  assert.equal(proofData.mimeType, 'application/pdf');
  assert.equal(proofData.dataUrl, SAMPLE_VALID_PDF_BASE64);
  assert.ok(proofData.fileSize > 0);

  // Step 3: Test alias action=proof query parameter
  const aliasRes = await ownerInquiriesHandler(new Request(`http://localhost/api/v1/owner/inquiries?action=proof&inquiryId=${inquiryId}`, {
    headers: { 'x-role': 'OWNER' },
  }), {});
  assert.equal(aliasRes.status, 200);
  const aliasData = await aliasRes.json();
  assert.equal(aliasData.success, true);
  assert.equal(aliasData.fileName, 'Iron_Ore_Sales_Contract_Redacted.pdf');

  // Step 4: Security test: CHARTERER role must be rejected with 403 Forbidden
  const forbiddenRes = await ownerInquiriesHandler(new Request(`http://localhost/api/v1/owner/inquiries/${inquiryId}/proof`, {
    headers: {
      'x-role': 'CHARTERER',
      'x-user-id': authHelper.DEMO_CHARTERER_USER_ID,
    },
  }), {});
  assert.equal(forbiddenRes.status, 403);

  // Step 5: Inquiry without proof document -> HTTP 404
  const noProofInqRes = await chartererHandler(new Request('http://localhost/api/v1/charterer/inquiries', {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      'x-role': 'CHARTERER',
      'x-user-id': authHelper.DEMO_CHARTERER_USER_ID,
    },
    body: JSON.stringify({
      cargo_product: 'Azúcar a Granel',
      cargo_qty_mt: 5000,
      pol_name: 'Santos',
      pod_name: 'Algeciras',
      load_rate_mt_day: 1500,
      discharge_rate_mt_day: 1500,
      is_active_cargo: true,
      shipper_role: 'PRINCIPAL',
    }),
  }), {});
  const { inquiryId: noProofId } = await noProofInqRes.json();
  const notFoundProofRes = await ownerInquiriesHandler(new Request(`http://localhost/api/v1/owner/inquiries/${noProofId}/proof`, {
    headers: { 'x-role': 'OWNER' },
  }), {});
  assert.equal(notFoundProofRes.status, 404);
});

// ---------------------------------------------------------------------------
// 5. Frontend & UI Contrast Compliance
// ---------------------------------------------------------------------------
test('5. Frontend workspaces enforce watermark viewer, zero download button, Light UI contrast and i18n', () => {
  // Shipper Workspace notices & redaction guidelines
  assert.match(shipperWorkspaceSource, /Sube mandato, contrato de venta o LOI \(PDF\/JPG\/PNG, máx\. 3 MB\)/);
  assert.match(shipperWorkspaceSource, /Puedes tachar precios FOB\/CIF, datos bancarios o teléfonos; deja visibles ruta, tonelaje, laycan y firma\/sello/);
  assert.match(shipperWorkspaceSource, /LOS ARMADORES VERIFICADOS SOLO PUEDEN INSPECCIONAR TU DOCUMENTO CENSURADO DENTRO DE UN VISOR PROTEGIDO CON MARCA DE AGUA Y SIN DESCARGA DIRECTA/);
  assert.match(shipperWorkspaceSource, /FileReader/);
  assert.match(shipperWorkspaceSource, /readAsDataURL/);
  assert.match(shipperWorkspaceSource, /3 \* 1024 \* 1024/);
  assert.match(shipperWorkspaceSource, /seacharter_inquiries_sync/);

  // Owner Workspace viewer & watermark
  assert.match(ownerWorkspaceSource, /Ver Mandato/);
  assert.match(ownerWorkspaceSource, /handleOpenMandateViewer/);
  assert.match(ownerWorkspaceSource, /handleCloseMandateViewer/);
  assert.match(ownerWorkspaceSource, /onContextMenu/);
  assert.match(ownerWorkspaceSource, /backgroundRepeat:\s*'repeat'/);
  assert.match(ownerWorkspaceSource, /SOLO VERIFICACIÓN|VERIFICATION ONLY/);
  assert.match(ownerWorkspaceSource, /rotate\(-25\)/);

  // Robust PDF rendering checks: canvas in memory to images, pdfjs-dist worker with ?url, destroy cleanup
  assert.match(ownerWorkspaceSource, /ProtectedPdfViewer/);
  assert.match(ownerWorkspaceSource, /pdfjs-dist/);
  assert.match(ownerWorkspaceSource, /pdf\.worker\.min\.mjs\?url/);
  assert.match(ownerWorkspaceSource, /toDataURL\('image\/png'\)/);
  assert.match(ownerWorkspaceSource, /items-start/);
  assert.match(ownerWorkspaceSource, /destroy/);
  assert.match(ownerWorkspaceSource, /revokeObjectURL/);

  // No download / print actions
  assert.doesNotMatch(ownerWorkspaceSource, /<a[^>]*\bdownload\b/i, 'No download attribute anchor tag allowed in viewer');
  assert.doesNotMatch(ownerWorkspaceSource, /window\.print/i, 'No print handler allowed in viewer');

  // Light UI Contrast check: All solid dark buttons must have !text-white & style={{ color: '#ffffff' }}
  assert.match(ownerWorkspaceSource, /bg-emerald-600[^"]*!text-white/);
  assert.match(ownerWorkspaceSource, /!bg-blue-600[^"]*!text-white/);

  // i18n checks
  assert.match(i18nSource, /"Ver Mandato":\s*"View Mandate"/);
  assert.match(i18nSource, /Visor de Mandato \/ Prueba Documental/);
  assert.match(i18nSource, /Documento confidencial con marca de agua dinámica/);
});
