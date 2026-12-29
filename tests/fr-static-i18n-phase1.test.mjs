import assert from 'node:assert/strict';
import { readFileSync, existsSync } from 'node:fs';
import path from 'node:path';
import test from 'node:test';
import vm from 'node:vm';

import { tr, applyStaticEnglishToDom, getActiveLanguage } from '../src/i18n/staticEnglishRuntime.mjs';
import { FR_DICT } from '../src/i18n/frDict.mjs';
import { SUPPLEMENTAL_FR_DICT, DYNAMIC_FR_PATTERNS } from '../src/i18n/frRuntimeData.mjs';

const REPO_ROOT = path.resolve(import.meta.dirname, '..');
const indexHtml = readFileSync(path.join(REPO_ROOT, 'index.html'), 'utf8');
const distIndexHtml = readFileSync(path.join(REPO_ROOT, 'dist/index.html'), 'utf8');
const contractRefJs = readFileSync(path.join(REPO_ROOT, 'contract-reference.js'), 'utf8');

// ---------------------------------------------------------------------------
// 1. Structural French i18n files exist and are synced to dist/
// ---------------------------------------------------------------------------
test('1. French dictionary, runtime data, and public/dist translation files exist and are valid', () => {
  const expectedFiles = [
    'src/i18n/frDict.mjs',
    'src/i18n/frRuntimeData.mjs',
    'public/js_translations/fr.js',
    'dist/js_translations/fr.js',
    'dist/public/js_translations/fr.js',
    'dist/src/i18n/frDict.mjs',
    'dist/src/i18n/frRuntimeData.mjs'
  ];

  for (const relPath of expectedFiles) {
    const fullPath = path.join(REPO_ROOT, relPath);
    assert.ok(existsSync(fullPath), `Expected ${relPath} to exist`);
  }

  // Validate public/js_translations/fr.js script assigns window.SEACHARTER_FR_DICT
  const frJsContent = readFileSync(path.join(REPO_ROOT, 'public/js_translations/fr.js'), 'utf8');
  const sandbox = { window: {}, globalThis: {}, module: { exports: {} } };
  vm.createContext(sandbox);
  vm.runInContext(frJsContent, sandbox);
  assert.ok(sandbox.window.SEACHARTER_FR_DICT !== undefined, 'window.SEACHARTER_FR_DICT must be defined');
  assert.equal(typeof sandbox.window.SEACHARTER_FR_DICT, 'object');

  // Verify exports from ESM modules
  assert.equal(typeof FR_DICT, 'object');
  assert.equal(typeof SUPPLEMENTAL_FR_DICT, 'object');
  assert.ok(Array.isArray(DYNAMIC_FR_PATTERNS));
});

// ---------------------------------------------------------------------------
// 2. getActiveLanguage() and tr(text, 'fr') support 'fr' without breaking 'en' or pure 'es'
// ---------------------------------------------------------------------------
test('2. getActiveLanguage and tr(text, lang) support fr, en and pure es mode', () => {
  const originalWindow = globalThis.window;
  const originalDoc = globalThis.document;
  const originalStorage = globalThis.localStorage;

  try {
    // A. Active language detection for 'fr'
    globalThis.window = { __SEACHARTER_LANG__: 'fr' };
    assert.equal(getActiveLanguage(), 'fr', "getActiveLanguage must return 'fr' when window.__SEACHARTER_LANG__ is 'fr'");

    globalThis.window = { __SEACHARTER_LANG__: 'es' };
    assert.equal(getActiveLanguage(), 'es', "getActiveLanguage must return 'es' when window.__SEACHARTER_LANG__ is 'es'");

    globalThis.window = { __SEACHARTER_LANG__: 'en' };
    assert.equal(getActiveLanguage(), 'en', "getActiveLanguage must return 'en' when window.__SEACHARTER_LANG__ is 'en'");

    // B. Pure Spanish mode: tr('Texto prueba', 'es') strictly returns original text intact
    assert.equal(tr('Texto prueba', 'es'), 'Texto prueba');
    assert.equal(tr('Opciones', 'es'), 'Opciones');
    assert.equal(tr('Configuración', 'es'), 'Configuración');
    assert.equal(tr('Confort Visual', 'es'), 'Confort Visual');

    // C. tr(text, 'en') works normally with English dictionaries
    assert.equal(tr('Portal del Armador', 'en'), 'Shipowner Portal');
    assert.equal(tr('Calculadora', 'en'), 'Calculator');
    assert.equal(tr('5 días', 'en'), '5 days');

    // D. tr(text, 'fr') handles French mode: returns text intact when unmapped (Phase 1)
    assert.equal(tr('Texto no registrado', 'fr'), 'Texto no registrado');

    // E. tr(text, 'fr') translates when dictionary entry is populated
    globalThis.window = {
      SEACHARTER_FR_DICT: {
        'Configuración': 'Paramètres',
        'Confort Visual': 'Confort Visuel',
        'Calculadora': 'Calculateur'
      }
    };
    assert.equal(tr('Configuración', 'fr'), 'Paramètres');
    assert.equal(tr('Confort Visual', 'fr'), 'Confort Visuel');
    assert.equal(tr('Calculadora', 'fr'), 'Calculateur');
  } finally {
    globalThis.window = originalWindow;
    globalThis.document = originalDoc;
    globalThis.localStorage = originalStorage;
  }
});

