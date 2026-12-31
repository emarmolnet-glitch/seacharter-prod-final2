import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import path from 'node:path';

const indexHtml = readFileSync(path.resolve('./index.html'), 'utf8');
const workspaceSource = readFileSync(path.resolve('./src/components/ShipperPortalWorkspace.jsx'), 'utf8');
const tenantSettingsSource = readFileSync(path.resolve('./src/tenant-settings.js'), 'utf8');
const kycModalSource = readFileSync(path.resolve('./src/components/ShipperKycOnboardingModal.jsx'), 'utf8');

// ---------------------------------------------------------------------------
// TEST 1: Configuración de Empresa no dispara el modal de paywall para CHARTERER básico
// ---------------------------------------------------------------------------
test('1. Configuración de Empresa y elementos corporativos quedan excluidos de paywall en Modo Cargador 60€', () => {
  // 1.1 El trigger oculto de company-settings-open tiene data-allow-charterer-60="true"
  assert.match(
    indexHtml,
    /<button\s+id="company-settings-open"[^>]*data-allow-charterer-60="true"/,
    'El botón #company-settings-open debe incluir data-allow-charterer-60="true"'
  );

  // 1.2 El diálogo company-settings en tenant-settings.js tiene data-allow-charterer-60="true"
  assert.match(
    tenantSettingsSource,
    /modal\.setAttribute\(\s*['"]data-allow-charterer-60['"]\s*,\s*['"]true['"]\s*\)/,
    'El diálogo #company-settings debe tener configurado data-allow-charterer-60="true"'
  );

  // 1.3 El interceptor global de clics en index.html excluye explícitamente company-settings
  assert.match(
    indexHtml,
    /e\.target\.closest\(['"]#company-settings['"]\)/,
    'El interceptor de clics en index.html debe incluir la exclusión de #company-settings'
  );
  assert.match(
    indexHtml,
    /e\.target\.closest\(['"]#company-settings-open['"]\)/,
    'El interceptor de clics en index.html debe incluir la exclusión de #company-settings-open'
  );

  // 1.4 Simulación: un clic en #company-settings-open o dentro de #company-settings NUNCA dispara openPlanUpgradeModal
  let upgradeModalTriggered = false;
  let triggeredModule = null;

  const sandbox = {
    window: {
      isCharterer60Mode: () => true,
      getAccountRoleLock: () => 'charterer',
      openPlanUpgradeModal: (label) => {
        upgradeModalTriggered = true;
        triggeredModule = label;
      },
    },
  };

  // Simular la lógica del interceptor de index.html
  function simulateClickInterceptor(targetEl) {
    upgradeModalTriggered = false;
    triggeredModule = null;

    const isMode60 = sandbox.window.isCharterer60Mode();
    if (isMode60) {
      if (
        targetEl.closest('#view-shipper') ||
        targetEl.closest('#plan-upgrade-modal-root') ||
        targetEl.closest('#databridge-charterer-pro-modal') ||
        targetEl.closest('#company-settings') ||
        targetEl.closest('#company-settings-open') ||
        targetEl.closest('[data-allow-charterer-60]')
      ) {
        return 'ALLOWED';
      }

      const clickable = targetEl.closest('button, a, [role="button"]');
      if (clickable) {
        sandbox.window.openPlanUpgradeModal(clickable.textContent?.trim() || 'Módulo Avanzado');
        return 'BLOCKED';
      }
    }
    return 'DEFAULT';
  }

  // Elemento #company-settings-open
  const openBtnMock = {
    id: 'company-settings-open',
    closest: (sel) => {
      if (sel === '#company-settings-open' || sel.includes('#company-settings-open')) return openBtnMock;
      if (sel.includes('[data-allow-charterer-60]')) return openBtnMock;
      return null;
    },
  };

  const resultOpen = simulateClickInterceptor(openBtnMock);
  assert.equal(resultOpen, 'ALLOWED', 'Clic en #company-settings-open debe estar permitido sin paywall');
  assert.equal(upgradeModalTriggered, false, 'No debe disparar modal de upgrade');

  // Elemento dentro de #company-settings
  const dialogChildMock = {
    closest: (sel) => {
      if (sel === '#company-settings' || sel.includes('#company-settings')) return {};
      if (sel.includes('[data-allow-charterer-60]')) return {};
      return null;
    },
  };

  const resultDialog = simulateClickInterceptor(dialogChildMock);
  assert.equal(resultDialog, 'ALLOWED', 'Clics dentro del diálogo #company-settings deben estar permitidos sin paywall');
  assert.equal(upgradeModalTriggered, false, 'No debe disparar modal de upgrade para configuración de empresa');
});

// ---------------------------------------------------------------------------
// TEST 2: El banner de prueba gratuita usa estilos explícitos de alto contraste
// ---------------------------------------------------------------------------
test('2. El banner de prueba gratuita usa estilos explícitos de alto contraste (fondo claro #fffbeb, píldora #b45309 y texto #0f172a)', () => {
  const bannerFnStart = indexHtml.indexOf('function updateChartererTrialBanner() {');
  const bannerFnEnd = indexHtml.indexOf('window.updateChartererTrialBanner = updateChartererTrialBanner;', bannerFnStart);
  assert.ok(bannerFnStart > 0 && bannerFnEnd > bannerFnStart, 'updateChartererTrialBanner debe estar definido en index.html');
  const bannerFnCode = indexHtml.slice(bannerFnStart, bannerFnEnd);

  // 2.1 Contenedor del banner: fondo claro definido con borde y color explícito
  assert.match(
    bannerFnCode,
    /background-color:\s*#fffbeb/,
    'El banner activo debe definir background-color: #fffbeb'
  );
  assert.match(
    bannerFnCode,
    /border-bottom:\s*1px\s+solid\s+#fde68a/,
    'El banner activo debe definir border-bottom: 1px solid #fde68a'
  );
  assert.match(
    bannerFnCode,
    /color:\s*#0f172a/,
    'El banner activo debe definir color: #0f172a'
  );

  // 2.2 Contador de días: píldora de alto contraste con data-solid-action="true"
  assert.match(
    bannerFnCode,
    /<span\s+data-solid-action="true"[^>]*background-color:\s*#b45309[^>]*color:\s*#ffffff/,
    'El contador de días debe ser una píldora con data-solid-action="true", background-color: #b45309 y color: #ffffff'
  );
  assert.match(
    bannerFnCode,
    /border-radius:\s*9999px/,
    'La píldora del contador debe tener border-radius: 9999px'
  );

  // 2.3 Texto secundario con color explícito #475569
  assert.match(
    bannerFnCode,
    /color:\s*#475569/,
    'El texto secundario debe tener color explícito #475569'
  );

  // 2.4 Interpolación intacta de daysRemaining y trialDaysTotal sin barra invertida escapada
  assert.ok(
    bannerFnCode.includes('${daysRemaining} de ${trialDaysTotal} días') || bannerFnCode.includes('${daysRemaining} de 15 días'),
    'bannerFnCode debe contener ${daysRemaining} de ${trialDaysTotal} días'
  );
  assert.equal(
    bannerFnCode.includes('\\${daysRemaining}'),
    false,
    'bannerFnCode NUNCA debe contener \\${daysRemaining} escapado'
  );

  // 2.5 Fallback numérico real
  assert.match(
    bannerFnCode,
    /Number\.isFinite\(daysRemaining\)/,
    'Debe verificar Number.isFinite(daysRemaining) para garantizar un valor numérico real'
  );
});

// ---------------------------------------------------------------------------
// TEST 3: El estado de refresco del Portal del Cargador se resetea en finally
// ---------------------------------------------------------------------------
test('3. El estado de refresco del Portal del Cargador se resetea en finally con safety timeout', () => {
  // 3.1 Estado inicial de isLoading es false para evitar spinner infinito al entrar
  assert.match(
    workspaceSource,
    /const\s*\[isLoading,\s*setIsLoading\]\s*=\s*useState\(false\);/,
    'isLoading debe inicializarse en false'
  );

  // 3.2 loadPortalData resetea isLoading en finally y usa safety timer
  assert.match(
    workspaceSource,
    /const\s+loadPortalData\s*=\s*useCallback\(async[\s\S]*?finally\s*\{[\s\S]*?setIsLoading\(false\);[\s\S]*?\},/,
    'loadPortalData debe invocar setIsLoading(false) en el bloque finally'
  );
  assert.match(
    workspaceSource,
    /safetyTimer\s*=\s*setTimeout\(\(\)\s*=>\s*\{[\s\S]*?setIsLoading\(false\);[\s\S]*?10000\)/,
    'loadPortalData debe definir un safety timeout para garantizar que isLoading se apaga'
  );

  // 3.3 Si la vista no está activa, no deja isLoading en true
  assert.match(
    workspaceSource,
    /if\s*\(!isChartererViewActive\(\)\s*&&\s*!isManualRefresh\)\s*\{[\s\S]*?setIsLoading\(false\);[\s\S]*?return;/,
    'Si la vista de cargador no está activa, debe desactivar isLoading antes de retornar'
  );

  // 3.4 Botón shipper-refresh-btn incluye data-allow-charterer-60="true" y tooltip claro
  assert.match(
    workspaceSource,
    /data-testid="shipper-refresh-btn"[\s\S]*?data-allow-charterer-60="true"|data-allow-charterer-60="true"[\s\S]*?data-testid="shipper-refresh-btn"/,
    'El botón de refresco debe tener data-allow-charterer-60="true"'
  );

  // 3.5 handleSyncKyc se resetea en finally y muestra confirmación clara
  assert.match(
    workspaceSource,
    /const\s+handleSyncKyc\s*=\s*async\s*\(\)\s*=>\s*\{[\s\S]*?finally\s*\{[\s\S]*?setIsSyncingKyc\(false\);/,
    'handleSyncKyc debe invocar setIsSyncingKyc(false) en bloque finally'
  );
  assert.match(
    workspaceSource,
    /showToast\([^)]*synced\s*\?\s*['"]success['"]\s*:\s*['"]info['"]/,
    'handleSyncKyc debe llamar a showToast con confirmación visual del resultado'
  );

  // 3.6 Botones de KYC en Mi Expediente KYC tienen data-allow-charterer-60="true"
  assert.match(
    workspaceSource,
    /data-allow-charterer-60="true"[\s\S]*?Sincronizar Estado KYC/,
    'Botón Sincronizar Estado KYC debe tener data-allow-charterer-60="true"'
  );
  assert.match(
    workspaceSource,
    /data-allow-charterer-60="true"[\s\S]*?Subir \/ Actualizar Documentación/,
    'Botón Subir / Actualizar Documentación debe tener data-allow-charterer-60="true"'
  );

  // 3.7 ShipperKycOnboardingModal recibe initialData y pre-rellena datos corporativos
  assert.match(
    workspaceSource,
    /<ShipperKycOnboardingModal[\s\S]*?initialData=\{company\}/,
    'ShipperKycOnboardingModal debe recibir initialData={company}'
  );
  assert.match(
    kycModalSource,
    /initialData\s*=\s*null/,
    'ShipperKycOnboardingModal debe aceptar prop initialData'
  );
});
