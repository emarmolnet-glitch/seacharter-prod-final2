import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import test from 'node:test';
import vm from 'node:vm';

const [indexHtml, appJsx, shipperPortalSource, redirectsSource] = await Promise.all([
  readFile(new URL('../index.html', import.meta.url), 'utf8'),
  readFile(new URL('../src/App.jsx', import.meta.url), 'utf8'),
  readFile(new URL('../src/components/ShipperPortalWorkspace.jsx', import.meta.url), 'utf8'),
  readFile(new URL('../public/_redirects', import.meta.url), 'utf8'),
]);

// ---------------------------------------------------------------------------
// TEST 1: Verificación estática de opciones en selector y píldora de rol
// ---------------------------------------------------------------------------
test('1. Role switcher declara exactamente las 5 opciones y la píldora muestra las etiquetas correctas', () => {
  // Selector de roles desplegable (superadmin-role-switcher)
  assert.match(indexHtml, /Super User · Ultra/, 'Debe contener opción Super User · Ultra');
  assert.match(indexHtml, /Simular Armador \(OWN\)/, 'Debe contener opción Simular Armador (OWN)');
  assert.match(indexHtml, /Bróker · Full/, 'Debe contener opción Bróker · Full');
  assert.match(indexHtml, /Cargador · PRO/, 'Debe contener opción Cargador · PRO');
  assert.match(indexHtml, /Cargador Básico \(60€\) · Solo Publicar/, 'Debe contener opción Cargador Básico (60€) · Solo Publicar');

  // Píldora de rol superior izquierda (updateSidebarRolePill)
  assert.match(indexHtml, /<span class="truncate">Cargador Básico \(60€\)<\/span>/, 'Píldora debe mostrar Cargador Básico (60€)');
  assert.match(indexHtml, /<span class="truncate">Super User · Ultra<\/span>/, 'Píldora debe mostrar Super User · Ultra para super_admin');
  assert.match(indexHtml, /<span class="truncate">Bróker · Full<\/span>/, 'Píldora debe mostrar Bróker · Full para broker');
  assert.match(indexHtml, /<span class="truncate">Simular Armador \(OWN\)<\/span>/, 'Píldora debe mostrar Simular Armador (OWN) para owner');
  assert.match(indexHtml, /<span class="truncate">Cargador · PRO<\/span>/, 'Píldora debe mostrar Cargador · PRO para charterer');
});

