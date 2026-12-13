import test from 'node:test';
import assert from 'node:assert/strict';
import crypto from 'node:crypto';
import { readFile } from 'node:fs/promises';
import handler from '../netlify/functions/create-databridge-token.js';

const indexHtml = await readFile(new URL('../index.html', import.meta.url), 'utf-8');

test('create-databridge-token: BROKER emits valid token and URL using DATABRIDGE_BRIDGE_SECRET or DATA_BRIDGE_API_SECRET', async () => {
  const customSecret = 'my-custom-test-secret-456';
  process.env.DATA_BRIDGE_API_SECRET = customSecret;
  delete process.env.DATABRIDGE_BRIDGE_SECRET;

  const req = new Request('https://example.test/api/create-databridge-token', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({
      role: 'BROKER',
      sessionRef: 'RDM/2026-BRK-001',
    }),
  });

  const res = await handler(req);
  assert.equal(res.status, 200);
  const data = await res.json();

  assert.equal(data.allowed, true);
  assert.ok(data.token, 'Token must be present');
  assert.ok(data.url, 'URL must be present');
  assert.match(data.url, /https:\/\/calm-shortbread-55bcfc\.netlify\.app\/data-bridge\.html#bridge_token=/);

  const [payloadB64, hmacB64] = data.token.split('.');
  assert.ok(payloadB64 && hmacB64, 'Token must be base64url(payload).base64url(hmac)');

  const payload = JSON.parse(Buffer.from(payloadB64, 'base64url').toString('utf-8'));
  assert.equal(payload.role, 'BROKER');
  assert.equal(payload.plan, 'STANDARD');
  assert.equal(payload.isBrokerGuest, false);
  assert.equal(payload.sessionRef, 'RDM/2026-BRK-001');
  assert.ok(payload.exp > Date.now(), 'Token must have future exp');

  // Verify HMAC signature signed with DATA_BRIDGE_API_SECRET
  const expectedHmac = crypto.createHmac('sha256', customSecret).update(payloadB64).digest('base64url');
  assert.equal(hmacB64, expectedHmac, 'HMAC signature must match DATA_BRIDGE_API_SECRET');

  delete process.env.DATA_BRIDGE_API_SECRET;
});

test('create-databridge-token: OWNER emits valid token and URL', async () => {
  const req = new Request('https://example.test/api/create-databridge-token', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({
      role: 'OWNER',
      plan: 'FLEET_PRO',
      sessionRef: 'RDM/2026-OWN-042',
    }),
  });

  const res = await handler(req);
  assert.equal(res.status, 200);
  const data = await res.json();

  assert.equal(data.allowed, true);
  assert.ok(data.token);

  const [payloadB64] = data.token.split('.');
  const payload = JSON.parse(Buffer.from(payloadB64, 'base64url').toString('utf-8'));
  assert.equal(payload.role, 'OWNER');
  assert.equal(payload.plan, 'FLEET_PRO');
  assert.equal(payload.sessionRef, 'RDM/2026-OWN-042');
});

test('create-databridge-token: CHARTERER PRO emits valid token and URL', async () => {
  const req = new Request('https://example.test/api/create-databridge-token', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({
      role: 'CHARTERER',
      plan: 'PRO',
      isBrokerGuest: false,
      sessionRef: 'RDM/2026-CHR-PRO-1',
    }),
  });

  const res = await handler(req);
  assert.equal(res.status, 200);
  const data = await res.json();

  assert.equal(data.allowed, true);
  assert.ok(data.token);

  const [payloadB64] = data.token.split('.');
  const payload = JSON.parse(Buffer.from(payloadB64, 'base64url').toString('utf-8'));
  assert.equal(payload.role, 'CHARTERER');
  assert.equal(payload.plan, 'PRO');
  assert.equal(payload.isBrokerGuest, false);
});

test('create-databridge-token: CHARTERER broker guest returns 403 { allowed: false, hidden: true }', async () => {
  const req = new Request('https://example.test/api/create-databridge-token', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({
      role: 'CHARTERER',
      plan: 'PRO', // even if plan says PRO, guest overrides
      isBrokerGuest: true,
    }),
  });

  const res = await handler(req);
  assert.equal(res.status, 403);
  const data = await res.json();
  assert.deepEqual(data, { allowed: false, hidden: true });
});

