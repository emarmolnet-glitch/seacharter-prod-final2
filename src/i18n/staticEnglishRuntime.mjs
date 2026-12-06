/**
 * src/i18n/staticEnglishRuntime.mjs
 * SeaCharter Core PRO - Definitive Native Static English Runtime Engine
 *
 * Synchronous, zero-flicker English translation engine (window.tr)
 * Zero <font> nodes, zero background MutationObservers, exact maritime terminology.
 */

import { EN_DICT } from './enDict.mjs';

// ---------------------------------------------------------------------------
// 1. Dynamic Regex Patterns for variables, rates, numbers, dates
// ---------------------------------------------------------------------------
export const DYNAMIC_EN_PATTERNS = [
  // ^(\d+(?:[.,]\d+)?)\s*días$ ➔ $1 days
  {
    regex: /^([\d.,]+)\s*días$/i,
    replace: (_m, d) => `${d} days`
  },
  // ^\$([\d,.-]+)\s*\/\s*día$ ➔ $$1 / day
  {
    regex: /^\$([\d,.-]+)\s*\/\s*día$/i,
    replace: (_m, v) => `$${v} / day`
  },
  // ^Ruta:\s*(.+?)\s*→\s*(.+)$ ➔ Route: $1 → $2
  {
    regex: /^Ruta:\s*(.+?)\s*→\s*(.+)$/i,
    replace: (_m, pol, pod) => `Route: ${pol} → ${pod}`
  },
  // ^TCE Proyectado:\s*(.+?)\s*\/\s*día$ ➔ Projected TCE: $1 / day
  {
    regex: /^TCE Proyectado:\s*(.+?)\s*\/\s*día$/i,
    replace: (_m, v) => `Projected TCE: ${v} / day`
  },
  // ^Sugerencia IA:\s*(.+?)\s*\/\s*MT\s*\(Margen\s*\+5%\)$ ➔ AI Suggestion: $1 / MT (+5% Margin)
  {
    regex: /^Sugerencia IA:\s*(.+?)\s*\/\s*MT\s*\(Margen\s*\+5%\)$/i,
    replace: (_m, v) => `AI Suggestion: ${v} / MT (+5% Margin)`
  },
  // ^Calculado sobre\s*([\d,.]+)\s*TM\.?$ ➔ Calculated on $1 MT.
  {
    regex: /^Calculado sobre\s*([\d,.]+)\s*TM\.?$/i,
    replace: (_m, t) => `Calculated on ${t} MT.`
  },
  // ^Basado en estimación algorítmica\s*\(ref:\s*(.+)\)$ ➔ Based on algorithmic estimate (ref: $1)
  {
    regex: /^Basado en estimación algorítmica\s*\(ref:\s*(.+)\)$/i,
    replace: (_m, ref) => `Based on algorithmic estimate (ref: ${ref})`
  },
  // ^Contingencia aplicada:\s*\+(.+?)%\s*sobre estimación IA$ ➔ Contingency applied: +$1% over AI estimate
  {
    regex: /^Contingencia aplicada:\s*\+(.+?)%\s*sobre estimación IA$/i,
    replace: (_m, pct) => `Contingency applied: +${pct}% over AI estimate`
  },
  // ^Bloqueados\s*\((\d+)\)$ ➔ Blocked ($1)
  {
    regex: /^Bloqueados\s*\((\d+)\)$/i,
    replace: (_m, n) => `Blocked (${n})`
  },
  // ^\+(\d+)\s*nuevas?$ ➔ +$1 new
  {
    regex: /^\+(\d+)\s*nuevas?$/i,
    replace: (_m, n) => `+${n} new`
  },
  // ^Hace\s+(\d+)\s*min$ ➔ $1m ago
  {
    regex: /^Hace\s+(\d+)\s*min$/i,
    replace: (_m, n) => `${n}m ago`
  },
  // ^Hace\s+(\d+)\s*h$ ➔ $1h ago
  {
    regex: /^Hace\s+(\d+)\s*h$/i,
    replace: (_m, n) => `${n}h ago`
  },
  // ^Hace\s+(\d+)\s*d$ ➔ $1d ago
  {
    regex: /^Hace\s+(\d+)\s*d$/i,
    replace: (_m, n) => `${n}d ago`
  },
  // ^Riesgo\s+(\d+)\/100$ ➔ Risk $1/100
  {
    regex: /^Riesgo\s+(\d+)\/100$/i,
    replace: (_m, n) => `Risk ${n}/100`
  },
  // ^Método activo:\s*(.+)$ ➔ Active method: $1
  {
    regex: /^Método activo:\s*(.+)$/i,
    replace: (_m, label) => `Active method: ${tr(label, 'en')}`
  },
  // ^Datos incompletos:\s*(.+)$ ➔ Incomplete data: $1
  {
    regex: /^Datos incompletos:\s*(.+)$/i,
    replace: (_m, detail) => `Incomplete data: ${tr(detail, 'en')}`
  },
  // ^Faltan datos operativos(?::\s*(.+))?$ ➔ Missing operational data: $1
  {
    regex: /^Faltan datos operativos(?::\s*(.+))?$/i,
    replace: (_m, detail) => detail ? `Missing operational data: ${tr(detail, 'en')}` : 'Missing operational data'
  },
  // ^Valores estimados (?:de buque )?en base al DWT.*$ ➔ Estimated vessel values based on DWT.
  {
    regex: /^Valores estimados (?:de buque )?en base al DWT.*$/i,
    replace: () => 'Estimated vessel values based on DWT.'
  },
  // ^Valores estimados por IA basados en DWT.*$ ➔ AI estimated values based on DWT.
  {
    regex: /^Valores estimados por IA basados en DWT.*$/i,
    replace: () => 'AI estimated values based on DWT. Used only for this calculation and do not replace vessel specifications.'
  },
  // ^Referencia teórica TCE Spot(?::\s*(.+))?$ ➔ Theoretical Spot TCE Reference
  {
    regex: /^Referencia teórica TCE Spot(?::\s*(.+))?$/i,
    replace: (_m, val) => val ? `Theoretical Spot TCE Reference: ${val}` : 'Theoretical Spot TCE Reference'
  },
  // ^Límite de Fricción:\s*Ofertas por debajo de\s*(.+)$ ➔ Friction Limit: Offers below $1
  {
    regex: /^Límite de Fricción:\s*Ofertas por debajo de\s*(.+)$/i,
    replace: (_m, limit) => `Friction Limit: Offers below ${limit}`
  },
  // ^(\d+(?:\.\d+)?)\s*d\s*·\s*Mar\s*(.+?)\s*·\s*Puerto\s*(.+)$ ➔ $1d · Sea $2 · Port $3
  {
    regex: /^([\d.,]+)(\s*)d(?:ías)?\s*·\s*Mar\s*([\d.,]+)\s*·\s*Puerto\s*([\d.,]+)$/i,
    replace: (_m, d, sp, sea, port) => `${d}${sp}d · Sea ${sea} · Port ${port}`
  },
  // ^(FULL-SPEED|ECO-SPEED)\s*·\s*(Scrubber activo|Sin scrubber)$
  {
    regex: /^(FULL-SPEED|ECO-SPEED)\s*·\s*(Scrubber activo|Sin scrubber)$/i,
    replace: (_m, speed, scrubber) => {
      const speedEn = speed.toUpperCase();
      const scrubberEn = /sin/i.test(scrubber) ? 'Without scrubber' : 'Scrubber active';
      return `${speedEn} · ${scrubberEn}`;
    }
  },
  // ^Ref\.\s*estimada:\s*(.+?)\s*TM\/(?:d(?:í|i)a|d)$
  {
    regex: /^Ref\.\s*estimada:\s*(.+?)\s*TM\/(?:d(?:í|i)a|d)$/i,
    replace: (_m, rate) => `Est. ref.: ${rate} MT/d`
  },
  // ^Bunker Registrado:\s*(.+)$
  {
    regex: /^Bunker Registrado:\s*(.+)$/i,
    replace: (_m, b) => `Recorded Bunker: ${b}`
  },
  // ^Sin códigos SA para\s*["“](.+?)["”]$
  {
    regex: /^Sin códigos SA para\s*["“](.+?)["”]$/i,
    replace: (_m, cat) => `No HS codes for "${cat}"`
  },
  // ^(POL|POD):\s*Sin puerto seleccionado\s*·\s*Calado máximo pendiente$
  {
    regex: /^(POL|POD):\s*Sin puerto seleccionado\s*·\s*Calado máximo pendiente$/i,
    replace: (_m, port) => `${port}: No port selected · Max draft pending`
  },
  // ^Brecha:\s*(.+)$
  {
    regex: /^Brecha:\s*(.+)$/i,
    replace: (_m, spread) => `Spread: ${spread}`
  },
  // ^Brecha CIF-FOB | Volumen Anual Total (YYYY): ... TM
  {
    regex: /^Brecha CIF[–-]FOB\s*\|\s*Volumen Anual Total\s*\(([0-9]+)\):\s*([\d,.]+)\s*TM$/i,
    replace: (_m, yr, vol) => `CIF-FOB Spread | Total Annual Volume (${yr}): ${vol} MT`
  },
  // ^Radar Sincronizado - Mostrando ... buques (Próxima act. en ...)
  {
    regex: /^Radar Sincronizado - Mostrando\s*(\d+)\s*buques\s*\(Próxima act\. en\s*([0-9:]+)\)$/i,
    replace: (_m, count, time) => `Radar Synchronized - Showing ${count} vessels (Next update in ${time})`
  },
  // ^Beneficio Neto Diario:\s*(.+?)\s*\/\s*d(?:í|i)a$ ➔ Daily Net Profit: $1 / day
  {
    regex: /^Beneficio Neto Diario:\s*(.+?)\s*\/\s*d(?:í|i)a$/i,
    replace: (_m, v) => `Daily Net Profit: ${v} / day`
  },
  // ^Margen Total del Contrato:\s*(.+)$ ➔ Total Contract Margin: $1
  {
    regex: /^Margen Total del Contrato:\s*(.+)$/i,
    replace: (_m, v) => `Total Contract Margin: ${v}`
  },
  // ^TCE Obtenido:\s*(.+?)\s*\/\s*d(?:í|i)a\s*\(Total:\s*(.+?)\)$ ➔ Achieved TCE: $1 / day (Total: $2)
  {
    regex: /^TCE Obtenido:\s*(.+?)\s*\/\s*d(?:í|i)a\s*\(Total:\s*(.+?)\)$/i,
    replace: (_m, daily, total) => `Achieved TCE: ${daily} / day (Total: ${total})`
  },
  // ^Cálculo basado en:\s*(\d+)\s*contratos recientes\.?\s*Peso temporal:\s*(\d+)%\s*\(últimos\s*(\d+)\s*días\)$
  {
    regex: /^Cálculo basado en:\s*(\d+)\s*contratos recientes\.?\s*Peso temporal:\s*(\d+)%\s*\(últimos\s*(\d+)\s*días\)$/i,
    replace: (_m, c, w, d) => `Calculated on: ${c} recent contracts. Time weight: ${w}% (last ${d} days)`
  },
  // ^Autocalculado por IA:\s*media de mercado\s*(.+?)\s*\/ d(?:í|i)a para este DWT\.?$
  {
    regex: /^Autocalculado por IA:\s*media de mercado\s*(.+?)\s*\/ d(?:í|i)a para este DWT\.?$/i,
    replace: (_m, val) => `AI Auto-calculated: market average ${val} / day for this DWT.`
  },
  // ^Gruas OK:\s*izado estimado\s*(.+?)\s*MT por ciclo\.?$
  {
    regex: /^Gruas OK:\s*izado estimado\s*(.+?)\s*MT por ciclo\.?$/i,
    replace: (_m, val) => `Cranes OK: estimated lift ${val} MT per cycle.`
  },
  // ^Base TCE\s*\$([\d,.-]+)\/d(?:í|i)a sincronizada$
  {
    regex: /^Base TCE\s*\$([\d,.-]+)\/d(?:í|i)a sincronizada$/i,
    replace: (_m, val) => `TCE Base $${val}/day synced`
  },
  // ^Incluye:\s*BEP Base\s*(\$[\d,.-]+)\s*\+\s*ETS\s*(\$[\d,.-]+)\s*\+\s*Riesgo Temporal\s*(\$[\d,.-]+)$
  {
    regex: /^Incluye:\s*BEP Base\s*(\$[\d,.-]+)\s*\+\s*ETS\s*(\$[\d,.-]+)\s*\+\s*Riesgo Temporal\s*(\$[\d,.-]+)$/i,
    replace: (_m, bep, ets, risk) => `Includes: Base BEP ${bep} + ETS ${ets} + Time Risk ${risk}`
  },
  // ^PDA base:\s*(\$[\d,.-]+)$
  {
    regex: /^PDA base:\s*(\$[\d,.-]+)$/i,
    replace: (_m, val) => `Base PDA: ${val}`
  },
  // ^Coste\s*(\$[\d,.-]+)$
  {
    regex: /^Coste\s*(\$[\d,.-]+)$/i,
    replace: (_m, val) => `Cost ${val}`
  },
  // ^Coste Total Riesgo:\s*(.+)$
  {
    regex: /^Coste Total Riesgo:\s*(.+)$/i,
    replace: (_m, val) => `Total Risk Cost: ${val}`
  },
  // ^Beneficio Neto Proyectado:\s*(.+)$
  {
    regex: /^Beneficio Neto Proyectado:\s*(.+)$/i,
    replace: (_m, val) => `Projected Net Profit: ${val}`
  },
  // ^(\d+(?:\.\d+)?)\s*horas$
  {
    regex: /^(\d+(?:\.\d+)?)\s*horas$/i,
    replace: (_m, h) => `${h} hours`
  },
  // ^(\d+(?:\.\d+)?)\s*MN$
  {
    regex: /^(\d+(?:\.\d+)?)\s*MN$/i,
    replace: (_m, nm) => `${nm} NM`
  },
  // ^(\d+(?:\.\d+)?)\s*TM(?:\/d(?:í|i)a)?$
  {
    regex: /^(\d+(?:\.\d+)?)\s*TM(?:\/d(?:í|i)a)?$/i,
    replace: (_m, val) => `${val} MT`
  },
  // ^(\d+(?:\.\d+)?)\s*tCO₂$
  {
    regex: /^(\d+(?:\.\d+)?)\s*tCO₂$/i,
    replace: (_m, val) => `${val} tCO₂`
  },
  // Additional dynamic pattern: Novedades (N)
  {
    regex: /^Novedades\s*\((\d+)\)$/i,
    replace: (_m, n) => `Updates (${n})`
  },
  // ^AVISO:\s*Riesgo de Demurrage\s*\((.+?)\s*d\s*[x×]\s*(.+?)\s*diarios\)$
  {
    regex: /^AVISO:\s*Riesgo de Demurrage\s*\((.+?)\s*d\s*[x×]\s*(.+?)\s*diarios\)$/i,
    replace: (_m, days, dailyRate) => `WARNING: Demurrage Risk (${days} d × ${dailyRate}/day)`
  },
  // ^AVISO:\s*Riesgo de Demurrage(?::\s*(.+))?$
  {
    regex: /^AVISO:\s*Riesgo de Demurrage(?::\s*(.+))?$/i,
    replace: (_m, detail) => detail ? `WARNING: Demurrage Risk: ${detail}` : 'WARNING: Demurrage Risk'
  },
  // ^Radar LIVE actualizado con (\d+) buques (analizados)?$
  {
    regex: /^Radar LIVE actualizado con\s*(\d+)\s*buques(?:\s*analizados)?\.?$/i,
    replace: (_m, n) => `LIVE Radar updated with ${n} vessels analyzed.`
  },
  // ^Carga:\s*(.+?)\s*\|\s*Volumen:\s*(.+)$
  {
    regex: /^Carga:\s*(.+?)\s*\|\s*Volumen:\s*(.+)$/i,
    replace: (_m, cargo, vol) => `Cargo: ${tr(cargo, 'en')} | Volume: ${vol}`
  },
  // ^Laycan en\s*(\d+)\s*d(?:ías)?$
  {
    regex: /^Laycan en\s*(\d+)\s*d(?:ías)?$/i,
    replace: (_m, n) => `Laycan in ${n} d`
  },
  // ^Posición actual frente al coste operativo proyectado(?:\s*\((.+)\))?$
  {
    regex: /^Posición actual frente al coste operativo proyectado(?:\s*\((.+)\))?$/i,
    replace: (_m, detail) => detail ? `Current position vs. projected operating cost (${detail})` : 'Current position vs. projected operating cost'
  },
  // ^Posición actual frente al coste(?: de mercado)?(?::\s*(.+))?$
  {
    regex: /^Posición actual frente al coste(?: de mercado)?(?::\s*(.+))?$/i,
    replace: (_m, detail) => detail ? `Current position versus market cost: ${detail}` : 'Current position versus market cost'
  },
  // ^EFICIENCIA CRÍTICA:(.*)$
  {
    regex: /^EFICIENCIA CRÍTICA:(.*)$/i,
    replace: (_m, rest) => `CRITICAL EFFICIENCY:${rest}`
  },
  // ^Calado Máx\.?:\s*(.+?)\s*\|\s*Margen:\s*(.+)$
  {
    regex: /^Calado M[áa]x\.?:\s*(.+?)\s*\|\s*Margen:\s*(.+)$/i,
    replace: (_m, draft, margin) => `Max Draft: ${draft} | Margin: ${margin}`
  },
  // ^Astillero\/Restricciones:\s*(.+)$
  {
    regex: /^Astillero\/Restricciones:\s*(.+)$/i,
    replace: (_m, rest) => `Shipyard/Restrictions: ${rest}`
  }
];

