/**
 * Maritime Dialogs & i18n Alert / Confirm Helpers
 * SeaCharter Core PRO - Phase 2 i18n (Sidebar, Header & Native Dialogs)
 */

export const MARITIME_ALERT_TRANSLATIONS = {
  // Static Alert & Confirm messages
  "No se pudo crear el proyecto.": "Could not create project.",
  "⚠️ Selecciona o crea un proyecto activo antes de adjuntar y guardar documentos.": "⚠️ Select or create an active project before attaching and saving documents.",
  "⚠️ Por favor, selecciona un proyecto en la barra lateral antes de subir archivos.": "⚠️ Please select a project in the sidebar before uploading files.",
  "¿Deseas eliminar este documento del proyecto?": "Do you want to delete this document from the project?",
  "¿Seguro que deseas eliminar este servicio?": "Are you sure you want to delete this service?",
  "No se pudo renderizar el archivo directamente. Intentando descarga...": "Could not render file directly. Attempting download...",
  "El archivo excede el límite de 15 MB.": "File exceeds 15 MB limit.",
  "Reconocimiento de voz no soportado.": "Speech recognition not supported.",
  "Iniciando conexión con pasarela de pago segura... (Proveedor de pagos pendiente de integración)": "Initiating connection to secure payment gateway... (Payment provider pending integration)",
  "Acción bloqueada: No está permitido cotizar a una entidad sujeta a sanciones internacionales.": "Action blocked: Quoting to an entity subject to international sanctions is not permitted.",
  "Por favor, define el Puerto de Carga (POL) y Descarga (POD) primero.": "Please define Port of Loading (POL) and Port of Discharge (POD) first.",
  "Por favor, ingrese el nombre o IMO de un buque para buscar.": "Please enter vessel name or IMO to search.",
  "Por favor, seleccione un Puerto de Carga (POL) en la calculadora antes de realizar la búsqueda.": "Please select a Port of Loading (POL) in the calculator before searching.",
  "No se pudieron determinar las coordenadas del Puerto de Carga (POL) seleccionado.": "Could not determine coordinates for selected Port of Loading (POL).",
  "Primero debes calcular el break-even en el Estimador de Fletes.": "You must calculate the break-even in the Freight Estimator first.",
  "Por favor, ingrese un Puerto de Carga (POL) en la calculadora.": "Please enter a Port of Loading (POL) in the calculator.",
  "La tarifa calculada es inválida.": "The calculated freight rate is invalid.",
  "Escribe un nombre de puerto primero.": "Please enter a port name first.",
  "Estrategia aplicada con éxito. Revise los semáforos de riesgo.": "Strategy applied successfully. Check risk status indicators.",
  "✅ Informe preparado y exportado a Data Bridge.": "✅ Report prepared and exported to Data Bridge.",
  "✅ Informe descargado correctamente.": "✅ Report downloaded successfully.",
  "Error: No hay datos seleccionados para exportar": "Error: No data selected for export",
  "Error: El archivo debe ser una lista de buques en formato JSON.": "Error: The file must be a list of vessels in JSON format.",
  "Librería PDF no disponible.": "PDF library not available.",
  "La librería html2pdf.js no está disponible": "html2pdf.js library is not available",
  "Por favor, seleccione o añada al menos un buque en 'Mis Buques' para comparar con el buque activo.": "Please select or add at least one vessel in 'My Vessels' to compare with active vessel.",
  "No se pudieron determinar las coordenadas del POL y POD para limitar el barrido AIS.": "Could not determine POL and POD coordinates to restrict AIS sweep.",
  "No se encontraron buques en tiempo real cerca de las costas de Argelia dentro de 2000 millas náuticas del POL seleccionado.": "No real-time vessels found near Algerian coast within 2000 nautical miles of selected POL.",
  "No se pudo guardar la posición.": "Could not save position.",
  "Error desconocido": "Unknown error",
  "Error al procesar": "Error processing request",
  "Error de conexión": "Connection error",

  // Navigation and header labels (sidebar, header & roles)
  "Mapa": "Map",
  "Calculadora": "Calculator",
  "Dossiers": "Dossiers",
  "Decisiones": "Decisions",
  "Compatibilidad": "Compatibility",
  "Tracking": "Tracking",
  "Densidad": "Density",
  "Editor": "Editor",
  "Auditoría": "Audit",
  "PROYECTOS": "PROJECTS",
  "PORTAL ARMADOR": "SHIPOWNER PORTAL",
  "PORTAL CARGADOR": "CHARTERER PORTAL",
  "Reporte de Mercado": "Market Report",
  "Generar Reporte de Mercado Actual": "Generate Current Market Report",
  "Nueva Estimación": "New Estimation",
  "Informe Master": "Master Report",
  "Generar Informe Master": "Generate Master Report",
  "Estiba & Cargo Plan (H18)": "Stowage & Cargo Plan (H18)",
  "Herramientas Avanzadas": "Advanced Tools",
  "Configuración": "Settings",
  "Utilidades de Sesión": "Session Utilities",
  "Guardar Sesión": "Save Session",
  "Cargar Sesión": "Load Session",
  "Salir": "Exit",
  "Opciones": "Options",
  "Armador": "Shipowner",
  "Fletador": "Charterer",
  "Broker": "Broker",
  "Vista Armador": "Shipowner View",
  "Vista Fletador": "Charterer View",
  "Vista Armador (Shipowner)": "Shipowner View",
  "Vista Fletador (Charterer)": "Charterer View",
  "Buscar buque por IMO o nombre...": "Search vessel by IMO or name...",
  "Buscar buque por nombre o IMO...": "Search vessel by IMO or name...",
  "Buscar buque en base de datos": "Search vessel in database",
  "Buscar buque en Data Bridge / Neon": "Search vessel in Data Bridge / Neon"
};

