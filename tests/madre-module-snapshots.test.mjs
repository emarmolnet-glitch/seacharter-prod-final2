import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { register } from 'node:module';

try {
  register(new URL('./jsx-loader.mjs', import.meta.url));
} catch (_) {}

const {
  publishMadreModuleSnapshot,
  getActiveMadreModuleSnapshot,
  clearMadreModuleSnapshots,
  getSnapshotsRegistry,
  MODULE_ALIASES
} = await import('../src/utils/madreModuleSnapshot.js');

const brokerSource = readFileSync(new URL('../src/components/BrokerDeskWorkspace.jsx', import.meta.url), 'utf8');
const drawerSource = readFileSync(new URL('../src/components/GlobalMadreDrawer.jsx', import.meta.url), 'utf8');
const bridgeSource = readFileSync(new URL('../src/utils/madreProactiveBridge.js', import.meta.url), 'utf8');
const dssSource = readFileSync(new URL('../src/DecisionSupportModule.js', import.meta.url), 'utf8');
const compatSource = readFileSync(new URL('../src/compatibilidad-module.js', import.meta.url), 'utf8');
const stowageSource = readFileSync(new URL('../stowage-h18-module.js', import.meta.url), 'utf8');
const trackingStoreSource = readFileSync(new URL('../src/stores/tracking-store.js', import.meta.url), 'utf8');

test('1. Publicación y recuperación de snapshots para los 5 módulos', async () => {
  clearMadreModuleSnapshots();

  // 1.1 Tracking
  const trackData = {
    buque: { nombre: 'M/V ADAVEGA', imo: 9218284 },
    ultimaPosicion: { lat: 36.14, lon: -5.35 },
    velocidadRumbo: { velocidadNudos: 12.4, rumboGrados: 88 },
    distanciaRestanteNm: 245.8,
    etaEstimada: '2026-12-31T18:00:00Z',
    estadoAis: 'En vivo · Transmisión AIS Activa'
  };
  const snapTracking = publishMadreModuleSnapshot('tracking', trackData);
  assert.equal(snapTracking.moduleId, 'tracking');
  assert.ok(snapTracking.updatedAt);
  assert.equal(snapTracking.buque.nombre, 'M/V ADAVEGA');
  assert.equal(snapTracking.velocidadRumbo.velocidadNudos, 12.4);

  // 1.2 Decisiones
  const decData = {
    rutaActiva: 'Algeciras ➔ Barcelona',
    tceNeto: 18500,
    fleteRequeridoVsOfertado: { fleteRequerido: 28.50, fleteOfertado: 32.00, spreadUnitario: 3.50 },
    diasViaje: 4.2,
    diasPuerto: 2.1,
    veredicto: '🟢 RECOMENDADO',
    alertasVisibles: ['Margen neto superior a objetivo (+12%)']
  };
  const snapDecisions = publishMadreModuleSnapshot('decisions', decData);
  assert.equal(snapDecisions.moduleId, 'decisions');
  assert.equal(snapDecisions.tceNeto, 18500);
  assert.equal(snapDecisions.veredicto, '🟢 RECOMENDADO');

  // 1.3 Compatibilidad
  const compData = {
    buqueEvaluado: { nombre: 'SEA PATRON', imo: 9345123, dwt: 32500, loa: 178.2, calado: 9.8, manga: 28.4 },
    puertosEvaluados: ['Algeciras', 'Civitavecchia'],
    resultadoGlobal: 'apto',
    restriccionesDetectadas: ['Calado admisible en muelle B-2']
  };
  const snapCompat = publishMadreModuleSnapshot('compatibility', compData);
  assert.equal(snapCompat.moduleId, 'compatibility');
  assert.equal(snapCompat.buqueEvaluado.dwt, 32500);
  assert.equal(snapCompat.resultadoGlobal, 'apto');

  // 1.4 Densidad
  const densData = {
    mercancia: 'Trigo a Granel',
    stowageFactor: 1.32,
    densidad: 0.76,
    volumenRequeridoM3: 13200,
    capacidadBodegasGrainM3: 15000,
    toneladasMaximasCargablesMT: 10000,
    limitacionCarga: 'peso'
  };
  const snapDens = publishMadreModuleSnapshot('density', densData);
  assert.equal(snapDens.moduleId, 'density');
  assert.equal(snapDens.stowageFactor, 1.32);
  assert.equal(snapDens.limitacionCarga, 'peso');

  // 1.5 Estiba 3D
  const stowData = {
    buque: 'M/V ATLANTIC BULKER',
    mercancia: 'Big Bags Fertilizante 1.5 MT',
    bodegasUsadas: 4,
    toneladasEstibadas: 14500,
    ocupacionVolumetricaPct: 88.5,
    alertasEstabilidadTrim: ['GM transversal dentro de límites IMO', 'Sin sobrecarga en Tank Top']
  };
  const snapStow = publishMadreModuleSnapshot('stowage_3d', stowData);
  assert.equal(snapStow.moduleId, 'stowage_3d');
  assert.equal(snapStow.bodegasUsadas, 4);
  assert.equal(snapStow.ocupacionVolumetricaPct, 88.5);

  // Verificar que todos están en el registro global
  const reg = getSnapshotsRegistry();
  assert.ok(reg.tracking);
  assert.ok(reg.decisions);
  assert.ok(reg.compatibility);
  assert.ok(reg.density);
  assert.ok(reg.stowage_3d);
});

