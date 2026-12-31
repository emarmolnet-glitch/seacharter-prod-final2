import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { register } from 'node:module';

try {
  register(new URL('./jsx-loader.mjs', import.meta.url));
} catch (_) {}

const bridgeSource = readFileSync(new URL('../src/utils/madreProactiveBridge.js', import.meta.url), 'utf8');
const drawerSource = readFileSync(new URL('../src/components/GlobalMadreDrawer.jsx', import.meta.url), 'utf8');
const assistantSource = readFileSync(new URL('../src/sea-assistant-entry.js', import.meta.url), 'utf8');
const brokerSource = readFileSync(new URL('../src/components/BrokerDeskWorkspace.jsx', import.meta.url), 'utf8');

// Configuración de mock DOM base para todos los tests
const baseDocument = {
  getElementById(id) {
    return null;
  },
  querySelector(sel) {
    return null;
  },
  querySelectorAll(sel) {
    return [];
  },
  createElement(tag) {
    return {
      tagName: tag,
      style: {},
      classList: { add() {}, remove() {}, contains() { return false; } },
      setAttribute() {},
      play: async () => {},
      pause() {},
      querySelector() { return null; },
      remove() {}
    };
  },
  body: {
    appendChild() {},
    innerText: '',
    textContent: ''
  }
};
globalThis.document = baseDocument;

test('1. Desbloqueo de Audio: desbloquearAudioProactivoMadre prepara AudioContext y elemento audio en el gesto de clic', async () => {
  assert.match(bridgeSource, /export function desbloquearAudioProactivoMadre\(\)/);
  assert.match(bridgeSource, /window\.__madreAudioContext/);
  assert.match(bridgeSource, /madre-proactive-audio-player/);

  // Verificación de conexión en gestos de usuario
  assert.match(assistantSource, /desbloquearAudioProactivoMadre/);
  assert.match(brokerSource, /desbloquearAudioProactivoMadre/);

  const { desbloquearAudioProactivoMadre } = await import('../src/utils/madreProactiveBridge.js');
  
  // Simulación de entorno DOM y Web Audio
  let resumeCalled = false;
  let bufferCreated = false;
  globalThis.window = globalThis.window || {};
  globalThis.window.AudioContext = class {
    constructor() {
      this.state = 'suspended';
    }
    async resume() {
      resumeCalled = true;
      this.state = 'running';
    }
    async decodeAudioData() {
      return {};
    }
    createBuffer() {
      bufferCreated = true;
      return {};
    }
    createBufferSource() {
      return {
        connect() {},
        start() {}
      };
    }
  };

  const createdElements = [];
  globalThis.document = {
    ...baseDocument,
    getElementById(id) {
      return createdElements.find(el => el.id === id) || null;
    },
    createElement(tag) {
      const el = {
        tagName: tag,
        style: {},
        classList: { add() {}, remove() {}, contains() { return false; } },
        setAttribute() {},
        play: async () => {},
        pause() {},
        querySelector() { return null; },
        remove() {}
      };
      createdElements.push(el);
      return el;
    },
    body: {
      ...baseDocument.body,
      appendChild(el) {
        createdElements.push(el);
      }
    }
  };

  desbloquearAudioProactivoMadre();
  assert.ok(resumeCalled, 'Debe reanudar AudioContext');
  assert.ok(bufferCreated, 'Debe crear micro-buffer silencioso de desbloqueo');
  assert.equal(globalThis.window.__madreAudioUnlocked, true);
});

test('2. Cero Falsos Positivos: Si el panel de cálculo está vacío (valores en 0 o sin ruta), NO dispares nada', async () => {
  const { evaluarAlertaProactivaMadre } = await import('../src/utils/madreProactiveBridge.js');

  // Estado 1: Todo en 0 y sin puertos
  const resEmpty = evaluarAlertaProactivaMadre(null, {
    pol: '',
    pod: '',
    cargoQty: 0,
    breakEven: 0,
    freightSell: 0,
    tceOwner: 0,
    netProfitOwner: 0
  });
  assert.equal(resEmpty, null, 'Con calculadora vacía no debe disparar alerta');

  // Estado 2: Puertos presentes pero valores numéricos en 0 y carga en 0
  const resZeroCargo = evaluarAlertaProactivaMadre(null, {
    pol: 'Rotterdam',
    pod: 'Houston',
    cargoQty: 0,
    breakEven: 0,
    freightSell: 0,
    tceOwner: 0,
    netProfitOwner: 0
  });
  assert.equal(resZeroCargo, null, 'Con carga en 0 no debe disparar alerta');

  // Estado 3: Carga positiva pero todos los números financieros en 0
  const resZeroFin = evaluarAlertaProactivaMadre(null, {
    pol: 'Rotterdam',
    pod: 'Houston',
    cargoQty: 25000,
    breakEven: 0,
    freightSell: 0,
    tceOwner: 0,
    netProfitOwner: 0
  });
  assert.equal(resZeroFin, null, 'Con indicadores en 0 no debe disparar alerta');
});

test('3. Disparadores Claros de calculo_inviable: Margen negativo, flete menor que break-even, TCE negativo y congestión', async () => {
  const { evaluarAlertaProactivaMadre } = await import('../src/utils/madreProactiveBridge.js');

  const originalFetch = globalThis.fetch;
  globalThis.fetch = async (url, opts) => {
    return {
      ok: true,
      json: async () => ({
        voiceSummary: 'Atención: Margen neto negativo detectado.',
        respuesta: 'El margen neto del viaje es negativo ($ -12,400).'
      }),
      arrayBuffer: async () => new ArrayBuffer(1)
    };
  };

  try {
    // Caso A: Margen neto negativo
    const resInviableMargin = evaluarAlertaProactivaMadre(null, {
      pol: 'Rotterdam',
      pod: 'Houston',
      cargoQty: 25000,
      breakEven: 32.5,
      freightSell: 28.0,
      tceOwner: 4500,
      netProfitOwner: -12400,
      portDays: 4,
      seaDays: 14
    });

    assert.ok(resInviableMargin, 'Debe detectar cálculo inviable');
    assert.equal(resInviableMargin.evento_proactivo, 'calculo_inviable');
    assert.equal(resInviableMargin.parametros.netProfitOwner, -12400);

    // Caso B: Viaje rentable pero con días de puerto desproporcionados -> dispara puerto_excesivo (NO calculo_inviable)
    const resCongestion = evaluarAlertaProactivaMadre(null, {
      pol: 'Santos',
      pod: 'Qingdao',
      cargoQty: 50000,
      breakEven: 40.0,
      freightSell: 42.0,
      tceOwner: 11000,
      netProfitOwner: 25000,
      portDays: 22,
      seaDays: 10
    });

    assert.ok(resCongestion, 'Debe detectar congestión desproporcionada');
    assert.equal(resCongestion.evento_proactivo, 'puerto_excesivo', 'Viaje rentable con exceso de puerto debe ser puerto_excesivo');
  } finally {
    globalThis.fetch = originalFetch;
  }
});

