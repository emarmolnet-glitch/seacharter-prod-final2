/**
 * vessel-3d-viewer.js - Visor 3D / CAD Naval para SeaCharter Core PRO (H18)
 *
 * Renderizador WebGL diurno a 60 FPS con THREE.InstancedMesh para apilamiento por capas (tiers),
 * casco naval realista (ExtrudeGeometry, popa de espejo redondeada, costados paralelos, proa afilada,
 * castillo sobreelevado y bulbo de proa), puente escalonado de 3-4 niveles con alas y chimenea inclinada,
 * grúas navales en babor (+X = halfB - 1.6) o crujía en azul acero (0x0284c7), y función "Abrir / Cerrar Escotillas"
 * con casco semitransparente (opacity: 0.24) y tapas al 0.06 sobre fondo diurno claro.
 */

import { classifyCargoAndVesselMode } from './src/cargo-mode-classifier.mjs';

function parseNavalHexColor(THREE, hexVal, fallbackHex) {
  if (hexVal === null || hexVal === undefined || hexVal === '') {
    if (THREE && typeof THREE.Color === 'function') {
      try { return new THREE.Color(fallbackHex); } catch (_) {}
    }
    return fallbackHex;
  }
  if (typeof hexVal === 'number') {
    if (THREE && typeof THREE.Color === 'function') {
      try { return new THREE.Color(hexVal); } catch (_) {}
    }
    return hexVal;
  }
  if (typeof hexVal === 'string') {
    const clean = hexVal.trim();
    const hexNum = clean.startsWith('#')
      ? parseInt(clean.slice(1), 16)
      : (clean.startsWith('0x') ? parseInt(clean, 16) : parseInt(clean, 16));
    if (!Number.isNaN(hexNum)) {
      if (THREE && typeof THREE.Color === 'function') {
        try { return new THREE.Color(clean.startsWith('#') ? clean : `#${clean}`); } catch (_) {}
      }
      return hexNum;
    }
  }
  if (THREE && typeof THREE.Color === 'function') {
    try { return new THREE.Color(fallbackHex); } catch (_) {}
  }
  return fallbackHex;
}

export class Vessel3DViewer {
  constructor(containerElement, options = {}) {
    this.container = typeof containerElement === 'string'
      ? document.querySelector(containerElement)
      : containerElement;
    this.options = options;

    this.scene = null;
    this.camera = null;
    this.renderer = null;
    this.controls = null;
    this.animationFrameId = null;

    // Control de zoom suave y límites dinámicos de cámara
    this.minDistance = 20;
    this.maxDistance = 600;
    this.targetDistance = 200;
    this.currentDistance = 200;
    this.boundingRadius = 100;
    this.abortController = null;
    this.onWheel = null;

    // Materiales del buque y carga
    this.vivaMat = null;
    this.muertaMat = null;
    this.deckMat = null;
    this.hatchMat = null;
    this.cargoMat = null;
    this.craneMat = null;
    this.superstructureMat = null;
    this.seaMesh = null;
    this.seaMat = null;

    // Colecciones de mallas
    this.hatchMeshes = [];
    this.cargoInstancedMesh = null;
    this.projectCargoGroup = null;
    this.bulkCargoGroup = null;
    this.cranesGroup = null;
    this.hullGroup = null;

    // Estado del visor
    this.hatchesOpen = false;
    this.stowageResult = null;
    this.vesselDimensions = { length: 180, beam: 28, depth: 15 };

    // Enlazar manejadores de redimensión
    this.onWindowResize = this.onWindowResize.bind(this);
  }

  /**
   * Carga dinámica de Three.js y OrbitControls aislada en memoria sin pisar window.THREE
   */
  async ensureThreeLibraries() {
    if (this.THREE && this.OrbitControls) return this.THREE;
    try {
      const threeModule = await import(/* @vite-ignore */ 'https://esm.sh/three@0.160.0');
      this.THREE = threeModule.default || threeModule;
      const controlsModule = await import(/* @vite-ignore */ 'https://esm.sh/three@0.160.0/examples/jsm/controls/OrbitControls.js');
      this.OrbitControls = controlsModule.OrbitControls || controlsModule.default?.OrbitControls || controlsModule.default;
      return this.THREE;
    } catch (err) {
      if (typeof window !== 'undefined' && window.THREE && window.THREE.WebGLRenderer) {
        this.THREE = window.THREE;
        this.OrbitControls = window.THREE.OrbitControls || null;
        return this.THREE;
      }
      throw err;
    }
  }

