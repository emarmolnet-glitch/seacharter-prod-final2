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
const { calcularEstibaTentativaH18 } = await import('../stowage-calculator.mjs');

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

function createMockThree() {
  return {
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
}

function createMockViewer() {
  const container = {
    clientWidth: 800,
    clientHeight: 600,
    querySelector: () => null,
    appendChild: () => {},
    style: {},
  };
  const viewer = new Vessel3DViewer(container);
  viewer.THREE = createMockThree();
  viewer.scene = new MockGroup();
  return viewer;
}

test('1. Propagación de datos: visual_twin_profile se transfiere intacto a stowageResult.vessel y viewer', () => {
  const viewer = createMockViewer();

  const mockTwinProfile = {
    archetype: 'bulk_carrier_geared',
    hull: {
      primaryHex: '#047857',
      bootTopHex: '#b91c1c',
      deckHex: '#334155',
    },
    superstructure: {
      colorHex: '#f8fafc',
      tiers: 4,
    },
    funnel: {
      baseHex: '#0f172a',
      stripeHex: '#fbbf24',
      secondaryStripeHex: '#ffffff',
    },
    deckEquipment: {
      hasCargoCranes: true,
      cranesCount: 3,
      craneColorHex: '#f59e0b',
    },
  };

  const stowageResult = {
    mode: 'homogeneous',
    vessel: {
      vessel_name: 'MV Atlantico Real',
      imo_number: '9876543',
      dwt: 38000,
      loa: 185,
      beam: 30,
      depth: 15,
      draft: 10.2,
      holds_count: 5,
      visual_twin_profile: mockTwinProfile,
    },
    holds: Array.from({ length: 5 }, (_, i) => ({ holdNumber: i + 1, fillPercentage: 80 })),
  };

  viewer.loadStowageData(stowageResult);

  assert.ok(viewer.visualTwinProfile, 'viewer.visualTwinProfile debe existir');
  assert.equal(viewer.visualTwinProfile.archetype, 'bulk_carrier_geared');
  assert.equal(stowageResult.vessel.visual_twin_profile.archetype, 'bulk_carrier_geared', 'stowageResult.vessel.visual_twin_profile debe quedar intacto');
  assert.equal(viewer.visualTwinProfile.superstructure.tiers, 4);
});

test('2. Colores reales del buque: aplica primaryHex, bootTopHex, deckHex, superstructure.colorHex y craneColorHex', () => {
  const viewer = createMockViewer();

  const profile = {
    hull: {
      primaryHex: '#0284c7', // Obra muerta: Azul cielo
      bootTopHex: '#991b1b', // Obra viva: Rojo carmesí
      deckHex: '#1e293b',    // Cubierta: Pizarra oscura
    },
    superstructure: {
      colorHex: '#f1f5f9',   // Puente: Blanco polar
      tiers: 5,
    },
    funnel: {
      baseHex: '#111827',
      stripeHex: '#22c55e',
      secondaryStripeHex: '#3b82f6',
    },
    deckEquipment: {
      hasCargoCranes: true,
      cranesCount: 4,
      craneColorHex: '#eab308', // Grúas: Amarillo naval
    },
  };

  viewer.loadStowageData({
    vessel: {
      vessel_name: 'MV Nordic Star',
      loa: 180,
      beam: 28,
      depth: 15,
      draft: 10,
      visual_twin_profile: profile,
    },
    holds: [{ holdNumber: 1 }, { holdNumber: 2 }, { holdNumber: 3 }, { holdNumber: 4 }],
  });

  // Verificar colores en materiales del visor
  assert.equal(viewer.muertaMat.color, 0x0284c7, 'Obra muerta debe usar primaryHex (#0284c7)');
  assert.equal(viewer.vivaMat.color, 0x991b1b, 'Obra viva debe usar bootTopHex (#991b1b)');
  assert.equal(viewer.deckMat.color, 0x1e293b, 'Cubierta debe usar deckHex (#1e293b)');
  assert.equal(viewer.superstructureMat.color, 0xf1f5f9, 'Superestructura debe usar superstructure.colorHex (#f1f5f9)');
  assert.equal(viewer.craneMat.color, 0xeab308, 'Grúas deben usar craneColorHex (#eab308)');
});

test('3. Superestructura escalonada: ajusta el número de niveles según superstructure.tiers (acotado entre 2 y 7)', () => {
  // Caso A: 4 niveles
  const viewer4 = createMockViewer();
  viewer4.loadStowageData({
    vessel: {
      loa: 180,
      beam: 28,
      depth: 15,
      draft: 10,
      visual_twin_profile: {
        superstructure: { tiers: 4 },
      },
    },
    holds: [{ holdNumber: 1 }, { holdNumber: 2 }],
  });

  // Contar cajas de superestructura en hullGroup (con material superstructureMat)
  const superMeshes4 = viewer4.hullGroup.children.filter(
    (c) => c.material === viewer4.superstructureMat && c.geometry?.type === 'BoxGeometry'
  );
  // superMeshes incluye los tiers + alas de puente + barra de radar
  // Número de tiers = superMeshes.length - 2 (descontando alas y radarBar)
  const tierCount4 = superMeshes4.length - 2;
  assert.equal(tierCount4, 4, 'Debe haber exactamente 4 niveles de superestructura cuando tiers === 4');

  // Caso B: clamp inferior a 2 niveles (si viene 1)
  const viewerClampLow = createMockViewer();
  viewerClampLow.loadStowageData({
    vessel: {
      loa: 180,
      beam: 28,
      depth: 15,
      draft: 10,
      visual_twin_profile: {
        superstructure: { tiers: 1 },
      },
    },
    holds: [{ holdNumber: 1 }],
  });
  const superMeshesLow = viewerClampLow.hullGroup.children.filter(
    (c) => c.material === viewerClampLow.superstructureMat && c.geometry?.type === 'BoxGeometry'
  );
  assert.equal(superMeshesLow.length - 2, 2, 'Debe acotar tiers a mínimo 2');

  // Caso C: clamp superior a 7 niveles (si viene 10)
  const viewerClampHigh = createMockViewer();
  viewerClampHigh.loadStowageData({
    vessel: {
      loa: 180,
      beam: 28,
      depth: 15,
      draft: 10,
      visual_twin_profile: {
        superstructure: { tiers: 10 },
      },
    },
    holds: [{ holdNumber: 1 }],
  });
  const superMeshesHigh = viewerClampHigh.hullGroup.children.filter(
    (c) => c.material === viewerClampHigh.superstructureMat && c.geometry?.type === 'BoxGeometry'
  );
  assert.equal(superMeshesHigh.length - 2, 7, 'Debe acotar tiers a máximo 7');
});

test('4. Chimenea y bandas: aplica funnel.baseHex y dibuja bandas reales con stripeHex y secondaryStripeHex', () => {
  const viewer = createMockViewer();

  viewer.loadStowageData({
    vessel: {
      loa: 180,
      beam: 28,
      depth: 15,
      draft: 10,
      visual_twin_profile: {
        funnel: {
          baseHex: '#312e81', // Índigo oscuro
          stripeHex: '#f43f5e', // Rosa
          secondaryStripeHex: '#38bdf8', // Celeste
        },
      },
    },
    holds: [{ holdNumber: 1 }, { holdNumber: 2 }],
  });

  // Localizar chimenea principal (CylinderGeometry con height === 9)
  const funnel = viewer.hullGroup.children.find(
    (c) => c.geometry?.type === 'CylinderGeometry' && c.geometry.parameters.height === 9
  );
  assert.ok(funnel, 'Debe existir la chimenea');
  assert.equal(funnel.material.color, 0x312e81, 'Chimenea debe usar baseHex (#312e81)');

  // Localizar bandas cilíndricas sobre la chimenea (height === 1.2 o 1.8)
  const bands = viewer.hullGroup.children.filter(
    (c) => c.geometry?.type === 'CylinderGeometry' && c.geometry.parameters.height < 3 && c.position.y > 0
  );
  assert.equal(bands.length, 2, 'Debe haber 2 bandas horizontales cuando stripeHex y secondaryStripeHex están informados');
  assert.equal(bands[0].material.color, 0xf43f5e, 'Banda 1 debe usar stripeHex (#f43f5e)');
  assert.equal(bands[1].material.color, 0x38bdf8, 'Banda 2 debe usar secondaryStripeHex (#38bdf8)');

  // Caso de bandas null: no se dibuja ninguna banda
  const viewerNoBands = createMockViewer();
  viewerNoBands.loadStowageData({
    vessel: {
      loa: 180,
      beam: 28,
      depth: 15,
      draft: 10,
      visual_twin_profile: {
        funnel: {
          baseHex: '#000000',
          stripeHex: null,
          secondaryStripeHex: null,
        },
      },
    },
    holds: [{ holdNumber: 1 }],
  });
  const noBands = viewerNoBands.hullGroup.children.filter(
    (c) => c.geometry?.type === 'CylinderGeometry' && c.geometry.parameters.height < 3 && c.position.y > 0
  );
  assert.equal(noBands.length, 0, 'No debe pintar bandas cuando stripeHex y secondaryStripeHex son null');
});

test('5. Grúas de cubierta: deckEquipment.hasCargoCranes === false o arquetipos gearless no pintan grúas; hasCargoCranes === true pinta cranesCount', () => {
  // Caso A: hasCargoCranes === false
  const viewerNoCranes = createMockViewer();
  viewerNoCranes.loadStowageData({
    vessel: {
      hasGears: true,
      visual_twin_profile: {
        deckEquipment: { hasCargoCranes: false, cranesCount: 4 },
      },
    },
    holds: [{ holdNumber: 1 }, { holdNumber: 2 }],
  });
  assert.equal(viewerNoCranes.cranesGroup.children.length, 0, 'No debe pintar grúas cuando hasCargoCranes === false');

  // Caso B: archetype === "bulk_carrier_gearless"
  const viewerGearless = createMockViewer();
  viewerGearless.loadStowageData({
    vessel: {
      hasGears: true,
      visual_twin_profile: {
        archetype: 'bulk_carrier_gearless',
      },
    },
    holds: [{ holdNumber: 1 }, { holdNumber: 2 }],
  });
  assert.equal(viewerGearless.cranesGroup.children.length, 0, 'No debe pintar grúas para bulk_carrier_gearless');

  // Caso C: hasCargoCranes === true con cranesCount: 3
  const viewer3Cranes = createMockViewer();
  viewer3Cranes.loadStowageData({
    vessel: {
      hasGears: true,
      visual_twin_profile: {
        deckEquipment: { hasCargoCranes: true, cranesCount: 3 },
      },
    },
    holds: [{ holdNumber: 1 }, { holdNumber: 2 }, { holdNumber: 3 }],
  });
  // Cada grúa tiene 3 mallas (pedestal, cabina, pluma)
  assert.equal(viewer3Cranes.cranesGroup.children.length, 9, 'Debe pintar exactamente 3 grúas (9 mallas) cuando cranesCount === 3');
});

test('6. Arquetipo cement_carrier_pneumatic: activa automáticamente modo neumático sin grúas de cubierta', () => {
  const viewerPneumatic = createMockViewer();

  viewerPneumatic.loadStowageData({
    cargoName: 'Cemento a Granel',
    isBulk: true,
    vessel: {
      vessel_name: 'MV Cement Carrier',
      loa: 120,
      beam: 18,
      depth: 10,
      draft: 6.8,
      holds_count: 2,
      visual_twin_profile: {
        archetype: 'cement_carrier_pneumatic',
      },
    },
    holds: [
      { holdNumber: 1, fillPercentage: 75 },
      { holdNumber: 2, fillPercentage: 75 },
    ],
  });

  // 1. Cero grúas de cubierta
  assert.equal(viewerPneumatic.cranesGroup.children.length, 0, 'No debe pintar grúas para cement_carrier_pneumatic');

  // 2. Tubería longitudinal de cemento sobre cubierta
  const pipe = viewerPneumatic.bulkCargoGroup.children.find(
    (c) => c.geometry?.type === 'CylinderGeometry' && Math.abs(c.rotation.x - Math.PI / 2) < 1e-4
  );
  assert.ok(pipe, 'Debe existir la tubería longitudinal de cemento neumático');
  assert.equal(pipe.position.x, 0, 'La tubería debe estar sobre crujía en X = 0');

  // 3. Bocas de carga en cubierta (una por bodega)
  const nozzles = viewerPneumatic.bulkCargoGroup.children.filter(
    (c) => c.geometry?.type === 'CylinderGeometry' && c.geometry.parameters.radiusTop === 1.1 && c.geometry.parameters.height === 0.9
  );
  assert.equal(nozzles.length, 2, 'Debe haber una boca de carga neumática por cada bodega');
});

test('7. Modo genérico TBN sin visual_twin_profile: mantiene colores y geometría por defecto', () => {
  const viewerTBN = createMockViewer();

  viewerTBN.loadStowageData({
    cargoName: 'Carga General',
    vessel: {
      vessel_name: 'TBN (Sin Buque Seleccionado)',
      imo_number: '-',
      dwt: 32000,
      loa: 180,
      beam: 28,
      depth: 15,
      draft: 10,
      hasGears: true,
      visual_twin_profile: null,
    },
    holds: [{ holdNumber: 1 }, { holdNumber: 2 }, { holdNumber: 3 }, { holdNumber: 4 }],
  });

  // Colores por defecto
  assert.equal(viewerTBN.muertaMat.color, 0x1e293b, 'Obra muerta por defecto: 0x1e293b');
  assert.equal(viewerTBN.vivaMat.color, 0xdc2626, 'Obra viva por defecto: 0xdc2626');
  assert.equal(viewerTBN.deckMat.color, 0x64748b, 'Cubierta por defecto: 0x64748b');
  assert.equal(viewerTBN.superstructureMat.color, 0xe2e8f0, 'Superestructura por defecto: 0xe2e8f0');
  assert.equal(viewerTBN.craneMat.color, 0x0284c7, 'Grúas por defecto: 0x0284c7');

  // Superestructura por defecto: 3 niveles
  const superMeshes = viewerTBN.hullGroup.children.filter(
    (c) => c.material === viewerTBN.superstructureMat && c.geometry?.type === 'BoxGeometry'
  );
  assert.equal(superMeshes.length - 2, 3, 'TBN debe tener 3 niveles de superestructura por defecto');

  // Chimenea por defecto: banda naranja corporativa (0xea580c)
  const defaultBand = viewerTBN.hullGroup.children.find(
    (c) => c.geometry?.type === 'CylinderGeometry' && c.geometry.parameters.height === 1.8 && c.material?.color === 0xea580c
  );
  assert.ok(defaultBand, 'TBN debe mantener la banda naranja corporativa por defecto');
});

test('8. Integración con calcularEstibaTentativaH18: preserva visual_twin_profile en vessel y vesselSpecs', () => {
  const twin = {
    archetype: 'bulk_carrier_geared',
    hull: { primaryHex: '#0f172a' },
  };

  const result = calcularEstibaTentativaH18({
    cargoName: 'Big Bags 1.5 MT',
    length: 1.0,
    width: 1.0,
    height: 1.3,
    unitWeight: 1.5,
    tiers: 4,
    vessel: {
      vessel_name: 'MV Real Twin',
      dwt: 32000,
      visual_twin_profile: twin,
    },
  });

  assert.ok(result.vessel, 'result.vessel debe existir');
  assert.equal(result.vessel.visual_twin_profile?.archetype, 'bulk_carrier_geared');
  assert.equal(result.vesselSpecs?.visual_twin_profile?.archetype, 'bulk_carrier_geared');
});

test('9. No estado pegajoso: cambiar de un buque con perfil a TBN o buque sin perfil no arrastra colores ni grúas previas', () => {
  const viewer = createMockViewer();

  // 1. Cargar buque real con perfil personalizado y sin grúas
  const profile = {
    archetype: 'bulk_carrier_gearless',
    hull: {
      primaryHex: '#047857',
      bootTopHex: '#b91c1c',
      deckHex: '#1e293b',
    },
    superstructure: {
      colorHex: '#38bdf8',
      tiers: 5,
    },
    funnel: {
      baseHex: '#111827',
      stripeHex: null,
      secondaryStripeHex: null,
    },
    deckEquipment: {
      hasCargoCranes: false,
    },
  };

  viewer.loadStowageData({
    vessel: {
      vessel_name: 'MV Custom Profile',
      imo_number: '9123456',
      dwt: 45000,
      loa: 190,
      beam: 32,
      depth: 16,
      draft: 11,
      hasGears: false,
      visual_twin_profile: profile,
    },
    holds: [{ holdNumber: 1 }, { holdNumber: 2 }, { holdNumber: 3 }, { holdNumber: 4 }],
  });

  assert.equal(viewer.muertaMat.color, 0x047857);
  assert.equal(viewer.cranesGroup.children.length, 0);

  // 2. Simular cambio en la UI a buque genérico TBN sin perfil
  // Incluso si window.State retuviera un IMO viejo, el viewer no debe heredar el perfil
  globalThis.window = {
    State: {
      imo: '9123456',
      visual_twin_profile: profile,
    },
  };

  const tbnResult = {
    vessel: {
      vessel_name: 'TBN (Sin Buque Seleccionado)',
      imo_number: '-',
      dwt: 32000,
      loa: 180,
      beam: 28,
      depth: 15,
      draft: 10,
      hasGears: true,
      visual_twin_profile: null,
    },
    holds: [{ holdNumber: 1 }, { holdNumber: 2 }, { holdNumber: 3 }, { holdNumber: 4 }],
  };

  viewer.loadStowageData(tbnResult);

  // Comprobar que el visor reseteó el perfil y no arrastró ningún color ni geometría anterior
  assert.equal(viewer.visualTwinProfile, null, 'viewer.visualTwinProfile debe ser null');
  assert.equal(tbnResult.vessel.visual_twin_profile, null, 'stowageResult.vessel.visual_twin_profile debe ser null');
  assert.equal(viewer.muertaMat.color, 0x1e293b, 'Obra muerta debe volver al color por defecto 0x1e293b');
  assert.equal(viewer.vivaMat.color, 0xdc2626, 'Obra viva debe volver al color por defecto 0xdc2626');
  assert.equal(viewer.deckMat.color, 0x64748b, 'Cubierta debe volver al color por defecto 0x64748b');
  assert.equal(viewer.superstructureMat.color, 0xe2e8f0, 'Superestructura debe volver al color por defecto 0xe2e8f0');
  assert.equal(viewer.craneMat.color, 0x0284c7, 'Grúas deben volver al color por defecto 0x0284c7');

  // Comprobar que TBN con hasGears: true sí pinta grúas por defecto (no las suprime por el buque anterior)
  assert.ok(viewer.cranesGroup.children.length > 0, 'TBN con hasGears: true debe pintar grúas');

  // Limpiar mock global
  delete globalThis.window;
});

test('10. Saneamiento naval: corrige manga corrupta (ej. loa: 169.37, beam: 2.72) y acota calado desproporcionado', () => {
  const viewer = createMockViewer();

  // Caso A: Manga corrupta por coma decimal (beam: 2.72 -> debe corregirse a 27.20)
  viewer.loadStowageData({
    vessel: {
      vessel_name: 'MV Corrupt Beam Vessel',
      loa: 169.37,
      beam: 2.72,
      depth: 14.5,
      draft: -0.5, // Calado corrupto <= 0
    },
    holds: [{ holdNumber: 1 }, { holdNumber: 2 }],
  });

  assert.equal(viewer.vesselDimensions.length, 169.37);
  assert.equal(viewer.vesselDimensions.beam, 27.2, 'Manga 2.72 con LOA 169.37 debe corregirse multiplicando x10 a 27.2');
  assert.ok(viewer.vesselDimensions.draft > 0, 'Calado <= 0 debe recalcularse a valor positivo naval válido');
  assert.equal(viewer.vesselDimensions.draft, Number((27.2 * 0.38).toFixed(2)), 'Calado debe estimarse a B * 0.38 cuando viene <= 0');

  // Caso B: Manga que ni multiplicada por 10 encaja (ej. beam: 0.5 con LOA 200) -> estima loa / 6.3
  const viewerExtreme = createMockViewer();
  viewerExtreme.loadStowageData({
    vessel: {
      vessel_name: 'MV Outlier Beam Vessel',
      loa: 200,
      beam: 0.5,
      draft: 35, // Calado excesivo (> beam * 0.75)
    },
    holds: [{ holdNumber: 1 }],
  });

  const expectedEstimatedB = Number((200 / 6.3).toFixed(2)); // 31.75
  assert.equal(viewerExtreme.vesselDimensions.beam, expectedEstimatedB, 'Manga absurda debe estimarse como LOA / 6.3');
  const maxAllowedDraft = Number((expectedEstimatedB * 0.75).toFixed(2));
  assert.equal(viewerExtreme.vesselDimensions.draft, maxAllowedDraft, 'Calado excesivo debe acotarse a beam * 0.75');
});

test('11. stowage-h18-module: readActiveVesselFromCalculator no arrastra this.activeVessel y asigna null si !isLoaded o TBN', async () => {
  const moduleSource = await readFile(new URL('../stowage-h18-module.js', import.meta.url), 'utf8');

  // Asegurar que no se utiliza this.activeVessel?.visual_twin_profile como fallback pegajoso
  assert.doesNotMatch(
    moduleSource,
    /this\.activeVessel\?\.visual_twin_profile/,
    'stowage-h18-module.js no debe consultar this.activeVessel?.visual_twin_profile'
  );
  assert.doesNotMatch(
    moduleSource,
    /this\.activeVessel\?\.source_payload/,
    'stowage-h18-module.js no debe consultar this.activeVessel?.source_payload'
  );

  // Asegurar guardia explícita de TBN y !isLoaded para visualTwinProfile y sourcePayload
  assert.match(
    moduleSource,
    /\(!isLoaded \|\| isTbn\)\s*\?\s*null/,
    'stowage-h18-module.js debe asignar null a visualTwinProfile si !isLoaded o isTbn'
  );
});
