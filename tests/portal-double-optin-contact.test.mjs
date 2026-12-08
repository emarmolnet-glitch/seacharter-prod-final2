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
const chartererHandler = loadTs('./netlify/functions/charterer-portal.ts').default;
const ownerInquiriesHandler = loadTs('./netlify/functions/owner-inquiries.ts').default;

const shipperWorkspaceSource = readFileSync(new URL('../src/components/ShipperPortalWorkspace.jsx', import.meta.url), 'utf8');
const ownerWorkspaceSource = readFileSync(new URL('../src/components/OwnerPortalWorkspace.jsx', import.meta.url), 'utf8');
const i18nSource = readFileSync(new URL('../src/i18n/commercialPortalI18n.mjs', import.meta.url), 'utf8');

// ---------------------------------------------------------------------------
// 1. Strict Server-Side Privacy: Owner contact NEVER exposed in non-UNLOCKED states
// ---------------------------------------------------------------------------
test('1. Strict server-side privacy: Owner contact details NEVER exposed before CONTACT_UNLOCKED', async (t) => {
  if (process.env.ALLOW_LIVE_DB_TESTS !== 'true') {
    t.skip('Skipping live Neon DB test (ALLOW_LIVE_DB_TESTS !== "true")');
    return;
  }
  // Step 1: Charterer creates inquiry
  const postReq = new Request('http://localhost/api/v1/charterer/inquiries', {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      'x-role': 'CHARTERER',
      'x-user-id': authHelper.DEMO_CHARTERER_USER_ID,
      'x-org-id': authHelper.DEMO_CHARTERER_ORG_ID,
    },
    body: JSON.stringify({
      cargo_product: 'Fertilizante UREA Granulada',
      cargo_qty_mt: 12000,
      pol_name: 'Cartagena',
      pod_name: 'Setúbal',
      load_rate_mt_day: 2000,
      discharge_rate_mt_day: 2500,
      freight_terms: 'FIOST',
      is_active_cargo: true,
      shipper_role: 'PRINCIPAL',
    }),
  });

  const postRes = await chartererHandler(postReq, {});
  assert.equal(postRes.status, 201);
  const postData = await postRes.json();
  assert.equal(postData.success, true);
  const inquiryId = postData.inquiry.id;
  assert.ok(inquiryId);

  // Initial state: PENDING -> GET charterer inquiries MUST NOT include owner contact
  const getReq1 = new Request('http://localhost/api/v1/charterer/inquiries', {
    headers: {
      'x-role': 'CHARTERER',
      'x-user-id': authHelper.DEMO_CHARTERER_USER_ID,
      'x-org-id': authHelper.DEMO_CHARTERER_ORG_ID,
    },
  });
  const getRes1 = await chartererHandler(getReq1, {});
  assert.equal(getRes1.status, 200);
  assert.match(getRes1.headers.get('Cache-Control'), /no-store/i);
  const getData1 = await getRes1.json();
  const createdInq1 = getData1.inquiries.find((i) => i.id === inquiryId);
  assert.ok(createdInq1);
  assert.equal(createdInq1.status, 'PENDING');
  assert.ok(!createdInq1.ownerContactSnapshot);
  assert.ok(!createdInq1.owner_contact_snapshot);
  assert.ok(!createdInq1.ownerEmail);
  assert.ok(!createdInq1.ownerPhone);

  // Step 2: Owner quotes inquiry -> QUOTED
  const quoteReq = new Request(`http://localhost/api/v1/owner/inquiries/${inquiryId}/decision`, {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      'x-role': 'OWNER',
      'x-user-id': authHelper.DEMO_OWNER_USER_ID,
      'x-org-id': authHelper.DEMO_OWNER_ORG_ID,
    },
    body: JSON.stringify({
      decision: 'QUOTED',
      quoted_freight_rate: 29.50,
      freight_rate: 29.50,
      notes: 'Flete firme sujeto a Stem y Laycan.',
    }),
  });
  const quoteRes = await ownerInquiriesHandler(quoteReq, { params: { id: inquiryId } });
  assert.equal(quoteRes.status, 200);

  // QUOTED state -> GET charterer inquiries MUST NOT include owner contact
  const getRes2 = await chartererHandler(getReq1, {});
  const getData2 = await getRes2.json();
  const createdInq2 = getData2.inquiries.find((i) => i.id === inquiryId);
  assert.equal(createdInq2.status, 'QUOTED');
  assert.ok(!createdInq2.ownerContactSnapshot);
  assert.ok(!createdInq2.owner_contact_snapshot);
  assert.ok(!createdInq2.ownerEmail);
  assert.ok(!createdInq2.ownerPhone);
  assert.equal(Number(createdInq2.quotedFreightRate), 29.50);
});

