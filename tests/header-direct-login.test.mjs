import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import test from 'node:test';
import vm from 'node:vm';

const [indexHtml, ownerAuthTs, registerCaptureJs, tenantSettingsJs, tenantSettingsCss] = await Promise.all([
  readFile(new URL('../index.html', import.meta.url), 'utf8'),
  readFile(new URL('../netlify/functions/owner-auth.ts', import.meta.url), 'utf8'),
  readFile(new URL('../src/utils/registerCaptureHook.mjs', import.meta.url), 'utf8'),
  readFile(new URL('../src/tenant-settings.js', import.meta.url), 'utf8'),
  readFile(new URL('../src/tenant-settings.css', import.meta.url), 'utf8'),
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
});