test('2. Límite de ligereza: recorte automático de arrays y exclusión de datos pesados/zero-leak (< 2 KB)', async () => {
  clearMadreModuleSnapshots();

  const heavyData = {
    buque: 'M/V TEST BULKER',
    // Array largo de 20 elementos -> debe recortarse a máx 5
    puntosRuta: Array.from({ length: 20 }, (_, i) => ({ punto: `WP-${i + 1}`, lat: 30 + i * 0.5, lon: -10 + i * 0.5 })),
    alertas: ['Alerta 1', 'Alerta 2', 'Alerta 3', 'Alerta 4', 'Alerta 5', 'Alerta 6', 'Alerta 7'],
    // Geometría 3D cruda / vértices / tokens que NO deben colarse
    geometry: { vertices: new Array(5000).fill(1.234), normals: [0, 1, 0] },
    mesh: { sceneGraph: 'complex_mesh_node' },
    token: 'secret_token_123',
    rawDocumentText: 'texto confidencial largo'.repeat(100),
    zeroLeakCustody: { sha256: 'secret_hash' },
    notaLarga: 'x'.repeat(1000)
  };

  const snap = publishMadreModuleSnapshot('tracking', heavyData);

  // Verificación de recorte de arrays
  assert.ok(snap.puntosRuta.length <= 5, 'Array puntosRuta recortado a máx 5');
  assert.ok(snap.alertas.length <= 5, 'Array alertas recortado a máx 5');

  // Verificación de exclusión de campos prohibidos
  assert.equal(snap.geometry, undefined, 'geometry excluida');
  assert.equal(snap.mesh, undefined, 'mesh excluida');
  assert.equal(snap.token, undefined, 'token excluido');
  assert.equal(snap.rawDocumentText, undefined, 'rawDocumentText excluido');
  assert.equal(snap.zeroLeakCustody, undefined, 'zeroLeakCustody excluido');

  // Verificación de longitud de string
  assert.ok(snap.notaLarga.length <= 305, 'notaLarga truncada');

  // Verificación estricta de tamaño en bytes del snapshot completo
  const jsonStr = JSON.stringify(snap);
  const sizeBytes = Buffer.byteLength(jsonStr, 'utf8');
  assert.ok(sizeBytes < 2048, `Snapshot tamaño (${sizeBytes} bytes) es estrictamente menor a 2 KB (2048 bytes)`);
});