// ---------------------------------------------------------------------------
// 2. Full Commercial Lifecycle: Counter-Offer, Requote, Accept, Double Opt-in Unlock
// ---------------------------------------------------------------------------
test('2. Full commercial cycle: QUOTED -> COUNTER_OFFER -> QUOTED -> ACCEPTED_PENDING_OWNER -> CONTACT_UNLOCKED', async (t) => {
  if (process.env.ALLOW_LIVE_DB_TESTS !== 'true') {
    t.skip('Skipping live Neon DB test (ALLOW_LIVE_DB_TESTS !== "true")');
    return;
  }
  // 1. Post inquiry
  const postRes = await chartererHandler(
    new Request('http://localhost/api/v1/charterer/inquiries', {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        'x-role': 'CHARTERER',
        'x-user-id': authHelper.DEMO_CHARTERER_USER_ID,
        'x-org-id': authHelper.DEMO_CHARTERER_ORG_ID,
      },
      body: JSON.stringify({
        cargo_product: 'Trigo Panificable',
        cargo_qty_mt: 6500,
        pol_name: 'Sevilla',
        pod_name: 'Casablanca',
        load_rate_mt_day: 1500,
        discharge_rate_mt_day: 2000,
        freight_terms: 'FIOST',
        is_active_cargo: true,
        shipper_role: 'PRINCIPAL',
      }),
    }),
    {}
  );
  const { inquiry } = await postRes.json();
  const inquiryId = inquiry.id;

  // 2. Owner quotes 32.00 USD/MT
  await ownerInquiriesHandler(
    new Request(`http://localhost/api/v1/owner/inquiries/${inquiryId}/decision`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        'x-role': 'OWNER',
        'x-user-id': authHelper.DEMO_OWNER_USER_ID,
        'x-org-id': authHelper.DEMO_OWNER_ORG_ID,
      },
      body: JSON.stringify({
        decision: 'QUOTED',
        quoted_freight_rate: 32.00,
      }),
    }),
    { params: { id: inquiryId } }
  );

  // 3. Charterer sends counter-offer of 28.50 USD/MT
  const counterRes = await chartererHandler(
    new Request(`http://localhost/api/v1/charterer/inquiries/${inquiryId}`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        'x-role': 'CHARTERER',
        'x-user-id': authHelper.DEMO_CHARTERER_USER_ID,
        'x-org-id': authHelper.DEMO_CHARTERER_ORG_ID,
      },
      body: JSON.stringify({
        action: 'counter_offer',
        counter_offer_rate: 28.50,
        counter_offer_notes: 'Target firme basado en fletes recientes de mercado.',
      }),
    }),
    { params: { id: inquiryId } }
  );
  assert.equal(counterRes.status, 200);
  const counterData = await counterRes.json();
  assert.equal(counterData.success, true);
  assert.equal(counterData.inquiry.status, 'COUNTER_OFFER');
  assert.equal(Number(counterData.inquiry.counterOfferRate), 28.50);

  // In COUNTER_OFFER state, owner contact is still protected
  const getChartererRes1 = await chartererHandler(
    new Request('http://localhost/api/v1/charterer/inquiries', {
      headers: {
        'x-role': 'CHARTERER',
        'x-user-id': authHelper.DEMO_CHARTERER_USER_ID,
        'x-org-id': authHelper.DEMO_CHARTERER_ORG_ID,
      },
    }),
    {}
  );
  const chartererInq1 = (await getChartererRes1.json()).inquiries.find((i) => i.id === inquiryId);
  assert.equal(chartererInq1.status, 'COUNTER_OFFER');
  assert.ok(!chartererInq1.ownerContactSnapshot);

  // 4. Owner requotes to 30.00 USD/MT
  const requoteRes = await ownerInquiriesHandler(
    new Request(`http://localhost/api/v1/owner/inquiries/${inquiryId}/action`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        'x-role': 'OWNER',
        'x-user-id': authHelper.DEMO_OWNER_USER_ID,
        'x-org-id': authHelper.DEMO_OWNER_ORG_ID,
      },
      body: JSON.stringify({
        action: 'requote_counter',
        freight_rate: 30.00,
        notes: 'Mejor oferta posible de flota.',
      }),
    }),
    { params: { id: inquiryId } }
  );
  assert.equal(requoteRes.status, 200);
  const requoteData = await requoteRes.json();
  assert.equal(requoteData.success, true);
  assert.equal(requoteData.inquiry.status, 'QUOTED');
  assert.equal(Number(requoteData.inquiry.quotedFreightRate), 30.00);

  // 5. Charterer accepts quote -> ACCEPTED_PENDING_OWNER
  const acceptRes = await chartererHandler(
    new Request(`http://localhost/api/v1/charterer/inquiries/${inquiryId}`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        'x-role': 'CHARTERER',
        'x-user-id': authHelper.DEMO_CHARTERER_USER_ID,
        'x-org-id': authHelper.DEMO_CHARTERER_ORG_ID,
      },
      body: JSON.stringify({
        action: 'accept_quote',
      }),
    }),
    { params: { id: inquiryId } }
  );
  assert.equal(acceptRes.status, 200);
  const acceptData = await acceptRes.json();
  assert.equal(acceptData.success, true);
  assert.equal(acceptData.inquiry.status, 'ACCEPTED_PENDING_OWNER');
  assert.ok(acceptData.inquiry.acceptedByChartererAt);

  // In ACCEPTED_PENDING_OWNER state, owner contact is STILL protected
  const getChartererRes2 = await chartererHandler(
    new Request('http://localhost/api/v1/charterer/inquiries', {
      headers: {
        'x-role': 'CHARTERER',
        'x-user-id': authHelper.DEMO_CHARTERER_USER_ID,
        'x-org-id': authHelper.DEMO_CHARTERER_ORG_ID,
      },
    }),
    {}
  );
  const chartererInq2 = (await getChartererRes2.json()).inquiries.find((i) => i.id === inquiryId);
  assert.equal(chartererInq2.status, 'ACCEPTED_PENDING_OWNER');
  assert.ok(!chartererInq2.ownerContactSnapshot);

  // 6. Owner unlocks contact -> CONTACT_UNLOCKED
  const unlockRes = await ownerInquiriesHandler(
    new Request(`http://localhost/api/v1/owner/inquiries/${inquiryId}/action`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        'x-role': 'OWNER',
        'x-user-id': authHelper.DEMO_OWNER_USER_ID,
        'x-org-id': authHelper.DEMO_OWNER_ORG_ID,
      },
      body: JSON.stringify({
        action: 'unlock_contact',
      }),
    }),
    { params: { id: inquiryId } }
  );
  assert.equal(unlockRes.status, 200);
  const unlockData = await unlockRes.json();
  assert.equal(unlockData.success, true);
  assert.equal(unlockData.inquiry.status, 'CONTACT_UNLOCKED');
  assert.ok(unlockData.inquiry.contactUnlockedAt);
  assert.ok(unlockData.inquiry.chartererContactSnapshot);
  assert.ok(unlockData.inquiry.chartererContactSnapshot.companyName);

  // 7. Now in CONTACT_UNLOCKED, both sides receive snapshots
  const getChartererRes3 = await chartererHandler(
    new Request('http://localhost/api/v1/charterer/inquiries', {
      headers: {
        'x-role': 'CHARTERER',
        'x-user-id': authHelper.DEMO_CHARTERER_USER_ID,
        'x-org-id': authHelper.DEMO_CHARTERER_ORG_ID,
      },
    }),
    {}
  );
  const chartererInq3 = (await getChartererRes3.json()).inquiries.find((i) => i.id === inquiryId);
  assert.equal(chartererInq3.status, 'CONTACT_UNLOCKED');
  assert.equal(Number(chartererInq3.quotedFreightRate), 30.00);
  assert.notEqual(Number(chartererInq3.quotedFreightRate), 28.50);
  assert.ok(chartererInq3.ownerContactSnapshot);
  assert.ok(chartererInq3.ownerContactSnapshot.companyName);
  assert.ok(chartererInq3.ownerContactSnapshot.email);

  const getOwnerRes3 = await ownerInquiriesHandler(
    new Request('http://localhost/api/v1/owner/inquiries', {
      headers: {
        'x-role': 'OWNER',
        'x-user-id': authHelper.DEMO_OWNER_USER_ID,
        'x-org-id': authHelper.DEMO_OWNER_ORG_ID,
      },
    }),
    {}
  );
  const ownerInq3 = (await getOwnerRes3.json()).inquiries.find((i) => i.id === inquiryId);
  assert.equal(ownerInq3.status, 'CONTACT_UNLOCKED');
  assert.equal(Number(ownerInq3.quotedFreightRate), 30.00);
  assert.notEqual(Number(ownerInq3.quotedFreightRate), 28.50);
  assert.ok(ownerInq3.chartererContactSnapshot);
  assert.ok(ownerInq3.chartererContactSnapshot.companyName);
  assert.ok(ownerInq3.chartererContactSnapshot.email);
});

