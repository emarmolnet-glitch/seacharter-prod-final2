import test from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { register } from 'node:module';
import React from 'react';
import { renderToStaticMarkup } from 'react-dom/server';

const loader = `
import { readFile } from 'node:fs/promises';
import ts from '${import.meta.resolve('typescript')}';
export async function load(url, context, nextLoad) {
  if (!url.endsWith('.jsx')) return nextLoad(url, context);
  const result = ts.transpileModule(await readFile(new URL(url), 'utf8'), {
    compilerOptions: { jsx: ts.JsxEmit.React, module: ts.ModuleKind.ESNext, target: ts.ScriptTarget.ES2022 },
    fileName: url,
  });
  return { format: 'module', source: result.outputText, shortCircuit: true };
}`;
register('data:text/javascript,' + encodeURIComponent(loader), import.meta.url);

const { default: VoyageExecutiveReportModal } = await import('../src/components/VoyageExecutiveReportModal.jsx');
import {
  safeText,
  formatLaycan,
  buildCounterOfferContext,
  renderCounterOfferText,
  markFixtureAccepted,
  openCounterOfferModal,
  formatDisplayLaycan,
  capitalizePortName
} from '../src/counter-offer-generator.mjs';

test('Caso completo mármol BOHWA AMOY (2005) Chennai -> Bejaia vía Suez con SHORE_CRANE y trincaje $0', () => {
  const mockState = {
    vesselName: 'BOHWA AMOY',
    imo: '9312345',
    dwt: 53500,
    yearBuilt: 2005,
    flag: 'Panama',
    cargo: 45000,
    commodity: 'Rough Marble Blocks',
    cargoCategory: 'Carga de Proyecto (Breakbulk)',
    pol: 'Chennai (IN)',
    pod: 'Bejaia (DZ)',
    canal: 'Suez',
    canal_efectivo: 'Suez',
    awrpApplicable: true,
    podWaitDays: 2.5,
    initialOwnerOffer: 42.50,
    chartererTarget: 38.00,
    demurrageRate: 15000,
    laycan: '15-20 Jan 2027',
    charterPartyStandard: 'GENCON 1994',
    costeTrincaje: 0,
    estibaTerminal: 0,
    cargoVisualAnalysis: {
      requiresDunnage: true,
      requiresLashing: true,
      gearSelection: 'SHORE_CRANE',
      unitWeightMT: 28.5,
      dimensions: { length: 3.2, width: 1.8, height: 1.5 }
    }
  };

  const ctx = buildCounterOfferContext(mockState);

  // Verificación de datos extraídos
  assert.equal(ctx.vesselName, 'BOHWA AMOY');
  assert.equal(ctx.imo, '9312345');
  assert.equal(ctx.dwt, 53500);
  assert.equal(ctx.yearBuilt, 2005);
  assert.equal(ctx.terms, 'FIOSLSD');
  assert.equal(ctx.isShoreCraneRequired, true);

  // Verificación de escudos marítimos automáticos
  assert.ok(ctx.activeShields.includes('FIOSLSD'), 'Debe activar FIOSLSD por mármol/dunnage con trincaje $0');
  assert.ok(ctx.activeShields.includes('OAP'), 'Debe activar OAP para buque con >= 20 años');
  assert.ok(ctx.activeShields.includes('CONWARTIME_AWRP'), 'Debe activar CONWARTIME_AWRP por ruta vía Suez');
  assert.ok(ctx.activeShields.includes('WIBON_NON_REV_FD'), 'Debe activar WIBON_NON_REV_FD por congestión POD');
  assert.ok(ctx.activeShields.includes('PAYMENT_BBB_TAXES'), 'Debe activar PAYMENT_BBB_TAXES por descarga en Argelia');

  // Renderizado Email en Inglés
  const emailEn = renderCounterOfferText(ctx, { format: 'email', lang: 'en' });
  assert.match(emailEn, /Subject:.*COUNTER-OFFER/i);
  assert.match(emailEn, /MV BOHWA AMOY/);
  assert.match(emailEn, /FIOSLSD/);
  assert.match(emailEn, /BIMCO CONWARTIME 2013/);
  assert.match(emailEn, /Over-Age Insurance Premium/i);
  assert.match(emailEn, /Before Breaking Bulk \(BBB\)/);
  assert.match(emailEn, /FSHEX UU/);
  assert.match(emailEn, /USD 38\.00/);
  assert.match(emailEn, /USD 15,000/);

  // Renderizado WhatsApp en Español
  const waEs = renderCounterOfferText(ctx, { format: 'whatsapp', lang: 'es' });
  assert.match(waEs, /\*CONTRAOFERTA COMERCIAL/);
  assert.match(waEs, /BOHWA AMOY/);
  assert.match(waEs, /FIOSLSD/);
  assert.match(waEs, /BBB/);
  assert.match(waEs, /FSHEX UU/);
  assert.match(waEs, /38\.00/);
});