// ---------------------------------------------------------------------------
// 1b. Case-Insensitive Dictionary Lookup Cache
// ---------------------------------------------------------------------------
let cachedLowerDict = null;
let lastDictRef = null;

function getLowerDict(dict) {
  if (cachedLowerDict && lastDictRef === dict) {
    return cachedLowerDict;
  }
  cachedLowerDict = new Map();
  for (const [k, v] of Object.entries(dict)) {
    const lowerKey = k.toLowerCase().replace(/\s+/g, ' ').trim();
    if (!cachedLowerDict.has(lowerKey)) {
      cachedLowerDict.set(lowerKey, v);
    }
  }
  lastDictRef = dict;
  return cachedLowerDict;
}

// ---------------------------------------------------------------------------
// 2. Active Language Resolution
// ---------------------------------------------------------------------------
export function getActiveLanguage() {
  if (typeof window !== 'undefined' && window.__SEACHARTER_LANG__) {
    const l = String(window.__SEACHARTER_LANG__).toLowerCase().trim();
    if (l.startsWith('en')) return 'en';
    if (l.startsWith('es')) return 'es';
    return l;
  }
  if (typeof document !== 'undefined' && document.documentElement && document.documentElement.lang) {
    const l = String(document.documentElement.lang).toLowerCase().trim();
    if (l.startsWith('en')) return 'en';
    if (l.startsWith('es')) return 'es';
    return l;
  }
  if (typeof localStorage !== 'undefined') {
    try {
      const s = localStorage.getItem('seacharter_lang') || localStorage.getItem('rodahmar_lang');
      if (s) {
        const l = String(s).toLowerCase().trim();
        if (l.startsWith('en')) return 'en';
        if (l.startsWith('es')) return 'es';
        return l;
      }
    } catch (_) {}
  }
  return 'es';
}

