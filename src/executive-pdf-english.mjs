// PDF-only localization. The interactive report and voyage engine remain unchanged.
import { formatMadreStrategicReportEnglish } from './madre-report-translator.mjs';
const labels = {
  'BODEGA': 'HOLD', 'DISPONIBLE': 'AVAILABLE', 'peso': 'weight',
  'Unidades Rodadas / High & Heavy': 'Rolling Units / High & Heavy',
  'Valor Estimado / Calculado': 'Estimated / Calculated Value',
  'Dictamen de Seguridad': 'Safety Assessment',
  'CUBIERTA SUPERIOR': 'UPPER DECK',
  'CUBIERTA RODADA ALTA': 'UPPER VEHICLE DECK',
  'CUBIERTA': 'DECK', 'DESPEJADA': 'CLEAR', 'CAPACIDAD': 'CAPACITY',
  'Carga Pesada / Proyecto': 'Heavy / Project Cargo',
  'RESUMEN OPERATIVO Y FINANCIERO': 'OPERATIONAL & FINANCIAL SUMMARY',
  'CROQUIS NAVAL Y PLANO DE ESTIBA MATRICIAL': 'STOWAGE PLAN & VESSEL SCHEMATIC',
  'VALIDACIÓN TÉCNICA E HIDRODINÁMICA': 'TECHNICAL & HYDRODYNAMIC VALIDATION',
  'CÓDIGO CSS OMI': 'IMO CSS CODE',
  'ESTABILIDAD INTACTA': 'INTACT STABILITY',
  'ID Estimación': 'Estimate ID',
  'Póliza Estándar': 'Charter Party Standard',
  'Póliza': 'Charter Party',
  'MODO CLIENTE ACTIVO (Censura Financiera)': 'CLIENT REPORT',
  'ESPECIFICACIONES BUQUE & CARGA': 'VESSEL & CARGO SPECIFICATIONS',
  'Capacidad / Clase': 'Capacity / Class',
  'Carga a Transportar': 'Cargo Quantity',
  'Tipo Carga': 'Cargo Type',
  'RUTA E ITINERARIO': 'ROUTE & ITINERARY',
  'Puerto Lastre': 'Ballast Port',
  'Carga / Descarga': 'Loading / Discharge',
  'Distancia Total': 'Total Distance',
  'Duración Estimada': 'Estimated Duration',
  'OFERTA Y FLETE DE VENTA': 'OFFER & SALE FREIGHT',
  'Flete Sugerido (Tarifa de Venta)': 'Suggested Freight (Sale Rate)',
  'Precio Total de Venta': 'Total Sale Amount',
  'RESTRICCIONES PORTUARIAS Y CONDICIONES OPERATIVAS': 'PORT RESTRICTIONS & OPERATING CONDITIONS',
  'Puerto de Carga (POL)': 'Loading Port (POL)',
  'Puerto de Descarga (POD)': 'Discharge Port (POD)',
  'Calado y eslora validados conforme a carta náutica.': 'Draft and length validated against nautical charts.',
  'Infraestructura de grúas y calado operativo verificado.': 'Crane infrastructure and operating draft verified.',
  'CORTE ESQUEMÁTICO 2D': '2D SCHEMATIC SECTION',
  'PERFIL LONGITUDINAL DE ESTIBA & SEGREGACIÓN DE BODEGAS (VISTA CLARA)': 'LONGITUDINAL STOWAGE PROFILE & HOLD SEGREGATION',
  'Carga Total': 'Total Cargo',
  'Buque Activo': 'Active Vessel',
  'CALADO DE DISEÑO': 'DESIGN DRAFT',
  'CASTILLO PROA': 'FORECASTLE',
  'PUENTE / POPA': 'BRIDGE / STERN',
  'RAMPA POPA': 'STERN RAMP',
  'CARGA ACTIVA': 'LOADED CARGO',
  'Bodega Vacía': 'Empty Hold',
  'Bodega Corrida Diáfana': 'Open Continuous Hold',
  'Bodega Diáfana': 'Open Hold',
  'DOBLE FONDO CONTINUO': 'CONTINUOUS DOUBLE BOTTOM',
  'RESISTENCIA ESTRUCTURAL MÁXIMA': 'MAXIMUM STRUCTURAL STRENGTH',
  'Parámetro Técnico': 'Technical Parameter',
  'Límite Admisible Buque': 'Vessel Allowable Limit',
  'Utilización (%)': 'Utilization (%)',
  'Volumen Cúbico Ocupado': 'Occupied Cubic Volume',
  'Presión Máx. Doble Fondo': 'Maximum Tanktop Pressure',
  'Altura Metacéntrica (GM)': 'Metacentric Height (GM)',
  'CUMPLE CAPACIDAD CÚBICA': 'CUBIC CAPACITY COMPLIANT',
  'RESISTENCIA T/M² VALIDADA': 'T/M² STRENGTH VALIDATED',
  'REQUIERE REPARTO PRESIÓN': 'PRESSURE DISTRIBUTION REQUIRED',
  'Código OMI Estabilidad': 'IMO Stability Code',
  'Óptimo (Estable)': 'Optimal (Stable)',
  'EXCEDIDO': 'EXCEEDED',
  'BODEGAS DIÁFANAS': 'OPEN HOLDS',
  'BODEGAS INDEPENDIENTES': 'INDEPENDENT HOLDS',
  'CUBIERTAS CORRIDAS': 'CONTINUOUS DECKS',
  'Cubierta Principal': 'Main Deck',
  'Cubierta Inferior': 'Lower Deck',
  'Cubierta Superior': 'Upper Deck',
  'Carga Rodada Comercial / Tráilers': 'Commercial Rolling Cargo / Trailers',
  'Vehículos Ligeros / Plataformas Mafi': 'Light Vehicles / Mafi Platforms',
  'Granel Sólido (Dry Bulk)': 'Dry Bulk',
  'N/A (Carga Directa)': 'N/A (Direct Loading)',
  'PROA': 'BOW', 'POPA': 'STERN', 'GRÚAS': 'CRANES',
  'Cargada': 'Loaded', 'Vacía': 'Empty', 'Cubierta': 'Deck', 'Libre': 'Free',
  'Bodega': 'Hold', 'Crujía': 'Midship', 'Proa': 'Forward', 'Popa': 'Aft',
  'Bloque': 'Block', 'Buque': 'Vessel', 'Días': 'Days', '/ TM': '/ MT'
};
const orderedLabels = Object.entries(labels).sort((a, b) => b[0].length - a[0].length);
const regexCache = new Map();
function getReplacementRegex(source) {
  let regex = regexCache.get(source);
  if (!regex) {
    const escaped = source.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
    const startBoundary = /^\w/.test(source) ? '\\b' : '';
    const endBoundary = /\w$/.test(source) ? '\\b' : '';
    regex = new RegExp(`${startBoundary}${escaped}${endBoundary}`, 'g');
    regexCache.set(source, regex);
  }
  return regex;
}