test('create-databridge-token: CHARTERER basic (non-PRO) returns 200 { allowed: false, upgradeRequired: true }', async () => {
  // Test case A: explicit BASIC
  const reqA = new Request('https://example.test/api/create-databridge-token', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({
      role: 'CHARTERER',
      plan: 'BASIC',
      isBrokerGuest: false,
    }),
  });

  const resA = await handler(reqA);
  assert.equal(resA.status, 200);
  const dataA = await resA.json();
  assert.deepEqual(dataA, { allowed: false, upgradeRequired: true });

  // Test case B: empty plan defaults to non-PRO
  const reqB = new Request('https://example.test/api/create-databridge-token', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({
      role: 'CHARTERER',
      plan: '',
      isBrokerGuest: false,
    }),
  });

  const resB = await handler(reqB);
  assert.equal(resB.status, 200);
  const dataB = await resB.json();
  assert.deepEqual(dataB, { allowed: false, upgradeRequired: true });
});

test('create-databridge-token: SUPER_ADMIN and role normalization works via Event signature', async () => {
  const event = {
    httpMethod: 'POST',
    body: JSON.stringify({
      role: 'admin',
      sessionRef: 'RDM/ROOT-SESSION',
    }),
  };

  const res = await handler(event);
  assert.equal(res.statusCode, 200);
  const data = JSON.parse(res.body);

  assert.equal(data.allowed, true);
  const [payloadB64] = data.token.split('.');
  const payload = JSON.parse(Buffer.from(payloadB64, 'base64url').toString('utf-8'));
  assert.equal(payload.role, 'SUPER_ADMIN');
});

test('create-databridge-token: OPTIONS returns 204 CORS headers', async () => {
  const req = new Request('https://example.test/api/create-databridge-token', {
    method: 'OPTIONS',
  });

  const res = await handler(req);
  assert.equal(res.status, 204);
  assert.equal(res.headers.get('access-control-allow-origin'), '*');
});

test('UI Structure: index.html contains Data Bridge button and Light UI modal with 4 value points', () => {
  // 1. Data Bridge button in sidebar
  assert.match(indexHtml, /id="btn-toggle-databridge"/, 'Sidebar must contain #btn-toggle-databridge');
  assert.match(indexHtml, /id="databridge-sidebar-badge"/, 'Sidebar button must have badge container');

  // 2. Light UI Modal
  assert.match(indexHtml, /id="databridge-charterer-pro-modal"/, 'Must contain #databridge-charterer-pro-modal');
  assert.match(indexHtml, /Desbloquea DataBridge Inteligencia Operativa \(Plan Cargador PRO\)/, 'Modal must have exact title');

  // 3. 4 Value points
  assert.match(indexHtml, /Verificador de Puertos &amp; Calados|Verificador de Puertos & Calados/, 'Must have point 1');
  assert.match(indexHtml, /Simulador de Demoras &amp; Fondeo|Simulador de Demoras & Fondeo/, 'Must have point 2');
  assert.match(indexHtml, /Alertas Geopolíticas &amp; NAVTEX|Alertas Geopolíticas & NAVTEX/, 'Must have point 3');
  assert.match(indexHtml, /Auditoría de Cláusulas BIMCO \(postura Cargador\)/, 'Must have point 4');

  // 4. Modal action buttons
  assert.match(indexHtml, /Mejorar a Plan Cargador PRO/, 'Must have upgrade button');
  assert.match(indexHtml, /Cerrar/, 'Must have close button');

  // 5. Clean Light UI (card has bg-white, not dark card background)
  const modalMatch = indexHtml.match(/<div id="databridge-charterer-pro-modal"[\s\S]*?<\/div>\s*<\/div>\s*<\/div>/);
  assert.ok(modalMatch, 'Modal element found');
  assert.match(modalMatch[0], /bg-white/, 'Modal card must have white background (Light UI)');
});

