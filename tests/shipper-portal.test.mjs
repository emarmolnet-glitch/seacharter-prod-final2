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
const planCaps = loadTs('./netlify/functions/_shared/plan-capabilities.ts');
const chartererHandler = loadTs('./netlify/functions/charterer-portal.ts').default;
const ownerInquiriesHandler = loadTs('./netlify/functions/owner-inquiries.ts').default;

const workspaceSource = readFileSync(new URL('../src/components/ShipperPortalWorkspace.jsx', import.meta.url), 'utf8');
const entrySource = readFileSync(new URL('../src/shipper-portal-entry.jsx', import.meta.url), 'utf8');
const kycModalSource = readFileSync(new URL('../src/components/ShipperKycOnboardingModal.jsx', import.meta.url), 'utf8');
const indexHtmlSource = readFileSync(new URL('../index.html', import.meta.url), 'utf8');

// ---------------------------------------------------------------------------
// 1. Plan Capabilities: CARGO_PUBLISHER_60 vs Superior Plans
// ---------------------------------------------------------------------------
test('1. Plan CARGO_PUBLISHER_60 restricts access strictly to SHIPPER and blocks calculator/databridge', () => {
  const defaultCaps = planCaps.resolveChartererPlanCapabilities({});
  assert.equal(defaultCaps.planCode, 'CARGO_PUBLISHER_60');
  assert.equal(defaultCaps.planLabel, 'Plan Publicación de Cargas');
  assert.doesNotMatch(defaultCaps.planLabel, /60\s*€\/mes/);
  assert.deepEqual(defaultCaps.allowedModules, ['SHIPPER']);
  assert.equal(defaultCaps.canPublishCargo, true);
  assert.equal(defaultCaps.canViewOwnerResponses, true);
  assert.equal(defaultCaps.canViewOwnKyc, true);
  assert.equal(defaultCaps.canAccessCalculator, false);
  assert.equal(defaultCaps.canAccessDataBridge, false);
  assert.equal(defaultCaps.canAccessLandCharter, false);
  assert.equal(defaultCaps.canAccessOtherModules, false);
  assert.equal(defaultCaps.priceEurPerMonth, 60);

  const basicCaps = planCaps.resolveChartererPlanCapabilities({ subscription_plan: 'CHARTERER_BASIC' });
  assert.equal(basicCaps.planCode, 'CHARTERER_BASIC');
  assert.equal(basicCaps.planLabel, 'Plan Fletador Básico');
  assert.doesNotMatch(basicCaps.planLabel, /149\s*€\/mes/);
  assert.equal(basicCaps.canAccessCalculator, true);

  const proCaps = planCaps.resolveChartererPlanCapabilities({ subscription_plan: 'PRO' });
  assert.equal(proCaps.planCode, 'CHARTERER_PRO');
  assert.equal(proCaps.planLabel, 'Suscripción Activa · Cargador PRO');
  assert.doesNotMatch(proCaps.planLabel, /299\s*€\/mes/);
  assert.equal(proCaps.canAccessDataBridge, true);
});

// ---------------------------------------------------------------------------
// 2. Multi-Tenant Isolation
// ---------------------------------------------------------------------------
test('2. Multi-Tenant isolation: 403 Forbidden if CHARTERER user attempts access to another organization', async (t) => {
  if (process.env.ALLOW_LIVE_DB_TESTS !== 'true') {
    t.skip('Skipping live Neon DB test (ALLOW_LIVE_DB_TESTS !== "true")');
    return;
  }
  // Query with alien organization_id in search params
  const alienReq = new Request(`http://localhost/api/v1/charterer/inquiries?organization_id=${authHelper.DEMO_OWNER_ORG_ID}`, {
    headers: {
      'x-role': 'CHARTERER',
      'x-user-id': '33333333-3333-3333-3333-333333333333',
    },
  });
  const alienRes = await chartererHandler(alienReq, {});
  assert.equal(alienRes.status, 403);
  const alienData = await alienRes.json();
  assert.equal(alienData.success, false);
  assert.match(alienData.error, /403/);

  // Publish cargo indicating alien organization in payload
  const alienPostReq = new Request('http://localhost/api/v1/charterer/inquiries', {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      'x-role': 'CHARTERER',
      'x-user-id': '33333333-3333-3333-3333-333333333333',
    },
    body: JSON.stringify({
      cargo_product: 'Trigo',
      cargo_qty_mt: 5000,
      pol_name: 'Santander',
      pod_name: 'Casablanca',
      charterer_org_id: authHelper.DEMO_OWNER_ORG_ID,
    }),
  });
  const alienPostRes = await chartererHandler(alienPostReq, {});
  assert.equal(alienPostRes.status, 403);
});