export function translateExecutivePDF(report) {
  const recapContent = report.querySelector?.('#executive-madre-recap-content');
  if (recapContent) {
    const rawText = recapContent.textContent || '';
    const state = typeof window !== 'undefined' && typeof window.getDSSCurrentState === 'function' ? window.getDSSCurrentState() : {};
    if (typeof formatMadreStrategicReportEnglish === 'function') {
      recapContent.textContent = formatMadreStrategicReportEnglish(rawText, state);
    } else if (typeof globalThis.formatMadreStrategicReportEnglish === 'function') {
      recapContent.textContent = globalThis.formatMadreStrategicReportEnglish(rawText, state);
    }
  }
  const walker = report.ownerDocument.createTreeWalker(report, 4);
  while (walker.nextNode()) {
    const node = walker.currentNode;
    // Contract clauses and MADRE strategic audit are already supplied in English.
    if (node.parentElement?.closest('#executive-stipulated-clauses, #executive-clauses-list, #clause-constructor-panel, #executive-madre-recap-content')) continue;
    for (const [source, target] of orderedLabels) {
      const regex = getReplacementRegex(source);
      if (regex.test(node.nodeValue)) {
        regex.lastIndex = 0;
        node.nodeValue = node.nodeValue.replace(regex, target);
      }
    }
  }
  const title = report.querySelector('#executive-clauses-title');
  if (title) title.textContent = 'STIPULATED CONTRACTUAL CLAUSES';
}
