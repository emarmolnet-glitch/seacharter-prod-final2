import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import path from 'node:path';
import esbuild from 'esbuild';

const ownerWorkspacePath = path.resolve('src/components/OwnerPortalWorkspace.jsx');
const ownerWorkspaceSource = readFileSync(ownerWorkspacePath, 'utf8');

// Compile OwnerPortalWorkspace to CommonJS for runtime testing
const compiledModule = esbuild.transformSync(ownerWorkspaceSource, {
  loader: 'jsx',
  format: 'cjs',
}).code;

const mod = { exports: {} };
const fn = new Function('module', 'exports', 'require', compiledModule);

const customRequire = (p) => {
  if (p === 'react') {
    return {
      default: {
        createElement: (type, props, ...children) => ({ type, props, children }),
        useState: (initial) => [typeof initial === 'function' ? initial() : initial, () => {}],
        useEffect: () => {},
        useLayoutEffect: () => {},
        useCallback: (f) => f,
        useMemo: (f) => f(),
        useRef: (initial) => ({ current: initial }),
      },
      createElement: (type, props, ...children) => ({ type, props, children }),
      useState: (initial) => [typeof initial === 'function' ? initial() : initial, () => {}],
      useEffect: () => {},
      useLayoutEffect: () => {},
      useCallback: (f) => f,
      useMemo: (f) => f(),
      useRef: (initial) => ({ current: initial }),
    };
  }
  if (p === 'react-dom') {
    return {
      createPortal: (children) => children,
    };
  }
  if (p.includes('commercialPortalI18n')) {
    return {
      useCommercialPortalLang: () => ({ lang: 'es' }),
      tPortal: (k) => k,
      getMaritimeApiHeaders: () => ({}),
    };
  }
  return {
    getStipulatedClauses: () => [],
    buildSanitizedMandateProof: () => ({ hasMandate: true, custodyHash: 'abc123sha256', verifiedScope: 'Castellón → Casablanca · 12,000 MT' }),
    isDefinitiveRecapFinalized: () => false,
    buildNegotiationChecklist: () => ({ currentStepNumber: 1, totalSteps: 6, currentStageLabel: 'Pendiente de cotizar' }),
    initOwnerSeenMapIfNeeded: () => ({}),
    getOwnerSeenMap: () => ({}),
    buildInquiryEventSignature: () => '',
    getOwnerInquiryAlerts: () => ({ alerts: [], unreadCount: 0, unreadIds: new Set(), filterUnreadCounts: {} }),
    markOwnerInquirySeen: () => ({}),
    markAllOwnerInquiriesSeen: () => ({}),
    formatRelativeTime: () => '',
    formatFleetOpenDate: () => '',
    getLocalBrokerRecaps: () => [],
    filterRecapForRole: (r) => r,
    updateBrokerFixture: async () => ({}),
    fetchRecapWorkflows: async () => ({ workflows: [] }),
    ownerSubmitFinalRecap: async () => ({}),
    partyVerifyCp: async () => ({}),
    dispatchWorkflowEmail: async () => ({}),
    printCleanGenconDocument: () => {},
    downloadCpDraftEmlOrPdf: () => {},
    stabilizeGenconHtml: (html) => html,
    ensureGlobalFleetGlobeLoaded: () => {},
    destroyGlobalFleetGlobe: () => {},
    notifyError: () => {},
    notifySuccess: () => {},
    notifyWarning: () => {},
    notifyInfo: () => {},
    maritimeAlert: () => {},
    maritimeConfirm: async () => true,
    applyStaticEnglishToDom: () => {},
  };
};

fn(mod, mod.exports, customRequire);
const { computeInitialOwnerInquiryTab, resolveFixedVoyageEntry, OwnerPortalWorkspace } = mod.exports;

