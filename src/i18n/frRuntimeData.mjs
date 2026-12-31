/**
 * SeaCharter Core PRO - Native Static French Runtime Data (ESM Export)
 * Phase 2 Complete French Maritime Localization
 * Contains SUPPLEMENTAL_FR_DICT, DYNAMIC_FR_PATTERNS and translateCapturedFragment.
 */

import { FR_DICT } from './frDict.mjs';

// ---------------------------------------------------------------------------
// 0. Safe Captured Fragment Translator (French Maritime Anti-Spanglish Engine)
// ---------------------------------------------------------------------------
const FRAGMENT_ATOMIC_RULES_FR = [
  // Friction limit phrases
  [/\btienen\s+alto\s+riesgo\s+de\s+rechazo\.?/gi, 'présentent un risque élevé de rejet.'],
  [/\btiene\s+alto\s+riesgo\s+de\s+rechazo\.?/gi, 'présente un risque élevé de rejet.'],
  [/\btienen\s+riesgo\s+de\s+rechazo\.?/gi, 'présentent un risque de rejet.'],
  [/\bcon\s+riesgo\s+de\s+contraoferta\s+hostil\b/gi, 'avec risque de contre-offre hostile'],
  [/\bcon\s+riesgo\s+de\s+contraoferta\b/gi, 'avec risque de contre-offre'],
  [/\balto\s+riesgo\s+de\s+rechazo\b/gi, 'risque élevé de rejet'],
  [/\briesgo\s+de\s+rechazo\b/gi, 'risque de rejet'],

  // Market comparison / Spread phrases
  [/\bpor\s+debajo\s+de\s+la\s+estimaci[oó]n\s+de\s+mercado\b/gi, "en dessous de l'estimation du marché"],
  [/\bpor\s+encima\s+de\s+la\s+estimaci[oó]n\s+de\s+mercado\b/gi, "au-dessus de l'estimation du marché"],
  [/\bpor\s+debajo\s+de\s+la\s+media\s+de\s+mercado\b/gi, 'en dessous de la moyenne du marché'],
  [/\bpor\s+encima\s+de\s+la\s+media\s+de\s+mercado\b/gi, 'au-dessus de la moyenne du marché'],
  [/\bpor\s+debajo\s+del\s+coste\s+de\s+mercado\b/gi, 'en dessous du coût du marché'],
  [/\bpor\s+encima\s+del\s+coste\s+de\s+mercado\b/gi, 'au-dessus du coût du marché'],
  [/\bpor\s+debajo\s+de\s+la\s+estimaci[oó]n\b/gi, "en dessous de l'estimation"],
  [/\bpor\s+encima\s+de\s+la\s+estimaci[oó]n\b/gi, "au-dessus de l'estimation"],
  [/\bpor\s+debajo\s+de\s+la\s+media\b/gi, 'en dessous de la moyenne'],
  [/\bpor\s+encima\s+de\s+la\s+media\b/gi, 'au-dessus de la moyenne'],
  [/\bpor\s+debajo\s+del\s+mercado\b/gi, 'en dessous du marché'],
  [/\bpor\s+encima\s+del\s+mercado\b/gi, 'au-dessus du marché'],
  [/\bpor\s+debajo\s+de\b/gi, 'en dessous de'],
  [/\bpor\s+encima\s+de\b/gi, 'au-dessus de'],
  [/\ben\s+l[íi]nea\s+con\s+el\s+mercado\b/gi, 'en ligne avec le marché'],
  [/\balinead[oa]\s+con\s+(?:el\s+)?mercado\b/gi, 'aligné sur le marché'],

  // Algorithmic / Reference phrases (Compound first)
  [/\bestimaci[oó]n\s+algor[íi]tmica\b/gi, 'estimation algorithmique'],
  [/\bestimaci[oó]n\s+de\s+mercado\b/gi, 'estimation du marché'],
  [/\bestimaci[oó]n\s+no\s+disponible\b/gi, 'estimation non disponible'],
  [/\bestimaci[oó]n\s+provisional\b/gi, 'estimation provisoire'],
  [/\bcongesti[oó]n\s+estimada\b/gi, 'congestion estimée'],
  [/\bdemoras?\s+estimadas?\s+de\b/gi, 'surestaries estimées de'],
  [/\bdemoras?\s+estimadas?\b/gi, 'surestaries estimées'],
  [/\bestimad[oa]s?\b/gi, 'estimé(e)'],
  [/\bestimaci[oó]n\b/gi, 'estimation'],

  // Market terms
  [/\bcoste\s+de\s+mercado\b/gi, 'coût du marché'],
  [/\bmedia\s+de\s+mercado\b/gi, 'moyenne du marché'],
  [/\bmercado\s+spot\b/gi, 'marché spot'],
  [/\bde\s+mercado\b/gi, 'du marché'],
  [/\bmercado\b/gi, 'marché'],
  [/\bc[áa]lculo\s+provisional\b/gi, 'calcul provisoire'],
  [/\bhist[oó]rico\s+de\s+flota\b/gi, 'historique de flotte'],
  [/\bpendiente\s+de\s+confirmaci[oó]n\b/gi, 'en attente de confirmation'],
  [/\bpendiente\s+de\s+break-even\b/gi, 'en attente de Break-Even'],
  [/\bpendiente\s+de\s+cotizaci[oó]n\b/gi, 'en attente de cotation'],
  [/\bpendiente\b/gi, 'en attente'],

  // Crane & Shore equipment phrases
  [/\bpor\s+fallo\s+de\s+gr[úu]as?\b/gi, "en raison d'une panne de grue"],
  [/\bsin\s+gr[úu]as\s+disponibles\s+en\s+muelle\b/gi, 'sans grues disponibles à quai'],
  [/\bsin\s+gr[úu]as\s+en\s+muelle\b/gi, 'sans grues à quai'],
  [/\bsin\s+gr[úu]as\s+disponibles\b/gi, 'sans grues disponibles'],
  [/\bsin\s+gr[úu]as\b/gi, 'sans grues'],
  [/\bfallo\s+de\s+gr[úu]as?\s+en\s+(?:muelle|puerto)\b/gi, 'panne de grue à quai'],
  [/\bfallo\s+de\s+gr[úu]as?\b/gi, 'panne de grue'],
  [/\bgr[úu]as?\s+de\s+buque\s+requeridas?\b/gi, 'grues du navire requises'],
  [/\bgr[úu]as?\s+requeridas?\b/gi, 'grues du navire requises'],
  [/\bgr[úu]as?\s+de\s+puerto\b/gi, 'grues de quai'],
  [/\bgr[úu]as\b/gi, 'grues'],
  [/\bgr[úu]a\b/gi, 'grue'],

  // Draft, tide and navigation restrictions
  [/\bcalado\s+m[áa]ximo\s+permitido\b/gi, 'tirant d\'eau maximal autorisé'],
  [/\bcalado\s+m[áa]ximo\b/gi, 'tirant d\'eau maximal'],
  [/\bcalado\s+m[áa]x\.?\b/gi, 'tirant d\'eau max'],
  [/\bcalado\s+insuficiente\s+en\s+bajamar\b/gi, 'tirant d\'eau insuffisant à marée basse'],
  [/\bcalado\s+insuficiente\b/gi, 'tirant d\'eau insuffisant'],
  [/\bcalado\s+cr[íi]tico\s+en\s+bajamar\b/gi, 'tirant d\'eau critique à marée basse'],
  [/\bcalado\s+cr[íi]tico\b/gi, 'tirant d\'eau critique'],
  [/\brestricci[oó]n\s+de\s+calado\s+por\s+bajamar\b/gi, 'restriction de tirant d\'eau pour cause de marée basse'],
  [/\brestricci[oó]n\s+de\s+calado\b/gi, 'restriction de tirant d\'eau'],
  [/\brestricci[oó]n\s+de\s+marea\b/gi, 'restriction de marée'],
  [/\bcalado\s+en\s+muelle\b/gi, 'tirant d\'eau à quai'],
  [/\bcalado\b/gi, 'tirant d\'eau'],
  [/\ben\s+bajamar\b/gi, 'à marée basse'],
  [/\bbajamar\b/gi, 'marée basse'],
  [/\bpleamar\b/gi, 'marée haute'],

  // Rate (ritmo) phrases
  [/\britmo\s+de\s+carga\s+y\s+descarga\b/gi, 'cadence de chargement et déchargement'],
  [/\britmo\s+de\s+carga\s+insuficiente\b/gi, 'cadence de chargement insuffisante'],
  [/\britmo\s+de\s+descarga\s+insuficiente\b/gi, 'cadence de déchargement insuffisante'],
  [/\britmo\s+insuficiente\s+en\s+muelle\b/gi, 'cadence insuffisante à quai'],
  [/\britmo\s+insuficiente\b/gi, 'cadence insuffisante'],
  [/\britmo\s+de\s+carga\s+lento\b/gi, 'cadence de chargement lente'],
  [/\britmo\s+de\s+descarga\s+lento\b/gi, 'cadence de déchargement lente'],
  [/\britmo\s+de\s+carga\b/gi, 'cadence de chargement'],
  [/\britmo\s+de\s+descarga\b/gi, 'cadence de déchargement'],
  [/\britmos\s+disminuidos\b/gi, 'cadences réduites'],
  [/\britmos\b/gi, 'cadences'],
  [/\britmo\b/gi, 'cadence'],

  // Time & Units (Compound first)
  [/\bmetros\b/gi, 'mètres'],
  [/\bd[íi]as\s+libres\b/gi, 'jours libres'],
  [/\bsobre\s+laycan\s+libre\b/gi, 'au-delà du laycan libre'],
  [/\bpor\s+d[íi]a\b/gi, 'par jour'],
  [/\/\s*d[íi]a\b/gi, '/ jour'],
  [/\bpor\s+TM\b/gi, 'par TM'],
  [/\/\s*TM\b/gi, '/ MT'],
  [/\b(\d+[\d.,]*)\s*TM\b/gi, '$1 MT'],
  [/\bd[íi]as\b/gi, 'jours'],
  [/\bd[íi]a\b/gi, 'jour'],
  [/\bhoras\b/gi, 'heures'],
  [/\bhora\b/gi, 'heure'],
  [/\bpor\s+day\b/gi, 'par jour'],

  // General operational descriptors
  [/\bcongesti[oó]n\s+portuaria\b/gi, 'congestion portuaire'],
  [/\bcongesti[oó]n\b/gi, 'congestion'],
  [/\bp[eé]rdida\s+de\b/gi, 'perte de'],
  [/\bexceso\s+de\b/gi, 'excédent de'],
  [/\bpor\s+fallo\s+de\b/gi, 'en raison d\'une panne de'],
  [/\bpor\s+congesti[oó]n\b/gi, 'pour cause de congestion'],
  [/\bsin\s+restricciones\b/gi, 'sans restrictions'],
  [/\bninguna\b/gi, 'aucune'],
  [/\bdesfavorable\b/gi, 'défavorable'],
  [/\bfavorable\b/gi, 'favorable'],
  [/\bequilibrad[oa]\b/gi, 'équilibrée'],
  [/\bneutr[oa]\b/gi, 'neutre'],
  [/\bampli[oa]\b/gi, 'large'],
  [/\bestrech[oa]\b/gi, 'étroit(e)'],
  [/\bno\s+disponible\b/gi, 'non disponible'],
  [/\bsin\s+registro\s+previo\b/gi, 'aucun enregistrement préalable'],
  [/\bconsumo\s+de\b/gi, 'consommation de'],
  [/\ben\s+muelle\b/gi, 'à quai'],
  [/\bcon\b/gi, 'avec']
];

export function translateCapturedFragment(fragment) {
  if (fragment == null) return fragment;
  const str = String(fragment);
  if (!str || !str.trim()) return str;

  const leading = str.match(/^\s*/)?.[0] || '';
  const trailing = str.match(/\s*$/)?.[0] || '';
  const trimmed = str.trim();

  // 1. Purely numeric, currency, percentage, date, IMO, port or unit codes
  if (/^[+-]?\$?[\d.,]+(?:\s*(?:USD|EUR|%|pts|d(?:ías)?|h(?:oras)?|min|MT|TM|kt|kn|m|NM|\/\s*(?:d(?:í|i)a|MT|TM|h)))?(?:\s*[·×x–-]\s*[+-]?\$?[\d.,]+(?:\s*(?:USD|EUR|%|pts|d(?:ías)?|h(?:oras)?|min|MT|TM|kt|kn|m|NM|\/\s*(?:d(?:í|i)a|MT|TM|h)))?)*$/i.test(trimmed)) {
    return leading + trimmed.replace(/\/\s*TM\b/gi, '/ MT').replace(/\bTM\b/gi, 'MT').replace(/\/\s*d(?:í|i)a\b/gi, '/ jour') + trailing;
  }

  // Regression-shielded literals
  const lower = trimmed.toLowerCase();
  const isCap = trimmed[0] && trimmed[0] === trimmed[0].toUpperCase();
  if (lower === 'pendiente') return leading + (isCap ? 'En attente' : 'en attente') + trailing;
  if (lower === 'pendiente de cotización') return leading + (isCap ? 'En attente de cotation' : 'en attente de cotation') + trailing;
  if (lower === 'estimación de mercado') return leading + (isCap ? 'Estimation du marché' : 'estimation du marché') + trailing;
  if (lower === 'sin restricciones') return leading + (isCap ? 'Sans restrictions' : 'sans restrictions') + trailing;
  if (lower === 'ninguna') return leading + (isCap ? 'Aucune' : 'aucune') + trailing;
  if (lower === 'desfavorable') return leading + (isCap ? 'Défavorable' : 'défavorable') + trailing;
  if (lower === 'equilibrada') return leading + (isCap ? 'Équilibrée' : 'équilibrée') + trailing;
  if (lower === 'neutra') return leading + (isCap ? 'Neutre' : 'neutre') + trailing;

  // 2. Exact dictionary lookup in SUPPLEMENTAL_FR_DICT or FR_DICT
  if (typeof SUPPLEMENTAL_FR_DICT !== 'undefined' && Object.prototype.hasOwnProperty.call(SUPPLEMENTAL_FR_DICT, trimmed)) {
    return leading + SUPPLEMENTAL_FR_DICT[trimmed] + trailing;
  }
  if (typeof FR_DICT !== 'undefined' && Object.prototype.hasOwnProperty.call(FR_DICT, trimmed)) {
    return leading + FR_DICT[trimmed] + trailing;
  }

  const isAllUpper = trimmed === trimmed.toUpperCase() && /[A-ZÁÉÍÓÚÑ]/.test(trimmed);
  const normalizedKey = trimmed.replace(/\s+/g, ' ');
  if (typeof SUPPLEMENTAL_FR_DICT !== 'undefined' && Object.prototype.hasOwnProperty.call(SUPPLEMENTAL_FR_DICT, normalizedKey)) {
    const val = SUPPLEMENTAL_FR_DICT[normalizedKey];
    return leading + (isAllUpper ? val.toUpperCase() : val) + trailing;
  }
  if (typeof FR_DICT !== 'undefined' && Object.prototype.hasOwnProperty.call(FR_DICT, normalizedKey)) {
    const val = FR_DICT[normalizedKey];
    return leading + (isAllUpper ? val.toUpperCase() : val) + trailing;
  }

  // 3. Atomic operational term replacement
  let res = trimmed;
  for (const [pattern, replacement] of FRAGMENT_ATOMIC_RULES_FR) {
    res = res.replace(pattern, replacement);
  }

  res = res.replace(/\s{2,}/g, ' ').trim();

  // Match initial capitalization
  if (trimmed[0] && trimmed[0] === trimmed[0].toUpperCase() && res[0]) {
    res = res[0].toUpperCase() + res.slice(1);
  }

  return leading + res + trailing;
}


