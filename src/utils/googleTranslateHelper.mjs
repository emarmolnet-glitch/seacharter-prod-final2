/**
 * Utilidades de integración robusta con el widget de Google Translate (googtrans / .goog-te-combo)
 * y protección notranslate para evitar bucles, peticiones 502 y congelamiento de idiomas.
 */

export const NATIVE_LANGS = Object.freeze(['es', 'en']);

export function isNativeLang(lang) {
  if (!lang || typeof lang !== 'string') return false;
  const normalized = lang.toLowerCase().trim().split('-')[0];
  return NATIVE_LANGS.includes(normalized);
}

export function clearGoogleTranslateCookies(doc = (typeof document !== 'undefined' ? document : null), win = (typeof window !== 'undefined' ? window : null)) {
  if (!doc) return;
  try {
    const expiry = 'expires=Thu, 01 Jan 1970 00:00:00 UTC; Max-Age=0; path=/;';
    
    // 1. Sin dominio explícito (ámbito de host/ruta actual)
    doc.cookie = 'googtrans=; ' + expiry;
    doc.cookie = 'googtrans=; expires=Thu, 01 Jan 1970 00:00:00 UTC; Max-Age=0;';

    const host = (win && win.location && win.location.hostname) ? win.location.hostname : ((typeof location !== 'undefined' && location.hostname) ? location.hostname : '');
    if (host && host !== 'localhost') {
      // 2. Con hostname exacto (con y sin punto inicial)
      doc.cookie = 'googtrans=; ' + expiry + ' domain=' + host + ';';
      doc.cookie = 'googtrans=; ' + expiry + ' domain=.' + host + ';';

      // 3. Con dominio padre
      const parts = host.split('.');
      if (parts.length >= 2) {
        doc.cookie = 'googtrans=; ' + expiry + ' domain=.' + parts.slice(-2).join('.') + ';';
        doc.cookie = 'googtrans=; ' + expiry + ' domain=' + parts.slice(-2).join('.') + ';';
      }
      if (host.includes('netlify.app')) {
        doc.cookie = 'googtrans=; ' + expiry + ' domain=.netlify.app;';
        doc.cookie = 'googtrans=; ' + expiry + ' domain=netlify.app;';
      }
      if (host.includes('chartercorepro.com')) {
        doc.cookie = 'googtrans=; ' + expiry + ' domain=.chartercorepro.com;';
        doc.cookie = 'googtrans=; ' + expiry + ' domain=chartercorepro.com;';
      }
    }
  } catch (e) {
    if (typeof console !== 'undefined' && console.warn) {
      console.warn('[clearGoogleTranslateCookies] Error expirando cookies googtrans:', e);
    }
  }
}

export function setGoogTransCookie(targetLang, doc = (typeof document !== 'undefined' ? document : null), win = (typeof window !== 'undefined' ? window : null)) {
  if (!doc || !targetLang) return;
  try {
    const cookieVal = '/es/' + targetLang;
    doc.cookie = 'googtrans=' + cookieVal + '; path=/; SameSite=Lax';

    const host = (win && win.location && win.location.hostname) ? win.location.hostname : ((typeof location !== 'undefined' && location.hostname) ? location.hostname : '');
    if (host && host !== 'localhost') {
      doc.cookie = 'googtrans=' + cookieVal + '; path=/; domain=' + host + '; SameSite=Lax';
      doc.cookie = 'googtrans=' + cookieVal + '; path=/; domain=.' + host + '; SameSite=Lax';
      const parts = host.split('.');
      if (parts.length >= 2) {
        doc.cookie = 'googtrans=' + cookieVal + '; path=/; domain=.' + parts.slice(-2).join('.') + '; SameSite=Lax';
      }
      if (host.includes('netlify.app')) {
        doc.cookie = 'googtrans=' + cookieVal + '; path=/; domain=.netlify.app; SameSite=Lax';
      }
      if (host.includes('chartercorepro.com')) {
        doc.cookie = 'googtrans=' + cookieVal + '; path=/; domain=.chartercorepro.com; SameSite=Lax';
      }
    }
  } catch (e) {
    if (typeof console !== 'undefined' && console.warn) {
      console.warn('[setGoogTransCookie] Error setting cookie:', e);
    }
  }
}

export function setNotranslateProtection(enable, doc = (typeof document !== 'undefined' ? document : null)) {
  if (!doc) return;
  try {
    if (enable) {
      if (doc.documentElement) {
        doc.documentElement.classList.add('notranslate');
        doc.documentElement.setAttribute('translate', 'no');
      }
      if (doc.body) {
        doc.body.classList.add('notranslate');
        doc.body.setAttribute('translate', 'no');
      }
    } else {
      if (doc.documentElement) {
        doc.documentElement.classList.remove('notranslate');
        doc.documentElement.removeAttribute('translate');
      }
      if (doc.body) {
        doc.body.classList.remove('notranslate');
        doc.body.removeAttribute('translate');
      }
    }
  } catch (e) {}
}

export const clearGoogTransCookie = clearGoogleTranslateCookies;
