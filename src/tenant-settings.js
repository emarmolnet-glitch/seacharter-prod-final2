import { getUser, login, logout, onAuthChange } from '@netlify/identity';
import './tenant-settings.css';

export const TENANT_SETTINGS_I18N = {
  es: {
    modalTitle: 'Configuración de Empresa',
    modalSubtitle: 'DATOS FISCALES DE TU EMPRESA · EDITOR GENCON',
    closeAriaLabel: 'Cerrar configuración',
    navAriaLabel: 'Configuración',
    tabs: {
      profile: 'Perfil de Empresa',
      'bank-accounts': 'Datos Bancarios',
      contacts: 'Directorio de Colaboradores'
    },
    roles: {
      agent_pol: 'Agente POL',
      agent_pod: 'Agente POD',
      charterer: 'Charterer',
      owner: 'Owner',
      broker: 'Broker'
    },
    fields: {
      company_name: 'Razón social',
      company_name_profile: 'Razón social',
      company_name_contact: 'Empresa',
      nif: 'NIF',
      address_profile: 'Dirección fiscal',
      address_contact: 'Dirección',
      email: 'Email',
      phone: 'Teléfono',
      logo_url: 'URL del logo',
      bank_name: 'Banco',
      iban: 'IBAN',
      swift: 'SWIFT',
      currency: 'Divisa',
      beneficiary: 'Beneficiario',
      role: 'Rol',
      pic_name: 'Persona de contacto'
    },
    panelDescription: 'Selecciona un registro para editarlo. Los cambios se aplican a los desplegables del editor.',
    emptyRecords: 'Todavía no hay registros. Añade el primero con el formulario.',
    newRecord: 'Nuevo registro',
    saveChanges: 'Guardar cambios',
    save: 'Guardar',
    saving: 'Guardando…',
    savedSuccess: 'Configuración guardada. Los desplegables GENCON están actualizados.',
    saveError: 'No se pudo guardar la configuración',
    signOut: 'Cerrar sesión de empresa',
    signedOut: 'Sesión cerrada.',
    loading: 'Cargando configuración…',
    loadError: 'No se pudo cargar la configuración',
    retry: 'Reintentar',
    loginDescription: 'Inicia sesión con tu cuenta para consultar y guardar los datos de tu empresa.',
    loginEmail: 'Email',
    loginPassword: 'Contraseña',
    loginButton: 'Iniciar sesión',
    loginError: 'No se pudo iniciar sesión. Comprueba tus credenciales y la confirmación de tu email.',
    selectWithoutData: 'Abre Configuración de Empresa para iniciar sesión o reintentar',
    selectDefault: 'Seleccionar de mi empresa…',
    selectNoRecords: 'Sin registros · Configuración de Empresa',
    myCompanyPrefix: '⭐ MI EMPRESA: ',
    deskSignature: 'Firma Desk de Fletamentos',
    corporateLogo: 'Logotipo Corporativo'
  },
  en: {
    modalTitle: 'Company Settings',
    modalSubtitle: 'CORPORATE TAX DATA · GENCON EDITOR',
    closeAriaLabel: 'Close settings',
    navAriaLabel: 'Settings',
    tabs: {
      profile: 'Corporate Profile',
      'bank-accounts': 'Bank / IBAN Details',
      contacts: 'Counterparties & Directory'
    },
    roles: {
      agent_pol: 'POL Agent',
      agent_pod: 'POD Agent',
      charterer: 'Charterer',
      owner: 'Shipowner',
      broker: 'Broker'
    },
    fields: {
      company_name: 'Legal Name',
      company_name_profile: 'Legal Name',
      company_name_contact: 'Legal Name',
      nif: 'Tax ID / VAT',
      address_profile: 'Billing Address',
      address_contact: 'Address',
      email: 'Email',
      phone: 'Phone',
      logo_url: 'Corporate Logo URL',
      bank_name: 'Bank Name',
      iban: 'IBAN',
      swift: 'SWIFT / BIC',
      currency: 'Currency',
      beneficiary: 'Beneficiary',
      role: 'Role',
      pic_name: 'Contact Person / PIC'
    },
    panelDescription: 'Select a record to edit it. Changes are applied to the editor dropdowns.',
    emptyRecords: 'No records yet. Add the first one using the form below.',
    newRecord: 'New record',
    saveChanges: 'Save Changes',
    save: 'Save',
    saving: 'Saving…',
    savedSuccess: 'Saved successfully. GENCON dropdowns have been updated.',
    saveError: 'Could not save settings',
    signOut: 'Sign out from company',
    signedOut: 'Signed out.',
    loading: 'Loading company settings…',
    loadError: 'Could not load company settings',
    retry: 'Retry',
    loginDescription: 'Sign in with your account to view and save your company data.',
    loginEmail: 'Email',
    loginPassword: 'Password',
    loginButton: 'Sign in',
    loginError: 'Could not sign in. Please verify your credentials and email confirmation.',
    selectWithoutData: 'Open Company Settings to sign in or retry',
    selectDefault: 'Select from my company…',
    selectNoRecords: 'No records · Company Settings',
    myCompanyPrefix: '⭐ MY COMPANY: ',
    deskSignature: 'Chartering Desk Signature',
    corporateLogo: 'Corporate Logo'
  },
  fr: {
    modalTitle: "Configuration de l'Entreprise",
    modalSubtitle: 'DONNÉES FISCALES DE VOTRE ENTREPRISE · ÉDITEUR GENCON',
    closeAriaLabel: 'Fermer la configuration',
    navAriaLabel: 'Configuration',
    tabs: {
      profile: "Profil d'Entreprise",
      'bank-accounts': 'Coordonnées Bancaires',
      contacts: 'Répertoire des Partenaires'
    },
    roles: {
      agent_pol: 'Agent POL',
      agent_pod: 'Agent POD',
      charterer: 'Affréteur',
      owner: 'Armateur',
      broker: 'Courtier'
    },
    fields: {
      company_name: 'Raison sociale',
      company_name_profile: 'Raison sociale',
      company_name_contact: 'Entreprise',
      nif: 'Numéro TVA / SIREN',
      address_profile: 'Adresse de facturation',
      address_contact: 'Adresse',
      email: 'Email',
      phone: 'Téléphone',
      logo_url: 'URL du logo',
      bank_name: 'Banque',
      iban: 'IBAN',
      swift: 'SWIFT / BIC',
      currency: 'Devise',
      beneficiary: 'Bénéficiaire',
      role: 'Rôle',
      pic_name: 'Personne de contact'
    },
    panelDescription: 'Sélectionnez un enregistrement pour le modifier. Les modifications sont appliquées aux menus déroulants de l’éditeur.',
    emptyRecords: 'Aucun enregistrement pour le moment. Ajoutez le premier avec le formulaire ci-dessous.',
    newRecord: 'Nouvel enregistrement',
    saveChanges: 'Enregistrer les modifications',
    save: 'Enregistrer',
    saving: 'Enregistrement…',
    savedSuccess: 'Configuration enregistrée. Les listes déroulantes GENCON sont mises à jour.',
    saveError: 'Impossible d’enregistrer la configuration',
    signOut: "Se déconnecter de l'entreprise",
    signedOut: 'Session fermée.',
    loading: 'Chargement de la configuration…',
    loadError: 'Impossible de charger la configuration',
    retry: 'Réessayer',
    loginDescription: 'Connectez-vous avec votre compte pour consulter et enregistrer les données de votre entreprise.',
    loginEmail: 'Email',
    loginPassword: 'Mot de passe',
    loginButton: 'Se connecter',
    loginError: 'Échec de connexion. Vérifiez vos identifiants et la confirmation de votre email.',
    selectWithoutData: 'Ouvrir Config. Entreprise pour se connecter ou réessayer',
    selectDefault: 'Sélectionner depuis mon entreprise…',
    selectNoRecords: 'Aucun enregistrement · Config. Entreprise',
    myCompanyPrefix: '⭐ MON ENTREPRISE : ',
    deskSignature: "Signature Desk d'Affrètement",
    corporateLogo: 'Logo de l’Entreprise'
  }
};

