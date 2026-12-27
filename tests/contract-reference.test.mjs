import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import test from 'node:test';
import vm from 'node:vm';

const utilitySource = await readFile(new URL('../contract-reference.js', import.meta.url), 'utf8');
const indexSource = await readFile(new URL('../index.html', import.meta.url), 'utf8');
const trackingSource = await readFile(new URL('../tracking-live.js', import.meta.url), 'utf8');
const viteSource = await readFile(new URL('../vite.config.js', import.meta.url), 'utf8');
const fixtureClientSource = await readFile(new URL('../public/fixture-reference-client.js', import.meta.url), 'utf8');

function loadUtility({ href = 'https://example.test/', sessionReference = '', localStore = new Map(), parent = undefined } = {}) {
  const session = new Map(sessionReference ? [['active_contract_ref', sessionReference]] : []);
  const local = localStore;
  const broadcastMessages = [];
  const location = new URL(href);
  let randomValue = 7;
  const listeners = new Map();
  const dispatchedEvents = [];
  let replaceStateCalls = 0;

  class MockBroadcastChannel {
    constructor(channelName) {
      this.name = channelName;
      this.closed = false;
    }
    postMessage(data) {
      if (this.closed) {
        throw new Error(`InvalidStateError: Channel '${this.name}' is closed.`);
      }
      broadcastMessages.push({ channel: this.name, data });
    }
    close() {
      this.closed = true;
    }
  }

  let referenceSequence = 1000;
  const window = {
    FixtureReferenceService: { create: () => `RDM/2026-${++referenceSequence}` },
    BroadcastChannel: MockBroadcastChannel,
    CustomEvent: class CustomEvent {
      constructor(type, options) {
        this.type = type;
        this.detail = options?.detail;
      }
    },
    crypto: {
      getRandomValues(values) {
        values.fill(randomValue);
        randomValue += 1;
        return values;
      },
    },
    addEventListener(event, handler) {
      listeners.set(event, handler);
    },
    dispatchEvent(event) {
      dispatchedEvents.push(event);
    },
    history: {
      state: null,
      replaceState(_state, _title, nextUrl) {
        replaceStateCalls += 1;
        const updated = new URL(nextUrl, location.href);
        location.href = updated.href;
      },
    },
    location,
    sessionStorage: {
      getItem: (key) => (session.has(key) ? session.get(key) : null),
      setItem: (key, value) => session.set(key, value),
      removeItem: (key) => session.delete(key),
    },
    localStorage: {
      getItem: (key) => (local.has(key) ? local.get(key) : null),
      setItem: (key, value) => local.set(key, value),
      removeItem: (key) => local.delete(key),
    },
  };
  window.parent = parent !== undefined ? parent : window;
  vm.runInNewContext(utilitySource, {
    window,
    console,
    URL,
    URLSearchParams,
    Uint32Array,
    Date,
    Math,
    CustomEvent: window.CustomEvent,
  });
  return {
    api: window.ContractReference,
    location,
    session,
    local,
    window,
    broadcastMessages,
    listeners,
    dispatchedEvents,
    getReplaceStateCalls: () => replaceStateCalls,
  };
}

test('URL ref has precedence and synchronizes session storage', () => {
  const { api, location, session } = loadUtility({
    href: 'https://example.test/app?ref=rdm%2Furl%2F2026-abcd',
    sessionReference: 'RDM/SESSION/2026-1111',
  });

  assert.equal(api.getActiveContractRef(), 'RDM/URL/2026-ABCD');
  assert.equal(session.get('active_contract_ref'), 'RDM/URL/2026-ABCD');
  assert.equal(location.searchParams.get('ref'), 'RDM/URL/2026-ABCD');
});

test('contract_ref is accepted and canonicalized as ref', () => {
  const { api, location } = loadUtility({ href: 'https://example.test/app?contract_ref=RDM%2FLEGACY%2F2026-2222' });

  assert.equal(api.getActiveContractRef(), 'RDM/LEGACY/2026-2222');
  assert.equal(location.searchParams.get('ref'), 'RDM/LEGACY/2026-2222');
  assert.equal(location.searchParams.has('contract_ref'), false);
});