// ---------------------------------------------------------------------------
// TEST 2: Bloqueo de navegación y guardas en switchTab y creador de botones
// ---------------------------------------------------------------------------
test('2. switchTab e interceptor de clics bloquean acceso a los módulos en modo Cargador 60€', () => {
  // switchTab comprueba isCharterer60Mode() y rechaza módulos core
  assert.match(indexHtml, /if\s*\(typeof window\.isCharterer60Mode === 'function' && window\.isCharterer60Mode\(\)\)\s*\{/);
  assert.match(indexHtml, /window\.openPlanUpgradeModal\?\.\(moduleLabel\);/);

  // createModuleButton intercepta clics en modo 60€
  assert.match(indexHtml, /if\s*\(typeof window\.isCharterer60Mode === 'function' && window\.isCharterer60Mode\(\)\)\s*\{[\s\S]*?window\.openPlanUpgradeModal\?\.\(label\);/);

  // Interceptor global en fase de captura protege contra accesos directos
  assert.match(indexHtml, /document\.addEventListener\('click',\s*function\(e\)\s*\{[\s\S]*?isMode60[\s\S]*?window\.openPlanUpgradeModal\?\.\(cleanLabel\);/);

  // Funciones específicas aisladas
  assert.match(indexHtml, /function openStowagePlanH18View\(event\)[\s\S]*?window\.isCharterer60Mode[\s\S]*?openPlanUpgradeModal/);
  assert.match(indexHtml, /async function generateMarketReport\(\)[\s\S]*?window\.isCharterer60Mode[\s\S]*?openPlanUpgradeModal/);
  assert.match(indexHtml, /async function generarInformeMasterOnClick\(event\)[\s\S]*?window\.isCharterer60Mode[\s\S]*?openPlanUpgradeModal/);
});

// ---------------------------------------------------------------------------
// TEST 3: Ejecución de guards y máquina de estados en entorno simulado
// ---------------------------------------------------------------------------
test('3. En modo Cargador Básico (60€), switchTab bloquea Mapa, Cálculo y Dossiers con modal de upgrade', () => {
  const mockStorage = new Map();
  const events = [];

  const sandbox = {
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
      body: { classList: { contains: () => false, add: () => {}, remove: () => {} } },
      getElementById: (id) => ({ id, classList: { toggle: () => {}, remove: () => {}, add: () => {} } }),
      querySelectorAll: () => [],
    },
    window: {},
    CustomEvent: class CustomEvent {
      constructor(type, detail) {
        this.type = type;
        this.detail = detail;
      }
    },
  };
  sandbox.window = sandbox;

  // Extraer función isCharterer60Mode de index.html
  const is60Start = indexHtml.indexOf('window.isCharterer60Mode = function() {');
  const is60End = indexHtml.indexOf('window.getAccountRoleLock = function() {', is60Start);
  const is60Code = indexHtml.slice(is60Start, is60End);

  // Extraer switchTab guard
  const switchStart = indexHtml.indexOf('function switchTab(tabId) {');
  const switchGuardEnd = indexHtml.indexOf('let targetView = document.getElementById', switchStart);
  const switchGuardCode = indexHtml.slice(switchStart, switchGuardEnd) + `
    return true;
  }`;

  const script = `
    const STORAGE_KEY = 'seacharter_access_mode';
    const ROLE_LOCK_KEY = 'seacharter_account_role';
    ${is60Code}
    window.openPlanUpgradeModal = function(label) {
      window.lastUpgradeModalRequested = label;
    };
    ${switchGuardCode}
    window.switchTab = switchTab;
  `;

  vm.runInNewContext(script, sandbox);

  // a) Activar modo Cargador Básico 60€
  mockStorage.set('seacharter_access_mode', 'CHARTERER_60');
  mockStorage.set('seacharter_account_role', 'charterer');
  mockStorage.set('seacharter_charterer_plan', 'BASIC');

  assert.equal(sandbox.window.isCharterer60Mode(), true, 'isCharterer60Mode debe ser true en modo 60€');

  // Intentar navegar a Mapa -> debe ser bloqueado
  sandbox.window.lastUpgradeModalRequested = null;
  const mapResult = sandbox.window.switchTab('map');
  assert.equal(mapResult, false, 'switchTab(map) debe retornar false');
  assert.equal(sandbox.window.lastUpgradeModalRequested, 'Mapa & Rutas AIS');

  // Intentar navegar a Calculadora / Estimator -> debe ser bloqueado
  sandbox.window.lastUpgradeModalRequested = null;
  const estimatorResult = sandbox.window.switchTab('estimator');
  assert.equal(estimatorResult, false, 'switchTab(estimator) debe retornar false');
  assert.match(sandbox.window.lastUpgradeModalRequested, /Calculadora/);

  // Intentar navegar a Dossiers -> debe ser bloqueado
  sandbox.window.lastUpgradeModalRequested = null;
  const dossiersResult = sandbox.window.switchTab('dossiers');
  assert.equal(dossiersResult, false, 'switchTab(dossiers) debe retornar false');
  assert.match(sandbox.window.lastUpgradeModalRequested, /Dossiers/);

  // Navegar a Portal Cargador (SHIPPER) -> debe ser permitido
  sandbox.window.lastUpgradeModalRequested = null;
  const shipperResult = sandbox.window.switchTab('SHIPPER');
  assert.notEqual(shipperResult, false, 'switchTab(SHIPPER) debe ser permitido');
  assert.equal(sandbox.window.lastUpgradeModalRequested, null);

  // b) En modo Cargador PRO, los módulos quedan desbloqueados
  mockStorage.set('seacharter_access_mode', 'FULL');
  mockStorage.set('seacharter_charterer_plan', 'PRO');
  assert.equal(sandbox.window.isCharterer60Mode(), false, 'isCharterer60Mode debe ser false en modo PRO');

  sandbox.window.lastUpgradeModalRequested = null;
  const mapResultPro = sandbox.window.switchTab('map');
  assert.notEqual(mapResultPro, false, 'switchTab(map) debe ser permitido en modo PRO');
  assert.equal(sandbox.window.lastUpgradeModalRequested, null);

  const dossiersResultPro = sandbox.window.switchTab('dossiers');
  assert.notEqual(dossiersResultPro, false, 'switchTab(dossiers) debe ser permitido en modo PRO');
  assert.equal(sandbox.window.lastUpgradeModalRequested, null);

  // c) En modo Super User · Ultra, los módulos quedan desbloqueados
  mockStorage.set('seacharter_account_role', 'super_admin');
  assert.equal(sandbox.window.isCharterer60Mode(), false, 'isCharterer60Mode debe ser false para super_admin');

  const calcResultAdmin = sandbox.window.switchTab('estimator');
  assert.notEqual(calcResultAdmin, false, 'switchTab(estimator) debe ser permitido para super_admin');
  assert.equal(sandbox.window.lastUpgradeModalRequested, null);
});

// ---------------------------------------------------------------------------
// TEST 4: Transición limpia en 1 clic de Armador a Super User · Ultra
// ---------------------------------------------------------------------------
test('4. Al elegir Super User · Ultra desde Armador (OWN), se actualizan rol, vista y sidebar en 1 solo clic', () => {
  const superAdminBlockMatch = indexHtml.match(/if\s*\(targetMode === 'super_admin'\)\s*\{([\s\S]*?)\}\s*else\s*if/);
  assert.ok(superAdminBlockMatch, 'Debe existir el bloque if (targetMode === "super_admin")');
  const superAdminBlock = superAdminBlockMatch[1];

  assert.match(
    superAdminBlock,
    /window\.setGlobalViewMode\('broker'\);/,
    'Al seleccionar super_admin debe llamar a window.setGlobalViewMode("broker")'
  );
  assert.doesNotMatch(
    superAdminBlock,
    /window\.setGlobalViewMode\('owner'\);/,
    'Al seleccionar super_admin NUNCA debe llamar a window.setGlobalViewMode("owner")'
  );
  assert.match(
    superAdminBlock,
    /window\.setAccountRoleLock\('super_admin'\);[\s\S]*?window\.setGlobalViewMode\('broker'\);[\s\S]*?window\.renderPrimaryNavigation\(\);[\s\S]*?switchTab\('map'\);/,
    'Al seleccionar super_admin debe llamar a setAccountRoleLock, setGlobalViewMode(broker), renderPrimaryNavigation y switchTab(map) en el mismo handler'
  );
});

// ---------------------------------------------------------------------------
// TEST 5: Protección de hidratación demo en ShipperPortalWorkspace.jsx
// ---------------------------------------------------------------------------
test('5. ShipperPortalWorkspace protege la etiqueta Básico (60€) contra sobreescritura demo', () => {
  assert.match(
    shipperPortalSource,
    /const isMode60 = Boolean\(\s*isMode60Active \|\|\s*\(typeof window !== 'undefined' && typeof window\.isCharterer60Mode === 'function' && window\.isCharterer60Mode\(\)\)\s*\);/,
    'isMode60 debe respetar isMode60Active o window.isCharterer60Mode()'
  );
  assert.match(
    shipperPortalSource,
    /const isChartererPro = !isMode60 && \(/,
    'isChartererPro debe quedar estrictamente desactivado si isMode60 es true'
  );
  assert.match(
    shipperPortalSource,
    /tPortal\('Cargador Básico \(60€\)', lang\)/,
    'planLabel debe mostrar Cargador Básico (60€) cuando isMode60 es true'
  );
});

// ---------------------------------------------------------------------------
// TEST 6: Reglas de desbloqueo de switcher y redirecciones pol-radar
// ---------------------------------------------------------------------------
test('6. body.mode-charterer-60 no oculta superadmin-role-switcher y pol-radar está declarado en _redirects antes de /api/*', () => {
  // 1) body.mode-charterer-60 #superadmin-role-switcher NO existe en el CSS de index.html
  assert.equal(
    /body\.mode-charterer-60\s+#superadmin-role-switcher/.test(indexHtml),
    false,
    'body.mode-charterer-60 #superadmin-role-switcher NO debe existir en el CSS de index.html'
  );

  // 2) /api/v1/owner/pol-radar /.netlify/functions/owner-pol-radar 200! existe en public/_redirects antes de /api/*'
  assert.match(
    redirectsSource,
    /\/api\/v1\/owner\/pol-radar\s+\/\.netlify\/functions\/owner-pol-radar\s+200!/,
    '_redirects debe contener la redirección explícita de /api/v1/owner/pol-radar'
  );
  assert.match(
    redirectsSource,
    /\/api\/v1\/owner\/pol-radar\/\*\s+\/\.netlify\/functions\/owner-pol-radar\s+200!/,
    '_redirects debe contener la redirección explícita de /api/v1/owner/pol-radar/*'
  );

  const polRadarIndex = redirectsSource.indexOf('/api/v1/owner/pol-radar');
  const apiWildcardIndex = redirectsSource.indexOf('/api/*');
  assert.ok(polRadarIndex !== -1, 'pol-radar debe existir en _redirects');
  assert.ok(apiWildcardIndex !== -1, '/api/* debe existir en _redirects');
  assert.ok(
    polRadarIndex < apiWildcardIndex,
    '/api/v1/owner/pol-radar debe declararse ANTES de la regla genérica /api/*'
  );
});
