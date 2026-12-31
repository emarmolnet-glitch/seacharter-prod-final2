import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';

const REPO_ROOT = process.cwd();

test('1. Modal de Solicitud de PDA ("Solicitud de PDA (Costes Portuarios)") extraído y reutilizado en OwnerPortalWorkspace', () => {
  const pdaModalSource = fs.readFileSync(path.join(REPO_ROOT, 'src/components/pda/PdaRequestModal.jsx'), 'utf8');
  const ownerWorkspaceSource = fs.readFileSync(path.join(REPO_ROOT, 'src/components/OwnerPortalWorkspace.jsx'), 'utf8');
  const portAgentsModalSource = fs.readFileSync(path.join(REPO_ROOT, 'src/components/pda/PortAgentsAndPdasModal.jsx'), 'utf8');

  // a) Verificación de título y bloques exactos
  assert.ok(pdaModalSource.includes('Solicitud de PDA (Costes Portuarios)'), 'Debe contener el título exacto');
  assert.ok(pdaModalSource.includes('Idioma Plantilla:'), 'Debe incluir selector de Idioma Plantilla');
  assert.ok(pdaModalSource.includes('English (Default)'), 'Debe incluir opción English (Default)');
  assert.ok(pdaModalSource.includes('Español'), 'Debe incluir opción Español');
  assert.ok(pdaModalSource.includes('FR - Français'), 'Debe incluir opción FR - Français');
  assert.ok(pdaModalSource.includes('Moneda Solicitada:'), 'Debe incluir selector de Moneda Solicitada');
  assert.ok(pdaModalSource.includes('USD ($)'), 'Debe incluir USD ($)');
  assert.ok(pdaModalSource.includes('EUR (€)'), 'Debe incluir EUR (€)');

  // b) Bloque 1: Parámetros de la Escala y Operación
  assert.ok(pdaModalSource.includes('1. Parámetros de la Escala y Operación'), 'Debe incluir bloque 1');
  assert.ok(pdaModalSource.includes('Puerto de Escala'), 'Debe incluir Puerto de Escala');
  assert.ok(pdaModalSource.includes('LOADING (Carga)'), 'Debe incluir opción LOADING');
  assert.ok(pdaModalSource.includes('DISCHARGING (Descarga)'), 'Debe incluir opción DISCHARGING');
  assert.ok(pdaModalSource.includes('Mercancía'), 'Debe incluir Mercancía');
  assert.ok(pdaModalSource.includes('Cantidad (MT)'), 'Debe incluir Cantidad (MT)');
  assert.ok(pdaModalSource.includes('Ritmo Previsto (MT/d)'), 'Debe incluir Ritmo Previsto');
  assert.ok(pdaModalSource.includes('Estancia Est. (días)'), 'Debe incluir Estancia Est. (días)');
  assert.ok(pdaModalSource.includes('Laycan / ETA Estimada'), 'Debe incluir Laycan / ETA Estimada');
  assert.ok(pdaModalSource.includes('Email del Agente'), 'Debe incluir Email del Agente');

  // c) Bloque 2: Particulares del Buque con buque de referencia y TBN
  assert.ok(pdaModalSource.includes('2. PARTICULARES DEL BUQUE'), 'Debe incluir bloque 2');
  assert.ok(pdaModalSource.includes('Buque de referencia:'), 'Debe incluir Buque de referencia');
  assert.ok(pdaModalSource.includes('TBN / Introducir a mano'), 'Debe incluir TBN / Introducir a mano');
  assert.ok(pdaModalSource.includes('Nombre / TBN'), 'Debe incluir campo Nombre / TBN');
  assert.ok(pdaModalSource.includes('IMO'), 'Debe incluir campo IMO');
  assert.ok(pdaModalSource.includes('GT'), 'Debe incluir campo GT');
  assert.ok(pdaModalSource.includes('NT'), 'Debe incluir campo NT');
  assert.ok(pdaModalSource.includes('DWT'), 'Debe incluir campo DWT');
  assert.ok(pdaModalSource.includes('LOA (m)'), 'Debe incluir campo LOA');
  assert.ok(pdaModalSource.includes('BEAM (m)'), 'Debe incluir campo BEAM');
  assert.ok(pdaModalSource.includes('Draft (m)'), 'Debe incluir campo Draft');

  // d) Checkbox Zero-Leak y cuerpo del mensaje
  assert.ok(pdaModalSource.includes('Proteger nominación de agencia en Charter Party (Protocolo Zero-Leak)'), 'Debe incluir checkbox de protección de agencia');
  assert.ok(pdaModalSource.includes('CUERPO DEL MENSAJE (100% EDITABLE)'), 'Debe incluir texto de cuerpo editable');
  assert.ok(pdaModalSource.includes('Enviarme copia de confirmación (BCC)'), 'Debe incluir checkbox BCC');
  assert.ok(pdaModalSource.includes('EMAIL COPIA:'), 'Debe incluir input EMAIL COPIA');

  // e) Botones de pie
  assert.ok(pdaModalSource.includes('Cerrar'), 'Debe incluir botón Cerrar');
  assert.ok(pdaModalSource.includes('Copiar Solicitud PDA'), 'Debe incluir botón Copiar Solicitud PDA');
  assert.ok(pdaModalSource.includes('Copiar para WhatsApp'), 'Debe incluir botón Copiar para WhatsApp');
  assert.ok(pdaModalSource.includes('Mostrar Vista Previa HTML'), 'Debe incluir botón Mostrar Vista Previa HTML');
  assert.ok(pdaModalSource.includes('Enviar Invitación Portal PDA (Resend)'), 'Debe incluir botón Enviar Invitación Portal PDA');

  // f) Reutilización en PortAgentsAndPdasModal y OwnerPortalWorkspace
  assert.ok(portAgentsModalSource.includes('<PdaRequestModal'), 'PortAgentsAndPdasModal debe renderizar PdaRequestModal');
  assert.ok(ownerWorkspaceSource.includes('PortAgentsAndPdasModal'), 'OwnerPortalWorkspace debe importar y renderizar PortAgentsAndPdasModal');
});