test('session storage is used before generating a fallback', () => {
  const { api, location } = loadUtility({ sessionReference: 'RDM/SESSION/2026-3333' });

  assert.equal(api.getActiveContractRef(), 'RDM/SESSION/2026-3333');
  assert.equal(location.searchParams.get('ref'), 'RDM/SESSION/2026-3333');
});

test('fallback follows the maritime business format and persists immediately', () => {
  const { api, location, session } = loadUtility();
  const reference = api.getActiveContractRef();

  assert.match(reference, /^RDM\/\d{4}-\d{4}$/);
  assert.equal(session.get('active_contract_ref'), reference);
  assert.equal(location.searchParams.get('ref'), reference);
});

test('new estimation creates and persists a different temporary reference', () => {
  const { api, location, session } = loadUtility();
  const initialReference = api.getActiveContractRef();
  const nextReference = api.createNewReference();

  assert.match(nextReference, /^RDM\/\d{4}-\d{4}$/);
  assert.notEqual(nextReference, initialReference);
  assert.equal(session.get('active_contract_ref'), nextReference);
  assert.equal(location.searchParams.get('ref'), nextReference);
});

test('new estimation replaces a legacy reference with a fresh short reference', () => {
  const { api } = loadUtility({ sessionReference: 'RDM/2026-0042' });

  const next = api.createNewReference();
  assert.notEqual(next, 'RDM/2026-0042');
  assert.match(next, /^RDM\/\d{4}-\d{4}$/);
});

test('persists active session immediately to localStorage and emits via BroadcastChannel on active ref retrieval or change', () => {
  const { api, window, broadcastMessages } = loadUtility({ href: 'https://example.test/app?ref=RDM%2F2026-3306' });
  const activeRef = api.getActiveContractRef();

  assert.equal(activeRef, 'RDM/2026-3306');
  const stored = JSON.parse(window.localStorage.getItem('active_core_pro_session'));
  assert.equal(stored.reference, 'RDM/2026-3306');
  assert.ok(typeof stored.timestamp === 'number');

  assert.ok(broadcastMessages.some(
    (msg) => msg.channel === 'core_bridge_sync' && msg.data.reference === 'RDM/2026-3306',
  ));

  const updatedRef = api.setActiveContractRef('RDM/2026-4400');
  assert.equal(updatedRef, 'RDM/2026-4400');
  const updatedStored = JSON.parse(window.localStorage.getItem('active_core_pro_session'));
  assert.equal(updatedStored.reference, 'RDM/2026-4400');

  assert.ok(broadcastMessages.some(
    (msg) => msg.channel === 'core_bridge_sync' && msg.data.reference === 'RDM/2026-4400',
  ));
});

test('clears active session in localStorage and broadcasts on clear or pagehide', () => {
  const { api, window, broadcastMessages, listeners } = loadUtility({ href: 'https://example.test/app?ref=RDM%2F2026-3306' });
  api.getActiveContractRef();
  assert.ok(window.localStorage.getItem('active_core_pro_session') !== null);

  api.clearActiveSession();
  assert.equal(window.localStorage.getItem('active_core_pro_session'), null);
  assert.ok(broadcastMessages.some(
    (msg) => msg.channel === 'core_bridge_sync' && msg.data.type === 'active_core_pro_session_cleared',
  ));

  // Re-establish session then trigger pagehide
  api.setActiveContractRef('RDM/2026-5500');
  assert.ok(window.localStorage.getItem('active_core_pro_session') !== null);
  const pagehideHandler = listeners.get('pagehide');
  assert.ok(typeof pagehideHandler === 'function');
  pagehideHandler();
  assert.equal(window.localStorage.getItem('active_core_pro_session'), null);
});

