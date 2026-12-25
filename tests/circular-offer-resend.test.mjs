import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import path from 'node:path';
import nodeCrypto from 'node:crypto';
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

const circularDbModule = loadTs('./netlify/functions/_shared/circular-offers-db.ts');
const { ensureCircularOffersTable, resetTableEnsuredCache } = circularDbModule;

const sendCircularModule = loadTs('./netlify/functions/send-circular-email.ts');
const sendCircularHandler = sendCircularModule.default;

const guestCircularModule = loadTs('./netlify/functions/guest-circular-offer.ts');
const guestCircularHandler = guestCircularModule.default;

async function setupTestDb() {
  const pglite = new PGlite();

  await pglite.exec(`
    CREATE TABLE IF NOT EXISTS broker_fixtures (
      id serial PRIMARY KEY,
      broker_user_id text NOT NULL DEFAULT 'user_1',
      reference text,
      fixture_reference text,
      load_port text,
      discharge_port text,
      vessel_name text,
      vessel_imo text,
      vessel_dwt numeric,
      quantity_mt numeric,
      cargo_type text,
      cargo_source text,
      freight_rate_usd numeric,
      owner_quoted_rate_usd numeric,
      rate_basis text,
      status text,
      owner_name text,
      timeline_events_json jsonb DEFAULT '[]'::jsonb,
      updated_at timestamptz DEFAULT now()
    );
  `);

  resetTableEnsuredCache();
  await ensureCircularOffersTable(pglite);
  setTestPool(pglite);
  return pglite;
}

test('1. send-circular-email en preview_only: true no tiene efectos secundarios y genera ctaUrl de preview', async () => {
  const req = new Request('http://localhost/api/send-circular-email', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({
      preview_only: true,
      ref: 'CIRC-TEST-001',
      pol: '1 SP MED',
      pod: '1 SP SPAIN MED',
      cargo: 'Barley in Bulk',
      quantityMt: 5000,
    }),
  });

  const res = await sendCircularHandler(req, {});
  assert.equal(res.status, 200);
  const data = await res.json();
  assert.equal(data.ok, true);
  assert.equal(data.email_sent, false);
  assert.equal(data.email_provider, 'preview');
  assert.ok(data.email_html.includes('/circular-offer?token=preview'));
  // Verify header #0f172a, logo 175x44, and button bgcolor="#0284c7" intact
  assert.ok(data.email_html.includes('background-color: #0f172a;'));
  assert.ok(data.email_html.includes('width="175" height="44"'));
  assert.ok(data.email_html.includes('bgcolor="#0284c7"'));
  assert.ok(data.email_html.includes('CARGO CIRCULAR · FIRM INQUIRY'));
  assert.ok(data.email_html.includes('mailto:'));
});

test('2. send-circular-email en envío real genera token único por armador y persiste circular_offers', async () => {
  const db = await setupTestDb();

  // Mock Resend fetch
  const originalFetch = globalThis.fetch;
  let sentPayload = null;
  globalThis.fetch = async (url, opts) => {
    if (String(url).includes('resend.com')) {
      sentPayload = JSON.parse(opts.body);
      return new Response(JSON.stringify({ id: 'resend_msg_123' }), { status: 200 });
    }
    return originalFetch(url, opts);
  };

  process.env.RESEND_API_KEY = 're_test_mock_123';

  try {
    const req = new Request('http://localhost/api/send-circular-email', {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        'x-user-id': 'broker_42',
      },
      body: JSON.stringify({
        ref: 'CIRC-FIRM-99',
        pol: 'VALENCIA',
        pod: 'ALGIERS',
        cargo: 'Steel Coils',
        quantityMt: 4500,
        recipients: [
          { email: 'chartering@armador.com', name: 'Naviera Med' },
        ],
        brokerEmail: 'broker@seacharter.com',
      }),
    });

    const res = await sendCircularHandler(req, {});
    assert.equal(res.status, 200);
    const data = await res.json();
    assert.equal(data.ok, true);
    assert.equal(data.sent_count, 1);
    assert.ok(data.results[0].offer_url.includes('/circular-offer?token='));

    // Check circular_offers DB row
    const rows = await db.query(`SELECT * FROM circular_offers;`);
    assert.equal(rows.rows.length, 1);
    const offerRow = rows.rows[0];
    assert.equal(offerRow.circular_ref, 'CIRC-FIRM-99');
    assert.equal(offerRow.shipowner_name, 'Naviera Med');
    assert.equal(offerRow.shipowner_email, 'chartering@armador.com');
    assert.equal(offerRow.status, 'INVITED');
    assert.equal(offerRow.source, 'MAGIC_LINK');

    // Strict Zero-Leak: snapshot has commercial terms, but NO breakEven, NO ownerMargin, NO tce
    const snapshot = typeof offerRow.circular_snapshot_json === 'string'
      ? JSON.parse(offerRow.circular_snapshot_json)
      : offerRow.circular_snapshot_json;
    assert.equal(snapshot.ref, 'CIRC-FIRM-99');
    assert.equal(snapshot.pol, 'VALENCIA');
    assert.equal(snapshot.pod, 'ALGIERS');
    assert.equal(snapshot.breakEven, undefined);
    assert.equal(snapshot.ownerMargin, undefined);
    assert.equal(snapshot.tce, undefined);

    // Verify email payload sent to Resend has CTA with token and mailto backup
    assert.ok(sentPayload.html.includes(data.results[0].offer_url));
    assert.ok(sentPayload.html.includes('mailto:broker%40seacharter.com'));
  } finally {
    globalThis.fetch = originalFetch;
    delete process.env.RESEND_API_KEY;
  }
});

test('3. guest-circular-offer GET valida token, devuelve datos Zero-Leak y rechaza expirado', async () => {
  const db = await setupTestDb();

  // Create active offer row and expired offer row
  const crypto = require('crypto');
  const validRawToken = 'test_token_valid_12345';
  const validHash = crypto.createHash('sha256').update(validRawToken).digest('hex');

  const expiredRawToken = 'test_token_expired_67890';
  const expiredHash = crypto.createHash('sha256').update(expiredRawToken).digest('hex');

  await db.query(`
    INSERT INTO circular_offers (
      token_hash, circular_ref, shipowner_name, shipowner_email, circular_snapshot_json, status, expires_at
    ) VALUES (
      '${validHash}', 'REF-VALID-1', 'Naviera Atlantico', 'atlantico@ships.com', '{"ref":"REF-VALID-1","pol":"BARCELONA","pod":"CASABLANCA"}'::jsonb, 'INVITED', NOW() + INTERVAL '10 days'
    );
  `);

  await db.query(`
    INSERT INTO circular_offers (
      token_hash, circular_ref, shipowner_name, shipowner_email, circular_snapshot_json, status, expires_at
    ) VALUES (
      '${expiredHash}', 'REF-EXP-2', 'Naviera Antigua', 'antigua@ships.com', '{"ref":"REF-EXP-2"}'::jsonb, 'INVITED', NOW() - INTERVAL '1 hour'
    );
  `);

  // Valid token
  const reqValid = new Request(`http://localhost/api/guest-circular-offer?token=${validRawToken}`, { method: 'GET' });
  const resValid = await guestCircularHandler(reqValid, {});
  assert.equal(resValid.status, 200);
  const dataValid = await resValid.json();
  assert.equal(dataValid.ok, true);
  assert.equal(dataValid.shipowner.name, 'Naviera Atlantico');
  assert.equal(dataValid.circular.ref, 'REF-VALID-1');
  assert.equal(dataValid.status, 'INVITED');

  // Expired token -> 410
  const reqExp = new Request(`http://localhost/api/guest-circular-offer?token=${expiredRawToken}`, { method: 'GET' });
  const resExp = await guestCircularHandler(reqExp, {});
  assert.equal(resExp.status, 410);

  // Non-existent token -> 404
  const req404 = new Request(`http://localhost/api/guest-circular-offer?token=unknown_token`, { method: 'GET' });
  const res404 = await guestCircularHandler(req404, {});
  assert.equal(res404.status, 404);
});

