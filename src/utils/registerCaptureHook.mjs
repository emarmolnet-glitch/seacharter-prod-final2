/**
 * SeaCharter Core PRO - Muro Bloqueante de Registro / Login
 * Gestiona /?register=1&role=...&email=...&ref=...&company=...
 * Bloquea estrictamente el acceso en modo libre a usuarios no autenticados.
 */

import {
  parseRegisterInviteParams,
  cleanRegisterUrlParams,
  sanitizeRole,
  sanitizeEmail,
  sanitizeRef,
  sanitizeCompany
} from './registerInviteParams.mjs';

/**
 * Determina si el usuario actual cuenta con una sesión autenticada válida.
 */
export function isUserAuthenticated() {
  if (typeof window === 'undefined') return false;
  try {
    if (sessionStorage.getItem('seacharter_authenticated') === 'true' ||
        localStorage.getItem('seacharter_authenticated') === 'true') {
      return true;
    }
    const userId = sessionStorage.getItem('seacharter_user_id') || localStorage.getItem('seacharter_user_id');
    const isGuest = sessionStorage.getItem('seacharter_is_broker_guest') === 'true' || window.__seacharter_is_broker_guest === true;
    if (userId && !isGuest) {
      return true;
    }
  } catch (_) {}
  return false;
}

/**
 * Activa el escudo bloqueante de CSS para ocultar el workspace de SeaCharter.
 */
export function activateRegisterGate() {
  if (typeof document === 'undefined') return;
  try {
    document.documentElement?.classList?.add('seacharter-register-gate-active');
    document.body?.classList?.add('seacharter-register-gate-active');

    if (document.head) {
      let style = document.getElementById('seacharter-gate-shield');
      if (!style) {
        style = document.createElement('style');
        style.id = 'seacharter-gate-shield';
        document.head.appendChild(style);
      } else {
        document.head.appendChild(style);
      }
      style.textContent = `
        html.seacharter-register-gate-active,
        body.seacharter-register-gate-active {
          overflow: hidden !important;
          height: 100vh !important;
        }
        body.seacharter-register-gate-active > *:not(#seacharter-register-modal),
        html.seacharter-register-gate-active body > *:not(#seacharter-register-modal) {
          display: none !important;
          visibility: hidden !important;
          pointer-events: none !important;
        }
        .seacharter-register-gate-active .seacharter-core-pro-app,
        .seacharter-register-gate-active #sidebar-main,
        .seacharter-register-gate-active .app-header,
        .seacharter-register-gate-active #main-container,
        .seacharter-register-gate-active #view-owner,
        .seacharter-register-gate-active #view-shipper,
        .seacharter-register-gate-active #view-broker,
        .seacharter-register-gate-active #global-view-mode-switch,
        .seacharter-register-gate-active #superadmin-role-switcher {
          display: none !important;
          visibility: hidden !important;
          pointer-events: none !important;
        }
        #seacharter-register-modal {
          background: radial-gradient(circle at top, #0f172a 0%, #020617 100%) !important;
          position: fixed !important;
          inset: 0 !important;
          z-index: 99999 !important;
          display: flex !important;
          flex-direction: column !important;
          align-items: stretch !important;
          justify-content: space-between !important;
          overflow-y: auto !important;
          padding: 0 !important;
          margin: 0 !important;
          width: 100vw !important;
          min-height: 100vh !important;
          box-sizing: border-box !important;
        }
        #seacharter-register-modal.hidden {
          display: none !important;
        }
        #seacharter-register-modal #seacharter-modal-corporate-header {
          background-color: #0B1F3A !important;
          border-bottom: 1px solid #1E293B !important;
          height: 56px !important;
          min-height: 56px !important;
          max-height: 56px !important;
          width: 100% !important;
          margin: 0 !important;
          border-radius: 0 !important;
          box-sizing: border-box !important;
        }
        #seacharter-register-modal #seacharter-modal-corporate-footer {
          background-color: #0B1F3A !important;
          border-top: 1px solid #1E293B !important;
          width: 100% !important;
          margin: 0 !important;
          border-radius: 0 !important;
          box-sizing: border-box !important;
        }
        #seacharter-register-modal #seacharter-register-modal-title {
          color: #ffffff !important;
          font-size: 1rem !important;
          font-weight: 700 !important;
          letter-spacing: -0.01em !important;
        }
        #seacharter-register-modal #register-submit-btn,
        #seacharter-register-modal #login-submit-btn {
          background-color: #4f46e5 !important;
          background-image: none !important;
          color: #ffffff !important;
          -webkit-text-fill-color: #ffffff !important;
          font-weight: 700 !important;
          border: none !important;
          border-radius: 0.75rem !important;
          padding: 0.65rem 1rem !important;
          cursor: pointer !important;
          box-shadow: 0 4px 6px -1px rgba(0, 0, 0, 0.1), 0 2px 4px -2px rgba(0, 0, 0, 0.1) !important;
          transition: background-color 0.15s ease-in-out !important;
        }
        #seacharter-register-modal #register-submit-btn:hover,
        #seacharter-register-modal #login-submit-btn:hover {
          background-color: #4338ca !important;
          background-image: none !important;
          color: #ffffff !important;
        }
        #seacharter-register-modal #switch-to-login-link,
        #seacharter-register-modal #switch-to-register-link {
          background: transparent !important;
          background-color: transparent !important;
          background-image: none !important;
          border: none !important;
          color: #4f46e5 !important;
          -webkit-text-fill-color: #4f46e5 !important;
          text-decoration: underline !important;
          cursor: pointer !important;
          font-weight: 700 !important;
          font-size: 0.75rem !important;
          padding: 0.25rem 0.5rem !important;
          box-shadow: none !important;
        }
        #seacharter-register-modal #tab-btn-register,
        #seacharter-register-modal #tab-btn-login {
          background: transparent !important;
          background-color: transparent !important;
          background-image: none !important;
          border-top: none !important;
          border-left: none !important;
          border-right: none !important;
          border-bottom: 2px solid transparent !important;
          color: #475569 !important;
          -webkit-text-fill-color: #475569 !important;
          cursor: pointer !important;
          font-weight: 700 !important;
          font-size: 0.75rem !important;
          padding: 0.65rem 0.75rem !important;
          box-shadow: none !important;
        }
        #seacharter-register-modal #tab-btn-register.tab-active,
        #seacharter-register-modal #tab-btn-login.tab-active {
          background-color: #ffffff !important;
          background-image: none !important;
          color: #4f46e5 !important;
          -webkit-text-fill-color: #4f46e5 !important;
          border-bottom: 2px solid #4f46e5 !important;
        }

        @media (max-width: 767px) {
          #seacharter-register-modal main {
            padding: 12px !important;
            align-items: center !important;
          }
          #seacharter-register-modal main > div {
            width: calc(100vw - 24px) !important;
            max-width: 420px !important;
            max-height: 90dvh !important;
            overflow-y: auto !important;
            -webkit-overflow-scrolling: touch !important;
          }
          #seacharter-register-modal input,
          #seacharter-register-modal select,
          #seacharter-register-modal textarea {
            font-size: 16px !important;
          }
          #seacharter-register-modal #register-submit-btn,
          #seacharter-register-modal #login-submit-btn {
            min-height: 42px !important;
            display: flex !important;
            align-items: center !important;
            justify-content: center !important;
          }
        }
      `;
    }
  } catch (err) {
    console.warn('[registerCaptureHook] Note activating register gate:', err);
  }
}

/**
 * Desactiva el escudo bloqueante de CSS.
 */
export function deactivateRegisterGate() {
  if (typeof document === 'undefined') return;
  try {
    document.documentElement?.classList?.remove('seacharter-register-gate-active');
    document.body?.classList?.remove('seacharter-register-gate-active');
    const shield = document.getElementById('seacharter-gate-shield');
    if (shield) shield.remove();
  } catch (_) {}

  if (typeof window !== 'undefined' && typeof window.dispatchEvent === 'function') {
    try {
      window.dispatchEvent(new CustomEvent('seacharter:register-gate-changed', { detail: { active: false } }));
    } catch (_) {}
  }
}

/**
 * Muestra un aviso cuando el usuario ya tiene sesión activa y no requiere muro de registro.
 */
export function showAlreadyLoggedInNotice(params = {}) {
  if (typeof document === 'undefined') return;
  let notice = document.getElementById('seacharter-already-authenticated-banner');
  if (notice) return;

  notice = document.createElement('div');
  notice.id = 'seacharter-already-authenticated-banner';
  notice.className = 'fixed top-4 left-1/2 -translate-x-1/2 z-[99999] max-w-xl w-[92%] p-3.5 rounded-xl bg-slate-900/95 border border-amber-400/60 shadow-2xl text-white text-xs animate-in fade-in slide-in-from-top-4 flex items-start justify-between gap-3';
  notice.innerHTML = `
    <div class="flex items-start gap-2.5">
      <span class="text-amber-400 text-base leading-none shrink-0 mt-0.5">⚠️</span>
      <div class="space-y-0.5">
        <p class="font-bold text-slate-100">Sesión iniciada en este navegador</p>
        <p class="text-[11px] text-slate-300 leading-relaxed">
          Ya dispones de una sesión activa en SeaCharter Core PRO. Para registrar una nueva cuenta${params.role ? ` con perfil ${params.role}` : ''}, por favor cierra tu sesión actual o abre el enlace en una ventana de incógnito.
        </p>
      </div>
    </div>
    <button type="button" class="text-slate-400 hover:text-white p-1 text-sm font-bold cursor-pointer leading-none" onclick="this.closest('#seacharter-already-authenticated-banner').remove()">&times;</button>
  `;
  document.body.appendChild(notice);
  setTimeout(() => {
    try { notice?.remove(); } catch (_) {}
  }, 10000);
}

/**
 * Redirige al portal correspondiente al rol especificado y aplica los candados de rol.
 */
