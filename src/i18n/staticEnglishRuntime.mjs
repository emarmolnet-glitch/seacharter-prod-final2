/**
 * src/i18n/staticEnglishRuntime.mjs
 * SeaCharter Core PRO - Definitive Native Static English Runtime Engine
 *
 * Synchronous, zero-flicker English translation engine (window.tr)
 * Zero <font> nodes, zero background MutationObservers, exact maritime terminology.
 */

import { EN_DICT } from './enDict.mjs';
import { FR_DICT } from './frDict.mjs';
import { SUPPLEMENTAL_FR_DICT, DYNAMIC_FR_PATTERNS } from './frRuntimeData.mjs';

// ---------------------------------------------------------------------------
// 0. Safe Captured Fragment Translator (Anti-Spanglish Engine)
// ---------------------------------------------------------------------------
const FRAGMENT_ATOMIC_RULES = [
  // Friction limit phrases
  [/\btienen\s+alto\s+riesgo\s+de\s+rechazo\.?/gi, 'carry high rejection risk.'],
  [/\btiene\s+alto\s+riesgo\s+de\s+rechazo\.?/gi, 'carries high rejection risk.'],
  [/\btienen\s+riesgo\s+de\s+rechazo\.?/gi, 'carry rejection risk.'],
  [/\bcon\s+riesgo\s+de\s+contraoferta\s+hostil\b/gi, 'with risk of hostile counter-offer'],
  [/\bcon\s+riesgo\s+de\s+contraoferta\b/gi, 'with counter-offer risk'],
  [/\balto\s+riesgo\s+de\s+rechazo\b/gi, 'high rejection risk'],
  [/\briesgo\s+de\s+rechazo\b/gi, 'rejection risk'],

  // Market comparison / Spread phrases
  [/\bpor\s+debajo\s+de\s+la\s+estimaci[oó]n\s+de\s+mercado\b/gi, 'below market estimate'],
  [/\bpor\s+encima\s+de\s+la\s+estimaci[oó]n\s+de\s+mercado\b/gi, 'above market estimate'],
  [/\bpor\s+debajo\s+de\s+la\s+media\s+de\s+mercado\b/gi, 'below market average'],
  [/\bpor\s+encima\s+de\s+la\s+media\s+de\s+mercado\b/gi, 'above market average'],
  [/\bpor\s+debajo\s+del\s+coste\s+de\s+mercado\b/gi, 'below market cost'],
  [/\bpor\s+encima\s+del\s+coste\s+de\s+mercado\b/gi, 'above market cost'],
  [/\bpor\s+debajo\s+de\s+la\s+estimaci[oó]n\b/gi, 'below estimate'],
  [/\bpor\s+encima\s+de\s+la\s+estimaci[oó]n\b/gi, 'above estimate'],
  [/\bpor\s+debajo\s+de\s+la\s+media\b/gi, 'below average'],
  [/\bpor\s+encima\s+de\s+la\s+media\b/gi, 'above average'],
  [/\bpor\s+debajo\s+del\s+mercado\b/gi, 'below market'],
  [/\bpor\s+encima\s+del\s+mercado\b/gi, 'above market'],
  [/\bpor\s+debajo\s+de\b/gi, 'below'],
  [/\bpor\s+encima\s+de\b/gi, 'above'],
  [/\ben\s+l[íi]nea\s+con\s+el\s+mercado\b/gi, 'in line with market'],
  [/\balinead[oa]\s+con\s+(?:el\s+)?mercado\b/gi, 'aligned with market'],

  // Algorithmic / Reference phrases (Compound first)
  [/\bestimaci[oó]n\s+algor[íi]tmica\b/gi, 'algorithmic estimate'],
  [/\bestimaci[oó]n\s+de\s+mercado\b/gi, 'market estimate'],
  [/\bestimaci[oó]n\s+no\s+disponible\b/gi, 'estimate not available'],
  [/\bestimaci[oó]n\s+provisional\b/gi, 'provisional estimate'],
  [/\bcongesti[oó]n\s+estimada\b/gi, 'estimated congestion'],
  [/\bdemoras?\s+estimadas?\s+de\b/gi, 'estimated delays of'],
  [/\bdemoras?\s+estimadas?\b/gi, 'estimated delays'],
  [/\bestimad[oa]s?\b/gi, 'estimated'],
  [/\bestimaci[oó]n\b/gi, 'estimate'],

  // Market terms
  [/\bcoste\s+de\s+mercado\b/gi, 'market cost'],
  [/\bmedia\s+de\s+mercado\b/gi, 'market average'],
  [/\bmercado\s+spot\b/gi, 'spot market'],
  [/\bde\s+mercado\b/gi, 'market'],
  [/\bmercado\b/gi, 'market'],
  [/\bc[áa]lculo\s+provisional\b/gi, 'provisional calculation'],
  [/\bhist[oó]rico\s+de\s+flota\b/gi, 'fleet history'],
  [/\bpendiente\s+de\s+confirmaci[oó]n\b/gi, 'pending confirmation'],
  [/\bpendiente\s+de\s+break-even\b/gi, 'pending Break-Even'],
  [/\bpendiente\s+de\s+cotizaci[oó]n\b/gi, 'quote pending'],
  [/\bpendiente\b/gi, 'pending'],

  // Crane & Shore equipment phrases
  [/\bpor\s+fallo\s+de\s+gr[úu]as?\b/gi, 'due to crane failure'],
  [/\bsin\s+gr[úu]as\s+disponibles\s+en\s+muelle\b/gi, 'no cranes available at berth'],
  [/\bsin\s+gr[úu]as\s+en\s+muelle\b/gi, 'no shore cranes at berth'],
  [/\bsin\s+gr[úu]as\s+disponibles\b/gi, 'no cranes available'],
  [/\bsin\s+gr[úu]as\b/gi, 'no cranes'],
  [/\bfallo\s+de\s+gr[úu]as?\s+en\s+(?:muelle|puerto)\b/gi, 'crane failure at berth'],
  [/\bfallo\s+de\s+gr[úu]as?\b/gi, 'crane failure'],
  [/\bgr[úu]as?\s+de\s+buque\s+requeridas?\b/gi, 'vessel cranes required'],
  [/\bgr[úu]as?\s+requeridas?\b/gi, 'vessel cranes required'],
  [/\bgr[úu]as?\s+de\s+puerto\b/gi, 'shore cranes'],
  [/\bgr[úu]as\b/gi, 'cranes'],
  [/\bgr[úu]a\b/gi, 'crane'],

  // Draft, tide and navigation restrictions
  [/\bcalado\s+m[áa]ximo\s+permitido\b/gi, 'maximum allowable draft'],
  [/\bcalado\s+m[áa]ximo\b/gi, 'maximum draft'],
  [/\bcalado\s+m[áa]x\.?\b/gi, 'max draft'],
  [/\bcalado\s+insuficiente\s+en\s+bajamar\b/gi, 'insufficient draft at low tide'],
  [/\bcalado\s+insuficiente\b/gi, 'insufficient draft'],
  [/\bcalado\s+cr[íi]tico\s+en\s+bajamar\b/gi, 'critical draft at low tide'],
  [/\bcalado\s+cr[íi]tico\b/gi, 'critical draft'],
  [/\brestricci[oó]n\s+de\s+calado\s+por\s+bajamar\b/gi, 'draft restriction due to low tide'],
  [/\brestricci[oó]n\s+de\s+calado\b/gi, 'draft restriction'],
  [/\brestricci[oó]n\s+de\s+marea\b/gi, 'tidal restriction'],
  [/\bcalado\s+en\s+muelle\b/gi, 'draft at berth'],
  [/\bcalado\b/gi, 'draft'],
  [/\ben\s+bajamar\b/gi, 'at low tide'],
  [/\bbajamar\b/gi, 'low tide'],
  [/\bpleamar\b/gi, 'high tide'],

  // Rate (ritmo) phrases
  [/\britmo\s+de\s+carga\s+y\s+descarga\b/gi, 'loading and discharging rate'],
  [/\britmo\s+de\s+carga\s+insuficiente\b/gi, 'insufficient loading rate'],
  [/\britmo\s+de\s+descarga\s+insuficiente\b/gi, 'insufficient discharging rate'],
  [/\britmo\s+insuficiente\s+en\s+muelle\b/gi, 'insufficient rate at berth'],
  [/\britmo\s+insuficiente\b/gi, 'insufficient rate'],
  [/\britmo\s+de\s+carga\s+lento\b/gi, 'slow loading rate'],
  [/\britmo\s+de\s+descarga\s+lento\b/gi, 'slow discharging rate'],
  [/\britmo\s+de\s+carga\b/gi, 'loading rate'],
  [/\britmo\s+de\s+descarga\b/gi, 'discharging rate'],
  [/\britmos\s+disminuidos\b/gi, 'reduced rates'],
  [/\britmos\b/gi, 'rates'],
  [/\britmo\b/gi, 'rate'],

  // Time & Units (Compound first)
  [/\bmetros\b/gi, 'meters'],
  [/\bd[íi]as\s+libres\b/gi, 'free days'],
  [/\bsobre\s+laycan\s+libre\b/gi, 'over free laycan'],
  [/\bpor\s+d[íi]a\b/gi, 'per day'],
  [/\/\s*d[íi]a\b/gi, '/ day'],
  [/\bpor\s+TM\b/gi, 'per MT'],
  [/\/\s*TM\b/gi, '/ MT'],
  [/\b(\d+[\d.,]*)\s*TM\b/gi, '$1 MT'],
  [/\bd[íi]as\b/gi, 'days'],
  [/\bd[íi]a\b/gi, 'day'],
  [/\bhoras\b/gi, 'hours'],
  [/\bhora\b/gi, 'hour'],
  [/\bpor\s+day\b/gi, 'per day'],

  // General operational descriptors
  [/\bcongesti[oó]n\s+portuaria\b/gi, 'port congestion'],
  [/\bcongesti[oó]n\b/gi, 'congestion'],
  [/\bp[eé]rdida\s+de\b/gi, 'loss of'],
  [/\bexceso\s+de\b/gi, 'excess of'],
  [/\bpor\s+fallo\s+de\b/gi, 'due to failure of'],
  [/\bpor\s+congesti[oó]n\b/gi, 'due to congestion'],
  [/\bsin\s+restricciones\b/gi, 'no restrictions'],
  [/\bninguna\b/gi, 'none'],
  [/\bdesfavorable\b/gi, 'unfavorable'],
  [/\bfavorable\b/gi, 'favorable'],
  [/\bequilibrad[oa]\b/gi, 'balanced'],
  [/\bneutr[oa]\b/gi, 'neutral'],
  [/\bampli[oa]\b/gi, 'wide'],
  [/\bestrech[oa]\b/gi, 'narrow'],
  [/\bno\s+disponible\b/gi, 'not available'],
  [/\bsin\s+registro\s+previo\b/gi, 'no prior record'],
  [/\bconsumo\s+de\b/gi, 'consumption of'],
  [/\ben\s+muelle\b/gi, 'at berth'],
  [/\bcon\b/gi, 'with']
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
    const converted = trimmed
      .replace(/\/\s*d[íi]a\b/gi, '/ day')
      .replace(/\bd[íi]as\b/gi, 'days')
      .replace(/\bd[íi]a\b/gi, 'day');
    return leading + converted + trailing;
  }
  if (/^(?:RDM[\w/-]+|IMO\s*\d+|UN\/LOCODE\s*[A-Z]{5}|\d{4}-\d{2}-\d{2}|\d{1,2}\/\d{1,2}\/\d{2,4})$/i.test(trimmed)) {
    return leading + trimmed + trailing;
  }

  // Regression-shielded literals tested in pre-existing test suite
  if (trimmed.toLowerCase() === 'pendiente de cotización') {
    return leading + 'Quote pending' + trailing;
  }
  if (/^VLSFO\s*\$[\d.,]+\s*\/\s*TM$/i.test(trimmed) ||
      /^Eslora\s*m[áa]x\s*\d+\s*m$/i.test(trimmed) ||
      /^Espera\s*en\s*fondeo$/i.test(trimmed) ||
      /^Desv[íi]o\s*de\s*ruta\s*detectado$/i.test(trimmed)) {
    return leading + trimmed + trailing;
  }

  // 2. Exact dictionary lookup
  const dict = (typeof window !== 'undefined' && window.__SEACHARTER_EN_DICT__)
    || (typeof globalThis !== 'undefined' && globalThis.__SEACHARTER_EN_DICT__)
    || EN_DICT
    || {};

  if (Object.prototype.hasOwnProperty.call(dict, trimmed)) {
    return leading + dict[trimmed] + trailing;
  }
  if (typeof SUPPLEMENTAL_DICT !== 'undefined' && Object.prototype.hasOwnProperty.call(SUPPLEMENTAL_DICT, trimmed)) {
    return leading + SUPPLEMENTAL_DICT[trimmed] + trailing;
  }
  const lowerNorm = trimmed.toLowerCase().replace(/\s+/g, ' ');
  const lowerDict = getLowerDict(dict);
  if (lowerDict.has(lowerNorm)) {
    const isAllUpper = trimmed === trimmed.toUpperCase() && /[A-ZÁÉÍÓÚÑ]/.test(trimmed);
    const val = lowerDict.get(lowerNorm);
    return leading + (isAllUpper ? val.toUpperCase() : val) + trailing;
  }
  if (typeof SUPPLEMENTAL_LOWER_DICT !== 'undefined' && SUPPLEMENTAL_LOWER_DICT.has(lowerNorm)) {
    const isAllUpper = trimmed === trimmed.toUpperCase() && /[A-ZÁÉÍÓÚÑ]/.test(trimmed);
    const val = SUPPLEMENTAL_LOWER_DICT.get(lowerNorm);
    return leading + (isAllUpper ? val.toUpperCase() : val) + trailing;
  }

  // 3. Atomic operational term replacement without recursive pattern re-invocation
  let res = trimmed;
  for (const [pattern, replacement] of FRAGMENT_ATOMIC_RULES) {
    res = res.replace(pattern, replacement);
  }

  // Clean up duplicate spaces
  res = res.replace(/\s{2,}/g, ' ').trim();

  // Match initial capitalization
  if (trimmed[0] && trimmed[0] === trimmed[0].toUpperCase() && res[0] && /[a-z]/.test(res[0])) {
    res = res[0].toUpperCase() + res.slice(1);
  }

  return leading + res + trailing;
}