export function getActiveLanguage() {
  if (typeof window !== 'undefined' && window.__SEACHARTER_LANG__) {
    const l = String(window.__SEACHARTER_LANG__).toLowerCase().trim();
    if (l.startsWith('en')) return 'en';
    if (l.startsWith('fr')) return 'fr';
    if (l.startsWith('es')) return 'es';
  }
  if (typeof window !== 'undefined' && typeof window.getActiveLanguage === 'function') {
    const l = String(window.getActiveLanguage()).toLowerCase().trim();
    if (l.startsWith('en')) return 'en';
    if (l.startsWith('fr')) return 'fr';
    if (l.startsWith('es')) return 'es';
  }
  if (typeof localStorage !== 'undefined') {
    try {
      const s = localStorage.getItem('seacharter_lang') || localStorage.getItem('rodahmar_lang');
      if (s && String(s).toLowerCase().startsWith('en')) return 'en';
      if (s && String(s).toLowerCase().startsWith('fr')) return 'fr';
      if (s && String(s).toLowerCase().startsWith('es')) return 'es';
    } catch (_) {}
  }
  if (typeof document !== 'undefined' && document.documentElement && document.documentElement.lang) {
    if (document.documentElement.lang.toLowerCase().startsWith('en')) return 'en';
    if (document.documentElement.lang.toLowerCase().startsWith('fr')) return 'fr';
  }
  return 'es';
}

