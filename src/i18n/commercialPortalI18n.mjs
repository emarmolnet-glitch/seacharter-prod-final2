/**
 * Commercial Portals Maritime i18n Dictionary & Helper
 * SeaCharter Core PRO - Phase 3 i18n
 * Supports OwnerPortalWorkspace, ShipperPortalWorkspace,
 * ShipperKycOnboardingModal and OwnerChartererTrustBadge.
 */

import React, { useState, useEffect, useCallback } from 'react';
import { getActiveLanguage as getBaseActiveLanguage } from '../utils/maritimeDialogs.mjs';
import { EN_DICT } from './enDict.mjs';
import { FR_DICT } from './frDict.mjs';
import { SUPPLEMENTAL_FR_DICT, DYNAMIC_FR_PATTERNS } from './frRuntimeData.mjs';

export function getActiveLanguage() {
  if (typeof getBaseActiveLanguage === 'function') {
    try {
      const base = getBaseActiveLanguage();
      if (base) {
        const l = String(base).toLowerCase().trim();
        if (l.startsWith('en')) return 'en';
        if (l.startsWith('fr')) return 'fr';
        if (l.startsWith('es')) return 'es';
      }
    } catch (_) {}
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
      if (l.startsWith('en')) return 'en';
      if (l.startsWith('fr')) return 'fr';
      if (l.startsWith('es')) return 'es';
    }
  }
  return 'es';
}

export function getMaritimeApiHeaders(additionalHeaders = {}) {
  const lang = getActiveLanguage();
  return {
    'Accept-Language': lang,
    'x-lang': lang,
    ...(additionalHeaders || {}),
  };
}