test('1. computeInitialOwnerInquiryTab auto-selección inteligente de pestañas', () => {
  assert.equal(typeof computeInitialOwnerInquiryTab, 'function', 'computeInitialOwnerInquiryTab debe estar exportada');

  // A. Estado FIXED / ON_SUBS / CP_FINAL_ISSUED / RECAP_SENT_TO_OWNER / Aceptado -> 'recap_cp'
  assert.equal(computeInitialOwnerInquiryTab({ status: 'FIXED' }, null), 'recap_cp');
  assert.equal(computeInitialOwnerInquiryTab({ status: 'ON_SUBS' }, null), 'recap_cp');
  assert.equal(computeInitialOwnerInquiryTab({ status: 'CP_FINAL_ISSUED' }, null), 'recap_cp');
  assert.equal(computeInitialOwnerInquiryTab({ status: 'ACCEPTED_PENDING_OWNER' }, null), 'recap_cp');
  assert.equal(computeInitialOwnerInquiryTab({ status: 'ACCEPTED' }, null), 'recap_cp');
  assert.equal(computeInitialOwnerInquiryTab({ status: 'PENDING' }, { workflow_stage: 'FIXED' }), 'recap_cp');
  assert.equal(computeInitialOwnerInquiryTab({ status: 'PENDING' }, { workflow_stage: 'CP_FINAL_ISSUED' }), 'recap_cp');
  assert.equal(computeInitialOwnerInquiryTab({ status: 'PENDING' }, { workflow_stage: 'CP_SENT_FOR_VERIFICATION' }), 'recap_cp');
  assert.equal(computeInitialOwnerInquiryTab({ status: 'PENDING' }, { workflow_stage: 'RECAP_SENT_TO_OWNER' }), 'recap_cp');
  assert.equal(computeInitialOwnerInquiryTab({ status: 'PENDING' }, { workflow_stage: 'ON_SUBS' }), 'recap_cp');

  // B. Estado con PDAs compartidas pendientes sin estar en recap -> 'pdas_vetting'
  assert.equal(computeInitialOwnerInquiryTab({ status: 'PENDING', hasSharedPdas: true }, null), 'pdas_vetting');
  assert.equal(computeInitialOwnerInquiryTab({ status: 'PENDING', sharedPdas: [{ id: 'pda-1' }] }, null), 'pdas_vetting');
  assert.equal(computeInitialOwnerInquiryTab({ status: 'PENDING' }, { has_pdas: true }), 'pdas_vetting');

  // C. Estado inicial por defecto (nueva consulta / pendiente de cotizar) -> 'quote'
  assert.equal(computeInitialOwnerInquiryTab({ status: 'PENDING' }, null), 'quote');
  assert.equal(computeInitialOwnerInquiryTab(null, null), 'quote');
});

