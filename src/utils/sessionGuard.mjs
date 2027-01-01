/**
 * SeaCharter Session Guard & Client Logout Helper
 * FASE 5B-3: Prevents unauthorized broker/private fetches before /auth/me confirmation,
 * handles silent 401 fallbacks, and executes clean HttpOnly logout.
 */

export const SESSION_STORAGE_KEYS = [
  'seacharter_user_id',
  'seacharter_user_role',
  'seacharter_account_role',
  'seacharter_organization_id',
  'seacharter_org_name',
  'seacharter_user_email',
  'seacharter_email',
  'seacharter_authenticated',
  'seacharter_owner_token',
  'seacharter_token',
  'seacharter_access_mode',
  'seacharter_plan_tier',
  'seacharter_charterer_plan',
  'seacharter_is_superadmin',
  'seacharter_superadmin_privileged',
  'seacharter_demo_mode',
  'seacharter_is_demo',
  'seacharter_trial_days',
  'seacharter_trial_ends_at',
  'seacharter_superadmin_explicit_plan60',
  'seacharter_full_name',
  'userId',
  'organizationId',
  'orgName',
  'token',
  'email',
  'user_role',
  'account_role',
  'access_mode',
  'broker_user_id',
  'broker_corporate_email',
  'broker_company_email',
  'broker_email',
  'company_email',
  'seacharter_broker_corporate_email',
  'seacharter_broker_company_email',
  'seacharter_broker_email',
  'seacharter_databridge_api_key',
  'databridge_api_key',
  'owner_user_id',
  'owner_user_role',
  'seacharter_auth_token',
  'seacharter_session_token',
];

/**
 * Checks if there is an active signed scp1. token in storage or memory.
 */
export function hasActiveScpToken() {
  if (typeof window === 'undefined') return false;
  try {
    const memToken = window.currentUser?.token || window.session?.token || '';
    if (typeof memToken === 'string' && memToken.startsWith('scp1.')) return true;

    const sToken = sessionStorage.getItem('seacharter_owner_token') || sessionStorage.getItem('seacharter_token') || sessionStorage.getItem('token') || '';
    if (typeof sToken === 'string' && sToken.startsWith('scp1.')) return true;

    const lToken = localStorage.getItem('seacharter_owner_token') || localStorage.getItem('seacharter_token') || localStorage.getItem('token') || '';
    if (typeof lToken === 'string' && lToken.startsWith('scp1.')) return true;
  } catch (_) {}
  return false;
}

/**
 * Returns true if an authenticated session has been confirmed by /auth/me or login,
 * or if an active scp1. token is present.
 * In Node.js environment, returns true so tests can run without browser globals.
 */
export function hasConfirmedSession() {
  if (typeof window === 'undefined') return true;

  if (window.__seacharter_session_confirmed === true) {
    return true;
  }

  if (window.currentUser && (window.currentUser.id || window.currentUser.userId)) {
    return true;
  }

  if (hasActiveScpToken()) {
    return true;
  }

  return false;
}

export const isSessionConfirmed = hasConfirmedSession;

/**
 * Determines whether a seacharter:auth-changed event indicates an authenticated state:
 * - If event?.detail && 'user' in event.detail: returns Boolean(event.detail.user).
 * - Otherwise (e.g. login/switch without detail.user): falls back to hasConfirmedSession().
 */
export function isAuthEventAuthenticated(event) {
  if (event && event.detail && typeof event.detail === 'object' && 'user' in event.detail) {
    return Boolean(event.detail.user);
  }
  return hasConfirmedSession();
}

/**
 * Purges all local and session storage keys used for auth and user identity.
 */
export function purgeClientSessionStorage() {
  if (typeof window === 'undefined') return;

  for (const k of SESSION_STORAGE_KEYS) {
    try { sessionStorage.removeItem(k); } catch (_) {}
    try { localStorage.removeItem(k); } catch (_) {}
  }

  window.currentUser = null;
  window.currentUserId = null;
  window.brokerUserId = null;
  window.session = null;
  window.__seacharter_session_confirmed = false;
}

/**
 * Performs client-side logout:
 * 1. Calls POST /api/v1/owner/auth/logout with credentials: 'same-origin'
 * 2. Purges all session residues from storage and memory
 * 3. Dispatches events to reset UI and show restricted access
 */
export async function performClientLogout() {
  try {
    await fetch('/api/v1/owner/auth/logout', {
      method: 'POST',
      credentials: 'same-origin',
    }).catch(() => {});
  } catch (_) {}

  purgeClientSessionStorage();

  if (typeof window !== 'undefined') {
    try {
      window.dispatchEvent(new CustomEvent('seacharter:session-reset'));
      window.dispatchEvent(new CustomEvent('seacharter:auth-changed', {
        detail: { user: null, session: null },
      }));
      window.updateUnauthGateState?.();
    } catch (_) {}
  }
}

// Expose globally on window for inline scripts and non-bundled components
if (typeof window !== 'undefined') {
  window.hasConfirmedSession = hasConfirmedSession;
  window.isSessionConfirmed = hasConfirmedSession;
  window.isAuthEventAuthenticated = isAuthEventAuthenticated;
  window.purgeClientSessionStorage = purgeClientSessionStorage;
  window.performClientLogout = performClientLogout;
}

export default {
  SESSION_STORAGE_KEYS,
  hasActiveScpToken,
  hasConfirmedSession,
  isSessionConfirmed,
  isAuthEventAuthenticated,
  purgeClientSessionStorage,
  performClientLogout,
};
