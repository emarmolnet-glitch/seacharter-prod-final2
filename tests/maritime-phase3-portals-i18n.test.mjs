import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import test from 'node:test';
import {
  getActiveLanguage,
  COMMERCIAL_PORTAL_TRANSLATIONS,
  COMMERCIAL_PORTAL_REVERSE,
  tPortal
} from '../src/i18n/commercialPortalI18n.mjs';

const ownerPortalSource = readFileSync(new URL('../src/components/OwnerPortalWorkspace.jsx', import.meta.url), 'utf8');
const shipperPortalSource = readFileSync(new URL('../src/components/ShipperPortalWorkspace.jsx', import.meta.url), 'utf8');
const kycModalSource = readFileSync(new URL('../src/components/ShipperKycOnboardingModal.jsx', import.meta.url), 'utf8');
const trustBadgeSource = readFileSync(new URL('../src/components/OwnerChartererTrustBadge.jsx', import.meta.url), 'utf8');

// ---------------------------------------------------------------------------
// 1. tPortal: Términos requeridos en EN y preservación en ES
// ---------------------------------------------------------------------------
test('1. tPortal accurately translates required maritime terms in EN and preserves ES', () => {
  // 1a. Owner Portal titles, tabs, and filters
  assert.equal(
    tPortal('SOLICITUDES DE CARGA & VETTING MADRE', 'en'),
    'CARGO INQUIRIES & MADRE VETTING'
  );
  assert.equal(tPortal('Todas', 'en'), 'All');
  assert.equal(tPortal('Pendientes', 'en'), 'Pending');
  assert.equal(tPortal('Cotizadas', 'en'), 'Quoted');
  assert.equal(tPortal('Rechazadas', 'en'), 'Rejected');
  assert.equal(tPortal('Bloqueados', 'en'), 'Blocked');
  assert.equal(tPortal('Fletador Solicitante', 'en'), 'Charterer / Applicant');
  assert.equal(tPortal('Carga Activa Verificada', 'en'), 'Verified Active Cargo');
  assert.equal(tPortal('Principal Directo', 'en'), 'Direct Principal');
  assert.equal(tPortal('Broker con Mandato', 'en'), 'Mandated Broker');

  // Actions
  assert.equal(tPortal('Ver Informe Vetting', 'en'), 'View Vetting Report');
  assert.equal(tPortal('Bloquear cargador', 'en'), 'Block charterer');
  assert.equal(tPortal('Desbloquear', 'en'), 'Unblock');
  assert.equal(tPortal('Calcular con Cerebro.ia', 'en'), 'Estimate with Cerebro.ia');
  assert.equal(tPortal('Recalcular con Cerebro.ia', 'en'), 'Re-estimate with Cerebro.ia');
  assert.equal(tPortal('Rechazar', 'en'), 'Reject');

  // 1b. Shipper Portal titles, tabs, cards, modal
  assert.equal(tPortal('Mis Cargas & Respuestas', 'en'), 'My Cargoes & Quotes');
  assert.equal(tPortal('Mi Expediente KYC', 'en'), 'My KYC Dossier');
  assert.equal(tPortal('+ Publicar Nueva Carga', 'en'), '+ Post New Cargo');
  assert.equal(tPortal('Sin verificar · Riesgo de bloqueo', 'en'), 'Unverified · Blocking risk');
  assert.equal(tPortal('Adjuntar prueba', 'en'), 'Attach proof');
  assert.equal(tPortal('Carga Activa', 'en'), 'Active Cargo');
  assert.equal(tPortal('Carga Inactiva', 'en'), 'Inactive Cargo');
  assert.equal(tPortal('Carga Activa · Prueba Adjunta', 'en'), 'Active Cargo · Proof Attached');

  // Modal terms
  assert.equal(tPortal('PUBLICAR REQUERIMIENTO DE CARGA', 'en'), 'POST CARGO REQUIREMENT');
  assert.equal(
    tPortal('Laycan Inicio (Recomendado para carga activa)', 'en'),
    'Laycan Start (Recommended for active cargo)'
  );
  assert.equal(
    tPortal('Laycan Fin (Recomendado para carga activa)', 'en'),
    'Laycan End (Recommended for active cargo)'
  );
  assert.equal(
    tPortal('Confirmo que esta es una Carga Activa en firme (no un tanteo de precio)', 'en'),
    'I confirm this is a Firm Active Cargo (not a rate inquiry)'
  );
  assert.equal(
    tPortal('Los tanteos de mercado deben hacerse en la Calculadora.', 'en'),
    'Market rate checks must be run in the Calculator.'
  );
  assert.equal(
    tPortal('Principal Directo (Comprador / Vendedor)', 'en'),
    'Direct Principal (Buyer / Seller)'
  );
  assert.equal(
    tPortal('Broker con Mandato Directo', 'en'),
    'Broker with Direct Mandate'
  );
  assert.equal(tPortal('Adjuntar prueba ahora', 'en'), 'Attach proof now');
  assert.equal(
    tPortal('Publicar sin verificar bajo mi responsabilidad', 'en'),
    'Post unverified at my own risk'
  );
  assert.equal(tPortal('Cancelar', 'en'), 'Cancel');
  assert.equal(tPortal('Publicar Carga', 'en'), 'Post Cargo');

  // 1c. KYC Modal and Trust Badge
  assert.equal(tPortal('Razón Social de la Empresa', 'en'), 'Company Legal Name');
  assert.equal(tPortal('NIF / CIF / VAT Number', 'en'), 'Tax ID / VAT Number');
  assert.equal(tPortal('País de Registro', 'en'), 'Country of Registration');
  assert.equal(tPortal('Guardar y Continuar', 'en'), 'Save and Continue');
  assert.equal(tPortal('Completar y Enviar a Auditoría', 'en'), 'Complete and Submit for Audit');
  assert.equal(tPortal('Nivel de Solvencia', 'en'), 'Solvency Level');
  assert.equal(tPortal('Auditoría MADRE', 'en'), 'MADRE Audit');
  assert.equal(tPortal('Cumplimiento KYC', 'en'), 'KYC Compliance');

  // 1d. Strict preservation of Spanish ('es')
  assert.equal(
    tPortal('SOLICITUDES DE CARGA & VETTING MADRE', 'es'),
    'SOLICITUDES DE CARGA & VETTING MADRE'
  );
  assert.equal(tPortal('Bloquear cargador', 'es'), 'Bloquear cargador');
  assert.equal(tPortal('Mis Cargas & Respuestas', 'es'), 'Mis Cargas & Respuestas');
  assert.equal(
    tPortal('Confirmo que esta es una Carga Activa en firme (no un tanteo de precio)', 'es'),
    'Confirmo que esta es una Carga Activa en firme (no un tanteo de precio)'
  );
});