function getI18n(lang = getActiveLanguage()) {
  return TENANT_SETTINGS_I18N[lang] || TENANT_SETTINGS_I18N.es;
}

export function getDefinitions(lang = getActiveLanguage()) {
  const t = getI18n(lang);
  return {
    profile: {
      title: t.tabs.profile,
      fields: {
        company_name: t.fields.company_name_profile || t.fields.company_name,
        nif: t.fields.nif,
        address: t.fields.address_profile,
        email: t.fields.email,
        phone: t.fields.phone,
        logo_url: t.fields.logo_url
      }
    },
    'bank-accounts': {
      title: t.tabs['bank-accounts'],
      fields: {
        bank_name: t.fields.bank_name,
        iban: t.fields.iban,
        swift: t.fields.swift,
        currency: t.fields.currency,
        beneficiary: t.fields.beneficiary
      }
    },
    contacts: {
      title: t.tabs.contacts,
      fields: {
        role: t.fields.role,
        company_name: t.fields.company_name_contact || t.fields.company_name,
        address: t.fields.address_contact,
        email: t.fields.email,
        pic_name: t.fields.pic_name
      }
    }
  };
}

const roles = TENANT_SETTINGS_I18N.es.roles;
const definitions = getDefinitions('es');

let data = null, active = 'profile', editing = null, busy = false, generation = 0;
const modal = document.createElement('dialog');
modal.id = 'company-settings';
modal.setAttribute('data-allow-charterer-60', 'true');
modal.className = 'bg-white border border-slate-200 rounded-xl text-slate-800';
modal.setAttribute('aria-labelledby', 'company-settings-title');
modal.innerHTML = `<header style="display:flex;align-items:center;justify-content:space-between;width:100%;background:linear-gradient(135deg,#082538 0%,#0e3a53 100%) !important;padding:16px 24px;border-bottom:1px solid rgba(255,255,255,0.12);"><div><h2 id="company-settings-title" style="color:#ffffff !important;font-weight:700;text-transform:uppercase;margin:0;font-size:16px;">Configuración de Empresa</h2><p class="settings-description" style="color:#cbd5e1 !important;font-size:11px;font-weight:600;text-transform:uppercase;margin:4px 0 0 0;">DATOS FISCALES DE TU EMPRESA · EDITOR GENCON</p></div><button type="button" data-close aria-label="Cerrar configuración" style="margin-left:auto;flex-shrink:0;width:32px;height:32px;display:inline-flex;align-items:center;justify-content:center;border-radius:8px;background:rgba(255,255,255,0.10) !important;border:1px solid rgba(255,255,255,0.22) !important;color:#ffffff !important;font-size:18px;cursor:pointer;">✕</button></header><nav role="tablist" aria-label="Configuración"></nav><div class="settings-content"><p id="settings-message" role="status" aria-live="polite"></p><div id="settings-body"></div></div>`;
document.body.append(modal);
const body = modal.querySelector('#settings-body');
const message = modal.querySelector('#settings-message');
function notify(text, error = false) { message.textContent = text; message.setAttribute('role', error ? 'alert' : 'status'); }
modal.querySelector('[data-close]').onclick = () => modal.close();
modal.addEventListener('click', e => { if (e.target === modal && (e.clientX < modal.getBoundingClientRect().left || e.clientX > modal.getBoundingClientRect().right || e.clientY < modal.getBoundingClientRect().top || e.clientY > modal.getBoundingClientRect().bottom)) modal.close(); });

