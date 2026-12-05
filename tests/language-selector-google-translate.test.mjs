import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import test from 'node:test';
import {
  clearGoogleTranslateCookies,
  setGoogTransCookie,
  setNotranslateProtection,
  NATIVE_LANGS,
  isNativeLang
} from '../src/utils/googleTranslateHelper.mjs';

const indexHtml = readFileSync(new URL('../index.html', import.meta.url), 'utf8');
const appJsx = readFileSync(new URL('../src/App.jsx', import.meta.url), 'utf8');
const i18nContextJsx = readFileSync(new URL('../src/context/I18nContext.jsx', import.meta.url), 'utf8');

// ---------------------------------------------------------------------------
// 1. clearGoogleTranslateCookies utilitaria (expiración con y sin dominio)
// ---------------------------------------------------------------------------
test('1. clearGoogleTranslateCookies exists and expires googtrans with and without domain', () => {
  assert.equal(typeof clearGoogleTranslateCookies, 'function');

  // Test 1a: Expiración sin dominio en host local
  const recordedCookiesLocal = [];
  const mockDocLocal = {
    set cookie(val) {
      recordedCookiesLocal.push(val);
    },
    get cookie() {
      return recordedCookiesLocal.join('; ');
    }
  };
  const mockWinLocal = {
    location: { hostname: 'localhost' }
  };

  clearGoogleTranslateCookies(mockDocLocal, mockWinLocal);
  assert.ok(recordedCookiesLocal.length >= 2, 'Should set at least 2 expiry cookie calls without domain');
  assert.ok(
    recordedCookiesLocal.some(c => c.startsWith('googtrans=;') && c.includes('Max-Age=0') && c.includes('path=/;')),
    'Must expire googtrans with path=/; Max-Age=0;'
  );
  assert.ok(
    !recordedCookiesLocal.some(c => c.includes('domain=')),
    'Should not attach remote domain on localhost'
  );

  // Test 1b: Expiración con dominio en netlify.app
  const recordedCookiesNetlify = [];
  const mockDocNetlify = {
    set cookie(val) {
      recordedCookiesNetlify.push(val);
    }
  };
  const mockWinNetlify = {
    location: { hostname: 'preview--neon-seacharter.netlify.app' }
  };

  clearGoogleTranslateCookies(mockDocNetlify, mockWinNetlify);
  assert.ok(
    recordedCookiesNetlify.some(c => c.includes('domain=preview--neon-seacharter.netlify.app')),
    'Must expire with exact hostname domain'
  );
  assert.ok(
    recordedCookiesNetlify.some(c => c.includes('domain=.netlify.app')),
    'Must expire with parent .netlify.app domain'
  );

  // Test 1c: Expiración con dominio en chartercorepro.com
  const recordedCookiesCharter = [];
  const mockDocCharter = {
    set cookie(val) {
      recordedCookiesCharter.push(val);
    }
  };
  const mockWinCharter = {
    location: { hostname: 'app.chartercorepro.com' }
  };

  clearGoogleTranslateCookies(mockDocCharter, mockWinCharter);
  assert.ok(
    recordedCookiesCharter.some(c => c.includes('domain=.chartercorepro.com')),
    'Must expire with parent .chartercorepro.com domain'
  );
});

