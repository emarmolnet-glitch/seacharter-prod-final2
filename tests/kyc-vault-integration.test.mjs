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

const proxyHandler = loadTs('./netlify/functions/databridge-proxy.ts').default;
const onboardingHandler = loadTs('./netlify/functions/charterer-kyc-onboarding.ts').default;
const inquiriesHandler = loadTs('./netlify/functions/owner-inquiries.ts').default;
const authHelper = loadTs('./netlify/functions/_shared/owner-auth-helper.ts');
const dbIndex = loadTs('./db/index.ts');

test('1. databridge-proxy.ts blocks administrative, review and document KYC endpoints with 403 Forbidden', async () => {
  // Test blocked document download
  const reqDoc = new Request('http://localhost:8889/api/databridge/kyc/documents/1/download', {
    method: 'GET',
  });
  const resDoc = await proxyHandler(reqDoc);
  assert.equal(resDoc.status, 403);
  const jsonDoc = await resDoc.json();
  assert.equal(jsonDoc.success, false);
  assert.match(jsonDoc.error, /403/);

  // Test blocked review endpoint
  const reqReview = new Request('http://localhost:8889/api/databridge/kyc/review/1', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ decision: 'APPROVE' }),
  });
  const resReview = await proxyHandler(reqReview);
  assert.equal(resReview.status, 403);

  // Test blocked company endpoint
  const reqComp = new Request('http://localhost:8889/api/databridge/kyc/company/42', {
    method: 'GET',
  });
  const resComp = await proxyHandler(reqComp);
  assert.equal(resComp.status, 403);

  // Test blocked generic proxy onboarding
  const reqOnb = new Request('http://localhost:8889/api/databridge/kyc/onboarding', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ legal_name: 'Test' }),
  });
  const resOnb = await proxyHandler(reqOnb);
  assert.equal(resOnb.status, 403);
});

test('2. databridge-proxy.ts allows safe Zero-Leak endpoints (owner-trust and lookup)', async () => {
  // Safe owner-trust should NOT return 403 (it attempts upstream fetch)
  const reqTrust = new Request('http://localhost:8889/api/databridge/kyc/owner-trust?company_id=10', {
    method: 'GET',
  });
  const resTrust = await proxyHandler(reqTrust);
  assert.notEqual(resTrust.status, 403);

  // Safe lookup should NOT return 403
  const reqLookup = new Request('http://localhost:8889/api/databridge/kyc/lookup?q=Glencore', {
    method: 'GET',
  });
  const resLookup = await proxyHandler(reqLookup);
  assert.notEqual(resLookup.status, 403);
});

test('3. charterer-kyc-onboarding validates mandatory fields and file sizes', async () => {
  // Missing legal_name
  const req1 = new Request('http://localhost:8889/api/v1/charterer/kyc-onboarding', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({
      tax_id_vat: 'ESB12345678',
      country_code: 'ES',
      contact_email: 'test@empresa.com',
    }),
  });
  const res1 = await onboardingHandler(req1, {});
  assert.equal(res1.status, 400);

  // Invalid country code (not ISO-2)
  const req2 = new Request('http://localhost:8889/api/v1/charterer/kyc-onboarding', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({
      legal_name: 'Empresa Test SL',
      tax_id_vat: 'ESB12345678',
      country_code: 'ESP',
      contact_email: 'test@empresa.com',
    }),
  });
  const res2 = await onboardingHandler(req2, {});
  assert.equal(res2.status, 400);

  // Invalid file type
  const req3 = new Request('http://localhost:8889/api/v1/charterer/kyc-onboarding', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({
      legal_name: 'Empresa Test SL',
      tax_id_vat: 'ESB12345678',
      country_code: 'ES',
      contact_email: 'test@empresa.com',
      documents: [{
        document_type: 'INVALID_DOC_TYPE',
        mime_type: 'application/pdf',
        base64: 'dGVzdA==',
      }],
    }),
  });
  const res3 = await onboardingHandler(req3, {});
  assert.equal(res3.status, 400);

  // File size exceeding 1.5MB
  const largeBase64 = 'A'.repeat(2.2 * 1024 * 1024); // ~1.65 MB
  const req4 = new Request('http://localhost:8889/api/v1/charterer/kyc-onboarding', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({
      legal_name: 'Empresa Test SL',
      tax_id_vat: 'ESB12345678',
      country_code: 'ES',
      contact_email: 'test@empresa.com',
      documents: [{
        document_type: 'INCORPORATION_DEED',
        mime_type: 'application/pdf',
        base64: largeBase64,
      }],
    }),
  });
  const res4 = await onboardingHandler(req4, {});
  assert.equal(res4.status, 413);
});

