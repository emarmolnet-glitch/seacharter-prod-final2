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

// ---------------------------------------------------------------------------
// TEST 9: isCharterer60Mode() evalúa plan_tier real con política fail-closed (TRIAL y ACTIVE)
// ---------------------------------------------------------------------------
test('9. isCharterer60Mode() en frontend: CHARTERER_60 es true en TRIAL y ACTIVE; CHARTERER_PRO es false', () => {
  const freshIndexHtml = readFileSync(path.resolve('./index.html'), 'utf8');
  const is60Start = freshIndexHtml.indexOf('window.isCharterer60Mode = function() {');
  assert.ok(is60Start > 0, 'isCharterer60Mode debe estar declarado');
  const is60End = freshIndexHtml.indexOf('};', is60Start);
  const is60Code = freshIndexHtml.slice(is60Start, is60End + 2);

  const mockStorage = new Map();
  const sandbox = {
    window: {
      hasActiveRealSession: () => true,
    },
    sessionStorage: {
      getItem: (k) => mockStorage.get(k) || null,
      setItem: (k, v) => mockStorage.set(k, String(v)),
      removeItem: (k) => mockStorage.delete(k),
    },
    localStorage: {
      getItem: (k) => mockStorage.get(k) || null,
      setItem: (k, v) => mockStorage.set(k, String(v)),
      removeItem: (k) => mockStorage.delete(k),
    },
    document: {
      body: {
        classList: {
          contains: (cls) => cls === 'mode-charterer-60' && mockStorage.get('seacharter_plan_tier') === 'CHARTERER_60',
        },
      },
    },
    STORAGE_KEY: 'seacharter_access_mode',
    ROLE_LOCK_KEY: 'seacharter_account_role',
  };

  vm.runInNewContext(is60Code, sandbox);

  // A) CHARTERER con plan_tier = 'CHARTERER_60' y subscription_status = 'TRIAL'
  mockStorage.clear();
  mockStorage.set('seacharter_account_role', 'charterer');
  mockStorage.set('seacharter_user_role', 'CHARTERER');
  mockStorage.set('seacharter_plan_tier', 'CHARTERER_60');
  mockStorage.set('seacharter_charterer_plan', 'BASIC');
  mockStorage.set('seacharter_subscription_status', 'TRIAL');
  assert.equal(sandbox.window.isCharterer60Mode(), true, 'CHARTERER_60 en TRIAL debe tener isCharterer60Mode() === true');

  // B) CHARTERER con plan_tier = 'CHARTERER_60' y subscription_status = 'ACTIVE' (Cargador 60€ pagado)
  mockStorage.clear();
  mockStorage.set('seacharter_account_role', 'charterer');
  mockStorage.set('seacharter_user_role', 'CHARTERER');
  mockStorage.set('seacharter_plan_tier', 'CHARTERER_60');
  mockStorage.set('seacharter_charterer_plan', 'BASIC');
  mockStorage.set('seacharter_subscription_status', 'ACTIVE');
  assert.equal(sandbox.window.isCharterer60Mode(), true, 'CHARTERER_60 en ACTIVE debe tener isCharterer60Mode() === true');

  // C) Política FAIL-CLOSED: CHARTERER con plan_tier NULL o no definido en ACTIVE
  mockStorage.clear();
  mockStorage.set('seacharter_account_role', 'charterer');
  mockStorage.set('seacharter_user_role', 'CHARTERER');
  mockStorage.set('seacharter_subscription_status', 'ACTIVE');
  assert.equal(sandbox.window.isCharterer60Mode(), true, 'Cargador con plan_tier NULL debe resolver a modo 60€ (fail-closed)');

  // D) CHARTERER_PRO con subscription_status = 'ACTIVE'
  mockStorage.clear();
  mockStorage.set('seacharter_account_role', 'charterer');
  mockStorage.set('seacharter_user_role', 'CHARTERER');
  mockStorage.set('seacharter_plan_tier', 'CHARTERER_PRO');
  mockStorage.set('seacharter_charterer_plan', 'PRO');
  mockStorage.set('seacharter_access_mode', 'FULL');
  mockStorage.set('seacharter_subscription_status', 'ACTIVE');
  assert.equal(sandbox.window.isCharterer60Mode(), false, 'CHARTERER_PRO en ACTIVE debe tener isCharterer60Mode() === false');

  // E) CHARTERER_PRO con subscription_status = 'TRIAL'
  mockStorage.clear();
  mockStorage.set('seacharter_account_role', 'charterer');
  mockStorage.set('seacharter_user_role', 'CHARTERER');
  mockStorage.set('seacharter_plan_tier', 'CHARTERER_PRO');
  mockStorage.set('seacharter_charterer_plan', 'PRO');
  mockStorage.set('seacharter_access_mode', 'FULL');
  mockStorage.set('seacharter_subscription_status', 'TRIAL');
  assert.equal(sandbox.window.isCharterer60Mode(), false, 'CHARTERER_PRO en TRIAL debe tener isCharterer60Mode() === false');

  // F) Armador y Bróker nunca están en modo cargador 60€
  mockStorage.clear();
  mockStorage.set('seacharter_account_role', 'owner');
  mockStorage.set('seacharter_user_role', 'OWNER');
  assert.equal(sandbox.window.isCharterer60Mode(), false, 'Rol OWNER debe retornar false');

  mockStorage.clear();
  mockStorage.set('seacharter_account_role', 'broker');
  mockStorage.set('seacharter_user_role', 'BROKER');
  assert.equal(sandbox.window.isCharterer60Mode(), false, 'Rol BROKER debe retornar false');
});