test('3. Resolución inteligente de alias y expiración por antigüedad (5 minutos)', async () => {
  clearMadreModuleSnapshots();

  // Publicar snapshot con alias canónicos
  publishMadreModuleSnapshot('decisions', { tce: 22000, veredicto: '🟢 APTO' });

  // Búsqueda por alias español 'decisiones' debe encontrar 'decisions'
  const foundByAlias = getActiveMadreModuleSnapshot('decisiones');
  assert.ok(foundByAlias, 'Encontrado por alias decisiones');
  assert.equal(foundByAlias.moduleId, 'decisions');
  assert.equal(foundByAlias.tce, 22000);

  // Búsqueda de tracking por alias 'cuartel_general'
  publishMadreModuleSnapshot('tracking', { buque: 'ADAVEGA' });
  const foundAis = getActiveMadreModuleSnapshot('cuartel_general');
  assert.ok(foundAis, 'Encontrado tracking por cuartel_general');
  assert.equal(foundAis.moduleId, 'tracking');

  // Búsqueda de estiba por alias 'stowage-h18'
  publishMadreModuleSnapshot('stowage_3d', { bodegas: 3 });
  const foundStow = getActiveMadreModuleSnapshot('stowage-h18');
  assert.ok(foundStow, 'Encontrado stowage_3d por stowage-h18');
  assert.equal(foundStow.moduleId, 'stowage_3d');

  // Búsqueda sin parámetro: devuelve el más reciente
  const mostRecent = getActiveMadreModuleSnapshot();
  assert.ok(mostRecent);
  assert.equal(mostRecent.moduleId, 'stowage_3d', 'El más reciente es stowage_3d');

  // Comprobar que no incluye campo interno _timestamp en el resultado
  assert.equal(mostRecent._timestamp, undefined);

  // Simular snapshot expirado (> 5 minutos = 300,001 ms)
  const reg = getSnapshotsRegistry();
  reg.stowage_3d._timestamp = Date.now() - 350000;
  reg.tracking._timestamp = Date.now() - 350000;
  reg.decisions._timestamp = Date.now() - 350000;

  const expiredResult = getActiveMadreModuleSnapshot();
  assert.equal(expiredResult, null, 'Snapshots de más de 5 minutos se consideran caducados y devuelven null');
});