// ---------------------------------------------------------------------------
// 3. Security Boundary: Charterer cannot bypass owner to force CONTACT_UNLOCKED
// ---------------------------------------------------------------------------
test('3. Security boundary: Charterer is forbidden from forcing CONTACT_UNLOCKED (HTTP 403)', async (t) => {
  if (process.env.ALLOW_LIVE_DB_TESTS !== 'true') {
    t.skip('Skipping live Neon DB test (ALLOW_LIVE_DB_TESTS !== "true")');
    return;
  }
  // Post inquiry
  const postRes = await chartererHandler(
    new Request('http://localhost/api/v1/charterer/inquiries', {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        'x-role': 'CHARTERER',
        'x-user-id': authHelper.DEMO_CHARTERER_USER_ID,
        'x-org-id': authHelper.DEMO_CHARTERER_ORG_ID,
      },
      body: JSON.stringify({
        cargo_product: 'Clinker de Cemento',
        cargo_qty_mt: 8000,
        pol_name: 'Carboneras',
        pod_name: 'Motril',
        load_rate_mt_day: 3000,
        discharge_rate_mt_day: 3000,
        freight_terms: 'FIOST',
        is_active_cargo: true,
        shipper_role: 'PRINCIPAL',
      }),
    }),
    {}
  );
  const { inquiry } = await postRes.json();
  const inquiryId = inquiry.id;

  // Malicious attempt by charterer to unlock contact directly
  const exploitRes = await chartererHandler(
    new Request(`http://localhost/api/v1/charterer/inquiries/${inquiryId}`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        'x-role': 'CHARTERER',
        'x-user-id': authHelper.DEMO_CHARTERER_USER_ID,
        'x-org-id': authHelper.DEMO_CHARTERER_ORG_ID,
      },
      body: JSON.stringify({
        action: 'unlock_contact',
      }),
    }),
    { params: { id: inquiryId } }
  );
  assert.equal(exploitRes.status, 403);
  const exploitData = await exploitRes.json();
  assert.equal(exploitData.success, false);
});