// ---------------------------------------------------------------------------
// 2. Paneles laterales en MAYÚSCULAS en inglés y español
// ---------------------------------------------------------------------------
test('2. Side panels in UPPERCASE translate accurately in EN and preserve ES', () => {
  // 2a. Owner Portal side panels
  assert.equal(
    tPortal('CONTROL DE CARGAS REALES', 'en'),
    'CONTROL OF REAL CARGOES'
  );
  assert.equal(
    tPortal('CADA SOLICITUD INDICA SI EL CARGADOR ES PRINCIPAL DIRECTO O BROKER CON MANDATO Y SI HA ADJUNTADO PRUEBA DOCUMENTAL.', 'en'),
    'EACH INQUIRY INDICATES WHETHER THE CHARTERER IS A DIRECT PRINCIPAL OR A MANDATED BROKER AND WHETHER DOCUMENTARY PROOF HAS BEEN ATTACHED.'
  );
  assert.equal(
    tPortal('LAS PUBLICACIONES SIN RESPALDO ENTRAN SEÑALADAS CON ALARMA DE PUBLICACIÓN SIN VERIFICAR.', 'en'),
    'UNSUPPORTED POSTINGS ARE FLAGGED WITH AN UNVERIFIED POSTING ALARM.'
  );
  assert.equal(
    tPortal('PROTECCIÓN FRENTE A TANTEOS DE PRECIO', 'en'),
    'PROTECTION AGAINST RATE FISHING'
  );
  assert.equal(
    tPortal('PUEDES BLOQUEAR DE FORMA PERMANENTE A CUALQUIER CARGADOR SIN PRUEBA O REINCIDENTE PARA NO VOLVER A VER SUS SOLICITUDES.', 'en'),
    'YOU CAN PERMANENTLY BLOCK ANY UNVERIFIED OR REPEAT CHARTERER TO NEVER SEE THEIR INQUIRIES AGAIN.'
  );
  assert.equal(
    tPortal('TUS COSTES INTERNOS, OPEX, BREAK-EVEN Y COTIZACIONES OPERAN BAJO AISLAMIENTO ESTRICTO DE CUENTA.', 'en'),
    'YOUR INTERNAL COSTS, OPEX, BREAK-EVEN AND QUOTES OPERATE UNDER STRICT ACCOUNT ISOLATION.'
  );

  // 2b. Shipper Portal side panels
  assert.equal(
    tPortal('PROTOCOLO ZERO-LEAK · PRUEBA CONFIDENCIAL', 'en'),
    'ZERO-LEAK PROTOCOL · CONFIDENTIAL PROOF'
  );
  assert.equal(
    tPortal('PUEDES TACHAR PRECIOS Y DATOS DE TU COMPRADOR ANTES DE ADJUNTAR EL DOCUMENTO.', 'en'),
    'YOU CAN REDACT PRICES AND BUYER DETAILS BEFORE ATTACHING THE DOCUMENT.'
  );
  assert.equal(
    tPortal('NINGÚN ARMADOR VE JAMÁS TU ARCHIVO NI SU NOMBRE: SOLO RECIBE EL SELLO DE CARGA ACTIVA VERIFICADA.', 'en'),
    'NO SHIPOWNER EVER SEES YOUR FILE OR ITS NAME: THEY ONLY RECEIVE THE VERIFIED ACTIVE CARGO BADGE.'
  );
  assert.equal(
    tPortal('ESTE FILTRO JUEGA A TU FAVOR: CON LA BOLSA LIBRE DE CURIOSOS, LOS ARMADORES PRIORIZAN TU SOLICITUD Y RESPONDEN ANTES CON MEJORES FLETES.', 'en'),
    'THIS FILTER WORKS IN YOUR FAVOR: KEEPING THE EXCHANGE FREE OF SPECULATORS, SHIPOWNERS PRIORITIZE YOUR INQUIRY AND RESPOND FASTER WITH BETTER FREIGHT RATES.'
  );
  assert.equal(
    tPortal('TU OPERACIÓN NO SE QUEMA EN EL MERCADO', 'en'),
    'YOUR OPERATION NEVER GETS BURNED IN THE MARKET'
  );
  assert.equal(
    tPortal('ESTO NO ES UN TABLÓN PÚBLICO ABIERTO: TUS SOLICITUDES CIRCULAN SOLO EN UN ENTORNO CERRADO DE ARMADORES VERIFICADOS.', 'en'),
    'THIS IS NOT AN OPEN PUBLIC BOARD: YOUR INQUIRIES CIRCULATE ONLY WITHIN A CLOSED NETWORK OF VERIFIED SHIPOWNERS.'
  );
  assert.equal(
    tPortal('TUS RUTAS, HISTORIAL Y DOCUMENTACIÓN OPERAN BAJO AISLAMIENTO ESTRICTO DE CUENTA Y TRAZABILIDAD REAL DE SEGURIDAD.', 'en'),
    'YOUR ROUTES, HISTORY AND DOCUMENTATION OPERATE UNDER STRICT ACCOUNT ISOLATION AND AUDITED SECURITY TRACEABILITY.'
  );

  // 2c. Preserved in ES
  assert.equal(tPortal('CONTROL DE CARGAS REALES', 'es'), 'CONTROL DE CARGAS REALES');
  assert.equal(tPortal('PROTOCOLO ZERO-LEAK · PRUEBA CONFIDENCIAL', 'es'), 'PROTOCOLO ZERO-LEAK · PRUEBA CONFIDENCIAL');
});

