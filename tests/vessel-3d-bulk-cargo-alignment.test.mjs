import test from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { register } from 'node:module';

const loader = `
import { readFile } from 'node:fs/promises';
export async function load(url, context, nextLoad) {
  if (url.endsWith('vessel-3d-viewer.js')) {
    return { format: 'module', source: await readFile(new URL(url), 'utf8'), shortCircuit: true };
  }
  return nextLoad(url, context);
}`;
register('data:text/javascript,' + encodeURIComponent(loader), import.meta.url);

const { Vessel3DViewer } = await import('../vessel-3d-viewer.js');

// Mock minimal Three.js environment for testing geometric construction
class MockVector3 {
  constructor(x = 0, y = 0, z = 0) {
    this.x = x;
    this.y = y;
    this.z = z;
  }
  set(x, y, z) {
    this.x = x;
    this.y = y;
    this.z = z;
    return this;
  }
  clone() { return new MockVector3(this.x, this.y, this.z); }
  sub(v) { this.x -= v.x; this.y -= v.y; this.z -= v.z; return this; }
  add(v) { this.x += v.x; this.y += v.y; this.z += v.z; return this; }
  length() { return Math.hypot(this.x, this.y, this.z); }
  setLength(l) {
    const cur = this.length();
    if (cur > 0) {
      this.x = (this.x / cur) * l;
      this.y = (this.y / cur) * l;
      this.z = (this.z / cur) * l;
    }
    return this;
  }
  copy(v) { this.x = v.x; this.y = v.y; this.z = v.z; return this; }
  distanceTo(v) { return Math.hypot(this.x - v.x, this.y - v.y, this.z - v.z); }
}

class MockEuler {
  constructor(x = 0, y = 0, z = 0) {
    this.x = x;
    this.y = y;
    this.z = z;
  }
  set(x, y, z) {
    this.x = x;
    this.y = y;
    this.z = z;
    return this;
  }
}

class MockGeometry {
  constructor(type, ...args) {
    this.type = type;
    this.args = args;
    this.parameters = {};
    if (type === 'BoxGeometry') {
      this.parameters = { width: args[0], height: args[1], depth: args[2] };
    } else if (type === 'CylinderGeometry') {
      this.parameters = { radiusTop: args[0], radiusBottom: args[1], height: args[2], radialSegments: args[3] };
    } else if (type === 'ConeGeometry') {
      this.parameters = { radius: args[0], height: args[1], radialSegments: args[2] };
    }
  }
  scale() {}
}

class MockMaterial {
  constructor(opts = {}) {
    Object.assign(this, opts);
    this.needsUpdate = false;
  }
}

class MockObject3D {
  constructor() {
    this.position = new MockVector3();
    this.rotation = new MockEuler();
    this.scale = new MockVector3(1, 1, 1);
    this.children = [];
    this.userData = {};
  }
  add(child) {
    this.children.push(child);
  }
  remove(child) {
    const idx = this.children.indexOf(child);
    if (idx !== -1) this.children.splice(idx, 1);
  }
}

class MockMesh extends MockObject3D {
  constructor(geometry, material) {
    super();
    this.geometry = geometry;
    this.material = material;
  }
}

class MockGroup extends MockObject3D {
  constructor() {
    super();
    this.isGroup = true;
  }
}

const mockTHREE = {
  Vector3: MockVector3,
  Euler: MockEuler,
  BoxGeometry: class extends MockGeometry { constructor(...args) { super('BoxGeometry', ...args); } },
  CylinderGeometry: class extends MockGeometry { constructor(...args) { super('CylinderGeometry', ...args); } },
  ConeGeometry: class extends MockGeometry { constructor(...args) { super('ConeGeometry', ...args); } },
  ExtrudeGeometry: class extends MockGeometry { constructor(...args) { super('ExtrudeGeometry', ...args); } },
  SphereGeometry: class extends MockGeometry { constructor(...args) { super('SphereGeometry', ...args); } },
  MeshStandardMaterial: MockMaterial,
  Mesh: MockMesh,
  Group: MockGroup,
  Shape: class {
    moveTo() {}
    lineTo() {}
    quadraticCurveTo() {}
  },
  Box3: class {
    expandByObject() {}
    isEmpty() { return false; }
    getBoundingSphere(s) { s.radius = 80; }
  },
  Sphere: class { constructor() { this.radius = 80; } },
  DoubleSide: 2,
};

