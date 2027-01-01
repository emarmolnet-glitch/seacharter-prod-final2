/**
 * ============================================================================
 * SEACHARTER CORE PRO - MARITIME TRANSLATE GUARD
 * ============================================================================
 * Corrector automático ligero y centralizado para jerga marítima en inglés.
 * Corrige fallos típicos de Google Translate al traducir del español marítimo al inglés.
 *
 * Para añadir una nueva regla en el futuro, solo agregue una línea al array:
 *   { from: /\b...\b/g, to: '...' },
 * ============================================================================
 */

export const EN_MARITIME_GLOSSARY_FIXES = [
  // --- 1. Portales y Encabezados Comerciales ---
  { from: /\b(?:Shipbuilder|Outfitter|Assembler)\s+Portal\b/gi, to: 'Shipowner Portal' },
  { from: /\b(?:Loader|Charger)\s+Portal\b/gi, to: 'Charterer Portal' },

  // --- 2. Mandato y Visores ---
  { from: /\b(?:View|See)\s+(?:Term|Command)\b/gi, to: 'View Mandate' },
  { from: /\b(?:Term|Command)\s+Viewer\b/gi, to: 'Mandate Viewer' },

  // --- 3. Viajes (Voyage) en encabezados y herramientas ---
  { from: /\bTrip Estimator\b/gi, to: 'Voyage Estimator' },
  { from: /\bTrip Report\b/gi, to: 'Voyage Report' },
  { from: /\bTrip Dossiers\b/gi, to: 'Voyage Dossiers' },
  { from: /\bTrip Dossier\b/gi, to: 'Voyage Dossier' },
  { from: /\bEstimator\s+&\s+Trips\b/gi, to: 'Estimator & Voyages' },

  // --- 4. Plancha (Laytime) ---
  { from: /\bLay time\b/gi, to: 'Laytime' },
  { from: /\bBoard time\b/gi, to: 'Laytime' },
  { from: /\bIroning\b/g, to: 'Laytime' },
  { from: /\bironing\b/g, to: 'laytime' },
  { from: /\bPlank\b/g, to: 'Laytime' },
  { from: /\bplank\b/g, to: 'laytime' },

  // --- 5. Demoras (Demurrage) ---
  { from: /\bDelay charges\b/gi, to: 'Demurrage' },
  { from: /\bDelay charge\b/gi, to: 'Demurrage' },
  { from: /\bLate fees\b/gi, to: 'Demurrage' },
  { from: /\bLate fee\b/gi, to: 'Demurrage' },

  // --- 6. Flete (Freight) ---
  { from: /\bFreightage\b/g, to: 'Freight' },
  { from: /\bfreightage\b/g, to: 'freight' },

  // --- 7. Bodegas navales (Holds / Hold) ---
  { from: /\bWine cellars\b/gi, to: 'Holds' },
  { from: /\bWine cellar\b/gi, to: 'Hold' },
  { from: /\bWineries\b/g, to: 'Holds' },
  { from: /\bWinery\b/g, to: 'Hold' },
  { from: /\bwineries\b/g, to: 'holds' },
  { from: /\bwinery\b/g, to: 'hold' },
  { from: /\bCellars\b/g, to: 'Holds' },
  { from: /\bCellar\b/g, to: 'Hold' },
  { from: /\bcellars\b/g, to: 'holds' },
  { from: /\bcellar\b/g, to: 'hold' },

  // --- 8. Manga naval (Beam) ---
  { from: /\bSleeves\b/g, to: 'Beams' },
  { from: /\bSleeve\b/g, to: 'Beam' },
  { from: /\bsleeves\b/g, to: 'beams' },
  { from: /\bsleeve\b/g, to: 'beam' },

  // --- 9. Peso muerto (Deadweight) ---
  { from: /\bDead weight\b/gi, to: 'Deadweight' },
  { from: /\bdead weight\b/gi, to: 'deadweight' },

  // --- 10. Contraoferta (Counter-offer / Counter-offers) ---
  { from: /\bCounteroffers\b/g, to: 'Counter-offers' },
  { from: /\bCounteroffer\b/g, to: 'Counter-offer' },
  { from: /\bcounteroffers\b/g, to: 'counter-offers' },
  { from: /\bcounteroffer\b/g, to: 'counter-offer' },

  // --- 11. Armadores (Shipowners / Shipowner) ---
  { from: /\bShipbuilders\b/g, to: 'Shipowners' },
  { from: /\bShipbuilder\b/g, to: 'Shipowner' },
  { from: /\bshipbuilders\b/g, to: 'shipowners' },
  { from: /\bshipbuilder\b/g, to: 'shipowner' },
  { from: /\bOutfitters\b/g, to: 'Shipowners' },
  { from: /\bOutfitter\b/g, to: 'Shipowner' },
  { from: /\boutfitters\b/g, to: 'shipowners' },
  { from: /\boutfitter\b/g, to: 'shipowner' },
  { from: /\bAssemblers\b/g, to: 'Shipowners' },
  { from: /\bAssembler\b/g, to: 'Shipowner' },
  { from: /\bassemblers\b/g, to: 'shipowners' },
  { from: /\bassembler\b/g, to: 'shipowner' },

  // --- 12. Cargadores / Fletadores (Charterers / Charterer) ---
  { from: /\bLoaders\b/g, to: 'Charterers' },
  { from: /\bLoader\b/g, to: 'Charterer' },
  { from: /\bloaders\b/g, to: 'charterers' },
  { from: /\bloader\b/g, to: 'charterer' },
  { from: /\bChargers\b/g, to: 'Charterers' },
  { from: /\bCharger\b/g, to: 'Charterer' },
  { from: /\bchargers\b/g, to: 'charterers' },
  { from: /\bcharger\b/g, to: 'charterer' },
  { from: /\bFreighters\b/g, to: 'Charterers' },
  { from: /\bFreighter\b/g, to: 'Charterer' },
  { from: /\bfreighters\b/g, to: 'charterers' },
  { from: /\bfreighter\b/g, to: 'charterer' },

  // --- 13. Granel (Bulk) ---
  { from: /\bIn bulk\b/g, to: 'Bulk' },
  { from: /\bin bulk\b/g, to: 'bulk' }
];