// ---------------------------------------------------------------------------
// TEST 10: Bloqueo estricto de MADRE en frontend bajo Plan 60 € (candado y modal)
// ---------------------------------------------------------------------------
test('10. Frontend: #madre-topbar-button muestra 🔒 PRO y dispara openPlanUpgradeModal en modo 60€', () => {
  const freshIndexHtml = readFileSync(path.resolve('./index.html'), 'utf8');

  // 1. Indicador visual 🔒 PRO en #madre-topbar-button
  assert.match(
    freshIndexHtml,
    /id="madre-topbar-lock-badge"[^>]*class="[^"]*madre-lock-indicator[^"]*"[^>]*>\s*🔒\s*PRO\s*<\/span>/,
    'Debe existir #madre-topbar-lock-badge con candado 🔒 PRO sobre el botón de MADRE'
  );

  // 2. Regla CSS para mostrar candado en body.mode-charterer-60
  assert.match(
    freshIndexHtml,
    /body\.mode-charterer-60\s+#madre-topbar-lock-badge[\s\S]*?display:\s*inline-flex\s*!important/,
    'CSS debe mostrar el badge 🔒 PRO en body.mode-charterer-60'
  );

  // 3. Interceptor de clics captura MADRE en modo 60€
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

  const madreBtn = {
    id: 'madre-topbar-button',
    className: 'madre-topbar-btn',
    textContent: 'MADRE',
    getAttribute: (k) => k === 'id' ? 'madre-topbar-button' : null,
    closest: (sel) => sel.includes('#madre-topbar-button') ? madreBtn : null,
  };

  const mockEvent = {
    target: madreBtn,
    preventDefault: () => { clickPrevented = true; },
    stopPropagation: () => {},
  };

  const ctx = { ...sandbox, e: mockEvent };
  vm.runInNewContext(`(${handlerFnCode})(e);`, ctx);

  assert.equal(clickPrevented, true, 'El clic en MADRE debe ser cancelado (preventDefault)');
  assert.match(
    upgradeRequested,
    /Asistente IA MADRE/i,
    'El clic en MADRE debe abrir openPlanUpgradeModal con etiqueta explicativa de MADRE PRO'
  );
});

