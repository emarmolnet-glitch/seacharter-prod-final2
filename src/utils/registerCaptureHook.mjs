/**
 * SeaCharter Core PRO - Enganche de Registro desde Tarjetas de Captación
 * Gestiona ?register=1&role=...&email=...&ref=...
 */

import {
  parseRegisterInviteParams,
  cleanRegisterUrlParams,
  sanitizeRole,
  sanitizeEmail,
  sanitizeRef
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
 * Redirige al portal correspondiente al rol especificado y aplica los candados de rol.
 */
export function navigateToRolePortal(role) {
  if (typeof window === 'undefined') return;
  const targetRole = sanitizeRole(role);

  try {
    if (targetRole === 'CHARTERER') {
      if (typeof window.setCharterer60Mode === 'function') window.setCharterer60Mode(false);
      if (typeof window.setAccountRoleLock === 'function') window.setAccountRoleLock('charterer');
      if (typeof window.setGlobalViewMode === 'function') window.setGlobalViewMode('charterer');
      if (typeof window.switchTab === 'function') window.switchTab('SHIPPER');
    } else if (targetRole === 'OWNER') {
      if (typeof window.setCharterer60Mode === 'function') window.setCharterer60Mode(false);
      if (typeof window.setAccountRoleLock === 'function') window.setAccountRoleLock('owner');
      if (typeof window.setGlobalViewMode === 'function') window.setGlobalViewMode('owner');
      if (typeof window.switchTab === 'function') window.switchTab('OWNER');
    } else if (targetRole === 'AGENT') {
      if (typeof window.setCharterer60Mode === 'function') window.setCharterer60Mode(false);
      if (typeof window.setAccountRoleLock === 'function') window.setAccountRoleLock('agent');
      if (typeof window.setGlobalViewMode === 'function') window.setGlobalViewMode('agent');
      if (typeof window.switchTab === 'function') window.switchTab('AGENTS');
    } else {
      // BROKER
      if (typeof window.setCharterer60Mode === 'function') window.setCharterer60Mode(false);
      if (typeof window.setAccountRoleLock === 'function') window.setAccountRoleLock('broker');
      if (typeof window.setGlobalViewMode === 'function') window.setGlobalViewMode('broker');
      if (typeof window.switchTab === 'function') window.switchTab('BROKER');
    }
  } catch (err) {
    console.warn('[registerCaptureHook] Error navigating to role portal:', err);
  }
}

/**
 * Crea o retorna el elemento DOM del modal de registro.
 */
export function ensureRegisterModalElement() {
  if (typeof document === 'undefined') return null;

  let modal = document.getElementById('seacharter-register-modal');
  if (modal) return modal;

  modal = document.createElement('div');
  modal.id = 'seacharter-register-modal';
  modal.setAttribute('data-modal-backdrop', 'true');
  modal.className = 'sc-modal-backdrop hidden fixed inset-0 z-[230] flex items-center justify-center p-4 bg-slate-900/60 backdrop-blur-xs select-none';
  modal.setAttribute('role', 'dialog');
  modal.setAttribute('aria-modal', 'true');
  modal.setAttribute('aria-labelledby', 'seacharter-register-modal-title');

  modal.innerHTML = `
    <div class="bg-white rounded-2xl border border-slate-200 shadow-2xl w-full max-w-md overflow-hidden flex flex-col text-slate-800 animate-in fade-in zoom-in-95 duration-150">
      <!-- Header -->
      <div class="px-6 py-4.5 border-b border-slate-100 flex items-start justify-between bg-gradient-to-r from-slate-900 to-indigo-950 text-white">
        <div class="flex items-center gap-3">
          <div class="w-9 h-9 rounded-xl bg-indigo-500/20 border border-indigo-400/30 flex items-center justify-center text-indigo-300 text-base shrink-0">
            <span id="register-header-icon">⚓</span>
          </div>
          <div>
            <span class="inline-flex items-center gap-1 px-2 py-0.5 rounded text-[10px] font-bold uppercase tracking-wider bg-indigo-500/20 text-indigo-200 border border-indigo-400/20 mb-0.5">
              Alta Rápida · SeaCharter Core PRO
            </span>
            <h3 id="seacharter-register-modal-title" class="text-sm font-bold text-white leading-tight">
              Crear Cuenta Profesional
            </h3>
          </div>
        </div>
        <button type="button" id="register-close-btn" class="text-slate-400 hover:text-white p-1 rounded-lg hover:bg-white/10 transition text-lg leading-none cursor-pointer" aria-label="Cerrar">&times;</button>
      </div>

      <!-- Franja de vinculación de expediente (discreta, solo cuando viene ref) -->
      <div id="register-ref-banner-container" class="px-6 pt-4 pb-0 hidden">
        <div id="register-ref-banner" class="p-3 rounded-xl bg-indigo-50/90 border border-indigo-200 text-indigo-950 text-xs flex items-start gap-2.5 shadow-xs">
          <span class="text-indigo-600 font-bold shrink-0 text-sm mt-0.5">📁</span>
          <span id="register-ref-banner-text" class="font-semibold leading-relaxed"></span>
        </div>
      </div>

      <!-- Body / Form -->
      <form id="seacharter-register-form" class="p-6 space-y-4 text-xs">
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
            <option value="CHARTERER">Cargador / Fletador (Portal Cargador)</option>
            <option value="OWNER">Armador / Naviera (Portal Armador & Flota)</option>
            <option value="BROKER">Bróker Marítimo (Mesa Bóveda Bróker)</option>
            <option value="AGENT">Consignatario / Agencia Portuaria (Portal Consignatario)</option>
          </select>
        </div>

        <input type="hidden" id="register-input-ref" name="ref" value="" />

        <div class="pt-2">
          <button
            type="submit"
            id="register-submit-btn"
            class="w-full py-2.5 px-4 rounded-xl bg-indigo-600 hover:bg-indigo-700 text-white font-bold text-xs shadow-md hover:shadow-lg transition duration-150 cursor-pointer flex items-center justify-center gap-2"
          >
            <span id="register-submit-label">Crear Cuenta y Activar Acceso</span>
            <span id="register-submit-spinner" class="hidden">⏳</span>
          </button>
        </div>

        <p class="text-[10px] text-slate-400 text-center leading-tight">
          Al registrarte aceptas las condiciones operativas y el cifrado Zero-Leak de SeaCharter Core PRO.
        </p>
      </form>
    </div>
  `;

  document.body.appendChild(modal);

  // Wire up close button and backdrop click
  const closeBtn = modal.querySelector('#register-close-btn');
  if (closeBtn) {
    closeBtn.onclick = () => closeRegisterModal();
  }
  modal.onclick = (e) => {
    if (e.target === modal) closeRegisterModal();
  };

  // Wire up form submission
  const form = modal.querySelector('#seacharter-register-form');
  if (form) {
    form.onsubmit = handleRegisterFormSubmit;
  }

  return modal;
}

/**
 * Abre el modal de registro y precarga los campos email, role y ref.
 */
export function openRegisterModal({ role, email, ref } = {}) {
  const modal = ensureRegisterModalElement();
  if (!modal) return;

  const targetRole = sanitizeRole(role);
  const targetEmail = sanitizeEmail(email);
  const targetRef = sanitizeRef(ref);

  const emailInput = document.getElementById('register-input-email');
  if (emailInput && targetEmail) {
    emailInput.value = targetEmail;
  }

  const roleSelect = document.getElementById('register-select-role');
  if (roleSelect && targetRole) {
    roleSelect.value = targetRole;
  }

  const refInput = document.getElementById('register-input-ref');
  if (refInput) {
    refInput.value = targetRef || '';
  }

  // Franja discreta de expediente si ref viene informado
  const bannerContainer = document.getElementById('register-ref-banner-container');
  const bannerText = document.getElementById('register-ref-banner-text');

  if (bannerContainer && bannerText) {
    if (targetRef) {
      // Uso estricto de textContent para evitar cualquier inyección XSS
      bannerText.textContent = `Activando acceso para el expediente ${targetRef} · Al crear tu cuenta vincularemos automáticamente tu historial asociado a este correo.`;
      bannerContainer.classList.remove('hidden');
    } else {
      bannerText.textContent = '';
      bannerContainer.classList.add('hidden');
    }
  }

  // Reset error
  const errorMsg = document.getElementById('register-error-msg');
  if (errorMsg) {
    errorMsg.classList.add('hidden');
    errorMsg.textContent = '';
  }

  // Update header icon
  const headerIcon = document.getElementById('register-header-icon');
  if (headerIcon) {
    headerIcon.textContent = targetRole === 'OWNER' ? '🚢' : targetRole === 'BROKER' ? '💼' : '⚓';
  }

  modal.classList.remove('hidden');
}

/**
 * Cierra el modal de registro y limpia los parámetros de la URL.
 */
export function closeRegisterModal() {
  const modal = document.getElementById('seacharter-register-modal');
  if (modal) {
    modal.classList.add('hidden');
  }
  cleanRegisterUrlParams();
}

/**
 * Maneja el envío del formulario de registro y llamada al backend serverless.
 */
export async function handleRegisterFormSubmit(e) {
  if (e && typeof e.preventDefault === 'function') {
    e.preventDefault();
  }

  const emailInput = document.getElementById('register-input-email');
  const passwordInput = document.getElementById('register-input-password');
  const fullnameInput = document.getElementById('register-input-fullname');
  const roleSelect = document.getElementById('register-select-role');
  const refInput = document.getElementById('register-input-ref');

  const errorEl = document.getElementById('register-error-msg');
  const submitBtn = document.getElementById('register-submit-btn');
  const submitLabel = document.getElementById('register-submit-label');
  const submitSpinner = document.getElementById('register-submit-spinner');

  const email = (emailInput?.value || '').trim();
  const password = (passwordInput?.value || '').trim();
  const fullName = (fullnameInput?.value || '').trim();
  const role = sanitizeRole(roleSelect?.value || 'CHARTERER');
  const ref = sanitizeRef(refInput?.value || '');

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

  // Disable button & show loading state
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
        ref
      })
    });

    const data = await res.json().catch(() => ({}));

    // Manejo de conflicto (cuenta existente): bloquear secuestro y orientar al login
    if (res.status === 409) {
      if (errorEl) {
        errorEl.textContent = data.error || 'Ya existe una cuenta registrada con este correo electrónico. Por favor, inicia sesión.';
        errorEl.classList.remove('hidden');
      }
      return;
    }

    if (!res.ok || !data.success) {
      throw new Error(data.error || 'No se pudo completar el registro. Inténtalo de nuevo.');
    }

    // Almacenar credenciales de sesión en cliente
    const userId = data.user?.id || data.session?.userId || data.session?.token || '';
    if (userId) {
      try {
        if (typeof sessionStorage !== 'undefined') sessionStorage.setItem('seacharter_user_id', userId);
        if (typeof localStorage !== 'undefined') localStorage.setItem('seacharter_user_id', userId);
      } catch (_) {}
    }
    try {
      if (typeof sessionStorage !== 'undefined') sessionStorage.setItem('seacharter_authenticated', 'true');
      if (typeof localStorage !== 'undefined') localStorage.setItem('seacharter_authenticated', 'true');
    } catch (_) {}

    // Actualizar window.currentUser y disparar hidratación/refresco de sesión
    if (typeof window !== 'undefined') {
      window.currentUser = data.user || {
        id: userId,
        email,
        role,
        fullName
      };
      if (typeof window.refreshUserSession === 'function') {
        try { window.refreshUserSession(); } catch (_) {}
      }
      if (typeof window.hydrateAccountRoleLock === 'function') {
        try { window.hydrateAccountRoleLock(); } catch (_) {}
      }
      window.dispatchEvent(new CustomEvent('seacharter:auth-changed', {
        detail: { user: window.currentUser, session: data.session }
      }));
    }

    // Limpiar ?register=1... de la URL
    cleanRegisterUrlParams();

    // Cerrar modal
    const modal = document.getElementById('seacharter-register-modal');
    if (modal) modal.classList.add('hidden');

    // Aterrizar directamente en el portal/pestaña correspondiente al rol registrado
    navigateToRolePortal(role);

    // Feedback visual
    if (typeof window.showToast === 'function') {
      const linkedCount = Number(data.linked_expedientes_count || 0);
      if (linkedCount > 0) {
        window.showToast(`✅ Cuenta creada. Se vincularon ${linkedCount} expediente(s) a tu historial.`);
      } else {
        window.showToast('✅ Cuenta creada con éxito en SeaCharter Core PRO.');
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
    if (submitLabel) submitLabel.textContent = 'Crear Cuenta y Activar Acceso';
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
    navigateToRolePortal(parsed.role);
    cleanRegisterUrlParams();
    return;
  }

  // 2. Si el usuario NO está autenticado:
  openRegisterModal({
    role: parsed.role,
    email: parsed.email,
    ref: parsed.ref
  });
}

// Auto-inicializar cuando el DOM esté listo en entorno navegador
if (typeof window !== 'undefined') {
  window.initRegisterCaptureHook = initRegisterCaptureHook;
  window.openRegisterModal = openRegisterModal;
  window.closeRegisterModal = closeRegisterModal;
  window.isUserAuthenticated = isUserAuthenticated;

  if (document.readyState === 'loading') {
    document.addEventListener('DOMContentLoaded', () => initRegisterCaptureHook(), { once: true });
  } else {
    initRegisterCaptureHook();
  }
}

export default {
  isUserAuthenticated,
  navigateToRolePortal,
  openRegisterModal,
  closeRegisterModal,
  handleRegisterFormSubmit,
  initRegisterCaptureHook,
};
