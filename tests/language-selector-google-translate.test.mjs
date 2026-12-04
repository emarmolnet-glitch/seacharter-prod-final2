import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import test from 'node:test';
import {
  clearGoogleTranslateCookies,
  setGoogTransCookie,
  setNotranslateProtection
} from '../src/utils/googleTranslateHelper.mjs';

const indexHtml = readFileSync(new URL('../index.html', import.meta.url), 'utf8');
const appJsx = readFileSync(new URL('../src/App.jsx', import.meta.url), 'utf8');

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
// 2. Comportamiento al seleccionar ES, EN, FR y control de dirección RTL / LTR
// ---------------------------------------------------------------------------
test('2. Language switching cycle: ES clears googtrans and restores dir=ltr, EN/FR set googtrans and dir=ltr, AR sets dir=rtl', () => {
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

  // Verificación de selección de ES:
  // - limpia cookies googtrans
  // - actualiza lang a 'es' y dir a 'ltr'
  // - intenta restaurar el DOM y preserva sessionStorage/recarga si sigue activo
  assert.match(
    indexHtml,
    /clearGoogleTranslateCookies\(\);[\s\S]*?translatePage\('es'\);/,
    'Selecting ES must clear googtrans cookies and translate native dictionary to es'
  );
  assert.match(
    indexHtml,
    /sessionStorage\.setItem\('seacharter_active_tab', tabId\);/,
    'Must persist active tab in sessionStorage before clean reload'
  );

  // Verificación de selección de EN y FR:
  // - limpia cookies previas (no queda bloqueado por /es/tr o /es/ar)
  // - sincroniza explícitamente widget Google Translate
  // - fuerza dir="ltr"
  assert.match(
    indexHtml,
    /clearGoogleTranslateCookies\(\);[\s\S]*?setNotranslateProtection\(false\);[\s\S]*?translatePage\(effectiveLang\);[\s\S]*?activateGoogleTranslateForSecondary\(effectiveLang\);/,
    'Non-es selection must clear previous googtrans, disable notranslate protection, and sync Google Translate widget'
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