// ---------------------------------------------------------------------------
// 3. Alarma contra tanteos de precio
// ---------------------------------------------------------------------------
test('3. Price-fishing unverified alarm translates accurately in EN and ES', () => {
  const alarmEs = 'ALARMA: PUBLICACIÓN SIN VERIFICAR — Sin prueba de Principal ni mandato de Broker. Riesgo de tanteo de precio.';
  const alarmEn = 'ALARM: UNVERIFIED POSTING — No Principal proof or Broker mandate attached. Price-fishing risk.';

  assert.equal(tPortal(alarmEs, 'en'), alarmEn);
  assert.equal(tPortal(alarmEs, 'es'), alarmEs);

  // Shipper unverified warning text
  const shipperWarnEs = 'PUBLICACIÓN SIN VERIFICAR: No has adjuntado prueba documental de Principal directo ni de Broker con mandato. Si publicas sin esta prueba, los armadores recibirán una alarma de publicación sin verificar, rechazarán cotizar tu solicitud y podrán bloquearte de forma permanente, impidiéndote recibir futuras ofertas de armadores de confianza.';
  const shipperWarnEn = tPortal(shipperWarnEs, 'en');
  assert.match(shipperWarnEn, /UNVERIFIED POSTING: You have not attached documentary proof/);
  assert.match(shipperWarnEn, /unverified posting alarm/);
  assert.match(shipperWarnEn, /permanently block you/);
});

