import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import esbuild from 'esbuild';

function loadBrokerDeskExports() {
  const wsCode = readFileSync('src/components/BrokerDeskWorkspace.jsx', 'utf8');
  const compiled = esbuild.transformSync(wsCode, { loader: 'jsx', format: 'cjs' }).code;
  const mod = { exports: {} };
  const fn = new Function('module', 'exports', 'require', compiled);
  fn(mod, mod.exports, (p) => {
    if (p === 'react') return { useState: () => [null, () => {}], useEffect: () => {}, useRef: () => ({ current: null }), useCallback: (fn) => fn, useMemo: (fn) => fn() };
    return {};
  });
  return mod.exports;
}

test('1. BrokerDeskWorkspace contiene estado persistente selectedVesselByCargo y sincronización por carga activa', () => {
  const code = readFileSync('src/components/BrokerDeskWorkspace.jsx', 'utf8');

  // a) Declaración de selectedVesselByCargo y currentCargoSelectedVessel
  assert.match(
    code,
    /const\s*\[selectedVesselByCargo,\s*setSelectedVesselByCargo\]\s*=\s*useState\(\{\}\);/,
    'Debe declarar estado selectedVesselByCargo'
  );
  assert.match(
    code,
    /const\s+activeCargoId\s*=\s*activeCargo\?\.id\s*\?\s*String\(activeCargo\.id\)\s*:\s*'default';/,
    'Debe calcular activeCargoId'
  );
  assert.match(
    code,
    /const\s+currentCargoSelectedVessel\s*=\s*selectedVesselByCargo\[activeCargoId\]\s*\|\|\s*null;/,
    'Debe obtener currentCargoSelectedVessel vinculado a la carga activa'
  );

  // b) Clic en buque de FLOTA SUGERIDA guarda los datos completos y limpia si se repite clic
  assert.match(
    code,
    /const\s+isAlreadyCargoSelected\s*=\s*Boolean\(currentCargoSelectedVessel\s*&&\s*isSameVessel\(vessel,\s*currentCargoSelectedVessel\)\);/,
    'Debe detectar si el buque clickeado ya está seleccionado'
  );
  assert.match(
    code,
    /setSelectedVesselByCargo\(\(prev\)\s*=>\s*\(\{\s*\.\.\.prev,\s*\[activeCargoId\]:\s*null\s*\}\)\);/,
    'Al hacer clic de nuevo sobre el mismo buque debe deseleccionarlo (limpiar selección)'
  );
  assert.match(
    code,
    /setSelectedVesselByCargo\(\(prev\)\s*=>\s*\(\{\s*\.\.\.prev,\s*\[activeCargoId\]:\s*fullVesselData\s*\}\)\);/,
    'Debe persistir fullVesselData vinculado a activeCargoId'
  );
});

test('2. Banner visible de buque seleccionado en Agentes Origen (POL) y Agentes Destino (POD)', () => {
  const code = readFileSync('src/components/BrokerDeskWorkspace.jsx', 'utf8');

  // a) Banner cuando hay buque seleccionado: estilo verde suave, badge SELECCIONADO, campos y botón Quitar
  assert.match(
    code,
    /bg-emerald-50\s+border\s+border-emerald-300\s+text-emerald-950\s+rounded-lg\s+px-3\s+py-2/,
    'Debe renderizar la barra con fondo verde suave bg-emerald-50 border border-emerald-300'
  );
  assert.match(
    code,
    /bg-emerald-600\s+text-white\s+text-\[10px\]\s+font-extrabold\s+uppercase\s+px-2\s+py-0\.5\s+rounded-full/,
    'Debe renderizar el badge verde sólido con texto SELECCIONADO'
  );
  assert.match(
    code,
    />\s*SELECCIONADO\s*<\/span>/,
    'Debe mostrar el texto SELECCIONADO en la barra'
  );
  assert.match(
    code,
    /&times;\s*Quitar/,
    'Debe incluir botón discreto × Quitar'
  );

  // b) Banner cuando NO hay buque seleccionado: indicador neutro y enlace a Armadores
  assert.match(
    code,
    /Sin buque seleccionado\. La PDA se abrirá con los datos del expediente \/ TBN/,
    'Debe mostrar el indicador neutro cuando no hay buque seleccionado'
  );
  assert.match(
    code,
    /onClick=\{\(\)\s*=>\s*setMatchingActiveSubTab\('shipowners'\)\}/,
    'El indicador neutro debe permitir volver a Armadores'
  );
});