async function api(path = '', method = 'GET', values) {
  // await getUser(); // BYPASS IDENTITY: el backend utiliza dev-tenant-bypass.
  const response = await fetch(`/api/settings${path}`, { method, credentials: 'same-origin', cache: 'no-store', headers: values ? { 'Content-Type': 'application/json' } : {}, body: values ? JSON.stringify(values) : undefined });
  const result = await response.json();
  if (!response.ok) {
    const t = getI18n();
    const error = new Error(result.error || t.loadError);
    error.status = response.status;
    throw error;
  }
  return result;
}

export function updateSelectors() {
  const t = getI18n();
  for (const select of document.querySelectorAll('[data-tenant-select]')) {
    const kind = select.dataset.tenantSelect;
    const hasProfile = kind !== 'bank-accounts' && Boolean(data?.profile?.company_name);
    const records = kind === 'bank-accounts' ? data?.['bank-accounts'] || [] : (data?.contacts || []).filter(c => c.role === kind);
    const previous = select.value;
    select.replaceChildren(new Option(!data ? t.selectWithoutData : records.length || hasProfile ? t.selectDefault : t.selectNoRecords, ''));
    if (hasProfile) {
      select.add(new Option(`${t.myCompanyPrefix}${data.profile.company_name}`, 'MY_PROFILE'));
    }
    for (const row of records) select.add(new Option(kind === 'bank-accounts' ? `${row.bank_name} · ${row.currency} · ${row.iban.slice(-4)}` : row.company_name, row.id));
    select.value = (hasProfile && previous === 'MY_PROFILE') || records.some(row => row.id === previous) ? previous : '';
  }
}

async function refresh() {
  const version = ++generation;
  const result = await api();
  if (version !== generation) return false;
  data = result; updateSelectors(); return true;
}

function renderLogin() {
  const t = getI18n();
  modal.querySelector('nav').replaceChildren();
  body.innerHTML = `<p class="settings-description">${t.loginDescription}</p><form id="settings-login"><div class="settings-grid"><label>${t.loginEmail}<input name="email" type="email" autocomplete="username" required></label><label>${t.loginPassword}<input name="password" type="password" autocomplete="current-password" required></label></div><button class="settings-save bg-emerald-600 hover:bg-emerald-700 text-white">${t.loginButton}</button></form>`;
  body.querySelector('form').onsubmit = async e => {
    e.preventDefault(); const form = e.currentTarget; const button = form.querySelector('button'); button.disabled = true;
    try { const values = new FormData(form); await login(values.get('email'), values.get('password')); form.reset(); await load(); }
    catch { notify(t.loginError, true); }
    finally { button.disabled = false; }
  };
}

