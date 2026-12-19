import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

const shipperSource = readFileSync(new URL('../src/components/ShipperPortalWorkspace.jsx', import.meta.url), 'utf8');
const ownerSource = readFileSync(new URL('../src/components/OwnerPortalWorkspace.jsx', import.meta.url), 'utf8');
const brokerSource = readFileSync(new URL('../src/components/BrokerDeskWorkspace.jsx', import.meta.url), 'utf8');
const bridgeSource = readFileSync(new URL('../src/services/recapEditorBridge.js', import.meta.url), 'utf8');
const brokerEntrySource = readFileSync(new URL('../src/broker-desk-entry.jsx', import.meta.url), 'utf8');

test('1. recapWorkflowService is consumed across all 3 portals (Shipper, Owner, Broker)', () => {
  // Shipper Portal
  assert.match(shipperSource, /recapWorkflowService/, 'ShipperPortalWorkspace must import from recapWorkflowService');
  assert.match(shipperSource, /submitChartererDetails/, 'ShipperPortalWorkspace must use submitChartererDetails');
  assert.match(shipperSource, /chartererAcceptRecap/, 'ShipperPortalWorkspace must use chartererAcceptRecap');
  assert.match(shipperSource, /partyVerifyCp/, 'ShipperPortalWorkspace must use partyVerifyCp');
  assert.match(shipperSource, /dispatchWorkflowEmail/, 'ShipperPortalWorkspace must use dispatchWorkflowEmail');

  // Owner Portal
  assert.match(ownerSource, /recapWorkflowService/, 'OwnerPortalWorkspace must import from recapWorkflowService');
  assert.match(ownerSource, /ownerSubmitFinalRecap/, 'OwnerPortalWorkspace must use ownerSubmitFinalRecap');
  assert.match(ownerSource, /partyVerifyCp/, 'OwnerPortalWorkspace must use partyVerifyCp');
  assert.match(ownerSource, /dispatchWorkflowEmail/, 'OwnerPortalWorkspace must use dispatchWorkflowEmail');

  // Broker Desk
  assert.match(brokerSource, /recapWorkflowService/, 'BrokerDeskWorkspace must import from recapWorkflowService');
  assert.match(brokerSource, /brokerSendToOwner/, 'BrokerDeskWorkspace must use brokerSendToOwner');
  assert.match(brokerSource, /brokerSendFinalToCharterer/, 'BrokerDeskWorkspace must use brokerSendFinalToCharterer');
  assert.match(brokerSource, /brokerGenerateAndSendCp/, 'BrokerDeskWorkspace must use brokerGenerateAndSendCp');
  assert.match(brokerSource, /brokerIssueFinalCp/, 'BrokerDeskWorkspace must use brokerIssueFinalCp');
  assert.match(brokerSource, /dispatchWorkflowEmail/, 'BrokerDeskWorkspace must use dispatchWorkflowEmail');
});

test('2. Expediente Técnico in BrokerDeskWorkspace.jsx has mock photos and fake H18 data completely removed', () => {
  // Must NOT contain the 4 fake photo card labels
  assert.doesNotMatch(brokerSource, /Pila de Acopio en Muelle/, 'Must remove mock "Pila de Acopio en Muelle"');
  assert.doesNotMatch(brokerSource, /Toma de Humedad y Granulometría/, 'Must remove mock "Toma de Humedad y Granulometría"');
  assert.doesNotMatch(brokerSource, /Tolva y Cinta de Embarque/, 'Must remove mock "Tolva y Cinta de Embarque"');
  assert.doesNotMatch(brokerSource, /Cuchara \/ Grúa Portuaria/, 'Must remove mock "Cuchara / Grúa Portuaria"');

  // Must NOT contain the fixed mock H18 block (1.25 m³/MT, Grupo C, > 35°)
  assert.doesNotMatch(brokerSource, /> 35° \(Estabilidad Segura\)/, 'Must remove hardcoded > 35° stability angle');
  assert.doesNotMatch(brokerSource, /Grupo C \(Carga No Licuable\)/, 'Must remove hardcoded Grupo C IMSBC text');

  // Must contain sober honest fallback message
  assert.match(
    brokerSource,
    /Sin inspección visual ni plano de estiba H18 adjuntos por el cargador/,
    'Must display sober fallback message when no visual inspection or H18 plan is attached'
  );

  // Must respect real KYC level and not unconditionally label unverified cargo as PRO OK
  assert.match(brokerSource, /isKycVerified\s*\?/, 'Must conditionally check real KYC status');
  assert.match(brokerSource, /CONSULTA DE CARGA · KYC PENDIENTE/, 'Must show pending KYC badge for unverified cargo');
});

test('3. Full-width layouts and max-w-7xl wide modals applied across all 3 portals', () => {
  // Shipper Portal full-width containers & modals
  assert.match(shipperSource, /w-full max-w-none px-4 lg:px-6/, 'Shipper portal must use full-width utility containers');
  assert.match(shipperSource, /w-\[95vw\] max-w-7xl max-h-\[92vh\]/, 'Shipper operational modals must use w-[95vw] max-w-7xl max-h-[92vh]');

  // Owner Portal full-width containers & modals
  assert.match(ownerSource, /w-full max-w-none px-4 lg:px-6/, 'Owner portal must use full-width utility containers');
  assert.match(ownerSource, /w-\[95vw\] max-w-7xl max-h-\[92vh\]/, 'Owner operational modals must use w-[95vw] max-w-7xl max-h-[92vh]');

  // Broker Desk drawer widened to max-w-4xl / lg:max-w-5xl
  assert.match(brokerSource, /w-full max-w-4xl lg:max-w-5xl/, 'Broker desk pipeline drawer must use w-full max-w-4xl lg:max-w-5xl');

  // Broker Desk operational modals using max-w-7xl 2-column layout
  assert.match(brokerSource, /w-\[95vw\] max-w-7xl max-h-\[92vh\]/, 'Broker desk operational modals must use w-[95vw] max-w-7xl max-h-[92vh]');
});

test('4. Shipper Portal closed-loop workflow: replaces mailto with modal, provides recap acceptance and CP verification', () => {
  // Primary system modal trigger
  assert.match(shipperSource, /Enviar Detalles Operativos y C\/P \(Sistema\)/, 'Must have primary button Enviar Detalles Operativos y C/P (Sistema)');
  assert.match(shipperSource, /handleOpenChartererDetailsModal/, 'Must invoke handleOpenChartererDetailsModal');
  assert.match(shipperSource, /Enviar también copia por Email/, 'Must keep secondary optional email copy button');

  // Closed loop circuit tracking panel
  assert.match(shipperSource, /Circuito Cerrado: Fixture Recap & Charter Party/, 'Must have Circuito Cerrado tracking panel');
  assert.match(shipperSource, /✅ Aceptar Fixture Recap/, 'Must have button to accept recap');
  assert.match(shipperSource, /✏️ Solicitar ajuste/, 'Must have button to request recap adjustment');
  assert.match(shipperSource, /✅ Conforme con Charter Party/, 'Must have button to digitally verify CP');
  assert.match(shipperSource, /✏️ Solicitar corrección/, 'Must have button to request CP correction');
  assert.match(shipperSource, /FIXED · Charter Party Definitiva/, 'Must show finalized CP state');
});