test('1. Visor 3D: Carga a granel de cemento neumático (8.000 MT, Buque TBN 2 bodegas) - Orientación, dimensiones y cotas', async () => {


  const container = {
    clientWidth: 800,
    clientHeight: 600,
    querySelector: () => null,
    appendChild: () => {},
    style: {},
  };

  const viewer = new Vessel3DViewer(container);
  viewer.THREE = mockTHREE;
  viewer.scene = new MockGroup();

  const stowageResult = {
    cargoName: 'Cemento a Granel',
    isBulk: true,
    isCementCarrier: true,
    cargoMode: 'cement_carrier',
    fillPercentage: 77,
    vessel: {
      vessel_name: 'Buque Genérico TBN',
      loa: 120,
      beam: 18,
      depth: 10,
      draft: 6.8,
      holds_count: 2,
      is_cement_carrier: true,
      has_gears: false,
      is_gearless: true,
    },
    holds: [
      { holdNumber: 1, name: 'Silo / Bodega Sellada 1', fillPercentage: 77 },
      { holdNumber: 2, name: 'Silo / Bodega Sellada 2', fillPercentage: 77 },
    ],
  };

  viewer.loadStowageData(stowageResult);

  assert.ok(viewer.bulkCargoGroup, 'bulkCargoGroup debe existir');
  assert.equal(viewer.bulkCargoGroup.children.length > 0, true, 'bulkCargoGroup debe tener elementos');

  // Buscar silos de carga
  const siloMeshes = viewer.bulkCargoGroup.children.filter(
    (c) => c.geometry?.type === 'BoxGeometry' && c.geometry.parameters?.width && c.geometry.parameters?.depth && c.material?.roughness === 0.85
  );

  assert.equal(siloMeshes.length, 2, 'Debe haber exactamente 2 bloques de silo para 2 bodegas');

  const B = 18;
  const D = 10;
  const draft = 6.8;
  const deckY = D - draft; // 3.2
  const tankTopY = -draft + 2.0; // -4.8

  // Verificar que cada bloque de carga cumple los requisitos navales
  siloMeshes.forEach((mesh, index) => {
    const { width, height, depth } = mesh.geometry.parameters;

    // 1. Alineación longitudinal: centrado exactamente debajo de cada escotilla (X = 0)
    assert.equal(mesh.position.x, 0, `Bodega ${index + 1}: position.x debe ser exactamente 0 (crujía)`);
    assert.equal(mesh.rotation.y, 0, `Bodega ${index + 1}: rotation.y debe ser 0`);

    // 2. Límites geométricos:
    // Manga útil interior en X: width <= B * 0.80
    assert.ok(width <= B * 0.80, `Bodega ${index + 1}: Ancho en X (${width}m) debe ser <= B * 0.80 (${B * 0.80}m)`);
    assert.ok(width >= 4.0, `Bodega ${index + 1}: Ancho en X debe ser realista (>= 4m)`);

    // Longitud en Z: depth
    assert.ok(depth > 5, `Bodega ${index + 1}: Longitud en Z (${depth}m) debe ser mayor que 5m`);

    // Cota vertical Y: reposa sobre tankTop y no penetra cubierta
    const bottomY = mesh.position.y - height / 2;
    const topY = mesh.position.y + height / 2;

    assert.ok(Math.abs(bottomY - tankTopY) < 1e-4, `Bodega ${index + 1}: La base Y (${bottomY}) debe reposar exactamente sobre el tankTop (${tankTopY})`);
    assert.ok(topY < deckY, `Bodega ${index + 1}: La parte superior Y (${topY}) debe estar debajo de la cubierta (${deckY})`);

    // Comprobar que position.z coincide con la escotilla correspondiente
    const matchingHatch = viewer.hatchMeshes[index];
    assert.ok(matchingHatch, `Debe existir escotilla correspondiente para bodega ${index + 1}`);
    assert.ok(Math.abs(mesh.position.z - matchingHatch.position.z) < 1e-4, `Bodega ${index + 1}: position.z (${mesh.position.z}) debe coincidir con escotilla.z (${matchingHatch.position.z})`);
  });

  // Comprobar que los dos bloques NO están alineados a lo largo de X (no son alas de avión)
  assert.equal(siloMeshes[0].position.x, siloMeshes[1].position.x, 'Ambos bloques deben estar en x = 0');
  assert.notEqual(siloMeshes[0].position.z, siloMeshes[1].position.z, 'Los bloques deben estar separados longitudinalmente en el eje Z');

  // Comprobar tubería de cemento longitudinal
  const pipe = viewer.bulkCargoGroup.children.find(
    (c) => c.geometry?.type === 'CylinderGeometry' && c.rotation.x !== 0
  );
  assert.ok(pipe, 'Debe existir tubería longitudinal de cemento');
  assert.ok(Math.abs(pipe.rotation.x - Math.PI / 2) < 1e-4, 'La tubería debe estar orientada a lo largo del eje Z (rotation.x = PI/2)');
  assert.equal(pipe.position.x, 0, 'La tubería debe estar sobre crujía en X = 0');
});