test('2. Acordeón isOwnerChecklistExpanded, 3 pestañas clicables con alto contraste y botón marcar todo como leído', () => {
  // A. Estado inicial isOwnerChecklistExpanded inicia en false
  assert.match(
    ownerWorkspaceSource,
    /const\s*\[\s*isOwnerChecklistExpanded\s*,\s*setIsOwnerChecklistExpanded\s*\]\s*=\s*useState\s*\(\s*false\s*\)/,
    'isOwnerChecklistExpanded debe iniciar en false'
  );

  // B. Acordeón cerrado muestra franja compacta de 1 línea con paso, estado y botón "Ver progreso completo ▼"
  assert.match(
    ownerWorkspaceSource,
    /Ver progreso completo ▼/,
    'Debe existir el botón Ver progreso completo ▼ para desplegar el checklist'
  );

  // C. 3 pestañas clicables unificadas con alto contraste
  assert.match(
    ownerWorkspaceSource,
    /1\.\s*Operativa\s*&\s*Cotización/,
    'Debe existir la pestaña 1. Operativa & Cotización'
  );
  assert.match(
    ownerWorkspaceSource,
    /2\.\s*PDAs\s*&\s*Vetting/,
    'Debe existir la pestaña 2. PDAs & Vetting'
  );
  assert.match(
    ownerWorkspaceSource,
    /3\.\s*Recap\s*&\s*Charter Party/,
    'Debe existir la pestaña 3. Recap & Charter Party'
  );

  // data-solid-action en pestaña activa
  assert.match(
    ownerWorkspaceSource,
    /data-solid-action=\{\s*active\s*\?\s*["']true["']\s*:\s*undefined\s*\}/,
    'Las pestañas deben incluir data-solid-action={active ? "true" : undefined}'
  );

  // Alto contraste garantizado con style backgroundColor #4338ca, color #ffffff y borderColor #3730a3
  assert.match(
    ownerWorkspaceSource,
    /style=\{\s*active\s*\?\s*\{\s*backgroundColor:\s*['"]#4338ca['"]\s*,\s*color:\s*['"]#ffffff['"](?:,\s*borderColor:\s*['"]#3730a3['"])?\s*\}\s*:\s*undefined\s*\}/,
    'Las pestañas deben aplicar style={active ? { backgroundColor: "#4338ca", color: "#ffffff", borderColor: "#3730a3" } : undefined}'
  );

  // D. Botón discreto data-action="owner-mark-all-read" visible con consultas sin leer
  assert.match(
    ownerWorkspaceSource,
    /data-action=["']owner-mark-all-read["']/,
    'Debe existir el botón con data-action="owner-mark-all-read"'
  );
  assert.match(
    ownerWorkspaceSource,
    /Marcar todo como leído/,
    'El botón debe tener el texto Marcar todo como leído'
  );

  // E. Botón destacado "Ver Resultado y Ofertar" con data-solid-action="true" y estilo esmeralda
  assert.match(
    ownerWorkspaceSource,
    /Ver Resultado y Ofertar/,
    'Debe existir el botón Ver Resultado y Ofertar'
  );
  assert.match(
    ownerWorkspaceSource,
    /data-solid-action="true"[\s\S]*?Ver Resultado y Ofertar/,
    'El botón Ver Resultado y Ofertar debe tener data-solid-action="true"'
  );
  assert.match(
    ownerWorkspaceSource,
    /backgroundColor:\s*['"]#059669['"]/,
    'El botón Ver Resultado y Ofertar debe tener fondo esmeralda sólido #059669'
  );
  assert.match(
    ownerWorkspaceSource,
    /borderColor:\s*['"]#047857['"]/,
    'El botón Ver Resultado y Ofertar debe tener borde #047857'
  );
});

test('3. Expedientes FIXED: Contacto desbloqueado sin textos contradictorios, badge cabecera, mandato único y reflejo en Estimador & Viajes', () => {
  // A. Contacto Desbloqueado (NDA) presente
  assert.match(
    ownerWorkspaceSource,
    /Contacto Desbloqueado \(NDA\)/,
    'El contacto de un viaje desbloqueado/FIXED debe incluir el badge Contacto Desbloqueado (NDA)'
  );

  // B. No muestra el aviso de bloqueo cuando isContactUnlocked || isFixed || isOnSubs || isCpFinalIssued
  assert.match(
    ownerWorkspaceSource,
    /const\s+isContactUnlocked\s*=\s*[\s\S]*?isFixed/,
    'isContactUnlocked debe ser verdadero cuando la operación está FIXED, ON_SUBS o CP_FINAL_ISSUED'
  );

  // C. Badge en cabecera para FIXED
  assert.match(
    ownerWorkspaceSource,
    /FIXED\s*·\s*C\/P\s*EMITIDA/,
    'La cabecera debe mostrar FIXED · C/P EMITIDA cuando el viaje esté FIXED o con C/P emitida'
  );

  // D. Oculta el banner de autorizar contacto si isFixed o isContactUnlocked
  assert.match(
    ownerWorkspaceSource,
    /isAcceptedPendingOwner\s*&&\s*!isFixed\s*&&\s*!isCpFinalIssued\s*&&\s*!isContactUnlocked/,
    'El banner de autorizar contacto directo debe ocultarse si el viaje está FIXED o ya desbloqueado'
  );

  // E. Un único bloque limpio para Ver / Descargar Mandato en pestaña 2 (PDAs & Vetting)
  assert.equal(
    ownerWorkspaceSource.includes('Prueba Documental / Mandato de Carga Original (Desbloqueado tras Recap)'),
    false,
    'No debe existir la copia redundante del mandato dentro de CP_FINAL_ISSUED'
  );

  // F. Fusión automática en Estimador & Viajes (mergedVoyages)
  assert.match(
    ownerWorkspaceSource,
    /mergedVoyages\.length === 0/,
    'Estimador & Viajes debe evaluar mergedVoyages para reflejar contratos FIXED'
  );
  assert.match(
    ownerWorkspaceSource,
    /mergedVoyages\.map/,
    'Estimador & Viajes debe renderizar mergedVoyages'
  );
  assert.match(
    ownerWorkspaceSource,
    /Ver C\/P PDF/,
    'Estimador & Viajes debe ofrecer acceso directo Ver C/P PDF'
  );
  assert.match(
    ownerWorkspaceSource,
    /Abrir Expediente/,
    'Estimador & Viajes debe ofrecer acceso directo Abrir Expediente'
  );

  // G. Hidratación de TrackingStore al pulsar Dashboard & Plancha
  assert.match(
    ownerWorkspaceSource,
    /seacharter:load-tracking-contract/,
    'Debe emitir el evento seacharter:load-tracking-contract al pulsar Dashboard & Plancha'
  );
  assert.match(
    ownerWorkspaceSource,
    /window\.TrackingStore\.getState/,
    'handleOpenTrackingForVoyage debe consultar y sincronizar TrackingStore'
  );
  assert.match(
    ownerWorkspaceSource,
    /store\.setVessel\(vesselIdentity\)/,
    'handleOpenTrackingForVoyage debe invocar store.setVessel con vesselIdentity'
  );
  assert.match(
    ownerWorkspaceSource,
    /store\.hydrateContract\(contractPayload\)/,
    'handleOpenTrackingForVoyage debe invocar store.hydrateContract con contractPayload'
  );
  assert.match(
    ownerWorkspaceSource,
    /openTrackingVesselOperativa/,
    'handleOpenTrackingForVoyage debe integrar openTrackingVesselOperativa'
  );

  // H. Historial de Recaps sincronizado con mergedOwnerRecaps y Flete protegido
  assert.match(
    ownerWorkspaceSource,
    /mergedOwnerRecaps\.length === 0/,
    'Historial de Recaps debe evaluar mergedOwnerRecaps'
  );
  assert.match(
    ownerWorkspaceSource,
    /mergedOwnerRecaps\.map/,
    'Historial de Recaps debe renderizar mergedOwnerRecaps'
  );
  assert.match(
    ownerWorkspaceSource,
    /recapsCount:\s*mergedOwnerRecaps\.length/,
    'El bridge debe sincronizar recapsCount con mergedOwnerRecaps.length'
  );
  assert.match(
    ownerWorkspaceSource,
    /Según C\/P/,
    'Historial de Recaps debe mostrar "Según C/P" cuando no haya flete numérico'
  );
  assert.doesNotMatch(
    ownerWorkspaceSource,
    /\$\{recap\.freight_rate_usd\s*!=\s*null\s*\?\s*recap\.freight_rate_usd\s*:\s*'-'\}\s*\{recap\.rate_basis/,
    'Historial de Recaps no debe renderizar literal "$- USD/MT"'
  );

  // I. Pre-carga de POL, POD y Carga (MT) hacia Tracking
  assert.match(
    ownerWorkspaceSource,
    /loadPort:\s*voy\.pol_name/,
    'handleOpenTrackingForVoyage debe mapear loadPort desde voy.pol_name'
  );
  assert.match(
    ownerWorkspaceSource,
    /dischargePort:\s*voy\.pod_name/,
    'handleOpenTrackingForVoyage debe mapear dischargePort desde voy.pod_name'
  );
  assert.match(
    ownerWorkspaceSource,
    /cargoQty:\s*voy\.cargo_quantity_mt/,
    'handleOpenTrackingForVoyage debe mapear cargoQty desde voy.cargo_quantity_mt'
  );
});

test('4. Barra limpia de Mi Flota consolidada en dos filas compactas y balanceadas', () => {
  assert.match(
    ownerWorkspaceSource,
    /Fleet Toolbar - Consolidada en una sola fila/,
    'Debe existir el comentario de consolidación de toolbar'
  );
  assert.match(
    ownerWorkspaceSource,
    /relative flex-1 min-w-0/,
    'El buscador debe ocupar todo el ancho disponible con flex-1 min-w-0 en Fila 1'
  );
  assert.match(
    ownerWorkspaceSource,
    /<select[\s\S]*?value=\{fleetAisFilter\}[\s\S]*?Navegando[\s\S]*?En Puerto[\s\S]*?Fondeado[\s\S]*?Sin Señal/,
    'El selector compacto de AIS debe contener Navegando, En Puerto, Fondeado y Sin Señal'
  );
  assert.match(
    ownerWorkspaceSource,
    /En Lastre/,
    'Debe existir la píldora rápida En Lastre'
  );
});

test('5. Montaje limpio de OwnerPortalWorkspace sin ReferenceError (Prevención TDZ)', async () => {
  const React = (await import('react')).default;

  const mockDispatcher = {
    useState: (initial) => [typeof initial === 'function' ? initial() : initial, () => {}],
    useEffect: () => {},
    useLayoutEffect: () => {},
    useCallback: (f) => f,
    useMemo: (f) => f(),
    useRef: (initial) => ({ current: initial }),
    useContext: () => ({ lang: 'es' }),
  };

  if (React.__CLIENT_INTERNALS_DO_NOT_USE_OR_WARN_USERS_THEY_CANNOT_UPGRADE) {
    React.__CLIENT_INTERNALS_DO_NOT_USE_OR_WARN_USERS_THEY_CANNOT_UPGRADE.H = mockDispatcher;
  }
  if (React.__SECRET_INTERNALS_DO_NOT_USE_OR_YOU_WILL_BE_FIRED) {
    React.__SECRET_INTERNALS_DO_NOT_USE_OR_YOU_WILL_BE_FIRED.ReactCurrentDispatcher = { current: mockDispatcher };
  }

  const prevWindow = globalThis.window;
  const prevDoc = globalThis.document;

  try {
    globalThis.window = {
      addEventListener: () => {},
      removeEventListener: () => {},
      dispatchEvent: () => {},
      requestAnimationFrame: (cb) => setTimeout(cb, 0),
      cancelAnimationFrame: () => {},
      sessionStorage: { getItem: () => null, setItem: () => {} },
      localStorage: { getItem: () => null, setItem: () => {} },
      GlobalFleetGlobe: null,
      switchTab: () => {},
    };
    globalThis.document = {
      getElementById: () => null,
      querySelector: () => null,
      querySelectorAll: () => [],
      createElement: () => ({ setAttribute: () => {}, style: {}, appendChild: () => {} }),
      body: { appendChild: () => {}, classList: { contains: () => false } },
      visibilityState: 'visible',
    };

    assert.doesNotThrow(() => {
      OwnerPortalWorkspace();
    }, 'OwnerPortalWorkspace debe ejecutarse y montar limpiamente sin ReferenceError de TDZ');
  } finally {
    globalThis.window = prevWindow;
    globalThis.document = prevDoc;
  }
});

test('6. resolveFixedVoyageEntry cruza y normaliza datos reales sin caer en M/V TBN / POL -> POD / 0 MT', () => {
  assert.equal(typeof resolveFixedVoyageEntry, 'function', 'resolveFixedVoyageEntry debe estar exportada');

  // Caso 6.1: Workflow completo con datos directos
  const wf = {
    id: 'wf-2026-253',
    charter_party_number: 'CP-2026-253',
    workflow_stage: 'CP_FINAL_ISSUED',
    inquiry_id: 'inq-real-1',
    vessel_name: 'M/V CELTIC CARRIER',
    vessel_imo: '9123456',
    load_port: 'Castellón',
    discharge_port: 'Casablanca',
    cargo_type: 'Clinker',
    quantity_mt: 12000,
    demurrage_usd: 4500,
  };

  const voy = resolveFixedVoyageEntry(wf, []);
  assert.equal(voy.contract_ref, 'CP-2026-253');
  assert.equal(voy.vessel_name, 'M/V CELTIC CARRIER', 'Buque no debe ser M/V TBN');
  assert.equal(voy.imo_number, '9123456');
  assert.equal(voy.pol_name, 'Castellón', 'POL no debe ser genérico');
  assert.equal(voy.pod_name, 'Casablanca', 'POD no debe ser genérico');
  assert.equal(voy.cargo_name, 'Clinker', 'Mercancía no debe ser genérica');
  assert.equal(voy.cargo_quantity_mt, 12000, 'Tonelaje debe ser 12000 MT, no 0');

  // Caso 6.2: Workflow que cruza datos desde la consulta vinculada (linkedInq)
  const wfSparse = {
    id: 'wf-sparse-1',
    charter_party_number: 'CP-2026-999',
    workflow_stage: 'CP_FINAL_ISSUED',
    inquiry_id: 'inq-linked-99',
  };

  const inquiriesMock = [
    {
      id: 'inq-linked-99',
      vesselName: 'M/V BALTIC TRADER',
      imoNumber: '9876543',
      polName: 'Bilbao',
      podName: 'Antwerp',
      cargoProduct: 'Steel Coils',
      cargoQtyMt: 8500,
    },
  ];

  const voyLinked = resolveFixedVoyageEntry(wfSparse, inquiriesMock);
  assert.equal(voyLinked.contract_ref, 'CP-2026-999');
  assert.equal(voyLinked.vessel_name, 'M/V BALTIC TRADER', 'Debe resolver el buque desde la consulta vinculada');
  assert.equal(voyLinked.imo_number, '9876543');
  assert.equal(voyLinked.pol_name, 'Bilbao');
  assert.equal(voyLinked.pod_name, 'Antwerp');
  assert.equal(voyLinked.cargo_name, 'Steel Coils');
  assert.equal(voyLinked.cargo_quantity_mt, 8500);

  // Caso 6.3: Extracción desde GENCON Box 5 multilínea
  const wfBox5 = {
    id: 'wf-box5-1',
    charter_party_number: 'CP-2026-254',
    workflow_stage: 'CP_FINAL_ISSUED',
    charter_party_json: {
      editorState: {
        boxes: {
          box5: 'M/V ARKLOW WIND\nIMO: 9812345\nFLAG: IRELAND\nDWT: 16500 MT',
        },
      },
    },
  };
  const voyBox5 = resolveFixedVoyageEntry(wfBox5, []);
  assert.equal(voyBox5.vessel_name, 'M/V ARKLOW WIND', 'Debe extraer la primera línea limpia de Box 5');
  assert.equal(voyBox5.imo_number, '9812345', 'Debe extraer el IMO desde Box 5');

  // Caso 6.4: Extracción desde owner_nomination_json.vessel_name
  const wfNom = {
    id: 'wf-nom-1',
    charter_party_number: 'CP-2026-255',
    workflow_stage: 'CP_FINAL_ISSUED',
    owner_nomination_json: {
      vessel_name: 'M/V ARKLOW WIND',
      vessel_imo: '9812345',
    },
  };
  const voyNom = resolveFixedVoyageEntry(wfNom, []);
  assert.equal(voyNom.vessel_name, 'M/V ARKLOW WIND', 'Debe extraer el buque desde owner_nomination_json');
  assert.equal(voyNom.imo_number, '9812345');

  // Caso 6.5: Prioridad de C/P Box 5 (ARKLOW WIND) sobre linkedInq.vesselName (ARKLOW MARSH) y resolución de IMO desde fleet
  const wfPriority = {
    id: 'wf-priority-1',
    charter_party_number: 'CP-2026-253',
    workflow_stage: 'CP_FINAL_ISSUED',
    inquiry_id: 'inq-initial-marsh',
    charter_party_json: {
      editorState: {
        boxes: {
          box5: 'ARKLOW WIND\nFLAG: IRELAND',
        },
      },
    },
  };

  const inquiriesWithMarsh = [
    {
      id: 'inq-initial-marsh',
      vesselName: 'ARKLOW MARSH',
      imoNumber: '9361732',
    },
  ];

  const fleetMock = [
    {
      vesselName: 'ARKLOW WIND',
      imoNumber: '9812345',
    },
    {
      vesselName: 'ARKLOW MARSH',
      imoNumber: '9361732',
    },
  ];

  const voyPriority = resolveFixedVoyageEntry(wfPriority, inquiriesWithMarsh, fleetMock);
  assert.equal(voyPriority.vessel_name, 'ARKLOW WIND', 'Debe priorizar ARKLOW WIND del Box 5 de la C/P sobre ARKLOW MARSH');
  assert.equal(voyPriority.imo_number, '9812345', 'Debe resolver el IMO de ARKLOW WIND desde fleet');

  // Caso 6.6: Filtrado de literal 'TBN' en entry.vessel_name para permitir resolución real posterior
  const wfTbn = {
    id: 'wf-tbn-1',
    charter_party_number: 'CP-2026-256',
    workflow_stage: 'CP_FINAL_ISSUED',
    vessel_name: 'TBN',
    inquiry_id: 'inq-tbn-override',
  };

  const inquiriesWithRealVessel = [
    {
      id: 'inq-tbn-override',
      vesselName: 'M/V CELTIC CARRIER',
      imoNumber: '9123456',
    },
  ];

  const voyTbnFiltered = resolveFixedVoyageEntry(wfTbn, inquiriesWithRealVessel, []);
  assert.equal(voyTbnFiltered.vessel_name, 'M/V CELTIC CARRIER', 'Debe filtrar el literal TBN y resolver el buque real de linkedInq');
  assert.equal(voyTbnFiltered.imo_number, '9123456');
});

test('7. Renderizado real de selectedInquiry en las 3 pestañas (quote, pdas_vetting, recap_cp) sin crash en blanco', async () => {
  const React = (await import('react')).default;

  const mockInquiryPending = {
    id: 'inq-pen-1',
    status: 'PENDING',
    cargoProduct: 'Cement Clinker',
    cargoQtyMt: 15000,
    polName: 'Valencia',
    podName: 'Alexandria',
    chartererName: 'Mediterranean Trading Corp',
    chartererEmail: 'chartering@medtrading.com',
    chartererPhone: '+34 600 000 000',
    freightTerms: 'FIOST',
    loadRateMtDay: 2000,
    dischargeRateMtDay: 2500,
    hasMandateProof: true,
  };

  const mockInquiryFixed = {
    id: 'inq-fix-1',
    status: 'FIXED',
    cargoProduct: 'Wheat in Bulk',
    cargoQtyMt: 25000,
    polName: 'Rouen',
    podName: 'Algiers',
    chartererName: 'Grain Exports SA',
    charterer_company_name: 'Grain Exports SA',
    chartererEmail: 'operations@grainexports.com',
    chartererPhone: '+33 1 23 45 67 89',
    reference: 'CP-2026-253',
    hasMandateProof: true,
  };

  const mockWorkflow = {
    id: 'wf-fix-1',
    inquiry_id: 'inq-fix-1',
    workflow_stage: 'CP_FINAL_ISSUED',
    charter_party_number: 'CP-2026-253',
    vessel_name: 'M/V NORDIC STAR',
    vessel_imo: '9456123',
    charter_party_json: {
      editorState: {
        renderedHtml: '<p>Charter Party Definitiva CP-2026-253</p>',
      },
    },
  };

  const testCases = [
    { inq: mockInquiryPending, tab: 'quote', label: 'PENDING -> quote' },
    { inq: mockInquiryPending, tab: 'pdas_vetting', label: 'PENDING -> pdas_vetting' },
    { inq: mockInquiryPending, tab: 'recap_cp', label: 'PENDING -> recap_cp' },
    { inq: mockInquiryFixed, tab: 'quote', label: 'FIXED -> quote' },
    { inq: mockInquiryFixed, tab: 'pdas_vetting', label: 'FIXED -> pdas_vetting' },
    { inq: mockInquiryFixed, tab: 'recap_cp', label: 'FIXED -> recap_cp' },
  ];

  for (const tc of testCases) {
    let stateCallIndex = 0;
    const mockDispatcher = {
      useState: (initial) => {
        const idx = stateCallIndex++;
        // Map specific state variables based on sequential index:
        // idx 0: activeTab -> 'vetting'
        if (idx === 0) return ['vetting', () => {}];
        // idx 5: inquiries -> [tc.inq]
        if (idx === 5) return [[tc.inq], () => {}];
        // idx 12: selectedInquiryId -> tc.inq.id
        if (idx === 12) return [tc.inq.id, () => {}];
        // idx 18: ownerInquiryActiveTab -> tc.tab
        if (idx === 18) return [tc.tab, () => {}];
        // idx 20: ownerWorkflowsMap -> { [tc.inq.id]: mockWorkflow }
        if (idx === 20) return [{ [tc.inq.id]: mockWorkflow }, () => {}];
        // idx 26: sharedPdas -> []
        if (idx === 26) return [[], () => {}];

        return [typeof initial === 'function' ? initial() : initial, () => {}];
      },
      useEffect: () => {},
      useLayoutEffect: () => {},
      useCallback: (f) => f,
      useMemo: (f) => f(),
      useRef: (initial) => ({ current: initial }),
      useContext: () => ({ lang: 'es' }),
    };

    if (React.__CLIENT_INTERNALS_DO_NOT_USE_OR_WARN_USERS_THEY_CANNOT_UPGRADE) {
      React.__CLIENT_INTERNALS_DO_NOT_USE_OR_WARN_USERS_THEY_CANNOT_UPGRADE.H = mockDispatcher;
    }
    if (React.__SECRET_INTERNALS_DO_NOT_USE_OR_YOU_WILL_BE_FIRED) {
      React.__SECRET_INTERNALS_DO_NOT_USE_OR_YOU_WILL_BE_FIRED.ReactCurrentDispatcher = { current: mockDispatcher };
    }

    const prevWindow = globalThis.window;
    const prevDoc = globalThis.document;

    try {
      globalThis.window = {
        addEventListener: () => {},
        removeEventListener: () => {},
        dispatchEvent: () => {},
        requestAnimationFrame: (cb) => setTimeout(cb, 0),
        cancelAnimationFrame: () => {},
        sessionStorage: { getItem: () => null, setItem: () => {} },
        localStorage: { getItem: () => null, setItem: () => {} },
        GlobalFleetGlobe: null,
        switchTab: () => {},
      };
      globalThis.document = {
        getElementById: () => null,
        querySelector: () => null,
        querySelectorAll: () => [],
        createElement: () => ({ setAttribute: () => {}, style: {}, appendChild: () => {} }),
        body: { appendChild: () => {}, classList: { contains: () => false } },
        visibilityState: 'visible',
      };

      assert.doesNotThrow(() => {
        const tree = OwnerPortalWorkspace();
        assert.ok(tree, `El render de ${tc.label} debe devolver un árbol JSX no nulo`);
      }, `Error de renderizado en ${tc.label}`);
    } finally {
      globalThis.window = prevWindow;
      globalThis.document = prevDoc;
    }
  }
});

test('11. Pre-carga de POL, POD y Carga (MT) en DashboardExecutive y tracking-live', () => {
  const dashExecSource = readFileSync(path.resolve('src/components/DashboardExecutive.jsx'), 'utf8');
  const trackingLiveSource = readFileSync(path.resolve('tracking-live.js'), 'utf8');

  // DashboardExecutive inicializa con fallback a contrato y selectedVessel
  assert.match(
    dashExecSource,
    /contractData\?\.contract\?\.polName/,
    'DashboardExecutive debe chequear contractData.contract.polName para POL'
  );
  assert.match(
    dashExecSource,
    /contractData\?\.contract\?\.podName/,
    'DashboardExecutive debe chequear contractData.contract.podName para POD'
  );
  assert.match(
    dashExecSource,
    /contractData\?\.contract\?\.cargoQuantityMt/,
    'DashboardExecutive debe chequear cargoQuantityMt para Carga (MT)'
  );
  assert.match(
    dashExecSource,
    /seacharter:load-tracking-contract/,
    'DashboardExecutive debe escuchar el evento seacharter:load-tracking-contract'
  );

  // tracking-live registra los puertos y carga en selectedVessel y contractData
  assert.match(
    trackingLiveSource,
    /loadPort:\s*vesselIdentity\.loadPort/,
    'tracking-live debe propagar loadPort desde vesselIdentity'
  );
  assert.match(
    trackingLiveSource,
    /dischargePort:\s*vesselIdentity\.dischargePort/,
    'tracking-live debe propagar dischargePort desde vesselIdentity'
  );
});

test('12. Ajuste de flujo UX en Contacto Abierto: Armador tiene CTA principal "Emitir y Enviar Fixture Recap →" y botones secundarios neutros', () => {
  const src = readFileSync(path.resolve('src/components/OwnerPortalWorkspace.jsx'), 'utf8');

  // No debe existir botón externo "Enviar Fixture Recap por Email" o "Preparar Email"
  assert.ok(
    !src.includes('Enviar Fixture Recap por Email'),
    'OwnerPortalWorkspace NO debe contener botón externo "Enviar Fixture Recap por Email"'
  );
  assert.ok(
    !src.includes('Preparar Email / Fixture Recap'),
    'OwnerPortalWorkspace NO debe contener "Preparar Email / Fixture Recap"'
  );

  // Debe tener la acción principal sólida esmeralda para emitir o ver el Fixture Recap
  assert.ok(
    src.includes('Emitir y Enviar Fixture Recap →'),
    'Debe contener la acción principal "Emitir y Enviar Fixture Recap →"'
  );
  assert.ok(
    src.includes('Ver Fixture Recap Emitido →'),
    'Debe contener la acción "Ver Fixture Recap Emitido →"'
  );

  // Debe abrir el flujo o pestaña de emisión interna (recap_cp)
  assert.ok(
    src.includes("setOwnerInquiryActiveTab('recap_cp')"),
    'Debe navegar a la pestaña recap_cp al activar el flujo interno'
  );

  // Debe tener los botones secundarios neutros
  assert.ok(
    src.includes('Escribir email'),
    'Debe contener el botón secundario neutro "Escribir email"'
  );
  assert.ok(
    src.includes('Copiar resumen'),
    'Debe contener el botón secundario neutro "Copiar resumen"'
  );
});