test('4. charterer-kyc-onboarding handles real DataBridge responses, strict PENDING_REVIEW and 502 failures', async (t) => {
  if (process.env.ALLOW_LIVE_DB_TESTS !== 'true') {
    t.skip('Skipping live Neon DB test (ALLOW_LIVE_DB_TESTS !== "true")');
    return;
  }
  const pool = dbIndex.getPool();
  await authHelper.ensureSeedData(pool);
  const originalFetch = globalThis.fetch;

  try {
    // (a) DataBridge responds PENDING_REVIEW (kyc_level: 0) -> SeaCharter must NOT auto-approve Level 2 nor SANCIONES_CLEAR
    globalThis.fetch = async (url, opts) => {
      if (String(url).includes('/api/kyc/onboarding')) {
        return new Response(JSON.stringify({
          success: true,
          company_id: 8820,
          kyc_level: 0,
          kyc_status: 'PENDING_REVIEW',
          valid_until: null,
        }), { status: 200, headers: { 'Content-Type': 'application/json' } });
      }
      return originalFetch(url, opts);
    };

    const testVat = `TEST_VAT_PENDING_${Date.now()}`;
    const req = new Request('http://localhost:8889/api/v1/charterer/kyc-onboarding', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        legal_name: 'Marítima del Norte Trade SL',
        tax_id_vat: testVat,
        country_code: 'ES',
        fiscal_address: 'Paseo de la Castellana 120, Madrid',
        contact_email: 'chartering@maritimanorte.es',
        documents: [
          { document_type: 'INCORPORATION_DEED', mime_type: 'application/pdf', base64: 'JVBERi0xLjQK' },
          { document_type: 'TAX_ID_CERT', mime_type: 'application/pdf', base64: 'JVBERi0xLjQK' },
          { document_type: 'LEGAL_REP_ID', mime_type: 'application/pdf', base64: 'JVBERi0xLjQK' },
        ],
        inquiry: {
          cargo_product: 'Cebada maltera (Barley bulk)',
          cargo_qty_mt: 8200,
          pol_name: 'Santander',
          pod_name: 'Rotterdam',
          laycan_start: '2026-12-15',
          laycan_end: '2026-12-22',
        },
      }),
    });

    const res = await onboardingHandler(req, {});
    assert.equal(res.status, 200);

    const data = await res.json();
    assert.equal(data.success, true);
    assert.ok(data.company);
    assert.equal(data.company.taxIdVat, testVat);
    assert.equal(data.company.databridgeCompanyId, 8820);
    assert.equal(data.company.kycLevel, 0);
    assert.equal(data.company.kycStatus, 'PENDING_REVIEW');
    assert.equal(data.company.kycValidUntil, null);
    assert.ok(data.inquiryId);

    // Zero-Leak verification: ensure no base64, storage_key, or sensitive binaries are returned
    assert.equal(data.company.storage_key, undefined);
    assert.equal(data.company.base64, undefined);
    assert.equal(data.documents, undefined);

    // Check database persistence (vetting_status must be PENDING, NOT VERIFIED)
    const orgCheck = await pool.query('SELECT * FROM organizations WHERE tax_id_vat = $1;', [testVat]);
    assert.equal(orgCheck.rows.length, 1);
    assert.equal(orgCheck.rows[0].kyc_level, 0);
    assert.equal(orgCheck.rows[0].kyc_status, 'PENDING_REVIEW');
    assert.equal(orgCheck.rows[0].vetting_status, 'PENDING');
    assert.equal(orgCheck.rows[0].databridge_company_id, 8820);

    const inqCheck = await pool.query('SELECT * FROM cargo_inquiries WHERE id = $1;', [data.inquiryId]);
    assert.equal(inqCheck.rows.length, 1);
    const snap = inqCheck.rows[0].vetting_snapshot_json;
    assert.equal(snap.source, 'DATABRIDGE_KYC_5_PILLARS');
    assert.equal(snap.riskScore, null); // Debe ser null, no 0 ni inventado
    assert.equal(snap.sanctionsStatus, 'UNCHECKED');
    assert.equal(snap.verifiedBadges.length, 0);
    assert.match(snap.commercialVerdict, /Pendiente de revisión KYC/);

    // (b) DataBridge 500 error / offline -> returns 502 Bad Gateway
    globalThis.fetch = async (url, opts) => {
      if (String(url).includes('/api/kyc/onboarding')) {
        return new Response('Internal DataBridge Error', { status: 500 });
      }
      return originalFetch(url, opts);
    };

    const failReq = new Request('http://localhost:8889/api/v1/charterer/kyc-onboarding', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        legal_name: 'Fallo Server SL',
        tax_id_vat: `TEST_FAIL_${Date.now()}`,
        country_code: 'ES',
        contact_email: 'fail@empresa.com',
        documents: [],
      }),
    });

    const failRes = await onboardingHandler(failReq, {});
    assert.equal(failRes.status, 502);
    const failJson = await failRes.json();
    assert.equal(failJson.success, false);
    assert.match(failJson.error, /Bóveda KYC de DataBridge/);
  } finally {
    globalThis.fetch = originalFetch;
  }
});

