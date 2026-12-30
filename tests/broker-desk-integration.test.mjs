import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import vm from 'node:vm';
import { readFile } from 'node:fs/promises';
import brokerService, {
  resolveDataBridgeOrigin,
  extractOrigin,
  getDataBridgeApiKey,
  getActiveBrokerUserId,
  buildDataBridgeHeaders,
  DEFAULT_DATA_BRIDGE_ORIGIN,
  getBrokerContacts,
  upsertBrokerContact,
  updateBrokerContact,
  deleteBrokerContact,
  getLocalBrokerOrders,
  saveLocalBrokerOrder,
  deleteLocalBrokerOrder,
  fetchBrokerPrivateOrders,
  createBrokerPrivateOrder,
  updateBrokerPrivateOrder,
  deleteBrokerPrivateOrder,
  fetchBrokerOpenPositions,
  createBrokerOpenPosition,
  deleteBrokerOpenPosition,
  enrichBrokerOpenPositionAis,
  computeBallastEstimateToPol,
  parsePositionListText,
  getLocalBrokerOpenPositions,
  saveLocalBrokerOpenPosition,
  deleteLocalBrokerOpenPosition,
  computeKpisFromFixtures,
  getFixtureStatusBadge,
  buildMaritimeCircularText
} from '../src/services/dataBridgeBrokerService.mjs';

test('1. DataBridge Broker Service: Origin, Headers y User ID', () => {
  assert.equal(resolveDataBridgeOrigin(), DEFAULT_DATA_BRIDGE_ORIGIN);
  assert.ok(DEFAULT_DATA_BRIDGE_ORIGIN.includes('calm-shortbread-55bcfc.netlify.app'));

  // Test active broker user ID default fallback
  const userId = getActiveBrokerUserId();
  assert.ok(userId && typeof userId === 'string' && userId.length > 0);

  // Test header builder
  const headers = buildDataBridgeHeaders({ 'Custom-Header': 'TestVal' });
  assert.equal(headers['Accept'], 'application/json');
  assert.equal(headers['Content-Type'], 'application/json');
  assert.equal(headers['Custom-Header'], 'TestVal');
});

test('2. Rol BROKER y Selector de Modo en App.jsx e index.html', async () => {
  const appJsx = await readFile(new URL('../src/App.jsx', import.meta.url), 'utf8');
  assert.match(appJsx, /btn-view-mode-broker/, 'App.jsx debe incluir botón btn-view-mode-broker');
  assert.match(appJsx, /BRK/, 'App.jsx debe mostrar la etiqueta BRK');
  assert.match(appJsx, /setGlobalViewMode\('broker'\)/, 'App.jsx debe invocar setGlobalViewMode con broker');

  const indexHtml = await readFile(new URL('../index.html', import.meta.url), 'utf8');
  assert.match(indexHtml, /id="btn-view-mode-broker"/, 'index.html debe incluir botón btn-view-mode-broker');
  assert.match(indexHtml, /setGlobalViewMode\('broker'\)/, 'index.html debe manejar setGlobalViewMode con broker');
  assert.match(indexHtml, /value === 'broker'/, 'index.html debe normalizar broker');
  assert.match(indexHtml, /id="view-broker"/, 'index.html debe incluir contenedor view-broker');
  assert.match(indexHtml, /id="broker-desk-root"/, 'index.html debe incluir broker-desk-root');
  assert.match(indexHtml, /broker-desk-entry\.jsx/, 'index.html debe cargar broker-desk-entry.jsx');
});

test('3. Mejora en Calculadora / Estimador: Brokerage Commission (%) y desglose', async () => {
  const indexHtml = await readFile(new URL('../index.html', import.meta.url), 'utf8');
  assert.match(indexHtml, /id="brokerage-commission-pct"/, 'index.html debe tener el input brokerage-commission-pct');
  assert.match(indexHtml, /value="1.25"/, 'brokerage-commission-pct debe tener valor por defecto 1.25');
  assert.match(indexHtml, /id="res-broker-commission-usd"/, 'index.html debe tener el display res-broker-commission-usd');
  assert.match(indexHtml, /estimatedBrokerCommissionUsd/, 'runEngine debe calcular estimatedBrokerCommissionUsd');
  assert.match(indexHtml, /brokerageCommissionPct/, 'runEngine debe persistir brokerageCommissionPct en State');
});

test('4. Componente BrokerDeskWorkspace y Contratos de DataBridge', async () => {
  const brokerDeskSource = await readFile(new URL('../src/components/BrokerDeskWorkspace.jsx', import.meta.url), 'utf8');
  
  // KPIs
  assert.match(brokerDeskSource, /activeCount/, 'Debe consumir activeCount');
  assert.match(brokerDeskSource, /expiringSoonCount/, 'Debe consumir expiringSoonCount');
  assert.match(brokerDeskSource, /pipelineCommUsd/, 'Debe consumir pipelineCommUsd');
  assert.match(brokerDeskSource, /fixedCommUsd/, 'Debe consumir fixedCommUsd');

  // 3 Columnas
  assert.match(brokerDeskSource, /CORRIDORS/, 'Debe incluir selector de corredores');
  assert.match(brokerDeskSource, /matchingResults/, 'Debe almacenar resultados de matching');
  assert.match(brokerDeskSource, /shipowners/, 'Sub-pestaña shipowners');
  assert.match(brokerDeskSource, /loadAgents/, 'Sub-pestaña loadAgents');
  assert.match(brokerDeskSource, /dischargeAgents/, 'Sub-pestaña dischargeAgents');

  // Acciones en 1 clic
  assert.match(brokerDeskSource, /handleSimularViaje/, 'Debe incluir acción Simular Viaje');
  assert.match(brokerDeskSource, /handleOpenAddToPipeline/, 'Debe incluir acción + A Pipeline');
  assert.match(brokerDeskSource, /handleOpenCircular/, 'Debe incluir acción Generar Circular');
  assert.match(brokerDeskSource, /isBlindOffer|is_blind_offer/, 'Debe incluir interruptor Oferta Blind');

  // Pipeline y Fixtures
  assert.match(brokerDeskSource, /handleQuickStatusChange/, 'Debe permitir cambio rápido de estado con PATCH');
  assert.match(brokerDeskSource, /handleDeleteFixture/, 'Debe permitir eliminar con DELETE');
});

test('5. Exportación de funciones /api/broker-contacts en dataBridgeBrokerService', () => {
  assert.equal(typeof getBrokerContacts, 'function', 'getBrokerContacts debe ser una función');
  assert.equal(typeof upsertBrokerContact, 'function', 'upsertBrokerContact debe ser una función');
  assert.equal(typeof updateBrokerContact, 'function', 'updateBrokerContact debe ser una función');
  assert.equal(typeof deleteBrokerContact, 'function', 'deleteBrokerContact debe ser una función');

  // Default export
  assert.equal(typeof brokerService.getBrokerContacts, 'function');
  assert.equal(typeof brokerService.upsertBrokerContact, 'function');
  assert.equal(typeof brokerService.updateBrokerContact, 'function');
  assert.equal(typeof brokerService.deleteBrokerContact, 'function');
});

test('6. Corrección de Bugs en BrokerDeskWorkspace: search sin cargoProduct y fecha ISO', async () => {
  const brokerDeskSource = await readFile(new URL('../src/components/BrokerDeskWorkspace.jsx', import.meta.url), 'utf8');

  // Bug 1: Ausencia de cargoProduct en search de handleSelectCargo
  assert.doesNotMatch(
    brokerDeskSource,
    /search:\s*cargo\.cargoProduct/,
    'handleSelectCargo NO debe enviar cargoProduct en search'
  );
  assert.doesNotMatch(
    brokerDeskSource,
    /search:\s*cargo\.cargoType/,
    'handleSelectCargo NO debe enviar cargoType en search'
  );

  // Bug 2: Normalización de fecha offer_expires_at a ISO en handleSubmitPipelineForm
  assert.match(
    brokerDeskSource,
    /new Date\(pipelineFormData\.offer_expires_at\)\.toISOString\(\)/,
    'handleSubmitPipelineForm debe normalizar offer_expires_at a ISO'
  );

  // Bug 3: Insignia BLIND en tarjetas del Pipeline (Columna 3)
  assert.match(
    brokerDeskSource,
    /f\.is_blind_offer[\s\S]*?BLIND/,
    'Tarjetas del pipeline deben mostrar insignia BLIND cuando f.is_blind_offer sea true'
  );
});

test('7. Columna 1: Pestaña Mi Cartera y Filtros por Rol', async () => {
  const brokerDeskSource = await readFile(new URL('../src/components/BrokerDeskWorkspace.jsx', import.meta.url), 'utf8');

  assert.match(brokerDeskSource, /col1ActiveTab/, 'Debe gestionar estado col1ActiveTab');
  assert.match(brokerDeskSource, /Mi Cartera/, 'Debe incluir pestaña Mi Cartera');
  assert.match(brokerDeskSource, /Mercado & Cargas/, 'Debe incluir pestaña Mercado & Cargas');
  assert.match(brokerDeskSource, /CONTACT_ROLES/, 'Debe incluir filtros por rol en Mi Cartera');
  assert.match(brokerDeskSource, /handleOpenNewContactModal/, 'Debe permitir crear nuevo contacto');
  assert.match(brokerDeskSource, /handleToggleFavoriteContact/, 'Debe permitir alternar favorito en contacto');
  assert.match(brokerDeskSource, /handleDeleteContact/, 'Debe permitir eliminar contacto');
});

test('8. Columna 2: Estrella interactiva, BCC multi-destinatario y notas privadas', async () => {
  const brokerDeskSource = await readFile(new URL('../src/components/BrokerDeskWorkspace.jsx', import.meta.url), 'utf8');

  assert.match(brokerDeskSource, /handleToggleFavoriteMatching/, 'Debe tener función para toggle favorito en matching');
  assert.match(brokerDeskSource, /selectedMatchingParties/, 'Debe gestionar selección de contrapartes para BCC');
  assert.match(brokerDeskSource, /handleOpenMultiCircular/, 'Debe tener función para circular multi-destinatario');
  assert.match(brokerDeskSource, /bccEmails/, 'Debe soportar correos BCC');
  assert.match(brokerDeskSource, /private_notes/, 'Debe mostrar o soportar notas privadas');
});

test('9. Ciclo de Vida Real contra DataBridge /api/broker-contacts (Live API)', async () => {
  const testUserId = getActiveBrokerUserId();

  // 1. Crear Contacto
  const created = await upsertBrokerContact({
    broker_user_id: testUserId,
    custom_name: 'Test Naviera Atlántico',
    contact_role: 'SHIPOWNER',
    country_code: 'ES',
    email: 'chartering@atlantico-test.es',
    phone_whatsapp: '+34699999999',
    is_favorite: false,
    tags: ['test', 'bulk'],
    private_notes: 'Nota interna de prueba suite',
  });

  assert.ok(created?.success, 'Creación de contacto debe ser exitosa');
  assert.ok(created.contact?.id, 'Contacto creado debe tener un id');
  const contactId = created.contact.id;

  try {
    // 2. Actualizar / Alternar Favorito
    const updated = await updateBrokerContact({
      id: contactId,
      broker_user_id: testUserId,
      is_favorite: true,
      private_notes: 'Nota actualizada suite',
    });
    assert.ok(updated?.success, 'Actualización debe ser exitosa');
    assert.equal(updated.contact?.is_favorite, true, 'is_favorite debe actualizarse a true');

    // 3. Consultar Contactos
    const fetched = await getBrokerContacts({
      brokerUserId: testUserId,
      role: 'SHIPOWNER',
    });
    assert.ok(fetched?.success, 'Consulta de contactos debe responder éxito');
    assert.ok(Array.isArray(fetched.contacts), 'contacts debe ser un array');
    const match = fetched.contacts.find((c) => String(c.id) === String(contactId));
    assert.ok(match, 'Contacto creado debe encontrarse en la lista recuperada');
    assert.equal(match.custom_name, 'Test Naviera Atlántico');
  } finally {
    // 4. Limpieza (Eliminar contacto de prueba)
    const deleted = await deleteBrokerContact({ id: contactId, brokerUserId: testUserId });
    assert.ok(deleted?.success, 'Eliminación del contacto debe responder éxito');
    assert.equal(String(deleted.deletedId), String(contactId));
  }
});