// ---------------------------------------------------------------------------
// TEST 11: Backend MADRE Gating en netlify/functions/madre-chat.ts
// ---------------------------------------------------------------------------
test('11. Backend madre-chat.ts: rechaza CHARTERER_60 con HTTP 403 PLAN_UPGRADE_REQUIRED y permite CHARTERER_PRO', async () => {
  const esbuild = (await import('esbuild')).default;
  const { createRequire } = await import('node:module');
  const require = createRequire(import.meta.url);

  function loadTsModule(relPath) {
    const fullPath = path.resolve(relPath);
    const code = readFileSync(fullPath, 'utf8');
    const compiled = esbuild.transformSync(code, { loader: 'ts', format: 'cjs' }).code;
    const mod = { exports: {} };
    const customRequire = (p) => {
      if (p.startsWith('.')) {
        const resolved = path.resolve(path.dirname(fullPath), p);
        if (path.extname(resolved) === '') {
          return loadTsModule(resolved + '.ts');
        }
        return loadTsModule(resolved.replace(/\.js$/, '.ts'));
      }
      return require(p);
    };
    const fn = new Function('module', 'exports', 'require', compiled);
    fn(mod, mod.exports, customRequire);
    return mod.exports;
  }

  const madreChatModule = loadTsModule('./netlify/functions/madre-chat.ts');
  const { handler } = madreChatModule;

  // 1. Petición simulada de Cargador 60€
  const reqCharterer60 = new Request('http://localhost/.netlify/functions/madre-chat', {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      'x-role': 'CHARTERER',
      'x-organization-id': '932bff23-0f2c-5a23-b234-66a15de9f111',
      'x-user-id': '33333333-3333-3333-3333-333333333333',
    },
    body: JSON.stringify({ message: 'Hola MADRE' }),
  });

  const res60 = await handler(reqCharterer60);
  assert.equal(res60.status, 403, 'Cargador 60€ debe recibir HTTP 403 Forbidden en madre-chat');
  const body60 = await res60.json();
  assert.equal(body60.success, false);
  assert.equal(body60.code, 'PLAN_UPGRADE_REQUIRED');
  assert.match(body60.error, /Cargador PRO/i);

  // 2. Petición simulada de Cargador PRO
  const reqChartererPro = new Request('http://localhost/.netlify/functions/madre-chat', {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      'x-role': 'CHARTERER',
      'x-organization-id': 'e87b1a23-4c5d-6e7f-8a9b-0c1d2e3f4a5b', // Shipper PRO Demo S.L.
      'x-user-id': 'f98c2b34-5d6e-7f8a-9b0c-1d2e3f4a5b6c',
    },
    body: JSON.stringify({ mode: 'audit_clauses', clauses: [] }),
  });

  const resPro = await handler(reqChartererPro);
  assert.notEqual(resPro.status, 403, 'Cargador PRO NO debe recibir 403 Forbidden');
  assert.equal(resPro.status, 200, 'Cargador PRO debe ser atendido correctamente');

  // 3. Petición simulada de Armador
  const reqOwner = new Request('http://localhost/.netlify/functions/madre-chat', {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      'x-role': 'OWNER',
      'x-organization-id': '821aee12-9e1b-4f12-a123-55f04ce8e999',
      'x-user-id': '22222222-2222-2222-2222-222222222222',
    },
    body: JSON.stringify({ mode: 'audit_clauses', clauses: [] }),
  });

  const resOwner = await handler(reqOwner);
  assert.notEqual(resOwner.status, 403, 'Armador NO debe ser bloqueado por paywall de cargador');
});