// Reverse map for EN -> ES
export const MARITIME_ALERT_REVERSE = Object.entries(MARITIME_ALERT_TRANSLATIONS).reduce((acc, [es, en]) => {
  acc[en] = es;
  return acc;
}, {});

// Dynamic pattern matchers with capture groups for English translation
const DYNAMIC_PATTERNS = [
  // Block shipper: ¿Bloquear permanentemente a <name>? ...
  {
    pattern: /^¿Bloquear permanentemente a (.*?)\? Dejarás de ver sus solicitudes actuales y futuras, y este cargador no volverá a recibir cotizaciones tuyas\.$/i,
    translateEn: (m) => `Permanently block ${m[1]}? You will stop seeing their current and future inquiries, and this shipper will no longer receive quotes from you.`,
    translateEs: (m) => `¿Bloquear permanentemente a ${m[1]}? Dejarás de ver sus solicitudes actuales y futuras, y este cargador no volverá a recibir cotizaciones tuyas.`
  },
  {
    pattern: /^Permanently block (.*?)\? You will stop seeing their current and future inquiries, and this shipper will no longer receive quotes from you\.$/i,
    translateEn: (m) => `Permanently block ${m[1]}? You will stop seeing their current and future inquiries, and this shipper will no longer receive quotes from you.`,
    translateEs: (m) => `¿Bloquear permanentemente a ${m[1]}? Dejarás de ver sus solicitudes actuales y futuras, y este cargador no volverá a recibir cotizaciones tuyas.`
  },

  // Delete project: ¿Estás seguro de que deseas eliminar el proyecto "<name>"?
  {
    pattern: /^¿Estás seguro de que deseas eliminar el proyecto "(.*?)"\?$/i,
    translateEn: (m) => `Are you sure you want to delete project "${m[1]}"?`,
    translateEs: (m) => `¿Estás seguro de que deseas eliminar el proyecto "${m[1]}"?`
  },
  {
    pattern: /^Are you sure you want to delete project "(.*?)"\?$/i,
    translateEn: (m) => `Are you sure you want to delete project "${m[1]}"?`,
    translateEs: (m) => `¿Estás seguro de que deseas eliminar el proyecto "${m[1]}"?`
  },

  // Document details: Información del Documento:...
  {
    pattern: /^Información del Documento:\s*\nNombre:\s*([^\n]*)\s*\nFecha:\s*([^\n]*)\s*\nÍtems asociados:\s*([^\n]*)\s*\n\(Nota: Este documento no tiene contenido binario asociado\)\.$/i,
    translateEn: (m) => `Document Information:\nName: ${m[1]}\nDate: ${m[2]}\nAssociated items: ${m[3]}\n(Note: This document has no associated binary content).`,
    translateEs: (m) => `Información del Documento:\nNombre: ${m[1]}\nFecha: ${m[2]}\nÍtems asociados: ${m[3]}\n(Nota: Este documento no tiene contenido binario asociado).`
  },
  {
    pattern: /^Document Information:\s*\nName:\s*([^\n]*)\s*\nDate:\s*([^\n]*)\s*\nAssociated items:\s*([^\n]*)\s*\n\(Note: This document has no associated binary content\)\.$/i,
    translateEn: (m) => `Document Information:\nName: ${m[1]}\nDate: ${m[2]}\nAssociated items: ${m[3]}\n(Note: This document has no associated binary content).`,
    translateEs: (m) => `Información del Documento:\nNombre: ${m[1]}\nFecha: ${m[2]}\nÍtems asociados: ${m[3]}\n(Nota: Este documento no tiene contenido binario asociado).`
  },

  // Terms SHINC / Non-stop laytime notice:
  {
    pattern: /^Atención: El contrato actual opera bajo términos (.*?)\. El tiempo cuenta de forma ininterrumpida y no se pueden deducir fines de semana ni festivos\.$/i,
    translateEn: (m) => `Warning: The current contract operates under ${m[1]} terms. Time counts continuously without deductions for weekends or holidays.`,
    translateEs: (m) => `Atención: El contrato actual opera bajo términos ${m[1]}. El tiempo cuenta de forma ininterrumpida y no se pueden deducir fines de semana ni festivos.`
  },
  {
    pattern: /^Warning: The current contract operates under (.*?) terms\. Time counts continuously without deductions for weekends or holidays\.$/i,
    translateEn: (m) => `Warning: The current contract operates under ${m[1]} terms. Time counts continuously without deductions for weekends or holidays.`,
    translateEs: (m) => `Atención: El contrato actual opera bajo términos ${m[1]}. El tiempo cuenta de forma ininterrumpida y no se pueden deducir fines de semana ni festivos.`
  },

  // Fixture already confirmed dialog in header:
  {
    pattern: /^El expediente (.*?) ya está confirmado en Neon\.\n\n¿Deseas abrir el Tracking \/ Dashboard Ejecutivo & Laytime\? \(Cancelar para ver la Póliza GENCON\)$/i,
    translateEn: (m) => `Fixture ${m[1]} is already confirmed in Neon.\n\nDo you want to open Tracking / Executive Dashboard & Laytime? (Cancel to view GENCON Charter Party)`,
    translateEs: (m) => `El expediente ${m[1]} ya está confirmado en Neon.\n\n¿Deseas abrir el Tracking / Dashboard Ejecutivo & Laytime? (Cancelar para ver la Póliza GENCON)`
  },
  {
    pattern: /^Fixture (.*?) is already confirmed in Neon\.\n\nDo you want to open Tracking \/ Executive Dashboard & Laytime\? \(Cancel to view GENCON Charter Party\)$/i,
    translateEn: (m) => `Fixture ${m[1]} is already confirmed in Neon.\n\nDo you want to open Tracking / Executive Dashboard & Laytime? (Cancel to view GENCON Charter Party)`,
    translateEs: (m) => `El expediente ${m[1]} ya está confirmado en Neon.\n\n¿Deseas abrir el Tracking / Dashboard Ejecutivo & Laytime? (Cancelar para ver la Póliza GENCON)`
  },

  // Contact request sent for vessel owner:
  {
    pattern: /^Solicitud de contacto enviada para el armador de (.*?)$/i,
    translateEn: (m) => `Contact request sent for the owner of ${m[1]}`,
    translateEs: (m) => `Solicitud de contacto enviada para el armador de ${m[1]}`
  },

  // Vessel and route applied:
  {
    pattern: /^Buque (.*?) y ruta aplicados correctamente al estimador\.$/i,
    translateEn: (m) => `Vessel ${m[1]} and route applied successfully to estimator.`,
    translateEs: (m) => `Buque ${m[1]} y ruta aplicados correctamente al estimador.`
  },

  // No vessel found:
  {
    pattern: /^No se encontró ningún buque con el nombre o IMO "(.*?)"\.$/i,
    translateEn: (m) => `No vessel found with name or IMO "${m[1]}".`,
    translateEs: (m) => `No se encontró ningún buque con el nombre o IMO "${m[1]}".`
  },

  // Vessel distance from POL:
  {
    pattern: /^El buque encontrado se encuentra a (.*?) millas náuticas del POL, lo cual supera el límite máximo permitido de (.*?) millas náuticas\.$/i,
    translateEn: (m) => `The vessel found is located ${m[1]} nautical miles from POL, exceeding the maximum allowed limit of ${m[2]} nautical miles.`,
    translateEs: (m) => `El buque encontrado se encuentra a ${m[1]} millas náuticas del POL, lo cual supera el límite máximo permitido de ${m[2]} millas náuticas.`
  },

  // Mandatory modules validation alert:
  {
    pattern: /^⚠️ Validación necesaria: Por favor, completa los siguientes módulos obligatorios antes de generar el informe:\n\n- ([\s\S]*)$/i,
    translateEn: (m) => `⚠️ Required validation: Please complete the following mandatory modules before generating the report:\n\n- ${m[1]}`,
    translateEs: (m) => `⚠️ Validación necesaria: Por favor, completa los siguientes módulos obligatorios antes de generar el informe:\n\n- ${m[1]}`
  },

  // Data Bridge master report error:
  {
    pattern: /^No se pudo generar el Informe Master con Data Bridge:\n\n([\s\S]*)$/i,
    translateEn: (m) => `Could not generate Master Report with Data Bridge:\n\n${m[1]}`,
    translateEs: (m) => `No se pudo generar el Informe Master con Data Bridge:\n\n${m[1]}`
  },

  // Kill-switch active:
  {
    pattern: /^Kill-switch activo:\n- ([\s\S]*)$/i,
    translateEn: (m) => `Active kill-switch:\n- ${m[1]}`,
    translateEs: (m) => `Kill-switch activo:\n- ${m[1]}`
  },

  // JSON error alerts:
  {
    pattern: /^Error en JSON de buques guardados:\n([\s\S]*)$/i,
    translateEn: (m) => `Error in saved vessels JSON:\n${m[1]}`,
    translateEs: (m) => `Error en JSON de buques guardados:\n${m[1]}`
  },
  {
    pattern: /^Error en JSON de buque del estimador:\n([\s\S]*)$/i,
    translateEn: (m) => `Error in estimator vessel JSON:\n${m[1]}`,
    translateEs: (m) => `Error en JSON de buque del estimador:\n${m[1]}`
  }
];