test('4. Disparador de laycan_ajustado: Ventana < 48h o etaPol posterior a Cancelling (sin falsos positivos por seaDays)', async () => {
  const { evaluarAlertaProactivaMadre } = await import('../src/utils/madreProactiveBridge.js');

  const originalFetch = globalThis.fetch;
  globalThis.fetch = async () => ({
    ok: true,
    json: async () => ({
      voiceSummary: 'Alerta: El ETA estimado supera la fecha cancelling o la ventana de laycan es inviable.',
      respuesta: 'El buque no alcanzará el puerto de carga a tiempo o la ventana de laycan es menor de 48 horas.'
    }),
    arrayBuffer: async () => new ArrayBuffer(1)
  });

  try {
    // Caso A: etaPol supera la fecha cancelling en POL -> dispara laycan_ajustado
    const resEtaPolAtrasado = evaluarAlertaProactivaMadre(null, {
      pol: 'Algeciras',
      pod: 'Antwerp',
      cargoQty: 10000,
      breakEven: 22.0,
      freightSell: 26.0,
      tceOwner: 9500,
      netProfitOwner: 15000,
      portDays: 3,
      seaDays: 8,
      laydays: '2026-08-10',
      cancelling: '2026-08-12',
      etaPol: '2026-08-14'
    });
    assert.ok(resEtaPolAtrasado, 'Debe disparar laycan_ajustado cuando etaPol supera cancelling');
    assert.equal(resEtaPolAtrasado.evento_proactivo, 'laycan_ajustado');

    // Caso B: Ventana de laycan demasiado estrecha (< 48 horas)
    const resVentanaEstrecha = evaluarAlertaProactivaMadre(null, {
      pol: 'Valencia',
      pod: 'Genoa',
      cargoQty: 12000,
      breakEven: 20.0,
      freightSell: 24.0,
      tceOwner: 8500,
      netProfitOwner: 12000,
      portDays: 2,
      seaDays: 2,
      laydays: '2026-08-10 08:00',
      cancelling: '2026-08-11 12:00' // 28h de ventana (< 48h)
    });
    assert.ok(resVentanaEstrecha, 'Debe disparar laycan_ajustado cuando la ventana de laycan es menor a 48h');
    assert.equal(resVentanaEstrecha.evento_proactivo, 'laycan_ajustado');

    // Caso C: Viaje normal con 5 días de laycan y 8 seaDays de navegación cargada -> NO dispara falsa alarma
    const resViajeNormal = evaluarAlertaProactivaMadre(null, {
      pol: 'Rotterdam',
      pod: 'Casablanca',
      cargoQty: 20000,
      breakEven: 25.0,
      freightSell: 30.0,
      tceOwner: 12000,
      netProfitOwner: 35000,
      portDays: 3,
      seaDays: 8, // 8 días de mar NUNCA deben sumarse al laycanStart
      laydays: '2026-08-10',
      cancelling: '2026-08-15' // Ventana de 5 días (120h >= 48h), sin retraso en POL
    });
    assert.equal(resViajeNormal, null, 'Un viaje con ventana de 5 días de laycan y 8 seaDays NO debe disparar falsa alarma');
  } finally {
    globalThis.fetch = originalFetch;
  }
});

test('5. Control Anti-spam: No repetir el mismo aviso dos veces seguidas en menos de 15 segundos', async () => {
  const { evaluarAlertaProactivaMadre } = await import('../src/utils/madreProactiveBridge.js');

  const originalFetch = globalThis.fetch;
  globalThis.fetch = async () => ({
    ok: true,
    json: async () => ({ voiceSummary: 'Aviso', respuesta: 'Aviso completo' }),
    arrayBuffer: async () => new ArrayBuffer(1)
  });

  try {
    const estadoIdentico = {
      pol: 'Bilbao',
      pod: 'Liverpool',
      cargoQty: 7500,
      breakEven: 25.0,
      freightSell: 21.0,
      tceOwner: -2000,
      netProfitOwner: -8000,
      portDays: 2,
      seaDays: 3
    };

    const primeraVez = evaluarAlertaProactivaMadre(null, estadoIdentico);
    assert.ok(primeraVez, 'Primera evaluación debe disparar alerta');

    const segundaVezInmediata = evaluarAlertaProactivaMadre(null, estadoIdentico);
    assert.equal(segundaVezInmediata, null, 'Segunda evaluación idéntica inmediata debe ser bloqueada por anti-spam');
  } finally {
    globalThis.fetch = originalFetch;
  }
});

test('6. Llamada Silenciosa a madre-chat: Estructura estricta de payload y cabecera sin abrir chat', async () => {
  const { lanzarAlertaProactivaMadre } = await import('../src/utils/madreProactiveBridge.js');

  let chatPayload = null;
  const originalFetch = globalThis.fetch;
  globalThis.fetch = async (url, opts) => {
    if (url.includes('madre-chat')) {
      chatPayload = JSON.parse(opts.body);
      return {
        ok: true,
        json: async () => ({
          voiceSummary: 'Aviso de prueba',
          respuesta: 'Respuesta analítica de prueba'
        })
      };
    }
    return {
      ok: true,
      arrayBuffer: async () => new ArrayBuffer(1)
    };
  };

  try {
    const params = {
      pol: 'Dakar',
      pod: 'Valencia',
      cargoQty: 15000,
      categoria_carga: 'Carga Unitizada / Envasada',
      producto_especifico: 'Big Bags (Materiales/Cemento)',
      packaging: 'Big Bags',
      metodo_carga_pol: 'Big Bags - Grúa Barco',
      metodo_descarga_pod: 'Big Bags - Grúa Portuaria',
      es_carga_envasada: true,
      tceUsdDay: 7200,
      breakEven: 29.5,
      freightSell: 27.0,
      netProfitOwner: -5000
    };

    await lanzarAlertaProactivaMadre('calculo_inviable', params);

    assert.ok(chatPayload, 'Debe invocar madre-chat con payload');
    assert.equal(chatPayload.evento_proactivo, 'calculo_inviable');
    assert.equal(chatPayload.current_module, 'seacharter');
    assert.equal(chatPayload.contexto_ui.vista_activa, 'seacharter_calculadora');
    assert.equal(chatPayload.contexto_ui.modulo_actual, 'seacharter');
    assert.equal(chatPayload.contexto_ui.categoria_carga, 'Carga Unitizada / Envasada');
    assert.equal(chatPayload.contexto_ui.producto_especifico, 'Big Bags (Materiales/Cemento)');
    assert.equal(chatPayload.contexto_ui.metodo_carga_pol, 'Big Bags - Grúa Barco');
    assert.equal(chatPayload.contexto_ui.metodo_descarga_pod, 'Big Bags - Grúa Portuaria');
    assert.equal(chatPayload.contexto_ui.es_carga_envasada, true);
    assert.deepEqual(chatPayload.contexto_ui.parametros_activos, params);
    assert.equal(chatPayload.contexto_ui.parametros_activos.es_carga_envasada, true);

    // Memoria en window
    assert.equal(globalThis.window.__ultimoAvisoProactivoMadre, 'Respuesta analítica de prueba');
    assert.equal(globalThis.window.__ultimoAvisoProactivoVoiceSummary, 'Aviso de prueba');
  } finally {
    globalThis.fetch = originalFetch;
  }
});