test('4. guest-circular-offer POST registra oferta, actualiza status a SUBMITTED y notifica al bróker vía Resend', async () => {
  const db = await setupTestDb();
  const crypto = require('crypto');

  // Insert fixture
  const fixRes = await db.query(`
    INSERT INTO broker_fixtures (reference, load_port, discharge_port)
    VALUES ('FIX-901', 'TARRAGONA', 'GENOA')
    RETURNING id;
  `);
  const fixtureId = String(fixRes.rows[0].id);

  const rawToken = 'magic_token_submit_test';
  const tokenHash = crypto.createHash('sha256').update(rawToken).digest('hex');

  await db.query(`
    INSERT INTO circular_offers (
      token_hash, circular_ref, fixture_id, broker_email, shipowner_name, shipowner_email, circular_snapshot_json, status, expires_at
    ) VALUES (
      '${tokenHash}', 'CIRC-901', '${fixtureId}', 'broker@seacharter.com', 'Iberian Shipping', 'chartering@iberian.es', '{"ref":"CIRC-901","pol":"TARRAGONA","pod":"GENOA"}'::jsonb, 'INVITED', NOW() + INTERVAL '10 days'
    );
  `);

  // Mock Resend
  let brokerEmailSent = null;
  const originalFetch = globalThis.fetch;
  globalThis.fetch = async (url, opts) => {
    if (String(url).includes('resend.com')) {
      brokerEmailSent = JSON.parse(opts.body);
      return new Response(JSON.stringify({ id: 'resend_broker_msg_99' }), { status: 200 });
    }
    return originalFetch(url, opts);
  };

  process.env.RESEND_API_KEY = 're_test_mock_123';

  try {
    const postReq = new Request('http://localhost/api/guest-circular-offer', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        token: rawToken,
        vesselName: 'M/V IBERIAN PIONEER',
        vesselImo: '9345678',
        vesselDwt: 6200,
        freightRate: 29.50,
        freightBasis: 'USD_MT',
        proposedLaycan: '18-22 Jan',
        offerValidity: 'Firm for 24h',
        notes: 'Geared 2x25t, box hold',
      }),
    });

    const res = await guestCircularHandler(postReq, {});
    assert.equal(res.status, 200);
    const data = await res.json();
    assert.equal(data.ok, true);
    assert.equal(data.status, 'SUBMITTED');
    assert.equal(data.offer.vessel_name, 'M/V IBERIAN PIONEER');
    assert.equal(data.broker_notified, true);

    // Verify DB record updated
    const dbRow = (await db.query(`SELECT * FROM circular_offers WHERE token_hash = '${tokenHash}';`)).rows[0];
    assert.equal(dbRow.status, 'SUBMITTED');
    assert.equal(dbRow.vessel_name, 'M/V IBERIAN PIONEER');
    assert.equal(Number(dbRow.freight_rate), 29.50);
    assert.equal(dbRow.source, 'MAGIC_LINK');

    // Verify broker email notification was sent with reply_to set to shipowner
    assert.ok(brokerEmailSent);
    assert.equal(brokerEmailSent.to[0], 'broker@seacharter.com');
    assert.equal(brokerEmailSent.reply_to, 'chartering@iberian.es');
    assert.ok(brokerEmailSent.subject.includes('Iberian Shipping'));
    assert.ok(brokerEmailSent.subject.includes('M/V IBERIAN PIONEER'));
    assert.ok(brokerEmailSent.subject.includes('USD 29.50/MT'));

    // Verify timeline event in broker_fixtures
    const fixRow = (await db.query(`SELECT * FROM broker_fixtures WHERE id = ${fixtureId};`)).rows[0];
    const events = typeof fixRow.timeline_events_json === 'string'
      ? JSON.parse(fixRow.timeline_events_json)
      : fixRow.timeline_events_json;
    assert.ok(events.some((e) => e.type === 'CIRCULAR_OFFER_RECEIVED' && e.vessel_name === 'M/V IBERIAN PIONEER'));
  } finally {
    globalThis.fetch = originalFetch;
    delete process.env.RESEND_API_KEY;
  }
});

test('5. guest-circular-offer scope=broker y MANUAL_REGISTER', async () => {
  const db = await setupTestDb();

  // 1. Manual register with broker role
  const manualReq = new Request('http://localhost/api/guest-circular-offer', {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      'x-role': 'BROKER',
      'x-user-id': 'broker_99',
    },
    body: JSON.stringify({
      action: 'MANUAL_REGISTER',
      circularRef: 'CIRC-MANUAL-77',
      fixtureId: '100',
      shipownerName: 'Scandi Shipping',
      shipownerEmail: 'broker@scandi.no',
      vesselName: 'M/V NORDIC FJORD',
      vesselImo: '9112233',
      vesselDwt: 7500,
      freightRate: 31.00,
      freightBasis: 'USD_MT',
      proposedLaycan: 'Prompt',
      offerValidity: 'Firm 12h',
      notes: 'Received via phone/email',
    }),
  });

  const manRes = await guestCircularHandler(manualReq, {});
  assert.equal(manRes.status, 201);
  const manData = await manRes.json();
  assert.equal(manData.ok, true);
  assert.equal(manData.offer.source, 'MANUAL_EMAIL');
  assert.equal(manData.offer.shipowner_name, 'Scandi Shipping');

  // 2. Fetch offers with scope=broker
  const getBrokerReq = new Request('http://localhost/api/guest-circular-offer?scope=broker&fixtureId=100', {
    method: 'GET',
    headers: {
      'x-role': 'BROKER',
      'x-user-id': 'broker_99',
    },
  });

  const getBrokerRes = await guestCircularHandler(getBrokerReq, {});
  assert.equal(getBrokerRes.status, 200);
  const brokerOffers = await getBrokerRes.json();
  assert.equal(brokerOffers.ok, true);
  assert.equal(brokerOffers.offers.length, 1);
  assert.equal(brokerOffers.offers[0].vessel_name, 'M/V NORDIC FJORD');
  assert.equal(Number(brokerOffers.offers[0].freight_rate), 31.00);
});

test('6. Netlify function no exporta export const config con routes', async () => {
  const fnCode = readFileSync('netlify/functions/guest-circular-offer.ts', 'utf8');
  assert.ok(!fnCode.includes('export const config'), 'guest-circular-offer.ts no debe exportar config');
  const sendCode = readFileSync('netlify/functions/send-circular-email.ts', 'utf8');
  assert.ok(!sendCode.includes('export const config'), 'send-circular-email.ts no debe exportar config');
});