export function applyTenantSettingsLanguage(targetLang) {
  const lang = targetLang || getActiveLanguage();
  const t = getI18n(lang);
  const currentDefs = getDefinitions(lang);

  // 1. Header elements
  const titleEl = modal.querySelector('#company-settings-title');
  if (titleEl) {
    const icon = titleEl.querySelector('i');
    titleEl.textContent = t.modalTitle;
    if (icon) titleEl.prepend(icon, ' ');
  }
  const subtitleEl = modal.querySelector('header .settings-description');
  if (subtitleEl) {
    subtitleEl.textContent = t.modalSubtitle;
  }
  const closeBtn = modal.querySelector('[data-close]');
  if (closeBtn) {
    closeBtn.setAttribute('aria-label', t.closeAriaLabel);
  }

  // 2. Nav tabs
  const nav = modal.querySelector('nav');
  if (nav) {
    nav.setAttribute('aria-label', t.navAriaLabel);
    for (const [key, tabTitle] of Object.entries(t.tabs)) {
      const tabBtn = nav.querySelector(`#settings-tab-${key}`);
      if (tabBtn) {
        const icon = tabBtn.querySelector('i');
        tabBtn.textContent = tabTitle;
        if (icon) tabBtn.prepend(icon, ' ');
      }
    }
  }

  // 3. Panel description
  const descEl = modal.querySelector('#settings-panel > .settings-description');
  if (descEl) {
    descEl.textContent = t.panelDescription;
  }

  // 4. Records list (if bank-accounts or contacts)
  const list = modal.querySelector('.settings-records');
  if (list && data && data[active]) {
    const recordButtons = list.querySelectorAll('button');
    data[active].forEach((record, index) => {
      const btn = recordButtons[index];
      if (btn) {
        const roleLabel = t.roles[record.role] || record.role;
        btn.textContent = active === 'contacts' ? `${record.company_name} · ${roleLabel}` : `${record.bank_name} · ${record.currency} · …${record.iban.slice(-4)}`;
      }
    });
    const emptyP = list.querySelector('p');
    if (emptyP && !data[active].length) {
      emptyP.textContent = t.emptyRecords;
    }
  }

  // 5. New record button
  const addBtn = modal.querySelector('#settings-panel > button[data-role="add-record"]');
  if (addBtn) {
    const icon = addBtn.querySelector('i');
    addBtn.textContent = t.newRecord;
    if (icon) addBtn.prepend(icon, ' ');
  }

  // 6. Form labels and inputs (values preserved untouched)
  const form = modal.querySelector('form:not(#settings-login)');
  if (form) {
    const activeFields = currentDefs[active]?.fields || {};
    const labels = form.querySelectorAll('.settings-grid > label');
    for (const label of labels) {
      const input = label.querySelector('input, select, textarea');
      if (!input) continue;
      const fieldName = input.name;
      const newLabelText = activeFields[fieldName];
      if (newLabelText) {
        const icon = label.querySelector('i');
        label.childNodes.forEach(node => {
          if (node.nodeType === 3) node.textContent = '';
        });
        label.insertBefore(document.createTextNode(newLabelText), label.firstChild);
        if (icon) label.prepend(icon, ' ');
      }
      if (fieldName === 'role' && input.tagName === 'SELECT') {
        for (const opt of input.options) {
          if (t.roles[opt.value]) opt.textContent = t.roles[opt.value];
        }
      }
    }

    const saveBtn = form.querySelector('.settings-save');
    if (saveBtn) {
      const icon = saveBtn.querySelector('i');
      saveBtn.textContent = editing ? t.saveChanges : t.save;
      if (icon) saveBtn.prepend(icon, ' ');
    }
  }

  // 7. Signout button
  const signoutBtn = modal.querySelector('.settings-signout');
  if (signoutBtn) {
    const icon = signoutBtn.querySelector('i');
    signoutBtn.textContent = t.signOut;
    if (icon) signoutBtn.prepend(icon, ' ');
  }

  // 8. Login form if present
  const loginForm = modal.querySelector('#settings-login');
  if (loginForm) {
    const loginDesc = modal.querySelector('#settings-body > .settings-description');
    if (loginDesc) loginDesc.textContent = t.loginDescription;
    const loginLabels = loginForm.querySelectorAll('.settings-grid > label');
    if (loginLabels[0]) {
      loginLabels[0].childNodes.forEach(n => { if (n.nodeType === 3) n.textContent = ''; });
      loginLabels[0].insertBefore(document.createTextNode(t.loginEmail), loginLabels[0].firstChild);
    }
    if (loginLabels[1]) {
      loginLabels[1].childNodes.forEach(n => { if (n.nodeType === 3) n.textContent = ''; });
      loginLabels[1].insertBefore(document.createTextNode(t.loginPassword), loginLabels[1].firstChild);
    }
    const loginBtn = loginForm.querySelector('.settings-save');
    if (loginBtn) loginBtn.textContent = t.loginButton;
  }

  updateSelectors();
}