test('2. Botón "Agentes & PDAs (POL / POD)" en vista de detalle de consulta en OwnerPortalWorkspace y modal emergente sin salir a DataBridge', () => {
  const ownerWorkspaceSource = fs.readFileSync(path.join(REPO_ROOT, 'src/components/OwnerPortalWorkspace.jsx'), 'utf8');
  const portAgentsModalSource = fs.readFileSync(path.join(REPO_ROOT, 'src/components/pda/PortAgentsAndPdasModal.jsx'), 'utf8');

  // Botón visible con badge contador
  assert.ok(ownerWorkspaceSource.includes('Agentes & PDAs (POL / POD)'), 'OwnerPortalWorkspace debe incluir botón Agentes & PDAs (POL / POD)');
  assert.ok(ownerWorkspaceSource.includes('setIsPortAgentsModalOpen(true)'), 'El botón debe abrir el modal setIsPortAgentsModalOpen(true)');

  // Pestañas claras dentro del modal
  assert.ok(portAgentsModalSource.includes('Agentes POL · {polName}'), 'Debe incluir pestaña Agentes POL');
  assert.ok(portAgentsModalSource.includes('Agentes POD · {podName}'), 'Debe incluir pestaña Agentes POD');
  assert.ok(portAgentsModalSource.includes('PDAs Recibidas'), 'Debe incluir pestaña PDAs Recibidas');
  assert.ok(portAgentsModalSource.includes('Solicitud a agente manual'), 'Debe incluir opción de solicitud a agente manual');
  assert.ok(portAgentsModalSource.includes('Solicitar PDA'), 'Cada fila debe tener botón Solicitar PDA');
});