// ---------------------------------------------------------------------------
// 3. Quick Publish (POST /api/v1/charterer/inquiries) & Zero-Fake KYC Inheritance
// ---------------------------------------------------------------------------
test('3. POST /api/v1/charterer/inquiries validates fields, creates inquiry and inherits real KYC state', async (t) => {
  if (process.env.ALLOW_LIVE_DB_TESTS !== 'true') {
    t.skip('Skipping live Neon DB test (ALLOW_LIVE_DB_TESTS !== "true")');
    return;
  }
  // Field validation
  const invalidReq = new Request('http://localhost/api/v1/charterer/inquiries', {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      'x-role': 'CHARTERER',
      'x-user-id': '33333333-3333-3333-3333-333333333333',
    },
    body: JSON.stringify({
      cargo_product: '',
      cargo_qty_mt: 0,
      pol_name: 'Santander',
      pod_name: 'Casablanca',
    }),
  });
  const invalidRes = await chartererHandler(invalidReq, {});
  assert.equal(invalidRes.status, 400);

  if (process.env.ALLOW_LIVE_DB_TESTS !== 'true') {
    console.log('[SAFETY_GUARD] Skipping live database insert in test 3 (ALLOW_LIVE_DB_TESTS !== "true")');
    return;
  }

  // Valid publish
  const validReq = new Request('http://localhost/api/v1/charterer/inquiries', {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      'x-role': 'CHARTERER',
      'x-user-id': '33333333-3333-3333-3333-333333333333',
    },
    body: JSON.stringify({
      cargo_product: 'Cebada Cervecera a Granel',
      cargo_qty_mt: 8500,
      pol_name: 'Tarragona',
      pod_name: 'Alexandria',
      laycan_start: '2026-12-20',
      laycan_end: '2026-12-28',
      load_rate_mt_day: 1500,
      discharge_rate_mt_day: 2000,
      load_laytime_terms: 'SHINC',
      discharge_laytime_terms: 'SHEX',
      freight_terms: 'FIOST',
    }),
  });
  const validRes = await chartererHandler(validReq, {});
  assert.equal(validRes.status, 201);
  const data = await validRes.json();
  assert.equal(data.success, true);
  assert.ok(data.inquiryId);
  assert.equal(data.inquiry.cargoProduct, 'Cebada Cervecera a Granel');
  assert.equal(data.inquiry.cargoQtyMt, 8500);
  assert.equal(data.inquiry.loadRateMtDay, 1500);
  assert.equal(data.inquiry.dischargeRateMtDay, 2000);
  assert.equal(data.inquiry.loadLaytimeTerms, 'SHINC');
  assert.equal(data.inquiry.dischargeLaytimeTerms, 'SHEX');
  assert.equal(data.inquiry.freightTerms, 'FIOST');
  assert.equal(data.inquiry.status, 'PENDING');
  assert.equal(data.inquiry.ownerResponse, null);
});

// ---------------------------------------------------------------------------
// 4. Strict Sanitization Armador -> Cargador (Zero-Leak)
// ---------------------------------------------------------------------------
test('4. GET /api/v1/charterer/inquiries returns sanitized owner responses without leaking emails, user IDs or internal costs', async (t) => {
  if (process.env.ALLOW_LIVE_DB_TESTS !== 'true') {
    t.skip('Skipping live Neon DB test (ALLOW_LIVE_DB_TESTS !== "true")');
    return;
  }
  // First, get inquiries for the demo charterer
  const inqReq = new Request('http://localhost/api/v1/charterer/inquiries', {
    headers: {
      'x-role': 'CHARTERER',
      'x-user-id': '33333333-3333-3333-3333-333333333333',
    },
  });
  const inqRes = await chartererHandler(inqReq, {});
  assert.equal(inqRes.status, 200);
  const inqData = await inqRes.json();
  assert.equal(inqData.success, true);
  assert.ok(Array.isArray(inqData.inquiries));
  assert.ok(inqData.inquiries.length > 0);

  const sample = inqData.inquiries[0];
  assert.ok(sample.id);
  assert.ok(sample.cargoProduct);
  assert.ok(sample.ownerName);
  assert.ok(sample.vesselSummary);

  // Let the armador quote this inquiry
  const quoteReq = new Request(`http://localhost/api/v1/owner/inquiries/${sample.id}/decision`, {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      'x-role': 'OWNER',
    },
    body: JSON.stringify({
      decision: 'QUOTED',
      quote_freight_usd: 135000,
      notes: 'Oferta en firme sujeta a stem confirmada.',
    }),
  });
  const quoteRes = await ownerInquiriesHandler(quoteReq, {});
  assert.equal(quoteRes.status, 200);

  // Re-fetch as charterer and verify Zero-Leak
  const checkReq = new Request('http://localhost/api/v1/charterer/inquiries', {
    headers: {
      'x-role': 'CHARTERER',
      'x-user-id': '33333333-3333-3333-3333-333333333333',
    },
  });
  const checkData = await (await chartererHandler(checkReq, {})).json();
  const quotedInq = checkData.inquiries.find((i) => i.id === sample.id);
  assert.ok(quotedInq);
  assert.equal(quotedInq.status, 'QUOTED');
  assert.ok(quotedInq.ownerResponse);
  assert.equal(quotedInq.ownerResponse.decision, 'QUOTED');
  assert.equal(quotedInq.ownerResponse.quoteFreightUsd, 135000);
  assert.equal(quotedInq.ownerResponse.notes, 'Oferta en firme sujeta a stem confirmada.');

  // Strict Zero-Leak checks
  assert.equal(quotedInq.ownerResponse.decidedByEmail, undefined);
  assert.equal(quotedInq.ownerResponse.decidedByUserId, undefined);
  assert.equal(quotedInq.vettingSnapshot, undefined);
  assert.equal(quotedInq.tceDailyUsd, undefined);
  assert.equal(quotedInq.bunkerCostUsd, undefined);
});