function render() {
  const lang = getActiveLanguage();
  const t = getI18n(lang);
  const currentDefs = getDefinitions(lang);

  // Sync header texts
  const titleEl = modal.querySelector('#company-settings-title');
  if (titleEl) {
    const icon = titleEl.querySelector('i');
    titleEl.textContent = t.modalTitle;
    if (icon) titleEl.prepend(icon, ' ');
  }
  const subtitleEl = modal.querySelector('header .settings-description');
  if (subtitleEl) subtitleEl.textContent = t.modalSubtitle;
  const closeBtn = modal.querySelector('[data-close]');
  if (closeBtn) closeBtn.setAttribute('aria-label', t.closeAriaLabel);

  const nav = modal.querySelector('nav');
  nav.setAttribute('aria-label', t.navAriaLabel);
  nav.replaceChildren();
  for (const [key, def] of Object.entries(currentDefs)) {
    const button = document.createElement('button');
    button.type = 'button';
    button.role = 'tab';
    button.id = `settings-tab-${key}`;
    button.setAttribute('aria-controls', 'settings-panel');
    button.setAttribute('aria-selected', String(active === key));
    button.textContent = def.title;
    button.onclick = () => { if (!busy) { active = key; editing = null; notify(''); render(); } };
    nav.append(button);
  }
  body.replaceChildren();
  const panel = document.createElement('section');
  panel.id = 'settings-panel';
  panel.role = 'tabpanel';
  panel.setAttribute('aria-labelledby', `settings-tab-${active}`);
  body.append(panel);

  const description = document.createElement('p');
  description.className = 'settings-description';
  description.textContent = t.panelDescription;
  panel.append(description);

  if (active !== 'profile') {
    const list = document.createElement('div');
    list.className = 'settings-records';
    for (const record of data[active]) {
      const button = document.createElement('button');
      button.type = 'button';
      const roleLabel = t.roles[record.role] || record.role;
      button.textContent = active === 'contacts' ? `${record.company_name} · ${roleLabel}` : `${record.bank_name} · ${record.currency} · …${record.iban.slice(-4)}`;
      button.onclick = () => { if (!busy) { editing = record; render(); } };
      list.append(button);
    }
    if (!data[active].length) {
      const empty = document.createElement('p');
      empty.textContent = t.emptyRecords;
      list.append(empty);
    }
    panel.append(list);
    const add = document.createElement('button');
    add.type = 'button';
    add.setAttribute('data-role', 'add-record');
    add.textContent = t.newRecord;
    add.onclick = () => { if (!busy) { editing = null; render(); } };
    panel.append(add);
  }

  const form = document.createElement('form');
  const grid = document.createElement('div');
  grid.className = 'settings-grid';
  const record = active === 'profile' ? data.profile || {} : editing || {};
  for (const [key, labelText] of Object.entries(currentDefs[active].fields)) {
    const label = document.createElement('label');
    label.textContent = labelText;
    const input = document.createElement(key === 'role' ? 'select' : key === 'address' ? 'textarea' : 'input');
    input.name = key;
    if (key === 'role') {
      for (const [value, title] of Object.entries(t.roles)) input.add(new Option(title, value));
    } else if (input.tagName === 'INPUT') {
      input.type = key === 'email' ? 'email' : key === 'logo_url' ? 'url' : 'text';
    }
    input.value = record[key] || (key === 'currency' ? 'EUR' : key === 'role' ? 'agent_pol' : '');
    input.required = ['company_name', 'bank_name', 'iban', 'beneficiary', 'currency'].includes(key);
    input.maxLength = 2000;
    if (key === 'currency') { input.maxLength = 3; input.pattern = '[A-Z]{3}'; }
    label.append(input);
    grid.append(label);
  }
  form.append(grid);

  const save = document.createElement('button');
  save.type = 'submit';
  save.className = 'settings-save bg-emerald-600 hover:bg-emerald-700 text-white';
  save.textContent = editing ? t.saveChanges : t.save;
  form.append(save);
  panel.append(form);

  form.onsubmit = async e => {
    e.preventDefault();
    if (busy) return;
    busy = true;
    save.disabled = true;
    const currentT = getI18n();
    notify(currentT.saving);
    try {
      const values = Object.fromEntries(new FormData(form));
      await api(`/${active}${editing ? `/${editing.id}` : ''}`, active === 'profile' || editing ? 'PUT' : 'POST', values);
      if (await refresh()) {
        editing = null;
        render();
        notify(currentT.savedSuccess);
      }
    } catch (error) {
      notify(error.message || currentT.saveError, true);
    } finally {
      busy = false;
      save.disabled = false;
    }
  };

  const signout = document.createElement('button');
  signout.type = 'button';
  signout.className = 'settings-signout';
  signout.textContent = t.signOut;
  signout.style.marginTop = '20px';
  signout.onclick = async () => {
    if (busy) return;
    if (typeof window.performDirectLogout === 'function') {
      await window.performDirectLogout();
    } else {
      await logout();
      data = null;
      generation++;
      updateSelectors();
      renderLogin();
      notify(getI18n().signedOut);
    }
  };
  panel.append(signout);
}

