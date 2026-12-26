import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import test from 'node:test';
import vm from 'node:vm';

const [indexHtml, contractRefJs, appStateTs] = await Promise.all([
  readFile(new URL('../index.html', import.meta.url), 'utf8'),
  readFile(new URL('../contract-reference.js', import.meta.url), 'utf8'),
  readFile(new URL('../netlify/functions/app-state.ts', import.meta.url), 'utf8'),
]);

test('1. index.html contains Data Bridge real-time session synchronization functions', () => {
  assert.match(indexHtml, /function getRealtimeDataBridgeSessionParams\(\)/);
  assert.match(indexHtml, /function buildDataBridgeSynchronizedUrl\(/);
  assert.match(indexHtml, /function openOrSyncDataBridgeWindow\(/);
  assert.match(indexHtml, /function persistActiveSessionToNeon\(/);
  assert.match(indexHtml, /function syncDataBridgeAndNeonOnStateChange\(/);
});

test('2. getRealtimeDataBridgeSessionParams extracts ref, role, view, uid, org accurately without demo leaks', () => {
  const sandbox = {
    window: {},
    document: {
      getElementById(id) {
        if (id === 'header-active-project-badge') return { textContent: 'RDM/2026-5849', dataset: { projectRef: 'RDM/2026-5849' } };
        return null;
      },
      querySelector() { return null; },
    },
    sessionStorage: {
      getItem(key) {
        if (key === 'seacharter_account_role') return 'owner';
        if (key === 'seacharter_user_id') return 'usr_real_9921';
        if (key === 'seacharter_organization_id') return 'org_rodahmar_01';
        return null;
      },
    },
    localStorage: {
      getItem() { return null; },
    },
  };
  sandbox.window = sandbox;

  // Extract getRealtimeDataBridgeSessionParams definition from index.html
  const fnMatch = indexHtml.match(/function getRealtimeDataBridgeSessionParams\(\)[\s\S]*?return\s*\{\s*ref[\s\S]*?\};\s*\}/);
  assert.ok(fnMatch, 'getRealtimeDataBridgeSessionParams must exist');

  vm.createContext(sandbox);
  vm.runInContext(`${fnMatch[0]}; this.getRealtimeDataBridgeSessionParams = getRealtimeDataBridgeSessionParams;`, sandbox);

  const params = sandbox.getRealtimeDataBridgeSessionParams();
  assert.equal(params.ref, 'RDM/2026-5849', 'Debe extraer la referencia activa real');
  assert.equal(params.role, 'owner', 'Debe normalizar el rol activo a owner');
  assert.equal(params.view, 'OWN', 'Debe normalizar la vista a OWN');
  assert.equal(params.uid, 'usr_real_9921', 'Debe extraer el userId real');
  assert.equal(params.org, 'org_rodahmar_01', 'Debe extraer el organizationId real');
});

test('3. buildDataBridgeSynchronizedUrl constructs URL with ref, role, view, uid, org and source=seacharter', () => {
  const sandbox = {
    window: {},
    URL: globalThis.URL,
  };
  sandbox.window = sandbox;

  const fnMatch = indexHtml.match(/function buildDataBridgeSynchronizedUrl\(rawBaseUrl, sessionParams\)[\s\S]*?return urlObj;\s*\}/);
  assert.ok(fnMatch, 'buildDataBridgeSynchronizedUrl must exist');

  vm.createContext(sandbox);
  vm.runInContext(`${fnMatch[0]}; this.buildDataBridgeSynchronizedUrl = buildDataBridgeSynchronizedUrl;`, sandbox);

  const sampleParams = {
    ref: 'RDM/2026-5849',
    role: 'broker',
    view: 'BRK',
    uid: 'usr_abc',
    org: 'org_xyz',
  };

  const urlObj = sandbox.buildDataBridgeSynchronizedUrl('https://calm-shortbread-55bcfc.netlify.app/', sampleParams);
  assert.equal(urlObj.searchParams.get('ref'), 'RDM/2026-5849');
  assert.equal(urlObj.searchParams.get('role'), 'broker');
  assert.equal(urlObj.searchParams.get('view'), 'BRK');
  assert.equal(urlObj.searchParams.get('uid'), 'usr_abc');
  assert.equal(urlObj.searchParams.get('org'), 'org_xyz');
  assert.equal(urlObj.searchParams.get('source'), 'seacharter');

  // Verify ref is omitted when empty
  const emptyRefUrl = sandbox.buildDataBridgeSynchronizedUrl('https://calm-shortbread-55bcfc.netlify.app/', {
    ref: '',
    role: 'broker',
  });
  assert.equal(emptyRefUrl.searchParams.has('ref'), false, 'No debe añadir ref si está vacío');
});

test('4. openOrSyncDataBridgeWindow targets databridge_core_pro and transmits COREPRO_SYNC_SESSION postMessage', () => {
  let openedTarget = '';
  let openedWindowName = '';
  const postedMessages = [];

  const mockWindow = {
    closed: false,
    location: { href: '' },
    focus() {},
    postMessage(msg, origin) {
      postedMessages.push({ msg, origin });
    },
  };

  const sandbox = {
    window: {
      __databridge_window: null,
      open(targetUrl, windowName) {
        openedTarget = targetUrl;
        openedWindowName = windowName;
        return mockWindow;
      },
    },
    setTimeout(cb) { cb(); },
  };
  sandbox.window.setTimeout = sandbox.setTimeout;

  const fnMatch = indexHtml.match(/function openOrSyncDataBridgeWindow\(targetUrl, targetOrigin, params\)[\s\S]*?return databridgeWin;\s*\}/);
  assert.ok(fnMatch, 'openOrSyncDataBridgeWindow must exist');

  vm.createContext(sandbox);
  vm.runInContext(`${fnMatch[0]}; this.openOrSyncDataBridgeWindow = openOrSyncDataBridgeWindow;`, sandbox);

  const sampleParams = {
    ref: 'RDM/2026-5849',
    role: 'super_admin',
    view: 'OWN',
    uid: 'usr_super',
    org: 'org_corepro',
  };

  const win = sandbox.openOrSyncDataBridgeWindow('https://calm-shortbread-55bcfc.netlify.app/?ref=RDM/2026-5849', 'https://calm-shortbread-55bcfc.netlify.app', sampleParams);

  assert.equal(openedWindowName, 'databridge_core_pro', 'Debe usar el nombre de ventana fijo databridge_core_pro');
  assert.equal(win, mockWindow);
  assert.ok(postedMessages.length >= 1, 'Debe haber enviado al menos un postMessage');
  assert.equal(postedMessages[0].msg.type, 'COREPRO_SYNC_SESSION');
  assert.equal(postedMessages[0].msg.ref, 'RDM/2026-5849');
  assert.equal(postedMessages[0].msg.role, 'super_admin');
  assert.equal(postedMessages[0].msg.view, 'OWN');
  assert.equal(postedMessages[0].msg.uid, 'usr_super');
  assert.equal(postedMessages[0].msg.org, 'org_corepro');
});

test('5. app-state backend persists (user_id, organization_id, role, ref) into user_sessions and app_state using scoped keys', () => {
  assert.match(appStateTs, /INSERT INTO user_sessions/);
  assert.match(appStateTs, /core_pro_active_session_\$\{userId\}/);
  assert.match(appStateTs, /core_pro_active_session_\$\{orgId\}/);
  assert.doesNotMatch(appStateTs, /'active_user_session'/);
});
