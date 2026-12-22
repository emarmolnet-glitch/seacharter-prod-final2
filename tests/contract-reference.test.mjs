import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import test from 'node:test';
import vm from 'node:vm';

const utilitySource = await readFile(new URL('../contract-reference.js', import.meta.url), 'utf8');
const indexSource = await readFile(new URL('../index.html', import.meta.url), 'utf8');
const trackingSource = await readFile(new URL('../tracking-live.js', import.meta.url), 'utf8');
const viteSource = await readFile(new URL('../vite.config.js', import.meta.url), 'utf8');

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
    }
    postMessage(data) {
      broadcastMessages.push({ channel: this.name, data });
    }
    close() {}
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