// Common prefix translations (e.g. error messages with dynamically appended errors)
const PREFIX_TRANSLATIONS = [
  { es: "Error: ", en: "Error: " },
  { es: "Error al actualizar posición: ", en: "Error updating position: " },
  { es: "Error en decisión: ", en: "Decision error: " },
  { es: "Error en cálculo con Cerebro.ia: ", en: "Calculation error with Cerebro.ia: " },
  { es: "Error al adjuntar la prueba documental: ", en: "Error attaching documentary proof: " },
  { es: "Error al leer o procesar el archivo JSON: ", en: "Error reading or processing JSON file: " },
  { es: "Error al ejecutar la comparativa de buques: ", en: "Error running vessel comparison: " },
  { es: "Error al aplicar especificaciones del buque: ", en: "Error applying vessel specifications: " },
  { es: "Error al generar el reporte: ", en: "Error generating report: " },
  { es: "⚠️ Error en Data Bridge (HTTP ", en: "⚠️ Data Bridge error (HTTP " },
  { es: "⚠️ Error al transmitir a Data Bridge: ", en: "⚠️ Error transmitting to Data Bridge: " }
];

/**
 * Reads the active maritime language from window, document or localStorage.
 * Normalized to strictly 'en', 'fr' or 'es' (default: 'es').
 */