// ---------------------------------------------------------------------------
// 5. Live KYC Sync against DataBridge (Zero-Fake)
// ---------------------------------------------------------------------------
test('5. GET /api/v1/charterer/profile?refreshKyc=1 handles DataBridge sync safely without fake data', async (t) => {
  if (process.env.ALLOW_LIVE_DB_TESTS !== 'true') {
    t.skip('Skipping live Neon DB test (ALLOW_LIVE_DB_TESTS !== "true")');
    return;
  }
  const originalFetch = globalThis.fetch;
  try {
    // 5A: Upstream returns 404 Not Found -> synced: false, preserves DB
    globalThis.fetch = async () => new Response(JSON.stringify({ error: 'Company not found' }), { status: 404 });

    const req404 = new Request('http://localhost/api/v1/charterer/profile?refreshKyc=1', {
      headers: {
        'x-role': 'CHARTERER',
        'x-user-id': '33333333-3333-3333-3333-333333333333',
      },
    });
    const res404 = await chartererHandler(req404, {});
    assert.equal(res404.status, 200);
    const data404 = await res404.json();
    assert.equal(data404.success, true);
    assert.equal(data404.synced, false);
    assert.ok(data404.company.name);

    // 5B: Upstream returns valid 200 OK -> updates DB and returns synced: true
    globalThis.fetch = async () => new Response(JSON.stringify({
      trust: {
        legal_name: 'Glencore Agriculture B.V.',
        kyc_level: 2,
        kyc_status: 'VERIFIED_L2',
        valid_until: '2027-12-31',
      }
    }), { status: 200, headers: { 'Content-Type': 'application/json' } });

    const req200 = new Request('http://localhost/api/v1/charterer/profile?refreshKyc=1', {
      headers: {
        'x-role': 'CHARTERER',
        'x-user-id': '33333333-3333-3333-3333-333333333333',
      },
    });
    const res200 = await chartererHandler(req200, {});
    assert.equal(res200.status, 200);
    const data200 = await res200.json();
    assert.equal(data200.success, true);
    assert.equal(data200.synced, true);
    assert.equal(data200.company.kycLevel, 2);
    assert.equal(data200.company.kycStatus, 'VERIFIED_L2');
  } finally {
    globalThis.fetch = originalFetch;
  }
});

// ---------------------------------------------------------------------------
// 5b. GET /api/v1/charterer/profile for SUPER_ADMIN with org_type = 'ADMIN'
// ---------------------------------------------------------------------------
test('5b. GET /api/v1/charterer/profile returns 200 OK for SUPER_ADMIN with org_type = ADMIN without console errors', async (t) => {
  if (process.env.ALLOW_LIVE_DB_TESTS !== 'true') {
    t.skip('Skipping live Neon DB test (ALLOW_LIVE_DB_TESTS !== "true")');
    return;
  }
  const originalConsoleError = console.error;
  const errorLogs = [];
  console.error = (...args) => {
    errorLogs.push(args.join(' '));
    originalConsoleError(...args);
  };

  try {
    const adminReq = new Request('http://localhost/api/v1/charterer/profile', {
      headers: {
        'x-role': 'SUPER_ADMIN',
        'x-user-id': '11111111-1111-1111-1111-111111111111',
      },
    });
    const res = await chartererHandler(adminReq, {});
    assert.equal(res.status, 200, 'SUPER_ADMIN with org_type=ADMIN must receive 200 OK');
    const data = await res.json();
    assert.equal(data.success, true);
    assert.equal(data.company.orgType, 'ADMIN');
    assert.equal(data.company.id, authHelper.RDM_ADMIN_ORG_ID);
    assert.equal(errorLogs.length, 0, 'No console.error should be triggered');
  } finally {
    console.error = originalConsoleError;
  }
});