export const SUPPLEMENTAL_FR_DICT = {
  "AUDITORIA PRE-FIXTURE": "AUDIT PRÉ-FIXTURE",
  "1. PERFIL LONGITUDINAL": "1. PROFIL LONGITUDINAL",
  "2. PLANTA DE ESTIBA POR BODEGA": "2. PLAN D'ARRIMAGE PAR CALE",
  "2. PLANTA DE ESTIBA POR BODEGA (TOP VIEW / ARRANGEMENT)": "2. PLAN D'ARRIMAGE PAR CALE (VUE DE DESSUS / ARRANGEMENT)",
  "Port previo (Lastre)": "Port précédent (Lest)",
  "Puerto previo (Lastre)": "Port précédent (Lest)",
  "DraftVoyage cargado, introduce el IMO para auditar el lastre real.": "DraftVoyage chargé, saisissez l'IMO pour auditer le lest réel.",
  "Bandera": "Pavillon",
  "Other (En puerto)": "Autre (Au port)",
  "Sin registros · Configuración de Empresa": "Aucun enregistrement · Config. Entreprise",
  "CONDICIONES PRINCIPALES DE LA PÓLIZA (MAIN TERMS)": "CONDITIONS PRINCIPALES DE LA CHARTE-PARTIE (MAIN TERMS)",
  "⚡ Autocompletar Póliza con IA": "⚡ Auto-compléter la Charte-partie par IA",
  "Equipamiento técnico": "Équipement technique",
  "Impacto Armador (Owner)": "Impact Armateur (Owner)",
  "Póliza Blindada Algorítmicamente": "Charte-partie Blindée Algorithmiquement",
  "✅ Póliza Blindada Algorítmicamente": "✅ Charte-partie Blindée Algorithmiquement",
  "Términos de Estiba": "Conditions d'arrimage",
  "Término de Estiba": "Conditions d'arrimage",
  "Estrategia justa:": "Stratégie équitable :",
  "04 June 2026": "04 juin 2026",
  "Exportar Plano de Carga": "Exporter le Plan de Chargement",
  "Exportar Cargo Plan": "Exporter le Plan de Chargement",
  "Exportar Plano de Carga (SVG)": "Exporter le Plan de Chargement (SVG)",
  "Perfil: Carga Unitizada / Breakbulk": "Profil : Cargaison Unitisée / Breakbulk",
  "Riesgo Comercial de Falso Flete (Deadfreight)": "Risque Commercial de Faux-Fret (Deadfreight)",
  "Abrir Escotillas (Tiers & Casco Translúcido)": "Ouvrir les Écoutilles (Tiers & Coque Translucide)",
  "Cerrar Escotillas (Sólido)": "Fermer les Écoutilles (Solide)",
  "Cotas y peso:": "Dimensions et poids :",
  "Tiers (Capas):": "Tiers (Couches) :",
  "Tiers (Capas)": "Tiers (Couches)",
  "Capas (Tiers):": "Tiers (Couches) :",
  "Capas (Tiers)": "Tiers (Couches)",
  "Eslora (LOA):": "Longueur (LOA) :",
  "Eslora (LOA)": "Longueur (LOA)",
  "Manga:": "Largeur :",
  "Calado:": "Tirant d'eau :",
  "Bodegas:": "Cales :",
  "Peso:": "Poids :",
  "Resistencia Tank Top": "Résistance Tank Top",
  "SEACHARTER CORE PRO · PLANO TENTATIVO DE ESTIBA & CARGO PLAN (H18)": "SEACHARTER CORE PRO · PLAN D'ARRIMAGE PROVISOIRE & CARGO PLAN (H18)",
  "PLANO TENTATIVO DE ESTIBA & CARGO PLAN (H18)": "PLAN D'ARRIMAGE PROVISOIRE & CARGO PLAN (H18)",
  "MÓDULO DE INGENIERÍA NAVAL · VERIFICACIÓN ESTRUCTURAL Y DISTRIBUCIÓN POR BODEGA": "MODULE D'INGÉNIERIE NAVALE · VÉRIFICATION STRUCTURELLE ET DISTRIBUTION PAR CALE",
  "PARÁMETROS DEL BULTO Y ESTIBA": "PARAMÈTRES DU COLIS ET ARRIMAGE",
  "FACTORES DE ESTIBA & BALANCE FINAL": "FACTEURS D'ARRIMAGE & BILAN FINAL",
  "FACTORES DE ESTIBA &amp; BALANCE FINAL": "FACTEURS D'ARRIMAGE &amp; BILAN FINAL",
  "Resistencia Tank Top:": "Résistance Tank Top :",
  "Medidas:": "Dimensions :",
  "Vol. unitario:": "Vol. unitaire :",
  "Sup. apoyo:": "Surf. d'appui :",
  "Estiba Realista:": "Arrimage Réaliste :",
  "Objetivo Comercial:": "Objectif Commercial :",
  "Total Teórico:": "Total Théorique :",
  "\"Armadores\"": "« Armateurs »",
  "“Armadores”": "« Armateurs »",
  "\"Fleet real vinculada automáticamente desde SeaCharter DataBridge\"": "\"Flotte réelle liée automatiquement depuis SeaCharter DataBridge\"",
  "Flota real vinculada automáticamente desde SeaCharter DataBridge": "Flotte réelle liée automatiquement depuis SeaCharter DataBridge",
  "Fleet real vinculada automáticamente desde SeaCharter DataBridge": "Flotte réelle liée automáticamente depuis SeaCharter DataBridge",
  "% Comisión": "% de commissions",
  "% LLENADO BODEGAS": "% DE REMPLISSAGE DE L'ENTREPÔT",
  "(Canal pleamar)": "(Canal à marée haute)",
  "(Doble Ciego: Envíos 100% independientes)": "(Double Blind : expéditions 100% indépendantes)",
  "(En puerto)": "(Au port)",
  "(MODO SIMULACIÓN)": "(MODE SIMULATION)",
  "(Modo solo vista previa mientras falte la confirmación)": "(Mode Aperçu uniquement alors que la confirmation est manquante)",
  "(Muelle)": "(Quai)",
  "+ A Pipeline": "+ Pipeline",
  "+ Alta Buque (IMO)": "+ Immatriculation des navires (OMI)",
  "+ Nuevo Contacto": "+ Nouveau Contact",
  "+ Oferta Manual": "+ Offre Manuelle",
  "+10% ritmo carga/descarga · -5% bunker": "+10% taux de chargement/déchargement · -5% bunker",
  ". Puedes copiar el texto o ingresar la dirección directamente en tu gestor de correo.": ". Vous pouvez copier le texte ou saisir l'adresse directement dans votre gestionnaire de messagerie.",
  "1. Acreditación de Mandato (Zero-Leak)": "1. Mandat d’accréditation (zéro fuite)",
  "1. DATOS DE CARGA & PRUEBA DOCUMENTAL": "1. CHARGEMENT DES DONNÉES ET PREUVES DOCUMENTAIRES",
  "1. Mandato de Carga": "1. Mandat de Cargaison",
  "1. OPERATIVA Y BUQUE": "1. OPÉRATION ET NAVIRE",
  "1. PARÁMETROS DE LA ESCALA Y OPERACIÓN": "1. PARAMÈTRES DE LA BALANCE ET FONCTIONNEMENT",
  "1. PERFIL LONGITUDINAL (ELEVACIÓN LATERAL)": "1. PROFIL LONGITUDINAL (ÉLÉVATION LATÉRALE)",
  "100% IMO Validado": "100 % validé par l'OMI",
  "2. Cotización del Armador": "2. Devis de l'armateur",
  "2. PARTICULARES DEL BUQUE (OPCIONAL, PARA PDA EXACTA)": "2. CARACTÉRISTIQUES DU NAVIRE (OPTIONNEL, POUR PDA EXACTE)",
  "2. PLANTA DE ESTIBA POR BODEGA Y CUBIERTA (TOP VIEW / ARRANGEMENT)": "2. PLANCHER DE RANGEMENT PAR ENTREPÔT ET TERRASSE (VUE DE DESSUS / DISPOSITION)",
  "2. RESPUESTAS / CONTACTO DIRECTO": "2. RÉPONSES / CONTACT DIRECT",
  "2. VETTING MADRE & EVALUACIÓN": "2. VETTING MADRE & ÉVALUATION",
  "3. CONTACTO DIRECTO DEL CARGADOR": "3. CONTACT DIRECT DE L'AFFRÉTEUR",
  "3. Oferta Ciega de Flete": "3. Offre de fret aveugle",
  "3. SEGUIMIENTO": "3. SUIVI",
  "360° DIAGNOSTICS · REVISAR ANTES DE OFERTAR": "DIAGNOSTIC 360° · EXAMEN AVANT ENCHÈRE",
  "3D Libre": "3D Libre",
  "4. Aceptación & Bóveda NDA": "4. Acceptation et coffre-fort NDA",
  "5. Recap & Nominación": "5. Récapitulatif et nomination",
  "6. C/P Definitiva & Cierre": "6. C/P final et clôture",
  "6. C/P Definitiva & Mandato Desbloqueado": "6. C/P final et mandat débloqué",
  "ACCESO RESTRINGIDO · SESIÓN REQUERIDA": "ACCÈS RESTREINT · SÉANCE OBLIGATOIRE",
  "ACEPTADA": "ACCEPTÉ",
  "ACTIVA": "ACTIF",
  "ACTIVAR DUE DILIGENCE (AUDITORÍA)": "ACTIVER LA DILIGENCE DÛE (AUDIT)",
  "AGENCIA PROTEGIDA": "AGENCE PROTÉGÉE",
  "AGENTE DESCARGA (BOX 19)": "AGENT DE DÉCHARGEMENT (CASE 19)",
  "AJUSTE DE FLETE SUGERIDO": "AJUSTEMENT DE FRET SUGGÉRÉ",
  "ALERTA DE DEMURRAGE": "ALERTE DE DÉSURARRAGE",
  "ALERTAS": "ALERTES",
  "AMPLITUD MAREA / VENTANA": "AMPLITUDE DES MARÉES / FENÊTRE",
  "ANTES DE LAYDAYS": "AVANT LES JOURS DE POSÉE",
  "ANULACIÓN MANUAL DEL BRÓKER (SOLO ESTE EXPEDIENTE)": "ANNULATION MANUELLE DU COURTIER (UNIQUEMENT CE DOSSIER)",
  "ANULACIÓN MANUAL DEL BRÓKER (SÓLO ESTE EXPEDIENTE)": "ANNULATION MANUELLE DU COURTIER (UNIQUEMENT CE DOSSIER)",
  "AUDITAR": "AUDITER",
  "AUDITORÍA PRE-FIXTURE": "AUDIT PRÉ-FIXTURE",
  "AVISO DE MANDATO": "AVIS DE MANDAT",
  "Abrir Simulador DSS": "Ouvrir le simulateur DSS",
  "Abrir WhatsApp": "Ouvrez WhatsApp",
  "Abrir comparativa apilada de ofertas de esta carga": "Comparaison empilée ouverte des offres pour ce chargement",
  "Abrir expediente activo en Pipeline Fixtures": "Ouvrir le dossier actif dans Pipeline Fixtures",
  "Abrir expediente en Pipeline →": "Ouvrir le dossier dans Pipeline →",
  "Abrir panel de gestión de este fixture": "Ouvrir le panneau de gestion de ce fixture",
  "Abrir y Redactar C/P en Editor GENCON 94": "Ouvrir et écrire C/P dans l'éditeur GENCON 94",
  "Abrir y emitir Fixture Recap (On Subs / Final Clean)": "Récapitulatif des appareils ouverts et diffusés (sur les sous-marins / nettoyage final)",
  "Abrir y redactar en el Editor GENCON 94 oficial": "Ouvrir et composer dans l'éditeur officiel GENCON 94",
  "Acceso directo a DataBridge Hub": "Accès direct au DataBridge Hub",
  "Acceso rápido al expediente técnico: Fotos de muestreo y cálculo de Estiba H18": "Accès rapide à la fiche technique : Photos d'échantillonnage et de calcul d'Estiba H18",
  "Acciones": "Actions",
  "Acciones Operativas": "Actions opérationnelles",
  "Acción Requerida Bróker": "Action requise Courtier",
  "Aceptación & Bóveda NDA": "Acceptation NDA et coffre-fort",
  "Aceptación formal del flete y apertura de condiciones": "Acceptation formelle du fret et ouverture des conditions",
  "Aceptar NDA y Desvelar": "Accepter NDA et divulguer",
  "Acreditación de Mandato (Zero-Leak)": "Mandat d'accréditation (zéro fuite)",
  "Activa": "Actif",
  "Activa en expediente": "Actif dans le dossier",
  "Activar Todas": "Activer tout",
  "Actualizar estado del expediente en tiempo real": "Mettre à jour l'état du dossier en temps réel",
  "Agente Destino (Port Agent - Descarga)": "Agent de destination (Agent de port - Télécharger)",
  "Agente Origen (Port Agent - Carga)": "Agent d'origine (Agent portuaire - Cargaison)",
  "Agentes Destino": "Agents Portuaires (Destination)",
  "Agentes Origen": "Agents d'origine",
  "Al actualizar tu cuenta, desbloquearás de inmediato todos los motores analíticos de SeaCharter Core PRO.": "En mettant à niveau votre compte, vous débloquerez immédiatement tous les moteurs d'analyse SeaCharter Core PRO.",
  "Al confirmar la identificación, sus datos profesionales serán comunicados al cargador para avanzar a fase": "Après confirmation de l'identification, vos données professionnelles seront communiquées au transporteur pour passer à la phase",
  "Alertas Activas:": "Alertes actives :",
  "Alertas de Riesgo Operacional (Armador)": "Alertes de risque opérationnel (propriétaire)",
  "Alertas en tiempo real": "Alertes en temps réel",
  "Alta Barco": "Ajouter un Navire",
  "Alta Buque (IMO)": "Immatriculation du navire (OMI)",
  "Alta de Barco Open / Position List": "Inscription des bateaux ouverte / Liste des postes",
  "Alta rápida de Barco Open": "Inscription rapide du Barco Open",
  "Américas (AMERICAS)": "Amériques (AMÉRIQUES)",
  "Análisis cara a cara de desviaciones operativas, financieras y de plancha.": "Analyse en face-à-face des écarts opérationnels, financiers et planifiés.",
  "Análisis operacional de demoras y riesgo de demurrage en fondeadero y muelles.": "Analyse opérationnelle des retards et du risque de surestaries en rade et à quai.",
  "Apertura estimada": "Ouverture estimée",
  "Aplicada": "Appliqué",
  "Aplicar Escenario": "Appliquer le scénario",
  "Aplicar SF a Calculadora": "Appliquer SF à la calculatrice",
  "Aplicar anulación": "Appliquer le remplacement",
  "Aplicar explícitamente esta oferta como la activa en el expediente (armador, buque y tarifa)": "Appliquer explicitement cette offre comme étant active dans le dossier (armateur, navire et tarif)",
  "Aprobado (Despeje Plumas > 1.2 m)": "Réussi (dégagement du panache > 1,2 m)",
  "Archivadas": "Archivé",
  "Archivados": "Archivé",
  "Archivar": "Archiver",
  "Archivar cerrados / expirados": "Archiver clôturés / expirés",
  "Archivar de golpe cargas con fecha cancelling pasada o estado cerrado/fijado": "Archiver soudainement les chargements avec une date d'annulation passée ou un statut fermé/corrigé",
  "Archivar en bloque fixtures fijados (FIXED), fallidos (FAILED) o expirados": "Archiver les appareils corrigés (FIXED), en échec (FAILED) ou expirés dans le bloc",
  "Archivar este expediente": "Archiver ce dossier",
  "Archivar expediente": "Archiver le dossier",
  "Archivar orden privada": "Archiver la commande privée",
  "Archivo Adjunto (PDF, Excel, Imagen · Máx. 5 MB)": "Fichier joint (PDF, Excel, image · Max. 5 Mo)",
  "Armador": "Armateur",
  "Armador & Buque Nominado": "ARMATEUR & NAVIRE NOMMÉ",
  "Armador & Buque Vinculados (Protegidos)": "Propriétaire et navire liés (protégés)",
  "Armador & Buque:": "Propriétaire et navire :",
  "Armador (Shipowner)": "Armateur",
  "Armador / Empresa *": "Armateur / Entreprise *",
  "Armador / Operador": "Propriétaire / Exploitant",
  "Armador / Operador Flota": "Armateur / Opérateur de Flotte",
  "Armador Confirmado": "ARMATEUR CONFIRMÉ",
  "ARMADOR CONFIRMADO": "ARMATEUR CONFIRMÉ",
  "Armador Confirmó Recap y Nominó Buque": "Récapitulatif confirmé de l’armateur et navire désigné",
  "Armador Seleccionado": "Propriétaire sélectionné",
  "Armador Solicitó Enmiendas al Borrador de Recap": "Le propriétaire du navire a demandé des modifications au projet de récapitulation",
  "Armador Vinculado": "ARMATEUR LIÉ",
  "ARMADOR VINCULADO": "ARMATEUR LIÉ",
  "Armador Vinculado:": "ARMATEUR LIÉ :",
  "Armador confirmado.": "Propriétaire confirmé.",
  "Armador cotizó tarifa y condiciones de flete": "L'armateur a coté le taux et les conditions de fret",
  "Astillas de Madera (Wood Chips) · SF 2.80": "Copeaux de bois · SF 2,80",
  "Asume costo en muelle. Controla la operativa.": "Suppose le coût à quai. Contrôler l'opération.",
  "Atención:": "Attention :",
  "Atracados": "Amarré",
  "Auditoría de lastre previa al fixture": "Audit de lest pré-fixture",
  "Aumentar Ritmo bajo FIOST / SSHINC": "Augmenter le taux sous FIOST/SSHINC",
  "Auto-rellena dimensiones eligiendo un buque vinculado": "Remplissez automatiquement les dimensions en choisissant un navire lié",
  "Autocompletar con IA": "Remplissage automatique avec l'IA",
  "Avanzar a Oferta Firme": "Avance à l'offre ferme",
  "Aviso: Carga sin prueba documental registrada": "Avis : Cargaison sans justificatif documentaire enregistré",
  "Avisos de PDA en Pipeline:": "Avis PDA dans le pipeline :",
  "Añade al comparativo ofertas recibidas por correo o chat": "Ajouter les offres reçues par email ou chat au comparatif",
  "Añadir Operación a Pipeline": "Ajouter une opération au pipeline",
  "Añadir PDA": "+ Ajouter PDA",
  "Añadir a Pipeline": "Ajouter au pipeline",
  "Añadir a Pipeline de Fixtures": "Ajouter au Pipeline de Fixtures",
  "Añadir nuevo contacto a Mi Cartera": "Ajouter un nouveau contact à Mon portfolio",
  "Añadir nuevo fixture manualmente": "Ajouter un nouveau fixture manuellement",
  "BAJAMAR / PLEAMAR": "MARÉE BASSE / MARÉE HAUTE",
  "BAJO RIESGO / CLEAR": "FAIBLE RISQUE / CLAIRE",
  "BANDERA": "PAVILLON",
  "BASE DE DATOS MAESTRA · NEON DB": "BASE DE DONNÉES MAÎTRE NEON DB",
  "BLOQUEAR FLETAMENTO": "CHARTE DE BLOC",
  "BREAK-EVEN INTERNO": "SORTIE DE RENTABILITÉ INTERNE",
  "BRECHA AMPLIA": "LARGE ÉCART",
  "BUFFER ACTIVO": "TAMPON ACTIF",
  "BUFFER OPERATIVO AUTOMÁTICO": "TAMPON OPÉRATIONNEL AUTOMATIQUE",
  "BUQUE / IMO": "NAVIRE / OMI",
  "BUQUE / IMO / MMSI BÁSICO": "NAVIRE / IMO / MMSI DE BASE",
  "BUQUE ACTIVO (SOLO LECTURA)": "NAVIRE ACTIF (LECTURE SEULE)",
  "BUQUE COMPATIBLE": "NAVIRE COMPATIBLE",
  "BUQUE Y CARGA": "NAVIRE ET FRET",
  "BUQUES DETECTADOS": "NAVIRES DÉTECTÉS",
  "Barcos Open": "Bateaux ouverts",
  "Base Flete": "Base de fret",
  "Base calculada sobre flete de venta": "Base calculée sur le fret de vente",
  "Base de Flete": "Base de fret",
  "Base: PER_MT · Flete Total: $0.00": "Base : PER_MT · Transport total : 0,00 $",
  "Bauxita / Mineral de Hierro / Ore · SF 0.82": "Bauxite / Minerai de fer / Minerai · SF 0,82",
  "Beneficio Estimado Simulado:": "Bénéfice estimé simulé :",
  "Beneficio Estimado:": "Avantage estimé :",
  "Beneficio Neto": "Bénéfice net",
  "Beneficio Neto Estimado": "Bénéfice net estimé",
  "Beneficio neto viaje:": "Bénéfice net du voyage :",
  "Blindado Zero-Leak": "Blindé Zéro-Fuite",
  "Blindaje activo: identidad de consignatario custodiada": "Blindage actif : identité du destinataire protégée",
  "Blindaje contractual automático: FIOSLSD, OAP, CONWARTIME / AWRP, WIBON y pago BBB integrados.": "Blindage contractuel automatique : paiement FIOSLSD, OAP, CONWARTIME/AWRP, WIBON et BBB intégrés.",
  "Bloqueado (Confirmar Armador Requerido)": "Verrouillé (confirmation du propriétaire requise)",
  "Bloqueado: Se requiere confirmación previa del armador para emitir el Final Recap": "Bloqué : une confirmation préalable du propriétaire est requise pour émettre le récapitulatif final.",
  "Bloques de Mármol": "Blocs de marbre",
  "Borrador oficial para formalizar los": "Projet officiel pour formaliser le",
  "Borrar": "Supprimer",
  "Break-Even Unitario ($/MT)": "Seuil de rentabilité unitaire ($/MT)",
  "Break-Even Unitario Simulado:": "Seuil de rentabilité unitaire simulé :",
  "Break-Even Unitario:": "Seuil de rentabilité unitaire :",
  "Break-Even del Viaje": "Seuil de rentabilité du voyage",
  "Brecha comercial amplia entre oferta y demanda (> $2.00/MT)": "Large écart commercial entre l'offre et la demande (> 2,00 $/MT)",
  "Brecha estrecha en zona de cierre directo (≤ $2.00/MT)": "Écart étroit dans la zone de fermeture directe (≤ 2,00 $/MT)",
  "Brisa moderada": "Brise modérée",
  "Buffer Laycan": "Tampon Laycan",
  "Buffer aplicado (base y estrés)": "Tampon appliqué (base et contrainte)",
  "Buffer de Laycan (días)": "Tampon Laycan (jours)",
  "Buffer de Seguridad:": "Tampon de sécurité :",
  "Buffer de demora": "Tampon de retard",
  "Buffer neto de seguridad entre llegada estimada (ETA) y fecha de cancelación (Cancelling Date).": "Tampon de sécurité net entre l'arrivée estimée (ETA) et la date d'annulation (Annulation Date).",
  "Buffer por puerto afectado (días)": "Tampon par port affecté (jours)",
  "Bunker": "Soutes (Bunker)",
  "Buque (Nombre o TBN)": "Navire (Nom ou TBN)",
  "Buque / DWT": "Navire / DWT",
  "Buque / IMO / MMSI básico": "Navire/OMI/MMSI de base",
  "Buque Asignado": "Navire assigné",
  "Buque Asignado & DWT": "Navire assigné et DWT",
  "Buque Nominado por el Armador (Sustituyendo TBN)": "Navire désigné par le propriétaire (en remplacement du TBN)",
  "Buque Nominado:": "Navire désigné :",
  "Buque Propuesto:": "Navire proposé :",
  "Buque de la Flota:": "Navire de la flotte :",
  "Buque de referencia:": "Navire de référence :",
  "Buque no asignado": "Navire non attribué",
  "Buque:": "Navire :",
  "Buques con grúas (Geared)": "Navires avec grues (à engrenages)",
  "Buques en esta carga": "Navires dans cette cargaison",
  "Buscar": "Rechercher",
  "Buscar IMO (ej. 9234567)...": "Rechercher IMO (ex. 9234567)...",
  "Buscar buque, IMO, puerto o destino...": "Rechercher un navire, l'OMI, un port ou une destination...",
  "Buscar buque, puerto open o armador...": "Recherche de navire, de port ouvert ou d'armateur...",
  "Buscar empresa, puerto...": "Rechercher une entreprise, un port...",
  "Buscar por empresa, email, país, etiquetas...": "Recherche par entreprise, email, pays, tags...",
  "Buscar por nombre, puerto o email...": "Rechercher par nom, port ou email...",
  "Bóveda Abierta": "Ouvrir le coffre-fort",
  "Bóveda KYC y sello en DataBridge": "Coffre-fort KYC et sceau DataBridge",
  "Bóveda de cotizaciones por agente y conexión directa a la Calculadora": "Coffre-fort des cotations par consignataire et lien direct vers le Calculateur",
  "Búnker Total:": "Bunker total :",
  "Búsqueda AIS en POL 2000 MN. POD 100 MN queda como referencia visual.": "Recherche AIS dans POL 2000 MN. Le POD 100 MN reste comme référence visuelle.",
  "C/P Definitiva & Cierre": "C/P final et clôture",
  "C/P Definitiva & Mandato Desbloqueado": "C/P définitif & Mandat débloqué",
  "C/P Definitiva Cerrada (Fixed)": "C/P final clôturé (fixe)",
  "C/P Definitiva Cerrada · Mandato Original Desbloqueado": "C/P final clôturé · Mandat initial débloqué",
  "CALADO": "TIRANT D'EAU",
  "CALADO AIS": "TIRANT D'EAU AIS",
  "CALADO CRÍTICO": "TIRANT D'EAU CRITIQUE",
  "CALADO MUELLE": "TIRANT D'EAU DU QUAI",
  "CALCULAR GRANEL (H18)": "CALCULER LE VRAC (H18)",
  "CALCULAR LASTRE REAL": "CALCULER LE LEST RÉEL",
  "CAMBIO DE FASE": "CHANGEMENT DE PHASE",
  "CANAL (BAJAMAR - PLEAMAR)": "CANAL (MARÉE BASSE - MARÉE HAUTE)",
  "CANAL (BAJAMAR – PLEAMAR)": "CANAL (MARÉE BASSE – MARÉE HAUTE)",
  "CANDIDATO ÓPTIMO SELECCIONADO": "CANDIDAT OPTIMAL SÉLECTIONNÉ",
  "CANT.": "QTÉ",
  "CARGA VISUAL · IA": "CHARGEMENT VISUEL AI",
  "CARGADOR & VETTING": "CHARGEUR ET VÉRIFICATION",
  "CARGADOR / FLETADOR": "EXPÉDITEUR/AFFRÉTEUR",
  "CARGADOR DIRECTO · KYC OK": "CHARGEUR DIRECT · KYC OK",
  "CARGADOR PRO · PRIORITARIA": "CHARGEUR PRO · PRIORITÉ",
  "CENTRO GRAVEDAD (KG)": "CENTRE DE GRAVITÉ (KG)",
  "CERRADO · FIXED": "FERMÉ · FIXE",
  "CIRCUITO CERRADO: FIXTURE RECAP & CHARTER PARTY": "CIRCUIT FERMÉ : FIXTURE RECAP & CHARTE-PARTIE",
  "CIRCUITO CERRADO: NOMINACIÓN DE BUQUE & CHARTER PARTY": "CIRCUIT FERMÉ : NOMINATION DE NAVIRE ET CHARTER PARTY",
  "CLASE": "CLASSE",
  "CLIMATOLOGÍA ESTACIONAL": "CLIMATOLOGIE SAISONNIÈRE",
  "CLÁUSULA RECOMENDADA": "CLAUSE RECOMMANDÉE",
  "COMERCIAL": "COMMERCIAL",
  "CONSULTA DE CARGA · KYC PENDIENTE": "CONSULTATION DE CARGAISON EN ATTENTE DE KYC",
  "CONSUMOS Y COSTES": "CONSOMMATION ET COÛTS",
  "CONTRATO / REF": "CONTRAT / RÉF",
  "CONTROLES Y ACCIONES": "CONTRÔLES ET ACTIONS",
  "COPIA OFICIAL (SOLO LECTURA · SIN DATOS SENSIBLES)": "COPIE OFFICIELLE (LECTURE SEULE · AUCUNE DONNÉE SENSIBLE)",
  "CORREDOR": "COULOIR",
  "CORREGIR ANTES DE OFERTAR": "CORRIGER AVANT D'ENCHÉRIR",
  "COSTES PORTUARIOS / PDAS COMPARTIDAS POR EL BRÓKER": "FRAIS DE PORT / PDAS PARTAGÉS PAR LE COURTIER",
  "CRUCE DE COMPATIBILIDAD": "COMPATIBILITÉ CROISÉE",
  "CUERPO DEL MENSAJE (100% EDITABLE)": "CORPS DU MESSAGE (100 % MODIFIABLE)",
  "Cajas / Crate": "Boîtes / Caisse",
  "Calado AIS n/d": "Tirant d'eau AIS n/d",
  "Calado Muelle (m)": "Tirant d'eau du quai (m)",
  "Calado buque: no informado": "Tirant d'eau du navire : non déclaré",
  "Calado efectivo:": "Tirant d'eau effectif :",
  "Calado operativo incompatible con puerto": "Tirant d'eau opérationnel incompatible avec le port",
  "Calado:": "Tirant d'eau :",
  "Calculadora de fletes, TCE y bunker": "Calculateur de fret, TCE et bunker",
  "Calculadora de viajes / TCE": "Calculateur de voyages / TCE",
  "Calcular en Estimador": "Calculer dans l'estimateur",
  "Cambiar de cuenta": "Changer de compte",
  "Canal de Envío": "Canal d'expédition",
  "Cancelling Date Sugerida:": "Date d'annulation suggérée :",
  "Cantidad": "Quantité",
  "Cantidad (MT)": "Quantité (MT)",
  "Capacidad Verificada (Sin Falso Flete)": "Capacité vérifiée (pas de faux fret)",
  "Carbón / Petcoke · SF 1.25": "Charbon de bois / Coke de pétrole · SF 1,25",
  "Carga Activa:": "Charge active :",
  "Carga a transportar": "Charge à transporter",
  "Carga de Invitado mediante Magic Link (GUEST_INVITE) · Aislamiento BROKERS_ONLY": "Cargaison d'Invité via Magic Link (GUEST_INVITE) · Isolation BROKERS_ONLY",
  "Carga u orden archivada / descartada de la mesa": "Charger ou commander classé/rejeté de la table",
  "Cargador (CHR)": "Affréteur (CHR)",
  "Cargador Básico (60€)": "Affréteur de base (60 €)",
  "Cargador PRO (350€)": "Affréteur PRO (350 €)",
  "Cargador Directo con Verificación KYC Completada": "Affréteur direct avec vérification KYC terminée",
  "Cargador Solicitó Enmiendas al Fixture Recap Definitivo": "Charger a demandé des modifications au récapitulatif final du match",
  "Cargador Verificado Nivel PRO — Máxima Prioridad de Asignación": "Affréteur vérifié de niveau PRO – Priorité d’affectation la plus élevée",
  "Cargador Verificado · Doble Ciego": "Affréteur vérifié · Double aveugle",
  "Cargadores Directos": "Affréteurs directs",
  "Cargados": "Chargé",
  "Cargando cartera de contactos...": "Chargement du portefeuille de contacts...",
  "Cargando negociaciones del Pipeline...": "Chargement des négociations sur le pipeline...",
  "Cargando ofertas del embarque...": "Chargement des offres d'embarquement...",
  "Cargando...": "Chargement...",
  "Cargas": "Charges",
  "Cargas Disponibles": "CARGAISONS DISPONIBLES",
  "CARGAS DISPONIBLES": "CARGAISONS DISPONIBLES",
  "Cargas Sensibles:": "Charges sensibles :",
  "Cargas del Portal Cargador con verificación KYC": "Cargaisons du Portail Affréteur avec vérification KYC",
  "Cargas y órdenes archivadas / descartadas de mi mesa": "Chargements et commandes archivées/rejetées de ma table",
  "Cargas, Filtros y Cartera de Contactos": "Charges, filtres et portefeuille de contacts",
  "Cemento a Granel (Bulker Convencional) · SF 0.80": "Ciment en vrac (vraquier conventionnel) · SF 0,80",
  "Cemento a Granel (Cement Carrier Neumático) · SF 0.77": "Ciment en vrac (support de ciment pneumatique) · SF 0,77",
  "Cerrado": "Fermé",
  "Cerrar Expediente": "Fermer le Dossier",
  "Cerrar modal": "Fermer modale",
  "Cerrar panel de gestión": "Fermer le panneau de gestion",
  "Cerrar sesión": "Se déconnecter",
  "Cerrar ventana": "Fermer la fenêtre",
  "Certificación Técnica Estiba H18": "Certification Technique d'Arrimage H18",
  "Charterer Portal": "Portail des affréteurs",
  "Checklist & Decisión": "Liste de contrôle et décision",
  "Checklist Operativo & Comercial": "Liste de contrôle opérationnel et commercial",
  "Checklist Operativo & Toma de Decisión": "Liste de contrôle opérationnel et prise de décision",
  "Circular o abrir Pipeline con este buque precargado": "Faites circuler ou ouvrez le pipeline avec ce récipient préchargé",
  "Clase / Grúas": "Classe / Grues",
  "Cliente Aceptó (On Subs)": "Client accepté (sur les abonnements)",
  "Cliente aceptó propuesta comercial. Pendiente de desbloquear NDA.": "Proposition commerciale acceptée par le client. En attente de déverrouillage NDA.",
  "Clinker a Granel · SF 0.72": "Clinker en vrac · SF 0,72",
  "Cláusulas BIMCO Recomendadas:": "Clauses BIMCO recommandées :",
  "Cláusulas Solicitadas por Cargador:": "Clauses demandées par l'affréteur :",
  "Cobro anticipado y non-returnable; máxima protección financiera del armador.": "Paiement anticipé et non remboursable ; protection financière maximale de l'armateur.",
  "Combustible en lastre: 0.0 MT · $0 USD": "Carburant dans le lest : 0,0 MT · 0 $ USD",
  "Comentarios del Armador:": "Commentaires du propriétaire :",
  "Comisión (%)": "Commissions (%)",
  "Comisión Broker": "Commission de courtage",
  "Comisión Broker (%)": "Commission du courtier (%)",
  "Comisión Broker Estimada": "Commission de courtage estimée",
  "Comisión Bruta (": "Commission brute (",
  "Comisión Bruta Estimada:": "Commission brute estimée :",
  "Comisión Cerrada:": "Commission fermée :",
  "Comisión Comercial Protegida": "Commission Commerciale Protégée",
  "Comisión Estimada del Broker (USD)": "Commission de courtage estimée (USD)",
  "Comisión Fijada": "Commission fixe",
  "Comisión Fijada:": "Commission fixe :",
  "Comisión Pipeline": "Commission des pipelines",
  "Comisión de Bróker & Dirección": "Commission de courtage et de gestion",
  "Comisión del Bróker (%)": "Commission du courtier (%)",
  "Comisión en Pipeline:": "Commission des pipelines :",
  "Comisión:": "Commissions :",
  "Comparativa": "Comparaison",
  "Comparativa apilada de todas las ofertas y decisión manual del bróker": "Comparatif cumulé de toutes les offres et décision manuelle du courtier",
  "Comparativa de Escenarios: Situación Actual vs": "Comparaison des scénarios : situation actuelle vs.",
  "Con Indicación": "Avec indications",
  "Condiciones de Flete & Demurrage": "Conditions de fret et de surestaries",
  "Condiciones normales de navegación en ruta": "Conditions normales de navigation en route",
  "Configura cláusulas GENCON 94: define términos de laytime y demurrage.": "Configurez les clauses GENCON 94 : définissez les conditions de stationnement et de surestaries.",
  "Confirmación del Armador Pendiente": "Confirmation du propriétaire en attente",
  "Confirmado": "Confirmé",
  "Confirmar Armador": "Confirmer l'Armateur",
  "Confirmar Armador Ahora": "Confirmer le propriétaire maintenant",
  "Confirmar ETA y N.O.R.": "Confirmez l'ETA et le N.O.R.",
  "Confirmar Fixture y fijar operación": "Confirmer le Fixture et fixer l'opération",
  "Confirmar emisión definitiva bajo responsabilidad de Bróker (force_issue)": "Confirmer l'émission finale sous la responsabilité du Courtier (force_issue)",
  "Confirmar formalmente oferta con el armador": "Confirmer formellement l'offre avec l'armateur",
  "Congestionado": "Congestionné",
  "Consolidar y Enviar Fixture Recap Definitivo al Cargador": "Consolider et envoyer le récapitulatif final du montage à l'affréteur",
  "Consulta AIS de solo lectura para predicción de disponibilidad y cálculo de flete justo.": "Requête AIS en lecture seule pour la prévision de la disponibilité et le calcul du fret équitable.",
  "Consulta Enviada al Armador": "Demande envoyée à l'armateur",
  "Consultando Position Lists en Neon...": "Consultation des listes de postes dans Neon...",
  "Consultando ficha oficial DataBridge Hija 16...": "Consultation du fichier officiel DataBridge Fille 16...",
  "Consultando matching en DataBridge...": "Consultation du matching dans DataBridge...",
  "Consultar y enriquecer posición AIS en vivo o caché": "Consulter et enrichir la position AIS en direct ou en cache",
  "Consultas & Vetting": "Demandes & Vetting",
  "Consumo Lastre (MT/d)": "Consommation sur lest (MT/j)",
  "Contacto / Email": "Contact / E-mail",
  "Contraoferta del Cliente Recibida": "Contre-offre client reçue",
  "Contraparte": "Contrepartie",
  "Contraparte (Armador / Fletador) *": "Contrepartie (Affréteur/Affréteur) *",
  "Contraparte (Doble Ciego)": "Homologue (double aveugle)",
  "Controla el cierre definitivo: borrador Recap, nominación de buque, y Charter Party.": "Contrôlez la clôture finale : projet de Recap, nomination du navire et Charte-partie (C/P).",
  "Copia formal de términos acordados para tus cargas bajo intermediación de bróker verificado (On Subs & Final Recaps).": "Copie formelle des termes convenus pour vos cargaisons sous intermédiation d'un courtier vérifié (On Subs & Final Recaps).",
  "Copia oficial de términos acordados para tus buques bajo intermediación de bróker (On Subs & Final Recaps).": "Copie officielle des conditions convenues pour vos navires en courtage (sur les sous-marins et les récapitulatifs finaux).",
  "Copiar": "Copier",
  "Copiar Circular": "Copier la circulaire",
  "Copiar Resumen": "Copier le résumé",
  "Copiar Solicitud PDA": "Copier la Demande PDA",
  "Copiar WhatsApp": "Copier WhatsApp",
  "Copiar para WhatsApp": "Copier pour WhatsApp",
  "Corredor Marítimo": "Corridor maritime",
  "Coste Búnker": "Coût du bunker",
  "Coste Búnker Simulado:": "Coût du bunker simulé :",
  "Coste Búnker Total:": "Coût total du bunker :",
  "Coste aduanero soportado por el importador/cargador en la UE. No modifica el flete break-even del armador.": "Frais de douane à la charge de l'importateur/affréteur dans l'UE. Il ne modifie pas le seuil de rentabilité fret de l'armateur.",
  "Coste operativo base": "Coût d'exploitation de base",
  "Coste unitario mínimo de cobertura": "Coût unitaire minimum de la couverture",
  "Costes Portuarios (PDAs)": "Coûts portuaires (PDA)",
  "Costes Portuarios / PDAs (Origen & Destino)": "Frais Portuaires / PDAs (Origine & Destination)",
  "Costes Portuarios y Solicitud de PDA (Consignatario)": "Frais Portuaires et Demande de PDA (Consignataire)",
  "Cotización del Armador": "Devis de l'armateur",
  "Cotización formal de flete remitida al bróker": "Devis de fret formel envoyé au courtier",
  "Cotización formal emitida bajo doble ciego en SeaCharter": "Devis formel émis en double aveugle sur SeaCharter",
  "Cotizado": "Coté",
  "Cotizar con tarifa numérica indicada": "Devis avec taux numérique indiqué",
  "Criterio": "Critère",
  "Cruce técnico sobre tabla": "Cross technique à bord",
  "Cruce técnico sobre tabla vessels_master": "Croix technique sur la table vaisseaux_master",
  "Cuando el bróker formalice un Fixture Recap (On Subs) o un Final Recap (Clean) asociado a tus buques, se archivará aquí de forma automática.": "Lorsque le courtier formalisera un Fixture Recap (On Subs) ou un Final Recap (Clean) associé à vos navires, il sera archivé ici automatiquement.",
  "Cuenta de Flete:": "Compte de fret :",
  "Cuenta fuera de limites legales del puerto.": "Compte en dehors des limites légales du port.",
  "Cuenta fuera de límites legales del puerto.": "Compte en dehors des limites légales du port.",
  "Custodia Zero-Leak en SeaCharter · Acreditación documental del cargador": "Garde Zéro-Fuite chez SeaCharter Accréditation documentaire de l'affréteur",
  "Custodia cifrada en SeaCharter. El Armador verá el sello de Mandato Custodiado sin acceder al archivo ni al nombre de tu cliente.": "Garde cryptée chez SeaCharter. L'armateur verra le sceau du mandat de garde sans accéder au dossier ni au nom de votre client.",
  "Custodiado": "Gardé",
  "Cálculo Provisional Activo": "Calcul provisoire actif",
  "Cálculo físico por DWT": "Calcul physique par DWT",
  "Cálculo oficial vía Cerebro IA": "Calcul officiel via Brain AI",
  "Cálculo técnico y plano Estiba H18 validado": "Calcul technique et plan d'arrimage H18 validé",
  "Código IMSBC:": "Code IMSBC :",
  "DATABRIDGE · FICHA TÉCNICA PORTUARIA (HIJA 16 V2.0)": "DataBridge · FICHE TECHNIQUE PORT (FILLE 16 V2.0)",
  "DATOS CORPORATIVOS VERIFICADOS": "DONNÉES D'ENTREPRISE VÉRIFIÉES",
  "DENSIDAD DE AGUA": "DENSITÉ DE L'EAU",
  "DENSIDAD GRANEL": "DENSITÉ VOLUMIQUE",
  "DERROTA Y TIEMPOS": "ROUTE MARITIME ET TEMPS",
  "DETALLES BANCARIOS (BOX 14)": "RENSEIGNEMENTS BANCAIRES (ENCADRÉ 14)",
  "DIAGNÓSTICO 360°": "DIAGNOSTIC 360°",
  "DIAGNÓSTICO 360° ·": "DIAGNOSTIC 360° ·",
  "DIAGNÓSTICO 360° · OPERACIÓN CONSISTENTE · LISTA PARA OFERTAR": "DIAGNOSTIC 360° · FONCTIONNEMENT CONSTANT · PRÊT À OFFRIR",
  "DIAGNÓSTICO 360° · RIESGO DE PÉRDIDA · CORREGIR ANTES DE OFERTAR": "DIAGNOSTIC 360° · RISQUE DE PERTE · CORRIGER AVANT D'ENCHÉRIR",
  "DIAGNÓSTICO 360º": "DIAGNOSTIC 360º",
  "DIAGNÓSTICO 360º ·": "DIAGNOSTIC 360º ·",
  "DIAGNÓSTICO 360º · OPERACIÓN CONSISTENTE · LISTA PARA OFERTAR": "DIAGNOSTIC 360º · FONCTIONNEMENT CONSTANT · PRÊT À OFFRIR",
  "DIAGNÓSTICO 360º · RIESGO DE PÉRDIDA · CORREGIR ANTES DE OFERTAR": "DIAGNOSTIC 360º · RISQUE DE PERTE · CORRIGER AVANT D'ENCHÉRIR",
  "DIRECTO · KYC OK": "EN DIRECT · KYC OK",
  "DISCHARGING (Descarga)": "DISCHARGING (Déchargement)",
  "DISTANCIA ESTIMADA": "DISTANCE ESTIMÉE",
  "DOBLE CIEGO ACTIVO — Identidad del cargador confidencial hasta aceptación y confirmación mutua": "DOUBLE AVEUGLE ACTIF · Identité de l'affréteur confidentielle jusqu'à acceptation et confirmation mutuelles.",
  "DOBLE CIEGO ACTIVO · Identidad del cargador confidencial hasta aceptación y confirmación mutua": "DOUBLE AVEUGLE ACTIF · Identité de l'affréteur confidentielle jusqu'à acceptation et confirmation mutuelles.",
  "DOBLE CIEGO DESBLOQUEADO · EN SUBS": "DOUBLE AVEUGLE DÉBLOQUÉ · ON SUBS",
  "DOMICILIO FISCAL": "ADRESSE FISCALE",
  "DWT & Calado Aprobados": "DWT & Tirant d'eau approuvés",
  "DWT / Calado:": "DWT / Tirant d'eau :",
  "DWT MÁXIMO": "POIDS MAXIMUM",
  "DWT Mín / Máx": "DWT Min/Max",
  "Dashboard Ejecutivo & Laytime": "Tableau de bord exécutif et staries (laytime)",
  "DataBridge Hub y LandCharter": "DataBridge Hub et LandCharter",
  "Datos de la Proforma a Compartir": "Données pro forma à partager",
  "Demora Moderada": "Retard Modéré",
  "Demora Significativa": "Retard Significatif",
  "Demora Total Proyectada:": "Retard Total Projeté :",
  "Demoras ($/día)": "Retards ($/jour)",
  "Demoras en Puerto": "Retards au port",
  "Densidad (MT/m³)": "Densité (MT/m³)",
  "Desactivar Todas": "Désactiver tout",
  "Desbloqueado": "Débloqué",
  "Descargar Mandato": "Télécharger le mandat",
  "Desglose: Prácticos, remolques, amarre, agency fee, recargo nocturno...": "Répartition : Pilotes, remorques, amarrage, frais d'agence, supplément nuit...",
  "Despacho ($/día)": "Expédition ($/jour)",
  "Desplegar/Plegar Checklist Operativo y Resumen de Decisión": "Développer/Plier la liste de contrôle opérationnel et le résumé des décisions",
  "Desplegar/Plegar filtros avanzados": "Développer/Réduire les filtres avancés",
  "Destino n/d": "Destination n/a",
  "Detalles Transmitidos por el Armador": "Détails transmis par le propriétaire",
  "Diagnóstico 360°": "Diagnostic à 360°",
  "Diagnóstico 360º": "Diagnostic à 360º",
  "Directivas automáticas y cláusulas protectoras recalculadas según el nivel de estrés activo.": "Directives automatiques et clauses de protection recalculées en fonction du niveau de stress actif.",
  "Disponibilidad operativa:": "Disponibilité opérationnelle :",
  "Disponibilidad:": "Disponibilité :",
  "Disponibilidad: Sin confirmar por armador": "Disponibilité : Non confirmée par le propriétaire",
  "Distancia Náutica & Lastre": "Distance nautique et lest",
  "Distancia en lastre en 0 NM": "Distance de lest à 0 NM",
  "Distancia náutica no calculada (0 NM)": "Distance nautique non calculée (0 NM)",
  "Distribución de Tiempo Operativo (Puerto vs Navegación)": "Répartition du temps opérationnel (port vs navigation)",
  "Doble Ciego Activo: Identidad de armador y buque protegida ante el cargador": "Active Double Blind : Identité du propriétaire et du navire protégée du affréteur",
  "Doble Ciego Activo: Vista confidencial filtrada para el cargador": "Double Aveugle Actif : Vue confidentielle filtrée pour l'affréteur",
  "Domingos y festivos excluidos del cómputo del tiempo (no restan días permitidos al fletador).": "Dimanches et jours fériés exclus du calcul du temps (les jours accordés à l'affréteur ne sont pas soustraits).",
  "DraftVoyage activo": "DraftVoyage actif",
  "DraftVoyage cargado. Introduce el IMO para auditar el lastre real.": "DraftVoyage chargé, saisissez l'IMO pour auditer le lest réel.",
  "DraftVoyage sin referencia": "DraftVoyage sans référence",
  "Días Mar / Pto:": "Jours Mer / Port :",
  "Días Navegando:": "Jours de navigation :",
  "Días Restantes Laycan:": "Jours restants Laycan :",
  "Días Totales del Viaje": "Nombre total de jours de voyage",
  "Días en Puerto (Port Days)": "Jours au port (jours au port)",
  "Días en Puerto:": "Jours au port :",
  "Días en muelle:": "Jours à quai :",
  "EMAIL COPIA:": "COPIE PAR E-MAIL :",
  "EMAIL CORPORATIVO": "COURRIEL D'ENTREPRISE",
  "EMAIL DEL CLIENTE *": "E-MAIL DU CLIENT *",
  "EMAIL DESTINATARIO": "E-MAIL DU DESTINATAIRE",
  "EMPRESA": "ENTREPRISE",
  "EN CURSO": "EN COURS",
  "EN LAYCAN": "À LAÏCAN",
  "EN VALIDACIÓN": "EN VALIDATION",
  "ENVIAR OFERTA CIEGA AL CLIENTE (EMAIL AUTOMÁTICO)": "ENVOYER UNE OFFRE À L'AVEUGLE AU CLIENT (E-MAIL AUTOMATIQUE)",
  "ESCENARIO ALERTA": "SCÉNARIO D'ALERTE",
  "ESCENARIO BASE · BASE CASE": "SCÉNARIO DE BASE · CAS DE BASE",
  "ESCENARIO ESTRÉS · WORST CASE": "SCÉNARIO DE STRESS · PIRE CAS",
  "ESCENARIO RIESGO": "SCÉNARIO DE RISQUE",
  "ESCENARIO ÓPTIMO": "SCÉNARIO OPTIMAL",
  "ESCENARIO ÓPTIMO · BEST CASE": "SCÉNARIO OPTIMAL · MEILLEUR CAS",
  "ESLORA MÁXIMA (LOA)": "LONGUEUR MAXIMALE (LOA)",
  "ESLORA X MANGA / AÑO": "LONGUEUR X POUTRE / ANNÉE",
  "ESPERANDO CONTRAPARTE": "EN ATTENTE DE L'HOMOLOGUE",
  "ESTADO COMERCIAL": "STATUT COMMERCIAL",
  "ESTADO OFICIAL DE CUMPLIMIENTO": "DÉCLARATION OFFICIELLE DE CONFORMITÉ",
  "ESTIBA MÁXIMA GRANEL": "RANGEMENT MAXIMUM EN VRAC",
  "ESTRÉS MODERADO": "STRESS MODÉRÉ",
  "ESTRÉS SEVERO": "STRESS GRAVE",
  "EXPIRADA": "EXPIRÉ",
  "Edición Rápida": "Édition Rapide",
  "Edición en tiempo real": "Édition en temps réel",
  "Editar": "Modifier",
  "Editar Contacto Privado": "Modifier un contact privé",
  "Editar Fixture #": "Modifier le Fixture #",
  "Editar contacto": "Modifier le contact",
  "Editar detalles de la orden": "Modifier les détails de la commande",
  "Editar orden privada": "Modifier la commande privée",
  "Ej: 16.5": "Ex : 16,5",
  "Ej: 9453812": "Ex : 9453812",
  "El Armador recibe puerto, importe, partidas y días de escala para recalcular su viaje, sin nombre de agencia ni PDF.": "L'Armateur reçoit le port, le montant, les départs et les jours d'escale pour recalculer son voyage, sans nom d'agence ni PDF.",
  "El armador aún no ha confirmado formalmente esta oferta/nominación. Para emitir el": "L'armateur n'a pas encore formellement confirmé cette offre/nomination. Pour délivrer le",
  "El armador ha recibido esta solicitud bajo doble ciego. Puedes esperar su respuesta o disparar la oferta ciega hacia el cargador.": "L'armateur a reçu cette demande en double aveugle. Vous pouvez attendre leur réponse ou lancer l'offre aveugle vers le affréteur.",
  "El armador ha recibido los términos del bróker. Está nominando buque formal y condiciones para el recap final.": "L'armateur a reçu les conditions du courtier. Il nomme officiellement le navire et les conditions pour le récapitulatif final.",
  "El cargador está revisando el Fixture Recap Definitivo con el buque": "L'affréteur examine le récapitulatif final du montage avec le navire.",
  "El cargador ha aceptado la oferta ciega. Debes confirmar el NDA e identificarte para desbloquear los datos de contacto mutuos.": "L'affréteur a accepté l'offre aveugle. Vous devez confirmer la NDA et vous identifier pour déverrouiller les coordonnées mutuelles.",
  "El cargador no ha adjuntado prueba documental o mandato de carga a esta solicitud comercial.": "L'affréteur n'a joint à cette demande commerciale aucun justificatif ni mandat de chargement.",
  "El cargador no ha subido fotografías de acopio en muelle ni cálculos de estiba certificados para este requerimiento.": "L'affréteur n'a pas téléchargé de photographies de stockage au quai ni de calculs d'arrimage certifiés pour cette exigence.",
  "El cliente ha declinado esta propuesta comercial.": "Le client a décliné cette proposition commerciale.",
  "El cliente solicita una tarifa objetivo de": "Le client demande un taux cible de",
  "El contacto directo se desbloqueará una vez que ambas partes acepten la cotización.": "Le contact direct sera débloqué une fois que les deux parties auront accepté le devis.",
  "El escenario de estrés entra en pérdida. Revise flete, bunker, días de puerto u OPEX antes de guardar la cotización.": "Le scénario de stress se solde par une perte. Vérifiez le fret, le ravitaillement, les jours de port ou les OPEX avant d'enregistrer le devis.",
  "El riesgo principal son los retrasos en puerto. Recomendación: Aumentar el ritmo mínimo de carga/descarga o incluir cláusulas WIBON/WIPON y SHINC para proteger el Demurrage.": "Le risque principal réside dans les retards au port. Recommandation : Augmenter la cadence minimale de chargement/déchargement ou inclure des clauses WIBON/WIPON et SHINC pour protéger les surestaries.",
  "El viaje asume entrega directa en puerto de carga (0 NM de lastre). Confirmar la posición real del buque para no infravalorar el coste de reposicionamiento.": "Le voyage suppose une livraison directe au port de chargement (lest 0 NM). Confirmer la position réelle du navire afin de ne pas sous-estimer le coût du repositionnement.",
  "Eliminar": "Supprimer",
  "Eliminar contacto": "Supprimer le contact",
  "Eliminar cotización": "Supprimer le devis",
  "Eliminar fixture": "Supprimer un appareil",
  "Eliminar orden privada": "Supprimer la commande privée",
  "Eliminar posición open": "Supprimer le poste ouvert",
  "Email Armador": "Envoyer un e-mail à l'armateur",
  "Email Armador / Broker *": "Envoyer un e-mail au propriétaire/courtier *",
  "Email Consignatario *": "E-mail Consignataire *",
  "Email de Contacto": "E-mail de contact",
  "Email de fletamento verificado": "E-mail de charte vérifié",
  "Email del Agente": "Courriel de l'agent",
  "Email del Armador / Operador *": "E-mail de l'Armateur / Opérateur *",
  "Email del Cargador / Fletador *": "E-mail de l'Affréteur *",
  "Emisión de Charter Party definitiva y cierre de expediente": "Émission de la Charte-partie définitive et clôture du dossier",
  "Emisión de propuesta comercial ciega al cargador": "Emission d'une proposition commerciale à l'aveugle de l'affréteur",
  "Empresa / Mesa Bróker *": "Bureau de l'entreprise / du courtier *",
  "En Favoritos": "Dans les favoris",
  "En Puerto / Fondeado": "Au Port / En rade",
  "En Subs": "Dans les abonnements",
  "En curso": "En cours",
  "En espera": "en attente",
  "En espera de Nominación": "En attente de nomination",
  "En lastre": "En lest",
  "Entrepuente (Tweendeck)": "Pont intermédiaire",
  "Enviada": "Envoyé",
  "Enviar / Reenviar Borrador de Recap al Armador (Email Automático)": "Envoyer / Renvoyer le Projet de Recap à l'Armateur (E-mail Automatique)",
  "Enviar Borrador de Recap": "Envoyer un tirant d'eau de récapitulation",
  "Enviar Borrador de Recap al Armador (Sistema)": "Envoyer un tirant d'eau récapitulatif à l'armateur (système)",
  "Enviar Circular por Email (Resend)": "Envoyer la circulaire par e-mail (Renvoyer)",
  "Enviar Invitación Portal PDA (Resend)": "Envoyer l'Invitation Portail PDA (Resend)",
  "Enviar Oferta Ciega al Cargador": "Envoyer une offre aveugle à l'affréteur",
  "Enviar Oferta Ciega al Cliente (Email Automático)": "Envoyer l'Offre à l'Aveugle au Client (E-mail Automatique)",
  "Enviar Proforma de PDA al Armador": "Envoyer un PDA pro forma à l'armateur",
  "Enviar Recap Definitivo al Cargador": "Envoyer le Recap Définitif à l'Affréteur",
  "Enviar Recap por Email (": "Envoyer le récapitulatif par e-mail (",
  "Enviar al Armador": "Envoyer à l'armateur",
  "Enviar copia formal de la C/P al Armador": "Envoyer une copie officielle du C/P à l'armateur",
  "Enviar copia formal de la C/P al Cargador": "Envoyer une copie officielle du C/P à l'Affréteur",
  "Enviar copia por Email": "Envoyer une copie par email",
  "Enviar esta PDA al Armador con control manual de visibilidad": "Envoyez ce PDA au propriétaire avec contrôle de visibilité manuel",
  "Enviar por WhatsApp": "Envoyer par WhatsApp",
  "Enviarme copia de confirmación (BCC)": "M'envoyer une copie de confirmation (BCC)",
  "Enviarme copia oculta de confirmación (BCC)": "Envoyez-moi une confirmation en copie invisible (Cci)",
  "Envía el borrador al Armador con la tarifa neta del buque para su validación.": "Envoyer le projet à l'Armateur avec le tarif net du navire pour validation.",
  "Envíe una Circular Marítima para emitir Magic Links únicos o registre una oferta manual.": "Envoyez une Circulaire Maritime pour émettre des Magic Links uniques ou enregistrez une offre manuelle.",
  "Escenario Alerta": "Scénario d'alerte",
  "Escenario Riesgo": "Scénario de risque",
  "Escribe notas de negociación privadas, acuerdos telefónicos, subjects...": "Rédiger des notes de négociations privées, des accords téléphoniques, des sujets...",
  "Escribe o retoca aquí el texto de la circular...": "Écrivez ou modifiez le texte de la circulaire ici...",
  "Español": "Espagnol",
  "Espera estimada:": "Attente estimée :",
  "Esperando aceptación del cargador y desbloqueo NDA": "En attente d'acceptation de l'affréteur et déverrouillage NDA",
  "Esperando cotización de armadores verificados": "En attente de devis d'armateurs vérifiés",
  "Esperando propuesta de flete del armador": "En attente d'une proposition de fret de l'armateur",
  "Esperando respuesta o aceptación del cargador": "En attente de réponse ou d'acceptation du transporteur",
  "Estado actual:": "Statut actuel :",
  "Estado de Estiba:": "Statut d'arrimage :",
  "Estado de Verificación C/P": "Statut de vérification C/P",
  "Estado operativo:": "Statut opérationnel :",
  "Estancia Est. (días)": "Est. Séjour (jours)",
  "Estiba": "Arrimage",
  "Estiba (H18)": "Arrimage (H18)",
  "Estiba 2D/3D": "Arrimage 2D/3D",
  "Estiba Máxima buque:": "Arrimage maximal du navire :",
  "Estiba:": "Arrimage :",
  "Estimación algorítmica activa": "Estimation algorithmique active",
  "Estimado IA": "Estimé IA",
  "Estimador & Viajes": "Estimateur & Voyages",
  "Estrategia justa: Usar FIOS con reglas de laytime coherentes por puerto y proteger expresamente congestion o berth availability.": "Stratégie équitable : utilisez FIOS avec des règles de temps d'attente cohérentes par port et protégez expressément la congestion ou la disponibilité des postes d'amarrage.",
  "Estrés:": "Stress :",
  "Esté o no en el puerto. El tiempo cuenta aunque fondee fuera de los límites legales del puerto.": "Que ce soit ou non dans le port. Le temps compte même si vous jetez l'ancre en dehors des limites légales du port.",
  "Etiquetas (separadas por coma)": "Balises (séparées par une virgule)",
  "Excluidos tajantemente: Pesqueros, Remolcadores (Tugs), Recreo": "Absolument exclus : Bateaux de pêche, Remorqueurs, Bateaux de plaisance",
  "Exclusivo sobre datos calculados por el motor": "Exclusif sur les données calculées par le moteur",
  "Excluye festivos. Reloj congelado.": "Hors jours fériés. Horloge gelée.",
  "Expediente / Mandato": "Dossier / Mandat",
  "Expediente Técnico de Carga": "Dossier technique de fret",
  "Expediente confidencial auditado en SeaCharter Core PRO": "Dossier confidentiel audité dans SeaCharter Core PRO",
  "Expiración de Oferta": "Expiration de l'offre",
  "Exportar Ficha 360°": "Exporter le fichier à 360°",
  "Exposición portuaria (Port Days) frente a días efectivos de navegación (Sea Days).": "Exposition au port (jours de port) par rapport aux jours effectifs de navigation (jours de mer).",
  "FACTOR DE ESTIBA": "FACTEUR DE RANGEMENT",
  "FACTORES DE ESTIBA & MASTER APPROVAL": "FACTEURS DE RANGEMENT ET APPROBATION MAÎTRE",
  "FECHA EMISIÓN:": "DATE D'ÉMISSION :",
  "FECHA OPEN": "DATE D'OUVERTURE",
  "FECHA OPEN (DESDE / HASTA)": "DATE D'OUVERTURE (DE / JUSQU'À)",
  "FICHA OFICIAL WPI · H16": "FICHE OFFICIELLE WPI · H16",
  "FIXED · CHARTER PARTY DEFINITIVA": "FIXED · CHARTE-PARTIE DÉFINITIVE",
  "FLEET / PERFIL": "FLOTTE / PROFIL",
  "FLETE ACORDADO": "FRET CONVENU",
  "FLETE DE SEGURIDAD": "FRET DE SÉCURITÉ",
  "FLETES, BREAK-EVEN Y RENTABILIDAD": "FRET, SORTIE DE RENTABILITÉ ET RENTABILITÉ",
  "FLOTA SUGERIDA:": "FLOTTE SUGGÉRÉE :",
  "FRENTE A FRENTE": "FACE À FACE",
  "FUNCIÓN NO INCLUIDA": "FONCTION NON INCLUSE",
  "Factor Clima": "Facteur climatique",
  "Factor Estiba (SF):": "Facteur de rangement (SF) :",
  "Factor Estiba (m³/MT)": "Facteur de rangement (m³/MT)",
  "Factor Estiba / Densidad:": "Facteur de rangement/densité :",
  "Factor de Estiba & Ritmo": "Facteur de rangement et rythme",
  "Falta el email registrado de": "L'e-mail enregistré est manquant",
  "Fase": "Phase",
  "Fase & Circuito": "Phases et circuits",
  "Fase / Estado": "Phase/État",
  "Fase:": "Phase :",
  "Favorable": "Favorable",
  "Fecha de Carga:": "Date de chargement :",
  "Fertilizante NPK / DAP / MAP · SF 1.02": "Engrais NPK/DAP/MAP SF 1.02",
  "Fertilizante Potasa / MOP / SOP · SF 0.90": "Engrais potassique / MOP / SOP · SF 0,90",
  "Fertilizante Urea a Granel · SF 1.32": "Engrais d'urée en vrac · SF 1,32",
  "Fertilizantes (Urea / NPK / DAP / Potasa) · SF 1.10": "Engrais (Urée / NPK / DAP / Potasse) SF 1,10",
  "Fijar Condiciones Definitivas": "Définir des conditions définitives",
  "Filtrar Mercado": "Filtrer le marché",
  "Filtros": "Filtres",
  "Filtros de Mercado": "Filtres de marché",
  "Firmar C/P (Charter Party)": "Signer C/P (Charte-partie)",
  "Firmar CP (Charter Party)": "Signer C/P (Charte-partie)",
  "Fixed": "Fermée",
  "1 Fixed": "1 Fermée",
  "Fixture Recap Definitivo Confirmado por el Cargador (Clean Fixture)": "Fixture Recap Définitif Confirmé par l'Affréteur (Clean Fixture)",
  "Fleet real vinculada automáticamente desde SeaCharter DataBridge": "Flotte réelle automatiquement liée depuis SeaCharter DataBridge",
  "Fletador Básico / PRO": "Affréteur Basic / PRO",
  "Fletador aceptó propuesta comercial · Sujeto a recap": "Proposition commerciale acceptée par l'affréteur · Sous réserve de récapitulation",
  "Flete / Tarifa (USD)": "Fret / Tarif (USD)",
  "Flete Compra vs. Venta": "Achat ou vente de fret",
  "Flete Definitivo ($/MT) *": "Fret définitif ($/MT) *",
  "Flete Mínimo:": "Fret minimum :",
  "Flete Ofertado ($/MT)": "Fret offert ($/MT)",
  "Flete Ofertado ($/MT) *": "Transport offert ($/MT) *",
  "Flete Ofertado *": "Fret offert *",
  "Flete Propuesto / Compra": "Transport/achat proposé",
  "Flete Total & Comisión": "Frais de transport et commissions totaux",
  "Flete comercial o demurrage no informados": "Fret commercial ou surestaries non déclarés",
  "Flete de Seguridad Requerido": "Fret de sécurité requis",
  "Flete de Seguridad Sugerido": "Fret de sécurité suggéré",
  "Flete de Venta": "Fret de vente",
  "Flete de Venta ($/MT)": "Fret de vente ($/MT)",
  "Flete: $": "Fret : $",
  "Flota real vinculada automáticamente desde SeaCharter DataBridge": "Flotte réelle automatiquement liée depuis SeaCharter DataBridge",
  "Flujo formal y seguro entre Bróker, Armador y Cargador": "Flux formel et sécurisé entre Courtier, Affréteur et Affréteur",
  "Fondeados / Atracados": "Ancré / Amarré",
  "Formalización legal y nominación de flota en SeaCharter": "Formalisation juridique et nomination de la flotte dans SeaCharter",
  "Formato: Nombre Buque · DWT · Puerto Open · Fechas": "Format : Nom du navire · DWT · Port ouvert · Dates",
  "Fotos / Estiba H18": "Photos / Arrimage H18",
  "GENERADOR DE CLÁUSULAS · FIXTURE RECAP": "GÉNÉRATEUR DE CLAUSES · FIXTURE RECAP",
  "GIS disponible": "SIG disponible",
  "GT pendiente de auditoría": "GT en attente d'audit",
  "Gatillos": "Déclencheurs",
  "Gatillos / Seguros": "Déclencheurs/sécurités",
  "Gatillos:": "Déclencheurs :",
  "Generación de borrador contractual y nominación de flota": "Génération du projet contractuel et nomination de flotte",
  "Generador de Circular Marítima": "Générateur Circulaire Maritime",
  "Generar Auditoría (PDF)": "Générer un audit (PDF)",
  "Generar Circular": "Générer une circulaire",
  "Generar Contraoferta (EN/ES)": "Générer une contre-offre (EN/ES)",
  "Generar LOI (Word)": "Générer une lettre d'intention (Word)",
  "Generar circular marítima desde este fixture": "Générer une circulaire maritime depuis ce fixture",
  "Generar circular marítima para copiar o enviar": "Générer une circulaire maritime à copier ou à envoyer",
  "Generar circular para este contacto": "Générer une circulaire pour ce contact",
  "Gestionar Fixture": "Gérer le Fixture",
  "Gestionar →": "Gérer →",
  "Granel / Cement": "Vrac / Ciment",
  "Granel Personalizado": "En vrac personnalisé",
  "Granel Suelto · Shovel/Spout Trimmed": "Pelle/bec verseur en vrac coupé",
  "Grano / Trigo / Maíz / Cebada · SF 1.35": "Céréales / Blé / Maïs / Orge SF 1,35",
  "Guardar Barco Open": "Enregistrer le bateau ouvert",
  "Guardar Cambios": "Enregistrer les modifications",
  "Guardar Contacto": "Enregistrer le contact",
  "Guardar Fixture en Neon": "Enregistrer le Fixture dans Neon",
  "Guardar Notas": "Enregistrer les Notes",
  "Guardar PDA": "Enregistrer le PDA",
  "HORA CANCELACIÓN": "DÉLAI D'ANNULATION",
  "HORA LAYCAN": "TEMPS DE Laycan",
  "HOY": "AUJOURD'HUI",
  "HUD TÉCNICO · ESTIBA 3D": "HUD TECHNIQUE · ARRIMAGE 3D",
  "Haga clic en Mostrar Vista Previa para cargar el correo HTML.": "Cliquez sur Afficher l'aperçu pour charger l'e-mail HTML.",
  "Haz clic en “+ A Pipeline” desde una contraparte o pulsa “Nuevo Fixture” arriba.": "Cliquez sur « + Au Pipeline » depuis une contrepartie ou cliquez sur « Nouveau Fixture » ci-dessus.",
  "Hidrógeno": "Hydrogène",
  "Historial de Recaps": "Historique des Recaps",
  "Histórico Recaps": "Historique des Recaps",
  "Historial de Recaps Oficiales": "Historique des Recaps Officiels",
  "Historial de Recaps de Fletamento": "Historique de la Charte",
  "INVITADO · MAGIC LINK": "INVITÉ · LIEN MAGIQUE",
  "Identificación y Acuerdo NDA": "Identification et accord NDA",
  "Identificarme y Desbloquear": "Identifier et débloquer",
  "Idioma Email:": "Langue du courrier électronique :",
  "Idioma Plantilla:": "Langue du Modèle :",
  "Impacto Bancario (USD) / P&I:": "Impact bancaire (USD) / P&I :",
  "Impacto Meteoceánico": "Impact météoocéanique",
  "Impacto en break-even por recorte": "Impact sur le seuil de rentabilité dû à la réduction",
  "Impacto financiero": "Impact financier",
  "Imprimir Oferta (Fixture Recap)": "Imprimer l'Offre (Fixture Recap)",
  "Incluir Ficha País (Sanciones, JWC y Riesgo de Pago POL/POD)": "Inclure la Fiche Pays (Sanctions, JWC et Risque de Paiement POL/POD)",
  "Incluye nombre/contacto del consignatario y el PDF oficial de proforma (recomendado con nominación protegida en CP).": "Comprend le nom/le contact du destinataire et le PDF proforma officiel (recommandé avec une nomination protégée dans le CP).",
  "Indica condiciones particulares, sujetos de stem o requerimientos del buque...": "Indique des conditions particulières, des sujets de tige ou des exigences relatives aux navires...",
  "Indicación": "Indications",
  "Indicación Flete": "Indication du fret",
  "Información interna confidencial (flota, solvencia, preferencias de pago...)": "Informations internes confidentielles (flotte, solvabilité, préférences de paiement...)",
  "Iniciar Borrador de Recap para Armador": "+ Initier le Projet de Recap pour l'Armateur",
  "Inputs & Ruta": "Données & Route",
  "Inspección Visual de la Carga (": "Inspection visuelle du fret (",
  "Inspección visual / Fotos adjuntas en expediente": "Inspection visuelle / Photos jointes au dossier",
  "Introduce costes, consumo (VLSFO/HFO) y tiempos de puerto.": "Saisissez les coûts, les consommations (VLSFO/HFO) et les horaires de port.",
  "Invitar Consignatario (Enlace PDA)": "Inviter le Consignataire (Lien PDA)",
  "Invitar consignatario a cotizar PDA mediante enlace mágico Zero-Leak": "Inviter le destinataire à proposer un PDA via le lien magique Zero-Leak",
  "Inyectar este importe en la Calculadora de viaje": "Injectez ce montant dans le Calculateur de Voyage",
  "Izada en Tándem Requerida": "Ascenseur tandem requis",
  "JWC War Risk: Fuera de zonas listadas JWLA (Riesgo bélico estándar)": "Risque de guerre JWC : en dehors des zones répertoriées par JWLA (risque de guerre standard)",
  "Justificación Técnica:": "Justification technique :",
  "KYC L2 (Auditado)": "KYC L2 (audité)",
  "KYC Pendiente": "KYC en attente",
  "LASHING & TRINCA": "ARRIMAGE ET LANING",
  "LAYCAN & CONDICIONES": "LAÏCAN ET CONDITIONS",
  "LISTA BLANCA:": "LISTE BLANCHE :",
  "LISTA PARA OFERTAR": "PRÊT À OFFRIR",
  "LOADING (Carga)": "CHARGEMENT",
  "Lastre real: posición viva → POL del DraftVoyage": "Royal Lest : position en direct → DraftVoyage POL",
  "Laycan & Ritmos de Estiba": "Rythmes de rangement et de rangement",
  "Laycan / ETA Estimada": "Laycan / ETA estimée",
  "Laycan / Ventana": "Laycan / Fenêtre",
  "Laytime Carga:": "Temps de chargement :",
  "Laytime Descarga:": "Staries Déchargement :",
  "Ley y Arbitraje": "Droit et arbitrage",
  "Libre de carga/descarga. Riesgo de demoras por terceros.": "Libre de chargement/déchargement. Risque de retards de la part de tiers.",
  "Limpiar Búsqueda": "Effacer la recherche",
  "Limpiar Filtros": "Nettoyer les filtres",
  "Limpiar caducadas": "Effacer les expirées",
  "Limpiar expiradas": "Effacer les expirées",
  "Llenado Bodegas:": "Remplissage des Cales :",
  "Llenado:": "Remplissage :",
  "Localizar": "Localiser",
  "Localizar buque en el Mapa y trazar derrota hasta POL": "Localisez le navire sur la carte et tracez un itinéraire vers POL",
  "Los expedientes cerrados o expirados que archives aparecerán aquí para consulta o restauración.": "Les dossiers fermés ou expirés que vous archivez apparaîtront ici pour consultation ou restauration.",
  "Los parámetros técnicos, náuticos y financieros son equilibrados. No se detectan déficits de flete, restricciones críticas de calado ni alertas operativas.": "Les paramètres techniques, nautiques et financiers sont équilibrés. Aucun déficit de fret, aucune restriction de tirant d'eau critique ou alerte opérationnelle n'est détecté.",
  "LÍNEA BASE": "LIGNE DE BASE",
  "LÍNEA BASE CONTRACTUAL": "RÉFÉRENCE CONTRACTUELLE",
  "Líneas de Position List": "Lignes de liste de positions",
  "MANDATO ADJUNTO": "MANDAT JOINT",
  "Mandato Adjunto": "MANDAT JOINT",
  "MANDATO DE CARGA VERIFICADO · CARGA REAL (ZERO-LEAK)": "MANDAT DE CARGAISON VÉRIFIÉ · CARGAISON RÉELLE (ZERO-LEAK)",
  "MANGA MÁXIMA (BEAM)": "LARGEUR MAXIMALE (BEAM)",
  "MARGEN INSUFICIENTE": "MARGE INSUFFISANTE",
  "MARGEN VS OBJETIVO": "MARGE VS CIBLE",
  "MATRIZ COMPLETA": "MATRICE COMPLÈTE",
  "MERCANCÍA (MT)": "MARCHANDISE (MT)",
  "MERCANCÍA / CANTIDAD": "MARCHANDISE / QUANTITÉ",
  "MILLAS": "MILLES",
  "MODELO DE INGENIERÍA NAVAL · PACKING LIST, TRINCAJE Y CENTRO DE GRAVEDAD": "MODÈLE D'INGÉNIERIE NAVAL · LISTE DE COLISAGE, VERROUILLAGE ET CENTRE DE GRAVITÉ",
  "MODO OPERATIVO": "MODE OPÉRATIONNEL",
  "MOTOR CONTRACTUAL": "MOTEUR DE CONTRAT",
  "Madera en Troncos / Aserrada (Forestal) · SF 1.75": "Bois en rondins / sciés (forêt) · FS 1,75",
  "Mandato Exclusivo / Directo del Fletador": "Mandat exclusif / direct de l'affréteur",
  "Mandato de Carga": "Mandat de Cargaison",
  "Mandato de Carga Adjunto · Pendiente de validación": "Mandat de cargaison joint · En attente de validation",
  "Mandato de carga adjunto · Pendiente de validación": "Mandat de cargaison joint · En attente de validation",
  "Mandato de carga verificado en custodia Zero-Leak": "Mandat de chargement vérifié par engagement sans fuite",
  "Manga Máx (m)": "Manches maximales (m)",
  "Marcar Pendiente": "Marquer en attente",
  "Marcar Solicitada": "Marquer Demandée",
  "Marcar como Contacto Favorito ★": "Marquer comme contact favori ★",
  "Marcar como Fixed (Operación cerrada)": "Marquer comme fixe (opération fermée)",
  "Marcar manualmente como Solicitada a agentes": "Marquer manuellement comme demandé aux agents",
  "Margen Ajustado / Presión Operativa": "Marge ajustée / Pression de fonctionnement",
  "Margen Ajustado / Tensión Operativa": "Marge ajustée/tension de fonctionnement",
  "Margen Bruto (%):": "Marge brute (%) :",
  "Margen Neto": "Marge nette",
  "Margen Neto Comercial (%)": "Marge commerciale nette (%)",
  "Margen de Laycan (días)": "Marge Laycan (jours)",
  "Margen estimado Armador": "Marge estimée de l'armateur",
  "Margen insuficiente": "Marge insuffisante",
  "Margen insuficiente: el beneficio bajo estrés queda por debajo del 5% del flete bruto.": "Marge insuffisante : le bénéfice sous tension reste inférieur à 5% du fret brut.",
  "Margen porcentual sobre flete cotizado, reducción de costes Break-Even y beneficio neto global.": "Marge en pourcentage sur le fret proposé, réduction des coûts au seuil de rentabilité et bénéfice net global.",
  "Margen seguro. Festivos no restan días.": "Marge sûre. Les jours fériés ne restent pas des jours.",
  "Margen:": "Marge :",
  "Matriz de Escenarios 4x4": "Matrice de scénario 4x4",
  "Matriz de Escenarios 4×4": "Matrice de scénario 4×4",
  "Mayor tensión de caja y exposición previa a la entrega física de la carga.": "Tension et exposition accrues de la boîte avant la livraison physique de la cargaison.",
  "Mediterráneo (MED)": "Méditerranée (MED)",
  "Mejora tu suscripción a SeaCharter": "Mettez à niveau votre abonnement SeaCharter",
  "Mejorar mi plan": "Mettre à niveau mon forfait",
  "Mercado & Cargas": "Marché et charges",
  "Mercado & Matching": "Marché et correspondance",
  "Mercado Tenso (Poca Oferta)": "Marché Tendu (Offre Limitée)",
  "Mercancía": "Marchandise",
  "Mercancía y Perfil:": "Marchandise et profil :",
  "Mercancía:": "Marchandise :",
  "Mi Cartera": "Mon portefeuille",
  "Millas Carga:": "Miles de fret :",
  "Millas Lastre:": "Miles de lest :",
  "Mis Órdenes": "Mes commandes",
  "Moderado": "Modéré",
  "Modo Completo · Oficial (Con Agencia y PDF)": "Mode complet · Officiel (avec agence et PDF)",
  "Modo Cost-Plus Coaster / Mini-Bulker activo: El índice Baltic TCE se muestra exclusivamente como referencia informativa de mercado y no interviene en el cálculo del flete.": "Mode Cost-Plus Coaster / Mini-Bulker actif : L'indice Baltic TCE est affiché exclusivement à titre de référence d'information de marché et n'intervient pas dans le calcul du fret.",
  "Modo abierto": "mode ouvert",
  "Modo vista previa sin efectos secundarios": "Mode aperçu sans effets secondaires",
  "Moneda Solicitada:": "Devise Demandée :",
  "Mostrar Vista Previa HTML": "Afficher l'Aperçu HTML",
  "Mostrar nombre del Fletador en la circular (desactivar blindaje Zero-Leak)": "Afficher le nom de l'affréteur sur la circulaire (désactiver le blindage zéro fuite)",
  "Motor de Matching": "Moteur correspondant",
  "Motor de Matching y Acciones Rápidas": "Moteur de correspondance et actions rapides",
  "Motor de Recomendaciones Comerciales (Algoritmo DSS)": "Moteur de recommandations commerciales (algorithme DSS)",
  "MÉTRICA": "MÉTRIQUE",
  "MÉTRICA OPERATIVA / FINANCIERA": "MESURES OPÉRATIONNELLES/FINANCIÈRES",
  "MÓDULOS CORE": "MODULES DE BASE",
  "MÓDULOS CORE & MERCADO": "MODULES DE BASE ET DE MARCHÉ",
  "MÓDULOS TÉCNICOS": "MODULES TECHNIQUES",
  "Máx": "Max.",
  "Mín": "Min.",
  "NACIONES UNIDAS (ONU)": "NATIONS UNIES (ONU)",
  "NAVEGACIÓN NOCTURNA": "NAVIGATION DE NUIT",
  "NAVEGANDO": "EN ROUTE",
  "NO VIABLE": "NON VIABLE",
  "NO VIABLE A PLENA CARGA": "NON VIABLE À PLEINE CHARGE",
  "NOMBRE DEL CLIENTE / FLETADOR": "NOM DU CLIENT/AFFRÉTEUR",
  "NOTAS OPERATIVAS": "REMARQUES OPÉRATIONNELLES",
  "NOTAS PRIVADAS (GUARDADAS EN BD)": "NOTES PRIVÉES (ENREGISTRÉES DANS BD)",
  "NOTAS PRIVADAS (SEGUIMIENTO)": "NOTES PRIVÉES (SUIVI)",
  "Nivel de Visibilidad y Confidencialidad *": "Niveau de visibilité et de confidentialité *",
  "No Revisado": "Non révisé",
  "No especificado": "Non précisé",
  "No hay barcos open que coincidan": "Aucun navire open correspondant",
  "No hay contactos registrados con este filtro. Pulsa \"+ Nuevo Contacto\" para registrar armadores, cargadores o agentes.": "Aucun contact n'est enregistré avec ce filtre. Appuyez sur « + Nouveau contact » pour enregistrer les armateurs, les affréteurs ou les agents.",
  "No hay contratos registrados para esta organización.": "Il n'y a aucun contrat enregistré pour cette organisation.",
  "No hay cotizaciones de PDA archivadas para este tramo.": "Aucune cotation PDA archivée pour cette escale.",
  "No hay expediente formal de Recap/CP activo aún para este fixture.": "Aucun dossier formel de Recap/C/P actif pour ce fixture.",
  "No hay fixtures en esta fase": "Il n'y a pas de calendrier dans cette phase",
  "No hay ofertas registradas para esta carga.": "Il n'y a aucune offre enregistrée pour ce chargement.",
  "No hay proformas de PDA compartidas por el Bróker para este expediente todavía.": "Il n'y a pas encore de proformas de PDA partagées par le Courtier pour ce dossier.",
  "No hay recapitulativos registrados todavía": "Il n'y a pas encore de récapitulatifs enregistrés",
  "No informado": "Pas informé",
  "No permitida": "Non autorisé",
  "No requiere grúas propias (Gearless admitido)": "Ne nécessite pas de propres grues (supporté par Gearless)",
  "No se encontraron contactos que coincidan con la búsqueda.": "Aucun contact correspondant à votre recherche n'a été trouvé.",
  "No se encontraron contrapartes con los filtros actuales": "Aucune contrepartie trouvée avec les filtres actuels",
  "Nombre / TBN": "Nom/TBN",
  "Nombre Agencia": "Nom de l'Agence",
  "Nombre Agente": "Nom de l'agent",
  "Nombre Buque *": "Nom du navire *",
  "Nombre Empresa / Contacto *": "Nom de l'entreprise / Contact *",
  "Nombre de la mercancía": "Nom de la marchandise",
  "Nombre del Buque *": "Nom du navire *",
  "Nombre, IMO o MMSI": "Nom, OMI ou MMSI",
  "Nominación Buque": "Nomination de navire",
  "Nominación Confirmada": "Nomination confirmée",
  "Nominación Recibida": "Nomination reçue",
  "Nominación de Agencia Marítima Protegida": "Nomination d'une agence maritime protégée",
  "Nota Comercial Ciega (sin datos del armador)": "Note commerciale à l'aveugle (sans données armateur)",
  "Nota Opcional para el Correo": "Note Optionnelle pour l'E-mail",
  "Notas de Negociación": "Notes de négociation",
  "Notas del Armador:": "Notes du propriétaire :",
  "Notas y Observaciones para el Armador": "Notes et observations pour le propriétaire",
  "Nueva Estim.": "Nouvelle estimation",
  "Nueva Orden": "Nouvelle commande",
  "Nuevo Contacto en Mi Cartera": "Nouveau contact dans mon portfolio",
  "Nuevo Fixture": "Nouveau Fixture",
  "Número IMO *": "Numéro OMI *",
  "O BÚSQUEDA LIBRE": "OU RECHERCHE GRATUITE",
  "OFAC (EE. UU.)": "OFAC (États-Unis)",
  "OFERTA ACEPTADA POR CARGADOR · Acción Requerida": "OFFRE ACCEPTÉE PAR L'EXPÉDITEUR · Action requise",
  "OFERTA DECLINADA POR CLIENTE": "OFFRE REFUSÉE PAR LE CLIENT",
  "OFERTA ENVIADA (Pendiente de Cargador)": "OFFRE ENVOYÉE (EN ATTENTE AFFRÉTEUR)",
  "OFERTA ENVIADA (PENDIENTE CARGADOR)": "OFFRE ENVOYÉE (EN ATTENTE AFFRÉTEUR)",
  "OFERTA RECIBIDA DEL ARMADOR": "OFFRE REÇUE DE L'ARMATEUR DU NAVIRE",
  "OFERTAS DE ARMADORES DEL EMBARQUE": "OFFRES D'ARMATEURS POUR L'EXPÉDITION",
  "OFICIAL BIMCO 1994": "OFFICIEL BIMCO 1994",
  "OPERACIÓN ACTIVA": "FONCTIONNEMENT ACTIF",
  "OPERACIÓN CERRADA": "OPÉRATION FERMÉE",
  "OPERACIÓN CONSISTENTE": "FONCTIONNEMENT CONSTANT",
  "OPERACIÓN CONSISTENTE · LISTA PARA OFERTAR": "FONCTIONNEMENT CONSTANT · PRÊT À OFFRIR",
  "OPERACIÓN FIJADA · CHARTER PARTY EMITIDA": "OPÉRATION FIXE · CHARTE-PARTIE ÉLIMINÉE",
  "OPERATIVA ARMADOR": "OPÉRATION ARMATEUR",
  "OPERACIÓN ARMADOR": "OPÉRATION ARMATEUR",
  "Operativa Armador": "Opération Armateur",
  "Operación Armador": "Opération Armateur",
  "OPERATIVA CARGADOR": "OPÉRATION AFFRÉTEUR",
  "Operativa Cargador": "Opération Affréteur",
  "FONCTIONNEMENT DU CHARGEUR": "OPÉRATION AFFRÉTEUR",
  "Fonctionnement du chargeur": "Opération Affréteur",
  "Récapituler l'historique": "Historique des Recaps",
  "OPERATIVO OK": "FONCTIONNEMENT OK",
  "OPEX Estimado:": "OPEX Estimé :",
  "OPORTUNIDADES BACKHAUL (POD 10 NM)": "OPPORTUNITÉS DE RETOUR (POD 10 NM)",
  "ORIENTACIÓN NAVAL ESTÁNDAR": "ORIENTATION NAVALE STANDARD",
  "Objetivo MT": "Cible MT",
  "Observaciones de flete, restricciones de calado, etc.": "Observations de fret, restrictions de tirant d'eau, etc.",
  "Ocultar / Archivar de mi mesa": "Masquer/Archiver de ma table",
  "Ocultar Checklist": "Masquer la liste de contrôle",
  "Ocultar Vista Previa HTML": "Masquer l'aperçu HTML",
  "Oferta Blind (Ocultar identidad del cargador)": "Offre aveugle (Masquer l'identité du affréteur)",
  "Oferta Ciega Declinada por el Cliente": "Offre aveugle refusée par le client",
  "Oferta Ciega Enviada": "Offre à l'Aveugle Envoyée",
  "Oferta Ciega de Flete": "Offre de fret aveugle",
  "Oferta Firme": "Offre ferme",
  "Oferta ciega enviada al cargador con buque vinculado": "Offre à l'aveugle envoyée à l'affréteur avec navire lié",
  "Ofertas que requieren contraoferta urgente (<24h)": "Offres nécessitant une contre-offre urgente (<24h)",
  "Open-Meteo Resumen": "Résumé Open-Météo",
  "Operaciones Activas": "Opérations actives",
  "Operaciones Activas:": "Opérations actives :",
  "Operaciones en negociación activa": "Opérations en négociation active",
  "Operación": "Fonctionnement",
  "Operación cerrada y formalizada bajo Charter Party definitiva.": "Opération clôturée et formalisée sous Charte-partie (C/P) définitive.",
  "Operación consistente y lista para cotizar": "Fonctionnement cohérent et prêt à devis",
  "Operativa Portuaria Agilizada": "Opération portuaire rationalisée",
  "Operativa y Equipamiento:": "Fonctionnement et équipement :",
  "Operativo": "Opérationnel",
  "Orden Directa del Principal (Email / LOI)": "Commande directe du mandant (Email / LOI)",
  "Orden Privada registrada por el Bróker": "Ordre Privé enregistré par le Courtier",
  "Origen:": "Origine :",
  "Otras posiciones y calculadora": "Autres positions et calculatrice",
  "PACKING LIST & DISTRIBUCIÓN": "LISTE DE COLISAGE ET DISTRIBUTION",
  "PARTICULARES DEL BUQUE (Opcional, para PDA exacta)": "DONNÉES SUR LE NAVIRE (Facultatif, pour PDA exact)",
  "PARÁMETROS NÁUTICOS Y OPERATIVOS": "PARAMÈTRES NAUTIQUES ET OPÉRATIONNELS",
  "PASO": "ÉTAPE",
  "PASO 2/6 · PENDIENTE ENVÍO": "ÉTAPE 2/6 · EN ATTENTE D'ENVOI",
  "PAÍS": "PAYS",
  "PDA(s) Recibida(s)": "PDA(s) reçu(s)",
  "PDAs Portuarios:": "Port PDA :",
  "PDAs sin calcular ($0)": "PDA non calculés (0 $)",
  "PDF / Imprimir": "PDF / Imprimer",
  "PERFIL / GIRO": "PROFIL/TOUR",
  "PER_MT (Por Tonelada)": "PER_MT (par tonne)",
  "PLANES RECOMENDADOS": "PLANS RECOMMANDÉS",
  "PLANTA DE ESTIBA MATRICIAL": "INSTALLATION DE RANGEMENT MATRIX",
  "POD (DESTINO)": "POD (DESTINATION)",
  "POL (ORIGEN)": "POL (ORIGINE)",
  "POL o POD sin seleccionar": "POL ou POD non sélectionné",
  "POSICIONAMIENTO ÓPTIMO": "POSITIONNEMENT OPTIMAL",
  "POSICIÓN ACTUAL": "POSTE ACTUEL",
  "PREVISIÓN A CORTO PLAZO": "PRÉVISIONS À COURT TERME",
  "PROA ►": "ARC ►",
  "PROBLEMÁTICA PORTUARIA Y METEO": "PROBLÈMES PORTUAIRES ET MÉTÉO",
  "PROGRESO": "PROGRÈS",
  "PROTECTORA": "PROTECTEUR",
  "Pago": "Paiement",
  "Pago:": "Paiement :",
  "Panel de Checklist Operativo y Resumen de Decisión": "Panel de liste de contrôle opérationnel et résumé des décisions",
  "Panel de Gestión de Fixture": "Panneau de gestion des appareils",
  "Parsea y carga lotes de buques directamente a Neon PostgreSQL": "Analyser et télécharger des lots d'expédition directement sur Neon PostgreSQL",
  "Parámetros Comerciales de la Circular": "Paramètres commerciaux de la circulaire",
  "Parámetros de la Escala y Operación": "Paramètres d'échelle et de fonctionnement",
  "Paso 2/6 completado · Cotización del Armador recibida · Pendiente de envío al cliente": "Étape 2/6 complétée · Cotation Armateur reçue · En attente d'envoi au client",
  "Paso 2: Borrador Transmitido al Armador": "Étape 2 : Projet transmis au propriétaire",
  "Paso 2: Transmitir requerimiento operativo y oferta preliminar de flete al Armador": "Étape 2 : Transmettre les besoins opérationnels et l’offre préliminaire de fret à l’armateur",
  "Paso 3: Propuesta & Buque Nominado por el Armador": "Étape 3 : Proposition et navire désigné par le propriétaire",
  "Paso 4 · Enviar / Reenviar Fixture Recap Definitivo al Cargador": "Étape 4 · Envoyer / Renvoyer le Fixture Recap Définitif à l'Affréteur",
  "Paso 4: Buque nominado por Armador formalizado · Confirmación de flete y comisión protegida": "Étape 4 : Navire désigné par l'armateur formalisé · Confirmation du fret et de la commission protégées",
  "Paso 4: Enviar / Reenviar Fixture Recap Definitivo al Cargador": "Étape 4 : Envoyer / Renvoyer le Fixture Recap Définitif à l'Affréteur",
  "Paso 5 & 6: Redacción y Doble Verificación C/P": "Étapes 5 et 6 : Rédaction et double vérification du C/P",
  "País (ISO-2)": "Pays (ISO-2)",
  "País Carga (ISO)": "Pays Cargo (ISO)",
  "País Descarga (ISO)": "Pays de Déchargement (ISO)",
  "País Open (ISO)": "Pays ouvert (ISO)",
  "País Open (ISO-2)": "Pays ouvert (ISO-2)",
  "País POD (ISO)": "Pays du POD (ISO)",
  "País POL (ISO)": "Pays POL (ISO)",
  "Pega el texto de tus circulares recibidas por email, WhatsApp o chat de brokers (una línea por buque).": "Collez le texte de vos circulaires reçues par email, WhatsApp ou chat courtier (une ligne par navire).",
  "Pegar List": "Coller la Liste",
  "Pegar Lista": "Coller la Liste",
  "Pellets de Madera (Biomasa) · SF 1.52": "Granulés de bois (biomasse) · SF 1,52",
  "Penalización activa": "Pénalité active",
  "Pendiente": "En attente",
  "Pendiente / Revisar": "En attente/révision",
  "Pendiente Aceptación": "En attente d'acceptation",
  "Pendiente Confirmación Armador": "EN ATTENTE CONFIRMATION ARMATEUR",
  "Pendiente confirmación": "En attente de confirmation",
  "Pendiente de Cotización": "Devis en attente",
  "Perfil:": "Profil :",
  "Perfil: Granel Seco Convencional": "Profil : Vrac sec conventionnel",
  "Permitida": "Autorisé",
  "Persistencia en Neon PostgreSQL y motor de matching": "Moteur de persistance et de correspondance Neon PostgreSQL",
  "Pestaña de Trabajo 1: Mercado & Matching (2 Columnas Holgadas)": "Onglet de travail 1 : Marché et correspondance (2 colonnes libres)",
  "Pestaña de Trabajo 2: Pipeline de Fixtures": "Onglet de Travail 2 : Pipeline de Fixtures",
  "Petición formal de proforma de gastos y restricciones operativas al agente consignatario": "Demande formelle de proforma de débours et restrictions opérationnelles au consignataire",
  "Pipeline Fixtures": "Pipeline de Fixtures",
  "Pipeline de Fixtures": "Pipeline de Fixtures",
  "Pipeline de Fixtures y Negociaciones": "Calendrier et pipeline de négociations",
  "Plan Publicación de Cargas": "Plan de Publication des Cargaisons",
  "Planta": "Plan",
  "Plantilla técnica de granel / forestal": "Modèle technique vrac/foresterie",
  "Política de Desbloqueo:": "Politique de déverrouillage :",
  "Popa": "Arrière",
  "Por Caducar (<24h):": "EXPIRATION (<24H) :",
  "Por Caducar (<24h)": "EXPIRATION (<24H)",
  "POR CADUCAR (<24H):": "EXPIRATION (<24H) :",
  "Posicionamiento Óptimo": "Positionnement optimal",
  "Posición & Laycan Garantizado": "Position et Laycan garantis",
  "Posición actual frente al coste máximo proyectado": "Position actuelle par rapport au coût maximum projeté",
  "Precargado desde el expediente u oferta. Puedes editarlo libremente.": "Préchargé depuis le dossier ou l'offre. Vous pouvez le modifier librement.",
  "Precargar puertos y tonelaje en el Estimador con el buque seleccionado": "Précharger les ports et le tonnage dans l'estimateur avec le navire sélectionné",
  "Precio de Búnkeres": "Prix du bunker",
  "Precios de combustible no cotizados ($0)": "Prix du carburant non cotés (0 $)",
  "Presión Tank Top:": "Pression Tank Top :",
  "Presión en Plancha (Tanktop):": "Pression de la plaque (réservoir) :",
  "Producto / Carga": "Produit/Charge",
  "Proformas oficiales o estimaciones Zero-Leak compartidas directamente desde el Broker Desk": "Proformas officiels ou estimations Zero-Leak partagées directement depuis le Broker Desk",
  "Progreso del Expediente": "Progression du Dossier",
  "Promedio operativo": "Moyenne d'exploitation",
  "Promedios históricos": "Moyennes historiques",
  "Propuesta presentada al fletador bajo doble ciego": "Proposition présentée à l'affréteur en double aveugle",
  "Propuesto Armador:": "Armateur proposé :",
  "Propuesto Fletador:": "Affréteur proposé :",
  "Protección Armador": "Protection Armateur",
  "Protección de Nominación de Agencia en CP": "Protection des candidatures des agences CP",
  "Protege el tiempo en puertos islámicos.": "Protégez les intempéries dans les ports islamiques.",
  "Protege la identidad del cliente principal ante armadores durante la fase de indicación.": "Protège l’identité du client principal des armateurs pendant la phase d’indication.",
  "Proteger nominación de agencia en CP": "Protéger la nomination d'agence en C/P",
  "Proteger nominación de agencia en Charter Party (Protocolo Zero-Leak)": "Protéger la nomination d'agence dans la Charte-partie (Protocole Zero-Leak)",
  "Protocolo Zero-Leak": "Protocole Zero-Leak",
  "Prueba Adjunta": "Preuve Jointe",
  "Prueba Documental / Mandato de Carga Original (Desbloqueado tras Recap)": "Preuve Documentaire / Mandat de Cargaison Original (Déverrouillé après Recap)",
  "Prueba Documental de Mandato (Bóveda Zero-Leak, opcional)": "Preuve documentaire de mandat (Zero-Leak Vault, facultatif)",
  "Prueba ampliando el corredor o limpiando los países de origen/destino.": "Essayez d'élargir le corridor ou de supprimer les pays d'origine/destination.",
  "Prueba documental de carga registrada en Bóveda": "Preuve documentaire de la cargaison enregistrée dans le coffre-fort",
  "Próxima Acción:": "Action suivante :",
  "Publicación de cargas a armadores": "Publication des cargaisons aux armateurs",
  "Puerto (POL / POD)": "Port (POL/POD)",
  "Puerto / Escala *": "Port / Escale *",
  "Puerto Carga (POL)": "Port de chargement (POL)",
  "Puerto Descarga (POD)": "Port de Déchargement (POD)",
  "Puerto Open": "Port ouvert",
  "Puerto de Escala": "Port d'escale",
  "Puerto de carga": "Port de chargement (POL)",
  "Puerto de carga POL": "Port de chargement POL",
  "Puerto de descarga": "Port de déchargement (POD)",
  "Puerto de descarga POD": "Port de déchargement du POD",
  "Puerto de procedencia": "Port d'origine",
  "Puerto previo": "Port précédent",
  "Puerto previo BALLAST": "Port précédent (Lest)",
  "Pulsa Acceder para iniciar sesión →": "Appuyez sur Accès pour vous connecter →",
  "Punto central de negociación": "Point central de négociation",
  "Puntos Críticos de Negociación (Fletador)": "Points critiques de négociation (affréteur)",
  "Póliza GENCON 1994 formalmente sellada y emitida bajo doble verificación legal. Operación cerrada.": "Police GENCON 1994 formellement scellée et émise sous double vérification légale. Opération fermée.",
  "Póliza oficial SeaCharter Standard · Expediente #": "Politique standard officielle de SeaCharter · Numéro de dossier",
  "Quitar buque seleccionado de esta carga": "Supprimer le navire sélectionné de cette cargaison",
  "RADAR EN VIVO · DENSIDAD POL": "RADAR EN DIRECT · DENSITÉ POL",
  "RAZÓN SOCIAL": "NOM DE L'ENTREPRISE",
  "RECOMENDACIONES ACTIVAS": "RECOMMANDATIONS ACTIVES",
  "RECOMENDACIONES PARA NO PERDER DINERO": "RECOMMANDATIONS POUR NE PAS PERDRE D'ARGENT",
  "RECOMENDACIÓN CONTRACTUAL": "RECOMMANDATION CONTRACTUELLE",
  "RECOMENDACIÓN DSS": "RECOMMANDATION DU DSS",
  "REFERENCIA C/P:": "RÉFÉRENCE C/P :",
  "REFERENCIA CONTRACTUAL PREMIUM": "RÉFÉRENCE CONTRACTUELLE PREMIUM",
  "REQUERIDO": "REQUIS",
  "REQUERIMIENTO DE GRÚAS": "EXIGENCES DE GRUE",
  "RESTRICCIÓN DE PUERTO · NO VIABLE A PLENA CARGA": "RESTRICTION PORTUAIRE · NON VIABLE À PLEINE CHARGE",
  "RESUMEN COMERCIAL": "RÉSUMÉ COMMERCIAL",
  "RESUMEN TÉCNICO DE ESTIBA A GRANEL — NORMAS DE SEGURIDAD NAVAL": "RÉSUMÉ TECHNIQUE DE L'ARRIMAGE EN VRAC — NORMES DE SÉCURITÉ NAVALE",
  "REVISAR ANTES DE OFERTAR": "EXAMEN AVANT D'ENCHÉRIR",
  "RIESGO DE PÉRDIDA": "RISQUE DE PERTE",
  "RIESGO DE PÉRDIDA · CORREGIR ANTES DE OFERTAR": "RISQUE DE PERTE · CORRIGER AVANT D'ENCHÉRIR",
  "RITMO DESC. (MT/D)": "RYTHME OFF (MT/D)",
  "ROL": "RÔLE",
  "RUTA & CARGA": "ITINÉRAIRE ET FRET",
  "RUTA & MERCANCÍA": "ITINÉRAIRE ET MARCHANDISE",
  "RUTA (POL → POD)": "ITINÉRAIRE (POL → POD)",
  "RUTA ACTIVA": "ITINÉRAIRE ACTIF",
  "Radar de Tonelaje (POL)": "Radar de tonnage (POL)",
  "Razón Social Armador:": "Nom de l'entreprise propriétaire :",
  "Reactivo al estado actual de la estimación activa": "Réactif à l'état actuel de l'estimation active",
  "Recap & Nominación": "Récapitulatif et nomination",
  "Recepción de ofertas de flete": "Réception des offres de fret",
  "Recibida": "Reçu",
  "Recupera un viaje completo por referencia o localiza directamente un buque mediante telemetría AIS.": "Récupérez un voyage entier par référence ou localisez directement un navire à l’aide de la télémétrie AIS.",
  "Reduce exposición a congestión, esperas no controlables y pago anticipado.": "Réduit l’exposition aux embouteillages, aux attentes incontrôlables et au prépaiement.",
  "Referencia contractual premium": "Référence contractuelle premium",
  "Referencia interna para negociación (no se incluye al copiar)": "Référence interne pour la négociation (non incluse lors de la copie)",
  "Refrescar": "Actualiser",
  "Actualizar": "Actualiser",
  "Refrescar contactos": "Actualiser les contacts",
  "Registrado en expediente": "Inscrit au dossier",
  "Registrar Oferta de Armador (Manual)": "Enregistrer l'offre de l'armateur (manuel)",
  "Registrar nueva orden privada de cliente": "Enregistrer une nouvelle commande de client privé",
  "Registrar o actualizar como Oferta Firme": "S'inscrire ou mettre à jour en tant qu'offre ferme",
  "Registrar o actualizar como fase Indicación": "Enregistrer ou mettre à jour en tant que phase d'indication",
  "Registrar oferta recibida por email o WhatsApp": "Offre d'inscription reçue par email ou WhatsApp",
  "Rendimiento Diario (TCE & Búnker)": "Performance quotidienne (TCE et Bunker)",
  "Rentabilidad (Margen Bruto / Beneficio)": "Rentabilité (Marge brute / Bénéfice)",
  "Rentable / Favorable": "Rentable / Favorable",
  "Responder o contraofertar directamente al armador por correo": "Répondre ou contre-proposer directement à l'armateur par email",
  "Restaurar plantilla": "Modèle de restauration",
  "Restaurar plantilla original basada en los campos superiores": "Restaurer le modèle d'origine en fonction des champs supérieurs",
  "Restricciones H16:": "Restrictions H16 :",
  "Restricciones Marítimas:": "Restrictions maritimes :",
  "Restricciones de Puerto": "Restrictions portuaires",
  "Restricción operativa portuaria (Espera potencial 12-24h)": "Restriction opérationnelle du port (attente potentielle 12-24h)",
  "Resumen de Toma de Decisión": "Résumé de la prise de décision",
  "Retorno neto diario del buque descontando combustible y gastos de escala.": "Retour net quotidien du navire déduction faite des frais de carburant et d'escale.",
  "Revertir a Pendiente": "Revenir en attente",
  "Revertir a estimación": "Revenir à l'estimation",
  "Revertir la Calculadora a la estimación algorítmica sin borrar los PDFs del expediente": "Rétablir le Calculateur à l'estimation algorithmique sans supprimer les PDF du dossier.",
  "Revisar": "Examen",
  "Revisar Oferta / Buque": "Examiner l'offre / Navire",
  "Revisar Oferta y Buque Vinculado": "Examiner l'offre et le navire lié",
  "Revisar o cambiar buque": "Réviser ou changer de navire",
  "Rider Clauses del Armador:": "Clauses avenants du Propriétaire :",
  "Riesgo Demurrage:": "Risque de surestaries :",
  "Riesgo Moderado / Equilibrado": "Risque Modéré / Équilibré",
  "Riesgo crítico de tiempo en rada.": "Risque critique de temps en rade.",
  "Riesgo de Demora y Congestión Portuaria": "Risque de retard et de congestion portuaire",
  "Ritmo Carga (MT/d)": "Taux de charge (MT/j)",
  "Ritmo Carga (POL):": "Taux de charge (POL) :",
  "Ritmo Carga Simulado:": "Taux de charge simulé :",
  "Ritmo Descarga (POD):": "Taux de décharge (POD) :",
  "Ritmo Descarga Simulado:": "Cadence de Déchargement Simulée :",
  "Ritmo Previsto (MT/d)": "Rythme attendu (MT/j)",
  "Ritmo de Carga (MT/día)": "Taux de charge (MT/jour)",
  "Ritmo de Descarga (MT/día)": "Taux de décharge (MT/jour)",
  "Ritmo de Operaciones (MT/día)": "Taux d'opérations (MT/jour)",
  "Ritmos C/D:": "Rythmes C/D :",
  "Ruta / Carga": "Itinéraire/Charge",
  "Ruta Base (POL & POD)": "Itinéraire de base (POL et POD)",
  "Ruta directa sin reposicionamiento.": "Itinéraire direct sans repositionnement.",
  "Ruta y costes estimados ejecutados con Cerebro IA. Para consolidar el cálculo definitivo se requiere asignar un buque específico (DWT/calado real) y validar calado en VALIDAR POL / VALIDAR POD.": "Itinéraire et coûts estimés exécutés avec Cerebro IA. Pour consolider le calcul final, il est nécessaire d'attribuer un navire spécifique (DWT/tirant d'eau réel) et de valider le tirant d'eau dans VALIDER POL / VALIDER POD.",
  "SEACHARTER CORE PRO · PLANO DE ESTIBA PROJECT CARGO & VEHÍCULOS (CAD 2D H18)": "SEACHARTER CORE PRO · PLAN D'ARRIMAGE PROJECT CARGO & VÉHICULES (CAD 2D H18)",
  "SEACHARTER CORE PRO — PLANO NAVAL DE ESTIBA H18 (GRANEL SÓLIDO)": "SEACHARTER CORE PRO — PLAN D'ARRIMAGE NAVAL H18 (VRAC SOLIDE)",
  "SELECCIONADO": "SÉLECTIONNÉ",
  "SELLO DIGITAL DE CONFORMIDAD · FIXTURE & CHARTER PARTY FIXED": "SCEAU NUMÉRIQUE DE CONFORMITÉ · FIXTURE & CHARTE-PARTIE FIXED",
  "SF EQUIVALENTE BRUTO": "GROSS SF EQUIVALENT",
  "SF EQUIVALENTE BRUTO:": "ÉQUIVALENT BRUT SF :",
  "SF NETO / BRUTO": "SF NET / BRUT",
  "SIMULACIÓN REACTIVA DSS": "SIMULATION RÉACTIVE DSS",
  "SIN AIS": "SANS AIS",
  "SIN CONFIRMAR": "NON CONFIRMÉ",
  "SIN IMPACTO": "AUCUN IMPACT",
  "SINCRONIZADO": "SYNCHRONISÉ",
  "SITUACIÓN ACTUAL": "SITUATION ACTUELLE",
  "SITUACIÓN ACTUAL (BASE)": "SITUATION ACTUELLE (BASE)",
  "STOWAGE FACTOR NETO:": "FACTEUR DE RANGEMENT NET :",
  "Sal / Yeso / Escoria / Áridos · SF 0.90": "Sel / Gypse / Scories / Granulats · SF 0,90",
  "Saltar a la sección correspondiente del Estimador": "Aller à la section correspondante de l'estimateur",
  "Salud Financiera Validada": "Santé financière validée",
  "Sanear ahora con Hija 16 (Rescate On-Demand)": "Guérissez maintenant avec Daughter 16 (Sauvetage à la demande)",
  "Se esperan mejores ofertas": "De meilleures offres attendues",
  "Seguimiento de ETA y Avisos N.O.R.": "Suivi ETA et N.O.R. Avis",
  "Seleccionar Consignatario (DataBridge)": "Sélectionnez le destinataire (DataBridge)",
  "Seleccione una carga en el Mercado o un expediente en el Pipeline para visualizar el estado exacto de la negociación comercial en tiempo real.": "Sélectionnez une cargaison sur le Marché ou un dossier dans le Pipeline pour visualiser l'état exact de la négociation commerciale en temps réel.",
  "Shipowner Portal": "Portail des armateurs",
  "Simulación de estiba y planos H18": "Simulation d'arrimage et plans H18",
  "Simulación operativa · no sustituye parte meteorológico": "Simulation opérationnelle · ne remplace pas le bulletin météo",
  "Simulador multi-variable de velocidad, clima y bunker sobre el break-even oficial": "Simulateur multivariable de vitesse, de météo et de bunker sur le seuil de rentabilité officiel",
  "Simular": "Simuler",
  "Simular Viaje": "Simuler un voyage",
  "Simular Viaje →": "Simuler un voyage →",
  "Simular con este barco": "Simulez avec ce bateau",
  "Simular viaje en el Estimador": "Simuler un trajet dans l'estimateur",
  "Simular viaje en la Calculadora combinando la carga activa con este buque": "Simulez un voyage dans la calculatrice en combinant la cargaison active avec ce navire",
  "Sin AIS": "Sans AIS",
  "Sin AIS reciente": "Pas d'AIS récent",
  "Sin Exposición a Demurrage": "Aucune exposition aux surestaries",
  "Sin Mandato": "Sans Mandat",
  "Sin Mandato / Vínculo": "Aucun mandat/lien",
  "Sin archivo adjunto": "Aucune pièce jointe",
  "Sin buque seleccionado. La PDA se abrirá con los datos del expediente / TBN. Puedes seleccionar un buque en la pestaña": "Aucun navire sélectionné. La PDA s'ouvrira avec les données du dossier / TBN. Vous pouvez sélectionner un navire dans l'onglet",
  "Sin buque seleccionado. La PDA se abrirá con los datos del expediente / TBN. Puedes seleccionar un buque en la pestaña “Armadores”.": "Aucun navire sélectionné. La PDA s'ouvrira avec les données du dossier / TBN. Vous pouvez sélectionner un navire dans l'onglet « Armateurs ».",
  "Sin buque seleccionado. La PDA se abrirá con los datos del expediente / TBN. Puedes seleccionar un buque en la pestaña \"Armadores\".": "Aucun navire sélectionné. La PDA s'ouvrira avec les données du dossier / TBN. Vous pouvez sélectionner un navire dans l'onglet « Armateurs ».",
  "Sin confirmar por armador": "Non confirmé par le propriétaire",
  "Sin contactos en esta vista": "Aucun contact dans cette vue",
  "Sin correo directo": "Pas de publipostage",
  "Sin correo registrado": "Aucun email enregistré",
  "Sin datos meteorológicos POL/POD en el DraftVoyage.": "Aucune donnée météo POL/POD dans DraftVoyage.",
  "Sin desglose disponible": "Aucune ventilation disponible",
  "Sin inspección visual ni plano de estiba H18 adjuntos por el cargador": "Pas d'inspection visuelle ni de plan d'arrimage H18 joint par l'affréteur",
  "Sin mandato de carga verificado: avanzar en esta operación es decisión exclusiva de quien solicitó la cotización. El armador podrá rechazar la operativa o el acuerdo incluso en el último momento.": "Sans mandat de chargement vérifié : la réalisation de cette opération relève de la décision exclusive de celui qui a demandé le devis. L'armateur peut refuser l'opération ou l'accord même au dernier moment.",
  "Sin nav. nocturna": "Pas de navigation. nocturne",
  "Sin navegación nocturna": "Pas de navigation de nuit",
  "Sin ofertas de armadores registradas aún para este embarque": "Aucune offre d'armateur enregistrée pour cette expédition",
  "Sin ofertas en riesgo": "Aucune offre à risque",
  "Sin penalización climática en la ruta.": "Pas de pénalité météo sur le parcours.",
  "Sin penalización climática según los umbrales operativos.": "Pas de malus climatique basé sur des seuils opérationnels.",
  "Sin restricción": "Aucune restriction",
  "Sin sanciones activas": "Aucune sanction active",
  "Sin señal AIS registrada": "Aucun signal AIS enregistré",
  "Sincronizar": "Synchroniser",
  "Sincronizar Carga": "Synchroniser la charge",
  "Sincronizar Estado KYC": "Synchroniser le statut KYC",
  "Sincronizar filtros de Barcos Open con la carga activa seleccionada": "Synchronisez les filtres Barcos Open avec la charge active sélectionnée",
  "Sistema de Soporte de Decisiones (DSS)": "Système d'aide à la décision (DSS)",
  "Situación Actual": "Situation actuelle",
  "Smart Advisor para escenario de estrés no viable.": "Smart Advisor pour les scénarios de stress non viables.",
  "Sobrescribe calado, eslora o manga con el dato confirmado por el agente local. Guarda el dato exclusivamente en el expediente activo sin alterar la base de datos.": "Remplacez le tirant d'eau, la longueur ou la largeur par les informations confirmées par l'agent local. Enregistre les données exclusivement dans le dossier actif sans altérer la base de données.",
  "Solicitada": "Demandé",
  "Solicitar Consignatario (Enviar PDA)": "Demander un destinataire (envoyer un PDA)",
  "Solicitar Cotización al Armador (Doble Ciego)": "Demander un devis à l'armateur (double aveugle)",
  "Solicitar PDA": "Demander PDA",
  "Demander PDA": "Demander PDA",
  "Solicitar PDA (BCC)": "Demander PDA (BCC)",
  "Solicitar PDA (Consignatario)": "Demander PDA (Consignataire)",
  "Solicitar PDA Consignatario": "Demander un destinataire PDA",
  "Solicitud de Bróker · Doble Ciego": "Demande de courtier · Double aveugle",
  "Solicitud de PDA (Costes Portuarios)": "Demande de PDA (Frais Portuaires)",
  "Solicitud de PDA a Consignatario (Portal Seguro Zero-Leak)": "Demande de PDA au destinataire (portail sécurisé zéro fuite)",
  "Solo Activas": "Actives uniquement",
  "Solo activas": "Actives uniquement",
  "Activas únicamente": "Actives uniquement",
  "Solo Armador": "Propriétaire uniquement",
  "Sondeo de Mercado / Co-Brokering": "Etude de marché / Co-courtage",
  "Subir / Actualizar Documentación": "Télécharger/mettre à jour la documentation",
  "Subir Mandato / Vínculo": "Télécharger la commande/le lien",
  "Subir Mandato a Bóveda": "Téléverser le Mandat au Coffre-fort",
  "Subir Mandato o Vínculo": "Télécharger une commande ou un lien",
  "TARIFA CIEGA CLIENTE ($/MT) *": "TAUX AVEUGLE CLIENT ($/MT) *",
  "TARIFA DE FLETE (USD)": "TAUX DE FRET (USD)",
  "TARIFA FINAL CLIENTE ($/MT) *": "TARIF CLIENT FINAL ($/MT) *",
  "TBN (Sin Buque Seleccionado)": "TBN (Aucun navire sélectionné)",
  "TBN / Introducir a mano": "TBN / Saisie manuelle",
  "TCE ($/día)": "TCE ($/jour)",
  "TCE DIARIO ESTIMADO": "TCE QUOTIDIEN ESTIMÉ",
  "TCE Diario Simulado:": "TCE quotidien simulé :",
  "TCE Diario:": "TCE quotidiennement :",
  "TCE Neto Diario": "TCE net quotidien",
  "TCE base del viaje": "Base du voyage TCE",
  "TERMÓMETRO DE NEGOCIACIÓN": "THERMOMÈTRE DE NÉGOCIATION",
  "TOTAL PEDIDO": "COMMANDE TOTALE",
  "TRACKING CONTRACTUAL": "SUIVI CONTRACTUEL",
  "TRACKING CONTRACTUAL O BÚSQUEDA LIBRE": "SUIVI CONTRACTUEL OU RECHERCHE GRATUITE",
  "TRACKING LIBRE / RESET": "SUIVI / RÉINITIALISATION GRATUIT",
  "TU PLAN ACTUAL": "VOTRE FORFAIT ACTUEL",
  "Target Flete (USD/MT)": "Fret cible (USD/MT)",
  "Tarifa Flete": "Taux de Fret",
  "Tarifa Flete (USD)": "Tarif de transport (USD)",
  "Tarifa Sugerida:": "Tarif suggéré :",
  "Tarifa aplicada": "Tarif appliqué",
  "Tarifa de Flete ($/MT) *": "Tarif de fret ($/MT) *",
  "Tarifa en o por debajo del break-even: el armador no obtiene margen positivo": "Tarif égal ou inférieur au seuil de rentabilité : l'armateur n'obtient pas de marge positive",
  "Tarjeta de Doble Verificación de Charter Party": "Fiche de Double Vérification de Charte-partie (C/P)",
  "Teléfono / WhatsApp": "Téléphone/WhatsApp",
  "Texto Marítimo Listo para Difusión (WhatsApp / Outlook)": "Texte maritime prêt à être diffusé (WhatsApp / Outlook)",
  "Texto de Resumen para Armador:": "Texte récapitulatif pour le propriétaire :",
  "Tiempo Total de Viaje": "Temps de trajet total",
  "Tiempo en Puerto": "Temps au Port",
  "Tiempos portuarios dentro del rango seguro.": "Horaires de port dans la plage de sécurité.",
  "Tipo de vínculo comercial": "Type de lien commercial",
  "Toda la información técnica y fotográfica ha sido auditada sin revelar la identidad corporativa hasta confirmación de oferta firme.": "Toutes les informations techniques et photographiques ont été auditées sans révéler l'identité visuelle jusqu'à confirmation d'une offre ferme.",
  "Todos": "tout",
  "Todos los Corredores": "Tous les Corridors",
  "Todos los brokers": "Tous les courtiers",
  "Todos los brókers": "Tous les courtiers",
  "Todos los Brokers": "Tous les courtiers",
  "Tous les courtiers": "Tous les courtiers",
  "Tous les Corridors": "Tous les Corridors",
  "Flota sugerida:": "FLOTTE SUGGÉRÉE :",
  "Flota sugerida": "FLOTTE SUGGÉRÉE",
  "FLOTA SUGERIDA:": "FLOTTE SUGGÉRÉE :",
  "FLOTA SUGERIDA": "FLOTTE SUGGÉRÉE",
  "FLOTTE SUGGÉRÉE": "FLOTTE SUGGÉRÉE",
  "FLOTTE SUGGÉRÉE :": "FLOTTE SUGGÉRÉE :",
  "buques compatibles": "navires compatibles",
  "buque compatible": "navire compatible",
  "Generar una circular": "Générer une circulaire",
  "9 OFERTAS RECIBIDAS · DESDE $5.00/MT · VER TODAS →": "9 OFFRES REÇUES · DÈS $5.00/MT · TOUT VOIR →",
  "9 ofertas recibidas · Desde $5.00/MT · Ver todas →": "9 OFFRES REÇUES · DÈS $5.00/MT · TOUT VOIR →",
  "Torre de Control": "Tour de contrôle",
  "Total Carga / Volumen:": "Charge totale/Volume :",
  "Total Port Days Simulados:": "Total des jours de port simulés :",
  "Tramo / Puerto *": "Section / Port *",
  "Tramo de Carga (POL)": "Escale Chargement (POL)",
  "Tramo de Descarga (POD)": "Section de déchargement (POD)",
  "Tramo de Lastre": "Section de lest",
  "Transmitiendo al Armador...": "Transmission au propriétaire...",
  "Tráfico en zona:": "Circulation dans la zone :",
  "Tránsito terrestre multimodal LandCharter": "Transport terrestre multimodal LandCharter",
  "Términos Comerciales & Flete Propuesto": "Conditions commerciales et fret proposé",
  "Términos Flete:": "Conditions de fret :",
  "Términos de Carga": "Conditions de chargement",
  "Términos de Flete": "Conditions de fret",
  "Términos de recap acordados y buque nominado en C/P": "Récapitulatif des termes convenus et du navire désigné dans le C/P",
  "Términos:": "Conditions :",
  "UK OFSI (REINO UNIDO)": "UK OFSI (ROYAUME-UNI)",
  "UKC MÍNIMO": "UKC MINIMUM",
  "UNIÓN EUROPEA (UE)": "UNION EUROPÉENNE (UE)",
  "Una vez el Armador haya confirmado, envía el Recap definitivo al Cargador.": "Une fois l’Affréteur confirmé, envoyez le Récapitulatif final à l’Affréteur.",
  "Unitizada": "Unitisé",
  "Usa \"Alta Barco\" o \"Pegar List\" para incorporar buques disponibles o ajusta los filtros rápidos.": "Utilisez « Ajouter un navire » ou « Coller la liste » pour ajouter des navires disponibles ou ajuster les filtres rapides.",
  "Usar esta oferta": "Utilisez cette offre",
  "VELOCIDAD": "VITESSE",
  "VELOCIDAD / RUMBO": "VITESSE / PARCOURS",
  "VELOCIDAD AIS": "VITESSE AIS",
  "VERIFICACIÓN ARMADOR:": "VÉRIFICATION ARMATEUR :",
  "VERIFICACIÓN CARGADOR:": "VÉRIFICATION AFFRÉTEUR :",
  "VIGENCIA DOCUMENTAL": "VALIDITÉ DOCUMENTAIRE",
  "VOLUMEN REQUERIDO": "VOLUME REQUIS",
  "Validación Pendiente": "Validation en attente",
  "Validación Técnica: Tipo, DWT, Calado Máx, Factor de Estiba": "Validation technique : type, DWT, tirant d'eau maximum, facteur de rangement",
  "Validado para Armadores": "Validé pour les Armateurs",
  "Validar Términos FIOST / SHEX": "Valider les conditions FIOST/SHEX",
  "Validar Términos FIOST / SHINC": "Valider les conditions FIOST/SHINC",
  "Valide las especificaciones para generar los escenarios de sensibilidad.": "Valider les spécifications pour générer des scénarios de sensibilité.",
  "Validez de Oferta (Caducidad)": "Validité de l'offre (expiration)",
  "Vehículo": "Véhicule",
  "Velocidad / Consumo:": "Vitesse / Consommation :",
  "Velocidad o consumo en mar no definidos": "Vitesse ou consommation en mer non définie",
  "Velocidad y Consumos": "Vitesse et consommation",
  "Velocidades de carga en origen (POL) y descarga en destino (POD) y su impacto en días de puerto.": "Vitesses de chargement à l'origine (POL) et de déchargement à destination (POD) et leur impact sur les jours de port.",
  "Ventana Laycan Cancelación": "Fenêtre d'annulation Laycan",
  "Ventana de Laycan Protegida": "Fenêtre Laycan protégée",
  "Ventana de Laycan con Margen Moderado": "Fenêtre Laycan avec marge modérée",
  "Ventana de marea": "Fenêtre de marée",
  "Ventana estable": "Fenêtre stable",
  "Ver / Descargar Mandato Original": "Voir / Télécharger le mandat original",
  "Ver Checklist": "Voir la liste de contrôle",
  "Ver Resumen Mód. 6 →": "Voir le module Résumé. 6 →",
  "Ver detalle": "Voir le détail",
  "Ver detalle →": "Voir le détail →",
  "Ver en Cargo Plan / 3D": "Visualisation en Plan Cargo / 3D",
  "Ver en Globo": "Voir sur le Globe",
  "Ver vista previa del correo HTML que recibirán los armadores": "Voir l'aperçu de l'email HTML que recevront les armateurs",
  "Verificado": "Vérifié",
  "Verificado (Regla IMO CSS Anexo 13)": "Vérifié (Annexe 13 des règles CSS de l'OMI)",
  "Verificado · Doble Ciego": "Vérifié · Double aveugle",
  "Verificar sanciones en vivo (DataBridge Proxy)": "Vérifier les sanctions en direct (proxy DataBridge)",
  "Viernes excluidos. Tiempo muerto.": "Les vendredis exclus. Temps mort.",
  "Viernes y festivos excluidos (se aplica en puertos de países islámicos).": "Vendredis et jours fériés exclus (s'applique aux ports des pays islamiques).",
  "Vigas repartidoras (Dunnage / Spreaders) recomendadas": "Poutres de distribution recommandées (Fardage / Épandeurs)",
  "Vincula un contrato para activar alertas operativas.": "Liez un contrat pour activer les alertes opérationnelles.",
  "Visor de Charter Party — GENCON 1994": "Visionneuse de Charte-partie (C/P) — GENCON 1994",
  "Vista Armador": "Vue Armateur",
  "Vista Broker": "Vue Courtier",
  "Vista Fletador": "Vue Affréteur",
  "Volumen:": "Volume :",
  "Volver a la lista": "Retour à la liste",
  "Volver a tabla Pipeline": "Revenir au tableau Pipeline",
  "Volver al Modo Armador": "Revenir au mode propriétaire",
  "Volver al Panel Broker": "Revenir au panneau du courtier",
  "Vínculo Comercial & Mandato Zero-Leak": "Lien commercial et mandat zéro fuite",
  "WIPON (Whether In Port Or Not): Esté o no en el puerto. El tiempo cuenta aunque fondee fuera de los límites legales del puerto.": "WIPON (Whether In Port Or Not) : Qu'il soit ou non dans le port. Le temps compte même si le navire est au mouillage hors des limites légales du port.",
  "ZONA DE CIERRE": "ZONE DE FERMETURE",
  "ZONA PÚBLICA": "ZONE PUBLIQUE",
  "Zero-Leak: Vista confidencial filtrada para el armador": "Zero-Leak : Vue confidentielle filtrée pour l'armateur",
  "Zona Fletamento": "Zone de Charte",
  "con subjects levantados y nominación confirmada.": "avec des sujets soulevés et une nomination confirmée.",
  "de la operación con cargador y armador antes de levantar": "de l'opération avec affréteur et encadreur avant le levage",
  "ej. Adjunto Recap Definitivo con MV nominado para su confirmación": "par ex. Récapitulatif final ci-joint avec le MV nominé pour confirmation",
  "ej. Adjunto Recap Definitivo con MV nominado para su confirmación...": "par ex. Ci-joint Récapitulatif définitif avec MV nominé pour confirmation...",
  "ej. Favor nominar buque con ETA 15-Ene...": "par ex. Veuillez désigner le navire avec ETA le 15 janvier...",
  "ej. Marítima Portuaria": "par ex. Port Maritime",
  "ej. Oferta en firme sujeta a recap y laycan confirmado": "par ex. Offre ferme sous réserve de récapitulation et de laïc confirmé",
  "expediente(s) con cotizaciones": "dossier(s) avec cotations",
  "hitos completados": "étapes franchies",
  "oficial y vincular la operación, debes registrar primero la confirmación del armador.": "officiel et lier l'opération, vous devez au préalable enregistrer la confirmation de l'armateur.",
  "operaciones": "opérations",
  "recibida(s) pendiente(s) de aplicar a la Calculadora": "reçu(s) en attente d’application au Calculateur",
  "seleccionados": "sélectionné",
  "solicitada(s) pendiente(s) de recibir": "demandé en attente de réception",
  "y emitir el Recap. Se desvelarán los contactos mutuos bajo estricto acuerdo NDA.": "et publiez le récapitulatif. Les contacts mutuels seront divulgués dans le cadre d’un accord NDA strict.",
  "¡Copiado!": "Copié!",
  "· Margen:": "· Marge :",
  "África Occidental (WEST_AFRICA)": "Afrique de l'Ouest (WEST_AFRICA)",
  "ÓPTIMO": "OPTIMALE",
  "Órdenes Privadas del Bróker": "Ordres de courtiers privés",
  "— Escribir consignatario manual...": "— Rédiger le manuel du destinataire...",
  "— Firme —": "— Ferme —",
  "• NAVEGANDO": "• NAVIGATION",
  "← Volver a la lista": "← Retour à la liste",
  "← Volver a tabla Pipeline": "← Retour au Pipeline",
  "← Volver al Modo Armador": "← Revenir au mode propriétaire",
  "→ Firme": "→ Ferme",
  "→ Próxima Acción:": "→ Action suivante :",
  "↓ Aplicar SF a Calculadora": "↓ Appliquer SF à la calculatrice",
  "↻ Actualizar": "↻ Mise à jour",
  "⏳ Esperando Cotización Armador": "⏳ En attente du devis de l'armateur",
  "◄ POPA": "◄ ARRIÈRE",
  "⚠️ Una de las partes solicitó correcciones. Puedes pulsar \"Abrir y Redactar C/P en Editor GENCON 94\" para ajustar el contrato y reenviar versión.": "⚠️ Une des parties a demandé des corrections. Vous pouvez cliquer sur « Ouvrir et écrire C/P dans l'éditeur GENCON 94 » pour ajuster le contrat et renvoyer la version.",
  "✓ CERRADO · FIXED": "✓ FERMÉ · FIXE",
  "✓ Sin sanciones activas": "✓ Aucune sanction active",
  "✓ VIABLE [OK]": "✓ VIABLE [OK]",
  "✓ Verificado · Doble Ciego": "✓ Vérifié · Double aveugle",
  "📝 Abrir en Editor GENCON 94": "📝 Ouvrir dans l'Éditeur GENCON 94",
  "📧 Enviar C/P por Email al Armador": "📧 Envoyer C/P par Email à l'Armateur",
  "📧 Enviar C/P por Email al Cargador": "📧 Envoyer le C/P par Email à l'Affréteur",
  "🟢 Armador Cotizó · $": "🟢 Armateur cité · $",
  "ejemplo@empresa.com": "exemple@entreprise.com",
  "nombre@empresa.com": "exemple@entreprise.com",
  "example@company.com": "exemple@entreprise.com",
  "Tu contraseña de acceso": "Votre mot de passe d'accès",
  "Your access password": "Votre mot de passe d'accès",
  "Mínimo 6 caracteres": "Minimum 6 caractères",
  "Minimum 6 characters": "Minimum 6 caractères",
  "Tu nombre o razón social": "Votre nom ou raison sociale",
  "Your name or company": "Votre nom ou raison sociale",
  "Puerto de carga (POL)": "Port de chargement (POL)",
  "Puerto de descarga (POD)": "Port de déchargement (POD)",
  "Broker": "Courtier",
  "Bróker": "Courtier",
  "Demora": "Surestaries",
  "Demoras": "Surestaries",
  "Demora / Demurrage": "Surestaries",
  "Basado en estimación algorítmica (ref: pendiente)": "Basé sur estimation algorithmique (réf : en attente)",
  "Despacho": "Prime de célérité (Despatch)",
  "Despacho / Despatch": "Prime de célérité (Despatch)",
  "Calado": "Tirant d'eau",
  "Fletador": "Affréteur",
  "Cargador": "Affréteur",
  "Flete": "Fret",
  "Demurrage": "Surestaries",
  "Cargado": "En charge",
  "Fondeado": "Au mouillage",
  "Atracado": "À quai",
  "Bodega": "Cale",
  "Bodegas": "Cales",
  "Buque": "Navire",
  "Buques": "Navires",
  "Puerto de carga / descarga": "Port de chargement (POL) / Port de déchargement (POD)",
  "Plancha": "Staries (Laytime)",
  "Plancha / Laytime": "Staries (Laytime)",
  "Charter Party": "Charte-partie (C/P)",
  "Charter party": "Charte-partie (C/P)",
  "Búnker": "Soutes (Bunker)",
  "Expediente": "Dossier",
  "Expedientes": "Dossiers",
  "+ Publicar Nueva Carga": "+ Publier une Nouvelle Cargaison",
  "3. Solicitud de Carga (Opcional)": "3. Demande de Cargaison (Optionnel)",
  "Ajuste manual del flete final de cierre. Sincroniza en vivo el reporte estratégico, Fixture Recap y exportaciones PDF.": "Ajustement manuel du fret final de clôture. Synchronise en direct le rapport stratégique, le Fixture Recap et les exportations PDF.",
  "Mis Cargas & Respuestas": "Mes Cargaisons & Réponses",
  "📦 Mis Cargas & Respuestas": "📦 Mes Cargaisons & Réponses",
  "Método Descarga / POD Method:": "Méthode de Déchargement / Méthode POD :",
  "Método Descarga POD": "Méthode de Déchargement POD",
  "Pendientes": "En attente",
  "pendiente": "en attente",
  "Preparar Email / Fixture Recap": "Préparer Email / Fixture Recap",
  "Ver estado en Recap & Charter Party →": "Voir l'état dans Recap & Charter Party →",
  "Ir a 3. Recap & Charter Party →": "Aller à 3. Recap & Charter Party →",
  "El Armador emitirá el Fixture Recap oficial desde su portal; podrás revisarlo y confirmarlo en la pestaña 3. Recap & Charter Party.": "L'Armateur émettra le Fixture Recap officiel depuis son portail ; vous pourrez le réviser et le confirmer dans l'onglet 3. Recap & Charter Party.",
  "Revisar y Confirmar Fixture Recap →": "Réviser et Confirmer le Fixture Recap →",
  "Emitir y Enviar Fixture Recap →": "Émettre et Envoyer le Fixture Recap →",
  "Ver Fixture Recap Emitido →": "Voir le Fixture Recap Émis →",
  "Escribir email": "Écrire un email",
  "Publicar Carga": "Publier Cargaison",
  "Puerto de Descarga / Disch Port (POD)": "Port de Déchargement / Port Disch (POD)",
  "Puerto de Descarga / Discharge Port (POD):": "Port de Déchargement / Discharge Port (POD) :",
  "Puerto de Descarga / Unloading Port": "Port de Déchargement / Unloading Port",
  "SOLICITUDES DE CARGA & VETTING MADRE": "DEMANDES DE CARGAISON & VETTING MADRE",
  "Sin puerto de descarga seleccionado": "Aucun port de déchargement sélectionné",
  "← Volver a Mis Cargas": "← Revenir à Mes Cargaisons",
  "⚠️ El método de carga anterior es incompatible con la nueva categoría. Por favor, selecciona un equipamiento válido.": "⚠️ La méthode de chargement précédente est incompatible avec la nouvelle catégorie. Veuillez sélectionner un équipement valide.",
  "ARMADOR (Shipowner's P&L)": "ARMATEUR (P&L Armateur)",
  "Bulk Carrier": "Vraquier (Bulk Carrier)",
  "TCE objetivo": "TCE Cible",
  "Sin exposición ETS": "Sans exposition ETS",
  "Viaje + ETS + Ajustes": "Voyage + ETS + Ajustements",
  "Cons. Mar (t/d)": "Cons. Mer (t/j)",
  "Consumo Fondeo": "Consommation en rade",
  "Consumo Fondeo (t/d)": "Consommation en rade (t/j)",
  "BODEGA 1": "CALE 1",
  "BODEGA 2": "CALE 2",
  "BODEGA 3": "CALE 3",
  "BODEGA 4": "CALE 4",
  "Capesize": "Capesize",
  "Handysize": "Handysize",
  "Auto": "Auto",
  "✨ Auto": "✨ Auto",
  "Aéreo": "Aérien",
  "TCE Estimado Armador:": "TCE Estimé Armateur :",
  "Plancha POD": "Staries POD",
  "Presión Tank Top": "Pression Tank Top (Plafond de ballast)",
  "Cost-Plus Coaster": "Cost-Plus Coaster (Caboteur)",
  "ZONA SECA / ECA ACTIVA": "ZONE SECA / ECA ACTIVE",
  "Módulos Core": "Modules Core",
  "Módulos Core & Mercado": "Modules Core & Marché",
  "MESA BRÓKER": "BUREAU COURTIER",
  "MESA BROKER": "BUREAU COURTIER",
  "BROKER DESK": "BUREAU COURTIER",
  "Broker Desk": "Bureau Courtier",
  "Draft / Pending": "Brouillon / En attente",
  "Modo Técnico": "Mode Technique",
  "Contraer todos los módulos del Modo Técnico": "Réduire tous les modules du Mode Technique",
  "Ver todas →": "Tout voir →",
  "Carga Bruta por Izada (MT)": "Charge brute par levage (MT)",
  "CARGA BRUTA POR IZADA (MT)": "Charge brute par levage (MT)",
  "Big Bags (Minerales/Cemento)": "Big Bags (Minéraux/Ciment)",
  "Cemento, yeso, cal y clínker": "Ciment, gypse, chaux et clinker",
  "10 · Cemento, yeso, cal y clínker (25)": "10 · Ciment, gypse, chaux et clinker (25)",
  "ej. Panama, Spain, Germany": "ex. Panama, Espagne, Allemagne",
  "BLOQUEADO: SINCRONIZADO CON LAYCAN": "VERROUILLÉ : SYNCHRONISÉ AVEC LAYCAN",
  "Bloqueado: sincronizado con Laycan": "Verrouillé : synchronisé avec Laycan",
  "Selecciona POL/POD y pulsa Cargar desde Histórico para aplicar promedios internos.": "Sélectionnez POL/POD et cliquez sur Charger l'Historique pour appliquer les moyennes internes.",
  "CBAM Estimado (Importador):": "CBAM Estimé (Importateur) :",
  "Canal / Peaje:": "Canal / Péage :",
  "Snapshot Data Bridge sincronizado para BDI, TCE Spot y búnkers.": "Instantané DataBridge synchronisé pour BDI, TCE Spot et soutes.",
  "Incluye ETS, CAPEX, ajustes operativos. Misma base usada por Negociación.": "Inclut ETS, CAPEX et ajustements opérationnels. Même base utilisée en Négociation.",
  "PRECIO CARBONO UE (€/T)": "Prix du Carbone UE (€/t)",
  "Precio Carbono UE (€/t)": "Prix du Carbone UE (€/t)",
  "Consumo estándar de MGO únicamente para el uso de motores auxiliares (generadores/calderas) durante la estancia en puerto.": "Consommation standard de MGO uniquement pour les moteurs auxiliaires (générateurs/chaudières) durant l'escale au port.",

  // Broker Desk (BRK) Parte 2 & Vetting MADRE (OWN) additions
  "Por favor indique el email de la agencia consignataria": "Veuillez indiquer l'e-mail de l'agence consignataire",
  "NOTA COMERCIAL CIEGA (SIN DATOS DEL ARMADOR)": "NOTE COMMERCIALE À L'AVEUGLE (SANS DONNÉES ARMATEUR)",
  "Comisión Bruta": "Commission Brute",
  "ARMADOR & BUQUE NOMINADO": "ARMATEUR & NAVIRE NOMMÉ",
  "PENDIENTE CONFIRMACIÓN ARMADOR": "EN ATTENTE CONFIRMATION ARMATEUR",
  "ACCIONES OPERATIVAS": "ACTIONS OPÉRATIONNELLES",
  "Acciones Operativas": "Actions Opérationnelles",
  "COSTES PORTUARIOS / PDAS (ORIGEN & DESTINO)": "FRAIS PORTUAIRES / PDAS (ORIGINE & DESTINATION)",
  "Costes Portuarios / PDAs (Origen & Destino)": "Frais Portuaires / PDAs (Origine & Destination)",
  "Origen · POL": "Origine · POL",
  "Destino · POD": "Destination · POD",
  "Tramo de Carga (POL):": "Escale Chargement (POL) :",
  "+ Añadir PDA": "+ Ajouter PDA",
  "Reenviar Borrador al Armador": "Renvoyer le Projet à l'Armateur",
  "+ Iniciar Borrador de Recap para Armador": "+ Initier le Projet de Recap pour l'Armateur",
  "1. Parámetros de la Escala y Operación": "1. PARAMÈTRES DE L'ESCALE ET OPÉRATION",
  "3. PARTICULARES DEL BUQUE (Opcional, para PDA exacta)": "2. CARACTÉRISTIQUES DU NAVIRE (OPTIONNEL, POUR PDA EXACTE)",
  "2. PARTICULARES DEL BUQUE (Opcional, para PDA exacta)": "2. CARACTÉRISTIQUES DU NAVIRE (OPTIONNEL, POUR PDA EXACTE)",
  "Cuerpo del Mensaje (100% Editable)": "CORPS DU MESSAGE (100 % ÉDITABLE)",
  "Email copia:": "E-MAIL COPIE :",
  "BEAM (m)": "BEAM (m)",
  "Auditoría de Vetting MADRE · Zero-Leak": "Audit Vetting MADRE · Zero-Leak",
  "AUDITORÍA DE VETTING MADRE · ZERO-LEAK": "AUDIT VETTING MADRE · ZERO-LEAK",
  "Sincronizar Vetting Live (DataBridge)": "Synchroniser Vetting Live (DataBridge)",
  "Verificación de Identidad Corporativa (5 Pilares DataBridge)": "VÉRIFICATION D'IDENTITÉ CORPORATIVE (5 PILIERS DATABRIDGE)",
  "VERIFICACIÓN DE IDENTIDAD CORPORATIVA (5 PILARES DATABRIDGE)": "VÉRIFICATION D'IDENTITÉ CORPORATIVE (5 PILIERS DATABRIDGE)",
  "Nivel 2 (Auditado formal)": "Niveau 2 (Audité formel)",
  "Nivel 1 (Estándar)": "Niveau 1 (Standard)",
  "Nivel 0 (Sin Bóveda / Pendiente)": "Niveau 0 (Sans Coffre-fort / En attente)",
  "Pendiente de sincronización": "En attente de synchronisation",
  "Custodia Documental Zero-Leak": "Garde Documentaire Zero-Leak",
  "Entidad mercantil validada mediante Bóveda KYC DataBridge. Escrituras, balances y datos bancarios custodiados bajo confidencialidad estricta (Zero-Leak).": "Entité commerciale validée via le Coffre-fort KYC DataBridge. Statuts, bilans et coordonnées bancaires conservés sous stricte confidentialité (Zero-Leak).",
  "Acreditación de Mandato de Carga (Zero-Leak)": "ACCRÉDITATION DU MANDAT DE CARGAISON (ZERO-LEAK)",
  "ACREDITACIÓN DE MANDATO DE CARGA (ZERO-LEAK)": "ACCRÉDITATION DU MANDAT DE CARGAISON (ZERO-LEAK)",
  "VALIDADO POR BRÓKER": "VALIDÉ PAR COURTIER",
  "Validado por Bróker": "Validé par Courtier",
  "Verificado por Bróker": "Vérifié par Courtier",
  "HASH DE CUSTODIA:": "HASH DE GARDE :",
  "Hash de Custodia:": "Hash de Garde :",
  "ALCANCE OPERATIVO:": "PORTÉE OPÉRATIONNELLE :",
  "Alcance Operativo:": "Portée Opérationnelle :",
  "FECHA REGISTRO:": "DATE D'ENREGISTREMENT :",
  "Fecha Registro:": "Date d'Enregistrement :",
  "Recap Definitivo Finalizado · Documento Original Desbloqueado": "Recap Définitif Finalisé · Document Original Déverrouillé",
  "Ver / Descargar Mandato Original": "Voir / Télécharger le Mandat Original",
  "Parámetros de la Consulta Comercial": "PARAMÈTRES DE LA DEMANDE COMMERCIALE",
  "PARÁMETROS DE LA CONSULTA COMERCIAL": "PARAMÈTRES DE LA DEMANDE COMMERCIALE",
  "Buque de Flota Designado:": "NAVIRE DE FLOTTE DÉSIGNÉ :",
  "BUQUE DE FLOTA DESIGNADO:": "NAVIRE DE FLOTTE DÉSIGNÉ :",
  "Inmediato a Abierto": "Immédiat à Ouvert",
  "Inmediato - Abierto": "Immédiat - Ouvert",
  "Inmediato — Abierto": "Immédiat — Ouvert",
  "Carga de Cargador Verificado en SeaCharter · Canalizada por Bróker (Doble Ciego)": "Cargaison d'Affréteur Vérifié sur SeaCharter · Canalisée par Courtier (Double Aveugle)",
  "(100 = Óptimo, 0 = Riesgo Alto)": "(100 = Optimal, 0 = Risque Élevé)",
  "Alcance:": "Portée :",
  "Fecha:": "Date :",

  // Tarjetas del Radar POL (OWN y CHR)
  "Prompt en POL": "Prompt au POL",
  "CRM SIN EMAIL": "CRM SANS E-MAIL",
  "SIN VINCULAR": "NON LIÉ",
  "DISTANCIA POL": "DISTANCE POL",
  "Distancia POL": "Distance POL",
  "LASTRE ESTIMADO": "LEST ESTIMÉ",
  "Lastre Estimado": "Lest Estimé",
  "CALADO ACTUAL": "TIRANT D'EAU ACTUEL",
  "Calado Actual": "Tirant d'eau Actuel",
  "CALADO MÁX": "TIRANT D'EAU MAX",
  "Calado Máx": "Tirant d'eau Max",
  "ARMADOR / GESTOR": "ARMATEUR / GESTIONNAIRE",
  "Destino AIS:": "Destination AIS :",
  "Carga parcial (est.)": "Charge partielle (est.)",
  "En lastre (est. AIS)": "Sur lest (est. AIS)",
  "Datos de Contacto": "Coordonnées",
  "Consulta buques verificados disponibles en torno al puerto de carga sin exposición de datos privados.": "Consultez les navires vérifiés disponibles autour du port de chargement sans exposition de données privées.",
  "CANDIDATOS DETECTADOS": "CANDIDATS DÉTECTÉS",
  "LISTOS EN RED SEACHARTER": "PRÊTS SUR RÉSEAU SEACHARTER",
  "EN LASTRE (EST. AIS)": "SUR LEST (EST. AIS)",
  "FONDEADOS EN ZONA": "EN RADE DANS LA ZONE",
  "Mercado AIS": "Marché AIS",
  "Red Directa SeaCharter": "Réseau Direct SeaCharter",
  "Ver Ficha Técnica": "Voir Fiche Technique",
  "Solicitar Cotización": "Demander une Cotation",

  // Checklist de Contratación & Toma de Decisión — Cargador (CHR)
  "CHECKLIST DE CONTRATACIÓN & TOMA DE DECISIÓN — CARGADOR": "CHECKLIST D'AFFRÈTEMENT & PRISE DE DÉCISION — AFFRÉTEUR",
  "Checklist de Contratación & Toma de Decisión — Cargador": "CHECKLIST D'AFFRÈTEMENT & PRISE DE DÉCISION — AFFRÉTEUR",
  "Minerales y Construcción": "Minéraux et Construction",
  "Checklist de Contratación del Cargador (6 Controles)": "Checklist d'Affrètement de l'Affréteur (6 Contrôles)",
  "Validación de mercancía, ruta, flete comercial y condiciones de fletamento": "Validation de la marchandise, route, fret commercial et conditions d'affrètement",
  "Mercancía & Volumen (MT)": "Marchandise & Volume (MT)",
  "Ruta POL / POD & Distancia": "Route POL / POD & Distance",
  "POL / POD y distancia no seleccionados": "POL / POD et distance non sélectionnés",
  "Aptitud en Terminales (Calado & Capacidad)": "Aptitude aux Terminaux (Tirant d'eau & Capacité)",
  "APTITUD EN TERMINALES (CALADO & CAPACIDAD)": "APTITUDE AUX TERMINAUX (TIRANT D'EAU & CAPACITÉ)",
  "Pendiente de definir calado o capacidad DWT": "Tirant d'eau ou capacité DWT en attente",
  "Ventana Laycan & Ritmos de Estiba": "Fenêtre Laycan & Cadences de Manutention",
  "Tarifa de Flete Comercial": "Taux de Fret Commercial",
  "Cláusula de Demurrage": "Clause de Surestaries (Demurrage)",
  "Resumen de Decisión (Enfoque Cargador)": "Résumé de Décision (Approche Affréteur)",
  "Flete unitario comercial, desembolso total y mitigación de riesgos": "Fret unitaire commercial, débours total et atténuation des risques",
  "FLETE UNITARIO (COSTE/MT)": "FRET UNITAIRE (COÛT/MT)",
  "Base pendiente": "Base en attente",
  "DESEMBOLSO TOTAL DE FLETE": "DÉBOURS TOTAL DE FRET",
  "Volumen de carga pendiente": "Volume de cargaison en attente",
  "ESTANCIA PORTUARIA (LAYTIME)": "SÉJOUR PORTUAIRE (STARIES)",
  "TARIFA DE DEMURRAGE & TRÁNSITO": "TAUX DE SURESTARIES & TRANSIT",
  "EXPOSICIÓN A DEMORAS EN PUERTO": "EXPOSITION AUX RETARDS AU PORT",
  "Calados en POL y POD admisibles. Tonelaje compatible con terminales operativas.": "Tirants d'eau au POL et POD admissibles. Tonnage compatible avec les terminaux opérationnels.",
  "CALENDARIO LAYCAN & CLIMA EN NAVEGACIÓN": "CALENDRIER LAYCAN & MÉTÉO EN NAVIGATION",

  // Stepper Étape 4/6 en Broker Desk (BRK) y falsos amigos
  "Mandato de Carga": "Mandat de Cargaison",
  "Mandato de carga adjunto · Pendiente de validación": "Mandat de cargaison joint · En attente de validation",
  "Cotizado": "Coté",
  "Oferta Aceptada · Bóveda NDA": "Offre Acceptée · Coffre-fort NDA",
  "Confirmar NDA, identificarse e iniciar borrador de Recap": "Confirmer le NDA, s'identifier et initier le projet de Recap",
  "Aceptada · Pendiente NDA": "Acceptée · En attente NDA",
  "Cliente aceptó propuesta comercial · Pendiente de desbloquear NDA": "Le client a accepté la proposition commerciale · En attente de déverrouillage NDA",
  "En Proceso": "En Cours",
  "Formalización de recap y verificación de C/P en curso": "Formalisation du recap et vérification de C/P en cours",

  // Modal Publicar Carga (CHR) & Ficha Técnica Ciega
  "Publicar Requerimiento de Carga": "Publier un Besoin de Cargaison",
  "PUBLICAR REQUERIMIENTO DE CARGA": "PUBLIER UN BESOIN DE CARGAISON",
  "Canal de Distribución / Destinatarios *": "Canal de Distribution / Destinataires *",
  "CANAL DE DISTRIBUCIÓN / DESTINATARIOS *": "CANAL DE DISTRIBUTION / DESTINATAIRES *",
  "Mercado Completo: Armadores y Brókers": "Marché Complet : Armateurs et Courtiers",
  "Solo Armadores Directos": "Armateurs Directs Uniquement",
  "Solo Brókers Verificados": "Courtiers Vérifiés Uniquement",
  "POSICIÓN Y ESTADO OPERATIVO": "POSITION ET STATUT OPÉRATIONNEL",
  "Posición y Estado Operativo": "Position et Statut Opérationnel",
  "Calado actual AIS / Máx": "Tirant d'eau actuel AIS / Max",
  "DIMENSIONES DE MUELLE (APROX.)": "DIMENSIONS À QUAI (APPROX.)",
  "Dimensiones de Muelle (Aprox.)": "Dimensions à Quai (Approx.)",
  "Dimensiones de Muelle (aprox.)": "Dimensions à Quai (Approx.)",
  "Eslora aprox. (LOA)": "Longueur approx. (LOA)",
  "Manga aprox. (Beam)": "Largeur approx. (Beam)",
  "EQUIPO Y CAPACIDAD DE CARGA": "ÉQUIPEMENT ET CAPACITÉ DE CARGAISON",
  "Equipo y Capacidad de Carga": "Équipement et Capacité de Cargaison",
  "Grúas / Gear": "Grues / Gear",
  "Bodegas / Escotillas": "Cales / Écoutilles",
  "Capacidad Grain aprox.": "Capacité Grain approx.",
  "Capacidad Bale aprox.": "Capacité Bale approx.",
  "Consultar en oferta": "Consulter sur offre",
  "PERFIL DE SEGURO Y VETTING": "PROFIL D'ASSURANCE ET VETTING",
  "Perfil de Seguro y Vetting": "Profil d'Assurance et Vetting",
  "Tramo de Edad": "Tranche d'Âge",
  "Clasificación": "Classification",
  "Por confirmar": "À confirmer",
  "El nombre del buque, matrícula oficial, pabellón y datos de contacto del armador permanecen protegidos y se revelan únicamente tras la aceptación mutua de la cotización (Double Opt-In).": "Le nom du navire, l'immatriculation officielle, le pavillon et les coordonnées de l'armateur restent protégés et ne sont révélés qu'après acceptation mutuelle de la cotation (Double Opt-In).",
  "Solicitar Cotización para este Buque": "Demander une Cotation pour ce Navire",
  "Confirmo que esta es una Carga Activa en firme (no un tanteo de precio) *": "Je confirme qu'il s'agit d'une cargaison active ferme (pas d'une estimation de prix) *"
};

