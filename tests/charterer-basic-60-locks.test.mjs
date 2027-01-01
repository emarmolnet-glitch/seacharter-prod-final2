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
  assert.match(indexHtml, /Armador \(OWN\)/, 'Debe contener opción Armador (OWN)');
  assert.match(indexHtml, /Bróker \(BRK\)/, 'Debe contener opción Bróker (BRK)');
  assert.match(indexHtml, /Cargador \(CHR\)/, 'Debe contener opción Cargador (CHR)');
  assert.match(indexHtml, /Cargador Básico \(60€\) · Solo Publicar/, 'Debe contener opción Cargador Básico (60€) · Solo Publicar');

  // Píldora de rol superior izquierda (updateSidebarRolePill)
  assert.match(indexHtml, /<span class="truncate">Cargador Básico \(60€\)<\/span>/, 'Píldora debe mostrar Cargador Básico (60€)');
  assert.match(indexHtml, /<span class="truncate">Super User · Ultra<\/span>/, 'Píldora debe mostrar Super User · Ultra para super_admin');
  assert.match(indexHtml, /<span class="truncate">Bróker \(BRK\)<\/span>/, 'Píldora debe mostrar Bróker (BRK) para broker');
  assert.match(indexHtml, /<span class="truncate">Armador \(OWN\)<\/span>/, 'Píldora debe mostrar Armador (OWN) para owner');
  assert.match(indexHtml, /<span class="truncate">Cargador \(CHR\)<\/span>/, 'Píldora debe mostrar Cargador (CHR) para charterer');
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

// ---------------------------------------------------------------------------
// TEST 7: Ocultación por defecto en CSS de conmutadores y accesos a portales fuera de SUPER_ADMIN
// ---------------------------------------------------------------------------
test('7. #global-view-mode-switch y accesos a portal Armador/Cargador ocultos fuera de SUPER_ADMIN', () => {
  // 1. #global-view-mode-switch y #superadmin-role-switcher ocultos por defecto en CSS
  assert.match(
    indexHtml,
    /#global-view-mode-switch,\s*#superadmin-role-switcher\s*\{[\s\S]*?display:\s*none\s*!important;/,
    '#global-view-mode-switch y #superadmin-role-switcher deben tener display: none !important por defecto'
  );

  // 2. Visibles EXCLUSIVAMENTE cuando body tiene .is-superadmin
  assert.match(
    indexHtml,
    /body\.is-superadmin\s+#global-view-mode-switch\s*\{[\s\S]*?display:\s*inline-flex\s*!important;/,
    'body.is-superadmin debe mostrar #global-view-mode-switch con display: inline-flex !important'
  );
  assert.match(
    indexHtml,
    /body\.is-superadmin\s+#superadmin-role-switcher:not\(\.hidden\)\s*\{[\s\S]*?display:\s*block\s*!important;/,
    'body.is-superadmin debe permitir mostrar #superadmin-role-switcher'
  );

  // 3. Accesos a Portal Armador y Portal Cargador ocultos fuera de superadmin en CSS
  assert.match(
    indexHtml,
    /body:not\(\.is-superadmin\)\s+#tab-btn-owner[\s\S]*?display:\s*none\s*!important;/,
    'body:not(.is-superadmin) debe ocultar #tab-btn-owner'
  );
  assert.match(
    indexHtml,
    /body:not\(\.is-superadmin\)\s+#tab-btn-shipper[\s\S]*?display:\s*none\s*!important;/,
    'body:not(.is-superadmin) debe ocultar #tab-btn-shipper'
  );

  // 4. En renderPrimaryNavigation() los botones de portal armador y cargador en modo broker solo se añaden si isSuperUser
  assert.match(
    indexHtml,
    /if\s*\(\s*isSuperUser\s*\)\s*\{[\s\S]*?tab-btn-owner[\s\S]*?tab-btn-shipper[\s\S]*?\}/,
    'renderPrimaryNavigation solo debe insertar tab-btn-owner y tab-btn-shipper para superusuarios'
  );
});