export function navigateToRolePortal(role, explicitPlanTier, explicitOrgType) {
  if (typeof window === 'undefined') return;
  const rawRole = String(role || '').trim().toUpperCase();
  const targetRole = sanitizeRole(role);
  const effectivePlanTier = String(
    explicitPlanTier ||
    window.__seacharter_plan_tier ||
    (typeof sessionStorage !== 'undefined' ? sessionStorage.getItem('seacharter_plan_tier') : '') ||
    (typeof localStorage !== 'undefined' ? localStorage.getItem('seacharter_plan_tier') : '') ||
    ''
  ).trim().toUpperCase();
  const effectiveOrgType = String(
    explicitOrgType ||
    (typeof sessionStorage !== 'undefined' ? sessionStorage.getItem('seacharter_org_type') : '') ||
    (typeof localStorage !== 'undefined' ? localStorage.getItem('seacharter_org_type') : '') ||
    ''
  ).trim().toUpperCase();

  try {
    if (targetRole === 'OWNER') {
      try {
        sessionStorage.setItem('seacharter_access_mode', 'FULL');
        localStorage.setItem('seacharter_access_mode', 'FULL');
        sessionStorage.removeItem('seacharter_charterer_60');
        localStorage.removeItem('seacharter_charterer_60');
        sessionStorage.setItem('seacharter_account_role', 'owner');
        localStorage.setItem('seacharter_account_role', 'owner');
        sessionStorage.setItem('seacharter_user_role', 'OWNER');
        localStorage.setItem('seacharter_user_role', 'OWNER');
        sessionStorage.setItem('seacharter_subscription_status', 'TRIAL');
        localStorage.setItem('seacharter_subscription_status', 'TRIAL');
        sessionStorage.setItem('seacharter_trial_days', '15');
        localStorage.setItem('seacharter_trial_days', '15');
        document.body?.classList?.remove('mode-charterer-60');
      } catch (_) {}

      if (typeof window.setCharterer60Mode === 'function') window.setCharterer60Mode(false);
      if (typeof window.setAccountRoleLock === 'function') window.setAccountRoleLock('owner');
      if (typeof window.setGlobalViewMode === 'function') window.setGlobalViewMode('owner');

      if (typeof window.switchTab === 'function') window.switchTab('OWNER');
      if (typeof window.applyRoleAndPlanRestrictions === 'function') window.applyRoleAndPlanRestrictions();
    } else if (rawRole === 'AGENT' || rawRole === 'PORT_AGENT' || targetRole === 'AGENT' || targetRole === 'CHARTERER') {
      const isAgent = rawRole === 'AGENT' || rawRole === 'PORT_AGENT' || targetRole === 'AGENT' || effectiveOrgType === 'AGENT' || effectiveOrgType === 'PORT_AGENT';
      const isChartererPro = !isAgent && targetRole === 'CHARTERER' && effectivePlanTier === 'CHARTERER_PRO';

      if (isChartererPro) {
        // Cargador PRO (350€/mes): Acceso total sin restricciones de paywall
        if (typeof window.setAccountRoleLock === 'function') window.setAccountRoleLock('charterer');
        if (typeof window.setCharterer60Mode === 'function') window.setCharterer60Mode(false);
        if (typeof window.setGlobalViewMode === 'function') window.setGlobalViewMode('charterer');

        try {
          sessionStorage.setItem('seacharter_plan_tier', 'CHARTERER_PRO');
          localStorage.setItem('seacharter_plan_tier', 'CHARTERER_PRO');
          sessionStorage.setItem('seacharter_charterer_plan', 'PRO');
          localStorage.setItem('seacharter_charterer_plan', 'PRO');
          sessionStorage.setItem('seacharter_access_mode', 'FULL');
          localStorage.setItem('seacharter_access_mode', 'FULL');
          sessionStorage.setItem('seacharter_account_role', 'charterer');
          localStorage.setItem('seacharter_account_role', 'charterer');
          sessionStorage.setItem('seacharter_user_role', 'CHARTERER');
          localStorage.setItem('seacharter_user_role', 'CHARTERER');
          window.__seacharter_plan_tier = 'CHARTERER_PRO';
          window.__seacharter_charterer_plan = 'PRO';

          const p60ResidualKeys = [
            'seacharter_charterer_60',
            'seacharter_plan_60',
            'seacharter_access_mode_60',
            'seacharter_superadmin_explicit_plan60'
          ];
          for (const k of p60ResidualKeys) {
            sessionStorage.removeItem(k);
            localStorage.removeItem(k);
          }
          document.body?.classList?.remove('mode-charterer-60');
        } catch (_) {}

        if (typeof window.syncChartererPlanState === 'function') {
          window.syncChartererPlanState('CHARTERER_PRO', 'CHARTERER', explicitOrgType || 'CHARTERER');
        }

        const switcher = document.getElementById('global-view-mode-switch');
        if (switcher) {
          switcher.style.setProperty('display', 'none', 'important');
          switcher.classList.add('hidden');
        }
        const superSwitcher = document.getElementById('superadmin-role-switcher');
        if (superSwitcher) {
          superSwitcher.style.setProperty('display', 'none', 'important');
          superSwitcher.classList.add('hidden');
        }

        if (typeof window.switchTab === 'function') window.switchTab('SHIPPER');
        if (typeof window.applyRoleAndPlanRestrictions === 'function') window.applyRoleAndPlanRestrictions();
      } else {
        // Consignatarios, Agentes Portuarios y Cargadores en Trial/Básico quedan estrictamente anclados en Modo Cargador 60€
        if (typeof window.setAccountRoleLock === 'function') window.setAccountRoleLock('charterer');
        if (typeof window.setCharterer60Mode === 'function') window.setCharterer60Mode(true);
        if (typeof window.setGlobalViewMode === 'function') window.setGlobalViewMode('charterer');

        try {
          sessionStorage.setItem('seacharter_access_mode', 'CHARTERER_60');
          localStorage.setItem('seacharter_access_mode', 'CHARTERER_60');
          sessionStorage.setItem('seacharter_account_role', 'charterer');
          localStorage.setItem('seacharter_account_role', 'charterer');
          sessionStorage.setItem('seacharter_charterer_plan', 'BASIC');
          localStorage.setItem('seacharter_charterer_plan', 'BASIC');
          sessionStorage.setItem('seacharter_user_role', rawRole || targetRole);
          localStorage.setItem('seacharter_user_role', rawRole || targetRole);
          window.__seacharter_charterer_plan = 'BASIC';
          document.body?.classList?.add('mode-charterer-60');
        } catch (_) {}

        // Asegurar ocultación inmediata del conmutador OWN / CHR / BRK y menú superadmin
        const switcher = document.getElementById('global-view-mode-switch');
        if (switcher) {
          switcher.style.setProperty('display', 'none', 'important');
          switcher.classList.add('hidden');
        }
        const superSwitcher = document.getElementById('superadmin-role-switcher');
        if (superSwitcher) {
          superSwitcher.style.setProperty('display', 'none', 'important');
          superSwitcher.classList.add('hidden');
        }

        if (typeof window.switchTab === 'function') window.switchTab('SHIPPER');
        if (typeof window.applyRoleAndPlanRestrictions === 'function') window.applyRoleAndPlanRestrictions();
      }
    } else if (targetRole === 'SUPER_ADMIN' || rawRole === 'SUPER_ADMIN' || rawRole === 'ADMIN') {
      if (typeof window.setCharterer60Mode === 'function') window.setCharterer60Mode(false);
      if (typeof window.setAccountRoleLock === 'function') window.setAccountRoleLock('super_admin');
      try {
        sessionStorage.setItem('seacharter_is_superadmin', 'true');
        sessionStorage.setItem('seacharter_access_mode', 'FULL');
        localStorage.setItem('seacharter_access_mode', 'FULL');
        document.body?.classList?.remove('mode-charterer-60');
      } catch (_) {}
      if (typeof window.applyRoleAndPlanRestrictions === 'function') window.applyRoleAndPlanRestrictions();
    } else {
      // BROKER
      if (typeof window.setCharterer60Mode === 'function') window.setCharterer60Mode(false);
      if (typeof window.setAccountRoleLock === 'function') window.setAccountRoleLock('broker');
      if (typeof window.setGlobalViewMode === 'function') window.setGlobalViewMode('broker');

      try {
        sessionStorage.setItem('seacharter_access_mode', 'FULL');
        localStorage.setItem('seacharter_access_mode', 'FULL');
        sessionStorage.setItem('seacharter_account_role', 'broker');
        localStorage.setItem('seacharter_account_role', 'broker');
        sessionStorage.setItem('seacharter_user_role', 'BROKER');
        localStorage.setItem('seacharter_user_role', 'BROKER');
        document.body?.classList?.remove('mode-charterer-60');
      } catch (_) {}

      if (typeof window.switchTab === 'function') window.switchTab('BROKER');
      if (typeof window.applyRoleAndPlanRestrictions === 'function') window.applyRoleAndPlanRestrictions();
    }
  } catch (err) {
    console.warn('[registerCaptureHook] Error navigating to role portal:', err);
  }
}

/**
 * Conmuta entre la pestaña de Registro y la de Login en el muro.
 */