test('all contractual modules consume the centralized reference', () => {
  assert.match(indexSource, /<script defer src="\/contract-reference\.js"><\/script>/);
  assert.match(indexSource, /function getSafeActiveContractRef/);
  assert.match(indexSource, /window\.ContractReference \|\| window\.ContractRefManager/);
  assert.match(indexSource, /\['quick-ref', 'gc-ref', 'asb-ref', 'tracking-live-contract-ref'\]/);
  assert.match(indexSource, /activeReference: window\.generateVoyageRef\?\.\(\) \|\| ''/);
  assert.match(indexSource, /referenceManager\?\.createNewReference\?\.\(true\)/);
  assert.match(indexSource, /activeReference: nextActiveReference/);
  assert.doesNotMatch(indexSource, /RDM\/2026-0604|RDM\/GC\/2026-0727-XXXX/);
  assert.doesNotMatch(indexSource, /dynamicRefGC|dynamicRefASB|suffixGC|suffixASB/);
});

test('production build copies the contract manager before the SPA fallback can handle requests', () => {
  assert.match(viteSource, /"contract-reference\.js"/);
  assert.match(indexSource, /installContractReferenceSafetyNet/);
  assert.match(indexSource, /globalObject\.ContractRefManager = fallbackManager/);
  assert.match(indexSource, /globalObject\.ContractReference = globalObject\.ContractReference \|\| fallbackManager/);
});

test('tab navigation tolerates missing reference and form auxiliaries', () => {
  const switchStart = indexSource.indexOf('function switchTab(tabId)');
  const switchEnd = indexSource.indexOf('function closeMobileSessionMenu()', switchStart);
  const switchSource = indexSource.slice(switchStart, switchEnd);
  assert.match(switchSource, /if \(!targetView\)/);
  assert.doesNotMatch(switchSource, /ContractReference|ContractRefManager|syncGlobalStateToForms|SeaCharterStore|syncPrintPolicyClass/);
  assert.match(switchSource, /return true/);
});