/**
 * Aplica todas las reglas de corrección marítima en inglés sobre una cadena de texto.
 * No altera siglas técnicas (FIOST, TCE, SHINC, POL, POD, etc.).
 *
 * @param {string} text - Texto en inglés a corregir
 * @returns {string} Texto con términos marítimos estandarizados
 */
export function applyEnglishMaritimeGlossary(text) {
  if (typeof text !== 'string' || !text) return text;
  let result = text;
  for (let i = 0; i < EN_MARITIME_GLOSSARY_FIXES.length; i++) {
    const { from, to } = EN_MARITIME_GLOSSARY_FIXES[i];
    result = result.replace(from, to);
  }
  return result;
}

// Conjunto de etiquetas HTML excluidas del escaneo
const EXCLUDED_TAGS = new Set(['INPUT', 'TEXTAREA', 'SELECT', 'SCRIPT', 'STYLE', 'CODE', 'PRE', 'NOSCRIPT']);

/**
 * Comprueba si un nodo debe excluirse del escaneo
 */
function shouldSkipNode(node) {
  if (!node) return true;
  const parent = node.nodeType === 3 ? node.parentElement : node;
  if (!parent) return true;
  if (EXCLUDED_TAGS.has(parent.tagName)) return true;
  if (typeof parent.closest === 'function') {
    const noTransMatch = parent.closest('.notranslate, [translate="no"]');
    if (noTransMatch) {
      const matchTag = String(noTransMatch.tagName || '').toUpperCase();
      if (matchTag !== 'HTML' && matchTag !== 'BODY') return true;
    }
  }
  return false;
}

function getActiveLanguage() {
  if (typeof window !== 'undefined' && window.__SEACHARTER_LANG__) {
    const l = String(window.__SEACHARTER_LANG__).toLowerCase().trim();
    if (l.startsWith('en')) return 'en';
    if (l.startsWith('fr')) return 'fr';
    if (l.startsWith('es')) return 'es';
  }
  if (typeof document !== 'undefined' && document.documentElement && document.documentElement.lang) {
    const l = String(document.documentElement.lang).toLowerCase().trim();
    if (l.startsWith('en')) return 'en';
    if (l.startsWith('fr')) return 'fr';
    if (l.startsWith('es')) return 'es';
  }
  if (typeof localStorage !== 'undefined') {
    const s = localStorage.getItem('seacharter_lang') || localStorage.getItem('rodahmar_lang');
    if (s) {
      const l = String(s).toLowerCase().trim();
      if (l.startsWith('en')) return 'en';
      if (l.startsWith('fr')) return 'fr';
      if (l.startsWith('es')) return 'es';
    }
  }
  return 'es';
}

// WeakMap para registrar el último valor corregido de cada nodo de texto y evitar re-modificaciones
export const processedNodes = new WeakMap();