test('2. Visor 3D: Granel convencional (Dry Bulk General 4 bodegas) - Talud natural y límites geométricos', async () => {


  const container = {
    clientWidth: 800,
    clientHeight: 600,
    querySelector: () => null,
    appendChild: () => {},
    style: {},
  };

  const viewer = new Vessel3DViewer(container);
  viewer.THREE = mockTHREE;
  viewer.scene = new MockGroup();

  const stowageResult = {
    cargoName: 'Clínker a Granel',
    isBulk: true,
    isCementCarrier: false,
    cargoMode: 'dry_bulk_general',
    fillPercentage: 70,
    vessel: {
      vessel_name: 'Generic Bulkcarrier',
      loa: 180,
      beam: 28,
      depth: 15,
      draft: 9.5,
      holds_count: 4,
    },
    holds: [
      { holdNumber: 1, fillPercentage: 70 },
      { holdNumber: 2, fillPercentage: 70 },
      { holdNumber: 3, fillPercentage: 70 },
      { holdNumber: 4, fillPercentage: 70 },
    ],
  };

  viewer.loadStowageData(stowageResult);

  // Buscar bases de granel y conos de talud
  const baseMeshes = viewer.bulkCargoGroup.children.filter(
    (c) => c.geometry?.type === 'BoxGeometry' && c.material?.roughness === 0.85
  );
  const moundMeshes = viewer.bulkCargoGroup.children.filter(
    (c) => c.geometry?.type === 'ConeGeometry'
  );

  assert.equal(baseMeshes.length, 4, 'Debe haber 4 bases de carga para 4 bodegas');
  assert.equal(moundMeshes.length, 4, 'Debe haber 4 conos de talud para 4 bodegas');

  const B = 28;
  const D = 15;
  const draft = 9.5;
  const deckY = D - draft; // 5.5
  const tankTopY = -draft + 2.0; // -7.5

  baseMeshes.forEach((mesh, index) => {
    assert.equal(mesh.position.x, 0, `Base ${index + 1}: position.x debe ser 0`);
    assert.ok(mesh.geometry.parameters.width <= B * 0.80, `Base ${index + 1}: width <= B * 0.80`);
    const bottomY = mesh.position.y - mesh.geometry.parameters.height / 2;
    assert.ok(Math.abs(bottomY - tankTopY) < 1e-4, `Base ${index + 1}: reposa sobre tankTop`);
  });

  moundMeshes.forEach((cone, index) => {
    assert.equal(cone.position.x, 0, `Cono ${index + 1}: position.x debe ser 0`);
    const peakY = cone.position.y + cone.geometry.parameters.height / 2;
    assert.ok(peakY < deckY, `Cono ${index + 1}: cúspide (${peakY}) por debajo de cubierta (${deckY})`);
  });
});

test('3. Visor 3D: Alternancia entre escotillas abiertas (translúcido) y cerradas (sólido)', async () => {


  const container = {
    clientWidth: 800,
    clientHeight: 600,
    querySelector: () => null,
    appendChild: () => {},
    style: {},
  };

  const viewer = new Vessel3DViewer(container);
  viewer.THREE = mockTHREE;
  viewer.scene = new MockGroup();

  viewer.loadStowageData({
    cargoName: 'Cemento a Granel',
    isBulk: true,
    isCementCarrier: true,
    vessel: { loa: 100, beam: 16, depth: 8, draft: 5.5, holds_count: 2 },
  });

  // Estado inicial: escotillas cerradas (sólido)
  assert.equal(viewer.hatchesOpen, false, 'Inicialmente cerrado');
  assert.equal(viewer.vivaMat.transparent, false, 'Casco viva no transparente');
  assert.equal(viewer.vivaMat.opacity, 1.0, 'Casco viva opaco');
  assert.equal(viewer.hatchMeshes[0].material.transparent, false, 'Tapa escotilla no transparente');
  assert.equal(viewer.hatchMeshes[0].material.opacity, 1.0, 'Tapa escotilla opaca');

  // Abrir escotillas (modo translúcido)
  const opened = viewer.toggleHatches();
  assert.equal(opened, true, 'toggleHatches devuelve true al abrir');
  assert.equal(viewer.hatchesOpen, true, 'hatchesOpen es true');
  assert.equal(viewer.vivaMat.transparent, true, 'Casco translúcido');
  assert.equal(viewer.vivaMat.opacity, 0.22, 'Opacidad casco reducida a 0.22');
  assert.equal(viewer.hatchMeshes[0].material.transparent, true, 'Tapas translúcidas');
  assert.equal(viewer.hatchMeshes[0].material.opacity, 0.04, 'Opacidad tapas reducida a 0.04');

  // Cerrar escotillas (modo sólido)
  const closed = viewer.toggleHatches();
  assert.equal(closed, false, 'toggleHatches devuelve false al cerrar');
  assert.equal(viewer.hatchesOpen, false, 'hatchesOpen es false');
  assert.equal(viewer.vivaMat.transparent, false, 'Casco de nuevo sólido');
  assert.equal(viewer.vivaMat.opacity, 1.0, 'Opacidad casco 1.0');
  assert.equal(viewer.hatchMeshes[0].material.transparent, false, 'Tapas de nuevo sólidas');
  assert.equal(viewer.hatchMeshes[0].material.opacity, 1.0, 'Opacidad tapas 1.0');
});