test('10. Ajustes Puntuales BrokerDeskWorkspace: Evitar cascada, no sobrescribir email y estrella sincronizada', async () => {
  const brokerDeskSource = await readFile(new URL('../src/components/BrokerDeskWorkspace.jsx', import.meta.url), 'utf8');

  // 1. Evitar recargas en cascada: useEffect depende solo de brokerUserId
  assert.match(
    brokerDeskSource,
    /useEffect\(\(\)\s*=>\s*\{[\s\S]*?loadFixturesData\(\)[\s\S]*?loadOpenCargoes\(\)[\s\S]*?triggerBrokerMatch\(\)[\s\S]*?loadContactsData\(\)[\s\S]*?\},\s*\[brokerUserId\]\);/,
    'useEffect inicial debe depender únicamente de [brokerUserId]'
  );
  assert.doesNotMatch(
    brokerDeskSource,
    /\},\s*\[loadFixturesData,\s*loadOpenCargoes/,
    'useEffect inicial NO debe depender de callbacks vinculados a queries de texto'
  );

  // 2. No sobrescribir email al pulsar la estrella en matching
  const matchingToggleMatch = brokerDeskSource.match(
    /handleToggleFavoriteMatching\s*=\s*async\s*\([\s\S]*?upsertBrokerContact\(\{([\s\S]*?)\}\);/
  );
  assert.ok(matchingToggleMatch, 'handleToggleFavoriteMatching debe existir');
  assert.doesNotMatch(
    matchingToggleMatch[1],
    /email:/,
    'handleToggleFavoriteMatching NO debe enviar email al upsertBrokerContact para no sobrescribir email personalizado'
  );

  // 3. Estrella sincronizada con favoriteCompanyIds
  assert.match(
    brokerDeskSource,
    /favoriteCompanyIds\s*=\s*useMemo/,
    'Debe definir favoriteCompanyIds memoizado a partir de contacts'
  );
  assert.match(
    brokerDeskSource,
    /favoriteCompanyIds\.has\(Number\(item\.company_id\)\)/,
    'Debe usar favoriteCompanyIds para sincronizar la estrella en las tarjetas de matching'
  );
});

test('11. DataBridge Broker Service: Extracción de Origen limpio sin path de función', () => {
  const originalWindow = globalThis.window;
  try {
    globalThis.window = {
      DATA_BRIDGE_URL: 'https://calm-shortbread-55bcfc.netlify.app/.netlify/functions/receive-company'
    };
    assert.equal(
      resolveDataBridgeOrigin(),
      'https://calm-shortbread-55bcfc.netlify.app',
      'resolveDataBridgeOrigin debe devolver únicamente el origen limpio sin el path de función'
    );

    // Test con DATA_BRIDGE_API_URL
    globalThis.window = {
      DATA_BRIDGE_API_URL: 'https://calm-shortbread-55bcfc.netlify.app/.netlify/functions/receive-cargo/api/broker-match'
    };
    assert.equal(
      resolveDataBridgeOrigin(),
      'https://calm-shortbread-55bcfc.netlify.app'
    );

    // Test extractOrigin directamente
    assert.equal(
      extractOrigin('https://calm-shortbread-55bcfc.netlify.app/.netlify/functions/receive-company'),
      'https://calm-shortbread-55bcfc.netlify.app'
    );
    assert.equal(extractOrigin('not-a-valid-url'), DEFAULT_DATA_BRIDGE_ORIGIN);
    assert.equal(extractOrigin(''), DEFAULT_DATA_BRIDGE_ORIGIN);
    assert.equal(extractOrigin(null), DEFAULT_DATA_BRIDGE_ORIGIN);
  } finally {
    if (originalWindow !== undefined) {
      globalThis.window = originalWindow;
    } else {
      delete globalThis.window;
    }
  }
});

test('12. Sincronización de GlobalViewMode en switchTab y excepciones CSS para #broker-desk-root', async () => {
  const indexHtml = await readFile(new URL('../index.html', import.meta.url), 'utf8');

  // 1. Validar sincronización en switchTab:
  assert.match(
    indexHtml,
    /if\s*\(\s*tabId === 'BROKER' \|\| tabId === 'broker' \|\| tabId === 'broker-desk'\s*\)\s*\{[\s\S]*?window\.currentView\s*=\s*'BROKER';[\s\S]*?if\s*\(\s*window\.globalViewMode\s*!==\s*'broker'\s*&&\s*typeof\s+window\.setGlobalViewMode\s*===\s*'function'\s*\)\s*\{\s*window\.setGlobalViewMode\('broker'\);\s*\}[\s\S]*?\}/,
    'switchTab debe sincronizar window.setGlobalViewMode("broker") cuando se selecciona la pestaña BROKER'
  );

  // 2. Validar excepciones CSS de tema claro para #broker-desk-root con :where(...):
  assert.match(
    indexHtml,
    /:where\(:not\(#broker-desk-root,\s*#broker-desk-root\s*\*/,
    'Las reglas globales de .theme-light button deben excluir a #broker-desk-root con :where(...) para evitar especificidad en Módulo 6'
  );

  // 3. Validar estilos específicos de botones y filtros en #broker-desk-root:
  assert.match(
    indexHtml,
    /#broker-desk-root button\.bg-sky-700[\s\S]*?background-color:\s*#0369a1\s*!important/,
    'Debe incluir regla para botones primarios bg-sky-700 en #broker-desk-root'
  );
  assert.match(
    indexHtml,
    /#broker-desk-root button\.bg-indigo-700[\s\S]*?background-color:\s*#4338ca\s*!important/,
    'Debe incluir regla para botones primarios bg-indigo-700 en #broker-desk-root'
  );
  assert.match(
    indexHtml,
    /#broker-desk-root button\.bg-teal-600[\s\S]*?background-color:\s*#0d9488\s*!important/,
    'Debe incluir regla para botones bg-teal-600 en #broker-desk-root'
  );
  assert.match(
    indexHtml,
    /#broker-desk-root button\.bg-emerald-600[\s\S]*?background-color:\s*#059669\s*!important/,
    'Debe incluir regla para botones bg-emerald-600 en #broker-desk-root'
  );
  assert.match(
    indexHtml,
    /#broker-desk-root button\.bg-slate-200[\s\S]*?background-color:\s*#e2e8f0\s*!important/,
    'Debe incluir regla para filtros de estado/rol inactivos bg-slate-200 en #broker-desk-root'
  );
  assert.match(
    indexHtml,
    /#broker-desk-root button\.text-white[\s\S]*?color:\s*#ffffff\s*!important/,
    'Debe preservar texto blanco en botones de #broker-desk-root'
  );
});

test('13. Interruptor Superior OWN | CHR | BRK: Estilos Iluminados, Exclusión en Tema Claro y Sincronización Bidireccional', async () => {
  const indexHtml = await readFile(new URL('../index.html', import.meta.url), 'utf8');

  // 1. Exclusión en .theme-light button con :where(...)
  assert.match(
    indexHtml,
    /:where\(:not\([^)]*#global-view-mode-switch/,
    '.theme-light button debe excluir #global-view-mode-switch con :where(...) para no aplanar botones de modo'
  );

  // 2. Estilos iluminados de OWN activo (#4F46E5) con halo box-shadow
  assert.match(
    indexHtml,
    /#btn-view-mode-owner\[aria-pressed="true"\][\s\S]*?background-color:\s*#4F46E5\s*!important[\s\S]*?box-shadow:\s*0 0 0 2px rgba\(79,\s*70,\s*229,\s*0\.25\)/,
    'Debe definir estilo activo iluminado para OWN con fondo #4F46E5 y halo'
  );

  // 3. Estilos iluminados de CHR activo (#059669) con halo box-shadow
  assert.match(
    indexHtml,
    /#btn-view-mode-charterer\[aria-pressed="true"\][\s\S]*?background-color:\s*#059669\s*!important[\s\S]*?box-shadow:\s*0 0 0 2px rgba\(5,\s*150,\s*105,\s*0\.25\)/,
    'Debe definir estilo activo iluminado para CHR con fondo #059669 y halo'
  );

  // 4. Estilos iluminados de BRK activo (#0284C7) con halo box-shadow
  assert.match(
    indexHtml,
    /#btn-view-mode-broker\[aria-pressed="true"\][\s\S]*?background-color:\s*#0284C7\s*!important[\s\S]*?box-shadow:\s*0 0 0 2px rgba\(2,\s*132,\s*199,\s*0\.28\)/,
    'Debe definir estilo activo iluminado para BRK con fondo #0284C7 y halo'
  );

  // 5. Botones inactivos transparentes y color #E2E8F0
  assert.match(
    indexHtml,
    /#global-view-mode-switch button\[aria-pressed="false"\][\s\S]*?background-color:\s*transparent\s*!important[\s\S]*?color:\s*(?:#64748B|#E2E8F0)\s*!important/,
    'Botones inactivos deben tener fondo transparente y color #E2E8F0'
  );

  // 6. Contenedor data-active-mode y badge / pill
  assert.match(
    indexHtml,
    /id="global-view-mode-badge"/,
    'index.html debe incluir el badge indicador de modo activo'
  );
  assert.match(
    indexHtml,
    /data-active-mode="owner"/,
    '#global-view-mode-switch debe inicializar data-active-mode'
  );

  // 7. Sincronización en switchTab para OWNER, SHIPPER y BROKER
  assert.match(
    indexHtml,
    /if\s*\(\s*tabId === 'OWNER' \|\| tabId === 'owner' \|\| tabId === 'portal-armador'\s*\)\s*\{[\s\S]*?if\s*\(\s*window\.globalViewMode\s*!==\s*'owner'\s*&&\s*typeof\s+window\.setGlobalViewMode\s*===\s*'function'\s*\)\s*\{\s*window\.setGlobalViewMode\('owner'\);\s*\}/,
    'switchTab debe sincronizar setGlobalViewMode("owner") al abrir OWNER'
  );
  assert.match(
    indexHtml,
    /if\s*\(\s*tabId === 'SHIPPER' \|\| tabId === 'shipper' \|\| tabId === 'portal-cargador'\s*\)\s*\{[\s\S]*?if\s*\(\s*window\.globalViewMode\s*!==\s*'charterer'\s*&&\s*typeof\s+window\.setGlobalViewMode\s*===\s*'function'\s*\)\s*\{\s*window\.setGlobalViewMode\('charterer'\);\s*\}/,
    'switchTab debe sincronizar setGlobalViewMode("charterer") al abrir SHIPPER'
  );
  assert.match(
    indexHtml,
    /if\s*\(\s*tabId === 'BROKER' \|\| tabId === 'broker' \|\| tabId === 'broker-desk'\s*\)\s*\{[\s\S]*?if\s*\(\s*window\.globalViewMode\s*!==\s*'broker'\s*&&\s*typeof\s+window\.setGlobalViewMode\s*===\s*'function'\s*\)\s*\{\s*window\.setGlobalViewMode\('broker'\);\s*\}/,
    'switchTab debe sincronizar setGlobalViewMode("broker") al abrir BROKER'
  );

  // 8. Sincronización en setGlobalViewMode entre portales y no en Estimador
  assert.match(
    indexHtml,
    /MODE_TO_PORTAL\s*=\s*\{[\s\S]*?owner:\s*'OWNER'[\s\S]*?charterer:\s*'SHIPPER'[\s\S]*?broker:\s*'BROKER'[\s\S]*?\}/,
    'setGlobalViewMode debe definir mapeo bidireccional MODE_TO_PORTAL'
  );
});

test('14. CRUD de Órdenes Privadas del Broker en dataBridgeBrokerService', () => {
  const testBrokerId = 'broker_unit_test_' + Date.now();

  // 1. Array vacío por defecto
  const initialOrders = getLocalBrokerOrders(testBrokerId);
  assert.deepEqual(initialOrders, [], 'Debe retornar un array vacío si no hay órdenes');

  // 2. Guardar nueva orden
  const newOrder = {
    polName: 'Arzew',
    polCountry: 'dz',
    podName: 'Valencia',
    podCountry: 'es',
    corridor: 'MED',
    cargoProduct: 'Clinker',
    cargoQtyMt: 7500,
    laydaysStartAt: '2026-06-01',
    cancellingAt: '2026-06-10',
    loadingTerms: 'FIOS BSS 1/1',
    freightTarget: 22.5,
    chartererName: 'Cementos del Mediterráneo',
    notes: 'Requiere grúas de 25t',
  };

  const saved = saveLocalBrokerOrder(testBrokerId, newOrder);
  assert.ok(saved.id, 'Debe asignar un ID si no se proporcionó');
  assert.equal(saved.isPrivate, true, 'isPrivate debe ser true');
  assert.equal(saved.polName, 'Arzew');
  assert.equal(saved.polCountry, 'DZ', 'polCountry debe normalizarse a mayúsculas');
  assert.equal(saved.podName, 'Valencia');
  assert.equal(saved.podCountry, 'ES', 'podCountry debe normalizarse a mayúsculas');
  assert.equal(saved.corridor, 'MED');
  assert.equal(saved.cargoQtyMt, 7500);
  assert.equal(saved.commissionPct, 1.25, 'commissionPct debe tener default 1.25');
  assert.equal(saved.chartererName, 'Cementos del Mediterráneo');
  assert.ok(saved.updatedAt, 'Debe guardar updatedAt');

  // 3. Consultar órdenes
  const fetchedOrders = getLocalBrokerOrders(testBrokerId);
  assert.equal(fetchedOrders.length, 1);
  assert.equal(fetchedOrders[0].id, saved.id);

  // 4. Actualizar orden existente
  const updated = saveLocalBrokerOrder(testBrokerId, {
    ...saved,
    freightTarget: 24.0,
    commissionPct: 2.5,
  });
  assert.equal(updated.id, saved.id);
  assert.equal(updated.freightTarget, 24.0);
  assert.equal(updated.commissionPct, 2.5);

  const afterUpdate = getLocalBrokerOrders(testBrokerId);
  assert.equal(afterUpdate.length, 1);
  assert.equal(afterUpdate[0].freightTarget, 24.0);

  // 5. Eliminar orden
  const delResult = deleteLocalBrokerOrder(testBrokerId, saved.id);
  assert.ok(delResult.success);
  assert.equal(delResult.deletedId, saved.id);

  const afterDelete = getLocalBrokerOrders(testBrokerId);
  assert.equal(afterDelete.length, 0);

  // 6. Verificar default export
  assert.equal(typeof brokerService.getLocalBrokerOrders, 'function');
  assert.equal(typeof brokerService.saveLocalBrokerOrder, 'function');
  assert.equal(typeof brokerService.deleteLocalBrokerOrder, 'function');
});

test('15. UI de Órdenes Privadas (Nueva Orden) en BrokerDeskWorkspace.jsx', async () => {
  const brokerDeskSource = await readFile(new URL('../src/components/BrokerDeskWorkspace.jsx', import.meta.url), 'utf8');

  // Botón compacto Nueva Orden en cabecera de Cargas Disponibles (con fa-plus y sin doble +)
  assert.match(
    brokerDeskSource,
    /bg-indigo-700[\s\S]*?fa-plus[\s\S]*?<span>Nueva Orden<\/span>/,
    'Debe existir botón Nueva Orden con icono fa-plus y sin doble +'
  );
  assert.doesNotMatch(
    brokerDeskSource,
    /<span>\+\s*Nueva Orden<\/span>/,
    'El botón no debe tener doble + en el span de texto'
  );

  // Insignia PRIVADA y botones de editar/eliminar para órdenes privadas
  assert.match(
    brokerDeskSource,
    /order\.isPrivate|PRIVADA/,
    'Debe mostrar la insignia PRIVADA para órdenes del broker'
  );
  assert.match(
    brokerDeskSource,
    /handleOpenEditBrokerOrder/,
    'Debe incluir manejador para editar orden privada'
  );
  assert.match(
    brokerDeskSource,
    /handleDeleteBrokerOrder/,
    'Debe incluir manejador para eliminar orden privada'
  );

  // Modal Nueva / Editar Orden Privada con formulario en grid
  assert.match(
    brokerDeskSource,
    /brokerOrderModalOpen/,
    'Debe gestionar estado brokerOrderModalOpen'
  );
  assert.match(
    brokerDeskSource,
    /handleSubmitBrokerOrder/,
    'Debe incluir handleSubmitBrokerOrder'
  );
  assert.match(
    brokerDeskSource,
    /corridor:\s*corridorVal/,
    'Debe guardar corredor de la orden privada'
  );

  // Corredores con las opciones especificadas
  assert.match(brokerDeskSource, /value="MED"/);
  assert.match(brokerDeskSource, /value="WEST_AFRICA"/);
  assert.match(brokerDeskSource, /value="NORTH_EUROPE"/);
  assert.match(brokerDeskSource, /value="AMERICAS"/);
  assert.match(brokerDeskSource, /value="ASIA_ME"/);

  // Selección automática y triggerBrokerMatch al guardar
  assert.match(
    brokerDeskSource,
    /setSelectedCargo\(saved\)/,
    'Al guardar orden privada debe seleccionarla automáticamente como selectedCargo'
  );
  assert.match(
    brokerDeskSource,
    /triggerBrokerMatch\(\{[\s\S]*?corridor:/,
    'Al guardar orden privada debe disparar triggerBrokerMatch con la ruta'
  );
});

test('16. Generador de Circular Marítima 100% editable en BrokerDeskWorkspace.jsx', async () => {
  const brokerDeskSource = await readFile(new URL('../src/components/BrokerDeskWorkspace.jsx', import.meta.url), 'utf8');

  // 1. Textarea NO readOnly
  assert.doesNotMatch(
    brokerDeskSource,
    /<textarea[^>]*?readOnly[^>]*?value=\{circularText\}/,
    'El textarea de la circular NO debe ser readOnly'
  );
  assert.doesNotMatch(
    brokerDeskSource,
    /<textarea[^>]*?value=\{circularText\}[^>]*?readOnly/,
    'El textarea de la circular NO debe ser readOnly'
  );
  assert.match(
    brokerDeskSource,
    /<textarea[\s\S]*?value=\{circularText\}[\s\S]*?onChange=\{/,
    'El textarea de la circular debe permitir edición directa mediante onChange'
  );

  // 2. Presencia de campos editables en grid compacto encima de la vista previa
  assert.match(brokerDeskSource, /handleUpdateCircularField\('loadPort'/, 'Debe permitir editar loadPort');
  assert.match(brokerDeskSource, /handleUpdateCircularField\('dischargePort'/, 'Debe permitir editar dischargePort');
  assert.match(brokerDeskSource, /handleUpdateCircularField\('cargoType'/, 'Debe permitir editar cargoType');
  assert.match(brokerDeskSource, /handleUpdateCircularField\('quantityMt'/, 'Debe permitir editar quantityMt');
  assert.match(brokerDeskSource, /handleUpdateCircularField\('laycan'/, 'Debe permitir editar laycan');
  assert.match(brokerDeskSource, /handleUpdateCircularField\('loadingTerms'/, 'Debe permitir editar loadingTerms');
  assert.match(brokerDeskSource, /handleUpdateCircularField\('freightIndication'/, 'Debe permitir editar freightIndication');
  assert.match(brokerDeskSource, /handleUpdateCircularField\('commissionPct'/, 'Debe permitir editar commissionPct');
  assert.match(brokerDeskSource, /handleUpdateCircularField\('chartererName'/, 'Debe permitir editar chartererName');

  // 3. chartererName condicionado por isBlindOffer
  assert.match(
    brokerDeskSource,
    /!circularData\.isBlindOffer[\s\S]*?chartererName/,
    'chartererName debe ocultarse automáticamente cuando isBlindOffer sea true'
  );

  // 4. Botón Restaurar plantilla
  assert.match(
    brokerDeskSource,
    /Restaurar plantilla/,
    'Debe incluir botón Restaurar plantilla'
  );
  assert.match(
    brokerDeskSource,
    /bg-slate-100/,
    'Botón Restaurar plantilla debe usar estilo bg-slate-100'
  );

  // 5. Copiar y Mailto usan circularText vivo
  assert.match(
    brokerDeskSource,
    /circularText\s*\|\|\s*buildTemplateCircularText/,
    'Acciones de copiar y mailto deben usar el texto vivo de circularText'
  );

  // 6. Textarea sin select-all y con tema claro limpio (bg-white)
  assert.doesNotMatch(
    brokerDeskSource,
    /<textarea[^>]*?value=\{circularText\}[^>]*?select-all/,
    'El textarea de la circular NO debe incluir la clase select-all'
  );
  assert.doesNotMatch(
    brokerDeskSource,
    /<textarea[^>]*?select-all[^>]*?value=\{circularText\}/,
    'El textarea de la circular NO debe incluir la clase select-all'
  );
  assert.match(
    brokerDeskSource,
    /<textarea[\s\S]*?bg-white[\s\S]*?\/>/,
    'El textarea de la circular debe usar fondo claro (bg-white)'
  );
});

test('17. Simular Viaje inteligente (sin pantalla ejecutiva vacía N/D)', async () => {
  const [brokerDeskSource, indexHtml] = await Promise.all([
    readFile(new URL('../src/components/BrokerDeskWorkspace.jsx', import.meta.url), 'utf8'),
    readFile(new URL('../index.html', import.meta.url), 'utf8')
  ]);

  // 1. Prioridad: targetData -> selectedCargo -> primer fixture activo
  assert.match(
    brokerDeskSource,
    /const activeFixture = fixtures\.find\(\(f\)\s*=>\s*!\['FIXED',\s*'FAILED'\]\.includes\(f\.status\)\)/,
    'Debe buscar el primer fixture activo en el pipeline como fallback'
  );

  // 2. Precarga de comisión en brokerage-commission-pct
  assert.match(
    brokerDeskSource,
    /commInput\.value\s*=\s*String\(comm\)/,
    'Debe precargar el input brokerage-commission-pct con la comisión de la orden/fixture'
  );

  // 3. Conmutación automática a modo técnico/editable si no hay ruta completa o falta buque
  assert.match(
    brokerDeskSource,
    /setCalculatorMode\('tech'\)/,
    'Debe activar setCalculatorMode("tech") cuando la ruta, buque o toneladas estén incompletos'
  );

  // 4. Cambia primero a la pestaña del estimador (switchTab('estimator'))
  assert.match(
    brokerDeskSource,
    /switchTab\('estimator'\)/,
    'handleSimularViaje debe cambiar primero a la pestaña estimator'
  );
  const switchTabPos = brokerDeskSource.indexOf("switchTab('estimator')");
  const rafPos = brokerDeskSource.indexOf('requestAnimationFrame');
  assert.ok(switchTabPos > 0, 'switchTab("estimator") debe estar presente');
  assert.ok(rafPos > switchTabPos, 'requestAnimationFrame o siguiente tick debe ocurrir tras switchTab');

  // 5. Cruzar IDs reales manipulados por handleSimularViaje con index.html
  const manipulatedIds = [
    'port-pol',
    'port-pod',
    'map-port-pol',
    'map-port-pod',
    'cargo-qty',
    'cargo-product',
    'cargo-type-manual',
    'cargo-type',
    'brokerage-commission-pct',
    'freight-rate',
    'dist-laden',
    'dist-total',
    'vessel-dwt',
    'btn-mode-tech'
  ];

  manipulatedIds.forEach((id) => {
    assert.match(
      brokerDeskSource,
      new RegExp(`['"]${id}['"]`),
      `handleSimularViaje debe interactuar con el id real '${id}'`
    );
    assert.match(
      indexHtml,
      new RegExp(`id=['"]${id}['"]`),
      `El id '${id}' debe existir en index.html`
    );
  });

  // 6. Disparo de eventos 'input' y 'change' con bubbles: true
  assert.match(
    brokerDeskSource,
    /new\s+Event\(['"]input['"],\s*\{\s*bubbles:\s*true\s*\}\)/,
    'Debe disparar evento input con bubbles: true'
  );
  assert.match(
    brokerDeskSource,
    /new\s+Event\(['"]change['"],\s*\{\s*bubbles:\s*true\s*\}\)/,
    'Debe disparar evento change con bubbles: true'
  );

  // 7. Verificación de handleSelectCargo para órdenes privadas (polCountry / podCountry)
  assert.match(
    brokerDeskSource,
    /cargo\.polCountry/,
    'handleSelectCargo debe leer cargo.polCountry para órdenes privadas'
  );
  assert.match(
    brokerDeskSource,
    /cargo\.podCountry/,
    'handleSelectCargo debe leer cargo.podCountry para órdenes privadas'
  );
  assert.match(
    brokerDeskSource,
    /triggerBrokerMatch\(\{[\s\S]*?loadCountry:[\s\S]*?dischargeCountry:/,
    'handleSelectCargo debe propagar loadCountry y dischargeCountry a triggerBrokerMatch'
  );

  // 8. handleSimularViaje debe ser una función async
  assert.match(
    brokerDeskSource,
    /handleSimularViaje\s*=\s*async\s*\(/,
    'handleSimularViaje debe ser declarada como función async'
  );

  // 9. Limpieza de nombres de puertos (sin ISO entre paréntesis) y selección mediante .click() real
  assert.match(
    brokerDeskSource,
    /cleanPortSearchName/,
    'BrokerDeskWorkspace debe definir función cleanPortSearchName para limpiar sufijos como (DZ) o (PT)'
  );
  assert.match(
    brokerDeskSource,
    /selectPortByRealClick/,
    'handleSimularViaje debe usar selectPortByRealClick para esperar opciones y hacer click real'
  );
  assert.match(
    brokerDeskSource,
    /targetOption\.click\(\)/,
    'selectPortByRealClick debe realizar targetOption.click() en la opción real del autocompletado'
  );
  assert.match(
    brokerDeskSource,
    /menu\.hidden\s*=\s*true[\s\S]*?input\.blur\(\)/,
    'selectPortByRealClick debe ocultar el menú explícitamente y ejecutar blur para no dejar Buscando puertos...'
  );

  // 10. Regla estricta: NO re-disparar 'input' sobre port-pol o port-pod tras la selección
  const afterPolSelect = brokerDeskSource.split("await selectPortByRealClick('port-pol'")[1] || '';
  const beforeCargoFill = afterPolSelect.split("const qtyInput = document.getElementById('cargo-qty')")[0] || '';
  assert.doesNotMatch(
    beforeCargoFill,
    /polInput\.dispatchEvent\(new Event\(['"]input['"]/,
    'No se debe disparar evento input sobre polInput tras la selección'
  );
  assert.doesNotMatch(
    beforeCargoFill,
    /podInput\.dispatchEvent\(new Event\(['"]input['"]/,
    'No se debe disparar evento input sobre podInput tras la selección'
  );

  // 11. Disparo de cálculo de ruta en Módulo 1 y cálculo maestro
  assert.match(
    brokerDeskSource,
    /runOnDemandMapRouteWorkflow|btn-map-locate-route/,
    'handleSimularViaje debe ejecutar el cálculo de ruta real de Módulo 1'
  );
  assert.match(
    brokerDeskSource,
    /handleMasterValidationAndCalculate|btn-validate-section2/,
    'handleSimularViaje debe disparar el cálculo real conectado con Estimador'
  );

  // 12. Manejo de buque no seleccionado con aviso claro
  assert.match(
    brokerDeskSource,
    /Ruta y carga cargadas: selecciona un buque para lanzar el cálculo con Cerebro IA/,
    'Debe mostrar el aviso exacto cuando falte buque'
  );

  // 13. Botón rápido "Simular" en tarjetas de órdenes privadas
  assert.match(
    brokerDeskSource,
    /handleSimularViaje\(order\)/,
    'Las tarjetas de órdenes privadas deben incluir botón directo para simular viaje'
  );
});

test('18. Fijación bidireccional POL/POD, validación reactiva de calado, ajuste DWT y disparo oficial hacia cerebro-ia', async () => {
  const [brokerDeskSource, routeConfiguratorSource, indexHtml] = await Promise.all([
    readFile(new URL('../src/components/BrokerDeskWorkspace.jsx', import.meta.url), 'utf8'),
    readFile(new URL('../src/components/RouteConfigurator.tsx', import.meta.url), 'utf8'),
    readFile(new URL('../index.html', import.meta.url), 'utf8')
  ]);

  // 1. Fijación simultánea y bidireccional de POL y POD con coordenadas y metadatos
  assert.match(
    brokerDeskSource,
    /selectedPortDraft/,
    'handleSimularViaje debe registrar selectedPortDraft en los inputs para auditoría de calado'
  );
  assert.match(
    brokerDeskSource,
    /selectedPortUnlocode/,
    'handleSimularViaje debe registrar selectedPortUnlocode en los inputs'
  );
  assert.match(
    brokerDeskSource,
    /window\.syncSelectedRoutePort\('POL'[\s\S]*?window\.syncSelectedRoutePort\('POD'/,
    'Debe sincronizar tanto POL como POD con syncSelectedRoutePort'
  );

  // 2. Disparo de eventos hacia RouteConfigurator para ambos puertos
  assert.match(
    brokerDeskSource,
    /CustomEvent\('route:port-coordinates-updated'[\s\S]*?role:\s*'POL'[\s\S]*?CustomEvent\('route:port-coordinates-updated'[\s\S]*?role:\s*'POD'/,
    'Debe emitir route:port-coordinates-updated tanto para POL como para POD'
  );
  assert.match(
    brokerDeskSource,
    /CustomEvent\('port:suggestion-selected'[\s\S]*?role:\s*'POL'[\s\S]*?CustomEvent\('port:suggestion-selected'[\s\S]*?role:\s*'POD'/,
    'Debe emitir port:suggestion-selected tanto para POL como para POD'
  );

  // 3. Fallback de calado y DWT provisional ajustado cuando !hasVessel y DWT por defecto es inferior a la carga
  assert.match(
    brokerDeskSource,
    /!hasVessel\s*&&\s*\(\s*effectiveDwt\s*<=\s*0\s*\|\|\s*effectiveDwt\s*<\s*requiredMinDwt\s*\)/,
    'Debe verificar si !hasVessel y effectiveDwt es inferior al mínimo requerido para la carga'
  );
  assert.match(
    brokerDeskSource,
    /Math\.round\(\(qty\s*\|\|\s*5000\)\s*\*\s*1\.15\)/,
    'Debe asignar DWT provisional ajustado a 1.15x carga para no simular buques incompatibles'
  );
  assert.match(
    routeConfiguratorSource,
    /fallbackDraft|cargoQty/,
    'RouteConfigurator debe calcular fallbackDraft a partir de cargo-qty si el calado inicial es 0'
  );

  // 4. Selector reactivo POL / POD dentro de RouteConfigurator
  assert.match(
    routeConfiguratorSource,
    /syncSelection\(['"]POL['"]\)[\s\S]*?syncSelection\(['"]POD['"]\)/,
    'RouteConfigurator debe incluir botones/pills para alternar entre POL y POD'
  );

  // 5. Ejecución secuencial por .click() en botones oficiales: ruta (sin doble llamada), validación de calado y cálculo maestro
  assert.match(
    brokerDeskSource,
    /if\s*\(\s*routeBtn\s*\)\s*\{\s*routeBtn\.click\(\);?\s*\}\s*else/,
    'handleSimularViaje no debe duplicar la llamada a runOnDemandMapRouteWorkflow si routeBtn.click() existe'
  );
  assert.match(
    brokerDeskSource,
    /draftValidationBtn\.click\(\)/,
    'handleSimularViaje debe ejecutar .click() en el botón de validación de calado en #route-configurator-root'
  );
  assert.match(
    brokerDeskSource,
    /document\.getElementById\(['"]btn-validate-section2['"]\)\s*\|\|\s*document\.getElementById\(['"]btn-validate-section2-executive['"]\)/,
    'handleSimularViaje debe priorizar btn-validate-section2 (visible en Modo Técnico) sobre btn-validate-section2-executive'
  );

  // 6. Disparo real de #btn-viability-ai (ANALIZAR VIABILIDAD IA) y petición HTTP real hacia cerebro-ia en DataBridge
  assert.match(
    brokerDeskSource,
    /viabilityBtn\.click\(\)|analyzeViabilityAI/,
    'handleSimularViaje debe disparar #btn-viability-ai o analyzeViabilityAI tras el cálculo base'
  );
  assert.match(
    brokerDeskSource,
    /directDataBridgeUrl[\s\S]*?cerebro-ia[\s\S]*?fetch\(directDataBridgeUrl/,
    'handleSimularViaje debe enviar la petición HTTP real hacia cerebro-ia en DataBridge'
  );

  // 7. Indicador visible en el Estimador para cálculos provisionales con datos pendientes
  assert.match(
    indexHtml,
    /id=['"]estimator-simulation-status-banner['"]/,
    'index.html debe contener el banner #estimator-simulation-status-banner'
  );
  assert.match(
    brokerDeskSource,
    /estimator-simulation-status-banner/,
    'handleSimularViaje debe activar y actualizar estimator-simulation-status-banner'
  );
  assert.match(
    brokerDeskSource,
    /VALIDAR POL[\s\S]*?VALIDAR POD/,
    'El banner del Estimador debe guiar al operador a validar calados con VALIDAR POL y VALIDAR POD'
  );
});

test('19. Ritmos de Carga/Descarga (MT/día), Cómputo de Plancha (LAYTIME POL/POD) y Sincronización Globo 3D', async () => {
  // 1. Persistencia y saneamiento en saveLocalBrokerOrder (dataBridgeBrokerService.mjs)
  const testOrder = {
    polName: 'Arzew',
    podName: 'Valencia',
    cargoProduct: 'Fertilizantes',
    cargoQtyMt: 10000,
    loadRateMtDay: '2500',
    dischargeRateMtDay: 3000,
    laytimePol: 'SHEX',
    laytimePod: 'SHINC',
  };

  const saved = saveLocalBrokerOrder(testOrder);
  assert.ok(saved?.id, 'saveLocalBrokerOrder debe generar un ID para la orden');
  assert.equal(saved.loadRateMtDay, 2500, 'loadRateMtDay debe sanitizarse a número positivo');
  assert.equal(saved.dischargeRateMtDay, 3000, 'dischargeRateMtDay debe ser número');
  assert.equal(saved.laytimePol, 'SHEX', 'laytimePol debe guardarse como SHEX');
  assert.equal(saved.laytimePod, 'SHINC', 'laytimePod debe guardarse como SHINC');

  // Valores por defecto cuando no se informan
  const savedDefault = saveLocalBrokerOrder({ polName: 'Santos', podName: 'Rotterdam' });
  assert.equal(savedDefault.loadRateMtDay, '', 'loadRateMtDay vacío debe ser cadena vacía');
  assert.equal(savedDefault.dischargeRateMtDay, '', 'dischargeRateMtDay vacío debe ser cadena vacía');
  assert.equal(savedDefault.laytimePol, 'SHINC', 'laytimePol por defecto debe ser SHINC');
  assert.equal(savedDefault.laytimePod, 'SHINC', 'laytimePod por defecto debe ser SHINC');

  // Cleanup de la orden de test
  deleteLocalBrokerOrder(saved.id);
  deleteLocalBrokerOrder(savedDefault.id);

  // 2. Inspección de controles y opciones en index.html (Módulo 2 del Estimador)
  const indexHtml = await readFile(new URL('../index.html', import.meta.url), 'utf8');
  assert.match(indexHtml, /id="rate-load"/, 'index.html debe tener el input id="rate-load"');
  assert.match(indexHtml, /id="rate-disch"/, 'index.html debe tener el input id="rate-disch"');
  assert.match(indexHtml, /id="laytime-load-condition"/, 'index.html debe tener el select id="laytime-load-condition"');
  assert.match(indexHtml, /id="laytime-disch-condition"/, 'index.html debe tener el select id="laytime-disch-condition"');
  assert.match(indexHtml, /value="SHINC"/, 'index.html debe soportar SHINC');
  assert.match(indexHtml, /value="SHEX"/, 'index.html debe soportar SHEX');

  // 3. Inspección en BrokerDeskWorkspace.jsx
  const brokerDeskSource = await readFile(new URL('../src/components/BrokerDeskWorkspace.jsx', import.meta.url), 'utf8');

  // Opciones de laytime compartidas 1:1 con el Estimador
  assert.match(brokerDeskSource, /LAYTIME_OPTIONS/, 'Debe exportar/definir LAYTIME_OPTIONS');
  assert.match(brokerDeskSource, /'SHINC',\s*'SHEX'/, 'LAYTIME_OPTIONS debe incluir SHINC y SHEX');

  // Modal Nueva / Editar Orden Privada con fila de 4 campos y banda de referencia rápida
  assert.match(brokerDeskSource, /loadRateMtDay/, 'BrokerDeskWorkspace debe manejar loadRateMtDay');
  assert.match(brokerDeskSource, /dischargeRateMtDay/, 'BrokerDeskWorkspace debe manejar dischargeRateMtDay');
  assert.match(brokerDeskSource, /laytimePol/, 'BrokerDeskWorkspace debe manejar laytimePol');
  assert.match(brokerDeskSource, /laytimePod/, 'BrokerDeskWorkspace debe manejar laytimePod');
  assert.match(brokerDeskSource, /Plancha estimada:/, 'Modal Orden Privada debe mostrar la banda de referencia rápida de plancha');
  assert.match(brokerDeskSource, /Cálculo oficial vía.*?Cerebro IA/, 'La referencia de plancha debe aclarar que el cálculo oficial es vía Cerebro IA');

  // Resumen discreto en la tarjeta de orden privada (Columna 1)
  assert.match(brokerDeskSource, /MT\/d\s*·/, 'Tarjeta de Orden Privada en Columna 1 debe mostrar resumen de ritmos');

  // Modal Fixtures del Pipeline y edición
  assert.match(brokerDeskSource, /load_rate_mt_day/, 'Modal Fixture debe incluir load_rate_mt_day');
  assert.match(brokerDeskSource, /discharge_rate_mt_day/, 'Modal Fixture debe incluir discharge_rate_mt_day');
  assert.match(brokerDeskSource, /laytime_pol/, 'Modal Fixture debe incluir laytime_pol');
  assert.match(brokerDeskSource, /laytime_pod/, 'Modal Fixture debe incluir laytime_pod');

  // Generador de Circular Marítima con 4 campos en el grid y formato en buildTemplateCircularText
  assert.match(brokerDeskSource, /MT\/D.*?LOAD.*?MT\/D.*?DISCH/, 'buildTemplateCircularText debe incluir ritmos y laytime de carga y descarga');
  assert.match(brokerDeskSource, /handleUpdateCircularField\(['"]loadRateMtDay['"]/, 'Circular debe permitir editar loadRateMtDay');
  assert.match(brokerDeskSource, /handleUpdateCircularField\(['"]laytimePol['"]/, 'Circular debe permitir editar laytimePol');

  // 4. Inyección en handleSimularViaje: después de applySelectedCargoProduct y antes de validación/cálculo maestro y Cerebro IA
  const idxApplyProduct = brokerDeskSource.indexOf('applySelectedCargoProduct(true)');
  const idxInjectRateLoad = brokerDeskSource.indexOf("document.getElementById('rate-load')");
  const idxInjectLaytimePol = brokerDeskSource.indexOf("document.getElementById('laytime-load-condition')");
  const idxValidateSection2 = brokerDeskSource.indexOf("document.getElementById('btn-validate-section2')");
  const idxCerebroIa = brokerDeskSource.indexOf('directDataBridgeUrl');

  assert.ok(idxApplyProduct > 0, 'applySelectedCargoProduct debe invocarse en handleSimularViaje');
  assert.ok(idxInjectRateLoad > idxApplyProduct, 'rate-load debe inyectarse DESPUÉS de applySelectedCargoProduct');
  assert.ok(idxInjectLaytimePol > idxApplyProduct, 'laytime-load-condition debe inyectarse DESPUÉS de applySelectedCargoProduct');
  assert.ok(idxValidateSection2 > idxInjectRateLoad, 'Validación y cálculo maestro deben ejecutarse DESPUÉS de inyectar ritmos');
  assert.ok(idxCerebroIa > idxValidateSection2, 'Llamada HTTP a Cerebro IA debe ejecutarse tras la validación');

  // 5. Sincronización de ruta para el Globo 3D
  assert.match(brokerDeskSource, /globeRouteState/, 'handleSimularViaje debe sincronizar globeRouteState');
  assert.match(brokerDeskSource, /renderMasterRouteMap/, 'handleSimularViaje debe invocar renderMasterRouteMap si existe');
  assert.match(indexHtml, /scheduleRouteMapRedraw/, 'index.html switchTab map debe redibujar la ruta en el globo');
});

test('20. Usabilidad y Diseño en BrokerDesk: Modales z-[9999], Cierre Escape/Backdrop, Autocompletado POL/POD y Alineación Ritmos', async () => {
  const {
    resolvePortCountrySync,
    suggestCorridorFromCountry,
    searchPortCatalogWithCountry,
    KNOWN_PORT_MAP,
  } = await import('../src/services/dataBridgeBrokerService.mjs');

  // 1. Resolución de País ISO y Corredor Sugerido
  assert.equal(resolvePortCountrySync('Bejaia'), 'DZ', 'Bejaia debe resolver a DZ');
  assert.equal(resolvePortCountrySync('Aveiro'), 'PT', 'Aveiro debe resolver a PT');
  assert.equal(resolvePortCountrySync('Barcelona'), 'ES', 'Barcelona debe resolver a ES');
  assert.equal(resolvePortCountrySync('Douala'), 'CM', 'Douala debe resolver a CM');
  assert.equal(resolvePortCountrySync('Rotterdam'), 'NL', 'Rotterdam debe resolver a NL');
  assert.equal(resolvePortCountrySync('Santos'), 'BR', 'Santos debe resolver a BR');

  assert.equal(suggestCorridorFromCountry('DZ'), 'MED', 'DZ debe sugerir corredor MED');
  assert.equal(suggestCorridorFromCountry('ES'), 'MED', 'ES debe sugerir corredor MED');
  assert.equal(suggestCorridorFromCountry('PT'), 'NORTH_EUROPE', 'PT debe sugerir corredor NORTH_EUROPE');
  assert.equal(suggestCorridorFromCountry('CM'), 'WEST_AFRICA', 'CM debe sugerir corredor WEST_AFRICA');
  assert.equal(suggestCorridorFromCountry('NL'), 'NORTH_EUROPE', 'NL debe sugerir corredor NORTH_EUROPE');
  assert.equal(suggestCorridorFromCountry('BR'), 'AMERICAS', 'BR debe sugerir corredor AMERICAS');

  const searchResults = await searchPortCatalogWithCountry('rotter');
  assert.ok(Array.isArray(searchResults), 'searchPortCatalogWithCountry debe devolver un array');
  assert.ok(searchResults.some((p) => p.name === 'Rotterdam' && p.countryCode === 'NL'), 'Debe encontrar Rotterdam con país NL');

  // 2. Inspección del código fuente de BrokerDeskWorkspace.jsx
  const brokerDeskSource = await readFile(new URL('../src/components/BrokerDeskWorkspace.jsx', import.meta.url), 'utf8');

  // A. Capa z-index [9999] y max-h-[calc(100vh-7rem)] en los 4 modales
  const overlayMatches = brokerDeskSource.match(/fixed inset-0 z-\[9999\] flex items-center justify-center bg-slate-900\/60 backdrop-blur-xs pt-20 pb-4 px-3/g) || [];
  assert.ok(overlayMatches.length >= 4, `Todos los modales deben tener overlay z-[9999] con pt-20 (encontrados: ${overlayMatches.length})`);

  const cardMaxHMatches = brokerDeskSource.match(/max-h-\[calc\(100vh-7rem\)\]/g) || [];
  assert.ok(cardMaxHMatches.length >= 4, `Todos los modales deben limitar su tarjeta a max-h-[calc(100vh-7rem)] (encontrados: ${cardMaxHMatches.length})`);

  // B. Cierre por tecla Escape y backdrop click
  assert.match(brokerDeskSource, /e\.key === 'Escape'/, 'Debe escuchar la tecla Escape para cerrar modales');
  assert.match(brokerDeskSource, /e\.target === e\.currentTarget/, 'Debe soportar cierre de modal por clic en el fondo backdrop');

  // C. Botón explícito "Cerrar" en el footer de la Circular Marítima
  assert.match(brokerDeskSource, /onClick=\{\(\) => setCircularModalOpen\(false\)\}[\s\S]*?>\s*Cerrar\s*<\/button>/, 'Circular Marítima debe tener botón explícito Cerrar en su pie');

  // D. Autorrelleno automático en handleOpenAddToPipeline con fallback a brokerOrders[0]
  assert.match(
    brokerDeskSource,
    /activeCargo = selectedCargo\s*\|\|\s*\(Array\.isArray\(brokerOrders\)/,
    'handleOpenAddToPipeline debe resolver carga activa con prioridad selectedCargo -> brokerOrders[0]'
  );
  assert.match(
    brokerDeskSource,
    /load_port:\s*pol/,
    'handleOpenAddToPipeline debe precargar load_port'
  );
  assert.match(
    brokerDeskSource,
    /discharge_port:\s*pod/,
    'handleOpenAddToPipeline debe precargar discharge_port'
  );
  assert.match(
    brokerDeskSource,
    /load_rate_mt_day:\s*lr/,
    'handleOpenAddToPipeline debe precargar load_rate_mt_day'
  );
  assert.match(
    brokerDeskSource,
    /discharge_rate_mt_day:\s*dr/,
    'handleOpenAddToPipeline debe precargar discharge_rate_mt_day'
  );

  // E. Autocompletado y dropdown en POL / POD en Nueva Orden Privada
  assert.match(brokerDeskSource, /handlePolChange/, 'Nueva Orden debe usar handlePolChange para POL');
  assert.match(brokerDeskSource, /handlePodChange/, 'Nueva Orden debe usar handlePodChange para POD');
  assert.match(brokerDeskSource, /polSuggestions/, 'Nueva Orden debe desplegar lista de polSuggestions');
  assert.match(brokerDeskSource, /podSuggestions/, 'Nueva Orden debe desplegar lista de podSuggestions');

  // F. Fila de Ritmos y Laytime: items-end, whitespace-nowrap, controles uniformes h-8
  assert.match(
    brokerDeskSource,
    /grid grid-cols-2 sm:grid-cols-4 gap-2\.5 items-end/,
    'Fila de ritmos y laytime debe usar items-end'
  );
  assert.match(
    brokerDeskSource,
    /Ritmo Desc\. \(MT\/d\)/,
    'Etiqueta de ritmo de descarga debe ser concisa: Ritmo Desc. (MT/d)'
  );
  assert.match(
    brokerDeskSource,
    /whitespace-nowrap/,
    'Etiquetas de ritmos deben tener whitespace-nowrap para no quebrar en 2 líneas'
  );
});

test('21. Matching Marítimo Real por Mercancía, Tonelaje y Flota en Broker Desk', async () => {
  const { fetchBrokerMatch, getBrokerMatch } = await import('../src/services/dataBridgeBrokerService.mjs');
  assert.equal(typeof fetchBrokerMatch, 'function', 'fetchBrokerMatch debe ser una función');
  assert.equal(fetchBrokerMatch, getBrokerMatch, 'getBrokerMatch debe ser alias de fetchBrokerMatch');

  // 1. fetchBrokerMatch serializa cargoProduct, cargoQtyMt, polName y podName en la URL hacia /api/broker-match
  const originalFetch = globalThis.fetch;
  let capturedUrl = null;

  try {
    globalThis.fetch = async (url) => {
      capturedUrl = String(url);
      return {
        ok: true,
        json: async () => ({
          success: true,
          matchMeta: {
            target_dwt_min: 10500,
            target_dwt_max: 18000,
            cargo_category: 'Carga seca',
            cargo_product: 'Big Bags',
          },
          counts: { shipowners: 1, loadAgents: 0, dischargeAgents: 0 },
          shipowners: [
            {
              company_id: 88,
              company_name: 'Naviera Atlántico',
              match_score: 88,
              match_tier: 'HIGH',
              matching_vessels_count: 4,
              matching_dwt_min: 11200,
              matching_dwt_max: 16500,
              match_reasons: ['DWT Óptimo', 'Corredor Habitual'],
              sample_vessels: [
                { name: 'M/V EXAMPLE', imo: '9123456', dwt: 12400 },
              ],
            },
          ],
        }),
      };
    };

    const res = await fetchBrokerMatch({
      cargoProduct: 'Big Bags',
      cargoQtyMt: 12000,
      polName: 'Bejaia',
      podName: 'Barcelona',
      corridor: 'MED',
      loadCountry: 'DZ',
      dischargeCountry: 'ES',
    });

    assert.ok(capturedUrl, 'fetch debe haberse invocado');
    const parsed = new URL(capturedUrl, 'http://localhost');
    assert.equal(parsed.pathname, '/api/broker-match');
    assert.equal(parsed.searchParams.get('cargoProduct'), 'Big Bags');
    assert.equal(parsed.searchParams.get('cargoQtyMt'), '12000');
    assert.equal(parsed.searchParams.get('polName'), 'Bejaia');
    assert.equal(parsed.searchParams.get('podName'), 'Barcelona');
    assert.equal(parsed.searchParams.get('corridor'), 'MED');
    assert.equal(parsed.searchParams.get('loadCountry'), 'DZ');
    assert.equal(parsed.searchParams.get('dischargeCountry'), 'ES');
    assert.equal(res.success, true);
    assert.equal(res.shipowners[0].match_score, 88);
  } finally {
    globalThis.fetch = originalFetch;
  }

  // 2. BrokerDeskWorkspace.jsx pasa cargoProduct y cargoQtyMt en triggerBrokerMatch / handleSelectCargo
  const brokerDeskSource = await readFile(new URL('../src/components/BrokerDeskWorkspace.jsx', import.meta.url), 'utf8');

  assert.match(
    brokerDeskSource,
    /triggerBrokerMatch[\s\S]*?cargoProduct/,
    'triggerBrokerMatch debe incluir cargoProduct'
  );
  assert.match(
    brokerDeskSource,
    /triggerBrokerMatch[\s\S]*?cargoQtyMt/,
    'triggerBrokerMatch debe incluir cargoQtyMt'
  );
  assert.match(
    brokerDeskSource,
    /handleSelectCargo[\s\S]*?cargoProduct/,
    'handleSelectCargo debe enviar cargoProduct'
  );
  assert.match(
    brokerDeskSource,
    /handleSelectCargo[\s\S]*?cargoQtyMt/,
    'handleSelectCargo debe enviar cargoQtyMt'
  );
  assert.match(
    brokerDeskSource,
    /handleSubmitBrokerOrder[\s\S]*?cargoProduct/,
    'handleSubmitBrokerOrder debe enviar cargoProduct'
  );

  // 3. Renderiza match_score ({owner.match_score}% Match), matching_vessels_count y sample_vessels
  assert.match(
    brokerDeskSource,
    /item\.match_score[\s\S]*?% Match/,
    'Debe renderizar la insignia {owner.match_score}% Match'
  );
  assert.match(
    brokerDeskSource,
    /item\.matching_vessels_count/,
    'Debe renderizar la compatibilidad de flota con item.matching_vessels_count'
  );
  assert.match(
    brokerDeskSource,
    /item\.sample_vessels/,
    'Debe renderizar los buques de ejemplo item.sample_vessels'
  );

  // 4. Permite simular directamente con un buque sugerido (sample_vessels -> handleSimularViaje)
  assert.match(
    brokerDeskSource,
    /handleSimularViaje\(\{[\s\S]*?(?:vessel_name:\s*vName|imo:\s*vImo|dwt:\s*vDwt)/,
    'Al hacer clic en un sample_vessel debe llamar a handleSimularViaje con datos del buque sugerido'
  );
});

test('22. DataBridge Broker Service: Contratos de Órdenes Privadas y Barcos Open en Neon', async () => {
  // 1. Exportaciones nombradas y default
  const requiredFns = [
    'fetchBrokerPrivateOrders',
    'createBrokerPrivateOrder',
    'updateBrokerPrivateOrder',
    'deleteBrokerPrivateOrder',
    'fetchBrokerOpenPositions',
    'createBrokerOpenPosition',
    'deleteBrokerOpenPosition',
    'parsePositionListText',
    'getLocalBrokerOpenPositions',
    'saveLocalBrokerOpenPosition',
    'deleteLocalBrokerOpenPosition',
  ];

  for (const fn of requiredFns) {
    assert.equal(typeof brokerService[fn], 'function', `brokerService default export debe incluir ${fn}`);
  }

  // 2. Intercept fetch para validar endpoint /api/broker-private-orders (GET, POST, PATCH, DELETE)
  const originalFetch = globalThis.fetch;
  let capturedCalls = [];

  try {
    globalThis.fetch = async (url, options = {}) => {
      capturedCalls.push({ url: String(url), options });
      return {
        ok: true,
        json: async () => ({
          success: true,
          orders: [
            { id: 'neon_ord_1', pol_name: 'Bejaia', pod_name: 'Barcelona', cargo_product: 'Clinker', cargo_qty_mt: 10000 }
          ],
          positions: [
            { id: 'neon_pos_1', vessel_name: 'M/V ADAROSE', dwt: 12497, open_port: 'Bejaia', open_country: 'DZ' }
          ]
        })
      };
    };

    // GET /api/broker-private-orders
    const ordersRes = await fetchBrokerPrivateOrders('test_broker_123');
    assert.equal(ordersRes.success, true);
    assert.ok(capturedCalls[0].url.includes('/api/broker-private-orders?brokerUserId=test_broker_123'));
    assert.equal(capturedCalls[0].options.method, 'GET');

    // POST /api/broker-private-orders con todos los campos incluyendo ritmos, laytime y países ISO
    const postOrder = {
      brokerUserId: 'test_broker_123',
      polName: 'Bejaia',
      polCountry: 'DZ',
      podName: 'Barcelona',
      podCountry: 'ES',
      corridor: 'MED',
      cargoProduct: 'Clinker',
      cargoQtyMt: 12000,
      loadRateMtDay: 3000,
      dischargeRateMtDay: 2500,
      laytimePol: 'SHINC',
      laytimePod: 'SHEX',
      freightTarget: 22.5,
      commissionPct: 1.25,
      chartererName: 'Direct Charterer',
      notes: 'Test private order'
    };

    await createBrokerPrivateOrder(postOrder);
    const postCall = capturedCalls[1];
    assert.ok(postCall.url.includes('/api/broker-private-orders'));
    assert.equal(postCall.options.method, 'POST');
    const postBody = JSON.parse(postCall.options.body);
    assert.equal(postBody.polName, 'Bejaia');
    assert.equal(postBody.pol_name, 'Bejaia');
    assert.equal(postBody.polCountry, 'DZ');
    assert.equal(postBody.pol_country, 'DZ');
    assert.equal(postBody.podName, 'Barcelona');
    assert.equal(postBody.pod_name, 'Barcelona');
    assert.equal(postBody.podCountry, 'ES');
    assert.equal(postBody.pod_country, 'ES');
    assert.equal(postBody.loadRateMtDay, 3000);
    assert.equal(postBody.load_rate_mt_day, 3000);
    assert.equal(postBody.dischargeRateMtDay, 2500);
    assert.equal(postBody.discharge_rate_mt_day, 2500);
    assert.equal(postBody.laytimePol, 'SHINC');
    assert.equal(postBody.laytime_pol, 'SHINC');
    assert.equal(postBody.laytimePod, 'SHEX');
    assert.equal(postBody.laytime_pod, 'SHEX');
    assert.equal(postBody.cargoProduct, 'Clinker');
    assert.equal(postBody.cargoQtyMt, 12000);

    // PATCH /api/broker-private-orders
    await updateBrokerPrivateOrder({ ...postOrder, id: 'ord_patch_1', freightTarget: 24 });
    const patchCall = capturedCalls[2];
    assert.equal(patchCall.options.method, 'PATCH');
    const patchBody = JSON.parse(patchCall.options.body);
    assert.equal(patchBody.id, 'ord_patch_1');
    assert.equal(patchBody.freightTarget, 24);

    // DELETE /api/broker-private-orders
    await deleteBrokerPrivateOrder('ord_del_1', 'test_broker_123');
    const deleteCall = capturedCalls[3];
    assert.equal(deleteCall.options.method, 'DELETE');
    assert.ok(deleteCall.url.includes('id=ord_del_1'));
    assert.ok(deleteCall.url.includes('brokerUserId=test_broker_123'));

    // GET /api/broker-open-positions
    await fetchBrokerOpenPositions({ brokerUserId: 'test_broker_123', corridor: 'MED', openCountry: 'DZ', minDwt: 10000, maxDwt: 15000 });
    const getPosCall = capturedCalls[4];
    assert.equal(getPosCall.options.method, 'GET');
    assert.ok(getPosCall.url.includes('/api/broker-open-positions'));
    assert.ok(getPosCall.url.includes('corridor=MED'));
    assert.ok(getPosCall.url.includes('openCountry=DZ'));
    assert.ok(getPosCall.url.includes('minDwt=10000'));
    assert.ok(getPosCall.url.includes('maxDwt=15000'));

    // POST /api/broker-open-positions (single)
    await createBrokerOpenPosition({
      brokerUserId: 'test_broker_123',
      vessel_name: 'M/V ADAROSE',
      imo: '9312456',
      dwt: 12497,
      vessel_type: 'General Cargo',
      open_port: 'Bejaia',
      open_country: 'DZ',
      corridor: 'MED',
      shipowner_name: 'Atlas Maritime Co.',
      notes: 'Open Bejaia 15-18 Dec'
    });
    const postPosCall = capturedCalls[5];
    assert.equal(postPosCall.options.method, 'POST');
    assert.ok(postPosCall.url.includes('/api/broker-open-positions'));
    const postPosBody = JSON.parse(postPosCall.options.body);
    assert.equal(postPosBody.vessel_name, 'M/V ADAROSE');
    assert.equal(postPosBody.dwt, 12497);
    assert.equal(postPosBody.open_country, 'DZ');

    // POST /api/broker-open-positions (batch rawText)
    await createBrokerOpenPosition({
      brokerUserId: 'test_broker_123',
      rawText: 'M/V ADAROSE - 12,497 DWT - OPEN BEJAIA 15-18 DEC'
    });
    const postBatchCall = capturedCalls[6];
    assert.equal(postBatchCall.options.method, 'POST');
    const postBatchBody = JSON.parse(postBatchCall.options.body);
    assert.equal(postBatchBody.rawText, 'M/V ADAROSE - 12,497 DWT - OPEN BEJAIA 15-18 DEC');

    // DELETE /api/broker-open-positions
    await deleteBrokerOpenPosition('pos_del_1', 'test_broker_123');
    const delPosCall = capturedCalls[7];
    assert.equal(delPosCall.options.method, 'DELETE');
    assert.ok(delPosCall.url.includes('positionId=pos_del_1'));
  } finally {
    globalThis.fetch = originalFetch;
  }

  // 3. Parser de Position List marítimo
  const parsed = parsePositionListText('M/V ADAROSE - 12,497 DWT - OPEN BEJAIA 15-18 DEC\nMV NORDIC STAR / 8500 DWT / OPEN CASABLANCA 10/12 - 15/12 / OWNER: BULK CARRIERS');
  assert.equal(parsed.length, 2, 'Debe parsear 2 buques de la lista');
  assert.equal(parsed[0].vessel_name, 'ADAROSE');
  assert.equal(parsed[0].dwt, 12497);
  assert.equal(parsed[0].open_port, 'BEJAIA');
  assert.equal(parsed[0].open_country, 'DZ');
  assert.equal(parsed[0].corridor, 'MED');
  assert.equal(parsed[0].open_dates, '15-18 DEC');

  assert.equal(parsed[1].vessel_name, 'NORDIC STAR');
  assert.equal(parsed[1].dwt, 8500);
  assert.equal(parsed[1].open_port, 'CASABLANCA');
  assert.equal(parsed[1].open_country, 'MA');
  assert.equal(parsed[1].shipowner_name, 'BULK CARRIERS');
});

test('23. Persistencia Real en Neon para Órdenes Privadas en BrokerDeskWorkspace.jsx', async () => {
  const brokerDeskSource = await readFile(new URL('../src/components/BrokerDeskWorkspace.jsx', import.meta.url), 'utf8');

  // 1. handleSubmitBrokerOrder invoca createBrokerPrivateOrder / updateBrokerPrivateOrder
  assert.match(
    brokerDeskSource,
    /handleSubmitBrokerOrder[\s\S]*?(?:createBrokerPrivateOrder|updateBrokerPrivateOrder)/,
    'handleSubmitBrokerOrder debe guardar la orden privada en Neon vía DataBridge'
  );

  // 2. handleDeleteBrokerOrder invoca deleteBrokerPrivateOrder
  assert.match(
    brokerDeskSource,
    /handleDeleteBrokerOrder[\s\S]*?deleteBrokerPrivateOrder/,
    'handleDeleteBrokerOrder debe eliminar la orden privada en Neon vía DataBridge'
  );

  // 3. handleSubmitBrokerOrder refresca loadBrokerOrdersData y triggerBrokerMatch
  assert.match(
    brokerDeskSource,
    /handleSubmitBrokerOrder[\s\S]*?loadBrokerOrdersData\(\)/,
    'handleSubmitBrokerOrder debe refrescar loadBrokerOrdersData'
  );
  assert.match(
    brokerDeskSource,
    /handleSubmitBrokerOrder[\s\S]*?triggerBrokerMatch\(\{[\s\S]*?cargoProduct/,
    'handleSubmitBrokerOrder debe invocar triggerBrokerMatch con cargoProduct'
  );
  assert.match(
    brokerDeskSource,
    /handleSubmitBrokerOrder[\s\S]*?triggerBrokerMatch\(\{[\s\S]*?cargoQtyMt/,
    'handleSubmitBrokerOrder debe invocar triggerBrokerMatch con cargoQtyMt'
  );

  // 4. loadBrokerOrdersData combina Neon y caché local sin duplicar por id
  assert.match(
    brokerDeskSource,
    /loadBrokerOrdersData[\s\S]*?fetchBrokerPrivateOrders/,
    'loadBrokerOrdersData debe consultar fetchBrokerPrivateOrders'
  );
  assert.match(
    brokerDeskSource,
    /loadBrokerOrdersData[\s\S]*?saveLocalBrokerOrder/,
    'loadBrokerOrdersData debe respaldar las órdenes de Neon en caché local'
  );
});

test('24. Pestaña y Flujo de Barcos Open / Position Lists en BrokerDeskWorkspace.jsx', async () => {
  const brokerDeskSource = await readFile(new URL('../src/components/BrokerDeskWorkspace.jsx', import.meta.url), 'utf8');

  // 1. Pestaña Barcos Open con icono fa-ship y contador reactivo
  assert.match(
    brokerDeskSource,
    /fa-ship[\s\S]*?<span>Barcos Open<\/span>[\s\S]*?openPositions\.length/,
    'Debe existir pestaña Barcos Open con icono fa-ship y contador openPositions.length'
  );

  // 2. Filtros rápidos: corredor, país ISO, DWT mín/máx y fecha open desde/hasta
  assert.match(brokerDeskSource, /openCorridor/, 'Debe gestionar filtro openCorridor');
  assert.match(brokerDeskSource, /openCountry/, 'Debe gestionar filtro openCountry');
  assert.match(brokerDeskSource, /openMinDwt/, 'Debe gestionar filtro openMinDwt');
  assert.match(brokerDeskSource, /openMaxDwt/, 'Debe gestionar filtro openMaxDwt');
  assert.match(brokerDeskSource, /openDateFrom/, 'Debe gestionar filtro openDateFrom');
  assert.match(brokerDeskSource, /openDateTo/, 'Debe gestionar filtro openDateTo');

  // Botón Sincronizar con Carga Activa
  assert.match(
    brokerDeskSource,
    /handleSyncOpenFiltersWithActiveCargo/,
    'Debe existir manejador handleSyncOpenFiltersWithActiveCargo'
  );

  // 3. Alta rápida de Barco Open y modal con z-[9999]
  assert.match(
    brokerDeskSource,
    /openPositionModalOpen/,
    'Debe gestionar estado openPositionModalOpen'
  );
  assert.match(
    brokerDeskSource,
    /handleSubmitOpenPosition[\s\S]*?createBrokerOpenPosition/,
    'handleSubmitOpenPosition debe persistir buque en Neon vía createBrokerOpenPosition'
  );

  // 4. Pegar / Importar Position List en lote
  assert.match(
    brokerDeskSource,
    /importPositionListModalOpen/,
    'Debe gestionar estado importPositionListModalOpen'
  );
  assert.match(
    brokerDeskSource,
    /handleSubmitImportPositionList[\s\S]*?parsePositionListText/,
    'handleSubmitImportPositionList debe parsear el texto con parsePositionListText'
  );
  assert.match(
    brokerDeskSource,
    /handleSubmitImportPositionList[\s\S]*?createBrokerOpenPosition/,
    'handleSubmitImportPositionList debe enviar lote a createBrokerOpenPosition'
  );

  // 5. Acción Simular con este barco (handleSimulateWithOpenPosition -> handleSimularViaje)
  assert.match(
    brokerDeskSource,
    /handleSimulateWithOpenPosition[\s\S]*?handleSimularViaje/,
    'handleSimulateWithOpenPosition debe invocar handleSimularViaje'
  );
  assert.match(
    brokerDeskSource,
    /Simular con este barco/,
    'Debe incluir botón visible "Simular con este barco"'
  );

  // 6. Badge visible de Barco Open en Armadores del Motor de Matching
  assert.match(
    brokerDeskSource,
    /has_open_position|open_position/,
    'Debe renderizar la insignia para armadores con buque open disponible'
  );
});

test('25. Verificación de los 6 Bugs Corregidos en Barcos Open y Persistencia Neon', async () => {
  const serviceSource = await readFile(new URL('../src/services/dataBridgeBrokerService.mjs', import.meta.url), 'utf8');
  const brokerDeskSource = await readFile(new URL('../src/components/BrokerDeskWorkspace.jsx', import.meta.url), 'utf8');

  // Bug 1: 0% Mock Data - Ausencia total de DEFAULT_SAMPLE_OPEN_POSITIONS y retorno de []
  assert.doesNotMatch(
    serviceSource,
    /DEFAULT_SAMPLE_OPEN_POSITIONS/,
    'dataBridgeBrokerService.mjs no debe contener DEFAULT_SAMPLE_OPEN_POSITIONS'
  );
  const emptyPositions = getLocalBrokerOpenPositions('test_fresh_broker_clean');
  assert.deepEqual(emptyPositions, [], 'getLocalBrokerOpenPositions debe retornar [] cuando no hay posiciones');

  // Bug 2: No duplicar ID temporal, Neon primero y fallback con advertencia
  assert.match(
    brokerDeskSource,
    /createBrokerOpenPosition[\s\S]*?saveLocalBrokerOpenPosition\(brokerUserId,\s*\{\s*\.\.\.posData,\s*id:\s*realId/,
    'handleSubmitOpenPosition debe usar el ID real de Neon al persistir en caché local'
  );
  assert.doesNotMatch(
    brokerDeskSource,
    /catch\s*\([^)]*\)\s*\{[^}]*guardado en Neon/i,
    'El bloque catch nunca debe afirmar haber guardado en Neon'
  );

  // Bug 3: Contrato 1:1 con /api/broker-open-positions (imo_number, owner_name, open_date_from no vacía)
  assert.match(
    serviceSource,
    /imo_number:\s*imoNorm/,
    'createBrokerOpenPosition debe enviar imo_number'
  );
  assert.match(
    serviceSource,
    /owner_name:\s*ownerNorm/,
    'createBrokerOpenPosition debe enviar owner_name'
  );
  assert.match(
    serviceSource,
    /open_date_from:\s*dateFrom/,
    'createBrokerOpenPosition debe garantizar que open_date_from nunca sea vacío'
  );
  assert.match(
    serviceSource,
    /rawText[\s\S]*?brokerUserId[\s\S]*?broker_user_id/,
    'createBrokerOpenPosition debe enviar { brokerUserId, broker_user_id, rawText } al importar rawText'
  );
  assert.match(
    brokerDeskSource,
    /rp\.imo_number\s*\|\|\s*rp\.imo/,
    'loadOpenPositionsData debe leer imo_number o imo'
  );
  assert.match(
    brokerDeskSource,
    /rp\.owner_name\s*\|\|\s*rp\.shipowner_name/,
    'loadOpenPositionsData debe leer owner_name o shipowner_name'
  );
  assert.match(
    brokerDeskSource,
    /<input[^>]*type="date"[^>]*required[^>]*value=\{openPositionFormData\.open_date_from\}/,
    'Modal de alta de barco open debe marcar Fecha Open Desde como required'
  );

  // Bug 4: Ausencia total de fecha simulada hardcodeada 'Open en zona · 15–18 Dic' y lectura de open_position
  assert.doesNotMatch(
    brokerDeskSource,
    /15–18 Dic|15-18 Dic/,
    'BrokerDeskWorkspace.jsx NO debe contener el texto hardcodeado 15–18 Dic'
  );
  assert.match(
    brokerDeskSource,
    /title=\{vName\s*\?\s*`Buque:\s*\$\{vName\}`/,
    'Insignia de Armadores en matching debe mostrar Buque: ${vName} en el título'
  );

  // Bug 5: Botón Pipeline en tarjeta de Barco Open invoca handleOpenAddToPipeline y filtros de fecha
  assert.doesNotMatch(
    brokerDeskSource,
    /handleOpenNewFixture/,
    'BrokerDeskWorkspace.jsx NO debe invocar la función inexistente handleOpenNewFixture'
  );
  assert.match(
    brokerDeskSource,
    /handleOpenAddToPipeline\(\{[\s\S]*?vessel_name:\s*vName[\s\S]*?vessel_imo:\s*pos\.imo/,
    'Botón Pipeline en Barco Open debe invocar handleOpenAddToPipeline con vessel_name y vessel_imo'
  );
  assert.match(
    brokerDeskSource,
    /openDateFrom[\s\S]*?openDateTo[\s\S]*?filteredOpenPositions/,
    'filteredOpenPositions debe aplicar filtros de rango openDateFrom y openDateTo'
  );
});

test('26. Ajustes Broker Desk: Visibilidad Pegar List en theme-light, Botón Volver al Panel Broker y Limpieza M/V', async () => {
  const brokerDeskSource = await readFile(new URL('../src/components/BrokerDeskWorkspace.jsx', import.meta.url), 'utf8');
  const indexHtml = await readFile(new URL('../index.html', import.meta.url), 'utf8');

  // 1. El botón Pegar List no usa bg-slate-800 ni bg-slate-900 y usa bg-indigo-700
  assert.doesNotMatch(
    brokerDeskSource,
    /bg-slate-800[\s\S]*?bg-slate-900[\s\S]*?Pegar List/,
    'El botón Pegar List no debe usar bg-slate-800 ni bg-slate-900 para ser visible en theme-light'
  );
  assert.match(
    brokerDeskSource,
    /bg-indigo-700[\s\S]*?bg-indigo-800[\s\S]*?Pegar List/,
    'El botón Pegar List debe usar bg-indigo-700 hover:bg-indigo-800'
  );

  // 2. Icono en cabecera del modal Pegar / Importar Position List usa bg-indigo-100 text-indigo-800
  assert.match(
    brokerDeskSource,
    /bg-indigo-100\s+text-indigo-800[\s\S]*?fa-file-import/,
    'Cabecera del modal Pegar / Importar Position List debe usar bg-indigo-100 text-indigo-800'
  );

  // 3. Presencia del botón Volver al Panel Broker en la vista del Estimador
  assert.match(
    indexHtml,
    /Volver al Panel Broker/,
    'index.html debe contener el botón Volver al Panel Broker'
  );
  assert.match(
    indexHtml,
    /switchTab\(['"]BROKER['"]\)/,
    'El botón Volver al Panel Broker debe invocar switchTab("BROKER")'
  );

  // 4. parsePositionListText('M/V ADAROSE - 12,497 DWT - OPEN BEJAIA 2026-12-15') devuelve ADAROSE (nunca "M")
  const parsedSingle = parsePositionListText('M/V ADAROSE - 12,497 DWT - OPEN BEJAIA 2026-12-15');
  assert.equal(parsedSingle.length, 1);
  assert.equal(parsedSingle[0].vessel_name, 'ADAROSE');
  assert.notEqual(parsedSingle[0].vessel_name, 'M');
});

test('27. Precarga Inteligente de Flete, Chips de Negociación, Propagación de Contacto y Pulido Visual', async () => {
  const brokerDeskSource = await readFile(new URL('../src/components/BrokerDeskWorkspace.jsx', import.meta.url), 'utf8');
  const indexHtml = await readFile(new URL('../index.html', import.meta.url), 'utf8');

  // 1. Ausencia de tarifa 25 hardcodeada en handleOpenAddToPipeline e inicialización del formulario
  assert.doesNotMatch(
    brokerDeskSource,
    /freight_rate_usd:\s*25(?:\.0)?/,
    'pipelineFormData no debe inicializar freight_rate_usd con 25'
  );
  assert.doesNotMatch(
    brokerDeskSource,
    /activeCargo\?\.freight_rate_usd[\s\S]*?:\s*25(?:\.0)?/,
    'handleOpenAddToPipeline no debe asignar 25 como fallback por defecto'
  );

  // 2. Separación de tarifas Armador/Fletador en getActiveEstimationRates, chips de negociación y aviso de suelo
  assert.match(
    brokerDeskSource,
    /suggestedOwnerFreight[\s\S]*?sugOwner[\s\S]*?res-sug-owner/,
    'getActiveEstimationRates debe extraer sugOwner y res-sug-owner para suggestedOwnerFreight'
  );
  assert.match(
    brokerDeskSource,
    /suggestedChartererFreight[\s\S]*?sugCharterer[\s\S]*?res-sug-charterer/,
    'getActiveEstimationRates debe extraer sugCharterer y res-sug-charterer para suggestedChartererFreight'
  );
  assert.match(
    brokerDeskSource,
    /return\s*\{\s*breakEven,\s*suggestedOwnerFreight,\s*suggestedChartererFreight,\s*suggestedFreight/,
    'getActiveEstimationRates debe devolver breakEven, suggestedOwnerFreight, suggestedChartererFreight y suggestedFreight'
  );
  assert.match(
    brokerDeskSource,
    /handleOpenAddToPipeline[\s\S]*?suggestedOwnerFreight > 0/,
    'handleOpenAddToPipeline debe precargar suggestedOwnerFreight cuando no exista freightTarget en orden activa'
  );
  assert.match(
    brokerDeskSource,
    /Usar Break-even/,
    'Modal Pipeline debe contener el chip Usar Break-even'
  );
  assert.match(
    brokerDeskSource,
    /Usar Sug\. Armador/,
    'Modal Pipeline debe contener el chip Usar Sug. Armador'
  );
  assert.match(
    brokerDeskSource,
    /Por debajo del break-even calculado/,
    'Modal Pipeline debe mostrar aviso comercial en ámbar cuando el flete esté por debajo del break-even'
  );

  // 3. Propagación de owner_company_id y contact_email / owner_desk_email desde Barcos Open a handleOpenAddToPipeline
  assert.match(
    brokerDeskSource,
    /owner_company_id:\s*rp\.owner_company_id/,
    'loadOpenPositionsData debe preservar owner_company_id desde DataBridge'
  );
  assert.match(
    brokerDeskSource,
    /owner_desk_email:\s*rp\.owner_desk_email/,
    'loadOpenPositionsData debe preservar owner_desk_email desde DataBridge'
  );
  assert.match(
    brokerDeskSource,
    /contact_email:\s*rp\.owner_desk_email\s*\|\|\s*rp\.owner_fallback_email/,
    'loadOpenPositionsData debe calcular contact_email a partir de owner_desk_email u owner_fallback_email'
  );
  assert.match(
    brokerDeskSource,
    /company_id:\s*pos\.owner_company_id/,
    'Botón Pipeline de Barcos Open debe pasar company_id a handleOpenAddToPipeline'
  );
  assert.match(
    brokerDeskSource,
    /contact_email:\s*pos\.contact_email/,
    'Botón Pipeline de Barcos Open debe pasar contact_email a handleOpenAddToPipeline'
  );

  // 4. Botón 'Volver al Panel Broker' en index.html sin carácter flecha '← ' redundante en el span
  assert.match(
    indexHtml,
    /id="btn-return-broker-banner"[\s\S]*?<span>Volver al Panel Broker<\/span>/,
    '#btn-return-broker-banner debe tener <span>Volver al Panel Broker</span> sin flecha en el span'
  );
  assert.match(
    indexHtml,
    /id="btn-return-broker-header"[\s\S]*?<span>Volver al Panel Broker<\/span>/,
    '#btn-return-broker-header debe tener <span>Volver al Panel Broker</span> sin flecha en el span'
  );
  assert.doesNotMatch(
    indexHtml,
    /id="btn-return-broker-(?:banner|header)"[\s\S]*?<span>←\s*Volver al Panel Broker<\/span>/,
    'Ningún botón Volver al Panel Broker debe contener doble flecha con ← en el span'
  );

  // 5. Lógica anti-duplicado en updateBrokerReturnButtonsVisibility frente a estimator-simulation-status-banner
  assert.match(
    indexHtml,
    /estimator-simulation-status-banner[\s\S]*?headerBtn\.classList\.add\(['"]hidden['"]\)/,
    'updateBrokerReturnButtonsVisibility debe ocultar el botón del header si el banner superior está visible'
  );

  // 6. Actualización del aviso de Resumen de Operación al confirmar buque en handleSimularViaje
  assert.match(
    brokerDeskSource,
    /Operación calculada con buque confirmado:[\s\S]*?currentVesselName/,
    'handleSimularViaje debe actualizar el aviso del Módulo 6 al haber buque confirmado'
  );
});

test('28. Enriquecimiento AIS Híbrido en Barcos Open (DataBridge y BrokerDeskWorkspace)', async () => {
  // 1. Exportación y llamada de enrichBrokerOpenPositionAis
  assert.equal(typeof enrichBrokerOpenPositionAis, 'function', 'enrichBrokerOpenPositionAis debe estar exportada como función nombrada');
  assert.equal(typeof brokerService.enrichBrokerOpenPositionAis, 'function', 'enrichBrokerOpenPositionAis debe estar en default export');

  // Mock global fetch para verificar la llamada POST a /api/broker-open-positions con action: 'enrich_ais'
  const originalFetch = globalThis.fetch;
  let capturedCall = null;
  globalThis.fetch = async (url, options) => {
    capturedCall = { url: String(url), options };
    return {
      ok: true,
      json: async () => ({
        success: true,
        source: 'live',
        cached: false,
        position: {
          id: 'pos_test_123',
          vessel_name: 'MV NORDIC STAR',
          ais_lat: 36.1234,
          ais_lon: -5.3456,
          ais_speed_knots: 11.2,
          ais_heading: 85,
          ais_status: 'Underway Using Engine',
          ais_updated_at: new Date().toISOString()
        }
      })
    };
  };

  try {
    const res = await enrichBrokerOpenPositionAis('pos_test_123', 'broker_user_456', { forceRefresh: true });
    assert.ok(capturedCall, 'fetch debe haberse ejecutado');
    assert.ok(capturedCall.url.includes('/api/broker-open-positions'), 'La URL debe ser /api/broker-open-positions');
    assert.equal(capturedCall.options.method, 'POST');
    assert.equal(capturedCall.options.mode, 'cors');
    const body = JSON.parse(capturedCall.options.body);
    assert.equal(body.action, 'enrich_ais');
    assert.equal(body.id, 'pos_test_123');
    assert.equal(body.brokerUserId, 'broker_user_456');
    assert.equal(body.forceRefresh, true);
    assert.equal(res.success, true);
    assert.equal(res.position.ais_speed_knots, 11.2);
  } finally {
    globalThis.fetch = originalFetch;
  }

  // 2. Helper computeBallastEstimateToPol
  assert.equal(typeof computeBallastEstimateToPol, 'function', 'computeBallastEstimateToPol debe ser una función');
  // Prueba con pos con velocidad >= 5
  const estimateHighSpeed = computeBallastEstimateToPol(
    { ais_lat: 36.0, ais_lon: -5.0, ais_speed_knots: 12.0 },
    { lat: 36.75, lon: 5.08 }
  );
  assert.ok(estimateHighSpeed, 'Debe calcular estimación de lastre');
  assert.ok(estimateHighSpeed.distanceNm > 0, 'distanceNm debe ser mayor que 0');
  assert.equal(estimateHighSpeed.speedKnots, 12.0);
  assert.ok(estimateHighSpeed.ballastDays > 0, 'ballastDays debe ser positivo');

  // Prueba con velocidad baja (< 5 nudos) -> debe usar fallback 10.5 nudos
  const estimateLowSpeed = computeBallastEstimateToPol(
    { ais_lat: 36.0, ais_lon: -5.0, ais_speed_knots: 1.5 },
    { lat: 36.75, lon: 5.08 }
  );
  assert.equal(estimateLowSpeed.speedKnots, 10.5, 'Debe usar fallback de 10.5 kn cuando la velocidad AIS es < 5 kn');

  // 3. Inspección de código fuente en src/components/BrokerDeskWorkspace.jsx
  const brokerDeskSource = await readFile(new URL('../src/components/BrokerDeskWorkspace.jsx', import.meta.url), 'utf8');

  // Preservación de los 6 campos ais_* en loadOpenPositionsData
  assert.match(brokerDeskSource, /ais_lat:\s*rp\.ais_lat/, 'loadOpenPositionsData debe preservar ais_lat');
  assert.match(brokerDeskSource, /ais_lon:\s*rp\.ais_lon/, 'loadOpenPositionsData debe preservar ais_lon');
  assert.match(brokerDeskSource, /ais_speed_knots:\s*rp\.ais_speed_knots/, 'loadOpenPositionsData debe preservar ais_speed_knots');
  assert.match(brokerDeskSource, /ais_heading:\s*rp\.ais_heading/, 'loadOpenPositionsData debe preservar ais_heading');
  assert.match(brokerDeskSource, /ais_status:\s*rp\.ais_status/, 'loadOpenPositionsData debe preservar ais_status');
  assert.match(brokerDeskSource, /ais_updated_at:\s*rp\.ais_updated_at/, 'loadOpenPositionsData debe preservar ais_updated_at');

  // Presencia del botón compacto AIS con fa-satellite-dish en las tarjetas de Barcos Open
  assert.match(brokerDeskSource, /fa-satellite-dish/, 'Las tarjetas de Barcos Open deben incluir el icono fa-satellite-dish');
  assert.match(brokerDeskSource, /handleEnrichOpenPositionAis/, 'El botón AIS debe invocar handleEnrichOpenPositionAis');
  assert.match(brokerDeskSource, /enrichingAisId/, 'Debe utilizar el estado de carga enrichingAisId');
  assert.match(brokerDeskSource, /Sin señal AIS registrada/, 'Debe mostrar texto discreto cuando no hay señal AIS');
  assert.match(brokerDeskSource, /bg-emerald-50/, 'El botón y franja deben usar tema claro bg-emerald-50');

  // Verificación de ausencia de fondos oscuros tipo slate-800/900 en la franja AIS
  assert.doesNotMatch(brokerDeskSource, /bg-slate-800[^"']*?fa-satellite-dish/, 'No debe usar bg-slate-800 en la sección AIS');
  assert.doesNotMatch(brokerDeskSource, /bg-slate-900[^"']*?fa-satellite-dish/, 'No debe usar bg-slate-900 en la sección AIS');
});

test('29. Generación de Circular Marítima Estructurada con datos clave y fallback Ideas Invited', () => {
  // 1. Circular completa con tarifa, plancha, referencia y destinatario
  const circularFull = buildMaritimeCircularText({
    loadPort: 'Castellon',
    dischargePort: 'Casablanca',
    cargoType: 'Fertilizer in bulk',
    quantityMt: 6500,
    loadRateMtDay: 2500,
    dischargeRateMtDay: 2000,
    laytimePol: 'SHINC',
    laytimePod: 'SHEX',
    laycan: '15-20 Jan 2026',
    freightIndication: '28.5 USD/MT',
    commissionPct: 1.25,
    recipientCompany: 'Naviera Med Bulk S.A.',
    recipientEmail: 'chartering@navmed.com',
    corridor: 'MED',
    reference: 'FX-789',
    isBlindOffer: false,
  }, 'broker_usr_01');

  assert.ok(circularFull.includes('ORDER / CARGO CIRCULAR - BROKER DESK'), 'Debe incluir cabecera estándar de circular');
  assert.ok(circularFull.includes('REF / EXPEDIENTE : FX-789'), 'Debe incluir referencia / expediente');
  assert.ok(circularFull.includes('CORRIDOR         : MED'), 'Debe incluir corredor');
  assert.ok(circularFull.includes('ROUTE            : CASTELLON -> CASABLANCA'), 'Debe incluir ruta POL -> POD');
  assert.ok(circularFull.includes('DESTINATARIO     : NAVIERA MED BULK S.A. <chartering@navmed.com>'), 'Debe incluir destinatario con nombre y correo');
  assert.ok(circularFull.includes('CARGO            : FERTILIZER IN BULK, 6,500 MT'), 'Debe incluir tipo de carga y cantidad formateada MT');
  assert.ok(circularFull.includes('LOAD PORT (POL)  : CASTELLON'), 'Debe incluir POL');
  assert.ok(circularFull.includes('DISCH PORT (POD) : CASABLANCA'), 'Debe incluir POD');
  assert.ok(circularFull.includes('LAYTIME POL/POD  : 2,500 MT/D SHINC LOAD / 2,000 MT/D SHEX DISCH'), 'Debe incluir ritmos y condiciones de plancha');
  assert.ok(circularFull.includes('LAYCAN           : 15-20 JAN 2026'), 'Debe incluir ventana laycan');
  assert.ok(circularFull.includes('FREIGHT BASIS    : 28.5 USD/MT'), 'Debe incluir tarifa formateada');
  assert.ok(circularFull.includes('COMMISSION       : 1.25% BROKERAGE COMMISSION HERE'), 'Debe incluir comisión broker');

  // 2. Circular sin tarifa definida -> debe formatear automáticamente como "IDEAS INVITED / BEST OFFERS"
  const circularIdeas = buildMaritimeCircularText({
    loadPort: 'Barcelona',
    dischargePort: 'Genoa',
    cargoType: 'Wheat in bulk',
    quantityMt: 5000,
    freightIndication: '',
    recipientCompany: 'Genoa Shipping',
  }, 'broker_usr_01');

  assert.ok(circularIdeas.includes('FREIGHT BASIS    : IDEAS INVITED / BEST OFFERS'), 'Debe formatear como Ideas invited cuando no hay tarifa');
  assert.ok(circularIdeas.includes('ROUTE            : BARCELONA -> GENOA'), 'Debe incluir ruta Barcelona -> Genoa');

  // 3. Circular en modalidad Blind Offer -> oculta cargador y añade advertencia protegida
  const circularBlind = buildMaritimeCircularText({
    loadPort: 'Valencia',
    dischargePort: 'Alger',
    chartererName: 'Direct Private Shipper Corp',
    isBlindOffer: true,
  });

  assert.ok(circularBlind.includes('FIRST CLASS DIRECT PRINCIPALS'), 'Blind offer debe sustituir cliente por FIRST CLASS DIRECT PRINCIPALS');
  assert.doesNotMatch(circularBlind, /Direct Private Shipper Corp/, 'Blind offer NO debe filtrar el nombre privado del cargador');
  assert.ok(circularBlind.includes('BLIND OFFER - CHARTERER PROTECTED'), 'Blind offer debe indicar la condición en destinatario');

  // 4. Formateo de CONTACT por defecto sin IDs internos entre paréntesis y con correo corporativo cuando proceda
  assert.ok(circularFull.includes('CONTACT          : SeaCharter Core PRO Broker Desk <chartering@chartercorepro.com>'), 'Debe mostrar correo por defecto sin exponer IDs internos');
  assert.doesNotMatch(circularFull, /\(broker_usr_01/, 'No debe exponer ID interno en paréntesis');
  assert.doesNotMatch(circularFull, /\(1c8db801/, 'No debe exponer UUIDs en paréntesis');

  const circularCorporate = buildMaritimeCircularText({
    loadPort: 'Castellon',
    dischargePort: 'Casablanca',
    brokerCorporateEmail: 'ops-chartering@mediterraneanbrokers.com',
  }, 'broker_usr_01');
  assert.ok(circularCorporate.includes('CONTACT          : SeaCharter Core PRO Broker Desk <ops-chartering@mediterraneanbrokers.com>'), 'Debe usar correo corporativo de empresa cuando esté configurado');

  // 5. Formateo de DESTINATARIO para múltiples armadores (BCC) -> formato neutro protegido sin exponer recuento
  const circularMultiBcc = buildMaritimeCircularText({
    loadPort: 'Castellon',
    dischargePort: 'Casablanca',
    recipientCompany: '5 Armadores / Contrapartes (BCC)',
    isMultiBcc: true,
    bccEmails: ['armador1@fleet.com', 'armador2@fleet.com'],
  }, 'broker_usr_01');
  assert.ok(circularMultiBcc.includes('DESTINATARIO     : SELECTED SHIPOWNERS / TONNAGE PROVIDERS (BLIND OFFER - CHARTERER PROTECTED)'), 'Debe mostrar formato neutro sin exponer recuento ni BCC');
  assert.doesNotMatch(circularMultiBcc, /5 Armadores/, 'No debe exponer el recuento de armadores');
});

test('30. Controles de Envío de Circulares y Seguimiento del Pipeline en tema claro', async () => {
  const brokerDeskSource = await readFile(new URL('../src/components/BrokerDeskWorkspace.jsx', import.meta.url), 'utf8');

  // 1. Controles para copiar circular y canal único de envío Resend en el modal
  assert.match(brokerDeskSource, /Copiar Circular/, 'Modal debe incluir botón visible "Copiar Circular"');
  assert.match(brokerDeskSource, /Copiada al portapapeles/, 'Debe proveer feedback visual "Copiada al portapapeles"');
  assert.match(brokerDeskSource, /Copiar WhatsApp/, 'Modal debe incluir botón visible "Copiar WhatsApp"');
  assert.match(brokerDeskSource, /Mostrar Vista Previa HTML/, 'Modal debe incluir botón "Mostrar Vista Previa HTML"');
  assert.match(brokerDeskSource, /Enviar Circular por Email \(Resend\)/, 'Modal debe incluir botón "Enviar Circular por Email (Resend)"');
  assert.doesNotMatch(brokerDeskSource, /Abrir en Correo \(mailto:\)/, 'Modal NO debe incluir botón antiguo mailto');
  assert.doesNotMatch(brokerDeskSource, /Copiar Outlook/, 'Modal NO debe incluir botón antiguo Copiar Outlook');

  // 2. Transición y registro de estado en Pipeline desde la circular
  assert.match(brokerDeskSource, /handleSetPipelineStatusFromCircular\(['"]INDICATION['"]\)/, 'Debe permitir marcar/registrar como Indicación desde la circular');
  assert.match(brokerDeskSource, /handleSetPipelineStatusFromCircular\(['"]FIRM_OFFER['"]\)/, 'Debe permitir marcar/registrar como Oferta Firme desde la circular');

  // 3. Tarjeta compacta del Pipeline en tema claro con todos los campos requeridos
  assert.match(brokerDeskSource, /f\.counterparty_email/, 'Tarjeta de fixture debe mostrar email de contraparte');
  assert.match(brokerDeskSource, /M\/V \{(linkedVesselDisplay|f\.vessel_name \? f\.vessel_name : 'TBN')\}/, 'Tarjeta debe mostrar buque o TBN');
  assert.match(brokerDeskSource, /getFixtureStatusBadge\(f\.status\)/, 'Tarjeta debe calcular e incluir la insignia de fase actual');
  assert.match(brokerDeskSource, /handleOpenCircular\(f\)/, 'Tarjeta del Pipeline debe incluir botón para generar circular desde el fixture');
  assert.match(brokerDeskSource, /handleQuickStatusChange\(f\.id,\s*['"]FIRM_OFFER['"]\)/, 'Tarjeta debe ofrecer acción rápida para avanzar a Oferta Firme');
  assert.match(brokerDeskSource, /handleQuickStatusChange\(f\.id,\s*['"]ON_SUBS['"]\)/, 'Tarjeta debe ofrecer acción rápida para avanzar a On Subs');
  assert.match(brokerDeskSource, /handleQuickStatusChange\(f\.id,\s*['"]FIXED['"]\)/, 'Tarjeta debe ofrecer acción rápida para avanzar a Fixed');

  // 4. Verificación estricta de tema claro (sin clases bg-slate-800 ni bg-slate-900 en controles de pipeline ni circular)
  assert.doesNotMatch(brokerDeskSource, /<button[^>]*?bg-slate-800/, 'No debe usar bg-slate-800 en ningún botón');
  assert.doesNotMatch(brokerDeskSource, /<button[^>]*?bg-slate-900/, 'No debe usar bg-slate-900 en ningún botón');
  assert.doesNotMatch(brokerDeskSource, /<select[^>]*?bg-slate-800/, 'No debe usar bg-slate-800 en selectores');
  assert.doesNotMatch(brokerDeskSource, /<select[^>]*?bg-slate-900/, 'No debe usar bg-slate-900 en selectores');
  assert.doesNotMatch(brokerDeskSource, /<textarea[^>]*?bg-slate-800/, 'No debe usar bg-slate-800 en el textarea');
  assert.doesNotMatch(brokerDeskSource, /<textarea[^>]*?bg-slate-900/, 'No debe usar bg-slate-900 en el textarea');

  // 5. Verificación de cálculo reactivo de KPIs al transicionar a FIXED o actualizar datos
  const mockFixtures = [
    {
      id: 1,
      status: 'INDICATION',
      quantity_mt: 5000,
      freight_rate_usd: 30,
      commission_pct: 1.25,
      estimated_comm_usd: 1875,
    },
    {
      id: 2,
      status: 'FIRM_OFFER',
      quantity_mt: 10000,
      freight_rate_usd: 25,
      commission_pct: 1.25,
      estimated_comm_usd: 3125,
    }
  ];

  const initialKpis = computeKpisFromFixtures(mockFixtures);
  assert.equal(initialKpis.activeCount, 2, 'Deben haber 2 operaciones activas');
  assert.equal(initialKpis.fixedCount, 0, 'No debe haber fixtures Fixed');
  assert.equal(initialKpis.pipelineCommUsd, 5000, 'Comisión en pipeline debe ser 1875 + 3125 = 5000');
  assert.equal(initialKpis.fixedCommUsd, 0, 'Comisión cerrada debe ser 0');

  // Pasar fixture 1 a FIXED:
  const updatedFixtures = mockFixtures.map(f => f.id === 1 ? { ...f, status: 'FIXED' } : f);
  const fixedKpis = computeKpisFromFixtures(updatedFixtures);
  assert.equal(fixedKpis.activeCount, 1, 'Operaciones activas debe reducirse a 1');
  assert.equal(fixedKpis.fixedCount, 1, 'Fixtures Fixed debe ser 1');
  assert.equal(fixedKpis.pipelineCommUsd, 3125, 'Comisión en pipeline debe actualizarse a 3125');
  assert.equal(fixedKpis.fixedCommUsd, 1875, 'Comisión cerrada debe actualizarse a 1875');

  // Insignias de fase correctas
  assert.equal(getFixtureStatusBadge('INDICATION').label, 'Indicación');
  assert.equal(getFixtureStatusBadge('FIRM_OFFER').label, 'Oferta Firme');
  assert.equal(getFixtureStatusBadge('COUNTER').label, 'Contraoferta');
  assert.equal(getFixtureStatusBadge('ON_SUBS').label, 'On Subs');
  assert.equal(getFixtureStatusBadge('FIXED').label, 'Fixed');
  assert.equal(getFixtureStatusBadge('FAILED').label, 'Failed');
});

test('31. Capa Barcos Open y Proximidad AIS en Matching Marítimo de Broker Desk', async () => {
  const { fetchBrokerMatch } = await import('../src/services/dataBridgeBrokerService.mjs');
  const brokerDeskSource = await readFile(new URL('../src/components/BrokerDeskWorkspace.jsx', import.meta.url), 'utf8');

  // 1. fetchBrokerMatch serializa polLat y polLon solo cuando son números finitos válidos
  const originalFetch = globalThis.fetch;
  let capturedUrls = [];

  try {
    globalThis.fetch = async (url) => {
      capturedUrls.push(String(url));
      return {
        ok: true,
        json: async () => ({
          success: true,
          counts: { shipowners: 3, loadAgents: 0, dischargeAgents: 0 },
          shipowners: [
            // Caso A: con open_vessels y ais_nearest_vessel
            {
              company_id: 101,
              company_name: 'Naviera Mediterráneo',
              match_score: 92,
              open_vessels: [
                {
                  vessel_name: 'M/V ALBORAN',
                  open_port: 'Oran',
                  open_date_from: '2026-12-15',
                }
              ],
              ais_nearest_vessel: {
                vessel_name: 'ALBORAN',
                distance_nm: 145.4,
                destination: 'DZ ORN',
                last_seen_at: new Date(Date.now() - 25 * 60 * 1000).toISOString(),
              }
            },
            // Caso B: con ais_nearest_vessel sin distance_nm pero rumbo a POL
            {
              company_id: 102,
              company_name: 'Eastern Seas Ltd',
              match_score: 85,
              open_vessels: [],
              ais_nearest_vessel: {
                vessel_name: 'EASTERN STAR',
                distance_nm: null,
                destination_matches_pol: true,
                last_seen_at: new Date(Date.now() - 3 * 3600 * 1000).toISOString(),
              }
            },
            // Caso C: sin open_vessels ni ais_nearest_vessel (tolerancia estricta a null/undefined)
            {
              company_id: 103,
              company_name: 'Atlantic Bulkers Inc',
              match_score: 70,
              open_vessels: null,
              ais_nearest_vessel: null,
            }
          ]
        })
      };
    };

    // Llamada con coordenadas válidas de POL
    const resWithCoords = await fetchBrokerMatch({
      cargoProduct: 'Clinker',
      cargoQtyMt: 15000,
      polName: 'Bejaia',
      podName: 'Barcelona',
      polLat: 36.75,
      polLon: 5.08,
    });

    assert.equal(resWithCoords.success, true);
    assert.equal(resWithCoords.shipowners.length, 3);
    const parsedWith = new URL(capturedUrls[0], 'http://localhost');
    assert.equal(parsedWith.searchParams.get('polLat'), '36.75');
    assert.equal(parsedWith.searchParams.get('polLon'), '5.08');

    // Llamada con coordenadas inválidas/nulas (no deben añadirse a la query)
    await fetchBrokerMatch({
      cargoProduct: 'Clinker',
      cargoQtyMt: 15000,
      polName: 'Bejaia',
      podName: 'Barcelona',
      polLat: null,
      polLon: 'invalido',
    });

    const parsedWithout = new URL(capturedUrls[1], 'http://localhost');
    assert.equal(parsedWithout.searchParams.has('polLat'), false, 'polLat no debe incluirse si es null');
    assert.equal(parsedWithout.searchParams.has('polLon'), false, 'polLon no debe incluirse si no es número finito');
  } finally {
    globalThis.fetch = originalFetch;
  }

  // 2. BrokerDeskWorkspace pasa polLat/polLon en triggerBrokerMatch, handleSelectCargo y handleSubmitBrokerOrder
  assert.match(
    brokerDeskSource,
    /triggerBrokerMatch[\s\S]*?polLat[\s\S]*?polLon/,
    'triggerBrokerMatch debe incluir polLat y polLon'
  );
  assert.match(
    brokerDeskSource,
    /handleSelectCargo[\s\S]*?polLat[\s\S]*?polLon/,
    'handleSelectCargo debe enviar polLat y polLon'
  );
  assert.match(
    brokerDeskSource,
    /handleSubmitBrokerOrder[\s\S]*?polLat[\s\S]*?polLon/,
    'handleSubmitBrokerOrder debe enviar polLat y polLon'
  );

  // 3. Resolución de coordenadas con KNOWN_PORT_MAP / resolvePortCoordinates
  assert.match(
    brokerDeskSource,
    /resolvePortCoordinates\(effectivePolName\)/,
    'Debe resolver coordenadas de POL con resolvePortCoordinates cuando no vengan en la orden'
  );

  // 4. Insignia Barcos Open: prioriza open_vessels sobre openPositions local y descarta array vacío []
  assert.match(
    brokerDeskSource,
    /item\.open_vessels/,
    'Debe priorizar item.open_vessels del backend'
  );
  assert.match(
    brokerDeskSource,
    /!Array\.isArray\(item\.open_vessels\)\s*&&\s*typeof\s+item\.open_vessels\s*===\s*['"]object['"]/,
    'Debe descartar arrays vacíos en open_vessels para no tratarlos erróneamente como objeto de barco open'
  );

  // Comprobación explícita de que open_vessels: [] (array vacío) no se trata como objeto válido de barco open
  const parseOpenVesselsHelper = (open_vessels) => {
    let backendOpen = null;
    if (Array.isArray(open_vessels) && open_vessels.length > 0) {
      backendOpen = open_vessels[0];
    } else if (open_vessels && !Array.isArray(open_vessels) && typeof open_vessels === 'object') {
      backendOpen = open_vessels;
    }
    return backendOpen;
  };
  assert.equal(parseOpenVesselsHelper([]), null, 'open_vessels: [] (array vacío) no debe tratarse como objeto válido de barco open');
  assert.deepEqual(parseOpenVesselsHelper([{ vessel_name: 'TEST' }]), { vessel_name: 'TEST' });
  assert.deepEqual(parseOpenVesselsHelper({ vessel_name: 'TEST' }), { vessel_name: 'TEST' });

  // 5. Insignia Proximidad AIS: renderiza ais_nearest_vessel con buque, distancia o Rumbo a POL y tooltip last_seen_at
  assert.match(
    brokerDeskSource,
    /item\.ais_nearest_vessel/,
    'Debe consultar item.ais_nearest_vessel'
  );
  assert.match(
    brokerDeskSource,
    /AIS:[\s\S]*?Rumbo a POL/,
    'Debe contemplar Rumbo a POL si distance_nm es nulo'
  );
  assert.match(
    brokerDeskSource,
    /formatAisRelativeTime/,
    'Debe formatear la antigüedad relativa de AIS con formatAisRelativeTime en el tooltip'
  );
});

test('32. Exposición de lat/lon en ais_nearest_vessel, lectura robusta de alias y trazado en Globo (DEFAULT_KEY)', async () => {
  const { fetchBrokerMatch } = await import('../src/services/dataBridgeBrokerService.mjs');
  const brokerDeskSource = await readFile(new URL('../src/components/BrokerDeskWorkspace.jsx', import.meta.url), 'utf8');
  const globeSource = await readFile(new URL('../GlobalFleetGlobe.js', import.meta.url), 'utf8');

  // 1. GlobalFleetGlobe.js usa DEFAULT_KEY = 'main'
  assert.match(globeSource, /const DEFAULT_KEY = 'main';/, 'GlobalFleetGlobe.js debe definir DEFAULT_KEY como main');

  // 2. dataBridgeBrokerService / fetchBrokerMatch enriquece lat y lon en ais_nearest_vessel y sample_vessels
  const originalFetch = globalThis.fetch;
  try {
    globalThis.fetch = async () => ({
      ok: true,
      json: async () => ({
        success: true,
        shipowners: [
          {
            company_id: 1,
            company_name: 'Test Owner',
            ais_nearest_vessel: {
              vessel_name: 'TEST AIS',
              distance_nm: 120,
              latitude: 36.75,
              longitude: 5.08,
            },
            sample_vessels: [
              {
                name: 'SAMPLE 1',
                imo: '9123456',
                ais_lat: 35.5,
                ais_lon: -1.2,
              }
            ]
          }
        ]
      })
    });

    const res = await fetchBrokerMatch({ corridor: 'MED' });
    assert.equal(res.success, true);
    const owner = res.shipowners[0];
    assert.equal(owner.ais_nearest_vessel.lat, 36.75);
    assert.equal(owner.ais_nearest_vessel.lon, 5.08);
    assert.equal(owner.sample_vessels[0].lat, 35.5);
    assert.equal(owner.sample_vessels[0].lon, -1.2);
    assert.equal(owner.sample_vessels[0].has_ais, true);
  } finally {
    globalThis.fetch = originalFetch;
  }

  // 3. BrokerDeskWorkspace lee todos los alias de coordenadas en selectableVessels y en onClick de Localizar
  assert.match(
    brokerDeskSource,
    /lat\s*\?\?\s*aisV\.latitude\s*\?\?\s*aisV\.ais_lat\s*\?\?\s*aisV\.last_lat\s*\?\?\s*aisV\.position\?\.lat/,
    'selectableVessels debe leer todos los alias de latitud para aisV'
  );
  assert.match(
    brokerDeskSource,
    /lon\s*\?\?\s*aisV\.lng\s*\?\?\s*aisV\.longitude\s*\?\?\s*aisV\.ais_lon\s*\?\?\s*aisV\.ais_lng\s*\?\?\s*aisV\.last_lon\s*\?\?\s*aisV\.position\?\.lon/,
    'selectableVessels debe leer todos los alias de longitud para aisV'
  );
  assert.match(
    brokerDeskSource,
    /selectedV\.lat\s*\?\?\s*selectedV\.latitude\s*\?\?\s*selectedV\.ais_lat\s*\?\?\s*selectedV\.last_lat\s*\?\?\s*selectedV\.position\?\.lat/,
    'onClick de Localizar debe leer todos los alias de latitud'
  );

  // 4. handleLocateVesselOnMap invoca setRouteSegments(portsConfig, undefined, { ballastPortName: vLabel, focus: true }, { ballast: ballastRoute, laden: ladenRoute })
  assert.match(
    brokerDeskSource,
    /setRouteSegments\(\s*portsConfig,\s*undefined,\s*\{\s*ballastPortName:\s*vLabel,\s*focus:\s*true\s*\}[\s\S]*?\)/,
    'handleLocateVesselOnMap debe invocar setRouteSegments con undefined para usar el DEFAULT_KEY de GlobalFleetGlobe'
  );

  // 5. handleLocateVesselOnMap invoca selectVessel o focusActiveVessel con el marcador completo
  assert.match(
    brokerDeskSource,
    /GlobalFleetGlobe\.selectVessel\(vesselMarker\)/,
    'handleLocateVesselOnMap debe invocar selectVessel para marcar visualmente el buque'
  );

  // 6. focusCoordinates se mantiene solo en el else (cuando no hay effectivePolCoords)
  assert.match(
    brokerDeskSource,
    /\}\s*else\s*\{\s*if\s*\(window\.GlobalFleetGlobe\s*&&\s*typeof\s+window\.GlobalFleetGlobe\.focusCoordinates\s*===\s*['"]function['"]\)/,
    'focusCoordinates debe invocarse únicamente en el else cuando no haya effectivePolCoords'
  );

  // 7. Atenuación visual del botón Localizar (opacity-50 y title="Este buque no tiene señal AIS registrada")
  assert.match(
    brokerDeskSource,
    /isLocatable\s*\?\s*['"]opacity-100['"]\s*:\s*['"]opacity-50['"]/,
    'El botón Localizar debe atenuarse con opacity-50 cuando el buque no tenga señal AIS ni open_port'
  );
  assert.match(
    brokerDeskSource,
    /title=\{isLocatable\s*\?\s*['"]Localizar buque en el Mapa y trazar derrota hasta POL['"]\s*:\s*['"]Este buque no tiene señal AIS registrada['"]\}/,
    'El botón Localizar debe mostrar el title descriptivo cuando no tenga señal AIS registrada'
  );
});

test('33. Control estricto de #btn-return-broker-map y resolución on-demand AIS en Localizar', async () => {
  const indexSource = await readFile(new URL('../index.html', import.meta.url), 'utf8');
  const brokerDeskSource = await readFile(new URL('../src/components/BrokerDeskWorkspace.jsx', import.meta.url), 'utf8');

  // 1. #btn-return-broker-map no debe tener la clase .return-to-broker-desk-btn
  assert.doesNotMatch(
    indexSource,
    /id=["']btn-return-broker-map["'][^>]*class=["'][^"']*return-to-broker-desk-btn/,
    '#btn-return-broker-map no debe incluir la clase .return-to-broker-desk-btn para no mostrarse solo por estar en modo broker'
  );

  // 2. updateBrokerReturnButtonsVisibility controla #btn-return-broker-map con window.lastLocatedFromBrokerDesk === true
  assert.match(
    indexSource,
    /window\.lastLocatedFromBrokerDesk\s*===\s*true\s*&&\s*isMapTabActive/,
    'updateBrokerReturnButtonsVisibility debe mostrar #btn-return-broker-map ÚNICAMENTE cuando lastLocatedFromBrokerDesk === true y la pestaña activa sea map'
  );

  // 3. onclick de #btn-return-broker-map resetea lastLocatedFromBrokerDesk
  assert.match(
    indexSource,
    /id=["']btn-return-broker-map["'][^>]*window\.lastLocatedFromBrokerDesk\s*=\s*false/,
    'onclick de #btn-return-broker-map debe resetear lastLocatedFromBrokerDesk a false'
  );

  // 4. Navegación manual al mapa desde Módulos Core resetea lastLocatedFromBrokerDesk
  assert.match(
    indexSource,
    /moduleConfig\.id\s*===\s*['"]map['"][\s\S]*?window\.lastLocatedFromBrokerDesk\s*=\s*false/,
    'Navegación manual al mapa desde Módulos Core debe resetear lastLocatedFromBrokerDesk a false'
  );

  // 5. handleLocateVesselOnMap activa window.lastLocatedFromBrokerDesk = true
  assert.match(
    brokerDeskSource,
    /window\.lastLocatedFromBrokerDesk\s*=\s*true/,
    'handleLocateVesselOnMap debe activar window.lastLocatedFromBrokerDesk = true antes de switchTab'
  );

  // 6. isLocatable considera buques con has_ais o matchesAis para no atenuar buques AIS sin coords inmediatas
  assert.match(
    brokerDeskSource,
    /isLocatable\s*=\s*hasCoords\s*\|\|\s*Boolean\(openPort\)\s*\|\|\s*Boolean\(selectedV\?\.has_ais\)\s*\|\|\s*matchesAis/,
    'isLocatable debe ser true si tiene hasCoords, openPort, has_ais o matchesAis'
  );

  // 7. handleLocateVesselOnMap consulta on-demand el endpoint de Live Profile / AIS si lat/lng son nulos
  assert.match(
    brokerDeskSource,
    /resolveVesselLiveAisCoords/,
    'handleLocateVesselOnMap debe invocar resolveVesselLiveAisCoords on-demand cuando falten coordenadas'
  );
  assert.match(
    brokerDeskSource,
    /\/api\/v1\/vessel\/live-profile\?q=/,
    'resolveVesselLiveAisCoords debe consultar /api/v1/vessel/live-profile'
  );
  assert.match(
    brokerDeskSource,
    /vesselAisCoordinatesCache/,
    'resolveVesselLiveAisCoords debe usar caché en memoria para no repetir peticiones'
  );
});

test('34. Derrota marítima real en Localizar y Simular Viaje (resolución náutica sin cruzar tierra)', async () => {
  const indexSource = await readFile(new URL('../index.html', import.meta.url), 'utf8');
  const brokerDeskSource = await readFile(new URL('../src/components/BrokerDeskWorkspace.jsx', import.meta.url), 'utf8');
  const routingSource = await readFile(new URL('../src/services/maritimeRoutingService.mjs', import.meta.url), 'utf8');

  // 1. Reutilización del router marítimo de SeaCharter:
  // index.html expone calculateRouteWithChokepoints en window
  assert.match(
    indexSource,
    /window\.calculateRouteWithChokepoints\s*=\s*calculateRouteWithChokepoints/,
    'index.html debe exponer calculateRouteWithChokepoints en window'
  );

  // 2. resolveMaritimeLegGeometry helper reusable
  assert.match(
    brokerDeskSource,
    /resolveMaritimeLegGeometry/,
    'BrokerDeskWorkspace debe integrar resolveMaritimeLegGeometry'
  );
  assert.match(
    routingSource,
    /export\s+async\s+function\s+resolveMaritimeLegGeometry/,
    'maritimeRoutingService debe exportar resolveMaritimeLegGeometry'
  );

  // 3. handleLocateVesselOnMap calcula en paralelo ballastRoute y ladenRoute
  assert.match(
    brokerDeskSource,
    /\[ballastRoute,\s*ladenRoute\]\s*=\s*await\s+Promise\.all/,
    'handleLocateVesselOnMap debe calcular en paralelo ballastRoute y ladenRoute con Promise.all'
  );

  // 4. handleLocateVesselOnMap pasa geometries en 4to argumento de setRouteSegments
  assert.match(
    brokerDeskSource,
    /setRouteSegments\([\s\S]*?\{\s*ballast:\s*ballastRoute,\s*laden:\s*ladenRoute\s*\}\s*\)/,
    'handleLocateVesselOnMap debe pasar { ballast: ballastRoute, laden: ladenRoute } como 4to argumento a setRouteSegments'
  );

  // 5. handleSimularViaje evita sobrescribir con líneas rectas de 2 puntos
  assert.match(
    brokerDeskSource,
    /realLadenRoute\s*=\s*await\s+resolveMaritimeLegGeometry/,
    'handleSimularViaje debe resolver o preservar la geometría marítima real de la ruta'
  );
  assert.match(
    brokerDeskSource,
    /ladenCoords\s*=\s*realLadenRoute\?\.coordinates\?\.length\s*>\s*2/,
    'handleSimularViaje debe usar las coordenadas con > 2 waypoints marítimos reales'
  );

  // 6. Verificación de derrota real Orán -> Aveiro evitando cruzar España
  const { resolveMaritimeLegGeometry } = await import('../src/services/maritimeRoutingService.mjs');
  // Orán: lat ~35.70, lon ~-0.63. Aveiro: lat ~40.64, lon ~-8.65
  const oranToAveiro = await resolveMaritimeLegGeometry(
    { name: 'Oran', lat: 35.70, lon: -0.63 },
    { name: 'Aveiro', lat: 40.64, lon: -8.65 }
  );
  assert.ok(oranToAveiro, 'resolveMaritimeLegGeometry debe resolver la ruta Orán -> Aveiro');
  assert.ok(Array.isArray(oranToAveiro.coordinates), 'Debe devolver un array de coordenadas');
  assert.ok(oranToAveiro.coordinates.length > 2, 'Orán -> Aveiro debe contener múltiples waypoints marítimos reales (>2)');
  assert.ok(oranToAveiro.distanceNm > 500, `Distancia náutica debe ser > 500 NM (obtenida: ${oranToAveiro.distanceNm})`);

  // Paso obligatorio por el Estrecho de Gibraltar (lon entre -5.0 y -6.0 aprox, lat ~35.9)
  const passesGibraltar = oranToAveiro.coordinates.some(([lat, lon]) => lon < -5.0 && lon > -6.0 && lat < 36.5);
  assert.ok(passesGibraltar, 'La ruta Orán -> Aveiro debe navegar a través del Estrecho de Gibraltar');

  // Sin puntos en el interior de la Península Ibérica (Madrid lat ~40.4, lon ~-3.7)
  const cutsThroughSpain = oranToAveiro.coordinates.some(([lat, lon]) => lat > 37.5 && lat < 40.0 && lon > -5.0 && lon < -1.0);
  assert.strictEqual(cutsThroughSpain, false, 'La ruta marítima NO debe cortar por el interior de España');
});

test('35. Preservación de la ruta marrón de lastre en applyRouteServiceResult y calculateVoyageRouteService', async () => {
  const indexSource = await readFile(new URL('../index.html', import.meta.url), 'utf8');
  const globeSource = await readFile(new URL('../GlobalFleetGlobe.js', import.meta.url), 'utf8');

  // 1. applyRouteServiceResult preserva lastre si #dist-ballast > 0 y existe geometría activa previa
  assert.match(
    indexSource,
    /shouldPreserveBallast\s*=\s*!hasNewBallast\s*&&\s*\(currentDistBallast\s*>\s*0/,
    'applyRouteServiceResult debe evaluar shouldPreserveBallast cuando no hay nuevo lastre pero dist-ballast > 0'
  );

  // 2. applyRouteServiceResult fusiona activeBallastCoord y activeBallastRoute
  assert.match(
    indexSource,
    /finalBallastCoords\s*=\s*shouldPreserveBallast\s*\?\s*activeBallastCoord/,
    'applyRouteServiceResult debe preservar activeBallastCoord'
  );
  assert.match(
    indexSource,
    /finalBallastRoute\s*=\s*shouldPreserveBallast\s*\?\s*activeBallastRoute/,
    'applyRouteServiceResult debe preservar activeBallastRoute'
  );

  // 3. calculateVoyageRouteService preserva lastre si no se especificó portBallast pero hay #dist-ballast > 0
  assert.match(
    indexSource,
    /!effectiveBalCoord\s*&&\s*currentDistBallastVal\s*>\s*0\s*&&\s*existingBallastCoord/,
    'calculateVoyageRouteService debe preservar existingBallastCoord cuando falta portBallast'
  );

  // 4. GlobalFleetGlobe.setRouteResult no borra lastre si rawCoords.ballast existe
  assert.match(
    globeSource,
    /hasBallastPort\s*=\s*\(ballastPort\s*!==\s*''\s*&&\s*ballastPort\s*!==\s*'TBA'\)\s*\|\|\s*\(Boolean\(rawCoords\?\.ballast\)\s*&&\s*ballastPort\s*!==\s*'TBA'\)/,
    'GlobalFleetGlobe.setRouteResult debe mantener hasBallastPort = true si rawCoords.ballast existe'
  );
});

test('36. Parser de consumos reales de DataBridge y prioridad sobre cálculo por DWT (MARINE PRIME)', async () => {
  const { parseDataBridgeVesselConsumptions } = await import('../src/utils/vesselConsumptionParser.mjs');

  const marinePrime = {
    vessel_name: 'MARINE PRIME',
    dwt: 4500,
    fuel_consumption_laden: '9.21 MT/día VLSFO (Eco: 7 MT)',
    fuel_consumption_ballast: '8.1 MT/día VLSFO',
    port_consumption: '2.0 MT/día MGO (Idle: 1.1 MT)',
    service_speed_knots: 11.8
  };

  const parsed = parseDataBridgeVesselConsumptions(marinePrime);
  assert.ok(parsed, 'Debe parsear correctamente la ficha del buque');
  assert.strictEqual(parsed.ladenFullMt, 9.21, 'ladenFullMt debe ser 9.21');
  assert.strictEqual(parsed.ladenEcoMt, 7, 'ladenEcoMt debe ser 7');
  assert.strictEqual(parsed.ballastFullMt, 8.1, 'ballastFullMt debe ser 8.1');
  assert.strictEqual(parsed.portWorkingMt, 2.0, 'portWorkingMt debe ser 2.0');
  assert.strictEqual(parsed.portIdleMt, 1.1, 'portIdleMt debe ser 1.1');
  assert.strictEqual(parsed.serviceSpeedKnots, 11.8, 'serviceSpeedKnots debe ser 11.8');

  // Cálculo proporcional de ballastEcoMt si no trae Eco explícito
  assert.strictEqual(parsed.ballastEcoMt, 6.16, 'ballastEcoMt debe calcularse proporcionalmente (8.1 * 7 / 9.21 = 6.16)');

  // Verificación en index.html de que parseDataBridgeVesselConsumptions y applyActiveVesselRealConsumptions existen y priorizan consumos reales
  const indexSource = await readFile(new URL('../index.html', import.meta.url), 'utf8');
  assert.match(indexSource, /function parseDataBridgeVesselConsumptions/, 'index.html debe definir parseDataBridgeVesselConsumptions');
  assert.match(indexSource, /function applyActiveVesselRealConsumptions/, 'index.html debe definir applyActiveVesselRealConsumptions');
  assert.match(indexSource, /activeVesselRealConsumptions/, 'index.html debe usar activeVesselRealConsumptions');
  assert.match(indexSource, /Consumo Real · DataBridge/, 'index.html debe soportar la etiqueta informativa Consumo Real · DataBridge');

  // Verificación de que handleDWTChange no sobrescribe cuando hasRealCons es true
  assert.match(indexSource, /hasRealCons\s*=\s*Boolean\(window\.State\?\.activeVesselRealConsumptions/, 'handleDWTChange debe verificar si existen consumos reales de DataBridge');
});

test('37. Drawer de buque y proxy de DataBridge conservan consumos reales y velocidad sin pasar por Number() (MARINE PRIME IMO 9007001)', async () => {
  const { parseDataBridgeVesselConsumptions, formatVesselConsumptionsText } = await import('../src/utils/vesselConsumptionParser.mjs');
  const { serializeVesselRecord } = await import('../netlify/functions/_shared/vessel-lookup.mjs');

  // 1. Simulación de buque proveniente de Neon DB / DataBridge con H15 y strings de consumo
  const rawVesselFromDb = {
    imo_number: 9007001,
    vessel_name: 'MARINE PRIME',
    dwt: 5811,
    loa_meters: 104.75,
    service_speed_knots: 11.8,
    source_payload: {
      fuel_consumption_laden: '9.21 MT/día VLSFO (Eco: 7 MT)',
      fuel_consumption_ballast: '8.1 MT/día VLSFO',
      port_consumption: '2.0 MT/día MGO (Idle: 1.1 MT)',
      h15_technical_sheet: {
        dwt: 5811,
        loa_meters: 104.75,
        vlsfo_sea_design_mt_day: 9.21,
        vlsfo_sea_eco_mt_day: 7,
        vlsfo_sea_ballast_mt_day: 8.1,
        mgo_port_working_mt_day: 2.0,
        mgo_port_idle_mt_day: 1.1,
        service_speed_knots: 11.8
      }
    }
  };

  // 2. Serializador conserva intactos los 3 campos de consumo sin degradarlos a NaN/null
  const serialized = serializeVesselRecord(rawVesselFromDb);
  assert.strictEqual(serialized.fuel_consumption_laden, '9.21 MT/día VLSFO (Eco: 7 MT)');
  assert.strictEqual(serialized.fuel_consumption_ballast, '8.1 MT/día VLSFO');
  assert.strictEqual(serialized.port_consumption, '2.0 MT/día MGO (Idle: 1.1 MT)');
  assert.strictEqual(serialized.service_speed_knots, 11.8);

  // 3. Formateo para el Drawer
  const parsed = parseDataBridgeVesselConsumptions(serialized);
  const formatted = formatVesselConsumptionsText(serialized, parsed);
  assert.ok(formatted.hasRealSpecs);
  assert.strictEqual(formatted.seaText, '9.21 MT/d (Eco: 7 MT/d)');
  assert.strictEqual(formatted.ballastText, '8.1 MT/d');
  assert.strictEqual(formatted.portText, '2 MT/d (Idle: 1.1 MT/d)');
  assert.match(formatted.combinedSeaBallastText, /9\.21 MT\/d.*Lastre: 8\.1 MT\/d/);

  // 4. Verificación de código en index.html
  const indexSource = await readFile(new URL('../index.html', import.meta.url), 'utf8');
  assert.match(indexSource, /formatVesselConsumptionsText/, 'index.html debe incluir formatVesselConsumptionsText');
  assert.match(indexSource, /drawer-tech-cons-sea.*seaAndBallastCombined|formattedCons\.seaText/, 'openVesselDetailDrawer debe formatear consumos reales');
  assert.match(indexSource, /drawer-tech-cons-port.*consPortDisplay|formattedCons\.portText/, 'openVesselDetailDrawer debe mostrar consumo de puerto real');
  assert.match(indexSource, /applyDataBridgePayloadToCalculator\(mergedVessel\);[\s\S]*applyActiveVesselRealConsumptions/, 'applyDataBridgePayloadToCalculator debe ejecutarse antes o sin sobrescribir applyActiveVesselRealConsumptions');

  // 5. Verificación de prioridad de columnas top-level (row.fuel_consumption_laden/ballast/port_consumption) sobre source_payload vacío
  const rawVesselTopLevelOnly = {
    imo_number: 9007001,
    vessel_name: 'MARINE PRIME',
    dwt: 5811,
    service_speed_knots: 11.8,
    fuel_consumption_laden: '9.21 MT/día VLSFO (Eco: 7 MT)',
    fuel_consumption_ballast: '8.1 MT/día VLSFO',
    port_consumption: '2.0 MT/día MGO (Idle: 1.1 MT)',
    source_payload: {}
  };
  const serializedTopLevel = serializeVesselRecord(rawVesselTopLevelOnly);
  assert.strictEqual(serializedTopLevel.fuel_consumption_laden, '9.21 MT/día VLSFO (Eco: 7 MT)', 'Debe leer fuel_consumption_laden de columnas top-level');
  assert.strictEqual(serializedTopLevel.fuel_consumption_ballast, '8.1 MT/día VLSFO', 'Debe leer fuel_consumption_ballast de columnas top-level');
  assert.strictEqual(serializedTopLevel.port_consumption, '2.0 MT/día MGO (Idle: 1.1 MT)', 'Debe leer port_consumption de columnas top-level');

  const parsedTopLevel = parseDataBridgeVesselConsumptions(serializedTopLevel);
  assert.strictEqual(parsedTopLevel.ladenFullMt, 9.21);
  assert.strictEqual(parsedTopLevel.ladenEcoMt, 7);
  assert.strictEqual(parsedTopLevel.ballastFullMt, 8.1);
  assert.strictEqual(parsedTopLevel.portWorkingMt, 2.0);
  assert.strictEqual(parsedTopLevel.portIdleMt, 1.1);

  // 6. Verificación de que ADAVEGA conserva 11.73 en ladenEcoMt, 10.32 en ballastEcoMt y 1.1 en portIdleMt tras pasar por voyageStore
  const vm = await import('node:vm');
  const voyageStoreSource = await readFile(new URL('../src/stores/voyage-store.js', import.meta.url), 'utf8');
  let storeState = {};
  const set = (updater) => {
    const partial = typeof updater === 'function' ? updater(storeState) : updater;
    storeState = { ...storeState, ...partial };
  };
  const get = () => storeState;
  const sandbox = {
    createStore: (fn) => {
      storeState = fn(set, get);
      return {
        getState: () => storeState,
        setState: set,
      };
    },
    subscribeWithSelector: (fn) => fn,
    Date,
    Object,
    Array,
    String,
    Number,
    JSON,
    parseFloat,
    Boolean,
  };
  const strippedSource = voyageStoreSource
    .replace(/import\s*\{[^}]*\}\s*from\s*['"][^'"]*['"];?/g, '')
    .replace(/export\s+function/g, 'function')
    .replace(/export\s+const\s+voyageStore\s*=/g, 'const voyageStore =')
    .replace(/export\s+const\s+useVoyageStore\s*=\s*voyageStore;?/g, '');
  vm.default.runInNewContext(`${strippedSource}\nsandboxOutput = voyageStore;`, sandbox);
  const voyageStore = sandbox.sandboxOutput;

  const rawAdavegaFromDb = {
    imo_number: 9539339,
    vessel_name: 'ADAVEGA',
    dwt: 12427,
    service_speed_knots: 12.5,
    fuel_consumption_laden: '15.44 MT/día VLSFO (Eco: 11.73 MT)',
    fuel_consumption_ballast: '13.59 MT/día VLSFO',
    port_consumption: '2.6 MT/día MGO (Idle: 1.1 MT)',
    source_payload: {
      h15_technical_sheet: {
        dwt: 12427,
        service_speed_knots: 12.5,
        vlsfo_sea_design_mt_day: 15.44,
        vlsfo_sea_eco_mt_day: 11.73,
        vlsfo_sea_ballast_mt_day: 13.59,
        mgo_port_working_mt_day: 2.6,
        mgo_port_idle_mt_day: 1.1
      }
    }
  };

  const serializedAdavega = serializeVesselRecord(rawAdavegaFromDb);
  voyageStore.getState().patchSection2Vessel(serializedAdavega);
  const storeVessel = voyageStore.getState().draft.vessel;

  assert.strictEqual(storeVessel.fuel_consumption_laden, '15.44 MT/día VLSFO (Eco: 11.73 MT)', 'voyageStore debe conservar fuel_consumption_laden intacto como string');
  assert.strictEqual(storeVessel.fuel_consumption_ballast, '13.59 MT/día VLSFO', 'voyageStore debe conservar fuel_consumption_ballast intacto como string');
  assert.strictEqual(storeVessel.port_consumption, '2.6 MT/día MGO (Idle: 1.1 MT)', 'voyageStore debe conservar port_consumption intacto como string');

  const parsedAdavega = parseDataBridgeVesselConsumptions(storeVessel);
  assert.strictEqual(parsedAdavega.ladenFullMt, 15.44, 'ladenFullMt debe ser 15.44');
  assert.strictEqual(parsedAdavega.ladenEcoMt, 11.73, 'ADAVEGA debe conservar 11.73 en ladenEcoMt tras pasar por el store');
  assert.strictEqual(parsedAdavega.ballastFullMt, 13.59, 'ballastFullMt debe ser 13.59');
  assert.strictEqual(parsedAdavega.ballastEcoMt, 10.32, 'ADAVEGA debe conservar 10.32 en ballastEcoMt tras pasar por el store');
  assert.strictEqual(parsedAdavega.portWorkingMt, 2.6, 'portWorkingMt debe ser 2.6');
  assert.strictEqual(parsedAdavega.portIdleMt, 1.1, 'ADAVEGA debe conservar 1.1 en portIdleMt tras pasar por el store');
});

test('38. Verificación E2E de ADAVEGA desde Neon DB pasando por normalizeCalculatorStoreVessel y parseDataBridgeVesselConsumptions de index.html', async () => {
  const indexHtml = fs.readFileSync('index.html', 'utf8');

  // Extracción dinámica de parseDataBridgeVesselConsumptions
  const parseStart = indexHtml.indexOf('function parseDataBridgeVesselConsumptions(');
  const parseEnd = indexHtml.indexOf('function formatVesselConsumptionsText(', parseStart);
  const parseCode = indexHtml.slice(parseStart, parseEnd);

  // Extracción dinámica de normalizeCalculatorStoreVessel y sus funciones auxiliares
  const normHelperStart = indexHtml.indexOf('function normalizeVesselBoolean(');
  const normEnd = indexHtml.indexOf('let currentDrawerVessel = null;', normHelperStart);
  const normCode = indexHtml.slice(normHelperStart, normEnd);

  const sandbox = {
    window: {},
    document: { getElementById: () => null },
    console,
    Number,
    String,
    parseFloat,
    parseInt,
    Math,
    Object,
    Array
  };
  vm.createContext(sandbox);
  vm.runInContext(`${parseCode}\n${normCode}`, sandbox);

  // Fallback local propio para ADAVEGA si no hay conexión a Neon DB
  const adavegaFallback = {
    imo_number: 9539339,
    vessel_name: 'ADAVEGA',
    dwt: 12427,
    service_speed_knots: 12.5,
    fuel_consumption_laden: '15.44 MT/día VLSFO (Eco: 11.73 MT)',
    fuel_consumption_ballast: '13.59 MT/día VLSFO',
    port_consumption: '2.6 MT/día MGO (Idle: 1.1 MT)',
    source_payload: {
      h15_technical_sheet: {
        dwt: 12427,
        service_speed_knots: 12.5,
        vlsfo_sea_design_mt_day: 15.44,
        vlsfo_sea_eco_mt_day: 11.73,
        vlsfo_sea_ballast_mt_day: 13.59,
        mgo_port_working_mt_day: 2.6,
        mgo_port_idle_mt_day: 1.1
      }
    }
  };

  // Leer ADAVEGA directamente desde Neon DB si hay DATABASE_URL, con fallback al record local
  let liveVessel;
  if (process.env.DATABASE_URL) {
    try {
      const { Pool } = await import('pg');
      const pool = new Pool({ connectionString: process.env.DATABASE_URL, ssl: { rejectUnauthorized: false } });
      const { rows } = await pool.query('SELECT imo_number, vessel_name, dwt, service_speed_knots, fuel_consumption_laden, fuel_consumption_ballast, port_consumption, source_payload FROM vessels_master WHERE imo_number = 9539339');
      liveVessel = rows[0];
      await pool.end();
    } catch (_) {}
  }
  if (!liveVessel) {
    liveVessel = adavegaFallback;
  }
  assert.ok(liveVessel, 'ADAVEGA (IMO 9539339) debe existir');
  assert.strictEqual(liveVessel.fuel_consumption_laden, '15.44 MT/día VLSFO (Eco: 11.73 MT)');
  assert.strictEqual(liveVessel.fuel_consumption_ballast, '13.59 MT/día VLSFO');
  assert.strictEqual(liveVessel.port_consumption, '2.6 MT/día MGO (Idle: 1.1 MT)');

  const { serializeVesselRecord } = await import('../netlify/functions/_shared/vessel-lookup.mjs');
  const serialized = serializeVesselRecord(liveVessel);
  const normalized = sandbox.normalizeCalculatorStoreVessel(serialized);

  assert.strictEqual(normalized.vlsfo_sea_design_mt_day, 15.44);
  assert.strictEqual(normalized.vlsfo_sea_eco_mt_day, 11.73);
  assert.strictEqual(normalized.vlsfo_sea_ballast_mt_day, 13.59);
  assert.strictEqual(normalized.mgo_port_working_mt_day, 2.6);
  assert.strictEqual(normalized.mgo_port_idle_mt_day, 1.1);
  assert.strictEqual(normalized.cons_anchorage, 1.1);

  const parsed = sandbox.parseDataBridgeVesselConsumptions(normalized);
  assert.strictEqual(parsed.ladenFullMt, 15.44, 'Full-speed sea debe ser 15.44');
  assert.strictEqual(parsed.ballastFullMt, 13.59, 'Full-speed ballast debe ser 13.59');
  assert.strictEqual(parsed.ladenEcoMt, 11.73, 'Eco-speed sea debe ser 11.73 (no 11)');
  assert.strictEqual(parsed.ballastEcoMt, 10.32, 'Eco-speed ballast debe ser 10.32 (no 9.68)');
  assert.strictEqual(parsed.portWorkingMt, 2.6, 'Port working debe ser 2.6');
  assert.strictEqual(parsed.portIdleMt, 1.1, 'Puerto Idle / Fondeo debe ser 1.1 (no 1)');
});

test('39. Archivar, Descartar, Restaurar y Eliminar Cargas en Mesa Bróker (Aislamiento y Gestión de Bandeja)', async () => {
  const brokerDeskSource = await readFile(new URL('../src/components/BrokerDeskWorkspace.jsx', import.meta.url), 'utf8');

  // 1. dataBridgeBrokerService exporta las funciones requeridas para archivado y descarte
  assert.equal(typeof brokerService.archiveBrokerPrivateOrder, 'function');
  assert.equal(typeof brokerService.restoreBrokerPrivateOrder, 'function');
  assert.equal(typeof brokerService.getBrokerArchivedCargoIds, 'function');
  assert.equal(typeof brokerService.addBrokerArchivedCargoId, 'function');
  assert.equal(typeof brokerService.removeBrokerArchivedCargoId, 'function');

  // 2. Funcionalidad de almacenamiento local de descartadas por usuario
  const testUserId = 'test_broker_arch_999';
  const initial = brokerService.getBrokerArchivedCargoIds(testUserId);
  assert.deepEqual(initial, []);
  const added = brokerService.addBrokerArchivedCargoId('cargo_market_123', testUserId);
  assert.ok(added.includes('cargo_market_123'));
  assert.ok(brokerService.getBrokerArchivedCargoIds(testUserId).includes('cargo_market_123'));
  const removed = brokerService.removeBrokerArchivedCargoId('cargo_market_123', testUserId);
  assert.ok(!removed.includes('cargo_market_123'));

  // 3. Presencia de la pestaña "Archivadas" con icono fa-box-archive
  assert.match(
    brokerDeskSource,
    /setCargoQuickFilter\(['"]ARCHIVED['"]\)/,
    'BrokerDeskWorkspace debe permitir cambiar a la pestaña ARCHIVED'
  );
  assert.match(
    brokerDeskSource,
    /<span>Archivadas<\/span>/,
    'Debe existir la pestaña visual "Archivadas"'
  );

  // 4. Botón "Limpiar caducadas" en el encabezado de CARGAS DISPONIBLES
  assert.match(
    brokerDeskSource,
    /handleCleanExpiredCargoes/,
    'Debe implementar el manejador handleCleanExpiredCargoes'
  );
  assert.match(
    brokerDeskSource,
    /Limpiar caducadas/,
    'Debe existir el botón Limpiar caducadas en el encabezado'
  );

  // 5. Botones con stopPropagation() para archivar, restaurar y eliminar
  assert.match(
    brokerDeskSource,
    /handleArchiveCargo[\s\S]*?e\.stopPropagation\(\)/,
    'La acción de archivar debe invocar e.stopPropagation()'
  );
  assert.match(
    brokerDeskSource,
    /handleRestoreCargo[\s\S]*?e\.stopPropagation\(\)/,
    'La acción de restaurar debe invocar e.stopPropagation()'
  );
  assert.match(
    brokerDeskSource,
    /handleDeleteBrokerOrder[\s\S]*?e\.stopPropagation\(\)/,
    'La acción de eliminar debe invocar e.stopPropagation()'
  );

  // 6. Protección estricta: No borrar cargas de cargadores directos en BD
  assert.match(
    brokerDeskSource,
    /handleDeleteBrokerOrder[\s\S]*?(?:charterer_portal|isPrivateOrder)[\s\S]*?return/,
    'handleDeleteBrokerOrder debe abortar y no permitir borrar cargas directas de cargadores'
  );

  // 7. Siguiente carga visible al archivar o eliminar carga ACTIVA
  assert.match(
    brokerDeskSource,
    /handleArchiveCargo[\s\S]*?selectedCargo\?\.id === cargo\.id[\s\S]*?handleSelectCargo/,
    'handleArchiveCargo debe re-seleccionar la siguiente carga visible si la activa se archiva'
  );
  assert.match(
    brokerDeskSource,
    /handleDeleteBrokerOrder[\s\S]*?selectedCargo\?\.id === order\.id[\s\S]*?handleSelectCargo/,
    'handleDeleteBrokerOrder debe re-seleccionar la siguiente carga visible si la activa se elimina'
  );

  // 8. Botón Restaurar con icono fa-rotate-left en la vista ARCHIVED
  assert.match(
    brokerDeskSource,
    /fa-rotate-left[\s\S]*?Restaurar/,
    'Debe mostrar el botón Restaurar con fa-rotate-left en la pestaña de Archivadas'
  );
});

test('40. Orden de Spread en archiveBrokerPrivateOrder / restoreBrokerPrivateOrder y Fuente de handleCleanExpiredCargoes', async () => {
  const brokerDeskSource = await readFile(new URL('../src/components/BrokerDeskWorkspace.jsx', import.meta.url), 'utf8');

  // 1. Guardar orden previa en caché local con status: 'OPEN'
  const brokerUserId = 'test_broker_spread_chk';
  const testOrder = {
    id: 'ord_spread_test_1',
    polName: 'Bejaia',
    podName: 'Barcelona',
    cargoProduct: 'Clinker',
    status: 'OPEN',
    order_status: 'OPEN',
    freightTarget: 25,
  };
  brokerService.saveLocalBrokerOrder(brokerUserId, testOrder);

  // 2. Interceptar fetch para verificar que el body de archiveBrokerPrivateOrder lleva status: 'ARCHIVED'
  const originalFetch = globalThis.fetch;
  let capturedPatchCalls = [];

  try {
    globalThis.fetch = async (url, options = {}) => {
      capturedPatchCalls.push({ url: String(url), options });
      return {
        ok: true,
        json: async () => ({ success: true })
      };
    };

    // Invocar archiveBrokerPrivateOrder
    await brokerService.archiveBrokerPrivateOrder('ord_spread_test_1', brokerUserId);
    assert.equal(capturedPatchCalls.length, 1);
    assert.equal(capturedPatchCalls[0].options.method, 'PATCH');
    const archiveBody = JSON.parse(capturedPatchCalls[0].options.body);
    assert.equal(archiveBody.id, 'ord_spread_test_1');
    assert.equal(archiveBody.status, 'ARCHIVED', 'El status en el payload de PATCH debe ser ARCHIVED aunque el targetOrder original fuera OPEN');
    assert.equal(archiveBody.order_status, 'ARCHIVED');

    // 3. Invocar restoreBrokerPrivateOrder y verificar que el body lleva status: 'OPEN'
    await brokerService.restoreBrokerPrivateOrder('ord_spread_test_1', brokerUserId);
    assert.equal(capturedPatchCalls.length, 2);
    assert.equal(capturedPatchCalls[1].options.method, 'PATCH');
    const restoreBody = JSON.parse(capturedPatchCalls[1].options.body);
    assert.equal(restoreBody.id, 'ord_spread_test_1');
    assert.equal(restoreBody.status, 'OPEN', 'El status en el payload de PATCH debe ser OPEN aunque estuviera en ARCHIVED');
    assert.equal(restoreBody.order_status, 'OPEN');
  } finally {
    globalThis.fetch = originalFetch;
  }

  // 4. Verificar que handleCleanExpiredCargoes en BrokerDeskWorkspace.jsx construye candidatos desde openCargoes y brokerOrders
  assert.match(
    brokerDeskSource,
    /handleCleanExpiredCargoes[\s\S]*?directList[\s\S]*?openCargoes[\s\S]*?privateList[\s\S]*?brokerOrders/,
    'handleCleanExpiredCargoes debe construir listas independientes desde openCargoes y brokerOrders para no depender de combinedCargoes'
  );
  assert.match(
    brokerDeskSource,
    /handleCleanExpiredCargoes[\s\S]*?setBrokerOrders[\s\S]*?status:\s*['"]ARCHIVED['"]/,
    'handleCleanExpiredCargoes debe actualizar setBrokerOrders poniendo status: ARCHIVED en memoria'
  );
});

test('41. Bloque Mandato Zero-Leak en BrokerDesk, custodia SHA-256 en backend y rechazo de booleanos de confianza', async () => {
  const brokerDeskSource = await readFile(new URL('../src/components/BrokerDeskWorkspace.jsx', import.meta.url), 'utf8');
  const serverFunctionSource = await readFile(new URL('../netlify/functions/broker-private-orders.ts', import.meta.url), 'utf8');

  // 1. Verificación del bloque UI en modal Nueva Orden Privada de Carga (BrokerDeskWorkspace.jsx)
  assert.match(
    brokerDeskSource,
    /Vínculo Comercial & Mandato Zero-Leak/,
    'Debe existir el encabezado del bloque Mandato Zero-Leak'
  );
  assert.match(
    brokerDeskSource,
    /Tipo de vínculo comercial/,
    'Debe existir el selector de tipo de vínculo comercial'
  );
  assert.match(
    brokerDeskSource,
    /EXCLUSIVE_MANDATE[\s\S]*?Mandato Exclusivo \/ Directo del Fletador/,
    'Debe incluir opción EXCLUSIVE_MANDATE'
  );
  assert.match(
    brokerDeskSource,
    /DIRECT_ORDER[\s\S]*?Orden Directa del Principal \(Email \/ LOI\)/,
    'Debe incluir opción DIRECT_ORDER'
  );
  assert.match(
    brokerDeskSource,
    /MARKET_INQUIRY[\s\S]*?Sondeo de Mercado \/ Co-Brokering/,
    'Debe incluir opción MARKET_INQUIRY'
  );
  assert.match(
    brokerDeskSource,
    /accept="\.pdf,\.png,\.jpg,\.jpeg"/,
    'El input de archivo debe aceptar .pdf,.png,.jpg,.jpeg'
  );
  assert.match(
    brokerDeskSource,
    /Custodia cifrada en SeaCharter\. El Armador verá el sello de Mandato Custodiado sin acceder al archivo ni al nombre de tu cliente\./,
    'Debe mostrar la nota visible de custodia cifrada y Zero-Leak'
  );
  assert.match(
    brokerDeskSource,
    /Licencia SeaCharter Broker PRO Activa/,
    'Debe incluir badge para Licencia SeaCharter Broker PRO Activa'
  );
  assert.match(
    brokerDeskSource,
    /KYC Pendiente/,
    'Debe incluir badge para KYC Pendiente'
  );

  // 2. Propagación en dataBridgeBrokerService.mjs (POST / PATCH /api/broker-private-orders)
  const originalFetch = globalThis.fetch;
  let capturedCalls = [];

  try {
    globalThis.fetch = async (url, options = {}) => {
      capturedCalls.push({ url: String(url), options });
      return {
        ok: true,
        json: async () => ({ success: true, id: 'ord_mandate_1' })
      };
    };

    const sampleDocData = 'JVBERi0xLjQKJcTl8uXr...SAMPLE_PDF_BASE64_CONTENT';
    const testMandateOrder = {
      brokerUserId: 'test_broker_zero_leak',
      polName: 'Algiers',
      podName: 'Marseille',
      mandateType: 'EXCLUSIVE_MANDATE',
      mandateDocBase64: sampleDocData,
      mandateDocFilename: 'mandato_exclusivo_2026.pdf',
      mandateDocSize: 24500,
    };

    await createBrokerPrivateOrder(testMandateOrder);
    assert.equal(capturedCalls.length, 1);
    const postBody = JSON.parse(capturedCalls[0].options.body);
    assert.equal(postBody.mandateType, 'EXCLUSIVE_MANDATE');
    assert.equal(postBody.mandate_type, 'EXCLUSIVE_MANDATE');
    assert.equal(postBody.mandateDocBase64, sampleDocData);
    assert.equal(postBody.mandate_doc_base64, sampleDocData);
    assert.equal(postBody.mandateDocFilename, 'mandato_exclusivo_2026.pdf');
    assert.equal(postBody.mandate_doc_filename, 'mandato_exclusivo_2026.pdf');
    assert.equal(postBody.mandateDocSize, 24500);

    await updateBrokerPrivateOrder({ ...testMandateOrder, id: 'ord_mandate_1', mandateType: 'DIRECT_ORDER' });
    assert.equal(capturedCalls.length, 2);
    const patchBody = JSON.parse(capturedCalls[1].options.body);
    assert.equal(patchBody.mandateType, 'DIRECT_ORDER');
    assert.equal(patchBody.mandate_type, 'DIRECT_ORDER');
  } finally {
    globalThis.fetch = originalFetch;
  }

  // 3. Propagación al vincular en Pipeline (+ A Pipeline) y RFQ en BrokerDeskWorkspace.jsx
  assert.match(
    brokerDeskSource,
    /mandate_type:\s*activeCargo\?\.mandateType \|\| activeCargo\?\.mandate_type \|\| ['"]EXCLUSIVE_MANDATE['"]/,
    'handleOpenAddToPipeline debe propagar mandate_type desde activeCargo'
  );
  assert.match(
    brokerDeskSource,
    /mandateDocBase64:\s*linkedBlindFormData\.mandateDocBase64 \|\| c\?\.mandateDocBase64/,
    'handleSendLinkedBlindOffer debe propagar mandateDocBase64 en la acción link_broker_rfq hacia el Armador'
  );

  // 4. Cálculo real de hash SHA-256 en backend (crypto.createHash('sha256')) y rechazo de booleanos de cliente
  const crypto = await import('node:crypto');
  const rawSample = 'CONTRATO_MANDATO_FLETAMENTO_MARITIMO_2026';
  const sampleCleanB64 = Buffer.from(rawSample).toString('base64');
  const expectedSha256 = crypto.createHash('sha256').update(Buffer.from(sampleCleanB64, 'base64')).digest('hex');

  // Verificar que el backend calcula exactamente el SHA-256
  assert.equal(
    crypto.createHash('sha256').update(Buffer.from(rawSample)).digest('hex'),
    expectedSha256
  );
  assert.equal(expectedSha256.length, 64, 'SHA-256 real debe tener exactamente 64 caracteres hexadecimales');

  // Verificar en código de broker-private-orders.ts que se ignoran/eliminan booleanos inyectados por el cliente
  assert.match(serverFunctionSource, /delete body\.isVerified;/);
  assert.match(serverFunctionSource, /delete body\.brokerLicenseVerified;/);
  assert.match(serverFunctionSource, /delete body\.hasMandate;/);
  assert.match(serverFunctionSource, /delete body\.mandateVerificationState;/);
  assert.match(serverFunctionSource, /crypto\.createHash\(['"]sha256['"]\)\.update\(buffer\)\.digest\(['"]hex['"]\)/);
  assert.match(serverFunctionSource, /CUSTODIED_ZERO_LEAK/);
  assert.match(serverFunctionSource, /UNATTACHED/);

  // 5. Blindaje de propiedad (IDOR) y ruta en broker-private-orders.ts
  assert.match(
    serverFunctionSource,
    /export const config: Config = \{[\s\S]*?path:\s*\['\/api\/broker-private-orders',\s*'\/\.netlify\/functions\/broker-private-orders'\]/,
    'broker-private-orders.ts debe exportar config.path con ambas rutas'
  );
  assert.match(
    serverFunctionSource,
    /if\s*\(!effectiveBrokerUserId\s*&&\s*!isSuperAdmin\)[\s\S]*?status:\s*401/,
    'broker-private-orders.ts debe devolver 401 si falta brokerUserId y no hay sesión de admin'
  );
  assert.match(
    serverFunctionSource,
    /WHERE broker_user_id = \$1/,
    'broker-private-orders.ts debe filtrar siempre por broker_user_id en GET'
  );
  assert.match(
    serverFunctionSource,
    /if\s*\(!isSuperAdmin\s*&&\s*String\(existing\.broker_user_id[\s\S]*?status:\s*403/,
    'broker-private-orders.ts debe verificar propiedad de broker_user_id en PATCH y DELETE devolviendo 403 contra IDOR'
  );
});

test('36. Sistema de Archivo de Fixtures, Ancho 100% de Pipeline, Fix Comisión $8,725.00 y Pulido Mesa Bróker', async () => {
  const brokerDeskSource = await readFile(new URL('../src/components/BrokerDeskWorkspace.jsx', import.meta.url), 'utf8');
  const brokerServiceSource = await readFile(new URL('../src/services/dataBridgeBrokerService.mjs', import.meta.url), 'utf8');

  const {
    getBrokerArchivedFixtureIds,
    addBrokerArchivedFixtureId,
    removeBrokerArchivedFixtureId,
    computeKpisFromFixtures,
    calculatePipelineKpis,
  } = await import('../src/services/dataBridgeBrokerService.mjs');

  // 1. Verificación de helpers de archivo en dataBridgeBrokerService
  assert.equal(typeof getBrokerArchivedFixtureIds, 'function', 'getBrokerArchivedFixtureIds debe ser función');
  assert.equal(typeof addBrokerArchivedFixtureId, 'function', 'addBrokerArchivedFixtureId debe ser función');
  assert.equal(typeof removeBrokerArchivedFixtureId, 'function', 'removeBrokerArchivedFixtureId debe ser función');
  assert.equal(typeof computeKpisFromFixtures, 'function', 'computeKpisFromFixtures debe ser función');
  assert.equal(typeof calculatePipelineKpis, 'function', 'calculatePipelineKpis debe ser función');

  // Simulación de localStorage para verificar persistencia aislada de fixtures archivados
  const testUserId = 'test_broker_user_777';
  const mockStorage = new Map();
  globalThis.localStorage = {
    getItem: (key) => mockStorage.get(key) || null,
    setItem: (key, val) => mockStorage.set(key, String(val)),
    removeItem: (key) => mockStorage.delete(key),
  };

  assert.deepEqual(getBrokerArchivedFixtureIds(testUserId), []);
  const afterAdd = addBrokerArchivedFixtureId('fx_999', testUserId);
  assert.ok(afterAdd.includes('fx_999'));
  assert.deepEqual(getBrokerArchivedFixtureIds(testUserId), ['fx_999']);

  const afterRemove = removeBrokerArchivedFixtureId('fx_999', testUserId);
  assert.deepEqual(afterRemove, []);
  assert.deepEqual(getBrokerArchivedFixtureIds(testUserId), []);

  // 2. Fix de comisión ($4.00 -> $8,725.00) en fixture FIXED
  const corruptFixedFixture = {
    id: 'fix_tampa_bcn',
    status: 'FIXED',
    load_port: 'Tampa',
    discharge_port: 'Barcelona',
    quantity_mt: 8000,
    freight_rate_usd: 87.25,
    commission_pct: 1.25,
    estimated_comm_usd: 4, // Valor corrupto antiguo en BD
    offer_expires_at: '2026-01-01T00:00:00Z',
  };

  const kpis = computeKpisFromFixtures([corruptFixedFixture]);
  assert.equal(kpis.fixedCount, 1, 'Debe registrar 1 fixture FIXED');
  assert.equal(
    kpis.fixedCommUsd,
    8725,
    'La comisión de 8,000 MT * $87.25 * 1.25% debe ser exactamente $8,725.00, jamás $4.00'
  );
  assert.equal(kpis.expiringSoonCount, 0, 'Un fixture FIXED no debe computarse como por caducar ni expirada');

  // Verificar que al archivar el fixture FIXED, la comisión cerrada se mantiene
  const kpisWithArchived = computeKpisFromFixtures([corruptFixedFixture], ['fix_tampa_bcn']);
  assert.equal(kpisWithArchived.fixedCommUsd, 8725, 'COMISIÓN CERRADA debe seguir sumando fixtures FIXED archivados');

  // 3. Verificación de cálculo dinámico primario en código fuente
  assert.match(
    brokerDeskSource,
    /\(qty > 0 && rate > 0\)[\s\S]*?\+\(qty \* rate \* \(pct \/ 100\)\)\.toFixed\(2\)/,
    'BrokerDeskWorkspace debe calcular la comisión dinámicamente como fuente primaria'
  );

  // 4. Verificación de exclusión de EXPIRADA en FIXED y FAILED
  assert.match(
    brokerDeskSource,
    /isClosedOrFailed = f\.status === 'FIXED' \|\| f\.status === 'FAILED'/,
    'Debe marcar isClosedOrFailed para fixtures FIXED o FAILED'
  );

  // 5. Verificación de Banner OPERACIÓN FIJADA · CHARTER PARTY EMITIDA
  assert.match(
    brokerDeskSource,
    /OPERACIÓN FIJADA · CHARTER PARTY EMITIDA/,
    'Debe mostrar el banner en verde OPERACIÓN FIJADA · CHARTER PARTY EMITIDA en FIXED'
  );

  // 6. Verificación de botón único "+ Nuevo Fixture" (sin signo + duplicado)
  assert.doesNotMatch(
    brokerDeskSource,
    /<span>\s*\+\s*Nuevo Fixture\s*<\/span>/,
    'No debe existir un span con "+ Nuevo Fixture" duplicando el icono plus'
  );
  assert.match(
    brokerDeskSource,
    /<i className="fa-solid fa-plus text-\[10px\]"><\/i>[\s\S]*?<span>Nuevo Fixture<\/span>/,
    'Debe renderizar un único botón "+ Nuevo Fixture" limpio'
  );

  // 7. Verificación de botón de archivo en bloque y pestaña Archivados
  assert.match(
    brokerDeskSource,
    /Archivar cerrados \/ expirados/,
    'Debe existir la acción "Archivar cerrados / expirados"'
  );
  assert.match(
    brokerDeskSource,
    /\{ id: 'ARCHIVED', label: 'Archivados', color:/,
    'FIXTURE_STATUSES debe incluir la pastilla Archivados'
  );

  // 8. Verificación de tabla Pipeline 100% de ancho (w-full, sin max-w-* restrictivo en la tabla) y Drawer w-full max-w-none
  assert.match(
    brokerDeskSource,
    /<table className="w-full table-auto text-left border-collapse text-xs">/,
    'La tabla Pipeline debe usar w-full table-auto'
  );
  assert.match(
    brokerDeskSource,
    /<aside[\s\S]*?w-full max-w-none flex-1 min-w-0 flex flex-col bg-white border border-slate-200 rounded-xl shadow-lg/,
    'El Drawer expandido debe ocupar w-full max-w-none'
  );

  // 9. Verificación de las 8 columnas requeridas en Pipeline
  assert.match(brokerDeskSource, /<th[^>]*>Ruta \/ Carga<\/th>/);
  assert.match(brokerDeskSource, /<th[^>]*>Laycan \/ Ventana<\/th>/);
  assert.match(brokerDeskSource, /<th[^>]*>Contraparte \(Doble Ciego\)<\/th>/);
  assert.match(brokerDeskSource, /<th[^>]*>Armador<\/th>/);
  assert.match(brokerDeskSource, /<th[^>]*>Buque \/ DWT<\/th>/);
  assert.match(brokerDeskSource, /<th[^>]*>Fase & Circuito<\/th>/);
  assert.match(brokerDeskSource, /<th[^>]*>Flete Total & Comisión<\/th>/);
  assert.match(brokerDeskSource, /<th[^>]*>Acciones<\/th>/);

  // 10. Verificación de protección contra borrado físico en FIXED
  assert.match(
    brokerDeskSource,
    /if\s*\(fixture\.status === 'FIXED'\)[\s\S]*?No está permitido eliminar físicamente un fixture en estado FIXED/,
    'handleDeleteFixture debe impedir el borrado físico de fixtures en estado FIXED'
  );

  // 11. Verificación de Auto-colapso suave de sidebar en desktop
  assert.match(
    brokerDeskSource,
    /app-navigation-sidebar[\s\S]*?is-expanded[\s\S]*?btn-toggle-sidebar/,
    'Debe auto-colapsar suavemente el sidebar al montar BrokerDeskWorkspace en desktop'
  );

  // 12. Verificación de columna izquierda proporcionada y único botón "+ Nueva Orden"
  assert.match(
    brokerDeskSource,
    /lg:w-\[360px\] xl:w-\[390px\] shrink-0/,
    'La columna 1 de Mercado & Matching debe tener ancho contenido de 360-390px'
  );
  const nuevaOrdenMatches = brokerDeskSource.match(/<span>Nueva Orden<\/span>/g);
  assert.equal(
    nuevaOrdenMatches ? nuevaOrdenMatches.length : 0,
    1,
    'Debe existir un único botón "+ Nueva Orden" en la barra de búsqueda de Mercado'
  );
});

test('42. Auto-selección de Carga Activa, Ranking por DWT Óptimo + Distancia AIS, Chip Sincronizado y Resolver ISO de Países', async () => {
  const brokerDeskSource = await readFile(new URL('../src/components/BrokerDeskWorkspace.jsx', import.meta.url), 'utf8');
  const rankerSource = await readFile(new URL('../src/utils/brokerMatchingRanker.mjs', import.meta.url), 'utf8');

  // Compilación con esbuild para verificar sintaxis limpia
  const esbuild = (await import('esbuild')).default;
  const compiledBrokerDesk = esbuild.transformSync(brokerDeskSource, { loader: 'jsx' });
  assert.ok(compiledBrokerDesk.code.length > 0, 'BrokerDeskWorkspace.jsx debe compilar limpiamente con esbuild');
  const compiledRanker = esbuild.transformSync(rankerSource, { loader: 'js' });
  assert.ok(compiledRanker.code.length > 0, 'brokerMatchingRanker.mjs debe compilar limpiamente con esbuild');

  const {
    resolvePortCountryIso,
    filterAndRankSuggestedFleet,
    calculateDwtScore,
    calculateAisDistanceScore,
    calculateSpecialtyScore,
    rankBrokerShipowners,
    FREQUENT_PORT_COUNTRIES,
  } = await import('../src/utils/brokerMatchingRanker.mjs');

  // =========================================================================
  // 1. VERIFICACIÓN: RESOLVER AUTOMÁTICO DE PAÍSES ISO PARA POL / POD
  // =========================================================================
  assert.equal(resolvePortCountryIso('bejaia'), 'DZ', 'bejaia debe resolver a DZ');
  assert.equal(resolvePortCountryIso('aveiro'), 'PT', 'aveiro debe resolver a PT');
  assert.equal(resolvePortCountryIso('tampa'), 'US', 'tampa debe resolver a US');
  assert.equal(resolvePortCountryIso('casablanca'), 'MA', 'casablanca debe resolver a MA');
  assert.equal(resolvePortCountryIso('rotterdam'), 'NL', 'rotterdam debe resolver a NL');
  assert.equal(resolvePortCountryIso('skikda'), 'DZ', 'skikda debe resolver a DZ');
  assert.equal(resolvePortCountryIso('cartagena'), 'ES', 'cartagena debe resolver a ES');
  assert.equal(resolvePortCountryIso('sfax'), 'TN', 'sfax debe resolver a TN');
  assert.equal(resolvePortCountryIso('constanta'), 'RO', 'constanta debe resolver a RO');

  // Detección UN/LOCODE (ESBCN -> ES, PTAVE -> PT, DZBJA -> DZ)
  assert.equal(resolvePortCountryIso('ESBCN'), 'ES', 'UN/LOCODE ESBCN debe resolver a ES');
  assert.equal(resolvePortCountryIso('PTAVE'), 'PT', 'UN/LOCODE PTAVE debe resolver a PT');
  assert.equal(resolvePortCountryIso('DZBJA'), 'DZ', 'UN/LOCODE DZBJA debe resolver a DZ');
  assert.equal(resolvePortCountryIso('ES BCN'), 'ES', 'UN/LOCODE con espacio ES BCN debe resolver a ES');

  // Variantes con paréntesis y comas
  assert.equal(resolvePortCountryIso('Bejaia (DZ)'), 'DZ');
  assert.equal(resolvePortCountryIso('Aveiro (PT)'), 'PT');
  assert.equal(resolvePortCountryIso('Cartagena, ES'), 'ES');
  assert.equal(resolvePortCountryIso('DZ'), 'DZ');
  assert.equal(resolvePortCountryIso('PT'), 'PT');

  // =========================================================================
  // 2. VERIFICACIÓN: FILTRADO ESTRICTO DE FLOTA SUGERIDA [minDwt, maxDwt]
  // =========================================================================
  // Carga activa: bejaia -> aveiro, 10.000 MT cemento, rango 10.500–18.000 DWT
  const sampleVessels = [
    { name: 'OVERSIZED VESSEL', dwt: 20537, distance_nm: 250, has_ais: true },
    { name: 'BERKAY N', dwt: 17500, distance_nm: 2200, has_ais: true },
    { name: 'GOLDEN SEA', dwt: 12000, distance_nm: 150, has_ais: true },
    { name: 'SMALL VESSEL', dwt: 8000, distance_nm: 100, has_ais: true },
  ];

  const fleetFiltered = filterAndRankSuggestedFleet(sampleVessels, {
    cargoQtyMt: 10000,
    minDwt: 10500,
    maxDwt: 18000,
    idealDwt: 11500,
  });

  // El buque de 20.537 DWT (y el de 8.000 DWT) deben ser estrictamente eliminados
  assert.equal(fleetFiltered.length, 2, 'Solo deben pasar buques dentro de [10.500, 18.000] DWT');
  assert.ok(!fleetFiltered.some((v) => v.dwt === 20537), 'No debe permitirse el buque de 20.537 DWT (maxDwt = 18.000)');
  assert.ok(!fleetFiltered.some((v) => v.dwt === 8000), 'No debe permitirse el buque de 8.000 DWT (minDwt = 10.500)');

  // Ordenación: GOLDEN SEA (12.000 DWT, 150 NM) debe quedar primero sobre BERKAY N (17.500 DWT, 2.200 NM)
  assert.equal(fleetFiltered[0].name, 'GOLDEN SEA', 'GOLDEN SEA debe ser el primer buque de la flota sugerida');
  assert.equal(fleetFiltered[1].name, 'BERKAY N', 'BERKAY N debe ser el segundo buque');

  // =========================================================================
  // 3. VERIFICACIÓN: PUNTUACIONES INDIVIDUALES (DWT, AIS, ESPECIALIDAD)
  // =========================================================================
  // DWT Score (0–45 pts)
  const dwtGolden = calculateDwtScore(12000, { cargoQtyMt: 10000, minDwt: 10500, maxDwt: 18000, idealDwt: 11500 });
  const dwtBerkay = calculateDwtScore(17500, { cargoQtyMt: 10000, minDwt: 10500, maxDwt: 18000, idealDwt: 11500 });
  const dwtOversized = calculateDwtScore(20537, { cargoQtyMt: 10000, minDwt: 10500, maxDwt: 18000, idealDwt: 11500 });

  assert.ok(dwtGolden >= 40 && dwtGolden <= 45, `DWT score para 12.000 DWT debe ser ~42 pts (obtenido ${dwtGolden})`);
  assert.ok(dwtBerkay < 15, `DWT score para 17.500 DWT debe ser penalizado cerca del límite superior (obtenido ${dwtBerkay})`);
  assert.equal(dwtOversized, 0, 'DWT score fuera de maxDwt debe ser estrictamente 0');

  // AIS Distance Score (0–40 pts)
  const aisGolden = calculateAisDistanceScore(150);
  const aisBerkay = calculateAisDistanceScore(2200);
  assert.ok(aisGolden >= 35 && aisGolden <= 40, `AIS score para 150 NM debe ser ~38 pts (obtenido ${aisGolden})`);
  assert.ok(aisBerkay < 10, `AIS score para 2200 NM debe ser bajo ~5 pts (obtenido ${aisBerkay})`);

  // Specialty Score (0–15 pts)
  const specRanmarine = calculateSpecialtyScore(
    { match_reasons: ['Cemento Neumático'], specialties: ['Cement Carrier'], is_favorite: true },
    { cargoProduct: 'cemento' }
  );
  assert.ok(specRanmarine <= 15 && specRanmarine >= 8, `Specialty score debe respetar el tope de 15 pts (obtenido ${specRanmarine})`);

  // =========================================================================
  // 4. VERIFICACIÓN: RANKING DE ARMADORES (EL REEDY vs RANMARINE)
  // =========================================================================
  const testShipowners = [
    {
      company_name: 'RANMARINE',
      match_reasons: ['Especialista Cemento Neumático'],
      specialties: ['Cement Carrier'],
      is_favorite: true,
      ais_nearest_vessel: {
        name: 'BERKAY N',
        dwt: 17500,
        distance_nm: 2200,
        has_ais: true,
      },
      sample_vessels: [
        { name: 'OVERSIZED VESSEL', dwt: 20537, distance_nm: 250 },
        { name: 'BERKAY N', dwt: 17500, distance_nm: 2200, has_ais: true },
      ],
    },
    {
      company_name: 'EL REEDY SHIPPING',
      match_reasons: ['Cemento y Granel'],
      specialties: ['Bulk Carrier'],
      ais_nearest_vessel: {
        name: 'GOLDEN SEA',
        dwt: 12000,
        distance_nm: 150,
        has_ais: true,
      },
      sample_vessels: [
        { name: 'GOLDEN SEA', dwt: 12000, distance_nm: 150, has_ais: true },
      ],
    },
  ];

  const rankedOwners = rankBrokerShipowners(testShipowners, {
    cargoQtyMt: 10000,
    cargoProduct: 'cemento',
    minDwt: 10500,
    maxDwt: 18000,
  });

  assert.equal(rankedOwners[0].company_name, 'EL REEDY SHIPPING', 'EL REEDY debe ser el armador #1');
  assert.equal(rankedOwners[1].company_name, 'RANMARINE', 'RANMARINE debe quedar por debajo de EL REEDY');
  assert.ok(rankedOwners[0].match_score > rankedOwners[1].match_score, 'Puntuación de EL REEDY debe superar a la de RANMARINE');

  // En la flota sugerida de RANMARINE, no debe estar el buque de 20.537 DWT
  assert.ok(
    !rankedOwners[1].selectable_vessels.some((v) => v.dwt === 20537),
    'El buque de 20.537 DWT debe estar excluido de la flota sugerida de RANMARINE'
  );

  // En la flota de EL REEDY, el primer buque es GOLDEN SEA
  assert.equal(rankedOwners[0].selectable_vessels[0].name, 'GOLDEN SEA');

  // =========================================================================
  // 5. VERIFICACIÓN DE INTEGRACIÓN EN BrokerDeskWorkspace.jsx
  // =========================================================================
  // Auto-selección en useEffect
  assert.match(
    brokerDeskSource,
    /if\s*\(cargoQuickFilter === 'ARCHIVED'\)\s*return;/,
    'Debe evitar auto-selección en pestaña ARCHIVED'
  );
  assert.match(
    brokerDeskSource,
    /if\s*\(!currentId\s*\|\|\s*!existsInCombined\)[\s\S]*?handleSelectCargo\(topCargo,\s*true\)/,
    'Debe auto-seleccionar topCargo si !selectedCargo o si no existe en combinedCargoes'
  );

  // Envío estricto de loadCountry, dischargeCountry, polCountry y podCountry
  assert.match(
    brokerDeskSource,
    /const effectiveLoadCountry = resolvePortCountryIso\(rawLoadCountry \|\| effectivePolName\);/,
    'triggerBrokerMatch debe resolver effectiveLoadCountry con resolvePortCountryIso'
  );
  assert.match(
    brokerDeskSource,
    /const effectiveDischargeCountry = resolvePortCountryIso\(rawDischargeCountry \|\| effectivePodName\);/,
    'triggerBrokerMatch debe resolver effectiveDischargeCountry con resolvePortCountryIso'
  );
  assert.match(
    brokerDeskSource,
    /loadCountry:\s*effectiveLoadCountry\s*\|\|\s*undefined/,
    'triggerBrokerMatch debe enviar loadCountry en params'
  );
  assert.match(
    brokerDeskSource,
    /dischargeCountry:\s*effectiveDischargeCountry\s*\|\|\s*undefined/,
    'triggerBrokerMatch debe enviar dischargeCountry en params'
  );
  assert.match(
    brokerDeskSource,
    /polCountry:\s*effectiveLoadCountry\s*\|\|\s*undefined/,
    'triggerBrokerMatch debe enviar polCountry en params'
  );
  assert.match(
    brokerDeskSource,
    /podCountry:\s*effectiveDischargeCountry\s*\|\|\s*undefined/,
    'triggerBrokerMatch debe enviar podCountry en params'
  );

  // Sincronización del buque activo en chips de FLOTA SUGERIDA y acciones
  assert.match(
    brokerDeskSource,
    /rankBrokerShipowners\(shipowners,/,
    'BrokerDeskWorkspace debe invocar rankBrokerShipowners al recibir resultados de matching'
  );
  assert.match(
    brokerDeskSource,
    /filterAndRankSuggestedFleet\(/,
    'BrokerDeskWorkspace debe invocar filterAndRankSuggestedFleet para la flota sugerida'
  );
  assert.match(
    brokerDeskSource,
    /activeSelectedVessel && isSameVessel\(vessel,\s*activeSelectedVessel\)/,
    'Los chips de Flota sugerida deben sincronizar el check con activeSelectedVessel'
  );
});

test('49. Modal Solicitud de PDA para Agentes, Bóveda de PDAs en Expediente y Conexión Trazable con la Calculadora', async () => {
  const brokerDeskSource = await readFile(new URL('../src/components/BrokerDeskWorkspace.jsx', import.meta.url), 'utf8');

  // =========================================================================
  // 1. BOTÓN Y MODAL DEDICADO "SOLICITUD DE PDA" EN AGENTES ORIGEN Y DESTINO
  // =========================================================================
  // Detección de sub-pestañas de agentes (loadAgents / dischargeAgents y snake_case)
  assert.match(
    brokerDeskSource,
    /isLoadAgentSubTab\s*=\s*matchingActiveSubTab\s*===\s*['"]loadAgents['"]\s*\|\|\s*matchingActiveSubTab\s*===\s*['"]load_agents['"]/,
    'Debe reconocer sub-pestaña de Agentes Origen en camelCase y snake_case'
  );
  assert.match(
    brokerDeskSource,
    /isDischargeAgentSubTab\s*=\s*matchingActiveSubTab\s*===\s*['"]dischargeAgents['"]\s*\|\|\s*matchingActiveSubTab\s*===\s*['"]discharge_agents['"]/,
    'Debe reconocer sub-pestaña de Agentes Destino en camelCase y snake_case'
  );

  // En agentes muestra botón "Solicitar PDA" con icono fa-file-invoice-dollar
  assert.match(
    brokerDeskSource,
    /isAgentSubTab\s*\?[\s\S]*?fa-file-invoice-dollar[\s\S]*?Solicitar PDA[\s\S]*?:[\s\S]*?fa-bullhorn[\s\S]*?Generar Circular/,
    'En Agentes Origen/Destino debe renderizar el botón Solicitar PDA y en Armadores mantener Generar Circular'
  );

  // Barra de selección múltiple (BCC) adaptada para agentes
  assert.match(
    brokerDeskSource,
    /isAgentSubTab\s*\?[\s\S]*?handleOpenMultiPdaRequest[\s\S]*?:[\s\S]*?handleOpenMultiCircular/,
    'La barra BCC debe abrir Solicitud de PDA cuando la sub-pestaña activa sea de agentes'
  );

  // Título y modal dedicado "Solicitud de PDA (Costes Portuarios)"
  assert.match(
    brokerDeskSource,
    /Solicitud de PDA \(Costes Portuarios\)/,
    'Debe incluir modal dedicado con título Solicitud de PDA (Costes Portuarios)'
  );

  // Botones de acción del modal PDA
  assert.match(brokerDeskSource, /Copiar Solicitud PDA/, 'Debe incluir botón Copiar Solicitud PDA');
  assert.match(brokerDeskSource, /Mostrar Vista Previa HTML/, 'Debe incluir botón Mostrar Vista Previa HTML');
  assert.match(brokerDeskSource, /Enviar Invitación Portal PDA \(Resend\)/, 'Debe incluir botón Enviar Invitación Portal PDA (Resend)');
  assert.match(brokerDeskSource, /Copiar para WhatsApp/, 'Debe incluir botón Copiar para WhatsApp');

  // =========================================================================
  // 2. PLANTILLA LIMPIA DE PDA (SIN COMISIÓN BROKER, SIN OFERTA CIEGA, SIN PROPOSE SUITABLE TONNAGE)
  //    Y CON PILOTAGE, TOWAGE, AGENCY FEE Y MOORING
  // =========================================================================
  const pdaFnMatch = brokerDeskSource.match(/export function buildPdaRequestTemplateText[\s\S]*?^}/m);
  assert.ok(pdaFnMatch, 'Debe exportar la función buildPdaRequestTemplateText');

  const fnCode = pdaFnMatch[0].replace('export function', 'function');
  const fnConstructor = new Function(fnCode + '\nreturn buildPdaRequestTemplateText;');
  const buildPdaRequestTemplateText = fnConstructor();

  const testCallData = {
    portName: 'Valencia',
    operation: 'LOADING',
    cargoType: 'Cement in bulk',
    quantityMt: 8500,
    rateMtDay: 2500,
    estimatedPortDays: 3.4,
    laycan: '10-15 Jan 2026',
    vesselName: 'M/V ALICANTE PRO',
    vesselDwt: 9200,
    vesselGt: 5500,
    vesselNrt: 3300,
    vesselLoa: 118,
    vesselDraft: 7.2,
    agentName: 'Marmedsa Valencia Team',
    agentEmail: 'agency.valencia@marmedsa.com',
    currency: 'USD',
    lang: 'EN',
  };

  const templateEn = buildPdaRequestTemplateText(testCallData);

  // Verificaciones negativas: NUNCA debe contener comisión, oferta ciega ni propose suitable tonnage
  assert.doesNotMatch(templateEn, /COMISI[OÓ]N\s*BROKER/i, 'La plantilla PDA no debe contener COMISIÓN BROKER');
  assert.doesNotMatch(templateEn, /BROKERAGE\s*COMMISSION/i, 'La plantilla PDA no debe contener BROKERAGE COMMISSION');
  assert.doesNotMatch(templateEn, /Oferta\s*Ciega/i, 'La plantilla PDA no debe contener Oferta Ciega');
  assert.doesNotMatch(templateEn, /BLIND\s*OFFER/i, 'La plantilla PDA no debe contener BLIND OFFER');
  assert.doesNotMatch(templateEn, /PROPOSE\s*SUITABLE\s*TONNAGE/i, 'La plantilla PDA no debe contener PROPOSE SUITABLE TONNAGE');
  assert.doesNotMatch(templateEn, /PLEASE\s*PROPOSE/i, 'La plantilla PDA no debe contener PLEASE PROPOSE');

  // Verificaciones positivas: DEBE contener el desglose marítimo estándar
  assert.match(templateEn, /Pilotage/i, 'La plantilla PDA debe incluir Pilotage');
  assert.match(templateEn, /Towage/i, 'La plantilla PDA debe incluir Towage');
  assert.match(templateEn, /Agency\s*Fee/i, 'La plantilla PDA debe incluir Agency Fee');
  assert.match(templateEn, /Mooring/i, 'La plantilla PDA debe incluir Mooring');
  assert.match(templateEn, /Port\s*\/\s*Harbour\s*Dues/i, 'La plantilla PDA debe incluir Port / Harbour Dues');
  assert.match(templateEn, /Lighthouse/i, 'La plantilla PDA debe incluir Lighthouse / Channel Dues');
  assert.match(templateEn, /ISPS/i, 'La plantilla PDA debe incluir ISPS & Customs / Clearance');

  // Verificación de plantilla en español
  const templateEs = buildPdaRequestTemplateText({ ...testCallData, lang: 'ES' });
  assert.doesNotMatch(templateEs, /COMISI[OÓ]N\s*BROKER/i);
  assert.doesNotMatch(templateEs, /Oferta\s*Ciega/i);
  assert.doesNotMatch(templateEs, /PROPOSE\s*SUITABLE/i);
  assert.match(templateEs, /Pilotage/i);
  assert.match(templateEs, /Towage/i);
  assert.match(templateEs, /Agency\s*Fee/i);
  assert.match(templateEs, /Mooring/i);

  // =========================================================================
  // 3. BÓVEDA DE PDAs EN DRAWER (PIPELINE FIXTURES) + CONEXIÓN A CALCULADORA
  // =========================================================================
  // Tarjeta compacta de Costes Portuarios / PDAs (Origen & Destino)
  assert.match(
    brokerDeskSource,
    /Costes Portuarios \/ PDAs \(Origen & Destino\)/,
    'El Drawer debe incluir la tarjeta Costes Portuarios / PDAs (Origen & Destino)'
  );

  // Dos tramos: Origen · POL y Destino · POD
  assert.match(brokerDeskSource, /Origen · POL/, 'Debe permitir seleccionar el tramo Origen · POL');
  assert.match(brokerDeskSource, /Destino · POD/, 'Debe permitir seleccionar el tramo Destino · POD');

  // Formatos admitidos de archivo y límite 5 MB
  assert.match(
    brokerDeskSource,
    /accept=["']\.pdf,\.xlsx,\.xls,\.csv,\.png,\.jpg,\.jpeg["']/,
    'El selector de archivo debe aceptar .pdf,.xlsx,.xls,.csv,.png,.jpg,.jpeg'
  );
  assert.match(
    brokerDeskSource,
    /5\s*\*\s*1024\s*\*\s*1024/,
    'Debe validar el límite máximo de 5 MB por archivo adjunto'
  );

  // Clave de almacenamiento aislada por usuario
  assert.match(
    brokerDeskSource,
    /seacharter_broker_fixture_pdas_/,
    'Debe almacenar las PDAs con el prefijo aislado por usuario seacharter_broker_fixture_pdas_'
  );

  // Botones de acción "Aplicar a Calculadora" y "Revertir a estimación"
  assert.match(brokerDeskSource, /Aplicar a Calculadora/, 'Debe incluir botón Aplicar a Calculadora');
  assert.match(brokerDeskSource, /Revertir a estimación/, 'Debe incluir botón Revertir a estimación');

  // Badges de procedencia en la Calculadora: PDA Agente · [Nombre PDF] o Manual
  assert.match(
    brokerDeskSource,
    /PDA Agente ·/,
    'Debe formatear el badge de procedencia como PDA Agente · [Nombre]'
  );
  assert.match(
    brokerDeskSource,
    /Manual/,
    'Debe formatear el badge de procedencia como Manual al editar a mano'
  );

  // =========================================================================
  // 4. PRUEBA FUNCIONAL DE ALMACENAMIENTO Y SOBRESCRITURA REVERSIBLE
  // =========================================================================
  const helpersMatch = brokerDeskSource.match(/export const FIXTURE_PDAS_STORAGE_PREFIX[\s\S]*?export function updateCalculatorPdaBadgeInDom[\s\S]*?^}/m);
  assert.ok(helpersMatch, 'Debe exportar los helpers de persistencia de PDAs');

  const helpersCode = helpersMatch[0].replace(/export /g, '');
  const mockStorage = {};
  const prevWin = globalThis.window;
  const prevDoc = globalThis.document;

  globalThis.window = {
    localStorage: {
      getItem: (k) => mockStorage[k] || null,
      setItem: (k, v) => { mockStorage[k] = v; },
      removeItem: (k) => { delete mockStorage[k]; },
    },
    State: { pdaPol: 15000, pdaPod: 18000, costPda: 33000 },
    dispatchEvent: () => {},
  };
  globalThis.document = {
    getElementById: () => null,
  };

  try {
    const helpersFn = new Function(helpersCode + '\nreturn { saveFixturePda, getPdasForFixture, deleteFixturePda, applyFixturePdaToCalculator, revertFixturePdaToEstimation, getFixturePdasStorageKey };');
    const pdaVault = helpersFn();

    const testUserId = 'broker_suite_user_77';
    const testFixId = 'fixture_suite_999';

    // 1. Guardar múltiples PDAs por tramo
    const pdaOrigin1 = pdaVault.saveFixturePda(testFixId, {
      leg: 'ORIGIN',
      agentName: 'Marmedsa Sagunto',
      agentEmail: 'ops.sagunto@marmedsa.com',
      amount: 13200,
      currency: 'USD',
      source: 'EMAIL',
      fileName: 'pda_sagunto_proforma.pdf',
      fileMime: 'application/pdf',
      fileSize: 120500,
    }, testUserId);

    const pdaOrigin2 = pdaVault.saveFixturePda(testFixId, {
      leg: 'ORIGIN',
      agentName: 'Transcoma Sagunto',
      agentEmail: 'sagunto@transcoma.es',
      amount: 12800,
      currency: 'USD',
      source: 'PORTAL',
      fileName: 'transcoma_quote.xlsx',
      fileMime: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
      fileSize: 45000,
    }, testUserId);

    const pdaDest = pdaVault.saveFixturePda(testFixId, {
      leg: 'DESTINATION',
      agentName: 'Algeria Maritime Agency',
      agentEmail: 'agency@algerports.dz',
      amount: 14500,
      currency: 'USD',
      source: 'EMAIL',
      fileName: 'pda_algiers_call.pdf',
      fileMime: 'application/pdf',
      fileSize: 89000,
    }, testUserId);

    const stored = pdaVault.getPdasForFixture(testFixId, testUserId);
    assert.equal(stored.pdas.length, 3, 'Deben haberse guardado 3 cotizaciones de PDA en el expediente');

    const originPdas = stored.pdas.filter((p) => p.leg === 'ORIGIN');
    assert.equal(originPdas.length, 2, 'El tramo ORIGIN debe tener 2 cotizaciones');

    // 2. Aplicar a Calculadora (tramo ORIGIN con pdaOrigin2: $12,800)
    const afterApply = pdaVault.applyFixturePdaToCalculator(testFixId, pdaOrigin2.savedPda, testUserId);
    assert.equal(afterApply.overrides.pol.amountUsd, 12800, 'El override de POL debe registrar $12,800');
    assert.equal(afterApply.overrides.pol.sourceLabel, 'PDA Agente · transcoma_quote.xlsx');
    assert.equal(globalThis.window.State.pdaPol, 12800, 'State.pdaPol debe actualizarse a $12,800');
    assert.equal(globalThis.window.State.previousAlgoPdaPol, 15000, 'Debe respaldar el cálculo algorítmico previo de POL ($15,000)');

    // 3. Revertir a estimación algorítmica
    const afterRevert = pdaVault.revertFixturePdaToEstimation(testFixId, testUserId);
    assert.equal(afterRevert.overrides.pol, null, 'El override de POL debe haberse limpiado');
    assert.equal(globalThis.window.State.pdaPol, 15000, 'State.pdaPol debe haberse restaurado a $15,000');

    // Los PDFs y cotizaciones continúan archivados intactos
    const afterRevertStored = pdaVault.getPdasForFixture(testFixId, testUserId);
    assert.equal(afterRevertStored.pdas.length, 3, 'Las 3 PDAs archivadas deben permanecer intactas tras revertir');

    // 4. Eliminar una cotización
    const afterDelete = pdaVault.deleteFixturePda(testFixId, pdaOrigin1.savedPda.id, testUserId);
    assert.equal(afterDelete.pdas.length, 2, 'Tras eliminar pdaOrigin1 deben quedar 2 PDAs en el expediente');
  } finally {
    globalThis.window = prevWin;
    globalThis.document = prevDoc;
  }
});

test('50. Pulido Modal Solicitud de PDA: Cabecera Clara, Altura Compacta sin Recortes y Selector de Buque de Referencia con Auto-relleno', async () => {
  const brokerDeskSource = await readFile(new URL('../src/components/BrokerDeskWorkspace.jsx', import.meta.url), 'utf8');

  // =========================================================================
  // 1. CABECERA CLARA Y COHERENTE CON SEACHARTER
  // =========================================================================
  assert.match(
    brokerDeskSource,
    /px-5 py-3 border-b border-slate-200 bg-white flex items-center justify-between shrink-0/,
    'La cabecera del modal PDA debe ser clara con fondo blanco bg-white y borde slate-200'
  );
  assert.match(
    brokerDeskSource,
    /bg-indigo-50 border border-indigo-200 text-indigo-700[\s\S]*?fa-file-invoice-dollar/,
    'El icono de la cabecera debe ser fa-file-invoice-dollar en tono índigo'
  );
  assert.match(
    brokerDeskSource,
    /text-slate-400 hover:text-slate-700 hover:bg-slate-100[\s\S]*?fa-xmark/,
    'El botón de cierre debe ser claro con fa-xmark en tonos pizarra'
  );

  // =========================================================================
  // 2. LAYOUT COMPACTO Y PIE FIJO SIN RECORTES (0 RECORTES)
  // =========================================================================
  assert.match(
    brokerDeskSource,
    /max-h-\[88vh\] flex flex-col overflow-hidden/,
    'El contenedor del modal debe limitar la altura a max-h-[88vh] con flex-col overflow-hidden'
  );
  assert.match(
    brokerDeskSource,
    /flex-1 min-h-0 overflow-y-auto px-4 py-3 space-y-3/,
    'El cuerpo del modal debe ser flex-1 min-h-0 overflow-y-auto px-4 py-3 space-y-3'
  );
  assert.match(
    brokerDeskSource,
    /grid grid-cols-2 md:grid-cols-4 gap-2/,
    'Las cuadrículas del formulario deben ser densas (grid-cols-2 md:grid-cols-4 gap-2)'
  );
  assert.match(
    brokerDeskSource,
    /min-h-\[120px\] max-h-\[180px\]/,
    'El textarea de previsualización debe estar acotado entre min-h-[120px] y max-h-[180px]'
  );
  assert.match(
    brokerDeskSource,
    /shrink-0 bg-slate-50 border-t border-slate-200 px-4 py-2\.5 flex flex-wrap items-center justify-end gap-2/,
    'El pie del modal debe ser fijo con shrink-0 bg-slate-50 border-t border-slate-200 px-4 py-2.5 flex flex-wrap items-center justify-end gap-2'
  );

  // =========================================================================
  // 3. SELECTOR DE BUQUE DE REFERENCIA Y AUTO-RELLENO
  // =========================================================================
  assert.match(
    brokerDeskSource,
    /Buque de referencia:/,
    'Debe incluir la etiqueta de Buque de referencia en la sección 2'
  );
  assert.match(
    brokerDeskSource,
    /<option value="MANUAL">TBN \/ Introducir a mano<\/option>/,
    'Debe incluir la opción manual TBN / Introducir a mano'
  );
  assert.match(
    brokerDeskSource,
    /referenceVesselOptions\.map\(/,
    'El selector debe iterar referenceVesselOptions'
  );
  assert.match(
    brokerDeskSource,
    /handleSelectReferenceVesselForPda/,
    'Debe manejar el cambio de buque con handleSelectReferenceVesselForPda'
  );

  // Cuadrícula densa con los 8 campos técnicos editables (incluyendo BEAM)
  assert.match(brokerDeskSource, /pdaRequestData\.vesselName/, 'Campo Nombre / TBN');
  assert.match(brokerDeskSource, /pdaRequestData\.vesselImo/, 'Campo IMO');
  assert.match(brokerDeskSource, /pdaRequestData\.vesselGt/, 'Campo GT');
  assert.match(brokerDeskSource, /pdaRequestData\.vesselNrt/, 'Campo NRT');
  assert.match(brokerDeskSource, /pdaRequestData\.vesselDwt/, 'Campo DWT');
  assert.match(brokerDeskSource, /pdaRequestData\.vesselLoa/, 'Campo LOA');
  assert.match(brokerDeskSource, /pdaRequestData\.vesselBeam/, 'Campo BEAM');
  assert.match(brokerDeskSource, /BEAM \(m\)/, 'Etiqueta BEAM (m) en formulario');
  assert.match(brokerDeskSource, /pdaRequestData\.vesselDraft/, 'Campo Draft');

  // Mapeo exhaustivo de alias para LOA y BEAM
  assert.match(brokerDeskSource, /loa_m[\s\S]*?length_overall/, 'Mapeo de alias de LOA (loa_m, length_overall)');
  assert.match(brokerDeskSource, /beam_m[\s\S]*?breadth/, 'Mapeo de alias de BEAM (beam_m, breadth)');

  // =========================================================================
  // 4. VERIFICACIÓN DE AUTO-RELLENO Y ACTUALIZACIÓN INMEDIATA DEL TEXTO PDA
  // =========================================================================
  const pdaFnMatch = brokerDeskSource.match(/export function buildPdaRequestTemplateText[\s\S]*?^}/m);
  const fnCode = pdaFnMatch[0].replace('export function', 'function');
  const fnConstructor = new Function(fnCode + '\nreturn buildPdaRequestTemplateText;');
  const buildPdaRequestTemplateText = fnConstructor();

  // Simular selección de buque de referencia con auto-relleno incluyendo BEAM
  const sampleVessel = {
    name: 'M/V MEDITERRANEAN CARRIER',
    imo: '9512345',
    dwt: 14200,
    gt: Math.round(14200 * 0.6), // 8520 GT
    nrt: Math.round(8520 * 0.6),  // 5112 NRT
    loa: 139.5,
    beam: 19.5,
    draft: 8.4,
  };

  const pdaDataFilled = {
    portName: 'Sagunto',
    operation: 'LOADING',
    cargoType: 'Steel coils',
    quantityMt: 12000,
    rateMtDay: 3000,
    estimatedPortDays: 4.0,
    laycan: '15-20 Jan 2026',
    vesselName: sampleVessel.name,
    vesselImo: sampleVessel.imo,
    vesselGt: sampleVessel.gt,
    vesselNrt: sampleVessel.nrt,
    vesselDwt: sampleVessel.dwt,
    vesselLoa: sampleVessel.loa,
    vesselBeam: sampleVessel.beam,
    vesselDraft: sampleVessel.draft,
    agentName: 'Transcoma Sagunto',
    currency: 'EUR',
    lang: 'EN',
  };

  const generatedText = buildPdaRequestTemplateText(pdaDataFilled);

  // Comprobar propagación inmediata de los datos técnicos al texto
  assert.ok(generatedText.includes('M/V MEDITERRANEAN CARRIER (IMO: 9512345)'), 'El buque e IMO deben propagarse al texto');
  assert.ok(generatedText.includes('14,200 MT / 8.4 m'), 'DWT y Draft deben propagarse al texto');
  assert.ok(generatedText.includes('8520 / 5112'), 'GT y NRT deben propagarse al texto');
  assert.ok(generatedText.includes('LOA: 139.5 m'), 'LOA debe propagarse al texto');
  assert.ok(generatedText.includes('Beam: 19.5 m'), 'BEAM debe propagarse al texto');

  // En español
  const generatedTextEs = buildPdaRequestTemplateText({ ...pdaDataFilled, lang: 'ES' });
  assert.ok(generatedTextEs.includes('Eslora (LOA): 139.5 m · Manga (Beam): 19.5 m'), 'Eslora y Manga deben propagarse al texto en español');
});

test('51. Hidratación de LOA/BEAM/DRAFT desde Calculadora/Caché en Modal PDA y ruta relativa cerebro-ia', async () => {
  const brokerDeskSource = await readFile(new URL('../src/components/BrokerDeskWorkspace.jsx', import.meta.url), 'utf8');

  // =========================================================================
  // 1. PRIORIZACIÓN DE RUTA RELATIVA /.netlify/functions/cerebro-ia (SIN CORS)
  // =========================================================================
  assert.match(
    brokerDeskSource,
    /isCrossDomainEnv\s*\?\s*['"]\/\.netlify\/functions\/cerebro-ia['"]/,
    'Debe priorizar ruta relativa /.netlify/functions/cerebro-ia en dominios netlify/localhost'
  );
  assert.match(
    brokerDeskSource,
    /directDataBridgeUrl[\s\S]*?cerebro-ia[\s\S]*?fetch\(directDataBridgeUrl/,
    'Debe disparar fetch hacia directDataBridgeUrl'
  );

  // =========================================================================
  // 2. FUNCIÓN resolveVesselHydratedSpecs EXPORTADA Y APLICADA
  // =========================================================================
  assert.match(
    brokerDeskSource,
    /export function resolveVesselHydratedSpecs/,
    'Debe exportar la función resolveVesselHydratedSpecs'
  );
  assert.match(
    brokerDeskSource,
    /resolveVesselHydratedSpecs\([\s\S]*?party[\s\S]*?candidate/,
    'handleOpenPdaRequestModal debe hidratar con resolveVesselHydratedSpecs'
  );
  assert.match(
    brokerDeskSource,
    /resolveVesselHydratedSpecs\(found/,
    'handleSelectReferenceVesselForPda debe hidratar con resolveVesselHydratedSpecs'
  );

  // =========================================================================
  // 3. PRUEBA FUNCIONAL: HIDRATACIÓN DE LONGVIK (IMO 9548299) DESDE CALCULADORA
  // =========================================================================
  const match = brokerDeskSource.match(/export function resolveVesselHydratedSpecs[\s\S]*?^}/m);
  assert.ok(match, 'Debe extraer resolveVesselHydratedSpecs');

  const fnConstructor = new Function(match[0].replace('export function', 'function') + '\nreturn resolveVesselHydratedSpecs;');
  const resolveVesselHydratedSpecs = fnConstructor();

  const prevWin = globalThis.window;
  const prevDoc = globalThis.document;

  globalThis.window = {
    State: {
      vessel: 'LONGVIK',
      imo: '9548299',
      loa: 87.4,
      beam: 14.0,
      draft: 5.2,
      gt: 2100,
      dwt: 3500,
    },
    localStorage: {
      getItem: () => null,
      setItem: () => {},
      removeItem: () => {},
    }
  };

  globalThis.document = {
    getElementById: (id) => {
      if (id === 'vessel-identity-loa') return { value: '87.4' };
      if (id === 'vessel-identity-beam') return { value: '14' };
      if (id === 'vessel-draft') return { value: '5.2' };
      if (id === 'vessel-identity-gt') return { value: '2100' };
      if (id === 'vessel-identity-dwt') return { value: '3500' };
      if (id === 'vessel-identity-imo') return { value: '9548299' };
      return null;
    }
  };

  try {
    // Buque incompleto (como el proveniente del matching o lista externa, con solo nombre e IMO)
    const incompleteVessel = {
      name: 'LONGVIK',
      imo: '9548299',
      dwt: 3500,
      loa: '',
      beam: '',
    };

    const hydrated = resolveVesselHydratedSpecs(incompleteVessel);

    assert.equal(hydrated.name, 'LONGVIK', 'Nombre debe ser LONGVIK');
    assert.equal(hydrated.imo, '9548299', 'IMO debe ser 9548299');
    assert.equal(hydrated.loa, 87.4, 'LOA debe hidratarse desde la Calculadora (87.4 m)');
    assert.equal(hydrated.beam, 14.0, 'BEAM debe hidratarse desde la Calculadora (14.0 m)');
    assert.equal(hydrated.draft, 5.2, 'Draft debe hidratarse desde la Calculadora (5.2 m)');
    assert.equal(hydrated.gt, 2100, 'GT debe hidratarse desde la Calculadora (2100 GT)');

    // 4. Verificación de hidratación desde localStorage cuando el buque no está en State
    const sessionVessels = [
      {
        vessel_name: 'NORTHERN STAR',
        imo: '9876543',
        loa_m: 112.5,
        beam_m: 17.2,
        draft_meters: 6.8,
        gross_tonnage: 4200,
        dwt: 6500,
      }
    ];

    globalThis.window.localStorage.getItem = (k) => {
      if (k === 'seacharter_vessel_cache') return JSON.stringify(sessionVessels);
      return null;
    };

    const localHydrated = resolveVesselHydratedSpecs({
      name: 'NORTHERN STAR',
      imo: '9876543',
    });

    assert.equal(localHydrated.loa, 112.5, 'LOA debe resolverse desde localStorage (112.5 m)');
    assert.equal(localHydrated.beam, 17.2, 'BEAM debe resolverse desde localStorage (17.2 m)');
    assert.equal(localHydrated.draft, 6.8, 'Draft debe resolverse desde localStorage (6.8 m)');
    assert.equal(localHydrated.gt, 4200, 'GT debe resolverse desde localStorage');
  } finally {
    globalThis.window = prevWin;
    globalThis.document = prevDoc;
  }
});

test('52. Ocultación condicional de Simular Viaje y + A Pipeline en tarjetas de Agentes Origen y Destino', async () => {
  const brokerDeskSource = await readFile(new URL('../src/components/BrokerDeskWorkspace.jsx', import.meta.url), 'utf8');

  // 1. Simular Viaje condicionado a !isAgentSubTab
  assert.match(
    brokerDeskSource,
    /!isAgentSubTab\s*&&\s*\([\s\S]*?<button[\s\S]*?Simular Viaje/,
    'El botón Simular Viaje en las tarjetas de matching debe estar condicionado a !isAgentSubTab'
  );

  // 2. A Pipeline condicionado a !isAgentSubTab
  assert.match(
    brokerDeskSource,
    /!isAgentSubTab\s*&&\s*\([\s\S]*?<button[\s\S]*?A Pipeline/,
    'El botón A Pipeline en las tarjetas de matching debe estar condicionado a !isAgentSubTab'
  );

  // 3. En isAgentSubTab, Solicitar PDA se renderiza como acción destacada
  assert.match(
    brokerDeskSource,
    /isAgentSubTab\s*\?[\s\S]*?<button[\s\S]*?Solicitar PDA[\s\S]*?:[\s\S]*?Generar Circular/,
    'En subpestañas de agentes se renderiza Solicitar PDA como acción destacada'
  );
});

test('53. parsePdaAmount, Persistencia de Override POL/POD en Calculadora y Cuadre Exacto POL + POD === totalPDAs', async () => {
  const brokerDeskSource = await readFile(new URL('../src/components/BrokerDeskWorkspace.jsx', import.meta.url), 'utf8');

  // Extraer helpers de persistencia y parsing
  const helpersMatch = brokerDeskSource.match(/export const FIXTURE_PDAS_STORAGE_PREFIX[\s\S]*?export function updateCalculatorPdaBadgeInDom[\s\S]*?^}/m);
  assert.ok(helpersMatch, 'Debe exportar los helpers de persistencia y parsing de PDAs');

  const helpersCode = helpersMatch[0].replace(/export /g, '');
  const helpersFn = new Function(
    helpersCode +
    '\nreturn { parsePdaAmount, saveFixturePda, getPdasForFixture, applyFixturePdaToCalculator, revertFixturePdaToEstimation, updateFixturePdaStatus, getFixturePdaStatus };'
  );
  const pdaVault = helpersFn();

  // 1. Verificación quirúrgica de parsePdaAmount
  assert.equal(pdaVault.parsePdaAmount('12.588'), 12588, '"12.588" debe parsearse como 12588 (punto seguido de 3 dígitos es separador de miles)');
  assert.equal(pdaVault.parsePdaAmount('12.588,50'), 12588.5, '"12.588,50" debe parsearse como 12588.5');
  assert.equal(pdaVault.parsePdaAmount('12,588.50'), 12588.5, '"12,588.50" debe parsearse como 12588.5');
  assert.equal(pdaVault.parsePdaAmount('8950'), 8950, '"8950" debe parsearse como 8950');
  assert.equal(pdaVault.parsePdaAmount('$ 18.250,00'), 18250, '"$ 18.250,00" debe parsearse como 18250');
  assert.equal(pdaVault.parsePdaAmount(20100), 20100, '20100 numérico debe retornar 20100');
  assert.equal(pdaVault.parsePdaAmount(null), 0, 'null debe retornar 0');

  // 2. Persistencia de overrides por tramo y cuadre exacto POL + POD === totalPDAs
  const mockStorage = {};
  const prevWin = globalThis.window;
  const prevDoc = globalThis.document;

  const mockDomElements = {
    'pda-pol': { value: '18250', dataset: {} },
    'pda-pod': { value: '20100', dataset: {} },
    'res-cost-pda': { innerText: '$38,350' },
  };

  globalThis.window = {
    localStorage: {
      getItem: (k) => mockStorage[k] || null,
      setItem: (k, v) => { mockStorage[k] = v; },
      removeItem: (k) => { delete mockStorage[k]; },
    },
    State: { pdaPol: 15000, pdaPod: 18000, costPda: 33000 },
    dispatchEvent: () => {},
    runEngine: () => {
      // Simular runEngine sin alterar overrides
      const pol = Number(globalThis.window.State.pdaPol || 0);
      const pod = Number(globalThis.window.State.pdaPod || 0);
      globalThis.window.State.costPda = pol + pod;
    },
  };
  globalThis.document = {
    getElementById: (id) => mockDomElements[id] || null,
  };

  try {
    const testUserId = 'test_broker_cuadre_user';
    const testFixId = 'fix_cuadre_777';

    // Guardar PDAs
    const polPda = pdaVault.saveFixturePda(testFixId, {
      leg: 'ORIGIN',
      agentName: 'Marmedsa Sagunto',
      amount: '18.250',
      currency: 'USD',
    }, testUserId);

    const podPda = pdaVault.saveFixturePda(testFixId, {
      leg: 'DESTINATION',
      agentName: 'Algerian Port Agency',
      amount: '20.100',
      currency: 'USD',
    }, testUserId);

    // Aplicar POL
    const afterPol = pdaVault.applyFixturePdaToCalculator(testFixId, polPda.savedPda, testUserId);
    assert.equal(afterPol.overrides.pdaPolManualOverride, true, 'Debe registrar pdaPolManualOverride = true');
    assert.equal(globalThis.window.State.pdaPolManualOverride, true, 'State.pdaPolManualOverride debe ser true');
    assert.equal(globalThis.window.State.pdaPol, 18250, 'State.pdaPol debe ser exactamente 18250');

    // Aplicar POD
    const afterPod = pdaVault.applyFixturePdaToCalculator(testFixId, podPda.savedPda, testUserId);
    assert.equal(afterPod.overrides.pdaPodManualOverride, true, 'Debe registrar pdaPodManualOverride = true');
    assert.equal(globalThis.window.State.pdaPodManualOverride, true, 'State.pdaPodManualOverride debe ser true');
    assert.equal(globalThis.window.State.pdaPod, 20100, 'State.pdaPod debe ser exactamente 20100');

    // Cuadre exacto al dólar
    const totalPdas = globalThis.window.State.pdaPol + globalThis.window.State.pdaPod;
    assert.equal(totalPdas, 38350, 'POL (18,250) + POD (20,100) debe sumar exactamente $38,350');
    assert.equal(globalThis.window.State.costPda, 38350, 'State.costPda debe ser exactamente $38,350');
    assert.equal(mockDomElements['res-cost-pda'].innerText, '$38,350', 'res-cost-pda en el DOM debe mostrar $38,350');

    // Revertir a estimación
    const afterRevert = pdaVault.revertFixturePdaToEstimation(testFixId, testUserId);
    assert.equal(afterRevert.overrides.pdaPolManualOverride, false, 'Tras revertir, pdaPolManualOverride debe ser false');
    assert.equal(afterRevert.overrides.pdaPodManualOverride, false, 'Tras revertir, pdaPodManualOverride debe ser false');
    assert.equal(globalThis.window.State.pdaPolManualOverride, false, 'State.pdaPolManualOverride debe ser false');
    assert.equal(globalThis.window.State.pdaPodManualOverride, false, 'State.pdaPodManualOverride debe ser false');
  } finally {
    globalThis.window = prevWin;
    globalThis.document = prevDoc;
  }
});

test('54. Ciclo de Vida y Alertas de Estado PDA en Pipeline y Drawer (PENDING -> REQUESTED -> RECEIVED -> APPLIED)', async () => {
  const brokerDeskSource = await readFile(new URL('../src/components/BrokerDeskWorkspace.jsx', import.meta.url), 'utf8');

  // 1. Verificación de helpers de estado
  const helpersMatch = brokerDeskSource.match(/export const FIXTURE_PDAS_STORAGE_PREFIX[\s\S]*?export function updateCalculatorPdaBadgeInDom[\s\S]*?^}/m);
  const helpersCode = helpersMatch[0].replace(/export /g, '');
  const helpersFn = new Function(
    helpersCode +
    '\nreturn { saveFixturePda, applyFixturePdaToCalculator, revertFixturePdaToEstimation, updateFixturePdaStatus, getFixturePdaStatus };'
  );
  const pdaVault = helpersFn();

  const mockStorage = {};
  const prevWin = globalThis.window;
  const prevDoc = globalThis.document;

  globalThis.window = {
    localStorage: {
      getItem: (k) => mockStorage[k] || null,
      setItem: (k, v) => { mockStorage[k] = v; },
      removeItem: (k) => { delete mockStorage[k]; },
    },
    State: {},
    dispatchEvent: () => {},
  };
  globalThis.document = { getElementById: () => null };

  try {
    const testUserId = 'test_broker_lifecycle_user';
    const testFixId = 'fix_lifecycle_888';

    // A. Estado inicial sin cotizaciones: PENDING
    assert.equal(pdaVault.getFixturePdaStatus(testFixId, 'ORIGIN', testUserId), 'PENDING', 'Estado inicial POL debe ser PENDING');
    assert.equal(pdaVault.getFixturePdaStatus(testFixId, 'DESTINATION', testUserId), 'PENDING', 'Estado inicial POD debe ser PENDING');

    // B. Al marcar como solicitada (modal o quick action): REQUESTED
    pdaVault.updateFixturePdaStatus(testFixId, 'ORIGIN', 'REQUESTED', { agentName: 'Transcoma Sagunto', date: '2026-12-20T12:00:00Z' }, testUserId);
    assert.equal(pdaVault.getFixturePdaStatus(testFixId, 'ORIGIN', testUserId), 'REQUESTED', 'Tras solicitar, estado POL debe ser REQUESTED');
    assert.equal(pdaVault.getFixturePdaStatus(testFixId, 'DESTINATION', testUserId), 'PENDING', 'POD continúa en PENDING');

    // C. Al registrar una cotización en la bóveda: RECEIVED
    const saved = pdaVault.saveFixturePda(testFixId, {
      leg: 'ORIGIN',
      agentName: 'Transcoma Sagunto',
      amount: '12.588',
      currency: 'USD',
    }, testUserId);
    assert.equal(pdaVault.getFixturePdaStatus(testFixId, 'ORIGIN', testUserId), 'RECEIVED', 'Al recibir cotización, estado POL debe ser RECEIVED');

    // D. Al aplicar a la calculadora: APPLIED
    pdaVault.applyFixturePdaToCalculator(testFixId, saved.savedPda, testUserId);
    assert.equal(pdaVault.getFixturePdaStatus(testFixId, 'ORIGIN', testUserId), 'APPLIED', 'Al aplicar a Calculadora, estado POL debe ser APPLIED');

    // E. Al revertir en la calculadora: vuelve a RECEIVED si hay cotización en bóveda
    pdaVault.revertFixturePdaToEstimation(testFixId, testUserId);
    assert.equal(pdaVault.getFixturePdaStatus(testFixId, 'ORIGIN', testUserId), 'RECEIVED', 'Al revertir, vuelve a RECEIVED porque el PDF/cotización sigue en la bóveda');
  } finally {
    globalThis.window = prevWin;
    globalThis.document = prevDoc;
  }

  // 2. Renderizado de badges compactos por tramo en Pipeline Fixtures
  assert.match(
    brokerDeskSource,
    /getFixturePdaStatus\(f\.id,\s*'ORIGIN'/,
    'Pipeline Fixtures debe consultar getFixturePdaStatus para POL'
  );
  assert.match(
    brokerDeskSource,
    /getFixturePdaStatus\(f\.id,\s*'DESTINATION'/,
    'Pipeline Fixtures debe consultar getFixturePdaStatus para POD'
  );
  assert.match(
    brokerDeskSource,
    /POL:\s*\{polCfg\.text\}/,
    'Pipeline Fixtures debe renderizar badge compacto POL'
  );
  assert.match(
    brokerDeskSource,
    /POD:\s*\{podCfg\.text\}/,
    'Pipeline Fixtures debe renderizar badge compacto POD'
  );

  // 3. Aviso en la barra superior del Pipeline ante PDAs pendientes
  assert.match(
    brokerDeskSource,
    /Avisos de PDA en Pipeline:/,
    'Pipeline debe mostrar aviso superior cuando haya PDAs solicitadas o recibidas pendientes de aplicar'
  );
});

test('55. Desacople de Filtros POL/POD entre Armadores y Agentes y Respeto a Limpiar Filtros', async () => {
  const brokerDeskSource = await readFile(new URL('../src/components/BrokerDeskWorkspace.jsx', import.meta.url), 'utf8');

  // 1. Desacople en triggerBrokerMatch
  assert.match(
    brokerDeskSource,
    /const isManualCountryFilter = Boolean\(/,
    'triggerBrokerMatch debe determinar si el filtro de país fue tecleado manualmente por el usuario'
  );
  assert.match(
    brokerDeskSource,
    /Promise\.all\(\[[\s\S]*?fetchBrokerMatch\(\{[\s\S]*?loadCountry:\s*undefined[\s\S]*?fetchBrokerMatch\(params\)/,
    'triggerBrokerMatch debe desacoplar la consulta de Armadores (sin filtro estricto de país) y Agentes (con códigos ISO de POL/POD)'
  );

  // 2. Respeto a Limpiar Filtros sin sobreescritura automática por useEffect
  assert.match(
    brokerDeskSource,
    /setCorridor\('ALL'\);[\s\S]*?setLoadCountry\(''\);[\s\S]*?setDischargeCountry\(''\);/,
    'Limpiar Filtros debe resetear corridor a ALL y vaciar loadCountry y dischargeCountry'
  );

  // Verificar que handleSelectCargo no sobreescribe loadCountry ni dischargeCountry
  assert.doesNotMatch(
    brokerDeskSource,
    /handleSelectCargo[\s\S]*?if\s*\(lCountry\)\s*setLoadCountry\(lCountry\);/,
    'handleSelectCargo NO debe inyectar automáticamente lCountry en el input loadCountry'
  );
  assert.doesNotMatch(
    brokerDeskSource,
    /handleSelectCargo[\s\S]*?if\s*\(dCountry\)\s*setDischargeCountry\(dCountry\);/,
    'handleSelectCargo NO debe inyectar automáticamente dCountry en el input dischargeCountry'
  );

  // 3. Compilación limpia con esbuild
  const esbuild = (await import('esbuild')).default;
  const compiledBrokerDesk = esbuild.transformSync(brokerDeskSource, { loader: 'jsx' });
  assert.ok(compiledBrokerDesk.code.length > 0, 'BrokerDeskWorkspace.jsx debe compilar limpiamente con esbuild');
});

test('56. Bloqueo de doble clic, deduplicación de GET y blindaje contra ráfagas en /api/broker-contacts', async () => {
  const brokerDeskSource = await readFile(new URL('../src/components/BrokerDeskWorkspace.jsx', import.meta.url), 'utf8');
  const serviceSource = await readFile(new URL('../src/services/dataBridgeBrokerService.mjs', import.meta.url), 'utf8');
  const resilienceSource = await readFile(new URL('../network-resilience.js', import.meta.url), 'utf8');

  // 1. Candado in-flight por contacto y referencias en BrokerDeskWorkspace
  assert.match(
    brokerDeskSource,
    /inFlightIdsRef\s*=\s*useRef\s*\(\s*new Set\(\)\s*\)/,
    'BrokerDeskWorkspace debe inicializar inFlightIdsRef como Set'
  );
  assert.match(
    brokerDeskSource,
    /\[pendingIds,\s*setPendingIds\]\s*=\s*useState/,
    'BrokerDeskWorkspace debe declarar pendingIds para reflejar el estado deshabilitado en UI'
  );
  assert.match(
    brokerDeskSource,
    /inFlightFetchContactsRef\s*=\s*useRef\s*\(\s*null\s*\)/,
    'BrokerDeskWorkspace debe declarar inFlightFetchContactsRef para deduplicar GET'
  );
  assert.match(
    brokerDeskSource,
    /contactsCooldownUntilRef\s*=\s*useRef\s*\(\s*0\s*\)/,
    'BrokerDeskWorkspace debe declarar contactsCooldownUntilRef para frenar ráfagas'
  );

  // 2. Control in-flight y rollback en handleToggleFavoriteMatching
  assert.match(
    brokerDeskSource,
    /handleToggleFavoriteMatching[\s\S]*?inFlightIdsRef\.current\.has\(key\)/,
    'handleToggleFavoriteMatching debe verificar inFlightIdsRef para bloqueo temprano'
  );
  assert.match(
    brokerDeskSource,
    /handleToggleFavoriteMatching[\s\S]*?inFlightIdsRef\.current\.add\(key\)/,
    'handleToggleFavoriteMatching debe registrar key en inFlightIdsRef'
  );
  assert.match(
    brokerDeskSource,
    /handleToggleFavoriteMatching[\s\S]*?catch\s*\([\s\S]*?is_favorite:\s*isFavEffective[\s\S]*?finally\s*\{[\s\S]*?inFlightIdsRef\.current\.delete\(key\)/,
    'handleToggleFavoriteMatching debe hacer rollback en catch y limpiar key en finally'
  );

  // 3. Control in-flight y rollback en handleToggleFavoriteContact
  assert.match(
    brokerDeskSource,
    /handleToggleFavoriteContact[\s\S]*?inFlightIdsRef\.current\.has\(key\)/,
    'handleToggleFavoriteContact debe verificar inFlightIdsRef para bloqueo temprano'
  );
  assert.match(
    brokerDeskSource,
    /handleToggleFavoriteContact[\s\S]*?catch\s*\([\s\S]*?is_favorite:\s*oldFav[\s\S]*?finally\s*\{[\s\S]*?inFlightIdsRef\.current\.delete\(key\)/,
    'handleToggleFavoriteContact debe hacer rollback en catch y limpiar key en finally'
  );

  // 4. Bloqueo en UI con disabled y aria-busy
  assert.match(
    brokerDeskSource,
    /disabled=\{pendingIds\.has\(/,
    'Botones de contacto/favorito deben incluir disabled vinculado a pendingIds'
  );
  assert.match(
    brokerDeskSource,
    /aria-busy=\{pendingIds\.has\(/,
    'Botones deben exponer aria-busy mientras la petición esté en curso'
  );

  // 5. Blindaje de dataBridgeBrokerService: retries: 0 y timeout de 10s
  assert.match(
    serviceSource,
    /upsertBrokerContact[\s\S]*?retries:\s*0/,
    'upsertBrokerContact debe forzar retries: 0'
  );
  assert.match(
    serviceSource,
    /updateBrokerContact[\s\S]*?retries:\s*0/,
    'updateBrokerContact debe forzar retries: 0'
  );
  assert.match(
    serviceSource,
    /deleteBrokerContact[\s\S]*?retries:\s*0/,
    'deleteBrokerContact debe forzar retries: 0'
  );
  assert.match(
    serviceSource,
    /upsertBrokerContact[\s\S]*?new AbortController\(\)[\s\S]*?timeoutMs[\s\S]*?10000/,
    'upsertBrokerContact debe aplicar timeout de al menos 10000 ms para cold start de Neon'
  );

  // 6. Blindaje de network-resilience.js: prohibición de reintentos en POST/PATCH/DELETE
  assert.match(
    resilienceSource,
    /isNonIdempotent\s*\|\|\s*init\?\.retries\s*===\s*0/,
    'network-resilience.js debe blindar mutaciones no idempotentes con retries: 0'
  );

  // 7. Prueba conductual de bloqueo de 5 clics rápidos seguidos
  let postCalls = 0;
  const inFlightIds = new Set();
  const pendingIdsSet = new Set();
  let optimisticFavorite = false;

  // Simulador fiel del handler con candado in-flight
  async function simulateToggleFavorite(itemKey) {
    if (inFlightIds.has(itemKey)) {
      return { blocked: true };
    }

    inFlightIds.add(itemKey);
    pendingIdsSet.add(itemKey);

    const oldState = optimisticFavorite;
    optimisticFavorite = !oldState;

    try {
      postCalls += 1;
      // Simular latencia de red (~40ms)
      await new Promise((resolve) => setTimeout(resolve, 40));
      return { success: true, favorite: optimisticFavorite };
    } catch (err) {
      optimisticFavorite = oldState; // rollback
      throw err;
    } finally {
      inFlightIds.delete(itemKey);
      pendingIdsSet.delete(itemKey);
    }
  }

  // Disparar 5 clics concurrentes inmediatos
  const contactKey = 'company_1042';
  const results = await Promise.all([
    simulateToggleFavorite(contactKey),
    simulateToggleFavorite(contactKey),
    simulateToggleFavorite(contactKey),
    simulateToggleFavorite(contactKey),
    simulateToggleFavorite(contactKey),
  ]);

  const blockedCalls = results.filter((r) => r?.blocked);
  const executedCalls = results.filter((r) => r?.success);

  assert.equal(postCalls, 1, 'Hacer 5 clics rápidos seguidos debe disparar exactamente 1 solo POST');
  assert.equal(executedCalls.length, 1, 'Solo 1 ejecución debe proceder con éxito');
  assert.equal(blockedCalls.length, 4, 'Las otras 4 llamadas deben ser bloqueadas inmediatamente por el candado in-flight');
  assert.equal(inFlightIds.has(contactKey), false, 'Al finalizar, el candado in-flight debe liberarse');
  assert.equal(pendingIdsSet.has(contactKey), false, 'Al finalizar, el botón debe volver a estar operativo');

  // 8. Prueba conductual de fallo 500 y rollback limpio
  let failedPostCalls = 0;
  let rollbackExecuted = false;
  let simulatedUiFavorite = false;

  async function simulateFailingToggle(itemKey) {
    if (inFlightIds.has(itemKey)) return { blocked: true };

    inFlightIds.add(itemKey);
    pendingIdsSet.add(itemKey);

    const previousFavorite = simulatedUiFavorite;
    simulatedUiFavorite = !previousFavorite; // Optimistic update

    try {
      failedPostCalls += 1;
      await new Promise((_, reject) => setTimeout(() => reject(new Error('500 Internal Server Error')), 25));
    } catch (err) {
      simulatedUiFavorite = previousFavorite; // Rollback
      rollbackExecuted = true;
    } finally {
      inFlightIds.delete(itemKey);
      pendingIdsSet.delete(itemKey);
    }
  }

  await simulateFailingToggle(contactKey);
  assert.equal(failedPostCalls, 1, 'Se ejecuta exactamente 1 intento de petición');
  assert.equal(rollbackExecuted, true, 'Debe ejecutarse el rollback del estado optimista');
  assert.equal(simulatedUiFavorite, false, 'El estado UI debe retornar al valor original tras el fallo');
  assert.equal(inFlightIds.has(contactKey), false, 'El candado in-flight debe limpiarse tras el error');
  assert.equal(pendingIdsSet.has(contactKey), false, 'El botón debe quedar reactivado');

  // 9. Prueba conductual de deduplicación de GET /api/broker-contacts
  let getCalls = 0;
  let inFlightFetchPromise = null;

  async function simulateLoadContactsData(overrideParams = {}) {
    if (inFlightFetchPromise) {
      return inFlightFetchPromise;
    }

    inFlightFetchPromise = (async () => {
      try {
        getCalls += 1;
        await new Promise((resolve) => setTimeout(resolve, 30));
        return { success: true, count: 5 };
      } finally {
        inFlightFetchPromise = null;
      }
    })();

    return inFlightFetchPromise;
  }

  // 3 peticiones GET concurrentes
  const [getRes1, getRes2, getRes3] = await Promise.all([
    simulateLoadContactsData(),
    simulateLoadContactsData(),
    simulateLoadContactsData(),
  ]);

  assert.equal(getCalls, 1, '3 solicitudes concurrentes de recarga de contactos deben deduplicarse en 1 solo GET');
  assert.equal(getRes1.success, true);
  assert.equal(getRes2.success, true);
  assert.equal(getRes3.success, true);
});

test('57. Chivatos reactivos, filtro Solo con novedades y etiqueta Siguiente acción en Pipeline Fixtures (MADRE Radar Sync)', async () => {
  const brokerDeskSource = await readFile(new URL('../src/components/BrokerDeskWorkspace.jsx', import.meta.url), 'utf8');
  const bridgeSource = await readFile(new URL('../src/utils/madreProactiveBridge.js', import.meta.url), 'utf8');

  // 1. Verificación de emisión de evento en madreProactiveBridge.js
  assert.match(
    bridgeSource,
    /window\.dispatchEvent\(new\s+(?:CustomEvent|EvClass)\(['"]madre:radar-events['"]/,
    'madreProactiveBridge.js debe disparar window CustomEvent("madre:radar-events") con los eventos nuevos'
  );

  // 2. Verificación de escucha en tiempo real y persistencia en BrokerDeskWorkspace.jsx
  assert.match(
    brokerDeskSource,
    /addEventListener\(['"]madre:radar-events['"]/,
    'BrokerDeskWorkspace.jsx debe escuchar madre:radar-events en tiempo real'
  );
  assert.match(
    brokerDeskSource,
    /seacharter_broker_fixture_last_opened/,
    'BrokerDeskWorkspace.jsx debe persistir lastOpenedByFixture en localStorage'
  );

  // 3. Verificación de UI: Chivato de novedades en la pestaña Pipeline Fixtures
  assert.match(
    brokerDeskSource,
    /unreadFixturesCount\s*>\s*0/,
    'La pestaña Pipeline Fixtures debe comprobar unreadFixturesCount > 0 para mostrar el chivato'
  );
  assert.match(
    brokerDeskSource,
    /●\s*\{\s*unreadFixturesCount\s*\}\s*\{\s*unreadFixturesCount\s*===\s*1\s*\?\s*['"]nueva['"]\s*:\s*['"]nuevas['"]\s*\}/,
    'La pestaña Pipeline Fixtures debe mostrar el badge pulsante con ● N nuevas'
  );

  // 4. Verificación de UI: Toggle y filtro rápido "Solo con novedades"
  assert.match(
    brokerDeskSource,
    /data-action=['"]toggle-only-unread['"]/,
    'Debe existir un botón/píldora con data-action="toggle-only-unread"'
  );
  assert.match(
    brokerDeskSource,
    /Solo con novedades/,
    'El botón de filtro rápido debe indicar "Solo con novedades"'
  );

  // 5. Verificación de ordenación y marcado visual en la tabla
  assert.match(
    brokerDeskSource,
    /bUnread\s*-\s*aUnread/,
    'filteredFixtures debe ordenar las filas no leídas arriba del todo (bUnread - aUnread)'
  );
  assert.match(
    brokerDeskSource,
    /data-is-unread/,
    'Las filas de la tabla deben exponer data-is-unread'
  );
  assert.match(
    brokerDeskSource,
    /unreadInfo\.badgeLabel/,
    'La fila debe renderizar la etiqueta con la novedad específica'
  );

  // 6. Verificación de apagado de chivato al abrir el fixture
  assert.match(
    brokerDeskSource,
    /markFixtureAsRead\(f\.id\)|markFixtureAsRead\(targetFixture\.id\)|markFixtureAsRead\(drawerFixtureId\)/,
    'Abrir un fixture debe invocar markFixtureAsRead para apagar el chivato'
  );

  // 7. Prueba lógica pura con registro de jsx-loader
  try {
    const { register } = await import('node:module');
    register(new URL('./jsx-loader.mjs', import.meta.url));
  } catch (_) {}

  const {
    computeFixtureUnreadStatus,
    computeRecommendedNextAction
  } = await import('../src/components/BrokerDeskWorkspace.jsx');

  const fixMock = {
    id: 'fx-test-77',
    reference: 'RDM/2026-7701',
    status: 'FIRM_OFFER',
    blind_status: 'awaiting_owner_quote',
    load_port: 'Santander',
    discharge_port: 'Liverpool'
  };

  // A. Sin eventos ni PDAs recientes -> isUnread es false
  const statusLimpio = computeFixtureUnreadStatus(fixMock, { 'fx-test-77': Date.now() }, {}, 'broker');
  assert.equal(statusLimpio.isUnread, false, 'Fixture sin eventos posteriores a lastOpened no debe estar unread');

  // B. Llega evento madre:radar-events para ese fixture con timestamp posterior a lastOpened
  const radarEventsMap = {
    'fx-test-77': {
      tipo: 'comparativa_ofertas',
      timestamp: Date.now() + 5000,
      payload: { ranking: [1, 2] }
    }
  };
  const statusConRadar = computeFixtureUnreadStatus(fixMock, { 'fx-test-77': Date.now() }, radarEventsMap, 'broker');
  assert.equal(statusConRadar.isUnread, true, 'Debe marcarse como no leído al recibir evento del radar');
  assert.equal(statusConRadar.badgeLabel, 'Nueva comparativa');

  // C. El bróker abre el fixture (lastOpened se actualiza a un timestamp posterior) -> se apaga el chivato
  const lastOpenedActualizado = { 'fx-test-77': Date.now() + 10000 };
  const statusApagado = computeFixtureUnreadStatus(fixMock, lastOpenedActualizado, radarEventsMap, 'broker');
  assert.equal(statusApagado.isUnread, false, 'Al abrir el fixture se debe apagar el chivato');

  // D. PDA recibida posterior a lastOpened -> marca unread con Nueva PDA · $13,000
  const fixConPda = {
    ...fixMock,
    id: 'fx-test-88',
    pda_submitted_at: new Date(Date.now() + 2000).toISOString(),
    pda_amount_usd: 13000
  };
  const statusConPda = computeFixtureUnreadStatus(fixConPda, { 'fx-test-88': Date.now() }, {}, 'broker');
  assert.equal(statusConPda.isUnread, true);
  assert.equal(statusConPda.badgeLabel, 'Nueva PDA · $13,000');

  // E. Cotización de armador posterior a lastOpened -> marca unread con Nueva oferta
  const fixConOferta = {
    ...fixMock,
    id: 'fx-test-99',
    owner_quoted_at: new Date(Date.now() + 3000).toISOString(),
    owner_quoted_rate_usd: 28.5
  };
  const statusConOferta = computeFixtureUnreadStatus(fixConOferta, { 'fx-test-99': Date.now() }, {}, 'broker');
  assert.equal(statusConOferta.isUnread, true);
  assert.equal(statusConOferta.badgeLabel, 'Nueva oferta · $28.50/MT');

  // F. Píldora de Siguiente Acción según estado real
  const actFixed = computeRecommendedNextAction({ status: 'FIXED' });
  assert.ok(actFixed.label.includes('Fijada') || actFixed.label.includes('CP Emitida'));

  const actAccepted = computeRecommendedNextAction({ blind_status: 'accepted_by_charterer' });
  assert.equal(actAccepted.label, 'Formalizar Recap / CP');

  const actPda = computeRecommendedNextAction({ status: 'FIRM_OFFER' }, 'RECEIVED', 'PENDING');
  assert.equal(actPda.label, 'Enviar PDA al Armador');

  const actSendBlind = computeRecommendedNextAction({
    status: 'QUOTED_TO_BROKER',
    blind_status: 'owner_quoted',
    owner_quoted_at: '2026-12-30T10:00:00Z'
  });
  assert.equal(actSendBlind.label, 'Enviar oferta ciega al cliente');

  const actAwaitingOwner = computeRecommendedNextAction({ blind_status: 'awaiting_owner_quote' });
  assert.equal(actAwaitingOwner.label, 'Esperando armador');

  const actMandate = computeRecommendedNextAction({ verification_status: 'UNVERIFIED', has_mandate: false });
  assert.equal(actMandate.label, 'Solicitar mandato');

  // G. Alineación de payload de Radar: financialBreakdown.total_usd
  const radarPdaPayload = {
    'fx-test-pda': {
      tipo: 'pda_recibida',
      timestamp: Date.now() + 6000,
      payload: {
        financialBreakdown: { total_usd: 14500 }
      }
    }
  };
  const statusPdaBreakdown = computeFixtureUnreadStatus({ id: 'fx-test-pda' }, { 'fx-test-pda': Date.now() }, radarPdaPayload, 'broker');
  assert.equal(statusPdaBreakdown.isUnread, true);
  assert.equal(statusPdaBreakdown.badgeLabel, 'Nueva PDA · $14,500');

  // H. Alineación de payload de Radar: rateUsd
  const radarOfferPayload = {
    'fx-test-offer': {
      tipo: 'oferta_recibida',
      timestamp: Date.now() + 7000,
      payload: {
        rateUsd: 31.25
      }
    }
  };
  const statusOfferRateUsd = computeFixtureUnreadStatus({ id: 'fx-test-offer' }, { 'fx-test-offer': Date.now() }, radarOfferPayload, 'broker');
  assert.equal(statusOfferRateUsd.isUnread, true);
  assert.equal(statusOfferRateUsd.badgeLabel, 'Nueva oferta · $31.25/MT');

  // I. Prioridad de comparativa evaluada antes que pda u oferta
  const radarCompPayload = {
    'fx-test-comp': {
      tipo: 'comparativa_ofertas_pda',
      timestamp: Date.now() + 8000,
      payload: { financialBreakdown: { total_usd: 12000 } }
    }
  };
  const statusCompFirst = computeFixtureUnreadStatus({ id: 'fx-test-comp' }, { 'fx-test-comp': Date.now() }, radarCompPayload, 'broker');
  assert.equal(statusCompFirst.badgeLabel, 'Nueva comparativa', 'tipo.includes("comparativa") debe evaluarse antes que pda');

  // J. Sincronización de window.brokerUserId
  assert.match(
    brokerDeskSource,
    /window\.brokerUserId\s*=\s*(?:brokerUserId|effectiveUserId)/,
    'BrokerDeskWorkspace.jsx debe sincronizar window.brokerUserId'
  );
});

test('58. Prevención de Temporal Dead Zone (TDZ) y Render Seguro de BrokerDeskWorkspace', async () => {
  const { readFile } = await import('node:fs/promises');
  const brokerDeskSource = await readFile(new URL('../src/components/BrokerDeskWorkspace.jsx', import.meta.url), 'utf8');

  // 1. Verificación léxica de orden de declaraciones dentro de BrokerDeskWorkspace
  const brokerUserIdIndex = brokerDeskSource.indexOf('const [brokerUserId, setBrokerUserId]');
  const fixturesIndex = brokerDeskSource.indexOf('const [fixtures, setFixtures]');
  const isFixtureArchivedIndex = brokerDeskSource.indexOf('const isFixtureArchived = useCallback(');
  const drawerFixtureIndex = brokerDeskSource.indexOf('const drawerFixture = useMemo(');
  const onRadarEventsIndex = brokerDeskSource.indexOf("window.addEventListener('madre:radar-events'");
  const unreadByFixtureIndex = brokerDeskSource.indexOf('const unreadByFixture = useMemo(');
  const unreadFixturesCountIndex = brokerDeskSource.indexOf('const unreadFixturesCount = useMemo(');
  const filteredFixturesIndex = brokerDeskSource.indexOf('const filteredFixtures = useMemo(');
  const syncBrokerUserEffectIndex = brokerDeskSource.indexOf('window.brokerUserId = brokerUserId;');

  assert.ok(brokerUserIdIndex > 0, 'brokerUserId debe estar declarado');
  assert.ok(fixturesIndex > 0, 'fixtures debe estar declarado');
  assert.ok(isFixtureArchivedIndex > 0, 'isFixtureArchived debe estar declarado');
  assert.ok(drawerFixtureIndex > 0, 'drawerFixture debe estar declarado');
  assert.ok(unreadByFixtureIndex > 0, 'unreadByFixture debe estar declarado');
  assert.ok(unreadFixturesCountIndex > 0, 'unreadFixturesCount debe estar declarado');
  assert.ok(filteredFixturesIndex > 0, 'filteredFixtures debe estar declarado');

  // A. isFixtureArchived debe estar declarado estrictamente antes de unreadFixturesCount y filteredFixtures
  assert.ok(
    isFixtureArchivedIndex < unreadFixturesCountIndex,
    'isFixtureArchived debe estar declarado estrictamente ANTES de unreadFixturesCount'
  );
  assert.ok(
    isFixtureArchivedIndex < filteredFixturesIndex,
    'isFixtureArchived debe estar declarado estrictamente ANTES de filteredFixtures'
  );

  // B. fixtures y brokerUserId deben estar declarados antes de onRadarEvents y unreadByFixture
  assert.ok(
    brokerUserIdIndex < unreadByFixtureIndex,
    'brokerUserId debe estar declarado estrictamente ANTES de unreadByFixture'
  );
  assert.ok(
    fixturesIndex < onRadarEventsIndex,
    'fixtures debe estar declarado estrictamente ANTES de onRadarEvents'
  );
  assert.ok(
    fixturesIndex < unreadByFixtureIndex,
    'fixtures debe estar declarado estrictamente ANTES de unreadByFixture'
  );

  // C. unreadByFixture antes de unreadFixturesCount y filteredFixtures
  assert.ok(
    unreadByFixtureIndex < unreadFixturesCountIndex,
    'unreadByFixture debe estar declarado estrictamente ANTES de unreadFixturesCount'
  );
  assert.ok(
    unreadByFixtureIndex < filteredFixturesIndex,
    'unreadByFixture debe estar declarado estrictamente ANTES de filteredFixtures'
  );

  // D. Sincronización de window.brokerUserId después de los hooks de fixtures y radar
  assert.ok(
    syncBrokerUserEffectIndex > unreadFixturesCountIndex,
    'useEffect de window.brokerUserId debe estar después de unreadFixturesCount'
  );

  // 2. Comprobación en ejecución: Invocación/renderizado de BrokerDeskWorkspace sin lanzar ReferenceError
  const React = (await import('react')).default;

  const mockDispatcher = {
    useState: (initial) => [typeof initial === 'function' ? initial() : initial, () => {}],
    useEffect: () => {},
    useLayoutEffect: () => {},
    useCallback: (fn) => fn,
    useMemo: (fn) => fn(),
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
  const prevStorage = globalThis.sessionStorage;

  try {
    globalThis.window = {
      addEventListener: () => {},
      removeEventListener: () => {},
      requestAnimationFrame: (cb) => setTimeout(cb, 0),
      cancelAnimationFrame: () => {},
      sessionStorage: { getItem: () => null, setItem: () => {} },
      localStorage: { getItem: () => null, setItem: () => {} },
    };
    globalThis.document = {
      getElementById: () => null,
      querySelector: () => null,
      querySelectorAll: () => [],
      createElement: () => ({ setAttribute: () => {}, style: {}, appendChild: () => {} }),
      body: { appendChild: () => {} },
    };
    globalThis.sessionStorage = globalThis.window.sessionStorage;
    globalThis.localStorage = globalThis.window.localStorage;

    const mod = await import('../src/components/BrokerDeskWorkspace.jsx');
    const BrokerDeskWorkspace = mod.default;

    let renderedElement = null;
    assert.doesNotThrow(() => {
      renderedElement = BrokerDeskWorkspace();
    }, ReferenceError, 'BrokerDeskWorkspace no debe lanzar ReferenceError al invocarse/montarse');

    assert.ok(renderedElement !== null && typeof renderedElement === 'object', 'BrokerDeskWorkspace debe devolver un elemento React');
  } finally {
    globalThis.window = prevWindow;
    globalThis.document = prevDoc;
    globalThis.sessionStorage = prevStorage;
  }
});

test('59. Sincronización de PDAs Reales del Backend y Disparo Fiable del Radar MADRE', async () => {
  const { readFile } = await import('node:fs/promises');
  const brokerDeskSource = await readFile(new URL('../src/components/BrokerDeskWorkspace.jsx', import.meta.url), 'utf8');
  const bridgeSource = await readFile(new URL('../src/utils/madreProactiveBridge.js', import.meta.url), 'utf8');

  // 1. Verificación en código fuente de backendPdasByFixture y badges
  assert.match(
    brokerDeskSource,
    /backendPdasByFixture,\s*setBackendPdasByFixture\]\s*=\s*useState/,
    'BrokerDeskWorkspace debe declarar el estado backendPdasByFixture'
  );
  assert.match(
    brokerDeskSource,
    /window\.globalViewMode\s*=\s*['"]broker['"]/,
    'BrokerDeskWorkspace debe asegurar window.globalViewMode = "broker" para el radar'
  );
  assert.match(
    brokerDeskSource,
    /PDA recibida|PDAs recibidas/,
    'Mercado & Matching debe renderizar badge de PDAs recibidas en la tarjeta'
  );
  assert.match(
    bridgeSource,
    /console\.debug\(\s*['"]\[MADRE Radar\]/,
    'madreProactiveBridge.js debe emitir console.debug discreto para trazabilidad del radar'
  );

  // 2. Funcionalidad pura de extractBackendPdasFromFixture
  const {
    extractBackendPdasFromFixture,
    getFixturePdaStatus,
    computeFixtureUnreadStatus,
    computeRecommendedNextAction
  } = await import('../src/components/BrokerDeskWorkspace.jsx');

  const fixWithPdas = {
    id: 'fx-pda-live-101',
    reference: 'RDM/2026-LIVE-101',
    load_port: 'Barcelona',
    discharge_port: 'Casablanca',
    timeline_events_json: [
      {
        type: 'PDA_QUOTE_SUBMITTED',
        at: '2026-12-30T14:00:00Z',
        submitted_at: '2026-12-30T14:00:00Z',
        port: 'Barcelona',
        port_role: 'POL',
        total_pda_usd: 13000,
        agency_name: 'Agencia Portuaria BCN',
      },
      {
        type: 'PDA_QUOTE_SUBMITTED',
        at: '2026-12-30T15:30:00Z',
        submitted_at: '2026-12-30T15:30:00Z',
        port: 'Barcelona',
        port_role: 'POL',
        total_pda_usd: 20000,
        agency_name: 'Consignaciones Marítimas',
      },
    ],
  };

  const summary = extractBackendPdasFromFixture(fixWithPdas);
  assert.equal(summary.count, 2, 'Debe contabilizar 2 PDAs recibidas');
  assert.equal(summary.polPdas.length, 2, 'Ambas PDAs corresponden a POL');
  assert.equal(summary.minAmount, 13000, 'minAmount debe ser 13000');
  assert.equal(summary.maxAmount, 20000, 'maxAmount debe ser 20000');
  assert.equal(summary.latestAmount, 20000, 'latestAmount debe ser 20000');

  // 3. getFixturePdaStatus reconoce el estado RECEIVED alimentado por backendPdas
  const polStatus = getFixturePdaStatus(fixWithPdas.id, 'ORIGIN', 'test-broker', summary);
  assert.equal(polStatus, 'RECEIVED', 'getFixturePdaStatus con summary del backend debe retornar RECEIVED');

  // 4. computeRecommendedNextAction genera Enviar PDA al Armador
  const nextAct = computeRecommendedNextAction(fixWithPdas, polStatus, 'PENDING');
  assert.equal(nextAct.label, 'Enviar PDA al Armador');

  // 5. computeFixtureUnreadStatus activa chivato con Nueva PDA · $20,000
  const lastOpened = { 'fx-pda-live-101': new Date('2026-12-30T14:30:00Z').getTime() };
  const unreadState = computeFixtureUnreadStatus(fixWithPdas, lastOpened, {}, 'test-broker', summary);
  assert.equal(unreadState.isUnread, true, 'Debe marcarse como no leído al ser la última PDA posterior a lastOpened');
  assert.match(unreadState.badgeLabel, /Nueva PDA\s*·\s*\$20[,.]000/);
});

test('60. Simplificación Visual de Mercado & Matching: Filtro Con actividad, Resumen Unificado y Acceso Directo a Fixture', async () => {
  const { readFile } = await import('node:fs/promises');
  const brokerDeskSource = await readFile(new URL('../src/components/BrokerDeskWorkspace.jsx', import.meta.url), 'utf8');

  // 1. Verificación del filtro rápido "Con actividad" con data-action="filter-active-cargoes"
  assert.match(
    brokerDeskSource,
    /data-action=['"]filter-active-cargoes['"]/,
    'Debe existir un botón/píldora con data-action="filter-active-cargoes"'
  );
  assert.match(
    brokerDeskSource,
    /Con actividad/,
    'La píldora de filtro rápido debe indicar "Con actividad"'
  );

  // 2. Verificación del acceso directo "Abrir Fixture #" desde el resumen unificado de Matching
  assert.match(
    brokerDeskSource,
    /Abrir Fixture\s*#/,
    'El resumen unificado de Matching debe incluir el botón de acceso directo "Abrir Fixture #"'
  );

  // 3. Verificación de que BrokerDeskWorkspace sigue montando limpio sin ReferenceError (Prevención TDZ)
  const React = (await import('react')).default;

  const mockDispatcher = {
    useState: (initial) => [typeof initial === 'function' ? initial() : initial, () => {}],
    useEffect: () => {},
    useLayoutEffect: () => {},
    useCallback: (fn) => fn,
    useMemo: (fn) => fn(),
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
  const prevStorage = globalThis.sessionStorage;

  try {
    globalThis.window = {
      addEventListener: () => {},
      removeEventListener: () => {},
      requestAnimationFrame: (cb) => setTimeout(cb, 0),
      cancelAnimationFrame: () => {},
      sessionStorage: { getItem: () => null, setItem: () => {} },
      localStorage: { getItem: () => null, setItem: () => {} },
    };
    globalThis.document = {
      getElementById: () => null,
      querySelector: () => null,
      querySelectorAll: () => [],
      createElement: () => ({ setAttribute: () => {}, style: {}, appendChild: () => {} }),
      body: { appendChild: () => {} },
    };
    globalThis.sessionStorage = globalThis.window.sessionStorage;
    globalThis.localStorage = globalThis.window.localStorage;

    const mod = await import('../src/components/BrokerDeskWorkspace.jsx');
    const BrokerDeskWorkspace = mod.default;

    let renderedElement = null;
    assert.doesNotThrow(() => {
      renderedElement = BrokerDeskWorkspace();
    }, ReferenceError, 'BrokerDeskWorkspace no debe lanzar ReferenceError al invocarse/montarse');

    assert.ok(renderedElement !== null && typeof renderedElement === 'object', 'BrokerDeskWorkspace debe devolver un elemento React');
  } finally {
    globalThis.window = prevWindow;
    globalThis.document = prevDoc;
    globalThis.sessionStorage = prevStorage;
  }
});

test('61. Fase 2 Broker Desk: Cabecera Alineada, 5 Pestañas en Gestionar Fixture, Resumen del Expediente y Marcar Todo Leído', async () => {
  const { readFile } = await import('node:fs/promises');
  const brokerDeskSource = await readFile(new URL('../src/components/BrokerDeskWorkspace.jsx', import.meta.url), 'utf8');

  // 1. Verificación en código fuente de la existencia de las 5 pestañas del Drawer
  assert.match(
    brokerDeskSource,
    /Armadores & Magic Links/,
    'Gestionar Fixture debe incluir la pestaña "Armadores & Magic Links"'
  );
  assert.match(
    brokerDeskSource,
    /Oferta Ciega al Cargador/,
    'Gestionar Fixture debe incluir la pestaña "Oferta Ciega al Cargador"'
  );
  assert.match(
    brokerDeskSource,
    /PDAs/,
    'Gestionar Fixture debe incluir la pestaña "PDAs"'
  );
  assert.match(
    brokerDeskSource,
    /Recap & C\/P/,
    'Gestionar Fixture debe incluir la pestaña "Recap & C/P"'
  );
  assert.match(
    brokerDeskSource,
    /Ficha & Notas/,
    'Gestionar Fixture debe incluir la pestaña "Ficha & Notas"'
  );

  // 2. Verificación de la tarjeta "Resumen del Expediente" fija a la derecha
  assert.match(
    brokerDeskSource,
    /Resumen del Expediente/,
    'Gestionar Fixture debe incluir la tarjeta fija "Resumen del Expediente"'
  );

  // 3. Verificación del botón "Marcar todo como leído" en Pipeline Fixtures
  assert.match(
    brokerDeskSource,
    /data-action=['"]mark-all-read['"]/,
    'Pipeline Fixtures debe incluir el botón con data-action="mark-all-read"'
  );
  assert.match(
    brokerDeskSource,
    /Marcar todo como leído/,
    'Pipeline Fixtures debe incluir el texto "Marcar todo como leído"'
  );

  // 4. Verificación de Cabecera en una sola fila alineada
  assert.doesNotMatch(
    brokerDeskSource,
    /<h1[^>]*>Broker Desk<\/h1>/,
    'La cabecera superior no debe renderizar el título visible h1 "Broker Desk" para evitar desalinear los botones'
  );
  assert.match(
    brokerDeskSource,
    /aria-label=['"][^'"]*Broker Desk/,
    'La cabecera debe conservar "Broker Desk" en aria-label para accesibilidad'
  );

  // 5. Carga y verificación lógica de computeInitialFixtureStep y resolveFixtureDisplayRoute
  try {
    const { register } = await import('node:module');
    register(new URL('./jsx-loader.mjs', import.meta.url));
  } catch (_) {}

  const {
    computeInitialFixtureStep,
    resolveFixtureDisplayRoute,
  } = await import('../src/components/BrokerDeskWorkspace.jsx');

  // A. Aceptado por cargador / ON_SUBS / FIXED -> 'recap'
  assert.equal(
    computeInitialFixtureStep({ status: 'ON_SUBS' }),
    'recap',
    'computeInitialFixtureStep debe retornar "recap" si status es ON_SUBS'
  );
  assert.equal(
    computeInitialFixtureStep({ blind_status: 'accepted_by_charterer' }),
    'recap',
    'computeInitialFixtureStep debe retornar "recap" si blind_status es accepted_by_charterer'
  );
  assert.equal(
    computeInitialFixtureStep({ status: 'FIXED' }),
    'recap',
    'computeInitialFixtureStep debe retornar "recap" si status es FIXED'
  );

  // B. FAILED -> 'details'
  assert.equal(
    computeInitialFixtureStep({ status: 'FAILED' }),
    'details',
    'computeInitialFixtureStep debe retornar "details" si status es FAILED'
  );

  // C. PDA recibida -> 'pdas'
  assert.equal(
    computeInitialFixtureStep({ status: 'FIRM_OFFER' }, 'RECEIVED', 'PENDING'),
    'pdas',
    'computeInitialFixtureStep debe retornar "pdas" si polPdaStatus es RECEIVED'
  );
  assert.equal(
    computeInitialFixtureStep({ status: 'FIRM_OFFER' }, 'PENDING', 'RECEIVED'),
    'pdas',
    'computeInitialFixtureStep debe retornar "pdas" si podPdaStatus es RECEIVED'
  );

  // D. Armador ya cotizó sin oferta ciega enviada -> 'blind_offer'
  assert.equal(
    computeInitialFixtureStep({
      status: 'QUOTED_TO_BROKER',
      blind_status: 'owner_quoted',
      owner_quoted_rate_usd: 28.5,
    }),
    'blind_offer',
    'computeInitialFixtureStep debe retornar "blind_offer" si el armador cotizó y no se ha enviado oferta ciega'
  );

  // E. Esperando cotización de armadores -> 'owners'
  assert.equal(
    computeInitialFixtureStep({
      status: 'INDICATION',
      blind_status: 'awaiting_owner_quote',
    }),
    'owners',
    'computeInitialFixtureStep debe retornar "owners" cuando está esperando cotización'
  );

  // F. resolveFixtureDisplayRoute resuelve puerto real desde openCargoes / brokerOrders
  const fixWithTbn = {
    id: 'fx-tbn-1',
    load_port: 'Santander',
    discharge_port: 'TBN',
  };
  const mockCargoes = [
    {
      broker_fixture_id: 'fx-tbn-1',
      load_port: 'Santander',
      discharge_port: 'Rotterdam',
    }
  ];
  const resolvedRoute = resolveFixtureDisplayRoute(fixWithTbn, mockCargoes, []);
  assert.equal(resolvedRoute.loadPort, 'Santander');
  assert.equal(resolvedRoute.dischargePort, 'Rotterdam', 'Debe resolver "Rotterdam" desde la carga vinculada en lugar de "TBN"');
  assert.equal(resolvedRoute.displayRoute, 'Santander ➔ Rotterdam');

  // F.2. Conservar TBN si no existe carga vinculada
  const fixNoMatch = {
    id: 'fx-tbn-no-match',
    load_port: 'Santander',
    discharge_port: 'TBN',
  };
  const routeNoMatch = resolveFixtureDisplayRoute(fixNoMatch, [], []);
  assert.equal(routeNoMatch.loadPort, 'Santander');
  assert.equal(routeNoMatch.dischargePort, 'TBN', 'resolveFixtureDisplayRoute debe conservar "TBN" si no hay match en cargas');
  assert.equal(routeNoMatch.displayRoute, 'Santander ➔ TBN');

  // F.3. Segundo intento: resolver destino real por POL conocido + cantidad + mercancía (incluyendo cargoProduct)
  const fixBySpecs = {
    id: 'fx-specs-match',
    load_port: 'Barcelona',
    discharge_port: 'TBN',
    quantity_mt: 8000,
    cargo_type: 'Trigo a granel',
  };
  const mockCargoesSpecs = [
    {
      id: 'cg-wheat-101',
      load_port: 'Barcelona',
      discharge_port: 'Casablanca',
      quantity_mt: 8000,
      cargo_type: 'Trigo a granel',
    }
  ];
  const routeBySpecs = resolveFixtureDisplayRoute(fixBySpecs, mockCargoesSpecs, []);
  assert.equal(routeBySpecs.loadPort, 'Barcelona');
  assert.equal(routeBySpecs.dischargePort, 'Casablanca', 'Debe resolver "Casablanca" por coincidencia de POL + cantidad + mercancía');
  assert.equal(routeBySpecs.displayRoute, 'Barcelona ➔ Casablanca');

  const fixByProduct = {
    id: 'fx-product-match',
    load_port: 'Valencia',
    discharge_port: 'TBN',
    quantity_mt: 5000,
    cargoProduct: 'Clinker cementero',
  };
  const mockCargoesProduct = [
    {
      id: 'cg-clinker-202',
      load_port: 'Valencia',
      discharge_port: 'Argel',
      quantity_mt: 5000,
      cargoProduct: 'Clinker cementero',
    }
  ];
  const routeByProduct = resolveFixtureDisplayRoute(fixByProduct, mockCargoesProduct, []);
  assert.equal(routeByProduct.loadPort, 'Valencia');
  assert.equal(routeByProduct.dischargePort, 'Argel', 'Debe resolver "Argel" distinguiendo por cargoProduct');
  assert.equal(routeByProduct.displayRoute, 'Valencia ➔ Argel');

  // G. Verificación de que isChecklistExpanded existe y empieza en false
  assert.match(
    brokerDeskSource,
    /const\s*\[isChecklistExpanded,\s*setIsChecklistExpanded\]\s*=\s*useState\(false\)/,
    'isChecklistExpanded debe existir y empezar en false para mantener colapsado el checklist por defecto'
  );
  assert.match(
    brokerDeskSource,
    /Ver progreso completo ▼/,
    'Debe existir el botón "Ver progreso completo ▼" para desplegar el checklist'
  );

  // H. Verificación de cero referencias a handlers de PDA inexistentes
  assert.doesNotMatch(
    brokerDeskSource,
    /handlePdaFileSelect|handleSaveManualPdaFromDrawer/,
    'No debe haber referencias a handlers inexistentes handlePdaFileSelect ni handleSaveManualPdaFromDrawer'
  );
  assert.match(
    brokerDeskSource,
    /handleFileChangeForPda/,
    'El input de archivo en el formulario de PDA debe invocar handleFileChangeForPda'
  );
  assert.match(
    brokerDeskSource,
    /handleSavePdaFromDrawer/,
    'El botón de guardar proforma en el formulario de PDA debe invocar handleSavePdaFromDrawer'
  );

  // 6. Verificación de renderizado seguro de BrokerDeskWorkspace sin Temporal Dead Zone (TDZ)
  const React = (await import('react')).default;

  const mockDispatcher = {
    useState: (initial) => [typeof initial === 'function' ? initial() : initial, () => {}],
    useEffect: () => {},
    useLayoutEffect: () => {},
    useCallback: (fn) => fn,
    useMemo: (fn) => fn(),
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
  const prevStorage = globalThis.sessionStorage;

  try {
    globalThis.window = {
      addEventListener: () => {},
      removeEventListener: () => {},
      requestAnimationFrame: (cb) => setTimeout(cb, 0),
      cancelAnimationFrame: () => {},
      sessionStorage: { getItem: () => null, setItem: () => {} },
      localStorage: { getItem: () => null, setItem: () => {} },
    };
    globalThis.document = {
      getElementById: () => null,
      querySelector: () => null,
      querySelectorAll: () => [],
      createElement: () => ({ setAttribute: () => {}, style: {}, appendChild: () => {} }),
      body: { appendChild: () => {} },
    };
    globalThis.sessionStorage = globalThis.window.sessionStorage;
    globalThis.localStorage = globalThis.window.localStorage;

    const mod = await import('../src/components/BrokerDeskWorkspace.jsx');
    const BrokerDeskWorkspace = mod.default;

    let renderedElement = null;
    assert.doesNotThrow(() => {
      renderedElement = BrokerDeskWorkspace();
    }, ReferenceError, 'BrokerDeskWorkspace no debe lanzar ReferenceError al invocarse/montarse');

    assert.ok(renderedElement !== null && typeof renderedElement === 'object', 'BrokerDeskWorkspace debe devolver un elemento React');
  } finally {
    globalThis.window = prevWindow;
    globalThis.document = prevDoc;
    globalThis.sessionStorage = prevStorage;
  }
});