// ---------------------------------------------------------------------------
// 2. Comportamiento al seleccionar ES, EN (100% nativos) y secundarios (widget Google Translate)
// ---------------------------------------------------------------------------
test('2. Language switching cycle: ES and EN are 100% native (no Google Translate), wasGoogleTranslateActive evaluated before DOM cleanup, and secondary langs use widget', () => {
  // 1. NATIVE_LANGS contiene únicamente ['es', 'en']
  assert.deepEqual(NATIVE_LANGS, ['es', 'en']);
  assert.match(
    indexHtml,
    /const NATIVE_LANGS = \['es',\s*'en'\];/,
    'index.html must define NATIVE_LANGS containing strictly es and en'
  );
  assert.equal(isNativeLang('es'), true, 'es must be identified as native');
  assert.equal(isNativeLang('en'), true, 'en must be identified as native');
  assert.equal(isNativeLang('fr'), false, 'fr must NOT be in native langs list');
  assert.equal(isNativeLang('de'), false, 'de must NOT be in native langs list');

  // Verificación en código fuente index.html de las rutinas críticas
  assert.match(
    indexHtml,
    /function clearGoogleTranslateCookies\(\)/,
    'index.html must define clearGoogleTranslateCookies'
  );
  assert.match(
    indexHtml,
    /window\.clearGoogleTranslateCookies\s*=\s*clearGoogleTranslateCookies;/,
    'window.clearGoogleTranslateCookies must be exposed globally'
  );
  assert.match(
    indexHtml,
    /window\.syncGoogleTranslateWidget\s*=\s*syncGoogleTranslateWidget;/,
    'window.syncGoogleTranslateWidget must be exposed globally'
  );

  // 2. Seleccionar 'es' bloquea estrictamente Google Translate y limpia cookies con recarga limpia si estuvo activo
  assert.match(
    indexHtml,
    /if\s*\(\s*effectiveLang === 'es'\s*\)\s*\{[\s\S]*?clearGoogTransCookie\(\);[\s\S]*?clearGoogleTranslateCookies\(\);[\s\S]*?setNotranslateProtection\(true\);[\s\S]*?translatePage\('es'\);/,
    "Selecting 'es' must clear googtrans cookies, activate notranslate and run native translation"
  );
  assert.match(
    indexHtml,
    /function syncGoogleTranslateWidget\(targetLang\)\s*\{[\s\S]*?if\s*\(!targetLang\s*\|\|\s*targetLang === 'es'\)\s*return;/,
    "syncGoogleTranslateWidget must strictly abort if targetLang is 'es'"
  );
  assert.match(
    indexHtml,
    /function activateGoogleTranslateForSecondary\(targetLang\)\s*\{[\s\S]*?if\s*\(!targetLang\s*\|\|\s*targetLang === 'es'/,
    "activateGoogleTranslateForSecondary must strictly abort if targetLang is 'es'"
  );

  // 3. Seleccionar 'en' opera en modo híbrido: diccionario nativo + dynamic sidebar notranslate + syncGoogleTranslateWidget('en')
  assert.match(
    indexHtml,
    /else if\s*\(\s*effectiveLang === 'en'\s*\)\s*\{[\s\S]*?translatePage\('en'\);[\s\S]*?applyDynamicSidebarNotranslate\(true\);[\s\S]*?clearGoogleTranslateCookies\(\);[\s\S]*?setNotranslateProtection\(false\);[\s\S]*?syncGoogleTranslateWidget\('en'\);/,
    "Selecting 'en' must run native translate first, protect sidebar dynamically and sync widget for legacy views"
  );

  // 4. La detección wasGoogleTranslateActive se evalúa ANTES de eliminar translated-ltr/translated-rtl
  assert.match(
    indexHtml,
    /const wasGoogleTranslateActive = Boolean\([\s\S]*?\);[\s\S]*?if\s*\(wasGoogleTranslateActive\)\s*\{[\s\S]*?htmlEl\.classList\.remove\('translated-ltr',\s*'translated-rtl'\);[\s\S]*?sessionStorage\.setItem\('seacharter_active_tab',\s*tabId\);[\s\S]*?window\.location\.reload\(\);/,
    'wasGoogleTranslateActive must be evaluated BEFORE mutating classes/DOM and trigger clean reload'
  );

  // 5. initLanguage() y I18nContext leen URLSearchParams para soportar ?lang=en
  assert.match(
    indexHtml,
    /function initLanguage\(\)\s*\{[\s\S]*?new URLSearchParams\(window\.location\.search\)[\s\S]*?\.get\('lang'\)/,
    'initLanguage must read ?lang= param from URLSearchParams'
  );
  assert.match(
    i18nContextJsx,
    /new URLSearchParams\(window\.location\.search\)\.get\('lang'\)/,
    'I18nContext.jsx must read ?lang= param from URLSearchParams'
  );
  assert.match(
    appJsx,
    /new URLSearchParams\(window\.location\.search\)\.get\('lang'\)/,
    'App.jsx must read ?lang= param from URLSearchParams'
  );

  // Idiomas secundarios (fr, de, it, pt, tr, zh, ar) continúan usando el widget de Google Translate
  assert.match(
    indexHtml,
    /\} else \{[\s\S]*?clearGoogleTranslateCookies\(\);[\s\S]*?setNotranslateProtection\(false\);[\s\S]*?translatePage\(effectiveLang\);[\s\S]*?activateGoogleTranslateForSecondary\(effectiveLang\);/,
    'Secondary languages must disable notranslate protection and activate Google Translate widget'
  );

  // Verificación del control de dirección RTL / LTR:
  // dir="rtl" únicamente para ar, y dir="ltr" para cualquier otro
  assert.match(
    indexHtml,
    /const isRtl = effectiveLang === 'ar';/,
    'isRtl must be true only for ar'
  );
  assert.match(
    indexHtml,
    /document\.documentElement\.dir\s*=\s*isRtl \? 'rtl' : 'ltr';/,
    'Must set documentElement.dir to rtl only for ar and ltr for all other languages'
  );

  // Debounce e idempotencia para evitar tormenta de peticiones translateHtml / 502
  assert.match(
    indexHtml,
    /if \(combo\.value !== normalizedTarget && lastAppliedGoogleTranslateLang !== normalizedTarget\)/,
    'Must guard against redundant change event dispatches on .goog-te-combo'
  );
});

// ---------------------------------------------------------------------------
// 3. Menú selector de idiomas y elementos técnicos del header incluyen notranslate
// ---------------------------------------------------------------------------
test('3. Language selector menu and technical header elements contain notranslate and translate="no"', () => {
  // Sidebar language selector container
  assert.match(
    indexHtml,
    /id="sidebar-language-container"[\s\S]*?class="[^"]*\bnotranslate\b[^"]*"[\s\S]*?translate="no"/,
    '#sidebar-language-container must have class notranslate and translate="no"'
  );

  // Language selector button
  assert.match(
    indexHtml,
    /id="btn-sidebar-language"[\s\S]*?class="[^"]*\bnotranslate\b[^"]*"[\s\S]*?translate="no"/,
    '#btn-sidebar-language must have class notranslate and translate="no"'
  );

  // Language dropdown menu
  assert.match(
    indexHtml,
    /id="sidebar-language-dropdown"[\s\S]*?class="[^"]*\bnotranslate\b[^"]*"[\s\S]*?translate="no"/,
    '#sidebar-language-dropdown must have class notranslate and translate="no"'
  );

  // Hidden select
  assert.match(
    indexHtml,
    /id="language-selector"[\s\S]*?class="[^"]*\bnotranslate\b[^"]*"[\s\S]*?translate="no"/,
    '#language-selector select must have class notranslate and translate="no"'
  );

  // Technical header items in index.html (quick-ref and OWN/CHR view switch)
  assert.match(
    indexHtml,
    /id="header-voyage-ref-container"[\s\S]*?class="[^"]*\bnotranslate\b[^"]*"[\s\S]*?translate="no"/,
    '#header-voyage-ref-container in index.html must have notranslate and translate="no"'
  );
  assert.match(
    indexHtml,
    /id="quick-ref"[\s\S]*?class="[^"]*\bnotranslate\b[^"]*"[\s\S]*?translate="no"/,
    '#quick-ref input in index.html must have notranslate and translate="no"'
  );
  assert.match(
    indexHtml,
    /id="global-view-mode-switch"[\s\S]*?class="[^"]*\bnotranslate\b[^"]*"[\s\S]*?translate="no"/,
    '#global-view-mode-switch in index.html must have notranslate and translate="no"'
  );
  assert.match(
    indexHtml,
    /id="btn-view-mode-owner"[\s\S]*?class="[^"]*\bnotranslate\b[^"]*"[\s\S]*?translate="no"/,
    '#btn-view-mode-owner in index.html must have notranslate and translate="no"'
  );
  assert.match(
    indexHtml,
    /id="btn-view-mode-charterer"[\s\S]*?class="[^"]*\bnotranslate\b[^"]*"[\s\S]*?translate="no"/,
    '#btn-view-mode-charterer in index.html must have notranslate and translate="no"'
  );

  // Technical header items in React App.jsx
  assert.match(
    appJsx,
    /id="header-voyage-ref-container"[\s\S]*?className="[^"]*\bnotranslate\b[^"]*"[\s\S]*?translate="no"/,
    '#header-voyage-ref-container in App.jsx must have notranslate and translate="no"'
  );
  assert.match(
    appJsx,
    /id="quick-ref"[\s\S]*?className="[^"]*\bnotranslate\b[^"]*"[\s\S]*?translate="no"/,
    '#quick-ref in App.jsx must have notranslate and translate="no"'
  );
  assert.match(
    appJsx,
    /id="global-view-mode-switch"[\s\S]*?className="[^"]*\bnotranslate\b[^"]*"[\s\S]*?translate="no"/,
    '#global-view-mode-switch in App.jsx must have notranslate and translate="no"'
  );
});

// ---------------------------------------------------------------------------
// 4. Reglas CSS RTL para #sidebar-language-dropdown y elementos del sidebar
// ---------------------------------------------------------------------------
test('4. RTL layout rules for #sidebar-language-dropdown and sidebar elements under html[dir="rtl"]', () => {
  assert.match(
    indexHtml,
    /html\[dir=["']rtl["']\][\s\S]*?#sidebar-language-dropdown[\s\S]*?right:\s*calc\(100%\s*\+\s*8px\)/,
    '#sidebar-language-dropdown must be positioned towards inside in RTL (right: calc(100% + 8px))'
  );
  assert.match(
    indexHtml,
    /html\[dir=["']rtl["']\][\s\S]*?#sidebar-language-dropdown[\s\S]*?left:\s*auto/,
    '#sidebar-language-dropdown must have left: auto in RTL'
  );
  assert.match(
    indexHtml,
    /html\[dir=["']rtl["']\][\s\S]*?#sidebar-language-dropdown[\s\S]*?z-index:\s*99999/,
    '#sidebar-language-dropdown must have z-index: 99999 in RTL'
  );
  assert.match(
    indexHtml,
    /html\[dir=["']rtl["']\][\s\S]*?#sidebar-language-container[\s\S]*?pointer-events:\s*auto/,
    '#sidebar-language-container must preserve pointer-events: auto in RTL'
  );
  assert.match(
    indexHtml,
    /html\[dir=["']rtl["']\][\s\S]*?#btn-sidebar-language[\s\S]*?pointer-events:\s*auto/,
    '#btn-sidebar-language must preserve pointer-events: auto in RTL'
  );
});