// ---------------------------------------------------------------------------
// 3. Pre-login language selector includes FR option alongside ES and EN
// ---------------------------------------------------------------------------
test('3. Pre-login language selector includes FR option alongside ES and EN', () => {
  for (const [name, html] of [['index.html', indexHtml], ['dist/index.html', distIndexHtml]]) {
    // Script tag loads /js_translations/fr.js
    assert.match(
      html,
      /<script\s+src="\/js_translations\/fr\.js"><\/script>/,
      `index.html must load /js_translations/fr.js in ${name}`
    );

    // Pre-login switcher has button for FR
    assert.match(
      html,
      /<button[^>]*id="prelogin-lang-btn-fr"[^>]*data-lang="fr"[^>]*>FR<\/button>/,
      `Pre-login switcher must have #prelogin-lang-btn-fr in ${name}`
    );

    // getPreloginLanguage checks for 'fr'
    assert.match(
      html,
      /function getPreloginLanguage\(\)\s*\{[\s\S]*?clean\.startsWith\('fr'\)\)\s*return\s*'fr'/,
      `getPreloginLanguage must support 'fr' in ${name}`
    );

    // setPreloginLanguage supports 'fr' and persists seacharter_lang & rodahmar_lang
    assert.match(
      html,
      /function setPreloginLanguage\(lang\)\s*\{[\s\S]*?startsWith\('fr'\)\)\s*\?\s*'fr'[\s\S]*?localStorage\.setItem\('seacharter_lang',\s*target\);[\s\S]*?localStorage\.setItem\('rodahmar_lang',\s*target\);/,
      `setPreloginLanguage must support 'fr' and synchronize storage in ${name}`
    );
  }
});

