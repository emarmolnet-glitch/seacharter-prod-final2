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
        const withTs = resolved + '.ts';
        return loadTs(withTs);
      }
      const withTs = resolved.replace(/\.js$/, '.ts');
      return loadTs(withTs);
    }
    return require(p);
  };
  const fn = new Function('module', 'exports', 'require', compiled);
  fn(mod, mod.exports, customRequire);
  return mod.exports;
}

const authHelper = loadTs('./netlify/functions/_shared/owner-auth-helper.ts');
const fleetHandler = loadTs('./netlify/functions/owner-fleet.ts').default;
const positionsHandler = loadTs('./netlify/functions/owner-positions.ts').default;
const inquiriesHandler = loadTs('./netlify/functions/owner-inquiries.ts').default;
const authHandler = loadTs('./netlify/functions/owner-auth.ts').default;
const recapsHandler = loadTs('./netlify/functions/owner-recaps.ts').default;

const workspaceSource = readFileSync(new URL('../src/components/OwnerPortalWorkspace.jsx', import.meta.url), 'utf8');
const trustBadgeSource = readFileSync(new URL('../src/components/OwnerChartererTrustBadge.jsx', import.meta.url), 'utf8');
const entrySource = readFileSync(new URL('../src/owner-portal-entry.jsx', import.meta.url), 'utf8');
const indexHtmlSource = readFileSync(new URL('../index.html', import.meta.url), 'utf8');

// ---------------------------------------------------------------------------
// 1. Subscription & Session Middleware Tests
// ---------------------------------------------------------------------------
test('1. checkSubscription enforces ACTIVE or valid TRIAL and returns 402 for expired or past due status', () => {
  const activeSub = authHelper.checkSubscription({ role: 'OWNER', subscriptionStatus: 'ACTIVE' });
  assert.equal(activeSub.valid, true);
  assert.equal(activeSub.status, 200);

  const pastDueSub = authHelper.checkSubscription({ role: 'OWNER', subscriptionStatus: 'PAST_DUE' });
  assert.equal(pastDueSub.valid, false);
  assert.equal(pastDueSub.status, 402);
  assert.match(pastDueSub.message, /402/);

  const canceledSub = authHelper.checkSubscription({ role: 'OWNER', subscriptionStatus: 'CANCELED' });
  assert.equal(canceledSub.valid, false);
  assert.equal(canceledSub.status, 402);

  const expiredTrial = authHelper.checkSubscription({
    role: 'OWNER',
    subscriptionStatus: 'TRIAL',
    trialEndsAt: '2021-01-01T00:00:00Z',
  });
  assert.equal(expiredTrial.valid, false);
  assert.equal(expiredTrial.status, 402);

  const futureTrial = authHelper.checkSubscription({
    role: 'OWNER',
    subscriptionStatus: 'TRIAL',
    trialEndsAt: '2030-01-01T00:00:00Z',
  });
  assert.equal(futureTrial.valid, true);
  assert.equal(futureTrial.status, 200);
});

test('2. checkSubscription exempts SUPER_ADMIN from subscription requirements', () => {
  const adminCanceled = authHelper.checkSubscription({ role: 'SUPER_ADMIN', subscriptionStatus: 'CANCELED' });
  assert.equal(adminCanceled.valid, true);
  assert.equal(adminCanceled.status, 200);

  const adminPastDue = authHelper.checkSubscription({ role: 'SUPER_ADMIN', subscriptionStatus: 'PAST_DUE' });
  assert.equal(adminPastDue.valid, true);
  assert.equal(adminPastDue.status, 200);
});

// ---------------------------------------------------------------------------
// 2. Multi-Tenant Isolation Tests
// ---------------------------------------------------------------------------
test('3. checkTenantAccess strictly blocks cross-organization access for OWNER while permitting SUPER_ADMIN', () => {
  const ownerCross = authHelper.checkTenantAccess({ role: 'OWNER', organizationId: 'org-aaa' }, 'org-bbb');
  assert.equal(ownerCross, false);

  const ownerSelf = authHelper.checkTenantAccess({ role: 'OWNER', organizationId: 'org-aaa' }, 'org-aaa');
  assert.equal(ownerSelf, true);

  const adminCross = authHelper.checkTenantAccess({ role: 'SUPER_ADMIN', organizationId: 'org-aaa' }, 'org-bbb');
  assert.equal(adminCross, true);
});