test('4. Conexión de publicación en los 5 módulos del código fuente', async () => {
  // Tracking
  assert.match(trackingStoreSource, /publishMadreModuleSnapshot\s*\(\s*['"]tracking['"]/);

  // Decisiones
  assert.match(dssSource, /publishMadreModuleSnapshot\s*\(\s*['"]decisions['"]/);

  // Compatibilidad
  assert.match(compatSource, /publishMadreModuleSnapshot\s*\(\s*['"]compatibility['"]/);

  // Densidad
  assert.match(stowageSource, /publishMadreModuleSnapshot\s*\(\s*['"]density['"]/);

  // Estiba 3D
  assert.match(stowageSource, /publishMadreModuleSnapshot\s*\(\s*['"]stowage_3d['"]/);
});

test('5. Fusión automática de moduloSnapshot en contexto_ui hacia /api/madre-chat', async () => {
  // GlobalMadreDrawer.jsx debe importar y usar getActiveMadreModuleSnapshot
  assert.match(drawerSource, /getActiveMadreModuleSnapshot/);
  assert.match(drawerSource, /contextResult\.moduloSnapshot\s*=\s*moduloSnapshot/);
  assert.match(drawerSource, /contextResult\.moduloActivo\s*=\s*moduloSnapshot\.moduleId/);

  // GlobalMadreDrawer.jsx buildMadreMessagePayload y handleSubmitMessage
  assert.match(drawerSource, /payload\.contexto_ui\.moduloSnapshot\s*=\s*activeSnap/);
  assert.match(drawerSource, /payload\.contexto_ui\.moduloActivo\s*=\s*activeSnap\.moduleId/);

  // madreProactiveBridge.js debe incluir moduloSnapshot y moduloActivo en contextoUi
  assert.match(bridgeSource, /contextoUi\.moduloSnapshot\s*=\s*moduloSnapshot/);
  assert.match(bridgeSource, /contextoUi\.moduloActivo\s*=\s*moduloSnapshot\.moduleId/);
});

test('6. Micro-ajustes cosméticos en BrokerDeskWorkspace.jsx', async () => {
  // 1. Cabecera superior: contenedor de KPIs tiene min-w-0 flex-1 justify-end
  assert.match(
    brokerSource,
    /className="flex items-center gap-1\.5 sm:gap-2 overflow-x-auto py-0\.5 shrink-0 min-w-0 flex-1 justify-end"/,
    'Contenedor derecho de KPIs incluye min-w-0 flex-1 justify-end'
  );

  // 2. Botón Registrar PDA manual sin doble signo +
  assert.doesNotMatch(
    brokerSource,
    /\+ Registrar PDA manual/,
    'Eliminado el doble signo + en Registrar PDA manual'
  );
  assert.match(
    brokerSource,
    /<span>\{isAddingPda \? 'Cerrar registro' : 'Registrar PDA manual'\}<\/span>/,
    'Texto limpio Registrar PDA manual con icono fa-plus'
  );

  // 3. Etiquetas y selector usan drawerRouteInfo.loadPort y drawerRouteInfo.dischargePort
  assert.match(
    brokerSource,
    /Origen · POL \(\{drawerRouteInfo\.loadPort \|\| 'POL'\}\)/,
    'Usa drawerRouteInfo.loadPort en etiqueta POL'
  );
  assert.match(
    brokerSource,
    /Destino · POD \(\{drawerRouteInfo\.dischargePort \|\| 'POD'\}\)/,
    'Usa drawerRouteInfo.dischargePort en etiqueta POD'
  );
  assert.match(
    brokerSource,
    /<option value="POL">POL: \{drawerRouteInfo\.loadPort \|\| 'Origen'\}<\/option>/,
    'Usa drawerRouteInfo.loadPort en select option POL'
  );
  assert.match(
    brokerSource,
    /<option value="POD">POD: \{drawerRouteInfo\.dischargePort \|\| 'Destino'\}<\/option>/,
    'Usa drawerRouteInfo.dischargePort en select option POD'
  );
});

test('7. Detección real del módulo visible con isElementActuallyVisible (#view-stowage-h18 vs #tracking-live-overlay)', async () => {
  const { detectarModuloActual, isElementActuallyVisible } = await import('../src/components/GlobalMadreDrawer.jsx');

  // Test de isElementActuallyVisible
  const hiddenEl = { classList: { contains: (cls) => cls === 'hidden' }, style: {} };
  assert.equal(isElementActuallyVisible(hiddenEl), false, 'Elemento con .hidden no es visible');

  const noneEl = { classList: { contains: () => false }, style: { display: 'none' } };
  assert.equal(isElementActuallyVisible(noneEl), false, 'Elemento con display: none no es visible');

  const zeroDimEl = { classList: { contains: () => false }, style: {}, offsetWidth: 0, offsetHeight: 0 };
  assert.equal(isElementActuallyVisible(zeroDimEl), false, 'Elemento con offsetWidth y offsetHeight 0 no es visible');

  const visibleEl = { classList: { contains: () => false }, style: { display: 'block' }, offsetWidth: 1024, offsetHeight: 768 };
  assert.equal(isElementActuallyVisible(visibleEl), true, 'Elemento con dimensiones positivas es visible');

  // Simular DOM con #view-stowage-h18 visible y #tracking-live-overlay oculto por CSS
  const originalDoc = globalThis.document;
  const originalWin = globalThis.window;
  try {
    globalThis.window = {
      ...originalWin,
      getComputedStyle: (el) => {
        if (el?.id === 'tracking-live-overlay') {
          return { display: 'none', visibility: 'hidden', opacity: '0' };
        }
        return { display: 'block', visibility: 'visible', opacity: '1' };
      }
    };

    globalThis.document = {
      querySelector: (sel) => {
        if (sel === '#view-stowage-h18') {
          return {
            id: 'view-stowage-h18',
            classList: { contains: (cls) => cls === 'active-block' },
            style: { display: 'block' },
            offsetWidth: 1200,
            offsetHeight: 800
          };
        }
        if (sel === '#tracking-live-overlay') {
          // Elemento en DOM pero oculto por CSS / sin clase is-open / offsetWidth === 0
          return {
            id: 'tracking-live-overlay',
            classList: { contains: (cls) => cls === 'is-open' ? false : false },
            style: { display: 'none' },
            offsetWidth: 0,
            offsetHeight: 0
          };
        }
        return null;
      }
    };

    const detected = detectarModuloActual();
    assert.equal(detected, 'stowage_3d', 'Con Estiba H18 visible y tracking overlay cerrado/oculto, devuelve stowage_3d');
    assert.notEqual(detected, 'tracking', 'Bajo ninguna circunstancia debe devolver tracking si el overlay no es visible');
  } finally {
    globalThis.document = originalDoc;
    globalThis.window = originalWin;
  }
});

test('8. Enriquecimiento del snapshot de Granel H18 en stowage-h18-module.js', async () => {
  // Verificar en código fuente que el snapshot de Granel H18 incluye los campos requeridos
  assert.match(stowageSource, /perfilOperativo/);
  assert.match(stowageSource, /plantillaSeleccionada/);
  assert.match(stowageSource, /buqueCargadoReal/);
  assert.match(stowageSource, /buqueReferencia/);
  assert.match(stowageSource, /brokenStowagePct/);

  // Comprobar la lógica del snapshot publicado
  clearMadreModuleSnapshots();

  const bulkSnapshotPayload = {
    mercancia: 'Cemento a Granel (Bulker Convencional)',
    perfilOperativo: 'Granel Seco Convencional',
    plantillaSeleccionada: 'Cemento a Granel (Bulker Convencional) · SF 0.80',
    buqueCargadoReal: false,
    buqueReferencia: 'TBN · Handysize referencia 32.000 DWT',
    objetivoMT: 8000,
    brokenStowagePct: 2,
    volumenRequeridoM3: 6528,
    toneladasMaximasCargablesMT: 30080,
    stowageFactor: 0.80,
    densidad: 1.25,
    capacidadBodegasGrainM3: 40000,
    limitacionCarga: 'peso'
  };

  const published = publishMadreModuleSnapshot('density', bulkSnapshotPayload);
  assert.equal(published.perfilOperativo, 'Granel Seco Convencional');
  assert.equal(published.buqueCargadoReal, false);
  assert.equal(published.buqueReferencia, 'TBN · Handysize referencia 32.000 DWT');
  assert.equal(published.brokenStowagePct, 2);
  assert.equal(published.plantillaSeleccionada, 'Cemento a Granel (Bulker Convencional) · SF 0.80');
  assert.equal(published.objetivoMT, 8000);
});

test('9. No mezclar métricas de demoras/laytime de Calculadora vacía en Estiba / Densidad en GlobalMadreDrawer.jsx', async () => {
  // Verificar en código fuente de GlobalMadreDrawer.jsx que se blinda recommendedDemurrageUsdDay
  assert.match(
    drawerSource,
    /const isStowageOrDensity = moduloActual === 'stowage_3d' \|\| moduloActual === 'density'/,
    'Identifica si el módulo activo es estiba o densidad'
  );
  assert.match(
    drawerSource,
    /if \(isStowageOrDensity\) \{[\s\S]*?contextResult\.recommendedDemurrageUsdDay = 0/,
    'Anula recommendedDemurrageUsdDay en estiba o densidad para no mezclar demoras de calculadora vacía'
  );
  assert.match(
    drawerSource,
    /delete contextResult\.demurrageRate/,
    'Elimina demurrageRate en estiba o densidad'
  );
});

test('10. Evitar arrastre de snapshot al cambiar a Calculadora o Mesa Bróker en madreModuleSnapshot.js', async () => {
  clearMadreModuleSnapshots();

  // Publicar snapshot reciente de stowage_3d
  publishMadreModuleSnapshot('stowage_3d', {
    buque: 'M/V UNITIZED CARGO',
    totalTeoricoMT: 10000,
    estibaRealistaMT: 6828,
    toneladasMaximasCargablesMT: 6828,
    margenVsObjetivoMT: -3172,
    margenVsObjetivoPct: -31.7
  });

  // Verificar que getActiveMadreModuleSnapshot() sin parámetros sigue devolviendo el más reciente
  const recent = getActiveMadreModuleSnapshot();
  assert.ok(recent, 'Snapshot reciente existe');
  assert.equal(recent.moduleId, 'stowage_3d');

  // getActiveMadreModuleSnapshot('calculadora') y getActiveMadreModuleSnapshot('broker')
  // DEBEN devolver null estrictamente, sin arrastrar el snapshot de stowage_3d
  assert.equal(getActiveMadreModuleSnapshot('calculadora'), null, 'calculadora devuelve null aunque haya snapshot reciente de stowage_3d');
  assert.equal(getActiveMadreModuleSnapshot('broker'), null, 'broker devuelve null aunque haya snapshot reciente de stowage_3d');
  assert.equal(getActiveMadreModuleSnapshot('dossiers'), null, 'dossiers devuelve null');
  assert.equal(getActiveMadreModuleSnapshot('mapa'), null, 'mapa devuelve null');
  assert.equal(getActiveMadreModuleSnapshot('auditoria'), null, 'auditoria devuelve null');

  // Módulos especializados o sus alias SÍ deben resolver si tienen snapshot
  assert.ok(getActiveMadreModuleSnapshot('stowage_3d'), 'stowage_3d resuelve');
  assert.ok(getActiveMadreModuleSnapshot('estiba'), 'alias estiba resuelve stowage_3d');

  // Si activeModuleId viene vacío o nulo, hace fallback al más reciente de los 5 minutos
  assert.ok(getActiveMadreModuleSnapshot(null), 'Fallback activo si activeModuleId es null');
  assert.ok(getActiveMadreModuleSnapshot(''), 'Fallback activo si activeModuleId es cadena vacía');

  // Si se solicita un módulo especializado que no tiene snapshot propio, hace fallback a los 5 minutos
  clearMadreModuleSnapshots();
  publishMadreModuleSnapshot('density', { sf: 0.8 });
  const fallbackSpecialized = getActiveMadreModuleSnapshot('stowage_3d');
  assert.ok(fallbackSpecialized, 'Módulo especializado sin snapshot propio hace fallback al más reciente');
  assert.equal(fallbackSpecialized.moduleId, 'density');
});

test('11. Precisión de estiba realista y DWT de referencia dinámico en stowage-h18-module.js', async () => {
  // 1. Verificación en código fuente de stowage-h18-module.js
  assert.match(stowageSource, /totalTeoricoMT/, 'stowage-h18-module expone totalTeoricoMT');
  assert.match(stowageSource, /estibaRealistaMT/, 'stowage-h18-module expone estibaRealistaMT');
  assert.match(stowageSource, /margenVsObjetivoMT/, 'stowage-h18-module expone margenVsObjetivoMT');
  assert.match(stowageSource, /margenVsObjetivoPct/, 'stowage-h18-module expone margenVsObjetivoPct');
  assert.match(stowageSource, /toneladasMaximasCargablesMT:\s*estibaRealistaMT/, 'toneladasMaximasCargablesMT usa estibaRealistaMT');
  assert.match(stowageSource, /TBN · Buque referencia/, 'buqueReferencia se construye dinámicamente con DWT');

  // 2. Verificación de cálculo dinámico de buqueReferencia con vessel.dwt
  // Simular vessel unitizada con 15.800 DWT
  const vesselDwt15800 = { dwt: 15800, isLoaded: false };
  const numDwt = Number(vesselDwt15800?.dwt || 0);
  const ref15800 = numDwt > 0
    ? `TBN · Buque referencia ${Math.round(numDwt).toLocaleString('de-DE')} DWT`
    : 'TBN · Handysize referencia 32.000 DWT';
  assert.equal(ref15800, 'TBN · Buque referencia 15.800 DWT');

  // Simular vessel con dwt vacío o 0 -> fallback a 32.000 DWT
  const vesselDwt0 = { dwt: 0, isLoaded: false };
  const numDwt0 = Number(vesselDwt0?.dwt || 0);
  const ref0 = numDwt0 > 0
    ? `TBN · Buque referencia ${Math.round(numDwt0).toLocaleString('de-DE')} DWT`
    : 'TBN · Handysize referencia 32.000 DWT';
  assert.equal(ref0, 'TBN · Handysize referencia 32.000 DWT');

  // 3. Verificación de publicación real del snapshot de stowage_3d con métricas realistas
  clearMadreModuleSnapshots();
  const mockStowagePayload = {
    buque: 'TBN',
    buqueCargadoReal: false,
    buqueReferencia: ref15800,
    totalTeoricoMT: 10000,
    estibaRealistaMT: 6828,
    toneladasMaximasCargablesMT: 6828,
    margenVsObjetivoMT: -3172,
    margenVsObjetivoPct: -31.7,
    bodegasUsadas: 2,
    toneladasEstibadas: 6828,
    ocupacionVolumetricaPct: 74.2
  };

  const snap = publishMadreModuleSnapshot('stowage_3d', mockStowagePayload);
  assert.equal(snap.buqueReferencia, 'TBN · Buque referencia 15.800 DWT');
  assert.equal(snap.totalTeoricoMT, 10000);
  assert.equal(snap.estibaRealistaMT, 6828);
  assert.equal(snap.toneladasMaximasCargablesMT, 6828);
  assert.equal(snap.margenVsObjetivoMT, -3172);
  assert.equal(snap.margenVsObjetivoPct, -31.7);

  // 4. Verificación funcional con ejecución real de stowageH18Manager si DOM mockeado
  const originalDoc = globalThis.document;
  const originalWin = globalThis.window;
  try {
    globalThis.window = {
      ...(originalWin || {}),
      State: {},
      cargoVisualAnalysis: {}
    };
    globalThis.document = {
      getElementById: (id) => {
        if (id === 'h18-input-name') return { value: 'Big Bags 1.5 MT' };
        if (id === 'h18-input-target') return { value: '10000' };
        if (id === 'h18-input-broken') return { value: '5' };
        if (id === 'h18-input-length') return { value: '1.0' };
        if (id === 'h18-input-width') return { value: '1.0' };
        if (id === 'h18-input-height') return { value: '1.3' };
        if (id === 'h18-input-weight') return { value: '1.5' };
        if (id === 'h18-input-tiers') return { value: '4' };
        return null;
      },
      querySelector: () => null,
      querySelectorAll: () => []
    };

    const { stowageH18Manager } = await import('../stowage-h18-module.js');
    clearMadreModuleSnapshots();
    stowageH18Manager.activeVessel = {
      vessel_name: 'TBN',
      dwt: 15800,
      isLoaded: false
    };
    stowageH18Manager.calculateStowage();
    const liveSnap = getActiveMadreModuleSnapshot('stowage_3d');
    assert.ok(liveSnap, 'Snapshot en vivo publicado');
    assert.equal(liveSnap.buqueReferencia, 'TBN · Buque referencia 15.800 DWT');
    assert.ok(typeof liveSnap.totalTeoricoMT === 'number' && liveSnap.totalTeoricoMT > 0);
    assert.ok(typeof liveSnap.estibaRealistaMT === 'number' && liveSnap.estibaRealistaMT > 0);
    assert.equal(liveSnap.toneladasMaximasCargablesMT, liveSnap.estibaRealistaMT);
    assert.equal(liveSnap.margenVsObjetivoMT, liveSnap.estibaRealistaMT - 10000);
    assert.ok(typeof liveSnap.margenVsObjetivoPct === 'number');
  } finally {
    globalThis.document = originalDoc;
    globalThis.window = originalWin;
  }
});

