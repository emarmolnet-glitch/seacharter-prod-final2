import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import path from 'node:path';
import {
  tPortal,
  COMMERCIAL_PORTAL_TRANSLATIONS,
  COMMERCIAL_PORTAL_REVERSE
} from '../src/i18n/commercialPortalI18n.mjs';

const ownerPortalSource = readFileSync(path.resolve('src/components/OwnerPortalWorkspace.jsx'), 'utf8');
const shipperPortalSource = readFileSync(path.resolve('src/components/ShipperPortalWorkspace.jsx'), 'utf8');
const globeSource = readFileSync(path.resolve('GlobalFleetGlobe.js'), 'utf8');

// ---------------------------------------------------------------------------
// 1. Owner Portal Contact Modal & Maritime English by default
// ---------------------------------------------------------------------------
test('1. Owner Notice Modal defaults to maritime English template with editable textarea and language selector', () => {
  // State contactTemplateLang initialized to 'en'
  assert.match(ownerPortalSource, /useState\(['"]en['"]\)/, 'contactTemplateLang must be initialized to "en"');
  assert.match(ownerPortalSource, /contactTemplateLang/, 'Must define contactTemplateLang state');
  assert.match(ownerPortalSource, /contactMessageBody/, 'Must define contactMessageBody state');
  assert.match(ownerPortalSource, /contactSubject/, 'Must define contactSubject state');

  // Must have small EN | ES selector
  assert.match(ownerPortalSource, /handleTemplateLangChange\(['"]en['"]\)/, 'Must have EN selector button');
  assert.match(ownerPortalSource, /handleTemplateLangChange\(['"]es['"]\)/, 'Must have ES selector button');

  // Textarea must be editable (NO readOnly) and bound to contactMessageBody
  assert.doesNotMatch(ownerPortalSource, /<textarea[^>]*readOnly/s, 'Modal textarea must not be readOnly');
  assert.match(ownerPortalSource, /value=\{contactMessageBody\}/, 'Textarea value must be bound to contactMessageBody');
  assert.match(ownerPortalSource, /onChange=\{.*setContactMessageBody/, 'Textarea must have onChange updating contactMessageBody');

  // English Maritime Template specs
  assert.match(ownerPortalSource, /\[SeaCharter\] Availability Inquiry - M\/V/, 'English subject must follow standardized availability inquiry');
  assert.match(ownerPortalSource, /Dear Chartering Desk/, 'English body must address Chartering Desk / Owners');
  assert.match(ownerPortalSource, /ballast steaming at/, 'English body must specify ballast steaming');
  assert.match(ownerPortalSource, /earliest laycan, and freight ideas/, 'English body must ask for prompt position, earliest laycan and freight ideas');
  assert.match(ownerPortalSource, /Chartering & Operations Desk/, 'English body signoff must be Chartering & Operations Desk');

  // English WhatsApp specs
  assert.match(ownerPortalSource, /Hello, contacting from SeaCharter regarding availability of M\/V/, 'English WhatsApp inquiry format');

  // Spanish Maritime Template specs
  assert.match(ownerPortalSource, /\[SeaCharter\] Consulta Disponibilidad M\/V/, 'Spanish subject must be supported');
  assert.match(ownerPortalSource, /Estimados se\u00f1ores de|Estimados señores de/, 'Spanish body must address Armadores');
  assert.match(ownerPortalSource, /Hola, nos ponemos en contacto de SeaCharter para consultar disponibilidad/, 'Spanish WhatsApp message supported');

  // mailto: uses current subject and current body
  assert.match(ownerPortalSource, /mailto:\$\{.*activeContactVessel\.contact_email\}\?subject=\$\{encodeURIComponent\(contactSubject\)\}&body=\$\{encodeURIComponent\(contactMessageBody\)\}/, 'mailto must use current subject and current body');
});

// ---------------------------------------------------------------------------
// 2. Full Internationalization of OwnerPortalWorkspace.jsx POL Radar
// ---------------------------------------------------------------------------
test('2. OwnerPortalWorkspace.jsx renders complete EN translations for POL Radar and preserves ES', () => {
  // Tabs
  assert.equal(tPortal('Radar POL · Armadores', 'en'), 'POL Radar · Owners');
  assert.equal(tPortal('Radar POL - Armadores', 'en'), 'POL Radar - Owners');
  assert.equal(tPortal('Mi Flota', 'en'), 'My Fleet');
  assert.equal(tPortal('Radar POL · Armadores', 'es'), 'Radar POL · Armadores');

  // Legend and counters
  assert.equal(tPortal('Portal', 'en'), 'Portal');
  assert.equal(tPortal('CRM Email', 'en'), 'CRM Email');
  assert.equal(tPortal('Sin Email', 'en'), 'No Email');
  assert.equal(tPortal('Sin Vincular', 'en'), 'Unlinked');
  assert.equal(tPortal('Lastre', 'en'), 'Ballast');
  assert.equal(tPortal('Fondeados', 'en'), 'Anchored');
  assert.equal(tPortal('buques candidatos', 'en'), 'candidate vessels');
  assert.equal(tPortal('12 buques candidatos', 'en'), '12 candidate vessels');

  // Filters
  assert.equal(tPortal('Puerto de Carga (POL) Objetivo', 'en'), 'Target Load Port (POL)');
  assert.equal(tPortal('Radio de Proximidad', 'en'), 'Proximity Radius');
  assert.equal(tPortal('Calado Máx (m)', 'en'), 'Max Draft (m)');
  assert.equal(tPortal('Solo fondeados', 'en'), 'Anchored only');
  assert.equal(tPortal('Solo en lastre', 'en'), 'Ballast only');
  assert.equal(tPortal('Actualizar Radar POL', 'en'), 'Refresh POL Radar');
  assert.equal(tPortal('Explorando AIS & Armadores...', 'en'), 'Scanning AIS & Owners...');

  // Vessel cards and Badges
  assert.equal(tPortal('DISTANCIA POL', 'en'), 'DISTANCE TO POL');
  assert.equal(tPortal('LASTRE ESTIMADO', 'en'), 'EST. BALLAST');
  assert.equal(tPortal('días', 'en'), 'days');
  assert.equal(tPortal('~3.2 días', 'en'), '~3.2 days');
  assert.equal(tPortal('CALADO ACTUAL', 'en'), 'CURRENT DRAFT');
  assert.equal(tPortal('Máx', 'en'), 'Max');
  assert.equal(tPortal('ARMADOR / GESTOR', 'en'), 'OWNER / MANAGER');
  assert.equal(tPortal('Sin registrar', 'en'), 'Unregistered');
  assert.equal(tPortal('Pabellón', 'en'), 'Flag');
  assert.equal(tPortal('Destino AIS', 'en'), 'AIS Destination');
  assert.equal(tPortal('Estado', 'en'), 'Status');

  assert.equal(tPortal('ARMADOR EN PORTAL', 'en'), 'PORTAL OWNER');
  assert.equal(tPortal('CRM CON EMAIL', 'en'), 'CRM EMAIL READY');
  assert.equal(tPortal('CRM SIN EMAIL', 'en'), 'CRM NO EMAIL');
  assert.equal(tPortal('SIN VINCULAR', 'en'), 'UNLINKED');
  assert.equal(tPortal('⚓ Fondeado', 'en'), '⚓ Anchored');
  assert.equal(tPortal('📦 En lastre (est. AIS)', 'en'), '📦 In Ballast (AIS est.)');
  assert.equal(tPortal('⚖ Carga parcial (est.)', 'en'), '⚖ Partial Load (est.)');
  assert.equal(tPortal('🚢 Cargado (est. AIS)', 'en'), '🚢 Laden (AIS est.)');
  assert.equal(tPortal('En rada (posible descarga)', 'en'), 'At anchorage (discharging)');

  // Buttons
  assert.equal(tPortal('Ver en Globo', 'en'), 'Focus on Globe');
  assert.equal(tPortal('Avisar Armador (Email)', 'en'), 'Email Owner');
  assert.equal(tPortal('Avisar Armador (Portal)', 'en'), 'Notify Owner (Portal)');
  assert.equal(tPortal('Datos de Contacto', 'en'), 'Contact Details');

  // Modal
  assert.equal(tPortal('AVISO DE CARGA / DISPONIBILIDAD A ARMADOR', 'en'), 'CARGO / AVAILABILITY INQUIRY TO OWNER');
  assert.equal(tPortal('Proximidad al POL', 'en'), 'Proximity to POL');
  assert.equal(tPortal('Calado', 'en'), 'Draft');
  assert.equal(tPortal('Velocidad', 'en'), 'Speed');
  assert.equal(tPortal('ARMADOR / GESTOR REGISTRADO', 'en'), 'REGISTERED OWNER / MANAGER');
  assert.equal(tPortal('No registrado', 'en'), 'Not registered');
  assert.equal(tPortal('PLANTILLA DE CONSULTA RÁPIDA', 'en'), 'QUICK INQUIRY TEMPLATE');
  assert.equal(tPortal('Copiar Plantilla', 'en'), 'Copy Template');
  assert.equal(tPortal('✓ Copiado al portapapeles', 'en'), '✓ Copied to clipboard');
  assert.equal(tPortal('Enviar WhatsApp', 'en'), 'Send WhatsApp');
  assert.equal(tPortal('Abrir en Cliente de Correo', 'en'), 'Open Email Client');
  assert.equal(tPortal('Cerrar', 'en'), 'Close');
});

// ---------------------------------------------------------------------------
// 3. Full Internationalization of ShipperPortalWorkspace.jsx Blind Radar
// ---------------------------------------------------------------------------
test('3. ShipperPortalWorkspace.jsx renders complete EN translations and preserves strict Zero-Leak Anti-Bypass', () => {
  // Navigation & Paywall
  assert.equal(tPortal('📡 Radar de Tonelaje (POL)', 'en'), '📡 Tonnage Radar (POL)');
  assert.equal(tPortal('Radar de Tonelaje (POL) en Tiempo Real', 'en'), 'Real-Time Tonnage Radar (POL)');
  assert.equal(tPortal('ACCESO RESTRINGIDO · SUSCRIPCIÓN REQUERIDA', 'en'), 'RESTRICTED ACCESS · SUBSCRIPTION REQUIRED');
  assert.equal(tPortal('Buques disponibles cerca del POL', 'en'), 'Vessels available near POL');
  assert.equal(tPortal('Días de lastre estimados', 'en'), 'Estimated ballast days');
  assert.equal(tPortal('Compatibilidad de calado', 'en'), 'Draft compatibility');
  assert.equal(tPortal('Solicitud directa sin intermediarios bajo Double Opt-In', 'en'), 'Direct inquiry without intermediaries under Double Opt-In');
  assert.equal(tPortal('Activar Suscripción / Ver Planes', 'en'), 'Activate Subscription / View Plans');

  // Search & Filters
  assert.equal(tPortal('Radar Ciego de Tonelaje (POL)', 'en'), 'Blind Tonnage Radar (POL)');
  assert.equal(tPortal('MODO CIEGO PROTEGIDO (ANTI-BYPASS)', 'en'), 'PROTECTED BLIND MODE (ANTI-BYPASS)');
  assert.equal(tPortal('Solo fondeados', 'en'), 'Anchored only');
  assert.equal(tPortal('Solo en lastre', 'en'), 'Ballast only');
  assert.equal(tPortal('Actualizar Radar', 'en'), 'Refresh Radar');

  // 4 KPIs
  assert.equal(tPortal('Candidatos Detectados', 'en'), 'Detected Candidates');
  assert.equal(tPortal('Listos en Red SeaCharter', 'en'), 'Ready in SeaCharter Network');
  assert.equal(tPortal('En Lastre (est. AIS)', 'en'), 'In Ballast (AIS est.)');
  assert.equal(tPortal('Fondeados en Zona', 'en'), 'Anchored in Area');

  // Anonymous cards
  assert.equal(tPortal('Buque Verificado #3', 'en'), 'Verified Vessel #3');
  assert.equal(tPortal('Verified Vessel #3', 'es'), 'Buque Verificado #3');
  assert.equal(tPortal('Armador en Portal', 'en'), 'Portal Owner');
  assert.equal(tPortal('Red Directa SeaCharter', 'en'), 'SeaCharter Direct Network');
  assert.equal(tPortal('Mercado AIS', 'en'), 'AIS Market');
  assert.equal(tPortal('Calado Máx', 'en'), 'Max Draft');
  assert.equal(tPortal('Distancia POL', 'en'), 'Distance to POL');
  assert.equal(tPortal('Lastre Estimado', 'en'), 'Est. Ballast');
  assert.equal(tPortal('Solicitar Cotización', 'en'), 'Request Quote');

  // Candidate reference generator: technicalNotes
  assert.match(shipperPortalSource, /Interest in verified tonnage ~/, 'Must prefill candidate reference in English when lang === "en"');
  assert.match(shipperPortalSource, /Interés en tonelaje verificado ~/, 'Must prefill candidate reference in Spanish when lang !== "en"');
  assert.match(shipperPortalSource, /in ballast est\./, 'Must support English in ballast status');
  assert.match(shipperPortalSource, /en lastre est\./, 'Must support Spanish ballast status');

  // Anti-Bypass confidentiality check: zero IMO, zero direct contact leakages in Shipper Workspace
  assert.doesNotMatch(shipperPortalSource, /desk_email/, 'No desk_email leakage');
  assert.doesNotMatch(shipperPortalSource, /contact_email/, 'No contact_email leakage');
  assert.doesNotMatch(shipperPortalSource, /whatsapp_phone/, 'No whatsapp_phone leakage');
  assert.doesNotMatch(shipperPortalSource, /DATABRIDGE_SEARCH_IMO/, 'No DataBridge IMO leakage in Shipper Portal');
});

// ---------------------------------------------------------------------------
// 4. GlobalFleetGlobe.js Tooltip Internationalization
// ---------------------------------------------------------------------------
test('4. GlobalFleetGlobe.js reads active language and translates map tooltips into standard maritime English', () => {
  // Reads active language
  assert.match(globeSource, /getGlobeActiveLanguage/, 'GlobalFleetGlobe must define getGlobeActiveLanguage helper');
  assert.match(globeSource, /window\.__SEACHARTER_LANG__/, 'Must check window.__SEACHARTER_LANG__');
  assert.match(globeSource, /document\.documentElement\.lang/, 'Must check document.documentElement.lang');
  assert.match(globeSource, /localStorage\.getItem\(['"]seacharter_lang['"]\)/, 'Must check localStorage seacharter_lang');

  // Tooltip translations
  assert.match(globeSource, /isEn \? 'ANCHORED' : 'FONDEADO'/, 'Must translate FONDEADO to ANCHORED');
  assert.match(globeSource, /isEn \? 'OPERATING' : 'EN OPERATIVA'/, 'Must translate EN OPERATIVA to OPERATING');
  assert.match(globeSource, /isEn \? 'In Ballast \(AIS est\.\)' : 'En lastre \(est\. AIS\)'/, 'Must translate En lastre badge to In Ballast');

  assert.match(globeSource, /isEn \? 'Type:' : 'Tipo:'/, 'Must translate Tipo: to Type:');
  assert.match(globeSource, /isEn \? 'Draft:' : 'Calado:'/, 'Must translate Calado: to Draft:');
  assert.match(globeSource, /AIS \$\{currentDraught\} m \/ Max \$\{maxDraught/, 'Must translate AIS draught and Max in EN');
  assert.match(globeSource, /AIS \$\{currentDraught\} m \/ Máx \$\{maxDraught/, 'Must preserve AIS draught and Máx in ES');
  assert.match(globeSource, /isEn \? 'Speed:' : 'Velocidad:'/, 'Must translate Velocidad: to Speed:');
  assert.match(globeSource, /isEn \? 'Destination:' : 'Destino:'/, 'Must translate Destino: to Destination:');
  assert.match(globeSource, /isEn \? 'Open Port:' : 'Puerto Open:'/, 'Must translate Puerto Open: to Open Port:');
  assert.match(globeSource, /isEn \? 'Voyage:' : 'Viaje:'/, 'Must translate Viaje: to Voyage:');
  assert.match(globeSource, /isEn \? 'Position:' : 'Posición:'/, 'Must translate Posición: to Position:');
});
