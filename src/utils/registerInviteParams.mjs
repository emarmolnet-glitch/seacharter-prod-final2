/**
 * Helper puro y testeable para parsear y sanear parámetros de registro
 * desde tarjetas de captación: /?register=1&role=...&email=...&ref=...
 */

export const ALLOWED_ROLES = ['CHARTERER', 'OWNER', 'BROKER', 'AGENT'];
export const DEFAULT_ROLE = 'CHARTERER';

/**
 * Sanea y valida el rol recibido contra la whitelist estricta ['CHARTERER', 'OWNER', 'BROKER', 'AGENT'].
 * Si llega un valor desconocido, nulo o vacío, cae de forma segura al rol por defecto sin romper.
 */
export function sanitizeRole(roleCandidate, fallback = DEFAULT_ROLE) {
  if (!roleCandidate || typeof roleCandidate !== 'string') {
    return fallback;
  }
  const normalized = roleCandidate.trim().toUpperCase();
  return ALLOWED_ROLES.includes(normalized) ? normalized : fallback;
}

/**
 * Valida formato básico de email, recorta espacios y neutraliza payloads maliciosos.
 * Longitud máxima: 160 caracteres.
 */
export function sanitizeEmail(emailCandidate) {
  if (!emailCandidate || typeof emailCandidate !== 'string') {
    return '';
  }
  const trimmed = emailCandidate.trim().slice(0, 160);
  // Rechazar o neutralizar caracteres peligrosos que sugieran inyección XSS o HTML
  if (/[<>"'\\;`{}|]/.test(trimmed)) {
    return '';
  }
  // Validación de formato básico de correo electrónico
  const basicEmailRegex = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;
  if (!basicEmailRegex.test(trimmed)) {
    return '';
  }
  return trimmed.toLowerCase();
}

/**
 * Limpia caracteres peligrosos del identificador de expediente ref.
 * Permite únicamente caracteres alfanuméricos, guiones, barras, subrayados y espacios.
 * Longitud máxima: 64 caracteres.
 */
export function sanitizeRef(refCandidate) {
  if (!refCandidate || typeof refCandidate !== 'string') {
    return '';
  }
  // Filtrar solo caracteres seguros: alfanuméricos, guiones, barras y espacios
  const clean = refCandidate.replace(/[^a-zA-Z0-9\-_/ ]/g, '').trim().slice(0, 64);
  return clean;
}

/**
 * Parsea y sanea los parámetros de búsqueda de la URL (searchQuery o window.location.search).
 * Devuelve un objeto con valores tipados y seguros.
 */
export function parseRegisterInviteParams(searchQuery, defaultRole = DEFAULT_ROLE) {
  let search = searchQuery;
  if (search === undefined && typeof window !== 'undefined' && window.location) {
    search = window.location.search || '';
  }
  if (typeof search !== 'string') {
    search = String(search || '');
  }

  const params = new URLSearchParams(search.startsWith('?') ? search.slice(1) : search);
  const rawRegister = (params.get('register') || '').trim().toLowerCase();
  const isRegister = rawRegister === '1' || rawRegister === 'true';

  const role = sanitizeRole(params.get('role'), defaultRole);
  const email = sanitizeEmail(params.get('email'));
  const ref = sanitizeRef(params.get('ref'));

  return {
    isRegister,
    role,
    email,
    ref,
    hasRef: Boolean(ref),
  };
}

/**
 * Limpia los parámetros de registro de la URL activa en el navegador usando replaceState
 * para evitar que al refrescar la página (F5) se reabra el modal.
 */
export function cleanRegisterUrlParams() {
  if (typeof window === 'undefined' || !window.location || !window.history) {
    return;
  }
  try {
    const url = new URL(window.location.href);
    let changed = false;
    ['register', 'role', 'email', 'ref'].forEach((k) => {
      if (url.searchParams.has(k)) {
        url.searchParams.delete(k);
        changed = true;
      }
    });
    if (changed) {
      const remainingSearch = url.searchParams.toString();
      const cleanUrl = url.pathname + (remainingSearch ? '?' + remainingSearch : '') + url.hash;
      window.history.replaceState({}, document.title, cleanUrl);
    }
  } catch (err) {
    console.warn('[registerInviteParams] Note cleaning URL parameters:', err);
  }
}

export default {
  ALLOWED_ROLES,
  DEFAULT_ROLE,
  sanitizeRole,
  sanitizeEmail,
  sanitizeRef,
  parseRegisterInviteParams,
  cleanRegisterUrlParams,
};
