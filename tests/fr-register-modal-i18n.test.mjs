import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import path from 'node:path';
import vm from 'node:vm';

const REPO_ROOT = path.resolve('.');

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

test('French translation of #seacharter-register-modal in index.html and dist/index.html', () => {
  for (const file of ['index.html', 'dist/index.html']) {
    const html = readFileSync(path.join(REPO_ROOT, file), 'utf8');

    // Extract relevant functions from html
    const fnMatch = html.match(/function applyPreloginScreenLanguage\([\s\S]*?window\.applyPreloginScreenLanguage\s*=\s*applyPreloginScreenLanguage;/);
    assert.ok(fnMatch, `applyPreloginScreenLanguage must exist in ${file}`);

    const getLangMatch = html.match(/function getPreloginLanguage\([\s\S]*?window\.getPreloginLanguage\s*=\s*getPreloginLanguage;/);
    assert.ok(getLangMatch, `getPreloginLanguage must exist in ${file}`);

    const updateSwitcherMatch = html.match(/function updatePreloginLangSwitcherUI\([\s\S]*?window\.updatePreloginLangSwitcherUI\s*=\s*updatePreloginLangSwitcherUI;/);
    assert.ok(updateSwitcherMatch, `updatePreloginLangSwitcherUI must exist in ${file}`);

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
    const regSubmitBtn = createMockElement('register-submit-btn', 'button');
    const switchToLoginLink = createMockElement('switch-to-login-link', 'button', { textContent: '¿Ya tienes cuenta en SeaCharter? Iniciar Sesión →' });
    const regForm = createMockElement('seacharter-register-form', 'form');
    const legalNote = createMockElement('legal-note', 'p', { textContent: 'Al registrarte aceptas las condiciones operativas y el cifrado Zero-Leak de SeaCharter Core PRO.' });
    regForm.querySelector = (sel) => (sel === 'p' ? legalNote : null);

    const loginEmailLabel = createMockElement('login-email-lbl', 'label', { textContent: 'CORREO ELECTRÓNICO *' });
    const loginEmailInput = createMockElement('login-input-email', 'input', { placeholder: 'ejemplo@empresa.com' });
    const loginPwLabel = createMockElement('login-pw-lbl', 'label', { textContent: 'CONTRASEÑA *' });
    const loginPwInput = createMockElement('login-input-password', 'input', { placeholder: 'Tu contraseña de acceso' });
    const loginSubmitLabel = createMockElement('login-submit-label', 'span', { textContent: 'Entrar' });
    const loginSubmitBtn = createMockElement('login-submit-btn', 'button');
    const switchToRegLink = createMockElement('switch-to-register-link', 'button', { textContent: '¿No tienes cuenta aún? Crear Cuenta Profesional →' });
    const closeBtn = createMockElement('register-close-btn', 'button', { 'aria-label': 'Cerrar' });
    const pwToggleBtn = createMockElement('login-toggle-password-btn', 'button', { title: 'Mostrar / ocultar contraseña', 'aria-label': 'Mostrar u ocultar contraseña' });

    const btnEs = createMockElement('prelogin-lang-btn-es', 'button', { 'data-lang': 'es', 'aria-pressed': 'true' });
    const btnEn = createMockElement('prelogin-lang-btn-en', 'button', { 'data-lang': 'en', 'aria-pressed': 'false' });
    const btnFr = createMockElement('prelogin-lang-btn-fr', 'button', { 'data-lang': 'fr', 'aria-pressed': 'false' });
    const switcher = createMockElement('prelogin-lang-switcher', 'div');

    const elements = [
      authBtn, unauthPill, unauthTrigger, modal, modalTitle, headerBadge, tabRegister, tabLogin,
      regEmailLabel, regEmailInput, regPwLabel, regPwInput, regNameLabel, regNameInput, regRoleLabel,
      roleSelect, regSubmitLabel, regSubmitBtn, switchToLoginLink, regForm, loginEmailLabel, loginEmailInput,
      loginPwLabel, loginPwInput, loginSubmitLabel, loginSubmitBtn, switchToRegLink, closeBtn, pwToggleBtn,
      btnEs, btnEn, btnFr, switcher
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
      if (sel === '#tab-btn-register') return tabRegister;
      if (sel === '#tab-btn-login') return tabLogin;
      if (sel === '#register-submit-label') return regSubmitLabel;
      if (sel === '#login-submit-label') return loginSubmitLabel;
      if (sel === '#register-close-btn') return closeBtn;
      if (sel === '#login-toggle-password-btn') return pwToggleBtn;
      if (sel === '#switch-to-login-link') return switchToLoginLink;
      if (sel === '#switch-to-register-link') return switchToRegLink;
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
          if (sel.includes('[data-lang="fr"]')) return btnFr;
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
      this.applyPreloginScreenLanguage = applyPreloginScreenLanguage;
    `, sandbox);

    // Apply French
    sandbox.applyPreloginScreenLanguage('fr');

    assert.equal(authBtn.textContent, 'Connexion', `Header auth button in French in ${file}`);
    assert.equal(headerBadge.textContent, 'INSCRIPTION RAPIDE · SEACHARTER CORE PRO', `Modal header badge in French in ${file}`);
    assert.equal(modalTitle.textContent, 'Accès Professionnel à la Plateforme', `Modal title in French in ${file}`);
    assert.equal(tabRegister.textContent, 'Créer un Compte / Inscription', `Tab Register in French in ${file}`);
    assert.equal(tabLogin.textContent, 'Se Connecter', `Tab Login in French in ${file}`);

    assert.equal(regEmailLabel.textContent, 'E-MAIL PROFESSIONNEL *', `Register email label in French in ${file}`);
    assert.equal(regEmailInput.attributes.placeholder, 'exemple@entreprise.com', `Register email placeholder in French in ${file}`);

    assert.equal(regPwLabel.textContent, "MOT DE PASSE D'ACCÈS *", `Register password label in French in ${file}`);
    assert.equal(regPwInput.attributes.placeholder, 'Minimum 6 caractères', `Register password placeholder in French in ${file}`);

    assert.equal(regNameLabel.textContent, 'NOM COMPLET / ENTREPRISE', `Register fullname label in French in ${file}`);
    assert.equal(regNameInput.attributes.placeholder, 'Votre nom ou raison sociale', `Register fullname placeholder in French in ${file}`);

    assert.equal(regRoleLabel.textContent, 'PROFIL OPÉRATIONNEL ASSIGNÉ *', `Register role label in French in ${file}`);
    assert.equal(roleSelect.options[0].textContent, 'Consignataire / Agence Portuaire (Portail Consignataire)', `Agent option in French in ${file}`);
    assert.equal(roleSelect.options[1].textContent, 'Armateur / Propriétaire de Navires (Portail Armateur)', `Owner option in French in ${file}`);
    assert.equal(roleSelect.options[2].textContent, 'Chargeur / Affréteur (Portail Affréteur)', `Charterer option in French in ${file}`);
    assert.equal(roleSelect.options[3].textContent, 'Courtier Maritime (Bureau Coffre-Fort Courtier)', `Broker option in French in ${file}`);

    assert.equal(regSubmitLabel.textContent, "Créer un Compte et Activer l'Accès", `Register submit label in French in ${file}`);
    assert.equal(switchToLoginLink.textContent, 'Vous avez déjà un compte SeaCharter ? Se Connecter →', `Switch to login link in French in ${file}`);
    assert.match(legalNote.textContent, /chiffrement Zero-Leak/, `Legal note in French in ${file}`);

    assert.equal(loginEmailLabel.textContent, 'E-MAIL *', `Login email label in French in ${file}`);
    assert.equal(loginEmailInput.attributes.placeholder, 'exemple@entreprise.com', `Login email placeholder in French in ${file}`);

    assert.equal(loginPwLabel.textContent, 'MOT DE PASSE *', `Login password label in French in ${file}`);
    assert.equal(loginPwInput.attributes.placeholder, "Votre mot de passe d'accès", `Login password placeholder in French in ${file}`);

    assert.equal(loginSubmitLabel.textContent, 'Se Connecter', `Login submit label in French in ${file}`);
    assert.equal(switchToRegLink.textContent, 'Pas encore de compte ? Créer un Compte Professionnel →', `Switch to register link in French in ${file}`);
    assert.equal(closeBtn.attributes['aria-label'], 'Fermer', `Close button aria-label in French in ${file}`);
    assert.equal(pwToggleBtn.attributes['title'], 'Afficher / masquer le mot de passe', `Password toggle button title in French in ${file}`);
  }
});

test('registerCaptureHook translateRegisterModal translates all visible DOM elements', async () => {
  const { translateRegisterModal, ensureRegisterModalElement } = await import('../src/utils/registerCaptureHook.mjs');

  const mockElements = new Map();
  const createMockEl = (tag, id = '') => {
    const el = {
      tagName: tag.toUpperCase(),
      id,
      className: '',
      classList: {
        _classes: new Set(),
        add(c) { this._classes.add(c); },
        remove(c) { this._classes.delete(c); },
        contains(c) { return this._classes.has(c); },
      },
      attributes: new Map(),
      setAttribute(k, v) { this.attributes.set(k, String(v)); },
      getAttribute(k) { return this.attributes.get(k); },
      style: {},
      value: '',
      textContent: '',
      children: [],
      appendChild(child) { this.children.push(child); return child; },
      querySelector(selector) {
        if (selector.startsWith('#')) {
          return mockElements.get(selector.slice(1)) || null;
        }
        if (selector.includes('label[for="register-input-email"]')) return mockElements.get('reg-email-lbl');
        if (selector.includes('label[for="register-input-password"]')) return mockElements.get('reg-pw-lbl');
        if (selector.includes('label[for="register-input-fullname"]')) return mockElements.get('reg-name-lbl');
        if (selector.includes('label[for="register-select-role"]')) return mockElements.get('reg-role-lbl');
        if (selector.includes('label[for="login-input-email"]')) return mockElements.get('login-email-lbl');
        if (selector.includes('label[for="login-input-password"]')) return mockElements.get('login-pw-lbl');
        if (selector.includes('span.uppercase') || selector.includes('bg-indigo-500')) return mockElements.get('register-header-badge');
        if (selector === 'p') return mockElements.get('legal-note');
        return null;
      }
    };
    if (id) mockElements.set(id, el);
    return el;
  };

  const modal = createMockEl('div', 'seacharter-register-modal');
  const modalTitle = createMockEl('h3', 'seacharter-register-modal-title');
  const headerBadge = createMockEl('span', 'register-header-badge');
  modalTitle.previousElementSibling = headerBadge;

  const tabRegister = createMockEl('button', 'tab-btn-register');
  const tabLogin = createMockEl('button', 'tab-btn-login');
  const regEmailLabel = createMockEl('label', 'reg-email-lbl');
  const regEmailInput = createMockEl('input', 'register-input-email');
  const regPwLabel = createMockEl('label', 'reg-pw-lbl');
  const regPwInput = createMockEl('input', 'register-input-password');
  const regNameLabel = createMockEl('label', 'reg-name-lbl');
  const regNameInput = createMockEl('input', 'register-input-fullname');
  const regRoleLabel = createMockEl('label', 'reg-role-lbl');

  const roleSelect = createMockEl('select', 'register-select-role');
  roleSelect.options = [
    { value: 'AGENT', textContent: 'Consignatario / Agencia Portuaria' },
    { value: 'OWNER', textContent: 'Armador / Propietario de Buques' },
    { value: 'CHARTERER', textContent: 'Cargador / Fletador' },
    { value: 'BROKER', textContent: 'Bróker Marítimo' },
  ];

  const regSubmitLabel = createMockEl('span', 'register-submit-label');
  const regSubmitBtn = createMockEl('button', 'register-submit-btn');
  const switchToLoginLink = createMockEl('button', 'switch-to-login-link');
  const regForm = createMockEl('form', 'seacharter-register-form');
  const legalNote = createMockEl('p', 'legal-note');

  const loginEmailLabel = createMockEl('label', 'login-email-lbl');
  const loginEmailInput = createMockEl('input', 'login-input-email');
  const loginPwLabel = createMockEl('label', 'login-pw-lbl');
  const loginPwInput = createMockEl('input', 'login-input-password');
  const loginSubmitLabel = createMockEl('span', 'login-submit-label');
  const loginSubmitBtn = createMockEl('button', 'login-submit-btn');
  const switchToRegLink = createMockEl('button', 'switch-to-register-link');
  const closeBtn = createMockEl('button', 'register-close-btn');
  const pwToggleBtn = createMockEl('button', 'login-toggle-password-btn');

  const originalDoc = globalThis.document;
  globalThis.document = {
    getElementById: (id) => mockElements.get(id) || null,
  };

  try {
    translateRegisterModal('fr');

    assert.equal(headerBadge.textContent, 'INSCRIPTION RAPIDE · SEACHARTER CORE PRO');
    assert.equal(modalTitle.textContent, 'Accès Professionnel à la Plateforme');
    assert.equal(tabRegister.textContent, 'Créer un Compte / Inscription');
    assert.equal(tabLogin.textContent, 'Se Connecter');
    assert.equal(regEmailLabel.textContent, 'E-MAIL PROFESSIONNEL *');
    assert.equal(regEmailInput.attributes.get('placeholder'), 'exemple@entreprise.com');
    assert.equal(regPwLabel.textContent, "MOT DE PASSE D'ACCÈS *");
    assert.equal(regPwInput.attributes.get('placeholder'), 'Minimum 6 caractères');
    assert.equal(regNameLabel.textContent, 'NOM COMPLET / ENTREPRISE');
    assert.equal(regNameInput.attributes.get('placeholder'), 'Votre nom ou raison sociale');
    assert.equal(regRoleLabel.textContent, 'PROFIL OPÉRATIONNEL ASSIGNÉ *');
    assert.equal(roleSelect.options[0].textContent, 'Consignataire / Agence Portuaire (Portail Consignataire)');
    assert.equal(roleSelect.options[1].textContent, 'Armateur / Propriétaire de Navires (Portail Armateur)');
    assert.equal(roleSelect.options[2].textContent, 'Chargeur / Affréteur (Portail Affréteur)');
    assert.equal(roleSelect.options[3].textContent, 'Courtier Maritime (Bureau Coffre-Fort Courtier)');
    assert.equal(regSubmitLabel.textContent, "Créer un Compte et Activer l'Accès");
    assert.equal(switchToLoginLink.textContent, 'Vous avez déjà un compte SeaCharter ? Se Connecter →');
    assert.match(legalNote.textContent, /chiffrement Zero-Leak/);
    assert.equal(loginEmailLabel.textContent, 'E-MAIL *');
    assert.equal(loginEmailInput.attributes.get('placeholder'), 'exemple@entreprise.com');
    assert.equal(loginPwLabel.textContent, 'MOT DE PASSE *');
    assert.equal(loginPwInput.attributes.get('placeholder'), "Votre mot de passe d'accès");
    assert.equal(loginSubmitLabel.textContent, 'Se Connecter');
    assert.equal(switchToRegLink.textContent, 'Pas encore de compte ? Créer un Compte Professionnel →');
    assert.equal(closeBtn.attributes.get('aria-label'), 'Fermer');
    assert.equal(pwToggleBtn.attributes.get('title'), 'Afficher / masquer le mot de passe');
  } finally {
    globalThis.document = originalDoc;
  }
});

test('maritimeDialogs getActiveLanguage returns "fr" and index.html preserves "fr" across auth and init', async () => {
  // 1. getActiveLanguage() en src/utils/maritimeDialogs.mjs devuelve 'fr'
  const { getActiveLanguage } = await import('../src/utils/maritimeDialogs.mjs');
  const originalWindow = globalThis.window;
  const originalLocalStorage = globalThis.localStorage;

  try {
    globalThis.window = { __SEACHARTER_LANG__: 'fr' };
    assert.equal(getActiveLanguage(), 'fr', 'getActiveLanguage must return fr when window.__SEACHARTER_LANG__ is fr');

    delete globalThis.window.__SEACHARTER_LANG__;
    globalThis.localStorage = {
      getItem: (k) => (k === 'seacharter_lang' ? 'fr' : null)
    };
    assert.equal(getActiveLanguage(), 'fr', 'getActiveLanguage must return fr when localStorage has fr');
  } finally {
    globalThis.window = originalWindow;
    globalThis.localStorage = originalLocalStorage;
  }

  // 2. performDirectLogin y updateUnauthGateState en index.html preservan 'fr' y no lo colapsan a 'es'
  for (const file of ['index.html', 'dist/index.html']) {
    const html = readFileSync(path.join(REPO_ROOT, file), 'utf8');

    // performDirectLogin targetLang logic
    assert.match(
      html,
      /const\s+targetLang\s*=\s*String\(currentPref\)\.toLowerCase\(\)\.startsWith\('en'\)\s*\?\s*'en'\s*:\s*\(String\(currentPref\)\.toLowerCase\(\)\.startsWith\('fr'\)\s*\?\s*'fr'\s*:\s*'es'\)/,
      `performDirectLogin in ${file} must preserve fr and not collapse to es`
    );

    // updateUnauthGateState targetLang logic
    const gateMatches = html.match(/updateUnauthGateState\s*=\s*updateUnauthGateState[\s\S]*?const\s+targetLang/);
    assert.ok(
      html.includes("String(currentPref).toLowerCase().startsWith('fr') ? 'fr' : 'es'"),
      `updateUnauthGateState in ${file} must preserve fr`
    );

    // initLanguageIntegration ejecuta motor estático para fr
    assert.match(
      html,
      /else\s+if\s*\(\s*currentLang\s*===\s*'en'\s*\|\|\s*currentLang\s*===\s*'fr'\s*\)\s*\{[\s\S]*?applyStaticEnglishToDom\(\)/,
      `initLanguageIntegration in ${file} must run applyStaticEnglishToDom for fr`
    );

    // initLanguageIntegration / activateGoogleTranslateForSecondary excluye fr
    assert.match(
      html,
      /function\s+activateGoogleTranslateForSecondary\(targetLang\)\s*\{\s*if\s*\(!targetLang\s*\|\|\s*targetLang\s*===\s*'es'\s*\|\|\s*targetLang\s*===\s*'en'\s*\|\|\s*targetLang\s*===\s*'fr'\)\s*return;/,
      `activateGoogleTranslateForSecondary in ${file} must exclude fr`
    );
  }

  // 3. registerCaptureHook expone window.translateRegisterModal
  const hookCode = readFileSync(path.join(REPO_ROOT, 'src/utils/registerCaptureHook.mjs'), 'utf8');
  assert.match(
    hookCode,
    /window\.translateRegisterModal\s*=\s*translateRegisterModal;/,
    'registerCaptureHook.mjs must expose window.translateRegisterModal'
  );
});