export const COMMERCIAL_PORTAL_TRANSLATIONS = {
  // --- Post-Fixture Laytime & SOF (Phase 4B-1) ---
  "Motor Post-Fixture · NOR & Laytime": "Post-Fixture Engine · NOR & Laytime",
  "Post-Fixture · NOR/SOF": "Post-Fixture · NOR/SOF",
  "📋 Post-Fixture · NOR, SOF & Laytime": "📋 Post-Fixture · NOR, SOF & Laytime",
  "Vista Ejecutiva": "Executive View",
  "Vista Compacta": "Compact View",
  "Exportar Laytime PDF": "Export Laytime PDF",
  "📊 Vista Ejecutiva": "📊 Executive View",
  "◧ Vista Compacta": "◧ Compact View",
  "🖨️ Exportar Laytime PDF": "🖨️ Export Laytime PDF",
  "Dashboard & Plancha": "Dashboard & Laytime",
  "Error al cargar expediente Post-Fixture": "Error loading Post-Fixture dossier",
  "Términos C/P y NOR guardados exitosamente": "C/P terms and NOR saved successfully",
  "Error al guardar términos": "Error saving terms",
  "Indique al menos la fecha de inicio del evento": "Please indicate at least the event start date",
  "Entrada SOF": "SOF Entry",
  "Evento SOF registrado exitosamente": "SOF event recorded successfully",
  "Error al registrar evento SOF": "Error recording SOF event",
  "Evento SOF eliminado": "SOF event deleted",
  "Error al eliminar evento SOF": "Error deleting SOF event",
  "Estado actualizado a": "Status updated to",
  "Error al actualizar estado": "Error updating status",
  "Tiempo Permitido": "Allowed Time",
  "Tiempo Usado": "Used Time",
  "Tiempo Excluido": "Excluded Time",
  "Saldo Final": "Final Balance",
  "Descripción / Evento SOF": "Description / SOF Event",
  "Inicio": "Start",
  "Fin": "End",
  "Bruto": "Gross",
  "Computable": "Counted",
  "Acumulado": "Accumulated",
  "Buque": "Vessel",
  "Carga": "Load",
  "Descarga": "Discharge",
  "1. NOR & Términos C/P": "1. NOR & C/P Terms",
  "2. Statement of Facts (SOF)": "2. Statement of Facts (SOF)",
  "3. Liquidación Laytime": "3. Laytime Settlement",
  "Notice of Readiness (NOR) en Puerto": "Notice of Readiness (NOR) in Port",
  "NOR Tendered / Entregada": "NOR Tendered",
  "NOR Accepted / Aceptada": "NOR Accepted",
  "Turn Time (Horas pre-plancha)": "Turn Time (Pre-laytime hours)",
  "Parámetros de Plancha (Charter Party Terms)": "Laytime Parameters (Charter Party Terms)",
  "Cantidad Carga (MT)": "Cargo Quantity (MT)",
  "Ritmo Carga/Descarga (MT/Día)": "Load/Discharge Rate (MT/Day)",
  "Horas Permitidas (Override)": "Allowed Hours (Override)",
  "Opcional (fija horas)": "Optional (fixed hours)",
  "Cláusula de Plancha": "Laytime Clause",
  "Tarifa Demurrage ($ USD/Día)": "Demurrage Rate ($ USD/Day)",
  "Tarifa Despatch ($ USD/Día)": "Despatch Rate ($ USD/Day)",
  "Once on Demurrage, Always on Demurrage": "Once on Demurrage, Always on Demurrage",
  "Al vencer la plancha permitida, todo el tiempo posterior computa al 100%": "Once allowed laytime expires, all subsequent time counts at 100%",
  "Notas Adicionales / Cláusulas Particulares": "Additional Notes / Special Clauses",
  "Observaciones del Charter Party...": "Charter Party remarks...",
  "Plancha total permitida calculada": "Total allowed laytime calculated",
  "Guardando...": "Saving...",
  "Guardar Términos & NOR": "Save Terms & NOR",
  "Añadir Evento al Statement of Facts": "Add Event to Statement of Facts",
  "Presets Rápidos de Operación": "Quick Operation Presets",
  "Inicio Operaciones (100%)": "Commence Operations (100%)",
  "Lluvia / Mal Tiempo (0%)": "Rain / Bad Weather (0%)",
  "Avería Grúa / Terminal (0%)": "Crane / Terminal Breakdown (0%)",
  "Fin de Semana / Festivo (0%)": "Weekend / Holiday (0%)",
  "Media Plancha (50%)": "Half Laytime (50%)",
  "Fin Operaciones (0%)": "Complete Operations (0%)",
  "Descripción / Rótulo del Evento": "Description / Event Label",
  "ej. Inicio de carga bodega 1, Lluvia intensa...": "e.g. Loading started hold 1, Heavy rain...",
  "Factor de Cómputo": "Count Factor",
  "Computa Plancha Completa": "Full Laytime Counts",
  "Media Plancha / Operación Parcial": "Half Laytime / Partial Operation",
  "Excluido de Plancha / Stop": "Excluded from Laytime / Stop",
  "Fecha & Hora Inicio": "Start Date & Time",
  "Fecha & Hora Fin (o hito puntual)": "End Date & Time (or single milestone)",
  "Observaciones / Log del Capitán o Agente": "Remarks / Master or Agent Log",
  "Causa de parada, escotillas cerradas, etc.": "Stoppage reason, hatches closed, etc.",
  "Añadiendo...": "Adding...",
  "Registrar en SOF": "Record in SOF",
  "Eventos Registrados en SOF": "Events Recorded in SOF",
  "No hay eventos registrados en este SOF todavía. Utilice el formulario superior para añadir hitos e intervalos.": "No events recorded in this SOF yet. Use the form above to add milestones and intervals.",
  "Evento / Hito": "Event / Milestone",
  "Duración": "Duration",
  "Cómputo": "Count",
  "Eliminar Evento": "Delete Event",
  "Liquidación Demurrage a favor del Armador": "Demurrage Settlement in favor of Shipowner",
  "Liquidación Despatch a favor del Fletador": "Despatch Settlement in favor of Charterer",
  "Plancha Equilibrada (Even)": "Balanced Laytime (Even)",
  "días computables": "countable days",
  "día": "day",
  "Imprimir Laytime Statement": "Print Laytime Statement",
  "Estado del Expediente Post-Fixture": "Post-Fixture Dossier Status",
  "Comparta el cálculo y acuerde la liquidación final entre partes.": "Share calculation and agree final settlement between parties.",
  "Borrador (Open)": "Draft (Open)",
  "Enviado a Partes (Submitted)": "Sent to Parties (Submitted)",
  "Conforme / Liquidado (Agreed)": "Agreed / Settled (Agreed)",
  "Desglose Cronológico de Plancha Acumulada": "Chronological Breakdown of Accumulated Laytime",
  // =========================================================================
  // 1. OWNER PORTAL WORKSPACE (OwnerPortalWorkspace.jsx)
  // =========================================================================
  // Header, titles & tabs
  "Portal del Armador": "Shipowner Portal",
  "Torre de Control": "Control Tower",
  "Consultas & Vetting": "Inquiries & Vetting",
  "Estimador & Viajes": "Estimator & Voyages",
  "SOLICITUDES DE CARGA & VETTING MADRE": "CARGO INQUIRIES & MADRE VETTING",
  "Solicitudes de Carga & Vetting MADRE": "Cargo Inquiries & MADRE Vetting",
  "🛡️ Solicitudes de Carga & Vetting MADRE": "🛡️ Cargo Inquiries & MADRE Vetting",
  "Consultas comerciales recibidas de fletadores internacionales. Cada solicitud incluye un informe de Due Diligence automatizado.": "Commercial inquiries received from international charterers. Each inquiry includes an automated Due Diligence report.",
  "+ Alta KYC Cargador / Nueva Carga": "+ Charterer KYC Onboarding / New Cargo",
  "🛡️ + Alta KYC Cargador / Nueva Carga": "🛡️ + Charterer KYC Onboarding / New Cargo",
  "Suscripción Activa": "Active Subscription",
  "Trial Vigente": "Active Trial",
  "Sesión activa": "Active session",
  "Sin sesión activa": "No active session",

  // Filters
  "Todas": "All",
  "Pendientes": "Pending",
  "Cotizadas": "Quoted",
  "Cotizada": "Quoted",
  "Cotizada por Armador": "Quoted by Owner",
  "COTIZADA": "QUOTED",
  "COTIZADA POR ARMADOR": "QUOTED BY OWNER",
  "PENDIENTE": "PENDING",
  "ACEPTADA": "ACCEPTED",
  "Rechazadas": "Rejected",
  "Bloqueados": "Blocked",
  "No hay consultas de carga en esta bandeja.": "There are no cargo inquiries in this inbox.",

  // Inquiry card header & roles
  "Fletador Solicitante": "Charterer / Applicant",
  "Cargador Bloqueado": "Blocked Charterer",
  "Carga Activa Verificada": "Verified Active Cargo",
  "Carga Activa Verificada ·": "Verified Active Cargo ·",
  "Principal Directo": "Direct Principal",
  "Broker con Mandato": "Mandated Broker",
  "Carga Activa Verificada · Principal Directo": "Verified Active Cargo · Direct Principal",
  "Carga Activa Verificada · Broker con Mandato": "Verified Active Cargo · Mandated Broker",
  "ALARMA: PUBLICACIÓN SIN VERIFICAR — Sin prueba de Principal ni mandato de Broker. Riesgo de tanteo de precio.": "ALARM: UNVERIFIED POSTING — No Principal proof or Broker mandate attached. Price-fishing risk.",
  "Carga de Cargador Verificado en SeaCharter · Canalizada por Bróker (Doble Ciego)": "Cargo from SeaCharter Verified Shipper · Channeled by Broker (Double-Blind)",
  "✓ Bróker con Licencia SeaCharter · Carga de Cargador Verificado en Plataforma (Doble Ciego)": "✓ SeaCharter Licensed Broker · Cargo from Verified Platform Shipper (Double-Blind)",
  "✓ Bróker con Licencia Verificado · Mandato Custodiado en Bóveda Zero-Leak": "✓ Verified Licensed Broker · Custodied Mandate in Zero-Leak Vault",
  "Bróker con Licencia Verificado · Orden en Sondeo (Sin mandato adjunto)": "Verified Licensed Broker · Market Inquiry Order (No mandate attached)",
  "Carga de Cargador Verificado en SeaCharter ·": "Cargo from SeaCharter Verified Shipper ·",
  "Pendiente de cotización del Armador": "Pending Shipowner Quotation",
  "Pendiente de Cotización del Armador": "Pending Shipowner Quotation",
  "Solicitud recibida. Remite tu cotización o propuesta comercial para activar la tramitación del Fixture Recap con el Bróker.": "Inquiry received. Submit your quotation or commercial proposal to activate Fixture Recap processing with the Broker.",

  // Inquiry cargo specs & operational parameters
  "Mercancía & Volumen": "Cargo & Volume",
  "Ruta POL ➔ POD": "Route POL ➔ POD",
  "Condiciones:": "Terms:",
  "Buque solicitado:": "Requested vessel:",
  "Flota Armador": "Owner Fleet",
  "Laycan:": "Laycan:",
  "Inmediato": "Prompt",
  "Abierto": "Open",

  // Estimation summary & actions
  "🧠 Estimación Cerebro.ia:": "🧠 Cerebro.ia Estimation:",
  "TCE Proyectado": "Projected TCE",
  "Plancha Laytime": "Laytime Allowance",
  "Ver Resultado Completo": "View Full Result",
  "Ver Resultado y Ofertar": "View Result & Quote",
  "Ver Resultado de Estimación": "View Estimation Result",
  "Modo Técnico ➔": "Technical Mode ➔",
  "Ver Informe Vetting": "View Vetting Report",
  "Bloquear cargador": "Block charterer",
  "Desbloquear": "Unblock",
  "Calcular con Cerebro.ia": "Estimate with Cerebro.ia",
  "Recalcular con Cerebro.ia": "Re-estimate with Cerebro.ia",
  "Calculando viaje con Cerebro.ia...": "Calculating voyage with Cerebro.ia...",
  "Calculando viaje con Cerebro.ia (puede demorar hasta 28s)...": "Calculating voyage with Cerebro.ia (may take up to 28s)...",
  "Rechazar": "Reject",
  "✕ Rechazar": "✕ Reject",
  "Decisión procesada": "Decision processed",

  // Owner Portal Side Panels (UPPERCASE)
  "CONTROL DE CARGAS REALES": "CONTROL OF REAL CARGOES",
  "CADA SOLICITUD INDICA SI EL CARGADOR ES PRINCIPAL DIRECTO O BROKER CON MANDATO Y SI HA ADJUNTADO PRUEBA DOCUMENTAL.": "EACH INQUIRY INDICATES WHETHER THE CHARTERER IS A DIRECT PRINCIPAL OR A MANDATED BROKER AND WHETHER DOCUMENTARY PROOF HAS BEEN ATTACHED.",
  "LAS PUBLICACIONES SIN RESPALDO ENTRAN SEÑALADAS CON ALARMA DE PUBLICACIÓN SIN VERIFICAR.": "UNSUPPORTED POSTINGS ARE FLAGGED WITH AN UNVERIFIED POSTING ALARM.",
  "PROTECCIÓN FRENTE A TANTEOS DE PRECIO": "PROTECTION AGAINST RATE FISHING",
  "PUEDES BLOQUEAR DE FORMA PERMANENTE A CUALQUIER CARGADOR SIN PRUEBA O REINCIDENTE PARA NO VOLVER A VER SUS SOLICITUDES.": "YOU CAN PERMANENTLY BLOCK ANY UNVERIFIED OR REPEAT CHARTERER TO NEVER SEE THEIR INQUIRIES AGAIN.",
  "TUS COSTES INTERNOS, OPEX, BREAK-EVEN Y COTIZACIONES OPERAN BAJO AISLAMIENTO ESTRICTO DE CUENTA.": "YOUR INTERNAL COSTS, OPEX, BREAK-EVEN AND QUOTES OPERATE UNDER STRICT ACCOUNT ISOLATION.",

  // Voyages tab
  "Expedientes de Viajes & Seguimiento de Plancha": "Voyage Dossiers & Laytime Tracking",
  "⏱️ Expedientes de Viajes & Seguimiento de Plancha": "⏱️ Voyage Dossiers & Laytime Tracking",
  "➕ Abrir Estimador TCE": "➕ Open TCE Estimator",

  // Radar POL & Armadores (Owner Portal)
  "Radar POL · Armadores": "POL Radar · Owners",
  "Radar POL - Armadores": "POL Radar - Owners",
  "Mi Flota": "My Fleet",
  "Radar POL:": "POL Radar:",
  "Radar POL: ": "POL Radar: ",
  "Radar GIS Armador:": "Owner GIS Radar:",
  "Portal": "Portal",
  "CRM Email": "CRM Email",
  "Sin Email": "No Email",
  "Sin Vincular": "Unlinked",
  "Lastre": "Ballast",
  "Fondeados": "Anchored",
  "Fondeado": "Anchored",
  "buques candidatos": "candidate vessels",
  "Puerto de Carga (POL) Objetivo": "Target Load Port (POL)",
  "Radio de Proximidad": "Proximity Radius",
  "Calado Máx (m)": "Max Draft (m)",
  "Solo fondeados": "Anchored only",
  "Solo en lastre": "Ballast only",
  "Actualizar Radar POL": "Refresh POL Radar",
  "Explorando AIS & Armadores...": "Scanning AIS & Owners...",
  "Calculando distancias y lastres al POL...": "Calculating distances and ballast to POL...",
  "No se detectaron buques en": "No vessels detected within",
  "Pruebe a ampliar el radio a 600 o 1000 NM, o cambiar los filtros de DWT.": "Try increasing radius to 600 or 1000 NM, or adjusting DWT filters.",
  "Buscar puerto POL (ej: Algeciras, Rotterdam)...": "Search POL port (e.g. Algeciras, Rotterdam)...",
  "Buscar otro puerto...": "Search another port...",
  "DISTANCIA POL": "DISTANCE TO POL",
  "Distancia POL": "Distance to POL",
  "LASTRE ESTIMADO": "EST. BALLAST",
  "Lastre Estimado": "Est. Ballast",
  "días": "days",
  "CALADO ACTUAL": "CURRENT DRAFT",
  "Calado Actual": "Current Draft",
  "Máx": "Max",
  "ARMADOR / GESTOR": "OWNER / MANAGER",
  "Armador / Gestor": "Owner / Manager",
  "Sin registrar": "Unregistered",
  "Pabellón": "Flag",
  "Destino AIS": "AIS Destination",
  "Destino AIS:": "AIS Destination:",
  "Estado": "Status",
  "Estado:": "Status:",
  "ARMADOR EN PORTAL": "PORTAL OWNER",
  "● ARMADOR EN PORTAL": "● PORTAL OWNER",
  "● ARMADOR CON PORTAL": "● PORTAL OWNER",
  "CRM CON EMAIL": "CRM EMAIL READY",
  "● CRM CON EMAIL": "● CRM EMAIL READY",
  "● CRM CON EMAIL DIRECTO": "● CRM EMAIL DIRECT",
  "CRM SIN EMAIL": "CRM NO EMAIL",
  "▲ CRM SIN EMAIL": "▲ CRM NO EMAIL",
  "SIN VINCULAR": "UNLINKED",
  "○ SIN VINCULAR": "○ UNLINKED",
  "⚓ Fondeado": "⚓ Anchored",
  "📦 En lastre (est. AIS)": "📦 In Ballast (AIS est.)",
  "⚖ Carga parcial (est.)": "⚖ Partial Load (est.)",
  "🚢 Cargado (est. AIS)": "🚢 Laden (AIS est.)",
  "En rada (posible descarga)": "At anchorage (discharging)",
  "· En rada (posible descarga)": "· At anchorage (discharging)",
  "· En rada": "· At anchorage",
  "Ver en Globo": "Focus on Globe",
  "Avisar Armador (Email)": "Email Owner",
  "Avisar Armador (Portal)": "Notify Owner (Portal)",
  "Datos de Contacto": "Contact Details",
  "AVISO DE CARGA / DISPONIBILIDAD A ARMADOR": "CARGO / AVAILABILITY INQUIRY TO OWNER",
  "Aviso de Carga / Disponibilidad a Armador": "Cargo / Availability Inquiry to Owner",
  "Proximidad al POL": "Proximity to POL",
  "Proximidad al POL:": "Proximity to POL:",
  "Calado": "Draft",
  "Calado:": "Draft:",
  "Velocidad": "Speed",
  "Velocidad:": "Speed:",
  "ARMADOR / GESTOR REGISTRADO": "REGISTERED OWNER / MANAGER",
  "Armador / Gestor Registrado": "Registered Owner / Manager",
  "Sin armador registrado": "Unregistered owner",
  "No registrado": "Not registered",
  "PLANTILLA DE CONSULTA RÁPIDA": "QUICK INQUIRY TEMPLATE",
  "Plantilla de Consulta Rápida": "Quick Inquiry Template",
  "Copiar Plantilla": "Copy Template",
  "✓ Copiado al portapapeles": "✓ Copied to clipboard",
  "Enviar WhatsApp": "Send WhatsApp",
  "Abrir en Cliente de Correo": "Open Email Client",
  "Cerrar": "Close",
  "Prompt en POL": "Prompt at POL",
  "Zona / Lastre": "Zone / Ballast",
  "cerca de": "near",

  // Broker Desk POL Radar
  "Radar POL · Buques Próximos": "POL Radar · Nearby Vessels",
  "Detección AIS de buques abiertos y en lastre alrededor del puerto de carga con contacto de armador": "AIS detection of open and ballast vessels around load port with shipowner contact",
  "Escanear Radar": "Scan Radar",
  "Cargando radar...": "Loading radar...",
  "Puerto de Carga (POL)": "Port of Loading (POL)",
  "Buscar puerto o UNLOCODE...": "Search port or UNLOCODE...",
  "Radio (NM)": "Radius (NM)",
  "DWT Mínimo": "Minimum DWT",
  "DWT Máximo": "Maximum DWT",
  "Total Candidatos": "Total Candidates",
  "Portal Armador": "Shipowner Portal",
  "Con Email CRM": "With CRM Email",
  "Candidatos Detectados:": "Detected Candidates:",
  "Filtrar por buque, IMO o armador...": "Filter by vessel, IMO or owner...",
  "Selecciona un puerto para iniciar el barrido": "Select a port to start the radar scan",
  "Sin candidatos encontrados en este radio": "No candidates found within this radius",
  "Ajusta el radio de búsqueda o los márgenes de DWT para ampliar la detección de buques en lastre.": "Adjust search radius or DWT margins to expand detection of vessels in ballast.",
  "Buque / IMO": "Vessel / IMO",
  "DWT / Calado": "DWT / Draft",
  "Distancia / Días": "Distance / Days",
  "Estado AIS": "AIS Status",
  "Contacto": "Contact",
  "En navegación": "Underway",
  "Copiar email": "Copy email",
  "Pestaña de Trabajo 3: Radar POL (Búsqueda AIS de Buques Próximos)": "Work Tab 3: POL Radar (AIS Search for Nearby Vessels)",

  // Compatibilidad & Radar POL Unification
  "Radar POL · Búsqueda Directa AIS & Proximidad": "POL Radar · Direct AIS & Proximity Search",
  "Zero-Leak Activo": "Zero-Leak Active",
  "Exploración de buques candidatos abiertos y en lastre con identidad y contactos protegidos": "Screening open and ballast candidate vessels with protected identity and contacts",
  "Exploración en tiempo real de buques próximos al POL con armador, gestor y contacto directo": "Real-time screening of vessels near POL with owner, manager and direct contact",
  "Escanear Radar POL": "Scan POL Radar",
  "Escaneando...": "Scanning...",
  "Disponible vía SeaCharter": "Available via SeaCharter",
  "Invitar a cotizar vía SeaCharter": "Invite to quote via SeaCharter",
  "Identidad protegida · Zero-Leak": "Protected identity · Zero-Leak",
  "Cruzar en Compatibilidad & Radar POL": "Cross in Compatibility & POL Radar",
  "Cruzar carga activa en Compatibilidad y Radar POL": "Cross active cargo in Compatibility and POL Radar",
  "Sin email registrado": "No registered email",
  "Armador Registrado": "Registered Shipowner",
  "Factor de Estiba & Dimensiones": "Stowage Factor & Dimensions",
  "Solicitud de cotización iniciada vía SeaCharter. La identidad del armador se revelará al recibir la oferta.": "Quote request initiated via SeaCharter. The shipowner identity will be revealed upon receiving the offer.",

  // =========================================================================
  // 2. SHIPPER PORTAL WORKSPACE (ShipperPortalWorkspace.jsx)
  // =========================================================================
  "Portal del Cargador & Fletador": "Charterer & Shipper Portal",
  "Cargador Básico (60€)": "Basic Charterer (60€)",
  "Cargador PRO (350€)": "Charterer PRO (350€)",
  "Nivel 2": "Level 2",
  "Nivel 1": "Level 1",
  "Mis Cargas & Respuestas": "My Cargoes & Quotes",
  "📦 Mis Cargas & Respuestas": "📦 My Cargoes & Quotes",
  "Mi Expediente KYC": "My KYC Dossier",
  "🛡️ Mi Expediente KYC": "🛡️ My KYC Dossier",
  "+ Publicar Nueva Carga": "+ Post New Cargo",
  "← Volver a Mis Cargas": "← Back to My Cargoes",

  // KPIs
  "Cargas Publicadas": "Posted Cargoes",
  "Total histórico de requerimientos": "All-time cargo requirements",
  "Esperando Oferta": "Awaiting Offers",
  "Activas en la bandeja de armadores": "Active in shipowners' inbox",
  "Cotizaciones Recibidas": "Quotes Received",
  "Ofertas de flete remitidas por armadores": "Freight quotes submitted by owners",
  "Actualizar": "Refresh",

  // Cards
  "Requerimiento de Carga": "Cargo Requirement",
  "Sin verificar · Riesgo de bloqueo": "Unverified · Blocking risk",
  "Adjuntar prueba": "Attach proof",
  "Carga Activa": "Active Cargo",
  "Carga Inactiva": "Inactive Cargo",
  "Carga Activa · Prueba Adjunta": "Active Cargo · Proof Attached",
  "Oferta Formal del Armador": "Formal Shipowner Offer",
  "Oferta Ciega de Bróker Verificado": "Verified Broker Blind Offer",
  "Origen: Bróker Verificado": "Source: Verified Broker",
  "Flete Ofertado:": "Offered Freight:",
  "Flete N/D": "Freight N/A",
  "TCE Estimado Armador:": "Estimated Owner TCE:",
  "Observaciones / Estipulaciones:": "Remarks / Stipulations:",
  "Buque asignado:": "Nominated vessel:",
  "Cotizado:": "Quoted:",
  "Activa en la bolsa de armadores": "Active on shipowner exchange",
  "Activa en la mesa de brókers verificados": "Active on verified broker desk",
  "Activa en bolsa de armadores y mesa de brókers": "Active on shipowner exchange and broker desk",
  "Tu requerimiento está disponible para los armadores asociados. Recibirás su oferta aquí en cuanto sea emitida.": "Your requirement is available to associated shipowners. You will receive their offer here as soon as it is issued.",
  "Tu requerimiento está disponible para brókers marítimos verificados. Recibirás su oferta aquí en cuanto sea emitida.": "Your requirement is available to verified shipbrokers. You will receive their offer here as soon as it is issued.",
  "Tu requerimiento está disponible para armadores y brókers verificados. Recibirás su oferta aquí en cuanto sea emitida.": "Your requirement is available to verified shipowners and brokers. You will receive their offer here as soon as it is issued.",
  "✕ Solicitud declinada por el armador": "✕ Request declined by shipowner",
  "Motivo:": "Reason:",
  "Publicada:": "Posted:",

  // Shipper Side Panels (UPPERCASE)
  "PROTOCOLO ZERO-LEAK · PRUEBA CONFIDENCIAL": "ZERO-LEAK PROTOCOL · CONFIDENTIAL PROOF",
  "PUEDES TACHAR PRECIOS Y DATOS DE TU COMPRADOR ANTES DE ADJUNTAR EL DOCUMENTO.": "YOU CAN REDACT PRICES AND BUYER DETAILS BEFORE ATTACHING THE DOCUMENT.",
  "NINGÚN ARMADOR VE JAMÁS TU ARCHIVO NI SU NOMBRE: SOLO RECIBE EL SELLO DE CARGA ACTIVA VERIFICADA.": "NO SHIPOWNER EVER SEES YOUR FILE OR ITS NAME: THEY ONLY RECEIVE THE VERIFIED ACTIVE CARGO BADGE.",
  "LOS ARMADORES VERIFICADOS SOLO PUEDEN INSPECCIONAR TU DOCUMENTO CENSURADO DENTRO DE UN VISOR PROTEGIDO CON MARCA DE AGUA Y SIN DESCARGA DIRECTA, ÚNICAMENTE PARA VALIDAR QUE LA CARGA ES REAL.": "VERIFIED SHIPOWNERS CAN ONLY INSPECT YOUR REDACTED DOCUMENT INSIDE A PROTECTED VIEWER WITH WATERMARK AND NO DIRECT DOWNLOAD, SOLELY TO VERIFY THAT THE CARGO IS REAL.",
  "Los armadores verificados solo pueden inspeccionar tu documento censurado dentro de un visor protegido con marca de agua y sin descarga directa, únicamente para validar que la carga es real.": "Verified shipowners can only inspect your redacted document inside a protected viewer with watermark and no direct download, solely to verify that the cargo is real.",
  "ESTE FILTRO JUEGA A TU FAVOR: CON LA BOLSA LIBRE DE CURIOSOS, LOS ARMADORES PRIORIZAN TU SOLICITUD Y RESPONDEN ANTES CON MEJORES FLETES.": "THIS FILTER WORKS IN YOUR FAVOR: KEEPING THE EXCHANGE FREE OF SPECULATORS, SHIPOWNERS PRIORITIZE YOUR INQUIRY AND RESPOND FASTER WITH BETTER FREIGHT RATES.",
  "TU OPERACIÓN NO SE QUEMA EN EL MERCADO": "YOUR OPERATION NEVER GETS BURNED IN THE MARKET",
  "ESTO NO ES UN TABLÓN PÚBLICO ABIERTO: TUS SOLICITUDES CIRCULAN SOLO EN UN ENTORNO CERRADO DE ARMADORES VERIFICADOS.": "THIS IS NOT AN OPEN PUBLIC BOARD: YOUR INQUIRIES CIRCULATE ONLY WITHIN A CLOSED NETWORK OF VERIFIED SHIPOWNERS.",
  "TUS RUTAS, HISTORIAL Y DOCUMENTACIÓN OPERAN BAJO AISLAMIENTO ESTRICTO DE CUENTA Y TRAZABILIDAD REAL DE SEGURIDAD.": "YOUR ROUTES, HISTORY AND DOCUMENTATION OPERATE UNDER STRICT ACCOUNT ISOLATION AND AUDITED SECURITY TRACEABILITY.",

  // New Cargo Modal
  "PUBLICAR REQUERIMIENTO DE CARGA": "POST CARGO REQUIREMENT",
  "Publicar Requerimiento de Carga": "Post Cargo Requirement",
  "📦 Publicar Requerimiento de Carga": "📦 Post Cargo Requirement",
  "Esta solicitud será visible de inmediato en la bandeja del Portal del Armador.": "This requirement will be immediately visible in the Shipowner Portal inbox.",
  "Mercancía / Tipo de Producto *": "Cargo / Commodity Type *",
  "Volumen / Toneladas Métricas (MT) *": "Volume / Metric Tons (MT) *",
  "Puerto de Carga (POL) *": "Port of Loading (POL) *",
  "Puerto de Descarga (POD) *": "Port of Discharge (POD) *",
  "Laycan Inicio (Recomendado para carga activa)": "Laycan Start (Recommended for active cargo)",
  "Laycan Fin (Recomendado para carga activa)": "Laycan End (Recommended for active cargo)",
  "Ritmo Carga POL (MT/día) *": "Loading Rate POL (MT/day) *",
  "Plancha POL": "Laytime Terms POL",
  "Ritmo Descarga POD (MT/día) *": "Discharge Rate POD (MT/day) *",
  "Plancha POD": "Laytime Terms POD",
  "Condiciones de Flete / Estiba": "Freight / Handling Terms",
  "Confirmo que esta es una Carga Activa en firme (no un tanteo de precio)": "I confirm this is a Firm Active Cargo (not a rate inquiry)",
  "Confirmo que esta es una Carga Activa en firme (no un tanteo de precio) *": "I confirm this is a Firm Active Cargo (not a rate inquiry) *",
  "Los tanteos de mercado deben hacerse en la Calculadora.": "Market rate checks must be run in the Calculator.",
  "Rol del Cargador / Fletador *": "Charterer / Shipper Role *",
  "Principal Directo (Comprador / Vendedor)": "Direct Principal (Buyer / Seller)",
  "Broker con Mandato Directo": "Broker with Direct Mandate",
  "Declaración de Carga Activa y Mandato": "Declaration of Active Cargo and Mandate",
  "Prueba Documental Confidencial (Mandato / Cargo Document)": "Confidential Documentary Proof (Mandate / Cargo Document)",
  "Adjuntar prueba (.pdf, .jpg, .png)": "Attach proof (.pdf, .jpg, .png)",
  "Cambiar archivo": "Change file",
  "Documento confidencial de verificación (puedes tachar precios y datos del comprador). Nunca se muestra a terceros.": "Confidential verification document (you may redact prices and buyer details). Never shown to third parties.",
  "Sube mandato, contrato de venta o LOI (PDF/JPG/PNG, máx. 3 MB). Puedes tachar precios FOB/CIF, datos bancarios o teléfonos; deja visibles ruta, tonelaje, laycan y firma/sello para validar la carga.": "Upload mandate, sales contract, or LOI (PDF/JPG/PNG, max 3 MB). You may redact FOB/CIF prices, banking details, or direct phone numbers; keep route, tonnage, laycan, and stamp/signature visible to verify the cargo.",

  // Mandate Viewer & Owner Actions
  "Ver Mandato": "View Mandate",
  "Visor de Mandato / Prueba Documental": "Mandate / Documentary Proof Viewer",
  "Documento protegido por SeaCharter Core PRO": "Document protected by SeaCharter Core PRO",
  "Documento confidencial con marca de agua dinámica": "Confidential document with dynamic watermark",
  "Cargando documento protegido...": "Loading protected document...",
  "Procesando páginas del documento protegido...": "Processing protected document pages...",
  "El documento PDF está vacío o no es válido.": "The PDF document is empty or invalid.",
  "Vista protegida de PDF activa": "Protected PDF view active",
  "El documento está protegido y no permite descarga directa.": "The document is protected and does not permit direct download.",
  "Error al cargar el documento protegido": "Error loading protected document",
  "Formato de documento no soportado en el visor": "Unsupported document format in viewer",
  "Cerrar visor": "Close viewer",
  "Solo para validación de carga real · Prohibida su copia o redistribución": "For real cargo verification only · Copying or redistribution prohibited",
  "PUBLICACIÓN SIN VERIFICAR: No has adjuntado prueba documental de Principal directo ni de Broker con mandato. Si publicas sin esta prueba, los armadores recibirán una alarma de publicación sin verificar, rechazarán cotizar tu solicitud y podrán bloquearte de forma permanente, impidiéndote recibir futuras ofertas de armadores de confianza.": "UNVERIFIED POSTING: You have not attached documentary proof of Direct Principal or Mandated Broker. If you post without this proof, shipowners will receive an unverified posting alarm, reject quoting your inquiry, and may permanently block you, preventing you from receiving future offers from trusted owners.",
  "⚠️ PUBLICACIÓN SIN VERIFICAR: No has adjuntado prueba documental de Principal directo ni de Broker con mandato. Si publicas sin esta prueba, los armadores recibirán una alarma de publicación sin verificar, rechazarán cotizar tu solicitud y podrán bloquearte de forma permanente, impidiéndote recibir futuras ofertas de armadores de confianza.": "⚠️ UNVERIFIED POSTING: You have not attached documentary proof of Direct Principal or Mandated Broker. If you post without this proof, shipowners will receive an unverified posting alarm, reject quoting your inquiry, and may permanently block you, preventing you from receiving future offers from trusted owners.",
  "Adjuntar prueba ahora": "Attach proof now",
  "Publicar sin verificar bajo mi responsabilidad": "Post unverified at my own risk",
  "¿No has subido tu expediente KYC? Pulsa aquí": "Haven't uploaded your KYC dossier? Click here",
  "Cancelar": "Cancel",
  "Publicar Carga": "Post Cargo",
  "Publicando...": "Posting...",

  // KYC Vault tab in ShipperPortalWorkspace
  "Bóveda KYC & Verificación DataBridge": "KYC Vault & DataBridge Verification",
  "Sello de verificación mercantil emitido a través de la integración Zero-Leak con DataBridge Hub.": "Corporate verification seal issued through the Zero-Leak integration with DataBridge Hub.",
  "Garantía de Privacidad Zero-Leak": "Zero-Leak Privacy Guarantee",
  "Sus escrituras constitutivas, balances contables y documentos oficiales permanecen encriptados en la Bóveda Segura de DataBridge. Los armadores de buques únicamente pueden ver el sello de validación mercantil y el nivel de solvencia otorgado, protegiendo totalmente la confidencialidad de su empresa.": "Your articles of incorporation, financial statements and official documents remain encrypted in DataBridge Secure Vault. Shipowners can only see the corporate validation seal and granted solvency level, fully protecting your company confidentiality.",
  "Pendiente de auditoría": "Pending audit",
  "Expediente KYC": "KYC Dossier",
  "Bancarización": "Banking verification",
  "Auditado": "Audited",

  // Tonnage Radar & Blind Mode (ShipperPortalWorkspace.jsx)
  "📡 Radar de Tonelaje (POL)": "📡 Tonnage Radar (POL)",
  "Radar de Tonelaje (POL)": "Tonnage Radar (POL)",
  "Radar de Tonelaje (POL) en Tiempo Real": "Real-Time Tonnage Radar (POL)",
  "Radar de Tonelaje POL (Tiempo Real)": "Tonnage Radar POL (Real Time)",
  "El Radar de Tonelaje en tiempo real requiere una suscripción activa o un periodo de prueba vigente en SeaCharter. Localiza de forma anónima y sin intermediarios la disponibilidad de flota verificada en torno a tu puerto de embarque.": "Real-time Tonnage Radar requires an active subscription or active trial in SeaCharter. Locate verified fleet availability around your load port anonymously and without intermediaries.",
  "ACCESO RESTRINGIDO · SUSCRIPCIÓN REQUERIDA": "RESTRICTED ACCESS · SUBSCRIPTION REQUIRED",
  "Buques disponibles cerca del POL": "Vessels available near POL",
  "Visualiza candidatos en tiempo real en un radio de hasta 1.000 NM de tu puerto de carga.": "View real-time candidates within a radius of up to 1,000 NM from your loading port.",
  "Días de lastre estimados": "Estimated ballast days",
  "Calcula el tiempo de aproximación al muelle según la velocidad operativa de cada candidato.": "Calculate approach time to berth according to each candidate's operating speed.",
  "Compatibilidad de calado": "Draft compatibility",
  "Filtra y verifica qué buques cumplen con las restricciones de calado del atraque.": "Filter and verify which vessels comply with berth draft restrictions.",
  "Solicitud directa sin intermediarios bajo Double Opt-In": "Direct inquiry without intermediaries under Double Opt-In",
  "Solicita cotizaciones instantáneas y conecta con armadores verificados sin intermediarios ni fugas de información mercantil.": "Request instant quotes and connect with verified shipowners without intermediaries or trade leakages.",
  "Activar Suscripción / Ver Planes": "Activate Subscription / View Plans",
  "Radar Ciego de Tonelaje (POL)": "Blind Tonnage Radar (POL)",
  "Consulta buques verificados disponibles en torno al puerto de carga sin exposición de datos privados.": "Query verified vessels available around the loading port without exposing private data.",
  "MODO CIEGO PROTEGIDO (ANTI-BYPASS)": "PROTECTED BLIND MODE (ANTI-BYPASS)",
  "Puerto de Carga (POL) *": "Target Load Port (POL) *",
  "Radio de Búsqueda": "Search Radius",
  "Calado (m)": "Draft (m)",
  "Calado Máx": "Max Draft",
  "Distancia POL": "Distance to POL",
  "Lastre Estimado": "Est. Ballast",
  "Actualizar Radar": "Refresh Radar",
  "Buscando...": "Searching...",
  "Candidatos Detectados": "Detected Candidates",
  "Listos en Red SeaCharter": "Ready in SeaCharter Network",
  "En Lastre (est. AIS)": "In Ballast (AIS est.)",
  "Fondeados en Zona": "Anchored in Area",
  "Mostrando buques ordenados por proximidad al POL": "Showing vessels sorted by proximity to POL",
  "No se encontraron buques en el radio seleccionado.": "No vessels found within the selected radius.",
  "Prueba aumentando el radio de búsqueda o relajando los filtros de DWT y calado.": "Try expanding search radius or loosening DWT and draft filters.",
  "Armador en Portal": "Portal Owner",
  "Red Directa SeaCharter": "SeaCharter Direct Network",
  "Mercado AIS": "AIS Market",
  "Solicitar Cotización": "Request Quote",
  "✉️ Solicitar Cotización": "✉️ Request Quote",

  // PR 9 — Ficha Técnica Ciega (ShipperPortalWorkspace.jsx)
  "Ver Ficha Técnica": "Technical Specs",
  "📋 Ver Ficha Técnica": "📋 Technical Specs",
  "Ficha Técnica del Buque": "Vessel Technical Specs",
  "Ficha Técnica (Modo Ciego)": "Technical Specs (Blind Mode)",

  // Historial de Recaps
  "Asistente IA MADRE (Exclusivo Plan Cargador PRO)": "MADRE AI Assistant (Charterer PRO Exclusive)",
  "Ver Charter Party / Recap": "View Charter Party / Recap",
  "Ocultar Documento ▲": "Hide Document ▲",
  "Documento Contractual (Solo Lectura · Sin datos sensibles)": "Contractual Document (Read-Only · Zero-Leak)",
  "Directo": "Direct",
  "Bróker": "Broker",
  "FIXED · C/P Definitiva": "FIXED · Final C/P",
  "Recap Aceptado": "Recap Accepted",
  "En Verificación": "Under Verification",
  "Recap Pendiente": "Recap Pending",

  // Checklist & Decisión del Cargador
  "Checklist & Decisión": "Checklist & Decision",
  "Desplegar/Plegar Checklist de Contratación y Toma de Decisión del Cargador": "Expand/Collapse Charterer Contracting Checklist & Decision Panel",
  "Checklist de Contratación & Toma de Decisión — Cargador": "Contracting Checklist & Decision Making — Charterer",
  "Checklist de Contratación del Cargador (6 Controles)": "Charterer Contracting Checklist (6 Checks)",
  "Validación de mercancía, ruta, flete comercial y condiciones de fletamento": "Live validation of cargo, route, commercial freight and charter terms",
  "Resumen de Decisión (Enfoque Cargador)": "Decision Summary (Charterer Perspective)",
  "Flete unitario comercial, desembolso total y mitigación de riesgos": "Commercial unit freight, total disbursement and risk mitigation",
  "Veredicto comercial y operativo para contratación de fletamento": "Commercial and operational verdict for charter contracting",
  "Copiar informe ejecutivo del cargador al portapapeles": "Copy charterer executive report to clipboard",
  "Copiar Resumen": "Copy Summary",
  "¡Copiado!": "Copied!",
  "Flete Unitario (Coste/MT)": "Unit Freight (Cost/MT)",
  "Desembolso Total de Flete": "Total Freight Disbursement",
  "Estancia Portuaria (Laytime)": "Port Stay (Laytime)",
  "Tarifa de Demurrage & Tránsito": "Demurrage Rate & Transit",
  "Exposición a Demoras en Puerto": "Port Demurrage Exposure",
  "Aptitud en Terminales (Calado & Capacidad)": "Terminal Aptitude (Draft & Capacity)",
  "Calendario Laycan & Clima en Navegación": "Laycan Calendar & Weather in Transit",
  "Mercancía & Volumen (MT)": "Cargo & Volume (MT)",
  "Ruta POL / POD & Distancia": "POL / POD Route & Distance",
  "Ventana Laycan & Ritmos de Estiba": "Laycan Window & Stevedoring Rates",
  "Tarifa de Flete Comercial": "Commercial Freight Rate",
  "Cláusula de Demurrage": "Demurrage Clause",
  "PENDIENTE EVALUACIÓN": "PENDING EVALUATION",
  "BLOQUEO OPERATIVO": "OPERATIONAL BLOCK",
  "REVISAR CONDICIONES": "REVIEW CONDITIONS",
  "LISTO PARA CONTRATAR": "READY TO CHARTER",
  "Carga sin asignar": "Unassigned Cargo",
  "FICHA TÉCNICA · MODO CIEGO": "TECHNICAL SPECS · BLIND MODE",
  "Posición y Estado Operativo": "Position & Operational Status",
  "Dimensiones de Muelle (aprox.)": "Berth Dimensions (approx.)",
  "Equipo y Capacidad de Carga": "Gear & Cargo Capacity",
  "Perfil de Seguro y Vetting": "Insurance & Vetting Profile",
  "Eslora aprox. (LOA)": "LOA approx.",
  "Manga aprox. (Beam)": "Beam approx.",
  "Grúas / Gear": "Cranes / Gear",
  "Bodegas / Escotillas": "Holds / Hatches",
  "Capacidad Grain aprox.": "Grain Capacity approx.",
  "Capacidad Bale aprox.": "Bale Capacity approx.",
  "Tramo de Edad": "Age Bracket",
  "Clasificación": "Classification",
  "Consultar en oferta": "Available upon quote",
  "Available upon quote": "Consultar en oferta",
  "IACS Verificada": "IACS Verified",
  "IACS Verified": "IACS Verificada",
  "Por confirmar": "To be confirmed",
  "To be confirmed": "Por confirmar",
  "No IACS / En revisión": "Non-IACS / Under Review",
  "Non-IACS / Under Review": "No IACS / En revisión",
  "< 10 años": "< 10 years",
  "10–15 años": "10–15 years",
  "10-15 años": "10-15 years",
  "15–20 años": "15–20 years",
  "15-20 años": "15-20 years",
  "> 20 años": "> 20 years",
  "< 10 years": "< 10 años",
  "10–15 years": "10–15 años",
  "10-15 years": "10-15 años",
  "15–20 years": "15–20 años",
  "15-20 years": "15-20 years",
  "> 20 years": "> 20 años",
  "Gearless": "Gearless",
  "Geared": "Geared",
  "Bodega Box / Abierta": "Box-Shaped / Open Hold",
  "Bodega Box-Shaped": "Box-Shaped Hold",
  "Diseño de Bodega": "Hold Design",
  "No reportado": "Not reported",
  "Calado actual AIS / Máx": "Current AIS / Max Draft",
  "Calado actual AIS vs. Máx": "Current AIS vs. Max Draft",
  "Operativo": "Operating",
  "Aviso de confidencialidad": "Confidentiality Notice",
  "El nombre del buque, matrícula oficial, pabellón y datos de contacto del armador permanecen protegidos y se revelan únicamente tras la aceptación mutua de la cotización (Double Opt-In).": "The vessel name, official registration, flag and owner contact details remain protected and are revealed only after mutual quote acceptance (Double Opt-In).",
  "The vessel name, official registration, flag and owner contact details remain protected and are revealed only after mutual quote acceptance (Double Opt-In).": "El nombre del buque, matrícula oficial, pabellón y datos de contacto del armador permanecen protegidos y se revelan únicamente tras la aceptación mutua de la cotización (Double Opt-In).",
  "✉️ Solicitar Cotización para este Buque": "✉️ Request Quote for this Vessel",
  "Solicitar Cotización para este Buque": "Request Quote for this Vessel",
  "Request Quote for this Vessel": "Solicitar Cotización para este Buque",

  // =========================================================================
  // 3. SHIPPER KYC ONBOARDING MODAL (ShipperKycOnboardingModal.jsx)
  // =========================================================================
  "Alta KYC Cargador / Bóveda Documental": "Charterer KYC Onboarding / Document Vault",
  "Conexión Zero-Leak con DataBridge Core PRO · Motor 5 Pilares": "Zero-Leak Connection with DataBridge Core PRO · 5-Pillar Engine",
  "1. Datos Corporativos": "1. Corporate Data",
  "2. Bóveda Documental KYC": "2. KYC Document Vault",
  "3. Solicitud de Carga (Opcional)": "3. Cargo Requirement (Optional)",

  // Step 1 fields
  "Razón Social / Nombre Legal *": "Company Legal Name *",
  "Razón Social de la Empresa": "Company Legal Name",
  "NIF / CIF / Tax ID (VAT) *": "Tax ID / VAT Number *",
  "NIF / CIF / VAT Number": "Tax ID / VAT Number",
  "País ISO-2 *": "Country of Registration (ISO-2) *",
  "País de Registro": "Country of Registration",
  "Dirección Fiscal": "Registered Fiscal Address",
  "Persona de Contacto": "Contact Person",
  "Email Operativo": "Operational Email",
  "Email Corporativo de Contacto *": "Operational Email *",
  "Fecha de Constitución": "Incorporation Date",
  "Representante Legal": "Legal Representative",
  "Dominio Web Corporativo": "Corporate Web Domain",
  "🔍 Autocompletar desde DataBridge Lookup (Opcional)": "🔍 Autocomplete from DataBridge Lookup (Optional)",
  "Escribe el nombre o CIF para buscar en DataBridge...": "Type company name or Tax ID to search in DataBridge...",
  "Buscando...": "Searching...",

  // Step 2 fields
  "🔒 Custodia de Máxima Seguridad (Zero-Leak)": "🔒 Maximum Security Custody (Zero-Leak)",
  "Los documentos se envían cifrados directamente a la Bóveda Documental de DataBridge. Los armadores solo ven el estado de verificación y el nivel de solvencia; los archivos no se filtran al navegador.": "Documents are sent encrypted directly to the DataBridge Document Vault. Shipowners only see verification status and solvency level; files are never leaked to the browser.",
  "1. Bloque de Identidad Jurídica (3 Archivos Obligatorios)": "1. Legal Identity Block (3 Mandatory Files)",
  "Escritura de Constitución *": "Certificate of Incorporation *",
  "Certificado NIF / Tax ID *": "Tax ID / VAT Certificate *",
  "ID del Representante Legal *": "Legal Representative ID *",
  "2. Bloque de Solvencia Financiera": "2. Financial Solvency Block",
  "Opción A · Nivel 2 (Auditado)": "Option A · Level 2 (Audited)",
  "Opción B · Nivel 1 (Estándar)": "Option B · Level 1 (Standard)",
  "Estados Financieros Auditados *": "Audited Financial Statements *",
  "Balance Provisional Firmado": "Signed Interim Balance Sheet",
  "Declaración de Impuestos Reciente": "Recent Corporate Tax Return",
  "Referencia / Titularidad Bancaria": "Bank Reference Letter",

  // Step 3 fields & buttons
  "¿Enviar también una solicitud de carga al Modo Armador?": "Also submit a cargo requirement to Shipowner Mode?",
  "La carga aparecerá en la bandeja del armador con su Due Diligence y badge KYC activo.": "The cargo will appear in the shipowner inbox with its Due Diligence and active KYC badge.",
  "Mercancía / Producto *": "Cargo / Commodity *",
  "Volumen en Toneladas Métricas (MT) *": "Volume in Metric Tons (MT) *",
  "Puerto de Carga (POL) *": "Port of Loading (POL) *",
  "Puerto de Descarga (POD) *": "Port of Discharge (POD) *",
  "Laycan Inicio": "Laycan Start",
  "Laycan Fin": "Laycan End",
  "Ritmo Carga POL (MT/día) *": "Loading Rate POL (MT/day) *",
  "Ritmo Descarga POD (MT/día) *": "Discharge Rate POD (MT/day) *",
  "Condiciones de Flete / Estiba": "Freight / Handling Terms",
  "← Anterior": "← Back",
  "Anterior": "Back",
  "Siguiente: Documentación →": "Next: Documentation →",
  "Siguiente: Carga / Finalizar →": "Next: Cargo / Finish →",
  "Confirmar Alta y Enviar Documentación": "Confirm Onboarding & Submit Documentation",
  "Enviando a Bóveda...": "Sending to Vault...",
  "¡Alta KYC Completada con Éxito!": "KYC Onboarding Successfully Completed!",
  "Cerrar y Ver Solicitudes": "Close and View Cargoes",
  "Guardar y Continuar": "Save and Continue",
  "Completar y Enviar a Auditoría": "Complete and Submit for Audit",
  "Nivel de Solvencia": "Solvency Level",
  "Auditoría MADRE": "MADRE Audit",
  "Cumplimiento KYC": "KYC Compliance",

  // =========================================================================
  // 4. OWNER CHARTERER TRUST BADGE (OwnerChartererTrustBadge.jsx)
  // =========================================================================
  "○ Sin Expediente KYC (Consulta Externa)": "○ No KYC Dossier (External Inquiry)",
  "🛑 BLOQUEADO POR SANCIONES": "🛑 BLOCKED BY SANCTIONS",
  "⏳ Expediente KYC en Revisión": "⏳ KYC Dossier Under Review",
  "⚠️ Renovación KYC Pendiente": "⚠️ KYC Renewal Pending",
  "✕ Expediente KYC Caducado / Rechazado": "✕ KYC Dossier Expired / Rejected",
  "✓ Cargador Verificado · Nivel 2 (Auditado)": "✓ Verified Charterer · Level 2 (Audited)",
  "✓ Cargador Verificado · Nivel 1 (Estándar)": "✓ Verified Charterer · Level 1 (Standard)",
  "KYC Verificado": "KYC Verified",
  "Riesgo Bajo": "Low Risk",
  "Sin Incidencias Registradas": "No Incidents Recorded",

  // Risk badges
  "Riesgo Alto / Bloqueo": "High Risk / Blocked",
  "Riesgo Alto": "High Risk",
  "Riesgo Moderado": "Moderate Risk",
  "Riesgo Mínimo (Óptimo)": "Minimum Risk (Optimal)",
  "Riesgo Mínimo": "Minimum Risk",
  "Evaluación Pendiente": "Pending Evaluation",
  "Pendiente": "Pending",
  "Índice de Riesgo:": "Risk Index:",
  "Índice de Confianza:": "Trust Index:",
  "(100 = Óptimo, 0 = Riesgo Alto)": "(100 = Optimal, 0 = High Risk)",
  "(0 = Óptimo, 100 = Bloqueo)": "(0 = Optimal, 100 = Blocked)",
  "Confianza Alta (Óptimo)": "High Trust (Optimal)",
  "Confianza Moderada": "Moderate Trust",
  "Riesgo Alto / Confianza Baja": "High Risk / Low Trust",
  "Confianza": "Trust",
  "Riesgo": "Risk",
  "Riesgo: Pendiente": "Risk: Pending",
  "País:": "Country:",
  "Vigencia:": "Valid until:",
  "(0 = Óptimo, 100 = Bloqueo)": "(0 = Optimal, 100 = Blocked)",

  // =========================================================================
  // 6. BROKER DESK & BROKER MODE
  // =========================================================================
  "BROKER DESK": "BROKER DESK",
  "Broker Desk": "Broker Desk",
  "Mesa de Operaciones Broker": "Broker Desk",
  "Mesa Broker": "Broker Desk",
  "Vista Broker": "Broker View",
  "Vista Broker (Shipbroker)": "Broker View (Shipbroker)",
  "Brokerage Commission (%)": "Brokerage Commission (%)",
  "Comisión Estimada del Broker (USD)": "Estimated Broker Commission (USD)",
  "Comisión Broker Estimada": "Estimated Broker Commission",
  "Comisiones (Brokerage)": "Brokerage Commissions",
  "Operaciones Activas": "Active Fixtures",
  "Por Caducar (<24h)": "Expiring Soon (<24h)",
  "Comisión en Pipeline": "Pipeline Commission",
  "Comisión Cerrada": "Closed Commission",
  "Cargas & Filtros": "Cargoes & Filters",
  "Motor de Matching": "Matching Engine",
  "Pipeline Fixtures": "Fixtures Pipeline",
  "Armadores": "Shipowners",
  "Agentes Origen": "Load Agents",
  "Agentes Destino": "Discharge Agents",
  "Simular Viaje": "Simulate Voyage",
  "+ A Pipeline": "+ To Pipeline",
  "Generar Circular": "Generate Circular",
  "Oferta Blind": "Blind Offer",
  "Oferta Blind (Ocultar identidad del cargador)": "Blind Offer (Hide charterer identity)",

  // =========================================================================
  // 5. COMMERCIAL CLOSING & DOUBLE OPT-IN CONTACT
  // =========================================================================
  "OFERTA ACEPTADA · DESBLOQUEAR CONTACTO": "OFFER ACCEPTED · UNLOCK CONTACT",
  "CONTRAOFERTA RECIBIDA": "COUNTER-OFFER RECEIVED",
  "CONTACTO DESBLOQUEADO": "CONTACT UNLOCKED",
  "DESCARTADA POR CARGADOR": "DECLINED BY CHARTERER",
  "Oferta aceptada · Pendiente de confirmación del armador para desbloquear contacto directo": "Offer accepted · Pending shipowner confirmation to unlock direct contact",
  "Oferta aceptada · Pendiente de confirmación del bróker para desbloquear contacto directo": "Offer accepted · Pending broker confirmation to unlock direct contact",
  "Contraoferta enviada · Esperando respuesta del armador": "Counter-offer submitted · Awaiting shipowner response",
  "Oferta descartada por el cargador": "Offer declined by charterer",
  "Contacto Directo Desbloqueado": "Direct Contact Unlocked",
  "Contacto Directo del Armador": "Shipowner Direct Contact",
  "Contacto Directo del Bróker": "Broker Direct Contact",
  "Contacto Directo del Cargador": "Charterer Direct Contact",
  "Confirmado por Armador": "Confirmed by Shipowner",
  "Confirmado por Bróker": "Confirmed by Broker",
  "CONFIRMADO POR ARMADOR": "CONFIRMED BY SHIPOWNER",
  "CONFIRMADO POR BRÓKER": "CONFIRMED BY BROKER",
  "Naviera / Armador": "Shipowner / Carrier",
  "NAVIERA / ARMADOR": "SHIPOWNER / CARRIER",
  "Bróker / Mesa Verificada": "Broker / Verified Desk",
  "BRÓKER / MESA VERIFICADA": "BROKER / VERIFIED DESK",
  "Mesa de Operaciones Verificada": "Verified Operations Desk",
  "Pendiente de confirmar por email": "Pending confirmation via email",
  "Contactar Bróker / Enviar Detalles de Carga": "Contact Broker / Send Cargo Details",
  "Copiar Detalles de Carga": "Copy Cargo Details",
  "Contraoferta": "Counter-offer",
  "Oferta Aceptada": "Offer Accepted",
  "Contacto Abierto": "Contact Open",
  "Descartada": "Declined",
  "Aceptar oferta y solicitar contacto": "Accept offer & request contact",
  "Enviar contraoferta": "Send counter-offer",
  "Descartar oferta": "Decline offer",
  "Autorizar contacto directo": "Authorize direct contact",
  "Aceptar target y desbloquear contacto": "Accept target & unlock contact",
  "Recotizar nueva tarifa": "Requote new rate",
  "Rechazar sin revelar contacto": "Reject without revealing contact",
  "Preparar Email / Fixture Recap": "Prepare Email / Fixture Recap",
  "Enviar Fixture Recap por Email": "Send Fixture Recap by Email",
  "Ver estado en Recap & Charter Party →": "View status in Recap & Charter Party →",
  "Ir a 3. Recap & Charter Party →": "Go to 3. Recap & Charter Party →",
  "El Armador emitirá el Fixture Recap oficial desde su portal; podrás revisarlo y confirmarlo en la pestaña 3. Recap & Charter Party.": "The Owner will issue the official Fixture Recap from their portal; you will be able to review and confirm it in tab 3. Recap & Charter Party.",
  "Revisar y Confirmar Fixture Recap →": "Review and Confirm Fixture Recap →",
  "Emitir y Enviar Fixture Recap →": "Issue and Send Fixture Recap →",
  "Ver Fixture Recap Emitido →": "View Issued Fixture Recap →",
  "Fixture Recap Definitivo Emitido por el Armador": "Definitive Fixture Recap Issued by Shipowner",
  "Fixture Recap Definitivo Transmitido por el Bróker": "Definitive Fixture Recap Transmitted by Broker",
  "Enviar Observaciones al Armador": "Send Observations to Owner",
  "Enviar Observaciones al Bróker": "Send Observations to Broker",
  "Charter Party (GENCON 94) Emitida para Verificación": "Charter Party (GENCON 94) Issued for Verification",
  "Charter Party (GENCON 94) Emitida por el Bróker": "Charter Party (GENCON 94) Issued by Broker",
  "Escribir email": "Write email",
  "Copiar resumen": "Copy summary",
  "Copiar datos": "Copy details",
  "Datos copiados al portapapeles": "Details copied to clipboard",
  "Flete target (USD/MT)": "Target freight (USD/MT)",
  "Condiciones / Laycan / Notas": "Terms / Laycan / Notes",
  "Enviar Contraoferta": "Submit Counter-offer",
  "Tu oferta": "Your offer",
  "Target del cargador": "Charterer target",
  "Diferencia:": "Spread:",
  "Nueva tarifa firme (USD/MT):": "New firm rate (USD/MT):",
  "Enviar Nueva Cotización": "Send New Quotation",
  "Recap copiado al portapapeles con éxito.": "Fixture Recap successfully copied to clipboard.",
  "¿Confirmar aceptación de la oferta?": "Confirm offer acceptance?",
  "Esta aceptación se realiza bajo 'Subject to Recap / Stem'. El armador recibirá notificación inmediata y al confirmar desbloqueará los datos de contacto directo.": "This acceptance is subject to Recap / Stem. The shipowner will receive an immediate notification and upon confirmation will unlock direct contact details.",
  "¿Seguro que deseas descartar esta cotización?": "Are you sure you want to decline this quote?",

  // =========================================================================
  // 5. UNREAD ALERTS, COUNTERS & NOTIFICATIONS
  // =========================================================================
  "Aceptadas": "Accepted",
  "Contraofertas": "Counter-offers",
  "Contraoferta": "Counter-offer",
  "Oferta Aceptada": "Accepted Offer",
  "Contacto Abierto": "Contact Unlocked",
  "Descartadas": "Declined",
  "Novedades": "Updates",
  "Sin novedades": "No updates",
  "Sin novedades pendientes": "No pending updates",
  "Marcar todo como visto": "Mark all as read",
  "Marcar visto": "Mark as read",
  "Ver ahora": "View now",
  "NUEVO": "NEW",
  "ACTUALIZADO": "UPDATED",
  "Novedades comerciales": "Commercial updates",
  "Nueva consulta de carga": "New cargo inquiry",
  "Oferta aceptada por cargador": "Offer accepted by charterer",
  "Contraoferta recibida": "Counter-offer received",
  "Contacto comercial abierto": "Commercial contact unlocked",
  "Oferta descartada": "Offer declined",
  "Mandato adjuntado": "Mandate proof attached",
  "Estado actualizado": "Status updated",
  "Cotización recibida": "Quote received",
  "Armador recotizó flete": "Shipowner updated quote",
  "Cotización rechazada": "Inquiry rejected",
  "Nuevas novedades comerciales detectadas": "New commercial updates detected",
  "nueva": "new",
  "nuevas": "new",
  "nuevas alertas": "new alerts",
  "nueva alerta": "new alert",
  // Phase 4A-1 Live Negotiation Engine
  "⏱️ Negociación Viva con Reloj": "⏱️ Live Negotiation with Clock",
  "Negociación Viva": "Live Negotiation",
  "Por favor indique la tarifa de flete.": "Please enter the freight rate.",
  "Firm Offer emitida exitosamente.": "Firm Offer successfully issued.",
  "Error al emitir Firm Offer.": "Error issuing Firm Offer.",
  "Contraoferta registrada y reloj reiniciado.": "Counter-offer registered and clock reset.",
  "Error al enviar contraoferta.": "Error sending counter-offer.",
  "Oferta aceptada On Subs. Reloj de subjects iniciado.": "Offer accepted On Subs. Subjects clock started.",
  "Error al aceptar On Subs.": "Error accepting On Subs.",
  "¡Enhorabuena! Negociación cerrada en firme (Clean Fixed).": "Congratulations! Deal clean fixed.",
  "Error al levantar subjects.": "Error lifting subjects.",
  "Negociación finalizada.": "Negotiation concluded.",
  "Error al cerrar negociación.": "Error closing negotiation.",
  "SIN NEGOCIACIÓN": "NO NEGOTIATION",
  "CLEAN FIXED": "CLEAN FIXED",
  "CERRADO EN FIRME": "CLEAN FIXED",
  "EXPIRADA": "EXPIRED",
  "RECHAZADA": "DECLINED",
  "FINALIZADA": "CONCLUDED",
  "RETIRADA": "WITHDRAWN",
  "ON SUBS": "ON SUBS",
  "CONTRAOFERTA": "COUNTER-OFFER",
  "FIRM OFFER": "FIRM OFFER",
  "Motor de Negociación Viva": "Live Negotiation Engine",
  "Carga Activa": "Active Cargo",
  "Cerrar": "Close",
  "Sincronizando estado...": "Syncing state...",
  "Fijación Cerrada en Firme (Clean Fixed)": "Clean Fixed Fixture",
  "Los términos comerciales han sido acordados y todos los subjects han sido levantados. El acuerdo es vinculante.": "Commercial terms have been agreed and all subjects have been lifted. The agreement is binding.",
  "Flete Acordado": "Agreed Freight",
  "Demurrage": "Demurrage",
  "Laycan": "Laycan",
  "Rondas": "Rounds",
  "Ir a Fixture Recap": "Go to Fixture Recap",
  "Línea de Tiempo de Rondas (Audit Trail)": "Rounds Timeline (Audit Trail)",
  "Aún no hay ofertas registradas para este embarque.": "No offers recorded for this shipment yet.",
  "Flete": "Freight",
  "Validez": "Validity",
  "Notas": "Notes",
  "Emitir Firm Offer con Reloj": "Issue Firm Offer with Clock",
  "Turno Activo: Emisor": "Active Turn: Issuer",
  "Tarifa Flete ($)": "Freight Rate ($)",
  "Demurrage ($ / día)": "Demurrage ($ / day)",
  "Laytime / Ritmo": "Laytime / Rate",
  "Ventana Laycan": "Laycan Window",
  "Validez de Oferta": "Offer Validity",
  "Notas / Cláusulas Clave": "Notes / Key Clauses",
  "Términos especiales, comisiones, calado máximo...": "Special terms, commissions, max draft...",
  "Emitiendo...": "Issuing...",
  "Emitir Firm Offer": "Issue Firm Offer",
  "Enviar Contraoferta": "Send Counter-Offer",
  "Aceptar → On Subs": "Accept → On Subs",
  "Rechazar / Retirar": "Decline / Withdraw",
  "Nuevo Flete ($)": "New Freight ($)",
  "Demurrage ($/d)": "Demurrage ($/d)",
  "Nuevo Reloj de Validez": "New Validity Clock",
  "Justificación / Modificaciones": "Justification / Changes",
  "Explique los términos contraofertados...": "Explain counter-offered terms...",
  "Enviando...": "Sending...",
  "Disparar Contraoferta": "Submit Counter-Offer",
  "Aceptar Términos Sujeto a Subjects (On Subs)": "Accept Terms Subject to Subjects (On Subs)",
  "Al aceptar On Subs se bloquea el flete y se otorga una ventana para verificar subjects.": "Accepting On Subs locks the freight rate and opens a window to verify subjects.",
  "Checklist de Subjects Obligatorios": "Mandatory Subjects Checklist",
  "Plazo de Subjects": "Subjects Window",
  "Procesando...": "Processing...",
  "Confirmar y Pasar a On Subs": "Confirm & Move to On Subs",
  "Declinar o Retirar Oferta": "Decline or Withdraw Offer",
  "Esta acción cierra la ronda activa y detiene el reloj.": "This action closes the active round and stops the clock.",
  "Motivo del rechazo o retiro...": "Reason for decline or withdrawal...",
  "Retirar Oferta": "Withdraw Offer",
  "Rechazar Oferta": "Decline Offer",
  "Estado On Subs — Verificación de Condiciones": "On Subs Stage — Condition Verification",
  "Marque los subjects verificados antes de cerrar en firme.": "Check verified subjects before clean fixing.",
  "Límite Subjects": "Subjects Deadline",
  "Checklist de Levantamiento": "Lifting Checklist",
  "Declarar Fallido (Subjects No Levantados)": "Declare Failed (Subjects Not Lifted)",
  "Levantando...": "Lifting...",
  "Levantar Subjects (Clean Fixed)": "Lift Subjects (Clean Fixed)",
  "Negociación Clean Fixed registrada. Puede formalizar el Fixture en el Pipeline.": "Clean Fixed negotiation recorded. You can formalize the Fixture in Pipeline.",
  "Incompatible para carga seca": "Incompatible with dry cargo",
  "Incompatibilidad técnica: Buque cisterna/tanque no compatible con carga seca": "Technical incompatibility: Tanker vessel not compatible with dry cargo",
  "Incompatibilidad técnica: Buque cisterna/tanque no compatible con carga seca.": "Technical incompatibility: Tanker vessel not compatible with dry cargo."
};