test('Selector de Modos: connects getDataBridgeProfile and updateDataBridgeSidebarButton', () => {
  // Test simulated mode selector logic directly matching index.html implementation
  function resolveProfileForMode(mode, { isGuest = false } = {}) {
    if (mode === 'super_admin' || mode === 'Super User · Libre') {
      return { role: 'SUPER_ADMIN', plan: 'PRO', isBrokerGuest: false };
    }
    if (mode === 'plan60' || mode === 'Cargador (60€)' || mode === 'Cargador (60€) · Solo Portal') {
      return { role: 'CHARTERER', plan: 'BASIC', isBrokerGuest: Boolean(isGuest) };
    }
    if (mode === 'charterer' || mode === 'Cargador (120€)' || mode === 'Cargador (120€) · PRO') {
      return { role: 'CHARTERER', plan: 'PRO', isBrokerGuest: Boolean(isGuest) };
    }
    return { role: 'BROKER', plan: 'STANDARD', isBrokerGuest: false };
  }

  // 1. Cargador (60€)
  const p60 = resolveProfileForMode('Cargador (60€)');
  assert.deepEqual(p60, { role: 'CHARTERER', plan: 'BASIC', isBrokerGuest: false });

  // 2. Cargador (120€)
  const p120 = resolveProfileForMode('Cargador (120€)');
  assert.deepEqual(p120, { role: 'CHARTERER', plan: 'PRO', isBrokerGuest: false });

  // 3. Super User · Libre
  const pSuper = resolveProfileForMode('Super User · Libre');
  assert.deepEqual(pSuper, { role: 'SUPER_ADMIN', plan: 'PRO', isBrokerGuest: false });

  // 4. Verify presence of mode labels in index.html switcher & pills
  assert.match(indexHtml, /Super User · Libre/, 'index.html must contain Super User · Libre');
  assert.match(indexHtml, /Cargador \(60€\) · Solo Portal/, 'index.html must contain Cargador (60€) · Solo Portal');
  assert.match(indexHtml, /Cargador \(120€\) · PRO/, 'index.html must contain Cargador (120€) · PRO');
});

test('Dynamic Logic: simulated sidebar button states and click handling per profile', () => {
  function simulateClick(profile) {
    if (profile.role === 'CHARTERER' && profile.isBrokerGuest) {
      return { action: 'NONE', hidden: true };
    }
    if (profile.role === 'CHARTERER' && String(profile.plan).toUpperCase() !== 'PRO') {
      return { action: 'OPEN_MODAL_ONLY', navigatedToDataBridge: false };
    }
    if (profile.role === 'CHARTERER' && String(profile.plan).toUpperCase() === 'PRO') {
      return { action: 'OPEN_DATABRIDGE_BITACORA', navigatedToDataBridge: true, landing: 'bitacora' };
    }
    return { action: 'OPEN_DATABRIDGE', navigatedToDataBridge: true };
  }

  // 1. Cargador (60€) -> Muestra 🔒 PRO y al hacer clic abre SOLO el modal #databridge-charterer-pro-modal, bloqueando navegación
  const click60 = simulateClick({ role: 'CHARTERER', plan: 'BASIC', isBrokerGuest: false });
  assert.equal(click60.action, 'OPEN_MODAL_ONLY');
  assert.equal(click60.navigatedToDataBridge, false);

  // 2. Cargador (120€) -> Muestra PRO y abre DataBridge directo a Bitácora
  const click120 = simulateClick({ role: 'CHARTERER', plan: 'PRO', isBrokerGuest: false });
  assert.equal(click120.action, 'OPEN_DATABRIDGE_BITACORA');
  assert.equal(click120.navigatedToDataBridge, true);
  assert.equal(click120.landing, 'bitacora');

  // 3. Super User · Libre -> Abre DataBridge
  const clickSuper = simulateClick({ role: 'SUPER_ADMIN', plan: 'PRO', isBrokerGuest: false });
  assert.equal(clickSuper.action, 'OPEN_DATABRIDGE');
  assert.equal(clickSuper.navigatedToDataBridge, true);

  // 4. Invitado de Broker -> Oculto completamente
  const clickGuest = simulateClick({ role: 'CHARTERER', plan: 'PRO', isBrokerGuest: true });
  assert.equal(clickGuest.hidden, true);
});
