import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import test from 'node:test';
import vm from 'node:vm';

const [indexHtml, contractRefJs, appStateTs, databridgeHtml] = await Promise.all([
  readFile(new URL('../index.html', import.meta.url), 'utf8'),
  readFile(new URL('../contract-reference.js', import.meta.url), 'utf8'),
  readFile(new URL('../netlify/functions/app-state.ts', import.meta.url), 'utf8'),
  readFile(new URL('../public/databridge.html', import.meta.url), 'utf8'),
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

test('6. public/databridge.html blocks fetchRemoteActiveSessionState for OWNER role and seacharter-unauth-locked', async () => {
  // Static checks
  assert.match(databridgeHtml, /function isOwnerRoleActive\(\)/);
  assert.match(databridgeHtml, /function isUnauthLocked\(\)/);
  assert.match(databridgeHtml, /function isDataBridgeVisible\(\)/);
  assert.match(databridgeHtml, /if \(isOwnerRoleActive\(\)\) return null;/);
  assert.match(databridgeHtml, /if \(isUnauthLocked\(\)\) return null;/);

  // Behavioral check in VM sandbox
  const sandbox = {
    window: {},
    document: {
      hidden: false,
      body: { classList: { contains: (cls) => cls === 'dummy' } }
    },
    sessionStorage: {
      getItem(key) {
        if (key === 'seacharter_account_role') return 'owner';
        return null;
      }
    },
    localStorage: {
      getItem() { return null; }
    },
    URL: globalThis.URL,
    URLSearchParams: globalThis.URLSearchParams,
    createCoreProApiUrl: (path) => path,
    extractReferenceFromValue: (val) => val?.reference || val || '',
    updateActiveCoreProSession: () => {},
    fetchCalls: [],
    fetch: async (...args) => {
      sandbox.fetchCalls.push(args);
      return { ok: true, json: async () => ({ reference: '' }) };
    }
  };
  sandbox.window = sandbox;
  sandbox.window.parent = sandbox.window;

  const codeMatch = databridgeHtml.match(/function isOwnerRoleActive\(\)[\s\S]*?async function fetchRemoteActiveSessionState\(\)[\s\S]*?return null;\s*\}/);
  assert.ok(codeMatch, 'Must locate isOwnerRoleActive and fetchRemoteActiveSessionState definitions');

  vm.createContext(sandbox);
  vm.runInContext(`${codeMatch[0]}; this.fetchRemoteActiveSessionState = fetchRemoteActiveSessionState; this.isOwnerRoleActive = isOwnerRoleActive; this.isUnauthLocked = isUnauthLocked;`, sandbox);

  // 1. Role is owner -> must return null and NOT call fetch
  const resOwner = await sandbox.fetchRemoteActiveSessionState();
  assert.equal(resOwner, null, 'fetchRemoteActiveSessionState must return null when role is OWNER');
  assert.equal(sandbox.fetchCalls.length, 0, 'No fetch call must be made when role is OWNER');

  // 2. Role is broker, but parent is seacharter-unauth-locked
  sandbox.sessionStorage.getItem = (key) => key === 'seacharter_account_role' ? 'broker' : null;
  sandbox.window.parent = {
    document: {
      body: { classList: { contains: (cls) => cls === 'seacharter-unauth-locked' } }
    }
  };
  const resLocked = await sandbox.fetchRemoteActiveSessionState();
  assert.equal(resLocked, null, 'fetchRemoteActiveSessionState must return null when parent has seacharter-unauth-locked');
  assert.equal(sandbox.fetchCalls.length, 0, 'No fetch call must be made when parent has seacharter-unauth-locked');

  // 3. Document itself is seacharter-unauth-locked
  sandbox.window.parent = sandbox.window;
  sandbox.document.body.classList.contains = (cls) => cls === 'seacharter-unauth-locked';
  const resDocLocked = await sandbox.fetchRemoteActiveSessionState();
  assert.equal(resDocLocked, null, 'fetchRemoteActiveSessionState must return null when document is seacharter-unauth-locked');
  assert.equal(sandbox.fetchCalls.length, 0, 'No fetch call must be made when document has seacharter-unauth-locked');

  // 4. Tab is hidden
  sandbox.document.body.classList.contains = () => false;
  sandbox.document.hidden = true;
  const resHidden = await sandbox.fetchRemoteActiveSessionState();
  assert.equal(resHidden, null, 'fetchRemoteActiveSessionState must return null when document.hidden is true');
  assert.equal(sandbox.fetchCalls.length, 0, 'No fetch call must be made when tab is hidden');
});

test('7. public/databridge.html does not contain aggressive polling (< 60000ms) calling fetchRemoteActiveSessionState', () => {
  // Ensure refreshActiveSessionState does not trigger fetchRemoteActiveSessionState
  const refreshMatch = databridgeHtml.match(/function refreshActiveSessionState\(\)[\s\S]*?\n\s*\}/);
  assert.ok(refreshMatch, 'refreshActiveSessionState must exist');
  assert.doesNotMatch(refreshMatch[0], /fetchRemoteActiveSessionState/, 'refreshActiveSessionState must not invoke fetchRemoteActiveSessionState on missing reference');

  // Ensure there are no setIntervals with delay < 60000ms that call fetchRemoteActiveSessionState or refreshActiveSessionState
  assert.doesNotMatch(databridgeHtml, /setInterval\s*\(\s*refreshActiveSessionState\s*,\s*1000\s*\)/, 'Must not have 1s heartbeat timer calling refreshActiveSessionState');

  // Find all setInterval occurrences in databridgeHtml that touch session synchronization
  const setIntervalRegex = /setInterval\s*\(\s*([\s\S]*?),\s*(\d+)\s*\)/g;
  let match;
  let sessionSyncIntervalCount = 0;
  while ((match = setIntervalRegex.exec(databridgeHtml)) !== null) {
    const fnBody = match[1];
    const delay = parseInt(match[2], 10);
    if (/fetchRemoteActiveSessionState|refreshActiveSessionState/.test(fnBody)) {
      sessionSyncIntervalCount++;
      assert.ok(
        delay >= 60000,
        `setInterval calling session sync must have a delay of at least 60000ms (found ${delay}ms)`
      );
    }
  }
  assert.ok(sessionSyncIntervalCount >= 1, 'Debe existir el intervalo de resync de respaldo de 60000ms');
});