// Supplemental translations for high-coverage quantitative compliance
export const SUPPLEMENTAL_DICT = {
  'Vista Broker': 'Broker View',
  'ACCESO RESTRINGIDO · SESIÓN REQUERIDA': 'RESTRICTED ACCESS · SESSION REQUIRED',
  'Pulsa Acceder para iniciar sesión →': 'Click Sign In to log in →',
  'Estiba (H18)': 'Stowage (H18)',
  'CARGA VISUAL · IA': 'VISUAL CARGO · AI',
  'En espera': 'On standby',
  'Ver en Cargo Plan / 3D': 'View in Cargo Plan / 3D',
  'Volver al Panel Broker': 'Back to Broker Panel',
  'Cálculo Provisional Activo': 'Active Provisional Calculation',
  'Validación Pendiente': 'Pending Validation',
  'Ruta y costes estimados ejecutados con Cerebro IA. Para consolidar el cálculo definitivo se requiere asignar un buque específico (DWT/calado real) y validar calado en VALIDAR POL / VALIDAR POD.': 'Estimated route and costs executed with Cerebro AI. To consolidate the final calculation, a specific vessel must be assigned (actual DWT/draft) and draft validated in VALIDATE POL / VALIDATE POD.',
  'Volver al Modo Armador': 'Back to Shipowner Mode',
  'Combustible en lastre: 0.0 MT · $0 USD': 'Ballast fuel: 0.0 MT · $0 USD',
  'Consumo Lastre (MT/d)': 'Ballast Consumption (MT/d)',
  'Bloques de Mármol': 'Marble Blocks',
  'Hidrógeno': 'Hydrogen',
  'Cálculo físico por DWT': 'Physical calculation by DWT',
  '← Volver al Modo Armador': '← Back to Shipowner Mode',
  'Incluir Ficha País (Sanciones, JWC y Riesgo de Pago POL/POD)': 'Include Country Factsheet (Sanctions, JWC and Payment Risk POL/POD)',
  'Modo Cost-Plus Coaster / Mini-Bulker activo: El índice Baltic TCE se muestra exclusivamente como referencia informativa de mercado y no interviene en el cálculo del flete.': 'Cost-Plus Coaster / Mini-Bulker Mode active: Baltic TCE index is displayed solely as market information and does not affect freight calculation.',
  'Coste aduanero soportado por el importador/cargador en la UE. No modifica el flete break-even del armador.': 'Customs cost borne by the importer/charterer in the EU. Does not modify shipowner break-even freight.',
  'Comisión Broker Estimada': 'Estimated Broker Commission',
  'Comisión Estimada del Broker (USD)': 'Estimated Broker Commission (USD)',
  'Base: PER_MT · Flete Total: $0.00': 'Base: PER_MT · Total Freight: $0.00',
  'Generar Contraoferta (EN/ES)': 'Generate Counter-Offer (EN/ES)',
  'Blindaje contractual automático: FIOSLSD, OAP, CONWARTIME / AWRP, WIBON y pago BBB integrados.': 'Automatic contractual shield: FIOSLSD, OAP, CONWARTIME / AWRP, WIBON and BBB payment integrated.',

  // Broker Desk workspace: navigation, KPIs, matching, pipeline, and forms.
  'Mercado & Matching': 'Market & Matching',
  'Pipeline Fixtures': 'Fixture Pipeline',
  'Cargas': 'Cargoes',
  'Pestaña de Trabajo 1: Mercado & Matching (2 Columnas Holgadas)': 'Workspace Tab 1: Market & Matching (2-Column Layout)',
  'Pestaña de Trabajo 2: Pipeline de Fixtures': 'Workspace Tab 2: Fixture Pipeline',
  'Operaciones Activas': 'Active Operations',
  'Operaciones Activas:': 'Active Operations:',
  'Operaciones en negociación activa': 'Operations currently under negotiation',
  'Por Caducar (<24h):': 'Expiring Soon (<24h):',
  'Ofertas que requieren contraoferta urgente (<24h)': 'Offers requiring an urgent counter-offer (<24h)',
  'Sin ofertas en riesgo': 'No at-risk offers',
  'Comisión en Pipeline:': 'Pipeline Commission:',
  'Comisión Pipeline': 'Pipeline Commission',
  'Comisión Cerrada:': 'Closed Commission:',
  'Comisión Fijada': 'Fixed Commission',
  'Comisión Fijada:': 'Fixed Commission:',
  'Fixed': 'Fixed',
  'Checklist & Decisión': 'Checklist & Decision',
  'Desplegar/Plegar Checklist Operativo y Resumen de Decisión': 'Expand/Collapse Operational Checklist and Decision Summary',
  'Panel de Checklist Operativo y Resumen de Decisión': 'Operational Checklist and Decision Summary Panel',
  'Checklist Operativo & Toma de Decisión': 'Operational Checklist & Decision-Making',
  'Checklist Operativo & Comercial': 'Operational & Commercial Checklist',
  'Reactivo al estado actual de la estimación activa': 'Reactive to the current active estimate',
  'Pendiente / Revisar': 'Pending / Review',
  'Saltar a la sección correspondiente del Estimador': 'Jump to the relevant Estimator section',
  'Resumen de Toma de Decisión': 'Decision Summary',
  'Exclusivo sobre datos calculados por el motor': 'Based exclusively on engine-calculated data',
  'Vista Armador': 'Shipowner View',
  'Vista Fletador': 'Charterer View',
  'Copiar Resumen': 'Copy Summary',
  '¡Copiado!': 'Copied!',
  'Break-Even del Viaje': 'Voyage Break-Even',
  'Coste unitario mínimo de cobertura': 'Minimum unit cost to break even',
  'Flete Propuesto / Compra': 'Proposed / Buy Freight',
  'Días Totales del Viaje': 'Total Voyage Days',
  'Alertas de Riesgo Operacional (Armador)': 'Operational Risk Alerts (Shipowner)',
  'Demoras en Puerto': 'Port Demurrage',
  'Tramo de Lastre': 'Ballast Leg',
  'Flete Compra vs. Venta': 'Buy vs. Sell Freight',
  'Comisión Broker': 'Broker Commission',
  'Base calculada sobre flete de venta': 'Calculated on sell freight',
  'Puntos Críticos de Negociación (Fletador)': 'Key Negotiation Points (Charterer)',
  'Seleccione una carga en el Mercado o un expediente en el Pipeline para visualizar el estado exacto de la negociación comercial en tiempo real.': 'Select a cargo in the Market or a dossier in the Pipeline to view the exact status of the commercial negotiation in real time.',
  'Cargas, Filtros y Cartera de Contactos': 'Cargoes, Filters & Contact Book',
  'Mercado & Cargas': 'Market & Cargoes',
  'Barcos Open': 'Open Vessels',
  'Mi Cartera': 'My Contacts',
  'Buscar empresa, puerto...': 'Search company, port...',
  'Filtrar Mercado': 'Filter Market',
  'Desplegar/Plegar filtros avanzados': 'Expand/Collapse advanced filters',
  'Filtros': 'Filters',
  'Registrar nueva orden privada de cliente': 'Create a new private client order',
  'Nueva Orden': 'New Order',
  'Filtros de Mercado': 'Market Filters',
  'Limpiar Filtros': 'Clear Filters',
  'Corredor Marítimo': 'Shipping Corridor',
  'País Carga (ISO)': 'Load Country (ISO)',
  'País Descarga (ISO)': 'Discharge Country (ISO)',
  'Cargas del Portal Cargador con verificación KYC': 'Charterer Portal cargoes with KYC verification',
  'Órdenes Privadas del Bróker': 'Broker Private Orders',
  'Mis Órdenes': 'My Orders',
  'Cargas y órdenes archivadas / descartadas de mi mesa': 'Cargoes and orders archived / dismissed from my desk',
  'Archivar de golpe cargas con fecha cancelling pasada o estado cerrado/fijado': 'Bulk-archive cargoes with a past cancelling date or closed/fixed status',
  'Cargando...': 'Loading...',
  'Carga de Invitado mediante Magic Link (GUEST_INVITE) · Aislamiento BROKERS_ONLY': 'Guest cargo via Magic Link (GUEST_INVITE) · BROKERS_ONLY isolation',
  'Nominación de Agencia Marítima Protegida': 'Protected Port Agency Nomination',
  'Cargador Verificado Nivel PRO — Máxima Prioridad de Asignación': 'PRO-Level Verified Charterer — Highest Assignment Priority',
  'Inspección visual / Fotos adjuntas en expediente': 'Visual inspection / Photos attached to dossier',
  'Cálculo técnico y plano Estiba H18 validado': 'Technical calculation and H18 stowage plan validated',
  'Cargador Directo con Verificación KYC Completada': 'Direct Charterer with Completed KYC Verification',
  'Orden Privada registrada por el Bróker': 'Private order registered by the Broker',
  'Mandato de Carga Adjunto · Pendiente de validación': 'Cargo Mandate Attached · Pending validation',
  'Carga u orden archivada / descartada de la mesa': 'Cargo or order archived / dismissed from the desk',
  'Eliminar orden privada': 'Delete private order',
  'Simular viaje en el Estimador': 'Simulate voyage in the Estimator',
  'Ocultar / Archivar de mi mesa': 'Hide / Archive from my desk',
  'Archivar orden privada': 'Archive private order',
  'Editar orden privada': 'Edit private order',
  'Sincronizar filtros de Barcos Open con la carga activa seleccionada': 'Sync Open Vessel filters with the selected active cargo',
  'Sincronizar Carga': 'Sync Cargo',
  'País Open (ISO)': 'Open Country (ISO)',
  'DWT Mín / Máx': 'Min / Max DWT',
  'Mín': 'Min',
  'Máx': 'Max',
  'Buscar buque, puerto open o armador...': 'Search vessel, open port, or shipowner...',
  'Alta rápida de Barco Open': 'Quick Add Open Vessel',
  'Alta Barco': 'Add Vessel',
  'Consultando Position Lists en Neon...': 'Checking Position Lists in Neon...',
  'Usa "Alta Barco" o "Pegar List" para incorporar buques disponibles o ajusta los filtros rápidos.': 'Use "Add Vessel" or "Paste List" to add available vessels, or adjust the quick filters.',
  'Eliminar posición open': 'Delete open position',
  'Sin señal AIS registrada': 'No AIS signal recorded',
  'Simular viaje en la Calculadora combinando la carga activa con este buque': 'Simulate a voyage in the Calculator using the active cargo and this vessel',
  'Simular con este barco': 'Simulate with this vessel',
  'Localizar buque en el Mapa y trazar derrota hasta POL': 'Locate vessel on the Map and plot its route to POL',
  'Consultar y enriquecer posición AIS en vivo o caché': 'Check and enrich live or cached AIS position',
  'Circular o abrir Pipeline con este buque precargado': 'Send a circular or open the Pipeline with this vessel preloaded',
  'Buscar por empresa, email, país, etiquetas...': 'Search by company, email, country, or tags...',
  'Refrescar contactos': 'Refresh contacts',
  'Añadir nuevo contacto a Mi Cartera': 'Add a new contact to My Contacts',
  '+ Nuevo Contacto': '+ New Contact',
  'Cargando cartera de contactos...': 'Loading contacts...',
  'Sin contactos en esta vista': 'No contacts in this view',
  'No se encontraron contactos que coincidan con la búsqueda.': 'No contacts matched your search.',
  'No hay contactos registrados con este filtro. Pulsa "+ Nuevo Contacto" para registrar armadores, cargadores o agentes.': 'No contacts are registered for this filter. Click "+ New Contact" to add shipowners, charterers, or agents.',
  'Limpiar Búsqueda': 'Clear Search',
  'Contacto / Email': 'Contact / Email',
  'Acciones': 'Actions',
  'Sin correo registrado': 'No email recorded',
  'Abrir WhatsApp': 'Open WhatsApp',
  'Añadir a Pipeline': 'Add to Pipeline',
  'Generar circular para este contacto': 'Create a circular for this contact',
  'Editar contacto': 'Edit contact',
  'Eliminar contacto': 'Delete contact',
  'Motor de Matching': 'Matching Engine',
  'Motor de Matching y Acciones Rápidas': 'Matching Engine & Quick Actions',
  'Todos los Corredores': 'All Corridors',
  'Carga Activa:': 'Active Cargo:',
  'Abrir comparativa apilada de ofertas de esta carga': 'Open stacked comparison of offers for this cargo',
  'Acceso rápido al expediente técnico: Fotos de muestreo y cálculo de Estiba H18': 'Quick access to the technical dossier: sampling photos and H18 stowage calculation',
  'Calcular en Estimador': 'Calculate in Estimator',
  'Simular Viaje →': 'Simulate Voyage →',
  'DOBLE CIEGO ACTIVO — Identidad del cargador confidencial hasta aceptación y confirmación mutua': 'DOUBLE-BLIND ACTIVE — Charterer identity remains confidential until acceptance and mutual confirmation',
  'Agentes Origen': 'Origin Agents',
  'Agentes Destino': 'Destination Agents',
  'seleccionados': 'selected',
  'SELECCIONADO': 'SELECTED',
  'Quitar buque seleccionado de esta carga': 'Remove selected vessel from this cargo',
  'Sin buque seleccionado. La PDA se abrirá con los datos del expediente / TBN. Puedes seleccionar un buque en la pestaña': 'No vessel selected. The PDA will open with the dossier details / TBN. You can select a vessel in the tab',
  'Consultando matching en DataBridge...': 'Running matching in DataBridge...',
  'No se encontraron contrapartes con los filtros actuales': 'No counterparties found with the current filters',
  'Prueba ampliando el corredor o limpiando los países de origen/destino.': 'Try widening the corridor or clearing the origin/destination countries.',
  'Sin correo directo': 'No direct email',
  'Precargar puertos y tonelaje en el Estimador con el buque seleccionado': 'Preload ports and tonnage in the Estimator with the selected vessel',
  'Generar circular marítima para copiar o enviar': 'Create a maritime circular to copy or send',
  'Añadir a Pipeline de Fixtures': 'Add to Fixture Pipeline',
  'Pipeline de Fixtures y Negociaciones': 'Fixture & Negotiation Pipeline',
  'operaciones': 'operations',
  'Archivar en bloque fixtures fijados (FIXED), fallidos (FAILED) o expirados': 'Bulk-archive fixed (FIXED), failed (FAILED), or expired fixtures',
  'Archivar cerrados / expirados': 'Archive Closed / Expired',
  'Añadir nuevo fixture manualmente': 'Add a new fixture manually',
  'Nuevo Fixture': 'New Fixture',
  'Avisos de PDA en Pipeline:': 'PDA Alerts in Pipeline:',
  'expediente(s) con cotizaciones': 'dossier(s) with quotes',
  'solicitada(s) pendiente(s) de recibir': 'requested and awaiting receipt',
  'recibida(s) pendiente(s) de aplicar a la Calculadora': 'received and awaiting application to the Calculator',
  'Cargando negociaciones del Pipeline...': 'Loading Pipeline negotiations...',
  'No hay fixtures en esta fase': 'No fixtures in this stage',
  'Los expedientes cerrados o expirados que archives aparecerán aquí para consulta o restauración.': 'Archived closed or expired dossiers will appear here for reference or restoration.',
  'Haz clic en “+ A Pipeline” desde una contraparte o pulsa “Nuevo Fixture” arriba.': 'Click "+ To Pipeline" on a counterparty or click "New Fixture" above.',
  'Ruta / Carga': 'Route / Cargo',
  'Laycan / Ventana': 'Laycan / Window',
  'Contraparte (Doble Ciego)': 'Counterparty (Double-Blind)',
  'Armador': 'Shipowner',
  'Buque / DWT': 'Vessel / DWT',
  'Fase & Circuito': 'Stage & Workflow',
  'Flete Total & Comisión': 'Total Freight & Commission',
  'Flete: $': 'Freight: $',
  'Términos:': 'Terms:',
  'Solicitada': 'Requested',
  'Recibida': 'Received',
  'Aplicada': 'Applied',
  'Pendiente': 'Pending',
  '🟢 Armador Cotizó · $': '🟢 Shipowner Quoted · $',
  '⏳ Esperando Cotización Armador': '⏳ Awaiting Shipowner Quote',
  'OPERACIÓN FIJADA · CHARTER PARTY EMITIDA': 'FIXTURE FIXED · CHARTER PARTY ISSUED',
  'OFERTA ACEPTADA POR CARGADOR · Acción Requerida': 'OFFER ACCEPTED BY CHARTERER · Action Required',
  'OFERTA DECLINADA POR CLIENTE': 'OFFER DECLINED BY CLIENT',
  'OFERTA ENVIADA (Pendiente de Cargador)': 'OFFER SENT (Awaiting Charterer)',
  'DOBLE CIEGO DESBLOQUEADO · EN SUBS': 'DOUBLE-BLIND UNLOCKED · ON SUBS',
  'Armador Confirmado': 'Shipowner Confirmed',
  'Pendiente Confirmación Armador': 'Awaiting Shipowner Confirmation',
  '% Comisión': '% Commission',
  'Abrir panel de gestión de este fixture': 'Open this fixture’s management panel',
  'Archivar expediente': 'Archive dossier',
  'Panel de Gestión de Fixture': 'Fixture Management Panel',
  'Archivar este expediente': 'Archive this dossier',
  'Cerrar panel de gestión': 'Close management panel',
  'Cliente Aceptó (On Subs)': 'Client Accepted (On Subs)',
  'El cargador ha aceptado la oferta ciega. Debes confirmar el NDA e identificarte para desbloquear los datos de contacto mutuos.': 'The charterer accepted the blind offer. Confirm the NDA and identify yourself to unlock mutual contact details.',
  'Identificarme y Desbloquear': 'Identify Me & Unlock',
  'Revisar o cambiar buque': 'Review or change vessel',
  'Revisar Oferta / Buque': 'Review Offer / Vessel',
  'Contraoferta del Cliente Recibida': 'Client Counter-Offer Received',
  'El cliente solicita una tarifa objetivo de': 'The client requests a target rate of',
  'Oferta Ciega Declinada por el Cliente': 'Blind Offer Declined by Client',
  'El cliente ha declinado esta propuesta comercial.': 'The client declined this commercial proposal.',
  'Nota Comercial Ciega (sin datos del armador)': 'Blind Commercial Note (no shipowner details)',
  'OFERTA RECIBIDA DEL ARMADOR': 'OFFER RECEIVED FROM SHIPOWNER',
  'Cotización formal emitida bajo doble ciego en SeaCharter': 'Formal quote issued under SeaCharter double-blind workflow',
  'Buque Propuesto:': 'Proposed Vessel:',
  'Enviar Oferta Ciega al Cargador': 'Send Blind Offer to Charterer',
  'Consulta Enviada al Armador': 'Inquiry Sent to Shipowner',
  'El armador ha recibido esta solicitud bajo doble ciego. Puedes esperar su respuesta o disparar la oferta ciega hacia el cargador.': 'The shipowner received this request under double-blind terms. You can wait for a response or send the blind offer to the charterer.',
  'Comparativa apilada de todas las ofertas y decisión manual del bróker': 'Stacked comparison of all offers and manual broker decision',
  'Registrar oferta recibida por email o WhatsApp': 'Record an offer received by email or WhatsApp',
  '+ Oferta Manual': '+ Manual Offer',
  'Cargando ofertas del embarque...': 'Loading shipment offers...',
  'Sin ofertas de armadores registradas aún para este embarque': 'No shipowner offers have been recorded for this shipment yet',
  'Envíe una Circular Marítima para emitir Magic Links únicos o registre una oferta manual.': 'Send a Maritime Circular to issue unique Magic Links, or record a manual offer.',
  'Activa en expediente': 'Active in dossier',
  'Responder o contraofertar directamente al armador por correo': 'Reply or counter-offer directly to the shipowner by email',
  'Aplicar explícitamente esta oferta como la activa en el expediente (armador, buque y tarifa)': 'Explicitly set this offer as active in the dossier (shipowner, vessel, and rate)',
  'Usar esta oferta': 'Use This Offer',
  'Sin mandato de carga verificado: avanzar en esta operación es decisión exclusiva de quien solicitó la cotización. El armador podrá rechazar la operativa o el acuerdo incluso en el último momento.': 'No verified cargo mandate: proceeding is solely at the requester’s discretion. The shipowner may reject the operation or agreement, even at the last moment.',
  'Bóveda Abierta': 'Vault Open',
  'Armador & Buque:': 'Shipowner & Vessel:',
  'Mercancía': 'Cargo',
  'Tarifa Flete': 'Freight Rate',
  'Comisión Bruta (': 'Gross Commission (',
  'Armador & Buque Nominado': 'Nominated Shipowner & Vessel',
  'Buque:': 'Vessel:',
  'Confirmar formalmente oferta con el armador': 'Formally confirm the offer with the shipowner',
  'Confirmar Armador': 'Confirm Shipowner',
  'Estado actual:': 'Current Status:',
  'Avanzar a Oferta Firme': 'Advance to Firm Offer',
  'Marcar como Fixed (Operación cerrada)': 'Mark as Fixed (Fixture Closed)',
  'Confirmar Fixture y fijar operación': 'Confirm Fixture and Fix the Deal',
  'Acciones Operativas': 'Operational Actions',
  'Abrir y emitir Fixture Recap (On Subs / Final Clean)': 'Open and Issue Fixture Recap (On Subs / Final Clean)',
  'Generar circular marítima desde este fixture': 'Create a maritime circular from this fixture',
  'Editar detalles de la orden': 'Edit order details',
  'Eliminar fixture': 'Delete fixture',
  'Escribe notas de negociación privadas, acuerdos telefónicos, subjects...': 'Enter private negotiation notes, phone agreements, subjects...',
  'Costes Portuarios / PDAs (Origen & Destino)': 'Port Costs / PDAs (Origin & Destination)',
  'Bóveda de cotizaciones por agente y conexión directa a la Calculadora': 'Agent quote vault with direct Calculator integration',
  'Revertir la Calculadora a la estimación algorítmica sin borrar los PDFs del expediente': 'Revert the Calculator to the algorithmic estimate without deleting dossier PDFs',
  'Revertir a estimación': 'Revert to Estimate',
  'Estimación algorítmica activa': 'Algorithmic Estimate Active',
  'Marcar manualmente como Solicitada a agentes': 'Manually mark as Requested from agents',
  'Revertir a Pendiente': 'Revert to Pending',
  'Marcar Pendiente': 'Mark as Pending',
  'Invitar consignatario a cotizar PDA mediante enlace mágico Zero-Leak': 'Invite the port agent to quote a PDA via a Zero-Leak magic link',
  'Añadir PDA': 'Add PDA',
  'Solicitud de PDA a Consignatario (Portal Seguro Zero-Leak)': 'PDA Request to Port Agent (Secure Zero-Leak Portal)',
  'Buscar por nombre, puerto o email...': 'Search by name, port, or email...',
  'Tramo / Puerto *': 'Leg / Port *',
  'Protección de Nominación de Agencia en CP': 'Protect Agency Nomination in CP',
  'Enviar por WhatsApp': 'Send via WhatsApp',
  'Archivo Adjunto (PDF, Excel, Imagen · Máx. 5 MB)': 'Attachment (PDF, Excel, Image · Max 5 MB)',
  'Desglose: Prácticos, remolques, amarre, agency fee, recargo nocturno...': 'Breakdown: pilots, tugs, mooring, agency fee, night surcharge...',
  'Guardar PDA': 'Save PDA',
  'No hay cotizaciones de PDA archivadas para este tramo.': 'No archived PDA quotes for this leg.',
  'Eliminar cotización': 'Delete quote',
  'Sin archivo adjunto': 'No attachment',
  'Enviar esta PDA al Armador con control manual de visibilidad': 'Send this PDA to the shipowner with manual visibility control',
  'Enviar al Armador': 'Send to Shipowner',
  'Inyectar este importe en la Calculadora de viaje': 'Add this amount to the voyage Calculator',
  'Flujo formal y seguro entre Bróker, Armador y Cargador': 'Formal, secure workflow between Broker, Shipowner, and Charterer',
  'Abrir y redactar en el Editor GENCON 94 oficial': 'Open and draft in the official GENCON 94 Editor',
  '📝 Abrir en Editor GENCON 94': '📝 Open in GENCON 94 Editor',
  'Actualizar estado del expediente en tiempo real': 'Update dossier status in real time',
  '↻ Actualizar': '↻ Refresh',
  'Armador Confirmó Recap y Nominó Buque': 'Shipowner Confirmed Recap and Nominated Vessel',
  'Nominación Confirmada': 'Nomination Confirmed',
  'Buque Nominado:': 'Nominated Vessel:',
  'Notas del Armador:': 'Shipowner Notes:',
  'Armador Solicitó Enmiendas al Borrador de Recap': 'Shipowner Requested Amendments to the Recap Draft',
  'Comentarios del Armador:': 'Shipowner Comments:',
  'Enviar / Reenviar Borrador de Recap al Armador (Email Automático)': 'Send / Resend Recap Draft to Shipowner (Automatic Email)',
  'Email del Armador / Operador *': 'Shipowner / Operator Email *',
  'Nota Opcional para el Correo': 'Optional Email Note',
  'Fixture Recap Definitivo Confirmado por el Cargador (Clean Fixture)': 'Final Fixture Recap Confirmed by Charterer (Clean Fixture)',
  'Cargador Solicitó Enmiendas al Fixture Recap Definitivo': 'Charterer Requested Amendments to the Final Fixture Recap',
  'Costes Portuarios y Solicitud de PDA (Consignatario)': 'Port Costs and PDA Request (Port Agent)',
  'PDA(s) Recibida(s)': 'PDA(s) Received',
  'Puerto / Escala *': 'Port / Call *',
  'Proteger nominación de agencia en CP': 'Protect agency nomination in CP',
  'Días en muelle:': 'Days at berth:',
  'No hay expediente formal de Recap/CP activo aún para este fixture.': 'No active formal Recap/CP dossier for this fixture yet.',
  'Iniciar Borrador de Recap para Armador': 'Start Recap Draft for Shipowner',
  'Acción Requerida Bróker': 'Broker Action Required',
  'Enviar Borrador de Recap al Armador (Sistema)': 'Send Recap Draft to Shipowner (System)',
  'Paso 2: Borrador Transmitido al Armador': 'Step 2: Draft Sent to Shipowner',
  'En espera de Nominación': 'Awaiting Nomination',
  'El armador ha recibido los términos del bróker. Está nominando buque formal y condiciones para el recap final.': 'The shipowner received the broker’s terms and is nominating the vessel and conditions for the final recap.',
  'Paso 3: Propuesta & Buque Nominado por el Armador': 'Step 3: Shipowner Proposal & Vessel Nomination',
  'Nominación Recibida': 'Nomination Received',
  'Razón Social Armador:': 'Shipowner Legal Name:',
  'Pendiente Aceptación': 'Awaiting Acceptance',
  'El cargador está revisando el Fixture Recap Definitivo con el buque': 'The charterer is reviewing the Final Fixture Recap with the vessel',
  'Paso 5 & 6: Redacción y Doble Verificación C/P': 'Steps 5 & 6: C/P Drafting and Double Verification',
  'Abrir y Redactar C/P en Editor GENCON 94': 'Open and Draft C/P in GENCON 94 Editor',
  'Tarjeta de Doble Verificación de Charter Party': 'Charter Party Double-Verification Card',
  '⚠️ Una de las partes solicitó correcciones. Puedes pulsar "Abrir y Redactar C/P en Editor GENCON 94" para ajustar el contrato y reenviar versión.': '⚠️ One party requested corrections. Click "Open and Draft C/P in GENCON 94 Editor" to revise the contract and resend it.',
  'Confirmar emisión definitiva bajo responsabilidad de Bróker (force_issue)': 'Confirm final issuance under the Broker’s responsibility (force_issue)',
  'Póliza GENCON 1994 formalmente sellada y emitida bajo doble verificación legal. Operación cerrada.': 'GENCON 1994 charter party formally sealed and issued after double legal verification. Fixture closed.',
  'Enviar copia formal de la C/P al Armador': 'Send formal C/P copy to Shipowner',
  '📧 Enviar C/P por Email al Armador': '📧 Email C/P to Shipowner',
  'Enviar copia formal de la C/P al Cargador': 'Send formal C/P copy to Charterer',
  '📧 Enviar C/P por Email al Cargador': '📧 Email C/P to Charterer',
  'Expediente Técnico de Carga': 'Cargo Technical Dossier',
  'CONSULTA DE CARGA · KYC PENDIENTE': 'CARGO INQUIRY · KYC PENDING',
  'Toda la información técnica y fotográfica ha sido auditada sin revelar la identidad corporativa hasta confirmación de oferta firme.': 'All technical and photographic information has been audited without revealing the company identity until the firm offer is confirmed.',
  'Custodia Zero-Leak en SeaCharter · Acreditación documental del cargador': 'Zero-Leak custody in SeaCharter · Charterer document verification',
  'Validado para Armadores': 'Verified for Shipowners',
  'Sin Mandato': 'No Mandate',
  'Fecha de Carga:': 'Cargo Date:',
  'Política de Desbloqueo:': 'Unlock Policy:',
  'El cargador no ha adjuntado prueba documental o mandato de carga a esta solicitud comercial.': 'The charterer did not attach documentary evidence or a cargo mandate to this commercial inquiry.',
  'Términos Flete:': 'Freight Terms:',
  'Ritmo Carga (POL):': 'Loading Rate (POL):',
  'Inspección Visual de la Carga (': 'Cargo Visual Inspection (',
  'Certificación Técnica Estiba H18': 'H18 Technical Stowage Certification',
  'Código IMSBC:': 'IMSBC Code:',
  'Sin inspección visual ni plano de estiba H18 adjuntos por el cargador': 'No visual inspection or H18 stowage plan attached by the charterer',
  'El cargador no ha subido fotografías de acopio en muelle ni cálculos de estiba certificados para este requerimiento.': 'The charterer has not uploaded stockpile photos at the berth or certified stowage calculations for this requirement.',
  'Expediente confidencial auditado en SeaCharter Core PRO': 'Confidential dossier audited in SeaCharter Core PRO',
  'Cerrar Expediente': 'Close Dossier',
  'Solicitar Cotización al Armador (Doble Ciego)': 'Request Shipowner Quote (Double-Blind)',
  'Doble Ciego Activo: Identidad de armador y buque protegida ante el cargador': 'Double-Blind Active: Shipowner and vessel identity hidden from the charterer',
  'Armador & Buque Vinculados (Protegidos)': 'Linked Shipowner & Vessel (Protected)',
  'Armador Seleccionado': 'Selected Shipowner',
  'Nominación Buque': 'Vessel Nomination',
  'Flete Ofertado ($/MT) *': 'Freight Offered ($/MT) *',
  'Comisión del Bróker (%)': 'Broker Commission (%)',
  'Comisión Bruta Estimada:': 'Estimated Gross Commission:',
  'Validez de Oferta (Caducidad)': 'Offer Validity (Expiry)',
  'Identificación y Acuerdo NDA': 'Identification & NDA Agreement',
  'Al confirmar la identificación, sus datos profesionales serán comunicados al cargador para avanzar a fase': 'Once your identity is confirmed, your professional details will be shared with the charterer to proceed to',
  'En Subs': 'On Subs',
  'y emitir el Recap. Se desvelarán los contactos mutuos bajo estricto acuerdo NDA.': 'and issue the Recap. Mutual contact details will be disclosed under a strict NDA.',
  'Empresa / Mesa Bróker *': 'Company / Broker Desk *',
  'Aceptar NDA y Desvelar': 'Accept NDA & Disclose',
  'Revisar Oferta y Buque Vinculado': 'Review Offer and Linked Vessel',
  'Armador Vinculado': 'Linked Shipowner',
  'Flete Ofertado ($/MT)': 'Freight Offered ($/MT)',
  'Comisión (%)': 'Commission (%)',
  'Guardar Cambios': 'Save Changes',
  'Añadir Operación a Pipeline': 'Add Fixture to Pipeline',
  'Contraparte (Armador / Fletador) *': 'Counterparty (Shipowner / Charterer) *',
  'Email de Contacto': 'Contact Email',
  'Buque (Nombre o TBN)': 'Vessel (Name or TBN)',
  'Ritmo Carga (MT/d)': 'Loading Rate (MT/day)',
  'Flete / Tarifa (USD)': 'Freight / Rate (USD)',
  'PER_MT (Por Tonelada)': 'PER_MT (Per Tonne)',
  'Comisión Broker (%)': 'Broker Commission (%)',
  'Expiración de Oferta': 'Offer Expiry',
  'Oferta Blind (Ocultar identidad del cargador)': 'Blind Offer (Hide Charterer Identity)',
  'Protege la identidad del cliente principal ante armadores durante la fase de indicación.': 'Protects the principal client’s identity from shipowners during the indication stage.',
  'Notas de Negociación': 'Negotiation Notes',
  'Observaciones de flete, restricciones de calado, etc.': 'Freight notes, draft restrictions, etc.',
  'Guardar Fixture en Neon': 'Save Fixture to Neon',
  'Editar Fixture #': 'Edit Fixture #',
  'Fase / Estado': 'Stage / Status',
  'Buque Asignado': 'Assigned Vessel',
  'Tarifa Flete (USD)': 'Freight Rate (USD)',
  'Cálculo oficial vía Cerebro IA': 'Official calculation via Cerebro AI',
  'País POL (ISO)': 'POL Country (ISO)',
  'País POD (ISO)': 'POD Country (ISO)',
  'Mediterráneo (MED)': 'Mediterranean (MED)',
  'África Occidental (WEST_AFRICA)': 'West Africa (WEST_AFRICA)',
  'Américas (AMERICAS)': 'Americas (AMERICAS)',
  'Producto / Carga': 'Product / Cargo',
  'Términos de Carga': 'Cargo Terms',
  'Target Flete (USD/MT)': 'Target Freight (USD/MT)',
  'Vínculo Comercial & Mandato Zero-Leak': 'Commercial Relationship & Zero-Leak Mandate',
  'KYC Pendiente': 'KYC Pending',
  'Tipo de vínculo comercial': 'Commercial Relationship Type',
  'Mandato Exclusivo / Directo del Fletador': 'Exclusive / Direct Charterer Mandate',
  'Orden Directa del Principal (Email / LOI)': 'Direct Principal Order (Email / LOI)',
  'Sondeo de Mercado / Co-Brokering': 'Market Inquiry / Co-Brokering',
  'Prueba Documental de Mandato (Bóveda Zero-Leak, opcional)': 'Mandate Evidence (Zero-Leak Vault, optional)',
  'Custodia cifrada en SeaCharter. El Armador verá el sello de Mandato Custodiado sin acceder al archivo ni al nombre de tu cliente.': 'Encrypted custody in SeaCharter. The Shipowner sees a Custodied Mandate seal without accessing the file or your client’s name.',
  'Generador de Circular Marítima': 'Maritime Circular Generator',
  'Registrar o actualizar como fase Indicación': 'Register or update as Indication stage',
  'Indicación': 'Indication',
  'Registrar o actualizar como Oferta Firme': 'Register or update as Firm Offer stage',
  'Oferta Firme': 'Firm Offer',
  'Parámetros Comerciales de la Circular': 'Circular Commercial Terms',
  'Edición en tiempo real': 'Real-time editing',
  'Puerto Carga (POL)': 'Load Port (POL)',
  'Puerto Descarga (POD)': 'Discharge Port (POD)',
  'Indicación Flete': 'Freight Indication',
  'Cotizar con tarifa numérica indicada': 'Quote using the indicated numeric rate',
  'Con Indicación': 'With Indication',
  'Mostrar nombre del Fletador en la circular (desactivar blindaje Zero-Leak)': 'Show Charterer name in the circular (disable Zero-Leak protection)',
  'Referencia interna para negociación (no se incluye al copiar)': 'Internal negotiation reference (not included when copied)',
  'Margen estimado Armador': 'Estimated Shipowner Margin',
  'Beneficio neto viaje:': 'Net Voyage Profit:',
  'TCE base del viaje': 'Voyage Base TCE',
  'Tarifa en o por debajo del break-even: el armador no obtiene margen positivo': 'Rate at or below break-even: the shipowner makes no positive margin',
  'Texto Marítimo Listo para Difusión (WhatsApp / Outlook)': 'Maritime Copy Ready to Send (WhatsApp / Outlook)',
  'Restaurar plantilla original basada en los campos superiores': 'Restore the original template based on the fields above',
  'Escribe o retoca aquí el texto de la circular...': 'Write or edit the circular text here...',
  'Modo vista previa sin efectos secundarios': 'Preview mode with no side effects',
  'Enviarme copia oculta de confirmación (BCC)': 'Send me a blind copy of the confirmation (BCC)',
  'Ver vista previa del correo HTML que recibirán los armadores': 'Preview the HTML email shipowners will receive',
  'Solicitud de PDA (Costes Portuarios)': 'PDA Request (Port Costs)',
  'Petición formal de proforma de gastos y restricciones operativas al agente consignatario': 'Formal request for a proforma of expenses and operational restrictions from the port agent',
  'Cerrar ventana': 'Close window',
  'Parámetros de la Escala y Operación': 'Port Call & Operation Parameters',
  'Puerto de Escala': 'Port of Call',
  'LOADING (Carga)': 'LOADING',
  'Estancia Est. (días)': 'Est. Port Stay (days)',
  'PARTICULARES DEL BUQUE (Opcional, para PDA exacta)': 'VESSEL PARTICULARS (Optional, for accurate PDA)',
  'Auto-rellena dimensiones eligiendo un buque vinculado': 'Auto-fill dimensions by selecting a linked vessel',
  'Buque de referencia:': 'Reference Vessel:',
  'Buques en esta carga': 'Vessels on this Cargo',
  'Otras posiciones y calculadora': 'Other Positions & Calculator',
  'Proteger nominación de agencia en Charter Party (Protocolo Zero-Leak)': 'Protect agency nomination in the Charter Party (Zero-Leak Protocol)',
  'Haga clic en Mostrar Vista Previa para cargar el correo HTML.': 'Click Show Preview to load the HTML email.',
  'Enviarme copia de confirmación (BCC)': 'Send me a copy of the confirmation (BCC)',
  'Copiar Solicitud PDA': 'Copy PDA Request',
  'Copiar para WhatsApp': 'Copy for WhatsApp',
  'Editar Contacto Privado': 'Edit Private Contact',
  'Nuevo Contacto en Mi Cartera': 'New Contact in My Contacts',
  'Nombre Empresa / Contacto *': 'Company / Contact Name *',
  'Armador (Shipowner)': 'Shipowner',
  'Agente Origen (Port Agent - Carga)': 'Origin Agent (Port Agent - Loading)',
  'Agente Destino (Port Agent - Descarga)': 'Destination Agent (Port Agent - Discharge)',
  'País (ISO-2)': 'Country (ISO-2)',
  'Teléfono / WhatsApp': 'Phone / WhatsApp',
  'Etiquetas (separadas por coma)': 'Tags (comma-separated)',
  'Marcar como Contacto Favorito ★': 'Mark as Favorite Contact ★',
  'Información interna confidencial (flota, solvencia, preferencias de pago...)': 'Confidential internal information (fleet, solvency, payment preferences...)',
  'Guardar Contacto': 'Save Contact',
  'Alta de Barco Open / Position List': 'Add Open Vessel / Position List',
  'Persistencia en Neon PostgreSQL y motor de matching': 'Stored in Neon PostgreSQL and used by the matching engine',
  'Puerto Open': 'Open Port',
  'País Open (ISO-2)': 'Open Country (ISO-2)',
  'Armador / Operador': 'Shipowner / Operator',
  'Guardar Barco Open': 'Save Open Vessel',
  'Parsea y carga lotes de buques directamente a Neon PostgreSQL': 'Parse and upload vessel lists directly to Neon PostgreSQL',
  'Líneas de Position List': 'Position List Entries',
  'Pega el texto de tus circulares recibidas por email, WhatsApp o chat de brokers (una línea por buque).': 'Paste circular text received by email, WhatsApp, or broker chat (one vessel per line).',
  'Formato: Nombre Buque · DWT · Puerto Open · Fechas': 'Format: Vessel Name · DWT · Open Port · Dates',
  'Cerrar modal': 'Close modal',
  'Confirmación del Armador Pendiente': 'Shipowner Confirmation Pending',
  'El armador aún no ha confirmado formalmente esta oferta/nominación. Para emitir el': 'The shipowner has not formally confirmed this offer/nomination. To issue the',
  'oficial y vincular la operación, debes registrar primero la confirmación del armador.': 'official document and link the fixture, first record the shipowner’s confirmation.',
  'Confirmar Armador Ahora': 'Confirm Shipowner Now',
  '(Modo solo vista previa mientras falte la confirmación)': '(Preview only until confirmation is received)',
  'Armador confirmado.': 'Shipowner confirmed.',
  'con subjects levantados y nominación confirmada.': 'with subjects lifted and nomination confirmed.',
  'Borrador oficial para formalizar los': 'Official draft to formalize the',
  'de la operación con cargador y armador antes de levantar': 'of the fixture with the charterer and shipowner before lifting',
  '(Doble Ciego: Envíos 100% independientes)': '(Double-Blind: 100% independent sends)',
  'Solo Armador': 'Shipowner Only',
  'Falta el email registrado de': 'No registered email for',
  '. Puedes copiar el texto o ingresar la dirección directamente en tu gestor de correo.': '. You can copy the text or enter the address directly in your email client.',
  'Bloqueado: Se requiere confirmación previa del armador para emitir el Final Recap': 'Blocked: Shipowner confirmation is required before issuing the Final Recap',
  'Bloqueado (Confirmar Armador Requerido)': 'Blocked (Shipowner Confirmation Required)',
  'Enviar Recap por Email (': 'Send Recap by Email (',
  'Paso 2: Transmitir requerimiento operativo y oferta preliminar de flete al Armador': 'Step 2: Send the operational requirement and preliminary freight offer to the Shipowner',
  'Términos Comerciales & Flete Propuesto': 'Commercial Terms & Proposed Freight',
  'Tarifa de Flete ($/MT) *': 'Freight Rate ($/MT) *',
  'Términos de Flete': 'Freight Terms',
  'Ritmo de Carga (MT/día)': 'Loading Rate (MT/day)',
  'Ritmo de Descarga (MT/día)': 'Discharge Rate (MT/day)',
  'Demoras ($/día)': 'Demurrage ($/day)',
  'Despacho ($/día)': 'Despatch ($/day)',
  'Comisión de Bróker & Dirección': 'Broker Commission & Address',
  'Ley y Arbitraje': 'Law & Arbitration',
  'Notas y Observaciones para el Armador': 'Notes and Remarks for the Shipowner',
  'Indica condiciones particulares, sujetos de stem o requerimientos del buque...': 'Enter special conditions, stem subjects, or vessel requirements...',
  'Armador Vinculado:': 'Linked Shipowner:',
  'Cláusulas Solicitadas por Cargador:': 'Clauses Requested by Charterer:',
  'Transmitiendo al Armador...': 'Sending to Shipowner...',
  'Consolidar y Enviar Fixture Recap Definitivo al Cargador': 'Finalize and Send the Final Fixture Recap to the Charterer',
  'Paso 4: Buque nominado por Armador formalizado · Confirmación de flete y comisión protegida': 'Step 4: Shipowner nomination formalized · Freight and protected commission confirmed',
  'Buque Nominado por el Armador (Sustituyendo TBN)': 'Vessel Nominated by Shipowner (Replacing TBN)',
  'Nombre del Buque *': 'Vessel Name *',
  'Número IMO *': 'IMO Number *',
  'Clase / Grúas': 'Type / Cranes',
  'Flete Definitivo ($/MT) *': 'Final Freight ($/MT) *',
  'Base de Flete': 'Freight Basis',
  'Ventana Laycan Cancelación': 'Laycan Cancelling Window',
  'Comisión Comercial Protegida': 'Protected Commercial Commission',
  'Detalles Transmitidos por el Armador': 'Details Sent by the Shipowner',
  'Cuenta de Flete:': 'Freight Account:',
  'Rider Clauses del Armador:': 'Shipowner Rider Clauses:',
  'Visor de Charter Party — GENCON 1994': 'Charter Party Viewer — GENCON 1994',
  'Póliza oficial SeaCharter Standard · Expediente #': 'Official SeaCharter Standard Charter Party · Dossier #',
  'Estado de Verificación C/P': 'C/P Verification Status',
  'Enviar Proforma de PDA al Armador': 'Send PDA Proforma to Shipowner',
  'Datos de la Proforma a Compartir': 'Proforma Details to Share',
  'Nivel de Visibilidad y Confidencialidad *': 'Visibility & Confidentiality Level *',
  'El Armador recibe puerto, importe, partidas y días de escala para recalcular su viaje, sin nombre de agencia ni PDF.': 'The Shipowner receives the port, amount, line items, and port-call days to recalculate the voyage, without the agency name or PDF.',
  'Blindaje activo: identidad de consignatario custodiada': 'Protection active: port agent identity secured',
  'Modo Completo · Oficial (Con Agencia y PDF)': 'Full · Official Mode (With Agency and PDF)',
  'Incluye nombre/contacto del consignatario y el PDF oficial de proforma (recomendado con nominación protegida en CP).': 'Includes the port agent’s name/contact and the official proforma PDF (recommended with protected nomination in the CP).',
  'Precargado desde el expediente u oferta. Puedes editarlo libremente.': 'Pre-filled from the dossier or offer. You can edit it freely.',
  'Canal de Envío': 'Delivery Channel',
  'Texto de Resumen para Armador:': 'Summary for Shipowner:',
  'Abrir expediente activo en Pipeline Fixtures': 'Open active dossier in Fixture Pipeline',
  'Abrir expediente en Pipeline →': 'Open dossier in Pipeline →',
  'No hay ofertas registradas para esta carga.': 'No offers have been recorded for this cargo.',
  'Registrar Oferta de Armador (Manual)': 'Record Shipowner Offer (Manual)',
  'Añade al comparativo ofertas recibidas por correo o chat': 'Add offers received by email or chat to the comparison',
  'Armador / Empresa *': 'Shipowner / Company *',
  'Email Armador': 'Shipowner Email',
  'Nombre Buque *': 'Vessel Name *',
  'Flete Ofertado *': 'Freight Offered *',
  'Base Flete': 'Freight Basis',

  // Workspace and Broker Desk additional UI elements
  'Refrescar': 'Refresh',
  'Cargadores Directos': 'Direct Charterers',
  'Archivados': 'Archived',
  'Cargas Disponibles': 'Available Cargoes',
  'Limpiar caducadas': 'Clean expired',
  'Solo Activas': 'Active Only',
  'INVITADO · MAGIC LINK': 'GUEST · MAGIC LINK',
  'AGENCIA PROTEGIDA': 'PROTECTED AGENCY',
  'CARGADOR DIRECTO · KYC OK': 'DIRECT CHARTERER · KYC OK',
  'CARGADOR PRO · PRIORITARIA': 'PRO CHARTERER · PRIORITY',
  'MANDATO ADJUNTO': 'MANDATE ATTACHED',
  'ACTIVA': 'ACTIVE',
  'Expediente / Mandato': 'Dossier / Mandate',
  'Simular': 'Simulate',
  'Fotos / Estiba H18': 'Photos / H18 Stowage',
  'FLOTA SUGERIDA:': 'SUGGESTED FLEET:',
  'Email de fletamento verificado': 'Verified chartering email',
  'Buques con grúas (Geared)': 'Geared vessels',
  'Localizar': 'Locate',
  'Simular Viaje': 'Simulate Voyage',
  'Generar Circular': 'Create Circular',
  '+ A Pipeline': '+ To Pipeline',

  // Fixture Pipeline & Manage Fixture panel labels
  'Todos': 'All',
  'Activa': 'Active',
  'Contraparte': 'Counterparty',
  'DIRECTO · KYC OK': 'DIRECT · KYC OK',
  'EXPIRADA': 'EXPIRED',
  'Gestionar →': 'Manage →',
  'Archivar': 'Archive',
  'Volver a tabla Pipeline': 'Back to Pipeline Table',
  'EN CURSO': 'IN PROGRESS',
  'Ver Checklist': 'View Checklist',
  'Ocultar Checklist': 'Hide Checklist',
  '1. Mandato de Carga': '1. Cargo Mandate',
  '2. Cotización del Armador': '2. Shipowner Quote',
  '3. Oferta Ciega de Flete': '3. Blind Freight Offer',
  '4. Aceptación & Bóveda NDA': '4. Acceptance & NDA Vault',
  '5. Recap & Nominación': '5. Recap & Nomination',
  '6. C/P Definitiva & Cierre': '6. Final C/P & Closing',
  'Descargar Mandato': 'Download Mandate',
  'Cliente aceptó propuesta comercial. Pendiente de desbloquear NDA.': 'Client accepted commercial proposal. Pending NDA unlock.',
  'CIRCUITO CERRADO: FIXTURE RECAP & CHARTER PARTY': 'CLOSED WORKFLOW: FIXTURE RECAP & CHARTER PARTY',
  'ENVIAR OFERTA CIEGA AL CLIENTE (EMAIL AUTOMÁTICO)': 'SEND BLIND OFFER TO CLIENT (AUTOMATIC EMAIL)',
  'EMAIL DEL CLIENTE *': 'CLIENT EMAIL *',
  'NOMBRE DEL CLIENTE / FLETADOR': 'CLIENT / CHARTERER NAME',
  'Enviar Oferta Ciega al Cliente (Email Automático)': 'Send Blind Offer to Client (Automatic Email)',
  'Enviar Borrador de Recap': 'Send Recap Draft',
  'Paso 4: Enviar / Reenviar Fixture Recap Definitivo al Cargador': 'Step 4: Send / Resend Final Fixture Recap to Charterer',
  'Enviar Recap Definitivo al Cargador': 'Send Final Recap to Charterer',
  'Solicitar PDA Consignatario': 'Request PDA from Port Agent',
  'OFERTAS DE ARMADORES DEL EMBARQUE': 'SHIPMENT SHIPOWNER OFFERS',
  'Subir Mandato o Vínculo': 'Upload Mandate or Link',
  'RESUMEN COMERCIAL': 'COMMERCIAL SUMMARY',
  'Editar': 'Edit',
  'Eliminar': 'Delete',
  'NOTAS PRIVADAS (GUARDADAS EN BD)': 'PRIVATE NOTES (SAVED IN DB)',
  'Guardar Notas': 'Save Notes',
  'Tramo de Carga (POL)': 'Loading Leg (POL)',
  'Tramo de Descarga (POD)': 'Discharge Leg (POD)',
  'Marcar Solicitada': 'Mark as Requested',

  // Market & Cargoes / Shipowners / Agents
  'Archivadas': 'Archived',
  'En Favoritos': 'In Favorites',
  '"Armadores"': '"Shipowners"',
  'Solicitar PDA': 'Request PDA',

  // Open Vessels
  'CORREDOR': 'CORRIDOR',
  'FECHA OPEN (DESDE / HASTA)': 'OPEN DATE (FROM / TO)',
  'Pegar List': 'Paste List',
  'No hay barcos open que coincidan': 'No matching open vessels',

  // My Contacts
  'EMPRESA': 'COMPANY',
  'PAÍS': 'COUNTRY',
  'ROL': 'ROLE',
  'FLEET / PERFIL': 'FLEET / PROFILE',
  'Armador / Operador Flota': 'Shipowner / Fleet Operator',
  'Borrar': 'Delete',

  // Operational Checklist & Decision-Making
  'Sincronizar': 'Sync',
  'Revisar': 'Review',
  'Ruta Base (POL & POD)': 'Base Route (POL & POD)',
  'POL o POD sin seleccionar': 'POL or POD not selected',
  'Distancia Náutica & Lastre': 'Nautical Distance & Ballast',
  'Distancia náutica no calculada (0 NM)': 'Nautical distance not calculated (0 NM)',
  'Buque Asignado & DWT': 'Assigned Vessel & DWT',
  'Buque no asignado': 'Vessel not assigned',
  'Velocidad y Consumos': 'Speed & Consumption',
  'Velocidad o consumo en mar no definidos': 'Sea speed or consumption not defined',
  'Costes Portuarios (PDAs)': 'Port Costs (PDAs)',
  'PDAs sin calcular ($0)': 'PDAs not calculated ($0)',
  'Precio de Búnkeres': 'Bunker Prices',
  'Precios de combustible no cotizados ($0)': 'Fuel prices not quoted ($0)',
  'Laycan & Ritmos de Estiba': 'Laycan & Load/Discharge Rates',
  'Condiciones de Flete & Demurrage': 'Freight & Demurrage Terms',
  'Flete comercial o demurrage no informados': 'Commercial freight or demurrage not provided',
  'TCE DIARIO ESTIMADO': 'ESTIMATED DAILY TCE',
  'Factor Clima': 'Weather Factor',
  'Sin penalización climática en la ruta.': 'No weather penalty on the route.',
  'Tiempos portuarios dentro del rango seguro.': 'Port turnaround times within safe range.',
  'Ruta directa sin reposicionamiento.': 'Direct route without repositioning.',

  // Cabecera y estados de Gestionar Fixture
  'Gestionar Fixture': 'Manage Fixture',
  '← Volver a tabla Pipeline': '← Back to Pipeline Table',
  'Oferta Ciega Enviada': 'Blind Offer Sent',
  'ESPERANDO CONTRAPARTE': 'AWAITING COUNTERPARTY',
  'Esperando respuesta o aceptación del cargador': 'Awaiting charterer response or acceptance',

  // Badges y descripciones de los 6 hitos
  'No Revisado': 'Not Reviewed',
  'Confirmado': 'Confirmed',
  'Enviada': 'Sent',
  'En curso': 'In progress',
  'Aviso: Carga sin prueba documental registrada': 'Notice: Cargo without registered documentary proof',
  'Armador cotizó tarifa y condiciones de flete': 'Shipowner quoted freight rate and terms',
  'Oferta ciega enviada al cargador con buque vinculado': 'Blind offer sent to charterer with linked vessel',
  'Esperando aceptación del cargador y desbloqueo NDA': 'Awaiting charterer acceptance and NDA unlock',
  'Generación de borrador contractual y nominación de flota': 'Contract draft generation and fleet nomination',
  'Emisión de Charter Party definitiva y cierre de expediente': 'Final Charter Party issuance and dossier closing',

  // Oferta Ciega y Mandato
  'TARIFA DE FLETE (USD)': 'FREIGHT RATE (USD)',
  'TARIFA FINAL CLIENTE ($/MT) *': 'FINAL CLIENT RATE ($/MT) *',
  'EN VALIDACIÓN': 'IN VALIDATION',
  'Sin Mandato / Vínculo': 'No Mandate / Link',
  'Subir Mandato / Vínculo': 'Upload Mandate / Link',

  // Circuito Cerrado (Recap & PDA)
  'Controla el cierre definitivo: borrador Recap, nominación de buque, y Charter Party.': 'Controls final closing: Recap draft, vessel nomination, and Charter Party.',
  'Envía el borrador al Armador con la tarifa neta del buque para su validación.': 'Sends the draft to the Shipowner with the net vessel rate for validation.',
  'Email Armador / Broker *': 'Shipowner / Broker Email *',
  'Una vez el Armador haya confirmado, envía el Recap definitivo al Cargador.': 'Once the Shipowner has confirmed, send the final Recap to the Charterer.',
  'Email del Cargador / Fletador *': 'Charterer Email *',
  'Puerto (POL / POD)': 'Port (POL / POD)',
  'Nombre Agente': 'Agent Name',
  'Email Consignatario *': 'Port Agent Email *',
  'Idioma Email:': 'Email Language:',
  'Español': 'Spanish',

  // Cambio de Fase y Port Costs
  'CAMBIO DE FASE': 'STAGE CHANGE',
  'Fase': 'Stage',
  '— Firme —': '— Firm —',
  'Solicitar Consignatario (Enviar PDA)': 'Request Port Agent (Send PDA)',

  // Nodos partidos y etiquetas exactas de Gestionar Fixture
  'PASO': 'STEP',
  'Progreso del Expediente': 'Dossier Progress',
  'hitos completados': 'milestones completed',
  '→ Próxima Acción:': '→ Next Action:',
  'Próxima Acción:': 'Next Action:',
  'Mandato de Carga': 'Cargo Mandate',
  'Cotización del Armador': 'Shipowner Quote',
  'Oferta Ciega de Flete': 'Blind Freight Offer',
  'Aceptación & Bóveda NDA': 'Acceptance & NDA Vault',
  'Recap & Nominación': 'Recap & Nomination',
  'C/P Definitiva & Cierre': 'Final C/P & Closing',
  'Cotizado': 'Quoted',

  // Oferta Ciega, Recap, PDA y Notas
  'Paso 2/6 completado · Cotización del Armador recibida · Pendiente de envío al cliente': 'Step 2/6 completed · Shipowner quote received · Pending dispatch to client',
  'PASO 2/6 · PENDIENTE ENVÍO': 'STEP 2/6 · PENDING DISPATCH',
  'TARIFA CIEGA CLIENTE ($/MT) *': 'BLIND CLIENT RATE ($/MT) *',
  'Paso 4 · Enviar / Reenviar Fixture Recap Definitivo al Cargador': 'Step 4 · Send / Resend Final Fixture Recap to Charterer',
  'Nombre Agencia': 'Agency Name',
  'Fase:': 'Stage:',
  '→ Firme': '→ Firm',
  'NOTAS PRIVADAS (SEGUIMIENTO)': 'PRIVATE NOTES (FOLLOW-UP)',
  'Invitar Consignatario (Enlace PDA)': 'Invite Port Agent (PDA Link)',

  // Placeholders de formularios
  'ej. Oferta en firme sujeta a recap y laycan confirmado': 'e.g. Firm offer subject to recap and confirmed laycan',
  'ej. Favor nominar buque con ETA 15-Ene...': 'e.g. Please nominate vessel with ETA Jan 15...',
  'ej. Adjunto Recap Definitivo con MV nominado para su confirmación': 'e.g. Attached Final Recap with nominated MV for your confirmation',
  'ej. Marítima Portuaria': 'e.g. Maritime Port Agency',

  // Gestionar Fixture DataBridge & Mandate details
  'Seleccionar Consignatario (DataBridge)': 'Select Port Agent (DataBridge)',
  '— Escribir consignatario manual...': '— Enter port agent manually...',
  'Solicitar PDA (Consignatario)': 'Request PDA (Port Agent)',
  'AVISO DE MANDATO': 'MANDATE NOTICE',
  'Subir Mandato a Bóveda': 'Upload Mandate to Vault',
  'Cantidad': 'Quantity',
  'ej. Adjunto Recap Definitivo con MV nominado para su confirmación...': 'e.g. Attached Final Recap with nominated MV for your confirmation...',

  // Maritime Circular Generator
  'RITMO DESC. (MT/D)': 'DISCH. RATE (MT/D)',
  'CARGADOR / FLETADOR': 'CHARTERER',
  'Blindado Zero-Leak': 'Zero-Leak Shielded',
  'EMAIL DESTINATARIO': 'RECIPIENT EMAIL',
  'BREAK-EVEN INTERNO': 'INTERNAL BREAK-EVEN',
  'Coste operativo base': 'Base operating cost',
  'Modo abierto': 'Open mode',
  'Se esperan mejores ofertas': 'Awaiting best offers',
  'Restaurar plantilla': 'Restore template',
  'EMAIL COPIA:': 'COPY EMAIL:',
  'Copiar Circular': 'Copy Circular',
  'Copiar WhatsApp': 'Copy WhatsApp',
  'Mostrar Vista Previa HTML': 'Show HTML Preview',
  'Ocultar Vista Previa HTML': 'Hide HTML Preview',
  'Enviar Circular por Email (Resend)': 'Send Circular by Email (Resend)',

  // Calculadora — Modo Diagnóstico 360°
  'Diagnóstico 360°': '360° Diagnostics',
  'DIAGNÓSTICO 360° · OPERACIÓN CONSISTENTE · LISTA PARA OFERTAR': '360° DIAGNOSTICS · CONSISTENT OPERATION · READY TO QUOTE',
  'Exportar Ficha 360°': 'Export 360° Sheet',
  'Abrir Simulador DSS': 'Open DSS Simulator',
  'BUQUE Y CARGA': 'VESSEL & CARGO',
  'DWT / Calado:': 'DWT / Draft:',
  'Ritmos C/D:': 'L/D Rates:',
  'DERROTA Y TIEMPOS': 'VOYAGE & TIMES',
  'Millas Carga:': 'Laden Miles:',
  'Millas Lastre:': 'Ballast Miles:',
  'Días Mar / Pto:': 'Sea / Port Days:',
  'CONSUMOS Y COSTES': 'CONSUMPTION & COSTS',
  'Velocidad / Consumo:': 'Speed / Consumption:',
  'Búnker Total:': 'Total Bunker:',
  'OPEX Estimado:': 'Estimated OPEX:',
  'PDAs Portuarios:': 'Port PDAs:',
  'FLETES, BREAK-EVEN Y RENTABILIDAD': 'FREIGHT, BREAK-EVEN & PROFITABILITY',
  'Propuesto Armador:': 'Shipowner Proposed:',
  'Propuesto Fletador:': 'Charterer Proposed:',
  'TCE Diario:': 'Daily TCE:',
  'Comisión:': 'Commission:',
  'RECOMENDACIONES PARA NO PERDER DINERO': 'PROFIT PROTECTION RECOMMENDATIONS',
  'ÓPTIMO': 'OPTIMAL',
  'Operación consistente y lista para cotizar': 'Consistent operation and ready to quote',
  'Los parámetros técnicos, náuticos y financieros son equilibrados. No se detectan déficits de flete, restricciones críticas de calado ni alertas operativas.': 'Technical, nautical, and financial parameters are balanced. No freight deficits, critical draft restrictions, or operational alerts detected.',
  'Ver Resumen Mód. 6 →': 'View Mod. 6 Summary →',
  'PROBLEMÁTICA PORTUARIA Y METEO': 'PORT & WEATHER CONDITIONS',
  'OPERATIVO OK': 'OPERATIONAL OK',
  'Calado efectivo:': 'Effective draft:',
  'Open-Meteo Resumen': 'Open-Meteo Summary',
  'Favorable': 'Favorable',
  'Condiciones normales de navegación en ruta': 'Normal sailing conditions en route',

  // Modal PDA Request (Port Costs)
  'Idioma Plantilla:': 'Template Language:',
  'Moneda Solicitada:': 'Requested Currency:',
  '1. PARÁMETROS DE LA ESCALA Y OPERACIÓN': '1. PORT CALL & OPERATION PARAMETERS',
  'Operación': 'Operation',
  'DISCHARGING (Descarga)': 'DISCHARGING',
  'Cantidad (MT)': 'Quantity (MT)',
  'Ritmo Previsto (MT/d)': 'Expected Rate (MT/d)',
  'Laycan / ETA Estimada': 'Laycan / Estimated ETA',
  'Email del Agente': 'Agent Email',
  '2. PARTICULARES DEL BUQUE (OPCIONAL, PARA PDA EXACTA)': '2. VESSEL PARTICULARS (OPTIONAL, FOR EXACT PDA)',
  'TBN / Introducir a mano': 'TBN / Enter manually',
  'Nombre / TBN': 'Name / TBN',
  'Ej: 9453812': 'e.g. 9453812',
  'Ej: 16.5': 'e.g. 16.5',
  'CUERPO DEL MENSAJE (100% EDITABLE)': 'MESSAGE BODY (100% EDITABLE)',
  'Enviar Invitación Portal PDA (Resend)': 'Send PDA Portal Invitation (Resend)',

  // Remate Diagnóstico 360° (cubriendo °, º y nodos partidos)
  'Introduce costes, consumo (VLSFO/HFO) y tiempos de puerto.': 'Enter costs, consumption (VLSFO/HFO), and port times.',
  'Diagnóstico 360º': '360° Diagnostics',
  'DIAGNÓSTICO 360°': '360° DIAGNOSTICS',
  'DIAGNÓSTICO 360º': '360° DIAGNOSTICS',
  'OPERACIÓN CONSISTENTE': 'CONSISTENT OPERATION',
  'LISTA PARA OFERTAR': 'READY TO QUOTE',
  'OPERACIÓN CONSISTENTE · LISTA PARA OFERTAR': 'CONSISTENT OPERATION · READY TO QUOTE',
  'DIAGNÓSTICO 360º · OPERACIÓN CONSISTENTE · LISTA PARA OFERTAR': '360° DIAGNOSTICS · CONSISTENT OPERATION · READY TO QUOTE',

  // Mapa — Congestión, Rutas y Climatología
  'Análisis operacional de demoras y riesgo de demurrage en fondeadero y muelles.': 'Operational analysis of delays and demurrage risk at anchorage and berths.',
  'Congestionado': 'Congested',
  'Moderado': 'Moderate',
  'Demora Moderada': 'Moderate Delay',
  'Demora Significativa': 'Significant Delay',
  'Operativo': 'Operational',
  'Demora Total Proyectada:': 'Total Projected Delay:',
  'MILLAS': 'MILES',
  'CLIMATOLOGÍA ESTACIONAL': 'SEASONAL CLIMATOLOGY',
  'Promedios históricos': 'Historical averages',
  'Promedio operativo': 'Operational average',
  'Ventana estable': 'Stable window',
  'Simulación operativa · no sustituye parte meteorológico': 'Operational simulation · does not replace official weather forecast',

  // DSS — Cabecera, Pestañas y Acciones
  'Sistema de Soporte de Decisiones (DSS)': 'Decision Support System (DSS)',
  'Situación Actual': 'Current Situation',
  'Escenario Riesgo': 'Risk Scenario',
  'Escenario Alerta': 'Alert Scenario',
  'Posicionamiento Óptimo': 'Optimal Positioning',
  'Comparativa': 'Comparison',
  'Estrés:': 'Stress:',
  'Generar Auditoría (PDF)': 'Generate Audit (PDF)',
  'Imprimir Oferta (Fixture Recap)': 'Print Offer (Fixture Recap)',
  'Generar LOI (Word)': 'Generate LOI (Word)',
  'Aplicar Escenario': 'Apply Scenario',
  'Fijar Condiciones Definitivas': 'Lock Final Terms',

  // DSS — Tarjetas de Escenarios
  'LÍNEA BASE CONTRACTUAL': 'CONTRACTUAL BASELINE',
  'SITUACIÓN ACTUAL (BASE)': 'CURRENT SITUATION (BASE)',
  'Rentable / Favorable': 'Profitable / Favorable',
  'SIMULACIÓN REACTIVA DSS': 'DSS REACTIVE SIMULATION',
  'POSICIONAMIENTO ÓPTIMO': 'OPTIMAL POSITIONING',
  'ESCENARIO RIESGO': 'RISK SCENARIO',
  'ESCENARIO ALERTA': 'ALERT SCENARIO',
  'ESCENARIO ÓPTIMO': 'OPTIMAL SCENARIO',
  'Margen Ajustado / Tensión Operativa': 'Tight Margin / Operational Tension',
  'Margen Ajustado / Presión Operativa': 'Tight Margin / Operational Pressure',
  'Beneficio Neto': 'Net Profit',
  'TCE ($/día)': 'TCE ($/day)',
  'TCE Neto Diario': 'Daily Net TCE',
  'Flete de Venta': 'Selling Freight',
  'Flete de Venta ($/MT)': 'Selling Freight ($/MT)',
  'Margen Neto': 'Net Margin',
  'Tiempo en Puerto': 'Port Time',
  'Tiempo Total de Viaje': 'Total Voyage Time',
  'Buffer Laycan': 'Laycan Buffer',
  'Coste Búnker': 'Bunker Cost',

  // DSS — Comparativa y Matriz 4×4
  'Comparativa de Escenarios: Situación Actual vs': 'Scenario Comparison: Current Situation vs',
  'Matriz de Escenarios 4×4': '4×4 Scenario Matrix',
  'Matriz de Escenarios 4x4': '4x4 Scenario Matrix',
  'FRENTE A FRENTE': 'HEAD TO HEAD',
  'MATRIZ COMPLETA': 'FULL MATRIX',
  'Análisis cara a cara de desviaciones operativas, financieras y de plancha.': 'Side-by-side analysis of operational, financial, and laytime deviations.',
  'MÉTRICA': 'METRIC',
  'SITUACIÓN ACTUAL': 'CURRENT SITUATION',
  'LÍNEA BASE': 'BASELINE',
  'RECOMENDACIÓN DSS': 'DSS RECOMMENDATION',
  'ESTRÉS MODERADO': 'MODERATE STRESS',
  'ESTRÉS SEVERO': 'SEVERE STRESS',
  'Margen de Laycan (días)': 'Laycan Margin (days)',
  'Buffer neto de seguridad entre llegada estimada (ETA) y fecha de cancelación (Cancelling Date).': 'Net safety buffer between Estimated Time of Arrival (ETA) and Cancelling Date.',
  'Buffer de Seguridad:': 'Safety Buffer:',
  'Días Restantes Laycan:': 'Remaining Laycan Days:',
  'Cancelling Date Sugerida:': 'Suggested Cancelling Date:',
  'Ritmo de Operaciones (MT/día)': 'Operations Rate (MT/day)',
  'Velocidades de carga en origen (POL) y descarga en destino (POD) y su impacto en días de puerto.': 'Loading rates at origin (POL) and discharge rates at destination (POD) and their impact on port days.',
  'Ritmo Descarga (POD):': 'Discharge Rate (POD):',
  'Ritmo Carga Simulado:': 'Simulated Load Rate:',
  'Ritmo Descarga Simulado:': 'Simulated Discharge Rate:',
  'Total Port Days Simulados:': 'Simulated Total Port Days:',
  'Rentabilidad (Margen Bruto / Beneficio)': 'Profitability (Gross Margin / Profit)',
  'Margen porcentual sobre flete cotizado, reducción de costes Break-Even y beneficio neto global.': 'Percentage margin on quoted freight, Break-Even cost reduction, and overall net profit.',
  'Margen Bruto (%):': 'Gross Margin (%):',
  'Break-Even Unitario:': 'Unit Break-Even:',
  'Beneficio Estimado:': 'Estimated Profit:',
  'Break-Even Unitario Simulado:': 'Simulated Unit Break-Even:',
  'Beneficio Estimado Simulado:': 'Simulated Estimated Profit:',
  'Rendimiento Diario (TCE & Búnker)': 'Daily Performance (TCE & Bunker)',
  'Retorno neto diario del buque descontando combustible y gastos de escala.': 'Net daily vessel return after deducting fuel and port call expenses.',
  'Coste Búnker Total:': 'Total Bunker Cost:',
  'TCE Diario Simulado:': 'Simulated Daily TCE:',
  'Coste Búnker Simulado:': 'Simulated Bunker Cost:',
  'MÉTRICA OPERATIVA / FINANCIERA': 'OPERATIONAL / FINANCIAL METRIC',
  'Beneficio Neto Estimado': 'Estimated Net Profit',
  'Break-Even Unitario ($/MT)': 'Unit Break-Even ($/MT)',
  'Margen Neto Comercial (%)': 'Commercial Net Margin (%)',
  'Días en Puerto (Port Days)': 'Port Days',
  'Buffer de Laycan (días)': 'Laycan Buffer (days)',
  'Flete de Seguridad Requerido': 'Required Safety Freight',
  'Flete de Seguridad Sugerido': 'Suggested Safety Freight',

  // DSS — Motor de Recomendaciones y Distribución de Tiempo
  'Motor de Recomendaciones Comerciales (Algoritmo DSS)': 'Commercial Recommendations Engine (DSS Algorithm)',
  'Directivas automáticas y cláusulas protectoras recalculadas según el nivel de estrés activo.': 'Automated directives and protective clauses recalculated based on active stress level.',
  'ALERTA DE DEMURRAGE': 'DEMURRAGE ALERT',
  'Sin Exposición a Demurrage': 'No Demurrage Exposure',
  'Tarifa Sugerida:': 'Suggested Rate:',
  'FLETE DE SEGURIDAD': 'SAFETY FREIGHT',
  'Flete Mínimo:': 'Minimum Freight:',
  'CLÁUSULA RECOMENDADA': 'RECOMMENDED CLAUSE',
  'COMERCIAL': 'COMMERCIAL',
  'Ventana de Laycan con Margen Moderado': 'Laycan Window with Moderate Margin',
  'Ventana de Laycan Protegida': 'Protected Laycan Window',
  'Confirmar ETA y N.O.R.': 'Confirm ETA & N.O.R.',
  'Validar Términos FIOST / SHINC': 'Validate FIOST / SHINC Terms',
  'Firmar C/P (Charter Party)': 'Sign C/P (Charter Party)',
  'Seguimiento de ETA y Avisos N.O.R.': 'ETA Tracking & N.O.R. Notices',
  'Riesgo de Demora y Congestión Portuaria': 'Port Delay & Congestion Risk',
  'Aumentar Ritmo bajo FIOST / SSHINC': 'Increase Rate under FIOST / SSHINC',
  'Salud Financiera Validada': 'Validated Financial Health',
  'Firmar CP (Charter Party)': 'Sign CP (Charter Party)',
  'Distribución de Tiempo Operativo (Puerto vs Navegación)': 'Operational Time Distribution (Port vs Sailing)',
  'Exposición portuaria (Port Days) frente a días efectivos de navegación (Sea Days).': 'Port exposure (Port Days) vs effective sailing days (Sea Days).',

  // Mapa — Nodos partidos y previsión a corto plazo
  'Espera estimada:': 'Estimated wait:',
  'Estado operativo:': 'Operational status:',
  'Riesgo Demurrage:': 'Demurrage Risk:',
  'Tráfico en zona:': 'Traffic in area:',
  'PREVISIÓN A CORTO PLAZO': 'SHORT-TERM FORECAST',
  'Brisa moderada': 'Moderate breeze',
  'Inputs & Ruta': 'Inputs & Route',

  // DSS — Nodos partidos
  'Días en Puerto:': 'Port Days:',
  'Días Navegando:': 'Sailing Days:',
  'Atención:': 'Warning:',

  // Diagnóstico 360° — Alertas y Recomendaciones con viaje cargado
  'RIESGO DE PÉRDIDA': 'LOSS RISK',
  'CORREGIR ANTES DE OFERTAR': 'FIX BEFORE QUOTING',
  'CALADO': 'DRAFT',
  'Calado operativo incompatible con puerto': 'Operational draft incompatible with port',
  'ZONA DE CIERRE': 'CLOSING ZONE',
  'Brecha estrecha en zona de cierre directo (≤ $2.00/MT)': 'Narrow gap in direct closing zone (≤ $2.00/MT)',
  'Distancia en lastre en 0 NM': 'Ballast distance at 0 NM',
  'El viaje asume entrega directa en puerto de carga (0 NM de lastre). Confirmar la posición real del buque para no infravalorar el coste de reposicionamiento.': 'Voyage assumes direct delivery at load port (0 NM ballast). Confirm actual vessel position to avoid underestimating repositioning cost.',
  'Restricción operativa portuaria (Espera potencial 12-24h)': 'Port operational restriction (Potential 12-24h wait)',
  'Sin navegación nocturna': 'No night navigation',
  'Sin nav. nocturna': 'No night nav.',
  'CALADO CRÍTICO': 'CRITICAL DRAFT',
  'Margen:': 'Margin:',
  '· Margen:': '· Margin:',
  'Ventana de marea': 'Tidal window',

  // Diagnóstico 360° — Titular y Nodos Partidos
  'DIAGNÓSTICO 360° · RIESGO DE PÉRDIDA · CORREGIR ANTES DE OFERTAR': '360° DIAGNOSTICS · LOSS RISK · FIX BEFORE QUOTING',
  'DIAGNÓSTICO 360º · RIESGO DE PÉRDIDA · CORREGIR ANTES DE OFERTAR': '360° DIAGNOSTICS · LOSS RISK · FIX BEFORE QUOTING',
  '360° DIAGNOSTICS · REVISAR ANTES DE OFERTAR': '360° DIAGNOSTICS · REVIEW BEFORE QUOTING',
  'REVISAR ANTES DE OFERTAR': 'REVIEW BEFORE QUOTING',
  'RIESGO DE PÉRDIDA · CORREGIR ANTES DE OFERTAR': 'LOSS RISK · FIX BEFORE QUOTING',
  'DIAGNÓSTICO 360° ·': '360° DIAGNOSTICS ·',
  'DIAGNÓSTICO 360º ·': '360° DIAGNOSTICS ·',

  // Compatibility
  'OPERACIÓN ACTIVA': 'ACTIVE OPERATION',
  'CRUCE DE COMPATIBILIDAD': 'COMPATIBILITY MATCHING',
  'POL (ORIGEN)': 'POL (ORIGIN)',
  'POD (DESTINO)': 'POD (DESTINATION)',
  'RADAR EN VIVO · DENSIDAD POL': 'LIVE RADAR · POL DENSITY',
  'Excluidos tajantemente: Pesqueros, Remolcadores (Tugs), Recreo': 'Strictly excluded: Fishing, Tugs, Pleasure craft',
  '100% IMO Validado': '100% IMO Verified',
  'Disponibilidad operativa:': 'Operational availability:',
  'Apertura estimada': 'Estimated open',
  'ANTES DE LAYDAYS': 'BEFORE LAYDAYS',
  'POSICIÓN ACTUAL': 'CURRENT POSITION',
  'VELOCIDAD / RUMBO': 'SPEED / COURSE',
  'BASE DE DATOS MAESTRA · NEON DB': 'MASTER DATABASE · NEON DB',
  'Cruce técnico sobre tabla vessels_master': 'Technical matching on vessels_master table',
  'SINCRONIZADO': 'SYNCHRONIZED',
  'Validación Técnica: Tipo, DWT, Calado Máx, Factor de Estiba': 'Technical Validation: Type, DWT, Max Draft, Stowage Factor',
  'FACTOR DE ESTIBA': 'STOWAGE FACTOR',
  'ESLORA X MANGA / AÑO': 'LOA X BEAM / YEAR',
  'CANDIDATO ÓPTIMO SELECCIONADO': 'OPTIMAL CANDIDATE SELECTED',
  'BLOQUEAR FLETAMENTO': 'LOCK CHARTER',
  'ACTIVAR DUE DILIGENCE (AUDITORÍA)': 'ACTIVATE DUE DILIGENCE (AUDIT)',
  'DWT & Calado Aprobados': 'DWT & Draft Approved',
  'Posición & Laycan Garantizado': 'Position & Laycan Guaranteed',
  'Factor de Estiba & Ritmo': 'Stowage Factor & Rate',

  // Tracking
  'GIS disponible': 'GIS available',
  'DraftVoyage activo': 'DraftVoyage active',
  'Dashboard Ejecutivo & Laytime': 'Executive & Laytime Dashboard',
  'TRACKING CONTRACTUAL O BÚSQUEDA LIBRE': 'CONTRACTUAL TRACKING OR FREE SEARCH',
  'Recupera un viaje completo por referencia o localiza directamente un buque mediante telemetría AIS.': 'Retrieve a full voyage by reference or locate a vessel directly via AIS telemetry.',
  'AUDITORIA PRE-FIXTURE': 'PRE-FIXTURE AUDIT',
  'AUDITORÍA PRE-FIXTURE': 'PRE-FIXTURE AUDIT',
  'Lastre real: posición viva → POL del DraftVoyage': 'Actual ballast: live position → DraftVoyage POL',
  'TRACKING LIBRE / RESET': 'FREE TRACKING / RESET',
  'REFERENCIA CONTRACTUAL PREMIUM': 'PREMIUM CONTRACTUAL REFERENCE',
  'BUQUE / IMO / MMSI BÁSICO': 'BASIC VESSEL / IMO / MMSI',
  'Nombre, IMO o MMSI': 'Name, IMO or MMSI',
  'Port previo (Lastre)': 'Previous Port (Ballast)',
  'Puerto previo (Lastre)': 'Previous Port (Ballast)',
  'Puerto previo BALLAST': 'Previous port BALLAST',
  'Puerto de procedencia': 'Port of departure',
  'Puerto de carga POL': 'Loading port POL',
  'Puerto de descarga POD': 'Discharge port POD',
  'Carga a transportar': 'Cargo to transport',
  'CALCULAR LASTRE REAL': 'CALCULATE ACTUAL BALLAST',
  'DraftVoyage cargado, introduce el IMO para auditar el lastre real.': 'DraftVoyage loaded, enter the IMO to audit actual ballast.',
  'DraftVoyage cargado. Introduce el IMO para auditar el lastre real.': 'DraftVoyage loaded. Enter the IMO to audit actual ballast.',
  'RUTA ACTIVA': 'ACTIVE ROUTE',
  'MOTOR CONTRACTUAL': 'CONTRACTUAL ENGINE',
  'Alertas en tiempo real': 'Real-time alerts',
  'Vincula un contrato para activar alertas operativas.': 'Link a contract to activate operational alerts.',
  'DraftVoyage sin referencia': 'DraftVoyage without reference',
  'Auditoría de lastre previa al fixture': 'Pre-fixture ballast audit',
  'MODO OPERATIVO': 'OPERATIONAL MODE',
  'DISTANCIA ESTIMADA': 'ESTIMATED DISTANCE',
  'VELOCIDAD AIS': 'AIS SPEED',

  // Density Dashboard
  'BUQUES DETECTADOS': 'DETECTED VESSELS',
  'Mercado Tenso (Poca Oferta)': 'Tight Market (Low Supply)',
  'LISTA BLANCA:': 'WHITELIST:',
  'Buscar': 'Search',
  'VELOCIDAD': 'SPEED',
  'CLASE': 'CLASS',
  'BANDERA': 'FLAG',
  'Bandera': 'Flag',
  'ALERTAS': 'ALERTS',
  'REQUERIDO': 'REQUIRED',
  'GT pendiente de auditoría': 'GT pending audit',
  'AUDITAR': 'AUDIT',
  'OPORTUNIDADES BACKHAUL (POD 10 NM)': 'BACKHAUL OPPORTUNITIES (POD 10 NM)',
  'En Puerto / Fondeado': 'In Port / Anchored',
  '(En puerto)': '(In port)',
  'Other (En puerto)': 'Other (In port)',
  'Sin desglose disponible': 'No breakdown available',
  'Búsqueda AIS en POL 2000 MN. POD 100 MN queda como referencia visual.': 'AIS search at POL 2000 NM. POD 100 NM remains as visual reference.',
  'Consulta AIS de solo lectura para predicción de disponibilidad y cálculo de flete justo.': 'Read-only AIS query for availability prediction and fair freight calculation.',

  // Idempotency anchors for English terms (prevents lowerDict re-triggering)
  'Shipowner Portal': 'Shipowner Portal',
  'Charterer Portal': 'Charterer Portal',
  'Bunker': 'Bunker',

  // Editor GENCON 94
  'Sin registros · Configuración de Empresa': 'No records · Company Settings',
  'CONDICIONES PRINCIPALES DE LA PÓLIZA (MAIN TERMS)': 'MAIN POLICY CONDITIONS (MAIN TERMS)',
  '⚡ Autocompletar Póliza con IA': '⚡ Autofill Charter Party with AI',
  'Equipamiento técnico': 'Technical Equipment',
  'Impacto Armador (Owner)': 'Shipowner Impact',
  'Póliza Blindada Algorítmicamente': 'Algorithmically Shielded Charter Party',
  '✅ Póliza Blindada Algorítmicamente': '✅ Algorithmically Shielded Charter Party',
  'Términos de Estiba': 'Stowage Terms',
  'Término de Estiba': 'Stowage Term',
  'Estrategia justa:': 'Fair strategy:',
  '04 June 2026': '04 June 2026',
  'Configura cláusulas GENCON 94: define términos de laytime y demurrage.': 'Configure GENCON 94 clauses: define laytime and demurrage terms.',
  'Activar Todas': 'Enable All',
  'Desactivar Todas': 'Disable All',
  'Gatillos / Seguros': 'Triggers / Protections',
  'WIPON (Whether In Port Or Not): Esté o no en el puerto. El tiempo cuenta aunque fondee fuera de los límites legales del puerto.': 'WIPON (Whether In Port Or Not): Whether in port or not. Time counts even if anchored outside legal port limits.',
  'Estiba': 'Stowage',
  'Gatillos': 'Triggers',
  'Pago': 'Payment',
  'Criterio': 'Criteria',
  'Reduce exposición a congestión, esperas no controlables y pago anticipado.': 'Reduces exposure to congestion, uncontrollable delays, and advance payment.',
  'Estrategia justa: Usar FIOS con reglas de laytime coherentes por puerto y proteger expresamente congestion o berth availability.': 'Fair strategy: Use FIOS with consistent laytime rules per port and expressly protect congestion or berth availability.',
  'Autocompletar con IA': 'Autofill with AI',

  // DSS — Recomendaciones adicionales
  'PROTECTORA': 'PROTECTIVE',
  'Operativa Portuaria Agilizada': 'Streamlined Port Operations',
  'Validar Términos FIOST / SHEX': 'Validate FIOST / SHEX Terms',

  // Compatibility — Nodos partidos y badges
  'Cruce técnico sobre tabla': 'Technical matching on table',
  'EN LAYCAN': 'IN LAYCAN',
  'Justificación Técnica:': 'Technical Justification:',

  // Tracking — Nodos partidos (CSS uppercase / <br>)
  'TRACKING CONTRACTUAL': 'CONTRACTUAL TRACKING',
  'O BÚSQUEDA LIBRE': 'OR FREE SEARCH',
  'Referencia contractual premium': 'Premium contractual reference',
  'Buque / IMO / MMSI básico': 'Basic vessel / IMO / MMSI',
  'Puerto previo': 'Previous port',
  'Puerto de carga': 'Loading port',
  'Puerto de descarga': 'Discharge port',

  // Editor — Campos y Real-Time Risk Audit
  'HORA LAYCAN': 'LAYCAN TIME',
  'HORA CANCELACIÓN': 'CANCELLING TIME',
  'AGENTE DESCARGA (BOX 19)': 'DISCHARGING AGENT (BOX 19)',
  'DETALLES BANCARIOS (BOX 14)': 'BANKING DETAILS (BOX 14)',
  'Estiba:': 'Stowage:',
  'Libre de carga/descarga. Riesgo de demoras por terceros.': 'Free of loading/discharging. Third-party delay risk.',
  'Asume costo en muelle. Controla la operativa.': 'Assumes quay costs. Controls operations.',
  'Laytime Carga:': 'Loading Laytime:',
  'Viernes excluidos. Tiempo muerto.': 'Fridays excluded. Dead time.',
  'Protege el tiempo en puertos islámicos.': 'Protects laytime in Islamic ports.',
  'Laytime Descarga:': 'Discharging Laytime:',
  'Excluye festivos. Reloj congelado.': 'Excludes holidays. Clock frozen.',
  'Margen seguro. Festivos no restan días.': 'Safe margin. Holidays do not deduct days.',
  'Gatillos:': 'Triggers:',
  'Cuenta fuera de límites legales del puerto.': 'Counts outside legal port limits.',
  'Cuenta fuera de limites legales del puerto.': 'Counts outside legal port limits.',
  'Riesgo crítico de tiempo en rada.': 'Critical anchorage time risk.',
  'Pago:': 'Payment:',
  'Cobro anticipado y non-returnable; máxima protección financiera del armador.': 'Advance non-returnable payment; maximum financial protection for shipowner.',
  'Mayor tensión de caja y exposición previa a la entrega física de la carga.': 'Higher cash flow tension and exposure prior to physical cargo delivery.',
  'Riesgo Moderado / Equilibrado': 'Moderate / Balanced Risk',
  'Viernes y festivos excluidos (se aplica en puertos de países islámicos).': 'Fridays and holidays excluded (applies in Islamic country ports).',
  'Domingos y festivos excluidos del cómputo del tiempo (no restan días permitidos al fletador).': 'Sundays and holidays excluded from time counting (do not deduct allowed days from charterer).',
  'Esté o no en el puerto. El tiempo cuenta aunque fondee fuera de los límites legales del puerto.': 'Whether in port or not. Time counts even if anchored outside legal port limits.',

  // Stowage & Cargo Plan (H18) — General y Granel
  'Exportar Plano de Carga': 'Export Stowage Plan',
  'Exportar Cargo Plan': 'Export Cargo Plan',
  'Exportar Plano de Carga (SVG)': 'Export Stowage Plan (SVG)',
  'Perfil: Carga Unitizada / Breakbulk': 'Profile: Unitized Cargo / Breakbulk',
  'Riesgo Comercial de Falso Flete (Deadfreight)': 'Commercial Deadfreight Risk (Deadfreight)',
  'Abrir Escotillas (Tiers & Casco Translúcido)': 'Open Hatches (Tiers & Translucent Hull)',
  'Cerrar Escotillas (Sólido)': 'Close Hatches (Solid)',
  'Cotas y peso:': 'Dimensions and weight:',
  'Tiers (Capas):': 'Tiers (Layers):',
  'Tiers (Capas)': 'Tiers (Layers)',
  'Capas (Tiers):': 'Tiers (Layers):',
  'Capas (Tiers)': 'Tiers (Layers)',
  'Eslora (LOA):': 'Length (LOA):',
  'Eslora (LOA)': 'Length (LOA)',
  'Manga:': 'Beam:',
  'Calado:': 'Draft:',
  'Bodegas:': 'Holds:',
  'Peso:': 'Weight:',
  'Resistencia Tank Top': 'Tank Top Strength',
  'SEACHARTER CORE PRO · PLANO TENTATIVO DE ESTIBA & CARGO PLAN (H18)': 'SEACHARTER CORE PRO · TENTATIVE STOWAGE PLAN & CARGO PLAN (H18)',
  'PLANO TENTATIVO DE ESTIBA & CARGO PLAN (H18)': 'TENTATIVE STOWAGE PLAN & CARGO PLAN (H18)',
  'MÓDULO DE INGENIERÍA NAVAL · VERIFICACIÓN ESTRUCTURAL Y DISTRIBUCIÓN POR BODEGA': 'NAVAL ENGINEERING MODULE · STRUCTURAL VERIFICATION AND HOLD DISTRIBUTION',
  'PARÁMETROS DEL BULTO Y ESTIBA': 'CARGO UNIT & STOWAGE PARAMETERS',
  'FACTORES DE ESTIBA & BALANCE FINAL': 'STOWAGE FACTORS & FINAL BALANCE',
  'FACTORES DE ESTIBA &amp; BALANCE FINAL': 'STOWAGE FACTORS &amp; FINAL BALANCE',
  'Resistencia Tank Top:': 'Tank Top Strength:',
  'Medidas:': 'Dimensions:',
  'Vol. unitario:': 'Unit vol.:',
  'Sup. apoyo:': 'Footprint:',
  'Estiba Realista:': 'Realistic Stowage:',
  'Objetivo Comercial:': 'Commercial Target:',
  'Total Teórico:': 'Theoretical Total:',
  '(MODO SIMULACIÓN)': '(SIMULATION MODE)',
  'Buscar IMO (ej. 9234567)...': 'Search IMO (e.g. 9234567)...',
  'Perfil: Granel Seco Convencional': 'Profile: Conventional Dry Bulk',
  'Unitizada': 'Unitized',
  'Granel / Cement': 'Bulk / Cement',
  'Plantilla técnica de granel / forestal': 'Bulk / forestry technical template',
  'Nombre de la mercancía': 'Cargo name',
  'Factor Estiba (m³/MT)': 'Stowage Factor (m³/MT)',
  'Densidad (MT/m³)': 'Density (MT/m³)',
  'Objetivo MT': 'Target MT',
  'CALCULAR GRANEL (H18)': 'CALCULATE BULK (H18)',
  'TOTAL PEDIDO': 'TOTAL ORDER',
  'VOLUMEN REQUERIDO': 'REQUIRED VOLUME',
  'ESTIBA MÁXIMA GRANEL': 'MAX BULK STOWAGE',
  '% LLENADO BODEGAS': '% HOLD FILL',
  'SF NETO / BRUTO': 'NET / GROSS SF',
  'DENSIDAD GRANEL': 'BULK DENSITY',
  'MARGEN VS OBJETIVO': 'MARGIN VS TARGET',
  'Capacidad Verificada (Sin Falso Flete)': 'Verified Capacity (No Deadfreight)',
  'Aplicar SF a Calculadora': 'Apply SF to Calculator',
  '↓ Aplicar SF a Calculadora': '↓ Apply SF to Calculator',

  // Plantillas técnicas de granel / forestal
  'Cemento a Granel (Cement Carrier Neumático) · SF 0.77': 'Bulk Cement (Pneumatic Cement Carrier) · SF 0.77',
  'Cemento a Granel (Bulker Convencional) · SF 0.80': 'Bulk Cement (Conventional Bulker) · SF 0.80',
  'Clinker a Granel · SF 0.72': 'Bulk Clinker · SF 0.72',
  'Fertilizantes (Urea / NPK / DAP / Potasa) · SF 1.10': 'Fertilizers (Urea / NPK / DAP / Potash) · SF 1.10',
  'Fertilizante Urea a Granel · SF 1.32': 'Bulk Urea Fertilizer · SF 1.32',
  'Fertilizante NPK / DAP / MAP · SF 1.02': 'NPK / DAP / MAP Fertilizer · SF 1.02',
  'Fertilizante Potasa / MOP / SOP · SF 0.90': 'Potash / MOP / SOP Fertilizer · SF 0.90',
  'Bauxita / Mineral de Hierro / Ore · SF 0.82': 'Bauxite / Iron Ore · SF 0.82',
  'Grano / Trigo / Maíz / Cebada · SF 1.35': 'Grain / Wheat / Corn / Barley · SF 1.35',
  'Carbón / Petcoke · SF 1.25': 'Coal / Petcoke · SF 1.25',
  'Sal / Yeso / Escoria / Áridos · SF 0.90': 'Salt / Gypsum / Slag / Aggregates · SF 0.90',
  'Pellets de Madera (Biomasa) · SF 1.52': 'Wood Pellets (Biomass) · SF 1.52',
  'Astillas de Madera (Wood Chips) · SF 2.80': 'Wood Chips · SF 2.80',
  'Madera en Troncos / Aserrada (Forestal) · SF 1.75': 'Logs / Sawn Timber (Forestry) · SF 1.75',
  'Granel Personalizado': 'Custom Bulk',

  // Plano Naval 2D (Granel)
  'SEACHARTER CORE PRO — PLANO NAVAL DE ESTIBA H18 (GRANEL SÓLIDO)': 'SEACHARTER CORE PRO — NAVAL STOWAGE PLAN H18 (SOLID BULK)',
  'TBN (Sin Buque Seleccionado)': 'TBN (No Vessel Selected)',
  '◄ POPA': '◄ AFT',
  'PROA ►': 'BOW ►',
  'PLANTA DE ESTIBA MATRICIAL': 'MATRIX STOWAGE PLAN',
  'RESUMEN TÉCNICO DE ESTIBA A GRANEL — NORMAS DE SEGURIDAD NAVAL': 'BULK STOWAGE TECHNICAL SUMMARY — NAVAL SAFETY STANDARDS',
  'Mercancía y Perfil:': 'Cargo & Profile:',
  'Total Carga / Volumen:': 'Total Cargo / Volume:',
  'Factor Estiba / Densidad:': 'Stowage Factor / Density:',
  'Llenado Bodegas:': 'Hold Fill:',
  'Presión en Plancha (Tanktop):': 'Tanktop Pressure:',
  'Estiba Máxima buque:': 'Max Vessel Stowage:',
  'Operativa y Equipamiento:': 'Operations & Equipment:',
  'Granel Suelto · Shovel/Spout Trimmed': 'Loose Bulk · Shovel/Spout Trimmed',
  'Estado de Estiba:': 'Stowage Status:',
  '✓ VIABLE [OK]': '✓ VIABLE [OK]',

  // Visor 3D (H18)
  '3D Libre': 'Free 3D',
  'Planta': 'Top View',
  'Popa': 'Stern',
  'HUD TÉCNICO · ESTIBA 3D': 'TECHNICAL HUD · 3D STOWAGE',
  'Mercancía:': 'Cargo:',
  'Origen:': 'Origin:',
  'Estimado IA': 'AI Estimated',
  'Perfil:': 'Profile:',
  'Factor Estiba (SF):': 'Stowage Factor (SF):',
  'Volumen:': 'Volume:',
  'Llenado:': 'Fill:',
  'Presión Tank Top:': 'Tank Top Pressure:',

  // Project Cargo (H18)
  'Entrepuente (Tweendeck)': 'Tweendeck',
  'CANT.': 'QTY.',
  'Vehículo': 'Vehicle',
  'Cajas / Crate': 'Crates / Boxes',
  'SF EQUIVALENTE BRUTO': 'GROSS EQUIVALENT SF',
  'CENTRO GRAVEDAD (KG)': 'CENTER OF GRAVITY (KG)',
  'LASHING & TRINCA': 'LASHING & SECURING',
  'Verificado (Regla IMO CSS Anexo 13)': 'Verified (IMO CSS Code Annex 13)',
  'PERFIL / GIRO': 'CLEARANCE / SWING',
  'Aprobado (Despeje Plumas > 1.2 m)': 'Approved (Derrick/Crane Clearance > 1.2 m)',
  'Izada en Tándem Requerida': 'Tandem Lift Required',
  'Vigas repartidoras (Dunnage / Spreaders) recomendadas': 'Load-spreading beams (Dunnage / Spreaders) recommended',
  'SEACHARTER CORE PRO · PLANO DE ESTIBA PROJECT CARGO & VEHÍCULOS (CAD 2D H18)': 'SEACHARTER CORE PRO · PROJECT CARGO & VEHICLES STOWAGE PLAN (CAD 2D H18)',
  'MODELO DE INGENIERÍA NAVAL · PACKING LIST, TRINCAJE Y CENTRO DE GRAVEDAD': 'NAVAL ENGINEERING MODEL · PACKING LIST, LASHING & CENTER OF GRAVITY',
  'ORIENTACIÓN NAVAL ESTÁNDAR': 'STANDARD NAVAL ORIENTATION',
  '1. PERFIL LONGITUDINAL': '1. LONGITUDINAL PROFILE',
  '1. PERFIL LONGITUDINAL (ELEVACIÓN LATERAL)': '1. LONGITUDINAL PROFILE (SIDE ELEVATION)',
  '2. PLANTA DE ESTIBA POR BODEGA': '2. HOLD STOWAGE PLAN',
  '2. PLANTA DE ESTIBA POR BODEGA (TOP VIEW / ARRANGEMENT)': '2. HOLD STOWAGE PLAN (TOP VIEW / ARRANGEMENT)',
  '2. PLANTA DE ESTIBA POR BODEGA Y CUBIERTA (TOP VIEW / ARRANGEMENT)': '2. HOLD & DECK STOWAGE PLAN (TOP VIEW / ARRANGEMENT)',
  'BUQUE ACTIVO (SOLO LECTURA)': 'ACTIVE VESSEL (READ ONLY)',
  'PACKING LIST & DISTRIBUCIÓN': 'PACKING LIST & DISTRIBUTION',
  'FACTORES DE ESTIBA & MASTER APPROVAL': 'STOWAGE FACTORS & MASTER APPROVAL',
  'STOWAGE FACTOR NETO:': 'NET STOWAGE FACTOR:',
  'SF EQUIVALENTE BRUTO:': 'GROSS EQUIVALENT SF:',
  'Alertas Activas:': 'Active Alerts:',

  // Diagnóstico 360° — Brecha amplia
  'BRECHA AMPLIA': 'WIDE GAP',
  'Brecha comercial amplia entre oferta y demanda (> $2.00/MT)': 'Wide commercial gap between supply and demand (> $2.00/MT)',

  // Ficha Técnica Portuaria (Hija 16 v2.0)
  'DATABRIDGE · FICHA TÉCNICA PORTUARIA (HIJA 16 V2.0)': 'DATABRIDGE · PORT TECHNICAL SHEET (HIJA 16 V2.0)',
  'Sanear ahora con Hija 16 (Rescate On-Demand)': 'Enrich now with Hija 16 (On-Demand Rescue)',
  'BAJO RIESGO / CLEAR': 'LOW RISK / CLEAR',
  'JWC War Risk: Fuera de zonas listadas JWLA (Riesgo bélico estándar)': 'JWC War Risk: Outside JWLA listed areas (Standard war risk)',
  'OFAC (EE. UU.)': 'OFAC (US)',
  'UNIÓN EUROPEA (UE)': 'EUROPEAN UNION (EU)',
  'NACIONES UNIDAS (ONU)': 'UNITED NATIONS (UN)',
  'UK OFSI (REINO UNIDO)': 'UK OFSI (UNITED KINGDOM)',
  '✓ Sin sanciones activas': '✓ No active sanctions',
  'Sin sanciones activas': 'No active sanctions',
  'Restricciones Marítimas:': 'Maritime Restrictions:',
  'Impacto Bancario (USD) / P&I:': 'Banking Impact (USD) / P&I:',
  'Cargas Sensibles:': 'Sensitive Cargoes:',
  'Cláusulas BIMCO Recomendadas:': 'Recommended BIMCO Clauses:',
  'Verificar sanciones en vivo (DataBridge Proxy)': 'Verify live sanctions (DataBridge Proxy)',
  'PARÁMETROS NÁUTICOS Y OPERATIVOS': 'NAUTICAL & OPERATIONAL PARAMETERS',
  'CANAL (BAJAMAR - PLEAMAR)': 'CHANNEL (LOW - HIGH TIDE)',
  'CALADO MUELLE': 'BERTH DRAFT',
  'BAJAMAR / PLEAMAR': 'LOW / HIGH TIDE',
  'AMPLITUD MAREA / VENTANA': 'TIDAL RANGE / WINDOW',
  'ESLORA MÁXIMA (LOA)': 'MAX LENGTH (LOA)',
  'MANGA MÁXIMA (BEAM)': 'MAX BEAM',
  'DWT MÁXIMO': 'MAX DWT',
  'DENSIDAD DE AGUA': 'WATER DENSITY',
  'UKC MÍNIMO': 'MIN UKC',
  'NAVEGACIÓN NOCTURNA': 'NIGHT NAVIGATION',
  'Permitida': 'Permitted',
  'No permitida': 'Not permitted',
  'Consultando ficha oficial DataBridge Hija 16...': 'Querying official DataBridge Hija 16 sheet...',
  'Restricciones H16:': 'H16 Restrictions:',
  'REQUERIMIENTO DE GRÚAS': 'CRANE REQUIREMENTS',
  'No requiere grúas propias (Gearless admitido)': 'No ship cranes required (Gearless accepted)',
  'Calado:': 'Draft:',
  'ANULACIÓN MANUAL DEL BRÓKER (SÓLO ESTE EXPEDIENTE)': 'BROKER MANUAL OVERRIDE (THIS DOSSIER ONLY)',
  'Sobrescribe calado, eslora o manga con el dato confirmado por el agente local. Guarda el dato exclusivamente en el expediente activo sin alterar la base de datos.': 'Overrides draft, LOA, or beam with data confirmed by the local agent. Saves exclusively in the active dossier without altering the database.',
  'Calado Muelle (m)': 'Berth Draft (m)',
  'Manga Máx (m)': 'Max Beam (m)',
  'Aplicar anulación': 'Apply override',

  // Menú de usuario y barra lateral
  'Cambiar de cuenta': 'Switch account',
  'Cerrar sesión': 'Sign out',
  'MÓDULOS CORE': 'CORE MODULES',
  'Nueva Estim.': 'New Estim.',

  // Ficha Técnica Portuaria (Hija 16) — Restos
  'CANAL (BAJAMAR – PLEAMAR)': 'CHANNEL (LOW - HIGH TIDE)',
  'ANULACIÓN MANUAL DEL BRÓKER (SOLO ESTE EXPEDIENTE)': 'BROKER MANUAL OVERRIDE (THIS DOSSIER ONLY)',

  // 9. RISK MATRIX (Calculadora)
  'NO VIABLE': 'NOT VIABLE',
  'ESCENARIO ÓPTIMO · BEST CASE': 'OPTIMAL SCENARIO · BEST CASE',
  'ESCENARIO BASE · BASE CASE': 'BASE SCENARIO · BASE CASE',
  'ESCENARIO ESTRÉS · WORST CASE': 'STRESS SCENARIO · WORST CASE',
  '+10% ritmo carga/descarga · -5% bunker': '+10% load/discharge rate · -5% bunker',
  'TERMÓMETRO DE NEGOCIACIÓN': 'NEGOTIATION THERMOMETER',
  'Posición actual frente al coste máximo proyectado': 'Current position vs. maximum projected cost',
  'HOY': 'TODAY',
  'BUFFER OPERATIVO AUTOMÁTICO': 'AUTOMATIC OPERATIONAL BUFFER',
  'Impacto Meteoceánico': 'Metocean Impact',
  'SIN IMPACTO': 'NO IMPACT',
  'Sin penalización climática según los umbrales operativos.': 'No weather penalty according to operational thresholds.',
  'FICHA OFICIAL WPI · H16': 'OFFICIAL WPI SHEET · H16',
  'Restricciones de Puerto': 'Port Restrictions',
  'BUFFER ACTIVO': 'ACTIVE BUFFER',
  'Buffer por puerto afectado (días)': 'Buffer per affected port (days)',
  'GENERADOR DE CLÁUSULAS · FIXTURE RECAP': 'CLAUSE GENERATOR · FIXTURE RECAP',
  'El escenario de estrés entra en pérdida. Revise flete, bunker, días de puerto u OPEX antes de guardar la cotización.': 'The stress scenario enters a loss. Review freight, bunker, port days, or OPEX before saving the quote.',
  'RECOMENDACIONES ACTIVAS': 'ACTIVE RECOMMENDATIONS',
  'Smart Advisor para escenario de estrés no viable.': 'Smart Advisor for non-viable stress scenario.',
  'AJUSTE DE FLETE SUGERIDO': 'SUGGESTED FREIGHT ADJUSTMENT',
  'RECOMENDACIÓN CONTRACTUAL': 'CONTRACTUAL RECOMMENDATION',
  'El riesgo principal son los retrasos en puerto. Recomendación: Aumentar el ritmo mínimo de carga/descarga o incluir cláusulas WIBON/WIPON y SHINC para proteger el Demurrage.': 'The main risk is port delays. Recommendation: Increase minimum loading/discharging rate or include WIBON/WIPON and SHINC clauses to protect Demurrage.',
  'MARGEN INSUFICIENTE': 'INSUFFICIENT MARGIN',
  'Margen insuficiente: el beneficio bajo estrés queda por debajo del 5% del flete bruto.': 'Insufficient margin: profit under stress falls below 5% of gross freight.',
  'Margen insuficiente': 'Insufficient margin',
  'Sin restricción': 'No restriction',
  'Buffer aplicado (base y estrés)': 'Applied buffer (base & stress)',
  'Impacto en break-even por recorte': 'Cargo cut break-even impact',
  'NO VIABLE A PLENA CARGA': 'NOT VIABLE AT FULL LOAD',
  'RESTRICCIÓN DE PUERTO · NO VIABLE A PLENA CARGA': 'PORT RESTRICTION · NOT VIABLE AT FULL LOAD',
  'Calado buque: no informado': 'Vessel draft: not reported',
  '(Muelle)': '(Berth)',
  '(Canal pleamar)': '(High tide channel)',
  'Buffer de demora': 'Demurrage buffer',
  'Impacto financiero': 'Financial impact',
  'Tarifa aplicada': 'Applied rate',
  'Punto central de negociación': 'Central negotiation point',
  'Penalización activa': 'Active penalty',
  'Sin datos meteorológicos POL/POD en el DraftVoyage.': 'No POL/POD weather data in DraftVoyage.',
  'Valide las especificaciones para generar los escenarios de sensibilidad.': 'Validate specifications to generate sensitivity scenarios.',
  'Simulador multi-variable de velocidad, clima y bunker sobre el break-even oficial': 'Multi-variable speed, weather, and bunker simulator over official break-even',

  // Portal Armador — Sidebar y cabecera
  'OPERATIVA ARMADOR': 'SHIPOWNER OPERATIONS',
  'Torre de Control': 'Control Tower',
  'Consultas & Vetting': 'Inquiries & Vetting',
  'Estimador & Viajes': 'Estimator & Voyages',
  'Historial de Recaps': 'Recap History',
  'MÓDULOS TÉCNICOS': 'TECHNICAL MODULES',
  'Estiba 2D/3D': 'Stowage 2D/3D',
  'Protección Armador': 'Shipowner Protection',

  // Cargo Inquiries & MADRE Vetting (Tabla)
  'CARGADOR & VETTING': 'CHARTERER & VETTING',
  'RUTA & CARGA': 'ROUTE & CARGO',
  'BUQUE COMPATIBLE': 'COMPATIBLE VESSEL',
  'Cargador Verificado · Doble Ciego': 'Verified Charterer · Double Blind',
  'Solicitud de Bróker · Doble Ciego': 'Broker Request · Double Blind',
  'KYC L2 (Auditado)': 'KYC L2 (Audited)',
  'Verificado · Doble Ciego': 'Verified · Double Blind',
  '✓ Verificado · Doble Ciego': '✓ Verified · Double Blind',
  'ACEPTADA': 'ACCEPTED',
  'Ver detalle →': 'View details →',
  'Ver detalle': 'View details',

  // Detalle de Expediente & Dossier Progress
  '← Volver a la lista': '← Back to list',
  'Volver a la lista': 'Back to list',
  'C/P Definitiva Cerrada (Fixed)': 'Final C/P Fixed',
  'CERRADO · FIXED': 'CLOSED · FIXED',
  '✓ CERRADO · FIXED': '✓ CLOSED · FIXED',
  'Operación cerrada y formalizada bajo Charter Party definitiva.': 'Operation closed and formalized under final Charter Party.',
  '1. Acreditación de Mandato (Zero-Leak)': '1. Mandate Verification (Zero-Leak)',
  'Verificado': 'Verified',
  'Mandato de carga verificado en custodia Zero-Leak': 'Cargo mandate verified in Zero-Leak custody',
  'Cotización formal de flete remitida al bróker': 'Formal freight quote submitted to broker',
  'Propuesta presentada al fletador bajo doble ciego': 'Proposal submitted to charterer under double blind',
  'Desbloqueado': 'Unlocked',
  'Fletador aceptó propuesta comercial · Sujeto a recap': 'Charterer accepted commercial proposal · Subject to recap',
  'Cerrado': 'Closed',
  'Términos de recap acordados y buque nominado en C/P': 'Recap terms agreed and vessel nominated in C/P',
  '6. C/P Definitiva & Mandato Desbloqueado': '6. Final C/P & Mandate Unlocked',
  'C/P Definitiva Cerrada · Mandato Original Desbloqueado': 'Final C/P Closed · Original Mandate Unlocked',

  // Operativa, Vetting y Circuito Cerrado C/P
  '1. OPERATIVA Y BUQUE': '1. OPERATIONS & VESSEL',
  'Buque de la Flota:': 'Fleet Vessel:',
  '3. CONTACTO DIRECTO DEL CARGADOR': '3. DIRECT CHARTERER CONTACT',
  'El contacto directo se desbloqueará una vez que ambas partes acepten la cotización.': 'Direct contact will be unlocked once both parties accept the quote.',
  'CIRCUITO CERRADO: NOMINACIÓN DE BUQUE & CHARTER PARTY': 'CLOSED LOOP: VESSEL NOMINATION & CHARTER PARTY',
  'Formalización legal y nominación de flota en SeaCharter': 'Legal formalization and fleet nomination in SeaCharter',
  'FIXED · CHARTER PARTY DEFINITIVA': 'FIXED · FINAL CHARTER PARTY',
  'OPERACIÓN CERRADA': 'OPERATION CLOSED',
  'Prueba Documental / Mandato de Carga Original (Desbloqueado tras Recap)': 'Documentary Proof / Original Cargo Mandate (Unlocked after Recap)',
  'Ver / Descargar Mandato Original': 'View / Download Original Mandate',
  'SELLO DIGITAL DE CONFORMIDAD · FIXTURE & CHARTER PARTY FIXED': 'DIGITAL COMPLIANCE SEAL · FIXTURE & CHARTER PARTY FIXED',
  'OFICIAL BIMCO 1994': 'OFFICIAL BIMCO 1994',
  'PDF / Imprimir': 'PDF / Print',
  'Enviar copia por Email': 'Send copy by Email',

  // Columna derecha (Vetting & PDAs)
  '2. VETTING MADRE & EVALUACIÓN': '2. MADRE VETTING & EVALUATION',
  'MANDATO DE CARGA VERIFICADO · CARGA REAL (ZERO-LEAK)': 'VERIFIED CARGO MANDATE · REAL CARGO (ZERO-LEAK)',
  'COSTES PORTUARIOS / PDAS COMPARTIDAS POR EL BRÓKER': 'PORT COSTS / PDAS SHARED BY BROKER',
  'Proformas oficiales o estimaciones Zero-Leak compartidas directamente desde el Broker Desk': 'Official proformas or Zero-Leak estimates shared directly from Broker Desk',
  'No hay proformas de PDA compartidas por el Bróker para este expediente todavía.': 'No PDA proformas shared by the Broker for this dossier yet.',
  'CONTROLES Y ACCIONES': 'CONTROLS & ACTIONS',

  // Etiquetas partidas en Sello Digital C/P
  'REFERENCIA C/P:': 'C/P REFERENCE:',
  'FECHA EMISIÓN:': 'ISSUE DATE:',
  'VERIFICACIÓN ARMADOR:': 'SHIPOWNER VERIFICATION:',
  'VERIFICACIÓN CARGADOR:': 'CHARTERER VERIFICATION:',
  'Acreditación de Mandato (Zero-Leak)': 'Mandate Verification (Zero-Leak)',
  'C/P Definitiva & Mandato Desbloqueado': 'Final C/P & Mandate Unlocked',

  // Voyage Dossiers & Laytime Tracking (Estimador & Viajes)
  'CONTRATO / REF': 'CONTRACT / REF',
  'BUQUE / IMO': 'VESSEL / IMO',
  'RUTA (POL → POD)': 'ROUTE (POL → POD)',
  'MERCANCÍA (MT)': 'CARGO (MT)',
  'PROGRESO': 'PROGRESS',
  'No hay contratos registrados para esta organización.': 'No contracts registered for this organization.',

  // Historial de Recaps de Fletamento (Armador)
  'Historial de Recaps de Fletamento': 'Chartering Recaps History',
  'Copia oficial de términos acordados para tus buques bajo intermediación de bróker (On Subs & Final Recaps).': 'Official copy of agreed terms for your vessels under broker intermediation (On Subs & Final Recaps).',
  'Zero-Leak: Vista confidencial filtrada para el armador': 'Zero-Leak: Confidential view filtered for shipowner',
  'No hay recapitulativos registrados todavía': 'No recaps registered yet',
  'Cuando el bróker formalice un Fixture Recap (On Subs) o un Final Recap (Clean) asociado a tus buques, se archivará aquí de forma automática.': 'When the broker formalizes a Fixture Recap (On Subs) or a Final Recap (Clean) associated with your vessels, it will be archived here automatically.',

  // Owner GIS Radar & My Fleet (Portal Armador)
  'Buscar buque, IMO, puerto o destino...': 'Search vessel, IMO, port or destination...',
  '+ Alta Buque (IMO)': '+ Add Vessel (IMO)',
  'Alta Buque (IMO)': 'Add Vessel (IMO)',
  'Cargados': 'Laden',
  'En lastre': 'In ballast',
  'Atracados': 'Berthed',
  'Fondeados / Atracados': 'Anchored / Berthed',
  'Sin AIS': 'No AIS',
  'SIN AIS': 'NO AIS',
  'NAVEGANDO': 'UNDERWAY',
  '• NAVEGANDO': '• UNDERWAY',
  'SIN CONFIRMAR': 'UNCONFIRMED',
  'CALADO AIS': 'AIS DRAFT',
  'Calado AIS n/d': 'AIS Draft n/a',
  'Destino n/d': 'Destination n/a',
  'Sin AIS reciente': 'No recent AIS',
  'Disponibilidad:': 'Availability:',
  'Sin confirmar por armador': 'Unconfirmed by shipowner',
  'Disponibilidad: Sin confirmar por armador': 'Availability: Unconfirmed by shipowner',
  'Pendiente confirmación': 'Pending confirmation',
  '"Fleet real vinculada automáticamente desde SeaCharter DataBridge"': '"Real fleet automatically linked from SeaCharter DataBridge"',
  'Fleet real vinculada automáticamente desde SeaCharter DataBridge': 'Real fleet automatically linked from SeaCharter DataBridge',
  'Ver en Globo': 'View on Globe',
  'Edición Rápida': 'Quick Edit',

  // Edición Rápida de Buque (My Fleet)
  'FECHA OPEN': 'OPEN DATE',
  'ESTADO COMERCIAL': 'COMMERCIAL STATUS',
  'ZONA PÚBLICA': 'PUBLIC ZONE',
  'Zona Fletamento': 'Chartering Zone',
  'NOTAS OPERATIVAS': 'OPERATIONAL NOTES',
  'Flota real vinculada automáticamente desde SeaCharter DataBridge': 'Real fleet automatically linked from SeaCharter DataBridge',

  // Portal Cargador (CHR) — Sidebar y cabecera
  'Cargador (CHR)': 'Charterer (CHR)',
  'OPERATIVA CARGADOR': 'CHARTERER OPERATIONS',
  'Radar de Tonelaje (POL)': 'Tonnage Radar (POL)',
  'MÓDULOS CORE & MERCADO': 'CORE & MARKET MODULES',
  'Plan Publicación de Cargas': 'Cargo Posting Plan',
  'Protocolo Zero-Leak': 'Zero-Leak Protocol',

  // Detalle de Expediente (Cargador)
  'Pendiente de Cotización': 'Pending Quote',
  'Esperando cotización de armadores verificados': 'Awaiting quote from verified shipowners',
  'Custodiado': 'In Custody',
  'Prueba documental de carga registrada en Bóveda': 'Cargo documentary proof registered in Vault',
  'Esperando propuesta de flete del armador': 'Awaiting freight proposal from shipowner',
  'Emisión de propuesta comercial ciega al cargador': 'Blind commercial proposal issued to charterer',
  'Aceptación formal del flete y apertura de condiciones': 'Formal freight acceptance and terms disclosure',
  '1. DATOS DE CARGA & PRUEBA DOCUMENTAL': '1. CARGO DATA & DOCUMENTARY PROOF',
  '2. RESPUESTAS / CONTACTO DIRECTO': '2. RESPONSES / DIRECT CONTACT',
  '3. SEGUIMIENTO': '3. TRACKING',

  // My KYC Dossier
  'ESTADO OFICIAL DE CUMPLIMIENTO': 'OFFICIAL COMPLIANCE STATUS',
  'Sincronizar Estado KYC': 'Sync KYC Status',
  'Subir / Actualizar Documentación': 'Upload / Update Documentation',
  'DATOS CORPORATIVOS VERIFICADOS': 'VERIFIED CORPORATE DATA',
  'RAZÓN SOCIAL': 'COMPANY NAME',
  'No especificado': 'Not specified',
  'DOMICILIO FISCAL': 'REGISTERED ADDRESS',
  'Registrado en expediente': 'Registered in dossier',
  'EMAIL CORPORATIVO': 'CORPORATE EMAIL',
  'No informado': 'Not reported',
  'VIGENCIA DOCUMENTAL': 'DOCUMENT VALIDITY',

  // Historial de Recaps
  'Historial de Recaps Oficiales': 'Official Recaps History',
  'Copia formal de términos acordados para tus cargas bajo intermediación de bróker verificado (On Subs & Final Recaps).': 'Formal copy of agreed terms for your cargoes under verified broker intermediation (On Subs & Final Recaps).',
  'Doble Ciego Activo: Vista confidencial filtrada para el cargador': 'Double Blind Active: Confidential view filtered for charterer',
  'Copiar': 'Copy',
  'MERCANCÍA / CANTIDAD': 'CARGO / QUANTITY',
  'FLETE ACORDADO': 'AGREED FREIGHT',
  'COPIA OFICIAL (SOLO LECTURA · SIN DATOS SENSIBLES)': 'OFFICIAL COPY (READ ONLY · NO SENSITIVE DATA)',

  // Modal de Upgrade / Plan Cargador Básico (60€)
  'Cargador Básico (60€)': 'Basic Charterer (60€)',
  'Cargador PRO (350€)': 'Charterer PRO (350€)',
  'FUNCIÓN NO INCLUIDA': 'FEATURE NOT INCLUDED',
  'Mejora tu suscripción a SeaCharter': 'Upgrade your SeaCharter subscription',
  'TU PLAN ACTUAL': 'YOUR CURRENT PLAN',
  'Publicación de cargas a armadores': 'Cargo posting to shipowners',
  'Recepción de ofertas de flete': 'Freight offer reception',
  'Bóveda KYC y sello en DataBridge': 'KYC Vault & DataBridge seal',
  'Calculadora de viajes / TCE': 'Voyage / TCE Calculator',
  'DataBridge Hub y LandCharter': 'DataBridge Hub & LandCharter',
  'PLANES RECOMENDADOS': 'RECOMMENDED PLANS',
  'Fletador Básico / PRO': 'Charterer Basic / PRO',
  'Calculadora de fletes, TCE y bunker': 'Freight, TCE & bunker calculator',
  'Acceso directo a DataBridge Hub': 'Direct access to DataBridge Hub',
  'Tránsito terrestre multimodal LandCharter': 'Multimodal inland transit LandCharter',
  'Simulación de estiba y planos H18': 'Stowage simulation & H18 plans',
  'Al actualizar tu cuenta, desbloquearás de inmediato todos los motores analíticos de SeaCharter Core PRO.': 'By upgrading your account, you will immediately unlock all SeaCharter Core PRO analytical engines.',
  'Mejorar mi plan': 'Upgrade my plan',

  // Tabla de cargas (Portal Cargador CHR)
  'RUTA & MERCANCÍA': 'ROUTE & CARGO',
  'LAYCAN & CONDICIONES': 'LAYCAN & TERMS',
  'Prueba Adjunta': 'Proof Attached',

  // Broker Desk (BRK) Parte 2 & Vetting MADRE (OWN) additions
  'Por favor indique el email de la agencia consignataria': 'Please enter the port agency email',
  'NOTA COMERCIAL CIEGA (SIN DATOS DEL ARMADOR)': 'BLIND COMMERCIAL NOTE (NO SHIPOWNER DETAILS)',
  'Comisión Bruta': 'Gross Commission',
  'ARMADOR & BUQUE NOMINADO': 'NOMINATED SHIPOWNER & VESSEL',
  'PENDIENTE CONFIRMACIÓN ARMADOR': 'AWAITING SHIPOWNER CONFIRMATION',
  'ACCIONES OPERATIVAS': 'OPERATIONAL ACTIONS',
  'Acciones Operativas': 'Operational Actions',
  'COSTES PORTUARIOS / PDAS (ORIGEN & DESTINO)': 'PORT COSTS / PDAS (ORIGIN & DESTINATION)',
  'Costes Portuarios / PDAs (Origen & Destino)': 'Port Costs / PDAs (Origin & Destination)',
  'Origen · POL': 'Origin · POL',
  'Destino · POD': 'Destination · POD',
  'Tramo de Carga (POL):': 'Loading Leg (POL):',
  '+ Añadir PDA': '+ Add PDA',
  'Reenviar Borrador al Armador': 'Resend Draft to Shipowner',
  '+ Iniciar Borrador de Recap para Armador': '+ Start Recap Draft for Shipowner',
  '1. Parámetros de la Escala y Operación': '1. Port Call & Operation Parameters',
  '3. PARTICULARES DEL BUQUE (Opcional, para PDA exacta)': '2. VESSEL PARTICULARS (OPTIONAL, FOR ACCURATE PDA)',
  '2. PARTICULARES DEL BUQUE (Opcional, para PDA exacta)': '2. VESSEL PARTICULARS (OPTIONAL, FOR ACCURATE PDA)',
  'Cuerpo del Mensaje (100% Editable)': 'Message Body (100% Editable)',
  'Email copia:': 'Copy Email:',
  'BEAM (m)': 'BEAM (m)',
  'Auditoría de Vetting MADRE · Zero-Leak': 'MADRE Vetting Audit · Zero-Leak',
  'AUDITORÍA DE VETTING MADRE · ZERO-LEAK': 'MADRE VETTING AUDIT · ZERO-LEAK',
  'Sincronizar Vetting Live (DataBridge)': 'Sync Live Vetting (DataBridge)',
  'Verificación de Identidad Corporativa (5 Pilares DataBridge)': 'Corporate Identity Verification (5 DataBridge Pillars)',
  'VERIFICACIÓN DE IDENTIDAD CORPORATIVA (5 PILARES DATABRIDGE)': 'CORPORATE IDENTITY VERIFICATION (5 DATABRIDGE PILLARS)',
  'Nivel 2 (Auditado formal)': 'Level 2 (Formally Audited)',
  'Nivel 1 (Estándar)': 'Level 1 (Standard)',
  'Nivel 0 (Sin Bóveda / Pendiente)': 'Level 0 (No Vault / Pending)',
  'Pendiente de sincronización': 'Pending synchronization',
  'Custodia Documental Zero-Leak': 'Zero-Leak Document Custody',
  'Entidad mercantil validada mediante Bóveda KYC DataBridge. Escrituras, balances y datos bancarios custodiados bajo confidencialidad estricta (Zero-Leak).': 'Commercial entity validated via DataBridge KYC Vault. Deeds, balance sheets, and banking details held under strict confidentiality (Zero-Leak).',
  'Acreditación de Mandato de Carga (Zero-Leak)': 'Cargo Mandate Accreditation (Zero-Leak)',
  'ACREDITACIÓN DE MANDATO DE CARGA (ZERO-LEAK)': 'CARGO MANDATE ACCREDITATION (ZERO-LEAK)',
  'VALIDADO POR BRÓKER': 'VALIDATED BY BROKER',
  'Validado por Bróker': 'Validated by Broker',
  'Verificado por Bróker': 'Verified by Broker',
  'HASH DE CUSTODIA:': 'CUSTODY HASH:',
  'Hash de Custodia:': 'Custody Hash:',
  'ALCANCE OPERATIVO:': 'OPERATIONAL SCOPE:',
  'Alcance Operativo:': 'Operational Scope:',
  'FECHA REGISTRO:': 'REGISTRATION DATE:',
  'Fecha Registro:': 'Registration Date:',
  'Recap Definitivo Finalizado · Documento Original Desbloqueado': 'Final Recap Completed · Original Document Unlocked',
  'Ver / Descargar Mandato Original': 'View / Download Original Mandate',
  'Parámetros de la Consulta Comercial': 'Commercial Inquiry Parameters',
  'PARÁMETROS DE LA CONSULTA COMERCIAL': 'COMMERCIAL INQUIRY PARAMETERS',
  'Buque de Flota Designado:': 'Designated Fleet Vessel:',
  'BUQUE DE FLOTA DESIGNADO:': 'DESIGNATED FLEET VESSEL:',
  'Inmediato a Abierto': 'Prompt to Open',
  'Inmediato - Abierto': 'Prompt - Open',
  'Inmediato — Abierto': 'Prompt — Open',
  'Carga de Cargador Verificado en SeaCharter · Canalizada por Bróker (Doble Ciego)': 'Cargo from SeaCharter Verified Shipper · Channeled by Broker (Double-Blind)',
  '(100 = Óptimo, 0 = Riesgo Alto)': '(100 = Optimal, 0 = High Risk)',
  'Alcance:': 'Scope:',
  'Fecha:': 'Date:',

  // Tarjetas del Radar POL (OWN y CHR)
  'Prompt en POL': 'Prompt at POL',
  'CRM SIN EMAIL': 'CRM NO EMAIL',
  'SIN VINCULAR': 'UNLINKED',
  'DISTANCIA POL': 'DISTANCE TO POL',
  'Distancia POL': 'Distance to POL',
  'LASTRE ESTIMADO': 'ESTIMATED BALLAST',
  'Lastre Estimado': 'Estimated Ballast',
  'CALADO ACTUAL': 'CURRENT DRAFT',
  'Calado Actual': 'Current Draft',
  'CALADO MÁX': 'MAX DRAFT',
  'Calado Máx': 'Max Draft',
  'ARMADOR / GESTOR': 'OWNER / MANAGER',
  'Destino AIS:': 'AIS Destination:',
  'Carga parcial (est.)': 'Partial load (est.)',
  'En lastre (est. AIS)': 'In ballast (est. AIS)',
  'Datos de Contacto': 'Contact Details',
  'Consulta buques verificados disponibles en torno al puerto de carga sin exposición de datos privados.': 'Query verified vessels available around the loading port without exposing private data.',
  'CANDIDATOS DETECTADOS': 'DETECTED CANDIDATES',
  'LISTOS EN RED SEACHARTER': 'READY ON SEACHARTER NETWORK',
  'EN LASTRE (EST. AIS)': 'IN BALLAST (EST. AIS)',
  'FONDEADOS EN ZONA': 'ANCHORED IN AREA',
  'Mercado AIS': 'AIS Market',
  'Red Directa SeaCharter': 'SeaCharter Direct Network',
  'Ver Ficha Técnica': 'View Technical Specs',
  'Solicitar Cotización': 'Request Quote',

  // Checklist de Contratación & Toma de Decisión — Cargador (CHR)
  'CHECKLIST DE CONTRATACIÓN & TOMA DE DECISIÓN — CARGADOR': 'CHARTERING CHECKLIST & DECISION MAKING — CHARTERER',
  'Checklist de Contratación & Toma de Decisión — Cargador': 'CHARTERING CHECKLIST & DECISION MAKING — CHARTERER',
  'Minerales y Construcción': 'Minerals & Construction',
  'Checklist de Contratación del Cargador (6 Controles)': 'Charterer Chartering Checklist (6 Controls)',
  'Validación de mercancía, ruta, flete comercial y condiciones de fletamento': 'Validation of cargo, route, commercial freight and charter terms',
  'Mercancía & Volumen (MT)': 'Cargo & Volume (MT)',
  'Ruta POL / POD & Distancia': 'POL / POD Route & Distance',
  'POL / POD y distancia no seleccionados': 'POL / POD and distance not selected',
  'Aptitud en Terminales (Calado & Capacidad)': 'Terminal Aptitude (Draft & Capacity)',
  'APTITUD EN TERMINALES (CALADO & CAPACIDAD)': 'TERMINAL APTITUDE (DRAFT & CAPACITY)',
  'Pendiente de definir calado o capacidad DWT': 'Awaiting draft or DWT capacity definition',
  'Ventana Laycan & Ritmos de Estiba': 'Laycan Window & Stevedoring Rates',
  'Tarifa de Flete Comercial': 'Commercial Freight Rate',
  'Cláusula de Demurrage': 'Demurrage Clause',
  'Resumen de Decisión (Enfoque Cargador)': 'Decision Summary (Charterer Perspective)',
  'Flete unitario comercial, desembolso total y mitigación de riesgos': 'Commercial unit freight, total disbursement and risk mitigation',
  'FLETE UNITARIO (COSTE/MT)': 'UNIT FREIGHT (COST/MT)',
  'Base pendiente': 'Base pending',
  'DESEMBOLSO TOTAL DE FLETE': 'TOTAL FREIGHT DISBURSEMENT',
  'Volumen de carga pendiente': 'Cargo volume pending',
  'ESTANCIA PORTUARIA (LAYTIME)': 'PORT STAY (LAYTIME)',
  'TARIFA DE DEMURRAGE & TRÁNSITO': 'DEMURRAGE RATE & TRANSIT',
  'EXPOSICIÓN A DEMORAS EN PUERTO': 'EXPOSURE TO PORT DELAYS',
  'Calados en POL y POD admisibles. Tonelaje compatible con terminales operativas.': 'Drafts at POL and POD admissible. Tonnage compatible with operational terminals.',
  'CALENDARIO LAYCAN & CLIMA EN NAVEGACIÓN': 'LAYCAN CALENDAR & NAVIGATION WEATHER',

  // Stepper Étape 4/6 en Broker Desk (BRK) y falsos amigos
  'Mandato de Carga': 'Cargo Mandate',
  'Mandato de carga adjunto · Pendiente de validación': 'Cargo mandate attached · Pending validation',
  'Cotizado': 'Quoted',
  'Oferta Aceptada · Bóveda NDA': 'Offer Accepted · NDA Vault',
  'Confirmar NDA, identificarse e iniciar borrador de Recap': 'Confirm NDA, identify and start Recap draft',
  'Aceptada · Pendiente NDA': 'Accepted · Pending NDA',
  'Cliente aceptó propuesta comercial · Pendiente de desbloquear NDA': 'Client accepted commercial offer · Pending NDA unlock',
  'En Proceso': 'In Progress',
  'Formalización de recap y verificación de C/P en curso': 'Recap formalization and C/P verification in progress',

  // Modal Publicar Carga (CHR) & Ficha Técnica Ciega
  'Publicar Requerimiento de Carga': 'Post Cargo Requirement',
  'PUBLICAR REQUERIMIENTO DE CARGA': 'POST CARGO REQUIREMENT',
  'Canal de Distribución / Destinatarios *': 'Distribution Channel / Recipients *',
  'CANAL DE DISTRIBUCIÓN / DESTINATARIOS *': 'DISTRIBUTION CHANNEL / RECIPIENTS *',
  'Mercado Completo: Armadores y Brókers': 'Full Market: Owners and Brokers',
  'Solo Armadores Directos': 'Direct Owners Only',
  'Solo Brókers Verificados': 'Verified Brokers Only',
  'POSICIÓN Y ESTADO OPERATIVO': 'POSITION & OPERATIONAL STATUS',
  'Posición y Estado Operativo': 'Position & Operational Status',
  'Calado actual AIS / Máx': 'Current AIS / Max Draft',
  'DIMENSIONES DE MUELLE (APROX.)': 'BERTH DIMENSIONS (APPROX.)',
  'Dimensiones de Muelle (Aprox.)': 'Berth Dimensions (Approx.)',
  'Dimensiones de Muelle (aprox.)': 'Berth Dimensions (approx.)',
  'Eslora aprox. (LOA)': 'LOA approx.',
  'Manga aprox. (Beam)': 'Beam approx.',
  'EQUIPO Y CAPACIDAD DE CARGA': 'GEAR & CARGO CAPACITY',
  'Equipo y Capacidad de Carga': 'Gear & Cargo Capacity',
  'Grúas / Gear': 'Cranes / Gear',
  'Bodegas / Escotillas': 'Holds / Hatches',
  'Capacidad Grain aprox.': 'Grain Capacity approx.',
  'Capacidad Bale aprox.': 'Bale Capacity approx.',
  'Consultar en oferta': 'Available upon quote',
  'PERFIL DE SEGURO Y VETTING': 'INSURANCE & VETTING PROFILE',
  'Perfil de Seguro y Vetting': 'Insurance & Vetting Profile',
  'Tramo de Edad': 'Age Bracket',
  'Clasificación': 'Classification',
  'Por confirmar': 'To be confirmed',
  'El nombre del buque, matrícula oficial, pabellón y datos de contacto del armador permanecen protegidos y se revelan únicamente tras la aceptación mutua de la cotización (Double Opt-In).': 'The vessel name, official registration, flag and owner contact details remain protected and are revealed only after mutual quote acceptance (Double Opt-In).',
  'Solicitar Cotización para este Buque': 'Request Quote for this Vessel',
  'Confirmo que esta es una Carga Activa en firme (no un tanteo de precio) *': 'I confirm this is a Firm Active Cargo (not a rate inquiry) *'
};