test('7. circular-offer.html registra listener submit de #offer-form incluso en token=preview (sin return temprano que lo salte)', () => {
  const html = readFileSync('circular-offer.html', 'utf8');
  assert.ok(html.includes("getElementById('offer-form').addEventListener('submit'"), 'Debe registrar listener submit');

  // Verificar que el bloque if (rawToken === 'preview') no contiene un return temprano antes de addEventListener
  const previewIndex = html.indexOf("if (rawToken === 'preview')");
  const submitListenerIndex = html.indexOf("document.getElementById('offer-form').addEventListener('submit'");
  assert.ok(previewIndex !== -1, "Debe manejar rawToken === 'preview'");
  assert.ok(submitListenerIndex !== -1, "Debe registrar addEventListener('submit')");

  const betweenCode = html.slice(previewIndex, submitListenerIndex);
  assert.ok(!betweenCode.includes("renderOrderData();\n        return;"), 'No debe contener return temprano tras renderOrderData() que corte el listener');

  // Verificar que no tiene truncate en order-charterer
  assert.ok(html.includes('id="order-charterer" class="font-bold text-slate-900 block"'), 'order-charterer no debe tener truncate');
});

test('8. circular-offer.html tiene header, tarjeta oscura y enlace a /?register=1&role=OWNER con trial=15 idénticos a pda-invite.html', () => {
  const html = readFileSync('circular-offer.html', 'utf8');
  const pdaHtml = readFileSync('pda-invite.html', 'utf8');

  // Header idéntico #0B1F3A
  assert.ok(html.includes('class="app-header bg-[#0B1F3A]'), 'Debe tener header bg-[#0B1F3A]');
  assert.ok(html.includes('SeaCharter Core'), 'Debe contener logo textual SeaCharter Core');
  assert.ok(html.includes('PRO'), 'Debe contener pastilla PRO');

  // Tarjeta oscura de captación idéntica a pda-invite.html
  assert.ok(html.includes('bg-gradient-to-r from-slate-900 via-[#0B1F3A] to-blue-950 text-white border border-blue-500/30'), 'Debe usar tarjeta oscura idéntica a pda-invite.html');
  assert.ok(html.includes('✦ 15 DÍAS GRATIS') || html.includes('✦ 15 DAYS FREE'), 'Debe mostrar badge de 15 días gratis');

  // Enlace a /?register=1&role=OWNER&trial=15
  assert.ok(html.includes('/?register=1&role=OWNER&trial=15'), 'CTA debe apuntar a /?register=1&role=OWNER con trial=15');
});

test('9. mergeAllOffersForCargo y mergeAllOffersForFixture apilan ofertas de broker_fixtures ($26/MT) y circular_offers ($32/MT) en orden ascendente sin sobrescribir', async () => {
  const {
    mergeAllOffersForCargo,
    mergeAllOffersForFixture,
    formatUnifiedOffersBadge,
  } = await import('../src/utils/cargoOfferMatchingHelper.mjs');

  const cargo = { id: 101, reference: 'CRG-101' };

  const fixtures = [
    {
      id: 501,
      charterer_cargo_id: '101',
      reference: 'FIX-501',
      owner_name: 'Naviera Norte',
      vessel_name: 'M/V NORDIC STAR',
      freight_rate_usd: 26.00,
      rate_basis: 'USD_MT',
      status: 'INDICATION',
      updated_at: '2026-12-25T10:00:00Z',
    },
  ];

  const circularOffers = [
    {
      id: 901,
      cargo_id: '101',
      circular_ref: 'CRG-101',
      shipowner_name: 'Iberian Shipping',
      vessel_name: 'M/V IBERIAN PIONEER',
      freight_rate: 32.00,
      freight_basis: 'USD_MT',
      source: 'MAGIC_LINK',
      status: 'SUBMITTED',
      submitted_at: '2026-12-25T11:00:00Z',
    },
  ];

  // 9.1 mergeAllOffersForCargo
  const mergedCargo = mergeAllOffersForCargo(cargo, fixtures, circularOffers);
  assert.equal(mergedCargo.length, 2, 'Debe devolver exactamente 2 ofertas apiladas');
  assert.equal(mergedCargo[0].freight_rate, 26.00, 'La mejor tarifa ($26/MT) debe estar en primera posición');
  assert.equal(mergedCargo[0].shipowner_name, 'Naviera Norte');
  assert.equal(mergedCargo[0].originType, 'FIXTURE');

  assert.equal(mergedCargo[1].freight_rate, 32.00, 'La segunda tarifa ($32/MT) debe estar apilada debajo');
  assert.equal(mergedCargo[1].shipowner_name, 'Iberian Shipping');
  assert.equal(mergedCargo[1].originType, 'CIRCULAR');

  // Badge unificado para múltiples ofertas (nuevo formato sin sugerir selección automática)
  const badgeCargo = formatUnifiedOffersBadge(mergedCargo);
  assert.equal(badgeCargo, '2 ofertas recibidas · Desde $26.00/MT · Ver todas →');

  // 9.2 mergeAllOffersForFixture
  const fixture = fixtures[0];
  const mergedFixture = mergeAllOffersForFixture(fixture, fixtures, circularOffers);
  assert.equal(mergedFixture.length, 2, 'El fixture debe tener ambas ofertas apiladas');
  assert.equal(mergedFixture[0].freight_rate, 26.00);
  assert.equal(mergedFixture[1].freight_rate, 32.00);

  // Badge para 1 sola oferta
  const badgeSingle = formatUnifiedOffersBadge([mergedCargo[0]]);
  assert.equal(badgeSingle, '1 oferta · Naviera Norte · M/V NORDIC STAR · $26.00/MT');
});

test('9b. Cruce completo en mergeAllOffersForFixture con carga ORD-CRG-86 y fixture OFF-250 ($28.50) + 2 circulares ($32 y $35), y descarte de borrador $0', async () => {
  const {
    mergeAllOffersForFixture,
    formatUnifiedOffersBadge,
  } = await import('../src/utils/cargoOfferMatchingHelper.mjs');

  const cargo = {
    id: 'CRG-86',
    reference: 'ORD-CRG-86',
  };

  const fixtureOff250 = {
    id: 250,
    reference: 'OFF-250',
    charterer_cargo_id: 'CRG-86',
    owner_name: 'Naviera Med',
    vessel_name: 'M/V MED VOYAGER',
    freight_rate_usd: 28.50,
    rate_basis: 'USD_MT',
    status: 'INDICATION',
  };

  const circularOffers = [
    {
      id: 901,
      cargo_id: 'CRG-86',
      circular_ref: 'ORD-CRG-86',
      shipowner_name: 'Owner B',
      vessel_name: 'M/V VESSEL B',
      freight_rate: 35.00,
      freight_basis: 'USD_MT',
      source: 'MAGIC_LINK',
      status: 'SUBMITTED',
      submitted_at: '2026-12-25T11:00:00Z',
    },
    {
      id: 902,
      cargo_id: 'CRG-86',
      circular_ref: 'ORD-CRG-86',
      shipowner_name: 'Owner A',
      vessel_name: 'M/V VESSEL A',
      freight_rate: 32.00,
      freight_basis: 'USD_MT',
      source: 'MAGIC_LINK',
      status: 'SUBMITTED',
      submitted_at: '2026-12-25T10:30:00Z',
    },
  ];

  // a) mergeAllOffersForFixture cruza a través de allCargoes y devuelve 3 ofertas apiladas en orden ascendente
  const merged3 = mergeAllOffersForFixture(fixtureOff250, [fixtureOff250], circularOffers, [cargo]);
  assert.equal(merged3.length, 3, 'Debe devolver exactamente 3 ofertas apiladas');
  assert.equal(merged3[0].freight_rate, 28.50, 'Primera oferta $28.50');
  assert.equal(merged3[1].freight_rate, 32.00, 'Segunda oferta $32.00');
  assert.equal(merged3[2].freight_rate, 35.00, 'Tercera oferta $35.00');

  // c) formatUnifiedOffersBadge con 3 ofertas devuelve "3 ofertas recibidas · Desde $28.50/MT · Ver todas →"
  const badge3 = formatUnifiedOffersBadge(merged3);
  assert.equal(badge3, '3 ofertas recibidas · Desde $28.50/MT · Ver todas →');

  // b) Un fixture borrador con freight_rate_usd: 0 (sin circulares) devuelve [] y badge null
  const draftFixture = {
    id: 300,
    reference: 'OFF-300',
    freight_rate_usd: 0,
    owner_name: '',
    vessel_name: 'TBN',
  };
  const draftMerged = mergeAllOffersForFixture(draftFixture, [draftFixture], [], []);
  assert.equal(draftMerged.length, 0, 'Fixture borrador con flete 0 debe ignorarse');
  assert.equal(formatUnifiedOffersBadge(draftMerged), null, 'Badge debe ser null');
});