// ---------------------------------------------------------------------------
// 4. Fallback seguro para claves no registradas o cadenas dinámicas
// ---------------------------------------------------------------------------
test('4. Safe fallback for unregistered keys, dynamic strings and edge inputs', () => {
  const unregistered = 'Texto operacional nuevo no registrado en el diccionario';
  assert.equal(tPortal(unregistered, 'en'), unregistered);
  assert.notEqual(tPortal(unregistered, 'en'), undefined);
  assert.notEqual(tPortal(unregistered, 'en'), '');

  // Dynamic patterns: "Bloqueados (3)" -> "Blocked (3)"
  assert.equal(tPortal('Bloqueados (3)', 'en'), 'Blocked (3)');
  assert.equal(tPortal('Riesgo 45/100', 'en'), 'Risk 45/100');

  // Null / undefined safety
  assert.equal(tPortal(null, 'en'), '');
  assert.equal(tPortal(undefined, 'en'), '');
  assert.equal(tPortal('', 'en'), '');

  // Parameter substitution
  assert.equal(tPortal('Hola %s', 'en', ['Mundo']), 'Hola Mundo');
});

// ---------------------------------------------------------------------------
// 5. Funcionamiento en modo headless / SSR sin window ni document
// ---------------------------------------------------------------------------
test('5. getActiveLanguage and tPortal operate safely in headless mode without window or document', () => {
  const detectedLang = getActiveLanguage();
  assert.ok(detectedLang === 'es' || detectedLang === 'en');

  // Verify that calling tPortal directly produces expected outputs without throwing ReferenceError
  const res = tPortal('SOLICITUDES DE CARGA & VETTING MADRE', detectedLang);
  assert.ok(typeof res === 'string' && res.length > 0);
});

// ---------------------------------------------------------------------------
// 6. Integración en componentes y ausencia de regresiones de lógica de negocio
// ---------------------------------------------------------------------------
test('6. Components properly integrate tPortal, reactive hooks and preserve business rules', () => {
  // 6a. OwnerPortalWorkspace uses useCommercialPortalLang and preserves blocked shippers logic
  assert.match(ownerPortalSource, /useCommercialPortalLang/);
  assert.match(ownerPortalSource, /seacharter_owner_blocked_shippers/);
  assert.match(ownerPortalSource, /Bloquear cargador/);
  assert.match(ownerPortalSource, /tPortal\('Bloquear cargador'/);
  assert.match(ownerPortalSource, /CONTROL DE CARGAS REALES/);
  assert.match(ownerPortalSource, /PROTECCIÓN FRENTE A TANTEOS DE PRECIO/);

  // 6b. ShipperPortalWorkspace integrates tPortal and preserves Zero-Leak / Active Cargo logic
  assert.match(shipperPortalSource, /useCommercialPortalLang/);
  assert.match(shipperPortalSource, /PROTOCOLO ZERO-LEAK · PRUEBA CONFIDENCIAL/);
  assert.match(shipperPortalSource, /TU OPERACIÓN NO SE QUEMA EN EL MERCADO/);
  assert.match(shipperPortalSource, /Confirmo que esta es una Carga Activa en firme/);
  assert.match(shipperPortalSource, /data-allow-charterer-60="true"/);

  // 6c. ShipperKycOnboardingModal preserves data-allow-charterer-60="true" and localizes steps
  assert.match(kycModalSource, /useCommercialPortalLang/);
  assert.match(kycModalSource, /data-allow-charterer-60="true"/);
  assert.match(kycModalSource, /Bóveda Documental KYC/);

  // 6d. OwnerChartererTrustBadge localizes risk labels and badges
  assert.match(trustBadgeSource, /useCommercialPortalLang/);
  assert.match(trustBadgeSource, /Índice de Riesgo:/);
  assert.match(trustBadgeSource, /Cargador Verificado/);
});

// ---------------------------------------------------------------------------
// 7. Todas las traducciones en el diccionario son válidas y consistentes
// ---------------------------------------------------------------------------
test('7. Translation dictionary integrity: non-empty, non-trivial, reverse mapping valid', () => {
  const keys = Object.keys(COMMERCIAL_PORTAL_TRANSLATIONS);
  assert.ok(keys.length >= 100, `Expected at least 100 translation keys, got ${keys.length}`);

  for (const key of keys) {
    const val = COMMERCIAL_PORTAL_TRANSLATIONS[key];
    assert.ok(typeof val === 'string', `Translation for "${key}" is not a string`);
    assert.ok(val.trim().length > 0, `Translation for "${key}" is empty`);
  }

  // Reverse mapping integrity
  const revKeys = Object.keys(COMMERCIAL_PORTAL_REVERSE);
  assert.ok(revKeys.length >= 100);
});