// ---------------------------------------------------------------------------
// 6. Frontend Components & index.html Integration Verification
// ---------------------------------------------------------------------------
test('6. ShipperPortalWorkspace.jsx and shipper-portal-entry.jsx define tabs, modals and upgrade hook', () => {
  assert.match(workspaceSource, /Mis Cargas & Respuestas/);
  assert.match(workspaceSource, /Mi Expediente KYC/);
  assert.match(workspaceSource, /data-upgrade-hook="charterer-plan-upgrade"/);
  assert.match(workspaceSource, /ShipperKycOnboardingModal/);
  assert.match(workspaceSource, /OwnerChartererTrustBadge/);
  assert.match(workspaceSource, /window\.isCharterer60Mode/);
  assert.match(workspaceSource, /window\.setCharterer60Mode/);
  assert.match(workspaceSource, /data-allow-charterer-60="true"/);
  assert.match(workspaceSource, /max-h-\[88vh\]/);
  assert.match(workspaceSource, /z-\[99980\]/);
  assert.match(workspaceSource, /overflow-y-auto flex-1/);

  // ShipperKycOnboardingModal allows interaction under Mode 60
  assert.match(kycModalSource, /data-allow-charterer-60="true"/);

  // Badge de cuenta y suscripción: distingue Suscripción Activa · Cargador PRO frente a Plan Publicación de Cargas y nunca expone 60 €/mes
  assert.match(workspaceSource, /Suscripción Activa · Cargador PRO/);
  assert.match(workspaceSource, /Plan Publicación de Cargas/);
  assert.doesNotMatch(workspaceSource, /planLabel\s*=\s*capabilities\.planLabel\s*\|\|\s*['"][^'"]*60\s*€\/mes/);

  assert.match(entrySource, /mountShipperPortalWorkspace/);
  assert.match(entrySource, /shipper-portal-root/);
  assert.match(entrySource, /ShipperPortalWorkspace/);
});

test('7. index.html configures view-shipper, tab button, entry script and AccessGuard blocking for Plan 60 €', () => {
  assert.match(indexHtmlSource, /id="view-shipper"/);
  assert.match(indexHtmlSource, /id="shipper-portal-root"/);
  assert.match(indexHtmlSource, /src="\.\/src\/shipper-portal-entry\.jsx"/);
  assert.match(indexHtmlSource, /tab-btn-shipper/);
  assert.match(indexHtmlSource, /dataset\.moduleId = 'SHIPPER'/);
  assert.match(indexHtmlSource, /PORTAL CARGADOR/);
  assert.match(indexHtmlSource, /switchTab\(['"]SHIPPER['"]\)/);

  // SeaCharterAccessGuard
  assert.match(indexHtmlSource, /window\.isCharterer60Mode\s*=/);
  assert.match(indexHtmlSource, /window\.setCharterer60Mode\s*=/);
  assert.match(indexHtmlSource, /window\.openPlanUpgradeModal\s*=/);
  assert.match(indexHtmlSource, /shipper:plan-upgrade-required/);
  assert.match(indexHtmlSource, /mode-charterer-60/);
  assert.match(indexHtmlSource, /applyCharterer60Startup/);
});

// ---------------------------------------------------------------------------
// 8. Operational Parameters Validation (Rates, Laytime & Freight Terms)
// ---------------------------------------------------------------------------
test('8. POST /api/v1/charterer/inquiries validates load/discharge rates and laytime/freight terms whitelist', async (t) => {
  if (process.env.ALLOW_LIVE_DB_TESTS !== 'true') {
    t.skip('Skipping live Neon DB test (ALLOW_LIVE_DB_TESTS !== "true")');
    return;
  }
  const basePayload = {
    cargo_product: 'Sulfato Amónico Granulado',
    cargo_qty_mt: 4200,
    pol_name: 'Avilés',
    pod_name: 'Antwerp',
    laycan_start: '2026-12-15',
    laycan_end: '2026-12-22',
  };

  // Missing load_rate_mt_day -> 400
  const noLoadRateRes = await chartererHandler(new Request('http://localhost/api/v1/charterer/inquiries', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', 'x-role': 'CHARTERER', 'x-user-id': '33333333-3333-3333-3333-333333333333' },
    body: JSON.stringify({ ...basePayload, discharge_rate_mt_day: 2000 }),
  }), {});
  assert.equal(noLoadRateRes.status, 400);
  const noLoadRateData = await noLoadRateRes.json();
  assert.match(noLoadRateData.error, /load_rate_mt_day|ritmo de carga/i);

  // Non-positive discharge_rate_mt_day -> 400
  const negDischRes = await chartererHandler(new Request('http://localhost/api/v1/charterer/inquiries', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', 'x-role': 'CHARTERER', 'x-user-id': '33333333-3333-3333-3333-333333333333' },
    body: JSON.stringify({ ...basePayload, load_rate_mt_day: 1500, discharge_rate_mt_day: 0 }),
  }), {});
  assert.equal(negDischRes.status, 400);

  // Invalid laytime terms -> 400
  const badLaytimeRes = await chartererHandler(new Request('http://localhost/api/v1/charterer/inquiries', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', 'x-role': 'CHARTERER', 'x-user-id': '33333333-3333-3333-3333-333333333333' },
    body: JSON.stringify({ ...basePayload, load_rate_mt_day: 1500, discharge_rate_mt_day: 2000, load_laytime_terms: 'INVALID_TERMS' }),
  }), {});
  assert.equal(badLaytimeRes.status, 400);
  const badLaytimeData = await badLaytimeRes.json();
  assert.match(badLaytimeData.error, /load_laytime_terms|plancha/i);

  // Invalid freight terms -> 400
  const badFreightRes = await chartererHandler(new Request('http://localhost/api/v1/charterer/inquiries', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', 'x-role': 'CHARTERER', 'x-user-id': '33333333-3333-3333-3333-333333333333' },
    body: JSON.stringify({ ...basePayload, load_rate_mt_day: 1500, discharge_rate_mt_day: 2000, freight_terms: 'INVALID_FREIGHT' }),
  }), {});
  assert.equal(badFreightRes.status, 400);
  const badFreightData = await badFreightRes.json();
  assert.match(badFreightData.error, /freight_terms|flete/i);

  if (process.env.ALLOW_LIVE_DB_TESTS !== 'true') {
    console.log('[SAFETY_GUARD] Skipping live database insert in test 8 (ALLOW_LIVE_DB_TESTS !== "true")');
    return;
  }

  // Valid with custom terms (WWD SHEX, FHEX UU, FILO) -> 201
  const validCustomRes = await chartererHandler(new Request('http://localhost/api/v1/charterer/inquiries', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', 'x-role': 'CHARTERER', 'x-user-id': '33333333-3333-3333-3333-333333333333' },
    body: JSON.stringify({
      ...basePayload,
      load_rate_mt_day: 2500,
      discharge_rate_mt_day: 1800,
      load_laytime_terms: 'WWD SHEX',
      discharge_laytime_terms: 'FHEX UU',
      freight_terms: 'FILO',
    }),
  }), {});
  assert.equal(validCustomRes.status, 201);
  const validCustomData = await validCustomRes.json();
  assert.equal(validCustomData.inquiry.loadRateMtDay, 2500);
  assert.equal(validCustomData.inquiry.dischargeRateMtDay, 1800);
  assert.equal(validCustomData.inquiry.loadLaytimeTerms, 'WWD SHEX');
  assert.equal(validCustomData.inquiry.dischargeLaytimeTerms, 'FHEX UU');
  assert.equal(validCustomData.inquiry.freightTerms, 'FILO');
});

// ---------------------------------------------------------------------------
// 9. Operational Parameters Exposure in GET charterer and GET owner inquiries
// ---------------------------------------------------------------------------
test('9. GET /api/v1/charterer/inquiries and GET /api/v1/owner/inquiries return the 5 operational fields', async (t) => {
  if (process.env.ALLOW_LIVE_DB_TESTS !== 'true') {
    t.skip('Skipping live Neon DB test (ALLOW_LIVE_DB_TESTS !== "true")');
    return;
  }
  // Charterer inquiries
  const charRes = await chartererHandler(new Request('http://localhost/api/v1/charterer/inquiries', {
    headers: { 'x-role': 'CHARTERER', 'x-user-id': '33333333-3333-3333-3333-333333333333' },
  }), {});
  assert.equal(charRes.status, 200);
  const charData = await charRes.json();
  assert.ok(charData.inquiries.length > 0);
  const sampleChar = charData.inquiries[0];
  assert.ok(sampleChar.loadRateMtDay !== undefined);
  assert.ok(sampleChar.dischargeRateMtDay !== undefined);
  assert.ok(sampleChar.loadLaytimeTerms !== undefined);
  assert.ok(sampleChar.dischargeLaytimeTerms !== undefined);
  assert.ok(sampleChar.freightTerms !== undefined);

  // Owner inquiries
  const ownerRes = await ownerInquiriesHandler(new Request('http://localhost/api/v1/owner/inquiries', {
    headers: { 'x-role': 'OWNER' },
  }), {});
  assert.equal(ownerRes.status, 200);
  const ownerData = await ownerRes.json();
  assert.ok(ownerData.inquiries.length > 0);
  const sampleOwner = ownerData.inquiries[0];
  assert.ok(sampleOwner.loadRateMtDay !== undefined);
  assert.ok(sampleOwner.dischargeRateMtDay !== undefined);
  assert.ok(sampleOwner.loadLaytimeTerms !== undefined);
  assert.ok(sampleOwner.dischargeLaytimeTerms !== undefined);
  assert.ok(sampleOwner.freightTerms !== undefined);
});