// ---------------------------------------------------------------------------
// 4. Charterer Decline and Owner Reject flows
// ---------------------------------------------------------------------------
test('4. Charterer decline_quote and Owner reject_after_response work cleanly', async (t) => {
  if (process.env.ALLOW_LIVE_DB_TESTS !== 'true') {
    t.skip('Skipping live Neon DB test (ALLOW_LIVE_DB_TESTS !== "true")');
    return;
  }
  // 1. Decline quote by charterer
  const postRes1 = await chartererHandler(
    new Request('http://localhost/api/v1/charterer/inquiries', {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        'x-role': 'CHARTERER',
        'x-user-id': authHelper.DEMO_CHARTERER_USER_ID,
        'x-org-id': authHelper.DEMO_CHARTERER_ORG_ID,
      },
      body: JSON.stringify({
        cargo_product: 'Maíz Granel',
        cargo_qty_mt: 4500,
        pol_name: 'Tarragona',
        pod_name: 'Alicante',
        load_rate_mt_day: 1500,
        discharge_rate_mt_day: 1500,
        freight_terms: 'FIOST',
        is_active_cargo: true,
        shipper_role: 'PRINCIPAL',
      }),
    }),
    {}
  );
  const { inquiry: inq1 } = await postRes1.json();

  // Quote
  await ownerInquiriesHandler(
    new Request(`http://localhost/api/v1/owner/inquiries/${inq1.id}/decision`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        'x-role': 'OWNER',
        'x-user-id': authHelper.DEMO_OWNER_USER_ID,
        'x-org-id': authHelper.DEMO_OWNER_ORG_ID,
      },
      body: JSON.stringify({
        decision: 'QUOTED',
        quoted_freight_rate: 22.00,
      }),
    }),
    { params: { id: inq1.id } }
  );

  // Decline
  const declineRes = await chartererHandler(
    new Request(`http://localhost/api/v1/charterer/inquiries/${inq1.id}`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        'x-role': 'CHARTERER',
        'x-user-id': authHelper.DEMO_CHARTERER_USER_ID,
        'x-org-id': authHelper.DEMO_CHARTERER_ORG_ID,
      },
      body: JSON.stringify({
        action: 'decline_quote',
      }),
    }),
    { params: { id: inq1.id } }
  );
  assert.equal(declineRes.status, 200);
  const declineData = await declineRes.json();
  assert.equal(declineData.success, true);
  assert.equal(declineData.inquiry.status, 'DECLINED');

  // 2. Owner rejects after charterer counter-offer without leaking contact
  const postRes2 = await chartererHandler(
    new Request('http://localhost/api/v1/charterer/inquiries', {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        'x-role': 'CHARTERER',
        'x-user-id': authHelper.DEMO_CHARTERER_USER_ID,
        'x-org-id': authHelper.DEMO_CHARTERER_ORG_ID,
      },
      body: JSON.stringify({
        cargo_product: 'Baritina en sacas',
        cargo_qty_mt: 3000,
        pol_name: 'Almería',
        pod_name: 'Las Palmas',
        load_rate_mt_day: 1000,
        discharge_rate_mt_day: 1000,
        freight_terms: 'FIOST',
        is_active_cargo: true,
        shipper_role: 'PRINCIPAL',
      }),
    }),
    {}
  );
  const { inquiry: inq2 } = await postRes2.json();

  await ownerInquiriesHandler(
    new Request(`http://localhost/api/v1/owner/inquiries/${inq2.id}/decision`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        'x-role': 'OWNER',
        'x-user-id': authHelper.DEMO_OWNER_USER_ID,
        'x-org-id': authHelper.DEMO_OWNER_ORG_ID,
      },
      body: JSON.stringify({
        decision: 'QUOTED',
        quoted_freight_rate: 45.00,
      }),
    }),
    { params: { id: inq2.id } }
  );

  await chartererHandler(
    new Request(`http://localhost/api/v1/charterer/inquiries/${inq2.id}`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        'x-role': 'CHARTERER',
        'x-user-id': authHelper.DEMO_CHARTERER_USER_ID,
        'x-org-id': authHelper.DEMO_CHARTERER_ORG_ID,
      },
      body: JSON.stringify({
        action: 'counter_offer',
        counter_offer_rate: 35.00,
      }),
    }),
    { params: { id: inq2.id } }
  );

  const rejectRes = await ownerInquiriesHandler(
    new Request(`http://localhost/api/v1/owner/inquiries/${inq2.id}/action`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        'x-role': 'OWNER',
        'x-user-id': authHelper.DEMO_OWNER_USER_ID,
        'x-org-id': authHelper.DEMO_OWNER_ORG_ID,
      },
      body: JSON.stringify({
        action: 'reject_after_response',
      }),
    }),
    { params: { id: inq2.id } }
  );
  assert.equal(rejectRes.status, 200);
  const rejectData = await rejectRes.json();
  assert.equal(rejectData.success, true);
  assert.equal(rejectData.inquiry.status, 'REJECTED');
  assert.ok(!rejectData.inquiry.chartererContactSnapshot);
});

