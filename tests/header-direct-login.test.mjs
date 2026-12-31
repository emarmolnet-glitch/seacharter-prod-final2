import assert from 'node:assert/strict';
import { readFile, readFileSync } from 'node:fs';
import { readFile as readFileAsync } from 'node:fs/promises';
import { createRequire } from 'node:module';
import path from 'node:path';
import test from 'node:test';
import vm from 'node:vm';
import esbuild from 'esbuild';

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

const authHandler = loadTs('./netlify/functions/owner-auth.ts').default;

const [indexHtml, ownerAuthTs, registerCaptureJs, tenantSettingsJs, tenantSettingsCss, globalMadreDrawerSource, seaAssistantCss, seaAssistantJs] = await Promise.all([
  readFileAsync(new URL('../index.html', import.meta.url), 'utf8'),
  readFileAsync(new URL('../netlify/functions/owner-auth.ts', import.meta.url), 'utf8'),
  readFileAsync(new URL('../src/utils/registerCaptureHook.mjs', import.meta.url), 'utf8'),
  readFileAsync(new URL('../src/tenant-settings.js', import.meta.url), 'utf8'),
  readFileAsync(new URL('../src/tenant-settings.css', import.meta.url), 'utf8'),
  readFileAsync(new URL('../src/components/GlobalMadreDrawer.jsx', import.meta.url), 'utf8'),
  readFileAsync(new URL('../assets/css/sea-assistant.css', import.meta.url), 'utf8'),
  readFileAsync(new URL('../src/sea-assistant-entry.js', import.meta.url), 'utf8'),
]);