// ---------------------------------------------------------------------------
// 10. Frontend Components contain Operational Terms in Owner & Shipper Portals
// ---------------------------------------------------------------------------
test('10. OwnerPortalWorkspace and ShipperPortalWorkspace handle operational parameters', () => {
  const ownerWorkspaceSource = readFileSync(new URL('../src/components/OwnerPortalWorkspace.jsx', import.meta.url), 'utf8');

  // Shipper portal fields and terms
  assert.match(workspaceSource, /loadRateMtDay/);
  assert.match(workspaceSource, /dischargeRateMtDay/);
  assert.match(workspaceSource, /loadLaytimeTerms/);
  assert.match(workspaceSource, /dischargeLaytimeTerms/);
  assert.match(workspaceSource, /freightTerms/);
  assert.match(workspaceSource, /ALLOWED_LAYTIME_TERMS/);
  assert.match(workspaceSource, /ALLOWED_FREIGHT_TERMS/);

  // Owner portal injection into Cerebro and UI badges
  assert.match(ownerWorkspaceSource, /loadRateMtDay/);
  assert.match(ownerWorkspaceSource, /dischargeRateMtDay/);
  assert.match(ownerWorkspaceSource, /loadLaytimeTerms/);
  assert.match(ownerWorkspaceSource, /dischargeLaytimeTerms/);
  assert.match(ownerWorkspaceSource, /freightTerms/);
  assert.match(ownerWorkspaceSource, /Condiciones:/);
});