test('10. Registro role=OWNER con trial=15 en owner-auth configura 15 días de prueba sin romper role=AGENT (con ALTER TABLE sobre esquema antiguo)', async () => {
  const db = await setupTestDb();

  // Crear organizations SIN trial_days ni trial_ends_at para verificar que ALTER TABLE los añade dinámicamente
  await db.exec(`
    CREATE TABLE IF NOT EXISTS organizations (
      id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
      name text NOT NULL,
      org_type text NOT NULL,
      subscription_status text NOT NULL DEFAULT 'TRIAL',
      vetting_status text NOT NULL DEFAULT 'PENDING',
      created_at timestamptz NOT NULL DEFAULT now()
    );

    CREATE TABLE IF NOT EXISTS users (
      id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
      organization_id uuid NOT NULL REFERENCES organizations(id),
      email text UNIQUE NOT NULL,
      password_hash text NOT NULL,
      full_name text,
      role text NOT NULL,
      is_active boolean NOT NULL DEFAULT true,
      created_at timestamptz NOT NULL DEFAULT now()
    );
  `);

  const ownerAuthModule = loadTs('./netlify/functions/owner-auth.ts');
  const ownerAuthHandler = ownerAuthModule.default;

  // Registro como OWNER con trial_days = 15
  const ownerRegReq = new Request('http://localhost/api/v1/owner/auth/register', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({
      action: 'register',
      email: 'armador.test@naviera.com',
      password: 'password123',
      full_name: 'Naviera del Mar',
      role: 'OWNER',
      trial_days: 15,
    }),
  });

  const ownerRes = await ownerAuthHandler(ownerRegReq, {});
  assert.equal(ownerRes.status, 200);
  const ownerData = await ownerRes.json();
  assert.equal(ownerData.success, true);
  assert.equal(ownerData.user.role, 'OWNER');
  assert.equal(ownerData.organization.subscription_status, 'TRIAL');
  assert.equal(ownerData.trial_days, 15);

  // Registro como AGENT sigue funcionando sin romper
  const agentRegReq = new Request('http://localhost/api/v1/owner/auth/register', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({
      action: 'register',
      email: 'consignatario.test@agencia.com',
      password: 'password123',
      full_name: 'Agencia Portuaria',
      role: 'AGENT',
    }),
  });

  const agentRes = await ownerAuthHandler(agentRegReq, {});
  assert.equal(agentRes.status, 200);
  const agentData = await agentRes.json();
  assert.equal(agentData.success, true);
  assert.equal(agentData.user.role, 'AGENT');
});

test('11. Deduplicación de oferta activa con circular_offers y cableado de botones en modal de ofertas de carga', async () => {
  const {
    mergeAllOffersForFixture,
    mergeAllOffersForCargo,
  } = await import('../src/utils/cargoOfferMatchingHelper.mjs');

  const fixture = {
    id: 501,
    reference: 'OFF-501',
    charterer_cargo_id: 'CRG-100',
    owner_name: 'Naviera Med',
    vessel_name: 'M/V MED VOYAGER',
    freight_rate_usd: 32.00,
    rate_basis: 'USD_MT',
    status: 'INDICATION',
  };

  const matchingCircularOffer = {
    id: 950,
    fixture_id: '501',
    cargo_id: 'CRG-100',
    circular_ref: 'OFF-501',
    shipowner_name: 'Naviera Med',
    vessel_name: 'M/V MED VOYAGER',
    freight_rate: 32.00,
    freight_basis: 'USD_MT',
    source: 'MAGIC_LINK',
    status: 'SUBMITTED',
    submitted_at: '2026-12-25T12:00:00Z',
  };

  // 1. Deduplicación en mergeAllOffersForFixture:
  // No debe devolver 2 tarjetas duplicadas para el mismo armador, buque y tarifa
  const mergedFix = mergeAllOffersForFixture(fixture, [fixture], [matchingCircularOffer], []);
  assert.equal(mergedFix.length, 1, 'Debe fusionar la oferta activa y la circular en 1 sola entrada');
  assert.equal(mergedFix[0].isActiveOnFixture, true, 'Debe marcarse como activa en el expediente');
  assert.equal(mergedFix[0].sourceLabel, 'Magic Link', 'Debe preservar el origen original de la circular (Magic Link)');
  assert.equal(mergedFix[0].freight_rate, 32.00, 'Tarifa correcta de 32.00 USD/MT');

  // 2. Deduplicación en mergeAllOffersForCargo:
  const cargo = {
    id: 'CRG-100',
    reference: 'CRG-100',
    broker_fixture_id: '501',
  };
  const mergedCargo = mergeAllOffersForCargo(cargo, [fixture], [matchingCircularOffer]);
  assert.equal(mergedCargo.length, 1, 'Debe fusionar en 1 sola entrada para la carga');
  assert.equal(mergedCargo[0].isActiveOnFixture, true, 'Debe marcar isActiveOnFixture: true');
  assert.equal(mergedCargo[0].sourceLabel, 'Magic Link', 'Debe preservar sourceLabel Magic Link');

  // 3. Verificación de cableado en BrokerDeskWorkspace.jsx
  const brokerCode = readFileSync(path.resolve('src/components/BrokerDeskWorkspace.jsx'), 'utf8');

  // Botón "Usar esta oferta" en modal de ofertas de carga conectado a handleApplyOfferToFixtureWithTarget
  assert.ok(
    brokerCode.includes('handleApplyOfferToFixtureWithTarget(off, primaryFixture)'),
    'El modal cargoOffersModalCargo debe invocar handleApplyOfferToFixtureWithTarget(off, primaryFixture)'
  );

  // Botón "Abrir expediente en Pipeline" conectado a handleJumpToOffers(linkedFixtures)
  assert.ok(
    brokerCode.includes('handleJumpToOffers(linkedFixtures)'),
    'El modal cargoOffersModalCargo debe invocar handleJumpToOffers(linkedFixtures)'
  );

  // Fila de fixtures en Pipeline pasa combinedCargoes como 4º argumento
  assert.ok(
    brokerCode.includes('mergeAllOffersForFixture(f, fixtures, allCircularOffers, combinedCargoes)'),
    'La fila de Pipeline Fixtures debe pasar combinedCargoes como 4º argumento a mergeAllOffersForFixture'
  );

  // Preservación automática de oferta previa (> 0) antes de aplicar nueva oferta
  assert.ok(
    brokerCode.includes("action: 'MANUAL_REGISTER'") && brokerCode.includes('Auto-preserve previous offer'),
    'handleApplyOfferToFixtureWithTarget debe preservar oferta previa mediante MANUAL_REGISTER'
  );
});