// ---------------------------------------------------------------------------
// 3. Main tr(text, lang) Translation Function
// ---------------------------------------------------------------------------
export function tr(text, lang) {
  if (text == null) return text;
  const str = String(text);
  if (!str) return str;

  const targetLang = (lang && String(lang).toLowerCase().startsWith('en'))
    ? 'en'
    : (lang && String(lang).toLowerCase().startsWith('es'))
    ? 'es'
    : (lang != null ? String(lang).toLowerCase() : (getActiveLanguage() === 'en' ? 'en' : 'es'));

  // If not English, return original text intact (Spanish original DOM)
  if (targetLang !== 'en') {
    return text;
  }

  // Active English dictionary: window.__SEACHARTER_EN_DICT__ -> globalThis -> imported EN_DICT
  const dict = (typeof window !== 'undefined' && window.__SEACHARTER_EN_DICT__)
    || (typeof globalThis !== 'undefined' && globalThis.__SEACHARTER_EN_DICT__)
    || EN_DICT
    || {};

  // 1. Direct match with exact string
  if (Object.prototype.hasOwnProperty.call(dict, str)) {
    return dict[str];
  }

  // 2. Multi-space normalization (preserving leading/trailing spaces)
  const trimmed = str.trim();
  const normalized = trimmed.replace(/\s+/g, ' ');

  if (Object.prototype.hasOwnProperty.call(dict, normalized)) {
    const leading = str.match(/^\s*/)?.[0] || '';
    const trailing = str.match(/\s*$/)?.[0] || '';
    return leading + dict[normalized] + trailing;
  }

  // 3. Case-insensitive dictionary fallback (preserves uppercase if original was all uppercase)
  const lowerNormalized = normalized.toLowerCase();
  const lowerDict = getLowerDict(dict);
  if (lowerDict.has(lowerNormalized)) {
    const matchVal = lowerDict.get(lowerNormalized);
    const leading = str.match(/^\s*/)?.[0] || '';
    const trailing = str.match(/\s*$/)?.[0] || '';
    const isAllUpper = trimmed === trimmed.toUpperCase() && /[A-ZÁÉÍÓÚÑ]/.test(trimmed);
    const resultVal = isAllUpper ? matchVal.toUpperCase() : matchVal;
    return leading + resultVal + trailing;
  }

  // 4. Dynamic patterns evaluation for numbers, dates, rates, and parameters
  for (const pattern of DYNAMIC_EN_PATTERNS) {
    if (pattern.regex.test(trimmed)) {
      const leading = str.match(/^\s*/)?.[0] || '';
      const trailing = str.match(/\s*$/)?.[0] || '';
      const replaced = trimmed.replace(pattern.regex, pattern.replace);
      return leading + replaced + trailing;
    }
  }

  // 5. Safe fallback: return text as-is (never deletes or corrupts content)
  return text;
}