// ---------------------------------------------------------------------------
// 11. Declaración de Carga Activa, Selector de Mandato y Alerta Previa en UI
// ---------------------------------------------------------------------------
test('11. ShipperPortalWorkspace and OwnerPortalWorkspace enforce Active Cargo, Mandate Alert and Zero-Leak confidentiality', () => {
  const currentWorkspaceSource = readFileSync(new URL('../src/components/ShipperPortalWorkspace.jsx', import.meta.url), 'utf8');
  const currentOwnerSource = readFileSync(new URL('../src/components/OwnerPortalWorkspace.jsx', import.meta.url), 'utf8');

  // 1. Control de Carga Activa obligatorio con subtítulo explicativo
  assert.match(currentWorkspaceSource, /isActiveCargo/);
  assert.match(currentWorkspaceSource, /Confirmo que esta es una Carga Activa en firme \(no un tanteo de precio\)/);
  assert.match(currentWorkspaceSource, /Los tanteos de mercado deben hacerse en la Calculadora/);

  // 2. Selector de rol de fletador/cargador (Principal vs Broker)
  assert.match(currentWorkspaceSource, /shipperRole/);
  assert.match(currentWorkspaceSource, /PRINCIPAL/);
  assert.match(currentWorkspaceSource, /Principal Directo \(Comprador \/ Vendedor\)/);
  assert.match(currentWorkspaceSource, /BROKER_MANDATE/);
  assert.match(currentWorkspaceSource, /Broker con Mandato Directo/);

  // 3. Adjunto de prueba documental confidencial
  assert.match(currentWorkspaceSource, /mandateProofFile/);
  assert.match(currentWorkspaceSource, /\.pdf,\.jpg,\.jpeg,\.png/);
  assert.match(currentWorkspaceSource, /Sube mandato, contrato de venta o LOI \(PDF\/JPG\/PNG, máx\. 3 MB\)/);

  // 4. Laycan deja de mostrar (OPCIONAL) y se recomienda para cargas activas
  assert.doesNotMatch(currentWorkspaceSource, /Laycan Inicio \(opcional\)/i);
  assert.doesNotMatch(currentWorkspaceSource, /Laycan Fin \(opcional\)/i);
  assert.match(currentWorkspaceSource, /Laycan Inicio \(Recomendado para carga activa\)/i);
  assert.match(currentWorkspaceSource, /Laycan Fin \(Recomendado para carga activa\)/i);

  // 5. Alerta disuasoria destacada previa a publicar sin prueba documental con aviso de bloqueo
  assert.match(currentWorkspaceSource, /showUnverifiedWarning/);
  assert.match(currentWorkspaceSource, /PUBLICACIÓN SIN VERIFICAR: No has adjuntado prueba documental de Principal directo ni de Broker con mandato/);
  assert.match(currentWorkspaceSource, /rechazarán cotizar tu solicitud y podrán bloquearte de forma permanente/);
  assert.match(currentWorkspaceSource, /Adjuntar prueba ahora/);
  assert.match(currentWorkspaceSource, /Publicar sin verificar bajo mi responsabilidad/);

  // 6. Tarjetas de Mis Cargas & Respuestas
  assert.match(currentWorkspaceSource, /Carga Activa · Prueba Adjunta/);
  assert.match(currentWorkspaceSource, /Sin verificar · Riesgo de bloqueo/);
  assert.match(currentWorkspaceSource, /Adjuntar prueba/);
  assert.match(currentWorkspaceSource, /Carga Activa/);

  // 7. Portal del Armador (OwnerPortalWorkspace.jsx)
  assert.match(currentOwnerSource, /ALARMA: PUBLICACIÓN SIN VERIFICAR — Sin prueba de Principal ni mandato de Broker\. Riesgo de tanteo de precio\./);
  assert.match(currentOwnerSource, /Carga Activa Verificada ·/);
  assert.match(currentOwnerSource, /Bloquear cargador/);
  assert.match(currentOwnerSource, /¿Bloquear permanentemente a/);
  assert.match(currentOwnerSource, /Bloqueados/);
  assert.match(currentOwnerSource, /seacharter_owner_blocked_shippers/);
  assert.match(currentOwnerSource, /Desbloquear/);

  // Protección estricta: OwnerPortalWorkspace NUNCA expone el archivo confidencial ni su nombre
  assert.doesNotMatch(currentOwnerSource, /mandateProofName/);
  assert.doesNotMatch(currentOwnerSource, /mandateProofFile/);
  assert.doesNotMatch(currentOwnerSource, /mandate_proof_name/);

  // 8. Fondo oscuro petróleo #0B3040 en ShipperPortalWorkspace.jsx
  assert.match(currentWorkspaceSource, /#0B3040/);

  // 9. Botones compactos con whitespace-nowrap en pies de ambos portales
  assert.match(currentWorkspaceSource, /whitespace-nowrap/);
  assert.match(currentOwnerSource, /whitespace-nowrap/);

  // 10. Paneles laterales en MAYÚSCULAS en ShipperPortalWorkspace.jsx
  assert.match(currentWorkspaceSource, /PROTOCOLO ZERO-LEAK · PRUEBA CONFIDENCIAL/);
  assert.match(currentWorkspaceSource, /PUEDES TACHAR PRECIOS Y DATOS DE TU COMPRADOR ANTES DE ADJUNTAR EL DOCUMENTO/);
  assert.match(currentWorkspaceSource, /LOS ARMADORES VERIFICADOS SOLO PUEDEN INSPECCIONAR TU DOCUMENTO CENSURADO DENTRO DE UN VISOR PROTEGIDO CON MARCA DE AGUA Y SIN DESCARGA DIRECTA/);
  assert.match(currentWorkspaceSource, /ESTE FILTRO JUEGA A TU FAVOR: CON LA BOLSA LIBRE DE CURIOSOS, LOS ARMADORES PRIORIZAN TU SOLICITUD Y RESPONDEN ANTES CON MEJORES FLETES/);
  assert.match(currentWorkspaceSource, /TU OPERACIÓN NO SE QUEMA EN EL MERCADO/);
  assert.match(currentWorkspaceSource, /ESTO NO ES UN TABLÓN PÚBLICO ABIERTO: TUS SOLICITUDES CIRCULAN SOLO EN UN ENTORNO CERRADO DE ARMADORES VERIFICADOS/);
  assert.match(currentWorkspaceSource, /TUS RUTAS, HISTORIAL Y DOCUMENTACIÓN OPERAN BAJO AISLAMIENTO ESTRICTO DE CUENTA Y TRAZABILIDAD REAL DE SEGURIDAD/);

  // 11. Paneles laterales en MAYÚSCULAS en OwnerPortalWorkspace.jsx
  assert.match(currentOwnerSource, /CONTROL DE CARGAS REALES/);
  assert.match(currentOwnerSource, /CADA SOLICITUD INDICA SI EL CARGADOR ES PRINCIPAL DIRECTO O BROKER CON MANDATO Y SI HA ADJUNTADO PRUEBA DOCUMENTAL/);
  assert.match(currentOwnerSource, /LAS PUBLICACIONES SIN RESPALDO ENTRAN SEÑALADAS CON ALARMA DE PUBLICACIÓN SIN VERIFICAR/);
  assert.match(currentOwnerSource, /PROTECCIÓN FRENTE A TANTEOS DE PRECIO/);
  assert.match(currentOwnerSource, /PUEDES BLOQUEAR DE FORMA PERMANENTE A CUALQUIER CARGADOR SIN PRUEBA O REINCIDENTE PARA NO VOLVER A VER SUS SOLICITUDES/);
  assert.match(currentOwnerSource, /TUS COSTES INTERNOS, OPEX, BREAK-EVEN Y COTIZACIONES OPERAN BAJO AISLAMIENTO ESTRICTO DE CUENTA/);
});

// ---------------------------------------------------------------------------
// 12. Backend Persistence & Zero-Leak Isolation for Active Cargo & Mandate Proof
// ---------------------------------------------------------------------------
test('12. Backend persists active cargo, role, verification status and protects confidential proof from owner', async () => {
  if (process.env.ALLOW_LIVE_DB_TESTS !== 'true') {
    console.log('[SAFETY_GUARD] Skipping live database insert in test 12 (ALLOW_LIVE_DB_TESTS !== "true")');
    return;
  }
  // A. Publicar con prueba documental -> PROOF_ATTACHED
  const verifiedPostRes = await chartererHandler(new Request('http://localhost/api/v1/charterer/inquiries', {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      'x-role': 'CHARTERER',
      'x-user-id': '33333333-3333-3333-3333-333333333333',
    },
    body: JSON.stringify({
      cargo_product: 'Maíz a Granel Certificado',
      cargo_qty_mt: 12000,
      pol_name: 'Constanta',
      pod_name: 'Cartagena',
      laycan_start: '2026-12-24',
      laycan_end: '2026-12-30',
      load_rate_mt_day: 3000,
      discharge_rate_mt_day: 2500,
      load_laytime_terms: 'SHINC',
      discharge_laytime_terms: 'SHINC',
      freight_terms: 'FIOST',
      is_active_cargo: true,
      shipper_role: 'PRINCIPAL',
      mandate_proof_data: 'data:application/pdf;base64,JVBERi0xLjQKJcTl8uXrCjEgMCBvYmoKPDwgL1R5cGUgL0NhdGFsb2cgL1BhZ2VzIDIgMCBSID4+CmVuZG9iago=',
      mandate_proof_name: 'contrato_compraventa_confidencial.pdf',
      verification_status: 'PROOF_ATTACHED',
    }),
  }), {});
  assert.equal(verifiedPostRes.status, 201);
  const verifiedData = await verifiedPostRes.json();
  assert.equal(verifiedData.success, true);
  assert.equal(verifiedData.inquiry.isActiveCargo, true);
  assert.equal(verifiedData.inquiry.shipperRole, 'PRINCIPAL');
  assert.equal(verifiedData.inquiry.verificationStatus, 'PROOF_ATTACHED');
  assert.equal(verifiedData.inquiry.mandateProofName, 'contrato_compraventa_confidencial.pdf');
  const inquiryId = verifiedData.inquiryId;

  // B. GET /api/v1/charterer/inquiries retorna los campos para el cargador
  const charRes = await chartererHandler(new Request('http://localhost/api/v1/charterer/inquiries', {
    headers: {
      'x-role': 'CHARTERER',
      'x-user-id': '33333333-3333-3333-3333-333333333333',
    },
  }), {});
  assert.equal(charRes.status, 200);
  const charData = await charRes.json();
  const charInq = charData.inquiries.find((i) => i.id === inquiryId);
  assert.ok(charInq);
  assert.equal(charInq.isActiveCargo, true);
  assert.equal(charInq.shipperRole, 'PRINCIPAL');
  assert.equal(charInq.verificationStatus, 'PROOF_ATTACHED');
  assert.equal(charInq.mandateProofName, 'contrato_compraventa_confidencial.pdf');

  // C. GET /api/v1/owner/inquiries para el armador:
  // Muestra rol e insignia pero NUNCA expone mandateProofName ni el archivo confidencial
  const ownerRes = await ownerInquiriesHandler(new Request('http://localhost/api/v1/owner/inquiries', {
    headers: { 'x-role': 'OWNER' },
  }), {});
  assert.equal(ownerRes.status, 200);
  const ownerData = await ownerRes.json();
  const ownerInq = ownerData.inquiries.find((i) => i.id === inquiryId);
  assert.ok(ownerInq);
  assert.equal(ownerInq.isActiveCargo, true);
  assert.equal(ownerInq.shipperRole, 'PRINCIPAL');
  assert.equal(ownerInq.verificationStatus, 'PROOF_ATTACHED');
  assert.equal(ownerInq.hasMandateProof, true);
  // Estricto Zero-Leak: mandate_proof_data NUNCA se expone en el listado
  assert.equal(ownerInq.mandate_proof_data, undefined);
  assert.equal(ownerInq.mandateProofData, undefined);
  assert.equal(ownerInq.vettingSnapshot?.mandate_proof_data, undefined);
  assert.equal(ownerInq.vettingSnapshot?.mandateProofData, undefined);

  // D. PATCH /api/v1/charterer/inquiries/:id actualiza estado de carga activa a posteriori
  const patchRes = await chartererHandler(new Request(`http://localhost/api/v1/charterer/inquiries/${inquiryId}`, {
    method: 'PATCH',
    headers: {
      'Content-Type': 'application/json',
      'x-role': 'CHARTERER',
      'x-user-id': '33333333-3333-3333-3333-333333333333',
    },
    body: JSON.stringify({
      is_active_cargo: false,
      shipper_role: 'BROKER_MANDATE',
    }),
  }), {});
  assert.equal(patchRes.status, 200);
  const patchData = await patchRes.json();
  assert.equal(patchData.success, true);
  assert.equal(patchData.inquiry.isActiveCargo, false);
  assert.equal(patchData.inquiry.shipperRole, 'BROKER_MANDATE');
});