test('12. PATCH /api/broker-fixtures actualiza armador, buque y tarifa (200 OK) y handleApplyOfferToFixtureWithTarget preserva solo tras guardado exitoso con counterparty_name', async () => {
  const db = await setupTestDb();

  // Insertar fixture OFF-250 en la BD de test
  const insertFix = await db.query(`
    INSERT INTO broker_fixtures (
      id,
      broker_user_id,
      reference,
      fixture_reference,
      load_port,
      discharge_port,
      vessel_name,
      vessel_imo,
      freight_rate_usd,
      rate_basis,
      status
    ) VALUES (
      250,
      'user_1',
      'OFF-250',
      'OFF-250',
      'TARRAGONA',
      'CASABLANCA',
      'M/V MED VOYAGER',
      '9123456',
      28.50,
      'USD_MT',
      'INDICATION'
    ) RETURNING *;
  `);
  assert.equal(insertFix.rows[0].id, 250);

  const brokerFixturesModule = loadTs('./netlify/functions/broker-fixtures.ts');
  const brokerFixturesHandler = brokerFixturesModule.default;

  // a) Probar llamada PATCH con id: 'OFF-250', nuevo buque 'M/V NORDIC STAR', armador 'Naviera Norte' y tarifa 35.00
  const patchReq = new Request('http://localhost/api/broker-fixtures', {
    method: 'PATCH',
    headers: {
      'Content-Type': 'application/json',
      'x-role': 'BROKER',
      'x-user-id': 'user_1',
    },
    body: JSON.stringify({
      id: 'OFF-250',
      broker_user_id: 'user_1',
      vessel_name: 'M/V NORDIC STAR',
      vessel_imo: '9876543',
      owner_name: 'Naviera Norte',
      freight_rate_usd: 35.00,
      rate_basis: 'USD_MT',
    }),
  });

  const patchRes = await brokerFixturesHandler(patchReq, {});
  assert.equal(patchRes.status, 200, 'PATCH /api/broker-fixtures debe responder 200 OK (no 404)');
  const patchData = await patchRes.json();
  assert.equal(patchData.success, true);
  assert.equal(patchData.fixture.vessel_name, 'M/V NORDIC STAR');
  assert.equal(Number(patchData.fixture.freight_rate_usd), 35.00);

  // Verificar en la BD que las columnas se actualizaron
  const checkDb = await db.query(`SELECT * FROM broker_fixtures WHERE id = 250;`);
  assert.equal(checkDb.rows[0].vessel_name, 'M/V NORDIC STAR');
  assert.equal(Number(checkDb.rows[0].freight_rate_usd), 35.00);

  // b) Verificar en BrokerDeskWorkspace.jsx que:
  // 1. handleApplyOfferToFixtureWithTarget invoca updateBrokerFixture ANTES del bloque de preservación MANUAL_REGISTER
  // 2. prevOwner incluye fix.counterparty_name: fix.owner_name || fix.linked_owner_name || fix.shipowner_name || fix.counterparty_name
  // 3. Si updateBrokerFixture lanza un error, NO se ejecuta MANUAL_REGISTER
  const brokerCode = readFileSync(path.resolve('src/components/BrokerDeskWorkspace.jsx'), 'utf8');

  const updateIdx = brokerCode.indexOf('await updateBrokerFixture(updatePayload)');
  const preserveIdx = brokerCode.indexOf("action: 'MANUAL_REGISTER'");
  assert.ok(updateIdx !== -1, 'Debe invocar await updateBrokerFixture(updatePayload)');
  assert.ok(preserveIdx !== -1, 'Debe existir el bloque de preservación con MANUAL_REGISTER');
  assert.ok(
    updateIdx < preserveIdx,
    'La preservación con MANUAL_REGISTER debe ocurrir DESPUÉS de await updateBrokerFixture para evitar ofertas fantasma si falla'
  );

  assert.ok(
    brokerCode.includes('fix.owner_name || fix.linked_owner_name || fix.shipowner_name'),
    'prevOwner debe resolver usando fix.owner_name || fix.linked_owner_name || fix.shipowner_name sin usar counterparty_name'
  );
});