// ---------------------------------------------------------------------------
// 4. applyStaticEnglishToDom(root) TreeWalker DOM Traverser
// ---------------------------------------------------------------------------
export const origTextByNode = new WeakMap();

const NON_TRANSLATABLE_TAGS = new Set([
  'SCRIPT', 'STYLE', 'CODE', 'PRE', 'SVG', 'NOSCRIPT', 'TEMPLATE'
]);

function isNonTranslatableElement(el) {
  if (!el || !el.tagName) return true;
  const tag = el.tagName.toUpperCase();
  if (NON_TRANSLATABLE_TAGS.has(tag)) return true;
  if (el.getAttribute && el.getAttribute('data-no-static-i18n') === 'true') return true;
  return false;
}

export function applyStaticEnglishToDom(root) {
  if (typeof document === 'undefined') return;
  const targetRoot = root || document.body || document.documentElement;
  if (!targetRoot) return;

  const walker = document.createTreeWalker(
    targetRoot,
    NodeFilter.SHOW_TEXT | NodeFilter.SHOW_ELEMENT,
    {
      acceptNode(node) {
        if (node.nodeType === 1 /* Node.ELEMENT_NODE */) {
          const el = node;
          if (isNonTranslatableElement(el)) {
            return NodeFilter.FILTER_REJECT;
          }
          return NodeFilter.FILTER_ACCEPT;
        }

        if (node.nodeType === 3 /* Node.TEXT_NODE */) {
          const parent = node.parentElement;
          if (!parent || isNonTranslatableElement(parent)) return NodeFilter.FILTER_REJECT;
          const val = node.nodeValue;
          if (!val || !val.trim()) return NodeFilter.FILTER_REJECT;
          return NodeFilter.FILTER_ACCEPT;
        }

        return NodeFilter.FILTER_SKIP;
      }
    }
  );

  let currentNode;
  while ((currentNode = walker.nextNode())) {
    if (currentNode.nodeType === 1 /* ELEMENT_NODE */) {
      const el = currentNode;

      // Translate placeholder (skip INPUT[type="number"])
      if (el.tagName === 'INPUT' && (el.type === 'number' || el.getAttribute('type') === 'number')) {
        // Skip numeric input contents
      } else if (el.hasAttribute('placeholder')) {
        const currentVal = el.getAttribute('placeholder');
        if (!el.hasAttribute('data-es-orig-placeholder')) {
          el.setAttribute('data-es-orig-placeholder', currentVal);
        }
        const orig = el.getAttribute('data-es-orig-placeholder') || '';
        const cleanOrig = orig.trim().replace(/\s+/g, ' ');
        let translated = tr(orig, 'en');
        if (translated === orig && cleanOrig && cleanOrig !== orig) {
          translated = tr(cleanOrig, 'en');
        }
        if (translated && translated !== currentVal) {
          el.setAttribute('placeholder', translated);
        }
      }

      // Translate title
      if (el.hasAttribute('title')) {
        const currentVal = el.getAttribute('title');
        if (!el.hasAttribute('data-es-orig-title')) {
          el.setAttribute('data-es-orig-title', currentVal);
        }
        const orig = el.getAttribute('data-es-orig-title');
        const translated = tr(orig, 'en');
        if (translated !== currentVal) {
          el.setAttribute('title', translated);
        }
      }

      // Translate aria-label
      if (el.hasAttribute('aria-label')) {
        const currentVal = el.getAttribute('aria-label');
        if (!el.hasAttribute('data-es-orig-aria-label')) {
          el.setAttribute('data-es-orig-aria-label', currentVal);
        }
        const orig = el.getAttribute('data-es-orig-aria-label');
        const translated = tr(orig, 'en');
        if (translated !== currentVal) {
          el.setAttribute('aria-label', translated);
        }
      }
    } else if (currentNode.nodeType === 3 /* TEXT_NODE */) {
      const parent = currentNode.parentElement;
      if (parent && parent.tagName === 'OPTION') {
        if (!parent.hasAttribute('value')) {
          parent.setAttribute('value', currentNode.nodeValue);
        }
      }
      if (!origTextByNode.has(currentNode)) {
        origTextByNode.set(currentNode, currentNode.nodeValue);
      }
      const orig = origTextByNode.get(currentNode);
      const translated = tr(orig, 'en');
      if (translated !== currentNode.nodeValue) {
        currentNode.nodeValue = translated;
      }
    }
  }
}