test('7. Memoria del Aviso: Al abrir el chat se muestra visualmente y en el primer envío se transmite en ultimoAvisoProactivo', () => {
  // Debe contemplar window.__ultimoAvisoProactivoMadre al abrir
  assert.match(drawerSource, /__ultimoAvisoProactivoMadre/);

  // En handleSendMessage debe adjuntar ultimoAvisoProactivo
  assert.match(drawerSource, /ultimoAvisoProactivo:\s*window\.__ultimoAvisoProactivoMadre/);

  // Debe limpiar el estado para no repetirlo
  assert.match(drawerSource, /window\.__ultimoAvisoProactivoMadre\s*=\s*null/);

  // cleanHistory no debe meter mensajes proactivos huérfanos
  assert.match(drawerSource, /!m\.isProactive/);
});

test('8. Contexto de Vetting: Al abrir MADRE en vista Vetting, vista_activa incluye "vetting" y pasa estados_financieros_subidos', async () => {
  globalThis.document = {
    ...baseDocument,
    querySelector: () => null,
    body: {
      ...baseDocument.body,
      innerText: 'SOLICITUDES DE CARGA & VETTING MADRE Nivel 2 (Auditado) Estados Financieros Auditados'
    }
  };

  const { getCoreProUIContext } = await import('../src/components/GlobalMadreDrawer.jsx');

  // Simulación de pestaña Vetting activa
  globalThis.window = globalThis.window || {};
  globalThis.window.activeTab = 'vetting';
  globalThis.window.__SELECTED_INQUIRY__ = {
    kycLevel: 2,
    kycStatus: 'VERIFIED_L2',
    vettingStatus: 'VERIFIED',
    hasFinancials: true
  };

  const context = getCoreProUIContext();
  assert.ok(context.vista_activa.toLowerCase().includes('vetting'), 'vista_activa debe incluir "vetting"');
  assert.equal(context.estados_financieros_subidos, true, 'estados_financieros_subidos debe ser true para Nivel 2');
  assert.equal(context.estado_documentacion, 'VERIFIED_L2');
  assert.equal(context.estado_vetting, 'VERIFIED');

  // Limpiar
  delete globalThis.window.activeTab;
  delete globalThis.window.__SELECTED_INQUIRY__;
});

test('9. Detección de Envase y Métodos: evaluarAlertaProactivaMadre y getCoreProUIContext extraen Big Bags y métodos', async () => {
  const { evaluarAlertaProactivaMadre } = await import('../src/utils/madreProactiveBridge.js');
  const { getCoreProUIContext } = await import('../src/components/GlobalMadreDrawer.jsx');

  const originalFetch = globalThis.fetch;
  globalThis.fetch = async () => ({
    ok: true,
    json: async () => ({ voiceSummary: 'Test', respuesta: 'Test' }),
    arrayBuffer: async () => new ArrayBuffer(1)
  });

  try {
    // Caso con Big Bags
    const alerta = evaluarAlertaProactivaMadre(null, {
      pol: 'Almería',
      pod: 'Casablanca',
      cargoQty: 8000,
      categoria_carga: 'Carga Unitizada / Envasada',
      producto_especifico: 'Big Bags (Cemento/Químicos)',
      metodo_carga_pol: 'Big Bags - Grúa Barco',
      metodo_descarga_pod: 'Big Bags - Grúa Portuaria',
      breakEven: 30.0,
      freightSell: 25.0, // Inviable
      tceOwner: 3000,
      netProfitOwner: -4000
    });

    assert.ok(alerta, 'Debe generar alerta');
    assert.equal(alerta.parametros.categoria_carga, 'Carga Unitizada / Envasada');
    assert.equal(alerta.parametros.producto_especifico, 'Big Bags (Cemento/Químicos)');
    assert.equal(alerta.parametros.metodo_carga_pol, 'Big Bags - Grúa Barco');
    assert.equal(alerta.parametros.metodo_descarga_pod, 'Big Bags - Grúa Portuaria');
    assert.equal(alerta.parametros.es_carga_envasada, true, 'Debe marcar es_carga_envasada como true');

    // Contexto UI de Core PRO
    globalThis.window = globalThis.window || {};
    globalThis.window.State = {
      categoria_carga: 'Carga Unitizada / Envasada',
      producto_especifico: 'Big Bags (Materiales/Cemento)',
      metodo_carga_pol: 'Big Bags - Grúa Barco',
      metodo_descarga_pod: 'Big Bags - Grúa Portuaria'
    };

    const coreContext = getCoreProUIContext();
    assert.equal(coreContext.categoria_carga, 'Carga Unitizada / Envasada');
    assert.equal(coreContext.producto_especifico, 'Big Bags (Materiales/Cemento)');
    assert.equal(coreContext.metodo_carga_pol, 'Big Bags - Grúa Barco');
    assert.equal(coreContext.metodo_descarga_pod, 'Big Bags - Grúa Portuaria');
    assert.equal(coreContext.es_carga_envasada, true);
    assert.equal(coreContext.parametros_activos.es_carga_envasada, true);
  } finally {
    globalThis.fetch = originalFetch;
    delete globalThis.window.State;
  }
});