export function getActiveLanguage() {
  try {
    if (typeof window !== 'undefined' && window.location?.search) {
      const urlParams = new URLSearchParams(window.location.search);
      const urlLang = urlParams.get('lang')?.toLowerCase()?.trim();
      if (urlLang) {
        if (urlLang.startsWith('en')) return 'en';
        if (urlLang.startsWith('fr')) return 'fr';
        if (urlLang.startsWith('es')) return 'es';
      }
    }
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
        if (l === 'auto' && typeof navigator !== 'undefined' && navigator.language) {
          const nl = navigator.language.toLowerCase();
          if (nl.startsWith('en')) return 'en';
          if (nl.startsWith('fr')) return 'fr';
          return 'es';
        }
        if (l.startsWith('en')) return 'en';
        if (l.startsWith('fr')) return 'fr';
        if (l.startsWith('es')) return 'es';
      }
    }
    if (typeof document !== 'undefined') {
      const sel = document.getElementById('language-selector');
      if (sel && sel.value) {
        const l = String(sel.value).toLowerCase().trim();
        if (l.startsWith('en')) return 'en';
        if (l.startsWith('fr')) return 'fr';
        if (l.startsWith('es')) return 'es';
      }
    }
  } catch (_) {}
  return 'es';
}

export const getActiveMaritimeLang = getActiveLanguage;