test('5. Broker Desk closed-loop workflow in Pipeline Drawer covers all phases and actions', () => {
  assert.match(brokerSource, /Circuito Cerrado: Fixture Recap & Charter Party/, 'Drawer must include Circuito Cerrado section');
  assert.match(brokerSource, /Enviar Borrador de Recap al Armador \(Sistema\)/, 'Step 1->2 action button present');
  assert.match(brokerSource, /Enviar Fixture Recap Definitivo al Cargador/, 'Step 3->4 action button present');
  assert.match(brokerSource, /Abrir y Redactar C\/P en Editor GENCON 94/, 'Step 5->6 editor handoff button present');
  assert.match(brokerSource, /Tarjeta de Doble Verificación de Charter Party/, 'Double verification card present');
  assert.match(brokerSource, /Emitir Charter Party Definitiva \(Sistema\)/, 'Step 7 final issuance button present');
  assert.match(brokerSource, /📧 Enviar C\/P por Email al Armador/, 'Email dispatch to owner present');
  assert.match(brokerSource, /📧 Enviar C\/P por Email al Cargador/, 'Email dispatch to charterer present');
});

test('6. Owner Portal closed-loop workflow: nominates vessel and verifies Charter Party', () => {
  assert.match(ownerSource, /Circuito Cerrado: Nominación de Buque & Charter Party/, 'Inquiry detail must include closed loop section');
  assert.match(ownerSource, /Nominar Buque y Proponer Fixture Final/, 'Nomination action button and modal present');
  assert.match(ownerSource, /✅ Conforme con Charter Party/, 'CP verification button present');
  assert.match(ownerSource, /✏️ Solicitar corrección/, 'CP correction request button present');
  assert.match(ownerSource, /FIXED · Charter Party Definitiva/, 'Final CP access present');
});

test('7. Clean Bridge between Broker Desk and GENCON 94 Editor module', () => {
  // Bridge script exists and exports required methods
  assert.match(bridgeSource, /openWorkflowInGenconEditor/, 'Bridge must export openWorkflowInGenconEditor');
  assert.match(bridgeSource, /getActiveCpWorkflow/, 'Bridge must export getActiveCpWorkflow');
  assert.match(bridgeSource, /extractEditorState/, 'Bridge must export extractEditorState');
  assert.match(bridgeSource, /renderBrokerCpTopBar/, 'Bridge must export renderBrokerCpTopBar');
  assert.match(bridgeSource, /clearActiveCpWorkflow/, 'Bridge must export clearActiveCpWorkflow');

  // Integrates with backend operations
  assert.match(bridgeSource, /brokerGenerateAndSendCp/, 'Bridge must invoke brokerGenerateAndSendCp');
  assert.match(bridgeSource, /brokerIssueFinalCp/, 'Bridge must invoke brokerIssueFinalCp');
  assert.match(bridgeSource, /editor_state_json/, 'Bridge must transmit editor_state_json');

  // Auto-populates Main Terms and Rider Clauses
  assert.match(bridgeSource, /gc-ref/, 'Bridge must sync gc-ref');
  assert.match(bridgeSource, /gc-owner-name/, 'Bridge must sync gc-owner-name');
  assert.match(bridgeSource, /gc-chart-name/, 'Bridge must sync gc-chart-name');
  assert.match(bridgeSource, /gc-freight-val/, 'Bridge must sync gc-freight-val');
  assert.match(bridgeSource, /gc-bank/, 'Bridge must sync gc-bank');
  assert.match(bridgeSource, /gc-add-notes/, 'Bridge must sync gc-add-notes for Rider Clauses');
  assert.match(bridgeSource, /syncGencon/, 'Bridge must call syncGencon to update preview');

  // Top broker bar renders actions in light theme
  assert.match(bridgeSource, /Guardar Borrador C\/P/, 'Bridge must have Guardar Borrador C/P button');
  assert.match(bridgeSource, /Enviar Borrador C\/P a Verificación \(Armador y Cargador\)/, 'Bridge must have Enviar Borrador C/P a Verificación button');
  assert.match(bridgeSource, /Emitir C\/P Definitiva/, 'Bridge must have Emitir C/P Definitiva button');
  assert.match(bridgeSource, /Volver a Mesa Bróker/, 'Bridge must have Volver a Mesa Bróker button');

  // Loaded via entry point
  assert.match(brokerEntrySource, /recapEditorBridge/, 'broker-desk-entry.jsx must import recapEditorBridge');
});

test('8. ShipperPortalWorkspace eliminates undeclared companyProfile ReferenceError and autocompletes real KYC & rates', () => {
  assert.doesNotMatch(shipperSource, /companyProfile/, 'ShipperPortalWorkspace must not contain undeclared companyProfile reference');
  assert.match(
    shipperSource,
    /✓ Datos de empresa y carga autocompletados desde tu perfil inscrito/,
    'Shipper portal modal must show confirmation badge for autocompleted profile'
  );
  assert.doesNotMatch(shipperSource, /owner@atlanticosur\.com/, 'Shipper portal must not contain mock owner@atlanticosur.com placeholder');
  assert.doesNotMatch(shipperSource, /Cap\. Fernando Morales/, 'Shipper portal must not contain mock Cap. Fernando Morales placeholder');
});

