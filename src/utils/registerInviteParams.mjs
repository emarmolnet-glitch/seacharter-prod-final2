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
  if (normalized === 'SHIPOWNER' || normalized === 'OWN' || normalized === 'ARMADOR') {
    return 'OWNER';
  }
  if (normalized === 'PORT_AGENT' || normalized === 'CONSIGNATARIO') {
    return 'AGENT';
  }
  if (normalized === 'SHIPPER' || normalized === 'CARGADOR' || normalized === 'FLETADOR') {
    return 'CHARTERER';
  }
  return ALLOWED_ROLES.includes(normalized) ? normalized : fallback;
}

/**
 * Valida formato básico de email, recorta espacios y neutraliza payloads maliciosos.
 * Descodifica secuencias URL (%40 -> @) de forma segura.
 * Longitud máxima: 160 caracteres.
 */
export function sanitizeEmail(emailCandidate) {
  if (!emailCandidate || typeof emailCandidate !== 'string') {
    return '';
  }
  let str = emailCandidate.trim().slice(0, 160);
  if (str.includes('%')) {
    try { str = decodeURIComponent(str); } catch (_) {}
  }
  str = str.trim();
  // Rechazar o neutralizar caracteres peligrosos que sugieran inyección XSS o HTML
  if (/[<>"'\\;`{}|]/.test(str)) {
    return '';
  }
  // Validación de formato básico de correo electrónico
  const basicEmailRegex = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;
  if (!basicEmailRegex.test(str)) {
    return '';
  }
  return str.toLowerCase();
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
  let str = refCandidate;
  if (str.includes('%')) {
    try { str = decodeURIComponent(str); } catch (_) {}
  }
  // Filtrar solo caracteres seguros: alfanuméricos, guiones, barras y espacios
  const clean = str.replace(/[^a-zA-Z0-9\-_/ ]/g, '').trim().slice(0, 64);
  return clean;
}

/**
 * Limpia caracteres peligrosos del nombre de empresa o razón social.
 * Utiliza soporte Unicode (\p{L}\p{N}) para conservar acentos, tildes, ñ y caracteres internacionales.
 * Convierte '+' a espacios y decodifica entidades %XX.
 * Longitud máxima: 120 caracteres.
 */
export function sanitizeCompany(companyCandidate) {
  if (!companyCandidate || typeof companyCandidate !== 'string') {
    return '';
  }
  let str = companyCandidate.trim().slice(0, 120);
  if (str.includes('+')) {
    str = str.replace(/\+/g, ' ');
  }
  if (str.includes('%')) {
    try { str = decodeURIComponent(str); } catch (_) {}
  }
  const clean = str.replace(/[^\p{L}\p{N}\-_/.&, ]/gu, '').trim().slice(0, 120);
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

  let rawEmail = params.get('email') || '';
  if (rawEmail.includes('%')) {
    try { rawEmail = decodeURIComponent(rawEmail); } catch (_) {}
  }
  const email = sanitizeEmail(rawEmail);

  let rawRef = params.get('ref') || '';
  if (rawRef.includes('%')) {
    try { rawRef = decodeURIComponent(rawRef); } catch (_) {}
  }
  const ref = sanitizeRef(rawRef);

  let rawCompany = params.get('company') || params.get('agency') || '';
  if (rawCompany.includes('+')) {
    rawCompany = rawCompany.replace(/\+/g, ' ');
  }
  if (rawCompany.includes('%')) {
    try { rawCompany = decodeURIComponent(rawCompany); } catch (_) {}
  }
  const company = sanitizeCompany(rawCompany);

  const rawTrial = (params.get('trial') || '').trim();
  const trial = rawTrial === '15' ? 15 : (Number(rawTrial) > 0 ? Number(rawTrial) : null);

  return {
    isRegister,
    role,
    email,
    ref,
    hasRef: Boolean(ref),
    company,
    trial,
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
    ['register', 'role', 'email', 'ref', 'company', 'agency', 'trial'].forEach((k) => {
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
  sanitizeCompany,
  parseRegisterInviteParams,
  cleanRegisterUrlParams,
};
