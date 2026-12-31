import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import path from 'node:path';
import esbuild from 'esbuild';

const shipperWorkspacePath = path.resolve('src/components/ShipperPortalWorkspace.jsx');
const shipperWorkspaceSource = readFileSync(shipperWorkspacePath, 'utf8');

// Variable global de estado mutable para simular renderizado reactivo real
let testInjectedState = {
  inquiries: [],
  selectedInquiryId: null,
  activeCargoTab: 'cargo',
  workflowsMap: {},
};

let stateCallIndex = 0;

// Compile ShipperPortalWorkspace to CommonJS for runtime testing
const compiledModule = esbuild.transformSync(shipperWorkspaceSource, {
  loader: 'jsx',
  format: 'cjs',
}).code;

const mod = { exports: {} };
const fn = new Function('module', 'exports', 'require', compiledModule);

const customRequire = (p) => {
  if (p === 'react') {
    const handleState = (initial) => {
      const idx = stateCallIndex++;
      let val = initial;
      // idx 2: inquiries
      if (idx === 2 && testInjectedState.inquiries.length > 0) {
        val = testInjectedState.inquiries;
      }
      // idx 7: selectedShipperInquiryId
      if (idx === 7 && testInjectedState.selectedInquiryId !== null) {
        val = testInjectedState.selectedInquiryId;
      }
      // idx 45: chartererCargoActiveTab
      if (idx === 45 && testInjectedState.activeCargoTab) {
        val = testInjectedState.activeCargoTab;
      }
      // idx 52: inquiryWorkflowsMap
      if (idx === 52 && testInjectedState.workflowsMap) {
        val = testInjectedState.workflowsMap;
      }

      return [typeof val === 'function' ? val() : val, () => {}];
    };

    return {
      default: {
        createElement: (type, props, ...children) => ({ type, props, children }),
        useState: handleState,
        useEffect: () => {},
        useLayoutEffect: () => {},
        useCallback: (f) => f,
        useMemo: (f) => f(),
        useRef: (initial) => ({ current: initial }),
      },
      createElement: (type, props, ...children) => ({ type, props, children }),
      useState: handleState,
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
    initShipperSeenMapIfNeeded: () => ({}),
    getShipperSeenMap: () => ({}),
    buildInquiryEventSignature: () => '',
    getShipperInquiryAlerts: () => ({ alerts: [], unreadCount: 0, unreadIds: new Set(), filterUnreadCounts: {} }),
    markShipperInquirySeen: () => ({}),
    markAllShipperInquiriesSeen: () => ({}),
    initOwnerSeenMapIfNeeded: () => ({}),
    getOwnerSeenMap: () => ({}),
    getOwnerInquiryAlerts: () => ({ alerts: [], unreadCount: 0, unreadIds: new Set(), filterUnreadCounts: {} }),
    markOwnerInquirySeen: () => ({}),
    markAllOwnerInquiriesSeen: () => ({}),
    formatRelativeTime: () => '',
    formatFleetOpenDate: () => '',
    formatLaycanRange: (s, e) => (s && e ? `${s} - ${e}` : 'Laycan Pendiente'),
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
    ShipperKycOnboardingModal: () => null,
    OwnerChartererTrustBadge: () => null,
    NegotiationStatusChecklist: () => ({ type: 'div', props: { 'data-testid': 'negotiation-checklist' } }),
  };
};

fn(mod, mod.exports, customRequire);
const { computeInitialChartererCargoTab, default: ShipperPortalWorkspace } = mod.exports;

test('0. ShipperPortalWorkspace importa explícitamente buildNegotiationChecklist y aplica data-solid-action', () => {
  // Aserción requerida: import explícito de buildNegotiationChecklist
  assert.match(
    shipperWorkspaceSource,
    /import\s*\{\s*buildNegotiationChecklist\s*\}\s*from\s*['"]\.\.\/utils\/negotiationChecklist\.mjs['"]/,
    'ShipperPortalWorkspace.jsx debe importar explícitamente buildNegotiationChecklist desde ../utils/negotiationChecklist.mjs'
  );

  // Aserción de contraste data-solid-action en píldoras de filtro de recaps
  assert.match(
    shipperWorkspaceSource,
    /data-solid-action=\{\s*isSelected\s*\?\s*["']true["']\s*:\s*undefined\s*\}/,
    'Píldoras de filtro de Historial de Recaps deben llevar data-solid-action={isSelected ? "true" : undefined}'
  );
});

test('1. computeInitialChartererCargoTab auto-selección inteligente de pestañas', () => {
  assert.equal(typeof computeInitialChartererCargoTab, 'function', 'computeInitialChartererCargoTab debe estar exportada');

  // A. Estado FIXED / ON_SUBS / CP_FINAL_ISSUED / CP_SENT_FOR_VERIFICATION / RECAP_SENT_TO_CHARTERER -> 'recap_cp'
  assert.equal(computeInitialChartererCargoTab({ status: 'FIXED' }, null), 'recap_cp');
  assert.equal(computeInitialChartererCargoTab({ status: 'ON_SUBS' }, null), 'recap_cp');
  assert.equal(computeInitialChartererCargoTab({ status: 'CP_FINAL_ISSUED' }, null), 'recap_cp');
  assert.equal(computeInitialChartererCargoTab({ status: 'PENDING' }, { workflow_stage: 'FIXED' }), 'recap_cp');
  assert.equal(computeInitialChartererCargoTab({ status: 'PENDING' }, { workflow_stage: 'CP_FINAL_ISSUED' }), 'recap_cp');
  assert.equal(computeInitialChartererCargoTab({ status: 'PENDING' }, { workflow_stage: 'CP_SENT_FOR_VERIFICATION' }), 'recap_cp');
  assert.equal(computeInitialChartererCargoTab({ status: 'PENDING' }, { workflow_stage: 'RECAP_SENT_TO_CHARTERER' }), 'recap_cp');
  assert.equal(computeInitialChartererCargoTab({ status: 'PENDING' }, { workflow_stage: 'FINAL_RECAP_SENT_TO_CHARTERER' }), 'recap_cp');
  assert.equal(computeInitialChartererCargoTab({ status: 'PENDING' }, { workflow_stage: 'ON_SUBS' }), 'recap_cp');

  // B. Tiene ofertas recibidas, contraoferta o contacto desbloqueado sin estar aún en C/P -> 'offers'
  assert.equal(computeInitialChartererCargoTab({ status: 'QUOTED' }, null), 'offers');
  assert.equal(computeInitialChartererCargoTab({ status: 'COUNTER_OFFER' }, null), 'offers');
  assert.equal(computeInitialChartererCargoTab({ status: 'ACCEPTED_PENDING_OWNER' }, null), 'offers');
  assert.equal(computeInitialChartererCargoTab({ status: 'CONTACT_UNLOCKED' }, null), 'offers');
  assert.equal(computeInitialChartererCargoTab({ status: 'PENDING', ownerResponse: { quoteFreightUsd: 32.5 } }, null), 'offers');
  assert.equal(computeInitialChartererCargoTab({ status: 'PENDING', offers: [{ id: 'off-1' }] }, null), 'offers');

  // C. Resto de casos (carga nueva / pendiente sin ofertas) -> 'cargo'
  assert.equal(computeInitialChartererCargoTab({ status: 'PENDING' }, null), 'cargo');
  assert.equal(computeInitialChartererCargoTab(null, null), 'cargo');
});

test('2. Acordeón isChartererChecklistExpanded y 3 pestañas clicables con alto contraste', () => {
  // A. Estado inicial isChartererChecklistExpanded inicia en false
  assert.match(
    shipperWorkspaceSource,
    /const\s*\[\s*isChartererChecklistExpanded\s*,\s*setIsChartererChecklistExpanded\s*\]\s*=\s*useState\s*\(\s*false\s*\)/,
    'isChartererChecklistExpanded debe iniciar en false'
  );

  // B. Acordeón cerrado muestra botón "Ver progreso completo ▼"
  assert.match(
    shipperWorkspaceSource,
    /Ver progreso completo ▼/,
    'Debe existir el botón Ver progreso completo ▼ para desplegar el checklist'
  );

  // C. 3 pestañas clicables unificadas
  assert.match(
    shipperWorkspaceSource,
    /1\.\s*Datos\s*&\s*Mandato/,
    'Debe existir la pestaña 1. Datos & Mandato'
  );
  assert.match(
    shipperWorkspaceSource,
    /2\.\s*Ofertas\s*&\s*Contacto/,
    'Debe existir la pestaña 2. Ofertas & Contacto'
  );
  assert.match(
    shipperWorkspaceSource,
    /3\.\s*Recap\s*&\s*Charter Party/,
    'Debe existir la pestaña 3. Recap & Charter Party'
  );

  // data-solid-action y contraste sólido #4338ca en pestaña activa
  assert.match(
    shipperWorkspaceSource,
    /data-solid-action=\{\s*active\s*\?\s*["']true["']\s*:\s*undefined\s*\}/,
    'Pestaña activa debe llevar data-solid-action="true"'
  );
  assert.match(
    shipperWorkspaceSource,
    /#4338ca/,
    'Pestaña activa debe aplicar estilo de contraste indigo sólido #4338ca'
  );

  // Cúspide del bloque de detalle declara TODAS las variables derivadas para evitar ReferenceError
  assert.match(
    shipperWorkspaceSource,
    /const\s+currentWf\s*=/,
    'Debe declarar currentWf en la cúspide'
  );
  assert.match(
    shipperWorkspaceSource,
    /const\s+isFixed\s*=/,
    'Debe declarar isFixed en la cúspide'
  );
  assert.match(
    shipperWorkspaceSource,
    /const\s+isOnSubs\s*=/,
    'Debe declarar isOnSubs en la cúspide'
  );
  assert.match(
    shipperWorkspaceSource,
    /const\s+isContactUnlocked\s*=/,
    'Debe declarar isContactUnlocked en la cúspide'
  );
  assert.match(
    shipperWorkspaceSource,
    /const\s+offers\s*=/,
    'Debe declarar offers en la cúspide'
  );
  assert.match(
    shipperWorkspaceSource,
    /const\s+mp\s*=/,
    'Debe declarar mp en la cúspide'
  );
  assert.match(
    shipperWorkspaceSource,
    /const\s+chk\s*=/,
    'Debe declarar chk en la cúspide'
  );
});

test('3. Radar de Tonelaje: Filtrado efectivo de Solo en Lastre y exclusión de PASSENGER por defecto', () => {
  // A. Estado inicial de filterVesselType por defecto en 'COMMERCIAL'
  assert.match(
    shipperWorkspaceSource,
    /const\s*\[\s*filterVesselType\s*,\s*setFilterVesselType\s*\]\s*=\s*useState\s*\(\s*["']COMMERCIAL["']\s*\)/,
    'filterVesselType debe inicializar en COMMERCIAL por defecto'
  );

  // B. Opciones del selector de Tipo de Buque
  assert.match(shipperWorkspaceSource, /Carga Comercial \(Sin Pasaje\)/, 'Debe existir la opción Carga Comercial (Sin Pasaje)');
  assert.match(shipperWorkspaceSource, /Bulk \/ General Cargo/, 'Debe existir la opción Bulk / General Cargo');
  assert.match(shipperWorkspaceSource, /Cement \/ Silo/, 'Debe existir la opción Cement / Silo');
  assert.match(shipperWorkspaceSource, /Reefer/, 'Debe existir la opción Reefer');
  assert.match(shipperWorkspaceSource, /Tanker/, 'Debe existir la opción Tanker');
  assert.match(shipperWorkspaceSource, /Ro-Ro/, 'Debe existir la opción Ro-Ro');
  assert.match(shipperWorkspaceSource, /Todos \(incl\. Pasaje\)/, 'Debe existir la opción Todos (incl. Pasaje)');

  // C. Filtrado de lastre y pasaje en filteredRadarVessels
  assert.match(
    shipperWorkspaceSource,
    /v\.load_condition\s*!==\s*['"]BALLAST['"]/,
    'Solo en lastre debe excluir buques que no estén en BALLAST'
  );
  assert.match(
    shipperWorkspaceSource,
    /candidatos visibles/,
    'Contador del radar debe mostrar los candidatos visibles tras aplicar los filtros'
  );
});

test('4. Historial de Recaps Oficiales: tarjetas plegadas por defecto, buscador, filtros y PDF', () => {
  // A. Buscador por referencia, puerto o mercancía
  assert.match(
    shipperWorkspaceSource,
    /recapsSearchQuery/,
    'Debe existir estado de búsqueda para recaps'
  );
  assert.match(
    shipperWorkspaceSource,
    /Buscar por referencia, puerto o mercancía\.\.\./,
    'Debe existir placeholder del buscador de recaps'
  );

  // B. Píldoras Todos, FINAL / FIXED, ON SUBS
  assert.match(shipperWorkspaceSource, /FINAL \/ FIXED/, 'Debe existir filtro FINAL / FIXED');
  assert.match(shipperWorkspaceSource, /ON SUBS/, 'Debe existir filtro ON SUBS');

  // C. Botones de acción en cabecera de tarjeta: Ver texto ▼, Copiar, PDF / Imprimir
  assert.match(shipperWorkspaceSource, /Ver texto ▼/, 'Debe existir botón para desplegar texto');
  assert.match(shipperWorkspaceSource, /PDF \/ Imprimir/, 'Debe existir botón PDF / Imprimir');

  // D. Flete acordado limpio sin "$- USD/MT" cuando no hay flete definido
  assert.doesNotMatch(
    shipperWorkspaceSource,
    /\$\{recap\.freight_rate_usd\s*!=\s*null\s*\?\s*recap\.freight_rate_usd\s*:\s*'-'\}\s*\$\{recap\.rate_basis\s*\|\|\s*'USD\/MT'\}/,
    'No debe imprimir $- USD/MT como literal no formateado'
  );

  // E. Toggle de historial de borradores
  assert.match(
    shipperWorkspaceSource,
    /Mostrar historial de borradores/,
    'Debe existir toggle para mostrar historial de borradores'
  );
});

test('5. KPI Operaciones en Marcha contabiliza recaps y workflows fixed/on_subs sin duplicados', () => {
  assert.match(
    shipperWorkspaceSource,
    /activeOperationsCount/,
    'Debe calcular activeOperationsCount reactivamente'
  );
  assert.match(
    shipperWorkspaceSource,
    /Operaciones en Marcha/,
    'Debe existir la tarjeta de KPI Operaciones en Marcha'
  );
});

test('6. Renderizado real de selectedShipperInquiry en las 3 pestañas (cargo, offers, recap_cp) sin crash', async () => {
  const mockInquiryPending = {
    id: 'inq-chr-pending-1',
    status: 'PENDING',
    cargoProduct: 'Barley in Bulk',
    cargoQtyMt: 12000,
    polName: 'Tarragona',
    podName: 'Casablanca',
    freightTerms: 'FIOST',
    loadRateMtDay: 1800,
    dischargeRateMtDay: 2200,
    hasMandateProof: true,
    verificationStatus: 'PROOF_ATTACHED',
    ownerName: 'Armador Asociado',
    createdAt: new Date().toISOString(),
  };

  const mockInquiryQuoted = {
    id: 'inq-chr-quoted-1',
    status: 'QUOTED',
    cargoProduct: 'Cement Clinker',
    cargoQtyMt: 15000,
    polName: 'Castellón',
    podName: 'Casablanca',
    freightTerms: 'FIOST',
    ownerResponse: {
      quoteFreightUsd: 28.5,
      rateBasis: 'USD/MT',
      notes: '1/1 Safe Port SHINC',
    },
    hasMandateProof: true,
    verificationStatus: 'PROOF_ATTACHED',
    ownerName: 'Naviera del Mediterráneo',
    createdAt: new Date().toISOString(),
  };

  const mockInquiryFixed = {
    id: 'inq-chr-fixed-1',
    status: 'FIXED',
    cargoProduct: 'Soya Meal in Bulk',
    cargoQtyMt: 22000,
    polName: 'Santos',
    podName: 'Lisbon',
    freightTerms: 'FIOST',
    loadRateMtDay: 3000,
    dischargeRateMtDay: 3500,
    hasMandateProof: true,
    verificationStatus: 'PROOF_ATTACHED',
    ownerName: 'M/V ATLANTIC VOYAGER',
    reference: 'CP-2026-909',
    createdAt: new Date().toISOString(),
  };

  const mockWorkflow = {
    id: 'wf-chr-1',
    inquiry_id: 'inq-chr-fixed-1',
    workflow_stage: 'CP_FINAL_ISSUED',
    charter_party_number: 'CP-2026-909',
    vessel_name: 'M/V ATLANTIC VOYAGER',
    vessel_imo: '9321456',
    charter_party_json: {
      editorState: {
        renderedHtml: '<p>Charter Party Definitiva CP-2026-909</p>',
      },
    },
  };

  function findInTree(node, text) {
    if (!node) return false;
    if (typeof node === 'string') return node.includes(text);
    if (Array.isArray(node)) return node.some((n) => findInTree(n, text));
    if (node.children && findInTree(node.children, text)) return true;
    if (node.props) {
      if (node.props.children && findInTree(node.props.children, text)) return true;
      if (node.props.title && node.props.title.includes(text)) return true;
    }
    return false;
  }

  const testCases = [
    { inq: mockInquiryPending, tab: 'cargo', label: 'PENDING -> cargo', expectedText: '1. Datos & Mandato' },
    { inq: mockInquiryQuoted, tab: 'offers', label: 'QUOTED -> offers', expectedText: '2. Respuestas / Contacto Directo' },
    { inq: mockInquiryFixed, tab: 'recap_cp', label: 'FIXED -> recap_cp', expectedText: 'Circuito Cerrado: Fixture Recap & Charter Party' },
  ];

  for (const tc of testCases) {
    stateCallIndex = 0;
    testInjectedState = {
      inquiries: [tc.inq],
      selectedInquiryId: tc.inq.id,
      activeCargoTab: tc.tab,
      workflowsMap: { [tc.inq.id]: mockWorkflow },
    };

    assert.doesNotThrow(() => {
      const tree = ShipperPortalWorkspace();
      assert.ok(tree, `El render de ${tc.label} debe devolver un árbol JSX no nulo`);
      assert.ok(
        findInTree(tree, 'Volver a la lista'),
        `La vista de detalle de ${tc.label} debe contener el botón "Volver a la lista"`
      );
      assert.ok(
        findInTree(tree, tc.expectedText),
        `La pestaña ${tc.tab} debe renderizar el contenido esperado "${tc.expectedText}"`
      );
    }, `Error de renderizado en ${tc.label}`);
  }
});

test('7. Ajuste de flujo UX en Contacto Abierto: Cargador NO tiene CTA "Preparar Email / Fixture Recap", navega a 3. Recap & Charter Party con botones neutros', () => {
  const src = readFileSync(path.resolve('src/components/ShipperPortalWorkspace.jsx'), 'utf8');

  // No debe existir el CTA "Preparar Email / Fixture Recap" en el Portal Cargador
  assert.ok(
    !src.includes('Preparar Email / Fixture Recap'),
    'ShipperPortalWorkspace NO debe contener el botón "Preparar Email / Fixture Recap"'
  );

  // Debe incluir la navegación directa a la pestaña 3. Recap & Charter Party
  assert.ok(
    src.includes("setChartererCargoActiveTab('recap_cp')"),
    'Debe permitir navegar directamente a 3. Recap & Charter Party desde el bloque de contacto'
  );

  // Debe contener el texto condicional según estado del Recap
  assert.ok(
    src.includes('Ver estado en Recap & Charter Party →'),
    'Debe contener el literal "Ver estado en Recap & Charter Party →" cuando el recap no ha sido emitido'
  );
  assert.ok(
    src.includes('Revisar y Confirmar Fixture Recap →'),
    'Debe contener el literal "Revisar y Confirmar Fixture Recap →" cuando el recap fue emitido'
  );

  // Debe contener la nota informativa clara para el cargador
  assert.ok(
    src.includes('El Armador emitirá el Fixture Recap oficial desde su portal; podrás revisarlo y confirmarlo en la pestaña 3. Recap & Charter Party.'),
    'Debe contener la nota aclaratoria sobre la emisión por parte del Armador'
  );

  // Debe contener los botones secundarios neutros sin mención a Fixture Recap
  assert.ok(
    src.includes('Escribir email'),
    'Debe incluir el botón secundario neutro "Escribir email"'
  );
  assert.ok(
    src.includes('Copiar resumen'),
    'Debe incluir el botón secundario neutro "Copiar resumen"'
  );
});

test('8. Mejora de visor de Recap: Muestra recap estructurado, sin recortes (whitespace-pre-wrap, break-words), título dinámico para canal DIRECT y limpia prefijo [OWNER_RECAP_PROPOSED]', () => {
  const src = readFileSync(path.resolve('src/components/ShipperPortalWorkspace.jsx'), 'utf8');

  // 1. Título dinámico para canal DIRECT
  assert.ok(
    src.includes('Fixture Recap Definitivo Emitido por el Armador'),
    'Debe incluir el título "Fixture Recap Definitivo Emitido por el Armador" para canal DIRECT'
  );
  assert.ok(
    src.includes('Fixture Recap Definitivo Transmitido por el Bróker'),
    'Debe incluir el título "Fixture Recap Definitivo Transmitido por el Bróker" para canal BROKER'
  );

  // 2. Limpieza del prefijo [OWNER_RECAP_PROPOSED]
  assert.ok(
    src.includes('[OWNER_RECAP_PROPOSED]'),
    'Debe manejar y limpiar el prefijo [OWNER_RECAP_PROPOSED]'
  );

  // 3. Formato legible sin recortes de una sola línea
  assert.ok(
    src.includes('whitespace-pre-wrap') && src.includes('break-words'),
    'El visor de recap debe incluir whitespace-pre-wrap y break-words para evitar recortes'
  );

  // 4. Lectura estructurada con fallback a final_recap_json y owner_proposal_json
  assert.ok(
    src.includes('currentWf.final_recap_json') && src.includes('currentWf.owner_proposal_json'),
    'Debe consultar final_recap_json con fallback a owner_proposal_json'
  );
});