async function load() {
  const t = getI18n();
  notify(t.loading);
  body.replaceChildren();
  // BYPASS ACTIVO: leer datos reales del tenant dev-tenant-bypass, sin datos demo locales.
  try {
    if (await refresh()) {
      editing = null;
      render();
      notify('');
    }
  } catch (error) {
    if (error.status === 401) {
      data = null;
      updateSelectors();
      renderLogin();
      notify('');
    } else {
      notify(error.message || t.loadError, true);
      const retry = document.createElement('button');
      retry.textContent = t.retry;
      retry.onclick = load;
      body.append(retry);
    }
  }
}

document.getElementById('company-settings-open')?.addEventListener('click', () => {
  window.closeMobileSessionMenu?.();
  applyTenantSettingsLanguage();
  modal.showModal();
  load();
});

if (typeof window !== 'undefined') {
  window.addEventListener('language:change', e => {
    applyTenantSettingsLanguage(e?.detail?.lang);
  });
  window.addEventListener('storage', e => {
    if (e.key === 'seacharter_lang' || e.key === 'rodahmar_lang') {
      applyTenantSettingsLanguage();
    }
  });
}

document.addEventListener('change', e => {
  const select = e.target.closest('[data-tenant-select]'); if (!select || !data || !select.value) return;
  const kind = select.dataset.tenantSelect;
  let row;
  if (select.value === 'MY_PROFILE') {
    row = data.profile;
  } else {
    row = (kind === 'bank-accounts' ? data['bank-accounts'] : data.contacts).find(r => r.id === select.value);
  }
  if (!row) return;
  const set = (id, value) => { const element = document.getElementById(id); if (element) element.value = value; };
  if (kind === 'bank-accounts') set('gc-bank', `Banking details: ${row.bank_name}\nIBAN: ${row.iban}\nSWIFT: ${row.swift}\nBEN: ${row.beneficiary}`);
  else if (kind === 'owner' || kind === 'charterer') { const prefix = kind === 'owner' ? 'gc-owner' : 'gc-chart'; set(`${prefix}-name`, row.company_name); set(`${prefix}-addr`, row.address); }
  else set(kind === 'agent_pol' ? 'gc-agent-load' : 'gc-agent-disch', [row.company_name, row.address, row.email, row.pic_name].filter(Boolean).join('\n'));
  window.syncGencon?.();
});
onAuthChange(() => { data = null; generation++; updateSelectors(); if (modal.open && !busy) load(); else refresh().catch(() => {}); });
refresh().catch(() => { data = null; updateSelectors(); });
document.addEventListener('click', e => { if (e.target.closest('[onclick*="gencon"]') && !modal.open) refresh().catch(() => { data = null; updateSelectors(); }); });