test('4. resolveEffectiveOrgId never accepts arbitrary organization_id in query for OWNER role', () => {
  const ownerReq = new Request('http://localhost/api/v1/owner/fleet?organization_id=foreign-org-id');
  const resolved = authHelper.resolveEffectiveOrgId(ownerReq, {
    role: 'OWNER',
    organizationId: 'owner-org-123',
  });
  assert.equal(resolved, 'owner-org-123');

  const adminReq = new Request('http://localhost/api/v1/owner/fleet?organization_id=821aee12-9e1b-4f12-a123-55f04ce8e999');
  const adminResolved = authHelper.resolveEffectiveOrgId(adminReq, {
    role: 'SUPER_ADMIN',
    organizationId: '710ffd09-8d0f-4a04-9c61-68f04ce8e868',
  });
  assert.equal(adminResolved, '821aee12-9e1b-4f12-a123-55f04ce8e999');
});

// ---------------------------------------------------------------------------
// 3. API Endpoints E2E Integration Tests
// ---------------------------------------------------------------------------
test('5. GET /api/v1/owner/fleet returns vessels and voyages filtered by armador organization', async (t) => {
  if (process.env.ALLOW_LIVE_DB_TESTS !== 'true') {
    t.skip('Skipping live Neon DB test (ALLOW_LIVE_DB_TESTS !== "true")');
    return;
  }
  const req = new Request('http://localhost/api/v1/owner/fleet', {
    headers: { 'x-role': 'OWNER' },
  });
  const res = await fleetHandler(req, {});
  assert.equal(res.status, 200);

  const data = await res.json();
  assert.equal(data.success, true);
  assert.ok(Array.isArray(data.fleet));
  assert.ok(data.fleet.length > 0);
  assert.ok(Array.isArray(data.voyages));

  const vessel = data.fleet[0];
  assert.ok(vessel.imoNumber);
  assert.ok(vessel.openPort);
  assert.ok(vessel.statusCategory === 'OPEN' || vessel.statusCategory === 'EN_OPERATIVA');
  assert.ok(vessel.vesselName);
});

test('6. POST /api/v1/owner/positions validates fields and adds new vessel position by IMO', async (t) => {
  if (process.env.ALLOW_LIVE_DB_TESTS !== 'true') {
    t.skip('Skipping live Neon DB test (ALLOW_LIVE_DB_TESTS !== "true")');
    return;
  }
  const invalidReq = new Request('http://localhost/api/v1/owner/positions', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', 'x-role': 'OWNER' },
    body: JSON.stringify({ imo_number: 'abc', open_port: '' }),
  });
  const invalidRes = await positionsHandler(invalidReq, {});
  assert.equal(invalidRes.status, 400);

  if (process.env.ALLOW_LIVE_DB_TESTS !== 'true') {
    console.log('[SAFETY_GUARD] Skipping live database insert in test 6 (ALLOW_LIVE_DB_TESTS !== "true")');
    return;
  }

  const validReq = new Request('http://localhost/api/v1/owner/positions', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', 'x-role': 'OWNER' },
    body: JSON.stringify({
      imo_number: '9285196',
      open_port: 'Tarragona',
      open_date: '2026-12-15',
      commercial_status: 'OPEN',
      notes: 'Test vessel position added by automated test',
    }),
  });
  const validRes = await positionsHandler(validReq, {});
  assert.equal(validRes.status, 201);
  const data = await validRes.json();
  assert.equal(data.success, true);
  assert.equal(data.position.imo_number, '9285196');
  assert.equal(data.position.open_port, 'Tarragona');
});