test('3. Protocolo Zero-Leak estricto en la plantilla de Solicitud de PDA generada', async () => {
  const { buildPdaRequestTemplateText } = await import('../src/components/pda/pdaTemplateHelper.mjs');

  const payload = {
    portName: 'Algeciras',
    operation: 'LOADING',
    cargoType: 'Wheat in Bulk',
    quantityMt: 25000,
    rateMtDay: 3000,
    estimatedPortDays: 8.3,
    laycan: '10-15 Jan 2027',
    currency: 'USD',
    vesselName: 'M/V ARKLOW VALE',
    vesselImo: '9757137',
    vesselDwt: 28000,
    vesselGt: 18000,
    vesselNrt: 11000,
    vesselLoa: 169,
    vesselBeam: 27,
    vesselDraft: 9.8,
    lang: 'es',
    role: 'OWNER',
  };

  const textEs = buildPdaRequestTemplateText(payload);
  assert.ok(textEs.includes('ASUNTO: Solicitud de PDA - Algeciras - 25,000 MT Wheat in Bulk - M/V ARKLOW VALE (IMO: 9757137)') || textEs.includes('ASUNTO: Solicitud de PDA - Algeciras - 25.000 MT Wheat in Bulk - M/V ARKLOW VALE (IMO: 9757137)'));
  assert.ok(textEs.includes('• Puerto de Escala: Algeciras'));
  assert.ok(textEs.includes('• Operación: CARGA (25,000 MT Wheat in Bulk)') || textEs.includes('• Operación: CARGA (25.000 MT Wheat in Bulk)'));
  assert.ok(textEs.includes('• Buque: M/V ARKLOW VALE (IMO: 9757137)'));
  assert.ok(textEs.includes('• Eslora (LOA): 169 m · Manga (Beam): 27 m'));

  // REGLA ZERO-LEAK: CERO datos de cargador ni tarifa de flete ofertada
  assert.ok(!textEs.includes('Glencore'), 'No debe contener nombres de cargadores');
  assert.ok(!textEs.includes('charterer'), 'No debe filtrar términos de fletador');
  assert.ok(!textEs.includes('Flete'), 'No debe incluir tarifa de flete');
  assert.ok(!textEs.includes('USD/MT'), 'No debe incluir tarifa de flete en $/MT');

  const textEn = buildPdaRequestTemplateText({ ...payload, lang: 'en' });
  assert.ok(textEn.includes('SUBJECT: PDA Request - Algeciras - 25,000 MT Wheat in Bulk'));
  assert.ok(!textEn.includes('Freight'));
  assert.ok(!textEn.includes('Charterer'));
});

test('4. Recepción de múltiples PDAs, desglose PDF estructurado, aplicación a Calculadora y aviso MADRE', () => {
  const portAgentsModalSource = fs.readFileSync(path.join(REPO_ROOT, 'src/components/pda/PortAgentsAndPdasModal.jsx'), 'utf8');
  const ownerWorkspaceSource = fs.readFileSync(path.join(REPO_ROOT, 'src/components/OwnerPortalWorkspace.jsx'), 'utf8');

  // a) Desglose por partidas
  assert.ok(portAgentsModalSource.includes('Port Dues'), 'Debe incluir columna Port Dues');
  assert.ok(portAgentsModalSource.includes('Pilotage'), 'Debe incluir columna Pilotage');
  assert.ok(portAgentsModalSource.includes('Towage'), 'Debe incluir columna Towage');
  assert.ok(portAgentsModalSource.includes('Mooring'), 'Debe incluir columna Mooring');
  assert.ok(portAgentsModalSource.includes('Agency Fee'), 'Debe incluir columna Agency Fee');
  assert.ok(portAgentsModalSource.includes('Taxes / Other'), 'Debe incluir columna Taxes/Other');

  // b) PDF adjunto y botón Aplicar a Calculadora
  assert.ok(portAgentsModalSource.includes('Ver / Descargar PDF'), 'Debe incluir botón para abrir/descargar PDF');
  assert.ok(portAgentsModalSource.includes('Aplicar a Calculadora'), 'Debe incluir botón Aplicar a Calculadora');
  assert.ok(portAgentsModalSource.includes('✓ Aplicada en Calculadora'), 'Debe marcar visualmente cuando está aplicada');

  // c) Botón Subir / Analizar PDF de PDA
  assert.ok(portAgentsModalSource.includes('Subir / Analizar PDF de PDA'), 'Debe incluir botón Subir / Analizar PDF');

  // d) Manejador de aplicación a calculadora inyecta en DOM y State de Cerebro.ia
  assert.ok(ownerWorkspaceSource.includes('handleApplySharedPdaToCalculator'), 'OwnerPortalWorkspace debe tener manejador de aplicación a calculadora');
  assert.ok(ownerWorkspaceSource.includes("pda-pol' : 'pda-pod'"), 'Debe inyectar en pda-pol o pda-pod según tramo');
  assert.ok(ownerWorkspaceSource.includes('recalcularDiasPuerto'), 'Debe recalcular días de puerto');
  assert.ok(ownerWorkspaceSource.includes('runEngine'), 'Debe disparar runEngine');

  // e) Notificación automática en MADRE
  assert.ok(ownerWorkspaceSource.includes('mostrarGloboProactivo'), 'Debe disparar aviso proactivo en MADRE');
  assert.ok(ownerWorkspaceSource.includes('pda_recibida'), 'Debe usar tipo de evento pda_recibida');
});