// ---------------------------------------------------------------------------
// 4b. Lightweight MutationObserver for Dynamic Elements (toasts, modals, cards)
// Active solely when getActiveLanguage() === 'en'
// ---------------------------------------------------------------------------
let staticEnglishObserver = null;
const pendingMutationNodes = new Set();
let mutationRafId = null;

function processPendingMutations() {
  mutationRafId = null;
  if (getActiveLanguage() !== 'en') {
    pendingMutationNodes.clear();
    return;
  }
  const nodes = Array.from(pendingMutationNodes);
  pendingMutationNodes.clear();
  for (const node of nodes) {
    if (node && (node.isConnected || typeof node.isConnected === 'undefined')) {
      applyStaticEnglishToDom(node);
    }
  }
}

export function startStaticEnglishObserver() {
  if (typeof window === 'undefined' || typeof MutationObserver === 'undefined') return;
  if (staticEnglishObserver) return;
  if (getActiveLanguage() !== 'en') return;

  staticEnglishObserver = new MutationObserver((mutations) => {
    let hasNewNodes = false;
    for (const mut of mutations) {
      if (mut.type === 'childList') {
        const addedList = mut.addedNodes;
        if (!addedList) continue;
        for (let i = 0; i < addedList.length; i++) {
          const added = addedList[i];
          if (added.nodeType === 1 /* ELEMENT_NODE */) {
            if (!isNonTranslatableElement(added)) {
              pendingMutationNodes.add(added);
              hasNewNodes = true;
            }
          } else if (added.nodeType === 3 /* TEXT_NODE */) {
            const parent = added.parentElement;
            if (parent && !isNonTranslatableElement(parent)) {
              pendingMutationNodes.add(parent);
              hasNewNodes = true;
            }
          }
        }
      }
    }
    if (hasNewNodes && !mutationRafId) {
      mutationRafId = (typeof requestAnimationFrame === 'function')
        ? requestAnimationFrame(processPendingMutations)
        : setTimeout(processPendingMutations, 16);
    }
  });

  const rootEl = typeof document !== 'undefined' ? (document.body || document.documentElement) : null;
  if (rootEl) {
    staticEnglishObserver.observe(rootEl, {
      childList: true,
      subtree: true
    });
  }
}