// Build reverse dictionary for bidirectional support (EN -> ES)
export const COMMERCIAL_PORTAL_REVERSE = Object.entries(COMMERCIAL_PORTAL_TRANSLATIONS).reduce((acc, [es, en]) => {
  acc[en] = es;
  return acc;
}, {});

export const COMMERCIAL_PORTAL_FR_TRANSLATIONS = {
  // --- Post-Fixture Laytime & SOF (Phase 4B-1) - French ---
  "Motor Post-Fixture · NOR & Laytime": "Moteur Post-Fixture · NOR & Laytime",
  "Post-Fixture · NOR/SOF": "Post-Fixture · NOR/SOF",
  "📋 Post-Fixture · NOR, SOF & Laytime": "📋 Post-Fixture · NOR, SOF & Laytime",
  "Vista Ejecutiva": "Vue Exécutive",
  "Vista Compacta": "Vue Compacte",
  "Exportar Laytime PDF": "Exporter Laytime PDF",
  "📊 Vista Ejecutiva": "📊 Vue Exécutive",
  "◧ Vista Compacta": "◧ Vue Compacte",
  "🖨️ Exportar Laytime PDF": "🖨️ Exporter Laytime PDF",
  "Dashboard & Plancha": "Tableau de Bord & Starie",
  "Error al cargar expediente Post-Fixture": "Erreur lors du chargement du dossier Post-Fixture",
  "Términos C/P y NOR guardados exitosamente": "Conditions C/P et NOR enregistrées avec succès",
  "Error al guardar términos": "Erreur lors de l'enregistrement des conditions",
  "Indique al menos la fecha de inicio del evento": "Veuillez indiquer au moins la date de début de l'événement",
  "Entrada SOF": "Entrée SOF",
  "Evento SOF registrado exitosamente": "Événement SOF enregistré avec succès",
  "Error al registrar evento SOF": "Erreur lors de l'enregistrement de l'événement SOF",
  "Evento SOF eliminado": "Événement SOF supprimé",
  "Error al eliminar evento SOF": "Erreur lors de la suppression de l'événement SOF",
  "Estado actualizado a": "Statut mis à jour à",
  "Error al actualizar estado": "Erreur lors de la mise à jour du statut",
  "Tiempo Permitido": "Temps Alloué",
  "Tiempo Usado": "Temps Utilisé",
  "Tiempo Excluido": "Temps Exclu",
  "Saldo Final": "Solde Final",
  "Descripción / Evento SOF": "Description / Événement SOF",
  "Inicio": "Début",
  "Fin": "Fin",
  "Bruto": "Brut",
  "Computable": "Décompté",
  "Acumulado": "Cumulé",
  "Buque": "Navire",
  "Carga": "Chargement",
  "Descarga": "Déchargement",
  "Cerrar": "Fermer",
  "1. NOR & Términos C/P": "1. NOR & Conditions C/P",
  "2. Statement of Facts (SOF)": "2. Statement of Facts (SOF)",
  "3. Liquidación Laytime": "3. Décompte de Surestaries",
  "Notice of Readiness (NOR) en Puerto": "Notice of Readiness (NOR) au Port",
  "NOR Tendered / Entregada": "NOR Présentée",
  "NOR Accepted / Aceptada": "NOR Acceptée",
  "Turn Time (Horas pre-plancha)": "Turn Time (Heures pré-starie)",
  "Parámetros de Plancha (Charter Party Terms)": "Paramètres de Starie (Conditions Charter-Party)",
  "Cantidad Carga (MT)": "Quantité de Cargaison (TM)",
  "Ritmo Carga/Descarga (MT/Día)": "Cadence de Chargement/Déchargement (TM/Jour)",
  "Horas Permitidas (Override)": "Heures Allouées (Dérogation)",
  "Opcional (fija horas)": "Optionnel (heures fixes)",
  "Cláusula de Plancha": "Clause de Starie",
  "Tarifa Demurrage ($ USD/Día)": "Taux de Surestaries ($ USD/Jour)",
  "Tarifa Despatch ($ USD/Día)": "Taux de Dispatch ($ USD/Jour)",
  "Once on Demurrage, Always on Demurrage": "Once on Demurrage, Always on Demurrage",
  "Al vencer la plancha permitida, todo el tiempo posterior computa al 100%": "Une fois la starie expirée, tout le temps ultérieur compte à 100%",
  "Notas Adicionales / Cláusulas Particulares": "Notes Complémentaires / Clauses Particulières",
  "Observaciones del Charter Party...": "Remarques du Charter-Party...",
  "Plancha total permitida calculada": "Starie totale allouée calculée",
  "Guardando...": "Enregistrement en cours...",
  "Guardar Términos & NOR": "Enregistrer Conditions & NOR",
  "Añadir Evento al Statement of Facts": "Ajouter un Événement au Statement of Facts",
  "Presets Rápidos de Operación": "Préréglages d'Opération Rapides",
  "Inicio Operaciones (100%)": "Début des Opérations (100%)",
  "Lluvia / Mal Tiempo (0%)": "Pluie / Intempéries (0%)",
  "Avería Grúa / Terminal (0%)": "Panne de Grue / Terminal (0%)",
  "Fin de Semana / Festivo (0%)": "Week-end / Jour Férié (0%)",
  "Media Plancha (50%)": "Demi-Starie (50%)",
  "Fin Operaciones (0%)": "Fin des Opérations (0%)",
  "Descripción / Rótulo del Evento": "Description / Libellé de l'Événement",
  "ej. Inicio de carga bodega 1, Lluvia intensa...": "ex. Début chargement cale 1, Forte pluie...",
  "Factor de Cómputo": "Facteur de Décompte",
  "Computa Plancha Completa": "Starie Complète Décomptée",
  "Media Plancha / Operación Parcial": "Demi-Starie / Opération Partielle",
  "Excluido de Plancha / Stop": "Exclu de la Starie / Arrêt",
  "Fecha & Hora Inicio": "Date & Heure de Début",
  "Fecha & Hora Fin (o hito puntual)": "Date & Heure de Fin (ou jalon ponctuel)",
  "Observaciones / Log del Capitán o Agente": "Remarques / Journal du Capitaine ou de l'Agent",
  "Causa de parada, escotillas cerradas, etc.": "Cause d'arrêt, panneaux fermés, etc.",
  "Añadiendo...": "Ajout en cours...",
  "Registrar en SOF": "Enregistrer dans le SOF",
  "Eventos Registrados en SOF": "Événements Enregistrés dans le SOF",
  "No hay eventos registrados en este SOF todavía. Utilice el formulario superior para añadir hitos e intervalos.": "Aucun événement enregistré dans ce SOF pour l'instant. Utilisez le formulaire ci-dessus pour ajouter des jalons et intervalles.",
  "Evento / Hito": "Événement / Jalon",
  "Duración": "Durée",
  "Cómputo": "Décompte",
  "Acción": "Action",
  "Eliminar Evento": "Supprimer l'Événement",
  "Liquidación Demurrage a favor del Armador": "Décompte de Surestaries en faveur de l'Armateur",
  "Liquidación Despatch a favor del Fletador": "Décompte de Dispatch en faveur de l'Affréteur",
  "Plancha Equilibrada (Even)": "Starie Équilibrée (Even)",
  "días computables": "jours décomptés",
  "día": "jour",
  "Imprimir Laytime Statement": "Imprimer le Relevé de Starie",
  "Estado del Expediente Post-Fixture": "Statut du Dossier Post-Fixture",
  "Comparta el cálculo y acuerde la liquidación final entre partes.": "Partagez le calcul et convenez du règlement final entre les parties.",
  "Borrador (Open)": "Brouillon (Open)",
  "Enviado a Partes (Submitted)": "Envoyé aux Parties (Submitted)",
  "Conforme / Liquidado (Agreed)": "Conforme / Réglé (Agreed)",
  "Desglose Cronológico de Plancha Acumulada": "Ventilation Chronologique de la Starie Cumulée",
  // =========================================================================
  // 1. OWNER PORTAL WORKSPACE (OwnerPortalWorkspace.jsx) - FRENCH MARITIME
  // =========================================================================
  // Header, titles & tabs
  "Portal del Armador": "Portail Armateur",
  "Torre de Control": "Tour de Contrôle",
  "Consultas & Vetting": "Demandes & Vetting",
  "Estimador & Viajes": "Estimateur & Voyages",
  "Historial de Recaps": "Historique des Recaps",
  "Histórico Recaps": "Historique des Recaps",
  "SOLICITUDES DE CARGA & VETTING MADRE": "DEMANDES DE CARGAISON & VETTING MADRE",
  "Solicitudes de Carga & Vetting MADRE": "Demandes de Cargaison & Vetting MADRE",
  "🛡️ Solicitudes de Carga & Vetting MADRE": "🛡️ Demandes de Cargaison & Vetting MADRE",
  "Operación Armador": "Opération Armateur",
  "OPERACIÓN ARMADOR": "OPÉRATION ARMATEUR",
  "Operativa Armador": "Opération Armateur",
  "OPERATIVA ARMADOR": "OPÉRATION ARMATEUR",
  "OPÉRATION DE L'EXPÉDITEUR": "OPÉRATION ARMATEUR",
  "Récapituler l'historique": "Historique des Recaps",
  "Protection du propriétaire": "Protection Armateur",
  "Consultas comerciales recibidas de fletadores internacionales. Cada solicitud incluye un informe de Due Diligence automatizado.": "Demandes commerciales reçues d'affréteurs internationaux. Chaque demande inclut un rapport de Due Diligence automatisé.",
  "+ Alta KYC Cargador / Nueva Carga": "+ Enregistrement KYC Affréteur / Nouvelle Cargaison",
  "🛡️ + Alta KYC Cargador / Nueva Carga": "🛡️ + Enregistrement KYC Affréteur / Nouvelle Cargaison",
  "Suscripción Activa": "Abonnement Actif",
  "Trial Vigente": "Essai en Cours",
  "Sesión activa": "Session active",
  "Sin sesión activa": "Aucune session active",

  // Protection Armateur dropdown
  "Protección Armador": "Protection Armateur",
  "Protection Armateur": "Protection Armateur",
  "Mostrar Control y Protección del Armador": "Afficher le Contrôle et la Protection de l'Armateur",
  "Ocultar Control y Protección del Armador": "Masquer le Contrôle et la Protection de l'Armateur",
  "Control y Protección del Armador": "Contrôle et Protection de l'Armateur",
  "CONTROL DE CARGAS REALES": "CONTRÔLE DES CARGAISONS RÉELLES",
  "CADA SOLICITUD INDICA SI EL CARGADOR ES PRINCIPAL DIRECTO O BROKER CON MANDATO Y SI HA ADJUNTADO PRUEBA DOCUMENTAL.": "CHAQUE DEMANDE INDIQUE SI L'AFFRÉTEUR EST PRINCIPAL DIRECT OU COURTIER AVEC MANDAT ET S'IL A JOINT UN JUSTIFICATIF DOCUMENTAIRE.",
  "LAS PUBLICACIONES SIN RESPALDO ENTRAN SEÑALADAS CON ALARMA DE PUBLICACIÓN SIN VERIFICAR.": "LES PUBLICATIONS SANS JUSTIFICATIF ENTRENT AVEC UNE ALERTE DE PUBLICATION NON VÉRIFIÉE.",
  "PROTECCIÓN FRENTE A TANTEOS DE PRECIO": "PROTECTION CONTRE LE TÂTONNEMENT DE PRIX",
  "PUEDES BLOQUEAR DE FORMA PERMANENTE A CUALQUIER CARGADOR SIN PRUEBA O REINCIDENTE PARA NO VOLVER A VER SUS SOLICITUDES.": "VOUS POUVEZ BLOQUER DÉFINITIVEMENT TOUT AFFRÉTEUR SANS PREUVE OU RÉCIDIVISTE POUR NE PLUS VOIR SES DEMANDES.",
  "TUS COSTES INTERNOS, OPEX, BREAK-EVEN Y COTIZACIONES OPERAN BAJO AISLAMIENTO ESTRICTO DE CUENTA.": "VOS COÛTS INTERNES, OPEX, BREAK-EVEN ET COTATIONS FONCTIONNENT SOUS ISOLEMENT STRICT DU COMPTE.",

  // Tabs & Pill bar
  "Radar POL · Armadores": "Radar POL · Armateurs",
  "Radar POL - Armadores": "Radar POL · Armateurs",
  "POL Radar · Owners": "Radar POL · Armateurs",
  "Mi Flota": "Ma Flotte",
  "My Fleet": "Ma Flotte",
  "Radar POL:": "Radar POL :",
  "Radar POL: ": "Radar POL : ",
  "POL Radar:": "Radar POL :",
  "Radar GIS Armador:": "Radar SIG Armateur :",
  "Radar SIG Armateur :": "Radar SIG Armateur :",
  "Portal": "Portail",
  "CRM Email": "CRM E-mail",
  "CRM E-mail": "CRM E-mail",
  "Sin Email": "Sans E-mail",
  "Sans E-mail": "Sans E-mail",
  "No Email": "Sans E-mail",
  "Sin Vincular": "Non Liés",
  "Non Liés": "Non Liés",
  "Unlinked": "Non Liés",
  "Cargados": "En charge",
  "En charge": "En charge",
  "En lastre": "Sur lest",
  "Sur lest": "Sur lest",
  "En lest": "Sur lest",
  "Fondeados": "En rade",
  "En rade": "En rade",
  "Atracados": "À quai",
  "À quai": "À quai",
  "Sin AIS": "Sans AIS",
  "Sans AIS": "Sans AIS",
  "Fondeados / Atracados": "En rade / À quai",
  "Todos": "Tous",
  "Operativa": "En opération",
  "En operación": "En opération",

  // Radar POL Panel
  "Puerto de Carga (POL) Objetivo": "PORT DE CHARGEMENT (POL) CIBLE",
  "PORT DE CHARGEMENT (POL) CIBLE": "PORT DE CHARGEMENT (POL) CIBLE",
  "Target Load Port (POL)": "PORT DE CHARGEMENT (POL) CIBLE",
  "Buscar puerto POL (ej: Algeciras, Rotterdam)...": "Rechercher port POL (ex : Algésiras, Rotterdam)...",
  "Rechercher port POL (ex : Algésiras, Rotterdam)...": "Rechercher port POL (ex : Algésiras, Rotterdam)...",
  "Search POL port (e.g. Algeciras, Rotterdam)...": "Rechercher port POL (ex : Algésiras, Rotterdam)...",
  "Buscar otro puerto...": "Rechercher un autre port...",
  "Radio de Proximidad": "RAYON DE PROXIMITÉ",
  "RAYON DE PROXIMITÉ": "RAYON DE PROXIMITÉ",
  "Proximity Radius": "RAYON DE PROXIMITÉ",
  "Ej: 20000": "Ex : 20000",
  "Ej: 80000": "Ex : 80000",
  "Ej: 13.5": "Ex : 13.5",
  "Calado Máx (m)": "Tirant d'eau Max (m)",
  "Solo fondeados": "Uniquement en rade",
  "Uniquement en rade": "Uniquement en rade",
  "Anchored only": "Uniquement en rade",
  "Solo en lastre": "Uniquement sur lest",
  "Uniquement sur lest": "Uniquement sur lest",
  "Ballast only": "Uniquement sur lest",
  "Actualizar Radar POL": "Actualiser Radar POL",
  "Refresh POL Radar": "Actualiser Radar POL",
  "Explorando AIS & Armadores...": "Exploration AIS & Armateurs...",
  "Scanning AIS & Owners...": "Exploration AIS & Armateurs...",
  "Calculando distancias y lastres al POL...": "Calcul des distances et lests au POL...",
  "Pruebe a ampliar el radio a 600 o 1000 NM, o cambiar los filtros de DWT.": "Essayez d'élargir le rayon à 600 ou 1000 NM, ou de modifier les filtres DWT.",
  "Try increasing radius to 600 or 1000 NM, or adjusting DWT filters.": "Essayez d'élargir le rayon à 600 ou 1000 NM, ou de modifier les filtres DWT.",
  "navires candidats": "navires candidats",
  "buques candidatos": "navires candidats",
  "candidate vessels": "navires candidats",

  // Broker Desk POL Radar FR
  "Radar POL · Buques Próximos": "Radar POL · Navires Proches",
  "Detección AIS de buques abiertos y en lastre alrededor del puerto de carga con contacto de armador": "Détection AIS des navires disponibles et sur lest autour du port de chargement avec contact armateur",
  "Escanear Radar": "Scanner le Radar",
  "Cargando radar...": "Chargement du radar...",
  "Puerto de Carga (POL)": "Port de Chargement (POL)",
  "Buscar puerto o UNLOCODE...": "Rechercher port ou UNLOCODE...",
  "Radio (NM)": "Rayon (NM)",
  "DWT Mínimo": "DWT Minimum",
  "DWT Máximo": "DWT Maximum",
  "Total Candidatos": "Total Candidats",
  "Portal Armador": "Portail Armateur",
  "Con Email CRM": "Avec E-mail CRM",
  "Candidatos Detectados:": "Candidats Détectés :",
  "Filtrar por buque, IMO o armador...": "Filtrer par navire, IMO ou armateur...",
  "Selecciona un puerto para iniciar el barrido": "Sélectionnez un port pour lancer le balayage",
  "Sin candidatos encontrados en este radio": "Aucun candidat trouvé dans ce rayon",
  "Ajusta el radio de búsqueda o los márgenes de DWT para ampliar la detección de buques en lastre.": "Ajustez le rayon de recherche ou les marges de DWT pour élargir la détection des navires sur lest.",
  "Buque / IMO": "Navire / IMO",
  "DWT / Calado": "DWT / Tirant d'eau",
  "Distancia / Días": "Distance / Jours",
  "Estado AIS": "Statut AIS",
  "Contacto": "Contact",
  "En navegación": "En route",
  "Copiar email": "Copier l'e-mail",
  "Pestaña de Trabajo 3: Radar POL (Búsqueda AIS de Buques Próximos)": "Onglet de Travail 3 : Radar POL (Recherche AIS de Navires Proches)",

  // Compatibilidad & Radar POL Unification FR
  "Radar POL · Búsqueda Directa AIS & Proximidad": "Radar POL · Recherche Directe AIS & Proximité",
  "Zero-Leak Activo": "Zero-Leak Actif",
  "Exploración de buques candidatos abiertos y en lastre con identidad y contactos protegidos": "Exploration des navires candidats disponibles et sur lest avec identité et contacts protégés",
  "Exploración en tiempo real de buques próximos al POL con armador, gestor y contacto directo": "Exploration en temps réel des navires proches du POL avec armateur, gestionnaire et contact direct",
  "Escanear Radar POL": "Scanner le Radar POL",
  "Escaneando...": "Balayage en cours...",
  "Disponible vía SeaCharter": "Disponible via SeaCharter",
  "Invitar a cotizar vía SeaCharter": "Inviter à coter via SeaCharter",
  "Identidad protegida · Zero-Leak": "Identité protégée · Zero-Leak",
  "Cruzar en Compatibilidad & Radar POL": "Croiser en Compatibilité & Radar POL",
  "Cruzar carga activa en Compatibilidad y Radar POL": "Croiser la cargaison active dans Compatibilité et Radar POL",
  "Sin email registrado": "Sans e-mail enregistré",
  "Armador Registrado": "Armateur Enregistré",
  "Factor de Estiba & Dimensiones": "Facteur d'Arrimage & Dimensions",
  "Solicitud de cotización iniciada vía SeaCharter. La identidad del armador se revelará al recibir la oferta.": "Demande de cotation initiée via SeaCharter. L'identité de l'armateur sera révélée dès réception de l'offre.",

  // My Fleet Panel & Cards
  "Buscar buque, IMO, puerto o destino...": "Rechercher navire, IMO, port ou destination...",
  "Search vessel, IMO, port or destination...": "Rechercher navire, IMO, port ou destination...",
  "Alta Buque (IMO)": "+ Ajouter Navire (IMO)",
  "+ Alta Buque (IMO)": "+ Ajouter Navire (IMO)",
  "+ Ajouter Navire (IMO)": "+ Ajouter Navire (IMO)",
  "+ Add Vessel (IMO)": "+ Ajouter Navire (IMO)",
  "No hay buques en esta categoría o filtro.": "Aucun navire dans cette catégorie ou ce filtre.",
  "EN RUTA": "EN MER",
  "NAVEGANDO": "EN MER",
  "Sin confirmar": "NON CONFIRMÉ",
  "NON CONFIRMÉ": "NON CONFIRMÉ",
  "Pabellón": "Pavillon",
  "Pabellón Internacional": "Pavillon International",
  "Calado AIS": "TIRANT D'EAU AIS",
  "TIRANT D'EAU AIS": "TIRANT D'EAU AIS",
  "Calado AIS n/d": "Tirant d'eau AIS n/d",
  "Tirant d'eau AIS n/d": "Tirant d'eau AIS n/d",
  "Destino n/d": "Destination n/d",
  "Destination n/d": "Destination n/d",
  "Sin AIS reciente": "Sans AIS récent",
  "Sans AIS récent": "Sans AIS récent",
  "Disponibilidad: Sin confirmar por armador": "Disponibilité : Non confirmée par l'armateur",
  "Disponibilité : Non confirmée par l'armateur": "Disponibilité : Non confirmée par l'armateur",
  "Disponibilidad:": "Disponibilité :",
  "Sin confirmar por armador": "Non confirmée par l'armateur",
  "Pendiente confirmación": "En attente de confirmation",
  "En attente de confirmation": "En attente de confirmation",
  "Flota real vinculada automáticamente desde SeaCharter DataBridge": "Flotte réelle liée automatiquement depuis SeaCharter DataBridge",
  "Fleet real vinculada automáticamente desde SeaCharter DataBridge": "Flotte réelle liée automatiquement depuis SeaCharter DataBridge",
  "\"Fleet real vinculada automáticamente desde SeaCharter DataBridge\"": "\"Flotte réelle liée automatiquement depuis SeaCharter DataBridge\"",
  "\"Flotte royale automatiquement liée depuis SeaCharter DataBridge\"": "\"Flotte réelle liée automatiquement depuis SeaCharter DataBridge\"",
  "Actualizado:": "Mis à jour :",
  "Mis à jour :": "Mis à jour :",
  "Ver en Globo": "Voir sur le Globe",
  "Voir sur le Globe": "Voir sur le Globe",
  "Focus on Globe": "Voir sur le Globe",
  "Edición Rápida": "Édition Rapide",
  "Édition Rapide": "Édition Rapide",
  "Quick Edit": "Édition Rapide",

  // Quick Edit Form
  "Puerto Open": "PORT OPEN",
  "PORT OPEN": "PORT OPEN",
  "Fecha Open": "DATE OPEN",
  "DATE OPEN": "DATE OPEN",
  "Estado Comercial": "STATUT COMMERCIAL",
  "STATUT COMMERCIAL": "STATUT COMMERCIAL",
  "Zona Pública": "ZONE PUBLIQUE",
  "ZONE PUBLIQUE": "ZONE PUBLIQUE",
  "Zona Fletamento": "Zone Affrètement",
  "Zone Affrètement": "Zone Affrètement",
  "Notas Operativas": "NOTES OPÉRATIONNELLES",
  "NOTES OPÉRATIONNELLES": "NOTES OPÉRATIONNELLES",
  "Cancelar": "Annuler",
  "Annuler": "Annuler",
  "Guardar Cambios": "Enregistrer",
  "Guardando…": "Enregistrement...",
  "Enregistrer": "Enregistrer",

  // Globe Popup
  "Tipo:": "Type :",
  "Type :": "Type :",
  "Calado:": "Tirant d'eau :",
  "Tirant d'eau :": "Tirant d'eau :",
  "En lastre (est. AIS)": "Sur lest (est. AIS)",
  "Sur lest (est. AIS)": "Sur lest (est. AIS)",
  "In Ballast (AIS est.)": "Sur lest (est. AIS)",
  "Velocidad:": "Vitesse :",
  "Vitesse :": "Vitesse :",
  "Destino:": "Destination :",
  "Destination :": "Destination :",
  "Posición:": "Position :",
  "Position :": "Position :",

  // Notifications Popover
  "Novedades": "Nouveautés",
  "Nouveautés": "Nouveautés",
  "Marcar todo como visto": "Tout marquer comme lu",
  "Tout marquer comme lu": "Tout marquer comme lu",
  "Cerrar notificaciones": "Fermer les notifications",
  "Sin novedades pendientes": "Aucune nouveauté en attente",
  "Cargador Verificado · Doble Ciego": "Affréteur Vérifié · Double Aveugle",
  "Affréteur Vérifié · Double Aveugle": "Affréteur Vérifié · Double Aveugle",
  "Mandato adjuntado": "Mandat joint",
  "Mandat joint": "Mandat joint",
  "El cargador adjuntó comprobante de mandato de fletamento": "L'affréteur a joint un justificatif de mandat d'affrètement.",
  "Oferta aceptada por cargador": "Offre acceptée par l'affréteur",
  "Offre acceptée par l'affréteur": "Offre acceptée par l'affréteur",
  "El cargador aceptó las condiciones de cotación. Cierre pendiente de tu confirmación": "L'affréteur a accepté les conditions de cotation. Conclusion en attente de votre confirmation.",
  "Estado actualizado": "Statut mis à jour",
  "Statut mis à jour": "Statut mis à jour",

  // Viability & Decision Checklist
  "Checklist de Viabilidad & Toma de Decisión — Armador": "CHECKLIST DE VIABILITÉ & PRISE DE DÉCISION — ARMATEUR",
  "CHECKLIST DE VIABILITÉ & PRISE DE DÉCISION — ARMATEUR": "CHECKLIST DE VIABILITÉ & PRISE DE DÉCISION — ARMATEUR",
  "Panel de Checklist de Viabilidad y Toma de Decisión del Armador": "Panneau de Checklist de Viabilité et Prise de Décision de l'Armateur",
  "Buque sin asignar": "Navire non assigné",
  "Navire non assigné": "Navire non assigné",
  "Actualizar datos desde el Estimador en vivo": "Actualiser les données depuis l'Estimateur en direct",
  "Sincronizar": "Synchroniser",
  "Plegar panel": "Replier le panneau",
  "Checklist de Viabilidad del Armador (7 Controles)": "Checklist de Viabilité de l'Armateur (7 Contrôles)",
  "Validación operativa, física y económica en vivo": "Validation opérationnelle, physique et économique en direct",
  "Buque & DWT": "Navire & DWT",
  "Navire & DWT": "Navire & DWT",
  "Viabilidad Física (Calado & Carga)": "Viabilité Physique (Tirant d'eau & Cargaison)",
  "Viabilité Physique (Tirant d'eau & Cargaison)": "Viabilité Physique (Tirant d'eau & Cargaison)",
  "Ruta & Tramo de Lastre": "Route & Trajet sur Lest",
  "Route & Trajet sur Lest": "Route & Trajet sur Lest",
  "Velocidades & Consumos": "Vitesses & Consommations",
  "Vitesses & Consommations": "Vitesses & Consommations",
  "Búnkeres & Costes Portuarios (PDAs)": "Soutes (Bunkers) & Frais Portuaires (PDAs)",
  "Soutes (Bunkers) & Frais Portuaires (PDAs)": "Soutes (Bunkers) & Frais Portuaires (PDAs)",
  "Laytime & Condiciones de Estiba": "Staries (Laytime) & Conditions d'Arrimage",
  "Staries (Laytime) & Conditions d'Arrimage": "Staries (Laytime) & Conditions d'Arrimage",
  "Flete Mínimo / Break-Even & TCE": "Fret Minimum / Break-Even & TCE",
  "Fret Minimum / Break-Even & TCE": "Fret Minimum / Break-Even & TCE",
  "Pendiente": "En attente",
  "En attente": "En attente",
  "Revisar": "Examiner",
  "Examiner": "Examiner",
  "Resumen de Decisión (Enfoque Armador)": "Résumé de Décision (Approche Armateur)",
  "Résumé de Décision (Approche Armateur)": "Résumé de Décision (Approche Armateur)",
  "Costes de cobertura, flete armador y exposición al riesgo": "Coûts de couverture, fret armateur et exposition aux risques",
  "Coûts de couverture, fret armateur et exposition aux risques": "Coûts de couverture, fret armateur et exposition aux risques",
  "PENDIENTE EVALUACIÓN": "EN ATTENTE D'ÉVALUATION",
  "EN ATTENTE D'ÉVALUATION": "EN ATTENTE D'ÉVALUATION",
  "Copiar Resumen": "Copier le Résumé",
  "Copier le Résumé": "Copier le Résumé",
  "¡Copiado!": "Copié !",
  "Copié !": "Copié !",
  "Break-Even del Viaje": "BREAK-EVEN DU VOYAGE",
  "BREAK-EVEN DU VOYAGE": "BREAK-EVEN DU VOYAGE",
  "Coste unitario mínimo de cobertura": "Coût unitaire minimum de couverture",
  "Coût unitaire minimum de couverture": "Coût unitaire minimum de couverture",
  "Flete Sugerido / Armador": "FRET SUGGÉRÉ / ARMATEUR",
  "FRET SUGGÉRÉ / ARMATEUR": "FRET SUGGÉRÉ / ARMATEUR",
  "Margen:": "Marge :",
  "Marge :": "Marge :",
  "TCE Diario Estimado": "TCE JOURNALIER ESTIMÉ",
  "TCE JOURNALIER ESTIMÉ": "TCE JOURNALIER ESTIMÉ",
  "Sin cálculo de TCE activo": "Aucun calcul TCE actif",
  "Aucun calcul TCE actif": "Aucun calcul TCE actif",
  "Días Totales del Viaje": "JOURS TOTAUX DU VOYAGE",
  "JOURS TOTAUX DU VOYAGE": "JOURS TOTAUX DU VOYAGE",
  "Alertas de Riesgo Operacional (Armador)": "ALERTES DE RISQUE OPÉRATIONNEL (ARMATEUR)",
  "ALERTES DE RISQUE OPÉRATIONNEL (ARMATEUR)": "ALERTES DE RISQUE OPÉRATIONNEL (ARMATEUR)",
  "Factor Clima": "Facteur Climatique",
  "Facteur Climatique": "Facteur Climatique",
  "Demoras en Puerto": "Retards au Port",
  "Retards au Port": "Retards au Port",
  "Tramo de Lastre": "Trajet sur Lest",
  "Trajet sur Lest": "Trajet sur Lest",
  "Sin penalización climática en la ruta.": "Aucune pénalité climatique sur la route.",
  "Aucune pénalité climatique sur la route.": "Aucune pénalité climatique sur la route.",
  "Riesgo de sobrepasar laytime por cadencia de carga/descarga.": "Risque de dépassement des staries en raison des cadences de manutention.",
  "Risque de dépassement des staries en raison des cadences de manutention.": "Risque de dépassement des staries en raison des cadences de manutention.",
  "Tiempos portuarios dentro del rango seguro.": "Temps portuaires dans la plage de sécurité.",
  "Temps portuaires dans la plage de sécurité.": "Temps portuaires dans la plage de sécurité.",
  "Ruta directa sin reposicionamiento.": "Route directe sans repositionnement.",
  "Route directe sans repositionnement.": "Route directe sans repositionnement.",
  "Hoy": "Aujourd'hui",

  // =========================================================================
  // 2. CHARTERER / SHIPPER PORTAL WORKSPACE (ShipperPortalWorkspace.jsx) - FR
  // =========================================================================
  "PORTAL DEL CARGADOR": "PORTAIL AFFRÉTEUR",
  "Portal del Cargador": "Portail Affréteur",
  "Cargador Básico (60€)": "Affréteur de base (60 €)",
  "Cargador PRO (350€)": "Affréteur PRO (350 €)",
  "Nivel 2": "Niveau 2",
  "Nivel 1": "Niveau 1",
  "OPERATIVA CARGADOR": "OPÉRATION AFFRÉTEUR",
  "Operativa Cargador": "Opération Affréteur",
  "FONCTIONNEMENT DU CHARGEUR": "OPÉRATION AFFRÉTEUR",
  "Fonctionnement du chargeur": "Opération Affréteur",
  "Mis Cargas & Respuestas": "Mes Cargaisons & Réponses",
  "📦 Mis Cargas & Respuestas": "📦 Mes Cargaisons & Réponses",
  "Mi Expediente KYC": "Mon Dossier KYC",
  "🛡️ Mi Expediente KYC": "🛡️ Mon Dossier KYC",
  "Radar de Tonelaje (POL)": "Radar de tonnage (POL)",
  "Radar de Tonelaje (POL) en Tiempo Real": "Radar de tonnage (POL) en temps réel",
  "Radar de Tonelaje POL (Tiempo Real)": "Radar de tonnage (POL) (Temps Réel)",
  "Historial de Recaps": "Historique des Recaps",
  "Histórico Recaps": "Historique des Recaps",
  "Historial de Recaps Oficiales": "Historique des Recaps Officiels",
  "Asistente IA MADRE (Exclusivo Plan Cargador PRO)": "Assistant IA MADRE (Exclusif Affréteur PRO)",
  "Ver Charter Party / Recap": "Voir Charter Party / Recap",
  "Ocultar Documento ▲": "Masquer le Document ▲",
  "Documento Contractual (Solo Lectura · Sin datos sensibles)": "Document Contractuel (Lecture Seule · Confidentiel)",
  "Directo": "Direct",
  "Bróker": "Courtier",
  "FIXED · C/P Definitiva": "FIXED · C/P Définitive",
  "Recap Aceptado": "Recap Accepté",
  "En Verificación": "En Cours de Vérification",
  "Recap Pendiente": "Recap En Attente",
  "Récapituler l'historique": "Historique des Recaps",
  "MÓDULOS CORE & MERCADO": "MODULES CORE & MARCHÉ",
  "Reporte de Mercado": "Rapport de Marché",

  // Modal Alta KYC Cargador / Bóveda Documental
  "Alta KYC Cargador / Bóveda Documental": "Inscription KYC Affréteur / Coffre-fort Documentaire",
  "Conexión Zero-Leak con DataBridge Core PRO · Motor 5 Pilares": "Connexion Zero-Leak avec DataBridge Core PRO · Moteur 5 Piliers",
  "1. Datos Corporativos": "1. Données Corporatives",
  "2. Bóveda Documental KYC": "2. Coffre-fort Documentaire KYC",
  "3. Solicitud de Carga (Opcional)": "3. Demande de Cargaison (Optionnel)",
  "🔍 Autocompletar desde DataBridge Lookup (Opcional)": "🔍 AUTO-COMPLÉTER DEPUIS DATABRIDGE LOOKUP (OPTIONNEL)",
  "Autocompletar desde DataBridge Lookup (Opcional)": "AUTO-COMPLÉTER DEPUIS DATABRIDGE LOOKUP (OPTIONNEL)",
  "AUTO-COMPLÉTER DEPUIS DATABRIDGE LOOKUP (OPTIONNEL)": "AUTO-COMPLÉTER DEPUIS DATABRIDGE LOOKUP (OPTIONNEL)",
  "Razón Social / Nombre Legal *": "RAISON SOCIALE / NOM LÉGAL *",
  "Razón Social de la Empresa": "Raison Sociale de l'Entreprise",
  "NIF / CIF / Tax ID (VAT) *": "NIF / CIF / N° TVA / TAX ID *",
  "NIF / CIF / VAT Number": "NIF / CIF / N° TVA",
  "País de Registro": "Pays d'Enregistrement",
  "País ISO-2 *": "PAYS D'ENREGISTREMENT / ISO-2 *",
  "Dirección Fiscal": "ADRESSE FISCALE",
  "Email Operativo": "E-mail Opérationnel",
  "Email Corporativo de Contacto *": "E-MAIL OPÉRATIONNEL / CONTACT *",
  "Fecha de Constitución": "DATE DE CONSTITUTION",
  "Persona de Contacto": "Personne de Contact",
  "Representante Legal": "PERSONNE DE CONTACT / REPRÉSENTANT LÉGAL",
  "Dominio Web Corporativo": "DOMAINE WEB CORPORATIF",
  "Cancelar": "Annuler",
  "Siguiente: Documentación →": "Suivant : Documentation →",
  "Siguiente: Carga / Finalizar →": "Suivant : Cargaison / Terminer →",
  "← Anterior": "← Précédent",
  "¡Alta KYC Completada con Éxito!": "Inscription KYC Réussie !",
  "Cerrar y Ver Solicitudes": "Fermer et Voir les Demandes",

  // Mon Dossier KYC
  "Estado Oficial de Cumplimiento": "STATUT OFFICIEL DE CONFORMITÉ",
  "ESTADO OFICIAL DE CUMPLIMIENTO": "STATUT OFFICIEL DE CONFORMITÉ",
  "Bóveda KYC & Verificación DataBridge": "Coffre-fort KYC & Vérification DataBridge",
  "Sello de verificación mercantil emitido a través de la integración Zero-Leak con DataBridge Hub.": "Sceau de vérification commerciale émis via l'intégration Zero-Leak avec DataBridge Hub.",
  "Sincronizar Estado KYC": "Synchroniser le Statut KYC",
  "Subir / Actualizar Documentación": "Téléverser / Mettre à jour la Documentation",
  "○ Sin Expediente KYC (Consulta Externa)": "Aucun Dossier KYC (Consultation Externe)",
  "Sin Expediente KYC (Consulta Externa)": "Aucun Dossier KYC (Consultation Externe)",
  "Índice de Riesgo:": "Indice de Risque :",
  "Índice de Confianza:": "Indice de Confiance :",
  "Riesgo: Pendiente": "Indice de Risque : En attente",
  "Riesgo": "Risque",
  "Confianza": "Confiance",
  "País:": "Pays :",
  "País": "Pays",
  "Vigencia:": "Validité :",
  "Vigencia": "Validité",
  "Datos Corporativos Verificados": "DONNÉES CORPORATIVES VÉRIFIÉES",
  "DATOS CORPORATIVOS VERIFICADOS": "DONNÉES CORPORATIVES VÉRIFIÉES",
  "Razón Social": "Raison Sociale",
  "NIF / CIF / VAT": "NIF / CIF / N° TVA",
  "No especificado": "Non spécifié",
  "Domicilio Fiscal": "Adresse Fiscale",
  "Registrado en expediente": "Enregistré dans le dossier",
  "Email Corporativo": "E-mail Corporatif",
  "No informado": "Non renseigné",
  "Vigencia Documental": "Validité Documentaire",
  "Pendiente de auditoría": "En attente d'audit",
  "Garantía de Privacidad Zero-Leak": "Garantie de Confidentialité Zero-Leak",
  "Sus escrituras constitutivas, balances contables y documentos oficiales permanecen encriptados en la Bóveda Segura de DataBridge. Los armadores de buques únicamente pueden ver el sello de validación mercantil y el nivel de solvencia otorgado, protegiendo totalmente la confidencialidad de su empresa.": "Vos statuts, bilans comptables et documents officiels restent chiffrés dans le Coffre-fort Sécurisé de DataBridge. Les armateurs peuvent uniquement visualiser le sceau de validation commerciale et le niveau de solvabilité accordé, protégeant ainsi totalement la confidentialité de votre entreprise.",

  // Mes Cargaisons & Réponses - KPIs
  "Cargas Publicadas": "CARGAISONS PUBLIÉES",
  "CARGAS PUBLICADAS": "CARGAISONS PUBLIÉES",
  "Esperando Oferta": "EN ATTENTE D'OFFRE",
  "ESPERANDO OFERTA": "EN ATTENTE D'OFFRE",
  "Cotizaciones Recibidas": "COTATIONS REÇUES",
  "COTIZACIONES RECIBIDAS": "COTATIONS REÇUES",
  "Total histórico de requerimientos": "Total historique des demandes",
  "Activas en la bandeja de armadores": "Actives dans la boîte des armateurs",
  "Ofertas de flete remitidas por armadores": "Offres de fret transmises par les armateurs",

  // Mes Cargaisons & Réponses - Filtros y tabla
  "Todas": "Toutes",
  "TODAS": "TOUTES",
  "Pendientes": "En attente",
  "PENDIENTES": "EN ATTENTE",
  "Cotizadas": "Cotées",
  "COTIZADAS": "COTÉES",
  "Contraoferta": "Contre-offre",
  "CONTRAOFERTA": "CONTRE-OFFRE",
  "Oferta Aceptada": "Offre Acceptée",
  "OFERTA ACEPTADA": "OFFRE ACCEPTÉE",
  "Contacto Abierto": "Contact Ouvert",
  "CONTACTO ABIERTO": "CONTACT OUVERT",
  "Rechazadas": "Rejetées",
  "RECHAZADAS": "REJETÉES",
  "Descartada": "Déclinée",
  "DESCARTADA": "DÉCLINÉE",
  "Actualizar": "Actualiser",
  "Ruta & Carga": "ROUTE & CARGAISON",
  "Laycan & Condiciones": "LAYCAN & CONDITIONS",
  "Verificación": "VÉRIFICATION",
  "Estado": "STATUT",
  "Acción": "ACTION",
  "Prueba Adjunta": "Justificatif Joint",
  "Sin prueba": "Sans justificatif",
  "Ver detalle →": "Voir détail →",

  // Detalle (PASO 1/6)
  "Volver a la lista": "Retour à la liste",
  "← Volver a la lista": "← Retour à la liste",
  "Cerrar": "Fermer",
  "✕ Cerrar": "✕ Fermer",
  "Paso": "ÉTAPE",
  "Paso 1/6": "ÉTAPE 1/6",
  "PASO 1/6": "ÉTAPE 1/6",
  "Pendiente de Cotización": "En attente de Cotation",
  "ESPERANDO CONTRAPARTE": "EN ATTENTE DE CONTREPARTIE",
  "TU TURNO": "À VOTRE TOUR",
  "CERRADO · FIXED": "CONCLU · FIXED",
  "Progreso del Expediente": "Progression du Dossier",
  "1 de 6 hitos completados": "1 sur 6 jalons complétés",
  "Próxima Acción:": "Prochaine Action :",
  "Esperando cotización de armadores verificados": "En attente de cotation d'armateurs vérifiés.",
  "En espera de cotización de armadores verificados": "En attente de cotation d'armateurs vérifiés.",
  "Custodiado": "Gardé",
  "Verificado": "Vérifié",
  "1. Datos de Carga & Prueba Documental": "1. DONNÉES DE CARGAISON & JUSTIFICATIF DOCUMENTAIRE",
  "Carga Activa · Prueba Adjunta": "Cargaison Active · Justificatif Joint",
  "Carga Activa": "Cargaison Active",
  "Carga Inactiva": "Cargaison Inactive",
  "2. Respuestas / Contacto Directo": "2. RÉPONSES / CONTACT DIRECT",
  "Activa en la mesa de brókers verificados": "Active sur le bureau de courtiers vérifiés",
  "Activa en bolsa de armadores y mesa de brókers": "Active sur la bourse d'armateurs et le bureau de courtiers",
  "Activa en la bolsa de armadores": "Active sur la bourse d'armateurs",
  "3. Seguimiento": "3. SUIVI",
  "Publicada:": "Publiée :",

  // Radar de tonnage (POL)
  "Radar Ciego de Tonelaje (POL)": "RADAR AVEUGLE DE TONNAGE (POL)",
  "RADAR CIEGO DE TONELAJE (POL)": "RADAR AVEUGLE DE TONNAGE (POL)",
  "MODO CIEGO PROTEGIDO (ANTI-BYPASS)": "MODE AVEUGLE PROTÉGÉ (ANTI-BYPASS)",
  "Puerto de Carga (POL) *": "PORT DE CHARGEMENT (POL) *",
  "Radio de Búsqueda": "RAYON DE RECHERCHE",
  "Calado (m)": "TIRANT D'EAU (M)",
  "Buscando...": "Recherche en cours...",
  "Actualizar Radar": "Actualiser le Radar",
  "Solo fondeados": "Uniquement en rade",
  "Solo en lastre": "Uniquement sur lest",

  // Historique des Recaps
  "Doble Ciego Activo: Vista confidencial filtrada para el cargador": "Double Aveugle Actif : Vue confidentielle filtrée pour l'affréteur",
  "Copiar": "Copier",
  "Copiado": "Copié",
  "Mercancía / Cantidad": "MARCHANDISE / QUANTITÉ",
  "MERCANCÍA / CANTIDAD": "MARCHANDISE / QUANTITÉ",
  "Flete Acordado": "FRET CONVENU",
  "FLETE ACORDADO": "FRET CONVENU",
  "Términos de Flete": "CONDITIONS DE FRET",
  "TÉRMINOS DE FLETE": "CONDITIONS DE FRET",
  "Buque Asignado": "NAVIRE ASSIGNÉ",
  "BUQUE ASIGNADO": "NAVIRE ASSIGNÉ",
  "Copia Oficial (Solo Lectura · Sin datos sensibles)": "COPIE OFFICIELLE (LECTURE SEULE · SANS DONNÉES SENSIBLES)",
  "COPIA OFICIAL (SOLO LECTURA · SIN DATOS SENSIBLES)": "COPIE OFFICIELLE (LECTURE SEULE · SANS DONNÉES SENSIBLES)",

  // =========================================================================
  // 6. BROKER DESK & BROKER MODE (FRENCH MARITIME)
  // =========================================================================
  "BROKER DESK": "BROKER DESK",
  "Broker Desk": "Broker Desk",
  "Mesa de Operaciones Broker": "Bureau Courtier",
  "Mesa Broker": "Bureau Courtier",
  "Vista Broker": "Vue Courtier",
  "Vista Broker (Shipbroker)": "Vue Courtier (Shipbroker)",
  "Brokerage Commission (%)": "Commission de courtage (%)",
  "Comisión Estimada del Broker (USD)": "Commission de courtage estimée (USD)",
  "Comisión Broker Estimada": "Commission de courtage estimée",
  "Comisiones (Brokerage)": "Commissions (Courtage)",
  "Operaciones Activas": "Opérations Actives",
  "Operaciones Activas:": "Opérations Actives :",
  "OPERACIONES ACTIVAS:": "OPÉRATIONS ACTIVES :",
  "Por Caducar (<24h)": "EXPIRATION (<24H)",
  "Por Caducar (<24h):": "EXPIRATION (<24H) :",
  "POR CADUCAR (<24H):": "EXPIRATION (<24H) :",
  "Comisión en Pipeline": "Commission en Pipeline",
  "Comisión en Pipeline:": "Commission en Pipeline :",
  "Comisión Cerrada": "Commission Clôturée",
  "Comisión Cerrada:": "Commission Clôturée :",
  "Cargas & Filtros": "Cargaisons & Filtres",
  "Motor de Matching": "Moteur de Matching",
  "Pipeline Fixtures": "Pipeline de Fixtures",
  "Pipeline de Fixtures": "Pipeline de Fixtures",
  "Mercado & Matching": "Marché & Matching",
  "Mercado & Cargas": "Marché & Cargaisons",
  "Barcos Open": "Bateaux Ouverts",
  "Mi Cartera": "Mon Portefeuille",
  "Armadores": "Armateurs",
  "Cargadores": "Affréteurs",
  "Agentes Origen": "Agents Origine",
  "Agentes Destino": "Agents Destination",
  "Simular Viaje": "Simuler Voyage",
  "Simular Viaje →": "Simuler Voyage →",
  "+ A Pipeline": "+ Pipeline",
  "+ Pipeline": "+ Pipeline",
  "Generar Circular": "Générer une circulaire",
  "Generar una circular": "Générer une circulaire",
  "Generar Circular (BCC)": "Générer une circulaire (BCC)",
  "Demander PDA": "Demander PDA",
  "Solicitar PDA": "Demander PDA",
  "Solicitar PDA (BCC)": "Demander PDA (BCC)",
  "Oferta Blind": "Offre en Aveugle",
  "Oferta Blind (Ocultar identidad del cargador)": "Offre en Aveugle (Masquer l'identité de l'affréteur)",
  "Todos los brokers": "Tous les courtiers",
  "Todos los brókers": "Tous les courtiers",
  "Todos los courtiers": "Tous les courtiers",
  "Tous les courtiers": "Tous les courtiers",
  "Todos los Corredores": "Tous les Corridors",
  "Tous les Corridors": "Tous les Corridors",
  "DOBLE CIEGO ACTIVO — Identidad del cargador confidencial hasta aceptación y confirmación mutua": "DOUBLE AVEUGLE ACTIF · Identité de l'affréteur confidentielle jusqu'à acceptation et confirmation mutuelles.",
  "DOBLE CIEGO ACTIVO · Identidad del cargador confidencial hasta aceptación y confirmación mutua": "DOUBLE AVEUGLE ACTIF · Identité de l'affréteur confidentielle jusqu'à acceptation et confirmation mutuelles.",
  "DOBLE CIEGO ACTIVO · Identité de l'affréteur confidentielle jusqu'à acceptation et confirmation mutuelles.": "DOUBLE AVEUGLE ACTIF · Identité de l'affréteur confidentielle jusqu'à acceptation et confirmation mutuelles.",
  "Cargas Disponibles": "CARGAISONS DISPONIBLES",
  "CARGAS DISPONIBLES": "CARGAISONS DISPONIBLES",
  "CARGAISONS DISPONIBLES": "CARGAISONS DISPONIBLES",
  "Limpiar caducadas": "Effacer les expirées",
  "Limpiar expiradas": "Effacer les expirées",
  "Effacer les expirées": "Effacer les expirées",
  "Solo Activas": "Actives uniquement",
  "Solo activas": "Actives uniquement",
  "Activas únicamente": "Actives uniquement",
  "Actives uniquement": "Actives uniquement",
  "Mandato Adjunto": "MANDAT JOINT",
  "MANDATO ADJUNTO": "MANDAT JOINT",
  "MANDAT JOINT": "MANDAT JOINT",
  "Expediente / Mandato": "Dossier / Mandat",
  "Dossier / Mandat": "Dossier / Mandat",
  "buques compatibles": "navires compatibles",
  "buque compatible": "navire compatible",
  "navires compatibles": "navires compatibles",
  "Flota sugerida": "FLOTTE SUGGÉRÉE",
  "Flota sugerida:": "FLOTTE SUGGÉRÉE :",
  "FLOTA SUGERIDA": "FLOTTE SUGGÉRÉE",
  "FLOTTE SUGGÉRÉE": "FLOTTE SUGGÉRÉE",
  "FLOTTE SUGGÉRÉE :": "FLOTTE SUGGÉRÉE :",
  "Localizar": "Localiser",
  "Localiser": "Localiser",
  "Sin buque seleccionado. La PDA se abrirá con los datos del expediente / TBN. Puedes seleccionar un buque en la pestaña": "Aucun navire sélectionné. La PDA s'ouvrira avec les données du dossier / TBN. Vous pouvez sélectionner un navire dans l'onglet",
  "Aucun navire sélectionné. La PDA s'ouvrira avec les données du dossier / TBN. Vous pouvez sélectionner un navire dans l'onglet « Armateurs ».": "Aucun navire sélectionné. La PDA s'ouvrira avec les données du dossier / TBN. Vous pouvez sélectionner un navire dans l'onglet « Armateurs ».",
  "No hay barcos open que coincidan": "Aucun navire open correspondant",
  "Aucun navire open correspondant": "Aucun navire open correspondant",
  "Pegar List": "Coller la Liste",
  "Pegar Lista": "Coller la Liste",
  "Coller la Liste": "Coller la Liste",
  "Sin contactos en esta vista": "Aucun contact dans cette vue",
  "Ningún contacto en esta vista": "Aucun contact dans cette vue",
  "Aucun contact dans cette vue": "Aucun contact dans cette vue",
  "+ Nuevo Contacto": "+ Nouveau Contact",
  "+ Nouveau Contact": "+ Nouveau Contact",
  "Archivar cerrados / expirados": "Archiver clôturés / expirés",
  "Archiver clôturés / expirés": "Archiver clôturés / expirés",
  "OFERTA ENVIADA (Pendiente de Cargador)": "OFFRE ENVOYÉE (EN ATTENTE AFFRÉTEUR)",
  "OFERTA ENVIADA (PENDIENTE CARGADOR)": "OFFRE ENVOYÉE (EN ATTENTE AFFRÉTEUR)",
  "OFFRE ENVOYÉE (EN ATTENTE AFFRÉTEUR)": "OFFRE ENVOYÉE (EN ATTENTE AFFRÉTEUR)",
  "Armador Vinculado": "ARMATEUR LIÉ",
  "ARMADOR VINCULADO": "ARMATEUR LIÉ",
  "ARMATEUR LIÉ": "ARMATEUR LIÉ",
  "Armador Confirmado": "ARMATEUR CONFIRMÉ",
  "ARMADOR CONFIRMADO": "ARMATEUR CONFIRMÉ",
  "ARMATEUR CONFIRMÉ": "ARMATEUR CONFIRMÉ",
  "Gestionar →": "Gérer →",
  "Gérer →": "Gérer →",
  "1 Fixed": "1 Fermée",
  "1 Fermée": "1 Fermée",
  "Fixed": "Fermée",
  "Fermée": "Fermée",
  "Actualizar": "Actualiser",
  "Actualiser": "Actualiser",
  "Refrescar": "Actualiser",
  "9 OFERTAS RECIBIDAS · DESDE $5.00/MT · VER TODAS →": "9 OFFRES REÇUES · DÈS $5.00/MT · TOUT VOIR →",
  "9 ofertas recibidas · Desde $5.00/MT · Ver todas →": "9 OFFRES REÇUES · DÈS $5.00/MT · TOUT VOIR →",
  "9 OFFRES REÇUES · DÈS $5.00/MT · TOUT VOIR →": "9 OFFRES REÇUES · DÈS $5.00/MT · TOUT VOIR →",

  // Vetting MADRE & Detalle de Consulta
  "2. VETTING MADRE & EVALUACIÓN": "2. VETTING MADRE & ÉVALUATION",
  "2. Vetting MADRE & Evaluación": "2. VETTING MADRE & ÉVALUATION",
  "3. CONTACTO DIRECTO DEL CARGADOR": "3. CONTACT DIRECT DE L'AFFRÉTEUR",
  "3. Contacto Directo del Cargador": "3. Contact Direct de l'Affréteur",
  "Ver estado en Recap & Charter Party →": "Voir l'état dans Recap & Charter Party →",
  "Ir a 3. Recap & Charter Party →": "Aller à 3. Recap & Charter Party →",
  "El Armador emitirá el Fixture Recap oficial desde su portal; podrás revisarlo y confirmarlo en la pestaña 3. Recap & Charter Party.": "L'Armateur émettra le Fixture Recap officiel depuis son portail ; vous pourrez le réviser et le confirmer dans l'onglet 3. Recap & Charter Party.",
  "Revisar y Confirmar Fixture Recap →": "Réviser et Confirmer le Fixture Recap →",
  "Emitir y Enviar Fixture Recap →": "Émettre et Envoyer le Fixture Recap →",
  "Ver Fixture Recap Emitido →": "Voir le Fixture Recap Émis →",
  "Fixture Recap Definitivo Emitido por el Armador": "Fixture Recap Définitif Émis par l'Armateur",
  "Fixture Recap Definitivo Transmitido por el Bróker": "Fixture Recap Définitif Transmis par le Courtier",
  "Enviar Observaciones al Armador": "Envoyer des remarques à l'Armateur",
  "Enviar Observaciones al Bróker": "Envoyer des remarques au Courtier",
  "Charter Party (GENCON 94) Emitida para Verificación": "Charte-Partie (GENCON 94) Émise pour Vérification",
  "Charter Party (GENCON 94) Emitida por el Bróker": "Charte-Partie (GENCON 94) Émise par le Courtier",
  "Escribir email": "Écrire un email",
  "Preparar Email / Fixture Recap": "Préparer Email / Fixture Recap",
  "Enviar Fixture Recap por Email": "Envoyer le Fixture Recap par Email",
  "MANDATO DE CARGA VERIFICADO · CARGA REAL (ZERO-LEAK)": "MANDAT DE CARGAISON VÉRIFIÉ · CARGAISON RÉELLE (ZERO-LEAK)",
  "Prueba Documental / Mandato de Carga Original (Desbloqueado tras Recap)": "Preuve Documentaire / Mandat de Cargaison Original (Déverrouillé après Recap)",
  "Bloquear cargador": "Bloquer l'affréteur",
  "FIXED · CHARTER PARTY DEFINITIVA": "FIXED · CHARTE-PARTIE DÉFINITIVE",
  "Calcular con Cerebro.ia": "Calculer avec Cerebro.ia",
  "Recalcular con Cerebro.ia": "Recalculer avec Cerebro.ia",
  "Inmediato a Abierto": "Immédiat à Ouvert",
  "Inmediato - Abierto": "Immédiat - Ouvert",
  "Inmediato — Abierto": "Immédiat — Ouvert",
  "Immediat a Ouvert": "Immédiat à Ouvert",
  "Immédiat a Ouvert": "Immédiat à Ouvert",
  "Alcance:": "Portée :",
  "Fecha:": "Date :",
  "(100 = Óptimo, 0 = Riesgo Alto)": "(100 = Optimal, 0 = Risque Élevé)",
  "Carga de Cargador Verificado en SeaCharter · Canalizada por Bróker (Doble Ciego)": "Cargaison d'Affréteur Vérifié sur SeaCharter · Canalisée par Courtier (Double Aveugle)",
  "SELLO DIGITAL DE CONFORMIDAD · FIXTURE & CHARTER PARTY FIXED": "SCEAU NUMÉRIQUE DE CONFORMITÉ · FIXTURE & CHARTE-PARTIE FIXED",
  "OFICIAL BIMCO 1994": "OFFICIEL BIMCO 1994",
  "REFERENCIA C/P:": "RÉFÉRENCE C/P :",
  "FECHA EMISIÓN:": "DATE D'ÉMISSION :",
  "VERIFICACIÓN ARMADOR:": "VÉRIFICATION ARMATEUR :",
  "VERIFICACIÓN CARGADOR:": "VÉRIFICATION AFFRÉTEUR :",

  // Modal Vetting MADRE (DataBridge Zero-Leak)
  "Auditoría de Vetting MADRE · Zero-Leak": "Audit Vetting MADRE · Zero-Leak",
  "AUDITORÍA DE VETTING MADRE · ZERO-LEAK": "AUDIT VETTING MADRE · ZERO-LEAK",
  "Fletador:": "Affréteur :",
  "Sincronizar Vetting Live (DataBridge)": "Synchroniser Vetting Live (DataBridge)",
  "Verificación de Identidad Corporativa (5 Pilares DataBridge)": "VÉRIFICATION D'IDENTITÉ CORPORATIVE (5 PILIERS DATABRIDGE)",
  "VERIFICACIÓN DE IDENTIDAD CORPORATIVA (5 PILARES DATABRIDGE)": "VÉRIFICATION D'IDENTITÉ CORPORATIVE (5 PILIERS DATABRIDGE)",
  "Razón Social:": "Raison Sociale :",
  "País / Jurisdicción:": "Pays / Juridiction :",
  "Nivel KYC:": "Niveau KYC :",
  "Nivel 2 (Auditado formal)": "Niveau 2 (Audité formel)",
  "Nivel 1 (Estándar)": "Niveau 1 (Standard)",
  "Nivel 0 (Sin Bóveda / Pendiente)": "Niveau 0 (Sans Coffre-fort / En attente)",
  "Estado Sanciones:": "Statut Sanctions :",
  "Vigencia Documental:": "Validité Documentaire :",
  "Veredicto Comercial:": "Verdict Commercial :",
  "Pendiente de sincronización": "En attente de synchronisation",
  "Custodia Documental Zero-Leak": "Garde Documentaire Zero-Leak",
  "Entidad mercantil validada mediante Bóveda KYC DataBridge. Escrituras, balances y datos bancarios custodiados bajo confidencialidad estricta (Zero-Leak).": "Entité commerciale validée via le Coffre-fort KYC DataBridge. Statuts, bilans et coordonnées bancaires conservés sous stricte confidentialité (Zero-Leak).",
  "Acreditación de Mandato de Carga (Zero-Leak)": "ACCRÉDITATION DU MANDAT DE CARGAISON (ZERO-LEAK)",
  "ACREDITACIÓN DE MANDATO DE CARGA (ZERO-LEAK)": "ACCRÉDITATION DU MANDAT DE CARGAISON (ZERO-LEAK)",
  "VALIDADO POR BRÓKER": "VALIDÉ PAR COURTIER",
  "Validado por Bróker": "Validé par Courtier",
  "ESTADO:": "STATUT :",
  "Estado:": "Statut :",
  "Verificado por Bróker": "Vérifié par Courtier",
  "Depositado y Custodiado": "Déposé et Conservé",
  "Mandato Verificado OK": "Mandat Vérifié OK",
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
  "Mercancía:": "Marchandise :",
  "Volumen:": "Volume :",
  "Condiciones Flete:": "Conditions de Fret :",
  "Ritmo POL:": "Cadence POL :",
  "Ritmo POD:": "Cadence POD :",
  "MT/día": "MT/j",
  "Buque de Flota Designado:": "NAVIRE DE FLOTTE DÉSIGNÉ :",
  "BUQUE DE FLOTA DESIGNADO:": "NAVIRE DE FLOTTE DÉSIGNÉ :",
  "Cerrar": "Fermer",

  // Broker Desk (BRK) Gestionar Fixture y Modal PDA
  "Gestionar Fixture": "Gérer le Fixture",
  "Archivar": "Archiver",
  "← Volver a tabla Pipeline": "← Retour au Pipeline",
  "Por favor indique el email de la agencia consignataria": "Veuillez indiquer l'e-mail de l'agence consignataire",
  "Oferta Ciega Enviada": "Offre à l'Aveugle Envoyée",
  "Sin Mandato": "Sans Mandat",
  "Aviso: Carga sin prueba documental registrada": "Avis : Cargaison sans justificatif documentaire enregistré",
  "Armador cotizó tarifa y condiciones de flete": "L'armateur a coté le taux et les conditions de fret",
  "Oferta ciega enviada al cargador con buque vinculado": "Offre à l'aveugle envoyée à l'affréteur avec navire lié",
  "Esperando aceptación del cargador y desbloqueo NDA": "En attente d'acceptation de l'affréteur et déverrouillage NDA",
  "Generación de borrador contractual y nominación de flota": "Génération du projet contractuel et nomination de flotte",
  "Emisión de Charter Party definitiva y cierre de expediente": "Émission de la Charte-partie définitive et clôture du dossier",
  "ENVIAR OFERTA CIEGA AL CLIENTE (EMAIL AUTOMÁTICO)": "ENVOYER UNE OFFRE À L'AVEUGLE AU CLIENT (E-MAIL AUTOMATIQUE)",
  "Paso 2/6 completado · Cotización del Armador recibida · Pendiente de envío al cliente": "Étape 2/6 complétée · Cotation Armateur reçue · En attente d'envoi au client",
  "PASO 2/6 · PENDIENTE ENVÍO": "ÉTAPE 2/6 · EN ATTENTE D'ENVOI",
  "TARIFA CIEGA CLIENTE ($/MT) *": "TAUX AVEUGLE CLIENT ($/MT) *",
  "EMAIL DEL CLIENTE *": "E-MAIL DU CLIENT *",
  "Nota Comercial Ciega (sin datos del armador)": "Note commerciale à l'aveugle (sans données armateur)",
  "NOTA COMERCIAL CIEGA (SIN DATOS DEL ARMADOR)": "NOTE COMMERCIALE À L'AVEUGLE (SANS DONNÉES ARMATEUR)",
  "Enviar Oferta Ciega al Cliente (Email Automático)": "Envoyer l'Offre à l'Aveugle au Client (E-mail Automatique)",
  "OFERTAS DE ARMADORES DEL EMBARQUE": "OFFRES D'ARMATEURS POUR L'EXPÉDITION",
  "Comparativa apilada de todas las ofertas y decisión manual del bróker": "Comparatif cumulé de toutes les offres et décision manuelle du courtier",
  "+ Oferta Manual": "+ Offre Manuelle",
  "Sin ofertas de armadores registradas aún para este embarque": "Aucune offre d'armateur enregistrée pour cette expédition",
  "Envíe una Circular Marítima para emitir Magic Links únicos o registre una oferta manual.": "Envoyez une Circulaire Maritime pour émettre des Magic Links uniques ou enregistrez une offre manuelle.",
  "AVISO DE MANDATO": "AVIS DE MANDAT",
  "Subir Mandato a Bóveda": "Téléverser le Mandat au Coffre-fort",
  "RESUMEN COMERCIAL": "RÉSUMÉ COMMERCIAL",
  "Tarifa Flete": "Taux de Fret",
  "Comisión Bruta": "Commission Brute",
  "ARMADOR & BUQUE NOMINADO": "ARMATEUR & NAVIRE NOMMÉ",
  "Armador & Buque Nominado": "ARMATEUR & NAVIRE NOMMÉ",
  "PENDIENTE CONFIRMACIÓN ARMADOR": "EN ATTENTE CONFIRMATION ARMATEUR",
  "Pendiente Confirmación Armador": "EN ATTENTE CONFIRMATION ARMATEUR",
  "Confirmar Armador": "Confirmer l'Armateur",
  "CAMBIO DE FASE": "CHANGEMENT DE PHASE",
  "Estado actual:": "Statut actuel :",
  "→ Firme": "→ Ferme",
  "ACCIONES OPERATIVAS": "ACTIONS OPÉRATIONNELLES",
  "NOTAS PRIVADAS (SEGUIMIENTO)": "NOTES PRIVÉES (SUIVI)",
  "Guardar Notas": "Enregistrer les Notes",
  "COSTES PORTUARIOS / PDAS (ORIGEN & DESTINO)": "FRAIS PORTUAIRES / PDAS (ORIGINE & DESTINATION)",
  "Costes Portuarios / PDAs (Origen & Destino)": "Frais Portuaires / PDAs (Origine & Destination)",
  "Bóveda de cotizaciones por agente y conexión directa a la Calculadora": "Coffre-fort des cotations par consignataire et lien direct vers le Calculateur",
  "Origen · POL": "Origine · POL",
  "Destino · POD": "Destination · POD",
  "Tramo de Carga (POL):": "Escale Chargement (POL) :",
  "Tramo de Carga (POL)": "Escale Chargement (POL)",
  "Marcar Solicitada": "Marquer Demandée",
  "Invitar Consignatario (Enlace PDA)": "Inviter le Consignataire (Lien PDA)",
  "+ Añadir PDA": "+ Ajouter PDA",
  "Añadir PDA": "+ Ajouter PDA",
  "No hay cotizaciones de PDA archivadas para este tramo.": "Aucune cotation PDA archivée pour cette escale.",
  "CIRCUITO CERRADO: FIXTURE RECAP & CHARTER PARTY": "CIRCUIT FERMÉ : FIXTURE RECAP & CHARTE-PARTIE",
  "Flujo formal y seguro entre Bróker, Armador y Cargador": "Flux formel et sécurisé entre Courtier, Armateur et Affréteur",
  "Enviar / Reenviar Borrador de Recap al Armador (Email Automático)": "Envoyer / Renvoyer le Projet de Recap à l'Armateur (E-mail Automatique)",
  "Email del Armador / Operador *": "E-mail de l'Armateur / Opérateur *",
  "Nota Opcional para el Correo": "Note Optionnelle pour l'E-mail",
  "Reenviar Borrador al Armador": "Renvoyer le Projet à l'Armateur",
  "Paso 4 · Enviar / Reenviar Fixture Recap Definitivo al Cargador": "Étape 4 · Envoyer / Renvoyer le Fixture Recap Définitif à l'Affréteur",
  "Email del Cargador / Fletador *": "E-mail de l'Affréteur *",
  "Enviar Recap Definitivo al Cargador": "Envoyer le Recap Définitif à l'Affréteur",
  "Costes Portuarios y Solicitud de PDA (Consignatario)": "Frais Portuaires et Demande de PDA (Consignataire)",
  "Puerto / Escala *": "Port / Escale *",
  "Nombre Agencia": "Nom de l'Agence",
  "Email Consignatario *": "E-mail Consignataire *",
  "Proteger nominación de agencia en CP": "Protéger la nomination d'agence en C/P",
  "Solicitar PDA (Consignatario)": "Demander PDA (Consignataire)",
  "No hay expediente formal de Recap/CP activo aún para este fixture.": "Aucun dossier formel de Recap/C/P actif pour ce fixture.",
  "+ Iniciar Borrador de Recap para Armador": "+ Initier le Projet de Recap pour l'Armateur",
  "Iniciar Borrador de Recap para Armador": "+ Initier le Projet de Recap pour l'Armateur",
  "Solicitud de PDA (Costes Portuarios)": "Demande de PDA (Frais Portuaires)",
  "Petición formal de proforma de gastos y restricciones operativas al agente consignatario": "Demande formelle de proforma de débours et restrictions opérationnelles au consignataire",
  "Idioma Plantilla:": "Langue du Modèle :",
  "Moneda Solicitada:": "Devise Demandée :",
  "1. Parámetros de la Escala y Operación": "1. PARAMÈTRES DE L'ESCALE ET OPÉRATION",
  "3. PARTICULARES DEL BUQUE (Opcional, para PDA exacta)": "2. CARACTÉRISTIQUES DU NAVIRE (OPTIONNEL, POUR PDA EXACTE)",
  "2. PARTICULARES DEL BUQUE (Opcional, para PDA exacta)": "2. CARACTÉRISTIQUES DU NAVIRE (OPTIONNEL, POUR PDA EXACTE)",
  "Buque de referencia:": "Navire de référence :",
  "TBN / Introducir a mano": "TBN / Saisie manuelle",
  "BEAM (m)": "BEAM (m)",
  "Proteger nominación de agencia en Charter Party (Protocolo Zero-Leak)": "Protéger la nomination d'agence dans la Charte-partie (Protocole Zero-Leak)",
  "Cuerpo del Mensaje (100% Editable)": "CORPS DU MESSAGE (100 % ÉDITABLE)",
  "Enviarme copia de confirmación (BCC)": "M'envoyer une copie de confirmation (BCC)",
  "Email copia:": "E-MAIL COPIE :",
  "Copiar Solicitud PDA": "Copier la Demande PDA",
  "Copiar para WhatsApp": "Copier pour WhatsApp",
  "Mostrar Vista Previa HTML": "Afficher l'Aperçu HTML",
  "Ocultar Vista Previa": "Masquer l'Aperçu",
  "Enviar Invitación Portal PDA (Resend)": "Envoyer l'Invitation Portail PDA (Resend)",
  "Agentes & PDAs (POL / POD)": "Agents Portuaires & PDAs (POL / POD)",
  "Agentes POL": "Agents POL",
  "Agentes POD": "Agents POD",
  "PDAs Recibidas": "PDAs Reçues",
  "Solicitar PDA": "Demander PDA",
  "Subir / Analizar PDF de PDA": "Télécharger / Analyser PDF de PDA",
  "Aplicar a Calculadora": "Appliquer au Calculateur",
  "✓ Aplicada a Calculadora": "✓ Appliqué au Calculateur",
  "Nueva PDA recibida": "Nouvelle PDA reçue",
  "Solicitud a agente manual": "Demande à agent manuel",
  "Ver / Descargar PDF": "Voir / Télécharger PDF",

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
  "Fondeado": "En rade",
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
  "Esta solicitud será visible de inmediato en la bandeja del Portal del Armador.": "Cette demande sera immédiatement visible dans la boîte de réception du Portail Armateur.",
  "Ritmo Carga POL (MT/día) *": "Cadence de chargement POL (MT/j) *",
  "Ritmo Descarga POD (MT/día) *": "Cadence de déchargement POD (MT/j) *",
  "Declaración de Carga Activa y Mandato": "Déclaration de cargaison active et mandat",
  "Confirmo que esta es una Carga Activa en firme (no un tanteo de precio)": "Je confirme qu'il s'agit d'une cargaison active ferme (pas d'une estimation de prix) *",
  "Confirmo que esta es una Carga Activa en firme (no un tanteo de precio) *": "Je confirme qu'il s'agit d'une cargaison active ferme (pas d'une estimation de prix) *",
  "Rol del Cargador / Fletador *": "Rôle de l'Affréteur *",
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
  "✉️ Solicitar Cotización para este Buque": "✉️ Demander une Cotation pour ce Navire",

  // Phase 4A-1 Live Negotiation Engine (French)
  "⏱️ Negociación Viva con Reloj": "⏱️ Négociation en Direct avec Horloge",
  "Negociación Viva": "Négociation en Direct",
  "Por favor indique la tarifa de flete.": "Veuillez saisir le taux de fret.",
  "Firm Offer emitida exitosamente.": "Offre Ferme émise avec succès.",
  "Error al emitir Firm Offer.": "Erreur lors de l'émission de l'Offre Ferme.",
  "Contraoferta registrada y reloj reiniciado.": "Contre-offre enregistrée et horloge réinitialisée.",
  "Error al enviar contraoferta.": "Erreur lors de l'envoi de la contre-offre.",
  "Oferta aceptada On Subs. Reloj de subjects iniciado.": "Offre acceptée On Subs. Horloge des subjects démarrée.",
  "Error al aceptar On Subs.": "Erreur lors de l'acceptation On Subs.",
  "¡Enhorabuena! Negociación cerrada en firme (Clean Fixed).": "Félicitations ! Négociation conclue ferme (Clean Fixed).",
  "Error al levantar subjects.": "Erreur lors de la levée des subjects.",
  "Negociación finalizada.": "Négociation terminée.",
  "Error al cerrar negociación.": "Erreur lors de la clôture de la négociation.",
  "SIN NEGOCIACIÓN": "AUCUNE NÉGOCIATION",
  "CLEAN FIXED": "CLEAN FIXED",
  "CERRADO EN FIRME": "CONCLU FERME",
  "EXPIRADA": "EXPIRÉE",
  "RECHAZADA": "REFUSÉE",
  "FINALIZADA": "TERMINÉE",
  "RETIRADA": "RETIRÉE",
  "ON SUBS": "ON SUBS",
  "CONTRAOFERTA": "CONTRE-OFFRE",
  "FIRM OFFER": "OFFRE FERME",
  "Motor de Negociación Viva": "Moteur de Négociation en Direct",
  "Carga Activa": "Cargaison Active",
  "Cerrar": "Fermer",
  "Sincronizando estado...": "Synchronisation de l'état...",
  "Fijación Cerrada en Firme (Clean Fixed)": "Fixation Conclue Ferme (Clean Fixed)",
  "Los términos comerciales han sido acordados y todos los subjects han sido levantados. El acuerdo es vinculante.": "Les conditions commerciales ont été convenues et tous les subjects ont été levés. L'accord est exécutoire.",
  "Flete Acordado": "Fret Convenu",
  "Demurrage": "Surestaries",
  "Laycan": "Laycan",
  "Rondas": "Rounds",
  "Ir a Fixture Recap": "Aller au Fixture Recap",
  "Línea de Tiempo de Rondas (Audit Trail)": "Chronologie des Rounds (Piste d'Audit)",
  "Aún no hay ofertas registradas para este embarque.": "Aucune offre enregistrée pour ce chargement pour le moment.",
  "Flete": "Fret",
  "Validez": "Validité",
  "Notas": "Notes",
  "Emitir Firm Offer con Reloj": "Émettre une Offre Ferme avec Horloge",
  "Turno Activo: Emisor": "Tour Actif : Émetteur",
  "Tarifa Flete ($)": "Taux de Fret ($)",
  "Demurrage ($ / día)": "Surestaries ($ / jour)",
  "Laytime / Ritmo": "Staries / Cadence",
  "Ventana Laycan": "Fenêtre Laycan",
  "Validez de Oferta": "Validité de l'Offre",
  "Notas / Cláusulas Clave": "Notes / Clauses Clés",
  "Términos especiales, comisiones, calado máximo...": "Conditions spéciales, commissions, tirant d'eau max...",
  "Emitiendo...": "Émission en cours...",
  "Emitir Firm Offer": "Émettre l'Offre Ferme",
  "Enviar Contraoferta": "Envoyer une Contre-Offre",
  "Aceptar → On Subs": "Accepter → On Subs",
  "Rechazar / Retirar": "Refuser / Retirer",
  "Nuevo Flete ($)": "Nouveau Fret ($)",
  "Demurrage ($/d)": "Surestaries ($/j)",
  "Nuevo Reloj de Validez": "Nouvelle Horloge de Validité",
  "Justificación / Modificaciones": "Justification / Modifications",
  "Explique los términos contraofertados...": "Expliquez les conditions de la contre-offre...",
  "Enviando...": "Envoi en cours...",
  "Disparar Contraoferta": "Soumettre la Contre-Offre",
  "Aceptar Términos Sujeto a Subjects (On Subs)": "Accepter les Conditions Sujet à Subjects (On Subs)",
  "Al aceptar On Subs se bloquea el flete y se otorga una ventana para verificar subjects.": "L'acceptation On Subs verrouille le taux de fret et accorde une fenêtre pour vérifier les subjects.",
  "Checklist de Subjects Obligatorios": "Liste de Contrôle des Subjects Obligatoires",
  "Plazo de Subjects": "Délai des Subjects",
  "Procesando...": "Traitement en cours...",
  "Confirmar y Pasar a On Subs": "Confirmer et Passer On Subs",
  "Declinar o Retirar Oferta": "Refuser ou Retirer l'Offre",
  "Esta acción cierra la ronda activa y detiene el reloj.": "Cette action clôture le round actif et arrête l'horloge.",
  "Motivo del rechazo o retiro...": "Motif du refus ou du retrait...",
  "Retirar Oferta": "Retirer l'Offre",
  "Rechazar Oferta": "Refuser l'Offre",
  "Estado On Subs — Verificación de Condiciones": "Statut On Subs — Vérification des Conditions",
  "Marque los subjects verificados antes de cerrar en firme.": "Cochez les subjects vérifiés avant la conclusion ferme.",
  "Límite Subjects": "Date Limite des Subjects",
  "Checklist de Levantamiento": "Liste de Levée",
  "Declarar Fallido (Subjects No Levantados)": "Déclarer Échoué (Subjects Non Levés)",
  "Levantando...": "Levée en cours...",
  "Levantar Subjects (Clean Fixed)": "Lever les Subjects (Clean Fixed)",
  "Negociación Clean Fixed registrada. Puede formalizar el Fixture en el Pipeline.": "Négociation Clean Fixed enregistrée. Vous pouvez formaliser le Fixture dans le Pipeline.",
  "Incompatible para carga seca": "Incompatible avec cargaison sèche",
  "Incompatibilidad técnica: Buque cisterna/tanque no compatible con carga seca": "Incompatibilité technique : Navire-citerne non compatible avec cargaison sèche",
  "Incompatibilidad técnica: Buque cisterna/tanque no compatible con carga seca.": "Incompatibilité technique : Navire-citerne non compatible avec cargaison sèche."
};