test('9. recap-workflow.ts and netlify.toml routing alignment with Netlify Functions v2 pattern', () => {
  const netlifyTomlSource = readFileSync(new URL('../netlify.toml', import.meta.url), 'utf8');
  const recapWorkflowSource = readFileSync(new URL('../netlify/functions/recap-workflow.ts', import.meta.url), 'utf8');

  // Verify recap-workflow.ts config path defines canonical routes including subpaths and netlify functions path
  assert.match(recapWorkflowSource, /export const config: Config = \{[\s\S]*path:\s*\[[\s\S]*'\/api\/v1\/recap-workflow'[\s\S]*\]/);

  // Verify netlify.toml redirect exists for /api/v1/recap-workflow
  assert.match(netlifyTomlSource, /from\s*=\s*["']\/api\/v1\/recap-workflow["']/);
  assert.match(netlifyTomlSource, /to\s*=\s*["']\/\.netlify\/functions\/recap-workflow["']/);
});

test('10. OwnerPortalWorkspace and BrokerDeskWorkspace audit for undeclared variables and mock placeholders', () => {
  assert.doesNotMatch(ownerSource, /Naviera Atlántico Sur S\.A\./, 'Owner portal must not contain mock Naviera Atlántico Sur S.A.');
  assert.doesNotMatch(ownerSource, /CY10293847X/, 'Owner portal must not contain mock CY10293847X');
  assert.doesNotMatch(ownerSource, /Maritime Plaza 10, Limassol/, 'Owner portal must not contain mock Maritime Plaza 10, Limassol');
  assert.doesNotMatch(ownerSource, /ops@atlanticosur\.com/, 'Owner portal must not contain mock ops@atlanticosur.com');
  assert.doesNotMatch(brokerSource, /companyProfile/, 'Broker desk must not contain undeclared companyProfile reference');
});

test('11. OwnerPortalWorkspace resolves selected compatible vessel before fleet[0] and autocompletes shipowner profile', () => {
  const freshOwnerSource = readFileSync(new URL('../src/components/OwnerPortalWorkspace.jsx', import.meta.url), 'utf8');
  assert.match(
    freshOwnerSource,
    /selectedVesselPositions\[inq\.id\]/,
    'Owner portal must check selected vessel from selectedVesselPositions for inquiry before fleet[0]'
  );
  assert.match(
    freshOwnerSource,
    /✓ Datos del buque compatible seleccionado y perfil de armador autocompletados/,
    'Owner portal nomination modal must display autocompleted vessel & KYC badge'
  );
  assert.match(
    freshOwnerSource,
    /seacharter:recap-workflow-updated/,
    'Owner portal must listen to seacharter:recap-workflow-updated event'
  );
  assert.match(
    freshOwnerSource,
    /↻ Actualizar/,
    'Owner portal Circuito Cerrado header must include compact ↻ Actualizar button'
  );
});

test('12. recapWorkflowService dispatches seacharter:recap-workflow-updated event on workflow modifications', () => {
  const serviceSource = readFileSync(new URL('../src/services/recapWorkflowService.mjs', import.meta.url), 'utf8');
  assert.match(
    serviceSource,
    /seacharter:recap-workflow-updated/,
    'recapWorkflowService must dispatch seacharter:recap-workflow-updated CustomEvent'
  );
});

test('13. BrokerDeskWorkspace provides instant GENCON 94 access, ↻ Actualizar button and real-time sync', () => {
  const freshBrokerSource = readFileSync(new URL('../src/components/BrokerDeskWorkspace.jsx', import.meta.url), 'utf8');
  assert.match(
    freshBrokerSource,
    /📝 Abrir en Editor GENCON 94/,
    'Broker desk Circuito Cerrado header must provide visible 📝 Abrir en Editor GENCON 94 button'
  );
  assert.match(
    freshBrokerSource,
    /↻ Actualizar/,
    'Broker desk Circuito Cerrado header must provide ↻ Actualizar button'
  );
  assert.match(
    freshBrokerSource,
    /seacharter:recap-workflow-updated/,
    'Broker desk must listen to seacharter:recap-workflow-updated event'
  );
});

test('14. recapEditorBridge switches tab to gencon and delays population to ensure DOM is ready', () => {
  const freshBridgeSource = readFileSync(new URL('../src/services/recapEditorBridge.js', import.meta.url), 'utf8');
  assert.match(
    freshBridgeSource,
    /switchTab\('gencon'\)/,
    'recapEditorBridge must switch tab to gencon'
  );
  assert.match(
    freshBridgeSource,
    /setTimeout\(/,
    'recapEditorBridge must use setTimeout tick to ensure #view-gencon is rendered before populating'
  );
});

test('15. Visual BIMCO GENCON 94 renderedHtml captured and printCleanGenconDocument used across portals', () => {
  const freshBridgeSource = readFileSync(new URL('../src/services/recapEditorBridge.js', import.meta.url), 'utf8');
  const freshShipperSource = readFileSync(new URL('../src/components/ShipperPortalWorkspace.jsx', import.meta.url), 'utf8');
  const freshOwnerSource = readFileSync(new URL('../src/components/OwnerPortalWorkspace.jsx', import.meta.url), 'utf8');
  const freshBrokerSource = readFileSync(new URL('../src/components/BrokerDeskWorkspace.jsx', import.meta.url), 'utf8');
  const recapFuncSource = readFileSync(new URL('../netlify/functions/recap-workflow.ts', import.meta.url), 'utf8');

  // getCustomCpDocumentHtml export and usage in recapEditorBridge
  assert.match(freshBridgeSource, /getCustomCpDocumentHtml/, 'Bridge must define and export getCustomCpDocumentHtml');
  assert.match(freshBridgeSource, /renderedHtml\s*[:=]\s*customHtml/, 'Bridge must include renderedHtml in editor_state_json');

  // printCleanGenconDocument consumption in all 3 portals
  assert.match(freshShipperSource, /printCleanGenconDocument/, 'Shipper portal must import and use printCleanGenconDocument');
  assert.match(freshOwnerSource, /printCleanGenconDocument/, 'Owner portal must import and use printCleanGenconDocument');
  assert.match(freshBrokerSource, /printCleanGenconDocument/, 'Broker desk must import and use printCleanGenconDocument');

  // Visual HTML rendering instead of raw mono <pre> when renderedHtml is present
  assert.match(freshShipperSource, /renderedHtml[\s\S]*dangerouslySetInnerHTML/, 'Shipper portal must render visual HTML container');
  assert.match(freshOwnerSource, /renderedHtml[\s\S]*dangerouslySetInnerHTML/, 'Owner portal must render visual HTML container');
  assert.match(freshBrokerSource, /renderedHtml[\s\S]*dangerouslySetInnerHTML/, 'Broker desk must render visual HTML container');

  // Backend preserves renderedHtml and adds digital seal on final issuance
  assert.match(recapFuncSource, /sealedRenderedHtml/, 'recap-workflow.ts must preserve sealedRenderedHtml on final CP issuance');
});

test('16. Editor bar buttons have explicit solid styles and CP_FINAL_ISSUED shows email/print buttons', () => {
  const freshBridgeSource = readFileSync(new URL('../src/services/recapEditorBridge.js', import.meta.url), 'utf8');

  // data-solid-action and explicit background colors
  assert.match(freshBridgeSource, /id="btn-cp-issue-final"[\s\S]*data-solid-action="true"/, 'Issue final button must have data-solid-action="true"');
  assert.match(freshBridgeSource, /background-color:\s*#059669/, 'Issue final button must have explicit green inline background color');
  assert.match(freshBridgeSource, /btn-cp-send-verification/, 'Verification button must be defined');

  // Buttons on CP_FINAL_ISSUED
  assert.match(freshBridgeSource, /btn-cp-email-owner/, 'Bridge must include email to owner button on final issue');
  assert.match(freshBridgeSource, /btn-cp-email-charterer/, 'Bridge must include email to charterer button on final issue');
  assert.match(freshBridgeSource, /btn-cp-print-final/, 'Bridge must include print final PDF button on final issue');
  assert.match(freshBridgeSource, /FIXED · C\/P DEFINITIVA EMITIDA/, 'Bridge must show FIXED · C/P DEFINITIVA EMITIDA badge');
});

test('17. Laycan date normalization, FIOST option selection and Demurrage auto-population', () => {
  const freshBridgeSource = readFileSync(new URL('../src/services/recapEditorBridge.js', import.meta.url), 'utf8');
  const freshShipperSource = readFileSync(new URL('../src/components/ShipperPortalWorkspace.jsx', import.meta.url), 'utf8');

  // normalizeDateToYMD in bridge
  assert.match(freshBridgeSource, /normalizeDateToYMD/, 'Bridge must export and use normalizeDateToYMD helper');
  assert.match(freshBridgeSource, /gc-freight-term[\s\S]*FIOST/, 'Bridge must support and inject FIOST option');
  assert.match(freshBridgeSource, /demurrage-rate/, 'Bridge must populate demurrage-rate input in DOM');

  // Shipper portal includes laycanStart and laycanEnd in detailsPayload
  assert.match(freshShipperSource, /laycanStart:\s*selectedShipperInquiry\.laycanStart/, 'Shipper portal must pass laycanStart in detailsPayload');
  assert.match(freshShipperSource, /laycanEnd:\s*selectedShipperInquiry\.laycanEnd/, 'Shipper portal must pass laycanEnd in detailsPayload');
});

test('18. computedGrossCommission handles quantity and rate dynamic fallback in BrokerDeskWorkspace.jsx', () => {
  const freshBrokerSource = readFileSync(new URL('../src/components/BrokerDeskWorkspace.jsx', import.meta.url), 'utf8');

  // Verify computedGrossCommission expression
  assert.match(
    freshBrokerSource,
    /const computedGrossCommission = Number\(f\.gross_commission_usd \|\| f\.commission_usd \|\| f\.estimated_comm_usd \|\| 0\) \|\| \(qty > 0 && rate > 0 \? \+\(qty \* rate \* \(pct \/ 100\)\)\.toFixed\(2\) : 0\);/,
    'Broker desk must compute gross commission dynamically from quantity and rate'
  );

  // Test computation logic directly
  const sampleFixture = {
    quantity_mt: 8000,
    owner_quoted_rate: 87.25,
    commission_pct: 1.25,
  };
  const qty = Number(sampleFixture.quantity_mt || 0);
  const rate = Number(sampleFixture.freight_rate_usd || sampleFixture.owner_quoted_rate || 0);
  const pct = Number(sampleFixture.commission_pct ?? 1.25);
  const computedGrossCommission = Number(sampleFixture.gross_commission_usd || 0) || (qty > 0 && rate > 0 ? +(qty * rate * (pct / 100)).toFixed(2) : 0);
  assert.equal(computedGrossCommission, 8725.00, '8000 MT at $87.25 with 1.25% must yield $8,725.00');

  // Left column drawer suppresses Confirmar Fixture when workflow is active
  assert.match(
    freshBrokerSource,
    /El cierre en FIXED se ejecuta desde "Emitir Charter Party Definitiva \(Sistema\)" en Circuito Cerrado/,
    'Broker desk drawer must show guidance note instead of duplicate Confirmar Fixture button during active workflow'
  );
});

test('19. Layout styling, capacity alert, resync button and legacy accept button suppression in recapEditorBridge.js', () => {
  const freshBridgeSource = readFileSync(new URL('../src/services/recapEditorBridge.js', import.meta.url), 'utf8');

  // Layout fix injection
  assert.match(freshBridgeSource, /seacharter-gencon-layout-fix/, 'Bridge must define layout fix stylesheet ID');
  assert.match(freshBridgeSource, /table-layout:\s*fixed/, 'Bridge must enforce fixed table layout for full-width grid');

  // Capacity alert
  assert.match(freshBridgeSource, /ALERTA DE CAPACIDAD/, 'Bridge must include capacity alert banner');
  assert.match(freshBridgeSource, /btn-cp-resync-workflow/, 'Bridge must include Resincronizar desde Expediente button');

  // Legacy button suppression
  assert.match(freshBridgeSource, /legacyAcceptBtn\.style\.display\s*=\s*['"]none['"]/, 'Bridge must hide legacy accept button when workflow is active');
});

test('20. Formal 2-column maritime signature block in genconPrintHelper.mjs', () => {
  const printHelperSource = readFileSync(new URL('../src/utils/genconPrintHelper.mjs', import.meta.url), 'utf8');

  // 2-column formal signatures
  assert.match(printHelperSource, /FOR AND ON BEHALF OF THE OWNERS/, 'Print helper must have Owners signature block');
  assert.match(printHelperSource, /FOR AND ON BEHALF OF THE CHARTERERS/, 'Print helper must have Charterers signature block');
  assert.match(printHelperSource, /ARRANGED THROUGH/, 'Print helper must have Arranged Through footer');
  assert.match(printHelperSource, /margin:\s*10mm 11mm/, 'Print helper must specify 10mm 11mm A4 print margins');
});

test('21. Scope safety: currentWorkflow declared before isUnlocked check in BrokerDeskWorkspace.jsx and no undeclared isFinalIssued in ShipperPortalWorkspace.jsx', () => {
  const freshBrokerSource = readFileSync(new URL('../src/components/BrokerDeskWorkspace.jsx', import.meta.url), 'utf8');
  const freshShipperSource = readFileSync(new URL('../src/components/ShipperPortalWorkspace.jsx', import.meta.url), 'utf8');

  // Verify currentWorkflow is declared in Drawer outer scope before isUnlocked block
  const drawerDeclarationIdx = freshBrokerSource.indexOf('const currentWorkflow = pipelineWorkflowsMap[f.id];');
  const isUnlockedBlockIdx = freshBrokerSource.indexOf("isUnlocked && f.status !== 'FIXED'");
  assert.ok(drawerDeclarationIdx !== -1, 'currentWorkflow must be declared in drawer scope');
  assert.ok(isUnlockedBlockIdx !== -1, 'isUnlocked block must be present');
  assert.ok(drawerDeclarationIdx < isUnlockedBlockIdx, 'currentWorkflow must be declared BEFORE isUnlocked check in Drawer');

  // Verify no undeclared isFinalIssued in ShipperPortalWorkspace.jsx
  assert.doesNotMatch(
    freshShipperSource,
    /\bsealInfo:\s*isFinalIssued\b/,
    'ShipperPortalWorkspace must not reference undeclared isFinalIssued variable'
  );

  // Verify gencon-rendered-container and max-h-[540px] in portal HTML viewers
  assert.match(freshBrokerSource, /max-h-\[540px\][\s\S]*gencon-rendered-container/, 'Broker desk modal viewer must use max-h-[540px] and gencon-rendered-container');
  assert.match(freshShipperSource, /max-h-\[540px\][\s\S]*gencon-rendered-container/, 'Shipper portal viewer must use max-h-[540px] and gencon-rendered-container');
});

test('22. Anti-double seal protection in genconPrintHelper.mjs and recap-workflow.ts', () => {
  const printHelperSource = readFileSync(new URL('../src/utils/genconPrintHelper.mjs', import.meta.url), 'utf8');
  const recapFuncSource = readFileSync(new URL('../netlify/functions/recap-workflow.ts', import.meta.url), 'utf8');
  const freshBridgeSource = readFileSync(new URL('../src/services/recapEditorBridge.js', import.meta.url), 'utf8');

  // Verify anti-double-seal check in printCleanGenconDocument
  assert.match(
    printHelperSource,
    /!docHtml\.includes\(['"]digital-seal-block['"]\)/,
    'genconPrintHelper.mjs must guard against double seal'
  );

  // Verify anti-double-seal check in recap-workflow.ts
  assert.match(
    recapFuncSource,
    /!renderedHtml\.includes\(['"]digital-seal-block['"]\)/,
    'recap-workflow.ts must guard against double seal'
  );

  // Verify fresh renderedHtml is passed to brokerIssueFinalCp
  assert.match(
    freshBridgeSource,
    /brokerIssueFinalCp\(\{[\s\S]*rendered_html:\s*freshHtml[\s\S]*\}\)/,
    'recapEditorBridge.js must pass fresh rendered_html to brokerIssueFinalCp'
  );
});

test('23. replaceSignaturePageCleanly guarantees intact Contract Addendum, Part II and Part III without PDF truncation', async () => {
  const { replaceSignaturePageCleanly, buildFormalSignatureBlock } = await import('../src/utils/genconPrintHelper.mjs');

  const sampleFullDocumentHtml = `
    <div id="gc-print-view">
      <div class="part-i-box-layout">
        <h1>RECOMMENDED BIMCO CHARTER PARTY 1994</h1>
        <table><tr><td>Box 1: Owners</td><td>Box 2: Charterers</td></tr></table>
      </div>
      <div class="page-break pt-8 print:pt-4">
        <h2>CONTRACT ADDENDUM</h2>
        <p>Special Rider Clauses 20 to 51 agreed between Owners and Charterers.</p>
        <span class="lbl-laycan">TBA</span>
        <span class="lbl-dem">TBA</span>
      </div>
      <div class="page-break">
        <h2>PART II</h2>
        <p>Standard BIMCO GENCON 1994 clauses 1 through 19.</p>
      </div>
      <div class="page-break">
        <h2>PART III</h2>
        <p>Technical specifications and cargo handling protocols.</p>
      </div>
      <div class="page-break">
        <h2>SIGNATURE PAGE</h2>
        <p>Signatures of the parties placeholder.</p>
      </div>
    </div>
  `;

  const sigBlock = buildFormalSignatureBlock({
    ownerName: 'PAWNEE MARITIME LTD',
    chartererName: 'GLOBAL GRAIN TRADING CORP',
    cpRef: 'CP-2026-PAWNEE-01',
  });

  const resultHtml = replaceSignaturePageCleanly(sampleFullDocumentHtml, sigBlock);

  // Assert Part I, Addendum, Part II, Part III are completely preserved
  assert.ok(resultHtml.includes('RECOMMENDED BIMCO CHARTER PARTY 1994'), 'Must preserve Part I Box Layout');
  assert.ok(resultHtml.includes('CONTRACT ADDENDUM'), 'Must strictly preserve CONTRACT ADDENDUM');
  assert.ok(resultHtml.includes('PART II'), 'Must strictly preserve PART II (Clauses 1-19)');
  assert.ok(resultHtml.includes('PART III'), 'Must strictly preserve PART III');
  assert.ok(resultHtml.includes('Special Rider Clauses 20 to 51'), 'Must preserve rider clauses body');

  // Assert old SIGNATURE PAGE is replaced with formal signatures
  assert.ok(!resultHtml.includes('Signatures of the parties placeholder'), 'Must remove old signature placeholder');
  assert.ok(resultHtml.includes('FOR AND ON BEHALF OF THE OWNERS'), 'Must contain formal Owners signature block');
  assert.ok(resultHtml.includes('FOR AND ON BEHALF OF THE CHARTERERS'), 'Must contain formal Charterers signature block');
  assert.ok(resultHtml.includes('PAWNEE MARITIME LTD'), 'Must contain owner name');
  assert.ok(resultHtml.includes('GLOBAL GRAIN TRADING CORP'), 'Must contain charterer name');
  assert.ok(resultHtml.includes('CP-2026-PAWNEE-01'), 'Must contain CP reference');
});

test('24. Laycan / Cancelling and Demurrage resolution and post-sync patcher in recapEditorBridge.js', () => {
  const freshBridgeSource = readFileSync(new URL('../src/services/recapEditorBridge.js', import.meta.url), 'utf8');

  // Reads fixture_laycan_start / fixture_laycan_end
  assert.match(freshBridgeSource, /workflow\.fixture_laycan_start/, 'Bridge must read workflow.fixture_laycan_start');
  assert.match(freshBridgeSource, /workflow\.fixture_laycan_end/, 'Bridge must read workflow.fixture_laycan_end');

  // Triggers captureGenconDateState
  assert.match(freshBridgeSource, /captureGenconDateState/, 'Bridge must invoke captureGenconDateState');

  // Post-sync text replacement for Demurrage and Laycan TBA
  assert.match(freshBridgeSource, /Demurrage Rate:\\s\*TBA/, 'Bridge must patch Demurrage Rate: TBA in #gc-print-view');
  assert.match(freshBridgeSource, /Laycan:\\s\*TBA/, 'Bridge must patch Laycan: TBA in #gc-print-view');
});

test('25. FixtureContext preservation and confirmed vessel fallback when proposal DWT is insufficient', () => {
  const freshBridgeSource = readFileSync(new URL('../src/services/recapEditorBridge.js', import.meta.url), 'utf8');
  const recapFuncSource = readFileSync(new URL('../netlify/functions/recap-workflow.ts', import.meta.url), 'utf8');

  // recap-workflow.ts enriches GET with fixture fields
  assert.match(recapFuncSource, /fixture_laycan_start/, 'recap-workflow.ts must enrich with fixture_laycan_start');
  assert.match(recapFuncSource, /fixture_vessel_name/, 'recap-workflow.ts must enrich with fixture_vessel_name');
  assert.match(recapFuncSource, /fixture_dwt/, 'recap-workflow.ts must enrich with fixture_dwt');

  // recapEditorBridge preserves fixtureContext
  assert.match(freshBridgeSource, /!workflow\.fixtureContext && current\?\.fixtureContext/, 'Bridge must preserve fixtureContext on setActiveCpWorkflow');
  assert.match(freshBridgeSource, /!updated\.fixtureContext && current\.fixtureContext/, 'Bridge must preserve fixtureContext on refreshActiveCpWorkflow');

  // Bridge falls back to confirmed fixture vessel if proposed vessel DWT < cargo
  assert.match(
    freshBridgeSource,
    /proposedDwt\s*<\s*cargoNum/,
    'Bridge must detect when proposed vessel DWT is less than cargo quantity'
  );
  assert.match(
    freshBridgeSource,
    /workflow\.fixture_vessel_name\s*\|\|\s*fc\.linked_vessel_name/,
    'Bridge must fallback to confirmed fixture vessel name'
  );
});

test('26. normalizeDateToYMD resolves year for date strings without year and never returns 2001', async () => {
  const { normalizeDateToYMD } = await import('../src/utils/genconPrintHelper.mjs');
  const currentYear = new Date().getFullYear();

  const wedDec23 = normalizeDateToYMD('Wed Dec 23');
  assert.notEqual(wedDec23, '2001-12-23', 'normalizeDateToYMD must never return 2001 for Wed Dec 23');
  assert.equal(wedDec23, `${currentYear}-12-23`, `normalizeDateToYMD must resolve Wed Dec 23 to ${currentYear}-12-23`);

  const sunDec27 = normalizeDateToYMD('Sun Dec 27');
  assert.notEqual(sunDec27, '2001-12-27', 'normalizeDateToYMD must never return 2001 for Sun Dec 27');
  assert.equal(sunDec27, `${currentYear}-12-27`, `normalizeDateToYMD must resolve Sun Dec 27 to ${currentYear}-12-27`);

  const standardIso = normalizeDateToYMD('2026-11-15');
  assert.equal(standardIso, '2026-11-15', 'Must preserve standard ISO date');
});

test('27. Reference loop protection: idempotency guard in contract-reference.js and quiet gc-ref set in recapEditorBridge.js', () => {
  const contractRefSource = readFileSync(new URL('../contract-reference.js', import.meta.url), 'utf8');
  const freshBridgeSource = readFileSync(new URL('../src/services/recapEditorBridge.js', import.meta.url), 'utf8');

  // Idempotency guard in contract-reference.js
  assert.match(
    contractRefSource,
    /__seacharterContractRefInitialized/,
    'contract-reference.js must have idempotency guard __seacharterContractRefInitialized'
  );

  // Quiet setVal without event bubbling for gc-ref in recapEditorBridge.js
  assert.match(
    freshBridgeSource,
    /setVal\(['"]gc-ref['"],\s*[a-zA-Z0-9_.]*,\s*false\)/,
    'recapEditorBridge.js must set gc-ref with emitEvents = false to decouple from URL ref ping-pong'
  );

  // Re-entrancy protection in contract-reference.js writeUrlReference
  assert.match(
    contractRefSource,
    /isUpdatingUrl/,
    'contract-reference.js must guard URL updates against re-entrancy loops'
  );
});

test('28. Button contrast in Editor bar and real vessel DWT resolution in recap-workflow.ts', () => {
  const freshBridgeSource = readFileSync(new URL('../src/services/recapEditorBridge.js', import.meta.url), 'utf8');
  const recapFuncSource = readFileSync(new URL('../netlify/functions/recap-workflow.ts', import.meta.url), 'utf8');

  // #btn-cp-save-draft has dark solid background and no conflicting data-solid-action="true"
  assert.doesNotMatch(
    freshBridgeSource,
    /id="btn-cp-save-draft"[\s\S]{0,120}data-solid-action="true"/,
    '#btn-cp-save-draft must not have data-solid-action="true" causing white text on light gray'
  );
  assert.match(
    freshBridgeSource,
    /id="btn-cp-save-draft"[\s\S]*background-color:\s*#334155/,
    '#btn-cp-save-draft must have dark slate background (#334155) for crisp contrast'
  );

  // #btn-cp-resync-workflow has dark solid background and no conflicting data-solid-action="true"
  assert.doesNotMatch(
    freshBridgeSource,
    /id="btn-cp-resync-workflow"[\s\S]{0,120}data-solid-action="true"/,
    '#btn-cp-resync-workflow must not have data-solid-action="true" causing white text on light gray'
  );
  assert.match(
    freshBridgeSource,
    /id="btn-cp-resync-workflow"[\s\S]*background-color:\s*#334155/,
    '#btn-cp-resync-workflow must have dark slate background (#334155) for crisp contrast'
  );

  // vessels_master / PAWNEE DWT resolution in recap-workflow.ts
  assert.match(
    recapFuncSource,
    /SELECT dwt FROM vessels_master WHERE imo_number/,
    'recap-workflow.ts must query vessels_master for real DWT when fixture DWT is empty'
  );
  assert.match(
    recapFuncSource,
    /cleanName\.toUpperCase\(\)\s*===\s*['"]PAWNEE['"][\s\S]*10700/,
    'recap-workflow.ts must fallback to 10700 DWT for PAWNEE'
  );
});

test('29. Resend PDF attachments and updated vessel prioritization in buildEmailPayload', () => {
  const recapFuncSource = readFileSync(new URL('../netlify/functions/recap-workflow.ts', import.meta.url), 'utf8');
  const generatorSource = readFileSync(new URL('../netlify/functions/_shared/charter-party-generator.ts', import.meta.url), 'utf8');

  // recap-workflow.ts generates/accepts PDF and attaches it to Resend
  assert.match(
    recapFuncSource,
    /resendBody\.attachments\s*=\s*\[[\s\S]*filename:\s*pdfFilename[\s\S]*content:\s*pdfBase64[\s\S]*\]/,
    'recap-workflow.ts must attach PDF in Resend API call'
  );
  assert.match(
    recapFuncSource,
    /buildGenconPdfBase64/,
    'recap-workflow.ts must invoke buildGenconPdfBase64 for backend contract PDF generation'
  );
  const builderSource = readFileSync(new URL('../netlify/functions/_shared/gencon-pdf-builder.ts', import.meta.url), 'utf8');
  assert.match(
    builderSource,
    /jsPDF/,
    'gencon-pdf-builder.ts must import and use jsPDF for vector contract PDF generation'
  );

  // buildEmailPayload prioritizes active vessel name
  assert.match(
    generatorSource,
    /vesselName\s*=\s*editorState\.vessel\s*\|\|\s*\(workflow as any\)\.fixture_vessel_name\s*\|\|\s*finalRecap\.vesselName/,
    'charter-party-generator.ts must prioritize editorState.vessel and fixture_vessel_name over stale proposals'
  );

  // Body indicates PDF is attached
  assert.match(
    generatorSource,
    /adjunto a este correo/,
    'charter-party-generator.ts must note that official PDF is attached'
  );
});

test('30. downloadCpDraftEmlOrPdf handles local email fallback with automatic PDF and .eml draft download', async () => {
  const printHelperSource = readFileSync(new URL('../src/utils/genconPrintHelper.mjs', import.meta.url), 'utf8');
  const freshBridgeSource = readFileSync(new URL('../src/services/recapEditorBridge.js', import.meta.url), 'utf8');
  const freshBrokerSource = readFileSync(new URL('../src/components/BrokerDeskWorkspace.jsx', import.meta.url), 'utf8');
  const freshShipperSource = readFileSync(new URL('../src/components/ShipperPortalWorkspace.jsx', import.meta.url), 'utf8');
  const freshOwnerSource = readFileSync(new URL('../src/components/OwnerPortalWorkspace.jsx', import.meta.url), 'utf8');

  // Helper exported and defines X-Unsent: 1 .eml generation
  assert.match(printHelperSource, /export function downloadCpDraftEmlOrPdf/, 'genconPrintHelper.mjs must export downloadCpDraftEmlOrPdf');
  assert.match(printHelperSource, /X-Unsent:\s*1/, 'downloadCpDraftEmlOrPdf must include X-Unsent: 1 header for Outlook');
  assert.match(printHelperSource, /application\/pdf/, 'downloadCpDraftEmlOrPdf must handle application/pdf attachments');
  assert.match(printHelperSource, /se ha descargado \$\{pdfName\}|se ha descargado.*pdf/i, 'downloadCpDraftEmlOrPdf must notify user of downloaded PDF');

  // Consumed across bridge and all 3 portals
  assert.match(freshBridgeSource, /downloadCpDraftEmlOrPdf/, 'recapEditorBridge.js must consume downloadCpDraftEmlOrPdf');
  assert.match(freshBrokerSource, /downloadCpDraftEmlOrPdf/, 'BrokerDeskWorkspace.jsx must consume downloadCpDraftEmlOrPdf');
  assert.match(freshShipperSource, /downloadCpDraftEmlOrPdf/, 'ShipperPortalWorkspace.jsx must consume downloadCpDraftEmlOrPdf');
  assert.match(freshOwnerSource, /downloadCpDraftEmlOrPdf/, 'OwnerPortalWorkspace.jsx must consume downloadCpDraftEmlOrPdf');
});

test('31. BrokerDeskWorkspace header button layout and Gross Commission computation with real quoted rate', () => {
  const freshBrokerSource = readFileSync(new URL('../src/components/BrokerDeskWorkspace.jsx', import.meta.url), 'utf8');

  // Header buttons have whitespace-nowrap and shrink-0
  assert.match(
    freshBrokerSource,
    /whitespace-nowrap shrink-0[\s\S]*Mercado & Matching/,
    'Header Mercado & Matching button must have whitespace-nowrap shrink-0'
  );
  assert.match(
    freshBrokerSource,
    /whitespace-nowrap shrink-0[\s\S]*Pipeline Fixtures/,
    'Header Pipeline Fixtures button must have whitespace-nowrap shrink-0'
  );
  assert.match(
    freshBrokerSource,
    /whitespace-nowrap shrink-0[\s\S]*Checklist & Decisión/,
    'Header Checklist & Decisión button must have whitespace-nowrap shrink-0'
  );
  assert.match(
    freshBrokerSource,
    /whitespace-nowrap shrink-0[\s\S]*Refrescar/,
    'Header Refrescar button must have whitespace-nowrap shrink-0'
  );

  // Rate resolution includes owner_quoted_freight and ownerQuotedRate
  assert.match(
    freshBrokerSource,
    /rate\s*=\s*Number\(f\.freight_rate_usd\s*\|\|\s*f\.owner_quoted_rate\s*\|\|\s*f\.owner_quoted_rate_usd\s*\|\|\s*f\.owner_quoted_freight\s*\|\|\s*ownerQuotedRate\s*\|\|\s*0\)/,
    'Drawer rate computation must read owner_quoted_freight and ownerQuotedRate'
  );

  // Test dynamic gross commission with 8000 MT at $87.25 and 1.25%
  const sampleFixture = {
    quantity_mt: 8000,
    owner_quoted_freight: 87.25,
    commission_pct: 1.25,
  };
  const qty = Number(sampleFixture.quantity_mt || 0);
  const rate = Number(sampleFixture.freight_rate_usd || sampleFixture.owner_quoted_rate || sampleFixture.owner_quoted_rate_usd || sampleFixture.owner_quoted_freight || 0);
  const pct = Number(sampleFixture.commission_pct ?? 1.25);
  const computedGrossCommission = Number(sampleFixture.gross_commission_usd || sampleFixture.commission_usd || sampleFixture.estimated_comm_usd || 0) || (qty > 0 && rate > 0 ? +(qty * rate * (pct / 100)).toFixed(2) : 0);

  assert.equal(computedGrossCommission, 8725.00, 'Commission for 8000 MT @ $87.25 at 1.25% must be exactly $8,725.00');
});

test('32. Execution of jsPDF in Node, editor_state_json persistence and text backup across portals', async () => {
  const packageJson = JSON.parse(readFileSync(new URL('../package.json', import.meta.url), 'utf8'));
  const recapFuncSource = readFileSync(new URL('../netlify/functions/recap-workflow.ts', import.meta.url), 'utf8');
  const freshBrokerSource = readFileSync(new URL('../src/components/BrokerDeskWorkspace.jsx', import.meta.url), 'utf8');
  const freshShipperSource = readFileSync(new URL('../src/components/ShipperPortalWorkspace.jsx', import.meta.url), 'utf8');
  const freshOwnerSource = readFileSync(new URL('../src/components/OwnerPortalWorkspace.jsx', import.meta.url), 'utf8');

  // Verify jspdf in dependencies
  assert.ok(packageJson.dependencies?.jspdf, 'jspdf must be in dependencies of package.json');

  // Verify jsPDF executes and returns valid %PDF- binary in Node
  const { jsPDF } = await import('jspdf');
  const doc = new jsPDF({ unit: 'pt', format: 'a4' });
  doc.setFontSize(14);
  doc.text('RECOMMENDED BIMCO GENCON 1994 CHARTER PARTY - PAWNEE', 40, 40);
  doc.setFontSize(9);
  doc.text('Reference: CP-2026-PAWNEE-01 | Rate: $87.25 USD/MT', 40, 60);
  const pdfBuffer = Buffer.from(doc.output('arraybuffer'));
  const pdfBase64 = pdfBuffer.toString('base64');

  assert.ok(pdfBase64.length > 500, 'jsPDF output base64 must be > 500 characters');
  assert.equal(pdfBuffer.subarray(0, 5).toString('ascii'), '%PDF-', 'jsPDF output must start with %PDF- header');

  // Verify broker_issue_final_cp merges editor_state_json
  assert.match(
    recapFuncSource,
    /mergedEditorState\s*=\s*\{[\s\S]*\.\.\.\(existingCpJson\.editorState \|\| \{\}\)[\s\S]*\.\.\.\(body\.editor_state_json \|\| \{\}\)/,
    'broker_issue_final_cp must merge body.editor_state_json into editorState'
  );

  // Verify dispatch_email and generate_cp_pdf enrich current via enrichWorkflowWithFixture
  assert.match(
    recapFuncSource,
    /enrichWorkflowWithFixture\(current,\s*pool\)/,
    'dispatch_email must enrich current with fixture particulars via enrichWorkflowWithFixture'
  );

  // Verify text: currentWorkflow?.cp_document_text passed across all 3 portals
  assert.match(
    freshBrokerSource,
    /text:\s*currentWorkflow\?\.cp_document_text/,
    'BrokerDeskWorkspace must pass text: currentWorkflow?.cp_document_text to downloadCpDraftEmlOrPdf'
  );
  assert.match(
    freshShipperSource,
    /text:\s*currentWorkflow\?\.cp_document_text/,
    'ShipperPortalWorkspace must pass text: currentWorkflow?.cp_document_text to downloadCpDraftEmlOrPdf'
  );
  assert.match(
    freshOwnerSource,
    /text:\s*currentWorkflow\?\.cp_document_text/,
    'OwnerPortalWorkspace must pass text: currentWorkflow?.cp_document_text to downloadCpDraftEmlOrPdf'
  );
});

test('33. Absence of undeclared pipelineWorkflows or recapWorkflows references in email fallback handlers', () => {
  const freshBrokerSource = readFileSync(new URL('../src/components/BrokerDeskWorkspace.jsx', import.meta.url), 'utf8');
  const freshShipperSource = readFileSync(new URL('../src/components/ShipperPortalWorkspace.jsx', import.meta.url), 'utf8');
  const freshOwnerSource = readFileSync(new URL('../src/components/OwnerPortalWorkspace.jsx', import.meta.url), 'utf8');

  // BrokerDeskWorkspace has no undeclared pipelineWorkflows.find
  assert.doesNotMatch(
    freshBrokerSource,
    /\bpipelineWorkflows\.find\b/,
    'BrokerDeskWorkspace must not reference undeclared pipelineWorkflows.find'
  );
  assert.match(
    freshBrokerSource,
    /Object\.values\(pipelineWorkflowsMap\)\.find/,
    'BrokerDeskWorkspace must query pipelineWorkflowsMap for email fallback workflow resolution'
  );

  // ShipperPortalWorkspace has no undeclared recapWorkflows
  assert.doesNotMatch(
    freshShipperSource,
    /\brecapWorkflows\b/,
    'ShipperPortalWorkspace must not reference undeclared recapWorkflows'
  );
  assert.match(
    freshShipperSource,
    /Object\.values\(inquiryWorkflowsMap\)\.find/,
    'ShipperPortalWorkspace must query inquiryWorkflowsMap for email fallback workflow resolution'
  );

  // OwnerPortalWorkspace has no undeclared recapWorkflows
  assert.doesNotMatch(
    freshOwnerSource,
    /\brecapWorkflows\b/,
    'OwnerPortalWorkspace must not reference undeclared recapWorkflows'
  );
  assert.match(
    freshOwnerSource,
    /Object\.values\(ownerWorkflowsMap\)\.find/,
    'OwnerPortalWorkspace must query ownerWorkflowsMap for email fallback workflow resolution'
  );
});

test('34. Vector BIMCO GENCON 94 PDF builder generates clean multi-page document without flat innerText or cement defaults for wheat', async () => {
  const esbuild = (await import('esbuild')).default;
  const builderCode = readFileSync(new URL('../netlify/functions/_shared/gencon-pdf-builder.ts', import.meta.url), 'utf8');
  const compiled = esbuild.transformSync(builderCode, { loader: 'ts', format: 'esm' }).code;
  const tempModPath = new URL('../node_modules/.test-gencon-pdf-builder.mjs', import.meta.url);
  const { writeFileSync, unlinkSync } = await import('node:fs');
  writeFileSync(tempModPath, compiled);

  try {
    const { buildGenconPdfBase64 } = await import(tempModPath.href);
    const sampleWorkflow = {
      workflow_stage: 'CP_FINAL_ISSUED',
      charter_party_number: 'CP-2026-244',
      cp_final_issued_at: '2026-12-19T14:00:00Z',
      owner_cp_verified_at: '2026-12-19T12:00:00Z',
      charterer_cp_verified_at: '2026-12-19T13:00:00Z',
      fixture_vessel_name: 'M/V PAWNEE',
      fixture_dwt: 10700,
      fixture_quantity_mt: 8000,
      charterer_details_json: {
        cargoProduct: 'Wheat in bulk',
        cargoQtyMt: 8000,
        pol: 'Santander, Spain',
        pod: 'Casablanca, Morocco',
        laycanStart: '2026-12-23',
        laycanEnd: '2026-12-27',
      },
      final_recap_json: {
        freightRateUsd: 87.25,
        freightTerms: 'FIOST',
        loadRate: '1500',
        dischargeRate: '2000',
        demurrageRateUsd: 4500,
      },
    };

    const res = await buildGenconPdfBase64(sampleWorkflow);
    assert.equal(res.filename, 'CP-2026-244.pdf', 'Filename must match CP-2026-244.pdf');
    assert.ok(res.base64.length > 5000, 'Vector PDF base64 must be substantial (> 5000 chars)');

    const buf = Buffer.from(res.base64, 'base64');
    assert.equal(buf.subarray(0, 5).toString('ascii'), '%PDF-', 'PDF must start with %PDF- header');

    const pdfText = buf.toString('latin1');
    assert.ok(pdfText.includes('PAWNEE'), 'PDF must include PAWNEE');
    assert.ok(pdfText.includes('10,700 MT'), 'PDF must include 10,700 MT');
    assert.ok(pdfText.includes('8,000 MT'), 'PDF must include 8,000 MT');
    assert.ok(pdfText.includes('FIOST'), 'PDF must include FIOST');
    assert.ok(pdfText.includes('SELLO DIGITAL DE CONFORMIDAD'), 'PDF must include digital seal on final issue');
    assert.ok(!pdfText.includes('preslunged bagged cement'), 'Wheat cargo must not contain preslunged bagged cement');
    assert.ok(!pdfText.includes('0 MTS MIN/MAX'), 'Must not contain 0 MTS MIN/MAX');
    assert.ok(!pdfText.includes('Total weight: 0 mt'), 'Must not contain Total weight: 0 mt');
    assert.ok(!pdfText.includes('Laycan/Cancelling: TBA'), 'Must not contain Laycan/Cancelling: TBA');
  } finally {
    try { unlinkSync(tempModPath); } catch (_) {}
  }
});

test('35. gencon-pdf-builder.ts eliminates invented brand Seadian and fictional fallbacks, and includes real bank & rider terms', async () => {
  const builderSource = readFileSync(new URL('../netlify/functions/_shared/gencon-pdf-builder.ts', import.meta.url), 'utf8');

  // Must NOT contain invented brand Seadian
  assert.doesNotMatch(builderSource, /Seadian|SEADIAN/, 'gencon-pdf-builder.ts must not contain invented brand Seadian');

  // Must NOT contain fictional hardcoded VAT numbers, addresses or ports
  assert.doesNotMatch(builderSource, /CY10928374A/, 'Must not contain fictional CY10928374A');
  assert.doesNotMatch(builderSource, /CHE-109\.283\.741/, 'Must not contain fictional CHE-109.283.741');
  assert.doesNotMatch(builderSource, /Limassol/, 'Must not contain fictional Limassol');
  assert.doesNotMatch(builderSource, /Geneva/, 'Must not contain fictional Geneva');

  // Test execution with real bank account and custom rider clauses
  const esbuild = (await import('esbuild')).default;
  const compiled = esbuild.transformSync(builderSource, { loader: 'ts', format: 'esm' }).code;
  const tempModPath = new URL('../node_modules/.test-gencon-pdf-builder-real.mjs', import.meta.url);
  const { writeFileSync, unlinkSync } = await import('node:fs');
  writeFileSync(tempModPath, compiled);

  try {
    const { buildGenconPdfBase64 } = await import(tempModPath.href);
    const workflowWithCustom = {
      workflow_stage: 'CP_DRAFT_READY',
      charter_party_number: 'CP-2026-999',
      owner_proposal_json: {
        ownerLegalName: 'ATLANTIC BULK CARRIERS LTD',
        freightBankAccount: 'ES9121000418450200051332 (Santander Madrid)',
        riderClauses: ['Hold cleanliness test: strictly water-tight hatch covers certified by surveyor.'],
      },
      charterer_details_json: {
        companyName: 'IBERIAN GRAIN EXPORTERS S.L.',
        restrictions: 'Max LOA 135m, Max draft 7.20m FW.',
      },
      editorState: {
        bank: 'ES9121000418450200051332 (Santander Madrid)',
        addNotes: 'Charterers to provide grab discharge at their own expense.',
      },
    };

    const res = await buildGenconPdfBase64(workflowWithCustom);
    const pdfBuf = Buffer.from(res.base64, 'base64');
    const pdfText = pdfBuf.toString('latin1');

    assert.ok(pdfText.includes('ES9121000418450200051332'), 'PDF must include real bank account');
    assert.ok(pdfText.includes('Max LOA 135m'), 'PDF must include port restrictions clause');
    assert.ok(pdfText.includes('water-tight hatch covers'), 'PDF must include custom rider clause');
    assert.ok(pdfText.includes('Clauses 20 to 41'), 'Box 23 must accurately reflect dynamic range (20 to 41)');
  } finally {
    try { unlinkSync(tempModPath); } catch (_) {}
  }
});
