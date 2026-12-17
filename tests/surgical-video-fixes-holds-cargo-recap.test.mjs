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
  if (url.endsWith('vessel-3d-viewer.js')) {
    return { format: 'module', source: await readFile(new URL(url), 'utf8'), shortCircuit: true };
  }
  if (!url.endsWith('.jsx')) return nextLoad(url, context);
  const result = ts.transpileModule(await readFile(new URL(url), 'utf8'), {
    compilerOptions: { jsx: ts.JsxEmit.React, module: ts.ModuleKind.ESNext, target: ts.ScriptTarget.ES2022 },
    fileName: url,
  });
  return { format: 'module', source: result.outputText, shortCircuit: true };
}`;
register('data:text/javascript,' + encodeURIComponent(loader), import.meta.url);

const { Vessel3DViewer } = await import('../vessel-3d-viewer.js');
const { hydrateSection2FromCargoVisual, userManualOverrides } = await import('../src/cargo-visual-module.mjs');
const { default: VoyageExecutiveReportModal } = await import('../src/components/VoyageExecutiveReportModal.jsx');

function createMockThree() {
  return {
    Color: class { constructor() {} set() {} setHex() {} },
    Matrix4: class { makeTranslation() { return this; } multiply() { return this; } },
    Object3D: class {
      constructor() {
        this.position = { x: 0, y: 0, z: 0, set() {} };
        this.rotation = { x: 0, y: 0, z: 0, set() {} };
        this.matrix = {};
      }
      updateMatrix() {}
    },
    InstancedMesh: class {
      constructor() {
        this.instanceMatrix = { needsUpdate: false };
        this.instanceColor = { needsUpdate: false };
        this.count = 0;
      }
      setMatrixAt() {}
      setColorAt() {}
    },
    Group: class {
      constructor() { this.children = []; }
      add(child) { this.children.push(child); }
      remove(child) { const idx = this.children.indexOf(child); if (idx >= 0) this.children.splice(idx, 1); }
    },
    Mesh: class {
      constructor(geo, mat) {
        this.geometry = geo;
        this.material = mat;
        this.position = { x: 0, y: 0, z: 0, set() {} };
        this.rotation = { x: 0, y: 0, z: 0, set() {} };
      }
    },
    BoxGeometry: class { constructor() {} },
    SphereGeometry: class { constructor() { this.scale = () => {}; } },
    Sphere: class { constructor() { this.radius = 90; this.center = { x: 0, y: 5, z: 0 }; } },
    CylinderGeometry: class { constructor() {} },
    ExtrudeGeometry: class { constructor() {} },
    Shape: class {
      constructor() {
        this.moveTo = () => {};
        this.lineTo = () => {};
        this.quadraticCurveTo = () => {};
      }
    },
    MeshStandardMaterial: class { constructor() {} },
    Vector3: class {
      constructor(x=0,y=0,z=0) { this.x=x; this.y=y; this.z=z; }
      set() { return this; }
      distanceTo() { return 100; }
      clone() { return new this.constructor(this.x, this.y, this.z); }
      sub() { return this; }
      length() { return 100; }
      setLength() { return this; }
      copy() { return this; }
      add() { return this; }
    },
    Box3: class {
      setFromObject() { return this; }
      expandByObject() { return this; }
      isEmpty() { return false; }
      getSize() { return { x: 28, y: 15, z: 180 }; }
      getBoundingSphere(target) { target.radius = 90; target.center = { x: 0, y: 5, z: 0 }; return target; }
    },
    DoubleSide: 2
  };
}

// ----------------------------------------------------------------------------
// 1. COHERENCIA DE BODEGAS Y GRÚAS EN VISOR 3D (vessel-3d-viewer.js)
// ----------------------------------------------------------------------------
test('1. Visor 3D: Unifica holdsCount a 4 bodegas (4 escotillas) cuando stowageResult tiene 4 bodegas', () => {
  const mockThree = createMockThree();

  const fakeContainer = {
    clientWidth: 800,
    clientHeight: 600,
    innerHTML: '',
    appendChild() {},
    querySelector() { return null; }
  };

  const viewer = new Vessel3DViewer(fakeContainer);
  viewer.THREE = mockThree;
  viewer.scene = new mockThree.Group();
  viewer.controls = { target: new mockThree.Vector3(0, 5, 0), minDistance: 20, maxDistance: 600, update() {} };
  viewer.camera = { position: new mockThree.Vector3(100, 80, 120), lookAt() {}, updateProjectionMatrix() {} };

  // Caso A: stowageResult con 4 bodegas
  const stowageResult4 = {
    mode: 'homogeneous',
    vessel: { loa: 180, beam: 28, depth: 15, draft: 10, hasGears: true, dwt: 32000 },
    geometry: { loa: 180, beam: 28, depth: 15, draft: 10, holdsCount: 4 },
    holds: [
      { holdNumber: 1, name: 'H1', realisticUnits: 500, realisticMT: 750 },
      { holdNumber: 2, name: 'H2', realisticUnits: 600, realisticMT: 900 },
      { holdNumber: 3, name: 'H3', realisticUnits: 600, realisticMT: 900 },
      { holdNumber: 4, name: 'H4', realisticUnits: 500, realisticMT: 750 }
    ]
  };

  viewer.loadStowageData(stowageResult4);
  assert.equal(viewer.holdsCount, 4, 'holdsCount debe unificarse a 4');
  assert.equal(viewer.hatchMeshes.length, 4, 'Debe construir exactamente 4 escotillas / brazolas sobre cubierta');
});

test('2. Visor 3D: Unifica holdsCount a 3 bodegas (3 escotillas) cuando stowageResult tiene 3 bodegas (buque 11.500 DWT)', () => {
  const mockThree = createMockThree();

  const viewer = new Vessel3DViewer({ querySelector() { return null; } });
  viewer.THREE = mockThree;
  viewer.scene = new mockThree.Group();
  viewer.controls = { target: new mockThree.Vector3(), minDistance: 20, maxDistance: 600, update() {} };
  viewer.camera = { position: new mockThree.Vector3(), lookAt() {}, updateProjectionMatrix() {} };

  // Caso B: buque de 3 bodegas (11.500 DWT)
  const stowageResult3 = {
    mode: 'project_cargo',
    vessel: { loa: 136, beam: 20.5, depth: 11, draft: 7.8, holds_count: 3, hasGears: true, dwt: 11500 },
    geometry: { loa: 136, beam: 20.5, depth: 11, draft: 7.8, holdsCount: 3 },
    holds: [
      { holdNumber: 1, name: 'H1' },
      { holdNumber: 2, name: 'H2' },
      { holdNumber: 3, name: 'H3' }
    ]
  };

  viewer.loadStowageData(stowageResult3);
  assert.equal(viewer.holdsCount, 3, 'holdsCount debe unificarse a 3');
  assert.equal(viewer.hatchMeshes.length, 3, 'Debe construir exactamente 3 escotillas sobre cubierta sin contradecir el cálculo');
});

test('3. Visor 3D: Suprime grúas de cubierta cuando está activo SHORE_CRANE / gearless aunque el buque tenga gears', () => {
  const mockThree = createMockThree();

  const viewer = new Vessel3DViewer({ querySelector() { return null; } });
  viewer.THREE = mockThree;
  viewer.scene = new mockThree.Group();
  viewer.controls = { target: new mockThree.Vector3(), minDistance: 20, maxDistance: 600, update() {} };
  viewer.camera = { position: new mockThree.Vector3(), lookAt() {}, updateProjectionMatrix() {} };

  // Caso: Buque con hasGears: true pero gearSelection: 'SHORE_CRANE'
  const shoreCraneStowage = {
    mode: 'homogeneous',
    vessel: { hasGears: true, dwt: 32000, loa: 180, beam: 28, depth: 15, draft: 10 },
    geometry: { holdsCount: 4 },
    holds: [{ holdNumber: 1 }, { holdNumber: 2 }, { holdNumber: 3 }, { holdNumber: 4 }],
    gearSelection: 'SHORE_CRANE',
    isShoreCraneActive: true
  };

  viewer.loadStowageData(shoreCraneStowage);
  assert.equal(viewer.cranesGroup.children.length, 0, 'No debe dibujar grúas de cubierta cuando aplica SHORE_CRANE');

  // Caso 2: Buque Geared normal sin shore crane
  const gearedStowage = {
    mode: 'homogeneous',
    vessel: { hasGears: true, dwt: 32000, loa: 180, beam: 28, depth: 15, draft: 10 },
    geometry: { holdsCount: 4 },
    holds: [{ holdNumber: 1 }, { holdNumber: 2 }, { holdNumber: 3 }, { holdNumber: 4 }],
    gearSelection: 'SHIP_CRANES',
    isShoreCraneActive: false
  };

  viewer.loadStowageData(gearedStowage);
  assert.ok(viewer.cranesGroup.children.length > 0, 'Debe dibujar grúas de cubierta cuando opera con grúas propias del buque');
});

// ----------------------------------------------------------------------------
// 2. AUTO-SELECCIÓN DE PRODUCTO ESPECÍFICO EN SECCIÓN 2
// ----------------------------------------------------------------------------
test('4. Carga Visual: auto-selecciona Bloques de Mármol en Sección 2 cuando detecta mármol y está en opción genérica', () => {
  userManualOverrides.product = false;

  const mockProductSelect = {
    value: 'Piezas Especiales / Maquinaria',
    options: [
      { value: '', textContent: 'Selecciona una mercancía' },
      { value: 'Piezas Especiales / Maquinaria', textContent: 'Piezas Especiales / Maquinaria' },
      { value: 'Bloques de Mármol', textContent: 'Bloques de Mármol' }
    ],
    dataset: {},
    classList: { add() {}, remove() {} },
    setAttribute() {},
    removeAttribute() {}
  };

  const mockTypeSelect = {
    value: 'Carga de Proyecto (Breakbulk)',
    dataset: {},
    classList: { add() {}, remove() {} },
    setAttribute() {},
    removeAttribute() {}
  };

  globalThis.window = {
    State: {},
    updateSection2LocalState() {},
    handleCargoCategoryChange() {},
    applySelectedCargoProduct() {}
  };

  globalThis.document = {
    getElementById: (id) => {
      if (id === 'cargo-product') return mockProductSelect;
      if (id === 'cargo-type') return mockTypeSelect;
      return null;
    },
    querySelector: () => null
  };

  const analysis = {
    visualArchetype3D: 'marble',
    specificProduct: 'Bloques de Mármol',
    category: 'Carga de Proyecto (Breakbulk)',
    dimensionsM: { length: 3.0, width: 2.0, height: 1.8 },
    unitWeightMT: 25.0,
    gearSelection: 'SHORE_CRANE'
  };

  hydrateSection2FromCargoVisual(analysis);

  assert.equal(mockProductSelect.value, 'Bloques de Mármol', 'Debe auto-seleccionar Bloques de Mármol si estaba en opción genérica');

  // Si el usuario tenía override manual explícito, NO debe sobreescribirlo
  userManualOverrides.product = true;
  mockProductSelect.value = 'Maquinaria pesada manual';
  hydrateSection2FromCargoVisual(analysis);
  assert.equal(mockProductSelect.value, 'Maquinaria pesada manual', 'Debe respetar override manual del usuario');

  delete globalThis.document;
  delete globalThis.window;
});

test('5. index.html: cargoDictionary incluye Bloques de Mármol y populateCargoProducts auto-selecciona si detecta mármol', async () => {
  const indexHtml = await readFile(new URL('../index.html', import.meta.url), 'utf8');

  // 1. cargoDictionary contiene Bloques de Mármol
  assert.match(indexHtml, /"Bloques de Mármol",\s*sf:\s*0\.40/, 'cargoDictionary debe definir Bloques de Mármol con SF 0.40');

  // 2. Select HTML inicial contiene la opción Bloques de Mármol
  assert.match(indexHtml, /<option value="Bloques de Mármol">Bloques de Mármol<\/option>/, 'Select de producto específico debe incluir opción Bloques de Mármol');

  // 3. populateCargoProducts detecta mármol y selecciona Bloques de Mármol si producto es genérico
  assert.match(indexHtml, /isVisualMarble\s*&&[\s\S]*?marbleOption\.nombre/, 'populateCargoProducts debe auto-seleccionar la opción de mármol');
});

// ----------------------------------------------------------------------------
// 3. REVISIÓN DE BADGE FLETADOR EN SECCIÓN 10
// ----------------------------------------------------------------------------
test('6. index.html: Sección 10 tiene exactamente un único badge Fletador junto al botón Generar Contraoferta', async () => {
  const indexHtml = await readFile(new URL('../index.html', import.meta.url), 'utf8');

  const sec10Start = indexHtml.indexOf('id="charterer-negotiation-simulator"');
  assert.ok(sec10Start > 0, 'Existe Sección 10 charterer-negotiation-simulator');
  const sec10End = indexHtml.indexOf('id="core-kill-switch-alert"', sec10Start);
  const sec10Html = indexHtml.substring(sec10Start, sec10End);

  // Contar cuántas veces aparece el badge 'Fletador'
  const badgeMatches = sec10Html.match(/>Fletador<\/span>/g);
  assert.equal(badgeMatches?.length, 1, 'Debe existir un único badge Fletador en el encabezado de la Sección 10');
});

// ----------------------------------------------------------------------------
// 4. VERIFICACIÓN DE P&L CON acceptedFixture Y PAGINACIÓN PDF
// ----------------------------------------------------------------------------
test('7. VoyageExecutiveReportModal: Reactividad interactiva de P&L / TCE con acceptedFixture y copia de oferta', () => {
  const baseVoyage = {
    vessel: 'BOHWA AMOY',
    cargo: 45000,
    cargoProduct: 'Bloques de Mármol',
    pol: 'Chennai',
    pod: 'Bejaia',
    totalDays: 20,
    freightSell: 45.00,
    freightRate: 35.00,
    costTotal: 1200000,
    costBunkers: 500000,
    costPda: 100000,
    costOpex: 600000,
    netProfitOwner: 150000,
    tceOwner: 7500,
    acceptedFixture: {
      agreedFreightUSDMT: 38.50,
      initialOfferUSDMT: 42.50,
      deltaUSDMT: -4.00,
      agreedDemurrageUSDDay: 14000,
      acceptedAt: new Date().toISOString()
    }
  };

  const html = renderToStaticMarkup(
    React.createElement(VoyageExecutiveReportModal, {
      voyageData: baseVoyage,
      initialClientMode: false,
      initialLanguage: 'es'
    })
  );

  // 1. Debe mostrar tarifa acordada en banner y en resultados
  assert.match(html, /\$38\.50\s*\/\s*TM/, 'Debe reflejar $38.50 acordado');
  // 2. Total venta calculado exactamente: 38.50 * 45000 = $1,732,500.00
  assert.match(html, /1,732,500\.00/, 'Debe reflejar el total de venta exacto');
  // 3. Banner presente con data-testid
  assert.match(html, /data-testid="accepted-fixture-banner"/);
});

test('8. VoyageExecutiveReportModal: Estilos de impresión y paginación evitan páginas casi vacías', async () => {
  const modalSrc = await readFile(new URL('../src/components/VoyageExecutiveReportModal.jsx', import.meta.url), 'utf8');
  const indexHtml = await readFile(new URL('../index.html', import.meta.url), 'utf8');

  // En modal: executive-report-document tiene print:space-y-0
  assert.match(modalSrc, /id="executive-report-document"[^>]*print:space-y-0/, 'Contenedor del documento debe resetear el espaciado vertical en impresión');

  // Páginas con salto de página controlado
  assert.match(modalSrc, /id="executive-page-2"[^>]*print:break-before-page/, 'Página 2 tiene print:break-before-page');
  assert.match(modalSrc, /id="executive-page-3"[^>]*print:break-before-page/, 'Página 3 tiene print:break-before-page');

  // En index.html: reglas de page-break explícitas en @media print
  assert.match(indexHtml, /#executive-page-1\s*\{[\s\S]*?break-after:\s*page/, 'index.html tiene regla break-after page para página 1');
  assert.match(indexHtml, /#executive-page-2\s*\{[\s\S]*?break-before:\s*page/, 'index.html tiene regla break-before page para página 2');
});