test('5. Seguridad Multi-Tenant en endpoints de backend: HTTP 403 Forbidden para CHARTERER o acceso cruzado', async () => {
  const sendPdaSource = fs.readFileSync(path.join(REPO_ROOT, 'netlify/functions/send-pda-invite.ts'), 'utf8');
  const sharePdaSource = fs.readFileSync(path.join(REPO_ROOT, 'netlify/functions/share-pda-owner.ts'), 'utf8');
  const brokerMatchSource = fs.readFileSync(path.join(REPO_ROOT, 'netlify/functions/broker-match.ts'), 'utf8');

  // a) send-pda-invite.ts bloquea CHARTERER y valida pertenencia a organización de armador
  assert.ok(sendPdaSource.includes("role === 'CHARTERER'"), 'send-pda-invite debe verificar rol CHARTERER');
  assert.ok(sendPdaSource.includes('403'), 'send-pda-invite debe devolver 403');
  assert.ok(sendPdaSource.includes('owner_org_id'), 'send-pda-invite debe validar owner_org_id');

  // b) share-pda-owner.ts bloquea CHARTERER y valida pertenencia a organización
  assert.ok(sharePdaSource.includes("role === 'CHARTERER'"), 'share-pda-owner debe verificar rol CHARTERER');
  assert.ok(sharePdaSource.includes('403'), 'share-pda-owner debe devolver 403');
  assert.ok(sharePdaSource.includes('owner_org_id'), 'share-pda-owner debe validar owner_org_id');

  // c) broker-match.ts bloquea CHARTERER
  assert.ok(brokerMatchSource.includes('role === "CHARTERER"'), 'broker-match debe bloquear rol CHARTERER');
  assert.ok(brokerMatchSource.includes('403'), 'broker-match debe devolver 403');
});

test('6. Sincronización de traducciones en ES / EN / FR', async () => {
  const { EN_DICT } = await import('../src/i18n/enDict.mjs');
  const { FR_DICT } = await import('../src/i18n/frDict.mjs');
  const { tPortal } = await import('../src/i18n/commercialPortalI18n.mjs');

  const testKeys = [
    'Agentes & PDAs (POL / POD)',
    'Agentes POL',
    'Agentes POD',
    'PDAs Recibidas',
    'Solicitar PDA',
    'Subir / Analizar PDF de PDA',
    'Aplicar a Calculadora',
    'Nueva PDA recibida',
  ];

  for (const k of testKeys) {
    assert.ok(EN_DICT[k], `enDict debe contener traducción para "${k}"`);
    assert.ok(FR_DICT[k], `frDict debe contener traducción para "${k}"`);
    assert.notEqual(tPortal(k, 'fr'), k, `commercialPortalI18n debe traducir "${k}" al francés`);
  }
});

test('7. Ausencia total de valores hardcodeados o ficticios en share-pda-owner, broker-match y PortAgentsAndPdasModal', () => {
  const sharePdaSource = fs.readFileSync(path.join(REPO_ROOT, 'netlify/functions/share-pda-owner.ts'), 'utf8');
  const portAgentsModalSource = fs.readFileSync(path.join(REPO_ROOT, 'src/components/pda/PortAgentsAndPdasModal.jsx'), 'utf8');
  const brokerMatchSource = fs.readFileSync(path.join(REPO_ROOT, 'netlify/functions/broker-match.ts'), 'utf8');

  // Ninguno debe contener 'owner@atlanticosur.com'
  assert.ok(!sharePdaSource.includes('owner@atlanticosur.com'), 'share-pda-owner.ts NO debe contener owner@atlanticosur.com hardcodeado');
  assert.ok(!portAgentsModalSource.includes('owner@atlanticosur.com'), 'PortAgentsAndPdasModal.jsx NO debe contener owner@atlanticosur.com');

  // Ninguno debe contener el importe ficticio 12000
  assert.ok(!sharePdaSource.includes('12000'), 'share-pda-owner.ts NO debe contener 12000');
  assert.ok(!portAgentsModalSource.includes('12000'), 'PortAgentsAndPdasModal.jsx NO debe contener 12000');

  // broker-match.ts NO debe contener FALLBACK_AGENCIES_BY_COUNTRY ni emails inventados
  assert.ok(!brokerMatchSource.includes('FALLBACK_AGENCIES_BY_COUNTRY'), 'broker-match.ts NO debe contener FALLBACK_AGENCIES_BY_COUNTRY');
  assert.ok(!brokerMatchSource.includes('pda.valencia@marmedsa.com'), 'broker-match.ts NO debe contener pda.valencia@marmedsa.com');
  assert.ok(!brokerMatchSource.includes('skikda@alshiplink.com'), 'broker-match.ts NO debe contener skikda@alshiplink.com');

  // PortAgentsAndPdasModal.jsx NO debe contener fallbacks 'ES' o 'DZ'
  assert.ok(!portAgentsModalSource.includes("|| 'ES'"), "PortAgentsAndPdasModal.jsx NO debe contener fallback 'ES'");
  assert.ok(!portAgentsModalSource.includes("|| 'DZ'"), "PortAgentsAndPdasModal.jsx NO debe contener fallback 'DZ'");
});