// ---------------------------------------------------------------------------
// 5. UI Elements & Bilingual Translations Verification
// ---------------------------------------------------------------------------
test('5. Frontend workspaces and i18n support all commercial closing elements', () => {
  // Check ShipperPortalWorkspace.jsx
  assert.ok(shipperWorkspaceSource.includes('handleAcceptQuote'));
  assert.ok(shipperWorkspaceSource.includes('handleOpenCounterOffer'));
  assert.ok(shipperWorkspaceSource.includes('handleSendCounterOffer'));
  assert.ok(shipperWorkspaceSource.includes('handleDeclineQuote'));
  assert.ok(shipperWorkspaceSource.includes('handleCopyRecap'));
  assert.ok(shipperWorkspaceSource.includes('Aceptar oferta y solicitar contacto'));
  assert.ok(shipperWorkspaceSource.includes('Enviar contraoferta'));
  assert.ok(shipperWorkspaceSource.includes('Descartar oferta'));
  assert.ok(shipperWorkspaceSource.includes('Contacto Directo del Armador'));
  assert.ok(shipperWorkspaceSource.includes('seacharter:inquiries-updated'));
  assert.ok(shipperWorkspaceSource.includes('seacharter_inquiries_sync'));

  // Check OwnerPortalWorkspace.jsx
  assert.ok(ownerWorkspaceSource.includes('handleUnlockContact'));
  assert.ok(ownerWorkspaceSource.includes('handleOpenRequote'));
  assert.ok(ownerWorkspaceSource.includes('handleSendRequote'));
  assert.ok(ownerWorkspaceSource.includes('handleRejectAfterResponse'));
  assert.ok(ownerWorkspaceSource.includes('buildOwnerFixtureRecapText'));
  assert.ok(ownerWorkspaceSource.includes('handleCopyChartererDetails'));
  assert.ok(ownerWorkspaceSource.includes('Autorizar contacto directo'));
  assert.ok(ownerWorkspaceSource.includes('Aceptar target y desbloquear contacto'));
  assert.ok(ownerWorkspaceSource.includes('Recotizar nueva tarifa'));
  assert.ok(ownerWorkspaceSource.includes('Rechazar sin revelar contacto'));
  assert.ok(ownerWorkspaceSource.includes('Contacto Directo del Cargador'));
  assert.ok(ownerWorkspaceSource.includes('seacharter:inquiries-updated'));

  // Ensure no inq.id passed directly to Owner action handlers
  assert.ok(!ownerWorkspaceSource.includes('handleUnlockContact(inq.id)'));
  assert.ok(!ownerWorkspaceSource.includes('handleSendRequote(inq.id)'));
  assert.ok(!ownerWorkspaceSource.includes('handleRejectAfterResponse(inq.id)'));
  assert.ok(!ownerWorkspaceSource.includes('handleOpenRequote(inq.id'));

  // Check ShipperPortalWorkspace errata fix and sync listeners
  assert.ok(!shipperWorkspaceSource.includes('¿Are you sure you want to decline this quote?'));
  assert.ok(shipperWorkspaceSource.includes('Are you sure you want to decline this quote?'));

  // Check i18n dictionary
  assert.ok(i18nSource.includes('OFERTA ACEPTADA · DESBLOQUEAR CONTACTO'));
  assert.ok(i18nSource.includes('CONTRAOFERTA RECIBIDA'));
  assert.ok(i18nSource.includes('CONTACTO DESBLOQUEADO'));
  assert.ok(i18nSource.includes('DESCARTADA POR CARGADOR'));
  assert.ok(i18nSource.includes('Aceptar oferta y solicitar contacto'));
  assert.ok(i18nSource.includes('Enviar contraoferta'));
  assert.ok(i18nSource.includes('Descartar oferta'));
  assert.ok(i18nSource.includes('Autorizar contacto directo'));
  assert.ok(i18nSource.includes('Preparar Email / Fixture Recap'));
  assert.ok(i18nSource.includes('Enviar Fixture Recap por Email'));
});