// ---------------------------------------------------------------------------
// TEST 12: Historial de Recaps (DIRECT + BROKER), C/P actions permitidas y Zero-Leak
// ---------------------------------------------------------------------------
test('12. Historial de Recaps: botones operativos permitidos en 60€, Direct/Broker y aislamiento Zero-Leak', async () => {
  const freshWorkspace = readFileSync(path.resolve('./src/components/ShipperPortalWorkspace.jsx'), 'utf8');

  // 1. Botones de "Ver Charter Party / Recap" y "PDF / Imprimir" en el historial de recaps
  assert.match(
    freshWorkspace,
    /data-plan-gate-exempt="true"[\s\S]*?data-allow-charterer-60="true"[\s\S]*?Ver Charter Party \/ Recap/,
    'Botón "Ver Charter Party / Recap" debe poseer data-plan-gate-exempt="true" y data-allow-charterer-60="true"'
  );
  assert.match(
    freshWorkspace,
    /data-plan-gate-exempt="true"[\s\S]*?data-allow-charterer-60="true"[\s\S]*?PDF \/ Imprimir/,
    'Botón "PDF / Imprimir" debe poseer data-plan-gate-exempt="true" y data-allow-charterer-60="true"'
  );
  assert.match(
    freshWorkspace,
    /printCleanGenconDocument\s*\(/,
    'Debe invocar printCleanGenconDocument para imprimir/guardar PDF'
  );
  assert.match(
    freshWorkspace,
    /stabilizeGenconHtml\s*\(/,
    'Debe invocar stabilizeGenconHtml para estabilizar el documento GENCON'
  );

  // 2. Refresco automático: función refreshRecapsList definida y disparada en activeTab === recaps, accept y verify
  assert.match(freshWorkspace, /const\s+refreshRecapsList\s*=\s*useCallback/);
  assert.match(freshWorkspace, /handleChartererAcceptRecap[\s\S]*?refreshRecapsList\(\)/);
  assert.match(freshWorkspace, /handleChartererVerifyCp[\s\S]*?refreshRecapsList\(\)/);
  assert.match(freshWorkspace, /currentActiveWfStage\s*===\s*['"]CP_FINAL_ISSUED['"][\s\S]*?refreshRecapsList\(\)/);

  // 3. Verificación de backend recap-workflow.ts con aislamiento Zero-Leak
  const recapWfSource = readFileSync(path.resolve('./netlify/functions/recap-workflow.ts'), 'utf8');
  assert.match(
    recapWfSource,
    /ci\.charterer_org_id\s*=\s*\$1::uuid/,
    'recap-workflow.ts debe filtrar estrictamente ci.charterer_org_id = $1::uuid (Zero-Leak)'
  );
  assert.match(
    recapWfSource,
    /LEFT\s+JOIN\s+broker_fixtures\s+bf\s+ON\s+fr\.fixture_id::text\s*=\s*bf\.id::text/,
    'recap-workflow.ts debe usar LEFT JOIN con broker_fixtures para soportar DIRECT (fixture_id IS NULL)'
  );
  assert.match(
    recapWfSource,
    /'CP_FINAL_ISSUED'/,
    'recap-workflow.ts debe incluir fase CP_FINAL_ISSUED'
  );
});

// ---------------------------------------------------------------------------
// TEST 13: Estado contaminado en frontend purgado al sincronizar CHARTERER_PRO
// ---------------------------------------------------------------------------
test('13. Frontend: syncChartererPlanState limpia estado contaminado (access_mode=CHARTERER_60, plan=BASIC, plan_tier=null) al recibir CHARTERER_PRO', () => {
  const freshIndexHtml = readFileSync(path.resolve('./index.html'), 'utf8');

  // 1. Verificar que syncChartererPlanState está declarado en index.html
  assert.match(freshIndexHtml, /window\.syncChartererPlanState\s*=/);

  // 2. Extraer funciones syncChartererPlanState, isCharterer60Mode y setCharterer60Mode
  const fnSyncStart = freshIndexHtml.indexOf('window.syncChartererPlanState = function(');
  assert.ok(fnSyncStart > 0, 'syncChartererPlanState debe estar definido en index.html');
  const fnSyncEnd = freshIndexHtml.indexOf('};', fnSyncStart);
  const syncFnCode = freshIndexHtml.slice(fnSyncStart, fnSyncEnd + 2);

  const is60Start = freshIndexHtml.indexOf('window.isCharterer60Mode = function() {');
  const is60End = freshIndexHtml.indexOf('};', is60Start);
  const is60Code = freshIndexHtml.slice(is60Start, is60End + 2);

  const set60Start = freshIndexHtml.indexOf('window.setCharterer60Mode = function(enabled) {');
  const set60End = freshIndexHtml.indexOf('};', set60Start);
  const set60Code = freshIndexHtml.slice(set60Start, set60End + 2);

  const mockStorage = new Map();
  const classList = new Set();

  const sandbox = {
    window: {
      hasActiveRealSession: () => true,
      dispatchEvent: () => {},
      applyRoleAndPlanRestrictions: () => {},
      applyStaticEnglishToDom: () => {},
      updateChartererTrialBanner: () => {},
    },
    sessionStorage: {
      getItem: (k) => mockStorage.get(k) || null,
      setItem: (k, v) => mockStorage.set(k, String(v)),
      removeItem: (k) => mockStorage.delete(k),
    },
    localStorage: {
      getItem: (k) => mockStorage.get(k) || null,
      setItem: (k, v) => mockStorage.set(k, String(v)),
      removeItem: (k) => mockStorage.delete(k),
    },
    document: {
      body: {
        classList: {
          add: (cls) => classList.add(cls),
          remove: (cls) => classList.delete(cls),
          contains: (cls) => classList.has(cls),
        },
      },
    },
    STORAGE_KEY: 'seacharter_access_mode',
    ROLE_LOCK_KEY: 'seacharter_account_role',
    PRIVILEGED_KEY: 'seacharter_is_superadmin',
  };

  vm.runInNewContext(set60Code, sandbox);
  vm.runInNewContext(is60Code, sandbox);
  vm.runInNewContext(syncFnCode, sandbox);

  // Reproducir EXACTAMENTE el estado contaminado reportado en DevTools:
  // - seacharter_access_mode = 'CHARTERER_60'
  // - seacharter_charterer_plan = 'BASIC'
  // - seacharter_plan_tier = null
  // - seacharter_account_role = 'charterer'
  // - seacharter_user_role = 'CHARTERER'
  // - document.body.classList tiene 'mode-charterer-60'
  mockStorage.set('seacharter_access_mode', 'CHARTERER_60');
  mockStorage.set('seacharter_charterer_plan', 'BASIC');
  mockStorage.set('seacharter_account_role', 'charterer');
  mockStorage.set('seacharter_user_role', 'CHARTERER');
  mockStorage.set('seacharter_charterer_60', 'true');
  classList.add('mode-charterer-60');

  // Estado previo contaminado verificado
  assert.equal(sandbox.sessionStorage.getItem('seacharter_access_mode'), 'CHARTERER_60');
  assert.equal(sandbox.sessionStorage.getItem('seacharter_charterer_plan'), 'BASIC');
  assert.equal(sandbox.sessionStorage.getItem('seacharter_plan_tier'), null);
  assert.equal(sandbox.document.body.classList.contains('mode-charterer-60'), true);
  assert.equal(sandbox.window.isCharterer60Mode(), true);

  // Sincronizar CHARTERER_PRO
  sandbox.window.syncChartererPlanState('CHARTERER_PRO', 'CHARTERER', 'CHARTERER');

  // Comprobar que queda completamente limpio:
  // 1. plan_tier guardado como 'CHARTERER_PRO'
  assert.equal(sandbox.sessionStorage.getItem('seacharter_plan_tier'), 'CHARTERER_PRO');
  assert.equal(sandbox.localStorage.getItem('seacharter_plan_tier'), 'CHARTERER_PRO');
  assert.equal(sandbox.window.__seacharter_plan_tier, 'CHARTERER_PRO');

  // 2. charterer_plan guardado como 'PRO'
  assert.equal(sandbox.sessionStorage.getItem('seacharter_charterer_plan'), 'PRO');
  assert.equal(sandbox.localStorage.getItem('seacharter_charterer_plan'), 'PRO');
  assert.equal(sandbox.window.__seacharter_charterer_plan, 'PRO');

  // 3. access_mode guardado como 'FULL'
  assert.equal(sandbox.sessionStorage.getItem('seacharter_access_mode'), 'FULL');
  assert.equal(sandbox.localStorage.getItem('seacharter_access_mode'), 'FULL');

  // 4. Claves residuales eliminadas
  assert.equal(sandbox.sessionStorage.getItem('seacharter_charterer_60'), null);
  assert.equal(sandbox.localStorage.getItem('seacharter_charterer_60'), null);

  // 5. mode-charterer-60 eliminado del body
  assert.equal(sandbox.document.body.classList.contains('mode-charterer-60'), false);

  // 6. isCharterer60Mode() devuelve false
  assert.equal(sandbox.window.isCharterer60Mode(), false);
});

// ---------------------------------------------------------------------------
// TEST 14: registerCaptureHook - navigateToRolePortal y login con CHARTERER_PRO
// ---------------------------------------------------------------------------
test('14. registerCaptureHook: navigateToRolePortal y login preservan CHARTERER_PRO y aplican fail-closed a CHARTERER_60 / AGENT', async () => {
  const regHookSource = readFileSync(path.resolve('./src/utils/registerCaptureHook.mjs'), 'utf8');

  // 1. Verificación estática de handleLoginFormSubmit
  assert.match(
    regHookSource,
    /data\.organization\?\.planTier[\s\S]*?planTier/,
    'handleLoginFormSubmit debe extraer planTier de data.organization o data.session'
  );
  assert.match(
    regHookSource,
    /seacharter_plan_tier:\s*planTier/,
    'storageMap en handleLoginFormSubmit debe incluir seacharter_plan_tier'
  );
  assert.match(
    regHookSource,
    /navigateToRolePortal\(userRole,\s*planTier,\s*orgType\)/,
    'handleLoginFormSubmit debe pasar planTier y orgType a navigateToRolePortal'
  );

  // 2. Importar dinámicamente navigateToRolePortal con entorno mockeado
  const mockStorage = new Map();
  const classList = {
    _set: new Set(),
    add(cls) { this._set.add(cls); },
    remove(cls) { this._set.delete(cls); },
    contains(cls) { return this._set.has(cls); },
  };
  let roleLock = 'charterer';
  let mode60Active = false;
  let globalView = '';

  const mockWindow = {
    setCharterer60Mode: (val) => { mode60Active = Boolean(val); },
    isCharterer60Mode: () => mode60Active,
    setAccountRoleLock: (role) => { roleLock = role; },
    getAccountRoleLock: () => roleLock,
    setGlobalViewMode: (view) => { globalView = view; },
    switchTab: () => {},
    applyRoleAndPlanRestrictions: () => {},
    syncChartererPlanState: (rawPlanTier, rawRole, rawOrgType) => {
      const tier = String(rawPlanTier || '').toUpperCase();
      if (tier === 'CHARTERER_PRO') {
        mode60Active = false;
        mockStorage.set('seacharter_plan_tier', 'CHARTERER_PRO');
        mockStorage.set('seacharter_charterer_plan', 'PRO');
        mockStorage.set('seacharter_access_mode', 'FULL');
        classList.remove('mode-charterer-60');
      } else {
        mode60Active = true;
        mockStorage.set('seacharter_plan_tier', 'CHARTERER_60');
        mockStorage.set('seacharter_charterer_plan', 'BASIC');
        mockStorage.set('seacharter_access_mode', 'CHARTERER_60');
        classList.add('mode-charterer-60');
      }
    }
  };

  const mockDocument = {
    body: {
      classList,
    },
    getElementById: () => null,
  };

  const mockSessionStorage = {
    getItem: (k) => mockStorage.get(k) || null,
    setItem: (k, v) => mockStorage.set(k, String(v)),
    removeItem: (k) => mockStorage.delete(k),
  };

  globalThis.window = mockWindow;
  globalThis.document = mockDocument;
  globalThis.sessionStorage = mockSessionStorage;
  globalThis.localStorage = mockSessionStorage;

  const { navigateToRolePortal } = await import('../src/utils/registerCaptureHook.mjs');

  // CASO A: CHARTERER con CHARTERER_PRO (arrancando con estado sucio de 60€)
  mockStorage.set('seacharter_access_mode', 'CHARTERER_60');
  mockStorage.set('seacharter_charterer_plan', 'BASIC');
  mockStorage.set('seacharter_charterer_60', 'true');
  classList.add('mode-charterer-60');
  mode60Active = true;

  navigateToRolePortal('CHARTERER', 'CHARTERER_PRO', 'CHARTERER');

  assert.equal(mockWindow.isCharterer60Mode(), false, 'Modo 60€ debe desactivarse para CHARTERER_PRO');
  assert.equal(mockSessionStorage.getItem('seacharter_plan_tier'), 'CHARTERER_PRO');
  assert.equal(mockSessionStorage.getItem('seacharter_access_mode'), 'FULL');
  assert.equal(mockSessionStorage.getItem('seacharter_charterer_plan'), 'PRO');
  assert.equal(mockSessionStorage.getItem('seacharter_charterer_60'), null, 'Clave residual seacharter_charterer_60 eliminada');
  assert.equal(classList.contains('mode-charterer-60'), false, 'Clase mode-charterer-60 eliminada del body');

  // CASO B: CHARTERER con CHARTERER_60 o NULL (fail-closed)
  mockStorage.clear();
  delete mockWindow.__seacharter_plan_tier;
  navigateToRolePortal('CHARTERER', null, 'CHARTERER');
  assert.equal(mockWindow.isCharterer60Mode(), true, 'Modo 60€ debe activarse cuando planTier es null');
  assert.equal(mockSessionStorage.getItem('seacharter_access_mode'), 'CHARTERER_60');
  assert.equal(mockSessionStorage.getItem('seacharter_charterer_plan'), 'BASIC');
  assert.equal(classList.contains('mode-charterer-60'), true);

  // CASO C: AGENT o PORT_AGENT con CHARTERER_PRO (fail-closed estricto para agentes)
  mockStorage.clear();
  delete mockWindow.__seacharter_plan_tier;
  navigateToRolePortal('AGENT', 'CHARTERER_PRO', 'AGENT');
  assert.equal(mockWindow.isCharterer60Mode(), true, 'Modo 60€ debe activarse para AGENT aun con CHARTERER_PRO');
  assert.equal(mockSessionStorage.getItem('seacharter_access_mode'), 'CHARTERER_60');
  assert.equal(mockSessionStorage.getItem('seacharter_charterer_plan'), 'BASIC');
  assert.equal(classList.contains('mode-charterer-60'), true);
});