/**
 * Translates a maritime alert/confirm message to English or returns Spanish intact.
 * Guaranteed backward compatibility: if not recognized, returns original message or fallback.
 */
export function translateMaritimeMessage(msg, lang) {
  if (msg === null || msg === undefined) return '';
  const strMsg = typeof msg === 'string' ? msg : String(msg);
  if (!strMsg) return '';

  const targetLang = (lang && typeof lang === 'string')
    ? (lang.toLowerCase().startsWith('en') ? 'en' : 'es')
    : getActiveLanguage();

  if (targetLang === 'es') {
    // If message is in reverse map (English -> Spanish), return Spanish
    if (MARITIME_ALERT_REVERSE[strMsg]) {
      return MARITIME_ALERT_REVERSE[strMsg];
    }
    // Check dynamic patterns in reverse
    for (const rule of DYNAMIC_PATTERNS) {
      const m = strMsg.match(rule.pattern);
      if (m && typeof rule.translateEs === 'function') {
        return rule.translateEs(m);
      }
    }
    return strMsg;
  }

  // targetLang === 'en'
  // 1. Direct dictionary match
  if (MARITIME_ALERT_TRANSLATIONS[strMsg]) {
    return MARITIME_ALERT_TRANSLATIONS[strMsg];
  }

  // 2. Check dynamic patterns
  for (const rule of DYNAMIC_PATTERNS) {
    const m = strMsg.match(rule.pattern);
    if (m && typeof rule.translateEn === 'function') {
      return rule.translateEn(m);
    }
  }

  // 3. Prefix matching for error / status strings with dynamic suffixes
  for (const p of PREFIX_TRANSLATIONS) {
    if (strMsg.startsWith(p.es)) {
      const suffix = strMsg.slice(p.es.length);
      const translatedSuffix = MARITIME_ALERT_TRANSLATIONS[suffix] || suffix;
      return p.en + translatedSuffix;
    }
  }

  // 4. Fallback: return original text
  return strMsg;
}

import { notifyApp, confirmApp, classifyAlertMessage } from './appNotifier.mjs';

/**
 * Maritime alert wrapper. Safe in browser and headless / SSR test environments.
 */
export function getMaritimeApiHeaders(additionalHeaders = {}) {
  const lang = getActiveLanguage();
  return {
    'Accept-Language': lang,
    'x-lang': lang,
    ...(additionalHeaders || {}),
  };
}