// ---------------------------------------------------------------------------
// 4. DataBridge and LandCharter Core PRO links propagate &lang=fr
// ---------------------------------------------------------------------------
test('4. DataBridge and LandCharter links normalize and propagate &lang=fr', () => {
  // A. contract-reference.js preserves 'fr' in ecosystem links
  assert.match(
    contractRefJs,
    /const normalizedLang = String\(activeLang \|\| ''\)\.toLowerCase\(\)\.startsWith\('en'\)\s*\?\s*'en'\s*:\s*\(String\(activeLang \|\| ''\)\.toLowerCase\(\)\.startsWith\('fr'\)\s*\?\s*'fr'\s*:\s*'es'\);/,
    "contract-reference.js must normalize activeLang preserving 'fr'"
  );

  // B. index.html preserves 'fr' in buildDataBridgeSynchronizedUrl
  assert.match(
    indexHtml,
    /function buildDataBridgeSynchronizedUrl\(rawBaseUrl,\s*sessionParams\)\s*\{[\s\S]*?startsWith\('fr'\)\s*\?\s*'fr'[\s\S]*?urlObj\.searchParams\.set\('lang',\s*normalizedLang\);/,
    "buildDataBridgeSynchronizedUrl must propagate &lang=fr"
  );

  // C. index.html preserves 'fr' in updateEcosystemMenuLinks
  assert.match(
    indexHtml,
    /function updateEcosystemMenuLinks\(\)\s*\{[\s\S]*?startsWith\('fr'\)\s*\?\s*'fr'/,
    "updateEcosystemMenuLinks must preserve 'fr'"
  );
});

// ---------------------------------------------------------------------------
// 5. Sidebar local dictionary UI_TRANSLATIONS contains French keys
// ---------------------------------------------------------------------------
test('5. UI_TRANSLATIONS contains French translations for sidebar and navigation', () => {
  assert.match(
    indexHtml,
    /"Configuración":\s*\{[\s\S]*?fr:\s*"Paramètres"/,
    'UI_TRANSLATIONS must have fr key for Configuración'
  );

  assert.match(
    indexHtml,
    /"Confort Visual":\s*\{[\s\S]*?fr:\s*"Confort Visuel"/,
    'UI_TRANSLATIONS must have fr key for Confort Visual'
  );

  assert.match(
    indexHtml,
    /"Opciones":\s*\{[\s\S]*?fr:\s*"Options"/,
    'UI_TRANSLATIONS must have fr key for Opciones'
  );
});

// ---------------------------------------------------------------------------
// 6. setPreloginLanguage does not call location.reload() for any language (es, en, fr)
// ---------------------------------------------------------------------------
test('6. setPreloginLanguage and changeLanguage never call location.reload() for es, en, or fr', () => {
  for (const [name, html] of [['index.html', indexHtml], ['dist/index.html', distIndexHtml]]) {
    // A. Static verification: no location.reload in setPreloginLanguage
    const setPreloginMatch = html.match(/function setPreloginLanguage\(lang\)\s*\{[\s\S]*?\n\s*window\.setPreloginLanguage/);
    assert.ok(setPreloginMatch, `setPreloginLanguage function must exist in ${name}`);
    assert.doesNotMatch(setPreloginMatch[0], /location\.reload/, `setPreloginLanguage must not contain location.reload in ${name}`);

    // B. Static verification: no location.reload in changeLanguage
    const changeLangMatch = html.match(/function changeLanguage\(lang\)\s*\{[\s\S]*?\n\s*function initLanguage/);
    assert.ok(changeLangMatch, `changeLanguage function must exist in ${name}`);
    assert.doesNotMatch(changeLangMatch[0], /location\.reload/, `changeLanguage must not contain location.reload in ${name}`);
  }
});

// ---------------------------------------------------------------------------
// 7. Modal placeholders in #seacharter-register-modal have French variants
// ---------------------------------------------------------------------------
test('7. Access and registration modal placeholders have French (fr) variants', () => {
  for (const [name, html] of [['index.html', indexHtml], ['dist/index.html', distIndexHtml]]) {
    // Email input placeholder has exemple@entreprise.com
    assert.match(
      html,
      /regEmailInput\.setAttribute\('placeholder',\s*isEn\s*\?\s*'example@company\.com'\s*:\s*\(isFr\s*\?\s*'exemple@entreprise\.com'\s*:\s*'ejemplo@empresa\.com'\)\)/,
      `Registration email placeholder must include French in ${name}`
    );

    // Password input placeholder has Minimum 6 caractères
    assert.match(
      html,
      /regPwInput\.setAttribute\('placeholder',\s*isEn\s*\?\s*'Minimum 6 characters'\s*:\s*\(isFr\s*\?\s*'Minimum 6 caractères'\s*:\s*'Mínimo 6 caracteres'\)\)/,
      `Registration password placeholder must include French in ${name}`
    );

    // Fullname input placeholder has Votre nom ou raison sociale
    assert.match(
      html,
      /regNameInput\.setAttribute\('placeholder',\s*isEn\s*\?\s*'Your name or company'\s*:\s*\(isFr\s*\?\s*'Votre nom ou raison sociale'\s*:\s*'Tu nombre o razón social'\)\)/,
      `Registration fullname placeholder must include French in ${name}`
    );

    // Login password input placeholder has Votre mot de passe d'accès
    assert.match(
      html,
      /loginPwInput\.setAttribute\('placeholder',\s*isEn\s*\?\s*'Your access password'\s*:\s*\(isFr\s*\?\s*"Votre mot de passe d'accès"\s*:\s*'Tu contraseña de acceso'\)\)/,
      `Login password placeholder must include French in ${name}`
    );
  }

  // Also check FR_DICT has the entries
  assert.equal(FR_DICT['ejemplo@empresa.com'], 'exemple@entreprise.com');
  assert.equal(FR_DICT['nombre@empresa.com'], 'exemple@entreprise.com');
  assert.equal(FR_DICT['Tu contraseña de acceso'], "Votre mot de passe d'accès");
  assert.equal(FR_DICT['Mínimo 6 caracteres'], 'Minimum 6 caractères');
  assert.equal(FR_DICT['Tu nombre o razón social'], 'Votre nom ou raison sociale');
});

// ---------------------------------------------------------------------------
// 8. Complete French translations in #seacharter-register-modal & aria-pressed fix
// ---------------------------------------------------------------------------
test('8. Modal header, tabs, roles, buttons and legal notice have French translations, and aria-pressed is correctly set', () => {
  const indexHtmlFresh = readFileSync(path.join(REPO_ROOT, 'index.html'), 'utf8');
  const distIndexHtmlFresh = readFileSync(path.join(REPO_ROOT, 'dist/index.html'), 'utf8');

  for (const [name, html] of [['index.html', indexHtmlFresh], ['dist/index.html', distIndexHtmlFresh]]) {
    // A. aria-pressed fix for btnEs
    assert.match(
      html,
      /btnEs\.setAttribute\('aria-pressed',\s*isEs\s*\?\s*'true'\s*:\s*'false'\)/,
      `btnEs aria-pressed must be isEs ? 'true' : 'false' in ${name}`
    );

    // B. Header badge: INSCRIPTION RAPIDE · SEACHARTER CORE PRO
    assert.match(
      html,
      /headerBadge\.textContent\s*=\s*isEn\s*\?\s*'QUICK ACCESS · SEACHARTER CORE PRO'\s*:\s*\(isFr\s*\?\s*'INSCRIPTION RAPIDE · SEACHARTER CORE PRO'\s*:\s*'ALTA RÁPIDA · SEACHARTER CORE PRO'\)/,
      `Header badge must have French variant in ${name}`
    );

    // C. Modal title: Accès Professionnel à la Plateforme
    assert.match(
      html,
      /modalTitle\.textContent\s*=\s*isEn\s*\?\s*'Professional Platform Access'\s*:\s*\(isFr\s*\?\s*'Accès Professionnel à la Plateforme'\s*:\s*'Acceso Profesional a la Plataforma'\)/,
      `Modal title must have French variant in ${name}`
    );

    // D. Tab register: Créer un Compte / Inscription
    assert.match(
      html,
      /tabRegister\.textContent\s*=\s*isEn\s*\?\s*'Create Account \/ Register'\s*:\s*\(isFr\s*\?\s*'Créer un Compte \/ Inscription'\s*:\s*'Crear Cuenta \/ Registro'\)/,
      `Tab register must have French variant in ${name}`
    );

    // E. Tab login: Se Connecter
    assert.match(
      html,
      /tabLogin\.textContent\s*=\s*isEn\s*\?\s*'Sign In'\s*:\s*\(isFr\s*\?\s*'Se Connecter'\s*:\s*'Iniciar Sesión'\)/,
      `Tab login must have French variant in ${name}`
    );

    // F. Role label: PROFIL OPÉRATIONNEL ASSIGNÉ *
    assert.match(
      html,
      /regRoleLabel\.textContent\s*=\s*isEn\s*\?\s*'ASSIGNED OPERATIONAL ROLE \*'\s*:\s*\(isFr\s*\?\s*'PROFIL OPÉRATIONNEL ASSIGNÉ \*'\s*:\s*'PERFIL OPERATIVO ASIGNADO \*'\)/,
      `Role label must have French variant in ${name}`
    );

    // G. Role options
    assert.match(html, /Consignataire \/ Agence Portuaire \(Portail Consignataire\)/, `Agent role must have French variant in ${name}`);
    assert.match(html, /Armateur \/ Propriétaire de Navires \(Portail Armateur\)/, `Owner role must have French variant in ${name}`);
    assert.match(html, /Chargeur \/ Affréteur \(Portail Affréteur\)/, `Charterer role must have French variant in ${name}`);
    assert.match(html, /Courtier Maritime \(Bureau Coffre-Fort Courtier\)/, `Broker role must have French variant in ${name}`);

    // H. Submit button: Créer un Compte et Activer l'Accès
    assert.match(
      html,
      /regSubmitLabel\.textContent\s*=\s*isEn\s*\?\s*'Create Account & Activate Access'\s*:\s*\(isFr\s*\?\s*"Créer un Compte et Activer l'Accès"\s*:\s*'Crear Cuenta y Activar Acceso'\)/,
      `Registration submit button must have French variant in ${name}`
    );

    // I. Switch to login link: Vous avez déjà un compte SeaCharter ? Se Connecter →
    assert.match(
      html,
      /switchToLoginLink\.textContent\s*=\s*isEn\s*\?\s*'Already have a SeaCharter account\? Sign In →'\s*:\s*\(isFr\s*\?\s*'Vous avez déjà un compte SeaCharter \? Se Connecter →'\s*:\s*'¿Ya tienes cuenta en SeaCharter\? Iniciar Sesión →'\)/,
      `Switch to login link must have French variant in ${name}`
    );

    // J. Legal notice
    assert.match(
      html,
      /En vous inscrivant, vous acceptez les conditions opérationnelles et le chiffrement Zero-Leak de SeaCharter Core PRO\./,
      `Legal note must have French variant in ${name}`
    );

    // K. Login submit button: Se Connecter
    assert.match(
      html,
      /loginSubmitLabel\.textContent\s*=\s*isEn\s*\?\s*'Sign In'\s*:\s*\(isFr\s*\?\s*'Se Connecter'\s*:\s*'Entrar'\)/,
      `Login submit button must have French variant in ${name}`
    );

    // L. Switch to register link: Pas encore de compte ? Créer un Compte Professionnel →
    assert.match(
      html,
      /switchToRegLink\.textContent\s*=\s*isEn\s*\?\s*"Don't have an account yet\? Create Professional Account →"\s*:\s*\(isFr\s*\?\s*'Pas encore de compte \? Créer un Compte Professionnel →'\s*:\s*'¿No tienes cuenta aún\? Crear Cuenta Profesional →'\)/,
      `Switch to register link must have French variant in ${name}`
    );
  }
});

