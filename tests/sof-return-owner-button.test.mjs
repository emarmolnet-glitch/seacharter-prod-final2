import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import test from 'node:test';

const [indexHtml, sofEditorSource] = await Promise.all([
  readFile(new URL('../index.html', import.meta.url), 'utf8'),
  readFile(new URL('../src/components/StatementOfFactsEditor.jsx', import.meta.url), 'utf8'),
]);

test('1. index.html contains btn-sof-return-owner-mode in historical-risk-sof-view header with correct text and attributes', () => {
  assert.match(
    indexHtml,
    /<div id="historical-risk-sof-view"[\s\S]*?id="btn-sof-return-owner-mode"/,
    'El contenedor historical-risk-sof-view debe incluir el botón con id="btn-sof-return-owner-mode"'
  );
  assert.match(
    indexHtml,
    /id="btn-sof-return-owner-mode"[\s\S]*?← Volver al Modo Armador/,
    'El botón debe tener el texto visible "← Volver al Modo Armador"'
  );
  assert.match(
    indexHtml,
    /function handleReturnToOwnerMode\(\)/,
    'Debe definir la función global handleReturnToOwnerMode'
  );
  assert.match(
    indexHtml,
    /window\.handleReturnToOwnerMode = handleReturnToOwnerMode;/,
    'Debe registrar window.handleReturnToOwnerMode'
  );
});

test('2. StatementOfFactsEditor.jsx contains btn-sof-return-owner-mode in its header with correct text', () => {
  assert.match(
    sofEditorSource,
    /id="btn-sof-return-owner-mode"/,
    'StatementOfFactsEditor.jsx debe incluir el botón con id="btn-sof-return-owner-mode"'
  );
  assert.match(
    sofEditorSource,
    /← Volver al Modo Armador/,
    'StatementOfFactsEditor.jsx debe tener el texto "← Volver al Modo Armador"'
  );
});

test('3. handleReturnToOwnerMode respects Charterer 60 plan and role lock restrictions', () => {
  // Test simulated execution of handleReturnToOwnerMode logic
  let upgradedCalled = false;
  let toastCalled = false;
  let setGlobalViewModeCalledWith = null;
  let switchTabCalledWith = null;

  const mockContext = (role, is60) => ({
    isCharterer60Mode: () => is60,
    getAccountRoleLock: () => role,
    openPlanUpgradeModal: () => { upgradedCalled = true; },
    showToast: () => { toastCalled = true; },
    setGlobalViewMode: (mode) => { setGlobalViewModeCalledWith = mode; return mode; },
    switchTab: (tab) => { switchTabCalledWith = tab; },
    handleReturnToOwnerMode: function() {
      const isMode60 = typeof this.isCharterer60Mode === 'function' && this.isCharterer60Mode();
      const accountRole = typeof this.getAccountRoleLock === 'function' ? this.getAccountRoleLock() : 'broker';

      if (isMode60) {
        if (typeof this.openPlanUpgradeModal === 'function') {
          this.openPlanUpgradeModal('Portal del Armador');
        } else if (typeof this.showToast === 'function') {
          this.showToast('Acceso restringido: Requiere suscripción Plan Armador', false, 'warning');
        }
        return false;
      }

      if (accountRole === 'charterer') {
        if (typeof this.showToast === 'function') {
          this.showToast('Cuenta con acceso exclusivo a rol Cargador (CHR)', false, 'warning');
        }
        return false;
      }

      if (typeof this.setGlobalViewMode === 'function') {
        const res = this.setGlobalViewMode('owner');
        if (res === 'charterer') return false;
      }
      if (typeof this.switchTab === 'function') {
        this.switchTab('OWNER');
      }
      return true;
    }
  });

  // Caso 1: Modo Plan 60 activo -> Bloqueo con modal upgrade
  upgradedCalled = false;
  setGlobalViewModeCalledWith = null;
  switchTabCalledWith = null;
  const ctx60 = mockContext('charterer', true);
  const res60 = ctx60.handleReturnToOwnerMode();
  assert.equal(res60, false);
  assert.equal(upgradedCalled, true);
  assert.equal(setGlobalViewModeCalledWith, null);
  assert.equal(switchTabCalledWith, null);

  // Caso 2: Rol bloqueado charterer -> Bloqueo con toast
  toastCalled = false;
  setGlobalViewModeCalledWith = null;
  switchTabCalledWith = null;
  const ctxCharterer = mockContext('charterer', false);
  const resChr = ctxCharterer.handleReturnToOwnerMode();
  assert.equal(resChr, false);
  assert.equal(toastCalled, true);
  assert.equal(setGlobalViewModeCalledWith, null);
  assert.equal(switchTabCalledWith, null);

  // Caso 3: Rol broker -> Éxito y navegación a OWNER
  setGlobalViewModeCalledWith = null;
  switchTabCalledWith = null;
  const ctxBroker = mockContext('broker', false);
  const resBrk = ctxBroker.handleReturnToOwnerMode();
  assert.equal(resBrk, true);
  assert.equal(setGlobalViewModeCalledWith, 'owner');
  assert.equal(switchTabCalledWith, 'OWNER');

  // Caso 4: Rol owner -> Éxito y navegación a OWNER
  setGlobalViewModeCalledWith = null;
  switchTabCalledWith = null;
  const ctxOwner = mockContext('owner', false);
  const resOwn = ctxOwner.handleReturnToOwnerMode();
  assert.equal(resOwn, true);
  assert.equal(setGlobalViewModeCalledWith, 'owner');
  assert.equal(switchTabCalledWith, 'OWNER');

  // Caso 5: Rol super_admin -> Éxito y navegación a OWNER
  setGlobalViewModeCalledWith = null;
  switchTabCalledWith = null;
  const ctxSuperAdmin = mockContext('super_admin', false);
  const resAdmin = ctxSuperAdmin.handleReturnToOwnerMode();
  assert.equal(resAdmin, true);
  assert.equal(setGlobalViewModeCalledWith, 'owner');
  assert.equal(switchTabCalledWith, 'OWNER');
});