// Dynamic regex pattern helpers for patterns with variables
const DYNAMIC_PATTERNS = [
  {
    pattern: /^Incompatibilidad técnica:\s*Buque cisterna\/tanque\s*\(([^)]+)\)\s*no compatible con carga seca\s*\(([^)]+)\)\.?$/i,
    translateEn: (m) => `Technical incompatibility: Tanker vessel (${m[1]}) not compatible with dry cargo (${m[2]}).`,
    translateEs: (m) => `Incompatibilidad técnica: Buque cisterna/tanque (${m[1]}) no compatible con carga seca (${m[2]}).`,
    translateFr: (m) => `Incompatibilité technique : Navire-citerne (${m[1]}) non compatible avec cargaison sèche (${m[2]}).`
  },
  // +N nuevas / +N new
  {
    pattern: /^\+(\d+)\s+nuevas?$/i,
    translateEn: (m) => `+${m[1]} new`,
    translateEs: (m) => `+${m[1]} ${m[1] === '1' ? 'nueva' : 'nuevas'}`
  },
  {
    pattern: /^\+(\d+)\s+new$/i,
    translateEn: (m) => `+${m[1]} new`,
    translateEs: (m) => `+${m[1]} ${m[1] === '1' ? 'nueva' : 'nuevas'}`
  },
  // Novedades (N)
  {
    pattern: /^Novedades\s*\((\d+)\)$/i,
    translateEn: (m) => `Updates (${m[1]})`,
    translateEs: (m) => `Novedades (${m[1]})`
  },
  {
    pattern: /^Updates\s*\((\d+)\)$/i,
    translateEn: (m) => `Updates (${m[1]})`,
    translateEs: (m) => `Novedades (${m[1]})`
  },
  // Bloqueados (N) -> Blocked (N)
  {
    pattern: /^Bloqueados \((\d+)\)$/i,
    translateEn: (m) => `Blocked (${m[1]})`,
    translateEs: (m) => `Bloqueados (${m[1]})`
  },
  {
    pattern: /^Blocked \((\d+)\)$/i,
    translateEn: (m) => `Blocked (${m[1]})`,
    translateEs: (m) => `Bloqueados (${m[1]})`
  },
  // Riesgo N/100 -> Risk N/100
  {
    pattern: /^Riesgo (\d+\s*\/\s*100)$/i,
    translateEn: (m) => `Risk ${m[1]}`,
    translateEs: (m) => `Riesgo ${m[1]}`
  },
  {
    pattern: /^Risk (\d+\s*\/\s*100)$/i,
    translateEn: (m) => `Risk ${m[1]}`,
    translateEs: (m) => `Riesgo ${m[1]}`
  },
  // Contratos de fletamento activos de <name>. Cálculo de demoras, liquidación de laytime y estado de ruta.
  {
    pattern: /^Contratos de fletamento activos de (.*?)\. Cálculo de demoras, liquidación de laytime y estado de ruta\.$/i,
    translateEn: (m) => `Active charter parties of ${m[1]}. Demurrage calculation, laytime settlement and route status.`,
    translateEs: (m) => `Contratos de fletamento activos de ${m[1]}. Cálculo de demoras, liquidación de laytime y estado de ruta.`
  },
  {
    pattern: /^Active charter parties of (.*?)\. Demurrage calculation, laytime settlement and route status\.$/i,
    translateEn: (m) => `Active charter parties of ${m[1]}. Demurrage calculation, laytime settlement and route status.`,
    translateEs: (m) => `Contratos de fletamento activos de ${m[1]}. Cálculo de demoras, liquidación de laytime y estado de ruta.`
  },
  // Buque Verificado #N <-> Verified Vessel #N
  {
    pattern: /^Buque Verificado\s*#(\d+)$/i,
    translateEn: (m) => `Verified Vessel #${m[1]}`,
    translateEs: (m) => `Buque Verificado #${m[1]}`
  },
  {
    pattern: /^Verified Vessel\s*#(\d+)$/i,
    translateEn: (m) => `Verified Vessel #${m[1]}`,
    translateEs: (m) => `Buque Verificado #${m[1]}`
  },
  // Mi Flota (N) <-> My Fleet (N)
  {
    pattern: /^Mi Flota\s*\((\d+)\)$/i,
    translateEn: (m) => `My Fleet (${m[1]})`,
    translateEs: (m) => `Mi Flota (${m[1]})`
  },
  {
    pattern: /^My Fleet\s*\((\d+)\)$/i,
    translateEn: (m) => `My Fleet (${m[1]})`,
    translateEs: (m) => `Mi Flota (${m[1]})`
  },
  // N buques candidatos <-> N candidate vessels
  {
    pattern: /^(\d+)\s+buques candidatos$/i,
    translateEn: (m) => `${m[1]} candidate vessels`,
    translateEs: (m) => `${m[1]} buques candidatos`
  },
  {
    pattern: /^(\d+)\s+candidate vessels$/i,
    translateEn: (m) => `${m[1]} candidate vessels`,
    translateEs: (m) => `${m[1]} buques candidatos`
  },
  // Mostrando buques ordenados por proximidad al POL (N)
  {
    pattern: /^Mostrando buques ordenados por proximidad al POL\s*\((\d+)\)$/i,
    translateEn: (m) => `Showing vessels sorted by proximity to POL (${m[1]})`,
    translateEs: (m) => `Mostrando buques ordenados por proximidad al POL (${m[1]})`
  },
  {
    pattern: /^Showing vessels sorted by proximity to POL\s*\((\d+)\)$/i,
    translateEn: (m) => `Showing vessels sorted by proximity to POL (${m[1]})`,
    translateEs: (m) => `Mostrando buques ordenados por proximidad al POL (${m[1]})`
  },
  // No se detectaron buques en N NM <-> No vessels detected within N NM
  {
    pattern: /^No se detectaron buques en\s+(\d+)\s*NM$/i,
    translateEn: (m) => `No vessels detected within ${m[1]} NM`,
    translateEs: (m) => `No se detectaron buques en ${m[1]} NM`
  },
  {
    pattern: /^No vessels detected within\s+(\d+)\s*NM$/i,
    translateEn: (m) => `No vessels detected within ${m[1]} NM`,
    translateEs: (m) => `No se detectaron buques en ${m[1]} NM`
  },
  // ~N días <-> ~N days
  {
    pattern: /^~(\d+(?:\.\d+)?)\s+días$/i,
    translateEn: (m) => `~${m[1]} days`,
    translateEs: (m) => `~${m[1]} días`
  },
  {
    pattern: /^~(\d+(?:\.\d+)?)\s+days$/i,
    translateEn: (m) => `~${m[1]} days`,
    translateEs: (m) => `~${m[1]} días`
  },
  // N días <-> N days
  {
    pattern: /^(\d+(?:\.\d+)?)\s+días$/i,
    translateEn: (m) => `${m[1]} days`,
    translateEs: (m) => `${m[1]} días`
  },
  {
    pattern: /^(\d+(?:\.\d+)?)\s+days$/i,
    translateEn: (m) => `${m[1]} days`,
    translateEs: (m) => `${m[1]} días`
  }
];

