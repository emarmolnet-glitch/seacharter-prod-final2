import test from 'node:test';
import assert from 'node:assert/strict';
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
  deleteBrokerContact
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

  // 2. Validar excepciones CSS de tema claro para #broker-desk-root:
  assert.match(
    indexHtml,
    /:not\(#broker-desk-root \*\):not\(#broker-desk-root\)/,
    'Las reglas globales de .theme-light button deben excluir a #broker-desk-root'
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

  // 1. Exclusión en .theme-light button
  assert.match(
    indexHtml,
    /:not\(#global-view-mode-switch \*\):not\(#global-view-mode-switch\)/,
    '.theme-light button debe excluir #global-view-mode-switch para no aplanar botones de modo'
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

  // 5. Botones inactivos transparentes y color #64748B
  assert.match(
    indexHtml,
    /#global-view-mode-switch button\[aria-pressed="false"\][\s\S]*?background-color:\s*transparent\s*!important[\s\S]*?color:\s*#64748B\s*!important/,
    'Botones inactivos deben tener fondo transparente y color #64748B'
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