// ---------------------------------------------------------------------------
// 13. Auto-Sync and Anti-Cache Verification for Owner & Shipper Portals
// ---------------------------------------------------------------------------
test('13. Endpoints return Cache-Control: no-store and components sync via seacharter:inquiries-updated', async (t) => {
  if (process.env.ALLOW_LIVE_DB_TESTS !== 'true') {
    t.skip('Skipping live Neon DB test (ALLOW_LIVE_DB_TESTS !== "true")');
    return;
  }
  const currentOwnerSource = readFileSync(new URL('../src/components/OwnerPortalWorkspace.jsx', import.meta.url), 'utf8');
  const currentShipperSource = readFileSync(new URL('../src/components/ShipperPortalWorkspace.jsx', import.meta.url), 'utf8');
  const currentKycModalSource = readFileSync(new URL('../src/components/ShipperKycOnboardingModal.jsx', import.meta.url), 'utf8');

  // 1. netlify/functions/owner-inquiries.ts returns Cache-Control: no-store, no-cache, must-revalidate, proxy-revalidate
  const ownerRes = await ownerInquiriesHandler(new Request('http://localhost/api/v1/owner/inquiries', {
    headers: { 'x-role': 'OWNER' },
  }), {});
  assert.equal(ownerRes.status, 200);
  const ownerCacheControl = ownerRes.headers.get('cache-control') || '';
  assert.match(ownerCacheControl, /no-store/);
  assert.match(ownerCacheControl, /no-cache/);
  assert.match(ownerCacheControl, /must-revalidate/);
  assert.equal(ownerRes.headers.get('pragma'), 'no-cache');
  assert.equal(ownerRes.headers.get('expires'), '0');

  // Charterer inquiries also returns anti-cache headers
  const charRes = await chartererHandler(new Request('http://localhost/api/v1/charterer/inquiries', {
    headers: { 'x-role': 'CHARTERER', 'x-user-id': '33333333-3333-3333-3333-333333333333' },
  }), {});
  assert.equal(charRes.status, 200);
  const charCacheControl = charRes.headers.get('cache-control') || '';
  assert.match(charCacheControl, /no-store/);
  assert.equal(charRes.headers.get('pragma'), 'no-cache');
  assert.equal(charRes.headers.get('expires'), '0');

  // 2. ShipperPortalWorkspace.jsx and ShipperKycOnboardingModal.jsx emit seacharter:inquiries-updated and broadcast
  assert.match(currentShipperSource, /seacharter:inquiries-updated/);
  assert.match(currentShipperSource, /seacharter_inquiries_sync/);
  assert.match(currentKycModalSource, /seacharter:inquiries-updated/);
  assert.match(currentKycModalSource, /seacharter_inquiries_sync/);

  // 3. OwnerPortalWorkspace.jsx listens to seacharter:inquiries-updated and BroadcastChannel, uses cache: 'no-store' & _ts, and handles refresh button
  assert.match(currentOwnerSource, /seacharter:inquiries-updated/);
  assert.match(currentOwnerSource, /seacharter_inquiries_sync/);
  assert.match(currentOwnerSource, /cache:\s*'no-store'/);
  assert.match(currentOwnerSource, /_ts=\$\{Date\.now\(\)\}|_ts=\$\{ts\}/);
  assert.match(currentOwnerSource, /isRefreshing/);
  assert.match(currentOwnerSource, /owner-refresh-btn|animate-spin/);
  assert.match(currentOwnerSource, /reloadInquiriesSilently/);
  assert.match(currentOwnerSource, /activeTab === 'vetting'/);
  assert.match(currentOwnerSource, /navigation:view-change/);
});