test('7. PATCH /api/v1/owner/positions/:id updates position and enforces 403 on cross-tenant attempts', async (t) => {
  if (process.env.ALLOW_LIVE_DB_TESTS !== 'true') {
    t.skip('Skipping live Neon DB test (ALLOW_LIVE_DB_TESTS !== "true")');
    return;
  }
  const fleetReq = new Request('http://localhost/api/v1/owner/fleet', {
    headers: { 'x-role': 'OWNER' },
  });
  const fleetData = await (await fleetHandler(fleetReq, {})).json();
  const targetPos = fleetData.fleet[0];
  assert.ok(targetPos);

  // Normal owner updates their position
  const patchReq = new Request(`http://localhost/api/v1/owner/positions/${targetPos.positionId}`, {
    method: 'PATCH',
    headers: { 'Content-Type': 'application/json', 'x-role': 'OWNER' },
    body: JSON.stringify({
      notes: 'Notas actualizadas por test de integración',
      commercial_status: 'ON_SUBS',
    }),
  });
  const patchRes = await positionsHandler(patchReq, {});
  assert.equal(patchRes.status, 200);
  const patchData = await patchRes.json();
  assert.equal(patchData.position.commercial_status, 'ON_SUBS');

  // Cross-tenant update blocked with 403
  const crossReq = new Request(`http://localhost/api/v1/owner/positions/${targetPos.positionId}`, {
    method: 'PATCH',
    headers: {
      'Content-Type': 'application/json',
      'x-user-id': '33333333-3333-3333-3333-333333333333', // Charterer org
      'x-role': 'CHARTERER',
    },
    body: JSON.stringify({ notes: 'Intrusive update' }),
  });
  const crossRes = await positionsHandler(crossReq, {});
  assert.equal(crossRes.status, 403);
});

test('8. GET /api/v1/owner/inquiries returns inquiries with vetting_snapshot_json', async (t) => {
  if (process.env.ALLOW_LIVE_DB_TESTS !== 'true') {
    t.skip('Skipping live Neon DB test (ALLOW_LIVE_DB_TESTS !== "true")');
    return;
  }
  const inqReq = new Request('http://localhost/api/v1/owner/inquiries', {
    headers: { 'x-role': 'OWNER' },
  });
  const inqRes = await inquiriesHandler(inqReq, {});
  assert.equal(inqRes.status, 200);

  const data = await inqRes.json();
  assert.equal(data.success, true);
  assert.ok(Array.isArray(data.inquiries));
  assert.ok(data.inquiries.length > 0);

  const inquiry = data.inquiries[0];
  assert.ok(inquiry.id);
  assert.ok(inquiry.cargoProduct);
  assert.ok(inquiry.cargoQtyMt > 0);
  assert.ok(inquiry.vettingSnapshot);
});

test('9. POST /api/v1/owner/inquiries/:id/decision accepts QUOTED or REJECTED and enforces 403 on cross-tenant access', async (t) => {
  if (process.env.ALLOW_LIVE_DB_TESTS !== 'true') {
    t.skip('Skipping live Neon DB test (ALLOW_LIVE_DB_TESTS !== "true")');
    return;
  }
  const inqReq = new Request('http://localhost/api/v1/owner/inquiries', {
    headers: { 'x-role': 'OWNER' },
  });
  const inqData = await (await inquiriesHandler(inqReq, {})).json();
  const inquiry = inqData.inquiries[0];
  assert.ok(inquiry);

  // Quote inquiry
  const quoteReq = new Request(`http://localhost/api/v1/owner/inquiries/${inquiry.id}/decision`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', 'x-role': 'OWNER' },
    body: JSON.stringify({ decision: 'QUOTED', quote_freight_usd: 40.0 }),
  });
  const quoteRes = await inquiriesHandler(quoteReq, {});
  assert.equal(quoteRes.status, 200);
  const quoteData = await quoteRes.json();
  assert.equal(quoteData.inquiry.status, 'QUOTED');

  // Cross-tenant attempt blocked with 403
  const crossInqReq = new Request(`http://localhost/api/v1/owner/inquiries/${inquiry.id}/decision`, {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      'x-user-id': '33333333-3333-3333-3333-333333333333',
      'x-role': 'CHARTERER',
    },
    body: JSON.stringify({ decision: 'REJECTED' }),
  });
  const crossInqRes = await inquiriesHandler(crossInqReq, {});
  assert.equal(crossInqRes.status, 403);
});

// ---------------------------------------------------------------------------
// 4. UI Components & Layout Verification Tests
// ---------------------------------------------------------------------------
test('10. OwnerPortalWorkspace.jsx defines Torre de Control, Consultas & Vetting, and Estimador & Viajes tabs', () => {
  assert.match(workspaceSource, /Torre de Control/);
  assert.match(workspaceSource, /Consultas & Vetting/);
  assert.match(workspaceSource, /Estimador & Viajes/);
  assert.match(workspaceSource, /OPEN/);
  assert.match(workspaceSource, /EN_OPERATIVA/);
  assert.match(workspaceSource, /Alta Buque \(IMO\)/);
  assert.match(workspaceSource, /Dashboard Ejecutivo/);
  assert.match(workspaceSource, /Laytime \/ SOF/);
});