test('Caso con costeTrincaje > 0 adapta términos para no declarar FIOSLSD contradictorio', () => {
  const mockState = {
    vesselName: 'PACIFIC TRADER',
    cargo: 20000,
    commodity: 'Steel Pipes',
    cargoCategory: 'Carga de Proyecto (Breakbulk)',
    pol: 'Antwerp',
    pod: 'Houston',
    costeTrincaje: 12500,
    estibaTerminal: 0,
    cargoVisualAnalysis: {
      requiresLashing: true
    }
  };

  const ctx = buildCounterOfferContext(mockState);

  assert.equal(ctx.activeShields.includes('FIOSLSD'), false, 'NO debe tener escudo FIOSLSD cuando el armador asume trincaje');
  assert.ok(ctx.activeShields.includes('FIOS_LASHING_INCLUDED'), 'Debe reflejar que el lashing está incluido por el armador');
  assert.match(ctx.terms, /Lashing\/Dunnage Included by Owners/i);

  const emailText = renderCounterOfferText(ctx, { format: 'email', lang: 'en' });
  assert.match(emailText, /lashing and dunnage.*included and performed by Owners/i);
  assert.doesNotMatch(emailText, /loading, stowage, dunnage, lashing and securing strictly for charterers' risk/i);
});

test('Caso estándar sin foto ni buque (TBN) tiene salida limpia sin undefined, null ni NaN', () => {
  const emptyState = {};
  const ctx = buildCounterOfferContext(emptyState);

  assert.equal(ctx.vesselName, 'TBN');
  assert.equal(ctx.pol, 'POL');
  assert.equal(ctx.pod, 'POD');

  const emailEn = renderCounterOfferText(ctx, { format: 'email', lang: 'en' });
  const emailEs = renderCounterOfferText(ctx, { format: 'email', lang: 'es' });
  const waEn = renderCounterOfferText(ctx, { format: 'whatsapp', lang: 'en' });
  const waEs = renderCounterOfferText(ctx, { format: 'whatsapp', lang: 'es' });

  for (const text of [emailEn, emailEs, waEn, waEs]) {
    assert.doesNotMatch(text, /undefined/i, 'No debe contener "undefined"');
    assert.doesNotMatch(text, /null/i, 'No debe contener "null"');
    assert.doesNotMatch(text, /NaN/i, 'No debe contener "NaN"');
    assert.ok(text.length > 50, 'El texto generado debe tener longitud sustancial');
  }
});

test('Verificación estricta de confidencialidad comercial: ningún texto contiene OPEX, búnker, PDA ni margen neto', () => {
  const fullSensitiveState = {
    vesselName: 'SECRET VESSEL',
    dwt: 45000,
    cargo: 40000,
    commodity: 'Wheat',
    pol: 'Constanta',
    pod: 'Alexandria',
    initialOfferUSDMT: 25.00,
    targetFreightUSDMT: 22.00,
    demurrageUSDDay: 12000,
    // Valores confidenciales que NUNCA deben filtrarse al cliente
    costOpex: 85000,
    opex: 4500,
    costBunkers: 120000,
    totalBunkers: 120000,
    bunkerCost: 120000,
    costPda: 45000,
    pdaPol: 22000,
    pdaPod: 23000,
    canalTollUSD: 180000,
    netProfitOwner: 35000,
    netProfitCharterer: 28000,
    breakEven: 19.50
  };

  const ctx = buildCounterOfferContext(fullSensitiveState);
  const emailEn = renderCounterOfferText(ctx, { format: 'email', lang: 'en' });
  const emailEs = renderCounterOfferText(ctx, { format: 'email', lang: 'es' });
  const waEn = renderCounterOfferText(ctx, { format: 'whatsapp', lang: 'en' });
  const waEs = renderCounterOfferText(ctx, { format: 'whatsapp', lang: 'es' });

  for (const text of [emailEn, emailEs, waEn, waEs]) {
    assert.doesNotMatch(text, /opex/i, 'Prohibido filtrar OPEX en contraoferta externa');
    assert.doesNotMatch(text, /b[uú]nker/i, 'Prohibido filtrar coste de búnker en contraoferta externa');
    assert.doesNotMatch(text, /\bpda\b/i, 'Prohibido filtrar PDA en contraoferta externa');
    assert.doesNotMatch(text, /margen neto/i, 'Prohibido filtrar margen neto en contraoferta externa');
    assert.doesNotMatch(text, /net profit|net margin/i, 'Prohibido filtrar beneficio neto en contraoferta externa');
    assert.doesNotMatch(text, /break-even/i, 'Prohibido filtrar break-even en contraoferta externa');
    assert.doesNotMatch(text, /180,?000/, 'Prohibido filtrar coste interno de peaje en contraoferta externa');
    assert.doesNotMatch(text, /85,?000/, 'Prohibido filtrar opex interno en contraoferta externa');
    assert.doesNotMatch(text, /120,?000/, 'Prohibido filtrar búnker interno en contraoferta externa');
  }
});

test('Persistencia de acceptedFixture en window.State y dispatch de evento', () => {
  const fakeWindow = {};
  let eventDispatched = null;
  fakeWindow.dispatchEvent = (evt) => { eventDispatched = evt; };
  fakeWindow.State = {
    vessel: 'NORDIC STAR',
    cargo: 30000,
    cargoProduct: 'Barley'
  };

  globalThis.window = fakeWindow;

  const result = markFixtureAccepted({
    agreedFreightUSDMT: 31.50,
    initialOfferUSDMT: 34.00,
    deltaUSDMT: -2.50,
    agreedDemurrageUSDDay: 14000,
    terms: 'FIOS',
    finalText: 'Subject: Firm Recap\nAgreed rate: USD 31.50/MT'
  });

  assert.equal(fakeWindow.State.acceptedFixture.agreedFreightUSDMT, 31.50);
  assert.equal(fakeWindow.State.acceptedFixture.initialOfferUSDMT, 34.00);
  assert.equal(fakeWindow.State.acceptedFixture.deltaUSDMT, -2.50);
  assert.equal(fakeWindow.State.acceptedFixture.agreedDemurrageUSDDay, 14000);
  assert.ok(fakeWindow.State.acceptedFixture.acceptedAt);
  assert.equal(eventDispatched?.type, 'fixture-accepted');
  delete globalThis.window;
});

test('Integración de interfaz en index.html y exposición de userManualOverrides', async () => {
  const [indexHtml, visualModuleSrc, reportModalSrc] = await Promise.all([
    readFile(new URL('../index.html', import.meta.url), 'utf8'),
    readFile(new URL('../src/cargo-visual-module.mjs', import.meta.url), 'utf8'),
    readFile(new URL('../src/components/VoyageExecutiveReportModal.jsx', import.meta.url), 'utf8')
  ]);

  // Botón en Sección 10
  assert.match(indexHtml, /id="btn-generate-counter-offer"/, 'index.html debe tener el botón Generar Contraoferta');
  assert.match(indexHtml, /openCounterOfferModal\(\)/, 'index.html debe invocar openCounterOfferModal');
  assert.match(indexHtml, /src="\.?\/src\/counter-offer-generator\.js"/, 'index.html debe cargar counter-offer-generator.js');

  // Exposición de userManualOverrides en cargo-visual-module.mjs
  assert.match(visualModuleSrc, /window\.userManualOverrides\s*=\s*userManualOverrides;/, 'initCargoVisualModule debe exponer userManualOverrides en window');

  // Banner y sincronización en VoyageExecutiveReportModal.jsx
  assert.match(reportModalSrc, /ACUERDO COMERCIAL ACEPTADO \(FIXTURE CONFIRMADO\)/, 'VoyageExecutiveReportModal debe contener el banner de acuerdo comercial aceptado');
  assert.match(reportModalSrc, /effectiveAcceptedFixture/, 'VoyageExecutiveReportModal debe usar effectiveAcceptedFixture');
  assert.match(reportModalSrc, /data-testid="accepted-fixture-banner"/, 'Banner debe tener data-testid para testing');
});

test('VoyageExecutiveReportModal renderiza el banner de acuerdo aceptado y recalcula el P&L', () => {
  const baseData = {
    vessel: 'BOHWA AMOY',
    cargo: 45000,
    cargoProduct: 'Marble Blocks',
    pol: 'Chennai',
    pod: 'Bejaia',
    totalDays: 20,
    freightSell: 40.00,
    freightRate: 35.00,
    costTotal: 1200000,
    costBunkers: 500000,
    costPda: 100000,
    costOpex: 600000,
    netProfitOwner: 150000,
    tceOwner: 7500,
    commPct: 0
  };

  // 1. Sin acuerdo aceptado: comportamiento original
  const htmlWithoutFixture = renderToStaticMarkup(React.createElement(VoyageExecutiveReportModal, {
    voyageData: baseData,
    initialClientMode: false,
    initialLanguage: 'es'
  }));

  assert.doesNotMatch(htmlWithoutFixture, /data-testid="accepted-fixture-banner"/, 'No debe renderizar el banner si no hay acceptedFixture');
  assert.match(htmlWithoutFixture, /\$40\.00\s*\/\s*TM/, 'Debe mostrar el flete original');

  // 2. Con acuerdo aceptado: renderiza banner y recalcula P&L
  const dataWithFixture = {
    ...baseData,
    acceptedFixture: {
      acceptedAt: '2026-12-16T22:00:00.000Z',
      agreedFreightUSDMT: 38.00,
      initialOfferUSDMT: 42.00,
      deltaUSDMT: -4.00,
      agreedDemurrageUSDDay: 15000,
      terms: 'FIOSLSD',
      activeShields: ['FIOSLSD', 'OAP', 'CONWARTIME_AWRP', 'WIBON_NON_REV_FD', 'PAYMENT_BBB_TAXES']
    }
  };

  const htmlWithFixture = renderToStaticMarkup(React.createElement(VoyageExecutiveReportModal, {
    voyageData: dataWithFixture,
    initialClientMode: false,
    initialLanguage: 'es'
  }));

  assert.match(htmlWithFixture, /data-testid="accepted-fixture-banner"/, 'Debe renderizar el banner cuando existe acceptedFixture');
  assert.match(htmlWithFixture, /ACUERDO COMERCIAL ACEPTADO \(FIXTURE CONFIRMADO\)/);
  assert.match(htmlWithFixture, /\$38\.00\s*\/\s*TM/, 'Debe mostrar la tarifa acordada');
  assert.match(htmlWithFixture, /-4\.00\s*\/\s*TM/, 'Debe mostrar la variación delta vs oferta inicial');
  assert.match(htmlWithFixture, /FIOSLSD/);
  assert.match(htmlWithFixture, /CONWARTIME.*AWRP/);
  assert.match(htmlWithFixture, /BBB.*Impuestos/i);

  // Recalculo del P&L:
  // Ingresos acordados = 38 * 45000 = $1,710,000.00
  // Beneficio neto armador recalculado = 1,710,000 - 1,200,000 = $510,000
  // TCE recalculado = (1,710,000 - (500,000 + 100,000)) / 20 = $1,110,000 / 20 = $55,500 / día
  assert.match(htmlWithFixture, /\$1,710,000\.00/, 'Precio Total de Venta debe recalcularse con el flete acordado');
  assert.match(htmlWithFixture, /\$510,000/, 'Beneficio Neto Armador debe recalcularse con el flete acordado');
  assert.match(htmlWithFixture, /\$55,500/, 'TCE Armador debe recalcularse con el flete acordado');
});

test('Regresión: safeText y formatLaycan previenen crash por s.laycan/s.vessel como objeto y s.imo numérico', () => {
  // 1. Caso con objetos y números sin cadenas directas
  const objectState = {
    vessel: { name: 'STAR BULKER' },
    imo: 9300958,
    flag: { label: 'Liberia' },
    cargoProduct: { name: 'Soybeans' },
    cargoCategory: { value: 'Granel Agrícola' },
    pol: { name: 'Santos' },
    pod: { name: 'Qingdao' },
    laycan: { start: '2026-12-20', end: '2026-12-25' },
    canal_efectivo: { name: 'Panamá' },
    charterPartyStandard: { label: 'NORGRAIN 89' }
  };

  const ctx1 = buildCounterOfferContext(objectState);
  assert.equal(ctx1.vesselName, 'STAR BULKER');
  assert.equal(ctx1.imo, '9300958');
  assert.equal(ctx1.flag, 'Liberia');
  assert.equal(ctx1.cargoProduct, 'Soybeans');
  assert.equal(ctx1.pol, 'Santos');
  assert.equal(ctx1.pod, 'Qingdao');
  assert.equal(ctx1.laycan, '2026-12-20 - 2026-12-25');

  const renderedEmail1 = renderCounterOfferText(ctx1, { format: 'email', lang: 'en' });
  const renderedWa1 = renderCounterOfferText(ctx1, { format: 'whatsapp', lang: 'es' });

  assert.doesNotMatch(renderedEmail1, /\[object Object\]/, 'Email no debe contener [object Object]');
  assert.doesNotMatch(renderedWa1, /\[object Object\]/, 'WhatsApp no debe contener [object Object]');

  // 2. Caso con laycan y vessel como objetos vacíos {} (como State.laycan = { laydays: "", cancelling: "" })
  const stateWithEmptyObjects = {
    vessel: {},
    laycan: { laydays: '', cancelling: '' },
    imo: null,
    flag: undefined
  };

  const ctx2 = buildCounterOfferContext(stateWithEmptyObjects);
  assert.equal(ctx2.vesselName, 'TBN');
  assert.equal(ctx2.laycan, 'TBA');
  assert.equal(ctx2.imo, '');

  const renderedEmail2 = renderCounterOfferText(ctx2, { format: 'email', lang: 'en' });
  const renderedWa2 = renderCounterOfferText(ctx2, { format: 'whatsapp', lang: 'es' });

  assert.doesNotMatch(renderedEmail2, /\[object Object\]/);
  assert.doesNotMatch(renderedWa2, /\[object Object\]/);
  assert.match(renderedEmail2, /MV TBN/);
  assert.match(renderedEmail2, /LAYCAN: TBA/);
});

test('Modo Reporte Cliente (isClientMode: true) con acceptedFixture garantiza confidencialidad, eliminación de contradicciones y etiquetas legibles', () => {
  const voyageWithFixture = {
    vessel: 'BOHWA AMOY',
    cargo: 45000,
    cargoType: 'Maquinaria, vehículos y equipos pesados', // etiqueta genérica
    pol: 'Chennai (IN)',
    pod: 'Bejaia (DZ)',
    canal: 'Suez',
    canal_efectivo: 'Suez',
    canalTollUSD: 77610,
    canalDays: 1.0,
    totalDays: 22,
    freightSell: 42.00,
    costTotal: 1350000,
    acceptedFixture: {
      acceptedAt: '2026-12-16T22:30:00.000Z',
      agreedFreightUSDMT: 38.00,
      initialOfferUSDMT: 42.00,
      deltaUSDMT: -4.00,
      agreedDemurrageUSDDay: 15000,
      terms: 'FIOSLSD',
      cargoName: 'Bloques de Mármol',
      activeShields: ['FIOSLSD', 'OAP', 'CONWARTIME_AWRP', 'WIBON_NON_REV_FD', 'PAYMENT_BBB_TAXES']
    },
    cargoVisualAnalysis: {
      requiresDunnage: true,
      requiresLashing: true,
      gearSelection: 'SHORE_CRANE',
      cargoName: 'Marble Blocks'
    }
  };

  const clientHtml = renderToStaticMarkup(React.createElement(VoyageExecutiveReportModal, {
    voyageData: voyageWithFixture,
    initialClientMode: true,
    initialLanguage: 'en'
  }));

  // 1. Confidencialidad peaje Suez: NO debe mostrar el coste $77,610 en modo cliente
  assert.doesNotMatch(clientHtml, /\$77,?610/, 'Modo cliente NO debe filtrar el importe de $77,610 del peaje de canal');
  assert.match(clientHtml, /Suez \(1\.0 Days\)/, 'Modo cliente debe mostrar la duración del canal sin importe en USD');

  // 2. Confidencialidad delta: NO debe mostrar la tarjeta Delta vs Initial Offer en modo cliente
  assert.doesNotMatch(clientHtml, /Delta vs Initial Offer/i, 'Modo cliente NO debe mostrar la variación delta frente a la oferta');

  // 3. Prioridad de mercancía: Debe priorizar "Bloques de Mármol" o "Marble Blocks" sobre "Maquinaria..."
  assert.match(clientHtml, /M[aá]rmol|Marble/i, 'Debe priorizar el nombre de mercancía detectado');

  // 4. Cláusulas sin contradicción: NO debe declarar Grabs ni ship cranes, SÍ debe declarar Shore Cranes
  assert.doesNotMatch(clientHtml, /Grab capacity/i, 'No debe declarar Grab capacity cuando opera con Shore Cranes');
  assert.doesNotMatch(clientHtml, /ship's cranes/i, 'No debe declarar ship cranes cuando opera con Shore Cranes');
  assert.match(clientHtml, /Shore Cranes/i, 'Debe declarar Shore Cranes por cuenta del fletador');

  // 5. Pago y plancha: NO debe mostrar 90% ni WWDSHINC, SÍ debe mostrar FIOSLSD y 100% BBB
  assert.doesNotMatch(clientHtml, /90%\s*BBB/i, 'No debe declarar pago 90%');
  assert.doesNotMatch(clientHtml, /WWDSHINC/i, 'No debe declarar WWDSHINC');
  assert.match(clientHtml, /FIOSLSD/i, 'Debe declarar términos FIOSLSD');
  assert.match(clientHtml, /100%/i, 'Debe declarar pago 100% BBB');

  // 6. Escudos legibles en vez de SNAKE_CASE
  assert.match(clientHtml, /FIOSLSD \(Dunnage\/Lashing &amp; Cranes by Charterers\)/);
  assert.match(clientHtml, /BIMCO CONWARTIME 2013 \/ AWRP/);
});

test('Prioridad de mercancía mármol sobre etiqueta genérica y estilos ampliados del modal', async () => {
  const genericStateWithMarble = {
    vessel: 'BOHWA AMOY',
    cargo: 45000,
    cargoProduct: 'Maquinaria, vehículos y equipos pesados',
    pol: 'Chennai (IN)',
    pod: 'Bejaia (DZ)',
    cargoVisualAnalysis: {
      visualArchetype3D: 'marble',
      specificProduct: 'Marble Blocks',
      requiresDunnage: true
    }
  };

  const ctx = buildCounterOfferContext(genericStateWithMarble);
  assert.equal(ctx.isMarble, true);

  const emailEn = renderCounterOfferText(ctx, { format: 'email', lang: 'en' });
  const emailEs = renderCounterOfferText(ctx, { format: 'email', lang: 'es' });

  assert.match(emailEn, /Marble Blocks/, 'En inglés debe renderizar Marble Blocks');
  assert.doesNotMatch(emailEn, /Maquinaria, veh[ií]culos y equipos pesados/i, 'No debe filtrar etiqueta genérica en inglés');

  assert.match(emailEs, /Bloques de M[aá]rmol/, 'En español debe renderizar Bloques de Mármol');
  assert.doesNotMatch(emailEs, /Maquinaria, veh[ií]culos y equipos pesados/i, 'No debe filtrar etiqueta genérica en español');

  // Comprobar que openCounterOfferModal aplica los estilos de ancho/alto ampliados (94vw, 90vh)
  const generatorSource = await readFile(new URL('../src/counter-offer-generator.mjs', import.meta.url), 'utf8');
  assert.match(generatorSource, /94vw/, 'El modal debe usar width: 94vw');
  assert.match(generatorSource, /90vh/, 'El modal debe usar height: 90vh');
  assert.match(generatorSource, /position:\s*fixed;\s*inset:\s*0;\s*z-index:\s*9999;/, 'El overlay debe tener z-index: 9999 y position: fixed');

  // Ejecución real de openCounterOfferModal con mock DOM
  const fakeDoc = {
    getElementById: () => null,
    createElement: () => ({
      id: '',
      style: {},
      innerHTML: '',
      setAttribute: () => {},
      querySelector: () => null,
      addEventListener: () => {},
      remove: () => {}
    }),
    body: { appendChild: () => {} },
    addEventListener: () => {},
    removeEventListener: () => {}
  };
  globalThis.document = fakeDoc;
  const modal = openCounterOfferModal();
  assert.ok(modal);
  assert.match(modal.innerHTML, /94vw/);
  assert.match(modal.innerHTML, /90vh/);
  delete globalThis.document;
});

test('En rol OWNER prioriza freightSell ($114.50) sobre chartererTarget ($95.43) y soporta ajuste dinámico de tarifa en el modal', async () => {
  const ownerState = {
    commercialRole: 'OWNER',
    freightSell: 114.50,
    chartererTarget: 95.43,
    freightRate: 90.00,
    vessel: 'BOHWA AMOY',
    cargo: 45000,
    commodity: 'Marble Blocks'
  };

  const ctx = buildCounterOfferContext(ownerState);
  assert.equal(ctx.targetFreightUSDMT, 114.50, 'En rol OWNER debe priorizar freightSell de Sección 8');

  // En rol CHARTERER debe usar chartererTarget
  const chartererState = {
    ...ownerState,
    commercialRole: 'CHARTERER'
  };
  const chartererCtx = buildCounterOfferContext(chartererState);
  assert.equal(chartererCtx.targetFreightUSDMT, 95.43, 'En rol CHARTERER debe usar chartererTarget');

  // Verificar presencia del input #counter-offer-rate-input en el código del modal
  const generatorSource = await readFile(new URL('../src/counter-offer-generator.mjs', import.meta.url), 'utf8');
  assert.match(generatorSource, /id="counter-offer-rate-input"/, 'El modal debe incluir el input #counter-offer-rate-input');

  // Ejecución y test de interacción con mock DOM
  let rateInputListener = null;
  let textareaElement = { value: '' };
  let rateInputElement = { value: '114.50' };

  const fakeDoc = {
    getElementById: () => null,
    createElement: () => ({
      id: '',
      style: {},
      innerHTML: '',
      setAttribute: () => {},
      querySelector: (selector) => {
        if (selector === '#counter-offer-rate-input') {
          return {
            value: rateInputElement.value,
            addEventListener: (type, cb) => { if (type === 'input') rateInputListener = cb; }
          };
        }
        if (selector === '#counter-offer-textarea') {
          return textareaElement;
        }
        if (selector === '#btn-accept-fixture') {
          return {
            addEventListener: () => {}
          };
        }
        return {
          addEventListener: () => {}
        };
      },
      addEventListener: () => {},
      remove: () => {}
    }),
    body: { appendChild: () => {} },
    addEventListener: () => {},
    removeEventListener: () => {}
  };

  globalThis.document = fakeDoc;
  globalThis.window = { State: ownerState, dispatchEvent: () => {} };

  const modal = openCounterOfferModal();
  assert.ok(modal);
  assert.match(modal.innerHTML, /counter-offer-rate-input/);

  // Simular edición de tarifa a $112.00
  if (rateInputListener) {
    rateInputListener({ target: { value: '112.00' } });
    assert.match(textareaElement.value, /112\.00/, 'El textarea debe actualizarse al instante con la nueva tarifa editada');
  }

  delete globalThis.document;
  delete globalThis.window;
});

test('Flujo completo: P&L exacto con comisión, eliminación de breakBefore forzados y protección de tipo de carga', async () => {
  // 1. Verificación matemática de P&L y TCE con comisión del 2.5%
  const testVoyageWithCommission = {
    vessel: 'BOHWA AMOY',
    cargo: 45000,
    cargoType: 'N/A (Carga General)', // Etiqueta genérica a sobreescribir
    pol: 'Chennai',
    pod: 'Bejaia',
    totalDays: 20,
    commPct: 2.5,
    costTotal: 1200000,
    costBunkers: 500000,
    costPda: 100000,
    costOpex: 600000,
    acceptedFixture: {
      acceptedAt: '2026-12-16T23:30:00.000Z',
      agreedFreightUSDMT: 38.00,
      initialOfferUSDMT: 42.00,
      deltaUSDMT: -4.00,
      agreedDemurrageUSDDay: 15000,
      terms: 'FIOSLSD',
      cargoName: 'Bloques de Mármol',
      activeShields: ['FIOSLSD', 'OAP', 'CONWARTIME_AWRP', 'WIBON_NON_REV_FD', 'PAYMENT_BBB_TAXES']
    },
    cargoVisualAnalysis: {
      visualArchetype3D: 'marble',
      specificProduct: 'Marble Blocks'
    }
  };

  const esHtml = renderToStaticMarkup(React.createElement(VoyageExecutiveReportModal, {
    voyageData: testVoyageWithCommission,
    initialClientMode: false,
    initialLanguage: 'es'
  }));

  // Flete acordado: 38 $/MT
  // Ingreso Bruto: 38 * 45000 = $1,710,000.00
  // Comisión 2.5%: 1,710,000 * 0.025 = 42,750 -> Ingreso Neto = 1,667,250
  // Beneficio Neto Armador: 1,667,250 - 1,200,000 = $467,250
  // Gastos de Viaje: 500,000 + 100,000 = 600,000
  // TCE Diario: (1,667,250 - 600,000) / 20 = 1,067,250 / 20 = $53,363 / Día
  assert.match(esHtml, /\$1,710,000\.00/, 'Precio Total de Venta debe ser $1,710,000.00');
  assert.match(esHtml, /\$467,250/, 'Beneficio Neto Armador con comisión 2.5% debe ser $467,250');
  assert.match(esHtml, /\$53,363\s*\/\s*Día/, 'TCE Armador con comisión 2.5% debe ser $53,363 / Día');

  // Tipo de Carga: No debe caer en "N/A (Carga General)", debe mostrar "Bloques de Mármol"
  assert.doesNotMatch(esHtml, /N\/A \(Carga General\)/i, 'No debe mostrar N/A (Carga General)');
  assert.match(esHtml, /Bloques de M[aá]rmol/, 'Debe mostrar Bloques de Mármol en español');

  const enHtml = renderToStaticMarkup(React.createElement(VoyageExecutiveReportModal, {
    voyageData: testVoyageWithCommission,
    initialClientMode: true,
    initialLanguage: 'en'
  }));
  assert.doesNotMatch(enHtml, /N\/A \(Carga General\)/i);
  assert.match(enHtml, /Marble Blocks/, 'Debe mostrar Marble Blocks en inglés');

  // 2. Limpieza de paginación en código fuente
  const modalSource = await readFile(new URL('../src/components/VoyageExecutiveReportModal.jsx', import.meta.url), 'utf8');
  assert.doesNotMatch(modalSource, /id="executive-page-2"[^>]*style=\{\{[^}]*breakBefore:\s*['"]page['"]/i, 'executive-page-2 no debe tener breakBefore: page en línea');
  assert.doesNotMatch(modalSource, /id="executive-page-3"[^>]*style=\{\{[^}]*breakBefore:\s*['"]page['"]/i, 'executive-page-3 no debe tener breakBefore: page en línea');
  assert.doesNotMatch(modalSource, /id="executive-country-compliance-section"[^>]*break-inside-avoid/i, 'compliance section no debe tener break-inside-avoid');
  assert.doesNotMatch(modalSource, /id="executive-madre-recap"[^>]*break-inside-avoid/i, 'madre recap no debe tener break-inside-avoid');
  assert.match(modalSource, /breakAfter:\s*['"]avoid['"]/, 'Títulos de página deben tener breakAfter: avoid');
});

test('Normalización de contexto y blindaje legal en buildCounterOfferContext', () => {
  const rawState = {
    vesselName: 'SEAFARER V',
    dwt: 50000,
    cargo: 30000, // 30000 / 50000 = 0.60 (< 0.80) -> isPartCargo = true
    pol: 'Chennai (madras) (IN)',
    pod: 'Bejaia (DZ)',
    flag: 'PA', // Debe expandirse a 'Panama'
    charterParty: 'GENCON', // Debe normalizarse a 'GENCON 1994'
    loadRate: 4500,
    dischargeRate: 3000,
    laycan: '2027-02-10 - 2027-02-20'
  };

  const ctx = buildCounterOfferContext(rawState);

  // 1. Detecciones y normalizaciones
  assert.equal(ctx.flag, 'Panama', 'PA debe expandirse a Panama');
  assert.equal(ctx.charterParty, 'GENCON 1994', 'GENCON simple debe normalizarse a GENCON 1994');
  assert.equal(ctx.isIndiaPol, true, 'Chennai (IN) debe activar isIndiaPol');
  assert.equal(ctx.isPartCargo, true, 'Ratio 0.60 DWT debe activar isPartCargo');
  assert.equal(ctx.loadRateMT, 4500, 'loadRateMT debe ser 4500');
  assert.equal(ctx.dischargeRateMT, 3000, 'dischargeRateMT debe ser 3000');
  assert.equal(ctx.commPct, 0, 'commPct por defecto debe ser 0');
  assert.equal(ctx.offerValidityHours, 24, 'offerValidityHours por defecto debe ser 24');
  assert.equal(ctx.subjectsLiftingHours, 48, 'subjectsLiftingHours por defecto debe ser 48');

  // 2. Preservación del laycan crudo
  assert.equal(ctx.laycan, '2027-02-10 - 2027-02-20', 'ctx.laycan crudo debe mantenerse intacto');

  // 3. Helpers de renderizado
  assert.equal(formatDisplayLaycan(ctx.laycan, 'en'), '10–20 February 2027');
  assert.equal(formatDisplayLaycan(ctx.laycan, 'es'), '10–20 febrero 2027');
  assert.equal(formatDisplayLaycan('TBA', 'en'), 'TBA');
  assert.equal(capitalizePortName('Chennai (madras) (IN)'), 'Chennai (Madras) (IN)');

  // 4. Renderizado utiliza puertos y laycan formateados
  const emailText = renderCounterOfferText(ctx, { format: 'email', lang: 'en' });
  assert.match(emailText, /Chennai \(Madras\) \(IN\)/);
  assert.match(emailText, /3\. LAYCAN: 10–20 February 2027/);
});

test('Blindaje legal de contraofertas en email y WhatsApp: ADA, Part Cargo, Completion Liberty, 1SP 1SB AAAA, PWWD, Indian Freight Tax, BIMCO Sanctions, plazos y confidencialidad', () => {
  const state = {
    vesselName: 'NORDIC BULKER',
    imo: '9876543',
    dwt: 55000,
    cargo: 33000, // 33000 / 55000 = 0.60 -> isPartCargo = true
    pol: 'Chennai (IN)',
    pod: 'Bejaia (DZ)',
    flag: 'PA', // Panama
    yearBuilt: 2018,
    canal: 'Suez',
    targetFreightUSDMT: 41.50,
    demurrageUSDDay: 16000,
    loadRate: 1200, // 1,200 MT PWWD
    dischargeRate: 1200,
    laycan: '2027-03-01 - 2027-03-10',
    charterParty: 'GENCON',
    cargoVisualAnalysis: {
      gearSelection: 'SHORE_CRANE',
      unitWeightMT: 15.0
    }
  };

  const ctx = buildCounterOfferContext(state);

  // 1. Asunto: Contraoferta (por defecto) vs Fixture Recap aceptado
  const defaultEmail = renderCounterOfferText(ctx, { format: 'email', lang: 'en' });
  assert.match(defaultEmail, /Subject:\s*COUNTER-OFFER\s*-\s*MV\s+NORDIC BULKER/i);

  const acceptedEmail = renderCounterOfferText(ctx, { format: 'email', lang: 'en', isAccepted: true });
  assert.match(acceptedEmail, /Subject:\s*FIXTURE RECAP \(ON SUBJECTS\)\s*-\s*MV\s+NORDIC BULKER/i);

  const acceptedEmailEs = renderCounterOfferText(ctx, { format: 'email', lang: 'es', isAccepted: true });
  assert.match(acceptedEmailEs, /Subject:\s*FIXTURE RECAP \(ON SUBJECTS\)\s*-\s*BM\s+NORDIC BULKER/i);

  // 2. Cláusulas legales requeridas en Email
  assert.match(defaultEmail, /All Details About \(ADA\)/, 'Debe incluir ADA en buque');
  assert.match(defaultEmail, /Part Cargo/, 'Debe identificar Part Cargo');
  assert.match(defaultEmail, /Completion Liberty/, 'Debe incluir Completion Liberty');
  assert.match(defaultEmail, /load-spreading timber\/dunnage/, 'Debe incluir timber/dunnage para tanktop strength');
  assert.match(defaultEmail, /1SP 1SB AAAA/, 'Debe incluir 1SP 1SB AAAA');
  assert.match(defaultEmail, /intended via Suez Canal, always subject to War Risk \/ CONWARTIME Clause/);
  assert.match(defaultEmail, /on intaken \(B\/L\) weight/);
  assert.match(defaultEmail, /Freight deemed fully earned upon shipment, discountless and non-returnable, vessel and\/or cargo lost or not lost/);
  assert.match(defaultEmail, /Freight Payable as per Charter Party/);
  assert.match(defaultEmail, /Indian Freight Tax/, 'Debe incluir Indian Freight Tax por POL en India');
  assert.match(defaultEmail, /1,200 MT PWWD/, 'Debe incluir 1,200 MT PWWD en ritmos');
  assert.match(defaultEmail, /SSHEX UU/, 'Debe incluir SSHEX UU en carga');
  assert.match(defaultEmail, /FSHEX UU/, 'Debe incluir FSHEX UU en descarga en Argelia');
  assert.match(defaultEmail, /15 banking days/, 'Debe incluir 15 banking days para pago de demoras');
  assert.match(defaultEmail, /GENCON 1994/, 'Debe normalizar a GENCON 1994');
  assert.match(defaultEmail, /BIMCO Sanctions/, 'Debe incluir BIMCO Sanctions Clause');
  assert.match(defaultEmail, /BIMCO ISPS\/MTSA/, 'Debe incluir BIMCO ISPS/MTSA');
  assert.match(defaultEmail, /Owners' Agents at both ends/, 'Debe incluir Owners Agents at both ends');
  assert.match(defaultEmail, /48 working hours/, 'Debe incluir 48 working hours para sujetos');
  assert.match(defaultEmail, /24 hours/, 'Debe incluir validez de 24 hours');

  // 3. Formato WhatsApp (EN y ES)
  const waEn = renderCounterOfferText(ctx, { format: 'whatsapp', lang: 'en' });
  assert.match(waEn, /1,200 MT PWWD/, 'WhatsApp debe contener 1,200 MT PWWD');
  assert.match(waEn, /Indian Freight Tax/, 'WhatsApp debe contener Indian Freight Tax');
  assert.match(waEn, /Part Cargo/, 'WhatsApp debe contener Part Cargo');
  assert.match(waEn, /1SP 1SB AAAA/, 'WhatsApp debe contener 1SP 1SB AAAA');
  assert.match(waEn, /GENCON 1994/, 'WhatsApp debe contener GENCON 1994');
  assert.match(waEn, /BIMCO Sanctions/, 'WhatsApp debe contener BIMCO Sanctions');
  assert.match(waEn, /48 working hours/, 'WhatsApp debe contener 48 working hours');
  assert.match(waEn, /24 hours/, 'WhatsApp debe contener 24 hours');

  const waEs = renderCounterOfferText(ctx, { format: 'whatsapp', lang: 'es' });
  assert.match(waEs, /1,200 MT PWWD/);
  assert.match(waEs, /Indian Freight Tax/);
  assert.match(waEs, /Carga Parcial/);
  assert.match(waEs, /1SP 1SB AAAA/);
  assert.match(waEs, /GENCON 1994/);
  assert.match(waEs, /BIMCO Sanciones/);
  assert.match(waEs, /48 horas laborables/);
  assert.match(waEs, /24 horas/);

  // 4. Regla estricta de confidencialidad en todos los formatos
  for (const text of [defaultEmail, acceptedEmail, acceptedEmailEs, waEn, waEs]) {
    assert.doesNotMatch(text, /\b(bunker|búnker|opex|pda|net profit|margen neto|break-even)\b/i, 'Confidencialidad violada: término interno encontrado');
  }
});

test('VoyageExecutiveReportModal en modo interno y cliente sincroniza cláusulas contractuales estipuladas sin fugas confidenciales', () => {
  const modalVoyageData = {
    vesselName: 'GLOBAL BREEZE',
    dwt: 60000,
    cargo: 36000, // Part Cargo: 36000 / 60000 = 0.60
    cargoProduct: 'Rough Granite Blocks',
    pol: 'Chennai (IN)',
    pod: 'Bejaia (DZ)',
    flag: 'MH', // Marshall Islands
    yearBuilt: 2016,
    charterPartyStandard: 'GENCON',
    loadRate: 1500,
    dischargeRate: 1200,
    freightSell: 45.00,
    unitWeightMT: 18.0,
    demurrageRate: 16500,
    // Métricas confidenciales internas
    costOpex: 90000,
    opex: 5000,
    totalBunkers: 140000,
    costPda: 50000,
    netProfitOwner: 40000,
    breakEven: 32.50
  };

  // Modo interno
  const internalHtml = renderToStaticMarkup(React.createElement(VoyageExecutiveReportModal, {
    voyageData: modalVoyageData,
    initialClientMode: false,
    initialLanguage: 'en'
  }));

  assert.match(internalHtml, /GENCON 1994/, 'Debe normalizar GENCON a GENCON 1994');
  assert.match(internalHtml, /Marshall Islands/, 'Debe expandir bandera MH a Marshall Islands');
  assert.match(internalHtml, /Indian Freight Tax/, 'Debe estipular Indian Freight Tax');
  assert.match(internalHtml, /Part Cargo/, 'Debe estipular Part Cargo');
  assert.match(internalHtml, /1,500 MT PWWD/, 'Debe mostrar ritmos en MT PWWD');
  assert.match(internalHtml, /BIMCO Sanctions/, 'Debe incluir BIMCO Sanctions');
  assert.match(internalHtml, /48 working hours/, 'Debe incluir 48 working hours');

  // Modo cliente
  const clientHtml = renderToStaticMarkup(React.createElement(VoyageExecutiveReportModal, {
    voyageData: modalVoyageData,
    initialClientMode: true,
    initialLanguage: 'en'
  }));

  assert.match(clientHtml, /GENCON 1994/);
  assert.match(clientHtml, /Part Cargo/);
  assert.match(clientHtml, /1,500 MT PWWD/);
  assert.doesNotMatch(clientHtml, /\$90,?000/, 'No debe mostrar coste OPEX');
  assert.doesNotMatch(clientHtml, /\$140,?000/, 'No debe mostrar coste Búnker');
  assert.doesNotMatch(clientHtml, /\$50,?000/, 'No debe mostrar coste PDA');
  assert.doesNotMatch(clientHtml, /\$40,?000/, 'No debe mostrar Beneficio Neto');
  assert.doesNotMatch(clientHtml, /FÓRMULAS Y DESGLOSE DE CÁLCULO BREAK-EVEN/i);
});

test('Viaje estándar sin War Risk ni OAP mantiene numeración secuencial estricta sin saltos', () => {
  const peacefulState = {
    vesselName: 'PACIFIC DAWN',
    dwt: 45000,
    cargo: 42000, // Carga completa (> 0.80)
    pol: 'Rotterdam',
    pod: 'Houston',
    canal: 'Ninguno',
    isSuez: false,
    awrpApplicable: false,
    yearBuilt: 2022, // Buque de 4 años -> NO OAP
    flag: 'SG', // Singapore
    targetFreightUSDMT: 28.00,
    demurrageUSDDay: 14000,
    loadRate: 3000,
    dischargeRate: 2500,
    laycan: '2027-04-01 - 2027-04-10',
    charterParty: 'GENCON 1994'
  };

  const ctx = buildCounterOfferContext(peacefulState);
  assert.equal(ctx.isSuez, false);
  assert.equal(ctx.activeShields.includes('OAP'), false);
  assert.equal(ctx.activeShields.includes('CONWARTIME_AWRP'), false);

  const emailText = renderCounterOfferText(ctx, { format: 'email', lang: 'en' });

  // Numeración secuencial 8 -> 9 -> 10 -> 11 sin saltos
  assert.match(emailText, /8\.\s*STEVEDORING/, 'Cláusula 8 debe ser STEVEDORING');
  assert.match(emailText, /9\.\s*STEVEDORE DAMAGE/, 'Cláusula 9 debe ser STEVEDORE DAMAGE al no haber War Risk ni OAP');
  assert.match(emailText, /10\.\s*CHARTER PARTY, AGENTS, SANCTIONS & ARBITRATION/, 'Cláusula 10 debe ser CHARTER PARTY');
  assert.match(emailText, /11\.\s*SUBJECTS & VALIDITY/, 'Cláusula 11 debe ser SUBJECTS');
  assert.doesNotMatch(emailText, /WAR RISK & ROUTING/, 'No debe incluir War Risk');
  assert.doesNotMatch(emailText, /OVER-AGE INSURANCE/, 'No debe incluir OAP');
  assert.doesNotMatch(emailText, /12\.\s*SUBJECTS/, 'No debe haber saltos de numeración');
});

test('Contraoferta dinámica para Cement Carrier Neumático, Fertilizantes y Granel Seco', () => {
  // Caso Cement Carrier Neumático
  const cementState = {
    vesselName: 'OYOKO MARU',
    imo: '9713323',
    dwt: 8698,
    cargo: 8000,
    cargoProduct: 'Cemento a Granel',
    commodity: 'Bulk Portland Cement',
    vesselType: 'Pneumatic Cement Carrier',
    operationalProfile: 'PNEUMATIC',
    pol: 'Valencia',
    pod: 'Algiers',
    targetFreightUSDMT: 26.50,
    demurrageUSDDay: 11000,
  };

  const cementCtx = buildCounterOfferContext(cementState);
  assert.equal(cementCtx.cargoMode, 'cement_carrier');
  assert.equal(cementCtx.terms, 'FIO');
  assert.equal(cementCtx.requiresDunnageOrLashing, false);

  const cementEmailEn = renderCounterOfferText(cementCtx, { format: 'email', lang: 'en' });
  const cementEmailEs = renderCounterOfferText(cementCtx, { format: 'email', lang: 'es' });
  const cementWaEn = renderCounterOfferText(cementCtx, { format: 'whatsapp', lang: 'en' });
  const cementWaEs = renderCounterOfferText(cementCtx, { format: 'whatsapp', lang: 'es' });

  assert.match(cementEmailEn, /closed pneumatic system/i);
  assert.match(cementEmailEn, /cement-tight silos/i);
  assert.match(cementEmailEn, /Zero tolerance to moisture/i);
  assert.match(cementEmailEn, /EQUIPMENT DAMAGE & SILO CONTAMINATION/i);
  assert.match(cementEmailEn, /pneumatic loading\/discharging manifold compatibility/i);
  assert.doesNotMatch(cementEmailEn, /FIOSLSD/);
  assert.doesNotMatch(cementEmailEn, /Shore cranes of sufficient SWL/);
  assert.doesNotMatch(cementEmailEn, /load-spreading timber/i);
  assert.doesNotMatch(cementEmailEn, /packing list/i);

  assert.match(cementEmailEs, /sistema neum[aá]tico cerrado/i);
  assert.match(cementEmailEs, /DAÑOS EN EQUIPOS Y CONTAMINACIÓN DE SILOS/i);
  assert.match(cementWaEn, /FIO Pneumatic/i);
  assert.match(cementWaEs, /FIO Neum[aá]tico/i);

  // Caso Fertilizante a Granel
  const fertState = {
    vesselName: 'GLOBAL BULKER',
    dwt: 32000,
    cargo: 28000,
    cargoProduct: 'Urea a Granel',
    commodity: 'Granular Urea 46%',
    pol: 'Antwerp',
    pod: 'Casablanca',
    targetFreightUSDMT: 31.00,
  };
  const fertCtx = buildCounterOfferContext(fertState);
  assert.equal(fertCtx.cargoMode, 'bulk_fertilizer');
  assert.equal(fertCtx.terms, 'FIOT');
  assert.equal(fertCtx.requiresDunnageOrLashing, false);

  const fertEmailEn = renderCounterOfferText(fertCtx, { format: 'email', lang: 'en' });
  assert.match(fertEmailEn, /IMSBC Code/i);
  assert.match(fertEmailEn, /weathertight/i);
  assert.match(fertEmailEn, /MARPOL Annex V/i);
  assert.match(fertEmailEn, /FIOT/i);
  assert.doesNotMatch(fertEmailEn, /packing list/i);

  // Caso Madera / Forestales en cubierta
  const timberState = {
    vesselName: 'BALTIC TIMBER',
    dwt: 12000,
    cargo: 9000,
    cargoProduct: 'Troncos de Madera (Logs)',
    commodity: 'Pine logs',
    pol: 'Riga',
    pod: 'Alexandria',
    targetFreightUSDMT: 45.00,
  };
  const timberCtx = buildCounterOfferContext(timberState);
  assert.equal(timberCtx.cargoMode, 'timber_deck_breakbulk');
  assert.equal(timberCtx.terms, 'FIOSLSD');
  assert.equal(timberCtx.requiresDunnageOrLashing, true);

  const timberEmailEn = renderCounterOfferText(timberCtx, { format: 'email', lang: 'en' });
  assert.match(timberEmailEn, /IMO Code of Safe Practice for Ships Carrying Timber Deck Cargoes \(TDC Code\)/i);
  assert.match(timberEmailEn, /On deck at Charterers' risk/i);
  assert.match(timberEmailEn, /Stanchions\/uprights/i);
});