// ---------------------------------------------------------------------------
// 14. Historial de Recaps en Portal Cargador y sanitización Zero-Leak
// ---------------------------------------------------------------------------
test('14. Historial de Recaps en Portal Cargador: pestaña solo lectura, sanitización Zero-Leak y fallback local', async () => {
  const currentShipperSource = readFileSync(new URL('../src/components/ShipperPortalWorkspace.jsx', import.meta.url), 'utf8');

  // 1. Pestaña y navegación (sin duplicados)
  assert.match(currentShipperSource, /Historial de Recaps/, 'Debe existir la pestaña Historial de Recaps en el portal del cargador');
  assert.match(currentShipperSource, /activeTab === 'recaps'/, 'Debe renderizar la sección para activeTab === recaps');
  assert.match(currentShipperSource, /recapsList/, 'Debe gestionar el estado recapsList');

  // Comprobación estricta de ausencia de renders duplicados
  const tabBlockMatches = (currentShipperSource.match(/\{activeTab === 'recaps' && \(/g) || []).length;
  assert.equal(tabBlockMatches, 1, 'Debe existir un ÚNICO bloque {activeTab === "recaps" && ( en ShipperPortalWorkspace.jsx');

  const indexSource = readFileSync(new URL('../index.html', import.meta.url), 'utf8');
  assert.match(indexSource, /shipper-nav-btn/, 'Debe existir la construcción de botones shipper-nav-btn en el sidebar de index.html');
  assert.match(currentShipperSource, /seacharter:shipper-section-change/, 'Debe sincronizar activeTab mediante evento seacharter:shipper-section-change');

  // 2. Integración y fallback local
  assert.match(currentShipperSource, /getLocalBrokerRecaps/, 'Debe importar y usar getLocalBrokerRecaps como fallback');
  assert.match(currentShipperSource, /filterRecapForRole/, 'Debe invocar filterRecapForRole para asegurar que no haya fugas');

  // 3. netlify/functions/charterer-portal.ts sanitiza recaps sin comisiones ni notas privadas
  const testRecapRaw = {
    id: 'recap-test-01',
    fixture_id: 'FX-8899',
    mode: 'final',
    load_port: 'VALENCIA',
    discharge_port: 'CASABLANCA',
    cargo_type: 'Fertilizantes',
    quantity_mt: 8000,
    freight_rate_usd: 28.5,
    commission_pct: 1.25,
    estimated_comm_usd: 2850,
    notes: '[INTERNAL_NOTE: Broker target comm $2,850]',
    recap_text: `FIXTURE RECAP (ON SUBS)
1. MAIN TERMS & PARTIES:
   - CHARTERERS: Fertilizantes del Este S.A. | Email: chartering@fertilizantes.com | Tel: +34 961 000 000
   - OWNERS / DISPONENT OWNERS: Naviera del Mediterráneo | Email: armador@naviera.com | Tel: +34 912 000 000
   - BROKER: Mesa Bróker SeaCharter Core PRO

6. BROKERAGE COMMISSION:
   - COMMISSION: 1.25% total address/brokerage commission payable by Owners.

[INTERNAL_NOTE: Margen confidencial del bróker]
8. SUBJECTS STATUS:
   - Subjects lifted / Confirmed clean.`,
  };

  const chartererModule = loadTs('./netlify/functions/charterer-portal.ts');
  assert.equal(typeof chartererModule.sanitizeRecapForPortal, 'function', 'charterer-portal.ts debe exportar sanitizeRecapForPortal');

  const sanitizedForCharterer = chartererModule.sanitizeRecapForPortal(testRecapRaw, 'charterer');
  assert.equal(sanitizedForCharterer.commission_pct, undefined, 'commission_pct debe estar indefinido para el cargador');
  assert.equal(sanitizedForCharterer.estimated_comm_usd, undefined, 'estimated_comm_usd no debe existir');
  assert.equal(sanitizedForCharterer.notes, undefined, 'notes privadas no deben existir');
  assert.doesNotMatch(sanitizedForCharterer.recap_text, /1\.25% total address\/brokerage commission/, 'No debe figurar la comisión');
  assert.doesNotMatch(sanitizedForCharterer.recap_text, /INTERNAL_NOTE/, 'No debe figurar nota interna');
  assert.doesNotMatch(sanitizedForCharterer.recap_text, /armador@naviera\.com/, 'No debe filtrarse el email del armador al cargador');
  assert.match(sanitizedForCharterer.recap_text, /Fertilizantes del Este S\.A\./, 'Debe conservar la identidad del cargador');
});