test('5. GET /api/v1/owner/inquiries returns enriched KYC columns from organizations', async (t) => {
  if (process.env.ALLOW_LIVE_DB_TESTS !== 'true') {
    t.skip('Skipping live Neon DB test (ALLOW_LIVE_DB_TESTS !== "true")');
    return;
  }
  const req = new Request('http://localhost:8889/api/v1/owner/inquiries', {
    headers: { 'x-role': 'OWNER' },
  });
  const res = await inquiriesHandler(req, {});
  assert.equal(res.status, 200);

  const data = await res.json();
  assert.equal(data.success, true);
  assert.ok(Array.isArray(data.inquiries));

  // Find an inquiry with KYC data
  const inq = data.inquiries[0];
  assert.ok(inq);
  assert.ok('kycLevel' in inq);
  assert.ok('kycStatus' in inq);
  assert.ok('countryCode' in inq);
  assert.ok('taxIdVat' in inq);
});

test('6. GET /api/v1/owner/inquiries/:id/trust handles 404 (synced: false) and valid OwnerTrustView synchronization', async (t) => {
  if (process.env.ALLOW_LIVE_DB_TESTS !== 'true') {
    t.skip('Skipping live Neon DB test (ALLOW_LIVE_DB_TESTS !== "true")');
    return;
  }
  const pool = dbIndex.getPool();
  await authHelper.ensureSeedData(pool);
  const originalFetch = globalThis.fetch;

  // Fetch an inquiry id
  const inqRes = await pool.query('SELECT id, charterer_org_id FROM cargo_inquiries LIMIT 1;');
  assert.ok(inqRes.rows.length > 0);
  const targetId = inqRes.rows[0].id;
  const chartererOrgId = inqRes.rows[0].charterer_org_id;

  try {
    // (a) Upstream returns 404 / no record -> returns synced: false without fabricating VERIFIED_L2
    globalThis.fetch = async (url, opts) => {
      if (String(url).includes('/api/kyc/owner-trust')) {
        return new Response(JSON.stringify({ success: false, error: 'Not found' }), { status: 404 });
      }
      return originalFetch(url, opts);
    };

    const trustReq404 = new Request(`http://localhost:8889/api/v1/owner/inquiries/${targetId}/trust`, {
      headers: { 'x-role': 'OWNER' },
    });

    const trustRes404 = await inquiriesHandler(trustReq404, {});
    assert.equal(trustRes404.status, 200);
    const data404 = await trustRes404.json();
    assert.equal(data404.success, true);
    assert.equal(data404.synced, false);
    assert.ok(data404.trust);
    // Zero-Leak security invariants: never expose storage keys or private documents
    assert.equal(data404.trust.storage_key, undefined);
    assert.equal(data404.trust.documents, undefined);
    assert.equal(data404.trust.bank_account, undefined);

    // (b) Upstream returns real OwnerTrustView (Level 2, risk_score: 0, CLEAR)
    globalThis.fetch = async (url, opts) => {
      if (String(url).includes('/api/kyc/owner-trust')) {
        return new Response(JSON.stringify({
          success: true,
          trust: {
            legal_name: 'Charterer Verified Global BV',
            country_code: 'NL',
            incorporation_date: '2016-08-10',
            kyc_level: 2,
            kyc_status: 'VERIFIED_L2',
            valid_until: '2028-06-30',
            is_verified_entity: true,
            sanctions_status: 'CLEAR',
            risk_score: 0, // 0 = óptimo
            risk_level: 'GREEN',
            commercial_verdict: 'Aprobado para fletamento prioritario',
            verified_badges: ['ENTIDAD_MERCANTIL_VERIFICADA', 'KYC_NIVEL_2', 'SANCIONES_CLEAR'],
          }
        }), { status: 200, headers: { 'Content-Type': 'application/json' } });
      }
      return originalFetch(url, opts);
    };

    const trustReqOk = new Request(`http://localhost:8889/api/v1/owner/inquiries/${targetId}/trust`, {
      headers: { 'x-role': 'OWNER' },
    });

    const trustResOk = await inquiriesHandler(trustReqOk, {});
    assert.equal(trustResOk.status, 200);
    const dataOk = await trustResOk.json();
    assert.equal(dataOk.success, true);
    assert.equal(dataOk.synced, true);
    assert.equal(dataOk.trust.kyc_level, 2);
    assert.equal(dataOk.trust.kyc_status, 'VERIFIED_L2');
    assert.equal(dataOk.trust.risk_score, 0);
    assert.equal(dataOk.trust.sanctions_status, 'CLEAR');
    assert.equal(dataOk.trust.valid_until, '2028-06-30');

    // Verify DB update
    const orgCheck = await pool.query('SELECT kyc_level, kyc_status, vetting_status, kyc_valid_until FROM organizations WHERE id = $1;', [chartererOrgId]);
    if (orgCheck.rows.length > 0) {
      assert.equal(orgCheck.rows[0].kyc_level, 2);
      assert.equal(orgCheck.rows[0].kyc_status, 'VERIFIED_L2');
      assert.equal(orgCheck.rows[0].vetting_status, 'VERIFIED');
    }

    const inqCheck = await pool.query('SELECT vetting_snapshot_json FROM cargo_inquiries WHERE id = $1;', [targetId]);
    assert.equal(inqCheck.rows[0].vetting_snapshot_json.riskScore, 0);
    assert.equal(inqCheck.rows[0].vetting_snapshot_json.sanctionsStatus, 'CLEAR');
  } finally {
    globalThis.fetch = originalFetch;
  }
});