test('11. owner-portal-entry.jsx mounts OwnerPortalWorkspace into owner-portal-root container', () => {
  assert.match(entrySource, /#owner-portal-root/);
  assert.match(entrySource, /mountOwnerPortalWorkspace/);
  assert.match(entrySource, /<OwnerPortalWorkspace\s*\/>/);
});

test('12. index.html configures view-owner section, navigation tab button, and script entry', () => {
  assert.match(indexHtmlSource, /id="view-owner"/);
  assert.match(indexHtmlSource, /id="owner-portal-root"/);
  assert.match(indexHtmlSource, /tab-btn-owner/);
  assert.match(indexHtmlSource, /src="\.\/src\/owner-portal-entry\.jsx"/);
  assert.match(indexHtmlSource, /switchTab\(['"]OWNER['"]\)/);
});

// ---------------------------------------------------------------------------
// 5. Verification, Trust Polarities & Workflow Status Safety Tests
// ---------------------------------------------------------------------------
test('13. evaluateInquiryVerification detects verified broker-channeled inquiries and suppresses false unverified alarms', () => {
  // Extract evaluateInquiryVerification from workspaceSource
  const evalCode = esbuild.transformSync(workspaceSource, { loader: 'jsx', format: 'cjs' }).code;
  const mod = { exports: {} };
  const fn = new Function('module', 'exports', 'require', evalCode);
  try {
    fn(mod, mod.exports, require);
  } catch (_) {}
  const { evaluateInquiryVerification } = mod.exports;
  assert.equal(typeof evaluateInquiryVerification, 'function');

  // Broker double-blind inquiry with Level 2 verified charterer
  const brokerVerifiedInq = {
    id: 'inq-broker-verified',
    chartererName: 'Cargador Verificado · Doble Ciego',
    isBrokerRfq: true,
    kycLevel: 2,
    chartererVettingStatus: 'VERIFIED',
    vettingSnapshot: {
      kycLevel: 2,
      vettingStatus: 'VERIFIED',
      chartererName: 'Glencore Agriculture B.V.'
    }
  };
  const res1 = evaluateInquiryVerification(brokerVerifiedInq);
  assert.equal(res1.isNativeVerifiedShipper, true);
  assert.equal(res1.isBrokerChanneled, true);

  // External private order without verification or mandate
  const unverifiedInq = {
    id: 'inq-unverified',
    chartererName: 'Trader Fantasma Ltd',
    isBrokerRfq: false,
    kycLevel: 0,
    chartererVettingStatus: 'UNVERIFIED',
    verificationStatus: 'UNVERIFIED',
    vettingSnapshot: {}
  };
  const res2 = evaluateInquiryVerification(unverifiedInq);
  assert.equal(res2.isNativeVerifiedShipper, false);
  assert.equal(res2.isBrokerChanneled, false);
  assert.equal(res2.isVerifiedProof, false);

  // Direct inquiry with attached mandate proof
  const mandateInq = {
    id: 'inq-mandate',
    chartererName: 'Broker Directo',
    verificationStatus: 'PROOF_ATTACHED',
    hasMandateProof: true
  };
  const res3 = evaluateInquiryVerification(mandateInq);
  assert.equal(res3.hasApprovedMandate, true);
  assert.equal(res3.isVerifiedProof, true);
});

test('14. OwnerPortalWorkspace.jsx shows neutral blue banner for verified broker-channeled cargo and reserves red alarm for unverified postings', () => {
  assert.match(workspaceSource, /Carga de Cargador Verificado en SeaCharter · Canalizada por Bróker \(Doble Ciego\)/);
  assert.match(workspaceSource, /isBrokerChanneled && isNativeVerifiedShipper/);
  assert.match(workspaceSource, /ALARMA: PUBLICACIÓN SIN VERIFICAR — Sin prueba de Principal ni mandato de Broker/);
});

test('15. OwnerChartererTrustBadge.jsx aligns Trust Index (94/100, 100=Optimal) and Risk Index (0=Optimal, 100=Blocked)', () => {
  assert.match(trustBadgeSource, /isTrustScore/);
  assert.match(trustBadgeSource, /Índice de Confianza:/);
  assert.match(trustBadgeSource, /\(100 = Óptimo, 0 = Riesgo Alto\)/);
  assert.match(trustBadgeSource, /Índice de Riesgo:/);
  assert.match(trustBadgeSource, /\(0 = Óptimo, 100 = Bloqueo\)/);
});

test('16. Circuito Cerrado shows "Pendiente de cotización" when inq.status is PENDING and Cerebro calculation handles 10s timeout gracefully', () => {
  // Circuito Cerrado pending state
  assert.match(workspaceSource, /inq\.status === 'PENDING' && !currentWorkflow/);
  assert.match(workspaceSource, /Pendiente de cotización del Armador/);

  // Cerebro.ia 10s timeout and non-blocking notification
  assert.match(workspaceSource, /TIMEOUT_10S/);
  assert.match(workspaceSource, /10000/);
  assert.match(workspaceSource, /calculationError/);
  assert.doesNotMatch(workspaceSource, /maritimeAlert\(['"]Error en cálculo con Cerebro\.ia/);
});

test('17. Endurecimiento evaluateInquiryVerification, semáforo de 4 estados y guard de abortController en handleCalculateWithCerebro', () => {
  const evalCode = esbuild.transformSync(workspaceSource, { loader: 'jsx', format: 'cjs' }).code;
  const mod = { exports: {} };
  const fn = new Function('module', 'exports', 'require', evalCode);
  try {
    fn(mod, mod.exports, require);
  } catch (_) {}
  const { evaluateInquiryVerification } = mod.exports;
  assert.equal(typeof evaluateInquiryVerification, 'function');

  // 1. Empresa que intenta suplantar verificación escribiendo "Verificado" en su nombre con kycLevel 0
  const spoofAttempt = {
    id: 'inq-spoof',
    chartererName: 'Empresa Verificado SL',
    charterer_name: 'Empresa Verificado SL',
    kycLevel: 0,
    chartererVettingStatus: 'UNVERIFIED',
    vettingStatus: 'UNVERIFIED',
    vettingSnapshot: { kycLevel: 0, vettingStatus: 'UNVERIFIED' }
  };
  const evalSpoof = evaluateInquiryVerification(spoofAttempt);
  assert.equal(evalSpoof.isNativeVerifiedShipper, false, 'Escribir "Verificado" en chartererName ya NO debe engañar a evaluateInquiryVerification');
  assert.equal(evalSpoof.mandateVerificationState, 'UNVERIFIED');

  // 2. Comprobar los 4 estados del semáforo resueltos desde servidor:
  // Estado 1: PLATFORM_VERIFIED_SHIPPER
  const state1 = evaluateInquiryVerification({
    id: 'inq-1',
    mandateVerificationState: 'PLATFORM_VERIFIED_SHIPPER',
    brokerLicenseVerified: true,
    isBrokerRfq: true,
  });
  assert.equal(state1.mandateVerificationState, 'PLATFORM_VERIFIED_SHIPPER');
  assert.equal(state1.isNativeVerifiedShipper, true);

  // Estado 2: BROKER_MANDATE_CUSTODIED con hash SHA-256 corto
  const state2 = evaluateInquiryVerification({
    id: 'inq-2',
    mandateVerificationState: 'BROKER_MANDATE_CUSTODIED',
    brokerLicenseVerified: true,
    mandateDocSha256: 'e3b0c44298fc1c149afbf4c8996fb92427ae41e4649b934ca495991b7852b855',
    mandateDocSha256Short: 'e3b0c44298fc',
    isBrokerRfq: true,
  });
  assert.equal(state2.mandateVerificationState, 'BROKER_MANDATE_CUSTODIED');
  assert.equal(state2.hasApprovedMandate, true);
  assert.equal(state2.isVerifiedProof, true);
  assert.equal(state2.mandateDocSha256Short, 'e3b0c44298fc');

  // Estado 3: BROKER_LICENSED_NO_DOC (bróker con licencia pero sin doc adjunto)
  const state3 = evaluateInquiryVerification({
    id: 'inq-3',
    mandateVerificationState: 'BROKER_LICENSED_NO_DOC',
    brokerLicenseVerified: true,
    isBrokerRfq: true,
  });
  assert.equal(state3.mandateVerificationState, 'BROKER_LICENSED_NO_DOC');
  assert.equal(state3.hasApprovedMandate, false);
  assert.equal(state3.brokerLicenseVerified, true);

  // Estado 4: UNVERIFIED
  const state4 = evaluateInquiryVerification({
    id: 'inq-4',
    mandateVerificationState: 'UNVERIFIED',
    brokerLicenseVerified: false,
    isBrokerRfq: true,
  });
  assert.equal(state4.mandateVerificationState, 'UNVERIFIED');
  assert.equal(state4.isNativeVerifiedShipper, false);
  assert.equal(state4.hasApprovedMandate, false);

  // Estado con documento pero SIN licencia verificada de bróker debe dar UNVERIFIED
  const unverifiedWithDoc = evaluateInquiryVerification({
    id: 'inq-unlicensed-doc',
    isBrokerRfq: true,
    brokerLicenseVerified: false,
    mandateDocSha256: 'e3b0c44298fc1c149afbf4c8996fb92427ae41e4649b934ca495991b7852b855',
  });
  assert.equal(unverifiedWithDoc.mandateVerificationState, 'UNVERIFIED', 'Sin licencia verificada de bróker NO debe otorgar BROKER_MANDATE_CUSTODIED');

  // 3. Renderizado del semáforo de 4 estados en OwnerPortalWorkspace.jsx
  assert.match(workspaceSource, /✓ Bróker con Licencia SeaCharter · Carga de Cargador Verificado en Plataforma \(Doble Ciego\)/);
  assert.match(workspaceSource, /✓ Bróker con Licencia Verificado · Mandato Custodiado en Bóveda Zero-Leak/);
  assert.match(workspaceSource, /Bróker con Licencia Verificado · Orden en Sondeo \(Sin mandato adjunto\)/);
  assert.match(workspaceSource, /ALARMA: PUBLICACIÓN SIN VERIFICAR — Sin prueba de Principal ni mandato de Broker/);

  // 4. Guard if (abortController.signal.aborted) return; antes de setActiveEstimationModal
  assert.match(
    workspaceSource,
    /if\s*\(\s*abortController\.signal\.aborted\s*\)\s*return;[\s\n]*setActiveEstimationModal\(estimation\);/,
    'Debe existir un guard if (abortController.signal.aborted) return; justo antes de setActiveEstimationModal'
  );

  // 5. Verificación de lógica estricta y enlace por privateOrderId en owner-inquiries.ts
  const ownerInquiriesSource = readFileSync(new URL('../netlify/functions/owner-inquiries.ts', import.meta.url), 'utf8');
  assert.match(
    ownerInquiriesSource,
    /else if\s*\(\s*isBrokerRfq\s*&&\s*brokerLicenseVerified\s*&&\s*mandateDocSha256\s*\)\s*\{[\s\n]*mandateVerificationState\s*=\s*['"]BROKER_MANDATE_CUSTODIED['"];/,
    'owner-inquiries.ts debe exigir isBrokerRfq && brokerLicenseVerified && mandateDocSha256 para emitir BROKER_MANDATE_CUSTODIED'
  );
  assert.match(
    ownerInquiriesSource,
    /SELECT mandate_type, mandate_doc_sha256, mandate_status, mandate_doc_name, mandate_doc_mime, mandate_doc_size FROM broker_private_orders WHERE id::text = \$1 AND broker_user_id::text = \$2/,
    'link_broker_rfq debe consultar broker_private_orders por privateOrderId + brokerUserId cuando no viene base64'
  );

  // 6. BrokerDeskWorkspace propaga privateOrderId en handleSendLinkedBlindOffer
  const brokerDeskSource = readFileSync(new URL('../src/components/BrokerDeskWorkspace.jsx', import.meta.url), 'utf8');
  assert.match(
    brokerDeskSource,
    /privateOrderId:\s*c\?\.isPrivateOrder \? c\.id : undefined/,
    'BrokerDeskWorkspace debe enviar privateOrderId: c?.isPrivateOrder ? c.id : undefined en handleSendLinkedBlindOffer'
  );
});

test('18. El globo del Portal de Armador monta con restoreRouteState: false y no dibuja ruta ni vectores sin consulta explícita', () => {
  // 1. OwnerPortalWorkspace monta el globo con restoreRouteState: false
  assert.match(
    workspaceSource,
    /restoreRouteState:\s*false/,
    'OwnerPortalWorkspace debe montar el globo con restoreRouteState: false'
  );

  // 2. Por defecto controlMode es MY_FLEET y limpia rutas
  assert.match(
    workspaceSource,
    /const\s*\[controlMode,\s*setControlMode\]\s*=\s*useState\(['"]MY_FLEET['"]\)/,
    'controlMode debe inicializarse en MY_FLEET'
  );

  // 3. Limpieza de ruta cuando no hay consulta seleccionada
  assert.match(
    workspaceSource,
    /window\.GlobalFleetGlobe(?:\.|\?\.)setRouteSegments(?:\?\.|\()(?:null,\s*OWNER_GLOBE_KEY)/,
    'Debe limpiar segmentos de ruta cuando no hay consulta activa'
  );

  // 4. Solo dibuja ruta y aproximación cuando hay consulta explícitamente seleccionada (hasExplicitInquiryPol)
  assert.match(
    workspaceSource,
    /hasExplicitInquiryPol/,
    'Debe comprobar hasExplicitInquiryPol antes de dibujar ruta en el globo'
  );

  // 5. Escucha de seacharter:session-reset para vaciar flota y naviera
  assert.match(
    workspaceSource,
    /seacharter:session-reset/,
    'OwnerPortalWorkspace debe suscribirse a seacharter:session-reset'
  );
});

test('19. owner-recaps exige autenticación y filtra estrictamente por organization_id de sesión (0 recaps para cuenta nueva)', async () => {
  // 1. Petición sin autenticación es rechazada con HTTP 401
  process.env.DISABLE_DEMO_FALLBACK = 'true';
  try {
    const unauthReq = new Request('http://localhost/api/v1/owner/recaps', {
      method: 'GET',
      headers: { 'Accept': 'application/json' },
    });
    const unauthRes = await recapsHandler(unauthReq, {});
    assert.equal(unauthRes.status, 401, 'Petición sin autenticación debe retornar 401');
  } finally {
    delete process.env.DISABLE_DEMO_FALLBACK;
  }

  // 2. Armador recién registrado con 0 operaciones obtiene exactamente 0 recaps
  const newOrgId = 'ba243bc0-aca2-4a25-a82a-7d0dacbe9968';
  const newUserId = '66539101-0324-4241-85d9-a7705149cba8';
  const authReq = new Request('http://localhost/api/v1/owner/recaps', {
    method: 'GET',
    headers: {
      'Accept': 'application/json',
      'x-role': 'OWNER',
      'x-organization-id': newOrgId,
      'x-user-id': newUserId,
    },
  });

  const authRes = await recapsHandler(authReq, {});
  assert.equal(authRes.status, 200);
  const data = await authRes.json();
  assert.equal(data.success, true);
  assert.equal(data.organizationId, newOrgId);
  assert.equal(data.count, 0, 'Organización nueva sin operaciones debe tener exactamente 0 recaps');
  assert.deepEqual(data.recaps, [], 'Recaps debe ser una lista vacía');

  // 3. Intento de fuga multi-tenant: Armador intenta consultar recaps de otra organización en query param
  const crossTenantReq = new Request('http://localhost/api/v1/owner/recaps?organization_id=foreign-org-999', {
    method: 'GET',
    headers: {
      'Accept': 'application/json',
      'x-role': 'OWNER',
      'x-organization-id': newOrgId,
      'x-user-id': newUserId,
    },
  });
  const crossRes = await recapsHandler(crossTenantReq, {});
  assert.equal(crossRes.status, 200);
  const crossData = await crossRes.json();
  assert.equal(crossData.organizationId, newOrgId, 'No debe aceptar organization_id ajeno en query para rol OWNER');
  assert.equal(crossData.count, 0, 'No debe retornar recaps de organizaciones ajenas');

  // 4. owner-inquiries también devuelve recaps = [] para la cuenta nueva si se ejecutan pruebas de DB en vivo
  if (process.env.ALLOW_LIVE_DB_TESTS === 'true') {
    const inqReq = new Request('http://localhost/api/v1/owner/inquiries', {
      method: 'GET',
      headers: {
        'Accept': 'application/json',
        'x-role': 'OWNER',
        'x-organization-id': newOrgId,
        'x-user-id': newUserId,
      },
    });
    const inqRes = await inquiriesHandler(inqReq, {});
    assert.equal(inqRes.status, 200);
    const inqData = await inqRes.json();
    assert.equal(inqData.success, true);
    assert.deepEqual(inqData.recaps, [], 'owner-inquiries debe retornar recaps vacíos para cuenta nueva');
  }
});