let isApplyingFixes = false;
let debounceTimer = null;
let observer = null;

/**
 * Escanea y corrige todos los nodos de texto visibles dentro de root (solo si es invocado manualmente, nunca en background)
 */
export function scanAndFixTextNodes(root = (typeof document !== 'undefined' ? document.body : null)) {
  if (!root || isApplyingFixes) return;
  const lang = getActiveLanguage();
  if (lang !== 'en') return;

  isApplyingFixes = true;

  try {
    const walker = document.createTreeWalker(
      root,
      NodeFilter.SHOW_TEXT,
      {
        acceptNode: function(node) {
          if (!node.nodeValue || !node.nodeValue.trim()) return NodeFilter.FILTER_REJECT;
          if (shouldSkipNode(node)) return NodeFilter.FILTER_REJECT;
          return NodeFilter.FILTER_ACCEPT;
        }
      }
    );

    const nodesToFix = [];
    let current;
    while ((current = walker.nextNode())) {
      nodesToFix.push(current);
    }

    for (let i = 0; i < nodesToFix.length; i++) {
      const textNode = nodesToFix[i];
      const original = textNode.nodeValue;

      // Si el nodo ya fue corregido a este valor exacto, no volver a tocarlo
      if (processedNodes.has(textNode) && processedNodes.get(textNode) === original) {
        continue;
      }

      const fixed = applyEnglishMaritimeGlossary(original);
      if (fixed !== original) {
        textNode.nodeValue = fixed;
        processedNodes.set(textNode, fixed);

        // Al corregir un nodo de texto dentro de un <font> de Google Translate,
        // añadir notranslate únicamente a ese <font> concreto para protegerlo
        const fontParent = (textNode.parentElement && typeof textNode.parentElement.closest === 'function')
          ? textNode.parentElement.closest('font')
          : (textNode.parentNode && String(textNode.parentNode.nodeName).toUpperCase() === 'FONT' ? textNode.parentNode : null);

        if (fontParent && fontParent.classList) {
          fontParent.classList.add('notranslate');
          fontParent.setAttribute('translate', 'no');
        }
      } else {
        processedNodes.set(textNode, original);
      }
    }
  } catch (err) {
    if (typeof console !== 'undefined' && console.warn) {
      console.warn('[MaritimeTranslateGuard] Error during DOM scan:', err);
    }
  } finally {
    isApplyingFixes = false;
  }
}

/**
 * No-op seguro: escaneo en segundo plano desactivado para no competir con el observador de Google Translate
 */
export function scheduleScan() {
  // No-op: Google Translate es el único dueño del DOM visible
}

/**
 * No-op seguro: no se registra ningún MutationObserver sobre document.body
 */
export function startMaritimeTranslateGuard() {
  // No-op: Google Translate gestiona el DOM de forma exclusiva
}

/**
 * Detiene cualquier observador de forma segura
 */
export function stopMaritimeTranslateGuard() {
  if (observer) {
    try {
      observer.disconnect();
    } catch (_) {}
    observer = null;
  }
  if (debounceTimer) {
    clearTimeout(debounceTimer);
    debounceTimer = null;
  }
}

/**
 * Inicializador global del guardián de traducción marítima (No-op seguro)
 * No muta el DOM ni registra ningún MutationObserver para garantizar cero parpadeo con Google Translate.
 */
export function initMaritimeTranslateGuard() {
  // No-op seguro: no muta el DOM ni inicia observadores
}

// Auto-inicialización en entorno de navegador (expone utilidades sin iniciar observadores en background)
if (typeof window !== 'undefined') {
  window.initMaritimeTranslateGuard = initMaritimeTranslateGuard;
  window.startMaritimeTranslateGuard = startMaritimeTranslateGuard;
  window.stopMaritimeTranslateGuard = stopMaritimeTranslateGuard;
  window.applyEnglishMaritimeGlossary = applyEnglishMaritimeGlossary;
  window.EN_MARITIME_GLOSSARY_FIXES = EN_MARITIME_GLOSSARY_FIXES;
  window.processedNodes = processedNodes;
  window.scanAndFixTextNodes = scanAndFixTextNodes;
  window.scheduleScan = scheduleScan;
}

export default {
  EN_MARITIME_GLOSSARY_FIXES,
  applyEnglishMaritimeGlossary,
  initMaritimeTranslateGuard,
  startMaritimeTranslateGuard,
  stopMaritimeTranslateGuard,
  scanAndFixTextNodes,
  scheduleScan,
  processedNodes
};
