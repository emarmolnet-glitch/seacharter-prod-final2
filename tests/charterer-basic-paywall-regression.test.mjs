import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import path from 'node:path';
import vm from 'node:vm';

const indexHtml = readFileSync(path.resolve('./index.html'), 'utf8');
const workspaceSource = readFileSync(path.resolve('./src/components/ShipperPortalWorkspace.jsx'), 'utf8');
const appNotificationHostSource = readFileSync(path.resolve('./src/components/AppNotificationHost.jsx'), 'utf8');
const kycModalSource = readFileSync(path.resolve('./src/components/ShipperKycOnboardingModal.jsx'), 'utf8');

// ---------------------------------------------------------------------------
// TEST 1: Atributos data-plan-gate-exempt en AppNotificationHost y portales
// ---------------------------------------------------------------------------
test('1. AppNotificationHost y modales de ShipperPortalWorkspace declaran data-plan-gate-exempt="true"', () => {
  // AppNotificationHost root, overlay, card, y botones
  assert.match(
    appNotificationHostSource,
    /rootEl\.setAttribute\(\s*['"]data-plan-gate-exempt['"]\s*,\s*['"]true['"]\s*\)/,
    'seacharter-notification-host-root debe tener data-plan-gate-exempt="true"'
  );
  assert.match(
    appNotificationHostSource,
    /id="seacharter-modal-overlay"[^>]*data-plan-gate-exempt="true"/,
    '#seacharter-modal-overlay debe tener data-plan-gate-exempt="true"'
  );
  assert.match(
    appNotificationHostSource,
    /id="seacharter-modal-card"[^>]*data-plan-gate-exempt="true"/,
    '#seacharter-modal-card debe tener data-plan-gate-exempt="true"'
  );
  assert.match(
    appNotificationHostSource,
    /id="btn-confirm-modal-confirm"[^>]*data-plan-gate-exempt="true"/,
    '#btn-confirm-modal-confirm debe tener data-plan-gate-exempt="true"'
  );
  assert.match(
    appNotificationHostSource,
    /id="btn-confirm-modal-cancel"[^>]*data-plan-gate-exempt="true"/,
    '#btn-confirm-modal-cancel debe tener data-plan-gate-exempt="true"'
  );

  // ShipperPortalWorkspace modales/portales
  assert.match(
    workspaceSource,
    /chartererDetailsModalOpen[\s\S]*?data-plan-gate-exempt="true"/,
    'Modal de detalles C/P debe tener data-plan-gate-exempt="true"'
  );
  assert.match(
    workspaceSource,
    /recapAdjustModalOpen[\s\S]*?data-plan-gate-exempt="true"/,
    'Modal de ajuste de recap debe tener data-plan-gate-exempt="true"'
  );
  assert.match(
    workspaceSource,
    /cpCorrectionModalOpen[\s\S]*?data-plan-gate-exempt="true"/,
    'Modal de corrección de C/P debe tener data-plan-gate-exempt="true"'
  );
  assert.match(
    workspaceSource,
    /activeBlindSpecVessel[\s\S]*?data-plan-gate-exempt="true"/,
    'Modal de especificaciones ciegas debe tener data-plan-gate-exempt="true"'
  );

  // ShipperKycOnboardingModal
  assert.match(
    kycModalSource,
    /data-plan-gate-exempt="true"/,
    'ShipperKycOnboardingModal debe tener data-plan-gate-exempt="true"'
  );
});

// ---------------------------------------------------------------------------
// TEST 2: Interceptor global de index.html excluye confirmaciones y alertas
// ---------------------------------------------------------------------------
test('2. El interceptor de clics en index.html excluye explícitamente diálogos y botones de confirmación', () => {
  assert.match(
    indexHtml,
    /e\.target\.closest\(['"]\[data-plan-gate-exempt\]['"]\)/,
    'El interceptor de clics debe excluir [data-plan-gate-exempt]'
  );
  assert.match(
    indexHtml,
    /e\.target\.closest\(['"]#seacharter-notification-host-root['"]\)/,
    'El interceptor de clics debe excluir #seacharter-notification-host-root'
  );
  assert.match(
    indexHtml,
    /e\.target\.closest\(['"]#seacharter-modal-overlay['"]\)/,
    'El interceptor de clics debe excluir #seacharter-modal-overlay'
  );
  assert.match(
    indexHtml,
    /e\.target\.closest\(['"]#btn-confirm-modal-confirm['"]\)/,
    'El interceptor de clics debe excluir #btn-confirm-modal-confirm'
  );
  assert.match(
    indexHtml,
    /e\.target\.closest\(['"]#btn-confirm-modal-cancel['"]\)/,
    'El interceptor de clics debe excluir #btn-confirm-modal-cancel'
  );
});

// ---------------------------------------------------------------------------
// TEST 3: Simulación de ejecución del interceptor de clics bajo Plan 60 €
// ---------------------------------------------------------------------------
test('3. En modo Cargador Básico (60€), Confirmar aceptación NO dispara paywall y módulos PRO SÍ lo disparan', () => {
  let upgradeRequested = null;
  let clickPrevented = false;
  let clickStopped = false;

  const sandbox = {
    window: {
      isCharterer60Mode: () => true,
      getAccountRoleLock: () => 'charterer',
      openPlanUpgradeModal: (label) => {
        upgradeRequested = label;
      },
      openDataBridgeChartererProModal: () => {
        upgradeRequested = 'DataBridge';
      },
    },
  };

  // Extraer el cuerpo del listener de clics de index.html
  const listenerComment = '// Interceptor delegado en fase de captura para bloquear clics externos cuando está activo el plan 60 € o rol restringido';
  const listenerStart = indexHtml.indexOf("document.addEventListener('click', function(e) {", indexHtml.indexOf(listenerComment));
  assert.ok(listenerStart > 0, 'Debe existir el listener de click en index.html');
  const listenerEnd = indexHtml.indexOf('}, true);', listenerStart);
  const handlerFnCode = indexHtml.slice(listenerStart + "document.addEventListener('click', ".length, listenerEnd + 1);

  // Helper para simular elementos del DOM con .closest()
  function makeMockElement({ id = '', className = '', textContent = '', dataset = {}, attributes = {}, parent = null }) {
    const el = {
      id,
      className,
      textContent,
      dataset,
      getAttribute: (k) => attributes[k] || (k === 'id' ? id : (k === 'class' ? className : null)),
      parent,
      closest: (sel) => {
        const selectors = sel.split(',').map((s) => s.trim());
        for (const s of selectors) {
          if (s.startsWith('#') && el.id === s.slice(1)) return el;
          if (s.startsWith('.') && el.className.split(/\s+/).includes(s.slice(1))) return el;
          if (s.startsWith('[') && s.endsWith(']')) {
            const attrMatch = s.slice(1, -1).match(/^([a-zA-Z0-9_-]+)(?:="([^"]*)")?$/);
            if (attrMatch) {
              const [, attrName, attrVal] = attrMatch;
              if (attrVal !== undefined) {
                if (el.getAttribute(attrName) === attrVal || el.dataset[attrName.replace(/^data-/, '')] === attrVal) return el;
              } else {
                if (el.getAttribute(attrName) != null || el.dataset[attrName.replace(/^data-/, '')] != null) return el;
              }
            }
          }
          if (s === 'button' && (el.tagName === 'BUTTON' || el.id.startsWith('btn-') || el.className.includes('btn'))) return el;
          if (s.includes('.sidebar-nav-item') && el.className.includes('sidebar-nav-item')) return el;
          if (s.includes('.tab-btn') && el.className.includes('tab-btn')) return el;
        }
        return el.parent ? el.parent.closest(sel) : null;
      },
    };
    return el;
  }

  function simulateClickOn(element) {
    upgradeRequested = null;
    clickPrevented = false;
    clickStopped = false;

    const mockEvent = {
      target: element,
      preventDefault: () => { clickPrevented = true; },
      stopPropagation: () => { clickStopped = true; },
    };

    const ctx = {
      ...sandbox,
      e: mockEvent,
    };

    const scriptCode = `
      const clickHandler = ${handlerFnCode};
      clickHandler(e);
    `;

    vm.runInNewContext(scriptCode, ctx);
    return {
      upgradeRequested,
      clickPrevented,
      clickStopped,
    };
  }

  // 3.1 Botón "Confirmar aceptación" dentro de maritimeConfirm (#btn-confirm-modal-confirm)
  const hostRoot = makeMockElement({ id: 'seacharter-notification-host-root', attributes: { 'data-plan-gate-exempt': 'true', 'data-allow-charterer-60': 'true' } });
  const overlay = makeMockElement({ id: 'seacharter-modal-overlay', className: 'sc-modal-backdrop', attributes: { 'data-plan-gate-exempt': 'true', 'data-allow-charterer-60': 'true', 'data-modal-backdrop': 'true' }, parent: hostRoot });
  const card = makeMockElement({ id: 'seacharter-modal-card', attributes: { 'data-plan-gate-exempt': 'true', 'data-allow-charterer-60': 'true' }, parent: overlay });
  const confirmBtn = makeMockElement({ id: 'btn-confirm-modal-confirm', textContent: 'Confirmar aceptación', attributes: { 'data-plan-gate-exempt': 'true', 'data-allow-charterer-60': 'true', 'data-solid-action': 'true' }, parent: card });

  const confirmRes = simulateClickOn(confirmBtn);
  assert.equal(confirmRes.upgradeRequested, null, 'Hacer clic en "Confirmar aceptación" NUNCA debe disparar modal de upgrade');
  assert.equal(confirmRes.clickPrevented, false, 'El clic en "Confirmar aceptación" debe permitirse sin preventDefault');

  // 3.2 Botón "Cancelar" dentro de maritimeConfirm (#btn-confirm-modal-cancel)
  const cancelBtn = makeMockElement({ id: 'btn-confirm-modal-cancel', textContent: 'Cancelar', attributes: { 'data-plan-gate-exempt': 'true', 'data-allow-charterer-60': 'true' }, parent: card });
  const cancelRes = simulateClickOn(cancelBtn);
  assert.equal(cancelRes.upgradeRequested, null, 'Hacer clic en "Cancelar" NUNCA debe disparar modal de upgrade');
  assert.equal(cancelRes.clickPrevented, false, 'El clic en "Cancelar" debe permitirse sin preventDefault');

  // 3.3 Botones dentro de modal de detalles C/P
  const cpModalBackdrop = makeMockElement({ className: 'sc-modal-backdrop', attributes: { 'data-plan-gate-exempt': 'true', 'data-allow-charterer-60': 'true', 'data-modal-backdrop': 'true' } });
  const cpSubmitBtn = makeMockElement({ id: 'btn-submit-cp-details', textContent: 'Enviar Detalles Operativos', parent: cpModalBackdrop });
  const cpRes = simulateClickOn(cpSubmitBtn);
  assert.equal(cpRes.upgradeRequested, null, 'Hacer clic en enviar detalles C/P NUNCA debe disparar modal de upgrade');

  // 3.4 Módulos PRO reales: Botón Calculadora en Sidebar -> SÍ debe bloquear
  const sidebar = makeMockElement({ id: 'app-navigation-sidebar' });
  const calcBtn = makeMockElement({
    id: 'tab-btn-estimator',
    className: 'tab-btn sidebar-nav-item',
    textContent: 'Calculadora de Viajes',
    dataset: { moduleId: 'estimator', moduleName: 'Calculadora de Viajes & Fletes TCE' },
    parent: sidebar
  });
  const calcRes = simulateClickOn(calcBtn);
  assert.equal(calcRes.upgradeRequested, 'Calculadora de Viajes & Fletes TCE', 'Clic en Calculadora debe bloquear y pedir upgrade');
  assert.equal(calcRes.clickPrevented, true, 'Clic en Calculadora debe invocar preventDefault');

  // 3.5 Módulos PRO reales: DataBridge -> SÍ debe bloquear
  const databridgeBtn = makeMockElement({ id: 'btn-toggle-databridge', textContent: 'DataBridge Hub' });
  const dbRes = simulateClickOn(databridgeBtn);
  assert.equal(dbRes.upgradeRequested, 'DataBridge', 'Clic en DataBridge debe bloquear y pedir upgrade');

  // 3.6 Módulos PRO reales: LandCharter -> SÍ debe bloquear
  const landCharterBtn = makeMockElement({ id: 'btn-open-land-charter', textContent: 'LandCharter' });
  const lcRes = simulateClickOn(landCharterBtn);
  assert.equal(lcRes.upgradeRequested, 'LandCharter', 'Clic en LandCharter debe bloquear y pedir upgrade');

  // 3.7 Módulos PRO reales: Cambio de rol Armador -> SÍ debe bloquear
  const roleSwitchBtn = makeMockElement({ id: 'btn-view-mode-owner', textContent: 'Vista Armador' });
  const roleRes = simulateClickOn(roleSwitchBtn);
  assert.equal(roleRes.upgradeRequested, 'Cambio de rol (OWN / BRK)', 'Clic en cambio de rol debe bloquear y pedir upgrade');
});

// ---------------------------------------------------------------------------
// TEST 4: maritimeConfirm resuelve promesas correctamente con confirm/cancel
// ---------------------------------------------------------------------------
test('4. maritimeConfirm y confirmApp resuelven correctamente true en confirmación y false en cancelación', async () => {
  const { maritimeConfirm } = await import('../src/utils/maritimeDialogs.mjs');
  const { subscribeConfirm, _resetNotifierForTesting } = await import('../src/utils/appNotifier.mjs');

  _resetNotifierForTesting();

  // A) Simular aceptación de oferta -> confirmación resuelve true
  let listenerCalled = false;
  const unsub = subscribeConfirm(({ action, modal }) => {
    if (action === 'open') {
      listenerCalled = true;
      assert.equal(modal.confirmText, 'Confirmar aceptación');
      assert.equal(modal.variant, 'success');
      // Resolver positivamente
      modal.resolve(true);
    }
  });

  const promptText = "¿Confirmar aceptación de la oferta bajo 'Subject to Recap / Stem'?";
  const confirmPromise = maritimeConfirm(promptText, {
    title: 'Confirmar aceptación',
    confirmText: 'Confirmar aceptación',
    cancelText: 'Cancelar',
    variant: 'success'
  });

  const result = await confirmPromise;
  assert.equal(listenerCalled, true, 'subscribeConfirm debe haber recibido el modal');
  assert.equal(result, true, 'maritimeConfirm debe resolver true al confirmar');
  unsub();

  // B) Simular cancelación -> resuelve false
  let cancelCalled = false;
  const unsubCancel = subscribeConfirm(({ action, modal }) => {
    if (action === 'open') {
      cancelCalled = true;
      modal.resolve(false);
    }
  });

  const cancelResult = await maritimeConfirm(promptText, {
    title: 'Confirmar aceptación',
    confirmText: 'Confirmar aceptación',
    cancelText: 'Cancelar',
    variant: 'success'
  });

  assert.equal(cancelCalled, true, 'subscribeConfirm debe haber recibido el modal de cancelación');
  assert.equal(cancelResult, false, 'maritimeConfirm debe resolver false al cancelar');
  unsubCancel();
});

// ---------------------------------------------------------------------------
// TEST 5: Banner de prueba gratuita tiene contraste explícito inmune a CSS global
// ---------------------------------------------------------------------------
test('5. Banner de prueba gratuita define fondo claro #fffbeb, contador con data-solid-action y color explícito', () => {
  const bannerFnStart = indexHtml.indexOf('function updateChartererTrialBanner() {');
  const bannerFnEnd = indexHtml.indexOf('window.updateChartererTrialBanner = updateChartererTrialBanner;', bannerFnStart);
  assert.ok(bannerFnStart > 0 && bannerFnEnd > bannerFnStart, 'updateChartererTrialBanner debe estar definido');
  const bannerCode = indexHtml.slice(bannerFnStart, bannerFnEnd);

  // Contenedor con fondo claro explícito
  assert.match(bannerCode, /style="[^"]*background-color:\s*#fffbeb\s*!important/);
  assert.match(bannerCode, /border-bottom:\s*1px\s+solid\s+#fde68a\s*!important/);
  assert.match(bannerCode, /color:\s*#0f172a\s*!important/);

  // Píldora de días restantes con data-solid-action="true" y fondo #b45309 con color blanco
  assert.match(bannerCode, /data-solid-action="true"[^>]*background-color:\s*#b45309\s*!important/);
  assert.match(bannerCode, /data-solid-action="true"[^>]*color:\s*#ffffff\s*!important/);

  // Texto secundario con color explícito #475569
  assert.match(bannerCode, /style="[^"]*color:\s*#475569\s*!important/);

  // Fallback seguro de días (nunca NaN o undefined)
  assert.match(bannerCode, /trialDaysTotal/);
  assert.match(bannerCode, /Number\.isFinite\(daysRemaining\)/);
});

// ---------------------------------------------------------------------------
// TEST 6: Aislamiento Multi-Tenant y resolución unificada para cuenta aislada
// ---------------------------------------------------------------------------
test('6. Cuenta de cargador real aislada (org 38da202f-...) puede aceptar su oferta y se bloquea acceso a otras orgs', async () => {
  const esbuild = (await import('esbuild')).default;
  const { createRequire } = await import('node:module');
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

  const chartererModule = loadTs('./netlify/functions/charterer-portal.ts');
  const { resolveChartererOrgId, normalizeOrgUuid } = chartererModule;

  const isolatedOrgId = '38da202f-b87d-40b6-adf6-599b455145f5';
  const otherOrgId = '932bff23-0f2c-5a23-b234-66a15de9f111';

  // 1. Sesión de cargador real con organización propia
  const realChartererSession = {
    userId: 'usr-real-charterer-uuid',
    organizationId: isolatedOrgId,
    role: 'CHARTERER',
    email: 'cargador@valencia.com',
    fullName: 'Cargador Valencia SL',
    orgName: 'Valencia Skikda Charters',
    orgType: 'CHARTERER',
  };

  const reqSameOrg = new Request('http://localhost/api/v1/charterer/inquiries/inq-123', {
    method: 'POST',
    headers: {
      'x-organization-id': isolatedOrgId,
      'x-user-id': realChartererSession.userId,
    },
  });

  const resolvedOrgId = resolveChartererOrgId(realChartererSession, reqSameOrg);
  assert.equal(
    normalizeOrgUuid(resolvedOrgId),
    normalizeOrgUuid(isolatedOrgId),
    'resolveChartererOrgId debe resolver la organización del cargador real, nunca caer en la demo'
  );

  // 2. Simulación de comprobación de permisos para su propia carga
  const ownInquiry = { id: 'inq-own-1', charterer_org_id: isolatedOrgId.toUpperCase() };
  const canAcceptOwn = normalizeOrgUuid(ownInquiry.charterer_org_id) === normalizeOrgUuid(resolvedOrgId);
  assert.equal(canAcceptOwn, true, 'El cargador real debe tener permisos para aceptar su propio requerimiento');

  // 3. Simulación de comprobación de permisos para carga de OTRA organización
  const foreignInquiry = { id: 'inq-foreign-1', charterer_org_id: otherOrgId };
  const canAcceptForeign = normalizeOrgUuid(foreignInquiry.charterer_org_id) === normalizeOrgUuid(resolvedOrgId);
  assert.equal(canAcceptForeign, false, 'El cargador real NO debe poder operar cargas de otra organización (Zero-Leak 403)');

  // 4. Verificación estática de que ShipperPortalWorkspace usa fetchJsonSafe para mutaciones
  assert.match(
    workspaceSource,
    /const\s+handleAcceptQuote\s*=\s*async[\s\S]*?fetchJsonSafe\(`\/api\/v1\/charterer\/inquiries\/\$\{inq\.id\}`/,
    'handleAcceptQuote debe invocar fetchJsonSafe con cabeceras de autorización y credenciales'
  );
  assert.match(
    workspaceSource,
    /const\s+handleSendCounterOffer\s*=\s*async[\s\S]*?fetchJsonSafe\(`\/api\/v1\/charterer\/inquiries\/\$\{inq\.id\}`/,
    'handleSendCounterOffer debe invocar fetchJsonSafe'
  );
  assert.match(
    workspaceSource,
    /const\s+handleDeclineQuote\s*=\s*async[\s\S]*?fetchJsonSafe\(`\/api\/v1\/charterer\/inquiries\/\$\{inq\.id\}`/,
    'handleDeclineQuote debe invocar fetchJsonSafe'
  );
  assert.match(
    workspaceSource,
    /credentials:\s*options\.credentials\s*\|\|\s*'include'/,
    'fetchJsonSafe debe enviar credentials: "include" por defecto'
  );
  assert.match(
    workspaceSource,
    /'Authorization':\s*`Bearer \$\{activeUserId\}`/,
    'fetchJsonSafe debe enviar cabecera Authorization: Bearer'
  );
});

test('8. Bajo Plan 60 € (Cargador Básico), el botón "Aceptar Fixture Recap" y handleChartererAcceptRecap NO disparan "Aceptar Recap" ni openPlanUpgradeModal', () => {
  // 1. Verificación en ShipperPortalWorkspace.jsx: botones de recap y C/P poseen atributos de exención
  const freshWorkspaceSource = readFileSync(path.resolve('./src/components/ShipperPortalWorkspace.jsx'), 'utf8');

  assert.match(
    freshWorkspaceSource,
    /handleChartererAcceptRecap[\s\S]*?data-plan-gate-exempt="true"[\s\S]*?data-allow-charterer-60="true"/,
    'Botón de Aceptar Fixture Recap debe incluir data-plan-gate-exempt="true" y data-allow-charterer-60="true"'
  );
  assert.match(
    freshWorkspaceSource,
    /setRecapAdjustModalOpen[\s\S]*?data-plan-gate-exempt="true"[\s\S]*?data-allow-charterer-60="true"/,
    'Botón de Solicitar ajuste de Recap debe incluir data-plan-gate-exempt="true" y data-allow-charterer-60="true"'
  );
  assert.match(
    freshWorkspaceSource,
    /handleChartererVerifyCp[\s\S]*?data-plan-gate-exempt="true"[\s\S]*?data-allow-charterer-60="true"/,
    'Botón de Conforme con Charter Party debe incluir data-plan-gate-exempt="true" y data-allow-charterer-60="true"'
  );

  // 2. Simulación en el interceptor de clics de index.html
  const freshIndexHtml = readFileSync(path.resolve('./index.html'), 'utf8');
  let upgradeRequested = null;
  let clickPrevented = false;

  const sandbox = {
    window: {
      isCharterer60Mode: () => true,
      getAccountRoleLock: () => 'charterer',
      openPlanUpgradeModal: (label) => {
        upgradeRequested = label;
      },
    },
  };

  const listenerComment = '// Interceptor delegado en fase de captura para bloquear clics externos cuando está activo el plan 60 € o rol restringido';
  const listenerStart = freshIndexHtml.indexOf("document.addEventListener('click', function(e) {", freshIndexHtml.indexOf(listenerComment));
  const listenerEnd = freshIndexHtml.indexOf('}, true);', listenerStart);
  const handlerFnCode = freshIndexHtml.slice(listenerStart + "document.addEventListener('click', ".length, listenerEnd + 1);

  function makeMockElement({ id = '', className = '', textContent = '', attributes = {}, parent = null }) {
    const el = {
      id,
      className,
      textContent,
      dataset: {},
      getAttribute: (k) => attributes[k] || (k === 'id' ? id : (k === 'class' ? className : null)),
      parent,
      closest: (sel) => {
        const selectors = sel.split(',').map((s) => s.trim());
        for (const s of selectors) {
          if (s.startsWith('#') && el.id === s.slice(1)) return el;
          if (s.startsWith('.') && el.className.split(/\s+/).includes(s.slice(1))) return el;
          if (s.startsWith('[') && s.endsWith(']')) {
            const attrMatch = s.slice(1, -1).match(/^([a-zA-Z0-9_-]+)(?:="([^"]*)")?$/);
            if (attrMatch) {
              const [, attrName, attrVal] = attrMatch;
              if (attrVal !== undefined) {
                if (el.getAttribute(attrName) === attrVal) return el;
              } else {
                if (el.getAttribute(attrName) != null) return el;
              }
            }
          }
          if (s === 'button') return el;
        }
        return el.parent ? el.parent.closest(sel) : null;
      },
    };
    return el;
  }

  function simulateClick(element) {
    upgradeRequested = null;
    clickPrevented = false;
    const mockEvent = {
      target: element,
      preventDefault: () => { clickPrevented = true; },
      stopPropagation: () => {},
    };
    const ctx = { ...sandbox, e: mockEvent };
    vm.runInNewContext(`(${handlerFnCode})(e);`, ctx);
    return { upgradeRequested, clickPrevented };
  }

  // A) Clic en botón "✅ Aceptar Fixture Recap"
  const acceptRecapBtn = makeMockElement({
    textContent: '✅ Aceptar Fixture Recap',
    attributes: { 'data-plan-gate-exempt': 'true', 'data-allow-charterer-60': 'true', 'data-solid-action': 'true' },
  });
  const resAccept = simulateClick(acceptRecapBtn);
  assert.equal(resAccept.upgradeRequested, null, 'El botón "Aceptar Fixture Recap" NUNCA debe disparar openPlanUpgradeModal');
  assert.equal(resAccept.clickPrevented, false, 'El botón "Aceptar Fixture Recap" debe permitir el clic sin preventDefault');

  // B) Clic en modal de confirmación con texto "Aceptar Recap" (#btn-confirm-modal-confirm)
  const confirmDialogBtn = makeMockElement({
    id: 'btn-confirm-modal-confirm',
    textContent: 'Aceptar Recap',
    attributes: { 'data-plan-gate-exempt': 'true', 'data-allow-charterer-60': 'true', 'data-solid-action': 'true' },
  });
  const resConfirm = simulateClick(confirmDialogBtn);
  assert.equal(resConfirm.upgradeRequested, null, 'Hacer clic en "Aceptar Recap" NUNCA debe disparar openPlanUpgradeModal');
  assert.equal(resConfirm.clickPrevented, false, 'El clic en "Aceptar Recap" debe permitirse normalmente');

  // C) Clic en botón "✏️ Solicitar ajuste"
  const adjustBtn = makeMockElement({
    textContent: '✏️ Solicitar ajuste',
    attributes: { 'data-plan-gate-exempt': 'true', 'data-allow-charterer-60': 'true' },
  });
  const resAdjust = simulateClick(adjustBtn);
  assert.equal(resAdjust.upgradeRequested, null, 'El botón "Solicitar ajuste" NUNCA debe disparar openPlanUpgradeModal');

  // D) Clic en botón "✅ Conforme con Charter Party"
  const verifyCpBtn = makeMockElement({
    textContent: '✅ Conforme con Charter Party',
    attributes: { 'data-plan-gate-exempt': 'true', 'data-allow-charterer-60': 'true' },
  });
  const resVerify = simulateClick(verifyCpBtn);
  assert.equal(resVerify.upgradeRequested, null, 'El botón "Conforme con Charter Party" NUNCA debe disparar openPlanUpgradeModal');
});