test('8. Validación estricta multi-tenant y verificación de sesión en send-pda-invite, share-pda-owner y broker-match', () => {
  const sendPdaSource = fs.readFileSync(path.join(REPO_ROOT, 'netlify/functions/send-pda-invite.ts'), 'utf8');
  const sharePdaSource = fs.readFileSync(path.join(REPO_ROOT, 'netlify/functions/share-pda-owner.ts'), 'utf8');
  const brokerMatchSource = fs.readFileSync(path.join(REPO_ROOT, 'netlify/functions/broker-match.ts'), 'utf8');

  // Verificación de extractOwnerSession
  assert.ok(sendPdaSource.includes('extractOwnerSession'), 'send-pda-invite.ts debe usar extractOwnerSession');
  assert.ok(sharePdaSource.includes('extractOwnerSession'), 'share-pda-owner.ts debe usar extractOwnerSession');
  assert.ok(brokerMatchSource.includes('extractOwnerSession'), 'broker-match.ts debe usar extractOwnerSession');

  // Rechazo explícito de CHARTERER
  assert.ok(sendPdaSource.includes("authSession?.role === 'CHARTERER'"), 'send-pda-invite.ts debe rechazar sesiones CHARTERER');
  assert.ok(sharePdaSource.includes("authSession?.role === 'CHARTERER'"), 'share-pda-owner.ts debe rechazar sesiones CHARTERER');
  assert.ok(brokerMatchSource.includes('authSession?.role === "CHARTERER"'), 'broker-match.ts debe rechazar sesiones CHARTERER');

  // Validación estricta de callerOrgId sin bypass
  assert.ok(sendPdaSource.includes('!callerOrgId'), 'send-pda-invite.ts debe rechazar si callerOrgId está ausente o no coincide');
  assert.ok(sharePdaSource.includes('!callerOrgId'), 'share-pda-owner.ts debe rechazar si callerOrgId está ausente o no coincide');
});

test('9. Exposición de pdasCount en consultas del armador para disparo reactivo en MADRE y campana', () => {
  const ownerInquiriesSource = fs.readFileSync(path.join(REPO_ROOT, 'netlify/functions/owner-inquiries.ts'), 'utf8');
  const guestPdaSource = fs.readFileSync(path.join(REPO_ROOT, 'netlify/functions/guest-pda-invite.ts'), 'utf8');

  assert.ok(ownerInquiriesSource.includes('pdasCount'), 'owner-inquiries.ts debe calcular y exponer pdasCount');
  assert.ok(ownerInquiriesSource.includes('pda_owner_shares'), 'owner-inquiries.ts debe consultar conteo en pda_owner_shares');

  // Propagación en guest-pda-invite con email real del armador
  assert.ok(guestPdaSource.includes('realOwnerEmail'), 'guest-pda-invite.ts debe resolver el email real del armador');
  assert.ok(guestPdaSource.includes('cargo_inquiries'), 'guest-pda-invite.ts debe consultar cargo_inquiries/organizations');
});