export function stopStaticEnglishObserver() {
  if (mutationRafId) {
    if (typeof cancelAnimationFrame === 'function') {
      cancelAnimationFrame(mutationRafId);
    } else {
      clearTimeout(mutationRafId);
    }
    mutationRafId = null;
  }
  pendingMutationNodes.clear();
  if (staticEnglishObserver) {
    staticEnglishObserver.disconnect();
    staticEnglishObserver = null;
  }
}

// ---------------------------------------------------------------------------
// 5. Global Window & GlobalThis Bridges
// ---------------------------------------------------------------------------
if (typeof window !== 'undefined') {
  window.tr = tr;
  window.applyStaticEnglishToDom = applyStaticEnglishToDom;
  window.startStaticEnglishObserver = startStaticEnglishObserver;
  window.stopStaticEnglishObserver = stopStaticEnglishObserver;

  // React to language switch
  window.addEventListener('language:change', (e) => {
    const newLang = e?.detail?.lang || getActiveLanguage();
    if (newLang === 'en') {
      applyStaticEnglishToDom();
      startStaticEnglishObserver();
    } else {
      stopStaticEnglishObserver();
    }
  });

  // Auto-apply static English on initial startup if active language is 'en'
  if (getActiveLanguage() === 'en') {
    startStaticEnglishObserver();
    if (typeof document !== 'undefined') {
      if (document.body) {
        applyStaticEnglishToDom();
      }
      if (document.readyState === 'loading') {
        document.addEventListener('DOMContentLoaded', () => {
          applyStaticEnglishToDom();
        }, { once: true });
      }
    }
  }
}

if (typeof globalThis !== 'undefined') {
  globalThis.tr = tr;
  globalThis.applyStaticEnglishToDom = applyStaticEnglishToDom;
  globalThis.startStaticEnglishObserver = startStaticEnglishObserver;
  globalThis.stopStaticEnglishObserver = stopStaticEnglishObserver;
}

export default {
  tr,
  applyStaticEnglishToDom,
  startStaticEnglishObserver,
  stopStaticEnglishObserver,
  origTextByNode,
  DYNAMIC_EN_PATTERNS,
  getActiveLanguage
};