test('10. Chat Normal vs Escáner/Subida: No auto-vincula documento fantasma en chat normal tras cálculo de Big Bags', async () => {
  const { buildMadreMessagePayload, getCoreProUIContext } = await import('../src/components/GlobalMadreDrawer.jsx');
  const { evaluarAlertaProactivaMadre } = await import('../src/utils/madreProactiveBridge.js');

  // Simulación de expediente en DOM con texto residual GENCON neumático en #recapInput
  const mockElements = {
    'quick-ref': { value: 'RDM/2026-9912', textContent: 'RDM/2026-9912' },
    'recapInput': { value: 'RECAP / CONTRACT ADDENDUM (GENCON 94) - Cemento a granel sistema neumático 3.600 / 4.500 MT/día' },
    'port-pol': { value: 'Valencia' },
    'port-pod': { value: 'Orán' },
    'cargo-qty': { value: '7500' }
  };

  const oldDoc = globalThis.document;
  globalThis.document = {
    ...baseDocument,
    body: {
      ...baseDocument.body,
      querySelectorAll: () => []
    },
    getElementById(id) {
      return mockElements[id] || null;
    },
    querySelector(sel) {
      if (sel === '#quick-ref') return mockElements['quick-ref'];
      if (sel === '#recapInput') return mockElements['recapInput'];
      if (sel.includes('pills_metodo_carga')) {
        return { textContent: 'Big Bags - Grúa Portuaria' };
      }
      return null;
    },
    querySelectorAll() {
      return [];
    }
  };

  globalThis.window = globalThis.window || {};
  globalThis.window.State = {
    pol: 'Valencia',
    pod: 'Orán',
    cargo: 7500,
    cargoQty: 7500,
    categoria_carga: 'Carga Unitizada / Envasada',
    producto_especifico: 'Big Bags (Cemento Especial)',
    packaging: 'Big Bags',
    metodo_carga_pol: 'Big Bags - Grúa Portuaria',
    metodo_descarga_pod: 'Big Bags - Grúa Portuaria',
    reference: 'RDM/2026-9912'
  };

  try {
    // 1. Envío de mensaje normal de chat (sin pulsar "Escanear" y sin subir archivo)
    const normalChatMessage = 'Hola MADRE, ¿qué margen y flete recomiendas para este cargamento de Big Bags?';
    const resultNormal = buildMadreMessagePayload({
      textToProcess: normalChatMessage,
      currentLang: 'es',
      messages: [],
      isExplicitScan: false,
      explicitAttachedDoc: null
    });

    // A. NO se activa Documento vinculado
    assert.equal(resultNormal.effectiveAudit, null, 'En chat normal NO se debe vincular ningún documento');
    assert.equal(resultNormal.hasCriticalAudit, false, 'En chat normal hasCriticalAudit debe ser false');

    // B. El payload enviado a madre-chat NO lleva scanMode: "audit_critical" ni auditPayload
    assert.equal(resultNormal.payload.scanMode, undefined, 'El payload de chat normal NO debe llevar scanMode="audit_critical"');
    assert.equal(resultNormal.payload.auditPayload, undefined, 'El payload de chat normal NO debe llevar auditPayload fantasma');

    // C. Sí lleva contexto_ui fresco con es_carga_envasada: true y metodo_carga_pol actualizado
    assert.ok(resultNormal.payload.contexto_ui, 'Debe incluir contexto_ui');
    assert.equal(resultNormal.payload.contexto_ui.es_carga_envasada, true, 'contexto_ui debe detectar es_carga_envasada: true');
    assert.equal(resultNormal.payload.contexto_ui.metodo_carga_pol, 'Big Bags - Grúa Portuaria', 'contexto_ui debe reflejar el método en caliente del DOM/State');
    assert.equal(resultNormal.payload.contexto_ui.producto_especifico, 'Big Bags (Cemento Especial)');

    // 2. Comprobación de que el escaneo explícito SÍ activa la vinculación
    const resultScan = buildMadreMessagePayload({
      textToProcess: 'Escanear y auditar pantalla Core PRO',
      currentLang: 'es',
      messages: [],
      isExplicitScan: true,
      explicitAttachedDoc: null
    });
    assert.ok(resultScan.effectiveAudit, 'Al escanear explícitamente sí debe capturar auditoría');
    assert.equal(resultScan.payload.scanMode, 'audit_critical', 'Al escanear explícitamente sí debe viajar como audit_critical');
    assert.ok(resultScan.payload.auditPayload, 'Al escanear explícitamente sí debe llevar auditPayload');

    // 3. Comprobación de que adjuntar un PDF/documento explícito en MADRE SÍ activa la vinculación
    const explicitDoc = {
      documentName: 'BigBags_Fixture_Recap.pdf',
      documentType: 'PDF',
      rawDocumentText: 'Big Bags Recap 7500 MT Valencia to Oran',
      isExplicitUserUpload: true,
      attachedInMadreSession: true
    };
    const resultUpload = buildMadreMessagePayload({
      textToProcess: 'Audita las cláusulas de este PDF que acabo de adjuntar',
      currentLang: 'es',
      messages: [],
      isExplicitScan: false,
      explicitAttachedDoc: explicitDoc
    });
    assert.equal(resultUpload.effectiveAudit?.documentName, 'BigBags_Fixture_Recap.pdf');
    assert.equal(resultUpload.payload.scanMode, 'audit_critical');
    assert.equal(resultUpload.payload.auditPayload?.documentName, 'BigBags_Fixture_Recap.pdf');

    // 4. Comprobación de limpieza al calcular con cerebro.ia
    let limpiezaLlamada = false;
    globalThis.window.limpiarAuditoriaMadre = () => {
      limpiezaLlamada = true;
    };
    evaluarAlertaProactivaMadre({ action: 'calculate', payload: {} }, globalThis.window.State);
    assert.equal(limpiezaLlamada, true, 'evaluarAlertaProactivaMadre debe invocar limpiarAuditoriaMadre al recibir cálculo');
  } finally {
    globalThis.document = oldDoc;
    delete globalThis.window.State;
    delete globalThis.window.limpiarAuditoriaMadre;
  }
});

test('11. Deduplicación por event.id: el mismo evento no se dispara dos veces (memoria Set y sessionStorage)', async () => {
  const {
    seleccionarEventoGanadorMadre,
    notifiedEventIds,
    resetRadarForTests,
    registrarEventoNotificado
  } = await import('../src/utils/madreProactiveBridge.js');

  const storageMap = new Map();
  globalThis.sessionStorage = {
    getItem: (k) => storageMap.get(k) || null,
    setItem: (k, v) => storageMap.set(k, String(v)),
    removeItem: (k) => storageMap.delete(k),
    clear: () => storageMap.clear()
  };

  try {
    resetRadarForTests();
    assert.equal(notifiedEventIds.size, 0);

    const eventoPrueba = {
      id: 'evt-test-101',
      tipo: 'oferta_recibida',
      expedienteRef: 'RDM/2026-9912',
      payload: {
        fleteUnitario: 32.5,
        vesselName: 'Nordic Bulk'
      }
    };

    // 1. Primer poll: el evento no ha sido notificado -> debe seleccionarse
    const ganador1 = seleccionarEventoGanadorMadre([eventoPrueba]);
    assert.ok(ganador1, 'En el primer poll el evento debe ser seleccionado');
    assert.equal(ganador1.id, 'evt-test-101');
    assert.equal(ganador1.tipo, 'oferta_recibida');
    assert.ok(notifiedEventIds.has('evt-test-101'), 'Debe guardarse en el Set notifiedEventIds');

    // Comprobación de persistencia en sessionStorage
    const stored = globalThis.sessionStorage.getItem('madre_notified_event_ids');
    assert.ok(stored, 'Debe persistirse en sessionStorage');
    assert.ok(stored.includes('evt-test-101'), 'sessionStorage debe contener el id del evento');

    // 2. Segundo poll: el mismo evento llega de nuevo -> NO se debe disparar (retorna null)
    const ganador2 = seleccionarEventoGanadorMadre([eventoPrueba]);
    assert.equal(ganador2, null, 'El mismo evento ya notificado debe ser descartado (deduplicación estricta)');

    // 3. Llega un lote mixto (evento viejo + evento nuevo)
    const eventoNuevo = {
      id: 'evt-test-102',
      tipo: 'oferta_recibida',
      expedienteRef: 'RDM/2026-9915',
      payload: { fleteUnitario: 28.0 }
    };

    const ganador3 = seleccionarEventoGanadorMadre([eventoPrueba, eventoNuevo]);
    assert.ok(ganador3, 'Debe seleccionar el evento nuevo ignorando el viejo');
    assert.equal(ganador3.id, 'evt-test-102');
  } finally {
    resetRadarForTests();
  }
});