// ---------------------------------------------------------------------------
// TEST 1: Elementos del header, función getCompanyInitials, estilo !important y estado Acceder
// ---------------------------------------------------------------------------
test('1. Existencia en index.html de #header-auth-btn, #header-auth-menu, estilo !important y getCompanyInitials', () => {
  // Existencia de botón y menú con data-allow-charterer-60
  assert.match(indexHtml, /id="header-auth-btn"[\s\S]*?data-allow-charterer-60="true"/, 'Debe contener #header-auth-btn con data-allow-charterer-60');
  assert.match(indexHtml, /id="header-auth-menu"[\s\S]*?data-allow-charterer-60="true"/, 'Debe contener #header-auth-menu con data-allow-charterer-60');

  // Estado inicial limpio 'Acceder' sin iconos genéricos ni emojis
  assert.match(indexHtml, />\s*Acceder\s*<\/button>/, 'El botón por defecto debe contener únicamente "Acceder" sin iconos genéricos');

  // Forzado de estilo con !important contra overrides de tema claro
  assert.match(indexHtml, /#header-auth-btn\s*\{[\s\S]*?background:[\s\S]*?!important/, 'CSS #header-auth-btn debe forzar background con !important');
  assert.match(indexHtml, /#header-auth-btn\.is-active-avatar\s*\{[\s\S]*?background:[\s\S]*?!important/, 'CSS #header-auth-btn.is-active-avatar debe forzar background con !important');
  assert.match(indexHtml, /#header-auth-btn\.is-active-avatar\s*\{[\s\S]*?color:\s*#ffffff\s*!important/, 'CSS #header-auth-btn.is-active-avatar debe forzar color blanco con !important');

  // Evaluar función getCompanyInitials en sandbox
  const matchFn = indexHtml.match(/function getCompanyInitials\([\s\S]*?return 'CC';\s*\}/);
  assert.ok(matchFn, 'Debe existir la función getCompanyInitials en index.html');

  const sandbox = {};
  vm.createContext(sandbox);
  vm.runInContext(`${matchFn[0]}; this.getCompanyInitials = getCompanyInitials;`, sandbox);

  const { getCompanyInitials } = sandbox;
  assert.equal(getCompanyInitials('ARKLOW SHIPPING ULC'), 'AS', 'ARKLOW SHIPPING ULC -> AS');
  assert.equal(getCompanyInitials('RODAHMAR SHIPPING SL'), 'RS', 'RODAHMAR SHIPPING SL -> RS');
  assert.equal(getCompanyInitials('Rodahmar Shipping S.L.'), 'RS', 'Rodahmar Shipping S.L. -> RS');
  assert.equal(getCompanyInitials('Glencore S.L.'), 'GL', 'Glencore S.L. -> GL');
  assert.equal(getCompanyInitials('NAVIERA ATLÁNTICO SUR'), 'NA', 'NAVIERA ATLÁNTICO SUR -> NA');
  assert.equal(getCompanyInitials('GLENCORE'), 'GL', 'GLENCORE -> GL');
  assert.equal(getCompanyInitials('ARKLOW'), 'AR', 'ARKLOW -> AR');
  assert.equal(getCompanyInitials('', 'John Doe'), 'JD', 'John Doe -> JD');
  assert.equal(getCompanyInitials('', '', 'chartering@chartercorepro.com'), 'CH', 'chartering email -> CH');
  assert.equal(getCompanyInitials('', '', ''), 'CC', 'Fallback final seguro -> CC');
});

// ---------------------------------------------------------------------------
// TEST 2: Limpieza de "Simular" y desduplicación de Configuración de Empresa
// ---------------------------------------------------------------------------
test('2. Que NO quedan etiquetas Simular en píldora y tools-dropdown-menu ya no duplica Configuración de Empresa', () => {
  // Píldora de rol (updateSidebarRolePill)
  assert.doesNotMatch(indexHtml, /<span class="truncate">Simular Armador/, 'No debe quedar Simular Armador en la píldora');
  assert.doesNotMatch(indexHtml, /<span class="truncate">Simulador Owner/, 'No debe quedar Simulador Owner en la píldora');
  assert.doesNotMatch(indexHtml, /<span class="truncate">Simular Cargador/, 'No debe quedar Simular Cargador en la píldora');
  assert.doesNotMatch(indexHtml, /<span class="truncate">Simular Bróker/, 'No debe quedar Simular Bróker en la píldora');

  // Selector superadmin-role-switcher
  assert.doesNotMatch(indexHtml, /Simular Armador \(OWN\)/, 'No debe quedar Simular Armador (OWN) en el selector');
  assert.match(indexHtml, /Armador \(OWN\)/, 'Debe contener la etiqueta limpia Armador (OWN)');
  assert.match(indexHtml, /Cargador \(CHR\)/, 'Debe contener la etiqueta limpia Cargador (CHR)');
  assert.match(indexHtml, /Bróker \(BRK\)/, 'Debe contener la etiqueta limpia Bróker (BRK)');
  assert.match(indexHtml, /Super User · Ultra/, 'Debe mantener Super User · Ultra intacto');

  // Menú tools-dropdown-menu NO debe tener Salir ni Configuración de Empresa
  assert.doesNotMatch(indexHtml, /<ul id="tools-dropdown-menu"[\s\S]*?<span>Salir<\/span>/, 'No debe tener Salir en tools-dropdown-menu');
  assert.doesNotMatch(indexHtml, /<ul id="tools-dropdown-menu"[\s\S]*?<span>Configuración de Empresa<\/span>/, 'No debe tener Configuración de Empresa en tools-dropdown-menu');
  assert.match(indexHtml, /<ul id="tools-dropdown-menu"[\s\S]*?<span>Guardar Sesión<\/span>/, 'Debe mantener Guardar Sesión en tools-dropdown-menu');
  assert.match(indexHtml, /<ul id="tools-dropdown-menu"[\s\S]*?<span>Cargar Sesión<\/span>/, 'Debe mantener Cargar Sesión');

  // Menú del avatar en el header sí debe incluir Configuración de Empresa y llamar al handler
  assert.match(indexHtml, /id="header-auth-menu"[\s\S]*?Configuración de Empresa/, '#header-auth-menu debe incluir Configuración de Empresa');
  assert.match(indexHtml, /handleHeaderCompanySettingsClick/, 'Debe declarar handleHeaderCompanySettingsClick');
  assert.match(indexHtml, /document\.getElementById\('company-settings-open'\)\?\.click\(\)/, 'handleHeaderCompanySettingsClick debe activar el trigger modal');
});

// ---------------------------------------------------------------------------
// TEST 3: Flujo de login seguro, cierre de bypass y validación de contraseña
// ---------------------------------------------------------------------------
test('3. Flujo de login llama con credentials: include, rechaza /login sin password y gestiona orgName y sesión', () => {
  // Verificación de llamadas con credentials: 'include'
  assert.match(indexHtml, /fetch\('\/api\/v1\/owner\/auth\/login'[\s\S]*?credentials:\s*'include'/, 'Login en index.html debe incluir credentials: "include"');
  assert.match(registerCaptureJs, /fetch\('\/api\/v1\/owner\/auth\/login'[\s\S]*?credentials:\s*'include'/, 'Login en registerCaptureHook.mjs debe incluir credentials: "include"');
  assert.match(indexHtml, /fetch\('\/api\/v1\/owner\/auth\/logout'[\s\S]*?credentials:\s*'include'/, 'Logout en index.html debe incluir credentials: "include"');

  // Cierre estricto de bypass: /login requiere rawPassword no vacío
  assert.match(ownerAuthTs, /isLoginEndpoint\s*&&\s*!rawPassword/, 'owner-auth.ts debe detectar isLoginEndpoint && !rawPassword');
  assert.match(ownerAuthTs, /error:\s*'Contraseña requerida\.'/, 'owner-auth.ts debe responder "Contraseña requerida."');

  // Verificación de guardado de orgName en storageMap y currentUser
  assert.match(registerCaptureJs, /seacharter_org_name:\s*orgName/, 'registerCaptureHook.mjs debe guardar seacharter_org_name en storageMap');
  assert.match(registerCaptureJs, /orgName:\s*orgName/, 'registerCaptureHook.mjs debe guardar orgName en currentUser');

  // Verificación de limpieza de permisos superadmin para usuarios normales
  assert.match(indexHtml, /sessionStorage\.removeItem\('seacharter_is_superadmin'\)/, 'Debe limpiar seacharter_is_superadmin para no-admin');
  assert.match(indexHtml, /sessionStorage\.removeItem\('seacharter_superadmin_privileged'\)/, 'Debe limpiar seacharter_superadmin_privileged');

  // Verificación de disparo de evento auth-changed
  assert.match(indexHtml, /new CustomEvent\('seacharter:auth-changed'/, 'Debe disparar evento seacharter:auth-changed');

  // Verificación de que NO hay contraseñas hardcodeadas en los archivos modificados
  assert.doesNotMatch(indexHtml, /password\s*:\s*['"]admin['"]/i, 'Prohibido hardcodear contraseñas en index.html');
  assert.doesNotMatch(indexHtml, /password\s*===\s*['"][^'"]+['"]/i, 'Prohibido comparar contraseñas hardcodeadas en index.html');
  assert.doesNotMatch(ownerAuthTs, /password\s*===\s*['"]admin['"]/i, 'Prohibido hardcodear contraseñas en owner-auth.ts');

  // Verificación de soporte de logout en backend
  assert.match(ownerAuthTs, /url\.pathname\.toLowerCase\(\)\.endsWith\('\/logout'\)/, 'owner-auth.ts debe soportar POST /logout');
  assert.match(ownerAuthTs, /Set-Cookie.*seacharter_user_id=.*Expires=Thu, 01 Jan 1970/, 'Logout debe limpiar la cookie');
});

// ---------------------------------------------------------------------------
// TEST 4: Interceptor en modo Cargador Básico (60€) permite clics en botón y menú
// ---------------------------------------------------------------------------
test('4. En modo Cargador Básico (60€) el interceptor global permite hacer clic en #header-auth-btn y #header-auth-menu', () => {
  // El interceptor global permite elementos con data-allow-charterer-60
  assert.match(indexHtml, /e\.target\.closest\('\[data-allow-charterer-60\]'\)/, 'El interceptor global permite [data-allow-charterer-60]');
  assert.match(indexHtml, /id="header-auth-btn"[\s\S]*?data-allow-charterer-60="true"/, '#header-auth-btn tiene data-allow-charterer-60="true"');
  assert.match(indexHtml, /id="header-auth-menu"[\s\S]*?data-allow-charterer-60="true"/, '#header-auth-menu tiene data-allow-charterer-60="true"');
});

// ---------------------------------------------------------------------------
// TEST 5: Logout limpio, reseteo total de credenciales y header corporativo
// ---------------------------------------------------------------------------
test('5. resetDirectLoginForm limpia contraseña/email, performDirectLogout sale de OWNER y modal empresa tiene header corporativo', () => {
  // 1. resetDirectLoginForm en index.html
  assert.match(indexHtml, /window\.resetDirectLoginForm\s*=\s*function/, 'Debe declarar window.resetDirectLoginForm');
  assert.match(indexHtml, /passwordInput\.value\s*=\s*''/, 'resetDirectLoginForm debe vaciar el password');
  assert.match(indexHtml, /passwordInput\.type\s*=\s*'password'/, 'resetDirectLoginForm debe restaurar type=password');
  assert.match(indexHtml, /emailInput\.value\s*=\s*''/, 'resetDirectLoginForm debe vaciar el email');

  // 2. performDirectLogout resetea credenciales, sale de OWNER y cierra modal
  assert.match(indexHtml, /performDirectLogout[\s\S]*?resetDirectLoginForm/, 'performDirectLogout debe invocar resetDirectLoginForm');
  assert.match(indexHtml, /performDirectLogout[\s\S]*?company-settings[\s\S]*?close\(\)/, 'performDirectLogout debe cerrar modal company-settings');
  assert.match(indexHtml, /performDirectLogout[\s\S]*?switchTab\('map'\)/, 'performDirectLogout debe volver a la vista neutra switchTab("map")');

  // 3. tenant-settings.js conecta Cerrar sesión de empresa con performDirectLogout
  assert.match(tenantSettingsJs, /window\.performDirectLogout/, 'tenant-settings.js debe conectarse a window.performDirectLogout');

  // 4. Header corporativo de Configuración de Empresa con botón a la derecha
  assert.match(tenantSettingsJs, /linear-gradient\(135deg,\s*#082538\s*0%,\s*#0e3a53\s*100%\)/, 'tenant-settings.js debe usar gradiente corporativo #082538 a #0e3a53');
  assert.match(tenantSettingsJs, /justify-content:\s*space-between/, 'tenant-settings.js header debe usar space-between');
  assert.match(tenantSettingsJs, /margin-left:\s*auto/, 'tenant-settings.js botón cerrar debe usar margin-left: auto');
  assert.match(tenantSettingsCss, /#company-settings header\s*\{[\s\S]*?background:[\s\S]*?#082538[\s\S]*?#0e3a53/, 'tenant-settings.css debe declarar el header corporativo');
});

// ---------------------------------------------------------------------------
// TEST 6: Pantalla de bloqueo corporativo con Tierra rotando y emblema a la derecha
// ---------------------------------------------------------------------------
test('6. Pantalla de bloqueo #seacharter-unauth-gate, clase seacharter-unauth-locked y rotación standby del globo real', () => {
  // 1. Existencia del contenedor #seacharter-unauth-gate alineado a la derecha sin tarjeta ni brillo rectangular
  assert.match(indexHtml, /id="seacharter-unauth-gate"/, 'Debe existir el contenedor #seacharter-unauth-gate');
  assert.match(indexHtml, /justify-content:\s*flex-end/, 'El overlay de gate debe alinear a la derecha con flex-end');
  assert.match(indexHtml, /id="unauth-gate-brand-right"/, 'Debe contener el bloque flotante #unauth-gate-brand-right');
  assert.doesNotMatch(indexHtml, /class="[^"]*unauth-gate-card[^"]*"/, 'No debe existir .unauth-gate-card');
  assert.doesNotMatch(indexHtml, /gateRadarPulse/, 'No debe existir la animación rectangular gateRadarPulse');

  // Colores corporativos forzados con !important
  assert.match(indexHtml, /CHARTER CORE[\s\S]*?color:\s*#ffffff\s*!important/, 'CHARTER CORE debe forzar color blanco con !important');
  assert.match(indexHtml, /PRO[\s\S]*?background:\s*#ffffff\s*!important[\s\S]*?color:\s*#082538\s*!important/, 'PRO debe forzar fondo blanco y texto #082538 con !important');
  assert.match(indexHtml, /ACCESO RESTRINGIDO · SESIÓN REQUERIDA/, 'Debe contener el badge ACCESO RESTRINGIDO · SESIÓN REQUERIDA');
  assert.match(indexHtml, /SeaCharter Core PRO · Private Maritime Suite/, 'Debe contener el subtítulo SeaCharter Core PRO · Private Maritime Suite');
  assert.match(indexHtml, /id="unauth-gate-login-trigger"/, 'Debe contener el enlace sutil de login');

  // Ocultación de controles privados en header y franja blanca bajo body.seacharter-unauth-locked
  assert.match(indexHtml, /body\.seacharter-unauth-locked\s+#module-help-banner/, 'Debe ocultar #module-help-banner bajo seacharter-unauth-locked');
  assert.match(indexHtml, /body\.seacharter-unauth-locked\s+\.header-center/, 'Debe ocultar .header-center bajo seacharter-unauth-locked');
  assert.match(indexHtml, /body\.seacharter-unauth-locked\s+#global-view-mode-switch/, 'Debe ocultar selector OWN|CHR|BRK bajo seacharter-unauth-locked');

  // 2. Funciones de rotación y ciclo de vida de la puerta de bloqueo
  assert.match(indexHtml, /window\.startMapEarthStandbyRotation\s*=\s*startMapEarthStandbyRotation/, 'Debe exponer startMapEarthStandbyRotation');
  assert.match(indexHtml, /window\.stopMapEarthStandbyRotation\s*=\s*stopMapEarthStandbyRotation/, 'Debe exponer stopMapEarthStandbyRotation');
  assert.match(indexHtml, /window\.updateUnauthGateState\s*=\s*updateUnauthGateState/, 'Debe exponer updateUnauthGateState');

  // 3. Conexiones del ciclo de vida a performDirectLogout y seacharter:auth-changed
  assert.match(indexHtml, /performDirectLogout[\s\S]*?updateUnauthGateState/, 'performDirectLogout debe invocar updateUnauthGateState');
  assert.match(indexHtml, /seacharter:auth-changed'[\s\S]*?updateUnauthGateState/, 'seacharter:auth-changed debe invocar updateUnauthGateState');

  // 4. Verificación de uso del globo real
  assert.match(indexHtml, /GlobalFleetGlobe[\s\S]*?setAutoRotate/, 'startMapEarthStandbyRotation debe activar autoRotate sobre el globo real');

  // 5. Verificación de z-index de #seacharter-register-modal (10000 !important)
  assert.match(indexHtml, /#seacharter-register-modal\s*\{[\s\S]*?z-index:\s*10000\s*!important/, '#seacharter-register-modal debe tener z-index: 10000 !important');

  // 6. Evaluar isGuestOrInviteActive en sandbox: ?ref=RDM%2F2026-6431 NO debe considerarse invitación
  const matchInviteFn = indexHtml.match(/function isGuestOrInviteActive\(\)\s*\{[\s\S]*?return false;\s*\}/);
  assert.ok(matchInviteFn, 'Debe existir la función isGuestOrInviteActive en index.html');

  const sandbox = {
    sessionStorage: { getItem: () => null },
    window: { location: { pathname: '/', search: '?ref=RDM%2F2026-6431' } }
  };
  vm.createContext(sandbox);
  vm.runInContext(`${matchInviteFn[0]}; this.isGuestOrInviteActive = isGuestOrInviteActive;`, sandbox);

  assert.equal(sandbox.isGuestOrInviteActive(), false, '?ref=RDM%2F2026-6431 solo no debe considerarse invitación');

  sandbox.window.location.search = '?ref=RDM%2F2026-6431&email=broker@test.com';
  assert.equal(sandbox.isGuestOrInviteActive(), true, '?ref con email sí debe considerarse invitación');

  sandbox.window.location.search = '?guest_token=token123';
  assert.equal(sandbox.isGuestOrInviteActive(), true, '?guest_token sí debe considerarse invitación');

  // 7. Blindaje de Super User en backend (owner-auth.ts) y frontend sin asignaciones indebidas
  assert.doesNotMatch(ownerAuthTs, /finalSubStatus\s*=\s*'ACTIVE'/, 'owner-auth.ts no debe tener reasignaciones indebidas a finalSubStatus');
  assert.match(ownerAuthTs, /chartering@chartercorepro\.com[\s\S]*?Charter Core PRO/, 'owner-auth.ts debe resolver Charter Core PRO para chartering');
  assert.match(ownerAuthTs, /isSuperUser[\s\S]*?'SUPER_ADMIN'/, 'owner-auth.ts debe fijar SUPER_ADMIN para superuser');
  assert.match(ownerAuthTs, /isSuperUser[\s\S]*?'ACTIVE'/, 'owner-auth.ts debe fijar ACTIVE para superuser');

  // 8. registerCaptureHook.mjs e index.html limpian modo 60 para isSuperAdmin
  assert.match(registerCaptureJs, /isSuperAdmin[\s\S]*?seacharter_access_mode_60[\s\S]*?mode-charterer-60/, 'registerCaptureHook.mjs debe limpiar modo 60 para isSuperAdmin');
  assert.match(indexHtml, /isSuperAdmin[\s\S]*?seacharter_access_mode_60[\s\S]*?mode-charterer-60/, 'index.html debe limpiar modo 60 para isSuperAdmin');

  // 9. Ocultación del sidebar izquierdo bajo seacharter-unauth-locked y anclaje a la derecha de Acceder
  assert.match(indexHtml, /body\.seacharter-unauth-locked\s+#app-navigation-sidebar\s*\{[\s\S]*?display:\s*none\s*!important/, 'body.seacharter-unauth-locked debe ocultar #app-navigation-sidebar con display: none !important');
  assert.match(indexHtml, /body\.seacharter-unauth-locked[\s\S]*?\.header-actions-right[\s\S]*?margin-left:\s*auto\s*!important/, 'body.seacharter-unauth-locked debe forzar margin-left: auto !important en la zona derecha del header');

  // 10. Backend: GET /api/v1/owner/auth/me sin sesión/cookie responde HTTP 401 y NUNCA hace fallback a Naviera Atlántico Sur SL
  assert.match(ownerAuthTs, /if\s*\(!cookieUserId\s*&&\s*!authHeader\s*&&\s*!xUserId\s*&&\s*!xRole\s*&&\s*!queryUserId\)\s*\{[\s\S]*?status:\s*401/, 'owner-auth.ts debe verificar ausencia de credenciales y responder 401');
});

// ---------------------------------------------------------------------------
// TEST 7: Modo Cargador Básico (60€) funcional para Super User al seleccionarlo manualmente
// ---------------------------------------------------------------------------
test('7. Modo Cargador Básico (60€) funcional para Super User al seleccionarlo manualmente vía data-switch-role="plan60"', async () => {
  // a) Comprobación de respuesta 401 sin sesión en backend
  const unauthReq = new Request('http://localhost/api/v1/owner/auth/me', {
    method: 'GET',
  });
  const unauthRes = await authHandler(unauthReq, {});
  assert.equal(unauthRes.status, 401, 'Sin sesión debe responder HTTP 401');
  const unauthData = await unauthRes.json();
  assert.equal(unauthData.success, false);
  assert.equal(unauthData.authenticated, false);
  assert.notEqual(unauthData.organization?.name, 'Naviera Atlántico Sur SL');

  // b) Evaluar funciones isCharterer60Mode y openPlanUpgradeModal en entorno simulado
  const is60Start = indexHtml.indexOf('window.isCharterer60Mode = function() {');
  const is60End = indexHtml.indexOf('window.getAccountRoleLock = function() {', is60Start);
  assert.ok(is60Start !== -1 && is60End !== -1, 'isCharterer60Mode debe estar declarado');
  const is60Code = indexHtml.slice(is60Start, is60End);

  const upgradeModalStart = indexHtml.indexOf('window.openPlanUpgradeModal = function(moduleLabel) {');
  const upgradeModalEnd = indexHtml.indexOf('const applyCharterer60Startup = function() {', upgradeModalStart);
  assert.ok(upgradeModalStart !== -1 && upgradeModalEnd !== -1, 'openPlanUpgradeModal debe estar declarado');
  const upgradeModalCode = indexHtml.slice(upgradeModalStart, upgradeModalEnd);

  const mockStorage = new Map();
  const dispatchedEvents = [];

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
      getElementById: () => null,
    },
    window: {
      hasActiveRealSession: () => true,
      dispatchEvent: (evt) => dispatchedEvents.push(evt),
    },
    CustomEvent: class CustomEvent {
      constructor(type, init) {
        this.type = type;
        this.detail = init?.detail !== undefined ? init.detail : init;
      }
    },
  };
  sandbox.window.sessionStorage = sandbox.sessionStorage;
  sandbox.window.localStorage = sandbox.localStorage;

  const script = `
    const STORAGE_KEY = 'seacharter_access_mode';
    const ROLE_LOCK_KEY = 'seacharter_account_role';
    ${is60Code}
    ${upgradeModalCode}
  `;
  vm.runInNewContext(script, sandbox);

  // 1. Al entrar como Super User normal, isCharterer60Mode() debe retornar false
  mockStorage.set('seacharter_is_superadmin', 'true');
  mockStorage.set('seacharter_account_role', 'super_admin');
  assert.equal(sandbox.window.isCharterer60Mode(), false, 'Super User por defecto debe tener isCharterer60Mode() === false');

  // openPlanUpgradeModal no debe disparar eventos para Super User libre
  dispatchedEvents.length = 0;
  sandbox.window.openPlanUpgradeModal('Resumen');
  assert.equal(dispatchedEvents.length, 0, 'openPlanUpgradeModal no debe disparar para Super User libre');

  // 2. Al seleccionar plan60 explícitamente como Super User, isCharterer60Mode() retorna true
  mockStorage.set('seacharter_superadmin_explicit_plan60', 'true');
  mockStorage.set('seacharter_account_role', 'charterer');
  assert.equal(sandbox.window.isCharterer60Mode(), true, 'Super User con plan60 explícito debe retornar true');

  // openPlanUpgradeModal sí debe disparar evento para auditar el modal
  sandbox.window.openPlanUpgradeModal('Calculadora');
  assert.equal(dispatchedEvents.length, 1, 'openPlanUpgradeModal debe disparar evento en modo 60€ auditado');
  assert.equal(dispatchedEvents[0].type, 'shipper:plan-upgrade-required');
  assert.equal(dispatchedEvents[0].detail.moduleLabel, 'Calculadora');

  // 3. Al cambiar a otro rol (p.ej. super_admin u owner), se limpia la bandera y vuelve a false
  mockStorage.delete('seacharter_superadmin_explicit_plan60');
  mockStorage.set('seacharter_account_role', 'super_admin');
  assert.equal(sandbox.window.isCharterer60Mode(), false, 'Al cambiar de rol se desactiva modo 60€');

  // 4. Sin sesión activa real (hasActiveRealSession() === false), devuelve false
  sandbox.window.hasActiveRealSession = () => false;
  mockStorage.set('seacharter_superadmin_explicit_plan60', 'true');
  assert.equal(sandbox.window.isCharterer60Mode(), false, 'Sin sesión activa debe retornar siempre false');
});

// ---------------------------------------------------------------------------
// TEST 8: Validación de sintaxis JS de todos los bloques <script> inline de index.html
// ---------------------------------------------------------------------------
test('8. Validación de sintaxis JS de todos los bloques <script> inline de index.html', () => {
  const scriptTagRegex = /<script\b([^>]*)>([\s\S]*?)<\/script>/gi;
  let match;
  let scriptCount = 0;
  const syntaxErrors = [];

  while ((match = scriptTagRegex.exec(indexHtml)) !== null) {
    const attrs = match[1];
    const code = match[2];

    // Ignorar scripts externos con src=
    if (/\bsrc\s*=/i.test(attrs)) continue;
    // Ignorar JSON-LD o scripts de datos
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
});

// ---------------------------------------------------------------------------
// TEST 9: Verificación de reglas responsive para Tablet (< 1024px) y Móvil (< 768px)
// ---------------------------------------------------------------------------
test('9. Reglas responsive tablet (< 1024px) y móvil (< 768px) para acceso, modales, menú y Portal de Armador', () => {
  // 1. Reglas para #seacharter-unauth-gate en tablet y móvil
  assert.match(indexHtml, /@media\s*\(\s*max-width:\s*1023px\s*\)[\s\S]*?#seacharter-unauth-gate/, 'index.html debe declarar reglas tablet (< 1024px) para #seacharter-unauth-gate');
  assert.match(indexHtml, /@media\s*\(\s*max-width:\s*767px\s*\)[\s\S]*?#seacharter-unauth-gate/, 'index.html debe declarar reglas móvil (< 768px) para #seacharter-unauth-gate');

  // 2. Reglas para #seacharter-register-modal en móvil
  assert.match(indexHtml, /@media\s*\(\s*max-width:\s*767px\s*\)[\s\S]*?#seacharter-register-modal/, 'index.html debe declarar reglas móvil (< 768px) para #seacharter-register-modal');
  assert.match(registerCaptureJs, /@media\s*\(\s*max-width:\s*767px\s*\)[\s\S]*?#seacharter-register-modal/, 'registerCaptureHook.mjs debe declarar reglas móvil (< 768px) para #seacharter-register-modal');

  // 3. Reglas para #header-auth-menu flotante en body y con max-width seguro
  assert.match(indexHtml, /#header-auth-menu\s*\{[\s\S]*?max-width:\s*calc\(100vw\s*-\s*24px\)\s*!important/, '#header-auth-menu debe tener max-width: calc(100vw - 24px) !important');
  assert.match(indexHtml, /document\.body\.appendChild\(menu\)/, '#header-auth-menu debe adjuntarse dinámicamente a document.body');
  assert.match(indexHtml, /menu\.style\.setProperty\('position',\s*'fixed',\s*'important'\)/, '#header-auth-menu debe fijar position: fixed !important');
  assert.match(indexHtml, /menu\.style\.setProperty\('z-index',\s*'99999',\s*'important'\)/, '#header-auth-menu debe fijar z-index: 99999 !important');

  // 4. Layout vertical del Portal de Armador en tablet y móvil con scroll fluido en #view-owner sin romper .hidden
  assert.match(indexHtml, /@media\s*\(\s*max-width:\s*1023px\s*\)[\s\S]*?#view-owner\s*\{[\s\S]*?height:\s*100%\s*!important[\s\S]*?overflow-y:\s*auto\s*!important/, '#view-owner debe tener height: 100% y overflow-y: auto en tablet');
  assert.match(indexHtml, /@media\s*\(\s*max-width:\s*1023px\s*\)[\s\S]*?#view-owner\.hidden\s*\{[\s\S]*?display:\s*none\s*!important/, '#view-owner.hidden debe forzar display: none !important en tablet');

  // Comprobación estricta: #view-owner NO debe forzar display: flex !important dentro de @media (max-width: 1023px)
  const tabletMediaBlockMatch = indexHtml.match(/@media\s*\(\s*max-width:\s*1023px\s*\)\s*\{([\s\S]*?)\n\s*@media\s*\(\s*max-width:\s*767px\s*\)/);
  assert.ok(tabletMediaBlockMatch, 'Debe existir el bloque @media (max-width: 1023px)');
  const viewOwnerRuleMatch = tabletMediaBlockMatch[1].match(/#view-owner\s*\{([^}]*)\}/);
  assert.ok(viewOwnerRuleMatch, 'Debe existir la regla #view-owner en tablet');
  assert.doesNotMatch(viewOwnerRuleMatch[1], /display:\s*flex\s*!important/, '#view-owner en tablet NO debe declarar display: flex !important para no romper switchTab');

  assert.match(indexHtml, /@media\s*\(\s*max-width:\s*1023px\s*\)[\s\S]*?#owner-fleet-globe-container[\s\S]*?380px/, 'index.html debe fijar altura del globo a 380px en tablet');
  assert.match(indexHtml, /@media\s*\(\s*max-width:\s*767px\s*\)[\s\S]*?#owner-fleet-globe-container[\s\S]*?300px/, 'index.html debe fijar altura del globo a 300px en móvil');
  assert.match(indexHtml, /@media\s*\(\s*max-width:\s*1023px\s*\)[\s\S]*?\.owner-fleet-panel[\s\S]*?width:\s*100%/, 'index.html debe asegurar panel de flota a 100% bajo el globo en tablet');
  assert.match(indexHtml, /@media\s*\(\s*max-width:\s*767px\s*\)[\s\S]*?\.owner-radar-pill-bar[\s\S]*?overflow-x:\s*auto/, 'index.html debe asegurar scroll horizontal en pastillas del radar en móvil');

  // 5. Drawer flotante del sidebar en tablet y botón hamburguesa alineado junto a CC en #header-auth-btn-wrapper
  assert.match(indexHtml, /<div id="header-auth-btn-wrapper"[\s\S]*?id="header-auth-btn"[\s\S]*?id="btn-header-sidebar-toggle"[\s\S]*?<\/div>/, '#btn-header-sidebar-toggle debe estar dentro de #header-auth-btn-wrapper junto a #header-auth-btn');
  assert.match(indexHtml, /body\.seacharter-unauth-locked\s+#btn-header-sidebar-toggle\s*\{[\s\S]*?display:\s*none\s*!important/, 'Botón hamburguesa de cabecera debe ocultarse en standby globalmente');
  assert.match(indexHtml, /@media\s*\(\s*max-width:\s*1023px\s*\)[\s\S]*?#app-navigation-sidebar\.is-expanded[\s\S]*?position:\s*fixed\s*!important/, 'Sidebar expandido en tablet debe ser position: fixed !important');
  assert.match(indexHtml, /@media\s*\(\s*max-width:\s*1023px\s*\)[\s\S]*?#app-navigation-sidebar\.is-expanded[\s\S]*?z-index:\s*4600\s*!important/, 'Sidebar expandido en tablet debe tener z-index: 4600 !important');

  // 6. En móvil (< 768px), sidebar colapsado oculto y controles secundarios sin desborde
  assert.match(indexHtml, /@media\s*\(\s*max-width:\s*767px\s*\)[\s\S]*?#app-navigation-sidebar:not\(\.is-expanded\)\s*\{[\s\S]*?display:\s*none\s*!important/, '#app-navigation-sidebar cerrado debe estar oculto en móvil');
  assert.match(indexHtml, /@media\s*\(\s*max-width:\s*767px\s*\)[\s\S]*?#global-view-mode-switch[\s\S]*?display:\s*none\s*!important/, '#global-view-mode-switch debe estar oculto en móvil');

  // 7. Tenant settings responsive en < 640px
  assert.match(tenantSettingsCss, /@media\s*\(\s*max-width:\s*640px\s*\)[\s\S]*?#company-settings/, 'tenant-settings.css debe contener reglas para < 640px');
});

// ---------------------------------------------------------------------------
// TEST 10: MADRE panel abre en tamaño grande por defecto y reglas responsive
// ---------------------------------------------------------------------------
test('10. MADRE panel abre en tamaño grande por defecto y reglas responsive para escritorio, tablet y móvil', () => {
  // 1. MADRE abre en tamaño grande/expandido por defecto
  assert.match(globalMadreDrawerSource, /const \[isExpanded,\s*setIsExpanded\]\s*=\s*useState\(true\);/, 'MADRE debe iniciar con isExpanded = true por defecto');
  assert.match(globalMadreDrawerSource, /setIsExpanded\(true\);/, 'handleOpen y handleToggle deben forzar isExpanded(true) al abrir');
  assert.match(globalMadreDrawerSource, /min\(760px,\s*56vw\)/, 'MADRE en escritorio expandido debe tener ancho amplio min(760px, 56vw)');
  assert.match(globalMadreDrawerSource, /calc\(100vh\s*-\s*96px\)/, 'MADRE en escritorio expandido debe tener altura calc(100vh - 96px)');

  // 2. Reglas responsive para MADRE en tablet (@media (max-width: 1023px))
  assert.match(indexHtml, /@media\s*\(\s*max-width:\s*1023px\s*\)[\s\S]*?#global-madre-drawer[\s\S]*?position:\s*fixed\s*!important/, 'Tablet (< 1024px) debe posicionar #global-madre-drawer fixed');
  assert.match(indexHtml, /@media\s*\(\s*max-width:\s*1023px\s*\)[\s\S]*?#global-madre-drawer[\s\S]*?z-index:\s*6000\s*!important/, 'Tablet (< 1024px) debe fijar z-index: 6000 !important para quedar sobre docks');
  assert.match(indexHtml, /@media\s*\(\s*max-width:\s*1023px\s*\)[\s\S]*?#global-madre-drawer[\s\S]*?top:\s*calc\(var\(--header-height,\s*56px\)\s*\+\s*8px\)\s*!important/, 'Tablet (< 1024px) debe ocupar el espacio útil bajo el header');
  assert.match(indexHtml, /@media\s*\(\s*max-width:\s*1023px\s*\)[\s\S]*?#global-madre-drawer[\s\S]*?border-radius:\s*16px\s*!important/, 'Tablet (< 1024px) debe fijar border-radius: 16px');

  // 3. Reglas responsive para MADRE en pantalla completa 100dvh + font-size: 16px en móvil (@media (max-width: 767px))
  assert.match(indexHtml, /@media\s*\(\s*max-width:\s*767px\s*\)[\s\S]*?#global-madre-drawer[\s\S]*?height:\s*100dvh\s*!important/, 'Móvil (< 768px) debe ocupar 100dvh para pantalla completa real');
  assert.match(indexHtml, /@media\s*\(\s*max-width:\s*767px\s*\)[\s\S]*?#global-madre-drawer[\s\S]*?min-height:\s*0\s*!important/, 'Móvil (< 768px) debe fijar min-height: 0 !important para no trabar el teclado');
  assert.match(indexHtml, /@media\s*\(\s*max-width:\s*767px\s*\)[\s\S]*?#global-madre-drawer[\s\S]*?z-index:\s*6500\s*!important/, 'Móvil (< 768px) debe tener z-index: 6500 !important');
  assert.match(indexHtml, /@media\s*\(\s*max-width:\s*767px\s*\)[\s\S]*?#madre-composer-textarea[\s\S]*?font-size:\s*16px\s*!important/, 'Móvil (< 768px) debe fijar font-size: 16px !important en composer para evitar zoom iOS');
  assert.match(indexHtml, /@media\s*\(\s*max-width:\s*767px\s*\)[\s\S]*?#btn-madre-mic[\s\S]*?min-width:\s*42px\s*!important/, 'Móvil (< 768px) debe dar min-width: 42px al micrófono');
  assert.match(indexHtml, /@media\s*\(\s*max-width:\s*767px\s*\)[\s\S]*?#btn-madre-close[\s\S]*?min-width:\s*36px\s*!important/, 'Móvil (< 768px) debe dar área táctil cómoda de 36px al botón cerrar');
  assert.match(globalMadreDrawerSource, /drawer\.style\.setProperty\('height',\s*`\$\{vv\.height\}px`,\s*'important'\)/, 'MADRE debe sincronizar visualViewport con setProperty important');
  assert.match(globalMadreDrawerSource, /placeholder=\{currentLang === 'en' \? 'Ask MADRE\.\.\.' : .*?'Consulta a MADRE\.\.\.'\)?\}/, 'MADRE debe tener placeholder en inglés Ask MADRE...');

  // 4. #madre-topbar-button no queda oculto en móvil cuando hay sesión activa
  assert.match(indexHtml, /body:not\(\.seacharter-unauth-locked\)\s+header\.app-header\s+#madre-topbar-button\s*\{[\s\S]*?display:\s*inline-flex\s*!important/, '#madre-topbar-button debe ser inline-flex en móvil/tablet con sesión activa');
  assert.match(indexHtml, /body:not\(\.seacharter-unauth-locked\)\s+header\.app-header\s+#madre-topbar-button\s*\{[\s\S]*?width:\s*32px\s*!important[\s\S]*?height:\s*32px\s*!important/, '#madre-topbar-button debe medir 32px x 32px en tablet/móvil');
  assert.match(indexHtml, /body\.seacharter-unauth-locked\s+#madre-topbar-button\s*\{[\s\S]*?display:\s*none\s*!important/, '#madre-topbar-button debe permanecer oculto bajo body.seacharter-unauth-locked');
  assert.match(indexHtml, /#global-madre-drawer\.is-expanded[\s\S]*?height:\s*calc\(100vh\s*-\s*96px\)\s*!important/, 'index.html debe fijar height: calc(100vh - 96px) !important en #global-madre-drawer.is-expanded');

  // Verificar que #madre-topbar-button no está en la lista de exclusión móvil
  const mobileHeaderMatch = indexHtml.match(/@media\s*\(\s*max-width:\s*767px\s*\)\s*\{([\s\S]*?)\n\s*@media\s*\(\s*max-width:\s*420px\s*\)/);
  assert.ok(mobileHeaderMatch, 'Debe existir el bloque @media (max-width: 767px)');
  assert.doesNotMatch(mobileHeaderMatch[1], /#madre-topbar-button\s*,\s*[\s\S]*?display:\s*none\s*!important/, '#madre-topbar-button no debe estar en la lista de elementos ocultos en móvil');
});

// ---------------------------------------------------------------------------
// TEST 11: Cerebro.ia en tamaño grande equivalente a MADRE y reglas responsive
// ---------------------------------------------------------------------------
test('11. Cerebro.ia abre en tamaño grande por defecto y reglas responsive para escritorio, tablet y móvil', () => {
  // 1. Escritorio (>= 1024px) tamaño equivalente a MADRE
  assert.match(seaAssistantCss, /\.sca-panel\s*\{[\s\S]*?width:\s*min\(760px,\s*56vw\)/, 'Cerebro.ia en escritorio debe tener width: min(760px, 56vw)');
  assert.match(seaAssistantCss, /\.sca-panel\s*\{[\s\S]*?height:\s*calc\(100vh\s*-\s*96px\)/, 'Cerebro.ia en escritorio debe tener height: calc(100vh - 96px)');
  assert.doesNotMatch(seaAssistantJs, /class="[^"]*w-\[400px\][^"]*"/, 'sea-assistant-entry.js no debe forzar w-[400px] inline');

  // 2. Multilínea y textarea
  assert.match(seaAssistantJs, /<textarea class="sca-input/, 'sea-assistant-entry.js debe declarar textarea para input multilínea');
  assert.match(seaAssistantJs, /Math\.min\(Math\.max\(input\.scrollHeight,\s*44\),\s*120\)/, 'resizeInput debe auto-crecer entre 44px y 120px');
  assert.match(seaAssistantCss, /\.sca-input\s*\{[\s\S]*?min-height:\s*44px/, 'sca-input debe tener min-height: 44px');

  // 3. Tablet (768px - 1023px)
  assert.match(indexHtml, /@media\s*\(\s*max-width:\s*1023px\s*\)[\s\S]*?#sea-assistant-panel[\s\S]*?position:\s*fixed\s*!important/, 'Tablet debe fijar position: fixed !important en #sea-assistant-panel');
  assert.match(indexHtml, /@media\s*\(\s*max-width:\s*1023px\s*\)[\s\S]*?#sea-assistant-panel[\s\S]*?z-index:\s*6000\s*!important/, 'Tablet debe fijar z-index: 6000 !important en #sea-assistant-panel');
  assert.match(indexHtml, /@media\s*\(\s*max-width:\s*1023px\s*\)[\s\S]*?#sea-assistant-panel[\s\S]*?border-radius:\s*16px\s*!important/, 'Tablet debe fijar border-radius: 16px !important en #sea-assistant-panel');

  // 4. Móvil (< 768px) pantalla completa 100dvh, font-size: 16px y min-height: 0
  assert.match(indexHtml, /@media\s*\(\s*max-width:\s*767px\s*\)[\s\S]*?#sea-assistant-panel[\s\S]*?height:\s*100dvh\s*!important/, 'Móvil debe fijar height: 100dvh !important en #sea-assistant-panel');
  assert.match(indexHtml, /@media\s*\(\s*max-width:\s*767px\s*\)[\s\S]*?#sea-assistant-panel[\s\S]*?min-height:\s*0\s*!important/, 'Móvil debe fijar min-height: 0 !important en #sea-assistant-panel');
  assert.match(indexHtml, /@media\s*\(\s*max-width:\s*767px\s*\)[\s\S]*?\.sca-input[\s\S]*?font-size:\s*16px\s*!important/, 'Móvil debe fijar font-size: 16px !important en .sca-input');
  assert.match(indexHtml, /@media\s*\(\s*max-width:\s*767px\s*\)[\s\S]*?\.sca-close[\s\S]*?min-width:\s*36px\s*!important/, 'Móvil debe dar 36px de min-width al botón cerrar');

  // 5. VisualViewport en sea-assistant-entry.js
  assert.match(seaAssistantJs, /panel\.style\.setProperty\("height",\s*`\$\{vv\.height\}px`,\s*"important"\)/, 'sea-assistant-entry.js debe sincronizar visualViewport');
  assert.match(seaAssistantJs, /panel\.style\.setProperty\("top",\s*`\$\{vv\.offsetTop\}px`,\s*"important"\)/, 'sea-assistant-entry.js debe fijar top con visualViewport');

  // 6. Protección de panel cerrado y reseteo de posición
  assert.match(indexHtml, /#sea-assistant-panel\[hidden\][\s\S]*?display:\s*none\s*!important/, '#sea-assistant-panel[hidden] debe tener display: none !important');
  assert.match(seaAssistantJs, /resetDesktopPosition\(\);[\s\S]*?panel\.classList\.remove\("is-minimized"\);/, 'Abrir y cerrar Cerebro.ia debe resetear posición desktop y clase minimizada');
  assert.doesNotMatch(seaAssistantJs, /const setOpen\s*=\s*[\s\S]*?initializePosition\(\)[\s\S]*?const openFromContext/, 'initializePosition() NO debe ejecutarse dentro de setOpen en la apertura');
  assert.match(seaAssistantJs, /header\.addEventListener\("mousedown"[\s\S]*?!hasCustomPosition[\s\S]*?initializePosition\(\)/, 'initializePosition() debe ejecutarse únicamente al arrastrar con mousedown');
});

// ---------------------------------------------------------------------------
// TEST 12: Ocultación segura (sin eliminación) de 6 controles en Módulos 1, 4 y 7
// ---------------------------------------------------------------------------
test('12. Los 6 controles en Módulos 1, 4 y 7 están ocultos con .seacharter-hidden-legacy-control y aria-hidden="true" sin ser eliminados del DOM', () => {
  // 1. Verificación de regla CSS dedicada con display: none !important
  assert.match(
    indexHtml,
    /\.seacharter-hidden-legacy-control[\s\S]*?\{[\s\S]*?display:\s*none\s*!important[\s\S]*?visibility:\s*hidden\s*!important[\s\S]*?pointer-events:\s*none\s*!important/,
    'Debe existir la regla CSS .seacharter-hidden-legacy-control con display: none !important'
  );
  assert.match(
    indexHtml,
    /\[data-legacy-hidden="true"\][\s\S]*?\{[\s\S]*?display:\s*none\s*!important/,
    'Debe existir selector para [data-legacy-hidden="true"] con display: none !important'
  );

  // 2. Control 1 (Módulo 1): Datalastic activo (#btn-wpi)
  assert.match(indexHtml, /<div\b[^>]*\bid="btn-wpi"[^>]*>/, '#btn-wpi debe existir en el DOM');
  const btnWpiMatch = indexHtml.match(/<div\b[^>]*\bid="btn-wpi"[^>]*>/);
  assert.ok(btnWpiMatch, 'Debe localizar el tag #btn-wpi');
  assert.match(btnWpiMatch[0], /class="[^"]*\bseacharter-hidden-legacy-control\b[^"]*"/, '#btn-wpi debe tener clase seacharter-hidden-legacy-control');
  assert.match(btnWpiMatch[0], /aria-hidden="true"/, '#btn-wpi debe tener aria-hidden="true"');
  assert.match(btnWpiMatch[0], /data-legacy-hidden="true"/, '#btn-wpi debe tener data-legacy-hidden="true"');

  // Control preservado en Módulo 1: Localizar Ruta (#btn-locate-route) NO debe estar oculto
  const btnLocateRouteMatch = indexHtml.match(/<button\b[^>]*\bid="btn-locate-route"[^>]*>/);
  assert.ok(btnLocateRouteMatch, 'Debe existir #btn-locate-route');
  assert.doesNotMatch(btnLocateRouteMatch[0], /seacharter-hidden-legacy-control/, '#btn-locate-route NO debe tener clase seacharter-hidden-legacy-control');

  // 3. Control 2 (Módulo 4): Resumen (#risk-view-summary)
  assert.match(indexHtml, /<button\b[^>]*\bid="risk-view-summary"[^>]*>/, '#risk-view-summary debe existir en el DOM');
  const riskViewSummaryMatch = indexHtml.match(/<button\b[^>]*\bid="risk-view-summary"[^>]*>/);
  assert.ok(riskViewSummaryMatch, 'Debe localizar el tag #risk-view-summary');
  assert.match(riskViewSummaryMatch[0], /class="[^"]*\bseacharter-hidden-legacy-control\b[^"]*"/, '#risk-view-summary debe tener clase seacharter-hidden-legacy-control');
  assert.match(riskViewSummaryMatch[0], /aria-hidden="true"/, '#risk-view-summary debe tener aria-hidden="true"');
  assert.match(riskViewSummaryMatch[0], /data-legacy-hidden="true"/, '#risk-view-summary debe tener data-legacy-hidden="true"');

  // Control preservado en Módulo 4: SOF real (#risk-view-sof) NO debe estar oculto
  const riskViewSofMatch = indexHtml.match(/<button\b[^>]*\bid="risk-view-sof"[^>]*>/);
  assert.ok(riskViewSofMatch, 'Debe existir #risk-view-sof');
  assert.doesNotMatch(riskViewSofMatch[0], /seacharter-hidden-legacy-control/, '#risk-view-sof NO debe tener clase seacharter-hidden-legacy-control');

  // 4. Control 3 (Módulo 4): Badge DATALASTIC API (#risk-datalastic-credit-counter)
  assert.match(indexHtml, /<div\b[^>]*\bid="risk-datalastic-credit-counter"[^>]*>/, '#risk-datalastic-credit-counter debe existir en el DOM');
  const creditCounterMatch = indexHtml.match(/<div\b[^>]*\bid="risk-datalastic-credit-counter"[^>]*>/);
  assert.ok(creditCounterMatch, 'Debe localizar el tag #risk-datalastic-credit-counter');
  assert.match(creditCounterMatch[0], /class="[^"]*\bseacharter-hidden-legacy-control\b[^"]*"/, 'Badge de créditos de Módulo 4 debe tener clase seacharter-hidden-legacy-control');
  assert.match(creditCounterMatch[0], /aria-hidden="true"/, 'Badge de créditos de Módulo 4 debe tener aria-hidden="true"');
  assert.match(creditCounterMatch[0], /data-legacy-hidden="true"/, 'Badge de créditos de Módulo 4 debe tener data-legacy-hidden="true"');
  assert.match(creditCounterMatch[0], /data-datalastic-credit-counter/, 'Badge de créditos de Módulo 4 debe mantener data-datalastic-credit-counter');

  // Control preservado en Módulo 4: Laycan libre (#laycan-dias-libres) NO debe estar oculto
  const laycanMatch = indexHtml.match(/<input\b[^>]*\bid="laycan-dias-libres"[^>]*>/);
  assert.ok(laycanMatch, 'Debe existir #laycan-dias-libres');
  assert.doesNotMatch(laycanMatch[0], /seacharter-hidden-legacy-control/, '#laycan-dias-libres NO debe tener clase seacharter-hidden-legacy-control');

  // 5. Control 4 (Módulo 4): Consultar Radar En Vivo (#btn-live-radar-risk)
  assert.match(indexHtml, /<button\b[^>]*\bid="btn-live-radar-risk"[^>]*>/, '#btn-live-radar-risk debe existir en el DOM');
  const liveRadarMatch = indexHtml.match(/<button\b[^>]*\bid="btn-live-radar-risk"[^>]*>/);
  assert.ok(liveRadarMatch, 'Debe localizar el tag #btn-live-radar-risk');
  assert.match(liveRadarMatch[0], /class="[^"]*\bseacharter-hidden-legacy-control\b[^"]*"/, '#btn-live-radar-risk debe tener clase seacharter-hidden-legacy-control');
  assert.match(liveRadarMatch[0], /aria-hidden="true"/, '#btn-live-radar-risk debe tener aria-hidden="true"');
  assert.match(liveRadarMatch[0], /data-legacy-hidden="true"/, '#btn-live-radar-risk debe tener data-legacy-hidden="true"');

  // Control preservado en Módulo 4: Cargar Histórico (#btn-load-historical-risk) NO debe estar oculto
  const loadHistoricalMatch = indexHtml.match(/<button\b[^>]*\bid="btn-load-historical-risk"[^>]*>/);
  assert.ok(loadHistoricalMatch, 'Debe existir #btn-load-historical-risk');
  assert.doesNotMatch(loadHistoricalMatch[0], /seacharter-hidden-legacy-control/, '#btn-load-historical-risk NO debe tener clase seacharter-hidden-legacy-control');

  // 6. Control 5 (Módulo 4): Finalizar Viaje (#btn-finish-voyage)
  assert.match(indexHtml, /<button\b[^>]*\bid="btn-finish-voyage"[^>]*>/, '#btn-finish-voyage debe existir en el DOM');
  const finishVoyageMatch = indexHtml.match(/<button\b[^>]*\bid="btn-finish-voyage"[^>]*>/);
  assert.ok(finishVoyageMatch, 'Debe localizar el tag #btn-finish-voyage');
  assert.match(finishVoyageMatch[0], /class="[^"]*\bseacharter-hidden-legacy-control\b[^"]*"/, '#btn-finish-voyage debe tener clase seacharter-hidden-legacy-control');
  assert.match(finishVoyageMatch[0], /aria-hidden="true"/, '#btn-finish-voyage debe tener aria-hidden="true"');
  assert.match(finishVoyageMatch[0], /data-legacy-hidden="true"/, '#btn-finish-voyage debe tener data-legacy-hidden="true"');

  // 7. Control 6 (Módulo 7): Análisis Riesgo BAF (#btn-baf-analysis)
  assert.match(indexHtml, /<button\b[^>]*\bid="btn-baf-analysis"[^>]*>/, '#btn-baf-analysis debe existir en el DOM');
  const bafAnalysisMatch = indexHtml.match(/<button\b[^>]*\bid="btn-baf-analysis"[^>]*>/);
  assert.ok(bafAnalysisMatch, 'Debe localizar el tag #btn-baf-analysis');
  assert.match(bafAnalysisMatch[0], /class="[^"]*\bseacharter-hidden-legacy-control\b[^"]*"/, '#btn-baf-analysis debe tener clase seacharter-hidden-legacy-control');
  assert.match(bafAnalysisMatch[0], /aria-hidden="true"/, '#btn-baf-analysis debe tener aria-hidden="true"');
  assert.match(bafAnalysisMatch[0], /data-legacy-hidden="true"/, '#btn-baf-analysis debe tener data-legacy-hidden="true"');

  // 8. Integridad de funciones JS asociadas en index.html
  assert.match(indexHtml, /function consultLiveRadarForVoyageTime\s*\(/, 'Función consultLiveRadarForVoyageTime debe seguir intacta');
  assert.match(indexHtml, /function finalizeVoyageLearning\s*\(/, 'Función finalizeVoyageLearning debe seguir intacta');
  assert.match(indexHtml, /function analyzeBAFScenarios\s*\(/, 'Función analyzeBAFScenarios debe seguir intacta');
  assert.match(indexHtml, /function setHistoricalRiskView\s*\(/, 'Función setHistoricalRiskView debe seguir intacta');
});

// ---------------------------------------------------------------------------
// TEST 13: Reset total de mapa, ruta, expediente y almacenamiento en logout y login
// ---------------------------------------------------------------------------
test('13. performDirectLogout invoca resetActiveVoyageAndMapState y aísla expediente, ruta y mapa entre sesiones', () => {
  // 1. Existencia y exposición de window.resetActiveVoyageAndMapState en index.html
  assert.match(indexHtml, /window\.resetActiveVoyageAndMapState\s*=\s*function/, 'Debe exponer window.resetActiveVoyageAndMapState');

  // 2. performDirectLogout invoca resetActiveVoyageAndMapState({ clearUrl: true })
  assert.match(indexHtml, /performDirectLogout[\s\S]*?resetActiveVoyageAndMapState\s*\(\s*\{\s*clearUrl:\s*true\s*\}\s*\)/, 'performDirectLogout debe invocar resetActiveVoyageAndMapState({ clearUrl: true })');

  // 3. handleHeaderSwitchAccountClick y performDirectLogin invocan resetActiveVoyageAndMapState
  assert.match(indexHtml, /handleHeaderSwitchAccountClick[\s\S]*?resetActiveVoyageAndMapState/, 'handleHeaderSwitchAccountClick debe invocar resetActiveVoyageAndMapState');
  assert.match(indexHtml, /performDirectLogin[\s\S]*?resetActiveVoyageAndMapState/, 'performDirectLogin debe invocar resetActiveVoyageAndMapState');

  // 4. Limpieza de URL ?ref=... mediante replaceState
  assert.match(indexHtml, /resetActiveVoyageAndMapState[\s\S]*?history\.replaceState/, 'resetActiveVoyageAndMapState debe limpiar URL con history.replaceState');

  // 5. Limpieza de capas de mapa y globo
  assert.match(indexHtml, /resetActiveVoyageAndMapState[\s\S]*?GlobalFleetGlobe[\s\S]*?clearRoute/, 'resetActiveVoyageAndMapState debe invocar clearRoute de GlobalFleetGlobe');
  assert.match(indexHtml, /resetActiveVoyageAndMapState[\s\S]*?clearGeographicData/, 'resetActiveVoyageAndMapState debe invocar clearGeographicData');

  // 6. Limpieza de expediente activo en ContractRefManager y campos DOM
  assert.match(indexHtml, /resetActiveVoyageAndMapState[\s\S]*?ContractRefManager[\s\S]*?clearActiveSession/, 'resetActiveVoyageAndMapState debe limpiar ContractRefManager');
  assert.match(indexHtml, /resetActiveVoyageAndMapState[\s\S]*?quick-ref/, 'resetActiveVoyageAndMapState debe limpiar quick-ref');

  // 7. Disparo de evento seacharter:session-reset
  assert.match(indexHtml, /resetActiveVoyageAndMapState[\s\S]*?seacharter:session-reset/, 'resetActiveVoyageAndMapState debe disparar seacharter:session-reset');
});

// ---------------------------------------------------------------------------
// TEST 14: GET /api/app-state sin tenant devuelve referencia vacía y resetActiveVoyageAndMapState purga ?ref=, core_pro_active_session y last_known_expediente
// ---------------------------------------------------------------------------
test('14. GET /api/app-state sin tenant devuelve referencia vacía y resetActiveVoyageAndMapState purga ?ref=, core_pro_active_session y last_known_expediente', async () => {
  const appStateSource = readFileSync(new URL('../netlify/functions/app-state.ts', import.meta.url), 'utf8');

  // 1. app-state.ts devuelve referencia vacía cuando la petición es para la sesión activa sin user_id ni organization_id
  assert.match(appStateSource, /isActiveSessionKey\s*&&\s*!requestedUserId\s*&&\s*!requestedOrgId/);
  assert.match(appStateSource, /value:\s*"",\s*session_ref:\s*"",\s*currentSessionRef:\s*"",\s*reference:\s*""/);

  // 2. resetActiveVoyageAndMapState purga ?ref= al inicio y al final
  assert.match(indexHtml, /purgeUrlRefParams\(\);[\s\S]*?purgeUrlRefParams\(\);/);

  // 3. voyageStorageKeys incluye core_pro_active_session y last_known_expediente
  assert.match(indexHtml, /'core_pro_active_session'/);
  assert.match(indexHtml, /'last_known_expediente'/);
  assert.match(indexHtml, /'seacharter_current_ref'/);
  assert.match(indexHtml, /'contract_reference'/);

  // 4. contract-reference.js purga URL_KEYS en clearActiveSession
  const contractRefSource = readFileSync(new URL('../contract-reference.js', import.meta.url), 'utf8');
  assert.match(contractRefSource, /function purgeUrlReference\(\)/);
  assert.match(contractRefSource, /purgeUrlReference\(\);/);
  assert.match(contractRefSource, /'core_pro_active_session'/);
  assert.match(contractRefSource, /'last_known_expediente'/);

  // 5. contract-reference.js y index.html no restauran expediente bajo seacharter-unauth-locked
  assert.match(contractRefSource, /classList\?\.contains\(['"]seacharter-unauth-locked['"]\)/);
  assert.match(indexHtml, /classList\?\.contains\(['"]seacharter-unauth-locked['"]\)/);
});

// ---------------------------------------------------------------------------
// TEST 15: runEngine() declara options y module8AutoPopulated fuera de try { ... }
// y OwnerPortalWorkspace sondea inquiries a 45s con guardia de autenticación
// ---------------------------------------------------------------------------
test('15. runEngine() declara options y module8AutoPopulated antes de try para evitar ReferenceError en finally, y polling de inquiries a 45s con standby guard', () => {
  // 1. Verificar que en index.html, dentro de runEngine(), options y module8AutoPopulated se declaran antes de try {
  const runEngineMatch = indexHtml.match(/function\s+runEngine\s*\(\)\s*\{([\s\S]*?)try\s*\{/);
  assert.ok(runEngineMatch, 'runEngine() debe tener un bloque try');
  const preTryCode = runEngineMatch[1];

  assert.match(preTryCode, /const\s+options\s*=\s*arguments\[0\]\s*\|\|\s*\{\};/, 'options debe declararse antes de try');
  assert.match(preTryCode, /let\s+module8AutoPopulated\s*=\s*false;/, 'module8AutoPopulated debe declararse antes de try');

  // 2. Verificar que OwnerPortalWorkspace tiene el intervalo de sondeo con guardias
  const ownerWorkspace = readFileSync(new URL('../src/components/OwnerPortalWorkspace.jsx', import.meta.url), 'utf8');
  assert.match(ownerWorkspace, /(?:25000|45000)\s*\);/, 'El sondeo silencioso de consultas debe tener intervalo activo con guardias');
  assert.match(ownerWorkspace, /seacharter-unauth-locked/, 'Debe verificar la clase seacharter-unauth-locked para evitar sondeo desautenticado');
});

// ---------------------------------------------------------------------------
// TEST 16: Selector de idioma pre-login (ES | EN) y función applyPreloginScreenLanguage
// ---------------------------------------------------------------------------
test('16. Selector de idioma pre-login (ES | EN) en header y función applyPreloginScreenLanguage para traducción inmediata sin recarga', () => {
  // a) Existencia y posición de #prelogin-lang-switcher junto a #header-auth-btn conservando Acceder en el HTML estático
  assert.match(
    indexHtml,
    /<div id="header-auth-btn-wrapper"[\s\S]*?<div\b[^>]*id="prelogin-lang-switcher"[\s\S]*?data-lang="es"[\s\S]*?>\s*ES\s*<\/button>[\s\S]*?data-lang="en"[\s\S]*?>\s*EN\s*<\/button>[\s\S]*?<button\b[^>]*id="header-auth-btn"/,
    '#prelogin-lang-switcher debe estar dentro de #header-auth-btn-wrapper inmediatamente a la izquierda de #header-auth-btn'
  );

  // El botón estático por defecto debe conservar 'Acceder'
  assert.match(indexHtml, />\s*Acceder\s*<\/button>/, 'El botón por defecto en el HTML estático debe conservar "Acceder"');

  // Reglas CSS para ocultar con sesión activa y mostrar en standby
  assert.match(indexHtml, /body:not\(\.seacharter-unauth-locked\)\s+#prelogin-lang-switcher\s*\{[\s\S]*?display:\s*none\s*!important/, 'Debe ocultar #prelogin-lang-switcher cuando no esté bloqueado');
  assert.match(indexHtml, /body\.seacharter-unauth-locked\s+#prelogin-lang-switcher\s*\{[\s\S]*?display:\s*inline-flex\s*!important/, 'Debe mostrar #prelogin-lang-switcher en standby');

  // b) Existencia de applyPreloginScreenLanguage y setPreloginLanguage
  assert.match(indexHtml, /function applyPreloginScreenLanguage\s*\(/, 'Debe declarar la función applyPreloginScreenLanguage');
  assert.match(indexHtml, /window\.applyPreloginScreenLanguage\s*=\s*applyPreloginScreenLanguage/, 'Debe exponer window.applyPreloginScreenLanguage');
  assert.match(indexHtml, /function setPreloginLanguage\s*\(/, 'Debe declarar la función setPreloginLanguage');
  assert.match(indexHtml, /window\.setPreloginLanguage\s*=\s*setPreloginLanguage/, 'Debe exponer window.setPreloginLanguage');

  // c) Evaluar applyPreloginScreenLanguage en un entorno simulado (sandbox DOM)
  const fnMatch = indexHtml.match(/function applyPreloginScreenLanguage\([\s\S]*?window\.applyPreloginScreenLanguage\s*=\s*applyPreloginScreenLanguage;/);
  assert.ok(fnMatch, 'Debe extraer la definición de applyPreloginScreenLanguage');

  const setLangMatch = indexHtml.match(/function setPreloginLanguage\([\s\S]*?window\.setPreloginLanguage\s*=\s*setPreloginLanguage;/);
  assert.ok(setLangMatch, 'Debe extraer la definición de setPreloginLanguage');

  const getLangMatch = indexHtml.match(/function getPreloginLanguage\([\s\S]*?window\.getPreloginLanguage\s*=\s*getPreloginLanguage;/);
  assert.ok(getLangMatch, 'Debe extraer la definición de getPreloginLanguage');

  const updateSwitcherMatch = indexHtml.match(/function updatePreloginLangSwitcherUI\([\s\S]*?window\.updatePreloginLangSwitcherUI\s*=\s*updatePreloginLangSwitcherUI;/);
  assert.ok(updateSwitcherMatch, 'Debe extraer la definición de updatePreloginLangSwitcherUI');

  // Mock DOM
  function createMockElement(id, tag = 'div', attrs = {}) {
    const el = {
      id,
      tagName: tag.toUpperCase(),
      textContent: attrs.textContent || '',
      attributes: { ...attrs },
      style: {},
      classList: {
        contains: (cls) => Boolean(el._classes?.includes(cls)),
        add: (cls) => { el._classes = el._classes || []; if (!el._classes.includes(cls)) el._classes.push(cls); },
        remove: (cls) => { el._classes = (el._classes || []).filter(c => c !== cls); }
      },
      _classes: attrs.class ? attrs.class.split(' ') : [],
      setAttribute: (k, v) => { el.attributes[k] = String(v); },
      getAttribute: (k) => el.attributes[k] || null,
      querySelector: () => null,
      querySelectorAll: () => []
    };
    return el;
  }

  const elementsMap = new Map();
  const authBtn = createMockElement('header-auth-btn', 'button', { textContent: 'Acceder' });
  const unauthPill = createMockElement('unauth-gate-restricted-pill', 'span', { textContent: 'ACCESO RESTRINGIDO · SESIÓN REQUERIDA' });
  const unauthTrigger = createMockElement('unauth-gate-login-trigger', 'button', { textContent: 'Pulsa Acceder para iniciar sesión →' });
  const modal = createMockElement('seacharter-register-modal', 'div');
  const modalTitle = createMockElement('seacharter-register-modal-title', 'h3', { textContent: 'Acceso Profesional a la Plataforma' });
  const headerBadge = createMockElement('register-header-badge', 'span', { textContent: 'Alta Rápida · SeaCharter Core PRO' });
  modalTitle.previousElementSibling = headerBadge;
  const tabRegister = createMockElement('tab-btn-register', 'button', { textContent: 'Crear Cuenta / Registro' });
  const tabLogin = createMockElement('tab-btn-login', 'button', { textContent: 'Iniciar Sesión' });
  const regEmailLabel = createMockElement('reg-email-lbl', 'label', { textContent: 'CORREO ELECTRÓNICO CORPORATIVO *' });
  const regEmailInput = createMockElement('register-input-email', 'input', { placeholder: 'ejemplo@empresa.com' });
  const regPwLabel = createMockElement('reg-pw-lbl', 'label', { textContent: 'CONTRASEÑA DE ACCESO *' });
  const regPwInput = createMockElement('register-input-password', 'input', { placeholder: 'Mínimo 6 caracteres' });
  const regNameLabel = createMockElement('reg-name-lbl', 'label', { textContent: 'NOMBRE COMPLETO / EMPRESA' });
  const regNameInput = createMockElement('register-input-fullname', 'input', { placeholder: 'Tu nombre o razón social' });
  const regRoleLabel = createMockElement('reg-role-lbl', 'label', { textContent: 'PERFIL OPERATIVO ASIGNADO *' });
  const roleSelect = createMockElement('register-select-role', 'select');
  roleSelect.options = [
    { value: 'AGENT', textContent: 'Consignatario / Agencia Portuaria (Portal Consignatario)' },
    { value: 'OWNER', textContent: 'Armador / Propietario de Buques (Portal Armador)' },
    { value: 'CHARTERER', textContent: 'Cargador / Fletador (Portal Cargador)' },
    { value: 'BROKER', textContent: 'Bróker Marítimo (Mesa Bóveda Bróker)' },
  ];
  const regSubmitLabel = createMockElement('register-submit-label', 'span', { textContent: 'Crear Cuenta y Activar Acceso' });
  const switchToLoginLink = createMockElement('switch-to-login-link', 'button', { textContent: '¿Ya tienes cuenta en SeaCharter? Iniciar Sesión →' });
  const regForm = createMockElement('seacharter-register-form', 'form');
  const legalNote = createMockElement('legal-note', 'p', { textContent: 'Al registrarte aceptas las condiciones operativas y el cifrado Zero-Leak de SeaCharter Core PRO.' });
  regForm.querySelector = (sel) => (sel === 'p' ? legalNote : null);

  const loginEmailLabel = createMockElement('login-email-lbl', 'label', { textContent: 'CORREO ELECTRÓNICO *' });
  const loginEmailInput = createMockElement('login-input-email', 'input', { placeholder: 'ejemplo@empresa.com' });
  const loginPwLabel = createMockElement('login-pw-lbl', 'label', { textContent: 'CONTRASEÑA *' });
  const loginPwInput = createMockElement('login-input-password', 'input', { placeholder: 'Tu contraseña de acceso' });
  const loginSubmitLabel = createMockElement('login-submit-label', 'span', { textContent: 'Entrar' });
  const switchToRegLink = createMockElement('switch-to-register-link', 'button', { textContent: '¿No tienes cuenta aún? Crear Cuenta Profesional →' });

  const btnEs = createMockElement('prelogin-lang-btn-es', 'button', { 'data-lang': 'es', 'aria-pressed': 'true' });
  const btnEn = createMockElement('prelogin-lang-btn-en', 'button', { 'data-lang': 'en', 'aria-pressed': 'false' });
  const switcher = createMockElement('prelogin-lang-switcher', 'div');

  const elements = [
    authBtn, unauthPill, unauthTrigger, modal, modalTitle, headerBadge, tabRegister, tabLogin,
    regEmailLabel, regEmailInput, regPwLabel, regPwInput, regNameLabel, regNameInput, regRoleLabel,
    roleSelect, regSubmitLabel, switchToLoginLink, regForm, loginEmailLabel, loginEmailInput,
    loginPwLabel, loginPwInput, loginSubmitLabel, switchToRegLink, btnEs, btnEn, switcher
  ];
  elements.forEach(el => elementsMap.set(el.id, el));

  modal.querySelector = (sel) => {
    if (sel.includes('label[for="register-input-email"]')) return regEmailLabel;
    if (sel.includes('label[for="register-input-password"]')) return regPwLabel;
    if (sel.includes('label[for="register-input-fullname"]')) return regNameLabel;
    if (sel.includes('label[for="register-select-role"]')) return regRoleLabel;
    if (sel.includes('label[for="login-input-email"]')) return loginEmailLabel;
    if (sel.includes('label[for="login-input-password"]')) return loginPwLabel;
    if (sel.includes('span.uppercase') || sel.includes('bg-indigo-500')) return headerBadge;
    return null;
  };

  const sandbox = {
    document: {
      documentElement: { lang: 'es' },
      getElementById: (id) => elementsMap.get(id) || null,
      querySelector: (sel) => {
        if (sel.includes('#unauth-gate-brand-right .unauth-gate-pill')) return unauthPill;
        if (sel === '#unauth-gate-login-trigger') return unauthTrigger;
        if (sel.includes('[data-lang="es"]')) return btnEs;
        if (sel.includes('[data-lang="en"]')) return btnEn;
        if (sel === '#prelogin-lang-switcher') return switcher;
        if (sel === '#header-auth-btn') return authBtn;
        return null;
      },
      querySelectorAll: () => []
    },
    localStorage: {
      store: new Map(),
      getItem: function(k) { return this.store.get(k) || null; },
      setItem: function(k, v) { this.store.set(k, String(v)); },
      removeItem: function(k) { this.store.delete(k); }
    },
    window: {
      hasActiveRealSession: () => false,
      location: { search: '' }
    }
  };
  sandbox.window.document = sandbox.document;
  sandbox.window.localStorage = sandbox.localStorage;

  vm.createContext(sandbox);
  vm.runInContext(`
    ${getLangMatch[0]}
    ${updateSwitcherMatch[0]}
    ${fnMatch[0]}
    ${setLangMatch[0]}
    this.applyPreloginScreenLanguage = applyPreloginScreenLanguage;
    this.setPreloginLanguage = setPreloginLanguage;
  `, sandbox);

  // 1. Aplicar inglés ('en')
  sandbox.applyPreloginScreenLanguage('en');

  assert.equal(authBtn.textContent, 'Login', 'Botón de header en inglés debe decir "Login"');
  assert.equal(unauthPill.textContent, 'RESTRICTED ACCESS · SESSION REQUIRED', 'Píldora en inglés');
  assert.equal(unauthTrigger.textContent, 'Click Login to sign in →', 'Trigger en inglés');
  assert.equal(headerBadge.textContent, 'QUICK ACCESS · SEACHARTER CORE PRO', 'Cabecera modal en inglés');
  assert.equal(modalTitle.textContent, 'Professional Platform Access', 'Título modal en inglés');
  assert.equal(tabRegister.textContent, 'Create Account / Register', 'Pestaña registro en inglés');
  assert.equal(tabLogin.textContent, 'Sign In', 'Pestaña login en inglés');
  assert.equal(regEmailLabel.textContent, 'CORPORATE EMAIL *', 'Label email corporativo en inglés');
  assert.equal(regEmailInput.attributes.placeholder, 'example@company.com', 'Placeholder email registro en inglés');
  assert.equal(regPwLabel.textContent, 'ACCESS PASSWORD *', 'Label password registro en inglés');
  assert.equal(regPwInput.attributes.placeholder, 'Minimum 6 characters', 'Placeholder password registro en inglés');
  assert.equal(regNameLabel.textContent, 'FULL NAME / COMPANY', 'Label nombre registro en inglés');
  assert.equal(regRoleLabel.textContent, 'ASSIGNED OPERATIONAL ROLE *', 'Label rol registro en inglés');
  assert.equal(regSubmitLabel.textContent, 'Create Account & Activate Access', 'Botón submit registro en inglés');
  assert.equal(switchToLoginLink.textContent, 'Already have a SeaCharter account? Sign In →', 'Link a login en inglés');
  assert.match(legalNote.textContent, /Zero-Leak encryption/, 'Nota legal en inglés');
  assert.equal(loginEmailLabel.textContent, 'EMAIL *', 'Label email login en inglés');
  assert.equal(loginEmailInput.attributes.placeholder, 'example@company.com', 'Placeholder email login en inglés');
  assert.equal(loginPwLabel.textContent, 'PASSWORD *', 'Label password login en inglés');
  assert.equal(loginPwInput.attributes.placeholder, 'Your access password', 'Placeholder password login en inglés');
  assert.equal(loginSubmitLabel.textContent, 'Sign In', 'Botón submit login en inglés');
  assert.equal(switchToRegLink.textContent, "Don't have an account yet? Create Professional Account →", 'Link a registro en inglés');
  assert.equal(btnEn.attributes['aria-pressed'], 'true', 'Botón EN activo');
  assert.equal(btnEs.attributes['aria-pressed'], 'false', 'Botón ES inactivo');

  // 2. Volver a aplicar español ('es')
  sandbox.applyPreloginScreenLanguage('es');

  assert.equal(authBtn.textContent, 'Acceder', 'Botón de header en español debe decir "Acceder"');
  assert.equal(unauthPill.textContent, 'ACCESO RESTRINGIDO · SESIÓN REQUERIDA', 'Píldora en español');
  assert.equal(unauthTrigger.textContent, 'Pulsa Acceder para iniciar sesión →', 'Trigger en español');
  assert.equal(headerBadge.textContent, 'ALTA RÁPIDA · SEACHARTER CORE PRO', 'Cabecera modal en español');
  assert.equal(modalTitle.textContent, 'Acceso Profesional a la Plataforma', 'Título modal en español');
  assert.equal(tabRegister.textContent, 'Crear Cuenta / Registro', 'Pestaña registro en español');
  assert.equal(tabLogin.textContent, 'Iniciar Sesión', 'Pestaña login en español');
  assert.equal(regEmailLabel.textContent, 'CORREO ELECTRÓNICO CORPORATIVO *', 'Label email corporativo en español');
  assert.equal(regEmailInput.attributes.placeholder, 'ejemplo@empresa.com', 'Placeholder email registro en español');
  assert.equal(regPwLabel.textContent, 'CONTRASEÑA DE ACCESO *', 'Label password registro en español');
  assert.equal(regPwInput.attributes.placeholder, 'Mínimo 6 caracteres', 'Placeholder password registro en español');
  assert.equal(regNameLabel.textContent, 'NOMBRE COMPLETO / EMPRESA', 'Label nombre registro en español');
  assert.equal(regRoleLabel.textContent, 'PERFIL OPERATIVO ASIGNADO *', 'Label rol registro en español');
  assert.equal(regSubmitLabel.textContent, 'Crear Cuenta y Activar Acceso', 'Botón submit registro en español');
  assert.equal(switchToLoginLink.textContent, '¿Ya tienes cuenta en SeaCharter? Iniciar Sesión →', 'Link a login en español');
  assert.match(legalNote.textContent, /cifrado Zero-Leak/, 'Nota legal en español');
  assert.equal(loginEmailLabel.textContent, 'CORREO ELECTRÓNICO *', 'Label email login en español');
  assert.equal(loginEmailInput.attributes.placeholder, 'ejemplo@empresa.com', 'Placeholder email login en español');
  assert.equal(loginPwLabel.textContent, 'CONTRASEÑA *', 'Label password login en español');
  assert.equal(loginPwInput.attributes.placeholder, 'Tu contraseña de acceso', 'Placeholder password login en español');
  assert.equal(loginSubmitLabel.textContent, 'Entrar', 'Botón submit login en español');
  assert.equal(switchToRegLink.textContent, '¿No tienes cuenta aún? Crear Cuenta Profesional →', 'Link a registro en español');
  assert.equal(btnEn.attributes['aria-pressed'], 'false', 'Botón EN inactivo');
  assert.equal(btnEs.attributes['aria-pressed'], 'true', 'Botón ES activo');
});