test('tracking preserves the entered reference when the API fails', () => {
  assert.match(trackingSource, /contractInput\.value = contractRef/);
  assert.match(trackingSource, /La referencia se conserva para reintentar/);
  assert.match(trackingSource, /inputMessage\.dataset\.state = 'warning'/);
  assert.doesNotMatch(trackingSource, /clearTrackingContract\(`\$\{error\?\.message/);
});

test('breaks infinite loop: calling setActiveContractRef with identical reference does not replaceState or re-dispatch events', () => {
  const { api, getReplaceStateCalls, dispatchedEvents, broadcastMessages } = loadUtility({
    href: 'https://example.test/app?ref=RDM%2F2026-1000',
  });

  const initialCalls = getReplaceStateCalls();
  const initialEventCount = dispatchedEvents.length;
  const initialBroadcastCount = broadcastMessages.length;

  // Setting the same reference repeatedly
  for (let i = 0; i < 10; i++) {
    const result = api.setActiveContractRef('RDM/2026-1000');
    assert.equal(result, 'RDM/2026-1000');
  }

  // No additional replaceState calls, no additional event dispatches, no extra broadcast spam
  assert.equal(getReplaceStateCalls(), initialCalls);
  assert.equal(dispatchedEvents.length, initialEventCount);
  assert.equal(broadcastMessages.length, initialBroadcastCount);

  // Changing reference once triggers exactly one update
  const updatedResult = api.setActiveContractRef('RDM/2026-2000');
  assert.equal(updatedResult, 'RDM/2026-2000');
  assert.equal(getReplaceStateCalls(), initialCalls + 1);
  assert.equal(dispatchedEvents.length, initialEventCount + 1);

  // Setting the new reference again does nothing
  api.setActiveContractRef('RDM/2026-2000');
  assert.equal(getReplaceStateCalls(), initialCalls + 1);
  assert.equal(dispatchedEvents.length, initialEventCount + 1);
});

test('changing roles (CHR -> OWN -> BRK -> OWN) preserves active reference without generating random numbers', () => {
  const activeOpRef = 'RDM/2026-3992';
  let createCallCount = 0;

  const { api, window, session } = loadUtility({
    href: 'https://example.test/app?ref=' + encodeURIComponent(activeOpRef),
    sessionReference: activeOpRef,
  });

  // Track if FixtureReferenceService.create is ever called unexpectedly
  const originalCreate = window.FixtureReferenceService.create;
  window.FixtureReferenceService.create = (force = false) => {
    createCallCount++;
    return originalCreate(force);
  };

  // Verify initial state
  assert.equal(api.getActiveContractRef(), activeOpRef);
  assert.equal(createCallCount, 0);

  // Simulate role transitions: CHR -> OWN -> BRK -> OWN
  const roles = ['charterer', 'owner', 'broker', 'owner'];
  for (const role of roles) {
    window.globalViewMode = role;
    window.dispatchEvent(new window.CustomEvent('globalviewmodechange', { detail: { mode: role } }));

    // Each role transition queries active reference
    const currentRef = api.getActiveContractRef();
    assert.equal(currentRef, activeOpRef, `Reference should stay ${activeOpRef} when in role ${role}`);

    // window.currentFixtureRef must stay intact
    assert.equal(window.currentFixtureRef, activeOpRef);
    assert.equal(session.get('active_contract_ref'), activeOpRef);
  }

  // Ensure NO random reference creation was triggered
  assert.equal(createCallCount, 0, 'No random reference creation should be triggered during role transitions');

  // Verify that only an explicit createNewReference(true) creates a new reference
  const newRef = api.createNewReference(true);
  assert.equal(createCallCount, 1, 'Explicit new reference must invoke creation');
  assert.notEqual(newRef, activeOpRef);
  assert.match(newRef, /^RDM\/2026-\d{4}$/);
});

test('persistence hierarchy respects window.currentFixtureRef and sessionStorage without URL param', () => {
  let createCallCount = 0;
  const { api, window } = loadUtility({
    href: 'https://example.test/app', // Clean URL without ?ref=
    sessionReference: 'RDM/2026-7788',
  });

  window.FixtureReferenceService.create = (force = false) => {
    createCallCount++;
    return 'RDM/2026-9999';
  };

  // With clean URL but existing session ref, it MUST NOT generate a new random ref
  const refFromSession = api.getActiveContractRef();
  assert.equal(refFromSession, 'RDM/2026-7788');
  assert.equal(createCallCount, 0);

  // When window.currentFixtureRef is set from an opened operation
  window.currentFixtureRef = 'RDM/2026-5555';
  api.setActiveContractRef('RDM/2026-5555');
  assert.equal(api.getActiveContractRef(), 'RDM/2026-5555');
  assert.equal(createCallCount, 0);
});

test('anti-loop circuit breaker: contract-reference:changed, contract-reference:cleared, and persistSessionToDatabase do not trigger infinite loop', async () => {
  let fixtureRefFetchCalls = 0;
  let appStatePostCalls = 0;
  let broadcastChannelInstances = 0;

  const session = new Map();
  const local = new Map();
  const location = new URL('https://example.test/app');
  const dispatchedEvents = [];

  const channelInstances = new Map();
  const channelObjects = new Map();

  class MonitoredBroadcastChannel {
    constructor(channelName) {
      this.name = channelName;
      this.closed = false;
      channelInstances.set(channelName, (channelInstances.get(channelName) || 0) + 1);
      channelObjects.set(channelName, this);
    }
    postMessage() {
      if (this.closed) {
        throw new Error(`InvalidStateError: Channel '${this.name}' is closed.`);
      }
    }
    close() {
      this.closed = true;
    }
  }

  const window = {
    BroadcastChannel: MonitoredBroadcastChannel,
    CustomEvent: class CustomEvent {
      constructor(type, options) {
        this.type = type;
        this.detail = options?.detail;
      }
    },
    crypto: {
      randomUUID: () => 'uuid-test-1234',
    },
    dispatchEvent(event) {
      dispatchedEvents.push(event);
    },
    history: {
      state: null,
      replaceState(_state, _title, nextUrl) {
        const updated = new URL(nextUrl, location.href);
        location.href = updated.href;
      },
    },
    location,
    sessionStorage: {
      getItem: (key) => (session.has(key) ? session.get(key) : null),
      setItem: (key, value) => session.set(key, value),
      removeItem: (key) => session.delete(key),
    },
    localStorage: {
      getItem: (key) => (local.has(key) ? local.get(key) : null),
      setItem: (key, value) => local.set(key, value),
      removeItem: (key) => local.delete(key),
    },
    fetch: async (url, options) => {
      const urlStr = String(url);
      if (urlStr.includes('/api/fixture-reference')) {
        fixtureRefFetchCalls++;
        return {
          ok: true,
          json: async () => ({ reference: 'RDM/2026-3800' }),
        };
      }
      if (urlStr.includes('/api/app-state') && options?.method === 'POST') {
        appStatePostCalls++;
        return {
          ok: true,
          json: async () => ({ success: true, reference: 'RDM/2026-3800' }),
        };
      }
      return { ok: true, json: async () => ({}) };
    },
    document: {
      body: { classList: { contains: () => false } },
      getElementById: () => null,
      querySelectorAll: () => [],
    },
  };

  vm.runInNewContext(utilitySource, {
    window,
    globalObject: window,
    console,
    URL,
    URLSearchParams,
    Uint32Array,
    Date,
    Math,
    CustomEvent: window.CustomEvent,
  });

  const api = window.ContractReference || window.ContractRefManager;
  assert.ok(api, 'ContractReference manager must be instantiated');

  // Initial reference generation (max 1 call when no ref exists)
  const initialRef = api.setActiveContractRef('RDM/2026-3800');
  assert.equal(initialRef, 'RDM/2026-3800');

  // Triggering persistSessionToDatabase multiple times for same reference
  for (let i = 0; i < 5; i++) {
    await api.persistSessionToDatabase('RDM/2026-3800', { user_id: 'u1', organization_id: 'org1', role: 'owner', view: 'OWN' }, true);
  }

  // Simulating events: contract-reference:changed, contract-reference:cleared
  window.dispatchEvent(new window.CustomEvent('contract-reference:changed', { detail: { reference: 'RDM/2026-3800' } }));
  api.clearActiveSession();
  window.dispatchEvent(new window.CustomEvent('contract-reference:cleared', { detail: { reference: '' } }));

  // Assertions:
  assert.equal(fixtureRefFetchCalls, 0, 'No loop of /api/fixture-reference calls');
  assert.equal(appStatePostCalls, 1, '/api/app-state must be called exactly once for RDM/2026-3800');
  assert.equal(channelInstances.get('seacharter_sync_channel'), 1, 'seacharter_sync_channel must have exactly 1 singleton instance');
  assert.equal(channelInstances.get('core_bridge_sync'), 1, 'core_bridge_sync must have exactly 1 singleton instance');

  // Verify singleton channels remain open after publishing and clearing session
  const bridgeChannel = channelObjects.get('core_bridge_sync');
  assert.ok(bridgeChannel, 'core_bridge_sync channel must exist');
  assert.equal(bridgeChannel.closed, false, 'core_bridge_sync channel must remain open after session publish and clear');
  assert.doesNotThrow(() => {
    bridgeChannel.postMessage({ type: 'active_core_pro_session', reference: 'RDM/2026-3800' });
  }, 'Posting message on core_bridge_sync after clearActiveSession must not throw InvalidStateError');

  const syncChannel = channelObjects.get('seacharter_sync_channel');
  assert.ok(syncChannel, 'seacharter_sync_channel must exist');
  assert.equal(syncChannel.closed, false, 'seacharter_sync_channel must remain open');
});

test('17. Modo OWNER bloquea autogeneración de /api/fixture-reference tras logout y cooldown impide bucles en escalera', async () => {
  let fixtureRefFetchCalls = 0;
  const session = new Map();
  const local = new Map();
  const location = new URL('https://example.test/app');
  const dispatchedEvents = [];

  class MockBroadcastChannel {
    constructor(channelName) {
      this.name = channelName;
      this.closed = false;
    }
    postMessage() {}
    close() { this.closed = true; }
  }

  const window = {
    BroadcastChannel: MockBroadcastChannel,
    CustomEvent: class CustomEvent {
      constructor(type, options) {
        this.type = type;
        this.detail = options?.detail;
      }
    },
    crypto: {
      randomUUID: () => 'uuid-test-5678',
    },
    dispatchEvent(event) {
      dispatchedEvents.push(event);
    },
    history: {
      state: null,
      replaceState(_state, _title, nextUrl) {
        const updated = new URL(nextUrl, location.href);
        location.href = updated.href;
      },
    },
    location,
    sessionStorage: {
      getItem: (key) => (session.has(key) ? session.get(key) : null),
      setItem: (key, value) => session.set(key, value),
      removeItem: (key) => session.delete(key),
    },
    localStorage: {
      getItem: (key) => (local.has(key) ? local.get(key) : null),
      setItem: (key, value) => local.set(key, value),
      removeItem: (key) => local.delete(key),
    },
    fetch: async (url, options) => {
      const urlStr = String(url);
      if (urlStr.includes('/api/fixture-reference')) {
        fixtureRefFetchCalls++;
        return {
          ok: true,
          json: async () => ({ reference: 'RDM/2026-9999' }),
        };
      }
      return { ok: true, json: async () => ({}) };
    },
    document: {
      body: { classList: { contains: () => false } },
      getElementById: () => null,
      querySelectorAll: () => [],
    },
    currentFixtureRef: '',
    activeProjectRef: '',
    State: { activeReference: '', activeProjectRef: '' },
  };

  // Run fixture-reference-client first
  vm.runInNewContext(fixtureClientSource, {
    globalThis: window,
    root: window,
    console,
    Date,
    Math,
    CustomEvent: window.CustomEvent,
  });

  // Run contract-reference.js
  vm.runInNewContext(utilitySource, {
    window,
    globalObject: window,
    console,
    URL,
    URLSearchParams,
    Uint32Array,
    Date,
    Math,
    CustomEvent: window.CustomEvent,
  });

  const api = window.ContractReference || window.ContractRefManager;
  assert.ok(api, 'ContractReference manager must be instantiated');

  // Wait for initial mount promise to settle, then clear session
  await new Promise((r) => setTimeout(r, 30));
  api.clearActiveSession();
  fixtureRefFetchCalls = 0; // Reset counter post-logout
  const currentRefAfterClear = typeof api.getCurrentReference === 'function' ? api.getCurrentReference() : (window.getCurrentReference ? window.getCurrentReference() : '');
  assert.equal(currentRefAfterClear, '', 'Expediente debe estar vacío tras logout');

  // b) Login simulado con rol OWNER
  session.set('seacharter_user_role', 'OWNER');
  session.set('seacharter_account_role', 'owner');
  window.currentView = 'OWNER';

  // c) Invocaciones repetidas de getActiveContractRef y eventos contract-reference:changed
  for (let i = 0; i < 10; i++) {
    const ref = api.getActiveContractRef();
    assert.equal(ref, '', 'En modo OWNER getActiveContractRef debe retornar vacío sin generar');
    window.dispatchEvent(new window.CustomEvent('contract-reference:changed', { detail: { reference: '' } }));
  }

  // d) Verificar que /api/fixture-reference se llamó EXACTAMENTE 0 veces en modo OWNER
  assert.equal(fixtureRefFetchCalls, 0, '/api/fixture-reference no debe llamarse jamás en modo OWNER');

  // e) Ahora cambiar a modo BROKER con expediente vacío:
  session.set('seacharter_user_role', 'BROKER');
  session.set('seacharter_account_role', 'broker');
  window.currentView = 'BROKER';

  // Invocación automática en modo BROKER
  api.getActiveContractRef();
  // Ráfagas inmediatas repetidas dentro de la ventana de cooldown de 5000ms
  for (let i = 0; i < 10; i++) {
    api.getActiveContractRef();
    window.FixtureReferenceService.create();
  }

  // Esperar resolución de promesas pendientes
  await new Promise((r) => setTimeout(r, 50));

  // Verificar que el circuit breaker / cooldown impide más de 1 llamada automática
  assert.equal(fixtureRefFetchCalls, 1, 'El circuit breaker/cooldown debe limitar a máximo 1 llamada automática en ráfaga');
});