export function maritimeAlert(msg, fallback) {
  const effectiveMsg = msg != null ? msg : fallback;
  const translated = translateMaritimeMessage(effectiveMsg, getActiveLanguage()) || (fallback != null ? String(fallback) : String(effectiveMsg || ''));
  const type = classifyAlertMessage(translated);
  notifyApp({
    type,
    message: translated,
    title:
      type === 'error'
        ? 'Error'
        : type === 'warning'
        ? 'Aviso'
        : type === 'success'
        ? 'Éxito'
        : 'Notificación'
  });
  return translated;
}

/**
 * Maritime confirm wrapper. Safe in browser and headless / SSR test environments.
 * Supports string prompt, fallback string, or options object.
 */
export function maritimeConfirm(msg, fallbackOrOpts) {
  let options = {};
  let effectiveMsg = msg;
  let fallback = null;

  if (typeof msg === 'object' && msg !== null) {
    options = msg;
    effectiveMsg = options.message;
  } else if (typeof fallbackOrOpts === 'object' && fallbackOrOpts !== null) {
    options = fallbackOrOpts;
  } else if (typeof fallbackOrOpts === 'string') {
    fallback = fallbackOrOpts;
  }

  const effectiveText = effectiveMsg != null ? effectiveMsg : fallback;
  const translated = translateMaritimeMessage(effectiveText, getActiveLanguage()) || (fallback != null ? String(fallback) : String(effectiveText || ''));

  // Check explicit variant/type first
  const isExplicitDanger = options.variant === 'danger' || options.type === 'danger' || options.type === 'error';
  const isExplicitSuccess = options.variant === 'success' || options.type === 'success';

  // Check if text is truly destructive (excluding positive unlock/unblock/acceptance terms)
  const hasPositiveTerms = /(desbloquear|unblock|unlock|aceptar|aceptaci[oó]n|accept|approval|aprobar|autorizar|revelar)/i.test(translated);
  const hasDestructiveTerms = /(?<!des)bloquear|\b(eliminar|borrar|descartar)\b|(?<!un)block|\b(delete|remove|discard)\b/i.test(translated);

  const isDanger = isExplicitDanger || (!options.variant && !hasPositiveTerms && hasDestructiveTerms);
  const isSuccess = isExplicitSuccess || (!options.variant && !isDanger && hasPositiveTerms);

  const variant = options.variant || (isDanger ? 'danger' : isSuccess ? 'success' : 'primary');
  const defaultTitle = isDanger ? 'Confirmar acción' : isSuccess ? 'Confirmar aceptación' : 'Confirmación requerida';
  const defaultConfirmText = isDanger ? 'Eliminar' : isSuccess ? 'Confirmar aceptación' : 'Confirmar';

  return confirmApp({
    title: options.title || defaultTitle,
    message: translated,
    confirmText: options.confirmText || defaultConfirmText,
    cancelText: options.cancelText || 'Cancelar',
    variant,
    ...options
  });
}

// Global exposure
if (typeof window !== 'undefined') {
  window.getActiveLanguage = getActiveLanguage;
  window.getActiveMaritimeLang = getActiveLanguage;
  window.getMaritimeApiHeaders = getMaritimeApiHeaders;
  window.translateMaritimeMessage = translateMaritimeMessage;
  window.maritimeAlert = maritimeAlert;
  window.maritimeConfirm = maritimeConfirm;
}

if (typeof globalThis !== 'undefined') {
  globalThis.getActiveLanguage = getActiveLanguage;
  globalThis.getActiveMaritimeLang = getActiveLanguage;
  globalThis.getMaritimeApiHeaders = getMaritimeApiHeaders;
  globalThis.translateMaritimeMessage = translateMaritimeMessage;
  globalThis.maritimeAlert = maritimeAlert;
  globalThis.maritimeConfirm = maritimeConfirm;
}

export default {
  getActiveLanguage,
  getActiveMaritimeLang,
  getMaritimeApiHeaders,
  translateMaritimeMessage,
  maritimeAlert,
  maritimeConfirm,
  MARITIME_ALERT_TRANSLATIONS
};