/**
 * Main translation function for commercial portals.
 *
 * @param {string} keyOrText - The string to translate.
 * @param {string} [lang] - Target language ('es' | 'en'). Defaults to active language.
 * @param {object|any[]} [params] - Optional parameters for interpolation (%s or {key}).
 * @returns {string} The translated string or the original keyOrText. Never undefined.
 */
export function tPortal(keyOrText, lang, params) {
  if (keyOrText == null) return '';
  const str = String(keyOrText);
  if (!str) return '';

  const isExplicitEn = Boolean(lang && String(lang).toLowerCase().startsWith('en'));
  const isExplicitFr = Boolean(lang && String(lang).toLowerCase().startsWith('fr'));
  const isExplicitEs = Boolean(lang && String(lang).toLowerCase().startsWith('es'));
  let targetLang = 'es';
  if (isExplicitEn) targetLang = 'en';
  else if (isExplicitFr) targetLang = 'fr';
  else if (isExplicitEs) targetLang = 'es';
  else {
    const active = getActiveLanguage();
    targetLang = (active === 'en' || active === 'fr') ? active : 'es';
  }

  let result = str;

  if (targetLang === 'es') {
    // If the input was already English and exists in reverse dictionary, translate to ES
    if (COMMERCIAL_PORTAL_REVERSE[str]) {
      result = COMMERCIAL_PORTAL_REVERSE[str];
    } else {
      // Check reverse dynamic patterns
      for (const rule of DYNAMIC_PATTERNS) {
        const m = str.match(rule.pattern);
        if (m && typeof rule.translateEs === 'function') {
          result = rule.translateEs(m);
          break;
        }
      }
    }
  } else if (targetLang === 'fr') {
    // French mode: check dedicated commercial FR dictionary, global FR_DICT, SUPPLEMENTAL_FR_DICT, and dynamic patterns
    if (COMMERCIAL_PORTAL_FR_TRANSLATIONS && Object.prototype.hasOwnProperty.call(COMMERCIAL_PORTAL_FR_TRANSLATIONS, str)) {
      result = COMMERCIAL_PORTAL_FR_TRANSLATIONS[str];
    } else {
      const globalFrDict = (typeof window !== 'undefined' && (window.SEACHARTER_FR_DICT || window.__SEACHARTER_FR_DICT__))
        || (typeof globalThis !== 'undefined' && (globalThis.SEACHARTER_FR_DICT || globalThis.__SEACHARTER_FR_DICT__))
        || FR_DICT;

      const suppFrDict = (typeof window !== 'undefined' && window.SUPPLEMENTAL_FR_DICT)
        || (typeof globalThis !== 'undefined' && globalThis.SUPPLEMENTAL_FR_DICT)
        || SUPPLEMENTAL_FR_DICT;

      if (globalFrDict && Object.prototype.hasOwnProperty.call(globalFrDict, str)) {
        result = globalFrDict[str];
      } else if (suppFrDict && Object.prototype.hasOwnProperty.call(suppFrDict, str)) {
        result = suppFrDict[str];
      } else {
        const trimmed = str.trim();
        const normalized = trimmed.replace(/\s+/g, ' ');
        if (COMMERCIAL_PORTAL_FR_TRANSLATIONS && Object.prototype.hasOwnProperty.call(COMMERCIAL_PORTAL_FR_TRANSLATIONS, normalized)) {
          const leading = str.match(/^\s*/)?.[0] || '';
          const trailing = str.match(/\s*$/)?.[0] || '';
          result = leading + COMMERCIAL_PORTAL_FR_TRANSLATIONS[normalized] + trailing;
        } else if (globalFrDict && Object.prototype.hasOwnProperty.call(globalFrDict, normalized)) {
          const leading = str.match(/^\s*/)?.[0] || '';
          const trailing = str.match(/\s*$/)?.[0] || '';
          result = leading + globalFrDict[normalized] + trailing;
        } else if (suppFrDict && Object.prototype.hasOwnProperty.call(suppFrDict, normalized)) {
          const leading = str.match(/^\s*/)?.[0] || '';
          const trailing = str.match(/\s*$/)?.[0] || '';
          result = leading + suppFrDict[normalized] + trailing;
        } else {
          // Dynamic French patterns
          const dynPatterns = (typeof window !== 'undefined' && window.DYNAMIC_FR_PATTERNS)
            || (typeof globalThis !== 'undefined' && globalThis.DYNAMIC_FR_PATTERNS)
            || DYNAMIC_FR_PATTERNS;

          let matched = false;
          if (Array.isArray(dynPatterns)) {
            for (const rule of dynPatterns) {
              if (rule && rule.regex && rule.regex.test(str)) {
                result = typeof rule.replace === 'function' ? str.replace(rule.regex, rule.replace) : str.replace(rule.regex, rule.replace);
                matched = true;
                break;
              }
            }
          }
          if (!matched) {
            result = str;
          }
        }
      }
    }
  } else {
    // targetLang === 'en'
    // 1. Direct match on unified static dictionary (window.__SEACHARTER_EN_DICT__ -> EN_DICT -> COMMERCIAL_PORTAL_TRANSLATIONS)
    const globalDict = (typeof window !== 'undefined' && window.__SEACHARTER_EN_DICT__)
      || (typeof globalThis !== 'undefined' && globalThis.__SEACHARTER_EN_DICT__)
      || EN_DICT;

    if (globalDict && Object.prototype.hasOwnProperty.call(globalDict, str)) {
      result = globalDict[str];
    } else if (COMMERCIAL_PORTAL_TRANSLATIONS[str]) {
      result = COMMERCIAL_PORTAL_TRANSLATIONS[str];
    } else {
      const trimmed = str.trim();
      const normalized = trimmed.replace(/\s+/g, ' ');
      if (globalDict && Object.prototype.hasOwnProperty.call(globalDict, normalized)) {
        const leading = str.match(/^\s*/)?.[0] || '';
        const trailing = str.match(/\s*$/)?.[0] || '';
        result = leading + globalDict[normalized] + trailing;
      } else {
        // 2. Check dynamic patterns
        let matched = false;
        for (const rule of DYNAMIC_PATTERNS) {
          const m = str.match(rule.pattern);
          if (m && typeof rule.translateEn === 'function') {
            result = rule.translateEn(m);
            matched = true;
            break;
          }
        }

        // 3. Fallback: if not matched, keep original string
        if (!matched) {
          result = str;
        }
      }
    }
  }

  // Parameter interpolation
  if (params != null) {
    if (Array.isArray(params)) {
      params.forEach((p) => {
        result = result.replace('%s', String(p));
      });
    } else if (typeof params === 'object') {
      Object.entries(params).forEach(([k, v]) => {
        result = result.replace(new RegExp(`\\{${k}\\}`, 'g'), String(v));
      });
    } else {
      result = result.replace('%s', String(params));
    }
  }

  return result != null ? String(result) : str;
}