test('13. Preselección real de role=OWNER en alta rápida y apertura directa del Portal Armador con trial=15 (no Cargador 60€)', async () => {
  const { parseRegisterInviteParams } = await import('../src/utils/registerInviteParams.mjs');

  // a) parseRegisterInviteParams con ?register=1&role=OWNER&trial=15&email=a@b.com&company=Naviera&ref=ORD-1
  const parsed = parseRegisterInviteParams('?register=1&role=OWNER&trial=15&email=a@b.com&company=Naviera&ref=ORD-1');
  assert.equal(parsed.isRegister, true);
  assert.equal(parsed.role, 'OWNER');
  assert.equal(parsed.trial, 15);
  assert.equal(parsed.email, 'a@b.com');
  assert.equal(parsed.company, 'Naviera');
  assert.equal(parsed.ref, 'ORD-1');

  // b) openRegisterModal({ role: 'OWNER', email: 'a@b.com', company: 'Naviera', ref: 'ORD-1', trial: 15 }) deja <select> con value === 'OWNER'
  const originalWindow = globalThis.window;
  const originalDocument = globalThis.document;
  const originalSessionStorage = globalThis.sessionStorage;
  const originalLocalStorage = globalThis.localStorage;

  const storageStore = new Map();
  const storageMock = {
    getItem: (k) => storageStore.get(k) || null,
    setItem: (k, v) => storageStore.set(k, String(v)),
    removeItem: (k) => storageStore.delete(k),
    clear: () => storageStore.clear(),
  };

  const mockElements = new Map();
  function createMockEl(tag, id = '') {
    const el = {
      tagName: tag.toUpperCase(),
      id,
      value: '',
      textContent: '',
      className: '',
      classList: {
        add: () => {},
        remove: () => {},
        contains: () => false,
      },
      style: {
        setProperty: () => {},
      },
      options: id === 'register-select-role' ? [
        { value: 'AGENT', selected: false, setAttribute: () => {}, removeAttribute: () => {} },
        { value: 'OWNER', selected: false, setAttribute: () => {}, removeAttribute: () => {} },
        { value: 'CHARTERER', selected: false, setAttribute: () => {}, removeAttribute: () => {} },
        { value: 'BROKER', selected: false, setAttribute: () => {}, removeAttribute: () => {} },
      ] : [],
      setAttribute: (k, v) => { el[k] = v; },
      removeAttribute: () => {},
      querySelector: (sel) => mockElements.get(sel.replace(/^[#.]/, '')) || null,
      querySelectorAll: (sel) => sel === 'option' ? el.options : [],
      addEventListener: () => {},
      removeEventListener: () => {},
    };
    if (id) mockElements.set(id, el);
    return el;
  }

  [
    'seacharter-register-modal',
    'register-close-btn',
    'register-ref-banner-container',
    'register-ref-banner',
    'register-ref-banner-text',
    'seacharter-register-form',
    'register-error-msg',
    'register-input-email',
    'register-input-password',
    'register-input-fullname',
    'register-select-role',
    'register-input-ref',
    'register-input-trial',
    'register-submit-btn',
    'register-submit-label',
    'register-submit-spinner',
    'register-header-icon',
    'seacharter-register-modal-title',
  ].forEach((id) => createMockEl('div', id));

  let switchedTabTarget = '';
  let roleLockTarget = '';
  let charterer60Target = null;
  const mockWin = {
    location: { search: '', href: 'http://localhost/?register=1&role=OWNER&trial=15' },
    history: { replaceState: () => {} },
    switchTab: (tab) => { switchedTabTarget = tab; },
    setAccountRoleLock: (r) => { roleLockTarget = r; },
    setCharterer60Mode: (m) => { charterer60Target = m; },
    setGlobalViewMode: () => {},
    applyRoleAndPlanRestrictions: () => {},
    dispatchEvent: () => {},
    addEventListener: () => {},
    removeEventListener: () => {},
  };

  const mockDoc = {
    getElementById: (id) => mockElements.get(id) || null,
    querySelector: (sel) => mockElements.get(sel.replace(/^[#.]/, '')) || null,
    querySelectorAll: () => [],
    createElement: (tag) => createMockEl(tag),
    documentElement: { classList: { add: () => {}, remove: () => {} } },
    body: {
      classList: { add: () => {}, remove: () => {} },
      appendChild: () => {},
    },
    head: { appendChild: () => {} },
  };
  mockWin.document = mockDoc;

  globalThis.window = mockWin;
  globalThis.document = mockDoc;
  globalThis.sessionStorage = storageMock;
  globalThis.localStorage = storageMock;

  try {
    const hookModule = await import('../src/utils/registerCaptureHook.mjs');
    const { openRegisterModal, navigateToRolePortal } = hookModule;

    openRegisterModal({
      role: 'OWNER',
      email: 'a@b.com',
      company: 'Naviera',
      ref: 'ORD-1',
      trial: 15,
    });

    const roleSelectEl = mockDoc.getElementById('register-select-role');
    assert.equal(roleSelectEl.value, 'OWNER', 'El select debe tener preseleccionado OWNER y no AGENT');
    assert.equal(mockDoc.getElementById('register-input-trial').value, '15');
    assert.equal(mockDoc.getElementById('register-input-email').value, 'a@b.com');
    assert.equal(mockDoc.getElementById('register-input-fullname').value, 'Naviera');

    // c) Tras registrar un OWNER con trial_days: 15, navigateToRolePortal('OWNER') establece las claves correctas
    navigateToRolePortal('OWNER');

    assert.equal(storageMock.getItem('seacharter_access_mode'), 'FULL', 'access_mode debe ser FULL (no CHARTERER_60)');
    assert.equal(storageMock.getItem('seacharter_account_role'), 'owner', 'account_role debe ser owner (no charterer)');
    assert.equal(storageMock.getItem('seacharter_user_role'), 'OWNER', 'user_role debe ser OWNER');
    assert.equal(storageMock.getItem('seacharter_subscription_status'), 'TRIAL');
    assert.equal(storageMock.getItem('seacharter_trial_days'), '15');
    assert.equal(roleLockTarget, 'owner', 'Debe bloquear cuenta a owner');
    assert.equal(charterer60Target, false, 'Charterer60Mode debe ser false');
    assert.equal(switchedTabTarget, 'OWNER', 'Debe cambiar la pestaña activa a OWNER (Portal Armador)');
  } finally {
    globalThis.window = originalWindow;
    globalThis.document = originalDocument;
    globalThis.sessionStorage = originalSessionStorage;
    globalThis.localStorage = originalLocalStorage;
  }
});

test('14. Regla estricta de única oferta activa: con 3 ofertas apiladas ($25, $28.50, $35), exactamente 1 es activa y cambiar a $35 alterna limpiamente', async () => {
  const {
    mergeAllOffersForFixture,
    isOfferActiveOnFixture,
  } = await import('../src/utils/cargoOfferMatchingHelper.mjs');

  const fixture28 = {
    id: 250,
    reference: 'OFF-250',
    owner_name: 'Naviera Med',
    vessel_name: 'M/V MED VOYAGER',
    freight_rate_usd: 28.50,
    rate_basis: 'USD_MT',
    status: 'INDICATION',
  };

  const circularOffers = [
    {
      id: 910,
      fixture_id: '250',
      shipowner_name: 'Owner A',
      vessel_name: 'M/V VESSEL A',
      freight_rate: 25.00,
      freight_basis: 'USD_MT',
      source: 'MAGIC_LINK',
    },
    {
      id: 911,
      fixture_id: '250',
      shipowner_name: 'Naviera Med',
      vessel_name: 'M/V MED VOYAGER',
      freight_rate: 28.50,
      freight_basis: 'USD_MT',
      source: 'MAGIC_LINK',
    },
    {
      id: 912,
      fixture_id: '250',
      shipowner_name: 'Owner B',
      vessel_name: 'M/V VESSEL B',
      freight_rate: 35.00,
      freight_basis: 'USD_MT',
      source: 'MAGIC_LINK',
    },
  ];

  // 1. Cuando el fixture está en $28.50:
  const merged28 = mergeAllOffersForFixture(fixture28, [fixture28], circularOffers, []);
  assert.equal(merged28.length, 3);

  const activeCount28 = merged28.filter((o) => o.isActiveOnFixture).length;
  assert.equal(activeCount28, 1, 'Debe haber exactamente 1 oferta activa');

  const activeOffer28 = merged28.find((o) => o.isActiveOnFixture);
  assert.equal(activeOffer28.freight_rate, 28.50, 'La oferta activa debe ser la de $28.50');
  assert.equal(activeOffer28.vessel_name, 'M/V MED VOYAGER');

  // Las otras dos no deben ser activas
  const selectable28 = merged28.filter((o) => !o.isActiveOnFixture);
  assert.equal(selectable28.length, 2, 'Las otras 2 ofertas deben permanecer seleccionables');
  assert.deepEqual(selectable28.map((o) => o.freight_rate), [25.00, 35.00]);

  // 2. Al cambiar el fixture a $35.00 (Owner B / M/V VESSEL B):
  const fixture35 = {
    ...fixture28,
    owner_name: 'Owner B',
    vessel_name: 'M/V VESSEL B',
    freight_rate_usd: 35.00,
  };

  const merged35 = mergeAllOffersForFixture(fixture35, [fixture35], circularOffers, []);
  assert.equal(merged35.length, 3);

  const activeCount35 = merged35.filter((o) => o.isActiveOnFixture).length;
  assert.equal(activeCount35, 1, 'Al cambiar a $35, solo 1 oferta debe estar activa');

  const activeOffer35 = merged35.find((o) => o.isActiveOnFixture);
  assert.equal(activeOffer35.freight_rate, 35.00, 'La oferta activa ahora debe ser la de $35.00');
  assert.equal(activeOffer35.vessel_name, 'M/V VESSEL B');

  const selectable35 = merged35.filter((o) => !o.isActiveOnFixture);
  assert.equal(selectable35.length, 2, 'Las ofertas de $25 y $28.50 deben quedar seleccionables');
  assert.deepEqual(selectable35.map((o) => o.freight_rate), [25.00, 28.50]);
});

test('15. En GET /api/broker-fixtures, un fixture con freight_rate_usd = 35 NO es degradado a $28.50 por cargo_inquiries histórica', async () => {
  const db = await setupTestDb();

  // Asegurar tabla cargo_inquiries en BD de test
  await db.exec(`
    CREATE TABLE IF NOT EXISTS cargo_inquiries (
      id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
      broker_fixture_id text,
      status text DEFAULT 'QUOTED_TO_BROKER',
      counter_offer_rate numeric,
      counter_offer_notes text,
      counter_offer_at timestamptz DEFAULT now(),
      vetting_snapshot_json jsonb DEFAULT '{}'::jsonb,
      created_at timestamptz DEFAULT now()
    );
  `);

  // Insertar fixture OFF-251 con flete activo explícito $35.00
  await db.query(`
    INSERT INTO broker_fixtures (
      id,
      broker_user_id,
      reference,
      fixture_reference,
      load_port,
      discharge_port,
      vessel_name,
      freight_rate_usd,
      owner_quoted_rate_usd,
      rate_basis,
      status
    ) VALUES (
      251,
      'user_1',
      'OFF-251',
      'OFF-251',
      'TARRAGONA',
      'CASABLANCA',
      'M/V VESSEL B',
      35.00,
      35.00,
      'USD_MT',
      'INDICATION'
    );
  `);

  // Insertar indagación previa que tenía la cotización antigua de $28.50
  await db.query(`
    INSERT INTO cargo_inquiries (
      broker_fixture_id,
      status,
      counter_offer_rate,
      counter_offer_notes
    ) VALUES (
      '251',
      'QUOTED_TO_BROKER',
      28.50,
      'Cotización histórica antigua de $28.50'
    );
  `);

  const brokerFixturesModule = loadTs('./netlify/functions/broker-fixtures.ts');
  const brokerFixturesHandler = brokerFixturesModule.default;

  const getReq = new Request('http://localhost/api/broker-fixtures?broker_user_id=user_1', {
    method: 'GET',
    headers: { 'x-user-id': 'user_1' },
  });

  const getRes = await brokerFixturesHandler(getReq, {});
  assert.equal(getRes.status, 200);
  const data = await getRes.json();
  assert.equal(data.success, true);

  const fix251 = (data.fixtures || []).find((f) => String(f.id) === '251');
  assert.ok(fix251, 'Debe devolver el fixture 251');
  assert.equal(Number(fix251.freight_rate_usd), 35.00, 'freight_rate_usd debe mantenerse en 35.00');
  assert.equal(Number(fix251.ownerQuote.rate), 35.00, 'ownerQuote.rate NO debe ser degradado a 28.50');
  assert.equal(Number(fix251.owner_quoted_rate_usd), 35.00, 'owner_quoted_rate_usd debe mantenerse en 35.00');
});

test('16. Promoción segura en owner-auth login: usuario CHARTERER con requested_role=OWNER se promociona a OWNER si figura en circular_offers, y no si no figura', async () => {
  const db = await setupTestDb();

  // Asegurar esquema users / organizations
  await db.exec(`
    CREATE TABLE IF NOT EXISTS organizations (
      id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
      name text NOT NULL,
      org_type text NOT NULL,
      subscription_status text NOT NULL DEFAULT 'TRIAL',
      vetting_status text NOT NULL DEFAULT 'PENDING',
      trial_days integer DEFAULT 15,
      trial_ends_at timestamptz DEFAULT now() + interval '15 days',
      created_at timestamptz NOT NULL DEFAULT now()
    );

    CREATE TABLE IF NOT EXISTS users (
      id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
      organization_id uuid NOT NULL REFERENCES organizations(id),
      email text UNIQUE NOT NULL,
      password_hash text NOT NULL,
      full_name text,
      role text NOT NULL,
      is_active boolean NOT NULL DEFAULT true,
      created_at timestamptz NOT NULL DEFAULT now()
    );
  `);

  const ownerAuthModule = loadTs('./netlify/functions/owner-auth.ts');
  const ownerAuthHandler = ownerAuthModule.default;

  // 1. Crear usuario preexistente con rol CHARTERER
  const salt = '1234567890abcdef';
  const derivedKey = nodeCrypto.scryptSync('password123', salt, 64).toString('hex');
  const testPasswordHash = `scrypt:${salt}:${derivedKey}`;

  const orgRes = await db.query(`
    INSERT INTO organizations (name, org_type, subscription_status)
    VALUES ('Cargador Preexistente SL', 'CHARTERER', 'TRIAL')
    RETURNING id;
  `);
  const orgId = orgRes.rows[0].id;

  await db.query(`
    INSERT INTO users (organization_id, email, password_hash, full_name, role)
    VALUES ($1, 'armador.invitado@naviera.com', $2, 'Capitán Naviera', 'CHARTERER');
  `, [orgId, testPasswordHash]);

  // A) Caso 1: Intentar login con requested_role: 'OWNER' SIN figurar en circular_offers -> NO se promociona
  const loginReqNoCirc = new Request('http://localhost/api/v1/owner/auth/login', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({
      email: 'armador.invitado@naviera.com',
      password: 'password123',
      requested_role: 'OWNER',
    }),
  });

  const resNoCirc = await ownerAuthHandler(loginReqNoCirc, {});
  assert.equal(resNoCirc.status, 200);
  const dataNoCirc = await resNoCirc.json();
  assert.equal(dataNoCirc.user.role, 'CHARTERER', 'Sin invitación en circular_offers no debe autopromocionarse');

  // B) Caso 2: El email sí fue invitado formalmente por un bróker en circular_offers
  await db.query(`
    INSERT INTO circular_offers (
      token_hash,
      circular_ref,
      shipowner_email,
      shipowner_name,
      circular_snapshot_json,
      status
    ) VALUES (
      'hash_test_promo',
      'CIRC-TEST-PROMO',
      'armador.invitado@naviera.com',
      'Naviera Invitada',
      '{}'::jsonb,
      'INVITED'
    );
  `);

  // Intentar login de nuevo con requested_role: 'OWNER'
  const loginReqWithCirc = new Request('http://localhost/api/v1/owner/auth/login', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({
      email: 'armador.invitado@naviera.com',
      password: 'password123',
      requested_role: 'OWNER',
    }),
  });

  const resWithCirc = await ownerAuthHandler(loginReqWithCirc, {});
  assert.equal(resWithCirc.status, 200);
  const dataWithCirc = await resWithCirc.json();
  assert.equal(dataWithCirc.user.role, 'OWNER', 'Habiendo invitación en circular_offers debe promocionarse a OWNER');
  assert.equal(dataWithCirc.organization.org_type, 'OWNER');
  assert.equal(dataWithCirc.organization.subscription_status, 'TRIAL');
  assert.equal(dataWithCirc.trial_days, 15);

  // Comprobar que en BD realmente quedó actualizado
  const userCheck = await db.query(`SELECT role FROM users WHERE email = 'armador.invitado@naviera.com';`);
  assert.equal(userCheck.rows[0].role, 'OWNER');
});

test('17. Caso real Neon id=256: deduplica contra circular_offers sin tarjeta falsa de Rodahmar Shipping SL a $50 y PATCH actualiza linked_owner_name sin columnas reference', async () => {
  const {
    mergeAllOffersForFixture,
    normalizeVesselForMatch,
    isOfferActiveOnFixture,
  } = await import('../src/utils/cargoOfferMatchingHelper.mjs');

  // a) Caso real de Neon para Fixture id=256:
  // counterparty_name es el fletador ('Rodahmar Shipping SL'), linked_owner_name es null, vessel_name es 'MV PRUEBA' y freight_rate_usd es 50
  const fixture256 = {
    id: 256,
    counterparty_name: 'Rodahmar Shipping SL',
    linked_owner_name: null,
    owner_name: null,
    vessel_name: 'MV PRUEBA',
    freight_rate_usd: 50.00,
    owner_quoted_rate_usd: 50.00,
    rate_basis: 'USD_MT',
    status: 'INDICATION',
  };

  // 5 ofertas recibidas por Circular Marítima ($33, $35, $40, $50 GN DENIZCILIK, $80)
  const circularOffers = [
    {
      id: 1001,
      fixture_id: '256',
      shipowner_name: 'Armador Treinta y Tres',
      vessel_name: 'M/V BUQUE 33',
      freight_rate: 33.00,
      freight_basis: 'USD_MT',
      source: 'MAGIC_LINK',
    },
    {
      id: 1002,
      fixture_id: '256',
      shipowner_name: 'Armador Treinta y Cinco',
      vessel_name: 'M/V BUQUE 35',
      freight_rate: 35.00,
      freight_basis: 'USD_MT',
      source: 'MAGIC_LINK',
    },
    {
      id: 1003,
      fixture_id: '256',
      shipowner_name: 'Armador Cuarenta',
      vessel_name: 'M/V BUQUE 40',
      freight_rate: 40.00,
      freight_basis: 'USD_MT',
      source: 'MAGIC_LINK',
    },
    {
      id: 1004,
      fixture_id: '256',
      shipowner_name: 'GN DENIZCILIK VE ACENTELIK LTD. STI.',
      vessel_name: 'MV PRUEBA',
      freight_rate: 50.00,
      freight_basis: 'USD_MT',
      source: 'MAGIC_LINK',
    },
    {
      id: 1005,
      fixture_id: '256',
      shipowner_name: 'Armador Ochenta',
      vessel_name: 'M/V BUQUE 80',
      freight_rate: 80.00,
      freight_basis: 'USD_MT',
      source: 'MAGIC_LINK',
    },
  ];

  const merged = mergeAllOffersForFixture(fixture256, [fixture256], circularOffers, []);

  // 1. Debe devolver exactamente 5 ofertas (NO 6; sin tarjeta duplicada de "Rodahmar Shipping SL" a $50)
  assert.equal(merged.length, 5, 'Debe devolver exactamente 5 ofertas sin duplicado');
  const hasRodahmar = merged.some((o) => o.shipowner_name.includes('Rodahmar'));
  assert.equal(hasRodahmar, false, 'No debe existir tarjeta con el nombre del cargador Rodahmar');

  // 2. La fila de $50 muestra shipowner_name: 'GN DENIZCILIK VE ACENTELIK LTD. STI.', sourceLabel: 'Magic Link' e isActiveOnFixture: true
  const offer50 = merged.find((o) => Number(o.freight_rate) === 50);
  assert.ok(offer50, 'Debe existir la oferta de $50');
  assert.equal(offer50.shipowner_name, 'GN DENIZCILIK VE ACENTELIK LTD. STI.');
  assert.equal(offer50.sourceLabel, 'Magic Link');
  assert.equal(offer50.isActiveOnFixture, true);

  // 3. Solo 1 de las 5 tiene isActiveOnFixture: true y las otras 4 quedan en false
  const activeCount = merged.filter((o) => o.isActiveOnFixture).length;
  assert.equal(activeCount, 1, 'Solo exactamente 1 oferta debe estar activa');

  const otherOffers = merged.filter((o) => Number(o.freight_rate) !== 50);
  assert.equal(otherOffers.length, 4);
  assert.ok(otherOffers.every((o) => o.isActiveOnFixture === false), 'Las otras 4 ofertas deben tener isActiveOnFixture: false');

  // b) Verificar que PATCH /api/broker-fixtures actualiza linked_owner_name y freight_rate_usd en tabla SIN reference ni fixture_reference
  const pgliteNeonMock = new PGlite();
  await pgliteNeonMock.exec(`
    CREATE TABLE IF NOT EXISTS broker_fixtures (
      id serial PRIMARY KEY,
      broker_user_id text NOT NULL DEFAULT 'user_1',
      load_port text,
      discharge_port text,
      vessel_name text,
      linked_vessel_name text,
      vessel_imo text,
      linked_vessel_imo text,
      linked_owner_name text,
      counterparty_name text,
      freight_rate_usd numeric,
      owner_quoted_rate_usd numeric,
      rate_basis text DEFAULT 'USD_MT',
      owner_quote_notes text,
      blind_status text,
      status text DEFAULT 'INDICATION',
      updated_at timestamptz DEFAULT now()
    );

    INSERT INTO broker_fixtures (
      id,
      broker_user_id,
      load_port,
      discharge_port,
      vessel_name,
      counterparty_name,
      freight_rate_usd,
      status
    ) VALUES (
      256,
      'user_1',
      'TARRAGONA',
      'CASABLANCA',
      'MV PRUEBA',
      'Rodahmar Shipping SL',
      28.50,
      'INDICATION'
    );
  `);

  setTestPool(pgliteNeonMock);

  const brokerFixturesModule = loadTs('./netlify/functions/broker-fixtures.ts');
  const brokerFixturesHandler = brokerFixturesModule.default;

  const patchReq = new Request('http://localhost/api/broker-fixtures', {
    method: 'PATCH',
    headers: {
      'Content-Type': 'application/json',
      'x-role': 'BROKER',
      'x-user-id': 'user_1',
    },
    body: JSON.stringify({
      id: '256',
      broker_user_id: 'user_1',
      vessel_name: 'MV PRUEBA',
      linked_vessel_name: 'MV PRUEBA',
      vessel_imo: '9123456',
      linked_vessel_imo: '9123456',
      owner_name: 'GN DENIZCILIK VE ACENTELIK LTD. STI.',
      linked_owner_name: 'GN DENIZCILIK VE ACENTELIK LTD. STI.',
      freight_rate_usd: 50.00,
      owner_quoted_rate_usd: 50.00,
      rate_basis: 'USD_MT',
    }),
  });

  const patchRes = await brokerFixturesHandler(patchReq, {});
  assert.equal(patchRes.status, 200, 'PATCH debe devolver 200 OK');
  const patchJson = await patchRes.json();
  assert.equal(patchJson.success, true);
  assert.equal(patchJson.fixture.linked_owner_name, 'GN DENIZCILIK VE ACENTELIK LTD. STI.');
  assert.equal(Number(patchJson.fixture.freight_rate_usd), 50.00);

  // Comprobar BD real del mock
  const dbCheck = await pgliteNeonMock.query(`SELECT linked_owner_name, freight_rate_usd, counterparty_name FROM broker_fixtures WHERE id = 256;`);
  assert.equal(dbCheck.rows[0].linked_owner_name, 'GN DENIZCILIK VE ACENTELIK LTD. STI.');
  assert.equal(Number(dbCheck.rows[0].freight_rate_usd), 50.00);
  assert.equal(dbCheck.rows[0].counterparty_name, 'Rodahmar Shipping SL', 'counterparty_name fletador original intacto');
});