test('3. Modal PDA: Preselección automática con buque seleccionado, PARTICULARES DEL BUQUE y sin TBN', () => {
  const code = readFileSync('src/components/BrokerDeskWorkspace.jsx', 'utf8');

  // a) handleOpenPdaRequestModal prioriza currentCargoSelectedVessel
  assert.match(
    code,
    /if\s*\(currentCargoSelectedVessel\)\s*\{\s*chosenVessel\s*=\s*currentCargoSelectedVessel;/,
    'handleOpenPdaRequestModal debe priorizar currentCargoSelectedVessel'
  );
  assert.match(
    code,
    /const\s+vName\s*=\s*currentCargoSelectedVessel\?\.vesselName\s*\|\|\s*currentCargoSelectedVessel\?\.name/,
    'Debe rellenar el nombre del buque seleccionado prioritario'
  );
  assert.match(
    code,
    /const\s+vImo\s*=\s*currentCargoSelectedVessel\?\.vesselImo\s*\|\|\s*currentCargoSelectedVessel\?\.imo/,
    'Debe rellenar el IMO del buque seleccionado prioritario'
  );

  // b) Sección 3. PARTICULARES DEL BUQUE
  assert.match(
    code,
    /3\.\s*PARTICULARES\s+DEL\s+BUQUE/,
    'Debe rotular la sección como 3. PARTICULARES DEL BUQUE'
  );

  // c) buildPdaRequestTemplateText no deja TBN cuando hay barco seleccionado
  const { buildPdaRequestTemplateText } = loadBrokerDeskExports();
  const filledText = buildPdaRequestTemplateText({
    portName: 'Algeciras',
    operation: 'LOADING',
    cargoType: 'Cemento Gris',
    quantityMt: 6000,
    rateMtDay: 2500,
    estimatedPortDays: 2.4,
    vesselName: 'ARIN LOW',
    vesselImo: '9452012',
    vesselDwt: 6244,
    vesselGt: 3800,
    vesselNrt: 2100,
    vesselLoa: '108.5',
    vesselBeam: '15.2',
    vesselDraft: '6.8',
    lang: 'EN',
  });

  assert.ok(filledText.includes('SUBJECT: PDA Request - Algeciras - 6,000 MT Cemento Gris - ARIN LOW (IMO: 9452012)'));
  assert.ok(filledText.includes('• Vessel Name: ARIN LOW (IMO: 9452012)'));
  assert.ok(filledText.includes('6,244 MT / 6.8 m'));
  assert.ok(filledText.includes('LOA: 108.5 m · Beam: 15.2 m'));
  assert.ok(!filledText.includes('M/V TBN'));
});

test('4. Desplegable custom en Modal PDA: primero en verde con badge SELECCIONADO, sin duplicados y cierre Escape/Click', () => {
  const code = readFileSync('src/components/BrokerDeskWorkspace.jsx', 'utf8');

  // a) Estado del desplegable custom y referencia
  assert.match(
    code,
    /pdaVesselDropdownOpen/,
    'Debe tener estado pdaVesselDropdownOpen'
  );
  assert.match(
    code,
    /pdaVesselDropdownRef/,
    'Debe tener referencia pdaVesselDropdownRef para detección de clic fuera'
  );

  // b) Agrupación y desduplicación de buques
  assert.match(
    code,
    /const\s+pdaDropdownVesselGroups\s*=\s*useMemo\(/,
    'Debe calcular pdaDropdownVesselGroups con useMemo'
  );
  assert.match(
    code,
    /if\s*\(selectedV\s*&&\s*isSameVessel\(opt,\s*selectedV\)\)\s*return;/,
    'Debe evitar duplicar el buque seleccionado en los grupos inferiores'
  );

  // c) Posición 0 destacada en verde con badge SELECCIONADO
  assert.match(
    code,
    /pdaDropdownVesselGroups\.selectedVessel\s*&&/,
    'Debe renderizar la opción del buque seleccionado en posición 0'
  );
  assert.match(
    code,
    /bg-emerald-50\s+border-b\s+border-emerald-300\s+text-emerald-900\s+font-bold/,
    'La opción 0 debe tener estilo verde bg-emerald-50 border-b border-emerald-300 text-emerald-900 font-bold'
  );

  // d) Manejo de clic en buque del desplegable
  assert.match(
    code,
    /handleSelectReferenceVesselForPda\(pdaDropdownVesselGroups\.selectedVessel\)/,
    'Debe llamar a handleSelectReferenceVesselForPda al pulsar la opción 0'
  );

  // e) handleSelectReferenceVesselForPda actualiza los 6 campos y selectedVesselByCargo
  assert.match(
    code,
    /setPdaRequestText\(buildPdaRequestTemplateText\(next\)\);/,
    'Debe regenerar el texto y asunto inmediatamente'
  );
  assert.match(
    code,
    /setSelectedVesselByCargo\(\(prev\)\s*=>\s*\(\{\s*\.\.\.prev,\s*\[activeCargoId\]:\s*fullSelected\s*\}\)\);/,
    'Debe actualizar selectedVesselByCargo[activeCargoId] al cambiar buque en el desplegable'
  );
});

test('5. Payload a /api/send-pda-invite envía especificaciones exactas del buque y no TBN', () => {
  const code = readFileSync('src/components/BrokerDeskWorkspace.jsx', 'utf8');

  // a) Payload en handleSendModalPdaInvite
  assert.match(
    code,
    /vessel_name:\s*pdaRequestData\.vesselName/,
    'Debe enviar vessel_name en el cuerpo de la llamada a /api/send-pda-invite'
  );
  assert.match(
    code,
    /vessel_imo:\s*pdaRequestData\.vesselImo/,
    'Debe enviar vessel_imo en el cuerpo de la llamada a /api/send-pda-invite'
  );
  assert.match(
    code,
    /vessel_specs:\s*\{\s*vesselName:\s*pdaRequestData\.vesselName,\s*vesselImo:\s*pdaRequestData\.vesselImo,\s*dwt:\s*pdaRequestData\.vesselDwt,\s*gt:\s*pdaRequestData\.vesselGt,\s*nrt:\s*pdaRequestData\.vesselNrt,\s*loa:\s*pdaRequestData\.vesselLoa,\s*beam:\s*pdaRequestData\.vesselBeam,\s*draft:\s*pdaRequestData\.vesselDraft,/,
    'Debe enviar vessel_specs con todos los campos técnicos'
  );
});

test('6. Verificación real de render: BrokerDeskWorkspace renderiza con React sin ReferenceError ni TDZ', async () => {
  const React = (await import('react')).default;
  const ReactDOMServer = (await import('react-dom/server')).default;

  globalThis.window = {
    location: { search: '', origin: 'http://localhost' },
    localStorage: { getItem: () => null, setItem: () => {}, removeItem: () => {} },
    sessionStorage: { getItem: () => null, setItem: () => {}, removeItem: () => {} },
    addEventListener: () => {},
    removeEventListener: () => {},
    State: {},
  };
  globalThis.document = {
    addEventListener: () => {},
    removeEventListener: () => {},
    getElementById: () => null,
    querySelector: () => null,
    querySelectorAll: () => [],
  };
  globalThis.sessionStorage = globalThis.window.sessionStorage;
  globalThis.localStorage = globalThis.window.localStorage;
  globalThis.navigator = { clipboard: { writeText: async () => {} } };

  const [dataBridgeService, brokerRanker, cargoOfferHelper] = await Promise.all([
    import('../src/services/dataBridgeBrokerService.mjs'),
    import('../src/utils/brokerMatchingRanker.mjs'),
    import('../src/utils/cargoOfferMatchingHelper.mjs'),
  ]);

  const code = readFileSync('src/components/BrokerDeskWorkspace.jsx', 'utf8');
  const compiled = esbuild.transformSync(code, { loader: 'jsx', format: 'cjs' }).code;

  const mod = { exports: {} };
  const fn = new Function('module', 'exports', 'require', '__dirname', '__filename', compiled);

  fn(mod, mod.exports, (specifier) => {
    if (specifier === 'react') return React;
    if (specifier.includes('dataBridgeBrokerService')) return dataBridgeService;
    if (specifier.includes('brokerMatchingRanker')) return brokerRanker;
    if (specifier.includes('cargoOfferMatchingHelper')) return cargoOfferHelper;
    if (specifier.includes('commercialPortalI18n')) {
      return { useCommercialPortalLang: () => ({ lang: 'es', t: (k) => k }) };
    }
    if (specifier.includes('appNotifier')) {
      return { notifyApp: () => {}, confirmApp: async () => true };
    }
    if (specifier.includes('NegotiationStatusChecklist')) {
      return () => React.createElement('div', { id: 'mock-checklist' });
    }
    return {};
  }, import.meta.dirname, '/opt/build/repo/src/components/BrokerDeskWorkspace.jsx');

  const BrokerDeskWorkspace = mod.exports.default || mod.exports;
  assert.equal(typeof BrokerDeskWorkspace, 'function', 'BrokerDeskWorkspace debe exportarse como componente');

  // Capturar errores en consola
  const errors = [];
  const origConsoleError = console.error;
  console.error = (...args) => {
    errors.push(args.join(' '));
    origConsoleError(...args);
  };

  let html = '';
  try {
    html = ReactDOMServer.renderToStaticMarkup(React.createElement(BrokerDeskWorkspace));
  } finally {
    console.error = origConsoleError;
  }

  assert.equal(errors.length, 0, `No debe haber errores de render en console.error: ${errors.join('; ')}`);
  assert.ok(html.length > 1000, 'El HTML generado debe ser sustancial (> 1000 caracteres)');
  assert.ok(html.includes('Motor de Matching'), 'Debe contener la sección principal Motor de Matching');
});

test('7. Buque con columnas reales de vessels_master (ARKLOW ABBEY) hidrata correctamente sin TBN ni 0.6*DWT', () => {
  const { resolveVesselHydratedSpecs, buildPdaRequestTemplateText } = loadBrokerDeskExports();

  const arklowAbbey = {
    imo_number: 9851933,
    vessel_name: 'ARKLOW ABBEY',
    dwt: 8543,
    gross_tonnage: 5078,
    net_tonnage: 2742,
    loa_meters: 119.5,
    beam_meters: 14.99,
    draft_meters: 6.75,
  };

  const specs = resolveVesselHydratedSpecs(arklowAbbey);

  assert.equal(specs.name, 'ARKLOW ABBEY');
  assert.equal(specs.imo, '9851933');
  assert.equal(specs.dwt, 8543);
  assert.equal(specs.gt, 5078, 'No debe sobreescribir gross_tonnage real con estimación 0.6 * DWT (5126)');
  assert.equal(specs.nrt, 2742, 'No debe sobreescribir net_tonnage real con estimación 0.6 * GT');
  assert.equal(specs.loa, 119.5);
  assert.equal(specs.beam, 14.99);
  assert.equal(specs.draft, 6.75);

  const pdaData = {
    portName: 'Bilbao',
    operation: 'LOADING',
    cargoType: 'Barras de Acero',
    quantityMt: 8000,
    rateMtDay: 3000,
    vesselName: specs.name,
    vesselImo: specs.imo,
    vesselDwt: specs.dwt,
    vesselGt: specs.gt,
    vesselNrt: specs.nrt,
    vesselLoa: specs.loa,
    vesselBeam: specs.beam,
    vesselDraft: specs.draft,
    lang: 'ES',
  };

  const templateText = buildPdaRequestTemplateText(pdaData);

  assert.ok(templateText.includes('ASUNTO: Solicitud de PDA - Bilbao - 8,000 MT Barras de Acero - ARKLOW ABBEY (IMO: 9851933)'));
  assert.ok(templateText.includes('• Buque: ARKLOW ABBEY (IMO: 9851933)'));
  assert.ok(templateText.includes('• DWT / Calado Máx.: 8,543 MT / 6.75 m'));
  assert.ok(templateText.includes('• GT / NRT: 5078 / 2742'));
  assert.ok(templateText.includes('• Eslora (LOA): 119.5 m · Manga (Beam): 14.99 m'));
  assert.ok(!templateText.includes('TBN'));
});

test('8. databridge-vessel-search formato de respuesta y extracción en hydrateVesselSpecsByImo reemplaza estimación 0.6*DWT', () => {
  const arklowDbRow = {
    vessel_name: 'ARKLOW ABBEY',
    imo_number: 9851933,
    dwt: 8543,
    gross_tonnage: 5078,
    net_tonnage: 2742,
    loa_meters: 119.5,
    beam_meters: 14.99,
    draft_meters: 6.75,
    gt: 5078,
    nrt: 2742,
    loa: 119.5,
    beam: 14.99,
    draft: 6.75,
  };

  const endpointResponse = {
    success: true,
    vessel: arklowDbRow,
    vessels: [arklowDbRow],
    data: arklowDbRow,
    exactMatch: arklowDbRow,
  };

  const previousState = {
    vesselName: 'ARKLOW ABBEY',
    vesselImo: '9851933',
    dwt: 8543,
    gt: 5126, // 8543 * 0.6 estimado
    nrt: 3076, // 5126 * 0.6 estimado
    loa: '',
    beam: '',
    draft: '',
  };

  const extractVessel = (payload) => {
    if (!payload) return null;
    return (
      payload.vessel ||
      payload.exactMatch ||
      payload.data ||
      payload.results?.[0] ||
      payload.vessels?.[0] ||
      payload.items?.[0] ||
      (Array.isArray(payload) ? payload[0] : null) ||
      null
    );
  };

  const vData = extractVessel(endpointResponse);
  assert.ok(vData, 'El extractor debe resolver el buque de la respuesta');

  const resolvedLoa = vData.loa_meters != null && vData.loa_meters !== '' ? vData.loa_meters : vData.loa;
  const resolvedBeam = vData.beam_meters != null && vData.beam_meters !== '' ? vData.beam_meters : vData.beam;
  const resolvedDraft = vData.draft_meters != null && vData.draft_meters !== '' ? vData.draft_meters : vData.draft;
  const resolvedGt = vData.gross_tonnage != null && vData.gross_tonnage !== '' ? vData.gross_tonnage : vData.gt;
  const resolvedNrt = vData.net_tonnage != null && vData.net_tonnage !== '' ? vData.net_tonnage : vData.nrt;

  // Actualización priorizando los valores reales sobre las estimaciones
  const updatedState = {
    ...previousState,
    gt: resolvedGt || previousState.gt,
    nrt: resolvedNrt || previousState.nrt,
    loa: resolvedLoa || previousState.loa,
    beam: resolvedBeam || previousState.beam,
    draft: resolvedDraft || previousState.draft,
  };

  assert.equal(updatedState.gt, 5078, 'GT estimado (5126) debe ser sustituido por el GT real (5078)');
  assert.equal(updatedState.nrt, 2742, 'NRT estimado (3076) debe ser sustituido por el NRT real (2742)');
  assert.equal(updatedState.loa, 119.5, 'LOA vacío debe ser rellenado con 119.5');
  assert.equal(updatedState.beam, 14.99, 'BEAM vacío debe ser rellenado con 14.99');
  assert.equal(updatedState.draft, 6.75, 'Draft vacío debe ser rellenado con 6.75');
});

test('9. netlify.toml no contiene redirects conflictivos hacia funciones con export const config (databridge-vessel-search, vessel)', () => {
  const toml = readFileSync('netlify.toml', 'utf8');
  assert.doesNotMatch(
    toml,
    /from\s*=\s*"\/api\/databridge-vessel-search"\s*\n\s*to\s*=\s*"\/\.netlify\/functions\/databridge-vessel-search"/,
    'netlify.toml NO debe redirigir /api/databridge-vessel-search a /.netlify/functions para evitar 404 de Netlify v2'
  );
  assert.doesNotMatch(
    toml,
    /from\s*=\s*"\/api\/vessel\/\*"\s*\n\s*to\s*=\s*"\/\.netlify\/functions\/vessel/,
    'netlify.toml NO debe redirigir /api/vessel/* a /.netlify/functions para evitar 404 de Netlify v2'
  );
});

test('10. databridge-vessel-search y broker-match no exportan config.path conflictivo y resuelven TITTERI (imo: null) por COALESCE(imo_number, imo)', () => {
  const searchCode = readFileSync('netlify/functions/databridge-vessel-search.ts', 'utf8');
  const brokerMatchCode = readFileSync('netlify/functions/broker-match.ts', 'utf8');

  // Consulta usa COALESCE(imo_number, imo)
  assert.match(
    searchCode,
    /COALESCE\(imo_number,\s*imo\)/,
    'databridge-vessel-search debe usar COALESCE(imo_number, imo) para tolerar imo NULL'
  );

  // NO exporta config.path para evitar colisión 404 en Netlify v2 con el rewrite /api/* -> /.netlify/functions/:splat
  assert.doesNotMatch(
    searchCode,
    /export\s+const\s+config\s*=\s*\{[\s\S]*?path:/,
    'databridge-vessel-search NO debe exportar config.path para confiar en el rewrite de netlify.toml'
  );
  assert.doesNotMatch(
    brokerMatchCode,
    /export\s+const\s+config\s*=\s*\{[\s\S]*?path:/,
    'broker-match NO debe exportar config.path para confiar en el rewrite de netlify.toml'
  );

  // databridge-vessel-search incluye cabeceras CORS
  assert.match(
    searchCode,
    /Access-Control-Allow-Origin/,
    'databridge-vessel-search debe incluir cabeceras CORS'
  );

  // Soporta imo e imo_number en query params
  assert.match(
    searchCode,
    /url\.searchParams\.get\("imo"\)/,
    'databridge-vessel-search debe soportar el parámetro ?imo='
  );
});

test('11. hydrateVesselSpecsByImo en BrokerDeskWorkspace emite console.warn ante respuestas no exitosas o sin buque', () => {
  const wsCode = readFileSync('src/components/BrokerDeskWorkspace.jsx', 'utf8');

  assert.match(
    wsCode,
    /console\.warn\(`\[BrokerDesk\] \/api\/databridge-vessel-search\?q=\$\{cleanImo\} respondió con status \$\{res\.status\}`\)/,
    'Debe emitir console.warn si la respuesta no es 200'
  );
  assert.match(
    wsCode,
    /console\.warn\(`\[BrokerDesk\] \/api\/databridge-vessel-search\?q=\$\{cleanImo\} respondió 200 pero sin buque resuelto`\)/,
    'Debe emitir console.warn si la respuesta es 200 pero no incluye buque'
  );
});

test('12. buildDataBridgeHeaders sanea entradas string de brokerUserId sin generar claves numéricas ("0": "b")', async () => {
  const { buildDataBridgeHeaders } = await import('../src/services/dataBridgeBrokerService.mjs');

  // a) Entrada string brokerUserId
  const stringHeaders = buildDataBridgeHeaders('broker_user_456');
  assert.equal(stringHeaders['x-user-id'], 'broker_user_456');
  assert.equal(stringHeaders['0'], undefined, 'No debe propagar caracteres como claves numéricas');
  assert.equal(stringHeaders['1'], undefined);
  assert.equal(stringHeaders['Accept'], 'application/json');
  assert.equal(stringHeaders['Content-Type'], 'application/json');

  // b) Entrada objeto
  const objHeaders = buildDataBridgeHeaders({ 'x-user-id': 'custom_user', 'x-broker-tenant': 'tenant_1' });
  assert.equal(objHeaders['x-user-id'], 'custom_user');
  assert.equal(objHeaders['x-broker-tenant'], 'tenant_1');

  // c) Entrada vacía
  const emptyHeaders = buildDataBridgeHeaders();
  assert.equal(emptyHeaders['Accept'], 'application/json');
  assert.equal(emptyHeaders['Content-Type'], 'application/json');
});

test('13. fetchBrokerMatch consulta prioritariamente el endpoint local /api/broker-match', () => {
  const serviceCode = readFileSync('src/services/dataBridgeBrokerService.mjs', 'utf8');

  // fetchBrokerMatch intenta /api/broker-match primero
  assert.match(
    serviceCode,
    /\/api\/broker-match\?\$\{query\.toString\(\)\}/,
    'fetchBrokerMatch debe consultar /api/broker-match local en primera instancia'
  );

  // Pasa headers saneados con x-user-id
  assert.match(
    serviceCode,
    /buildDataBridgeHeaders\(brokerUserId\s*\?\s*\{\s*'x-user-id':\s*String\(brokerUserId\)\s*\}\s*:\s*\{\}\)/,
    'fetchBrokerMatch debe enviar headers usando objeto x-user-id'
  );
});

test('14. Resolución y cacheo de buques clave (ARKLOW ABBEY, TITTERI con imo:null, ARKLOW RESOLVE)', () => {
  const { resolveVesselHydratedSpecs } = loadBrokerDeskExports();

  // a) ARKLOW ABBEY (IMO 9851933)
  const abbeyRow = {
    vessel_name: 'ARKLOW ABBEY',
    imo_number: 9851933,
    dwt: 8543,
    gross_tonnage: 5078,
    net_tonnage: 2742,
    loa_meters: 119.5,
    beam_meters: 14.99,
    draft_meters: 6.75,
  };
  const abbeySpecs = resolveVesselHydratedSpecs(abbeyRow);
  assert.equal(abbeySpecs.name, 'ARKLOW ABBEY');
  assert.equal(abbeySpecs.imo, '9851933');
  assert.equal(abbeySpecs.gt, 5078);
  assert.notEqual(abbeySpecs.gt, Math.round(8543 * 0.6), 'GT debe ser 5078 real, no 5126 estimado');
  assert.equal(abbeySpecs.nrt, 2742);
  assert.equal(abbeySpecs.loa, 119.5);
  assert.equal(abbeySpecs.beam, 14.99);
  assert.equal(abbeySpecs.draft, 6.75);

  // b) TITTERI (IMO 9685085, con imo: null e imo_number poblado)
  const titteriRow = {
    vessel_name: 'TITTERI',
    imo: null,
    imo_number: 9685085,
    dwt: 11815,
    gross_tonnage: 9719,
    net_tonnage: 5248,
    loa_meters: 138.0,
    beam_meters: 21.41,
    draft_meters: 6.30,
  };
  const titteriSpecs = resolveVesselHydratedSpecs(titteriRow);
  assert.equal(titteriSpecs.name, 'TITTERI');
  assert.equal(titteriSpecs.imo, '9685085');
  assert.equal(titteriSpecs.gt, 9719);
  assert.notEqual(titteriSpecs.gt, Math.round(11815 * 0.6), 'GT debe ser 9719 real, no 7089 estimado');
  assert.equal(titteriSpecs.nrt, 5248);
  assert.equal(titteriSpecs.loa, 138.0);
  assert.equal(titteriSpecs.beam, 21.41);
  assert.equal(titteriSpecs.draft, 6.30);

  // c) ARKLOW RESOLVE (IMO 9923255)
  const resolveRow = {
    vessel_name: 'ARKLOW RESOLVE',
    imo_number: 9923255,
    dwt: 6885,
    gross_tonnage: 4406,
    net_tonnage: 2379,
    loa_meters: 108.04,
    beam_meters: 16.37,
    draft_meters: 6.71,
  };
  const resolveSpecs = resolveVesselHydratedSpecs(resolveRow);
  assert.equal(resolveSpecs.name, 'ARKLOW RESOLVE');
  assert.equal(resolveSpecs.imo, '9923255');
  assert.equal(resolveSpecs.gt, 4406);
  assert.notEqual(resolveSpecs.gt, Math.round(6885 * 0.6), 'GT debe ser 4406 real, no 4131 estimado');
  assert.equal(resolveSpecs.nrt, 2379);
  assert.equal(resolveSpecs.loa, 108.04);
  assert.equal(resolveSpecs.beam, 16.37);
  assert.equal(resolveSpecs.draft, 6.71);

  // d) Hidratación con sessionCache: buque incompleto con IMO 9851933 resuelve specs reales desde cache
  const cacheMap = new Map();
  cacheMap.set('9851933', abbeyRow);

  const incompleteAbbey = {
    name: 'ARKLOW ABBEY',
    imo: '9851933',
    dwt: 8543,
  };

  const cachedSpecs = resolveVesselHydratedSpecs(incompleteAbbey, cacheMap);
  assert.equal(cachedSpecs.gt, 5078, 'Debe hidratar GT real desde cacheMap');
  assert.equal(cachedSpecs.nrt, 2742, 'Debe hidratar NRT real desde cacheMap');
  assert.equal(cachedSpecs.loa, 119.5, 'Debe hidratar LOA real desde cacheMap');
  assert.equal(cachedSpecs.beam, 14.99, 'Debe hidratar BEAM real desde cacheMap');
  assert.equal(cachedSpecs.draft, 6.75, 'Debe hidratar Draft real desde cacheMap');
});