test('7. _mockUpstreamData in payload is completely ignored and cannot bypass fetch to DataBridge', async (t) => {
  if (process.env.ALLOW_LIVE_DB_TESTS !== 'true') {
    t.skip('Skipping live Neon DB test (ALLOW_LIVE_DB_TESTS !== "true")');
    return;
  }
  const originalFetch = globalThis.fetch;
  let fetchCalled = false;

  try {
    globalThis.fetch = async (url, opts) => {
      if (String(url).includes('/api/kyc/onboarding')) {
        fetchCalled = true;
        return new Response(JSON.stringify({
          success: true,
          company_id: 9999,
          kyc_level: 0,
          kyc_status: 'PENDING_REVIEW',
          valid_until: null,
        }), { status: 200, headers: { 'Content-Type': 'application/json' } });
      }
      return originalFetch(url, opts);
    };

    const req = new Request('http://localhost:8889/api/v1/charterer/kyc-onboarding', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        legal_name: 'Anti Bypass Security SL',
        tax_id_vat: `TEST_BYPASS_${Date.now()}`,
        country_code: 'ES',
        contact_email: 'security@antibypass.es',
        documents: [],
        _mockUpstreamData: {
          company_id: 11111,
          kyc_level: 2,
          kyc_status: 'VERIFIED_L2',
          valid_until: '2030-01-01',
        },
      }),
    });

    const res = await onboardingHandler(req, {});
    assert.equal(res.status, 200);

    // 1. Must call upstream fetch
    assert.equal(fetchCalled, true, 'Upstream fetch to DataBridge MUST be called');

    const data = await res.json();
    assert.equal(data.success, true);
    // 2. Company ID and status must come from DataBridge response (9999 / PENDING_REVIEW), NOT the injected mock (11111 / VERIFIED_L2)
    assert.equal(data.company.databridgeCompanyId, 9999);
    assert.equal(data.company.kycLevel, 0);
    assert.equal(data.company.kycStatus, 'PENDING_REVIEW');
    assert.notEqual(data.company.databridgeCompanyId, 11111);
    assert.notEqual(data.company.kycStatus, 'VERIFIED_L2');
  } finally {
    globalThis.fetch = originalFetch;
  }
});