test('12. Priorización anti-ruido: si llegan oferta_recibida y comparativa_ofertas juntos, solo dispara comparativa_ofertas', async () => {
  const {
    seleccionarEventoGanadorMadre,
    notifiedEventIds,
    resetRadarForTests
  } = await import('../src/utils/madreProactiveBridge.js');

  try {
    resetRadarForTests();

    // Caso A: oferta_recibida y comparativa_ofertas para el MISMO expediente
    const evOferta = {
      id: 'ev-of-1',
      tipo: 'oferta_recibida',
      expedienteRef: 'RDM/2026-8800',
      payload: { flete: 29.5, owner: 'Atlas Bulk' }
    };

    const evComp = {
      id: 'ev-comp-1',
      tipo: 'comparativa_ofertas',
      expedienteRef: 'RDM/2026-8800',
      payload: {
        ranking: [
          { rank: 1, owner: 'Atlas Bulk', rate: 29.5 },
          { rank: 2, owner: 'Maritime Blue', rate: 31.0 }
        ]
      }
    };

    const ganadorMismoExp = seleccionarEventoGanadorMadre([evOferta, evComp]);
    assert.ok(ganadorMismoExp, 'Debe seleccionar un evento');
    assert.equal(ganadorMismoExp.id, 'ev-comp-1', 'Debe priorizar SOLO comparativa_ofertas sobre oferta_recibida');
    assert.equal(ganadorMismoExp.tipo, 'comparativa_ofertas');

    // Comprobar que evOferta fue marcado como notificado (suprimido) para no repetirlo en polls futuros
    assert.ok(notifiedEventIds.has('ev-of-1'), 'La oferta superseded debe quedar marcada como notificada');
    assert.ok(notifiedEventIds.has('ev-comp-1'), 'La comparativa debe quedar marcada como notificada');

    // Siguiente poll con la oferta suelta -> debe descartarse
    const rePollOferta = seleccionarEventoGanadorMadre([evOferta]);
    assert.equal(rePollOferta, null, 'La oferta suelta superseded no debe volver a dispararse');

    // Caso B: pda_recibida y comparativa_pdas para el mismo expediente
    resetRadarForTests();
    const evPda = {
      id: 'ev-pda-1',
      tipo: 'pda_recibida',
      expedienteRef: 'RDM/2026-7700',
      payload: { costTotal: 12500 }
    };
    const evCompPda = {
      id: 'ev-comp-pda-1',
      tipo: 'comparativa_pdas',
      expedienteRef: 'RDM/2026-7700',
      payload: { mejorPda: 11200 }
    };

    const ganadorPda = seleccionarEventoGanadorMadre([evPda, evCompPda]);
    assert.equal(ganadorPda.id, 'ev-comp-pda-1', 'Debe priorizar comparativa_pdas sobre pda_recibida');

    // Caso C: Jerarquía global de prioridad entre eventos distintos
    // comparativas > pda_recibida > oferta_recibida > nueva_consulta_carga / solicitud_carga_recibida
    resetRadarForTests();
    const evSolicitud = { id: 'ev-sol-1', tipo: 'nueva_consulta_carga', expedienteRef: 'EXP-1' };
    const evOferta2 = { id: 'ev-of-2', tipo: 'oferta_recibida', expedienteRef: 'EXP-2' };
    const evPda2 = { id: 'ev-pda-2', tipo: 'pda_recibida', expedienteRef: 'EXP-3' };
    const evCompCharterer = { id: 'ev-comp-ch-1', tipo: 'comparativa_ofertas_cargador', expedienteRef: 'EXP-4' };

    // Comparativa gana sobre todos
    const ganadorGlobalComp = seleccionarEventoGanadorMadre([evSolicitud, evOferta2, evPda2, evCompCharterer]);
    assert.equal(ganadorGlobalComp.id, 'ev-comp-ch-1', 'Comparativa debe ganar sobre todos los demás tipos');

    // Sin comparativa, PDA gana sobre oferta y solicitud
    resetRadarForTests();
    const ganadorGlobalPda = seleccionarEventoGanadorMadre([evSolicitud, evOferta2, evPda2]);
    assert.equal(ganadorGlobalPda.id, 'ev-pda-2', 'PDA debe ganar sobre oferta y solicitud');

    // Sin PDA, oferta gana sobre solicitud
    resetRadarForTests();
    const ganadorGlobalOferta = seleccionarEventoGanadorMadre([evSolicitud, evOferta2]);
    assert.equal(ganadorGlobalOferta.id, 'ev-of-2', 'Oferta debe ganar sobre nueva_consulta_carga');
  } finally {
    resetRadarForTests();
  }
});

test('13. Aviso preventivo al cargador sin mandato o con perfil incompleto (evaluarPublicacionCargaSinMandato)', async () => {
  const {
    evaluarPublicacionCargaSinMandato,
    resetMandateCooldownForTests
  } = await import('../src/utils/madreProactiveBridge.js');

  const originalFetch = globalThis.fetch;
  let chatCallPayload = null;

  globalThis.fetch = async (url, opts) => {
    if (url.includes('madre-chat')) {
      chatCallPayload = JSON.parse(opts.body);
      return {
        ok: true,
        json: async () => ({
          voiceSummary: 'Atención: Estás intentando publicar una carga sin mandato verificado.',
          respuesta: 'Recomendamos adjuntar prueba de mandato para recibir mejores ofertas de armadores.'
        })
      };
    }
    return {
      ok: true,
      json: async () => ({ ok: true }),
      arrayBuffer: async () => new ArrayBuffer(1)
    };
  };

  try {
    resetMandateCooldownForTests();

    // Caso A: Falta mandato (tieneMandato = false, perfilEmpresaCompleto = true)
    chatCallPayload = null;
    const resSinMandato = evaluarPublicacionCargaSinMandato({
      tieneMandato: false,
      perfilEmpresaCompleto: true,
      pol: 'Algeciras',
      pod: 'Genoa',
      cargoQty: 10000
    });

    assert.ok(resSinMandato, 'Debe disparar evaluación de aviso preventivo');
    assert.equal(resSinMandato.evento_proactivo, 'publicacion_sin_mandato');
    assert.equal(resSinMandato.parametros.tieneMandato, false);
    assert.equal(resSinMandato.parametros.perfilEmpresaCompleto, true);
    assert.equal(resSinMandato.parametros.pol, 'Algeciras');
    assert.equal(resSinMandato.parametros.cargoQty, 10000);

    // Caso B: Control anti-spam dentro de 15 segundos -> debe retornar null
    const resSpam = evaluarPublicacionCargaSinMandato({
      tieneMandato: false,
      perfilEmpresaCompleto: true,
      pol: 'Algeciras',
      pod: 'Genoa',
      cargoQty: 10000
    });
    assert.equal(resSpam, null, 'En menos de 15 segundos debe ser bloqueado por anti-spam');

    // Caso C: Falta perfil de empresa (tieneMandato = true, perfilEmpresaCompleto = false)
    resetMandateCooldownForTests();
    const resSinPerfil = evaluarPublicacionCargaSinMandato({
      tieneMandato: true,
      perfilEmpresaCompleto: false,
      pol: 'Santos',
      pod: 'Rotterdam',
      cargoQty: 30000
    });
    assert.ok(resSinPerfil, 'Debe disparar aviso si falta perfil de empresa');
    assert.equal(resSinPerfil.evento_proactivo, 'publicacion_sin_mandato');
    assert.equal(resSinPerfil.parametros.tieneMandato, true);
    assert.equal(resSinPerfil.parametros.perfilEmpresaCompleto, false);

    // Caso D: AMBOS TRUE (tiene mandato Y perfil completo) -> NO dispara nada (retorna null)
    resetMandateCooldownForTests();
    const resCompleto = evaluarPublicacionCargaSinMandato({
      tieneMandato: true,
      perfilEmpresaCompleto: true,
      pol: 'Valencia',
      pod: 'Oran',
      cargoQty: 5000
    });
    assert.equal(resCompleto, null, 'Si tiene mandato y perfil completo, NO debe disparar ningún aviso');
  } finally {
    globalThis.fetch = originalFetch;
    resetMandateCooldownForTests();
  }
});

