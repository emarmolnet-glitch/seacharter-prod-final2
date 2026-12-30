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