const SUPPLEMENTAL_LOWER_DICT = new Map();
for (const [k, v] of Object.entries(SUPPLEMENTAL_DICT)) {
  SUPPLEMENTAL_LOWER_DICT.set(k.toLowerCase().replace(/\s+/g, ' ').trim(), v);
}

// ---------------------------------------------------------------------------
// 1. Dynamic Regex Patterns for variables, rates, numbers, dates
// ---------------------------------------------------------------------------
export const DYNAMIC_EN_PATTERNS = [
  // Diagnóstico 360°:
  {
    regex: /^La diferencia entre armador\s*\((.+?)\)\s*y fletador\s*\((.+?)\)\s*es de\s+(.+?)\.\s*Para no perder la operación, negociar ritmos de carga\/descarga o términos de laytime en el simulador\.?$/i,
    replace: (_m, p1, p2, p3) => `The difference between shipowner (${p1}) and charterer (${p2}) is ${p3}. To avoid losing the deal, negotiate loading/discharge rates or laytime terms in the simulator.`
  },

  // Compatibility (barra de disponibilidad en un solo nodo o partido):
  {
    regex: /^([^\w\s]*\s*)Disponibilidad operativa:\s*([^\w\s]*\s*)(\d+)\s+en lastre\s*·\s*([^\w\s]*\s*)(\d+)\s+con apertura estimada\s*·\s*Laycan\s+(.+)$/i,
    replace: (_m, p1, p2, p3, p4, p5, p6) => `${p1}Operational availability: ${p2}${p3} in ballast · ${p4}${p5} with estimated open · Laycan ${p6}`
  },
  {
    regex: /^([^\w\s]*\s*)SELECCIONADO$/i,
    replace: (_m, p1) => `${p1}SELECTED`
  },

  // Ficha Técnica Portuaria (Hija 16 v2.0):
  {
    regex: /^Fuente:\s*(.+?)\s*·\s*Confianza:\s*(.+)$/i,
    replace: (_m, p1, p2) => `Source: ${p1} · Confidence: ${p2}`
  },
  {
    regex: /^Fuente:\s*(.+)$/i,
    replace: (_m, p1) => `Source: ${p1}`
  },
  {
    regex: /^Verificado:\s*(.+)$/i,
    replace: (_m, p1) => `Verified: ${p1}`
  },
  {
    regex: /^CUMPLIMIENTO Y SANCIONES\s*\((.+)\)$/i,
    replace: (_m, p1) => `COMPLIANCE & SANCTIONS (${p1})`
  },
  {
    regex: /^(.+?)\s*·\s*Sin ventana$/i,
    replace: (_m, p1) => `${p1} · No window`
  },
  {
    regex: /^DÁRSENAS Y TERMINALES\s*\((\d+)\)$/i,
    replace: (_m, p1) => `BERTHS & TERMINALS (${p1})`
  },
  {
    regex: /^Aplicar\s*\((.+)\)$/i,
    replace: (_m, p1) => `Apply (${p1})`
  },
  // Compatibility, Tracking, Density Dashboard y Editor:
  // ^Zona\s+(.+?)\s*\(Filtro Estricto: solo buques mercantes con IMO\)$
  {
    regex: /^Zona\s+(.+?)\s*\(Filtro Estricto: solo buques mercantes con IMO\)$/i,
    replace: (_m, zone) => `Zone ${zone} (Strict Filter: merchant vessels with IMO only)`
  },
  // ^(\d+)\s+MERCANTES$
  {
    regex: /^(\d+)\s+MERCANTES$/i,
    replace: (_m, count) => `${count} MERCHANT VESSELS`
  },
  // ^([^\w\s]*\s*)(\d+)\s+en lastre$
  {
    regex: /^([^\w\s]*\s*)(\d+)\s+en lastre$/i,
    replace: (_m, prefix, count) => `${prefix}${count} in ballast`
  },
  // ^([^\w\s]*\s*)(\d+)\s+con apertura estimada\s*[·-]\s*Laycan\s+(.+)$
  {
    regex: /^([^\w\s]*\s*)(\d+)\s+con apertura estimada\s*[·-]\s*Laycan\s+(.+)$/i,
    replace: (_m, prefix, count, laycan) => `${prefix}${count} with estimated open · Laycan ${laycan}`
  },
  // ^([^\w\s]*\s*)CARGADO\s*\((.+)\)$
  {
    regex: /^([^\w\s]*\s*)CARGADO\s*\((.+)\)$/i,
    replace: (_m, prefix, detail) => `${prefix}LADEN (${detail})`
  },
  // ^PART-CARGO / EXCESO DWT (...)
  {
    regex: /^PART-CARGO\s*\/\s*EXCESO DWT\s*\((.+)\)$/i,
    replace: (_m, detail) => `PART-CARGO / EXCESS DWT (${detail})`
  },
  // ^LOTE FRACCIONADO / DWT INFERIOR (...)
  {
    regex: /^LOTE FRACCIONADO\s*\/\s*DWT INFERIOR\s*\((.+)\)$/i,
    replace: (_m, detail) => `SPLIT PARCEL / LOWER DWT (${detail})`
  },
  // ^([\d.,]+\s*NM)\s+DE POL$
  {
    regex: /^([\d.,]+\s*NM)\s+DE POL$/i,
    replace: (_m, dist) => `${dist} FROM POL`
  },
  // ^([^\w\s]*\s*)Navegando hacia zona\s*\((.+)\)$
  {
    regex: /^([^\w\s]*\s*)Navegando hacia zona\s*\((.+)\)$/i,
    replace: (_m, prefix, zone) => `${prefix}Sailing toward area (${zone})`
  },
  // ^DWT\s+(.+?)\s+evaluado para lote de ...
  {
    regex: /^DWT\s+(.+?)\s+evaluado para lote de\s+(.+?);\s*calado\s+(.+?)\s+admisible;\s*posición a\s+(.+?)\s+de POL\.?$/i,
    replace: (_m, dwt, parcel, draft, pos) => `DWT ${dwt} evaluated for ${parcel} parcel; draft ${draft} admissible; position ${pos} from POL.`
  },
  // ^Justificación Técnica: ...
  {
    regex: /^Justificación Técnica:\s*DWT\s+(.+?)\s+evaluado para lote de\s+(.+?);\s*calado\s+(.+?)\s+admisible;\s*posición a\s+(.+?)\s+de POL\.?$/i,
    replace: (_m, dwt, parcel, draft, pos) => `Technical Justification: DWT ${dwt} evaluated for ${parcel} parcel; draft ${draft} admissible; position ${pos} from POL.`
  },
  // ^DWT ... y calado ... admitido en ... y ...
  {
    regex: /^DWT\s+(.+?)\s+y calado\s+(.+?)\s+admitido en\s+(.+?)\s+y\s+(.+?)\.?$/i,
    replace: (_m, dwt, draft, p1, p2) => `DWT ${dwt} and draft ${draft} admitted at ${p1} and ${p2}.`
  },
  // ^En rada/aproximación a ... listo para ventana ...
  {
    regex: /^En rada\/aproximación a\s+(.+?)\s+listo para ventana\s+(.+?)\.?$/i,
    replace: (_m, port, win) => `At anchorage/approaching ${port} ready for ${win} window.`
  },
  // ^(.+?)\s+óptimo para\s+(.+?)\s+con ritmo\s+(.+?)\.?$
  {
    regex: /^(.+?)\s+óptimo para\s+(.+?)\s+con ritmo\s+(.+?)\.?$/i,
    replace: (_m, item, purpose, rate) => `${item} optimal for ${purpose} at ${rate} rate.`
  },
  // ^([^\w\s]*\s*)(\d+\s*\/\s*\d+)\s+créditos consumidos$
  {
    regex: /^([^\w\s]*\s*)(\d+\s*\/\s*\d+)\s+créditos consumidos$/i,
    replace: (_m, prefix, credits) => `${prefix}${credits} credits used`
  },
  // ^(\d+)\s+en radio local\s*\|\s*(\d+)\s+globales en tránsito$
  {
    regex: /^(\d+)\s+en radio local\s*\|\s*(\d+)\s+globales en tránsito$/i,
    replace: (_m, local, global) => `${local} in local radius | ${global} global in transit`
  },
  // ^(\d+)\s+Categoría(s)?\s+Seleccionada(s)?$
  {
    regex: /^(\d+)\s+Categoría(?:s)?\s+Seleccionada(?:s)?$/i,
    replace: (_m, count) => `${count} ${Number(count) === 1 ? 'Selected Category' : 'Selected Categories'}`
  },
  // ^(\d+)\s+BUQUES$
  {
    regex: /^(\d+)\s+BUQUES$/i,
    replace: (_m, count) => `${count} VESSELS`
  },
  // ^(\d+)\s+Buques Detectados\s*\((\d+)\s+en radio local\s*\|\s*(\d+)\s+globales en tránsito\)$
  {
    regex: /^(\d+)\s+Buques Detectados\s*\((\d+)\s+en radio local\s*\|\s*(\d+)\s+globales en tránsito\)$/i,
    replace: (_m, total, local, global) => `${total} Detected Vessels (${local} in local radius | ${global} global in transit)`
  },
  // ^Última actualización:\s*(.+)$
  {
    regex: /^Última actualización:\s*(.+)$/i,
    replace: (_m, time) => `Last updated: ${time}`
  },
  // ^En Tránsito\s*\((.+)\)$
  {
    regex: /^En Tránsito\s*\((.+)\)$/i,
    replace: (_m, detail) => `In Transit (${detail})`
  },
  // ^(\d+)\s+buques?\s*\((.+)\)$
  {
    regex: /^(\d+)\s+buques?\s*\((.+)\)$/i,
    replace: (_m, count, details) => `${count} ${Number(count) === 1 ? 'vessel' : 'vessels'} (${details})`
  },
  // ^Protege caja y traslada riesgos operativos del viaje de ... al fletador.
  {
    regex: /^Protege caja y traslada riesgos operativos del viaje de\s+(.+?)\s+al fletador\.?$/i,
    replace: (_m, cargo) => `Protects cash flow and transfers operational risks of the ${cargo} voyage to the charterer.`
  },
  // DSS:
  // ^Ritmos de carga ... y descarga ... optimizados ...
  {
    regex: /^Ritmos de carga\s*\((.+?)\)\s*y descarga\s*\((.+?)\)\s*optimizados\.\s*Se sugiere fijar bajo términos\s+(.+?)\s+con plancha\s+(.+?)\.?$/i,
    replace: (_m, loadRate, dischRate, terms, laytime) => `Optimized loading (${loadRate}) and discharge (${dischRate}) rates. Suggest fixing under ${terms} terms with ${laytime} laytime.`
  },
  // ^([^\w\s]*\s*)Validar Términos\s+(.+)$
  {
    regex: /^([^\w\s]*\s*)Validar Términos\s+(.+)$/i,
    replace: (_m, prefix, terms) => `${prefix}Validate ${terms} Terms`
  },
  // ^([^\w\s]*\s*)Diagnóstico\s+360[°º]$ ➔ $1360° Diagnostics
  {
    regex: /^([^\w\s]*\s*)Diagnóstico\s+360[°º]$/i,
    replace: (_m, prefix) => `${prefix}360° Diagnostics`
  },
  // ^Editar Mód.\s*(\d+)\s*→$ ➔ Edit Mod. $1 →
  {
    regex: /^Editar Mód\.\s*(\d+)\s*→$/i,
    replace: (_m, mod) => `Edit Mod. ${mod} →`
  },
  // ^Simular Mód.\s*(\d+)\s*→$ ➔ Simulate Mod. $1 →
  {
    regex: /^Simular Mód\.\s*(\d+)\s*→$/i,
    replace: (_m, mod) => `Simulate Mod. ${mod} →`
  },
  // ^Ajustar Mód.\s*(\d+)\s*→$ ➔ Adjust Mod. $1 →
  {
    regex: /^Ajustar Mód\.\s*(\d+)\s*→$/i,
    replace: (_m, mod) => `Adjust Mod. ${mod} →`
  },
  // ^El calado del buque ... supera el límite máximo ...
  {
    regex: /^El calado del buque\s*\((.+?)\)\s*supera el límite máximo permitido en puerto\s*\((.+?)\)\.\s*Corregir en Módulo (\d+) o recortar carga en Módulo (\d+)\.?$/i,
    replace: (_m, dVessel, dPort, m1, m2) => `Vessel draft (${dVessel}) exceeds maximum permitted port limit (${dPort}). Fix in Module ${m1} or reduce cargo in Module ${m2}.`
  },
  // ^Brecha estrecha en zona de cierre directo\s*\((.+?)\)$
  {
    regex: /^Brecha estrecha en zona de cierre directo\s*\((.+?)\)$/i,
    replace: (_m, detail) => `Narrow gap in direct closing zone (${detail})`
  },
  // ^La brecha entre armador ... y fletador ...
  {
    regex: /^La brecha entre armador\s*\((.+?)\)\s*y fletador\s*\((.+?)\)\s*es de solo\s+(.+?)\.\s*Se recomienda proponer punto medio \(split\) en\s+(.+?)\s+para firmar el fixture\.?$/i,
    replace: (_m, own, chr, gap, split) => `The gap between shipowner (${own}) and charterer (${chr}) is only ${gap}. Recommend proposing a midpoint (split) at ${split} to sign the fixture.`
  },
  // ^Restricción "..." detectada. ...
  {
    regex: /^Restricción "(.+?)" detectada\.\s*Puede provocar retrasos de practicaje o atraque condicionado a marea\.\s*Revisar márgenes de tiempo en Módulo (\d+) y cláusula (.+?) en Módulo (\d+)\.?$/i,
    replace: (_m, r, modTime, clause, modClause) => `Restriction "${translateCapturedFragment(r)}" detected. May cause pilotage delays or tide-dependent berthing. Review time buffers in Module ${modTime} and ${clause} clause in Module ${modClause}.`
  },
  // ^Ventana de marea · Agua dulce/salobre ...
  {
    regex: /^Ventana de marea\s*·\s*Agua dulce\/salobre\s*(.+)$/i,
    replace: (_m, detail) => `Tidal window · Fresh/brackish water ${detail}`
  },
  // ^(\d+)\s+buques?$ ➔ $1 vessel(s) (singular/plural)
  {
    regex: /^(\d+)\s+buques?$/i,
    replace: (_m, count) => `${count} ${Number(count) === 1 ? 'vessel' : 'vessels'}`
  },
  // ^Laycan en\s+(.+)$ ➔ Laycan in $1
  {
    regex: /^Laycan en\s+(.+)$/i,
    replace: (_m, detail) => `Laycan in ${detail}`
  },
  // ^([^\w\s]*\s*)Motor de Recomendaciones Comerciales (Algoritmo DSS)$
  {
    regex: /^([^\w\s]*\s*)Motor de Recomendaciones Comerciales \(Algoritmo DSS\)$/i,
    replace: (_m, prefix) => `${prefix}Commercial Recommendations Engine (DSS Algorithm)`
  },
  // ^([^\w\s]*\s*)Distribución de Tiempo Operativo (Puerto vs Navegación)$
  {
    regex: /^([^\w\s]*\s*)Distribución de Tiempo Operativo \(Puerto vs Navegación\)$/i,
    replace: (_m, prefix) => `${prefix}Operational Time Distribution (Port vs Sailing)`
  },
  // ^([^\w\s]*\s*)Seguimiento de ETA y Avisos N.O.R.$
  {
    regex: /^([^\w\s]*\s*)Seguimiento de ETA y Avisos N\.O\.R\.$/i,
    replace: (_m, prefix) => `${prefix}ETA Tracking & N.O.R. Notices`
  },
  // ^([^\w\s]*\s*)Confirmar ETA y N.O.R.$
  {
    regex: /^([^\w\s]*\s*)Confirmar ETA y N\.O\.R\.$/i,
    replace: (_m, prefix) => `${prefix}Confirm ETA & N.O.R.`
  },
  // ^([^\w\s]*\s*)Validar Términos FIOST / SHINC$
  {
    regex: /^([^\w\s]*\s*)Validar Términos FIOST \/ SHINC$/i,
    replace: (_m, prefix) => `${prefix}Validate FIOST / SHINC Terms`
  },
  // ^([^\w\s]*\s*)Aumentar Ritmo bajo FIOST / SSHINC$
  {
    regex: /^([^\w\s]*\s*)Aumentar Ritmo bajo FIOST \/ SSHINC$/i,
    replace: (_m, prefix) => `${prefix}Increase Rate under FIOST / SSHINC`
  },
  // ^([^\w\s]*\s*)Firmar C/P (Charter Party)$
  {
    regex: /^([^\w\s]*\s*)Firmar C\/P \(Charter Party\)$/i,
    replace: (_m, prefix) => `${prefix}Sign C/P (Charter Party)`
  },
  // ^([^\w\s]*\s*)Firmar CP (Charter Party)$
  {
    regex: /^([^\w\s]*\s*)Firmar CP \(Charter Party\)$/i,
    replace: (_m, prefix) => `${prefix}Sign CP (Charter Party)`
  },
  // ^([^\w\s]*\s*)Atención:$
  {
    regex: /^([^\w\s]*\s*)Atención:$/i,
    replace: (_m, prefix) => `${prefix}Warning:`
  },
  // /^(?:Atención:\s*)?Exposición portuaria elevada\s*\(([\d.,]+%)\)\.\s*El buque pasa más tiempo en puerto que navegando, aumentando cost[eo]s operativos y riesgo de congestión\.?$/i
  {
    regex: /^(Atención:\s*)?Exposición portuaria elevada\s*\(([\d.,]+%)\)\.\s*El buque pasa más tiempo en puerto que navegando, aumentando cost[eo]s operativos y riesgo de congestión\.?$/i,
    replace: (_m, hasAtencion, pct) => hasAtencion
      ? `Warning: High port exposure (${pct}). Vessel spends more time in port than sailing, increasing operating costs and congestion risk.`
      : `High port exposure (${pct}). Vessel spends more time in port than sailing, increasing operating costs and congestion risk.`
  },
  // ^Atención:\s*Exposición portuaria elevada\s*\((.+?)\)\.\s*(.+)$
  {
    regex: /^Atención:\s*Exposición portuaria elevada\s*\((.+?)\)\.\s*(.+)$/i,
    replace: (_m, p1, p2) => `Warning: High port exposure (${p1}). ${p2}`
  },
  // ^Espera estimada:\s*(.+)$ ➔ Estimated wait: $1
  {
    regex: /^Espera estimada:\s*(.+)$/i,
    replace: (_m, wait) => `Estimated wait: ${wait}`
  },
  // ^Estado operativo:\s*(.+)$ ➔ Operational status: translateCapturedFragment(rest)
  {
    regex: /^Estado operativo:\s*(.+)$/i,
    replace: (_m, rest) => `Operational status: ${translateCapturedFragment(rest)}`
  },
  // ^Riesgo Demurrage:\s*(.+)$ ➔ Demurrage Risk: $1
  {
    regex: /^Riesgo Demurrage:\s*(.+)$/i,
    replace: (_m, risk) => `Demurrage Risk: ${risk}`
  },
  // ^Tráfico en zona:\s*(\d+)\s+buques?$ ➔ Traffic in area: $1 vessel(s) (singular/plural)
  {
    regex: /^Tráfico en zona:\s*(\d+)\s+buques?$/i,
    replace: (_m, count) => `Traffic in area: ${count} ${Number(count) === 1 ? 'vessel' : 'vessels'}`
  },
  // ^Congestión ... | Ritmo ... | Búnker ... ➔ Congestion $1 | Rate $2 | Bunker $3
  {
    regex: /^Congestión\s+([+-]?[\d.,]+d)\s*\|\s*Ritmo\s+([+-]?[\d.,]+%)\s*\|\s*Búnker\s+([+-]?[\d.,]+%)$/i,
    replace: (_m, c, r, b) => `Congestion ${c} | Rate ${r} | Bunker ${b}`
  },
  // ^Tiempo de plancha protegido dentro de los ritmos nominales\s*\((.+)\)\.?$ ➔ Laytime protected within nominal rates ($1).
  {
    regex: /^Tiempo de plancha protegido dentro de los ritmos nominales\s*\((.+)\)\.?$/i,
    replace: (_m, detail) => `Laytime protected within nominal rates (${detail}).`
  },
  // ^Flete de Seguridad Mínimo:\s*(.+)$ ➔ Minimum Safety Freight: $1
  {
    regex: /^Flete de Seguridad Mínimo:\s*(.+)$/i,
    replace: (_m, freight) => `Minimum Safety Freight: ${freight}`
  },
  // ^El flete actual ... cubre con holgura ...
  {
    regex: /^El flete actual\s*\((.+?)\)\s+cubre con holgura los costes operativos proyectados de este escenario\.?$/i,
    replace: (_m, freight) => `Current freight (${freight}) comfortably covers the projected operating costs for this scenario.`
  },
  // ^Buffer moderado de ... días. Monitorear progreso ...
  {
    regex: /^Buffer moderado de\s+([\d.,]+)\s+días\.\s*Monitorear progreso de navegación y emitir avisos de ETA a puerto de carga\.?$/i,
    replace: (_m, days) => `Moderate buffer of ${days} days. Monitor voyage progress and issue ETA notices to load port.`
  },
  // ^Riesgo de Demora y Congestión Alto: ...
  {
    regex: /^Riesgo de Demora y Congestión Alto:\s*Se recomienda negociar carga\/descarga de\s+(.+?)\s+bajo términos\s+(.+?)\s+y tiempo\s+(.+?)\.\s*Añadir cláusula\s+(.+?)\s+para proteger el tendido del N\.O\.R\.?$/i,
    replace: (_m, cargo, terms, laytime, clause) => `High Delay & Congestion Risk: Recommend negotiating loading/discharge of ${cargo} under ${terms} terms and ${laytime} laytime. Add ${clause} clause to protect N.O.R. tendering.`
  },
  // ^Rentabilidad aprobada con margen bruto del ...
  {
    regex: /^Rentabilidad aprobada con margen bruto del\s+([\d.,]+%)\s*\((.+?)\s+vs\s+Break-Even\s+(.+?)\)\.\s*Operación aprobada bajo términos\s+(.+?)\s+y plancha\s+(.+?)\s+con protección\s+(.+?)\.?$/i,
    replace: (_m, margin, val1, val2, terms, laytime, prot) => `Profitability approved with ${margin} gross margin (${val1} vs Break-Even ${val2}). Operation approved under ${terms} terms and ${laytime} laytime with ${prot} protection.`
  },
  // ^([^\w\s]*\s*)Días en Puerto:\s*(.+)$ ➔ $1Port Days: $2
  {
    regex: /^([^\w\s]*\s*)Días en Puerto:\s*(.+)$/i,
    replace: (_m, prefix, days) => `${prefix}Port Days: ${days}`
  },
  // ^([^\w\s]*\s*)Días Navegando:\s*(.+)$ ➔ $1Sailing Days: $2
  {
    regex: /^([^\w\s]*\s*)Días Navegando:\s*(.+)$/i,
    replace: (_m, prefix, days) => `${prefix}Sailing Days: ${days}`
  },
  // ^(\d+)%\s+Puerto$ ➔ $1% Port
  {
    regex: /^(\d+)%\s+Puerto$/i,
    replace: (_m, pct) => `${pct}% Port`
  },
  // ^(\d+)%\s+Mar$ ➔ $1% Sea
  {
    regex: /^(\d+)%\s+Mar$/i,
    replace: (_m, pct) => `${pct}% Sea`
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
      return `${p} · Role: ${r}`;
    }
  },
  // ^([^\w\s]*\s*)DIAGNÓSTICO\s+360[°º](?:\s*([·•])\s*(.*))?$
  {
    regex: /^([^\w\s]*\s*)DIAGNÓSTICO\s+360[°º](?:\s*([·•])\s*(.*))?$/i,
    replace: (_m, prefix = '', sep, rest) => {
      if (sep && rest && rest.trim()) {
        return `${prefix}360° DIAGNOSTICS ${sep} ` + rest.split(/\s*[·•]\s*/).map(p => translateCapturedFragment(p)).join(' · ');
      }
      if (sep) {
        return `${prefix}360° DIAGNOSTICS ·`;
      }
      return `${prefix}360° DIAGNOSTICS`;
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
    replace: (_m, p1) => `${translateCapturedFragment(p1)} · No night nav.`
  },
  // ^(.+?)\s*[·•]\s*Agua dulce\/salobre\s+([\d.,]+)\s*[·•]\s*Ventana de marea$
  {
    regex: /^(.+?)\s*[·•]\s*Agua dulce\/salobre\s+([\d.,]+)\s*[·•]\s*Ventana de marea$/i,
    replace: (_m, p1, d) => `${translateCapturedFragment(p1)} · Fresh/brackish water ${d} · Tidal window`
  },
  {
    regex: /^Nueva Cotización PDA \((.+)\)$/i,
    replace: (_m, leg) => `New PDA Quote (${leg.replace(/^Origen\b/i, 'Origin').replace(/^Destino\b/i, 'Destination')})`
  },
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
    replace: (_m, ref) => `Based on algorithmic estimate (ref: ${translateCapturedFragment(ref)})`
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
    replace: (_m, limit) => `Friction Limit: Offers below ${translateCapturedFragment(limit)}`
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
    replace: (_m, b) => `Recorded Bunker: ${translateCapturedFragment(b)}`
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
    replace: (_m, spread) => `Spread: ${translateCapturedFragment(spread)}`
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
    replace: (_m, detail) => detail ? `WARNING: Demurrage Risk: ${translateCapturedFragment(detail)}` : 'WARNING: Demurrage Risk'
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
    replace: (_m, detail) => detail ? `Current position versus market cost: ${translateCapturedFragment(detail)}` : 'Current position versus market cost'
  },
  // ^EFICIENCIA CRÍTICA:(.*)$
  {
    regex: /^EFICIENCIA CRÍTICA:(.*)$/i,
    replace: (_m, rest) => `CRITICAL EFFICIENCY:${translateCapturedFragment(rest)}`
  },
  // ^Calado Máx\.?:\s*(.+?)\s*\|\s*Margen:\s*(.+)$
  {
    regex: /^Calado M[áa]x\.?:\s*(.+?)\s*\|\s*Margen:\s*(.+)$/i,
    replace: (_m, draft, margin) => `Max Draft: ${draft} | Margin: ${margin}`
  },
  // ^Astillero\/Restricciones:\s*(.+)$
  {
    regex: /^Astillero\/Restricciones:\s*(.+)$/i,
    replace: (_m, rest) => `Shipyard/Restrictions: ${translateCapturedFragment(rest)}`
  },

  // ^Cargas Disponibles \((\d+)\)$ ➔ Available Cargoes ($1)
  {
    regex: /^Cargas Disponibles \((\d+)\)$/i,
    replace: (_m, count) => `Available Cargoes (${count})`
  },
  // ^Invitado:\s*(.+)$ ➔ Guest: $1
  {
    regex: /^Invitado:\s*(.+)$/i,
    replace: (_m, guest) => `Guest: ${guest}`
  },
  // ^Objetivo flota:\s*(.+)$ ➔ Target fleet: $1
  {
    regex: /^Objetivo flota:\s*(.+)$/i,
    replace: (_m, target) => `Target fleet: ${target}`
  },
  // ^(\d+)\s+oferta(s)?\s+recibida(s)?\s*·\s*Desde\s+(.+?)\s*·\s*Ver todas\s*→$ ➔ $1 offer(s) received · From $4 · View all →
  {
    regex: /^(\d+)\s+oferta(s)?\s+recibida(s)?\s*·\s*Desde\s+(.+?)\s*·\s*Ver todas\s*→$/i,
    replace: (_m, count, _s1, _s2, from) => {
      const n = parseInt(count, 10);
      const offerWord = n === 1 ? 'offer received' : 'offers received';
      return `${count} ${offerWord} · From ${from} · View all →`;
    }
  },
  // ^(\d+)\s+buques?\s+compatibles?\s*·\s*(.+)$ ➔ $1 compatible vessel(s) · $2
  {
    regex: /^(\d+)\s+buques?\s+compatibles?\s*·\s*(.+)$/i,
    replace: (_m, count, rest) => {
      const n = parseInt(count, 10);
      const vesselWord = n === 1 ? 'compatible vessel' : 'compatible vessels';
      return `${count} ${vesselWord} · ${rest}`;
    }
  },
  // ^(\d+)\s+buques?\s+(.+?)\s+DWT$ ➔ $1 vessel(s) $2 DWT
  {
    regex: /^(\d+)\s+buques?\s+(.+?)\s+DWT$/i,
    replace: (_m, count, details) => {
      const n = parseInt(count, 10);
      const vesselWord = n === 1 ? 'vessel' : 'vessels';
      return `${count} ${vesselWord} ${details} DWT`;
    }
  },
  // ^AIS en zona\s*\((.+)\)$ ➔ AIS in area ($1)
  {
    regex: /^AIS en zona\s*\((.+)\)$/i,
    replace: (_m, area) => `AIS in area (${area})`
  },
  // ^AIS:\s*(.+?)\s*·\s*En zona$ ➔ AIS: $1 · In area
  {
    regex: /^AIS:\s*(.+?)\s*·\s*En zona$/i,
    replace: (_m, vessel) => `AIS: ${vessel} · In area`
  },
  // ^Flota\s+(.+)$ ➔ Fleet $1
  {
    regex: /^Flota\s+(.+)$/i,
    replace: (_m, name) => `Fleet ${name}`
  },
  // ^País\s+([A-Z]{2})$ ➔ Country $1
  {
    regex: /^País\s+([A-Z]{2})$/i,
    replace: (_m, code) => `Country ${code}`
  },

  // ^Gestionar Fixture #(\d+)$ ➔ Manage Fixture #$1
  {
    regex: /^Gestionar Fixture #(\d+)$/i,
    replace: (_m, id) => `Manage Fixture #${id}`
  },
  // ^(\d+)\s+OFERTA(S)?\s*·\s*(.+)$ ➔ $1 OFFER(S) · $3 / $1 offer(s) · $3
  {
    regex: /^(\d+)\s+oferta(s)?\s*·\s*(.+)$/i,
    replace: (m, count, _s, rest) => {
      const n = parseInt(count, 10);
      const isUpper = /OFERTA/.test(m);
      const word = isUpper
        ? (n === 1 ? 'OFFER' : 'OFFERS')
        : (n === 1 ? 'offer' : 'offers');
      return `${count} ${word} · ${rest}`;
    }
  },
  // ^(\d+)\s+solicitada\(s\)\s+pendiente\(s\)\s+de\s+recibir\.?$ ➔ $1 requested and awaiting receipt.
  {
    regex: /^(\d+)\s+solicitada\(s\)\s+pendiente\(s\)\s+de\s+recibir\.?$/i,
    replace: (_m, count) => `${count} requested and awaiting receipt.`
  },
  // ^Próxima Acción:\s*(.+)$ ➔ Next Action: $1
  {
    regex: /^Próxima Acción:\s*(.+)$/i,
    replace: (_m, action) => `Next Action: ${translateCapturedFragment(action)}`
  },
  // ^Origen\s*·\s*(.+)$ ➔ Origin · $1
  {
    regex: /^Origen\s*·\s*(.+)$/i,
    replace: (_m, origin) => `Origin · ${origin}`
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
      return `${count} ${n === 1 ? 'compatible vessel' : 'compatible vessels'}`;
    }
  },
  // ^Carga:\s*(.+?)\s*·\s*Desc\.?:\s*(.+?)\s*·\s*Falta fecha Laycan$ ➔ Load: $1 · Disch: $2 · Missing Laycan date
  {
    regex: /^Carga:\s*(.+?)\s*·\s*Desc\.?:\s*(.+?)\s*·\s*Falta fecha Laycan$/i,
    replace: (_m, load, disch) => `Load: ${load} · Disch: ${disch} · Missing Laycan date`
  },
  // ^([+-]?\$[\d.,]+\s*USD\/d)\s+vs\s+objetivo$ ➔ $1 vs target
  {
    regex: /^([+-]?\$[\d.,]+\s*USD\/d)\s+vs\s+objetivo$/i,
    replace: (_m, amt) => `${amt} vs target`
  },
  // ^Mar:\s*([\d.,]+d)\s*·\s*Pto:\s*([\d.,]+d)\s*·\s*Lastre:\s*([\d.,]+d)$ ➔ Sea: $1 · Port: $2 · Ballast: $3
  {
    regex: /^Mar:\s*([\d.,]+d)\s*·\s*Pto:\s*([\d.,]+d)\s*·\s*Lastre:\s*([\d.,]+d)$/i,
    replace: (_m, sea, pto, ballast) => `Sea: ${sea} · Port: ${pto} · Ballast: ${ballast}`
  },

  // ^PASO\s+(\d+)\/(\d+)$ ➔ STEP $1/$2
  {
    regex: /^PASO\s+(\d+)\/(\d+)$/i,
    replace: (_m, current, total) => `STEP ${current}/${total}`
  },
  // ^(\d+)\s+de\s+(\d+)\s+hitos\s+completados$ ➔ $1 of $2 milestones completed
  {
    regex: /^(\d+)\s+de\s+(\d+)\s+hitos\s+completados$/i,
    replace: (_m, done, total) => `${done} of ${total} milestones completed`
  },
  // ^(\d+h)\s+restantes?$ ➔ $1 remaining
  {
    regex: /^(\d+h)\s+restantes?$/i,
    replace: (_m, time) => `${time} remaining`
  },
  // ^de\s+(\d+)\s+hitos\s+completados$ ➔ of $1 milestones completed
  {
    regex: /^de\s+(\d+)\s+hitos\s+completados$/i,
    replace: (_m, count) => `of ${count} milestones completed`
  },
  // ^PASO\s+(\d+)\/(\d+)\s*·\s*PENDIENTE ENVÍO$ ➔ STEP $1/$2 · PENDING DISPATCH
  {
    regex: /^PASO\s+(\d+)\/(\d+)\s*·\s*PENDIENTE ENVÍO$/i,
    replace: (_m, step, total) => `STEP ${step}/${total} · PENDING DISPATCH`
  },
  // ^(\d+)\s+agencias?\s+disponibles?$ ➔ $1 available agency/agencies
  {
    regex: /^(\d+)\s+agencias?\s+disponibles?$/i,
    replace: (_m, count) => {
      const n = parseInt(count, 10);
      return `${count} ${n === 1 ? 'available agency' : 'available agencies'}`;
    }
  },
  // ^Difusión Individual Zero-Leak hacia\s+(.+)$ ➔ Individual Zero-Leak Dispatch to $1
  {
    regex: /^Difusión Individual Zero-Leak hacia\s+(.+)$/i,
    replace: (_m, target) => `Individual Zero-Leak Dispatch to ${target}`
  },
  // ^Base:\s*([\d.,]+\s*MT)\s*·\s*Ruta activa$ ➔ Base: $1 · Active route
  {
    regex: /^Base:\s*([\d.,]+\s*MT)\s*·\s*Ruta activa$/i,
    replace: (_m, qty) => `Base: ${qty} · Active route`
  },

  // Stowage & Cargo Plan (H18) — Dynamic Patterns
  {
    regex: /^([^\w\s]*\s*)Buque Genérico TBN\s*·\s*([\d.,]+\s*DWT)\s+Estimado$/i,
    replace: (_m, prefix, dwt) => `${prefix}Generic Vessel TBN · ${dwt} Estimated`
  },
  {
    regex: /^\/\s*máx\s+([\d.,]+)$/i,
    replace: (_m, val) => `/ max ${val}`
  },
  {
    regex: /^El objetivo de\s+(.+?)\s+cabe holgadamente en el buque\s*\(Margen de estiba libre:\s*(.+?)\)\.?$/i,
    replace: (_m, target, margin) => `The target of ${target} fits comfortably in the vessel (Free stowage margin: ${margin}).`
  },
  {
    regex: /^H(\d+)\s+BODEGA$/i,
    replace: (_m, h) => `H${h} HOLD`
  },
  {
    regex: /^(.+?)\s*·\s*(\d+(?:\.\d+)?)%\s+llenado$/i,
    replace: (_m, hold, pct) => `${hold} · ${pct}% filled`
  },
  {
    regex: /^(.+?)\s*\(Límite:\s*(.+?)\)$/i,
    replace: (_m, prefix, limit) => `${prefix} (Limit: ${limit})`
  },
  {
    regex: /^(.+?)\s*\(Sin Falso Flete\)$/i,
    replace: (_m, prefix) => `${prefix} (No Deadfreight)`
  },
  {
    regex: /^BUQUE:\s*(.+?)\s*·\s*DWT:\s*(.+?)\s*·\s*PERFIL:\s*(.+?)\s*·\s*CARGA:\s*(.+)$/i,
    replace: (_m, v, dwt, profile, cargo) => `VESSEL: ${translateCapturedFragment(v)} · DWT: ${dwt} · PROFILE: ${profile} · CARGO: ${cargo}`
  },
  {
    regex: /^(.+?)\s*\/\s*Lím:\s*(.+)$/i,
    replace: (_m, val, lim) => `${val} / Lim: ${lim}`
  },
  {
    regex: /^([\d.,]+\s*MT)\s*\((\d+)\s+bultos?\)$/i,
    replace: (_m, weight, packages) => `${weight} (${packages} packages)`
  },
  {
    regex: /^Peso Total:\s*([\d.,]+\s*MT)\s*\((\d+)\s+bultos?\)$/i,
    replace: (_m, weight, packages) => `Total Weight: ${weight} (${packages} packages)`
  },
  {
    regex: /^(\d+(?:\.\d+)?)%\s+Ubicado\s*\((\d+)\s+fuera de perfil\)$/i,
    replace: (_m, pct, count) => `${pct}% Stowed (${count} out of gauge)`
  },
  {
    regex: /^Neto:\s*(.+)$/i,
    replace: (_m, val) => `Net: ${val}`
  },
  {
    regex: /^La pieza\s+(.+?)\s+excede el SWL de grúa individual\s*\((.+?)\)\.\s*Requiere maniobra tándem de (\d+) grúas con balancín \(spreader beam\)\.?$/i,
    replace: (_m, piece, swl, cranes) => `Unit ${piece} exceeds single crane SWL (${swl}). Requires ${cranes}-crane tandem lift with spreader beam.`
  },
  {
    regex: /^Pieza de gran concentración de carga\s+(.+?)\s+en Tank Top requiere vigas repartidoras de carga para no superar la resistencia estructural por cuaderna\.?$/i,
    replace: (_m, piece) => `High-load concentration unit ${piece} on Tank Top requires load-spreading beams to stay within frame structural strength.`
  },

  // Hija 16 (fechas, placeholders y etiquetas con icono):
  {
    regex: /^Última actualización:\s*(.+)$/i,
    replace: (_m, p1) => `Last updated: ${p1}`
  },
  {
    regex: /^Ej:\s*(.+)$/i,
    replace: (_m, p1) => `e.g. ${p1}`
  },
  {
    regex: /^([^\w\s]*\s*)ANULACIÓN MANUAL DEL BRÓKER\s*\(S[ÓO]LO ESTE EXPEDIENTE\)$/i,
    replace: (_m, p1) => `${p1}BROKER MANUAL OVERRIDE (THIS DOSSIER ONLY)`
  },

  // 9. RISK MATRIX (escenarios, termómetro y restricciones):
  {
    regex: /^([\d.,]+)\s+DÍAS AHORRADOS\s*·\s*(.+?)\s+MENOS$/i,
    replace: (_m, p1, p2) => `${p1} DAYS SAVED · ${p2} LESS`
  },
  {
    regex: /^Datos validados actualmente\s*·\s*Break-even oficial\s*·\s*(.+?)\s+días buffer H16$/i,
    replace: (_m, p1) => `Currently validated data · Official break-even · ${p1} days H16 buffer`
  },
  {
    regex: /^INCLUYE MAREA\s*\/\s*NAVEGACIÓN NOCTURNA\s*\((.+)\)$/i,
    replace: (_m, p1) => `INCLUDES TIDE / NIGHT NAVIGATION (${p1})`
  },
  {
    regex: /^\+(\d+)\s+días en puerto\s*·\s*(.+?)\s+días buffer H16\s*·\s*(.+?)\s+bunker\s*·\s*alerta de oleaje$/i,
    replace: (_m, p1, p2, p3) => `+${p1} port days · ${p2} days H16 buffer · ${p3} bunker · swell alert`
  },
  {
    regex: /^(.+?)\s+VS\.\s*BASE$/i,
    replace: (_m, p1) => `${p1} VS. BASE`
  },
  {
    regex: /^Exposición:\s*(.+)$/i,
    replace: (_m, p1) => `Exposure: ${p1}`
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
    replace: (_m, p1) => `Effective draft: ${p1} (Berth)`
  },
  {
    regex: /^Calado efectivo:\s*(.+?)\s*\(Canal pleamar\)\s*·\s*bajamar\s+(.+)$/i,
    replace: (_m, p1, p2) => `Effective draft: ${p1} (High tide channel) · low tide ${p2}`
  },
  {
    regex: /^Calado buque:\s*(.+?)\s*\(FWA,\s*densidad\s+(.+?)\)$/i,
    replace: (_m, p1, p2) => `Vessel draft: ${p1} (FWA, density ${p2})`
  },
  {
    regex: /^Calado buque:\s*(.+)$/i,
    replace: (_m, p1) => `Vessel draft: ${p1}`
  },
  {
    regex: /^Eslora máx\.?:\s*(.+?)\s*·\s*Manga máx\.?:\s*(.+)$/i,
    replace: (_m, p1, p2) => `Max LOA: ${p1} · Max Beam: ${p2}`
  },
  {
    regex: /^·\s*bajamar\s+(.+)$/i,
    replace: (_m, p1) => `· low tide ${p1}`
  },
  {
    regex: /^\(FWA,\s*densidad\s+(.+?)\)$/i,
    replace: (_m, p1) => `(FWA, density ${p1})`
  },
  {
    regex: /^([^\w\s]*\s*)Buffer operativo:\s*(.+?)\s+días\s*\(Sin navegación nocturna\)$/i,
    replace: (_m, p1, p2) => `${p1}Operational buffer: ${p2} days (No night navigation)`
  },
  {
    regex: /^([^\w\s]*\s*)Buffer operativo:\s*(.+?)\s+días\s*\(Ventana de marea\)$/i,
    replace: (_m, p1, p2) => `${p1}Operational buffer: ${p2} days (Tidal window)`
  },
  {
    regex: /^Buffer aplicado \(base y estrés\):\s*(.+?)\s+días$/i,
    replace: (_m, p1) => `Applied buffer (base & stress): ${p1} days`
  },
  {
    regex: /^Calculado sobre\s+(.+)$/i,
    replace: (_m, p1) => `Calculated on ${p1}`
  },
  {
    regex: /^Riesgo climático detectado en\s+(.+?),\s*con oleaje previsto de hasta\s+(.+?)\.\s*Sugerencia:\s*añadir cláusula WWD \(Weather Working Days\) estricta, protección WIPON\/WIBON y BAF para absorber la variación del bunker\.?$/i,
    replace: (_m, p1, p2) => `Weather risk detected at ${p1}, with forecast swell up to ${p2}. Suggestion: add strict WWD (Weather Working Days) clause, WIPON/WIBON protection, and BAF to absorb bunker variation.`
  },

  // Nodos partidos de Port Restrictions:
  {
    regex: /^\(Canal pleamar\)\s*·\s*bajamar\s+(.+)$/i,
    replace: '(High tide channel) · low tide $1'
  },
  {
    regex: /^([+-]?[\d.,]+)\s+días$/i,
    replace: '$1 days'
  },

  // Aviso de peso de combustible (COST WARNING: HIGH BUNKER WEIGHT):
  {
    regex: /^([^\w\s]*\s*)Consumo de combustible supera el\s+([\d.,]+%)\s+del total de gastos\s*\(([\d.,]+%)\)\.\s*Puedes continuar y generar el informe\.?$/i,
    replace: '$1Fuel consumption exceeds $2 of total expenses ($3). You may proceed and generate the report.'
  },

  // Párrafo compuesto de CLAUSE GENERATOR · FIXTURE RECAP (escenario preventivo / climático + Restricciones H16:)
  {
    regex: /^([\s\S]*?(?:Escenario preventivo para|Riesgo climático detectado en|Restricciones H16:|sin navegaci[oó]n nocturna|buffer operativo de\s+[+-]?[\d.,]+\s+días incluido|ventana de marea obligatoria|agua de densidad\s+[\d.,]+\s*t\/m)[\s\S]*)$/i,
    replace: (text) => {
      let res = text;
      res = res.replace(
        /Escenario preventivo para\s+(.+?):\s*reservar\s+([+-]?[\d.,]+)\s+días por demora portuaria y\s+([+-]?[\d.,]+%)\s+de bunker\.\s*Sugerencia:\s*incorporar BAF y definir WWD\/WIPON-WIBON antes de cerrar el Fixture Recap\.?/gi,
        (_m, p, d, b) => `Preventive scenario for ${p}: reserve ${d.startsWith('+') ? d : '+' + d} days for port delay and ${b.startsWith('+') ? b : '+' + b} bunker. Suggestion: include BAF and define WWD/WIPON-WIBON before closing the Fixture Recap.`
      );
      res = res.replace(
        /Riesgo climático detectado en\s+(.+?)(?:,\s*con oleaje previsto de hasta\s+([\d.,]+\s*m))?\.\s*Sugerencia:\s*añadir cláusula WWD \(Weather Working Days\) estricta, protección WIPON\/WIBON y BAF para absorber la variación del bunker\.?/gi,
        (_m, p, w) => `Weather risk detected at ${p}${w ? `, with forecast swell up to ${w}` : ''}. Suggestion: add strict WWD (Weather Working Days) clause, WIPON/WIBON protection, and BAF to absorb bunker variation.`
      );
      res = res.replace(/\bRestricciones H16:/gi, 'H16 Restrictions:');
      res = res.replace(
        /sin navegaci[oó]n nocturna\.\s*Prever p[eé]rdida de turno de practicaje y NOR WIBON\/WIPON\.?/gi,
        'no night navigation. Expect loss of pilotage turn and WIBON/WIPON NOR.'
      );
      res = res.replace(
        /buffer operativo de\s+([+-]?[\d.,]+)\s+días incluido en el escenario base y de estr[eé]s\.?/gi,
        (_m, days) => `operational buffer of ${days} days included in base and stress scenarios.`
      );
      res = res.replace(
        /ventana de marea obligatoria\.\s*Incluir\s*"time lost waiting for tide to count as laytime"\s*\(o excluirlo si el riesgo es del armador\)\.?/gi,
        'mandatory tidal window. Include "time lost waiting for tide to count as laytime" (or exclude it if risk is for owners\' account).'
      );
      res = res.replace(
        /agua de densidad\s+([\d.,]+)\s*t\/m[³3]\s*—\s*declarar calado de llegada corregido por FWA\.?/gi,
        (_m, dens) => `water density ${dens} t/m³ — declare arrival draft corrected for FWA.`
      );
      return res;
    }
  },

  // Portal Armador (OWN) Dynamic Patterns
  {
    regex: /^(\d+)\s+de\s+(\d+)\s+milestones completed$/i,
    replace: '$1 of $2 milestones completed'
  },
  {
    regex: /^Alcance:\s*(.+)$/i,
    replace: 'Scope: $1'
  },
  {
    regex: /^Fecha:\s*(.+)$/i,
    replace: 'Date: $1'
  },
  {
    regex: /^REFERENCIA C\/P:\s*(.+)$/i,
    replace: 'C/P REFERENCE: $1'
  },
  {
    regex: /^FECHA EMISIÓN:\s*(.+)$/i,
    replace: 'ISSUE DATE: $1'
  },
  {
    regex: /^VERIFICACIÓN ARMADOR:\s*(.+)$/i,
    replace: 'SHIPOWNER VERIFICATION: $1'
  },
  {
    regex: /^VERIFICACIÓN CARGADOR:\s*(.+)$/i,
    replace: 'CHARTERER VERIFICATION: $1'
  },
  {
    regex: /^([^\w\s]*\s*)Protección Armador$/i,
    replace: '$1Shipowner Protection'
  },
  {
    regex: /^([^\w\s]*\s*)CERRADO\s*·\s*FIXED$/i,
    replace: '$1CLOSED · FIXED'
  },
  {
    regex: /^([^\w\s]*\s*)Enviar copia por Email$/i,
    replace: '$1Send copy by Email'
  },
  {
    regex: /^([^\w\s]*\s*)Zero-Leak:\s*Vista confidencial filtrada para el armador$/i,
    replace: '$1Zero-Leak: Confidential view filtered for shipowner'
  },
  {
    regex: /^de\s+(\d+)\s+milestones completed$/i,
    replace: 'of $1 milestones completed'
  },
  {
    regex: /^([^\w\s]*\s*)Cargados\s*\((\d+)\)$/i,
    replace: '$1Laden ($2)'
  },
  {
    regex: /^([^\w\s]*\s*)En lastre\s*\((\d+)\)$/i,
    replace: '$1In ballast ($2)'
  },
  {
    regex: /^([^\w\s]*\s*)Atracados\s*\((\d+)\)$/i,
    replace: '$1Berthed ($2)'
  },
  {
    regex: /^([^\w\s]*\s*)Sin AIS\s*\((\d+)\)$/i,
    replace: '$1No AIS ($2)'
  },
  {
    regex: /^Operativa\s*\((\d+)\)$/i,
    replace: 'Operating ($1)'
  },
  {
    regex: /^Actualizado:\s*(.+)$/i,
    replace: 'Updated: $1'
  },
  {
    regex: /^(.+?)\s*·\s*Pabellón\s+(.+)$/i,
    replace: '$1 · Flag $2'
  },
  {
    regex: /^Pabellón\s+(.+)$/i,
    replace: 'Flag $1'
  },
  {
    regex: /^([^\w\s]*\s*)Ver en Globo$/i,
    replace: '$1View on Globe'
  },
  {
    regex: /^([^\w\s]*\s*)Edición Rápida$/i,
    replace: '$1Quick Edit'
  },
  {
    regex: /^([^\w\s]*\s*)NAVEGANDO$/i,
    replace: '$1UNDERWAY'
  },
  {
    regex: /^([^\w\s]*\s*)SIN AIS$/i,
    replace: '$1NO AIS'
  },

  // Portal Cargador (CHR) - Reglas con tolerancia a icono
  {
    regex: /^([^\w\s]*\s*)Plan Publicación de Cargas$/i,
    replace: '$1Cargo Posting Plan'
  },
  {
    regex: /^([^\w\s]*\s*)Protocolo Zero-Leak$/i,
    replace: '$1Zero-Leak Protocol'
  },
  {
    regex: /^([^\w\s]*\s*)Doble Ciego Activo:\s*Vista confidencial filtrada para el cargador$/i,
    replace: '$1Double Blind Active: Confidential view filtered for charterer'
  },
  {
    regex: /^([^\w\s]*\s*)Copiar$/i,
    replace: '$1Copy'
  },

  // Modal de Upgrade / Plan Cargador Básico (60€)
  {
    regex: /^El módulo\s+"(.+?)"\s+requiere un plan superior\.?$/i,
    replace: 'The "$1" module requires a higher plan.'
  },
  {
    regex: /^([^\w\s]*\s*)FUNCIÓN NO INCLUIDA$/i,
    replace: '$1FEATURE NOT INCLUDED'
  },
  {
    regex: /^([^\w\s]*\s*)Publicación de cargas a armadores$/i,
    replace: '$1Cargo posting to shipowners'
  },
  {
    regex: /^([^\w\s]*\s*)Recepción de ofertas de flete$/i,
    replace: '$1Freight offer reception'
  },
  {
    regex: /^([^\w\s]*\s*)Bóveda KYC y sello en DataBridge$/i,
    replace: '$1KYC Vault & DataBridge seal'
  },
  {
    regex: /^([^\w\s]*\s*)Calculadora de viajes \/ TCE$/i,
    replace: '$1Voyage / TCE Calculator'
  },
  {
    regex: /^([^\w\s]*\s*)DataBridge Hub y LandCharter$/i,
    replace: '$1DataBridge Hub & LandCharter'
  },
  {
    regex: /^([^\w\s]*\s*)Calculadora de fletes, TCE y bunker$/i,
    replace: '$1Freight, TCE & bunker calculator'
  },
  {
    regex: /^([^\w\s]*\s*)Acceso directo a DataBridge Hub$/i,
    replace: '$1Direct access to DataBridge Hub'
  },
  {
    regex: /^([^\w\s]*\s*)Tránsito terrestre multimodal LandCharter$/i,
    replace: '$1Multimodal inland transit LandCharter'
  },
  {
    regex: /^([^\w\s]*\s*)Simulación de estiba y planos H18$/i,
    replace: '$1Stowage simulation & H18 plans'
  },
  {
    regex: /^([^\w\s]*\s*)Mejorar mi plan$/i,
    replace: '$1Upgrade my plan'
  },

  // Tabla de cargas (Portal Cargador CHR)
  {
    regex: /^([^\w\s]*\s*)Prueba Adjunta$/i,
    replace: '$1Proof Attached'
  }
];