test('10. Evaluación correcta del checkbox BCC según el rol y soporte de appliedPdaByLeg para POL y POD', () => {
  const pdaModalSource = fs.readFileSync(path.join(REPO_ROOT, 'src/components/pda/PdaRequestModal.jsx'), 'utf8');
  const ownerWorkspaceSource = fs.readFileSync(path.join(REPO_ROOT, 'src/components/OwnerPortalWorkspace.jsx'), 'utf8');
  const portAgentsModalSource = fs.readFileSync(path.join(REPO_ROOT, 'src/components/pda/PortAgentsAndPdasModal.jsx'), 'utf8');

  // Checkbox BCC condicionado a userRole === 'OWNER'
  assert.ok(
    pdaModalSource.includes("userRole === 'OWNER' ? Boolean(pdaRequestData.sendCopyToOwner ?? true) : Boolean(pdaRequestData.sendCopyToBroker ?? true)"),
    'PdaRequestModal debe evaluar sendCopyToOwner para OWNER y sendCopyToBroker para BROKER'
  );

  // appliedPdaByLeg para mantener marcadas POL y POD independientemente
  assert.ok(ownerWorkspaceSource.includes('appliedPdaByLeg'), 'OwnerPortalWorkspace debe gestionar appliedPdaByLeg');
  assert.ok(portAgentsModalSource.includes('appliedPdaByLeg'), 'PortAgentsAndPdasModal debe recibir y utilizar appliedPdaByLeg');
});

test('11. PortAgentsAndPdasModal utiliza fetchBrokerMatch y resolvePortCountryIso con paridad total con BrokerDeskWorkspace', () => {
  const portAgentsModalSource = fs.readFileSync(path.join(REPO_ROOT, 'src/components/pda/PortAgentsAndPdasModal.jsx'), 'utf8');

  // Usa el servicio común fetchBrokerMatch
  assert.ok(portAgentsModalSource.includes('fetchBrokerMatch'), 'PortAgentsAndPdasModal debe importar y utilizar fetchBrokerMatch');
  assert.ok(portAgentsModalSource.includes('resolvePortCountryIso'), 'PortAgentsAndPdasModal debe importar y utilizar resolvePortCountryIso');

  // Envía loadCountry y dischargeCountry resueltos
  assert.ok(portAgentsModalSource.includes('loadCountry'), 'Debe enviar loadCountry');
  assert.ok(portAgentsModalSource.includes('dischargeCountry'), 'Debe enviar dischargeCountry');

  // Muestra datos útiles de cada agencia: país, DESK, email, web, botón
  assert.ok(portAgentsModalSource.includes('ag.country_code'), 'Debe mostrar badge de código de país');
  assert.ok(portAgentsModalSource.includes('DESK'), 'Debe mostrar badge DESK');
  assert.ok(portAgentsModalSource.includes('ag.website'), 'Debe incluir enlace a sitio web si existe');
  assert.ok(portAgentsModalSource.includes('Solicitar PDA'), 'Debe incluir botón Solicitar PDA en cada fila');
});

test('12. broker-match.ts resuelve automáticamente código de país para Valencia (ES) y Skikda (DZ) con alias de parámetros', () => {
  const brokerMatchSource = fs.readFileSync(path.join(REPO_ROOT, 'netlify/functions/broker-match.ts'), 'utf8');

  // Helper de resolución y mapa de puertos frecuentes
  assert.ok(brokerMatchSource.includes('resolveCountryForPort'), 'broker-match.ts debe implementar resolveCountryForPort');
  assert.ok(brokerMatchSource.includes('valencia: "ES"') || brokerMatchSource.includes("valencia: 'ES'"), 'Debe mapear valencia a ES');
  assert.ok(brokerMatchSource.includes('skikda: "DZ"') || brokerMatchSource.includes("skikda: 'DZ'"), 'Debe mapear skikda a DZ');

  // Soporte de alias retrocompatibles
  assert.ok(brokerMatchSource.includes('loadPort'), 'Debe aceptar alias loadPort');
  assert.ok(brokerMatchSource.includes('dischargePort'), 'Debe aceptar alias dischargePort');
  assert.ok(brokerMatchSource.includes('polCountry'), 'Debe aceptar alias polCountry');
  assert.ok(brokerMatchSource.includes('podCountry'), 'Debe aceptar alias podCountry');

  // Blindaje para CHARTERER
  assert.ok(brokerMatchSource.includes('403'), 'broker-match.ts debe devolver 403 para CHARTERER');
});