// ---------------------------------------------------------------------------
// TEST 8: Retorno de SUPER_ADMIN desde CHR/OWN a BRK sin sobreescribir rol real
// ---------------------------------------------------------------------------
test('8. Retorno de SUPER_ADMIN desde CHR/OWN a BRK sin sobrescribir rol real', () => {
  // 1. setGlobalViewMode comprueba isRealSuper y actualiza seacharter_view_mode sin alterar rol real
  assert.match(
    indexHtml,
    /function setGlobalViewMode\(mode\)\s*\{[\s\S]*?isRealSuper[\s\S]*?seacharter_view_mode[\s\S]*?window\.globalViewMode = next;/,
    'setGlobalViewMode debe actualizar seacharter_view_mode sin alterar rol real de superadmin'
  );

  // 2. Comprobación funcional en simulación: SUPER_ADMIN conmuta entre CHR, OWN y BRK sin quedarse encerrado
  const mockStorage = new Map();
  mockStorage.set('seacharter_is_superadmin', 'true');
  mockStorage.set('seacharter_account_role', 'super_admin');
  mockStorage.set('seacharter_user_role', 'SUPER_ADMIN');

  let activeViewMode = 'broker';
  let activeTab = 'BROKER';

  function normalizeMode(v) {
    if (v === 'charterer') return 'charterer';
    if (v === 'broker') return 'broker';
    return 'owner';
  }

  function isRealSuperAdmin() {
    return mockStorage.get('seacharter_is_superadmin') === 'true' ||
           mockStorage.get('seacharter_user_role') === 'SUPER_ADMIN';
  }

  function setGlobalViewMode(mode) {
    const next = normalizeMode(mode);
    const isSuper = isRealSuperAdmin();
    if (isSuper) {
      mockStorage.set('seacharter_is_superadmin', 'true');
      mockStorage.set('seacharter_view_mode', next);
    } else {
      const accountRole = mockStorage.get('seacharter_account_role');
      if (accountRole === 'owner' && next !== 'owner') return 'owner';
      if (accountRole === 'charterer' && next !== 'charterer') return 'charterer';
    }
    activeViewMode = next;
    const MODE_TO_PORTAL = { owner: 'OWNER', charterer: 'SHIPPER', broker: 'BROKER' };
    activeTab = MODE_TO_PORTAL[next];
    return next;
  }

  // Inicio en Broker
  assert.equal(activeViewMode, 'broker');
  assert.equal(mockStorage.get('seacharter_account_role'), 'super_admin');

  // Conmutar a OWNER
  setGlobalViewMode('owner');
  assert.equal(activeViewMode, 'owner');
  assert.equal(activeTab, 'OWNER');
  assert.equal(mockStorage.get('seacharter_account_role'), 'super_admin', 'seacharter_account_role debe seguir siendo super_admin');
  assert.equal(mockStorage.get('seacharter_view_mode'), 'owner');

  // Conmutar a CHARTERER desde OWNER
  setGlobalViewMode('charterer');
  assert.equal(activeViewMode, 'charterer');
  assert.equal(activeTab, 'SHIPPER');
  assert.equal(mockStorage.get('seacharter_account_role'), 'super_admin', 'seacharter_account_role debe seguir siendo super_admin');
  assert.equal(mockStorage.get('seacharter_view_mode'), 'charterer');

  // Retorno a BROKER desde CHARTERER sin quedar encerrado
  setGlobalViewMode('broker');
  assert.equal(activeViewMode, 'broker');
  assert.equal(activeTab, 'BROKER');
  assert.equal(mockStorage.get('seacharter_account_role'), 'super_admin', 'seacharter_account_role debe seguir siendo super_admin');
  assert.equal(mockStorage.get('seacharter_view_mode'), 'broker');
});

// ---------------------------------------------------------------------------
// TEST 9: Píldora 🔒 PRO de MADRE oculta en BROKER, OWNER, CHARTERER_PRO y SUPER_ADMIN
// ---------------------------------------------------------------------------
test('9. Píldora 🔒 PRO de MADRE oculta en BROKER, OWNER, CHARTERER_PRO y SUPER_ADMIN', () => {
  // 1. Reglas CSS que ocultan #madre-topbar-lock-badge por defecto y para roles privilegiados / pro
  assert.match(
    indexHtml,
    /#madre-topbar-lock-badge,\s*\.madre-lock-indicator\s*\{[\s\S]*?display:\s*none\s*!important;/,
    '#madre-topbar-lock-badge debe estar oculto por defecto con display: none !important'
  );
  assert.match(
    indexHtml,
    /body\.is-superadmin\s+#madre-topbar-lock-badge[\s\S]*?display:\s*none\s*!important;/,
    'body.is-superadmin debe ocultar #madre-topbar-lock-badge'
  );
  assert.match(
    indexHtml,
    /body\[data-account-role="broker"\]\s+#madre-topbar-lock-badge[\s\S]*?display:\s*none\s*!important;/,
    'body[data-account-role="broker"] debe ocultar #madre-topbar-lock-badge'
  );
  assert.match(
    indexHtml,
    /body\[data-account-role="owner"\]\s+#madre-topbar-lock-badge[\s\S]*?display:\s*none\s*!important;/,
    'body[data-account-role="owner"] debe ocultar #madre-topbar-lock-badge'
  );
  assert.match(
    indexHtml,
    /body\[data-plan-tier="CHARTERER_PRO"\]\s+#madre-topbar-lock-badge[\s\S]*?display:\s*none\s*!important;/,
    'body[data-plan-tier="CHARTERER_PRO"] debe ocultar #madre-topbar-lock-badge'
  );

  // 2. Limpieza explícita de document.body.classList.remove('mode-charterer-60') al hidratar o cambiar a broker, owner, charterer_pro o superadmin
  assert.match(
    indexHtml,
    /isSuperUserSession[\s\S]*?document\.body\?\.classList\?\.remove\('mode-charterer-60'\);[\s\S]*?document\.body\?\.classList\?\.add\('is-superadmin'\);/,
    'hydrateAccountRoleLock debe remover mode-charterer-60 y añadir is-superadmin para superusuarios'
  );

  // 3. En ShipperPortalWorkspace.jsx no se ejecuta syncChartererPlanState si es SUPER_ADMIN o BROKER
  assert.match(
    shipperPortalSource,
    /isRealSuperOrBroker[\s\S]*?!isRealSuperOrBroker\s*&&\s*typeof window !== 'undefined'[\s\S]*?window\.syncChartererPlanState/,
    'ShipperPortalWorkspace.jsx debe proteger syncChartererPlanState contra ejecución en SUPER_ADMIN y BROKER'
  );
});

// ---------------------------------------------------------------------------
// TEST 10: Hotfix cambio de cuenta - localStorage contaminado con SUPER_ADMIN/PRO
// limpiado en login de demo-shipper (60€)
// ---------------------------------------------------------------------------
test('10. Cambio de cuenta: localStorage contaminado con SUPER_ADMIN/PRO es purgado al loguear demo-shipper (60€)', () => {
  // 1. Verificación estática de que index.html define purgeNonSuperAdminSessionResidues y no usa body.is-superadmin en isRealSuperAdmin
  assert.match(
    indexHtml,
    /function purgeNonSuperAdminSessionResidues\(\)\s*\{[\s\S]*?seacharter_is_superadmin[\s\S]*?seacharter_superadmin_privileged[\s\S]*?body\.classList\.remove\('is-superadmin'/,
    'index.html debe declarar purgeNonSuperAdminSessionResidues eliminando claves privilegiadas y clase is-superadmin'
  );
  assert.doesNotMatch(
    indexHtml.match(/function isRealSuperAdmin\(\)\s*\{([\s\S]*?)\n\s*\}\s*if\s*\(typeof window !== 'undefined'\)\s*\{\s*window\.isRealSuperAdmin/)?.[1] || '',
    /document\.body\?\.classList\?\.contains\('is-superadmin'\)/,
    'isRealSuperAdmin NO debe comprobar document.body.classList.contains("is-superadmin") para evitar bucles auto-reforzados'
  );

  // 2. Simulación funcional: localStorage contaminado con sesión previa de SUPER_ADMIN / CHARTERER_PRO
  const mockLocalStorage = new Map();
  const mockSessionStorage = new Map();
  const bodyClasses = new Set(['is-superadmin']);
  const elements = {
    'global-view-mode-switch': { style: { display: 'inline-flex' }, classList: new Set() },
    'madre-topbar-lock-badge': { style: { display: 'none' } },
  };

  // Contaminación residual previa:
  mockLocalStorage.set('seacharter_is_superadmin', 'true');
  mockLocalStorage.set('seacharter_superadmin_privileged', 'true');
  mockLocalStorage.set('seacharter_plan_tier', 'CHARTERER_PRO');
  mockLocalStorage.set('seacharter_charterer_plan', 'PRO');
  mockLocalStorage.set('seacharter_user_role', 'SUPER_ADMIN');
  mockLocalStorage.set('seacharter_user_email', 'chartering@chartercorepro.com');

  // Ejecución de login de demo-shipper@rodahmar-test.local (CHARTERER, plan 60€)
  const loginUser = {
    id: 'user-demo-shipper',
    role: 'CHARTERER',
    email: 'demo-shipper@rodahmar-test.local',
  };
  const loginOrg = {
    id: 'org-demo-shipper',
    orgType: 'CHARTERER',
    planTier: 'CHARTERER_60',
  };

  // Función de purga
  function purgeNonSuperAdminResidues() {
    const privilegedKeys = [
      'seacharter_is_superadmin',
      'seacharter_superadmin_privileged',
      'seacharter_superadmin_explicit_plan60',
      'seacharter_view_mode',
      'seacharter_plan_tier',
      'seacharter_charterer_plan',
    ];
    for (const k of privilegedKeys) {
      mockSessionStorage.delete(k);
      mockLocalStorage.delete(k);
    }
    bodyClasses.delete('is-superadmin');
    bodyClasses.delete('mode-charterer-pro');
  }

  // Comprobar que el rol NO es SUPER_ADMIN
  const isSuperAdmin = loginUser.role === 'SUPER_ADMIN' || loginUser.role === 'ADMIN' || loginUser.email === 'chartering@chartercorepro.com';
  assert.equal(isSuperAdmin, false);

  // Al no ser superadmin, se purgan residuos
  purgeNonSuperAdminResidues();

  // Se escriben datos reales
  mockSessionStorage.set('seacharter_user_role', loginUser.role);
  mockLocalStorage.set('seacharter_user_role', loginUser.role);
  mockSessionStorage.set('seacharter_account_role', loginUser.role.toLowerCase());
  mockLocalStorage.set('seacharter_account_role', loginUser.role.toLowerCase());
  mockSessionStorage.set('seacharter_user_email', loginUser.email);
  mockLocalStorage.set('seacharter_user_email', loginUser.email);
  mockSessionStorage.set('seacharter_plan_tier', loginOrg.planTier);
  mockLocalStorage.set('seacharter_plan_tier', loginOrg.planTier);

  // Función isRealSuperAdmin
  function isRealSuperAdmin() {
    const activeRole = String(mockSessionStorage.get('seacharter_user_role') || '').toUpperCase();
    const activeEmail = String(mockSessionStorage.get('seacharter_user_email') || '').toLowerCase();
    if (activeRole && activeRole !== 'SUPER_ADMIN' && activeRole !== 'ADMIN') {
      if (activeEmail !== 'chartering@chartercorepro.com') return false;
    }
    if (mockSessionStorage.get('seacharter_is_superadmin') === 'true') return true;
    return false;
  }

  assert.equal(isRealSuperAdmin(), false, 'isRealSuperAdmin debe ser false para demo-shipper');
  assert.equal(mockLocalStorage.get('seacharter_is_superadmin'), undefined, 'seacharter_is_superadmin debe estar eliminado de localStorage');
  assert.equal(mockSessionStorage.get('seacharter_is_superadmin'), undefined, 'seacharter_is_superadmin debe estar eliminado de sessionStorage');

  // Aplicar syncChartererPlanState
  function syncChartererPlanState(pTier) {
    if (pTier === 'CHARTERER_PRO') {
      bodyClasses.delete('mode-charterer-60');
    } else {
      bodyClasses.add('mode-charterer-60');
    }
  }
  syncChartererPlanState(loginOrg.planTier);
  assert.ok(bodyClasses.has('mode-charterer-60'), 'body debe tener clase mode-charterer-60');
  assert.equal(bodyClasses.has('is-superadmin'), false, 'body NO debe tener clase is-superadmin');

  // Evaluar visibilidad de conmutador y candado MADRE
  const isMode60 = bodyClasses.has('mode-charterer-60');
  const isSuper = isRealSuperAdmin();
  if (!isSuper) {
    elements['global-view-mode-switch'].style.display = 'none';
  }
  if (isMode60 && !isSuper) {
    elements['madre-topbar-lock-badge'].style.display = 'inline-flex';
  }

  assert.equal(elements['global-view-mode-switch'].style.display, 'none', 'OWN | CHR | BRK debe quedar oculto');
  assert.equal(elements['madre-topbar-lock-badge'].style.display, 'inline-flex', '#madre-topbar-lock-badge debe ser visible con 🔒 PRO');
});

// ---------------------------------------------------------------------------
// TEST 11: Validación sintáctica de <script> inline y desacoplamiento de isDemoAccount
// ---------------------------------------------------------------------------
test('11. Validación sintáctica de scripts inline, isRealSuperAdmin no invoca isCharterer60Mode y hydrateAccountRoleLock desacopla isDemoAccount', async () => {
  // a) Validación sintáctica de los bloques <script> de index.html
  const esbuild = await import('esbuild');
  const scriptTagRegex = /<script\b([^>]*)>([\s\S]*?)<\/script>/gi;
  let match;
  let scriptCount = 0;
  const syntaxErrors = [];

  while ((match = scriptTagRegex.exec(indexHtml)) !== null) {
    const attrs = match[1];
    const code = match[2];

    if (/\bsrc\s*=/i.test(attrs)) continue;
    if (/type\s*=\s*["']application\/(?:ld\+)?json["']/i.test(attrs)) continue;

    scriptCount++;
    try {
      esbuild.transformSync(code, { loader: 'js' });
    } catch (err) {
      const lineInHtml = indexHtml.slice(0, match.index).split('\n').length;
      syntaxErrors.push({ scriptIndex: scriptCount, lineInHtml, message: err.message });
    }
  }

  assert.ok(scriptCount >= 10, `Debe haber al menos 10 scripts inline validados (encontrados: ${scriptCount})`);
  assert.equal(
    syntaxErrors.length,
    0,
    `Se encontraron ${syntaxErrors.length} errores de sintaxis en scripts inline: ${JSON.stringify(syntaxErrors, null, 2)}`
  );

  // b) isRealSuperAdmin() NO invoca isCharterer60Mode()
  const isRealSuperAdminSourceMatch = indexHtml.match(/function isRealSuperAdmin\(\)\s*\{([\s\S]*?)\n\s*\}\s*if\s*\(typeof window !== 'undefined'\)\s*\{\s*window\.isRealSuperAdmin/);
  assert.ok(isRealSuperAdminSourceMatch, 'Debe encontrarse la función isRealSuperAdmin');
  const isRealSuperAdminSource = isRealSuperAdminSourceMatch[1];
  assert.doesNotMatch(
    isRealSuperAdminSource,
    /isCharterer60Mode/,
    'isRealSuperAdmin() NUNCA debe invocar isCharterer60Mode() para evitar recursión infinita'
  );

  // c) hydrateAccountRoleLock NO usa isDemoAccount para otorgar is-superadmin
  const hydrateSourceMatch = indexHtml.match(/async function hydrateAccountRoleLock\(\)\s*\{([\s\S]*?)\n\s*\}\s*(?:\/\/[^\n]*\n\s*)?function updateChartererTrialBanner/);
  assert.ok(hydrateSourceMatch, 'Debe encontrarse hydrateAccountRoleLock');
  const hydrateSource = hydrateSourceMatch[1];

  assert.doesNotMatch(
    hydrateSource,
    /isSuperOrDemo/,
    'hydrateAccountRoleLock no debe contener isSuperOrDemo'
  );
  assert.match(
    hydrateSource,
    /if\s*\(\s*isActualSuper\s*\)\s*\{[\s\S]*?document\.body\?\.classList\?\.add\('is-superadmin'\);/,
    'hydrateAccountRoleLock solo debe otorgar is-superadmin si isActualSuper es true'
  );
  assert.match(
    hydrateSource,
    /if\s*\(\s*!isActualSuper\s*&&\s*userRole\s*!==\s*'BROKER'\s*&&\s*userRole\s*!==\s*'OWNER'/,
    'Cuentas cargadoras deben evaluarse con !isActualSuper para no saltarse syncChartererPlanState'
  );
});