test('14. Radar Comercial Silencioso: ciclo completo, query params dinámicos, control de visibilidad y fallback de endpoint', async () => {
  const {
    ejecutarCicloRadarMadre,
    obtenerSesionRolActivo,
    resetRadarForTests,
    MADRE_EVENTS_ENDPOINT,
    MADRE_EVENTS_FALLBACK_ENDPOINT
  } = await import('../src/utils/madreProactiveBridge.js');

  const originalFetch = globalThis.fetch;
  const requestedUrls = [];
  let chatFired = false;

  globalThis.fetch = async (url, opts) => {
    requestedUrls.push(url);
    if (url.includes('madre-events')) {
      return {
        ok: true,
        json: async () => ({
          success: true,
          checkedAt: '2026-12-30T15:00:00.000Z',
          events: [
            {
              id: 'evt-radar-999',
              tipo: 'comparativa_ofertas',
              expedienteRef: 'RDM/2026-1122',
              payload: {
                comparativa: { bestRate: 25.0 }
              }
            }
          ]
        })
      };
    }
    if (url.includes('madre-chat')) {
      chatFired = true;
      return {
        ok: true,
        json: async () => ({
          voiceSummary: 'Tienes una nueva comparativa de ofertas disponible en el expediente RDM/2026-1122.',
          respuesta: 'Se han recibido nuevas ofertas comparativas.'
        })
      };
    }
    return { ok: true, arrayBuffer: async () => new ArrayBuffer(1) };
  };

  try {
    resetRadarForTests();

    // 1. Caso sin sesión activa: no debe hacer fetch
    globalThis.window = globalThis.window || {};
    delete globalThis.window.__madreRadarSessionOverride;
    delete globalThis.window.brokerUserId;
    delete globalThis.window.ownerOrgId;
    delete globalThis.window.chartererOrgId;
    globalThis.window.getGlobalViewMode = () => 'guest';

    requestedUrls.length = 0;
    await ejecutarCicloRadarMadre();
    assert.equal(requestedUrls.length, 0, 'Sin sesión/rol activo identificable no debe realizar peticiones');

    // 2. Caso con sesión broker activa y pestaña visible
    globalThis.window.__madreRadarSessionOverride = {
      role: 'broker',
      brokerUserId: 'usr_broker_789',
      id: 'usr_broker_789'
    };
    globalThis.document.visibilityState = 'visible';
    globalThis.window.State = { reference: 'RDM/2026-1122' };

    let dispatchedRadarEvents = null;
    globalThis.window.dispatchEvent = (ev) => {
      if (ev?.type === 'madre:radar-events') {
        dispatchedRadarEvents = ev.detail?.events;
      }
    };

    requestedUrls.length = 0;
    chatFired = false;
    await ejecutarCicloRadarMadre();

    assert.ok(requestedUrls.length > 0, 'Con sesión broker activa debe consultar madre-events');
    const targetQuery = requestedUrls[0];
    assert.ok(targetQuery.includes('role=broker'), 'Debe incluir role=broker');
    assert.ok(targetQuery.includes('brokerUserId=usr_broker_789'), 'Debe incluir brokerUserId');
    assert.ok(targetQuery.includes('since='), 'Debe incluir param since');
    assert.ok(targetQuery.includes('expedienteRefs='), 'Debe incluir expedienteRefs');
    assert.ok(chatFired, 'Al recibir comparativa_ofertas debe lanzar alerta proactiva a madre-chat');
    assert.ok(dispatchedRadarEvents, 'Debe disparar evento local window madre:radar-events para actualizar la UI en tiempo real');
    assert.equal(dispatchedRadarEvents.length, 1);
    assert.equal(dispatchedRadarEvents[0].id, 'evt-radar-999');

    // 3. Caso pestaña oculta (document.visibilityState = 'hidden'): no debe consultar
    requestedUrls.length = 0;
    globalThis.document.visibilityState = 'hidden';
    await ejecutarCicloRadarMadre();
    assert.equal(requestedUrls.length, 0, 'Con pestaña oculta no debe consultar el radar');

    // 4. Caso Fallback: Si el endpoint primario falla, debe consultar el endpoint de fallback sin romper
    globalThis.document.visibilityState = 'visible';
    requestedUrls.length = 0;
    globalThis.fetch = async (url) => {
      requestedUrls.push(url);
      if (url.startsWith(MADRE_EVENTS_ENDPOINT)) {
        return { ok: false, status: 500 };
      }
      if (url.includes('/.netlify/functions/madre-events')) {
        return {
          ok: true,
          json: async () => ({ success: true, events: [] })
        };
      }
      return { ok: true, json: async () => ({}) };
    };

    await ejecutarCicloRadarMadre();
    assert.ok(requestedUrls.some(u => u.includes('/.netlify/functions/madre-events')), 'Debe intentar el endpoint de fallback');
  } finally {
    globalThis.fetch = originalFetch;
    delete globalThis.window.__madreRadarSessionOverride;
    delete globalThis.window.State;
    resetRadarForTests();
  }
});