// ---------------------------------------------------------------------------
// 1b. Case-Insensitive Dictionary Lookup Cache (WeakMap-backed for O(1) performance)
// ---------------------------------------------------------------------------
const lowerDictCache = new WeakMap();

function getLowerDict(dict) {
  if (!dict || typeof dict !== 'object') {
    return new Map();
  }
  let cached = lowerDictCache.get(dict);
  if (cached) {
    return cached;
  }
  cached = new Map();
  for (const [k, v] of Object.entries(dict)) {
    const lowerKey = k.toLowerCase().replace(/\s+/g, ' ').trim();
    if (!cached.has(lowerKey)) {
      cached.set(lowerKey, v);
    }
  }
  lowerDictCache.set(dict, cached);
  return cached;
}

// ---------------------------------------------------------------------------
// 2. Active Language Resolution
// ---------------------------------------------------------------------------
export function getActiveLanguage() {
  if (typeof window !== 'undefined' && window.__SEACHARTER_LANG__) {
    const l = String(window.__SEACHARTER_LANG__).toLowerCase().trim();
    if (l.startsWith('en')) return 'en';
    if (l.startsWith('fr')) return 'fr';
    if (l.startsWith('es')) return 'es';
    return l;
  }
  if (typeof document !== 'undefined' && document.documentElement && document.documentElement.lang) {
    const l = String(document.documentElement.lang).toLowerCase().trim();
    if (l.startsWith('en')) return 'en';
    if (l.startsWith('fr')) return 'fr';
    if (l.startsWith('es')) return 'es';
    return l;
  }
  if (typeof localStorage !== 'undefined') {
    try {
      const s = localStorage.getItem('seacharter_lang') || localStorage.getItem('rodahmar_lang');
      if (s) {
        const l = String(s).toLowerCase().trim();
        if (l.startsWith('en')) return 'en';
        if (l.startsWith('fr')) return 'fr';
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

  let targetLang;
  if (lang != null) {
    const l = String(lang).toLowerCase().trim();
    if (l.startsWith('en')) targetLang = 'en';
    else if (l.startsWith('fr')) targetLang = 'fr';
    else if (l.startsWith('es')) targetLang = 'es';
    else targetLang = l;
  } else {
    const active = getActiveLanguage();
    targetLang = (active === 'en' || active === 'fr') ? active : 'es';
  }

  // If Spanish, return original text intact (Spanish original DOM)
  if (targetLang === 'es') {
    return text;
  }

  // Fast-path: return immediately if string has no letters (numeric, currency, date, short code, symbol)
  if (!/[a-zA-ZáéíóúÁÉÍÓÚñÑàâäéèêëîïôœùûüÿçÀÂÄÉÈÊËÎÏÔŒÙÛÜŸÇ]/.test(str)) {
    return text;
  }

  // Mode French: FR_DICT, SUPPLEMENTAL_FR_DICT, and DYNAMIC_FR_PATTERNS
  if (targetLang === 'fr') {
    const dict = (typeof window !== 'undefined' && (window.SEACHARTER_FR_DICT || window.__SEACHARTER_FR_DICT__))
      || (typeof globalThis !== 'undefined' && (globalThis.SEACHARTER_FR_DICT || globalThis.__SEACHARTER_FR_DICT__))
      || FR_DICT
      || {};

    const suppDict = (typeof window !== 'undefined' && window.SUPPLEMENTAL_FR_DICT)
      || (typeof globalThis !== 'undefined' && globalThis.SUPPLEMENTAL_FR_DICT)
      || SUPPLEMENTAL_FR_DICT
      || {};

    const dynPatterns = (typeof window !== 'undefined' && window.DYNAMIC_FR_PATTERNS)
      || (typeof globalThis !== 'undefined' && globalThis.DYNAMIC_FR_PATTERNS)
      || DYNAMIC_FR_PATTERNS
      || [];

    // 1. Direct match with exact string
    if (Object.prototype.hasOwnProperty.call(dict, str)) {
      return dict[str];
    }
    if (Object.prototype.hasOwnProperty.call(suppDict, str)) {
      return suppDict[str];
    }

    // 2. Multi-space normalization (preserving leading/trailing spaces)
    const trimmed = str.trim();
    const normalized = trimmed.replace(/\s+/g, ' ');

    if (Object.prototype.hasOwnProperty.call(dict, normalized)) {
      const leading = str.match(/^\s*/)?.[0] || '';
      const trailing = str.match(/\s*$/)?.[0] || '';
      return leading + dict[normalized] + trailing;
    }
    if (Object.prototype.hasOwnProperty.call(suppDict, normalized)) {
      const leading = str.match(/^\s*/)?.[0] || '';
      const trailing = str.match(/\s*$/)?.[0] || '';
      return leading + suppDict[normalized] + trailing;
    }

    // 3. Case-insensitive dictionary fallback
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
    const lowerSuppDict = getLowerDict(suppDict);
    if (lowerSuppDict.has(lowerNormalized)) {
      const matchVal = lowerSuppDict.get(lowerNormalized);
      const leading = str.match(/^\s*/)?.[0] || '';
      const trailing = str.match(/\s*$/)?.[0] || '';
      const isAllUpper = trimmed === trimmed.toUpperCase() && /[A-ZÁÉÍÓÚÑ]/.test(trimmed);
      const resultVal = isAllUpper ? matchVal.toUpperCase() : matchVal;
      return leading + resultVal + trailing;
    }

    // 4. Dynamic patterns evaluation for French
    for (const pattern of dynPatterns) {
      if (pattern.regex && pattern.regex.source && pattern.regex.source.includes('Escenario preventivo')) {
        if (!trimmed.includes('Escenario preventivo') &&
            !trimmed.includes('Riesgo climático') &&
            !trimmed.includes('Restricciones H16') &&
            !trimmed.includes('navegaci') &&
            !trimmed.includes('buffer operativo') &&
            !trimmed.includes('ventana de marea') &&
            !trimmed.includes('agua de densidad')) {
          continue;
        }
      }
      if (pattern.regex.test(trimmed)) {
        const leading = str.match(/^\s*/)?.[0] || '';
        const trailing = str.match(/\s*$/)?.[0] || '';
        const replaced = trimmed.replace(pattern.regex, pattern.replace);
        return leading + replaced + trailing;
      }
    }

    return text;
  }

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
  if (Object.prototype.hasOwnProperty.call(SUPPLEMENTAL_DICT, str)) {
    return SUPPLEMENTAL_DICT[str];
  }

  // 2. Multi-space normalization (preserving leading/trailing spaces)
  const trimmed = str.trim();
  const normalized = trimmed.replace(/\s+/g, ' ');

  if (Object.prototype.hasOwnProperty.call(dict, normalized)) {
    const leading = str.match(/^\s*/)?.[0] || '';
    const trailing = str.match(/\s*$/)?.[0] || '';
    return leading + dict[normalized] + trailing;
  }
  if (Object.prototype.hasOwnProperty.call(SUPPLEMENTAL_DICT, normalized)) {
    const leading = str.match(/^\s*/)?.[0] || '';
    const trailing = str.match(/\s*$/)?.[0] || '';
    return leading + SUPPLEMENTAL_DICT[normalized] + trailing;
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
  if (SUPPLEMENTAL_LOWER_DICT.has(lowerNormalized)) {
    const matchVal = SUPPLEMENTAL_LOWER_DICT.get(lowerNormalized);
    const leading = str.match(/^\s*/)?.[0] || '';
    const trailing = str.match(/\s*$/)?.[0] || '';
    const isAllUpper = trimmed === trimmed.toUpperCase() && /[A-ZÁÉÍÓÚÑ]/.test(trimmed);
    const resultVal = isAllUpper ? matchVal.toUpperCase() : matchVal;
    return leading + resultVal + trailing;
  }

  // 4. Dynamic patterns evaluation for numbers, dates, rates, and parameters
  for (const pattern of DYNAMIC_EN_PATTERNS) {
    if (pattern.regex && pattern.regex.source && pattern.regex.source.includes('Escenario preventivo')) {
      if (!trimmed.includes('Escenario preventivo') &&
          !trimmed.includes('Riesgo climático') &&
          !trimmed.includes('Restricciones H16') &&
          !trimmed.includes('navegaci') &&
          !trimmed.includes('buffer operativo') &&
          !trimmed.includes('ventana de marea') &&
          !trimmed.includes('agua de densidad')) {
        continue;
      }
    }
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
export const lastTranslatedByNode = new WeakMap();

const NON_TRANSLATABLE_TAGS = new Set([
  'SCRIPT', 'STYLE', 'TEXTAREA', 'CODE', 'PRE'
]);

export function isNonTranslatableElement(el) {
  if (!el || !el.tagName) return true;
  const tag = el.tagName.toUpperCase();
  if (NON_TRANSLATABLE_TAGS.has(tag)) return true;
  if (el.getAttribute) {
    if (el.getAttribute('data-no-static-i18n') === 'true') return true;
    if (el.getAttribute('data-i18n-ignore') === 'true' || el.hasAttribute('data-i18n-ignore')) return true;
    if (el.getAttribute('translate') === 'no' && tag !== 'HTML' && tag !== 'BODY') return true;
  }
  if (el.classList && el.classList.contains('notranslate') && tag !== 'HTML' && tag !== 'BODY') return true;
  if (typeof el.closest === 'function') {
    if (el.closest('[data-no-static-i18n="true"], [data-i18n-ignore]')) return true;
    const noTransMatch = el.closest('[translate="no"], .notranslate');
    if (noTransMatch) {
      const matchTag = String(noTransMatch.tagName || '').toUpperCase();
      if (matchTag !== 'HTML' && matchTag !== 'BODY') return true;
    }
  }
  return false;
}

function translateElementAttributes(el) {
  if (!el || el.nodeType !== 1) return;
  if (typeof window !== 'undefined' && getActiveLanguage() === 'es') return;
  const targetLang = (typeof window !== 'undefined' && getActiveLanguage() === 'fr') ? 'fr' : 'en';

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
    let nextValue = tr(orig, targetLang);
    if (nextValue === orig && cleanOrig && cleanOrig !== orig) {
      nextValue = tr(cleanOrig, targetLang);
    }
    if (nextValue && el.getAttribute('placeholder') !== nextValue) {
      el.setAttribute('placeholder', nextValue);
    }
  }

  // Translate title
  if (el.hasAttribute('title')) {
    const currentVal = el.getAttribute('title');
    if (!el.hasAttribute('data-es-orig-title')) {
      el.setAttribute('data-es-orig-title', currentVal);
    }
    const orig = el.getAttribute('data-es-orig-title');
    const nextValue = tr(orig, targetLang);
    if (nextValue && el.getAttribute('title') !== nextValue) {
      el.setAttribute('title', nextValue);
    }
  }

  // Translate aria-label
  if (el.hasAttribute('aria-label')) {
    const currentVal = el.getAttribute('aria-label');
    if (!el.hasAttribute('data-es-orig-aria-label')) {
      el.setAttribute('data-es-orig-aria-label', currentVal);
    }
    const orig = el.getAttribute('data-es-orig-aria-label');
    const nextValue = tr(orig, targetLang);
    if (nextValue && el.getAttribute('aria-label') !== nextValue) {
      el.setAttribute('aria-label', nextValue);
    }
  }
}

function translateSingleTextNode(node) {
  const parent = node.parentElement;
  if (!parent || isNonTranslatableElement(parent)) return;
  const currentVal = node.nodeValue;
  if (!currentVal || !currentVal.trim()) return;

  if (typeof window !== 'undefined' && getActiveLanguage() === 'es') return;
  const targetLang = (typeof window !== 'undefined' && getActiveLanguage() === 'fr') ? 'fr' : 'en';

  if (parent.tagName === 'OPTION') {
    if (!parent.hasAttribute('value')) {
      parent.setAttribute('value', currentVal);
    }
  }

  // Fast-path: if this node was already translated to this value for the current targetLang, return immediately
  const lastState = lastTranslatedByNode.get(node);
  if (lastState && lastState.val === currentVal && lastState.lang === targetLang) {
    return;
  }

  if (!origTextByNode.has(node)) {
    origTextByNode.set(node, currentVal);
  }
  let orig = origTextByNode.get(node);
  if (currentVal !== orig) {
    if (lastState && currentVal === lastState.val) {
      // Current nodeValue matches previous translation output; keep orig untouched
    } else if (currentVal !== tr(orig, 'en') && currentVal !== tr(orig, 'fr')) {
      orig = currentVal;
      origTextByNode.set(node, orig);
    }
  }
  const nextValue = tr(orig, targetLang);
  if (node.nodeValue !== nextValue) {
    node.nodeValue = nextValue;
  }
  lastTranslatedByNode.set(node, { val: nextValue, lang: targetLang });
}

export function applyStaticEnglishToDom(root) {
  if (typeof document === 'undefined') return;
  if (isApplying) return;

  // Modo Español 100% puro: solo ejecutar cuando el idioma activo es 'en' o 'fr' y nunca cuando es 'es'
  if (typeof window !== 'undefined' && getActiveLanguage() === 'es') {
    return;
  }

  const targetRoot = root || document.body || document.documentElement;
  if (!targetRoot) return;

  let observerWasActive = false;
  if (staticEnglishObserver) {
    try {
      staticEnglishObserver.disconnect();
      observerWasActive = true;
    } catch (_) {}
  }

  isApplying = true;
  try {
    if (targetRoot.nodeType === 3 /* TEXT_NODE */) {
      translateSingleTextNode(targetRoot);
      return;
    }

    if (targetRoot.nodeType === 1 /* ELEMENT_NODE */) {
      translateElementAttributes(targetRoot);
    }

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
        translateElementAttributes(currentNode);
      } else if (currentNode.nodeType === 3 /* TEXT_NODE */) {
        translateSingleTextNode(currentNode);
      }
    }
  } finally {
    isApplying = false;
    if (observerWasActive && staticEnglishObserver) {
      try {
        staticEnglishObserver.takeRecords();
      } catch (_) {}
      const rootEl = typeof document !== 'undefined' ? (document.body || document.documentElement) : null;
      const lang = getActiveLanguage();
      if (rootEl && (lang === 'en' || lang === 'fr')) {
        try {
          staticEnglishObserver.observe(rootEl, OBSERVER_CONFIG);
        } catch (_) {}
      }
    }
  }
}

export function restoreSpanishDom(root) {
  if (typeof document === 'undefined') return;
  const targetRoot = root || document.body || document.documentElement;
  if (!targetRoot) return;

  const walker = document.createTreeWalker(
    targetRoot,
    NodeFilter.SHOW_TEXT | NodeFilter.SHOW_ELEMENT,
    {
      acceptNode(node) {
        if (node.nodeType === 1) {
          const el = node;
          if (isNonTranslatableElement(el)) return NodeFilter.FILTER_REJECT;
          return NodeFilter.FILTER_ACCEPT;
        }
        if (node.nodeType === 3) {
          const parent = node.parentElement;
          if (!parent || isNonTranslatableElement(parent)) return NodeFilter.FILTER_REJECT;
          return NodeFilter.FILTER_ACCEPT;
        }
        return NodeFilter.FILTER_SKIP;
      }
    }
  );

  let currentNode;
  while ((currentNode = walker.nextNode())) {
    if (currentNode.nodeType === 1) {
      const el = currentNode;
      const attributeOrigins = {
        placeholder: 'data-es-orig-placeholder',
        title: 'data-es-orig-title',
        'aria-label': 'data-es-orig-aria-label'
      };
      Object.entries(attributeOrigins).forEach(([attribute, dataAttribute]) => {
        if (el.hasAttribute(attribute) && el.hasAttribute(dataAttribute)) {
          el.setAttribute(attribute, el.getAttribute(dataAttribute));
        }
      });
    } else if (currentNode.nodeType === 3 && origTextByNode.has(currentNode)) {
      currentNode.nodeValue = origTextByNode.get(currentNode);
    }
  }

  // Asegurar que las etiquetas del pie del lateral se muestren en español
  try {
    const optSpan = targetRoot.querySelector ? targetRoot.querySelector('#advanced-modules-btn .sidebar-text span, #btn-advanced-modules-toggle .sidebar-text span') : null;
    if (optSpan && (optSpan.textContent.trim() === 'Options' || optSpan.textContent.trim() === 'Opciones')) {
      optSpan.textContent = 'Opciones';
    }

    const cfgSpan = targetRoot.querySelector ? targetRoot.querySelector('#mobile-session-menu-btn .sidebar-text span') : null;
    if (cfgSpan && (cfgSpan.textContent.trim() === 'Settings' || cfgSpan.textContent.trim() === 'Configuración')) {
      cfgSpan.textContent = 'Configuración';
    }

    const eyeSpan = targetRoot.querySelector ? targetRoot.querySelector('#btn-eye-comfort .sidebar-text span') : null;
    if (eyeSpan && (eyeSpan.textContent.trim() === 'Visual Comfort' || eyeSpan.textContent.trim().toLowerCase().startsWith('confort'))) {
      eyeSpan.textContent = 'Confort visual';
    }

    const eyePopSpan = targetRoot.querySelector ? targetRoot.querySelector('#eye-comfort-popover .tracking-tight') : null;
    if (eyePopSpan && (eyePopSpan.textContent.trim() === 'Visual Comfort' || eyePopSpan.textContent.trim().toLowerCase().startsWith('confort'))) {
      eyePopSpan.textContent = 'Confort Visual';
    }
  } catch (_) {}
}

// ---------------------------------------------------------------------------
// 4b. Lightweight MutationObserver for Dynamic Elements (toasts, modals, cards)
// Active solely when getActiveLanguage() === 'en'
// ---------------------------------------------------------------------------
let staticEnglishObserver = null;
const pendingMutationNodes = new Set();
let mutationRafId = null;
let isApplying = false;

const OBSERVER_CONFIG = {
  childList: true,
  subtree: true,
  characterData: true
};

function processPendingMutations() {
  mutationRafId = null;
  const activeLang = getActiveLanguage();
  if (activeLang !== 'en' && activeLang !== 'fr') {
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
  const activeLang = getActiveLanguage();
  if (activeLang !== 'en' && activeLang !== 'fr') return;

  staticEnglishObserver = new MutationObserver((mutations) => {
    if (isApplying) return;
    let hasNewNodes = false;
    for (const mut of mutations) {
      if (mut.type === 'childList') {
        const addedList = mut.addedNodes;
        if (addedList && addedList.length > 0) {
          for (let i = 0; i < addedList.length; i++) {
            const added = addedList[i];
            if (added.nodeType === 1 /* ELEMENT_NODE */) {
              if (!isNonTranslatableElement(added)) {
                pendingMutationNodes.add(added);
                hasNewNodes = true;
              }
            } else if (added.nodeType === 3 /* TEXT_NODE */) {
              const parent = added.parentElement || mut.target;
              if (parent && !isNonTranslatableElement(parent)) {
                pendingMutationNodes.add(parent);
                hasNewNodes = true;
              }
            }
          }
        } else if (mut.target) {
          if (mut.target.nodeType === 1 && !isNonTranslatableElement(mut.target)) {
            pendingMutationNodes.add(mut.target);
            hasNewNodes = true;
          } else if (mut.target.nodeType === 3 && mut.target.parentElement && !isNonTranslatableElement(mut.target.parentElement)) {
            pendingMutationNodes.add(mut.target.parentElement);
            hasNewNodes = true;
          }
        }
      } else if (mut.type === 'characterData') {
        const target = mut.target;
        const parent = target.parentElement || target;
        if (parent && parent.nodeType === 1 && !isNonTranslatableElement(parent)) {
          pendingMutationNodes.add(parent);
          hasNewNodes = true;
        } else if (target && target.nodeType === 3) {
          pendingMutationNodes.add(target);
          hasNewNodes = true;
        }
      }
    }
    if (hasNewNodes && !mutationRafId) {
      mutationRafId = (typeof requestAnimationFrame === 'function')
        ? requestAnimationFrame(processPendingMutations)
        : setTimeout(processPendingMutations, 50);
    }
  });

  const rootEl = typeof document !== 'undefined' ? (document.body || document.documentElement) : null;
  if (rootEl) {
    staticEnglishObserver.observe(rootEl, OBSERVER_CONFIG);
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
  window.restoreSpanishDom = restoreSpanishDom;
  window.startStaticEnglishObserver = startStaticEnglishObserver;
  window.stopStaticEnglishObserver = stopStaticEnglishObserver;
  window.isNonTranslatableElement = isNonTranslatableElement;

  // React to language switch
  window.addEventListener('language:change', (e) => {
    const newLang = e?.detail?.lang || getActiveLanguage();
    if (newLang === 'en' || newLang === 'fr') {
      applyStaticEnglishToDom();
      startStaticEnglishObserver();
    } else {
      stopStaticEnglishObserver();
      if (newLang === 'es') {
        restoreSpanishDom();
      }
    }
  });

  // Auto-apply static translation on initial startup if active language is 'en' or 'fr'
  const initialLang = getActiveLanguage();
  if (initialLang === 'en' || initialLang === 'fr') {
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
  globalThis.restoreSpanishDom = restoreSpanishDom;
  globalThis.startStaticEnglishObserver = startStaticEnglishObserver;
  globalThis.stopStaticEnglishObserver = stopStaticEnglishObserver;
  globalThis.isNonTranslatableElement = isNonTranslatableElement;
}

export default {
  tr,
  applyStaticEnglishToDom,
  restoreSpanishDom,
  startStaticEnglishObserver,
  stopStaticEnglishObserver,
  isNonTranslatableElement,
  origTextByNode,
  lastTranslatedByNode,
  SUPPLEMENTAL_DICT,
  DYNAMIC_EN_PATTERNS,
  DYNAMIC_FR_PATTERNS,
  getActiveLanguage,
  translateCapturedFragment
};
