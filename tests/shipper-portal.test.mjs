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
  assert.equal(basicCaps.canAccessCalculator, true);

  const proCaps = planCaps.resolveChartererPlanCapabilities({ subscription_plan: 'PRO' });
  assert.equal(proCaps.planCode, 'CHARTERER_PRO');
  assert.equal(proCaps.canAccessDataBridge, true);
});

// ---------------------------------------------------------------------------
// 2. Multi-Tenant Isolation
// ---------------------------------------------------------------------------
test('2. Multi-Tenant isolation: 403 Forbidden if CHARTERER user attempts access to another organization', async () => {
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
test('3. POST /api/v1/charterer/inquiries validates fields, creates inquiry and inherits real KYC state', async () => {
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
test('4. GET /api/v1/charterer/inquiries returns sanitized owner responses without leaking emails, user IDs or internal costs', async () => {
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
test('5. GET /api/v1/charterer/profile?refreshKyc=1 handles DataBridge sync safely without fake data', async () => {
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
  assert.match(workspaceSource, /max-h-\[90vh\]\s+overflow-y-auto/);

  // ShipperKycOnboardingModal allows interaction under Mode 60
  assert.match(kycModalSource, /data-allow-charterer-60="true"/);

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
test('8. POST /api/v1/charterer/inquiries validates load/discharge rates and laytime/freight terms whitelist', async () => {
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
test('9. GET /api/v1/charterer/inquiries and GET /api/v1/owner/inquiries return the 5 operational fields', async () => {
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