  /**
   * Inicializa la escena 3D, cámara diurna, luces y controles orbitales
   */
  async init() {
    if (!this.container) return;
    const THREE = await this.ensureThreeLibraries();
    this.THREE = THREE;

    const width = this.container.clientWidth || 800;
    const height = this.container.clientHeight || 550;

    // Escena diurna en modo claro (#cbd5e1)
    this.scene = new THREE.Scene();
    this.scene.background = new THREE.Color('#cbd5e1');

    // Cámara de perspectiva con plano cercano y lejano calibrados
    this.camera = new THREE.PerspectiveCamera(42, width / height, 0.5, 2000);
    this.camera.position.set(120, 85, 140);

    // Renderizador WebGL
    this.renderer = new THREE.WebGLRenderer({ antialias: true, alpha: false });
    this.renderer.setSize(width, height);
    this.renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, 2));
    this.renderer.shadowMap.enabled = true;
    this.renderer.shadowMap.type = THREE.PCFSoftShadowMap;

    // Limpiar contenedor e insertar canvas
    this.container.innerHTML = '';
    this.container.appendChild(this.renderer.domElement);

    // Controles orbitales con inercia suave y zoom normalizado
    const OrbitControls = this.OrbitControls || THREE.OrbitControls || (typeof window !== 'undefined' ? window.THREE?.OrbitControls : null);
    if (OrbitControls) {
      this.controls = new OrbitControls(this.camera, this.renderer.domElement);
      this.controls.enableDamping = true;
      this.controls.dampingFactor = 0.08;
      this.controls.zoomSpeed = 0.4;
      this.controls.maxPolarAngle = Math.PI / 2 + 0.08;
      this.controls.minDistance = this.minDistance;
      this.controls.maxDistance = this.maxDistance;
      this.controls.target.set(0, 5, 0);
    }

    // Calcular límites iniciales de cámara según dimensiones
    this.updateCameraLimitsAndBounds();

    // Sincronizar targetDistance y currentDistance con la cámara actual
    const target = this.controls?.target || new THREE.Vector3(0, 5, 0);
    this.currentDistance = this.camera.position.distanceTo(target);
    this.targetDistance = this.currentDistance;

    // Iluminación diurna realista
    this.setupLighting(THREE);

    // Superficie del mar diurna celeste claro y rejilla técnica sutil
    this.setupSeaSurface(THREE);

    // Registrar manejadores de eventos protegidos contra duplicados
    this.setupEventListeners();

    // Bucle de renderizado
    this.animate();
  }

  /**
   * Registra los listeners de redimensión y rueda de ratón (wheel)
   * interceptando en fase de captura para normalizar eventos en Windows y trackpads.
   */
  setupEventListeners() {
    this.removeEventListeners();

    this.abortController = new AbortController();
    const { signal } = this.abortController;

    window.addEventListener('resize', this.onWindowResize, { signal });

    // Intercepción normalizada del evento de rueda (wheel)
    this.onWheel = (e) => {
      e.preventDefault();
      e.stopPropagation();

      // Normalizar el paso: Math.max(-1, Math.min(1, e.deltaY / 100))
      // Soporta rueda dentada con saltos discretos (±100, ±120) y trackpads continuos
      const delta = Math.max(-1, Math.min(1, e.deltaY / 100));

      // Multiplicador suave del 9% por paso sobre targetDistance
      this.targetDistance *= Math.pow(1.09, delta);
      this.targetDistance = Math.max(this.minDistance, Math.min(this.maxDistance, this.targetDistance));
    };

    if (this.renderer && this.renderer.domElement) {
      this.renderer.domElement.addEventListener('wheel', this.onWheel, {
        capture: true,
        passive: false,
        signal,
      });
    }
  }

  /**
   * Limpia los listeners registrados mediante AbortController y remoción directa
   */
  removeEventListeners() {
    if (this.abortController) {
      this.abortController.abort();
      this.abortController = null;
    }
    window.removeEventListener('resize', this.onWindowResize);
    if (this.renderer && this.renderer.domElement && this.onWheel) {
      this.renderer.domElement.removeEventListener('wheel', this.onWheel, { capture: true });
    }
    this.onWheel = null;
  }

  setupLighting(THREE) {
    const hemiLight = new THREE.HemisphereLight(0xffffff, 0x64748b, 0.65);
    this.scene.add(hemiLight);

    const sunLight = new THREE.DirectionalLight(0xffffff, 0.85);
    sunLight.position.set(110, 160, 90);
    sunLight.castShadow = true;
    sunLight.shadow.mapSize.width = 1024;
    sunLight.shadow.mapSize.height = 1024;
    sunLight.shadow.camera.near = 10;
    sunLight.shadow.camera.far = 400;
    sunLight.shadow.camera.left = -120;
    sunLight.shadow.camera.right = 120;
    sunLight.shadow.camera.top = 120;
    sunLight.shadow.camera.bottom = -120;
    this.scene.add(sunLight);

    const fillLight = new THREE.DirectionalLight(0x93c5fd, 0.40);
    fillLight.position.set(-90, 50, -70);
    this.scene.add(fillLight);

    // Iluminación interior cenital de bodegas para aclarar el tank top y resaltar la carga
    const holdLight = new THREE.DirectionalLight(0xfffbeb, 0.45);
    holdLight.position.set(0, 90, 0);
    this.scene.add(holdLight);
  }

  setupSeaSurface(THREE) {
    const seaGeo = new THREE.PlaneGeometry(1200, 1200, 16, 16);
    this.seaMat = new THREE.MeshStandardMaterial({
      color: 0x60a5fa,
      roughness: 0.65,
      metalness: 0.0,
      transparent: true,
      opacity: 0.55,
    });
    this.seaMesh = new THREE.Mesh(seaGeo, this.seaMat);
    this.seaMesh.rotation.x = -Math.PI / 2;
    this.seaMesh.position.y = 0; // Línea de flotación a Y = 0
    this.seaMesh.receiveShadow = true;
    this.scene.add(this.seaMesh);

    // Rejilla técnica sutil diurna
    const gridHelper = new THREE.GridHelper(500, 50, 0x94a3b8, 0xcbd5e1);
    gridHelper.position.y = -0.05;
    this.scene.add(gridHelper);
  }

  /**
   * Carga los datos de estiba simulados y construye el buque y paquetes
   */
  loadStowageData(stowageResult) {
    const THREE = this.THREE || window.THREE;
    if (!THREE || !this.scene) return;

    this.stowageResult = stowageResult;

    // Propagar metadatos de Carga Visual IA si no vienen en stowageResult
    const visualAnalysis = (typeof window !== 'undefined' ? (window.cargoVisualAnalysis || window.State?.cargoVisualAnalysis) : null) || {};
    if (stowageResult && !stowageResult.visualArchetype3D && visualAnalysis.visualArchetype3D) {
      stowageResult.visualArchetype3D = visualAnalysis.visualArchetype3D;
    }
    if (stowageResult && stowageResult.requiresDunnage === undefined && visualAnalysis.requiresDunnage !== undefined) {
      stowageResult.requiresDunnage = visualAnalysis.requiresDunnage;
    }
    if (stowageResult && stowageResult.requiresLashing === undefined && visualAnalysis.requiresLashing !== undefined) {
      stowageResult.requiresLashing = visualAnalysis.requiresLashing;
    }

    // Limpiar modelos anteriores
    if (this.hullGroup) this.scene.remove(this.hullGroup);
    if (this.cargoInstancedMesh) this.scene.remove(this.cargoInstancedMesh);
    if (this.projectCargoGroup) this.scene.remove(this.projectCargoGroup);
    if (this.bulkCargoGroup) this.scene.remove(this.bulkCargoGroup);
    if (this.cranesGroup) this.scene.remove(this.cranesGroup);

    this.projectCargoGroup = null;
    this.bulkCargoGroup = null;
    this.cargoInstancedMesh = null;
    this.hatchMeshes = [];
    this.hatchesOpen = false;
    if (this.seaMesh) this.seaMesh.position.y = 0;
    if (this.seaMat) {
      this.seaMat.opacity = 0.55;
      this.seaMat.depthWrite = true;
    }

    const v = stowageResult?.vessel || stowageResult?.vesselSpecs || {};
    const geom = stowageResult?.geometry || {};
    const holds = Array.isArray(stowageResult?.holds) ? stowageResult.holds : [];

    const vesselName = String(v.vessel_name || v.name || '').trim();
    const vesselImo = String(v.imo_number || v.imo || '').replace(/\D/g, '');
    const isTbn = !vesselName || /tbn/i.test(vesselName) || vesselImo === '' || vesselImo === '-';

    const stateImo = String(typeof window !== 'undefined' ? (window.State?.imo || window.State?.imo_number || '') : '').replace(/\D/g, '');
    const canFallbackToState = !isTbn && (stateImo === '' || vesselImo === '' || stateImo === vesselImo);

    const stateTwinProfile = canFallbackToState
      ? (typeof window !== 'undefined' ? (window.State?.visual_twin_profile || window.State?.source_payload?.visual_twin_profile || window.GlobalStore?.activeVessel?.visual_twin_profile || window.GlobalStore?.activeVessel?.source_payload?.visual_twin_profile) : null)
      : null;

    // Resolver visual_twin_profile de v, stowageResult, source_payload o window.State (solo si no es TBN y coincide IMO)
    const rawProfile = v.visual_twin_profile
      || v.source_payload?.visual_twin_profile
      || (typeof v.source_payload === 'string' ? (() => { try { return JSON.parse(v.source_payload)?.visual_twin_profile; } catch { return null; } })() : null)
      || stowageResult?.visual_twin_profile
      || stowageResult?.source_payload?.visual_twin_profile
      || stateTwinProfile
      || null;

    let profile = null;
    if (rawProfile && typeof rawProfile === 'string') {
      try {
        profile = JSON.parse(rawProfile);
      } catch {
        profile = null;
      }
    } else if (rawProfile && typeof rawProfile === 'object') {
      profile = rawProfile;
    }

    this.visualTwinProfile = profile;

    // Propagar intacto dentro de stowageResult.vessel
    if (stowageResult && profile) {
      if (!stowageResult.vessel) stowageResult.vessel = { ...v };
      stowageResult.vessel.visual_twin_profile = profile;
    } else if (stowageResult?.vessel) {
      stowageResult.vessel.visual_twin_profile = null;
    }

    const hasVisualTwin = Boolean(profile && typeof profile === 'object' && Object.keys(profile).length > 0);

    const L = Number(v.loa || v.loa_meters || geom.loa || 180);
    let B = Number(v.beam || v.beam_meters || geom.beam || 28);

    // Validación naval de manga (beam): corregir coma decimal o ratio desproporcionado
    const ratio = B > 0 ? L / B : 999;
    if (B < 6 || ratio > 9.5 || ratio < 3.5) {
      const candidateB = Number((B * 10).toFixed(2));
      const candidateRatio = candidateB > 0 ? L / candidateB : 999;
      if (candidateB >= 6 && candidateRatio >= 3.5 && candidateRatio <= 9.5) {
        B = candidateB;
      } else {
        B = Number((L / 6.3).toFixed(2));
      }
    }

    let draft = Number(v.draft || v.draft_meters || geom.draft || 9.5);
    // Acotar calado (draft) si es <= 0 o > beam * 0.75
    if (!Number.isFinite(draft) || draft <= 0) {
      draft = Number((B * 0.38).toFixed(2));
    } else if (draft > B * 0.75) {
      draft = Number((B * 0.75).toFixed(2));
    }

    const D = Number(v.depth || geom.depth || Math.max(draft + 4, B * 0.55));
    this.vesselDimensions = { length: L, beam: B, depth: D, draft };

    // Colores navales: usar visual_twin_profile si existe; de lo contrario colores por defecto TBN
    const vivaColor = hasVisualTwin
      ? parseNavalHexColor(THREE, profile.hull?.bootTopHex, 0xdc2626)
      : 0xdc2626;

    const muertaColor = hasVisualTwin
      ? parseNavalHexColor(THREE, profile.hull?.primaryHex, 0x1e293b)
      : 0x1e293b;

    const deckColor = hasVisualTwin
      ? parseNavalHexColor(THREE, profile.hull?.deckHex, 0x64748b)
      : 0x64748b;

    const superColor = hasVisualTwin
      ? parseNavalHexColor(THREE, profile.superstructure?.colorHex, 0xe2e8f0)
      : 0xe2e8f0;

    const craneColor = hasVisualTwin
      ? parseNavalHexColor(THREE, profile.deckEquipment?.craneColorHex, 0x0284c7)
      : 0x0284c7;

    // Materiales navales realistas
    this.vivaMat = new THREE.MeshStandardMaterial({
      color: vivaColor, // Obra viva: bootTopHex o Rojo naval vivo (0xdc2626)
      roughness: 0.5,
      metalness: 0.1,
      transparent: false,
      opacity: 1.0,
      depthWrite: true,
      side: THREE.DoubleSide,
    });

    this.muertaMat = new THREE.MeshStandardMaterial({
      color: muertaColor, // Obra muerta: primaryHex o Pizarra naval oscura (0x1e293b)
      roughness: 0.45,
      metalness: 0.2,
      transparent: false,
      opacity: 1.0,
      depthWrite: true,
      side: THREE.DoubleSide,
    });

    this.deckMat = new THREE.MeshStandardMaterial({
      color: deckColor, // Cubierta: deckHex o Gris técnico naval (0x64748b)
      roughness: 0.6,
      metalness: 0.15,
      side: THREE.DoubleSide,
    });

    this.hatchMat = new THREE.MeshStandardMaterial({
      color: 0x0f172a,
      roughness: 0.4,
      metalness: 0.3,
      transparent: false,
      opacity: 1.0,
      depthWrite: true,
    });

    this.craneMat = new THREE.MeshStandardMaterial({
      color: craneColor, // Grúas: craneColorHex o Azul acero naval (0x0284c7)
      roughness: 0.35,
      metalness: 0.35,
    });

    this.superstructureMat = new THREE.MeshStandardMaterial({
      color: superColor, // Puente / acomodación: colorHex o Blanco roto técnico (0xe2e8f0)
      roughness: 0.55,
      metalness: 0.05,
    });

    this.cargoMat = new THREE.MeshStandardMaterial({
      color: 0xffffff, // Base blanca para asignación con setColorAt por tier
      roughness: 0.55,
      metalness: 0.1,
    });

    // Grupo de casco
    const resolvedHoldsCount = (holds.length > 0)
      ? holds.length
      : Number(geom.holdsCount || v.holds_count || v.holdsCount || 4);
    this.holdsCount = resolvedHoldsCount;

    this.hullGroup = new THREE.Group();
    this.buildHullStructure(THREE, L, B, D, draft, holds, resolvedHoldsCount, profile);
    this.scene.add(this.hullGroup);

    // Detección unificada de SHORE_CRANE / gearless para no dibujar grúas de cubierta contradictorias
    const visual = (typeof window !== 'undefined' ? (window.cargoVisualAnalysis || window.State?.cargoVisualAnalysis || stowageResult?.cargoVisualAnalysis) : null) || {};
    const rawGear = String(stowageResult?.gearSelection || v.gearSelection || visual.gearSelection || visual.gear_selection || (typeof window !== 'undefined' ? window.State?.gearSelection : null) || '').trim().toUpperCase();
    const rawWarning = String(visual.craneSwlWarning || visual.warning || visual.gearWarning || '').trim();

    const archetype = profile?.archetype || '';
    const deckEq = profile?.deckEquipment || {};
    const isPneumaticArchetype = archetype === 'cement_carrier_pneumatic';

    if (isPneumaticArchetype) {
      if (stowageResult) {
        stowageResult.isCementCarrier = true;
        stowageResult.isBulk = true;
      }
    }

    const cargoClassification = classifyCargoAndVesselMode({
      cargoProduct: stowageResult?.cargoName || stowageResult?.package?.cargoName || '',
      vesselName: v.vessel_name || v.name || '',
      vesselType: v.vessel_type || v.type || v.vesselType || '',
      vessel_type: v.vessel_type || v.type || v.vesselType || '',
      specialty: v.specialty || v.vesselSpecialty || v.vessel_specialty || '',
      operationalProfile: v.operationalProfile,
      has_gears: v.has_gears ?? v.hasGears,
      is_gearless: v.is_gearless ?? v.isGearless,
      isCementCarrier: isPneumaticArchetype || v.is_cement_carrier || v.isCementCarrier || stowageResult?.isCementCarrier || stowageResult?.is_cement_carrier || /cement|pneumatic/i.test(`${v.vessel_name} ${v.operationalProfile || ''} ${v.vessel_type || ''} ${v.specialty || ''}`),
      is_cement_carrier: isPneumaticArchetype || v.is_cement_carrier || v.isCementCarrier || stowageResult?.isCementCarrier || stowageResult?.is_cement_carrier || /cement|pneumatic/i.test(`${v.vessel_name} ${v.operationalProfile || ''} ${v.vessel_type || ''} ${v.specialty || ''}`),
      manualCargoMode: isPneumaticArchetype ? 'cement_carrier' : (stowageResult?.cargoMode || (stowageResult?.isBulk ? (stowageResult?.isCementCarrier ? 'cement_carrier' : 'dry_bulk_general') : null))
    });

    if (isPneumaticArchetype) {
      cargoClassification.mode = 'cement_carrier';
      cargoClassification.isCementCarrier = true;
      cargoClassification.hasDeckCranes = false;
      cargoClassification.isBulk = true;
    }

    const isGearless = Boolean(
      cargoClassification.mode === 'cement_carrier' ||
      v.isGearless ||
      v.is_gearless ||
      v.gearless ||
      (typeof window !== 'undefined' && (window.State?.is_gearless || window.State?.gearless)) ||
      (v.hasGears === false && v.has_gears === false) ||
      (typeof window !== 'undefined' && window.State?.has_gears === false)
    );
    const isShoreCrane = Boolean(
      cargoClassification.mode === 'cement_carrier' ||
      isGearless ||
      stowageResult?.isShoreCraneActive ||
      stowageResult?.isShoreCraneRequired ||
      v.isShoreCraneActive ||
      v.isShoreCraneRequired ||
      rawGear === 'SHORE_CRANE' ||
      rawGear.includes('SHORE') ||
      rawGear.includes('PORTUARIA') ||
      /gr[uú]a portuaria|shore[ -]?crane|gearless/i.test(rawWarning)
    );

    let hasDeckGears = Boolean(v.hasGears || v.has_gears) && !isShoreCrane && !isGearless && cargoClassification.hasDeckCranes;
    let craneCount = hasDeckGears ? (geom.craneCount || resolvedHoldsCount) : 0;

    // Reglas de equipamiento según visual_twin_profile
    if (hasVisualTwin) {
      if (deckEq.hasCargoCranes === false || isPneumaticArchetype || archetype === 'bulk_carrier_gearless') {
        craneCount = 0;
        hasDeckGears = false;
      } else if (deckEq.hasCargoCranes === true) {
        craneCount = Number(deckEq.cranesCount != null ? deckEq.cranesCount : (geom.craneCount || resolvedHoldsCount));
        hasDeckGears = craneCount > 0;
      }
    }

    this.cranesGroup = new THREE.Group();
    if (craneCount > 0) {
      this.buildDeckCranes(THREE, L, B, D, draft, resolvedHoldsCount, craneCount);
    }
    this.scene.add(this.cranesGroup);

    // Carga en bodegas: InstancedMesh para homogéneo, BulkCargo para granel/cement o ProjectCargoGroup para project_cargo
    if (stowageResult?.mode === 'project_cargo') {
      this.buildProjectCargo(THREE, stowageResult, L, B, D, draft, resolvedHoldsCount);
      if (isPneumaticArchetype) {
        this.buildPneumaticPipesAndNozzles(THREE, L, B, D, draft, resolvedHoldsCount, this.hullGroup);
      }
    } else if (stowageResult?.isBulk || stowageResult?.mode === 'bulk' || cargoClassification.isBulk || isPneumaticArchetype) {
      this.buildBulkCargo(THREE, stowageResult, L, B, D, draft, resolvedHoldsCount, cargoClassification);
    } else {
      this.buildInstancedCargo(THREE, stowageResult, L, B, D, draft, resolvedHoldsCount);
      if (isPneumaticArchetype) {
        this.buildPneumaticPipesAndNozzles(THREE, L, B, D, draft, resolvedHoldsCount, this.hullGroup);
      }
    }

    // Actualizar límites dinámicos de cámara y distancias según la geometría y carga en escena
    this.updateCameraLimitsAndBounds();

    // Renderizar HUD Técnico plegable en esquina inferior izquierda
    this.renderTechnicalHud(stowageResult);

    // Encuadre inicial en 3/4 Proa (3D Libre) proporcional a L
    this.setViewPreset('threeQuarter');
  }

  /**
   * Construye el casco naval realista con THREE.ExtrudeGeometry, popa de espejo redondeada,
   * costados paralelos, proa afilada, castillo de proa sobreelevado y bulbo de proa.
   */
  buildHullStructure(THREE, L, B, D, draft, holds, holdsCountParam, profile = null) {
    const halfL = L / 2;
    const halfB = B / 2;
    const keelY = -draft;
    const deckY = D - draft;
    const vivaHeight = draft;
    const muertaHeight = deckY;

    // Perfilado naval realista (Shape en el plano horizontal X-Z)
    const hullShape = new THREE.Shape();
    hullShape.moveTo(0, halfL); // Proa afilada (+Z)
    hullShape.quadraticCurveTo(halfB, halfL - L * 0.12, halfB, halfL - L * 0.24); // Roda y curvatura babor
    hullShape.lineTo(halfB, -halfL + L * 0.16); // Costado paralelo babor
    hullShape.quadraticCurveTo(halfB, -halfL, halfB * 0.72, -halfL); // Espejo redondeado babor
    hullShape.lineTo(-halfB * 0.72, -halfL); // Espejo de popa
    hullShape.quadraticCurveTo(-halfB, -halfL, -halfB, -halfL + L * 0.16); // Espejo redondeado estribor
    hullShape.lineTo(-halfB, halfL - L * 0.24); // Costado paralelo estribor
    hullShape.quadraticCurveTo(-halfB, halfL - L * 0.12, 0, halfL); // Roda y curvatura estribor

    // 1. Obra Viva: THREE.ExtrudeGeometry desde la quilla (keelY) hasta flotación (Y=0)
    const vivaExtrudeSettings = { depth: vivaHeight, bevelEnabled: false };
    const vivaGeo = new THREE.ExtrudeGeometry(hullShape, vivaExtrudeSettings);
    const vivaMesh = new THREE.Mesh(vivaGeo, this.vivaMat);
    vivaMesh.rotation.x = Math.PI / 2;
    vivaMesh.position.set(0, 0, 0);
    vivaMesh.castShadow = true;
    vivaMesh.receiveShadow = true;
    this.hullGroup.add(vivaMesh);

    // Bulbo de proa sutil integrado en la roda bajo la línea de flotación
    const bulbGeo = new THREE.SphereGeometry(halfB * 0.32, 16, 12);
    bulbGeo.scale(0.55, 0.65, 1.15);
    const bulbMesh = new THREE.Mesh(bulbGeo, this.vivaMat);
    bulbMesh.position.set(0, keelY + vivaHeight * 0.38, halfL - halfB * 0.15);
    bulbMesh.castShadow = true;
    this.hullGroup.add(bulbMesh);

    // 2. Obra Muerta: THREE.ExtrudeGeometry desde flotación (Y=0) hasta cubierta (deckY)
    const muertaExtrudeSettings = { depth: muertaHeight, bevelEnabled: false };
    const muertaGeo = new THREE.ExtrudeGeometry(hullShape, muertaExtrudeSettings);
    const muertaMesh = new THREE.Mesh(muertaGeo, this.muertaMat);
    muertaMesh.rotation.x = Math.PI / 2;
    muertaMesh.position.set(0, deckY, 0);
    muertaMesh.castShadow = true;
    muertaMesh.receiveShadow = true;
    this.hullGroup.add(muertaMesh);

    // 3. Cubierta principal (Deck plate)
    const deckGeo = new THREE.ExtrudeGeometry(hullShape, { depth: 0.15, bevelEnabled: false });
    const deckMesh = new THREE.Mesh(deckGeo, this.deckMat);
    deckMesh.rotation.x = Math.PI / 2;
    deckMesh.position.set(0, deckY + 0.15, 0);
    deckMesh.receiveShadow = true;
    this.hullGroup.add(deckMesh);

    // 4. Castillo de proa sobreelevado (Forecastle) adaptado a la curva afilada en +Z
    const fZCut = halfL - L * 0.14;
    const fT = 0.14 / 0.24;
    const fXCut = (2 * fT - fT * fT) * halfB;

    const forecastleShape = new THREE.Shape();
    forecastleShape.moveTo(0, halfL);
    forecastleShape.quadraticCurveTo(halfB * 0.75, halfL - L * 0.08, fXCut, fZCut);
    forecastleShape.lineTo(-fXCut, fZCut);
    forecastleShape.quadraticCurveTo(-halfB * 0.75, halfL - L * 0.08, 0, halfL);

    const forecastleGeo = new THREE.ExtrudeGeometry(forecastleShape, { depth: 1.8, bevelEnabled: false });
    const forecastleMesh = new THREE.Mesh(forecastleGeo, this.muertaMat);
    forecastleMesh.rotation.x = Math.PI / 2;
    forecastleMesh.position.set(0, deckY + 1.8, 0);
    forecastleMesh.castShadow = true;
    this.hullGroup.add(forecastleMesh);

    // Plancha/borde de cubierta superior gris acero para volumen técnico en niveles del puente
    const deckTrimMat = new THREE.MeshStandardMaterial({
      color: 0x94a3b8,
      roughness: 0.5,
      metalness: 0.2,
    });

    // 5. Puente de gobierno a popa escalonado (niveles según superstructure.tiers o 3 por defecto)
    const bridgeStartZ = -halfL + L * 0.08;
    const tiersCount = (profile && profile.superstructure?.tiers != null)
      ? Math.max(2, Math.min(7, Math.round(Number(profile.superstructure.tiers))))
      : 3;

    let tierConfigs = [];
    if (tiersCount === 3) {
      // Dimensiones exactas calibradas por defecto
      tierConfigs = [
        { w: B * 0.76, l: L * 0.11, h: D * 0.26 },
        { w: B * 0.68, l: L * 0.09, h: D * 0.22 },
        { w: B * 0.60, l: L * 0.075, h: D * 0.22 },
      ];
    } else {
      const minW = B * 0.60;
      const maxW = B * 0.76;
      const minL = L * 0.075;
      const maxL = L * 0.11;
      const totalSuperH = D * 0.70;
      const stepH = totalSuperH / tiersCount;
      for (let t = 0; t < tiersCount; t++) {
        const frac = tiersCount > 1 ? t / (tiersCount - 1) : 0;
        const w = maxW - (maxW - minW) * frac;
        const l = maxL - (maxL - minL) * frac;
        tierConfigs.push({ w, l, h: Math.max(1.8, stepH) });
      }
    }

    let currentDeckY = deckY;
    let funnelAttachY = deckY;

    for (let t = 0; t < tiersCount; t++) {
      const cfg = tierConfigs[t];
      const isTopTier = (t === tiersCount - 1);

      if (t === Math.max(1, tiersCount - 2)) {
        funnelAttachY = currentDeckY + cfg.h;
      }

      const tierGeo = new THREE.BoxGeometry(cfg.w, cfg.h, cfg.l);
      const tierMesh = new THREE.Mesh(tierGeo, this.superstructureMat);
      tierMesh.position.set(0, currentDeckY + cfg.h / 2, isTopTier ? bridgeStartZ + 0.5 : bridgeStartZ);
      tierMesh.castShadow = true;
      this.hullGroup.add(tierMesh);

      if (!isTopTier) {
        const plateGeo = new THREE.BoxGeometry(cfg.w + 0.5, 0.3, cfg.l + 0.5);
        const plateMesh = new THREE.Mesh(plateGeo, deckTrimMat);
        plateMesh.position.set(0, currentDeckY + cfg.h + 0.15, bridgeStartZ);
        this.hullGroup.add(plateMesh);
      } else {
        const bridgeY = currentDeckY + cfg.h / 2;

        // Techo superior del puente
        const roofGeo = new THREE.BoxGeometry(cfg.w + 0.6, 0.35, cfg.l + 0.6);
        const roofMesh = new THREE.Mesh(roofGeo, deckTrimMat);
        roofMesh.position.set(0, currentDeckY + cfg.h + 0.175, bridgeStartZ + 0.5);
        this.hullGroup.add(roofMesh);

        // Alas de puente (Bridge wings)
        const wingsGeo = new THREE.BoxGeometry(B * 0.88, 1.4, 3.6);
        const wingsMesh = new THREE.Mesh(wingsGeo, this.superstructureMat);
        wingsMesh.position.set(0, bridgeY - 0.2, bridgeStartZ + 0.5);
        wingsMesh.castShadow = true;
        this.hullGroup.add(wingsMesh);

        // Remate superior de las alas
        const wingsTrimGeo = new THREE.BoxGeometry(B * 0.88 + 0.3, 0.25, 3.8);
        const wingsTrimMesh = new THREE.Mesh(wingsTrimGeo, deckTrimMat);
        wingsTrimMesh.position.set(0, bridgeY + 0.5 + 0.125, bridgeStartZ + 0.5);
        this.hullGroup.add(wingsTrimMesh);

        // Franja de ventanas de cristal azul
        const glassMat = new THREE.MeshStandardMaterial({
          color: 0x0284c7,
          roughness: 0.1,
          metalness: 0.8,
        });
        const glassGeo = new THREE.BoxGeometry(cfg.w * 0.92, 1.2, 0.3);
        const glassMesh = new THREE.Mesh(glassGeo, glassMat);
        glassMesh.position.set(0, bridgeY + 0.5, bridgeStartZ + cfg.l / 2 + 0.6);
        this.hullGroup.add(glassMesh);

        // Mástil radar sobre el techo
        const mastGeo = new THREE.CylinderGeometry(0.25, 0.35, 7, 8);
        const mastMat = new THREE.MeshStandardMaterial({ color: 0x475569 });
        const mastMesh = new THREE.Mesh(mastGeo, mastMat);
        mastMesh.position.set(0, currentDeckY + cfg.h + 3.5, bridgeStartZ);
        this.hullGroup.add(mastMesh);

        const radarBarGeo = new THREE.BoxGeometry(3.6, 0.4, 0.4);
        const radarBarMesh = new THREE.Mesh(radarBarGeo, this.superstructureMat);
        radarBarMesh.position.set(0, currentDeckY + cfg.h + 6.5, bridgeStartZ);
        this.hullGroup.add(radarBarMesh);
      }

      currentDeckY += cfg.h;
    }

    // Chimenea naval inclinada hacia popa
    const funnelGeo = new THREE.CylinderGeometry(2.0, 2.6, 9, 16);
    const funnelBaseColor = (profile && profile.funnel?.baseHex)
      ? parseNavalHexColor(THREE, profile.funnel.baseHex, 0x1e293b)
      : 0x1e293b;
    const funnelMat = new THREE.MeshStandardMaterial({ color: funnelBaseColor, roughness: 0.4 });
    const funnelMesh = new THREE.Mesh(funnelGeo, funnelMat);
    funnelMesh.rotation.x = -Math.PI * 0.08;
    funnelMesh.position.set(0, funnelAttachY + 4, bridgeStartZ - tierConfigs[0].l / 2 + 3);
    funnelMesh.castShadow = true;
    this.hullGroup.add(funnelMesh);

    // Bandas de la chimenea
    if (profile && profile.funnel) {
      const stripeHex = profile.funnel.stripeHex;
      const secStripeHex = profile.funnel.secondaryStripeHex;

      if (stripeHex !== null && stripeHex !== undefined && secStripeHex !== null && secStripeHex !== undefined) {
        // Dos bandas horizontales reales
        const band1Geo = new THREE.CylinderGeometry(2.20, 2.28, 1.2, 16);
        const band1Mat = new THREE.MeshStandardMaterial({ color: parseNavalHexColor(THREE, stripeHex, 0xea580c), roughness: 0.4 });
        const band1Mesh = new THREE.Mesh(band1Geo, band1Mat);
        band1Mesh.rotation.x = -Math.PI * 0.08;
        band1Mesh.position.set(0, funnelAttachY + 6.1, bridgeStartZ - tierConfigs[0].l / 2 + 3.55);
        this.hullGroup.add(band1Mesh);

        const band2Geo = new THREE.CylinderGeometry(2.32, 2.40, 1.2, 16);
        const band2Mat = new THREE.MeshStandardMaterial({ color: parseNavalHexColor(THREE, secStripeHex, 0xffffff), roughness: 0.4 });
        const band2Mesh = new THREE.Mesh(band2Geo, band2Mat);
        band2Mesh.rotation.x = -Math.PI * 0.08;
        band2Mesh.position.set(0, funnelAttachY + 4.3, bridgeStartZ - tierConfigs[0].l / 2 + 3.15);
        this.hullGroup.add(band2Mesh);
      } else if (stripeHex !== null && stripeHex !== undefined) {
        // Banda única principal
        const bandGeo = new THREE.CylinderGeometry(2.25, 2.35, 1.8, 16);
        const bandMat = new THREE.MeshStandardMaterial({ color: parseNavalHexColor(THREE, stripeHex, 0xea580c), roughness: 0.4 });
        const bandMesh = new THREE.Mesh(bandGeo, bandMat);
        bandMesh.rotation.x = -Math.PI * 0.08;
        bandMesh.position.set(0, funnelAttachY + 5.5, bridgeStartZ - tierConfigs[0].l / 2 + 3.4);
        this.hullGroup.add(bandMesh);
      } else if (secStripeHex !== null && secStripeHex !== undefined) {
        // Banda única secundaria
        const bandGeo = new THREE.CylinderGeometry(2.25, 2.35, 1.8, 16);
        const bandMat = new THREE.MeshStandardMaterial({ color: parseNavalHexColor(THREE, secStripeHex, 0xffffff), roughness: 0.4 });
        const bandMesh = new THREE.Mesh(bandGeo, bandMat);
        bandMesh.rotation.x = -Math.PI * 0.08;
        bandMesh.position.set(0, funnelAttachY + 5.5, bridgeStartZ - tierConfigs[0].l / 2 + 3.4);
        this.hullGroup.add(bandMesh);
      }
      // Si ambos stripeHex y secondaryStripeHex son null, no se dibuja ninguna banda
    } else {
      // Buque genérico TBN o sin visual_twin_profile: banda naranja corporativa por defecto
      const bandGeo = new THREE.CylinderGeometry(2.25, 2.35, 1.8, 16);
      const bandMat = new THREE.MeshStandardMaterial({ color: 0xea580c, roughness: 0.4 });
      const bandMesh = new THREE.Mesh(bandGeo, bandMat);
      bandMesh.rotation.x = -Math.PI * 0.08;
      bandMesh.position.set(0, funnelAttachY + 5.5, bridgeStartZ - tierConfigs[0].l / 2 + 3.4);
      this.hullGroup.add(bandMesh);
    }

    // 6. Escotillas sobre cubierta
    const holdsCount = holdsCountParam || (holds && holds.length) || 4;
    const cargoAreaL = L * 0.68;
    const holdL = cargoAreaL / holdsCount;
    const hatchW = B * 0.65;
    const hatchL = holdL * 0.72;
    const cargoStartZ = -cargoAreaL / 2 + 10;
    const wallThick = 0.35;
    const coamingH = 1.2;

    for (let i = 0; i < holdsCount; i++) {
      const holdNum = holdsCount - i;
      const hz = cargoStartZ + i * holdL + holdL / 2;

      // Brazolas huecas (4 paredes perimetrales finas sin taponar la boca)
      const foreWall = new THREE.Mesh(new THREE.BoxGeometry(hatchW + wallThick * 2, coamingH, wallThick), this.deckMat);
      foreWall.position.set(0, deckY + coamingH / 2, hz + hatchL / 2);
      this.hullGroup.add(foreWall);

      const aftWall = new THREE.Mesh(new THREE.BoxGeometry(hatchW + wallThick * 2, coamingH, wallThick), this.deckMat);
      aftWall.position.set(0, deckY + coamingH / 2, hz - hatchL / 2);
      this.hullGroup.add(aftWall);

      const portWall = new THREE.Mesh(new THREE.BoxGeometry(wallThick, coamingH, hatchL), this.deckMat);
      portWall.position.set(hatchW / 2, deckY + coamingH / 2, hz);
      this.hullGroup.add(portWall);

      const stbdWall = new THREE.Mesh(new THREE.BoxGeometry(wallThick, coamingH, hatchL), this.deckMat);
      stbdWall.position.set(-hatchW / 2, deckY + coamingH / 2, hz);
      this.hullGroup.add(stbdWall);

      // Tapa de escotilla
      const hatchCoverGeo = new THREE.BoxGeometry(hatchW, 0.8, hatchL);
      const hatchMesh = new THREE.Mesh(hatchCoverGeo, this.hatchMat);
      hatchMesh.position.set(0, deckY + 1.2, hz);
      hatchMesh.castShadow = true;
      hatchMesh.userData = { holdNumber: holdNum, defaultY: deckY + 1.2 };
      this.hatchMeshes.push(hatchMesh);
      this.hullGroup.add(hatchMesh);
    }
  }

  /**
   * Construye las grúas navales en azul acero (0x0284c7) situadas en babor o crujía
   * con las plumas orientadas ~40° hacia proa (+Z) y sin inclinación lateral (rotation.z = 0).
   */
  buildDeckCranes(THREE, L, B, D, draft, holdsCount, craneCount) {
    const halfB = B / 2;
    const deckY = D - draft;
    const cargoAreaL = L * 0.68;
    const holdL = cargoAreaL / holdsCount;
    const cargoStartZ = -cargoAreaL / 2 + 10;

    // Banda de babor (Port side = +X) si craneCount >= holdsCount, de lo contrario crujía (X = 0)
    const craneX = craneCount >= holdsCount ? halfB - 1.6 : 0;
    const craneSpacing = cargoAreaL / Math.max(1, craneCount);

    for (let c = 0; c < craneCount; c++) {
      const cz = cargoStartZ + (c + 0.5) * craneSpacing;

      // Pedestal cilíndrico
      const pedestalGeo = new THREE.CylinderGeometry(1.4, 1.6, 6, 16);
      const pedestalMesh = new THREE.Mesh(pedestalGeo, this.craneMat);
      pedestalMesh.position.set(craneX, deckY + 3, cz);
      pedestalMesh.castShadow = true;
      this.cranesGroup.add(pedestalMesh);

      // Cabina de maniobra
      const cabGeo = new THREE.BoxGeometry(2.4, 2.5, 3.2);
      const cabMesh = new THREE.Mesh(cabGeo, this.craneMat);
      cabMesh.position.set(craneX, deckY + 6.5, cz);
      cabMesh.castShadow = true;
      this.cranesGroup.add(cabMesh);

      // Pluma de la grúa orientada ~40° hacia proa (+Z) y rotation.z = 0
      const boomLength = 19;
      const boomGeo = new THREE.CylinderGeometry(0.32, 0.48, boomLength, 8);
      const boomMesh = new THREE.Mesh(boomGeo, this.craneMat);
      boomMesh.rotation.x = Math.PI * 0.22; // ~40° hacia proa
      boomMesh.rotation.z = 0; // Sin inclinación lateral
      const boomOffsetZ = Math.sin(Math.PI * 0.22) * (boomLength / 2);
      const boomOffsetY = Math.cos(Math.PI * 0.22) * (boomLength / 2);
      boomMesh.position.set(craneX, deckY + 6.5 + boomOffsetY, cz + boomOffsetZ);
      boomMesh.castShadow = true;
      this.cranesGroup.add(boomMesh);
    }
  }

  /**
   * Genera los bultos apilados en las bodegas con THREE.InstancedMesh para 60 FPS,
   * asignando count = instanceIndex para eliminar fantasmas en (0,0,0) y tope a 15000 instancias.
   * Aplica plancha de fondo de bodega (Tank Top) y colores alternos contrastados por tier.
   */
  buildInstancedCargo(THREE, stowageResult, L, B, D, draft, holdsCountParam) {
    const pkg = stowageResult?.package || {};
    const lengthM = pkg.lengthM || 1.0;
    const widthM = pkg.widthM || 1.0;
    const heightM = pkg.heightM || 1.3;

    const holds = Array.isArray(stowageResult?.holds) ? stowageResult.holds : [];
    const holdsCount = holdsCountParam || (holds && holds.length) || 4;
    const cargoAreaL = L * 0.68;
    const holdL = cargoAreaL / holdsCount;
    const deckY = D - draft;
    const tankTopY = -draft + 2.0;
    const cargoStartZ = -cargoAreaL / 2 + 10;

    let totalInstances = 0;
    holds.forEach((h) => {
      totalInstances += (h.realisticUnits || h.theoreticalUnits || 0);
    });

    if (totalInstances <= 0) return;

    // Plancha de fondo de bodega (Tank Top) aclarada para contraste e iluminación interior
    const tankTopGeo = new THREE.BoxGeometry(B * 0.76, 0.3, cargoAreaL);
    const tankTopMat = new THREE.MeshStandardMaterial({
      color: 0x64748b, // Pizarra naval aclarada para alto contraste
      roughness: 0.55,
      metalness: 0.2,
    });
    const tankTopMesh = new THREE.Mesh(tankTopGeo, tankTopMat);
    tankTopMesh.position.set(0, tankTopY - 0.15, cargoStartZ + cargoAreaL / 2);
    tankTopMesh.receiveShadow = true;
    this.hullGroup.add(tankTopMesh);

    // Renderizado de madera de estiba (dunnage) en fondo de bodega
    const dunnageMat = new THREE.MeshStandardMaterial({ color: 0x78350f, roughness: 0.75 });
    const dunnageBeamsGroup = new THREE.Group();
    holds.forEach((hold) => {
      const holdZCenter = cargoStartZ + (holdsCount - hold.holdNumber) * holdL + holdL / 2;
      for (let s = -holdL * 0.38; s <= holdL * 0.38; s += 2.2) {
        const beamGeo = new THREE.BoxGeometry(B * 0.70, 0.12, 0.28);
        const beamMesh = new THREE.Mesh(beamGeo, dunnageMat);
        beamMesh.position.set(0, tankTopY + 0.06, holdZCenter + s);
        dunnageBeamsGroup.add(beamMesh);
      }
    });
    this.hullGroup.add(dunnageBeamsGroup);

    // Tope de instancias visuales para garantizar 60 FPS
    const MAX_VISUAL_INSTANCES = 15000;
    const stride = totalInstances > MAX_VISUAL_INSTANCES
      ? Math.ceil(totalInstances / MAX_VISUAL_INSTANCES)
      : 1;

    // Colores contrastados y alternados por capa (tier) según visualArchetype3D
    const cargoNameLower = String(stowageResult?.cargoName || '').toLowerCase();
    const archetype = String(stowageResult?.visualArchetype3D || '').toLowerCase();
    let colorEvenHex = 0xf59e0b; // Ámbar vivo (capas pares)
    let colorOddHex = 0xb45309;  // Ámbar quemado (capas impares)

    const isMarble = archetype.includes('marble') || cargoNameLower.includes('marmol') || cargoNameLower.includes('mármol') || cargoNameLower.includes('stone') || cargoNameLower.includes('piedra');

    if (isMarble) {
      colorEvenHex = 0xf1f5f9; // Tono piedra claro / mármol blanco
      colorOddHex = 0xcbd5e1;  // Tono piedra medio con aristas visibles
    } else if (cargoNameLower.includes('bobina') || cargoNameLower.includes('acero') || cargoNameLower.includes('coil') || archetype.includes('steel')) {
      colorEvenHex = 0x475569; // Acero medio
      colorOddHex = 0x1e293b;  // Acero oscuro
    } else if (cargoNameLower.includes('personalizado') || cargoNameLower.includes('caja') || cargoNameLower.includes('box') || archetype.includes('crate')) {
      colorEvenHex = 0x0d9488; // Teal vivo
      colorOddHex = 0x115e59;  // Teal profundo
    }
    const colorEven = new THREE.Color(colorEvenHex);
    const colorOdd = new THREE.Color(colorOddHex);

    // Trincaje (lashing) en bodegas cuando la carga lo requiere (mármol, acero o heavy lift)
    if (isMarble || archetype.includes('steel') || cargoNameLower.includes('acero') || cargoNameLower.includes('bobina')) {
      const lashingMat = new THREE.LineBasicMaterial({ color: 0xd1d5db, linewidth: 2 });
      const lashingGroup = new THREE.Group();
      holds.forEach((hold) => {
        const holdZCenter = cargoStartZ + (holdsCount - hold.holdNumber) * holdL + holdL / 2;
        const tiers = hold.tiers || 1;
        const topY = tankTopY + tiers * heightM;
        for (let s = -holdL * 0.35; s <= holdL * 0.35; s += 3.5) {
          const points = [
            new THREE.Vector3(-B * 0.34, tankTopY, holdZCenter + s - 1.2),
            new THREE.Vector3(0, topY + 0.1, holdZCenter + s),
            new THREE.Vector3(B * 0.34, tankTopY, holdZCenter + s + 1.2),
          ];
          const lashingGeo = new THREE.BufferGeometry().setFromPoints(points);
          const line = new THREE.Line(lashingGeo, lashingMat);
          lashingGroup.add(line);
        }
      });
      this.hullGroup.add(lashingGroup);
    }

    const allocatedInstances = Math.min(totalInstances, MAX_VISUAL_INSTANCES + 500);
    // Bulto unitario con proporciones reales L x W x H
    const packageGeo = new THREE.BoxGeometry(widthM * 0.94, heightM * 0.94, lengthM * 0.94);
    this.cargoInstancedMesh = new THREE.InstancedMesh(packageGeo, this.cargoMat, allocatedInstances);
    this.cargoInstancedMesh.castShadow = true;
    this.cargoInstancedMesh.receiveShadow = true;

    const dummy = new THREE.Object3D();
    let instanceIndex = 0;

    holds.forEach((hold) => {
      const holdZCenter = cargoStartZ + (holdsCount - hold.holdNumber) * holdL + holdL / 2;
      const holdUnits = hold.realisticUnits || hold.theoreticalUnits || 0;
      const tiers = hold.tiers || 1;
      const isH1 = hold.isBowHold;

      const unitsAlongL = Math.max(1, Math.floor(holdL * 0.85 / lengthM));
      let unitsAlongB = Math.max(1, Math.floor(B * 0.75 / widthM));
      if (isH1) unitsAlongB = Math.max(1, Math.floor(unitsAlongB * 0.8));

      let unitsPlacedInHold = 0;

      for (let t = 0; t < tiers && unitsPlacedInHold < holdUnits && instanceIndex < allocatedInstances; t++) {
        const py = tankTopY + t * heightM + heightM / 2;
        const tierColor = (t % 2 === 0) ? colorEven : colorOdd;

        for (let row = 0; row < unitsAlongB && unitsPlacedInHold < holdUnits && instanceIndex < allocatedInstances; row++) {
          const px = -((unitsAlongB - 1) * widthM) / 2 + row * widthM;

          for (let col = 0; col < unitsAlongL && unitsPlacedInHold < holdUnits && instanceIndex < allocatedInstances; col += stride) {
            // En H1, afinamiento progresivo en proa (reducir esquinas delanteras)
            if (isH1 && col > unitsAlongL * 0.65 && (row === 0 || row === unitsAlongB - 1)) {
              unitsPlacedInHold += stride;
              continue;
            }

            const pz = holdZCenter - ((unitsAlongL - 1) * lengthM) / 2 + col * lengthM;
            dummy.position.set(px, py, pz);
            dummy.updateMatrix();
            this.cargoInstancedMesh.setMatrixAt(instanceIndex, dummy.matrix);
            this.cargoInstancedMesh.setColorAt(instanceIndex, tierColor);
            instanceIndex++;
            unitsPlacedInHold += stride;
          }
        }
      }
    });

    // Asignación obligatoria de count = instanceIndex para eliminar fantasmas en (0,0,0)
    this.cargoInstancedMesh.count = instanceIndex;
    this.cargoInstancedMesh.instanceMatrix.needsUpdate = true;
    if (this.cargoInstancedMesh.instanceColor) {
      this.cargoInstancedMesh.instanceColor.needsUpdate = true;
    }
    this.scene.add(this.cargoInstancedMesh);
  }

  /**
   * Construye el volumen continuo de carga a granel o cemento neumático en las bodegas/silos
   * Alineado longitudinalmente a lo largo de la eslora (eje Z), centrado exactamente bajo cada escotilla (X = 0),
   * con ancho en X que nunca supera la manga útil interior (<= beam * 0.80),
   * longitud en Z contenida dentro de la zona de bodegas y cota vertical Y que reposa sobre el tanktop
   * sin atravesar la cubierta ni el fondo del casco.
   */
  buildBulkCargo(THREE, stowageResult, L, B, D, draft, holdsCountParam, classification) {
    if (this.cargoInstancedMesh) {
      this.scene.remove(this.cargoInstancedMesh);
      this.cargoInstancedMesh = null;
    }
    if (this.bulkCargoGroup) {
      this.scene.remove(this.bulkCargoGroup);
    }
    this.bulkCargoGroup = new THREE.Group();

    const isCement = classification?.mode === 'cement_carrier'
      || classification?.isCementCarrier
      || Boolean(stowageResult?.isCementCarrier)
      || this.visualTwinProfile?.archetype === 'cement_carrier_pneumatic';
    const holds = Array.isArray(stowageResult?.holds) ? stowageResult.holds : [];
    const holdsCount = Math.max(1, holdsCountParam || (holds && holds.length) || 2);

    const cargoAreaL = L * 0.68;
    const holdL = cargoAreaL / holdsCount;
    const cargoStartZ = -cargoAreaL / 2 + 10;
    const deckY = D - draft;
    const tankTopY = -draft + 2.0;

    // Plancha de fondo de bodega (Tank Top) para soporte visual de la carga
    const tankTopGeo = new THREE.BoxGeometry(Math.min(B * 0.80, B * 0.76), 0.3, cargoAreaL);
    const tankTopMat = new THREE.MeshStandardMaterial({
      color: 0x64748b, // Pizarra naval aclarada para alto contraste
      roughness: 0.55,
      metalness: 0.2,
    });
    const tankTopMesh = new THREE.Mesh(tankTopGeo, tankTopMat);
    tankTopMesh.position.set(0, tankTopY - 0.15, cargoStartZ + cargoAreaL / 2);
    tankTopMesh.receiveShadow = true;
    this.bulkCargoGroup.add(tankTopMesh);

    // Mamparos transversales (bulkheads) delimitadores de bodegas
    const holdDepth = Math.max(3.0, deckY - tankTopY);
    const bulkheadMat = new THREE.MeshStandardMaterial({
      color: 0x475569,
      roughness: 0.6,
      metalness: 0.25,
    });
    const bulkheadW = Math.min(B * 0.80, B * 0.76);
    const endBulkheadGeo = new THREE.BoxGeometry(bulkheadW, holdDepth, 0.4);

    // Mamparos de popa y proa de la zona de bodegas
    const aftBulkhead = new THREE.Mesh(endBulkheadGeo, bulkheadMat);
    aftBulkhead.position.set(0, tankTopY + holdDepth / 2, cargoStartZ);
    this.bulkCargoGroup.add(aftBulkhead);

    const fwdBulkhead = new THREE.Mesh(endBulkheadGeo, bulkheadMat);
    fwdBulkhead.position.set(0, tankTopY + holdDepth / 2, cargoStartZ + cargoAreaL);
    this.bulkCargoGroup.add(fwdBulkhead);

    // Mamparos intermedios entre bodegas consecutivas
    for (let k = 1; k < holdsCount; k++) {
      const midBulkhead = new THREE.Mesh(endBulkheadGeo, bulkheadMat);
      midBulkhead.position.set(0, tankTopY + holdDepth / 2, cargoStartZ + k * holdL);
      this.bulkCargoGroup.add(midBulkhead);
    }

    // Límites geométricos: ancho en X <= B * 0.80, eslora en Z contenida en cada bodega
    const cargoW = Math.min(B * 0.80, Math.max(4.0, B * 0.76));
    const cargoL = Math.max(4.0, holdL * 0.88);

    // Cota vertical Y: reposa sobre tankTopY y no penetra la cubierta (deckY)
    const maxCargoHeight = Math.max(1.0, holdDepth - 0.35);
    const defaultFillRatio = Math.min(1.0, Math.max(0.15, (stowageResult?.fillPercentage || 77) / 100));
    const cargoColorHex = isCement
      ? 0x94A3B8
      : (classification?.cargoColor ? parseInt(classification.cargoColor.replace('#', '0x'), 16) : 0x64748B);

    const bulkMaterial = new THREE.MeshStandardMaterial({
      color: cargoColorHex,
      roughness: 0.85,
      metalness: 0.05,
    });

    for (let i = 0; i < holdsCount; i++) {
      const holdNum = holdsCount - i;
      const matchingHold = holds.find((h) => h.holdNumber === holdNum) || holds[i];
      const holdFillRatio = matchingHold?.fillPercentage
        ? Math.min(1.0, Math.max(0.15, matchingHold.fillPercentage / 100))
        : defaultFillRatio;

      const cargoH = Math.max(1.2, Math.min(maxCargoHeight, holdDepth * holdFillRatio));
      const holdCenterZ = cargoStartZ + i * holdL + holdL / 2;
      const holdCenterX = 0;
      const holdCenterY = tankTopY + cargoH / 2;

      if (isCement) {
        // Silo horizontal continuo y nivel plano de cemento gris
        // BoxGeometry(widthX, heightY, depthZ) -> X=cargoW, Y=cargoH, Z=cargoL
        const siloGeo = new THREE.BoxGeometry(cargoW, cargoH, cargoL);
        const siloMesh = new THREE.Mesh(siloGeo, bulkMaterial);
        siloMesh.position.set(holdCenterX, holdCenterY, holdCenterZ);
        siloMesh.rotation.set(0, 0, 0);
        siloMesh.castShadow = true;
        siloMesh.receiveShadow = true;
        this.bulkCargoGroup.add(siloMesh);
      } else {
        // Granel convencional con ligero talud natural (angle of repose)
        const baseH = cargoH * 0.72;
        const moundH = cargoH * 0.28;

        const baseGeo = new THREE.BoxGeometry(cargoW, baseH, cargoL);
        const baseMesh = new THREE.Mesh(baseGeo, bulkMaterial);
        baseMesh.position.set(holdCenterX, tankTopY + baseH / 2, holdCenterZ);
        baseMesh.rotation.set(0, 0, 0);
        baseMesh.castShadow = true;
        baseMesh.receiveShadow = true;
        this.bulkCargoGroup.add(baseMesh);

        const radius = Math.min(cargoW, cargoL) * 0.44;
        const moundGeo = new THREE.ConeGeometry(radius, moundH, 16);
        const moundMesh = new THREE.Mesh(moundGeo, bulkMaterial);
        moundMesh.position.set(holdCenterX, tankTopY + baseH + moundH / 2, holdCenterZ);
        moundMesh.scale.set(cargoW / (radius * 2), 1, cargoL / (radius * 2));
        moundMesh.rotation.set(0, 0, 0);
        moundMesh.castShadow = true;
        moundMesh.receiveShadow = true;
        this.bulkCargoGroup.add(moundMesh);
      }
    }

    // En Cement Carrier, añadir tuberías neumáticas y colector de cubierta longitudinal (eje Z)
    if (isCement) {
      this.buildPneumaticPipesAndNozzles(THREE, L, B, D, draft, holdsCount, this.bulkCargoGroup);
    }

    this.scene.add(this.bulkCargoGroup);
  }

  /**
   * Construye las tuberías neumáticas longitudinales y bocas circulares de carga en cubierta para Cement Carrier
   */
  buildPneumaticPipesAndNozzles(THREE, L, B, D, draft, holdsCount, targetGroup) {
    if (!targetGroup) return;
    const cargoAreaL = L * 0.68;
    const holdL = cargoAreaL / holdsCount;
    const cargoStartZ = -cargoAreaL / 2 + 10;
    const deckY = D - draft;
    const coamingH = 1.2;

    const pipeLen = cargoAreaL * 0.95;
    const pipeGeo = new THREE.CylinderGeometry(0.45, 0.45, pipeLen, 16);
    const pipeMat = new THREE.MeshStandardMaterial({ color: 0x475569, metalness: 0.6, roughness: 0.3 });
    const pipeMesh = new THREE.Mesh(pipeGeo, pipeMat);
    // Rotación en X para orientar el cilindro a lo largo de la eslora (eje Z)
    pipeMesh.rotation.x = Math.PI / 2;
    pipeMesh.position.set(0, deckY + coamingH + 0.45, cargoStartZ + cargoAreaL / 2);
    targetGroup.add(pipeMesh);

    // Bocas circulares de carga neumática sobre cada escotilla/bodega a lo largo de la eslora (eje Z)
    for (let i = 0; i < holdsCount; i++) {
      const holdCenterZ = cargoStartZ + i * holdL + holdL / 2;
      const nozzleGeo = new THREE.CylinderGeometry(1.1, 1.1, 0.9, 16);
      const nozzleMat = new THREE.MeshStandardMaterial({ color: 0x334155, metalness: 0.7, roughness: 0.2 });
      const nozzle = new THREE.Mesh(nozzleGeo, nozzleMat);
      nozzle.position.set(0, deckY + coamingH + 0.25, holdCenterZ);
      targetGroup.add(nozzle);
    }
  }

  /**
   * Construye el cargamento para modo Project Cargo / Vehículos:
   * piezas individuales con dimensiones reales (length_m, width_m, height_m),
   * soporte para zonas under_deck, tweendeck y on_deck,
   * y colores por categoría: heavy_lift (#ea580c), vehicle (#2563eb), crate (#0d9488), steel (#475569).
   */
  buildProjectCargo(THREE, stowageResult, L, B, D, draft, holdsCountParam) {
    this.projectCargoGroup = new THREE.Group();

    const placedItems = Array.isArray(stowageResult?.placed_items) ? stowageResult.placed_items : [];
    const v = stowageResult?.vessel || stowageResult?.vesselSpecs || {};
    const holds = Array.isArray(stowageResult?.holds) ? stowageResult.holds : [];
    const geom = stowageResult?.geometry || {};
    const holdsCount = holdsCountParam || (holds && holds.length) || Number(v.holds_count || v.holdsCount || geom.holdsCount || 4);
    const cargoAreaL = L * 0.68;
    const holdL = cargoAreaL / holdsCount;
    const deckY = D - draft;
    const tankTopY = -draft + 2.0;
    const cargoStartZ = -cargoAreaL / 2 + 10;

    // Plancha de fondo de bodega (Tank Top) aclarada
    const tankTopGeo = new THREE.BoxGeometry(B * 0.76, 0.3, cargoAreaL);
    const tankTopMat = new THREE.MeshStandardMaterial({
      color: 0x64748b,
      roughness: 0.55,
      metalness: 0.2,
    });
    const tankTopMesh = new THREE.Mesh(tankTopGeo, tankTopMat);
    tankTopMesh.position.set(0, tankTopY - 0.15, cargoStartZ + cargoAreaL / 2);
    tankTopMesh.receiveShadow = true;
    this.hullGroup.add(tankTopMesh);

    if (placedItems.length === 0) {
      this.scene.add(this.projectCargoGroup);
      return;
    }

    // Planchas translúcidas sutiles de entrepuente si hay carga en tweendeck
    const hasTweendeckCargo = placedItems.some((it) => (it.zone || '').toLowerCase() === 'tweendeck');
    const tweendeckY = tankTopY + (deckY - tankTopY) * 0.52;
    if (hasTweendeckCargo) {
      const tweendeckGeo = new THREE.BoxGeometry(B * 0.74, 0.2, cargoAreaL);
      const tweendeckMat = new THREE.MeshStandardMaterial({
        color: 0x94a3b8,
        transparent: true,
        opacity: 0.42,
        roughness: 0.6,
        metalness: 0.15,
      });
      const tweendeckMesh = new THREE.Mesh(tweendeckGeo, tweendeckMat);
      tweendeckMesh.position.set(0, tweendeckY - 0.1, cargoStartZ + cargoAreaL / 2);
      tweendeckMesh.receiveShadow = true;
      this.projectCargoGroup.add(tweendeckMesh);
    }

    // Materiales por categoría
    const heavyLiftMat = new THREE.MeshStandardMaterial({ color: 0xea580c, roughness: 0.45, metalness: 0.2 });
    const vehicleMat = new THREE.MeshStandardMaterial({ color: 0x2563eb, roughness: 0.4, metalness: 0.3 });
    const crateMat = new THREE.MeshStandardMaterial({ color: 0x0d9488, roughness: 0.55, metalness: 0.1 });
    const steelMat = new THREE.MeshStandardMaterial({ color: 0x475569, roughness: 0.35, metalness: 0.5 });
    const dunnageMat = new THREE.MeshStandardMaterial({ color: 0x78350f, roughness: 0.7 });
    const glassMat = new THREE.MeshStandardMaterial({ color: 0x38bdf8, roughness: 0.1, metalness: 0.8 });
    const tireMat = new THREE.MeshStandardMaterial({ color: 0x0f172a, roughness: 0.85 });

    placedItems.forEach((item) => {
      const cat = (item.category || 'crate').toLowerCase();
      const zone = (item.zone || 'under_deck').toLowerCase();
      const holdNum = item.hold_number || 1;

      // Dimensiones reales
      const len = Math.max(1.0, Number(item.length_m || item.length || 2.0));
      const wid = Math.max(1.0, Number(item.width_m || item.width || 2.0));
      const hgt = Math.max(1.0, Number(item.height_m || item.height || 2.0));

      const holdZCenter = cargoStartZ + (holdsCount - holdNum) * holdL + holdL / 2;
      const usableL = holdL * 0.82;
      const usableB = B * 0.72;

      const x_pct = Number(item.x_pct ?? 0.1);
      const y_pct = Number(item.y_pct ?? 0.1);

      // Eje +Z longitudinal de su bodega y eje X transversal en manga
      const pz = holdZCenter - usableL / 2 + Math.min(x_pct * usableL, Math.max(0, usableL - len)) + len / 2;
      const px = -usableB / 2 + Math.min(y_pct * usableB, Math.max(0, usableB - wid)) + wid / 2;

      let py = tankTopY + hgt / 2;
      if (zone === 'on_deck') {
        py = (deckY + 1.65) + hgt / 2;
      } else if (zone === 'tweendeck') {
        py = (tankTopY + (deckY - tankTopY) * 0.52) + hgt / 2;
      } else {
        py = tankTopY + hgt / 2;
      }

      if (cat === 'vehicle') {
        // Vehículo: carrocería + cabina simplificada + ruedas
        const vehGroup = new THREE.Group();
        const trailerH = hgt * 0.65;
        const bodyGeo = new THREE.BoxGeometry(wid, trailerH, len);
        const bodyMesh = new THREE.Mesh(bodyGeo, vehicleMat);
        bodyMesh.position.set(0, -hgt / 2 + trailerH / 2, 0);
        bodyMesh.castShadow = true;
        bodyMesh.receiveShadow = true;
        vehGroup.add(bodyMesh);

        // Cabina
        const cabL = Math.max(1.2, len * 0.28);
        const cabH = hgt * 0.35;
        const cabGeo = new THREE.BoxGeometry(wid * 0.95, cabH, cabL);
        const cabMesh = new THREE.Mesh(cabGeo, vehicleMat);
        cabMesh.position.set(0, -hgt / 2 + trailerH + cabH / 2, len / 2 - cabL / 2);
        cabMesh.castShadow = true;
        vehGroup.add(cabMesh);

        // Parabrisas
        const windshieldGeo = new THREE.BoxGeometry(wid * 0.88, cabH * 0.65, 0.15);
        const windshieldMesh = new THREE.Mesh(windshieldGeo, glassMat);
        windshieldMesh.position.set(0, -hgt / 2 + trailerH + cabH * 0.6, len / 2 + 0.08);
        vehGroup.add(windshieldMesh);

        // Ruedas simplificadas
        const wheelR = Math.min(0.7, hgt * 0.22);
        const wheelW = 0.4;
        const wheelGeo = new THREE.CylinderGeometry(wheelR, wheelR, wheelW, 12);
        wheelGeo.rotateZ(Math.PI / 2);

        [-len * 0.35, 0, len * 0.35].forEach((wz) => {
          const wLeft = new THREE.Mesh(wheelGeo, tireMat);
          wLeft.position.set(-wid / 2, -hgt / 2 + wheelR * 0.6, wz);
          vehGroup.add(wLeft);

          const wRight = new THREE.Mesh(wheelGeo, tireMat);
          wRight.position.set(wid / 2, -hgt / 2 + wheelR * 0.6, wz);
          vehGroup.add(wRight);
        });

        vehGroup.position.set(px, py, pz);
        this.projectCargoGroup.add(vehGroup);
      } else if (cat === 'heavy_lift') {
        // Heavy Lift: base de madera (dunnage) + cuerpo naranja sólido
        const hlGroup = new THREE.Group();

        // Base de madera dunnage
        const dunnageH = 0.35;
        const dunnageGeo = new THREE.BoxGeometry(wid + 0.5, dunnageH, len + 0.5);
        const dunnageMesh = new THREE.Mesh(dunnageGeo, dunnageMat);
        dunnageMesh.position.set(0, -hgt / 2 + dunnageH / 2, 0);
        dunnageMesh.receiveShadow = true;
        hlGroup.add(dunnageMesh);

        // Cuerpo naranja
        const bodyH = hgt - dunnageH;
        const bodyGeo = new THREE.BoxGeometry(wid, bodyH, len);
        const bodyMesh = new THREE.Mesh(bodyGeo, heavyLiftMat);
        bodyMesh.position.set(0, -hgt / 2 + dunnageH + bodyH / 2, 0);
        bodyMesh.castShadow = true;
        bodyMesh.receiveShadow = true;
        hlGroup.add(bodyMesh);

        hlGroup.position.set(px, py, pz);
        this.projectCargoGroup.add(hlGroup);
      } else if (cat === 'steel') {
        const mesh = new THREE.Mesh(new THREE.BoxGeometry(wid, hgt, len), steelMat);
        mesh.position.set(px, py, pz);
        mesh.castShadow = true;
        mesh.receiveShadow = true;
        this.projectCargoGroup.add(mesh);
      } else {
        // crate
        const mesh = new THREE.Mesh(new THREE.BoxGeometry(wid, hgt, len), crateMat);
        mesh.position.set(px, py, pz);
        mesh.castShadow = true;
        mesh.receiveShadow = true;
        this.projectCargoGroup.add(mesh);
      }
    });

    this.scene.add(this.projectCargoGroup);
  }

  /**
   * Alterna entre escotillas abiertas (casco translúcido) y cerradas (sólido)
   * - Abiertas: Tapas al 0.04 (opacity: 0.04, depthWrite: false). Deck al 0.08, Casco al 0.22.
   *   Despeja el plano del mar (baja a -draft - 1.5 y opacidad 0.15) para que no tape la carga sumergida.
   * - Cerradas: Tapas, deck y casco a opacidad 1.0 (sólido). Restaura el mar a Y=0 y opacidad 0.55.
   */
  toggleHatches() {
    this.hatchesOpen = !this.hatchesOpen;

    if (this.hatchesOpen) {
      this.hatchMeshes.forEach((mesh) => {
        mesh.material.transparent = true;
        mesh.material.opacity = 0.04;
        mesh.material.depthWrite = false;
        mesh.material.needsUpdate = true;
      });

      if (this.deckMat) {
        this.deckMat.transparent = true;
        this.deckMat.opacity = 0.08;
        this.deckMat.depthWrite = false;
        this.deckMat.needsUpdate = true;
      }
      if (this.vivaMat) {
        this.vivaMat.transparent = true;
        this.vivaMat.opacity = 0.22;
        this.vivaMat.depthWrite = false;
        this.vivaMat.needsUpdate = true;
      }
      if (this.muertaMat) {
        this.muertaMat.transparent = true;
        this.muertaMat.opacity = 0.22;
        this.muertaMat.depthWrite = false;
        this.muertaMat.needsUpdate = true;
      }

      // Quitar el velo del mar sobre las bodegas
      if (this.seaMesh) {
        this.seaMesh.position.y = -(this.vesselDimensions?.draft || 9.5) - 1.5;
      }
      if (this.seaMat) {
        this.seaMat.opacity = 0.15;
        this.seaMat.depthWrite = false;
        this.seaMat.needsUpdate = true;
      }
    } else {
      this.hatchMeshes.forEach((mesh) => {
        mesh.material.transparent = false;
        mesh.material.opacity = 1.0;
        mesh.material.depthWrite = true;
        mesh.material.needsUpdate = true;
      });

      if (this.deckMat) {
        this.deckMat.transparent = false;
        this.deckMat.opacity = 1.0;
        this.deckMat.depthWrite = true;
        this.deckMat.needsUpdate = true;
      }
      if (this.vivaMat) {
        this.vivaMat.transparent = false;
        this.vivaMat.opacity = 1.0;
        this.vivaMat.depthWrite = true;
        this.vivaMat.needsUpdate = true;
      }
      if (this.muertaMat) {
        this.muertaMat.transparent = false;
        this.muertaMat.opacity = 1.0;
        this.muertaMat.depthWrite = true;
        this.muertaMat.needsUpdate = true;
      }

      // Restaurar superficie del mar
      if (this.seaMesh) {
        this.seaMesh.position.y = 0;
      }
      if (this.seaMat) {
        this.seaMat.opacity = 0.55;
        this.seaMat.depthWrite = true;
        this.seaMat.needsUpdate = true;
      }
    }

    return this.hatchesOpen;
  }

  /**
   * Calcula el tamaño real de la escena (boundingBox y boundingSphere del buque cargado, con radio R),
   * fija minDistance seguro (detalle de cubierta/bodega sin atravesar estructura ni camiones),
   * fija maxDistance razonable para que el buque nunca desaparezca en el horizonte, y
   * calibra camera.near y camera.far ejecutando updateProjectionMatrix() para evitar recortes (clipping).
   */
  updateCameraLimitsAndBounds() {
    const THREE = this.THREE || window.THREE;
    if (!THREE || !this.camera) return;

    const L = this.vesselDimensions?.length || 180;
    const B = this.vesselDimensions?.beam || 28;
    const D = this.vesselDimensions?.depth || 15;

    // Calcular tamaño real de la escena del buque cargado
    let R = 0;
    const box = new THREE.Box3();
    let hasObjects = false;

    if (this.hullGroup && this.hullGroup.children.length > 0) {
      box.expandByObject(this.hullGroup);
      hasObjects = true;
    }
    if (this.bulkCargoGroup && this.bulkCargoGroup.children.length > 0) {
      box.expandByObject(this.bulkCargoGroup);
      hasObjects = true;
    }
    if (this.cargoInstancedMesh) {
      box.expandByObject(this.cargoInstancedMesh);
      hasObjects = true;
    }
    if (this.projectCargoGroup && this.projectCargoGroup.children.length > 0) {
      box.expandByObject(this.projectCargoGroup);
      hasObjects = true;
    }
    if (this.cranesGroup && this.cranesGroup.children.length > 0) {
      box.expandByObject(this.cranesGroup);
      hasObjects = true;
    }

    if (hasObjects && !box.isEmpty()) {
      const sphere = new THREE.Sphere();
      box.getBoundingSphere(sphere);
      R = sphere.radius;
    }

    // Fallback geométrico naval según dimensiones principales si R no es representativo
    if (!R || isNaN(R) || R < 10) {
      R = Math.hypot(L / 2, B / 2, D);
    }
    this.boundingRadius = R;

    // Fija minDistance seguro (Math.max(R * 0.18, 6)) para acercarse a cubierta/bodega sin clipping
    this.minDistance = Math.max(R * 0.18, 6);

    // Fija maxDistance razonable (R * 3.8) para no perder el buque en el horizonte
    this.maxDistance = R * 3.8;

    // Ajusta camera.near y camera.far evitando recortes al acercarse a los vehículos/bultos
    this.camera.near = Math.max(0.2, R * 0.005);
    this.camera.far = Math.max(2000, R * 20);
    this.camera.updateProjectionMatrix();

    if (this.controls) {
      this.controls.minDistance = this.minDistance;
      this.controls.maxDistance = this.maxDistance;
    }

    if (typeof this.targetDistance === 'number') {
      this.targetDistance = Math.max(this.minDistance, Math.min(this.maxDistance, this.targetDistance));
    }
    if (typeof this.currentDistance === 'number') {
      this.currentDistance = Math.max(this.minDistance, Math.min(this.maxDistance, this.currentDistance));
    }
  }

  /**
   * Ajusta la posición de cámara según el ángulo seleccionado (3D Libre, Perfil, Planta, Popa, Proa)
   * y sincroniza de forma inmediata targetDistance y currentDistance al valor de la vista elegida.
   * @param {'profile'|'threeQuarter'|'top'|'stern'|'bow'|'3d_libre'|'3D Libre'|string} preset
   */
  setViewPreset(preset = 'threeQuarter') {
    if (!this.camera || !this.controls) return;
    const L = this.vesselDimensions.length;

    const p = String(preset || '').trim().toLowerCase();

    switch (p) {
      case 'profile':
      case 'perfil':
        this.camera.position.set(L * 0.95, 12, 0);
        this.controls.target.set(0, 5, 0);
        break;
      case 'top':
      case 'planta':
        this.camera.position.set(0.01, L * 1.1, 0);
        this.controls.target.set(0, 0, 0);
        break;
      case 'stern':
      case 'popa':
        this.camera.position.set(0, L * 0.25, -L * 0.95);
        this.controls.target.set(0, 5, 0);
        break;
      case 'bow':
      case 'proa':
        this.camera.position.set(0, L * 0.25, L * 0.95);
        this.controls.target.set(0, 5, 0);
        break;
      case 'threequarter':
      case '3d libre':
      case '3d_libre':
      case '3dlibre':
      case 'free':
      case 'libre':
      default:
        this.camera.position.set(L * 0.65, L * 0.45, L * 0.65);
        this.controls.target.set(0, 5, 0);
        break;
    }

    const dist = this.camera.position.distanceTo(this.controls.target);
    this.targetDistance = Math.max(this.minDistance, Math.min(this.maxDistance, dist));
    this.currentDistance = this.targetDistance;

    const offset = this.camera.position.clone().sub(this.controls.target);
    if (offset.length() > 0.0001) {
      offset.setLength(this.targetDistance);
      this.camera.position.copy(this.controls.target).add(offset);
    }

    this.controls.update();
  }

  onWindowResize() {
    if (!this.container || !this.renderer || !this.camera) return;
    const width = this.container.clientWidth;
    const height = this.container.clientHeight;
    this.camera.aspect = width / height;
    this.camera.updateProjectionMatrix();
    this.renderer.setSize(width, height);
  }

  animate() {
    this.animationFrameId = requestAnimationFrame(() => this.animate());

    if (this.controls) {
      this.controls.update();
    }

    if (this.camera) {
      const THREE = this.THREE || window.THREE;
      const target = this.controls?.target || (THREE ? new THREE.Vector3(0, 5, 0) : null);

      if (target && typeof this.targetDistance === 'number' && typeof this.currentDistance === 'number') {
        const diff = this.targetDistance - this.currentDistance;
        if (Math.abs(diff) > 0.001) {
          // Interpola suavemente en cada frame (lerp)
          this.currentDistance += diff * 0.14;
          this.currentDistance = Math.max(this.minDistance, Math.min(this.maxDistance, this.currentDistance));

          const offset = this.camera.position.clone().sub(target);
          const currentLen = offset.length();
          if (currentLen > 0.0001) {
            offset.setLength(this.currentDistance);
            this.camera.position.copy(target).add(offset);
          }
        } else {
          // Mantener sincronizada la distancia real cuando no hay interpolación activa
          const actualDist = this.camera.position.distanceTo(target);
          this.currentDistance = actualDist;
          this.targetDistance = actualDist;
        }
      }
    }

    if (this.renderer && this.scene && this.camera) {
      this.renderer.render(this.scene, this.camera);
    }
  }

  /**
   * Renderiza el HUD técnico plegable en esquina inferior izquierda
   */
  renderTechnicalHud(stowageResult) {
    if (!this.container || typeof document === 'undefined') return;

    let hudEl = this.container.querySelector('#vessel-3d-hud');
    if (!hudEl) {
      hudEl = document.createElement('div');
      hudEl.id = 'vessel-3d-hud';
      hudEl.className = 'absolute bottom-3 left-3 z-20 max-w-[320px] select-none font-sans';
      this.container.style.position = 'relative';
      this.container.appendChild(hudEl);
    }

    const v = stowageResult?.vessel || stowageResult?.vesselSpecs || {};
    const pkg = stowageResult?.package || {};
    const geom = stowageResult?.geometry || {};
    const holds = Array.isArray(stowageResult?.holds) ? stowageResult.holds : [];

    const vesselName = v.vessel_name || v.name || 'Buque Genérico TBN';
    const imo = v.imo_number || v.imo || '-';
    const dwt = Number(v.dwt || 0);

    const cargoName = stowageResult?.cargoName || pkg.cargoName || 'Carga Homogénea';
    const isVerified = stowageResult?.sourceMode === 'PACKING_LIST_VERIFIED' || stowageResult?.origin === 'PACKING_LIST_VERIFIED';
    const originLabel = isVerified ? 'Verificado · Packing List' : 'Estimado IA';

    const isBulk = Boolean(stowageResult?.isBulk || stowageResult?.mode === 'bulk' || v.is_cement_carrier || v.isCementCarrier || /cement|pneumatic/i.test(`${v.vessel_name || ''} ${v.vessel_type || ''} ${v.specialty || ''}`));
    const classification = classifyCargoAndVesselMode({
      cargoProduct: cargoName,
      commodity: cargoName,
      vesselName,
      vesselType: v.vessel_type || v.type || v.vesselType || '',
      vessel_type: v.vessel_type || v.type || v.vesselType || '',
      specialty: v.specialty || v.vesselSpecialty || v.vessel_specialty || '',
      isCementCarrier: v.is_cement_carrier || v.isCementCarrier || /cement|pneumatic/i.test(`${vesselName} ${v.vessel_type || ''} ${v.specialty || ''}`),
      is_cement_carrier: v.is_cement_carrier || v.isCementCarrier || /cement|pneumatic/i.test(`${vesselName} ${v.vessel_type || ''} ${v.specialty || ''}`),
      manualCargoMode: stowageResult?.cargoMode
    });

    const lengthM = Number(pkg.lengthM || pkg.length || 1.0).toFixed(2);
    const widthM = Number(pkg.widthM || pkg.width || 1.0).toFixed(2);
    const heightM = Number(pkg.heightM || pkg.height || 1.3).toFixed(2);
    const unitWeightMT = Number(pkg.weightMT || pkg.unitWeightMT || pkg.unitWeight || 1.5).toFixed(2);
    const tiers = stowageResult?.tiers || (holds[0]?.tiers) || 1;

    // Presión Tank Top
    const ttPressure = Number(stowageResult?.results?.tankTopPressureTonM2 || stowageResult?.tankTopPressureMTM2 || stowageResult?.tankTopPressure || (unitWeightMT * tiers / (Math.max(0.1, lengthM * widthM)))).toFixed(2);
    const ttLimit = Number(geom.tankTopStrengthTonsM2 || v.tank_top_strength_t_m2 || 20.0).toFixed(2);
    const isOverPressure = Number(ttPressure) > Number(ttLimit);

    const sfVal = Number(stowageResult?.stowageFactor || stowageResult?.stowageFactors?.netSF || classification.defaultSF || 0.77).toFixed(3);
    const volVal = Number(stowageResult?.volRequerido || stowageResult?.results?.totalVolumeM3 || (Number(stowageResult?.targetCargoMT || 8000) * Number(sfVal))).toLocaleString('es-ES');
    const fillVal = Number(stowageResult?.fillPercentage || 77.0).toFixed(1);

    const bulkFieldsHtml = `
      <div class="flex items-center justify-between gap-2">
        <span class="text-slate-600 text-[10px]">Perfil:</span>
        <span class="text-indigo-900 bg-indigo-50 px-1 py-0.5 rounded border border-indigo-200 font-bold text-[10px]">${classification.badgeLabel}</span>
      </div>
      <div class="flex items-center justify-between gap-2">
        <span class="text-slate-600 text-[10px]">Factor Estiba (SF):</span>
        <span class="text-slate-900 font-bold text-[10px]">${sfVal} m³/MT</span>
      </div>
      <div class="flex items-center justify-between gap-2">
        <span class="text-slate-600 text-[10px]">Volumen:</span>
        <span class="text-slate-900 font-bold text-[10px]">${volVal} m³</span>
      </div>
      <div class="flex items-center justify-between gap-2">
        <span class="text-slate-600 text-[10px]">Llenado:</span>
        <span class="text-slate-900 font-bold text-[10px]">${fillVal}%</span>
      </div>
    `;

    const unitizedFieldsHtml = `
      <div class="flex items-center justify-between gap-2">
        <span class="text-slate-600 text-[10px]">Cotas y peso:</span>
        <span class="text-slate-900 font-bold text-[10px]">${lengthM}×${widthM}×${heightM} m · ${unitWeightMT} MT</span>
      </div>
      <div class="flex items-center justify-between gap-2">
        <span class="text-slate-600 text-[10px]">Tiers (Capas):</span>
        <span class="text-slate-900 font-bold text-[10px]">${tiers}</span>
      </div>
    `;

    hudEl.innerHTML = `
      <div class="bg-white/95 text-slate-900 border border-slate-300 shadow-lg rounded-lg p-2.5 backdrop-blur-md text-[11px] space-y-1.5">
        <div id="vessel-3d-hud-toggle" class="flex items-center justify-between cursor-pointer border-b border-slate-200 pb-1">
          <span class="font-bold text-sky-700 uppercase tracking-wider text-[10px] flex items-center gap-1.5">
            <i class="fa-solid fa-cube text-sky-600"></i> HUD Técnico · Estiba 3D
          </span>
          <span id="hud-chevron" class="text-slate-500 text-xs transition-transform duration-150">▼</span>
        </div>
        <div id="vessel-3d-hud-content" class="space-y-1">
          <div class="flex items-center justify-between gap-2">
            <span class="text-slate-600 text-[10px]">Buque:</span>
            <span class="text-slate-900 font-bold truncate text-[10px] text-right">${vesselName} ${imo !== '-' ? '(' + imo + ')' : ''} ${dwt > 0 ? '· ' + dwt.toLocaleString('es-ES') + ' DWT' : ''}</span>
          </div>
          <div class="flex items-center justify-between gap-2">
            <span class="text-slate-600 text-[10px]">Mercancía:</span>
            <span class="text-slate-900 font-bold truncate text-[10px] text-right">${cargoName}</span>
          </div>
          <div class="flex items-center justify-between gap-2">
            <span class="text-slate-600 text-[10px]">Origen:</span>
            <span class="px-1.5 py-0.5 rounded text-[9px] font-bold ${isVerified ? 'bg-emerald-100 text-emerald-800 border border-emerald-300' : 'bg-amber-100 text-amber-800 border border-amber-300'}">${originLabel}</span>
          </div>
          ${isBulk ? bulkFieldsHtml : unitizedFieldsHtml}
          <div class="flex items-center justify-between gap-2 pt-1 border-t border-slate-200">
            <span class="text-slate-600 text-[10px]">Presión Tank Top:</span>
            <span class="font-bold text-[10px] ${isOverPressure ? 'text-rose-600' : 'text-emerald-700'}">${ttPressure} t/m² <span class="text-slate-500 font-normal">/ Lím: ${ttLimit} t/m²</span></span>
          </div>
        </div>
      </div>
    `;

    if (typeof window !== 'undefined' && typeof window.applyStaticEnglishToDom === 'function') {
      const activeLang = typeof window.getActiveLanguage === 'function' ? window.getActiveLanguage() : 'es';
      if (activeLang === 'fr' || activeLang === 'en') {
        window.applyStaticEnglishToDom(this.hudEl);
      }
    }

    const toggleBtn = hudEl.querySelector('#vessel-3d-hud-toggle');
    const contentEl = hudEl.querySelector('#vessel-3d-hud-content');
    const chevron = hudEl.querySelector('#hud-chevron');
    if (toggleBtn && contentEl && chevron) {
      toggleBtn.onclick = () => {
        const isCollapsed = contentEl.classList.contains('hidden');
        contentEl.classList.toggle('hidden', !isCollapsed);
        chevron.style.transform = isCollapsed ? 'rotate(0deg)' : 'rotate(-90deg)';
      };
    }
  }

  destroy() {
    if (this.bulkCargoGroup && this.scene) {
      this.scene.remove(this.bulkCargoGroup);
      this.bulkCargoGroup = null;
    }
    if (this.animationFrameId) {
      cancelAnimationFrame(this.animationFrameId);
      this.animationFrameId = null;
    }

    this.removeEventListeners();

    if (this.controls) {
      if (typeof this.controls.dispose === 'function') {
        this.controls.dispose();
      }
      this.controls = null;
    }

    if (this.projectCargoGroup && this.scene) {
      this.scene.remove(this.projectCargoGroup);
      this.projectCargoGroup = null;
    }
    if (this.hullGroup && this.scene) {
      this.scene.remove(this.hullGroup);
      this.hullGroup = null;
    }
    if (this.cranesGroup && this.scene) {
      this.scene.remove(this.cranesGroup);
      this.cranesGroup = null;
    }
    if (this.cargoInstancedMesh && this.scene) {
      this.scene.remove(this.cargoInstancedMesh);
      this.cargoInstancedMesh = null;
    }

    if (this.renderer && this.renderer.domElement) {
      this.renderer.domElement.remove();
      this.renderer.dispose();
      this.renderer = null;
    }
    this.scene = null;
    this.camera = null;
  }
}

if (typeof window !== 'undefined') {
  window.Vessel3DViewer = Vessel3DViewer;
}