test('13. PdaRequestModal tiene z-index superior a PortAgentsAndPdasModal y precarga agentEmail', () => {
  const pdaModalSource = fs.readFileSync(path.join(REPO_ROOT, 'src/components/pda/PdaRequestModal.jsx'), 'utf8');
  const portAgentsModalSource = fs.readFileSync(path.join(REPO_ROOT, 'src/components/pda/PortAgentsAndPdasModal.jsx'), 'utf8');

  // Verificación de z-index
  assert.ok(pdaModalSource.includes('z-[10000]'), 'PdaRequestModal debe tener z-[10000]');
  assert.ok(portAgentsModalSource.includes('z-[9990]'), 'PortAgentsAndPdasModal debe tener z-[9990]');

  // Precarga de agentEmail en handleOpenRequestModal
  assert.ok(portAgentsModalSource.includes('agentEmail: agent.effective_email'), 'PortAgentsAndPdasModal debe precargar agentEmail del agente clicado');
});

test('14. send-pda-invite.ts filtra dominios de prueba (.local, .test) en BCC y reintenta automáticamente sin BCC ante rechazo', () => {
  const sendPdaSource = fs.readFileSync(path.join(REPO_ROOT, 'netlify/functions/send-pda-invite.ts'), 'utf8');

  // Funciones de saneamiento y filtro de dominios de prueba
  assert.ok(sendPdaSource.includes('isRoutableEmail'), 'send-pda-invite.ts debe incluir isRoutableEmail');
  assert.ok(sendPdaSource.includes('.local'), 'Debe filtrar dominios .local');
  assert.ok(sendPdaSource.includes('.test'), 'Debe filtrar dominios .test');
  assert.ok(sendPdaSource.includes('sanitizeBccList'), 'Debe incluir sanitizeBccList');

  // Lógica de reintento automático sin BCC si falla Resend
  assert.ok(sendPdaSource.includes('delete emailPayload.bcc'), 'Debe reintentar eliminando bcc');
  assert.ok(sendPdaSource.includes('bcc_skipped_reason'), 'Debe exponer bcc_skipped_reason');
});

test('15. PortAgentsAndPdasModal no incluye inquiry en dependencias de fetchAgents y desactiva BCC si email es .local', () => {
  const portAgentsModalSource = fs.readFileSync(path.join(REPO_ROOT, 'src/components/pda/PortAgentsAndPdasModal.jsx'), 'utf8');

  // Import de useRef en PortAgentsAndPdasModal.jsx
  assert.ok(
    /import\s+React[^;]*\buseRef\b[^;]*from\s+['"]react['"]/.test(portAgentsModalSource),
    'PortAgentsAndPdasModal.jsx debe importar useRef de react'
  );

  // Dependencias con primitivos para evitar loop de polling
  assert.ok(
    portAgentsModalSource.includes('[polName, podName, polCountry, podCountry]'),
    'fetchAgents debe depender de primitivos [polName, podName, polCountry, podCountry] y no del objeto inquiry'
  );
  assert.ok(portAgentsModalSource.includes('lastFetchedKeyRef'), 'Debe usar lastFetchedKeyRef para evitar parpadeos');

  // Desactivación de BCC de prueba si el email es .local o .test
  assert.ok(portAgentsModalSource.includes('isTestEmail'), 'Debe evaluar isTestEmail');
  assert.ok(portAgentsModalSource.includes('.local'), 'Debe comprobar .local');
  assert.ok(portAgentsModalSource.includes('safeSendCopyToOwner'), 'Debe inicializar sendCopyToOwner de forma segura');
});

test('16. PdaRequestModal renderiza el banner de confirmación de envío en la zona superior fija antes del scroll', () => {
  const pdaModalSource = fs.readFileSync(path.join(REPO_ROOT, 'src/components/pda/PdaRequestModal.jsx'), 'utf8');

  const bannerIndex = pdaModalSource.indexOf('{sendResult && (');
  const scrollIndex = pdaModalSource.indexOf('{/* Cuerpo con Scroll */}');

  assert.ok(bannerIndex !== -1, 'Debe renderizar {sendResult && (');
  assert.ok(scrollIndex !== -1, 'Debe contener {/* Cuerpo con Scroll */}');
  assert.ok(bannerIndex < scrollIndex, 'El banner {sendResult && ( debe ubicarse ANTES del contenedor scrollable');

  // Botón con estado verde tras envío
  assert.ok(pdaModalSource.includes('✓ Invitación Enviada (Reenviar)'), 'El botón debe cambiar a ✓ Invitación Enviada (Reenviar) tras envío');
});