/**
 * Custom React hook for reactive language synchronization without infinite loops or DOM MutationObservers.
 */
export function useCommercialPortalLang() {
  const [lang, setLang] = useState(() => getActiveLanguage());

  useEffect(() => {
    if (typeof window === 'undefined') return;

    const handleLanguageChange = (event) => {
      const nextLang = event?.detail?.lang
        || (typeof localStorage !== 'undefined' ? localStorage.getItem('seacharter_lang') : null)
        || getActiveLanguage();
      if (nextLang) {
        const l = String(nextLang).toLowerCase().trim();
        const norm = l.startsWith('en') ? 'en' : (l.startsWith('fr') ? 'fr' : 'es');
        setLang((prev) => (prev !== norm ? norm : prev));
      }
    };

    const handleStorage = (event) => {
      if ((event.key === 'seacharter_lang' || event.key === 'rodahmar_lang') && event.newValue) {
        const l = String(event.newValue).toLowerCase().trim();
        const norm = l.startsWith('en') ? 'en' : (l.startsWith('fr') ? 'fr' : 'es');
        setLang((prev) => (prev !== norm ? norm : prev));
      }
    };

    window.addEventListener('language:change', handleLanguageChange);
    window.addEventListener('storage', handleStorage);

    const intervalId = window.setInterval(() => {
      const current = getActiveLanguage();
      setLang((prev) => (prev !== current ? current : prev));
    }, 600);

    return () => {
      window.removeEventListener('language:change', handleLanguageChange);
      window.removeEventListener('storage', handleStorage);
      window.clearInterval(intervalId);
    };
  }, []);

  const t = useCallback((keyOrText, params) => tPortal(keyOrText, lang, params), [lang]);

  return { lang, tPortal: t, t };
}

// Global browser bridge
if (typeof window !== 'undefined') {
  window.tPortal = tPortal;
  window.COMMERCIAL_PORTAL_TRANSLATIONS = COMMERCIAL_PORTAL_TRANSLATIONS;
  window.COMMERCIAL_PORTAL_FR_TRANSLATIONS = COMMERCIAL_PORTAL_FR_TRANSLATIONS;
  window.getMaritimeApiHeaders = getMaritimeApiHeaders;
}

if (typeof globalThis !== 'undefined') {
  globalThis.tPortal = tPortal;
  globalThis.COMMERCIAL_PORTAL_TRANSLATIONS = COMMERCIAL_PORTAL_TRANSLATIONS;
  globalThis.COMMERCIAL_PORTAL_FR_TRANSLATIONS = COMMERCIAL_PORTAL_FR_TRANSLATIONS;
  globalThis.getMaritimeApiHeaders = getMaritimeApiHeaders;
}

export default {
  getActiveLanguage,
  getMaritimeApiHeaders,
  COMMERCIAL_PORTAL_TRANSLATIONS,
  COMMERCIAL_PORTAL_FR_TRANSLATIONS,
  COMMERCIAL_PORTAL_REVERSE,
  tPortal,
  useCommercialPortalLang
};