test('15. Reconocimiento robusto de roles: obtenerSesionRolActivo reconoce siglas (BRK, OWN, CHR), tildes y desbloqueo pointerdown', async () => {
  const { obtenerSesionRolActivo } = await import('../src/utils/madreProactiveBridge.js');

  // 1. Verificación en código fuente de listener pointerdown global ligero
  assert.match(
    bridgeSource,
    /addEventListener\(['"]pointerdown['"][\s\S]*?desbloquearAudioProactivoMadre[\s\S]*?once:\s*true/,
    'madreProactiveBridge.js debe registrar listener pointerdown con once: true para desbloquear audio en primer clic global'
  );

  const oldGlobalViewMode = globalThis.window?.getGlobalViewMode;
  const oldBrokerId = globalThis.window?.brokerUserId;
  const oldOwnerId = globalThis.window?.ownerOrgId;
  const oldChartererId = globalThis.window?.chartererOrgId;

  try {
    globalThis.window = globalThis.window || {};
    delete globalThis.window.__madreRadarSessionOverride;

    // A. Rol 'BRK'
    globalThis.window.brokerUserId = 'brk_user_001';
    globalThis.window.getGlobalViewMode = () => 'BRK';
    const sesionBrk = obtenerSesionRolActivo();
    assert.ok(sesionBrk, 'Debe resolver sesión para BRK');
    assert.equal(sesionBrk.role, 'broker');
    assert.equal(sesionBrk.brokerUserId, 'brk_user_001');

    // B. Rol 'Bróker (BRK)' con tilde y texto extendido
    globalThis.window.getGlobalViewMode = () => 'Bróker (BRK)';
    const sesionBrokerTilde = obtenerSesionRolActivo();
    assert.ok(sesionBrokerTilde, 'Debe resolver sesión para Bróker (BRK) con tilde');
    assert.equal(sesionBrokerTilde.role, 'broker');
    assert.equal(sesionBrokerTilde.brokerUserId, 'brk_user_001');

    // C. Rol 'OWN'
    globalThis.window.ownerOrgId = 'own_org_002';
    globalThis.window.getGlobalViewMode = () => 'OWN';
    const sesionOwn = obtenerSesionRolActivo();
    assert.ok(sesionOwn, 'Debe resolver sesión para OWN');
    assert.equal(sesionOwn.role, 'owner');
    assert.equal(sesionOwn.ownerOrgId, 'own_org_002');

    // D. Rol 'CHR'
    globalThis.window.chartererOrgId = 'chr_org_003';
    globalThis.window.getGlobalViewMode = () => 'CHR';
    const sesionChr = obtenerSesionRolActivo();
    assert.ok(sesionChr, 'Debe resolver sesión para CHR');
    assert.equal(sesionChr.role, 'charterer');
    assert.equal(sesionChr.chartererOrgId, 'chr_org_003');
  } finally {
    if (oldGlobalViewMode) globalThis.window.getGlobalViewMode = oldGlobalViewMode;
    else delete globalThis.window.getGlobalViewMode;
    if (oldBrokerId) globalThis.window.brokerUserId = oldBrokerId;
    else delete globalThis.window.brokerUserId;
    if (oldOwnerId) globalThis.window.ownerOrgId = oldOwnerId;
    else delete globalThis.window.ownerOrgId;
    if (oldChartererId) globalThis.window.chartererOrgId = oldChartererId;
    else delete globalThis.window.chartererOrgId;
  }
});

test('16. Blindaje Proactivo de PDAs: Baseline silencioso de arranque con PDAs históricas (Nashco / Marmedsa) y filtrado estricto post-login', async () => {
  const {
    evaluarYNotificarPdasBroker,
    resetSessionAndHydrationForTests,
    cargarAnnouncedPdaIds,
    announcedPdaIds,
    ANNOUNCED_PDA_IDS_STORAGE_KEY,
    getInitialHydrationState,
    getSessionStartedAt,
    setSessionStartedAt
  } = await import('../src/utils/madreProactiveBridge.js');

  const storageMap = new Map();
  globalThis.localStorage = {
    getItem: (k) => storageMap.get(k) || null,
    setItem: (k, v) => storageMap.set(k, String(v)),
    removeItem: (k) => storageMap.delete(k),
    clear: () => storageMap.clear()
  };

  let madreChatCalls = [];
  const originalFetch = globalThis.fetch;
  globalThis.fetch = async (url, opts) => {
    if (url.includes('madre-chat')) {
      madreChatCalls.push(JSON.parse(opts.body));
      return {
        ok: true,
        json: async () => ({
          voiceSummary: 'Nueva cotización de PDA recibida para el puerto de Valencia.',
          respuesta: 'Se ha recibido una nueva cotización oficial de PDA.'
        })
      };
    }
    return { ok: true, arrayBuffer: async () => new ArrayBuffer(1) };
  };

  // Mock DOM con botón de MADRE y badge
  const createdElements = [];
  const oldDoc = globalThis.document;
  globalThis.document = {
    ...baseDocument,
    getElementById(id) {
      return createdElements.find(el => el.id === id) || null;
    },
    createElement(tag) {
      const el = {
        tagName: tag,
        id: '',
        style: {},
        classList: { add() {}, remove() {}, contains() { return false; } },
        setAttribute() {},
        appendChild(child) { createdElements.push(child); },
        remove() {}
      };
      createdElements.push(el);
      return el;
    },
    body: {
      ...baseDocument.body,
      appendChild(el) { createdElements.push(el); }
    }
  };

  try {
    const sessionTime = Date.now();
    resetSessionAndHydrationForTests(sessionTime);
    madreChatCalls = [];

    // Verificación de estado inicial antes del primer fetch
    const initialHydration = getInitialHydrationState();
    assert.equal(initialHydration.isInitialHydration, true, 'isInitialHydration debe ser true al arrancar sesión');
    assert.equal(initialHydration.hasCompletedInitialSync, false, 'hasCompletedInitialSync debe ser false antes de la primera sincronización');

    // Fixtures con 2 PDAs históricas ya existentes en BD (ej. Nashco en Sfax y Marmedsa en Tarragona)
    const fixtureNashcoSfax = {
      id: 'fix-sfax-001',
      reference: 'RDM/2026-SFAX',
      load_port: 'Sfax',
      discharge_port: 'Tarragona',
      timeline_events_json: [
        {
          type: 'PDA_QUOTE_SUBMITTED',
          id: 'pda-nashco-sfax-101',
          agency_name: 'Nashco Agency Sfax',
          port: 'Sfax',
          port_role: 'POL',
          total_pda_usd: 8500,
          submitted_at: '2026-12-28T10:00:00.000Z' // Histórica (3 días antes)
        }
      ]
    };

    const fixtureMarmedsaTarragona = {
      id: 'fix-tarragona-002',
      reference: 'RDM/2026-TGN',
      load_port: 'Sfax',
      discharge_port: 'Tarragona',
      timeline_events_json: [
        {
          type: 'PDA_QUOTE_SUBMITTED',
          id: 'pda-marmedsa-tgn-202',
          agency_name: 'Marmedsa Tarragona Team',
          port: 'Tarragona',
          port_role: 'POD',
          total_pda_usd: 12400,
          submitted_at: '2026-12-29T14:30:00.000Z' // Histórica (2 días antes)
        }
      ]
    };

    // 1. PRIMER SONDEO (BASELINE DE ARRANQUE):
    // Debe absorber todas las PDAs en silencio y emitir EXACTAMENTE 0 avisos a MADRE
    const resBaseline = evaluarYNotificarPdasBroker({
      fixtures: [fixtureNashcoSfax, fixtureMarmedsaTarragona],
      effectiveUserId: 'usr_broker_1',
      isBrokerDeskOpen: true
    });

    assert.equal(resBaseline.alertsEmitted, 0, 'El primer sondeo baseline debe emitir 0 avisos a MADRE');
    assert.equal(resBaseline.isInitialHydration, true, 'Debe marcarse como absorción de hidratación inicial');
    assert.equal(resBaseline.baselineAbsorbed, 2, 'Debe haber absorbido las 2 PDAs históricas');
    assert.equal(madreChatCalls.length, 0, 'No debe haber realizado llamadas a madre-chat en el baseline silencioso');

    // Verificar que los IDs quedaron registrados en announcedPdaIds y en localStorage
    assert.ok(announcedPdaIds.has('pda-nashco-sfax-101'), 'announcedPdaIds debe contener la PDA de Nashco');
    assert.ok(announcedPdaIds.has('pda-marmedsa-tgn-202'), 'announcedPdaIds debe contener la PDA de Marmedsa');

    const rawStored = storageMap.get(ANNOUNCED_PDA_IDS_STORAGE_KEY);
    assert.ok(rawStored, 'Debe haberse persistido el array en localStorage');
    const parsedStored = JSON.parse(rawStored);
    assert.ok(parsedStored.includes('pda-nashco-sfax-101'), 'localStorage debe contener el ID de Nashco');
    assert.ok(parsedStored.includes('pda-marmedsa-tgn-202'), 'localStorage debe contener el ID de Marmedsa');

    const statePostBaseline = getInitialHydrationState();
    assert.equal(statePostBaseline.hasCompletedInitialSync, true, 'hasCompletedInitialSync debe ser true tras el baseline');
    assert.equal(statePostBaseline.isInitialHydration, false, 'isInitialHydration debe ser false tras el baseline');

    // 2. SEGUNDO SONDEO CON LAS MISMAS PDAs HISTÓRICAS:
    // Debe dar 0 avisos y 0 llamadas a madre-chat
    const resSegundoPase = evaluarYNotificarPdasBroker({
      fixtures: [fixtureNashcoSfax, fixtureMarmedsaTarragona],
      effectiveUserId: 'usr_broker_1',
      isBrokerDeskOpen: true
    });
    assert.equal(resSegundoPase.alertsEmitted, 0, 'Un segundo pase con las mismas PDAs no debe emitir avisos');
    assert.equal(madreChatCalls.length, 0, 'madreChatCalls sigue en 0');

    // 3. TERCER SONDEO CON OTRA PDA HISTÓRICA ANTIGUA (HORAS ATRÁS < sessionStartedAt - 60s):
    // Debe descartarla y dar 0 avisos
    const fixtureHistoricaExtra = {
      id: 'fix-extra-003',
      reference: 'RDM/2026-EXTRA',
      load_port: 'Algeciras',
      discharge_port: 'Valencia',
      timeline_events_json: [
        {
          type: 'PDA_QUOTE_SUBMITTED',
          id: 'pda-old-extra-303',
          agency_name: 'Agencia Algeciras',
          port: 'Algeciras',
          port_role: 'POL',
          total_pda_usd: 9100,
          submitted_at: new Date(sessionTime - 3600000).toISOString() // Hace 1 hora
        }
      ]
    };
    const resHistoricaExtra = evaluarYNotificarPdasBroker({
      fixtures: [fixtureNashcoSfax, fixtureMarmedsaTarragona, fixtureHistoricaExtra],
      effectiveUserId: 'usr_broker_1',
      isBrokerDeskOpen: true
    });
    assert.equal(resHistoricaExtra.alertsEmitted, 0, 'PDA histórica de hace 1 hora no debe emitir aviso');
    assert.equal(madreChatCalls.length, 0);

    // 4. LLEGA UNA PDA REALMENTE NUEVA POST-LOGIN (> sessionStartedAt):
    // Simular que el tiempo avanza 15 segundos después de sessionStartedAt para salir de startup grace
    setSessionStartedAt(sessionTime - 15000);

    const fixtureNuevaValencia = {
      id: 'fix-valencia-004',
      reference: 'RDM/2026-VAL',
      load_port: 'Valencia',
      discharge_port: 'Antwerp',
      timeline_events_json: [
        {
          type: 'PDA_QUOTE_SUBMITTED',
          id: 'pda-valencia-fresh-404',
          agency_name: 'Bergé Valencia Agency',
          port: 'Valencia',
          port_role: 'POL',
          total_pda_usd: 11500,
          submitted_at: new Date(sessionTime).toISOString() // Nueva en esta sesión
        }
      ]
    };

    const resNuevaPda = evaluarYNotificarPdasBroker({
      fixtures: [fixtureNashcoSfax, fixtureMarmedsaTarragona, fixtureNuevaValencia],
      effectiveUserId: 'usr_broker_1',
      currentFixtureId: 'fix-valencia-004',
      isBrokerDeskOpen: true
    });

    assert.equal(resNuevaPda.alertsEmitted, 1, 'La PDA nueva post-login debe disparar exactamente 1 aviso');
    assert.equal(madreChatCalls.length, 1, 'Debe haber invocado madre-chat para la PDA nueva');
    assert.equal(madreChatCalls[0].evento_proactivo, 'pda_recibida');
    assert.equal(madreChatCalls[0].payload.fixtureId, 'fix-valencia-004');

    // Comprobar que el ID de la nueva PDA fue persistido inmediatamente en localStorage
    assert.ok(announcedPdaIds.has('pda-valencia-fresh-404'), 'La nueva PDA debe estar en announcedPdaIds');
    const storedPostNueva = JSON.parse(storageMap.get(ANNOUNCED_PDA_IDS_STORAGE_KEY));
    assert.ok(storedPostNueva.includes('pda-valencia-fresh-404'), 'localStorage debe contener la nueva PDA');

    // 5. SEGUNDA PASADA CON ESE MISMO ID DE LA PDA NUEVA:
    // Ya NO se debe repetir
    madreChatCalls = [];
    const resSegundaPasadaNueva = evaluarYNotificarPdasBroker({
      fixtures: [fixtureNashcoSfax, fixtureMarmedsaTarragona, fixtureNuevaValencia],
      effectiveUserId: 'usr_broker_1',
      currentFixtureId: 'fix-valencia-004',
      isBrokerDeskOpen: true
    });
    assert.equal(resSegundaPasadaNueva.alertsEmitted, 0, 'Una segunda pasada con el mismo ID ya no lo repite');
    assert.equal(madreChatCalls.length, 0, 'No debe invocar madre-chat en segunda pasada');

    // 6. BLOQUEO DE AUTO-APERTURA Y VOZ EN LOGIN / FUERA DE CONTEXTO:
    // Si el usuario no está viendo el expediente ni tiene Mesa Bróker abierta:
    const fixtureFueraDeContexto = {
      id: 'fix-oran-005',
      reference: 'RDM/2026-ORAN',
      load_port: 'Oran',
      discharge_port: 'Marseille',
      timeline_events_json: [
        {
          type: 'PDA_QUOTE_SUBMITTED',
          id: 'pda-oran-ctx-505',
          agency_name: 'Oran Port Agent',
          port: 'Oran',
          port_role: 'POL',
          total_pda_usd: 7800,
          submitted_at: new Date(Date.now()).toISOString()
        }
      ]
    };

    let voicePlayed = false;
    globalThis.window.playNeuralMotherVoice = async () => {
      voicePlayed = true;
    };

    madreChatCalls = [];
    evaluarYNotificarPdasBroker({
      fixtures: [fixtureFueraDeContexto],
      effectiveUserId: 'usr_broker_1',
      currentFixtureId: 'fix-otra-pantalla-999', // Viendo otro expediente
      isBrokerDeskOpen: false // Mesa Bróker cerrada / usuario en pantalla inicial vacía
    });

    assert.equal(voicePlayed, false, 'Fuera de contexto NO debe reproducir audio TTS');
  } finally {
    globalThis.fetch = originalFetch;
    globalThis.document = oldDoc;
    delete globalThis.window.playNeuralMotherVoice;
    resetSessionAndHydrationForTests();
  }
});