export const DYNAMIC_FR_PATTERNS = [
  // Modal Ficha Técnica Ciega (CHR)
  {
    regex: /^([^\w\s]*\s*)Carga parcial \(est\.\)$/i,
    replace: '$1Charge partielle (est.)'
  },
  {
    regex: /^([<>≤≥]?\s*\d+(?:\s*[-–]\s*\d+)?)\s*años$/i,
    replace: '$1 ans'
  },
  // Tarjetas del Radar POL (OWN y CHR)
  {
    regex: /^BUQUE VERIFICADO\s*#(\d+)$/i,
    replace: (_m, n) => `NAVIRE VÉRIFIÉ #${n}`
  },
  {
    regex: /^Mostrando buques ordenados por proximidad al POL\s*\((\d+)\)$/i,
    replace: (_m, count) => `Affichage des navires triés par proximité au POL (${count})`
  },
  {
    regex: /^(?:ESTADO|STATUT):\s*EN_CARTERA$/i,
    replace: 'STATUT : EN PORTEFEUILLE'
  },
  {
    regex: /^EN_CARTERA$/i,
    replace: 'EN PORTEFEUILLE'
  },

  // Checklist de Contratación & Toma de Decisión — Cargador (CHR)
  {
    regex: /^(.+?)\s*\(Volumen pendiente\)$/i,
    replace: (_m, cargo) => `${translateCapturedFragment(cargo)} (Volume en attente)`
  },
  {
    regex: /^Carga:\s*(.+?)\s*MT\/d\s*·\s*Desc:\s*(.+?)\s*MT\/d(\s*·\s*Fecha Laycan pendiente)?$/i,
    replace: (_m, loadRate, dischRate, opt) => `Charg. : ${loadRate} MT/j · Déch. : ${dischRate} MT/j${opt ? ' · Date Laycan en attente' : ''}`
  },
  {
    regex: /^Tarifa comercial pendiente de cotizar\s*\((.+?)\)$/i,
    replace: (_m, detail) => `Taux commercial en attente de cotation (${detail})`
  },
  {
    regex: /^Tarifa de demora no estipulada\s*\((.+?)\/d(?:í|i)a\)$/i,
    replace: (_m, rate) => `Taux de surestaries non stipulé (${rate}/j)`
  },
  {
    regex: /^([\d.,]+)\s*d(?:í|i)as navegación\s*\(([\d.,]+)\s*NM\)$/i,
    replace: (_m, days, nm) => `${days} jours navigation (${nm} NM)`
  },
  {
    regex: /^Sin alertas críticas de congestión portuaria\.\s*Cláusula de demora estipulada en\s*(.+?)\/d(?:í|i)a\.?$/i,
    replace: (_m, rate) => `Aucune alerte critique de congestion portuaire. Clause de surestaries stipulée à ${rate}/j.`
  },
  {
    regex: /^Ventana Laycan:\s*Pendiente de fijar\s*·\s*Colchón meteorológico:\s*([\d.,]+)\s*d(?:í|i)as sin retraso meteorológico previsto\.?$/i,
    replace: (_m, days) => `Fenêtre Laycan : En attente de fixation · Marge météorologique : ${days} jours sans retard météo prévu.`
  },
  // Bloque 2: Deadfreight commercial risk warning in H18
  {
    regex: /^La capacidad de estiba cargable\s*\(([\d.,]+)\s*MT\)\s*queda\s*([\d.,]+)\s*MT\s*\(([\d.,]+)%\)\s*por debajo del objetivo contractual\s*\(([\d.,]+)\s*MT\)\.?$/i,
    replace: (_m, cap, diff, pct, target) => `La capacité d'arrimage chargeable (${cap} MT) reste ${diff} MT (${pct}%) en dessous de l'objectif contractuel (${target} MT).`
  },
  // Bloque 2: Date localization (04 June 2026 -> 04 juin 2026)
  {
    regex: /^(\d{1,2})\s+(January|February|March|April|May|June|July|August|September|October|November|December)\s+(\d{4})$/i,
    replace: (_m, day, month, year) => {
      const months = {
        january: 'janvier', february: 'février', march: 'mars', april: 'avril', may: 'mai', june: 'juin',
        july: 'juillet', august: 'août', september: 'septembre', october: 'octobre', november: 'novembre', december: 'décembre'
      };
      return `${day} ${months[month.toLowerCase()] || month} ${year}`;
    }
  },
  {
    regex: /^(\d{1,2})\s+(Enero|Febrero|Marzo|Abril|Mayo|Junio|Julio|Agosto|Septiembre|Octubre|Noviembre|Diciembre)\s+(\d{4})$/i,
    replace: (_m, day, month, year) => {
      const monthsEs = {
        enero: 'janvier', febrero: 'février', marzo: 'mars', abril: 'avril', mayo: 'mai', junio: 'juin',
        julio: 'juillet', agosto: 'août', septiembre: 'septembre', octubre: 'octobre', noviembre: 'novembre', diciembre: 'décembre'
      };
      return `${day} ${monthsEs[month.toLowerCase()] || month} ${year}`;
    }
  },
  // Bloque 2: Tracking and Density Credit Consumption Counters
  {
    regex: /^([^\w\s]*\s*)([\d.,]+)(?:\s*\/\s*([\d.,]+))?\s+créditos consumidos$/i,
    replace: (_m, prefix, used, limit) => limit ? `${prefix}${used} / ${limit} crédits consommés` : `${prefix}${used} crédits consommés`
  },
  {
    regex: /^([\d.,]+)\s+consumidos de\s+([\d.,]+)(?:\s*·\s*periodo\s*(.+))?$/i,
    replace: (_m, used, limit, period) => `${used} consommés sur ${limit}${period ? ` · période ${period.trim() === 'actual' ? 'actuelle' : period.trim()}` : ''}`
  },
  // Bloque 2: AIS detected origin breakdown and taxonomy counters
  {
    regex: /^(\d+)\s+buques?\s*\(([\d.,]+[kK]?\s*MT)\)$/i,
    replace: (_m, count, weight) => `${count} ${Number(count) === 1 ? 'navire' : 'navires'} (${weight})`
  },
  {
    regex: /^(\d+)\s+buques?$/i,
    replace: (_m, count) => `${count} ${Number(count) === 1 ? 'navire' : 'navires'}`
  },
  {
    regex: /^Other\s*\(En puerto\)$/i,
    replace: 'Autre (Au port)'
  },
  // Bloque 2: Editor GENCON Definitions & Strategic Comparison
  {
    regex: /^FIO \(Free In and Out\):\s*Libre de gastos de carga\/descarga para el armador\. El fletador asume el costo en muelle\.?$/i,
    replace: "FIO (Free In and Out) : Libre de frais de chargement/déchargement pour l'armateur. L'affréteur assume les coûts à quai."
  },
  {
    regex: /^FIOS \(Free In, Out and Stowed\):\s*FIO más los costos de estiba \(colocación segura\) a cargo del fletador\. Común en Bulk Carriers\.?$/i,
    replace: "FIOS (Free In, Out and Stowed) : FIO plus frais d'arrimage (saisie et calage) à la charge de l'affréteur. Courant pour les vraquiers (Bulk Carriers)."
  },
  {
    regex: /^FHEX \(Fridays and Holidays Excluded\):\s*Viernes y festivos excluidos \(se aplica en puertos de países islámicos\)\.?$/i,
    replace: "FHEX (Fridays and Holidays Excluded) : Vendredis et jours fériés exclus (s'applique aux ports des pays musulmans)."
  },
  {
    regex: /^SHEX \(Sundays and Holidays Excluded\):\s*Domingos y festivos excluidos del cómputo del tiempo \(no restan días permitidos al fletador\)\.?$/i,
    replace: "SHEX (Sundays and Holidays Excluded) : Dimanches et jours fériés exclus du décompte des staries (ne déduisent pas les jours alloués à l'affréteur)."
  },
  {
    regex: /^WIPON \(Whether In Port Or Not\):\s*Esté o no en el puerto\. El tiempo cuenta aunque fondee fuera de los límites legales del puerto\.?$/i,
    replace: "WIPON (Whether In Port Or Not) : Qu'il soit ou non dans le port. Le temps compte même si le navire est au mouillage hors des limites légales du port."
  },
  {
    regex: /^Estrategia justa:\s*(.+)$/i,
    replace: (_m, rec) => `Stratégie équitable : ${rec}`
  },
// Diagnóstico 360°:
  {
    regex: /^La diferencia entre armador\s*\((.+?)\)\s*y fletador\s*\((.+?)\)\s*es de\s+(.+?)\.\s*Para no perder la operación, negociar ritmos de carga\/descarga o términos de laytime en el simulador\.?$/i,
    replace: (_m, p1, p2, p3) => `La différence entre armateur (${p1}) et affréteur (${p2}) est de ${p3}. Pour ne pas perdre l'opération, négocier les cadences de chargement/déchargement ou les termes de staries (laytime) dans le simulateur.`
  },

  // Compatibility (barra de disponibilidad en un solo nodo o partido):
  {
    regex: /^([^\w\s]*\s*)Disponibilidad operativa:\s*([^\w\s]*\s*)(\d+)\s+en lastre\s*·\s*([^\w\s]*\s*)(\d+)\s+con apertura estimada\s*·\s*Laycan\s+(.+)$/i,
    replace: (_m, p1, p2, p3, p4, p5, p6) => `${p1}Disponibilité opérationnelle : ${p2}${p3} en lest · ${p4}${p5} avec ouverture estimée · Laycan ${p6}`
  },
  {
    regex: /^([^\w\s]*\s*)SELECCIONADO$/i,
    replace: (_m, p1) => `${p1}SÉLECTIONNÉ`
  },

  // Ficha Técnica Portuaria (Hija 16 v2.0):
  {
    regex: /^Fuente:\s*(.+?)\s*·\s*Confianza:\s*(.+)$/i,
    replace: (_m, p1, p2) => `Source : ${p1} · Confiance : ${p2}`
  },
  {
    regex: /^Fuente:\s*(.+)$/i,
    replace: (_m, p1) => `Source : ${p1}`
  },
  {
    regex: /^Verificado:\s*(.+)$/i,
    replace: (_m, p1) => `Vérifié : ${p1}`
  },
  {
    regex: /^CUMPLIMIENTO Y SANCIONES\s*\((.+)\)$/i,
    replace: (_m, p1) => `CONFORMITÉ ET SANCTIONS (${p1})`
  },
  {
    regex: /^(.+?)\s*·\s*Sin ventana$/i,
    replace: (_m, p1) => `${p1} · Sans fenêtre`
  },
  {
    regex: /^DÁRSENAS Y TERMINALES\s*\((\d+)\)$/i,
    replace: (_m, p1) => `BASSINS ET TERMINAUX (${p1})`
  },
  {
    regex: /^Aplicar\s*\((.+)\)$/i,
    replace: (_m, p1) => `Appliquer (${p1})`
  },
  // Compatibility, Tracking, Density Dashboard y Editor:
  // ^Zona\s+(.+?)\s*\(Filtro Estricto: solo buques mercantes con IMO\)$
  {
    regex: /^Zona\s+(.+?)\s*\(Filtro Estricto: solo buques mercantes con IMO\)$/i,
    replace: (_m, zone) => `Zone ${zone} (Filtre Strict : navires de commerce avec IMO uniquement)`
  },
  // ^(\d+)\s+MERCANTES$
  {
    regex: /^(\d+)\s+MERCANTES$/i,
    replace: (_m, count) => `${count} NAVIRES DE COMMERCE`
  },
  // ^([^\w\s]*\s*)(\d+)\s+en lastre$
  {
    regex: /^([^\w\s]*\s*)(\d+)\s+en lastre$/i,
    replace: (_m, prefix, count) => `${prefix}${count} en lest`
  },
  // ^([^\w\s]*\s*)(\d+)\s+con apertura estimada\s*[·-]\s*Laycan\s+(.+)$
  {
    regex: /^([^\w\s]*\s*)(\d+)\s+con apertura estimada\s*[·-]\s*Laycan\s+(.+)$/i,
    replace: (_m, prefix, count, laycan) => `${prefix}${count} avec ouverture estimée · Laycan ${laycan}`
  },
  // ^([^\w\s]*\s*)CARGADO\s*\((.+)\)$
  {
    regex: /^([^\w\s]*\s*)CARGADO\s*\((.+)\)$/i,
    replace: (_m, prefix, detail) => `${prefix}EN CHARGE (${detail})`
  },
  // ^PART-CARGO / EXCESO DWT (...)
  {
    regex: /^PART-CARGO\s*\/\s*EXCESO DWT\s*\((.+)\)$/i,
    replace: (_m, detail) => `PART-CARGO / EXCÈS DWT (${detail})`
  },
  // ^LOTE FRACCIONADO / DWT INFERIOR (...)
  {
    regex: /^LOTE FRACCIONADO\s*\/\s*DWT INFERIOR\s*\((.+)\)$/i,
    replace: (_m, detail) => `LOT FRACTIONNÉ / DWT INFÉRIEUR (${detail})`
  },
  // ^([\d.,]+\s*NM)\s+DE POL$
  {
    regex: /^([\d.,]+\s*NM)\s+DE POL$/i,
    replace: (_m, dist) => `${dist} DE POL`
  },
  // ^([^\w\s]*\s*)Navegando hacia zona\s*\((.+)\)$
  {
    regex: /^([^\w\s]*\s*)Navegando hacia zona\s*\((.+)\)$/i,
    replace: (_m, prefix, zone) => `${prefix}En route vers la zone (${zone})`
  },
  // ^DWT\s+(.+?)\s+evaluado para lote de ...
  {
    regex: /^DWT\s+(.+?)\s+evaluado para lote de\s+(.+?);\s*calado\s+(.+?)\s+admisible;\s*posición a\s+(.+?)\s+de POL\.?$/i,
    replace: (_m, dwt, parcel, draft, pos) => `DWT ${dwt} évalué pour lot de ${parcel} ; tirant d'eau ${draft} admissible ; position à ${pos} de POL.`
  },
  // ^Justificación Técnica: ...
  {
    regex: /^Justificación Técnica:\s*DWT\s+(.+?)\s+evaluado para lote de\s+(.+?);\s*calado\s+(.+?)\s+admisible;\s*posición a\s+(.+?)\s+de POL\.?$/i,
    replace: (_m, dwt, parcel, draft, pos) => `Justification Technique : DWT ${dwt} évalué pour lot de ${parcel} ; tirant d'eau ${draft} admissible ; position à ${pos} de POL.`
  },
  // ^DWT ... y calado ... admitido en ... y ...
  {
    regex: /^DWT\s+(.+?)\s+y calado\s+(.+?)\s+admitido en\s+(.+?)\s+y\s+(.+?)\.?$/i,
    replace: (_m, dwt, draft, p1, p2) => `DWT ${dwt} et tirant d'eau ${draft} admis à ${p1} et ${p2}.`
  },
  // ^En rada/aproximación a ... listo para ventana ...
  {
    regex: /^En rada\/aproximación a\s+(.+?)\s+listo para ventana\s+(.+?)\.?$/i,
    replace: (_m, port, win) => `Au mouillage/en approche de ${port} prêt pour la fenêtre ${win}.`
  },
  // ^(.+?)\s+óptimo para\s+(.+?)\s+con ritmo\s+(.+?)\.?$
  {
    regex: /^(.+?)\s+óptimo para\s+(.+?)\s+con ritmo\s+(.+?)\.?$/i,
    replace: (_m, item, purpose, rate) => `${item} optimal pour ${purpose} avec une cadence de ${rate}.`
  },
  // ^([^\w\s]*\s*)(\d+\s*\/\s*\d+)\s+créditos consumidos$
  {
    regex: /^([^\w\s]*\s*)(\d+\s*\/\s*\d+)\s+créditos consumidos$/i,
    replace: (_m, prefix, credits) => `${prefix}${credits} crédits consommés`
  },
  // ^(\d+)\s+en radio local\s*\|\s*(\d+)\s+globales en tránsito$
  {
    regex: /^(\d+)\s+en radio local\s*\|\s*(\d+)\s+globales en tránsito$/i,
    replace: (_m, local, global) => `${local} dans le rayon local | ${global} mondiaux en transit`
  },
  // ^(\d+)\s+Categoría(s)?\s+Seleccionada(s)?$
  {
    regex: /^(\d+)\s+Categoría(?:s)?\s+Seleccionada(?:s)?$/i,
    replace: (_m, count) => `${count} ${Number(count) === 1 ? 'Catégorie Sélectionnée' : 'Catégories Sélectionnées'}`
  },
  // ^(\d+)\s+BUQUES$
  {
    regex: /^(\d+)\s+BUQUES$/i,
    replace: (_m, count) => `${count} NAVIRES`
  },
  // ^(\d+)\s+Buques Detectados\s*\((\d+)\s+en radio local\s*\|\s*(\d+)\s+globales en tránsito\)$
  {
    regex: /^(\d+)\s+Buques Detectados\s*\((\d+)\s+en radio local\s*\|\s*(\d+)\s+globales en tránsito\)$/i,
    replace: (_m, total, local, global) => `${total} Navires Détectés (${local} dans le rayon local | ${global} mondiaux en transit)`
  },
  // ^Última actualización:\s*(.+)$
  {
    regex: /^Última actualización:\s*(.+)$/i,
    replace: (_m, time) => `Dernière mise à jour : ${time}`
  },
  // ^En Tránsito\s*\((.+)\)$
  {
    regex: /^En Tránsito\s*\((.+)\)$/i,
    replace: (_m, detail) => `En Transit (${detail})`
  },
  // ^(\d+)\s+buques?\s*\((.+)\)$
  {
    regex: /^(\d+)\s+buques?\s*\((.+)\)$/i,
    replace: (_m, count, details) => `${count} ${Number(count) === 1 ? 'navire' : 'navires'} (${details})`
  },
  // ^Protege caja y traslada riesgos operativos del viaje de ... al fletador.
  {
    regex: /^Protege caja y traslada riesgos operativos del viaje de\s+(.+?)\s+al fletador\.?$/i,
    replace: (_m, cargo) => `Protège la trésorerie et transfère les risques opérationnels du voyage de ${cargo} à l'affréteur.`
  },
  // DSS:
  // ^Ritmos de carga ... y descarga ... optimizados ...
  {
    regex: /^Ritmos de carga\s*\((.+?)\)\s*y descarga\s*\((.+?)\)\s*optimizados\.\s*Se sugiere fijar bajo términos\s+(.+?)\s+con plancha\s+(.+?)\.?$/i,
    replace: (_m, loadRate, dischRate, terms, laytime) => `Cadences de chargement (${loadRate}) et déchargement (${dischRate}) optimisées. Suggéré de fixer sous termes ${terms} avec staries ${laytime}.`
  },
  // ^([^\w\s]*\s*)Validar Términos\s+(.+)$
  {
    regex: /^([^\w\s]*\s*)Validar Términos\s+(.+)$/i,
    replace: (_m, prefix, terms) => `${prefix}Valider les Termes ${terms}`
  },
  // ^([^\w\s]*\s*)Diagnóstico\s+360[°º]$ ➔ $1360° Diagnostics
  {
    regex: /^([^\w\s]*\s*)Diagnóstico\s+360[°º]$/i,
    replace: (_m, prefix) => `${prefix}Diagnostic 360°`
  },
  // ^Editar Mód.\s*(\d+)\s*→$ ➔ Modifier Mód. $1 →
  {
    regex: /^Editar Mód\.\s*(\d+)\s*→$/i,
    replace: (_m, mod) => `Modifier Mód. ${mod} →`
  },
  // ^Simular Mód.\s*(\d+)\s*→$ ➔ Simuler Mód. $1 →
  {
    regex: /^Simular Mód\.\s*(\d+)\s*→$/i,
    replace: (_m, mod) => `Simuler Mód. ${mod} →`
  },
  // ^Ajustar Mód.\s*(\d+)\s*→$ ➔ Ajuster Mód. $1 →
  {
    regex: /^Ajustar Mód\.\s*(\d+)\s*→$/i,
    replace: (_m, mod) => `Ajuster Mód. ${mod} →`
  },
  // ^El calado del buque ... supera el límite máximo ...
  {
    regex: /^El calado del buque\s*\((.+?)\)\s*supera el límite máximo permitido en puerto\s*\((.+?)\)\.\s*Corregir en Módulo (\d+) o recortar carga en Módulo (\d+)\.?$/i,
    replace: (_m, dVessel, dPort, m1, m2) => `Le tirant d'eau du navire (${dVessel}) dépasse la limite maximale autorisée au port (${dPort}). Corriger dans le Module ${m1} ou réduire la cargaison dans le Module ${m2}.`
  },
  // ^Brecha estrecha en zona de cierre directo\s*\((.+?)\)$
  {
    regex: /^Brecha estrecha en zona de cierre directo\s*\((.+?)\)$/i,
    replace: (_m, detail) => `Écart étroit en zone de clôture directe (${detail})`
  },
  // ^La brecha entre armador ... y fletador ...
  {
    regex: /^La brecha entre armador\s*\((.+?)\)\s*y fletador\s*\((.+?)\)\s*es de solo\s+(.+?)\.\s*Se recomienda proponer punto medio \(split\) en\s+(.+?)\s+para firmar el fixture\.?$/i,
    replace: (_m, own, chr, gap, split) => `L'écart entre armateur (${own}) et affréteur (${chr}) est de seulement ${gap}. Recommandation de proposer un point médian (split) à ${split} pour signer le fixture.`
  },
  // ^Restricción "..." detectada. ...
  {
    regex: /^Restricción "(.+?)" detectada\.\s*Puede provocar retrasos de practicaje o atraque condicionado a marea\.\s*Revisar márgenes de tiempo en Módulo (\d+) y cláusula (.+?) en Módulo (\d+)\.?$/i,
    replace: (_m, r, modTime, clause, modClause) => `Restriction "${translateCapturedFragment(r)}" détectée. Peut provoquer des retards de pilotage ou un accostage dépendant de la marée. Vérifier les marges de temps dans le Module ${modTime} et la clause ${clause} dans le Module ${modClause}.`
  },
  // ^Ventana de marea · Agua dulce/salobre ...
  {
    regex: /^Ventana de marea\s*·\s*Agua dulce\/salobre\s*(.+)$/i,
    replace: (_m, detail) => `Fenêtre de marée · Eau douce/saumâtre ${detail}`
  },
  // ^(\d+)\s+buques?$ ➔ $1 vessel(s) (singular/plural)
  {
    regex: /^(\d+)\s+buques?$/i,
    replace: (_m, count) => `${count} ${Number(count) === 1 ? 'navire' : 'navires'}`
  },
  // ^Laycan en\s+(.+)$ ➔ Laycan in $1
  {
    regex: /^Laycan en\s+(.+)$/i,
    replace: (_m, detail) => `Laycan dans ${detail.replace(/\s*d(?:ías)?\b/gi, ' j')}`
  },
  // ^([^\w\s]*\s*)Motor de Recomendaciones Comerciales (Algoritmo DSS)$
  {
    regex: /^([^\w\s]*\s*)Motor de Recomendaciones Comerciales \(Algoritmo DSS\)$/i,
    replace: (_m, prefix) => `${prefix}Moteur de Recommandations Commerciales (Algorithme DSS)`
  },
  // ^([^\w\s]*\s*)Distribución de Tiempo Operativo (Puerto vs Navegación)$
  {
    regex: /^([^\w\s]*\s*)Distribución de Tiempo Operativo \(Puerto vs Navegación\)$/i,
    replace: (_m, prefix) => `${prefix}Répartition du Temps Opérationnel (Port vs Navigation)`
  },
  // ^([^\w\s]*\s*)Seguimiento de ETA y Avisos N.O.R.$
  {
    regex: /^([^\w\s]*\s*)Seguimiento de ETA y Avisos N\.O\.R\.$/i,
    replace: (_m, prefix) => `${prefix}Suivi de l'ETA et Avis N.O.R.`
  },
  // ^([^\w\s]*\s*)Confirmar ETA y N.O.R.$
  {
    regex: /^([^\w\s]*\s*)Confirmar ETA y N\.O\.R\.$/i,
    replace: (_m, prefix) => `${prefix}Confirmer ETA et N.O.R.`
  },
  // ^([^\w\s]*\s*)Validar Términos FIOST / SHINC$
  {
    regex: /^([^\w\s]*\s*)Validar Términos FIOST \/ SHINC$/i,
    replace: (_m, prefix) => `${prefix}Valider les Termes FIOST / SHINC`
  },
  // ^([^\w\s]*\s*)Aumentar Ritmo bajo FIOST / SSHINC$
  {
    regex: /^([^\w\s]*\s*)Aumentar Ritmo bajo FIOST \/ SSHINC$/i,
    replace: (_m, prefix) => `${prefix}Augmenter la Cadence sous FIOST / SSHINC`
  },
  // ^([^\w\s]*\s*)Firmar C/P (Charter Party)$
  {
    regex: /^([^\w\s]*\s*)Firmar C\/P \(Charter Party\)$/i,
    replace: (_m, prefix) => `${prefix}Signer C/P (Charte-partie)`
  },
  // ^([^\w\s]*\s*)Firmar CP (Charter Party)$
  {
    regex: /^([^\w\s]*\s*)Firmar CP \(Charter Party\)$/i,
    replace: (_m, prefix) => `${prefix}Signer C/P (Charte-partie)`
  },
  // ^([^\w\s]*\s*)Atención:$
  {
    regex: /^([^\w\s]*\s*)Atención:$/i,
    replace: (_m, prefix) => `${prefix}Attention :`
  },
  // /^(?:Atención:\s*)?Exposición portuaria elevada\s*\(([\d.,]+%)\)\.\s*El buque pasa más tiempo en puerto que navegando, aumentando cost[eo]s operativos y riesgo de congestión\.?$/i
  {
    regex: /^(Atención:\s*)?Exposición portuaria elevada\s*\(([\d.,]+%)\)\.\s*El buque pasa más tiempo en puerto que navegando, aumentando cost[eo]s operativos y riesgo de congestión\.?$/i,
    replace: (_m, hasAtencion, pct) => hasAtencion
      ? `Attention : Exposition portuaire élevée (${pct}). Le navire passe plus de temps au port qu'en navigation, augmentant les coûts d'exploitation (OPEX) et le risque de congestion.`
      : `Exposition portuaire élevée (${pct}). Le navire passe plus de temps au port qu'en navigation, augmentant les coûts d'exploitation (OPEX) et le risque de congestion.`
  },
  // ^Atención:\s*Exposición portuaria elevada\s*\((.+?)\)\.\s*(.+)$
  {
    regex: /^Atención:\s*Exposición portuaria elevada\s*\((.+?)\)\.\s*(.+)$/i,
    replace: (_m, p1, p2) => `Attention : Exposition portuaire élevée (${p1}). ${p2}`
  },
  // ^Espera estimada:\s*(.+)$ ➔ Estimated wait: $1
  {
    regex: /^Espera estimada:\s*(.+)$/i,
    replace: (_m, wait) => `Attente estimée : ${wait.replace(/\s*d\b/gi, ' j')}`
  },
  // ^Estado operativo:\s*(.+)$ ➔ Operational status: translateCapturedFragment(rest)
  {
    regex: /^Estado operativo:\s*(.+)$/i,
    replace: (_m, rest) => `Statut opérationnel : ${translateCapturedFragment(rest)}`
  },
  // ^Riesgo Demurrage:\s*(.+)$ ➔ Demurrage Risk: $1
  {
    regex: /^Riesgo Demurrage:\s*(.+)$/i,
    replace: (_m, risk) => `Risque de Surestaries : ${risk}`
  },
  // ^Tráfico en zona:\s*(\d+)\s+buques?$ ➔ Trafic dans la zone : $1 vessel(s) (singular/plural)
  {
    regex: /^Tráfico en zona:\s*(\d+)\s+buques?$/i,
    replace: (_m, count) => `Trafic dans la zone : ${count} ${Number(count) === 1 ? 'navire' : 'navires'}`
  },
  // ^Congestión ... | Ritmo ... | Búnker ... ➔ Congestion $1 | Rate $2 | Bunker $3
  {
    regex: /^Congestión\s+([+-]?[\d.,]+d)\s*\|\s*Ritmo\s+([+-]?[\d.,]+%)\s*\|\s*Búnker\s+([+-]?[\d.,]+%)$/i,
    replace: (_m, c, r, b) => `Congestion ${c} | Cadence ${r} | Soutes (Bunker) ${b}`
  },
  // ^Tiempo de plancha protegido dentro de los ritmos nominales\s*\((.+)\)\.?$ ➔ Laytime protected within nominal rates ($1).
  {
    regex: /^Tiempo de plancha protegido dentro de los ritmos nominales\s*\((.+)\)\.?$/i,
    replace: (_m, detail) => `Temps de staries protégé dans les cadences nominales (${detail}).`
  },
  // ^Flete de Seguridad Mínimo:\s*(.+)$ ➔ Fret de Sécurité Minimal : $1
  {
    regex: /^Flete de Seguridad Mínimo:\s*(.+)$/i,
    replace: (_m, freight) => `Fret de Sécurité Minimal : ${freight}`
  },
  // ^El flete actual ... cubre con holgura ...
  {
    regex: /^El flete actual\s*\((.+?)\)\s+cubre con holgura los costes operativos proyectados de este escenario\.?$/i,
    replace: (_m, freight) => `Le fret actuel (${freight}) couvre largement les coûts opérationnels projetés pour ce scénario.`
  },
  // ^Buffer moderado de ... días. Monitorear progreso ...
  {
    regex: /^Buffer moderado de\s+([\d.,]+)\s+días\.\s*Monitorear progreso de navegación y emitir avisos de ETA a puerto de carga\.?$/i,
    replace: (_m, days) => `Marge modérée de ${days} jours. Surveiller la progression de navigation et émettre les avis d'ETA au port de chargement.`
  },
  // ^Riesgo de Demora y Congestión Alto: ...
  {
    regex: /^Riesgo de Demora y Congestión Alto:\s*Se recomienda negociar carga\/descarga de\s+(.+?)\s+bajo términos\s+(.+?)\s+y tiempo\s+(.+?)\.\s*Añadir cláusula\s+(.+?)\s+para proteger el tendido del N\.O\.R\.?$/i,
    replace: (_m, cargo, terms, laytime, clause) => `Risque Élevé de Surestaries et Congestion : Recommandation de négocier chargement/déchargement de ${cargo} sous termes ${terms} et staries ${laytime}. Ajouter clause ${clause} pour protéger la présentation du N.O.R.`
  },
  // ^Rentabilidad aprobada con margen bruto del ...
  {
    regex: /^Rentabilidad aprobada con margen bruto del\s+([\d.,]+%)\s*\((.+?)\s+vs\s+Break-Even\s+(.+?)\)\.\s*Operación aprobada bajo términos\s+(.+?)\s+y plancha\s+(.+?)\s+con protección\s+(.+?)\.?$/i,
    replace: (_m, margin, val1, val2, terms, laytime, prot) => `Rentabilité approuvée avec une marge brute de ${margin} (${val1} vs Break-Even ${val2}). Opération approuvée sous termes ${terms} et staries ${laytime} avec protection ${prot}.`
  },
  // ^([^\w\s]*\s*)Días en Puerto:\s*(.+)$ ➔ $1Port Days: $2
  {
    regex: /^([^\w\s]*\s*)Días en Puerto:\s*(.+)$/i,
    replace: (_m, prefix, days) => `${prefix}Jours au Port : ${days}`
  },
  // ^([^\w\s]*\s*)Días Navegando:\s*(.+)$ ➔ $1Sailing Days: $2
  {
    regex: /^([^\w\s]*\s*)Días Navegando:\s*(.+)$/i,
    replace: (_m, prefix, days) => `${prefix}Jours de Mer : ${days}`
  },
  // ^(\d+)%\s+Puerto$ ➔ $1% Port
  {
    regex: /^(\d+)%\s+Puerto$/i,
    replace: (_m, pct) => `${pct}% Port`
  },
  // ^(\d+)%\s+Mar$ ➔ $1% Sea
  {
    regex: /^(\d+)%\s+Mar$/i,
    replace: (_m, pct) => `${pct}% Mer`
  },
  // ^(\d+)\s+acci(?:ón|ones)$ ➔ $1 action(s) (singular/plural)
  {
    regex: /^(\d+)\s+acci(?:ón|ones)$/i,
    replace: (_m, count) => `${count} ${Number(count) === 1 ? 'action' : 'actions'}`
  },
  // ^(.+?)\s*·\s*Rol:\s*(.+)$ ➔ $1 · Role: $2 (substituting DWT N/D with DWT N/A if present)
  {
    regex: /^(.+?)\s*·\s*Rol:\s*(.+)$/i,
    replace: (_m, prefix, role) => {
      const p = prefix.replace(/\bDWT\s*N\/D\b/gi, 'DWT N/A');
      const r = role.replace(/\bDWT\s*N\/D\b/gi, 'DWT N/A');
      return `${p} · Rôle : ${r}`;
    }
  },
  // ^([^\w\s]*\s*)DIAGNÓSTICO\s+360[°º](?:\s*([·•])\s*(.*))?$
  {
    regex: /^([^\w\s]*\s*)DIAGNÓSTICO\s+360[°º](?:\s*([·•])\s*(.*))?$/i,
    replace: (_m, prefix = '', sep, rest) => {
      if (sep && rest && rest.trim()) {
        return `${prefix}DIAGNOSTIC 360° ${sep} ` + rest.split(/\s*[·•]\s*/).map(p => translateCapturedFragment(p)).join(' · ');
      }
      if (sep) {
        return `${prefix}DIAGNOSTIC 360° ·`;
      }
      return `${prefix}DIAGNOSTIC 360°`;
    }
  },
  // ^([·•]\s*)?(RIESGO DE PÉRDIDA|OPERACIÓN CONSISTENTE)\s*[·•]\s*(.+)$
  {
    regex: /^([·•]\s*)?(RIESGO DE PÉRDIDA|OPERACIÓN CONSISTENTE)\s*[·•]\s*(.+)$/i,
    replace: (_m, sep = '', part1, part2) => `${sep || ''}${translateCapturedFragment(part1)} · ${translateCapturedFragment(part2)}`
  },
  // ^(.+?)\s*[·•]\s*Sin nav\. nocturna$
  {
    regex: /^(.+?)\s*[·•]\s*Sin nav\. nocturna$/i,
    replace: (_m, p1) => `${translateCapturedFragment(p1)} · Pas de nav. nocturne`
  },
  // ^(.+?)\s*[·•]\s*Agua dulce\/salobre\s+([\d.,]+)\s*[·•]\s*Ventana de marea$
  {
    regex: /^(.+?)\s*[·•]\s*Agua dulce\/salobre\s+([\d.,]+)\s*[·•]\s*Ventana de marea$/i,
    replace: (_m, p1, d) => `${translateCapturedFragment(p1)} · Eau douce/saumâtre ${d} · Fenêtre de marée`
  },
  {
    regex: /^Nueva Cotización PDA \((.+)\)$/i,
    replace: (_m, leg) => `Nouvelle Cotation PDA (${leg.replace(/^Origen\b/i, 'Origine').replace(/^Destino\b/i, 'Destination')})`
  },
  // ^(\d+(?:[.,]\d+)?)\s*días$ ➔ $1 jours
  {
    regex: /^([\d.,]+)\s*días$/i,
    replace: (_m, d) => `${d} jours`
  },
  // ^\$([\d,.-]+)\s*\/\s*día$ ➔ $$1 / day
  {
    regex: /^\$([\d,.-]+)\s*\/\s*día$/i,
    replace: (_m, v) => `$${v} / jour`
  },
  // ^Ruta:\s*(.+?)\s*→\s*(.+)$ ➔ Route: $1 → $2
  {
    regex: /^Ruta:\s*(.+?)\s*→\s*(.+)$/i,
    replace: (_m, pol, pod) => `Route : ${pol} → ${pod}`
  },
  // ^TCE Proyectado:\s*(.+?)\s*\/\s*día$ ➔ Projected TCE: $1 / day
  {
    regex: /^TCE Proyectado:\s*(.+?)\s*\/\s*día$/i,
    replace: (_m, v) => `TCE Projeté : ${v} / jour`
  },
  // ^Sugerencia IA:\s*(.+?)\s*\/\s*MT\s*\(Margen\s*\+5%\)$ ➔ AI Suggestion: $1 / MT (+5% Margin)
  {
    regex: /^Sugerencia IA:\s*(.+?)\s*\/\s*MT\s*\(Margen\s*\+5%\)$/i,
    replace: (_m, v) => `Suggestion IA : ${v} / MT (Marge +5%)`
  },
  // ^Calculado sobre\s*([\d,.]+)\s*TM\.?$ ➔ Calculated on $1 MT.
  {
    regex: /^Calculado sobre\s*([\d,.]+)\s*TM\.?$/i,
    replace: (_m, t) => `Calculé sur ${t} MT.`
  },
  // ^Basado en estimación algorítmica\s*\(ref:\s*(.+)\)$ ➔ Based on algorithmic estimate (ref: $1)
  {
    regex: /^Basado en estimación algorítmica\s*\(ref:\s*(.+)\)$/i,
    replace: (_m, ref) => `Basé sur estimation algorithmique (réf : ${translateCapturedFragment(ref)})`
  },
  // ^Contingencia aplicada:\s*\+(.+?)%\s*sobre estimación IA$ ➔ Contingency applied: +$1% over AI estimate
  {
    regex: /^Contingencia aplicada:\s*\+(.+?)%\s*sobre estimación IA$/i,
    replace: (_m, pct) => `Contingence appliquée : +${pct}% sur l'estimation IA`
  },
  // ^Bloqueados\s*\((\d+)\)$ ➔ Blocked ($1)
  {
    regex: /^Bloqueados\s*\((\d+)\)$/i,
    replace: (_m, n) => `Bloqués (${n})`
  },
  // ^\+(\d+)\s*nuevas?$ ➔ +$1 new
  {
    regex: /^\+(\d+)\s*nuevas?$/i,
    replace: (_m, n) => `+${n} nouvelles`
  },
  // ^Hace\s+(\d+)\s*min$ ➔ $1m ago
  {
    regex: /^Hace\s+(\d+)\s*min$/i,
    replace: (_m, n) => `Il y a ${n} min`
  },
  // ^Hace\s+(\d+)\s*h$ ➔ $1h ago
  {
    regex: /^Hace\s+(\d+)\s*h$/i,
    replace: (_m, n) => `Il y a ${n} h`
  },
  // ^Hace\s+(\d+)\s*d$ ➔ $1d ago
  {
    regex: /^Hace\s+(\d+)\s*d$/i,
    replace: (_m, n) => `Il y a ${n} j`
  },
  // ^Riesgo\s+(\d+)\/100$ ➔ Risk $1/100
  {
    regex: /^Riesgo\s+(\d+)\/100$/i,
    replace: (_m, n) => `Risque ${n}/100`
  },
  // ^Método activo:\s*(.+)$ ➔ Active method: $1
  {
    regex: /^Método activo:\s*(.+)$/i,
    replace: (_m, label) => `Méthode active : ${translateCapturedFragment(label)}`
  },
  // ^Datos incompletos:\s*(.+)$ ➔ Incomplete data: $1
  {
    regex: /^Datos incompletos:\s*(.+)$/i,
    replace: (_m, detail) => `Données incomplètes : ${translateCapturedFragment(detail)}`
  },
  // ^Faltan datos operativos(?::\s*(.+))?$ ➔ Missing operational data: $1
  {
    regex: /^Faltan datos operativos(?::\s*(.+))?$/i,
    replace: (_m, detail) => detail ? `Données opérationnelles manquantes : ${translateCapturedFragment(detail)}` : 'Données opérationnelles manquantes'
  },
  // ^Valores estimados (?:de buque )?en base al DWT.*$ ➔ Estimated vessel values based on DWT.
  {
    regex: /^Valores estimados (?:de buque )?en base al DWT.*$/i,
    replace: () => 'Valeurs estimées du navire basées sur le DWT.'
  },
  // ^Valores estimados por IA basados en DWT.*$ ➔ AI estimated values based on DWT.
  {
    regex: /^Valores estimados por IA basados en DWT.*$/i,
    replace: () => 'Valeurs estimées par IA basées sur le DWT. Utilisées uniquement pour ce calcul et ne remplacent pas les spécifications du navire.'
  },
  // ^Referencia teórica TCE Spot(?::\s*(.+))?$ ➔ Theoretical Spot TCE Reference
  {
    regex: /^Referencia teórica TCE Spot(?::\s*(.+))?$/i,
    replace: (_m, val) => val ? `Référence théorique TCE Spot : ${val}` : 'Référence théorique TCE Spot'
  },
  // ^Límite de Fricción:\s*Ofertas por debajo de\s*(.+)$ ➔ Friction Limit: Offers below $1
  {
    regex: /^Límite de Fricción:\s*Ofertas por debajo de\s*(.+)$/i,
    replace: (_m, limit) => `Limite de Friction : Les offres en dessous de ${translateCapturedFragment(limit)}`
  },
  // ^(\d+(?:\.\d+)?)\s*d\s*·\s*Mar\s*(.+?)\s*·\s*Puerto\s*(.+)$ ➔ $1d · Sea $2 · Port $3
  {
    regex: /^([\d.,]+)(\s*)d(?:ías)?\s*·\s*Mar\s*([\d.,]+)\s*·\s*Puerto\s*([\d.,]+)$/i,
    replace: (_m, d, sp, sea, port) => `${d}${sp}j · Mer ${sea} · Port ${port}`
  },
  // ^(FULL-SPEED|ECO-SPEED)\s*·\s*(Scrubber activo|Sin scrubber)$
  {
    regex: /^(FULL-SPEED|ECO-SPEED)\s*·\s*(Scrubber activo|Sin scrubber)$/i,
    replace: (_m, speed, scrubber) => {
      const speedFr = speed.toUpperCase();
      const scrubberFr = /sin/i.test(scrubber) ? 'Sans scrubber' : 'Scrubber actif';
      return `${speedFr} · ${scrubberFr}`;
    }
  },
  // ^Ref\.\s*estimada:\s*(.+?)\s*TM\/(?:d(?:í|i)a|d)$
  {
    regex: /^Ref\.\s*estimada:\s*(.+?)\s*TM\/(?:d(?:í|i)a|d)$/i,
    replace: (_m, rate) => `Réf. estimée : ${rate} MT/j`
  },
  // ^Bunker Registrado:\s*(.+)$
  {
    regex: /^Bunker Registrado:\s*(.+)$/i,
    replace: (_m, b) => `Bunker Enregistré : ${translateCapturedFragment(b)}`
  },
  // ^Sin códigos SA para\s*["“](.+?)["”]$
  {
    regex: /^Sin códigos SA para\s*["“](.+?)["”]$/i,
    replace: (_m, cat) => `Aucun code SH pour « ${cat} »`
  },
  // ^(POL|POD):\s*Sin puerto seleccionado\s*·\s*Calado máximo pendiente$
  {
    regex: /^(POL|POD):\s*Sin puerto seleccionado\s*·\s*Calado máximo pendiente$/i,
    replace: (_m, port) => `${port} : Aucun port sélectionné · Tirant d'eau maximal en attente`
  },
  // ^Brecha:\s*(.+)$
  {
    regex: /^Brecha:\s*(.+)$/i,
    replace: (_m, spread) => `Écart : ${translateCapturedFragment(spread)}`
  },
  // ^Brecha CIF-FOB | Volumen Anual Total (YYYY): ... TM
  {
    regex: /^Brecha CIF[–-]FOB\s*\|\s*Volumen Anual Total\s*\(([0-9]+)\):\s*([\d,.]+)\s*TM$/i,
    replace: (_m, yr, vol) => `Écart CIF-FOB | Volume Annuel Total (${yr}) : ${vol} MT`
  },
  // ^Radar Sincronizado - Mostrando ... buques (Próxima act. en ...)
  {
    regex: /^Radar Sincronizado - Mostrando\s*(\d+)\s*buques\s*\(Próxima act\. en\s*([0-9:]+)\)$/i,
    replace: (_m, count, time) => `Radar Synchronisé - Affichage de ${count} navires (Prochaine mise à jour dans ${time})`
  },
  // ^Beneficio Neto Diario:\s*(.+?)\s*\/\s*d(?:í|i)a$ ➔ Bénéfice Net Quotidien : $1 / jour
  {
    regex: /^Beneficio Neto Diario:\s*(.+?)\s*\/\s*d(?:í|i)a$/i,
    replace: (_m, v) => `Bénéfice Net Quotidien : ${v} / jour`
  },
  // ^Margen Total del Contrato:\s*(.+)$ ➔ Marge Totale du Contrat : $1
  {
    regex: /^Margen Total del Contrato:\s*(.+)$/i,
    replace: (_m, v) => `Marge Totale du Contrat : ${v}`
  },
  // ^TCE Obtenido:\s*(.+?)\s*\/\s*d(?:í|i)a\s*\(Total:\s*(.+?)\)$ ➔ TCE Obtenu : $1 / jour (Total : $2)
  {
    regex: /^TCE Obtenido:\s*(.+?)\s*\/\s*d(?:í|i)a\s*\(Total:\s*(.+?)\)$/i,
    replace: (_m, daily, total) => `TCE Obtenu : ${daily} / jour (Total : ${total})`
  },
  // ^Cálculo basado en:\s*(\d+)\s*contratos recientes\.?\s*Peso temporal:\s*(\d+)%\s*\(últimos\s*(\d+)\s*días\)$
  {
    regex: /^Cálculo basado en:\s*(\d+)\s*contratos recientes\.?\s*Peso temporal:\s*(\d+)%\s*\(últimos\s*(\d+)\s*días\)$/i,
    replace: (_m, c, w, d) => `Calcul basé sur : ${c} contrats récents. Pondération temporelle : ${w}% (${d} derniers jours)`
  },
  // ^Autocalculado por IA:\s*media de mercado\s*(.+?)\s*\/ d(?:í|i)a para este DWT\.?$
  {
    regex: /^Autocalculado por IA:\s*media de mercado\s*(.+?)\s*\/ d(?:í|i)a para este DWT\.?$/i,
    replace: (_m, val) => `Auto-calculé par IA : moyenne du marché ${val} / jour pour ce DWT.`
  },
  // ^Gruas OK:\s*izado estimado\s*(.+?)\s*MT por ciclo\.?$
  {
    regex: /^Gruas OK:\s*izado estimado\s*(.+?)\s*MT por ciclo\.?$/i,
    replace: (_m, val) => `Grues OK : levage estimé ${val} MT par cycle.`
  },
  // ^Base TCE\s*\$([\d,.-]+)\/d(?:í|i)a sincronizada$
  {
    regex: /^Base TCE\s*\$([\d,.-]+)\/d(?:í|i)a sincronizada$/i,
    replace: (_m, val) => `Base TCE $${val}/jour synchronisée`
  },
  // ^Incluye:\s*BEP Base\s*(\$[\d,.-]+)\s*\+\s*ETS\s*(\$[\d,.-]+)\s*\+\s*Riesgo Temporal\s*(\$[\d,.-]+)$
  {
    regex: /^Incluye:\s*BEP Base\s*(\$[\d,.-]+)\s*\+\s*ETS\s*(\$[\d,.-]+)\s*\+\s*Riesgo Temporal\s*(\$[\d,.-]+)$/i,
    replace: (_m, bep, ets, risk) => `Comprend : BEP de Base ${bep} + ETS ${ets} + Risque Temporel ${risk}`
  },
  // ^PDA base:\s*(\$[\d,.-]+)$
  {
    regex: /^PDA base:\s*(\$[\d,.-]+)$/i,
    replace: (_m, val) => `PDA de base : ${val}`
  },
  // ^Coste\s*(\$[\d,.-]+)$
  {
    regex: /^Coste\s*(\$[\d,.-]+)$/i,
    replace: (_m, val) => `Coût ${val}`
  },
  // ^Coste Total Riesgo:\s*(.+)$
  {
    regex: /^Coste Total Riesgo:\s*(.+)$/i,
    replace: (_m, val) => `Coût Total du Risque : ${val}`
  },
  // ^Beneficio Neto Proyectado:\s*(.+)$
  {
    regex: /^Beneficio Neto Proyectado:\s*(.+)$/i,
    replace: (_m, val) => `Bénéfice Net Projeté : ${val}`
  },
  // ^(\d+(?:\.\d+)?)\s*horas$
  {
    regex: /^(\d+(?:\.\d+)?)\s*horas$/i,
    replace: (_m, h) => `${h} heures`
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
    replace: (_m, n) => `Nouveautés (${n})`
  },
  // ^AVISO:\s*Riesgo de Demurrage\s*\((.+?)\s*d\s*[x×]\s*(.+?)\s*diarios\)$
  {
    regex: /^AVISO:\s*Riesgo de Demurrage\s*\((.+?)\s*d\s*[x×]\s*(.+?)\s*diarios\)$/i,
    replace: (_m, days, dailyRate) => `AVIS : Risque de Surestaries (${days} j × ${dailyRate}/jour)`
  },
  // ^AVISO:\s*Riesgo de Demurrage(?::\s*(.+))?$
  {
    regex: /^AVISO:\s*Riesgo de Demurrage(?::\s*(.+))?$/i,
    replace: (_m, detail) => detail ? `AVIS : Risque de Surestaries : ${translateCapturedFragment(detail)}` : 'AVIS : Risque de Surestaries'
  },
  // ^Radar LIVE actualizado con (\d+) buques (analizados)?$
  {
    regex: /^Radar LIVE actualizado con\s*(\d+)\s*buques(?:\s*analizados)?\.?$/i,
    replace: (_m, n) => `Radar LIVE mis à jour avec ${n} navires analysés.`
  },
  // ^Carga:\s*(.+?)\s*\|\s*Volumen:\s*(.+)$
  {
    regex: /^Carga:\s*(.+?)\s*\|\s*Volumen:\s*(.+)$/i,
    replace: (_m, cargo, vol) => `Cargaison : ${translateCapturedFragment(cargo)} | Volume : ${vol}`
  },
  // ^Laycan en\s*(\d+)\s*d(?:ías)?$
  {
    regex: /^Laycan en\s*(\d+)\s*d(?:ías)?$/i,
    replace: (_m, n) => `Laycan dans ${n} j`
  },
  // ^Posición actual frente al coste operativo proyectado(?:\s*\((.+)\))?$
  {
    regex: /^Posición actual frente al coste operativo proyectado(?:\s*\((.+)\))?$/i,
    replace: (_m, detail) => detail ? `Position actuelle vs coût d'exploitation projeté (${detail})` : "Position actuelle vs coût d\'exploitation projeté"
  },
  // ^Posición actual frente al coste(?: de mercado)?(?::\s*(.+))?$
  {
    regex: /^Posición actual frente al coste(?: de mercado)?(?::\s*(.+))?$/i,
    replace: (_m, detail) => detail ? `Position actuelle face au coût du marché : ${translateCapturedFragment(detail)}` : 'Position actuelle face au coût du marché'
  },
  // ^EFICIENCIA CRÍTICA:(.*)$
  {
    regex: /^EFICIENCIA CRÍTICA:(.*)$/i,
    replace: (_m, rest) => `EFFICIENCE CRITIQUE :${translateCapturedFragment(rest)}`
  },
  // ^Calado Máx\.?:\s*(.+?)\s*\|\s*Margen:\s*(.+)$
  {
    regex: /^Calado M[áa]x\.?:\s*(.+?)\s*\|\s*Margen:\s*(.+)$/i,
    replace: (_m, draft, margin) => `Tirant d'eau max : ${draft} | Marge : ${margin}`
  },
  // ^Astillero\/Restricciones:\s*(.+)$
  {
    regex: /^Astillero\/Restricciones:\s*(.+)$/i,
    replace: (_m, rest) => `Chantier/Restrictions : ${translateCapturedFragment(rest)}`
  },

  // ^Cargas Disponibles \((\d+)\)$ ➔ CARGAISONS DISPONIBLES ($1)
  {
    regex: /^Cargas Disponibles \((\d+)\)$/i,
    replace: (_m, count) => `CARGAISONS DISPONIBLES (${count})`
  },
  // ^Limpiar caducadas\s*(?:\((\d+)\))?$
  {
    regex: /^Limpiar caducadas\s*(?:\((\d+)\))?$/i,
    replace: (_m, count) => count ? `Effacer les expirées (${count})` : 'Effacer les expirées'
  },
  // ^(\d+)\s+Fixed$ ➔ $1 Fermée(s)
  {
    regex: /^(\d+)\s+Fixed$/i,
    replace: (_m, count) => {
      const n = parseInt(count, 10);
      return `${count} ${n > 1 ? 'Fermées' : 'Fermée'}`;
    }
  },
  // ^Invitado:\s*(.+)$ ➔ Guest: $1
  {
    regex: /^Invitado:\s*(.+)$/i,
    replace: (_m, guest) => `Invité : ${guest}`
  },
  // ^Objetivo flota:\s*(.+)$ ➔ Target fleet: $1
  {
    regex: /^Objetivo flota:\s*(.+)$/i,
    replace: (_m, target) => `Objectif flotte : ${target}`
  },
  // ^(\d+)\s+oferta(s)?\s+recibida(s)?\s*·\s*Desde\s+(.+?)\s*·\s*Ver todas\s*→$ ➔ $1 offer(s) received · From $4 · View all →
  {
    regex: /^(\d+)\s+oferta(s)?\s+recibida(s)?\s*·\s*Desde\s+(.+?)\s*·\s*Ver todas\s*→$/i,
    replace: (fullMatch, count, _s1, _s2, from) => {
      const isUpper = fullMatch === fullMatch.toUpperCase();
      const n = parseInt(count, 10);
      if (isUpper) {
        const offerWord = n === 1 ? 'OFFRE REÇUE' : 'OFFRES REÇUES';
        return `${count} ${offerWord} · DÈS ${from} · TOUT VOIR →`;
      }
      const offerWord = n === 1 ? 'offre reçue' : 'offres reçues';
      return `${count} ${offerWord} · Dès ${from} · Tout voir →`;
    }
  },
  // ^(\d+)\s+buques?\s+compatibles?\s*·\s*(.+)$ ➔ $1 compatible vessel(s) · $2
  {
    regex: /^(\d+)\s+buques?\s+compatibles?\s*·\s*(.+)$/i,
    replace: (_m, count, rest) => {
      const n = parseInt(count, 10);
      const vesselWord = n === 1 ? 'navire compatible' : 'navires compatibles'; return `${count} ${vesselWord} · ${rest}`;
    }
  },
  // ^(\d+)\s+buques?\s+(.+?)\s+DWT$ ➔ $1 vessel(s) $2 DWT
  {
    regex: /^(\d+)\s+buques?\s+(.+?)\s+DWT$/i,
    replace: (_m, count, details) => {
      const n = parseInt(count, 10);
      const vesselWord = n === 1 ? 'navire' : 'navires'; return `${count} ${vesselWord} ${details} DWT`;
    }
  },
  // ^AIS en zona\s*\((.+)\)$ ➔ AIS in area ($1)
  {
    regex: /^AIS en zona\s*\((.+)\)$/i,
    replace: (_m, area) => `AIS dans la zone (${area})`
  },
  // ^AIS:\s*(.+?)\s*·\s*En zona$ ➔ AIS: $1 · In area
  {
    regex: /^AIS:\s*(.+?)\s*·\s*En zona$/i,
    replace: (_m, vessel) => `AIS : ${vessel} · Dans la zone`
  },
  // ^Flota\s+(.+)$ ➔ Fleet $1
  {
    regex: /^Flota\s+(.+)$/i,
    replace: (_m, name) => `Flotte ${name}`
  },
  // ^País\s+([A-Z]{2})$ ➔ Country $1
  {
    regex: /^País\s+([A-Z]{2})$/i,
    replace: (_m, code) => `Pays ${code}`
  },

  // ^Gestionar Fixture #(\d+)$ ➔ Gérer le Fixture #$1
  {
    regex: /^Gestionar Fixture #(\d+)$/i,
    replace: (_m, id) => `Gérer le Fixture #${id}`
  },
  // ^(\d+)\s+OFERTA(S)?\s*·\s*(.+)$ ➔ $1 OFFER(S) · $3 / $1 offer(s) · $3
  {
    regex: /^(\d+)\s+oferta(s)?\s*·\s*(.+)$/i,
    replace: (m, count, _s, rest) => {
      const n = parseInt(count, 10);
      const isUpper = /OFERTA/.test(m);
      const word = isUpper
        ? (n === 1 ? 'OFFRE' : 'OFFRES')
        : (n === 1 ? 'offre' : 'offres');
      return `${count} ${word} · ${rest}`;
    }
  },
  // ^(\d+)\s+solicitada\(s\)\s+pendiente\(s\)\s+de\s+recibir\.?$ ➔ $1 requested and awaiting receipt.
  {
    regex: /^(\d+)\s+solicitada\(s\)\s+pendiente\(s\)\s+de\s+recibir\.?$/i,
    replace: (_m, count) => `${count} demandée(s) en attente de réception.`
  },
  // ^Próxima Acción:\s*(.+)$ ➔ Next Action: $1
  {
    regex: /^Próxima Acción:\s*(.+)$/i,
    replace: (_m, action) => `Prochaine Action : ${translateCapturedFragment(action)}`
  },
  // ^Origen\s*·\s*(.+)$ ➔ Origin · $1
  {
    regex: /^Origen\s*·\s*(.+)$/i,
    replace: (_m, origin) => `Origine · ${origin}`
  },
  // ^Destino\s*·\s*(.+)$ ➔ Destination · $1
  {
    regex: /^Destino\s*·\s*(.+)$/i,
    replace: (_m, destination) => `Destination · ${destination}`
  },

  // ^(\d+)\s+buques?\s+compatibles?$ ➔ $1 compatible vessel(s)
  {
    regex: /^(\d+)\s+buques?\s+compatibles?$/i,
    replace: (_m, count) => {
      const n = parseInt(count, 10);
      return `${count} ${n === 1 ? 'navire compatible' : 'navires compatibles'}`;
    }
  },
  // ^Carga:\s*(.+?)\s*·\s*Desc\.?:\s*(.+?)\s*·\s*Falta fecha Laycan$ ➔ Load: $1 · Disch: $2 · Missing Laycan date
  {
    regex: /^Carga:\s*(.+?)\s*·\s*Desc\.?:\s*(.+?)\s*·\s*Falta fecha Laycan$/i,
    replace: (_m, load, disch) => `Chargement : ${load} · Déchargement : ${disch} · Date de Laycan manquante`
  },
  // ^([+-]?\$[\d.,]+\s*USD\/d)\s+vs\s+objetivo$ ➔ $1 vs target
  {
    regex: /^([+-]?\$[\d.,]+\s*USD\/d)\s+vs\s+objetivo$/i,
    replace: (_m, amt) => `${amt} vs cible`
  },
  // ^Mar:\s*([\d.,]+d)\s*·\s*Pto:\s*([\d.,]+d)\s*·\s*Lastre:\s*([\d.,]+d)$ ➔ Sea: $1 · Port: $2 · Ballast: $3
  {
    regex: /^Mar:\s*([\d.,]+d)\s*·\s*Pto:\s*([\d.,]+d)\s*·\s*Lastre:\s*([\d.,]+d)$/i,
    replace: (_m, sea, pto, ballast) => `Mer : ${sea} · Port : ${pto} · Lest : ${ballast}`
  },

  // ^PASO\s+(\d+)\/(\d+)$ ➔ STEP $1/$2
  {
    regex: /^PASO\s+(\d+)\/(\d+)$/i,
    replace: (_m, current, total) => `ÉTAPE ${current}/${total}`
  },
  // ^(\d+)\s+de\s+(\d+)\s+hitos\s+completados$ ➔ $1 sur $2 jalons complétés
  {
    regex: /^(\d+)\s+de\s+(\d+)\s+hitos\s+completados$/i,
    replace: (_m, done, total) => `${done} sur ${total} jalons complétés`
  },
  // ^(\d+h)\s+restantes?$ ➔ $1 remaining
  {
    regex: /^(\d+h)\s+restantes?$/i,
    replace: (_m, time) => `${time} restantes`
  },
  // ^de\s+(\d+)\s+hitos\s+completados$ ➔ sur $1 jalons complétés
  {
    regex: /^de\s+(\d+)\s+hitos\s+completados$/i,
    replace: (_m, count) => `sur ${count} jalons complétés`
  },
  // ^PASO\s+(\d+)\/(\d+)\s*·\s*PENDIENTE ENVÍO$ ➔ STEP $1/$2 · PENDING DISPATCH
  {
    regex: /^PASO\s+(\d+)\/(\d+)\s*·\s*PENDIENTE ENVÍO$/i,
    replace: (_m, step, total) => `ÉTAPE ${step}/${total} · ENVOI EN ATTENTE`
  },
  // ^(\d+)\s+agencias?\s+disponibles?$ ➔ $1 available agency/agencies
  {
    regex: /^(\d+)\s+agencias?\s+disponibles?$/i,
    replace: (_m, count) => {
      const n = parseInt(count, 10);
      return `${count} ${n === 1 ? 'agence disponible' : 'agences disponibles'}`;
    }
  },
  // ^Difusión Individual Zero-Leak hacia\s+(.+)$ ➔ Individual Zero-Leak Dispatch to $1
  {
    regex: /^Difusión Individual Zero-Leak hacia\s+(.+)$/i,
    replace: (_m, target) => `Diffusion Individuelle Zero-Leak vers ${target}`
  },
  // ^Base:\s*([\d.,]+\s*MT)\s*·\s*Ruta activa$ ➔ Base: $1 · Active route
  {
    regex: /^Base:\s*([\d.,]+\s*MT)\s*·\s*Ruta activa$/i,
    replace: (_m, qty) => `Base : ${qty} · Route active`
  },

  // Stowage & Cargo Plan (H18) — Dynamic Patterns
  {
    regex: /^([^\w\s]*\s*)Buque Genérico TBN\s*·\s*([\d.,]+\s*DWT)\s+Estimado$/i,
    replace: (_m, prefix, dwt) => `${prefix}Navire Générique TBN · ${dwt} Estimé`
  },
  {
    regex: /^\/\s*máx\s+([\d.,]+)$/i,
    replace: (_m, val) => `/ max ${val}`
  },
  {
    regex: /^El objetivo de\s+(.+?)\s+cabe holgadamente en el buque\s*\(Margen de estiba libre:\s*(.+?)\)\.?$/i,
    replace: (_m, target, margin) => `L'objectif de ${target} tient largement dans le navire (Marge d'arrimage libre : ${margin}).`
  },
  {
    regex: /^H(\d+)\s+BODEGA$/i,
    replace: (_m, h) => `H${h} CALE`
  },
  {
    regex: /^(.+?)\s*·\s*(\d+(?:\.\d+)?)%\s+llenado$/i,
    replace: (_m, hold, pct) => `${hold} · ${pct}% rempli`
  },
  {
    regex: /^(.+?)\s*\(Límite:\s*(.+?)\)$/i,
    replace: (_m, prefix, limit) => `${prefix} (Limite : ${limit})`
  },
  {
    regex: /^(.+?)\s*\(Sin Falso Flete\)$/i,
    replace: (_m, prefix) => `${prefix} (Sans Faux Fret)`
  },
  {
    regex: /^BUQUE:\s*(.+?)\s*·\s*DWT:\s*(.+?)\s*·\s*PERFIL:\s*(.+?)\s*·\s*CARGA:\s*(.+)$/i,
    replace: (_m, v, dwt, profile, cargo) => `NAVIRE : ${translateCapturedFragment(v)} · DWT : ${dwt} · PROFIL : ${profile} · CARGAISON : ${cargo}`
  },
  {
    regex: /^(.+?)\s*\/\s*Lím:\s*(.+)$/i,
    replace: (_m, val, lim) => `${val} / Lim : ${lim}`
  },
  {
    regex: /^([\d.,]+\s*MT)\s*\((\d+)\s+bultos?\)$/i,
    replace: (_m, weight, packages) => `${weight} (${packages} colis)`
  },
  {
    regex: /^Peso Total:\s*([\d.,]+\s*MT)\s*\((\d+)\s+bultos?\)$/i,
    replace: (_m, weight, packages) => `Poids Total : ${weight} (${packages} colis)`
  },
  {
    regex: /^(\d+(?:\.\d+)?)%\s+Ubicado\s*\((\d+)\s+fuera de perfil\)$/i,
    replace: (_m, pct, count) => `${pct}% Arrimage (${count} hors gabarit)`
  },
  {
    regex: /^Neto:\s*(.+)$/i,
    replace: (_m, val) => `Net : ${val}`
  },
  {
    regex: /^La pieza\s+(.+?)\s+excede el SWL de grúa individual\s*\((.+?)\)\.\s*Requiere maniobra tándem de (\d+) grúas con balancín \(spreader beam\)\.?$/i,
    replace: (_m, piece, swl, cranes) => `Le colis ${piece} dépasse le SWL de la grue individuelle (${swl}). Nécessite une manœuvre en tandem de ${cranes} grues avec palonnier (spreader beam).`
  },
  {
    regex: /^Pieza de gran concentración de carga\s+(.+?)\s+en Tank Top requiere vigas repartidoras de carga para no superar la resistencia estructural por cuaderna\.?$/i,
    replace: (_m, piece) => `High-load concentration unit ${piece} on Tank Top requires load-spreading beams to stay within frame structural strength.`
  },

  // Hija 16 (fechas, placeholders y etiquetas con icono):
  {
    regex: /^Última actualización:\s*(.+)$/i,
    replace: (_m, p1) => `Dernière mise à jour : ${p1}`
  },
  {
    regex: /^Ej:\s*(.+)$/i,
    replace: (_m, p1) => `Ex. : ${p1}`
  },
  {
    regex: /^([^\w\s]*\s*)ANULACIÓN MANUAL DEL BRÓKER\s*\(S[ÓO]LO ESTE EXPEDIENTE\)$/i,
    replace: (_m, p1) => `${p1}ANNULATION MANUELLE DU COURTIER (CE DOSSIER UNIQUEMENT)`
  },

  // 9. RISK MATRIX (escenarios, termómetro y restricciones):
  {
    regex: /^([\d.,]+)\s+DÍAS AHORRADOS\s*·\s*(.+?)\s+MENOS$/i,
    replace: (_m, p1, p2) => `${p1} JOURS ÉCONOMISÉS · ${p2} EN MOINS`
  },
  {
    regex: /^Datos validados actualmente\s*·\s*Break-even oficial\s*·\s*(.+?)\s+días buffer H16$/i,
    replace: (_m, p1) => `Données actuellement validées · Break-even officiel · ${p1} jours marge H16`
  },
  {
    regex: /^INCLUYE MAREA\s*\/\s*NAVEGACIÓN NOCTURNA\s*\((.+)\)$/i,
    replace: (_m, p1) => `COMPREND MARÉE / NAVIGATION NOCTURNE (${p1})`
  },
  {
    regex: /^\+(\d+)\s+días en puerto\s*·\s*(.+?)\s+días buffer H16\s*·\s*(.+?)\s+bunker\s*·\s*alerta de oleaje$/i,
    replace: (_m, p1, p2, p3) => `+${p1} jours au port · ${p2} jours marge H16 · ${p3} soutes · alerte houle`
  },
  {
    regex: /^(.+?)\s+VS\.\s*BASE$/i,
    replace: (_m, p1) => `${p1} VS. BASE`
  },
  {
    regex: /^Exposición:\s*(.+)$/i,
    replace: (_m, p1) => `Exposition : ${p1}`
  },
  {
    regex: /^Óptimo\s+(.+)$/i,
    replace: (_m, p1) => `Optimal ${p1}`
  },
  {
    regex: /^Estrés\s+(.+)$/i,
    replace: (_m, p1) => `Stress ${p1}`
  },
  {
    regex: /^Calado efectivo:\s*(.+?)\s*\(Muelle\)$/i,
    replace: (_m, p1) => `Tirant d'eau effectif : ${p1} (À quai)`
  },
  {
    regex: /^Calado efectivo:\s*(.+?)\s*\(Canal pleamar\)\s*·\s*bajamar\s+(.+)$/i,
    replace: (_m, p1, p2) => `Tirant d'eau effectif : ${p1} (Chenal marée haute) · marée basse ${p2}`
  },
  {
    regex: /^Calado buque:\s*(.+?)\s*\(FWA,\s*densidad\s+(.+?)\)$/i,
    replace: (_m, p1, p2) => `Tirant d'eau navire : ${p1} (FWA, densité ${p2})`
  },
  {
    regex: /^Calado buque:\s*(.+)$/i,
    replace: (_m, p1) => `Tirant d'eau navire : ${p1}`
  },
  {
    regex: /^Eslora máx\.?:\s*(.+?)\s*·\s*Manga máx\.?:\s*(.+)$/i,
    replace: (_m, p1, p2) => `LOA max : ${p1} · Largeur max : ${p2}`
  },
  {
    regex: /^·\s*bajamar\s+(.+)$/i,
    replace: (_m, p1) => `· marée basse ${p1}`
  },
  {
    regex: /^\(FWA,\s*densidad\s+(.+?)\)$/i,
    replace: (_m, p1) => `(FWA, densité ${p1})`
  },
  {
    regex: /^([^\w\s]*\s*)Buffer operativo:\s*(.+?)\s+días\s*\(Sin navegación nocturna\)$/i,
    replace: (_m, p1, p2) => `${p1}Marge opérationnelle : ${p2} jours (Sans navigation nocturne)`
  },
  {
    regex: /^([^\w\s]*\s*)Buffer operativo:\s*(.+?)\s+días\s*\(Ventana de marea\)$/i,
    replace: (_m, p1, p2) => `${p1}Marge opérationnelle : ${p2} jours (Fenêtre de marée)`
  },
  {
    regex: /^Buffer aplicado \(base y estrés\):\s*(.+?)\s+días$/i,
    replace: (_m, p1) => `Marge appliquée (base & stress) : ${p1} jours`
  },
  {
    regex: /^Calculado sobre\s+(.+)$/i,
    replace: (_m, p1) => `Calculé sur ${p1}`
  },
  {
    regex: /^Riesgo climático detectado en\s+(.+?),\s*con oleaje previsto de hasta\s+(.+?)\.\s*Sugerencia:\s*añadir cláusula WWD \(Weather Working Days\) estricta, protección WIPON\/WIBON y BAF para absorber la variación del bunker\.?$/i,
    replace: (_m, p1, p2) => `Risque climatique détecté à ${p1}, avec houle prévue jusqu'à ${p2}. Suggestion : ajouter clause WWD (Weather Working Days) stricte, protection WIPON/WIBON et BAF pour absorber la variation du bunker.`
  },

  // Nodos partidos de Port Restrictions:
  {
    regex: /^\(Canal pleamar\)\s*·\s*bajamar\s+(.+)$/i,
    replace: '(Chenal marée haute) · marée basse $1'
  },
  {
    regex: /^([+-]?[\d.,]+)\s+días$/i,
    replace: '$1 jours'
  },

  // Aviso de peso de combustible (COST WARNING: HIGH BUNKER WEIGHT):
  {
    regex: /^([^\w\s]*\s*)Consumo de combustible supera el\s+([\d.,]+%)\s+del total de gastos\s*\(([\d.,]+%)\)\.\s*Puedes continuar y generar el informe\.?$/i,
    replace: '$1La consommation de combustible dépasse $2 du total des dépenses ($3). Vous pouvez continuer et générer le rapport.'
  },

  // Párrafo compuesto de CLAUSE GENERATOR · FIXTURE RECAP (escenario preventivo / climático + Restricciones H16:)
  {
    regex: /^([\s\S]*?(?:Escenario preventivo para|Riesgo climático detectado en|Restricciones H16:|sin navegaci[oó]n nocturna|buffer operativo de\s+[+-]?[\d.,]+\s+días incluido|ventana de marea obligatoria|agua de densidad\s+[\d.,]+\s*t\/m)[\s\S]*)$/i,
    replace: (text) => {
      let res = text;
      res = res.replace(
        /Escenario preventivo para\s+(.+?):\s*reservar\s+([+-]?[\d.,]+)\s+días por demora portuaria y\s+([+-]?[\d.,]+%)\s+de bunker\.\s*Sugerencia:\s*incorporar BAF y definir WWD\/WIPON-WIBON antes de cerrar el Fixture Recap\.?/gi,
        (_m, p, d, b) => `Scénario préventif pour ${p} : réserver ${d.startsWith('+') ? d : '+' + d} jours pour retard portuaire et ${b.startsWith('+') ? b : '+' + b} de soutes (bunker). Suggestion : incorporer BAF et définir WWD/WIPON-WIBON avant de clôturer le Fixture Recap.`
      );
      res = res.replace(
        /Riesgo climático detectado en\s+(.+?)(?:,\s*con oleaje previsto de hasta\s+([\d.,]+\s*m))?\.\s*Sugerencia:\s*añadir cláusula WWD \(Weather Working Days\) estricta, protección WIPON\/WIBON y BAF para absorber la variación del bunker\.?/gi,
        (_m, p, w) => `Risque climatique détecté à ${p}${w ? `, avec houle prévue jusqu'à ${w}` : ''}. Suggestion : ajouter une clause WWD (Weather Working Days) stricte, protection WIPON/WIBON et BAF pour absorber la variation du bunker.`
      );
      res = res.replace(/\bRestricciones H16:/gi, 'Restrictions H16 :');
      res = res.replace(
        /sin navegaci[oó]n nocturna\.\s*Prever p[eé]rdida de turno de practicaje y NOR WIBON\/WIPON\.?/gi,
        'pas de navigation nocturne. Prévoir perte de tour de pilotage et NOR WIBON/WIPON.'
      );
      res = res.replace(
        /buffer operativo de\s+([+-]?[\d.,]+)\s+días incluido en el escenario base y de estr[eé]s\.?/gi,
        (_m, days) => `marge opérationnelle de ${days} jours incluse dans les scénarios de base et de stress.`
      );
      res = res.replace(
        /ventana de marea obligatoria\.\s*Incluir\s*"time lost waiting for tide to count as laytime"\s*\(o excluirlo si el riesgo es del armador\)\.?/gi,
        'fenêtre de marée obligatoire. Inclure "time lost waiting for tide to count as laytime" (ou l\'exclure si le risque incombe à l\'armateur).'
      );
      res = res.replace(
        /agua de densidad\s+([\d.,]+)\s*t\/m[³3]\s*—\s*declarar calado de llegada corregido por FWA\.?/gi,
        (_m, dens) => `eau de densité ${dens} t/m³ — déclarer le tirant d'eau d'arrivée corrigé du FWA.`
      );
      return res;
    }
  },

  // Portal Armador (OWN) Dynamic Patterns
  {
    regex: /^(\d+)\s+de\s+(\d+)\s+milestones completed$/i,
    replace: '$1 sur $2 jalons complétés'
  },
  {
    regex: /^Alcance:\s*(.+)$/i,
    replace: 'Portée : $1'
  },
  {
    regex: /^Fecha:\s*(.+)$/i,
    replace: 'Date : $1'
  },
  {
    regex: /^REFERENCIA C\/P:\s*(.+)$/i,
    replace: 'RÉFÉRENCE C/P : $1'
  },
  {
    regex: /^FECHA EMISIÓN:\s*(.+)$/i,
    replace: 'DATE D\'ÉMISSION : $1'
  },
  {
    regex: /^VERIFICACIÓN ARMADOR:\s*(.+)$/i,
    replace: 'VÉRIFICATION ARMATEUR : $1'
  },
  {
    regex: /^VERIFICACIÓN CARGADOR:\s*(.+)$/i,
    replace: 'VÉRIFICATION AFFRÉTEUR : $1'
  },
  {
    regex: /^([^\w\s]*\s*)(?:OPERATIVA|OPERACIÓN)\s+ARMADOR$/i,
    replace: '$1OPÉRATION ARMATEUR'
  },
  {
    regex: /^([^\w\s]*\s*)(?:Operativa|Operación)\s+Armador$/i,
    replace: '$1Opération Armateur'
  },
  {
    regex: /^([^\w\s]*\s*)(?:Historial|Histórico)\s+de\s+Recaps$/i,
    replace: '$1Historique des Recaps'
  },
  {
    regex: /^([^\w\s]*\s*)Histórico\s+Recaps$/i,
    replace: '$1Historique des Recaps'
  },
  {
    regex: /^([^\w\s]*\s*)Consultas\s*&\s*Vetting$/i,
    replace: '$1Demandes & Vetting'
  },
  {
    regex: /^([^\w\s]*\s*)Mi\s+Flota\s*\((\d+)\)$/i,
    replace: '$1Ma Flotte ($2)'
  },
  {
    regex: /^([^\w\s]*\s*)Radar\s+POL\s*[·-]\s*Armadores$/i,
    replace: '$1Radar POL · Armateurs'
  },
  {
    regex: /^([^\w\s]*\s*)Protección Armador$/i,
    replace: '$1Protection Armateur'
  },
  {
    regex: /^([^\w\s]*\s*)CERRADO\s*·\s*FIXED$/i,
    replace: '$1CLÔTURÉ · FIXED'
  },
  {
    regex: /^([^\w\s]*\s*)Enviar copia por Email$/i,
    replace: '$1Envoyer une copie par Email'
  },
  {
    regex: /^([^\w\s]*\s*)Zero-Leak:\s*Vista confidencial filtrada para el armador$/i,
    replace: '$1Zero-Leak : Vue confidentielle filtrée pour l\'armateur'
  },
  {
    regex: /^de\s+(\d+)\s+milestones completed$/i,
    replace: 'sur $1 jalons complétés'
  },
  {
    regex: /^([^\w\s]*\s*)Cargados\s*\((\d+)\)$/i,
    replace: '$1En charge ($2)'
  },
  {
    regex: /^([^\w\s]*\s*)En lastre\s*\((\d+)\)$/i,
    replace: '$1En lest ($2)'
  },
  {
    regex: /^([^\w\s]*\s*)Atracados\s*\((\d+)\)$/i,
    replace: '$1À quai ($2)'
  },
  {
    regex: /^([^\w\s]*\s*)Sin AIS\s*\((\d+)\)$/i,
    replace: '$1Sans AIS ($2)'
  },
  {
    regex: /^Operativa\s*\((\d+)\)$/i,
    replace: 'Opérationnel ($1)'
  },
  {
    regex: /^Actualizado:\s*(.+)$/i,
    replace: 'Mis à jour : $1'
  },
  {
    regex: /^(.+?)\s*·\s*Pabellón\s+(.+)$/i,
    replace: '$1 · Pavillon $2'
  },
  {
    regex: /^Pabellón\s+(.+)$/i,
    replace: 'Pavillon $1'
  },
  {
    regex: /^([^\w\s]*\s*)Ver en Globo$/i,
    replace: '$1Voir sur le Globe'
  },
  {
    regex: /^([^\w\s]*\s*)Edición Rápida$/i,
    replace: '$1Édition Rapide'
  },
  {
    regex: /^([^\w\s]*\s*)NAVEGANDO$/i,
    replace: '$1EN ROUTE'
  },
  {
    regex: /^([^\w\s]*\s*)SIN AIS$/i,
    replace: '$1SANS AIS'
  },

  // Portal Cargador (CHR) - Reglas con tolerancia a icono
  {
    regex: /^([^\w\s]*\s*)Plan Publicación de Cargas$/i,
    replace: '$1Plan de Publication des Cargaisons'
  },
  {
    regex: /^([^\w\s]*\s*)Protocolo Zero-Leak$/i,
    replace: '$1Protocole Zero-Leak'
  },
  {
    regex: /^([^\w\s]*\s*)Doble Ciego Activo:\s*Vista confidencial filtrada para el cargador$/i,
    replace: '$1Double Aveugle Actif : Vue confidentielle filtrée pour l\'affréteur'
  },
  {
    regex: /^([^\w\s]*\s*)Copiar$/i,
    replace: '$1Copier'
  },

  // Modal de Upgrade / Plan Cargador Básico (60€)
  {
    regex: /^El módulo\s+"(.+?)"\s+requiere un plan superior\.?$/i,
    replace: 'Le module "$1" nécessite un forfait supérieur.'
  },
  {
    regex: /^([^\w\s]*\s*)FUNCIÓN NO INCLUIDA$/i,
    replace: '$1FONCTIONNALITÉ NON INCLUSE'
  },
  {
    regex: /^([^\w\s]*\s*)Publicación de cargas a armadores$/i,
    replace: '$1Publication des cargaisons aux armateurs'
  },
  {
    regex: /^([^\w\s]*\s*)Recepción de ofertas de flete$/i,
    replace: '$1Réception des offres de fret'
  },
  {
    regex: /^([^\w\s]*\s*)Bóveda KYC y sello en DataBridge$/i,
    replace: '$1Coffre-fort KYC et sceau DataBridge'
  },
  {
    regex: /^([^\w\s]*\s*)Calculadora de viajes \/ TCE$/i,
    replace: '$1Calculateur de voyages / TCE'
  },
  {
    regex: /^([^\w\s]*\s*)DataBridge Hub y LandCharter$/i,
    replace: '$1DataBridge Hub et LandCharter'
  },
  {
    regex: /^([^\w\s]*\s*)Calculadora de fletes, TCE y bunker$/i,
    replace: '$1Calculateur de frets, TCE et soutes'
  },
  {
    regex: /^([^\w\s]*\s*)Acceso directo a DataBridge Hub$/i,
    replace: '$1Accès direct au DataBridge Hub'
  },
  {
    regex: /^([^\w\s]*\s*)Tránsito terrestre multimodal LandCharter$/i,
    replace: '$1Transit terrestre multimodal LandCharter'
  },
  {
    regex: /^([^\w\s]*\s*)Simulación de estiba y planos H18$/i,
    replace: '$1Simulation d\'arrimage et plans H18'
  },
  {
    regex: /^([^\w\s]*\s*)Mejorar mi plan$/i,
    replace: '$1Mettre à niveau mon forfait'
  },

  // Tabla de cargas (Portal Cargador CHR)
  {
    regex: /^([^\w\s]*\s*)Prueba Adjunta$/i,
    replace: '$1Preuve Jointe'
  },

  // Bloque 1B: Calculadora FR (Vista Ejecutiva y Secciones 2, 3, 4, 6 y 7)
  // +$X / día y $X/TM ➔ +$X / jour y $X/MT
  {
    regex: /^([^\w\s]*\s*)\+\$([\d,]+(?:\.\d+)?)\s*\/\s*d(?:í|i)a$/i,
    replace: (_m, prefix, amount) => `${prefix}+$${amount} / jour`
  },
  {
    regex: /^([^\w\s]*\s*)\$([\d,]+(?:\.\d+)?)\s*\/\s*TM$/i,
    replace: (_m, prefix, amount) => `${prefix}$${amount}/MT`
  },

  // Bloque narrativo: APERÇU COMMERCIAL ET AUDIT DES RISQUES
  {
    regex: /^Tiempo operativo estimado:\s*(.+?)\s*de carga en\s*(.+?)\s*y\s*(.+?)\s*de descarga en\s*(.+?)\.?$/i,
    replace: (_m, loadTime, pol, dischTime, pod) => `Temps opérationnel estimé : ${loadTime.replace(/horas?/gi, 'heures').replace(/días?/gi, 'jours')} de chargement à ${pol} et ${dischTime.replace(/horas?/gi, 'heures').replace(/días?/gi, 'jours')} de déchargement à ${pod}.`
  },
  {
    regex: /^Por la naturaleza de la carg[oa]\s*\((.+?)\),(.*)$/i,
    replace: (_m, cargo, rest) => {
      let frRest = rest;
      if (/se requiere operatividad total/i.test(rest)) {
        frRest = " une opérabilité totale des grues du navire (Geared), des apparaux certifiés et une supervision dédiée de l'arrimage sont requis.";
      } else if (/se requieren bodegas limpias y secas/i.test(rest)) {
        frRest = " des cales propres et sèches, le contrôle des poussières et des systèmes pneumatiques ou transporteurs à bande compatibles au terminal sont requis.";
      } else if (/se requieren grúas y aparejos certificados/i.test(rest)) {
        frRest = " des grues et apparaux certifiés, du matériel de saisissage et un contrôle renforcé de l'arrimage et de la répartition des poids sont requis.";
      } else if (/se requiere capacidad Geared/i.test(rest)) {
        frRest = " une capacité Geared ou Heavy Lift validée, un plan de levage et des apparaux de saisissage certifiés sont requis.";
      } else if (/protección frente a humedad/i.test(rest)) {
        frRest = " des cales propres et sèches, une protection contre l'humidité et une ségrégation conforme à la FDS sont requises.";
      } else if (/disponibilidad de cucharas/i.test(rest)) {
        frRest = " des cales propres, une ventilation adéquate et la disponibilité de bennes preneuses (grabs) ou de transporteurs à bande au port sont requis.";
      } else if (/depende de la plena disponibilidad/i.test(rest)) {
        frRest = " la séquence prévue dépend de la pleine disponibilité des grues du navire (Geared) et d'apparaux certifiés.";
      } else if (/deben confirmarse con POL y POD/i.test(rest)) {
        frRest = " les moyens de manutention, la compatibilité des cales et le plan d'arrimage doivent être confirmés avec POL et POD avant la conclusion.";
      }
      return `Compte tenu de la nature de la cargaison (${translateCapturedFragment(cargo)}),${frRest}`;
    }
  },
  {
    regex: /^La simulación horaria asigna\s*(.+?)\s*h a turnos ordinarios y\s*(.+?)\s*h a Overtime(?:\s*en\s*(.+?))?\.?$/i,
    replace: (_m, ordHours, ot, countries) => `La simulation horaire alloue ${ordHours} h aux vacations ordinaires et ${ot} h en Overtime${countries ? ` en ${countries.replace(/\by\b/g, 'et')}` : ''}.`
  },
  {
    regex: /^La ventana operativa no genera horas de Overtime facturables con las tarifas informadas\.?$/i,
    replace: () => "La fenêtre opérationnelle ne génère pas d'heures d'Overtime facturables selon les tarifs renseignés."
  },
  {
    regex: /^El calado del buque no es compatible con ningún muelle informado; requiere revisión inmediata\.?$/i,
    replace: () => "Le tirant d'eau du navire n'est compatible avec aucun poste à quai renseigné ; révision immédiate requise."
  },
  {
    regex: /^Solo\s*(\d+)\s*de\s*(\d+)\s*muelles admiten el calado del buque;\s*el riesgo de espera en fondeo escala a ALTO\.?$/i,
    replace: (_m, c, t) => `Seuls ${c} des ${t} postes à quai admettent le tirant d'eau du navire ; le risque d'attente en rade passe à ÉLEVÉ.`
  },
  {
    regex: /^El calado es compatible con\s*(\d+)\s*de\s*(\d+)\s*muelles informados\.?$/i,
    replace: (_m, c, t) => `Le tirant d'eau est compatible avec ${c} des ${t} postes à quai renseignés.`
  },
  {
    regex: /^Calado del buque dentro del límite general informado por el puerto\.?$/i,
    replace: () => "Tirant d'eau du navire dans la limite générale renseignée par le port."
  },
  {
    regex: /^No hay matriz de calados por muelle disponible y se requiere validación manual\.?$/i,
    replace: () => "Aucune matrice de tirant d'eau par poste à quai disponible ; validation manuelle requise."
  },
  {
    regex: /^Los ritmos operativos contienen ajustes y elevan el seguimiento a riesgo moderado\.?$/i,
    replace: () => "Les cadences opérationnelles comportent des ajustements, portant le suivi au risque modéré."
  },
  {
    regex: /^No se ha aplicado coste incremental en la PDA por recargos operativos\s*\(FHEX\/SHEX\):\s*(.+?)\.?$/i,
    replace: (_m, amount) => `Aucun coût incrémental appliqué à la PDA pour majorations opérationnelles (FHEX/SHEX) : ${amount}.`
  },
  {
    regex: /^Se ha integrado un coste incremental de\s*(.+?)\s*en la PDA por recargos operativos\s*\(FHEX\/SHEX\)\.?$/i,
    replace: (_m, amount) => `Un coût incrémental de ${amount} a été intégré à la PDA pour majorations opérationnelles (FHEX/SHEX).`
  },

  // Clasificado como: ... ➔ Classifié comme : ...
  {
    regex: /^Clasificado como:\s*(.+)$/i,
    replace: (_m, rest) => `Classifié comme : ${translateCapturedFragment(rest)}`
  },

  // Eficiencia implícita y advertencia de ritmo manual
  {
    regex: /^EFICIENCIA IMPLÍCITA derivada:\s*(.+)$/i,
    replace: (_m, rest) => `EFFICIENCE IMPLICITE dérivée : ${rest.replace(/TM\/d(?:í|i)a/g, 'MT/j').replace(/ciclos\/h/g, 'cycles/h').replace(/grúa\(s\)/g, 'grue(s)')}`
  },
  {
    regex: /^⚠️\s*El ritmo manual supera la capacidad física máxima\s*\((.+?)\s*TM\/d(?:í|i)a\):\s*eficiencia acotada al 100%\.?$/i,
    replace: (_m, cap) => `⚠️ La cadence manuelle dépasse la capacité physique maximale (${cap} MT/j) : efficience plafonnée à 100 %.`
  },
  {
    regex: /^Capacidad máxima al 100%:\s*(.+?)\s*TM\/d(?:í|i)a\.?$/i,
    replace: (_m, cap) => `Capacité maximale à 100 % : ${cap} MT/j.`
  },

  // Referencia de grúas
  {
    regex: /^Ref\.\s*Grúas\s*\(Big Bags\/Pallets\):\s*(.+)$/i,
    replace: (_m, rest) => `Réf. Grues (Big Bags/Palettes) : ${rest.replace(/TM\/D/gi, 'MT/J')}`
  },
  {
    regex: /^Ref\.\s*Grúas\s*\(Bobinas\/Tubos\/Chatarra\):\s*(.+)$/i,
    replace: (_m, rest) => `Réf. Grues (Bobines/Tubes/Ferraille) : ${rest.replace(/TM\/D/gi, 'MT/J')}`
  },

  // Mercancía regulada por CBAM
  {
    regex: /^Mercancía regulada por CBAM\s*·\s*Sector:\s*(.+)$/i,
    replace: (_m, sector) => `Marchandise réglementée par le CBAM · Secteur : ${translateCapturedFragment(sector)}`
  },
  {
    regex: /^Carga no regulada por CBAM\s*·\s*Sector:\s*(.+)$/i,
    replace: (_m, sector) => `Marchandise non réglementée par le CBAM · Secteur : ${sector}`
  },

  // Datos de sincronización y cálculo físico
  {
    regex: /^Última sincronización:\s*(.+)$/i,
    replace: (_m, val) => `Dernière synchronisation : ${val.replace(/·\s*más de\s*(\d+)\s*h/i, '· plus de $1 h')}`
  },
  {
    regex: /^Datos registrados:\s*(.+?)\s*\(Data Bridge\)$/i,
    replace: (_m, date) => `Données enregistrées : ${date} (DataBridge)`
  },
  {
    regex: /^Consumo Neto\s*\(incluye 5% de margen por mal tiempo\):\s*(.+?)\s*T\/D$/i,
    replace: (_m, val) => `Consommation nette (inclut 5% de marge pour intempéries) : ${val} T/J`
  },
  {
    regex: /^Cálculo físico\s+(\d+)\s+DWT$/i,
    replace: (_m, dwt) => `Calcul physique ${dwt} DWT`
  },
  {
    regex: /^Cálculo físico por DWT$/i,
    replace: () => 'Calcul physique par DWT'
  },

  // ZONA NO SECA
  {
    regex: /^ZONA NO[- ]SECA\s*\((.+?)\)$/i,
    replace: (_m, inside) => {
      const frInside = inside.replace(/FUERA\s+ECA/i, 'HORS ECA').replace(/FUERA\s+SECA/i, 'HORS SECA');
      return `ZONE HORS SECA (${frInside})`;
    }
  },

  // AVISO: Riesgo de Demurrage con días libres
  {
    regex: /^AVISO:\s*Riesgo de Demurrage\s*\((.+?)\s*d\s*>\s*(.+?)\s*d\s*libres\)$/i,
    replace: (_m, riskDays, freeDays) => `AVIS : Risque de Surestaries (${riskDays} j > ${freeDays} j libres)`
  },

  // FIO y Simulación de horas ordinarias / Overtime
  {
    regex: /^(.+?):\s*coste\s*\$0\s*para el armador;\s*carga,\s*descarga y estiba corresponden al fletador\.?(?:\s*Simulación:\s*([\d.]+)\s*h\s*ordinarias\s*\+\s*([\d.]+)\s*h\s*Overtime;\s*incremento PDA\s*\$([\d,]+)\.?)?$/i,
    replace: (_m, cond, ordHours, ot, inc) => {
      const base = `${cond} : coût 0 $ pour l'armateur ; chargement, déchargement et arrimage sont à la charge de l'affréteur.`;
      if (ordHours != null && ot != null) {
        return `${base} Simulation : ${ordHours} h ordinaires + ${ot} h Overtime ; supplément PDA $${inc}.`;
      }
      return base;
    }
  },
  {
    regex: /^\$([\d,]+)\s*\(([\d.]+)\s*d\s*·\s*Ninguno\)$/i,
    replace: (_m, cost, days) => `$${cost} (${days} j · Aucun)`
  },
  {
    regex: /^Ninguno\s*\(([\d.]+)\s*d\s*·\s*\$([\d,]+)\)$/i,
    replace: (_m, days, cost) => `Aucun (${days} j · $${cost})`
  },

  // Mercado real y comparativa de precio
  {
    regex: /^Mercado real\s+(.+?)\s*·\s*(\d+)\s+contratos recientes\s*·\s*(\d+)\s+anteriores\s*·\s*([\d,]+)\s*NM\s*·\s*calibración\s*([\d.]+x)\s*·\s*búnker\s*\$([\d,]+)\/t$/i,
    replace: (_m, route, rec, prev, nm, cal, bnk) => `Marché réel ${route} · ${rec} contrats récents · ${prev} précédents · ${nm} NM · étalonnage ${cal} · soutes $${bnk}/t`
  },
  {
    regex: /^PRECIO (SUPERIOR|INFERIOR) A MERCADO\s*\(Dif:\s*\$([\d,.-]+)\)$/i,
    replace: (_m, type, diff) => `PRIX ${type.toUpperCase() === 'SUPERIOR' ? 'SUPÉRIEUR AU' : 'INFÉRIEUR AU'} MARCHÉ (DIF : $${diff})`
  },

  // AUTOMÁTICO - ...
  {
    regex: /^AUTOMÁTICO\s*-\s*(.+)$/i,
    replace: (_m, rest) => `AUTOMATIQUE - ${rest}`
  },
  {
    regex: /^Automático\s*-\s*(.+)$/i,
    replace: (_m, rest) => `Automatique - ${rest}`
  },

  // Margen Máximo Posible
  {
    regex: /^Margen Máximo Posible:\s*\$([\d,.-]+)\/(?:TM|MT)\s*·\s*Margen fletador ajustado:\s*([\d,.-]+)%$/i,
    replace: (_m, maxM, adjM) => `Marge Maximale Possible : $${maxM}/MT · Marge affréteur ajustée : ${adjM} %`
  },

  // Clase detectada
  {
    regex: /^(?:(✅)\s*)?Clase detectada:\s*(.+?)\s*\|\s*Modo:\s*(.+)$/i,
    replace: (_m, icon, cls, mode) => `${icon ? `${icon} ` : ''}Classe détectée : ${cls} | Mode : ${mode}`
  },
  {
    regex: /^Clase detectada:\s*(.+?)\s*\(([\d,]+)\s*DWT\)\.?$/i,
    replace: (_m, cls, dwt) => `Classe détectée : ${cls} (${dwt} DWT).`
  }
];

export default {
  SUPPLEMENTAL_FR_DICT,
  DYNAMIC_FR_PATTERNS,
  translateCapturedFragment
};