export function switchAuthTab(targetTab) {
  const isRegister = targetTab === 'register';

  const modal = document.getElementById('seacharter-register-modal');
  const getEl = (sel) => (typeof modal?.querySelector === 'function' ? modal.querySelector(sel) : null) || (typeof document?.getElementById === 'function' ? document.getElementById(sel.replace(/^#/, '')) : null);

  const regForm = getEl('#seacharter-register-form');
  const loginForm = getEl('#seacharter-login-form');
  const tabRegBtn = getEl('#tab-btn-register');
  const tabLoginBtn = getEl('#tab-btn-login');

  if (regForm && loginForm) {
    if (isRegister) {
      regForm.classList.remove('hidden');
      loginForm.classList.add('hidden');
      if (tabRegBtn) {
        tabRegBtn.className = 'flex-1 py-2.5 px-3 text-center border-b-2 border-indigo-600 text-indigo-700 bg-white transition cursor-pointer font-bold tab-active';
        if (typeof tabRegBtn.style?.setProperty === 'function') {
          tabRegBtn.style.setProperty('background-color', '#ffffff', 'important');
          tabRegBtn.style.setProperty('color', '#4f46e5', 'important');
          tabRegBtn.style.setProperty('border-bottom', '2px solid #4f46e5', 'important');
        } else if (tabRegBtn.style) {
          tabRegBtn.style.backgroundColor = '#ffffff';
          tabRegBtn.style.color = '#4f46e5';
          tabRegBtn.style.borderBottom = '2px solid #4f46e5';
        }
      }
      if (tabLoginBtn) {
        tabLoginBtn.className = 'flex-1 py-2.5 px-3 text-center border-b-2 border-transparent text-slate-600 hover:text-slate-900 transition cursor-pointer font-bold';
        if (typeof tabLoginBtn.style?.setProperty === 'function') {
          tabLoginBtn.style.setProperty('background-color', 'transparent', 'important');
          tabLoginBtn.style.setProperty('color', '#475569', 'important');
          tabLoginBtn.style.setProperty('border-bottom', '2px solid transparent', 'important');
        } else if (tabLoginBtn.style) {
          tabLoginBtn.style.backgroundColor = 'transparent';
          tabLoginBtn.style.color = '#475569';
          tabLoginBtn.style.borderBottom = '2px solid transparent';
        }
      }
    } else {
      regForm.classList.add('hidden');
      loginForm.classList.remove('hidden');
      if (tabRegBtn) {
        tabRegBtn.className = 'flex-1 py-2.5 px-3 text-center border-b-2 border-transparent text-slate-600 hover:text-slate-900 transition cursor-pointer font-bold';
        if (typeof tabRegBtn.style?.setProperty === 'function') {
          tabRegBtn.style.setProperty('background-color', 'transparent', 'important');
          tabRegBtn.style.setProperty('color', '#475569', 'important');
          tabRegBtn.style.setProperty('border-bottom', '2px solid transparent', 'important');
        } else if (tabRegBtn.style) {
          tabRegBtn.style.backgroundColor = 'transparent';
          tabRegBtn.style.color = '#475569';
          tabRegBtn.style.borderBottom = '2px solid transparent';
        }
      }
      if (tabLoginBtn) {
        tabLoginBtn.className = 'flex-1 py-2.5 px-3 text-center border-b-2 border-indigo-600 text-indigo-700 bg-white transition cursor-pointer font-bold tab-active';
        if (typeof tabLoginBtn.style?.setProperty === 'function') {
          tabLoginBtn.style.setProperty('background-color', '#ffffff', 'important');
          tabLoginBtn.style.setProperty('color', '#4f46e5', 'important');
          tabLoginBtn.style.setProperty('border-bottom', '2px solid #4f46e5', 'important');
        } else if (tabLoginBtn.style) {
          tabLoginBtn.style.backgroundColor = '#ffffff';
          tabLoginBtn.style.color = '#4f46e5';
          tabLoginBtn.style.borderBottom = '2px solid #4f46e5';
        }
      }

      // Sincronizar email entre pestañas
      const regEmail = getEl('#register-input-email')?.value;
      const loginEmail = getEl('#login-input-email');
      if (loginEmail && regEmail && !loginEmail.value) {
        loginEmail.value = regEmail;
        if (typeof loginEmail.setAttribute === 'function') {
          loginEmail.setAttribute('value', regEmail);
        }
      }
    }
  }
}

function resolveModalActiveLanguage() {
  try {
    if (typeof window !== 'undefined') {
      if (typeof window.getPreloginLanguage === 'function') {
        const pl = window.getPreloginLanguage();
        if (pl) {
          const s = String(pl).toLowerCase().trim();
          if (s.startsWith('en')) return 'en';
          if (s.startsWith('fr')) return 'fr';
          if (s.startsWith('es')) return 'es';
        }
      }
      if (typeof window.getActiveLanguage === 'function') {
        const al = window.getActiveLanguage();
        if (al) {
          const s = String(al).toLowerCase().trim();
          if (s.startsWith('en')) return 'en';
          if (s.startsWith('fr')) return 'fr';
          if (s.startsWith('es')) return 'es';
        }
      }
      if (window.__SEACHARTER_LANG__) {
        const s = String(window.__SEACHARTER_LANG__).toLowerCase().trim();
        if (s.startsWith('en')) return 'en';
        if (s.startsWith('fr')) return 'fr';
        if (s.startsWith('es')) return 'es';
      }
    }
    if (typeof localStorage !== 'undefined') {
      const stored = localStorage.getItem('seacharter_lang') || localStorage.getItem('rodahmar_lang');
      if (stored) {
        const s = String(stored).toLowerCase().trim();
        if (s.startsWith('en')) return 'en';
        if (s.startsWith('fr')) return 'fr';
        if (s.startsWith('es')) return 'es';
      }
    }
  } catch (_) {}
  return 'es';
}

/**
 * Crea o retorna el elemento DOM del muro bloqueante de autenticación.
 */
export function ensureRegisterModalElement() {
  if (typeof document === 'undefined') return null;

  let modal = document.getElementById('seacharter-register-modal');
  if (modal) return modal;

  modal = document.createElement('div');
  modal.id = 'seacharter-register-modal';
  modal.setAttribute('data-modal-backdrop', 'true');
  modal.className = 'fixed inset-0 z-[99999] flex flex-col items-stretch justify-between p-0 m-0 bg-slate-950 select-none overflow-y-auto w-screen min-h-screen';
  modal.setAttribute('style', 'padding: 0 !important; margin: 0 !important; width: 100vw !important; min-height: 100vh !important; align-items: stretch !important; box-sizing: border-box !important;');
  if (modal.style) {
    try {
      modal.style.cssText = 'padding: 0 !important; margin: 0 !important; width: 100vw !important; min-height: 100vh !important; align-items: stretch !important; box-sizing: border-box !important;';
    } catch (_) {}
  }
  modal.setAttribute('role', 'dialog');
  modal.setAttribute('aria-modal', 'true');
  modal.setAttribute('aria-labelledby', 'seacharter-register-modal-title');

  const versionText = (typeof document !== 'undefined' && typeof document.querySelector === 'function' && document.querySelector('.app-footer .footer-version')?.textContent?.trim()) || 'v1.0.1';

  modal.innerHTML = `
    <!-- Cabecera Oficial SeaCharter Core PRO (Div, no header, blindado) -->
    <div id="seacharter-modal-corporate-header" class="w-full bg-[#0B1F3A] border-b border-[#1E293B] px-4 py-2 md:px-6 flex items-center justify-between shadow-md shrink-0 z-50 h-14" style="background-color: #0B1F3A !important; border-bottom: 1px solid #1E293B !important; height: 56px !important; min-height: 56px !important; max-height: 56px !important; width: 100% !important; margin: 0 !important; border-radius: 0 !important; box-sizing: border-box !important;">
      <div class="header-left flex items-center gap-2 shrink-0">
        <span class="sr-only">SeaCharter Core PRO</span>
        <div class="header-app-title text-sm md:text-base tracking-tight flex items-center whitespace-nowrap gap-2 m-0 p-0" style="font-weight: 600; letter-spacing: -0.01em; color: #FFFFFF !important; -webkit-text-fill-color: #FFFFFF !important;">
          <span class="text-white font-semibold" style="color: #FFFFFF !important; -webkit-text-fill-color: #FFFFFF !important; font-weight: 600; letter-spacing: -0.01em;">SeaCharter Core</span>
          <span class="pastilla-pro inline-flex items-center justify-center font-extrabold uppercase select-none" style="background: #FFFFFF !important; background-color: #FFFFFF !important; color: #0B1F3A !important; -webkit-text-fill-color: #0B1F3A !important; font-weight: 800; font-size: 10px; padding: 2px 6px; border-radius: 9999px; line-height: 1;">PRO</span>
        </div>
      </div>
      <div></div>
    </div>

    <!-- Contenedor Principal Centrado con Tarjeta de Acceso -->
    <main class="flex-1 w-full flex items-center justify-center p-4" style="flex: 1; width: 100%; display: flex; align-items: center; justify-content: center; padding: 1.5rem 1rem; box-sizing: border-box;">
      <div class="bg-white rounded-2xl border border-slate-200 shadow-2xl w-full max-w-md overflow-hidden flex flex-col text-slate-800 animate-in fade-in zoom-in-95 duration-150 my-auto" onclick="event.stopPropagation()">
        <!-- Cabecera Edge-to-Edge de la tarjeta -->
        <div class="px-6 py-4 border-b border-slate-100 flex items-start justify-between bg-gradient-to-r from-slate-900 to-indigo-950 text-white">
          <div class="flex items-center gap-3">
            <div class="w-9 h-9 rounded-xl bg-indigo-500/20 border border-indigo-400/30 flex items-center justify-center text-indigo-300 text-base shrink-0">
              <span id="register-header-icon">⚓</span>
            </div>
            <div>
              <span class="inline-flex items-center gap-1 px-2 py-0.5 rounded text-[10px] font-bold uppercase tracking-wider bg-indigo-500/20 text-indigo-200 border border-indigo-400/20 mb-0.5">
                Alta Rápida · SeaCharter Core PRO
              </span>
              <h3 id="seacharter-register-modal-title" class="text-sm font-bold text-white leading-tight">
                Acceso Profesional a la Plataforma
              </h3>
            </div>
          </div>
          <!-- Botón de cierre -->
          <button type="button" id="register-close-btn" data-allow-charterer-60="true" onclick="window.closeRegisterModal ? window.closeRegisterModal() : this.closest('#seacharter-register-modal')?.classList.add('hidden')" class="text-slate-400 hover:text-white p-1 rounded-lg cursor-pointer transition text-lg leading-none" aria-label="Cerrar">&times;</button>
        </div>

        <!-- Selector de Pestañas: Crear Cuenta vs Iniciar Sesión con estilos inline forzados -->
        <div class="flex border-b border-slate-200 bg-slate-50 text-xs font-bold text-slate-600">
          <button type="button" id="tab-btn-register" style="background-color: #ffffff !important; color: #4f46e5 !important; border-top: none !important; border-left: none !important; border-right: none !important; border-bottom: 2px solid #4f46e5 !important; cursor: pointer !important; font-weight: 700 !important; font-size: 0.75rem !important; padding: 0.65rem 0.75rem !important; flex: 1 !important; text-align: center !important;" class="flex-1 py-2.5 px-3 text-center border-b-2 border-indigo-600 text-indigo-700 bg-white transition cursor-pointer font-bold tab-active">
            Crear Cuenta / Registro
          </button>
          <button type="button" id="tab-btn-login" style="background-color: transparent !important; color: #475569 !important; border-top: none !important; border-left: none !important; border-right: none !important; border-bottom: 2px solid transparent !important; cursor: pointer !important; font-weight: 700 !important; font-size: 0.75rem !important; padding: 0.65rem 0.75rem !important; flex: 1 !important; text-align: center !important;" class="flex-1 py-2.5 px-3 text-center border-b-2 border-transparent text-slate-600 hover:text-slate-900 transition cursor-pointer font-bold">
            Iniciar Sesión
          </button>
        </div>

        <!-- Franja de vinculación de expediente (aviso amarillo contextual cuando viene ref o trial) -->
        <div id="register-ref-banner-container" class="px-6 pt-3 pb-0 hidden">
          <div id="register-ref-banner" class="p-3 rounded-xl bg-amber-50/90 border border-amber-300 text-amber-950 text-xs flex items-start gap-2.5 shadow-xs">
            <span class="text-amber-600 font-bold shrink-0 text-sm mt-0.5">✦</span>
            <span id="register-ref-banner-text" class="font-semibold leading-relaxed"></span>
          </div>
        </div>

        <!-- PESTAÑA 1: FORMULARIO DE REGISTRO -->
        <form id="seacharter-register-form" class="p-6 space-y-3.5 text-xs">
          <div id="register-error-msg" class="hidden p-3 rounded-xl bg-rose-50 border border-rose-200 text-rose-800 text-xs font-semibold"></div>

          <div>
            <label class="block font-bold text-slate-700 uppercase tracking-wider text-[10px] mb-1" for="register-input-email">
              Correo Electrónico Corporativo *
            </label>
            <input
              type="email"
              id="register-input-email"
              name="email"
              required
              maxlength="160"
              autocomplete="username"
              placeholder="ejemplo@empresa.com"
              class="w-full px-3 py-2 rounded-lg border border-slate-300 focus:outline-none focus:ring-2 focus:ring-indigo-500 focus:border-indigo-500 text-xs font-medium text-slate-900 bg-white"
            />
          </div>

          <div>
            <label class="block font-bold text-slate-700 uppercase tracking-wider text-[10px] mb-1" for="register-input-password">
              Contraseña de Acceso *
            </label>
            <input
              type="password"
              id="register-input-password"
              name="password"
              required
              minlength="6"
              autocomplete="new-password"
              placeholder="Mínimo 6 caracteres"
              class="w-full px-3 py-2 rounded-lg border border-slate-300 focus:outline-none focus:ring-2 focus:ring-indigo-500 focus:border-indigo-500 text-xs font-medium text-slate-900 bg-white"
            />
          </div>

          <div>
            <label class="block font-bold text-slate-700 uppercase tracking-wider text-[10px] mb-1" for="register-input-fullname">
              Nombre Completo / Empresa
            </label>
            <input
              type="text"
              id="register-input-fullname"
              name="fullname"
              maxlength="120"
              autocomplete="name"
              placeholder="Tu nombre o razón social"
              class="w-full px-3 py-2 rounded-lg border border-slate-300 focus:outline-none focus:ring-2 focus:ring-indigo-500 focus:border-indigo-500 text-xs font-medium text-slate-900 bg-white"
            />
          </div>

          <div>
            <label class="block font-bold text-slate-700 uppercase tracking-wider text-[10px] mb-1" for="register-select-role">
              Perfil Operativo Asignado *
            </label>
            <select
              id="register-select-role"
              name="role"
              required
              class="w-full px-3 py-2 rounded-lg border border-slate-300 focus:outline-none focus:ring-2 focus:ring-indigo-500 focus:border-indigo-500 text-xs font-semibold text-slate-900 bg-slate-50 cursor-pointer"
            >
              <option value="AGENT">Consignatario / Agencia Portuaria (Portal Consignatario)</option>
              <option value="OWNER">Armador / Propietario de Buques (Portal Armador)</option>
              <option value="CHARTERER">Cargador / Fletador (Portal Cargador)</option>
              <option value="BROKER">Bróker Marítimo (Mesa Bóveda Bróker)</option>
            </select>
          </div>

          <input type="hidden" id="register-input-ref" name="ref" value="" />
          <input type="hidden" id="register-input-trial" name="trial" value="" />

          <div class="pt-1">
            <button
              type="submit"
              id="register-submit-btn"
              style="background-color: #4f46e5 !important; background-image: none !important; color: #ffffff !important; -webkit-text-fill-color: #ffffff !important; font-weight: 700 !important; border: none !important; border-radius: 0.75rem !important; padding: 0.65rem 1rem !important; cursor: pointer !important; display: flex !important; align-items: center !important; justify-content: center !important; gap: 0.5rem !important; width: 100% !important; font-size: 0.75rem !important;"
              class="w-full py-2.5 px-4 rounded-xl bg-indigo-600 hover:bg-indigo-700 text-white font-bold text-xs shadow-md hover:shadow-lg transition duration-150 cursor-pointer flex items-center justify-center gap-2"
            >
              <span id="register-submit-label">Crear Cuenta y Activar Acceso</span>
              <span id="register-submit-spinner" class="hidden">⏳</span>
            </button>
          </div>

          <div class="text-center pt-1">
            <button type="button" id="switch-to-login-link" style="background: transparent !important; background-color: transparent !important; background-image: none !important; border: none !important; color: #4f46e5 !important; -webkit-text-fill-color: #4f46e5 !important; text-decoration: underline !important; cursor: pointer !important; font-weight: 700 !important; font-size: 0.75rem !important; padding: 0.25rem 0.5rem !important;" class="text-[11px] font-bold text-indigo-600 hover:text-indigo-800 underline cursor-pointer">
              ¿Ya tienes cuenta en SeaCharter? Iniciar Sesión →
            </button>
          </div>

          <p class="text-[10px] text-slate-400 text-center leading-tight">
            Al registrarte aceptas las condiciones operativas y el cifrado Zero-Leak de SeaCharter Core PRO.
          </p>
        </form>

        <!-- PESTAÑA 2: FORMULARIO DE INICIAR SESIÓN -->
        <form id="seacharter-login-form" class="p-6 space-y-4 text-xs hidden">
          <div id="login-error-msg" class="hidden p-3 rounded-xl bg-rose-50 border border-rose-200 text-rose-800 text-xs font-semibold"></div>

          <div>
            <label class="block font-bold text-slate-700 uppercase tracking-wider text-[10px] mb-1" for="login-input-email">
              Correo Electrónico *
            </label>
            <input
              type="email"
              id="login-input-email"
              name="email"
              required
              autocomplete="username"
              placeholder="ejemplo@empresa.com"
              class="w-full px-3 py-2 rounded-lg border border-slate-300 focus:outline-none focus:ring-2 focus:ring-indigo-500 focus:border-indigo-500 text-xs font-medium text-slate-900 bg-white"
            />
          </div>

          <div>
            <label class="block font-bold text-slate-700 uppercase tracking-wider text-[10px] mb-1" for="login-input-password">
              Contraseña *
            </label>
            <div class="relative">
              <input
                type="password"
                id="login-input-password"
                name="password"
                required
                autocomplete="off"
                placeholder="Tu contraseña de acceso"
                class="w-full px-3 py-2 pr-10 rounded-lg border border-slate-300 focus:outline-none focus:ring-2 focus:ring-sky-500 focus:border-sky-500 text-xs font-medium text-slate-900 bg-white"
              />
              <button
                type="button"
                id="login-toggle-password-btn"
                data-allow-charterer-60="true"
                onclick="(function(btn){ const inp = document.getElementById('login-input-password'); if (!inp) return; const isPw = inp.type === 'password'; inp.type = isPw ? 'text' : 'password'; btn.textContent = isPw ? '👁️' : '👁️‍🗨️'; })(this)"
                class="absolute right-2 top-1/2 -translate-y-1/2 text-slate-400 hover:text-slate-700 text-xs p-1 cursor-pointer select-none bg-transparent border-none"
                title="Mostrar / ocultar contraseña"
                aria-label="Mostrar u ocultar contraseña"
              >
                👁️‍🗨️
              </button>
            </div>
          </div>

          <div class="pt-1">
            <button
              type="submit"
              id="login-submit-btn"
              data-allow-charterer-60="true"
              style="background-color: #0284c7 !important; background-image: none !important; color: #ffffff !important; -webkit-text-fill-color: #ffffff !important; font-weight: 700 !important; border: none !important; border-radius: 0.75rem !important; padding: 0.65rem 1rem !important; cursor: pointer !important; display: flex !important; align-items: center !important; justify-content: center !important; gap: 0.5rem !important; width: 100% !important; font-size: 0.75rem !important;"
              class="w-full py-2.5 px-4 rounded-xl bg-sky-600 hover:bg-sky-700 text-white font-bold text-xs shadow-md hover:shadow-lg transition duration-150 cursor-pointer flex items-center justify-center gap-2"
            >
              <span id="login-submit-label">Entrar</span>
              <span id="login-submit-spinner" class="hidden">⏳</span>
            </button>
          </div>

          <div class="text-center pt-1">
            <button type="button" id="switch-to-register-link" style="background: transparent !important; background-color: transparent !important; background-image: none !important; border: none !important; color: #4f46e5 !important; -webkit-text-fill-color: #4f46e5 !important; text-decoration: underline !important; cursor: pointer !important; font-weight: 700 !important; font-size: 0.75rem !important; padding: 0.25rem 0.5rem !important;" class="text-[11px] font-bold text-indigo-600 hover:text-indigo-800 underline cursor-pointer">
              ¿No tienes cuenta aún? Crear Cuenta Profesional →
            </button>
          </div>
        </form>
      </div>
    </main>

    <!-- Pie de Página Oficial SeaCharter Core PRO -->
    <div id="seacharter-modal-corporate-footer" class="app-footer w-full bg-[#0B1F3A] border-t border-[#1E293B] px-4 py-2 text-center text-xs shrink-0 grid grid-cols-1 sm:grid-cols-[1fr_auto_1fr] items-center gap-2 z-50" style="background-color: #0B1F3A !important; border-top: 1px solid #1E293B !important; width: 100% !important; margin: 0 !important; border-radius: 0 !important; box-sizing: border-box !important;">
      <div class="footer-left text-center sm:text-left text-[#E2E8F0] truncate" style="color: #E2E8F0 !important; -webkit-text-fill-color: #E2E8F0 !important;">&copy; 2026 <span class="font-semibold text-[#E2E8F0]" style="color: #E2E8F0 !important; -webkit-text-fill-color: #E2E8F0 !important;">SeaCharter Core PRO</span>. All rights reserved.</div>
      <div class="footer-center flex justify-center items-center my-0.5 sm:my-0"></div>
      <div class="footer-right footer-tech-text text-[10px] text-[#94A3B8] text-center sm:text-right truncate mt-1 sm:mt-0" style="color: #94A3B8 !important; -webkit-text-fill-color: #94A3B8 !important;">Enterprise Logistics & Voyage Estimation Suite <span class="footer-version ml-1 text-[9px] px-1.5 py-0.5 rounded font-mono" style="background-color: rgba(255, 255, 255, 0.1) !important; color: #94A3B8 !important;">${versionText}</span></div>
    </div>
  `;

  document.body.appendChild(modal);

  // Blindar botones críticos con setProperty important
  const regSubmitBtn = modal.querySelector('#register-submit-btn');
  if (regSubmitBtn && typeof regSubmitBtn.style?.setProperty === 'function') {
    regSubmitBtn.style.setProperty('background-color', '#4f46e5', 'important');
    regSubmitBtn.style.setProperty('color', '#ffffff', 'important');
    regSubmitBtn.style.setProperty('border', 'none', 'important');
  }

  const logSubmitBtn = modal.querySelector('#login-submit-btn');
  if (logSubmitBtn && typeof logSubmitBtn.style?.setProperty === 'function') {
    logSubmitBtn.style.setProperty('background-color', '#4f46e5', 'important');
    logSubmitBtn.style.setProperty('color', '#ffffff', 'important');
    logSubmitBtn.style.setProperty('border', 'none', 'important');
  }

  const swLogLink = modal.querySelector('#switch-to-login-link');
  if (swLogLink && typeof swLogLink.style?.setProperty === 'function') {
    swLogLink.style.setProperty('background', 'transparent', 'important');
    swLogLink.style.setProperty('color', '#4f46e5', 'important');
    swLogLink.style.setProperty('border', 'none', 'important');
  }

  const swRegLink = modal.querySelector('#switch-to-register-link');
  if (swRegLink && typeof swRegLink.style?.setProperty === 'function') {
    swRegLink.style.setProperty('background', 'transparent', 'important');
    swRegLink.style.setProperty('color', '#4f46e5', 'important');
    swRegLink.style.setProperty('border', 'none', 'important');
  }

  // Conectar pestañas
  const tabReg = modal.querySelector('#tab-btn-register');
  const tabLog = modal.querySelector('#tab-btn-login');
  const linkToLog = modal.querySelector('#switch-to-login-link');
  const linkToReg = modal.querySelector('#switch-to-register-link');

  if (tabReg) tabReg.onclick = () => switchAuthTab('register');
  if (tabLog) tabLog.onclick = () => switchAuthTab('login');
  if (linkToLog) linkToLog.onclick = () => switchAuthTab('login');
  if (linkToReg) linkToReg.onclick = () => switchAuthTab('register');

  // Enviar formularios
  const regForm = modal.querySelector('#seacharter-register-form');
  if (regForm) regForm.onsubmit = handleRegisterFormSubmit;

  const logForm = modal.querySelector('#seacharter-login-form');
  if (logForm) logForm.onsubmit = handleLoginFormSubmit;

  const curL = resolveModalActiveLanguage();
  if (curL && curL !== 'es') {
    translateRegisterModal(curL);
  }
  if (typeof window !== 'undefined' && typeof window.applyPreloginScreenLanguage === 'function') {
    try { window.applyPreloginScreenLanguage(curL); } catch (_) {}
  }

  return modal;
}

/**
 * Traduce los elementos del modal de registro/login según el idioma activo (es, en, fr).
 */
export function translateRegisterModal(lang) {
  if (typeof document === 'undefined') return;
  const modal = document.getElementById('seacharter-register-modal');
  if (!modal) return;

  const targetLang = (lang && String(lang).toLowerCase().startsWith('en'))
    ? 'en'
    : ((lang && String(lang).toLowerCase().startsWith('fr'))
    ? 'fr'
    : ((lang && String(lang).toLowerCase().startsWith('es'))
    ? 'es'
    : ((typeof window !== 'undefined' && typeof window.getActiveLanguage === 'function' && String(window.getActiveLanguage()).toLowerCase().startsWith('fr'))
    ? 'fr'
    : ((typeof window !== 'undefined' && typeof window.getActiveLanguage === 'function' && String(window.getActiveLanguage()).toLowerCase().startsWith('en'))
    ? 'en'
    : ((typeof window !== 'undefined' && window.getPreloginLanguage?.()) || 'es')))));

  const isEn = targetLang === 'en';
  const isFr = targetLang === 'fr';

  const modalTitle = modal.querySelector('#seacharter-register-modal-title');
  const headerBadge = modalTitle?.previousElementSibling || modal.querySelector('.bg-indigo-500\\/20.text-indigo-200, span.uppercase.tracking-wider');
  if (headerBadge) {
    headerBadge.textContent = isEn ? 'QUICK ACCESS · SEACHARTER CORE PRO' : (isFr ? 'INSCRIPTION RAPIDE · SEACHARTER CORE PRO' : 'ALTA RÁPIDA · SEACHARTER CORE PRO');
  }
  if (modalTitle) {
    modalTitle.textContent = isEn ? 'Professional Platform Access' : (isFr ? 'Accès Professionnel à la Plateforme' : 'Acceso Profesional a la Plataforma');
  }

  const tabRegister = modal.querySelector('#tab-btn-register');
  if (tabRegister) {
    tabRegister.textContent = isEn ? 'Create Account / Register' : (isFr ? 'Créer un Compte / Inscription' : 'Crear Cuenta / Registro');
  }
  const tabLogin = modal.querySelector('#tab-btn-login');
  if (tabLogin) {
    tabLogin.textContent = isEn ? 'Sign In' : (isFr ? 'Se Connecter' : 'Iniciar Sesión');
  }

  const regEmailLabel = modal.querySelector('label[for="register-input-email"]');
  if (regEmailLabel) {
    regEmailLabel.textContent = isEn ? 'CORPORATE EMAIL *' : (isFr ? 'E-MAIL PROFESSIONNEL *' : 'CORREO ELECTRÓNICO CORPORATIVO *');
  }
  const regEmailInput = modal.querySelector('#register-input-email');
  if (regEmailInput) {
    regEmailInput.setAttribute('placeholder', isEn ? 'example@company.com' : (isFr ? 'exemple@entreprise.com' : 'ejemplo@empresa.com'));
  }

  const regPwLabel = modal.querySelector('label[for="register-input-password"]');
  if (regPwLabel) {
    regPwLabel.textContent = isEn ? 'ACCESS PASSWORD *' : (isFr ? 'MOT DE PASSE D\'ACCÈS *' : 'CONTRASEÑA DE ACCESO *');
  }
  const regPwInput = modal.querySelector('#register-input-password');
  if (regPwInput) {
    regPwInput.setAttribute('placeholder', isEn ? 'Minimum 6 characters' : (isFr ? 'Minimum 6 caractères' : 'Mínimo 6 caracteres'));
  }

  const regNameLabel = modal.querySelector('label[for="register-input-fullname"]');
  if (regNameLabel) {
    regNameLabel.textContent = isEn ? 'FULL NAME / COMPANY' : (isFr ? 'NOM COMPLET / ENTREPRISE' : 'NOMBRE COMPLETO / EMPRESA');
  }
  const regNameInput = modal.querySelector('#register-input-fullname');
  if (regNameInput) {
    regNameInput.setAttribute('placeholder', isEn ? 'Your name or company' : (isFr ? 'Votre nom ou raison sociale' : 'Tu nombre o razón social'));
  }

  const regRoleLabel = modal.querySelector('label[for="register-select-role"]');
  if (regRoleLabel) {
    regRoleLabel.textContent = isEn ? 'ASSIGNED OPERATIONAL ROLE *' : (isFr ? 'PROFIL OPÉRATIONNEL ASSIGNÉ *' : 'PERFIL OPERATIVO ASIGNADO *');
  }

  const roleSelect = modal.querySelector('#register-select-role');
  if (roleSelect && roleSelect.options) {
    for (let i = 0; i < roleSelect.options.length; i++) {
      const opt = roleSelect.options[i];
      if (opt.value === 'AGENT') {
        opt.textContent = isEn ? 'Port Agent / Agency (Agent Portal)' : (isFr ? 'Consignataire / Agence Portuaire (Portail Consignataire)' : 'Consignatario / Agencia Portuaria (Portal Consignatario)');
      } else if (opt.value === 'OWNER') {
        opt.textContent = isEn ? 'Shipowner / Vessel Operator (Owner Portal)' : (isFr ? 'Armateur / Propriétaire de Navires (Portail Armateur)' : 'Armador / Propietario de Buques (Portal Armador)');
      } else if (opt.value === 'CHARTERER') {
        opt.textContent = isEn ? 'Charterer / Shipper (Charterer Portal)' : (isFr ? 'Chargeur / Affréteur (Portail Affréteur)' : 'Cargador / Fletador (Portal Cargador)');
      } else if (opt.value === 'BROKER') {
        opt.textContent = isEn ? 'Maritime Broker (Broker Vault Desk)' : (isFr ? 'Courtier Maritime (Bureau Coffre-Fort Courtier)' : 'Bróker Marítimo (Mesa Bóveda Bróker)');
      }
    }
  }

  const regSubmitLabel = modal.querySelector('#register-submit-label');
  if (regSubmitLabel) {
    regSubmitLabel.textContent = isEn ? 'Create Account & Activate Access' : (isFr ? "Créer un Compte et Activer l'Accès" : 'Crear Cuenta y Activar Acceso');
  }
  const regSubmitBtn = modal.querySelector('#register-submit-btn');
  if (regSubmitBtn && !regSubmitLabel) {
    regSubmitBtn.textContent = isEn ? 'Create Account & Activate Access' : (isFr ? "Créer un Compte et Activer l'Accès" : 'Crear Cuenta y Activar Acceso');
  }

  const switchToLoginLink = modal.querySelector('#switch-to-login-link');
  if (switchToLoginLink) {
    switchToLoginLink.textContent = isEn ? 'Already have a SeaCharter account? Sign In →' : (isFr ? 'Vous avez déjà un compte SeaCharter ? Se Connecter →' : '¿Ya tienes cuenta en SeaCharter? Iniciar Sesión →');
  }

  const regForm = modal.querySelector('#seacharter-register-form');
  const legalNote = regForm?.querySelector('p');
  if (legalNote) {
    legalNote.textContent = isEn
      ? 'By registering you accept the operational conditions and Zero-Leak encryption of SeaCharter Core PRO.'
      : (isFr
        ? 'En vous inscrivant, vous acceptez les conditions opérationnelles et le chiffrement Zero-Leak de SeaCharter Core PRO.'
        : 'Al registrarte aceptas las condiciones operativas y el cifrado Zero-Leak de SeaCharter Core PRO.');
  }

  const loginEmailLabel = modal.querySelector('label[for="login-input-email"]');
  if (loginEmailLabel) {
    loginEmailLabel.textContent = isEn ? 'EMAIL *' : (isFr ? 'E-MAIL *' : 'CORREO ELECTRÓNICO *');
  }
  const loginEmailInput = modal.querySelector('#login-input-email');
  if (loginEmailInput) {
    loginEmailInput.setAttribute('placeholder', isEn ? 'example@company.com' : (isFr ? 'exemple@entreprise.com' : 'ejemplo@empresa.com'));
  }

  const loginPwLabel = modal.querySelector('label[for="login-input-password"]');
  if (loginPwLabel) {
    loginPwLabel.textContent = isEn ? 'PASSWORD *' : (isFr ? 'MOT DE PASSE *' : 'CONTRASEÑA *');
  }
  const loginPwInput = modal.querySelector('#login-input-password');
  if (loginPwInput) {
    loginPwInput.setAttribute('placeholder', isEn ? 'Your access password' : (isFr ? "Votre mot de passe d'accès" : 'Tu contraseña de acceso'));
  }

  const loginSubmitLabel = modal.querySelector('#login-submit-label');
  if (loginSubmitLabel) {
    loginSubmitLabel.textContent = isEn ? 'Sign In' : (isFr ? 'Se Connecter' : 'Entrar');
  }
  const loginSubmitBtn = modal.querySelector('#login-submit-btn');
  if (loginSubmitBtn && !loginSubmitLabel) {
    loginSubmitBtn.textContent = isEn ? 'Sign In' : (isFr ? 'Se Connecter' : 'Entrar');
  }

  const switchToRegLink = modal.querySelector('#switch-to-register-link');
  if (switchToRegLink) {
    switchToRegLink.textContent = isEn ? "Don't have an account yet? Create Professional Account →" : (isFr ? 'Pas encore de compte ? Créer un Compte Professionnel →' : '¿No tienes cuenta aún? Crear Cuenta Profesional →');
  }

  const closeBtn = modal.querySelector('#register-close-btn');
  if (closeBtn) {
    closeBtn.setAttribute('aria-label', isEn ? 'Close' : (isFr ? 'Fermer' : 'Cerrar'));
    closeBtn.setAttribute('title', isEn ? 'Close' : (isFr ? 'Fermer' : 'Cerrar'));
  }

  const pwToggleBtn = modal.querySelector('#login-toggle-password-btn');
  if (pwToggleBtn) {
    pwToggleBtn.setAttribute('title', isEn ? 'Show / hide password' : (isFr ? 'Afficher / masquer le mot de passe' : 'Mostrar / ocultar contraseña'));
    pwToggleBtn.setAttribute('aria-label', isEn ? 'Show or hide password' : (isFr ? 'Afficher ou masquer le mot de passe' : 'Mostrar u ocultar contraseña'));
  }
}

/**
 * Abre el modal/muro de registro y precarga los campos email, role, ref, company y trial.
 */
export function openRegisterModal({ role, email, ref, company, trial, initialTab } = {}) {
  activateRegisterGate();

  const modal = ensureRegisterModalElement();
  if (!modal) return;

  const targetRole = sanitizeRole(role);
  const targetEmail = sanitizeEmail(email);
  const targetRef = sanitizeRef(ref);
  const targetCompany = sanitizeCompany(company);
  const targetTrial = trial === 15 || trial === '15' ? 15 : (Number(trial) > 0 ? Number(trial) : null);

  const getEl = (sel) => (typeof modal?.querySelector === 'function' ? modal.querySelector(sel) : null) || (typeof document?.getElementById === 'function' ? document.getElementById(sel.replace(/^#/, '')) : null);

  const emailInput = getEl('#register-input-email');
  if (emailInput) {
    emailInput.value = targetEmail || '';
    if (typeof emailInput.setAttribute === 'function') {
      emailInput.setAttribute('value', targetEmail || '');
    }
  }

  const loginEmailInput = getEl('#login-input-email');
  if (loginEmailInput) {
    loginEmailInput.value = targetEmail || '';
    if (typeof loginEmailInput.setAttribute === 'function') {
      loginEmailInput.setAttribute('value', targetEmail || '');
    }
  }

  const roleSelect = getEl('#register-select-role');
  if (roleSelect && targetRole) {
    roleSelect.value = targetRole;
    if (typeof roleSelect.setAttribute === 'function') {
      roleSelect.setAttribute('value', targetRole);
    }
    const opts = roleSelect.options || (roleSelect.querySelectorAll ? roleSelect.querySelectorAll('option') : []);
    for (let i = 0; i < opts.length; i++) {
      const opt = opts[i];
      if (String(opt.value || '').toUpperCase() === targetRole.toUpperCase()) {
        opt.selected = true;
        if (typeof opt.setAttribute === 'function') {
          opt.setAttribute('selected', 'selected');
        }
        if ('selectedIndex' in roleSelect) {
          roleSelect.selectedIndex = i;
        }
      } else {
        opt.selected = false;
        if (typeof opt.removeAttribute === 'function') {
          opt.removeAttribute('selected');
        }
      }
    }
  }

  const fullnameInput = getEl('#register-input-fullname');
  if (fullnameInput) {
    fullnameInput.value = targetCompany || '';
    if (typeof fullnameInput.setAttribute === 'function') {
      fullnameInput.setAttribute('value', targetCompany || '');
    }
  }

  const refInput = getEl('#register-input-ref');
  if (refInput) {
    refInput.value = targetRef || '';
    if (typeof refInput.setAttribute === 'function') {
      refInput.setAttribute('value', targetRef || '');
    }
  }

  const trialInput = getEl('#register-input-trial');
  if (trialInput) {
    trialInput.value = targetTrial ? String(targetTrial) : (targetRole === 'OWNER' ? '15' : '');
    if (typeof trialInput.setAttribute === 'function') {
      trialInput.setAttribute('value', trialInput.value);
    }
  }

  // Franja de expediente si ref viene informado y soporte de trial=15
  const bannerContainer = getEl('#register-ref-banner-container');
  const bannerText = getEl('#register-ref-banner-text');

  if (bannerContainer && bannerText) {
    if (targetRole === 'OWNER' && targetTrial === 15) {
      const refMsg = targetRef ? ` para el expediente ${targetRef}` : '';
      bannerText.textContent = `Activando acceso${refMsg} con 15 días de prueba gratuita en el Portal Armador. Al crear tu cuenta se vinculará automáticamente tu historial asociado a este correo.`;
      bannerContainer.classList.remove('hidden');
    } else if (targetRef) {
      bannerText.textContent = `Activando acceso para el expediente ${targetRef} · Al crear tu cuenta vincularemos automáticamente tu historial asociado a este correo.`;
      bannerContainer.classList.remove('hidden');
    } else {
      bannerText.textContent = '';
      bannerContainer.classList.add('hidden');
    }
  }

  // Reset de errores
  const errorMsg = getEl('#register-error-msg');
  if (errorMsg) {
    errorMsg.classList.add('hidden');
    errorMsg.textContent = '';
  }

  const loginErrorMsg = getEl('#login-error-msg');
  if (loginErrorMsg) {
    loginErrorMsg.classList.add('hidden');
    loginErrorMsg.textContent = '';
  }

  // Actualizar icono de cabecera
  const headerIcon = getEl('#register-header-icon');
  if (headerIcon) {
    headerIcon.textContent = targetRole === 'OWNER' ? '🚢' : targetRole === 'BROKER' ? '💼' : '⚓';
  }

  if (initialTab === 'login') {
    switchAuthTab('login');
  } else {
    switchAuthTab('register');
  }
  if (typeof window !== 'undefined' && typeof window.resetDirectLoginForm === 'function') {
    window.resetDirectLoginForm();
  }
  modal.classList.remove('hidden');
  const curL = resolveModalActiveLanguage();
  translateRegisterModal(curL);
  if (typeof window !== 'undefined' && typeof window.applyPreloginScreenLanguage === 'function') {
    try { window.applyPreloginScreenLanguage(curL); } catch (_) {}
  }
}

/**
 * Cierra el modal de registro y limpia los parámetros de la URL.
 */
export function closeRegisterModal() {
  if (typeof window !== 'undefined' && typeof window.resetDirectLoginForm === 'function') {
    window.resetDirectLoginForm();
  }
  const modal = document.getElementById('seacharter-register-modal');
  if (modal) {
    modal.classList.add('hidden');
  }
  deactivateRegisterGate();
  cleanRegisterUrlParams();
}

/**
 * Maneja el envío del formulario de registro y llamada al backend serverless.
 */
export async function handleRegisterFormSubmit(e) {
  if (e && typeof e.preventDefault === 'function') {
    e.preventDefault();
  }

  const modal = document.getElementById('seacharter-register-modal');
  const getEl = (sel) => (typeof modal?.querySelector === 'function' ? modal.querySelector(sel) : null) || (typeof document?.getElementById === 'function' ? document.getElementById(sel.replace(/^#/, '')) : null);

  const emailInput = getEl('#register-input-email');
  const passwordInput = getEl('#register-input-password');
  const fullnameInput = getEl('#register-input-fullname');
  const roleSelect = getEl('#register-select-role');
  const refInput = getEl('#register-input-ref');

  const errorEl = getEl('#register-error-msg');
  const submitBtn = getEl('#register-submit-btn');
  const submitLabel = getEl('#register-submit-label');
  const submitSpinner = getEl('#register-submit-spinner');

  const email = (emailInput?.value || '').trim();
  const password = (passwordInput?.value || '').trim();
  const fullName = (fullnameInput?.value || '').trim();
  const rawRoleVal = roleSelect?.value;
  const role = sanitizeRole(rawRoleVal || 'OWNER');
  const ref = sanitizeRef(refInput?.value || '');
  const trialVal = getEl('#register-input-trial')?.value;
  const isTrial15 = trialVal === '15' || role === 'OWNER';

  if (!email || !email.includes('@')) {
    if (errorEl) {
      errorEl.textContent = 'Por favor ingresa un correo electrónico válido.';
      errorEl.classList.remove('hidden');
    }
    return;
  }

  if (!password || password.length < 6) {
    if (errorEl) {
      errorEl.textContent = 'La contraseña debe tener al menos 6 caracteres.';
      errorEl.classList.remove('hidden');
    }
    return;
  }

  if (submitBtn) submitBtn.disabled = true;
  if (submitLabel) submitLabel.textContent = 'Vinculando expediente y creando cuenta…';
  if (submitSpinner) submitSpinner.classList.remove('hidden');
  if (errorEl) errorEl.classList.add('hidden');

  try {
    const res = await fetch('/api/v1/owner/auth/register', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        action: 'register',
        email,
        password,
        full_name: fullName,
        role,
        ref,
        company_name: fullName || (role === 'AGENT' ? 'Agencia Marítima' : role === 'OWNER' ? 'Naviera Armadora' : undefined),
        trial_days: isTrial15 ? 15 : undefined,
      })
    });

    const data = await res.json().catch(() => ({}));

    // Conflicto (cuenta existente): cambiar a login y mostrar aviso en #login-error-msg
    if (res.status === 409) {
      const conflictMsg = data.error || 'Ya existe una cuenta registrada con este correo electrónico. Por favor, inicia sesión.';
      if (errorEl) {
        errorEl.textContent = conflictMsg;
        errorEl.classList.remove('hidden');
      }
      switchAuthTab('login');
      const loginErrorEl = document.getElementById('login-error-msg');
      if (loginErrorEl) {
        loginErrorEl.textContent = conflictMsg;
        loginErrorEl.classList.remove('hidden');
      }
      const loginEmailInput = document.getElementById('login-input-email');
      if (loginEmailInput && email) {
        loginEmailInput.value = email;
      }
      return;
    }

    if (!res.ok || !data.success) {
      throw new Error(data.error || 'No se pudo completar el registro. Inténtalo de nuevo.');
    }

    // Almacenar credenciales de sesión en cliente
    const userId = data.user?.id || data.session?.userId || data.session?.token || '';
    const orgId = data.organization?.id || data.session?.organizationId || '';
    const orgName = data.organization?.name || data.session?.orgName || '';
    const userRole = sanitizeRole(data.user?.role || data.session?.role || role || 'CHARTERER');
    const userEmail = data.user?.email || data.session?.email || email;
    const subStatus = data.organization?.subscriptionStatus || data.organization?.subscription_status || data.session?.subscriptionStatus || 'TRIAL';
    const trialEndsAt = data.organization?.trialEndsAt || data.organization?.trial_ends_at || data.session?.trialEndsAt || '';
    const isOwnerTrial = userRole === 'OWNER';

    // Resetear mapa, ruta y expediente previo antes de hidratar nueva cuenta registrada
    if (typeof window !== 'undefined' && typeof window.resetActiveVoyageAndMapState === 'function') {
      window.resetActiveVoyageAndMapState({ clearUrl: true });
    }

    const planTier = String(data.organization?.planTier || data.organization?.plan_tier || data.session?.planTier || data.session?.plan_tier || '').trim().toUpperCase();
    const orgType = String(data.organization?.orgType || data.organization?.org_type || '').trim().toUpperCase();

    const storageMap = {
      seacharter_user_id: userId,
      seacharter_organization_id: orgId,
      seacharter_org_name: orgName,
      seacharter_owner_token: userId,
      seacharter_authenticated: 'true',
      seacharter_user_role: userRole,
      seacharter_account_role: userRole,
      seacharter_email: userEmail,
      seacharter_user_email: userEmail,
      seacharter_access_mode: userRole === 'CHARTERER' && planTier === 'CHARTERER_PRO' ? 'FULL' : userRole,
      seacharter_subscription_status: subStatus,
      seacharter_plan_tier: planTier,
      userId: userId,
      organizationId: orgId,
      orgName: orgName,
      token: userId,
      email: userEmail,
      user_role: userRole,
      account_role: userRole,
      access_mode: userRole === 'CHARTERER' && planTier === 'CHARTERER_PRO' ? 'FULL' : userRole,
    };
    if (orgType) storageMap.seacharter_org_type = orgType;
    if (userRole === 'CHARTERER' && planTier === 'CHARTERER_PRO') {
      storageMap.seacharter_charterer_plan = 'PRO';
    }
    if (trialEndsAt) storageMap.seacharter_trial_ends_at = trialEndsAt;
    if (isOwnerTrial || isTrial15) storageMap.seacharter_trial_days = '15';

    try {
      if (typeof sessionStorage !== 'undefined') {
        for (const [k, v] of Object.entries(storageMap)) {
          if (v) sessionStorage.setItem(k, String(v));
        }
      }
      if (typeof localStorage !== 'undefined') {
        for (const [k, v] of Object.entries(storageMap)) {
          if (v) localStorage.setItem(k, String(v));
        }
      }
    } catch (_) {}

    if (typeof window !== 'undefined' && typeof window.syncChartererPlanState === 'function') {
      try { window.syncChartererPlanState(planTier, userRole, orgType); } catch (_) {}
    }

    // 1. Aterrizar estrictamente en el portal/pestaña correspondiente ANTES de abrir el gate
    navigateToRolePortal(userRole, planTier, orgType);

    // 2. Actualizar window.currentUser y disparar hidratación
    if (typeof window !== 'undefined') {
      window.currentUser = {
        id: userId,
        userId: userId,
        organizationId: orgId,
        organization_id: orgId,
        orgName: orgName,
        email: userEmail,
        role: userRole,
        fullName: data.user?.fullName || data.user?.full_name || fullName || ''
      };
      if (typeof window.refreshUserSession === 'function') {
        try { window.refreshUserSession(); } catch (_) {}
      }
      if (typeof window.hydrateAccountRoleLock === 'function') {
        try { window.hydrateAccountRoleLock(); } catch (_) {}
      }
      if (typeof window.updateHeaderAuthButton === 'function') {
        try { window.updateHeaderAuthButton(); } catch (_) {}
      }
      if (typeof window.updateSidebarRolePill === 'function') {
        try { window.updateSidebarRolePill(); } catch (_) {}
      }
      window.dispatchEvent(new CustomEvent('seacharter:auth-changed', {
        detail: { user: window.currentUser, session: data.session }
      }));
      if (typeof window.refreshOwnerPortalFleet === 'function') {
        try { window.refreshOwnerPortalFleet(); } catch (_) {}
      }
    }

    // 3. Limpiar parámetros de la URL
    cleanRegisterUrlParams();

    // 4. Desactivar muro y ocultar modal
    deactivateRegisterGate();
    const modal = document.getElementById('seacharter-register-modal');
    if (modal) modal.classList.add('hidden');

    // 5. Notificar a componentes React (AppLayout, TopNav) ya con el estado y candados establecidos
    if (typeof window !== 'undefined') {
      if (typeof window.updateChartererTrialBanner === 'function') {
        try { window.updateChartererTrialBanner(); } catch (_) {}
      }
    }

    // Feedback visual
    if (typeof window.showToast === 'function') {
      const linkedCount = Number(data.linked_expedientes_count || 0);
      if (linkedCount > 0) {
        window.showToast(`✅ Cuenta creada. Se vincularon ${linkedCount} expediente(s) a tu historial.`);
      } else {
        window.showToast('✅ Cuenta profesional creada con éxito.');
      }
    }
  } catch (err) {
    console.error('[registerCaptureHook] Error in registration submit:', err);
    if (errorEl) {
      errorEl.textContent = err.message || 'Error de conexión al registrar.';
      errorEl.classList.remove('hidden');
    }
  } finally {
    if (submitBtn) submitBtn.disabled = false;
    if (submitLabel) {
      const isEn = typeof window !== 'undefined' && ((typeof window.getActiveLanguage === 'function' && window.getActiveLanguage() === 'en') || (window.getPreloginLanguage?.() === 'en'));
      const isFr = typeof window !== 'undefined' && ((typeof window.getActiveLanguage === 'function' && window.getActiveLanguage() === 'fr') || (window.getPreloginLanguage?.() === 'fr'));
      submitLabel.textContent = isEn ? 'Create Account & Activate Access' : (isFr ? "Créer un Compte et Activer l'Accès" : 'Crear Cuenta y Activar Acceso');
    }
    if (submitSpinner) submitSpinner.classList.add('hidden');
  }
}

/**
 * Maneja el envío del formulario de login dentro del muro bloqueante.
 */
export async function handleLoginFormSubmit(e) {
  if (e && typeof e.preventDefault === 'function') {
    e.preventDefault();
  }

  const modal = document.getElementById('seacharter-register-modal');
  const getEl = (sel) => (typeof modal?.querySelector === 'function' ? modal.querySelector(sel) : null) || (typeof document?.getElementById === 'function' ? document.getElementById(sel.replace(/^#/, '')) : null);

  const emailInput = getEl('#login-input-email');
  const passwordInput = getEl('#login-input-password');
  const errorEl = getEl('#login-error-msg');
  const submitBtn = getEl('#login-submit-btn');
  const submitLabel = getEl('#login-submit-label');
  const submitSpinner = getEl('#login-submit-spinner');

  const email = (emailInput?.value || '').trim();
  const password = (passwordInput?.value || '').trim();

  if (!email || !email.includes('@')) {
    if (errorEl) {
      errorEl.textContent = 'Por favor ingresa un correo electrónico válido.';
      errorEl.classList.remove('hidden');
    }
    return;
  }

  if (!password) {
    if (errorEl) {
      errorEl.textContent = 'Por favor ingresa tu contraseña.';
      errorEl.classList.remove('hidden');
    }
    return;
  }

  if (submitBtn) submitBtn.disabled = true;
  if (submitLabel) submitLabel.textContent = 'Verificando…';
  if (submitSpinner) submitSpinner.classList.remove('hidden');
  if (errorEl) errorEl.classList.add('hidden');

  const roleSelect = getEl('#register-select-role');
  const trialVal = getEl('#register-input-trial')?.value;
  const requestedRole = sanitizeRole(roleSelect?.value || 'OWNER');
  const isOwnerInvite = requestedRole === 'OWNER' || trialVal === '15';

  try {
    const res = await fetch('/api/v1/owner/auth/login', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      credentials: 'include',
      body: JSON.stringify({
        email,
        password,
        requested_role: isOwnerInvite ? 'OWNER' : requestedRole,
        trial_days: isOwnerInvite ? 15 : undefined,
      })
    });

    const data = await res.json().catch(() => ({}));

    if (!res.ok || !data.success) {
      throw new Error(data.error || 'Credenciales no válidas. Por favor verifica tu correo y contraseña.');
    }

    const userId = data.user?.id || data.session?.userId || data.session?.token || '';
    const orgId = data.organization?.id || data.session?.organizationId || '';
    const orgName = data.organization?.name || data.session?.orgName || '';
    const userRole = sanitizeRole(data.user?.role || data.session?.role || 'CHARTERER');
    const userEmail = data.user?.email || data.session?.email || email;
    const subStatus = data.organization?.subscriptionStatus || data.organization?.subscription_status || data.session?.subscriptionStatus || 'TRIAL';
    const trialEndsAt = data.organization?.trialEndsAt || data.organization?.trial_ends_at || data.session?.trialEndsAt || '';
    const isOwnerTrial = userRole === 'OWNER';
    const isSuperAdmin = userRole === 'SUPER_ADMIN' || userRole === 'ADMIN' || String(userEmail).toLowerCase() === 'chartering@chartercorepro.com';

    const effectiveRole = isSuperAdmin ? 'SUPER_ADMIN' : userRole;
    const effectiveOrgName = String(userEmail).toLowerCase() === 'chartering@chartercorepro.com' ? 'Charter Core PRO' : orgName;
    const effectiveSubStatus = isSuperAdmin ? 'ACTIVE' : subStatus;

    // Resetear mapa, ruta y expediente previo antes de hidratar nueva cuenta
    if (typeof window !== 'undefined' && typeof window.resetActiveVoyageAndMapState === 'function') {
      window.resetActiveVoyageAndMapState({ clearUrl: true });
    }

    if (isSuperAdmin) {
      if (typeof window !== 'undefined' && typeof window.setCharterer60Mode === 'function') {
        window.setCharterer60Mode(false);
      }
      try {
        const plan60Keys = ['seacharter_access_mode_60', 'seacharter_charterer_60', 'seacharter_plan_60', 'seacharter_simulated_role', 'seacharter_demo_role'];
        for (const k of plan60Keys) {
          sessionStorage.removeItem(k);
          localStorage.removeItem(k);
        }
        document.body?.classList?.remove('mode-charterer-60');
      } catch (_) {}
    }

    const planTier = String(data.organization?.planTier || data.organization?.plan_tier || data.session?.planTier || data.session?.plan_tier || '').trim().toUpperCase();
    const orgType = String(data.organization?.orgType || data.organization?.org_type || '').trim().toUpperCase();

    // Resetear mapa, ruta y expediente previo antes de hidratar nueva cuenta registrada
    if (typeof window !== 'undefined' && typeof window.resetActiveVoyageAndMapState === 'function') {
      window.resetActiveVoyageAndMapState({ clearUrl: true });
    }

    const storageMap = {
      seacharter_user_id: userId,
      seacharter_organization_id: orgId,
      seacharter_org_name: effectiveOrgName,
      seacharter_owner_token: userId,
      seacharter_authenticated: 'true',
      seacharter_user_role: effectiveRole,
      seacharter_account_role: isSuperAdmin ? 'super_admin' : effectiveRole.toLowerCase(),
      seacharter_email: userEmail,
      seacharter_user_email: userEmail,
      seacharter_access_mode: isSuperAdmin ? 'FULL' : (effectiveRole === 'CHARTERER' && planTier === 'CHARTERER_PRO' ? 'FULL' : effectiveRole),
      seacharter_subscription_status: effectiveSubStatus,
      seacharter_plan_tier: planTier,
      userId: userId,
      organizationId: orgId,
      orgName: effectiveOrgName,
      token: userId,
      email: userEmail,
      user_role: effectiveRole,
      account_role: isSuperAdmin ? 'super_admin' : effectiveRole.toLowerCase(),
      access_mode: isSuperAdmin ? 'FULL' : (effectiveRole === 'CHARTERER' && planTier === 'CHARTERER_PRO' ? 'FULL' : effectiveRole),
    };
    if (orgType) storageMap.seacharter_org_type = orgType;
    if (data.organization?.kycStatus || data.organization?.kyc_status) {
      storageMap.seacharter_kyc_status = data.organization.kycStatus || data.organization.kyc_status;
    }
    if (data.organization?.kycLevel !== undefined || data.organization?.kyc_level !== undefined) {
      storageMap.seacharter_kyc_level = String(data.organization.kycLevel ?? data.organization.kyc_level);
    }
    if (effectiveRole === 'CHARTERER' && planTier === 'CHARTERER_PRO') {
      storageMap.seacharter_charterer_plan = 'PRO';
    }
    if (trialEndsAt) storageMap.seacharter_trial_ends_at = trialEndsAt;
    if (isOwnerTrial) storageMap.seacharter_trial_days = '15';

    // Evitar que queden identificadores residuales de organizaciones de sesiones previas
    if (!orgId) {
      try {
        sessionStorage.removeItem('seacharter_organization_id');
        localStorage.removeItem('seacharter_organization_id');
        sessionStorage.removeItem('organizationId');
        localStorage.removeItem('organizationId');
      } catch (_) {}
    }

    try {
      if (typeof sessionStorage !== 'undefined') {
        for (const [k, v] of Object.entries(storageMap)) {
          if (v) sessionStorage.setItem(k, String(v));
        }
        if (!isSuperAdmin) {
          sessionStorage.removeItem('seacharter_is_superadmin');
          sessionStorage.removeItem('seacharter_superadmin_privileged');
        } else {
          sessionStorage.setItem('seacharter_is_superadmin', 'true');
          sessionStorage.setItem('seacharter_superadmin_privileged', 'true');
        }
      }
      if (typeof localStorage !== 'undefined') {
        for (const [k, v] of Object.entries(storageMap)) {
          if (v) localStorage.setItem(k, String(v));
        }
        if (!isSuperAdmin) {
          localStorage.removeItem('seacharter_is_superadmin');
          localStorage.removeItem('seacharter_superadmin_privileged');
        } else {
          localStorage.setItem('seacharter_is_superadmin', 'true');
          localStorage.setItem('seacharter_superadmin_privileged', 'true');
        }
      }
    } catch (_) {}

    // Si es Cargador PRO, limpiar explícitamente cualquier residuo de modo 60€
    if (effectiveRole === 'CHARTERER' && planTier === 'CHARTERER_PRO') {
      if (typeof window !== 'undefined' && typeof window.setCharterer60Mode === 'function') {
        window.setCharterer60Mode(false);
      }
      try {
        const p60ResidualKeys = [
          'seacharter_charterer_60',
          'seacharter_plan_60',
          'seacharter_access_mode_60',
          'seacharter_superadmin_explicit_plan60'
        ];
        for (const k of p60ResidualKeys) {
          sessionStorage.removeItem(k);
          localStorage.removeItem(k);
        }
        document.body?.classList?.remove('mode-charterer-60');
      } catch (_) {}
    } else {
      // Limpiar CHARTERER_60 salvo que sea plan básico 60€
      const isPlan60 = subStatus === 'BASIC_60';
      if (!isPlan60) {
        if (typeof window !== 'undefined' && typeof window.setCharterer60Mode === 'function') {
          window.setCharterer60Mode(false);
        }
        try {
          sessionStorage.removeItem('seacharter_access_mode_60');
          document.body?.classList?.remove('mode-charterer-60');
        } catch (_) {}
      }
    }

    if (typeof window !== 'undefined' && typeof window.syncChartererPlanState === 'function') {
      try { window.syncChartererPlanState(planTier, effectiveRole, orgType); } catch (_) {}
    }

    // 1. Aterrizar y activar Modo Cargador 60€ / candados antes de desactivar el muro
    // Resetear mapa, ruta y expediente previo antes de hidratar nueva cuenta
    if (typeof window !== 'undefined' && typeof window.resetActiveVoyageAndMapState === 'function') {
      window.resetActiveVoyageAndMapState({ clearUrl: true });
    }

    if (isSuperAdmin) {
      if (typeof window !== 'undefined') {
        if (typeof window.setGlobalViewMode === 'function') {
          window.setGlobalViewMode('broker');
        }
        if (typeof window.switchTab === 'function') {
          window.switchTab('map');
        }
      }
    } else {
      navigateToRolePortal(userRole, planTier, orgType);
    }

    // 2. Hidratación de sesión
    if (typeof window !== 'undefined') {
      window.currentUser = {
        id: userId,
        userId: userId,
        organizationId: orgId,
        organization_id: orgId,
        orgName: effectiveOrgName,
        email: userEmail,
        role: effectiveRole,
        fullName: data.user?.fullName || data.user?.full_name || data.session?.fullName || ''
      };
      if (typeof window.refreshUserSession === 'function') {
        try { window.refreshUserSession(); } catch (_) {}
      }
      if (typeof window.hydrateAccountRoleLock === 'function') {
        try { window.hydrateAccountRoleLock(); } catch (_) {}
      }
      if (typeof window.updateHeaderAuthButton === 'function') {
        try { window.updateHeaderAuthButton(); } catch (_) {}
      }
      if (typeof window.updateSidebarRolePill === 'function') {
        try { window.updateSidebarRolePill(); } catch (_) {}
      }
      window.dispatchEvent(new CustomEvent('seacharter:auth-changed', {
        detail: { user: window.currentUser, session: data.session }
      }));
      if (typeof window.refreshOwnerPortalFleet === 'function') {
        try { window.refreshOwnerPortalFleet(); } catch (_) {}
      }
    }

    // 3. Limpiar parámetros, desactivar muro y ocultar modal
    if (typeof window !== 'undefined' && typeof window.resetDirectLoginForm === 'function') {
      window.resetDirectLoginForm();
    }
    cleanRegisterUrlParams();
    deactivateRegisterGate();
    const modal = document.getElementById('seacharter-register-modal');
    if (modal) modal.classList.add('hidden');

    // 4. Disparar evento auth-changed y refrescar banner de prueba
    if (typeof window !== 'undefined') {
      if (typeof window.updateChartererTrialBanner === 'function') {
        try { window.updateChartererTrialBanner(); } catch (_) {}
      }
    }

    if (typeof window.showToast === 'function') {
      window.showToast('✅ Sesión iniciada con éxito.');
    }
  } catch (err) {
    console.error('[registerCaptureHook] Error in login submit:', err);
    if (errorEl) {
      errorEl.textContent = err.message || 'Error al iniciar sesión.';
      errorEl.classList.remove('hidden');
    }
  } finally {
    if (submitBtn) submitBtn.disabled = false;
    if (submitLabel) {
      const isEn = typeof window !== 'undefined' && ((typeof window.getActiveLanguage === 'function' && window.getActiveLanguage() === 'en') || (window.getPreloginLanguage?.() === 'en'));
      const isFr = typeof window !== 'undefined' && ((typeof window.getActiveLanguage === 'function' && window.getActiveLanguage() === 'fr') || (window.getPreloginLanguage?.() === 'fr'));
      submitLabel.textContent = isEn ? 'Sign In' : (isFr ? 'Se Connecter' : 'Entrar');
    }
    if (submitSpinner) submitSpinner.classList.add('hidden');
  }
}

/**
 * Inicializador principal del hook de captura de registro.
 * Se ejecuta al cargar la página para detectar ?register=1
 */
export function initRegisterCaptureHook() {
  if (typeof window === 'undefined') return;

  const parsed = parseRegisterInviteParams();
  if (!parsed.isRegister) {
    return;
  }

  // 1. Si el usuario YA está autenticado:
  if (isUserAuthenticated()) {
    showAlreadyLoggedInNotice(parsed);
    cleanRegisterUrlParams();
    return;
  }

  // 2. Si el usuario NO está autenticado:
  activateRegisterGate();
  openRegisterModal({
    role: parsed.role,
    email: parsed.email,
    ref: parsed.ref,
    company: parsed.company,
    trial: parsed.trial,
  });
}

// Auto-inicializar cuando el DOM esté listo en entorno navegador
if (typeof window !== 'undefined') {
  window.initRegisterCaptureHook = initRegisterCaptureHook;
  window.openRegisterModal = openRegisterModal;
  window.closeRegisterModal = closeRegisterModal;
  window.isUserAuthenticated = isUserAuthenticated;
  window.activateRegisterGate = activateRegisterGate;
  window.deactivateRegisterGate = deactivateRegisterGate;
  window.translateRegisterModal = translateRegisterModal;

  if (document.readyState === 'loading') {
    document.addEventListener('DOMContentLoaded', () => initRegisterCaptureHook(), { once: true });
  } else {
    initRegisterCaptureHook();
  }
}

export default {
  isUserAuthenticated,
  activateRegisterGate,
  deactivateRegisterGate,
  showAlreadyLoggedInNotice,
  navigateToRolePortal,
  openRegisterModal,
  closeRegisterModal,
  switchAuthTab,
  translateRegisterModal,
  handleRegisterFormSubmit,
  handleLoginFormSubmit,
  initRegisterCaptureHook,
};
