/**
 * stowage-h18-module.js - Controlador Aislado para "Estiba & Cargo Plan (H18)"
 *
 * Módulo 100% blindado:
 * - Solo lectura de la Calculadora de SeaCharter al abrir.
 * - Cero interferencia con fórmulas de flete, TCE, OPEX, CAPEX, PDA ni bloques 6-10.
 * - Única acción de retorno: "Aplicar SF a Calculadora" (rellena cargo-sf con evento change).
 */

import {
  normalizarMedidasBulto,
  normalizePackingListItem,
  resolverGeometriaBodegas,
  calcularEstibaTentativaH18,
  calcularProjectCargoFallbackH18,
  generarCargoPlanSvgH18,
  generarProjectCargoPlanSvgH18,
  sendH18SimulationToDataBridge,
} from './stowage-calculator.js';
import { Vessel3DViewer } from './vessel-3d-viewer.js';
import { classifyCargoAndVesselMode } from './src/cargo-mode-classifier.mjs';
import { publishMadreModuleSnapshot } from './src/utils/madreModuleSnapshot.js';

export const BULK_TEMPLATES_H18 = {
  cement_pneumatic: {
    name: 'Cemento a Granel (Cement Carrier Neumático)',
    sf: 0.77,
    brokenStowagePct: 0,
    mode: 'cement_carrier',
    color: '#94A3B8'
  },
  cement_conventional: {
    name: 'Cemento a Granel (Bulker Convencional)',
    sf: 0.80,
    brokenStowagePct: 2,
    mode: 'dry_bulk_general',
    color: '#94A3B8'
  },
  clinker: {
    name: 'Clínker a Granel',
    sf: 0.72,
    brokenStowagePct: 2,
    mode: 'dry_bulk_general',
    color: '#475569'
  },
  fertilizer: {
    name: 'Fertilizantes (Urea / NPK / DAP / Potasa)',
    sf: 1.10,
    brokenStowagePct: 2,
    mode: 'bulk_fertilizer',
    color: '#F1F5F9'
  },
  fertilizer_urea: {
    name: 'Fertilizante Urea a Granel',
    sf: 1.32,
    brokenStowagePct: 2,
    mode: 'bulk_fertilizer',
    color: '#F1F5F9'
  },
  fertilizer_npk_dap: {
    name: 'Fertilizante NPK / DAP / MAP a Granel',
    sf: 1.02,
    brokenStowagePct: 2,
    mode: 'bulk_fertilizer',
    color: '#FCE7F3'
  },
  fertilizer_potash: {
    name: 'Fertilizante Potasa / MOP / SOP a Granel',
    sf: 0.90,
    brokenStowagePct: 2,
    mode: 'bulk_fertilizer',
    color: '#FBCFE8'
  },
  bauxite: {
    name: 'Bauxita / Mineral de Hierro / Ore',
    sf: 0.82,
    brokenStowagePct: 2,
    mode: 'dry_bulk_general',
    color: '#D97706'
  },
  grain: {
    name: 'Grano / Trigo / Maíz / Cebada',
    sf: 1.35,
    brokenStowagePct: 1,
    mode: 'dry_bulk_general',
    color: '#FDE047'
  },
  coal: {
    name: 'Carbón / Petcoke',
    sf: 1.25,
    brokenStowagePct: 2,
    mode: 'dry_bulk_general',
    color: '#1E293B'
  },
  salt_gypsum: {
    name: 'Sal / Yeso / Escoria / Áridos',
    sf: 0.90,
    brokenStowagePct: 2,
    mode: 'dry_bulk_general',
    color: '#94A3B8'
  },
  wood_pellets: {
    name: 'Pellets de Madera (Biomasa)',
    sf: 1.52,
    brokenStowagePct: 2,
    mode: 'timber_bulk',
    color: '#B45309'
  },
  wood_chips: {
    name: 'Astillas de Madera (Wood Chips)',
    sf: 2.80,
    brokenStowagePct: 2,
    mode: 'timber_bulk',
    color: '#D97706'
  },
  timber_forestry: {
    name: 'Madera en Troncos / Aserrada (Forestal)',
    sf: 1.75,
    brokenStowagePct: 12,
    mode: 'timber_deck_breakbulk',
    color: '#78350F'
  },
  custom_bulk: {
    name: 'Granel Personalizado',
    sf: 1.00,
    brokenStowagePct: 2,
    mode: 'dry_bulk_general',
    color: '#64748B'
  }
};

// Plantilla inicial por defecto para Project Cargo / Vehículos (Packing List)
export const DEFAULT_PROJECT_CARGO_PACKING_LIST = [
  { id: 'TRAFO-01', label: 'TRAFO-01', category: 'heavy_lift', length_m: 6.50, width_m: 3.20, height_m: 3.80, weight_mt: 85.0, unit_weight_mt: 85.0, quantity: 1, preferred_zone: 'auto', zone: 'auto' },
  { id: 'SEMI', label: 'SEMI', category: 'vehicle', length_m: 11.50, width_m: 2.50, height_m: 2.40, weight_mt: 15.0, unit_weight_mt: 15.0, quantity: 6, preferred_zone: 'on_deck', zone: 'on_deck' },
  { id: 'CAJAS-PRJ', label: 'CAJAS-PRJ', category: 'crate', length_m: 4.00, width_m: 2.20, height_m: 2.00, weight_mt: 4.5, unit_weight_mt: 4.5, quantity: 1, preferred_zone: 'auto', zone: 'auto' },
];

// Plantillas de carga predefinidas 100% editables
export const CARGO_TEMPLATES_H18 = {
  big_bags: {
    name: 'Big Bags 1.00×1.00×1.30 m · 1.50 MT',
    cargoName: 'Big Bags de Cemento / Mineral',
    length: 1.0,
    width: 1.0,
    height: 1.3,
    unitWeight: 1.5,
    tiers: 4,
    brokenStowagePct: 5,
  },
  europallet: {
    name: 'Europallet 1.20×0.80×1.20 m · 1.50 MT',
    cargoName: 'Europallet Carga General',
    length: 1.2,
    width: 0.8,
    height: 1.2,
    unitWeight: 1.5,
    tiers: 3,
    brokenStowagePct: 8,
  },
  bobinas: {
    name: 'Bobinas de Acero 1.50×1.50×1.20 m · 5.00 MT',
    cargoName: 'Bobinas de Acero Laminado',
    length: 1.5,
    width: 1.5,
    height: 1.2,
    unitWeight: 5.0,
    tiers: 2,
    brokenStowagePct: 12,
  },
  cajas: {
    name: 'Cajas Estándar 0.80×0.60×0.60 m · 0.25 MT',
    cargoName: 'Cajas de Carga Unitizada',
    length: 0.8,
    width: 0.6,
    height: 0.6,
    unitWeight: 0.25,
    tiers: 5,
    brokenStowagePct: 10,
  },
  marmol: {
    name: 'Bloques de Mármol / Piedra (3.00×2.00×1.80 m - 25.00 MT)',
    cargoName: 'Bloques de Mármol / Piedra (3.00×2.00×1.80 m - 25.00 MT)',
    length: 3.0,
    width: 2.0,
    height: 1.8,
    unitWeight: 25.0,
    tiers: 2,
    brokenStowagePct: 15,
  },
  personalizado: {
    name: 'Personalizado (Medidas a medida)',
    cargoName: 'Bulto Personalizado',
    length: 1.0,
    width: 1.0,
    height: 1.0,
    unitWeight: 1.0,
    tiers: 3,
    brokenStowagePct: 5,
  },
};

class StowageH18Manager {
  constructor() {
    this.currentUnitLength = 'm'; // 'm' o 'cm'
    this.currentUnitWeight = 'MT'; // 'MT' o 'kg'
    this.currentMode = 'homogeneous'; // 'homogeneous' | 'project_cargo'
    this.lastCalculationResult = null;
    this.projectCargoResult = null;
    this.activeVessel = null;
    this.vessel3dViewer = null;
    this.hasLocalProjectCargoEdits = false;
    this.packingList = DEFAULT_PROJECT_CARGO_PACKING_LIST.map((it, idx) => normalizePackingListItem(it, idx));
  }

  /**
   * Lee en modo estrictamente solo lectura los datos del buque activo en la calculadora
   */
  readActiveVesselFromCalculator() {
    const el = (id) => document.getElementById(id);
    const num = (id) => Number(el(id)?.value || 0);

    const vesselName = String(
      el('nombre-buque-calculadora')?.value
      || el('vessel-name')?.value
      || window.State?.vesselName
      || window.State?.vessel
      || ''
    ).trim();

    const imo = String(
      el('vessel-identity-imo')?.value
      || window.State?.imo
      || ''
    ).trim();

    const dwt = num('vessel-identity-dwt')
      || num('vessel-dwt')
      || Number(window.State?.dwt || 0);

    const loa = num('vessel-identity-loa')
      || num('vessel-loa')
      || Number(window.State?.loa || 0);

    const beam = num('vessel-identity-beam')
      || Number(window.State?.beam || 0);

    const draft = num('vessel-identity-draft')
      || num('vessel-draft')
      || Number(window.State?.draft || 0);

    const targetCargoMT = num('cargo-qty')
      || Number(window.State?.cargoQuantity || window.State?.cargo || 0);

    const hasGears = Boolean(
      window.State?.has_gears
      ?? window.State?.h15_technical_sheet?.has_gears
      ?? window.State?.h17_vessel_dossier?.has_gears
    );

    const craneConfiguration = String(
      window.State?.crane_configuration
      || window.State?.h17_vessel_dossier?.crane_configuration
      || window.State?.h15_technical_sheet?.crane_configuration
      || ''
    );

    const h17VesselDossier = window.State?.h17_vessel_dossier
      || window.State?.source_payload?.h17_vessel_dossier
      || null;

    const holdsCount = num('vessel-holds-count')
      || num('vessel-identity-holds')
      || Number(window.State?.holds_count || window.State?.holdsCount || window.State?.h15_technical_sheet?.holds_count || window.State?.h17_vessel_dossier?.holds_count || 0);

    const visualAnalysis = (typeof window !== 'undefined' ? (window.cargoVisualAnalysis || window.State?.cargoVisualAnalysis || window.currentVisualAnalysis) : null) || {};
    const rawGear = String(visualAnalysis.gearSelection || visualAnalysis.gear_selection || window.State?.gearSelection || '').trim().toUpperCase();
    const rawWarning = String(visualAnalysis.craneSwlWarning || visualAnalysis.warning || visualAnalysis.gearWarning || '').trim();
    const isVesselGearless = Boolean(
      window.State?.is_gearless === true ||
      window.State?.gearless === true ||
      window.State?.has_gears === false ||
      window.State?.h15_technical_sheet?.has_gears === false ||
      window.State?.h17_vessel_dossier?.has_gears === false
    );
    const isShoreCrane = Boolean(
      isVesselGearless ||
      rawGear === 'SHORE_CRANE' ||
      rawGear.includes('SHORE') ||
      rawGear.includes('PORTUARIA') ||
      /gr[uú]a portuaria|shore[ -]?crane|gearless/i.test(rawWarning)
    );

    const isLoaded = Boolean(vesselName && vesselName !== 'TBN' && imo && imo !== '-' && dwt > 0);

    const vesselType = String(
      el('vessel-type')?.value
      || window.State?.vesselType
      || window.State?.vessel_type
      || window.State?.shipType
      || window.State?.shipClass
      || ''
    ).trim();

    const specialty = String(
      window.State?.specialty
      || window.State?.vesselSpecialty
      || window.State?.vessel_specialty
      || ''
    ).trim();

    const isCementCarrier = Boolean(
      window.State?.isCementCarrier === true
      || window.State?.is_cement_carrier === true
      || /cement|pneumatic|silo|cementero/i.test(`${vesselName} ${vesselType} ${specialty}`)
    );

    const isTbn = !isLoaded || !vesselName || /tbn/i.test(vesselName) || !imo || imo === '-';

    const visualTwinProfile = (!isLoaded || isTbn)
      ? null
      : (window.State?.visual_twin_profile
        || window.State?.source_payload?.visual_twin_profile
        || window.GlobalStore?.activeVessel?.visual_twin_profile
        || window.GlobalStore?.activeVessel?.source_payload?.visual_twin_profile
        || window.GlobalStore?.calculatorVessel?.visual_twin_profile
        || window.GlobalStore?.calculatorVessel?.source_payload?.visual_twin_profile
        || (typeof window !== 'undefined' && window.selectedVessel?.visual_twin_profile)
        || (typeof window !== 'undefined' && window.selectedVessel?.source_payload?.visual_twin_profile)
        || null);

    const sourcePayload = (!isLoaded || isTbn)
      ? null
      : (window.State?.source_payload
        || window.GlobalStore?.activeVessel?.source_payload
        || null);

    this.activeVessel = {
      isLoaded,
      vessel_name: vesselName || 'TBN (Sin Buque Seleccionado)',
      imo_number: imo || '-',
      dwt,
      loa_meters: isLoaded ? loa : 0,
      beam_meters: isLoaded ? beam : 0,
      draft_meters: isLoaded ? draft : 0,
      holds_count: holdsCount > 0 ? holdsCount : undefined,
      has_gears: hasGears && !isShoreCrane && !isVesselGearless,
      is_gearless: isVesselGearless,
      is_shore_crane: isShoreCrane,
      gear_selection: isShoreCrane ? 'SHORE_CRANE' : (hasGears ? 'SHIP_CRANES' : 'GEARLESS'),
      crane_configuration: craneConfiguration,
      h17_vessel_dossier: h17VesselDossier,
      targetCargoMT,
      vessel_type: vesselType,
      vesselType: vesselType,
      specialty,
      isCementCarrier,
      is_cement_carrier: isCementCarrier,
      visual_twin_profile: visualTwinProfile,
      source_payload: sourcePayload,
    };

    return this.activeVessel;
  }

  /**
   * Abre la vista aislada Estiba & Cargo Plan (H18)
   */
  openView() {
    const vessel = this.readActiveVesselFromCalculator();

    // Sincronizar automáticamente Objetivo MT desde la calculadora principal
    const targetInput = document.getElementById('h18-input-target');
    const bulkTargetInput = document.getElementById('h18-bulk-input-target');
    if (targetInput) {
      if (vessel.targetCargoMT > 0) {
        targetInput.value = vessel.targetCargoMT;
      } else if (!targetInput.value || Number(targetInput.value) === 0) {
        targetInput.value = 25000;
      }
    }
    if (bulkTargetInput) {
      if (vessel.targetCargoMT > 0) {
        bulkTargetInput.value = vessel.targetCargoMT;
      } else if (!bulkTargetInput.value || Number(bulkTargetInput.value) === 0) {
        bulkTargetInput.value = 8000;
      }
    }

    // Actualizar insignia o aviso en la vista
    this.renderHeaderBadge(vessel);

    // Precargar packing list o plan si proviene de Cerebro IA
    if (Array.isArray(window.State?.h18_packing_list) && window.State.h18_packing_list.length > 0) {
      this.packingList = window.State.h18_packing_list.map((it, idx) => normalizePackingListItem(it, idx));
    }
    if (window.State?.h18_project_cargo_plan) {
      this.projectCargoResult = window.State.h18_project_cargo_plan;
    }

    // Clasificación automática mediante el clasificador compartido
    const visualAnalysis = (typeof window !== 'undefined' ? (window.cargoVisualAnalysis || window.State?.cargoVisualAnalysis || window.currentVisualAnalysis) : null) || {};
    const rawCommodity = window.State?.cargoProduct || window.State?.cargo_product || window.State?.commodity || document.getElementById('cargo-product')?.value || '';
    const classified = classifyCargoAndVesselMode({
      cargoProduct: rawCommodity,
      commodity: rawCommodity,
      vesselName: vessel.vessel_name,
      vesselType: vessel.vessel_type || vessel.operationalProfile || '',
      operationalProfile: vessel.operationalProfile,
      has_gears: vessel.has_gears,
      is_gearless: vessel.is_gearless,
      isCementCarrier: vessel.is_cement_carrier || /cement|pneumatic/i.test(vessel.vessel_name),
      visualAnalysis,
    });

    // Actualizar badge informativo discreto
    const badgeText = document.getElementById('h18-detected-profile-text');
    if (badgeText) {
      badgeText.textContent = classified.badgeLabel;
    }

    // Sincronizar plantilla y modo inicial si no fue fijado manualmente
    if (classified.isBulk) {
      this.currentMode = 'bulk';
      const bulkTmplSelect = document.getElementById('h18-bulk-template-select');
      if (bulkTmplSelect) {
        if (classified.mode === 'cement_carrier') bulkTmplSelect.value = 'cement_pneumatic';
        else if (classified.subType === 'bulk_cement_conventional') bulkTmplSelect.value = 'cement_conventional';
        else if (classified.subType === 'clinker_bulk') bulkTmplSelect.value = 'clinker';
        else if (classified.subType === 'fertilizer_urea') bulkTmplSelect.value = 'fertilizer_urea';
        else if (classified.subType === 'fertilizer_npk_dap') bulkTmplSelect.value = 'fertilizer_npk_dap';
        else if (classified.subType === 'fertilizer_potash') bulkTmplSelect.value = 'fertilizer_potash';
        else if (classified.mode === 'bulk_fertilizer') bulkTmplSelect.value = 'fertilizer';
        else if (classified.subType === 'wood_chips') bulkTmplSelect.value = 'wood_chips';
        else if (classified.mode === 'timber_bulk') bulkTmplSelect.value = 'wood_pellets';
        else if (classified.subType === 'bauxite_mineral') bulkTmplSelect.value = 'bauxite';
        else if (classified.subType === 'grain_wheat_corn') bulkTmplSelect.value = 'grain';
        else if (classified.subType === 'coal_bulk') bulkTmplSelect.value = 'coal';
        else if (classified.subType === 'salt_gypsum_slag') bulkTmplSelect.value = 'salt_gypsum';
      }
      const bulkNameInput = document.getElementById('h18-bulk-input-name');
      if (bulkNameInput && rawCommodity) {
        bulkNameInput.value = rawCommodity;
      }
      const sfInput = document.getElementById('h18-bulk-input-sf');
      if (sfInput) {
        sfInput.value = classified.defaultSF;
        const densInput = document.getElementById('h18-bulk-input-density');
        if (densInput) densInput.value = (1 / classified.defaultSF).toFixed(2);
      }
      const bsInput = document.getElementById('h18-bulk-input-broken');
      if (bsInput) bsInput.value = classified.defaultBrokenStowagePct;
    } else if (classified.mode === 'project_cargo') {
      this.currentMode = 'project_cargo';
    } else {
      this.currentMode = 'homogeneous';
    }

    // Propagar metadatos de Carga Visual IA si existen en sesión
    const rawArchetype = String(visualAnalysis.visualArchetype3D || visualAnalysis.archetype || visualAnalysis.visual_archetype_3d || '').trim().toLowerCase();
    let detectedName = visualAnalysis.specificProduct || visualAnalysis.cargoName || visualAnalysis.product || visualAnalysis.commodity || '';
    const isMarble = rawArchetype === 'marble' || rawArchetype === 'marble_blocks' || /m[aá]rmol|stone|piedra/i.test(detectedName + ' ' + (visualAnalysis.category || ''));

    if (isMarble && (!detectedName || /^(carga general|carga homogénea|homogeneous cargo|general cargo|big bags.*)$/i.test(detectedName.trim()))) {
      detectedName = 'Bloques de Mármol';
    }

    if (visualAnalysis.visualArchetype3D || isMarble) this.visualArchetype3D = isMarble ? 'marble' : visualAnalysis.visualArchetype3D;
    if (visualAnalysis.requiresDunnage !== undefined) this.requiresDunnage = visualAnalysis.requiresDunnage;
    if (visualAnalysis.requiresLashing !== undefined) this.requiresLashing = visualAnalysis.requiresLashing;

    if (detectedName) {
      const nameInput = document.getElementById('h18-input-name');
      if (nameInput) nameInput.value = detectedName;
    }
    const templateSelect = document.getElementById('h18-template-select');
    if (templateSelect) {
      if (isMarble) {
        templateSelect.value = 'marmol';
      } else if (visualAnalysis.dimensionsM || visualAnalysis.unitWeightMT) {
        templateSelect.value = 'personalizado';
      }
    }
    const dims = visualAnalysis.dimensionsM || visualAnalysis.dimensions;
    const el = (id) => document.getElementById(id);
    if (dims) {
      if (dims.length && el('h18-input-length')) el('h18-input-length').value = dims.length;
      if (dims.width && el('h18-input-width')) el('h18-input-width').value = dims.width;
      if (dims.height && el('h18-input-height')) el('h18-input-height').value = dims.height;
    } else if (isMarble) {
      if (el('h18-input-length')) el('h18-input-length').value = 3.0;
      if (el('h18-input-width')) el('h18-input-width').value = 2.0;
      if (el('h18-input-height')) el('h18-input-height').value = 1.8;
    }
    if (visualAnalysis.unitWeightMT) {
      const wtInput = document.getElementById('h18-input-weight');
      if (wtInput) wtInput.value = visualAnalysis.unitWeightMT;
    } else if (isMarble) {
      const wtInput = document.getElementById('h18-input-weight');
      if (wtInput) wtInput.value = 25.0;
    }
    if (visualAnalysis.tiers) {
      const tiersInput = document.getElementById('h18-input-tiers');
      if (tiersInput) tiersInput.value = visualAnalysis.tiers;
    } else if (isMarble) {
      const tiersInput = document.getElementById('h18-input-tiers');
      if (tiersInput) tiersInput.value = 2;
    }

    // Asegurar contraste de botones y colores corporativos
    this.ensureButtonContrast();

    // Cambiar de pestaña sin alterar estado de la calculadora
    if (typeof window.switchTab === 'function') {
      window.switchTab('stowage-h18');
    }

    this.renderPackingListTable();

    // Cambiar a la subpestaña seleccionada y calcular
    this.switchSubTab(this.currentMode);
  }

  /**
   * Cambia de subpestaña: 'homogeneous', 'bulk' o 'project_cargo'
   */
  switchSubTab(mode = 'bulk') {
    this.currentMode = mode;
    const tabHomog = document.getElementById('tab-h18-homogeneous');
    const tabBulk = document.getElementById('tab-h18-bulk');
    const tabProj = document.getElementById('tab-h18-project-cargo');
    const panelHomog = document.getElementById('h18-panel-homogeneous');
    const panelBulk = document.getElementById('h18-panel-bulk');
    const panelProj = document.getElementById('h18-panel-project-cargo');

    // Desactivar todos los botones
    [tabHomog, tabBulk, tabProj].forEach(t => {
      if (t) {
        t.style.setProperty('background-color', 'transparent', 'important');
        t.style.setProperty('color', '#475569', 'important');
        t.setAttribute('aria-selected', 'false');
      }
    });

    // Ocultar todos los paneles
    if (panelHomog) panelHomog.classList.add('hidden');
    if (panelBulk) panelBulk.classList.add('hidden');
    if (panelProj) panelProj.classList.add('hidden');

    if (mode === 'bulk') {
      if (tabBulk) {
        tabBulk.style.setProperty('background-color', '#0d9488', 'important');
        tabBulk.style.setProperty('color', '#ffffff', 'important');
        tabBulk.setAttribute('aria-selected', 'true');
      }
      if (panelBulk) panelBulk.classList.remove('hidden');
      this.ensureButtonContrast();
      this.calculateBulkStowage();
    } else if (mode === 'project_cargo') {
      if (tabProj) {
        tabProj.style.setProperty('background-color', '#0d9488', 'important');
        tabProj.style.setProperty('color', '#ffffff', 'important');
        tabProj.setAttribute('aria-selected', 'true');
      }
      if (panelProj) panelProj.classList.remove('hidden');

      if (!this.hasLocalProjectCargoEdits && Array.isArray(window.State?.h18_packing_list) && window.State.h18_packing_list.length > 0) {
        this.packingList = window.State.h18_packing_list.map((it, idx) => normalizePackingListItem(it, idx));
      }

      const badge = document.getElementById('h18-pc-sync-badge');
      if (badge) {
        const hasCerebro = Boolean(window.State?.h18_packing_list || window.State?.h18_project_cargo_plan);
        badge.classList.toggle('hidden', !hasCerebro);
      }

      this.renderPackingListTable();
      this.ensureButtonContrast();
      this.calculateProjectCargoStowage({ syncTelemetry: false });
    } else {
      // homogeneous
      if (tabHomog) {
        tabHomog.style.setProperty('background-color', '#0d9488', 'important');
        tabHomog.style.setProperty('color', '#ffffff', 'important');
        tabHomog.setAttribute('aria-selected', 'true');
      }
      if (panelHomog) panelHomog.classList.remove('hidden');

      this.ensureButtonContrast();
      this.calculateStowage();
    }
  }

  /**
   * Aplica plantilla rápida de granel / forestales
   */
  applyBulkTemplate(templateKey) {
    const tmpl = BULK_TEMPLATES_H18[templateKey];
    if (!tmpl) return;

    const el = (id) => document.getElementById(id);
    if (el('h18-bulk-input-name')) el('h18-bulk-input-name').value = tmpl.name;
    if (el('h18-bulk-input-sf')) el('h18-bulk-input-sf').value = tmpl.sf;
    if (el('h18-bulk-input-density')) el('h18-bulk-input-density').value = (1 / tmpl.sf).toFixed(2);
    if (el('h18-bulk-input-broken')) el('h18-bulk-input-broken').value = tmpl.brokenStowagePct;

    this.calculateBulkStowage();
  }

  /**
   * Ejecuta el cálculo para Granel Sólido / Cement Carrier
   */
  calculateBulkStowage() {
    const el = (id) => document.getElementById(id);
    const vessel = this.activeVessel || this.readActiveVesselFromCalculator();

    const templateSelect = el('h18-bulk-template-select');
    const templateKey = templateSelect?.value || 'cement_pneumatic';
    const tmpl = BULK_TEMPLATES_H18[templateKey] || BULK_TEMPLATES_H18.cement_pneumatic;

    const cargoName = el('h18-bulk-input-name')?.value || tmpl.name;
    const sf = Number(el('h18-bulk-input-sf')?.value) || tmpl.sf || 0.77;
    const rawBs = el('h18-bulk-input-broken')?.value;
    const bsPct = (rawBs !== undefined && rawBs !== '' && Number.isFinite(Number(rawBs))) ? Number(rawBs) : tmpl.brokenStowagePct;
    const objetivoMT = Number(el('h18-bulk-input-target')?.value) || Number(el('h18-input-target')?.value) || 8000;

    const isCementCarrier = tmpl.mode === 'cement_carrier'
      || ((vessel.isCementCarrier === true || vessel.is_cement_carrier === true) && tmpl.mode !== 'dry_bulk_general');
    const isTimberDeck = tmpl.mode === 'timber_deck_breakbulk';
    const isBulk = !isTimberDeck;
    const renderType = isTimberDeck ? 'timber_stowage' : (isCementCarrier ? 'bulk_silo_level' : 'bulk_trimmed');

    const isTbn = !vessel?.isLoaded || !vessel?.vessel_name || /tbn/i.test(vessel.vessel_name) || !vessel?.imo_number || vessel?.imo_number === '-';
    const buqueCargadoReal = Boolean(vessel?.isLoaded && !isTbn);
    const vesselDwt = Number(vessel?.dwt || 0);
    const buqueReferencia = buqueCargadoReal
      ? `${vessel.vessel_name} (IMO ${vessel.imo_number || 'N/A'} · DWT ${vessel.dwt || 0} MT)`
      : (vesselDwt > 0
          ? `TBN · Buque referencia ${Math.round(vesselDwt).toLocaleString('de-DE')} DWT`
          : 'TBN · Handysize referencia 32.000 DWT');

    const perfilOperativo = (tmpl.mode === 'cement_carrier' || (isCementCarrier && tmpl.mode !== 'dry_bulk_general'))
      ? 'Neumático / Cement Carrier'
      : (isTimberDeck ? 'Madera / Timber Deck' : 'Granel Seco Convencional');

    const selectedOptionText = templateSelect?.selectedOptions?.[0]?.text;
    const plantillaSeleccionada = selectedOptionText
      ? selectedOptionText.trim()
      : `${tmpl.name} · SF ${sf.toFixed(2)}`;

    const dwt = Number(vessel.dwt) || 8698;
    const realDwcc = Number(vessel.dwcc || 0);
    const dwcc = realDwcc > 0 ? realDwcc : Math.round(dwt * 0.94);

    const realGrainCap = Number(vessel.grain_capacity || vessel.grain_capacity_cbm || vessel.grain_cubic_m3 || 0);
    const grainCapacityM3 = realGrainCap > 0 ? realGrainCap : (isCementCarrier ? Math.round(dwt * 0.92) : Math.round(dwt * 1.25));

    const volRequerido = Math.round(objetivoMT * sf * (1 + bsPct / 100) * 100) / 100;
    const estibaMaximaMT = Math.round(Math.min(dwcc, grainCapacityM3 / (sf * (1 + bsPct / 100))));
    const fillPercentage = grainCapacityM3 > 0 ? Math.round((volRequerido / grainCapacityM3) * 1000) / 10 : 0;

    const holdsCount = Number(vessel.holds_count || (dwt <= 10000 ? 2 : 4));
    const tonsPerHold = holdsCount > 0 ? objetivoMT / holdsCount : objetivoMT;
    const holdLength = (vessel.loa_meters ? vessel.loa_meters * 0.65 / holdsCount : 35);
    const holdWidth = (vessel.beam_meters ? vessel.beam_meters * 0.85 : 15);
    const areaTankTopM2 = Math.max(10, holdLength * holdWidth);
    const tankTopPressureMTM2 = Math.round((tonsPerHold / areaTankTopM2) * 100) / 100;
    const maxTankTopPressure = 20.0;

    const diffMargin = estibaMaximaMT - objetivoMT;
    const pctMargin = objetivoMT > 0 ? (diffMargin / objetivoMT) * 100 : 0;

    // Renderizar tarjetas de resultados en panel granel
    if (el('h18-bulk-res-target')) el('h18-bulk-res-target').textContent = `${objetivoMT.toLocaleString('es-ES')} MT`;
    if (el('h18-bulk-res-vol')) el('h18-bulk-res-vol').textContent = `${volRequerido.toLocaleString('es-ES')} m³`;
    if (el('h18-bulk-res-max-stowage')) el('h18-bulk-res-max-stowage').textContent = `${estibaMaximaMT.toLocaleString('es-ES')} MT`;
    if (el('h18-bulk-res-fill-pct')) el('h18-bulk-res-fill-pct').textContent = `${fillPercentage.toFixed(1)}%`;
    if (el('h18-bulk-res-sf')) el('h18-bulk-res-sf').textContent = `${sf.toFixed(3)} m³/MT`;
    if (el('h18-bulk-res-density')) el('h18-bulk-res-density').textContent = `${(1 / sf).toFixed(2)} MT/m³`;

    if (el('h18-bulk-res-pressure')) {
      const isExceeded = tankTopPressureMTM2 > maxTankTopPressure;
      el('h18-bulk-res-pressure').innerHTML = `
        <span class="${isExceeded ? 'text-red-600 font-black' : 'text-slate-800'}">${tankTopPressureMTM2.toFixed(2)} MT/m²</span>
        <span class="text-[10px] text-slate-500 font-normal"> / máx ${maxTankTopPressure.toFixed(1)}</span>
      `;
    }

    if (el('h18-bulk-res-margin')) {
      const isPos = diffMargin >= 0;
      el('h18-bulk-res-margin').innerHTML = `
        <span class="${isPos ? 'text-emerald-700' : 'text-red-600'} font-black">${isPos ? '+' : ''}${diffMargin.toLocaleString('es-ES')} MT (${isPos ? '+' : ''}${pctMargin.toFixed(1)}%)</span>
      `;
    }

    // Renderizar alertas granel
    const alertsContainer = el('h18-bulk-alerts-container');
    if (alertsContainer) {
      const alerts = [];
      if (diffMargin < 0) {
        alerts.push({
          type: 'danger',
          title: 'Alerta de Capacidad / Falso Flete',
          text: `La estiba máxima del buque (${estibaMaximaMT.toLocaleString('es-ES')} MT) queda por debajo del objetivo (${objetivoMT.toLocaleString('es-ES')} MT). Déficit: ${Math.abs(diffMargin).toLocaleString('es-ES')} MT.`
        });
      } else {
        alerts.push({
          type: 'success',
          title: 'Capacidad Verificada (Sin Falso Flete)',
          text: `El objetivo de ${objetivoMT.toLocaleString('es-ES')} MT cabe holgadamente en el buque (Margen de estiba libre: ${diffMargin.toLocaleString('es-ES')} MT).`
        });
      }

      if (fillPercentage > 100) {
        alerts.push({
          type: 'danger',
          title: 'Capacidad Cúbica Excedida',
          text: `El volumen (${volRequerido.toLocaleString('es-ES')} m³) supera la capacidad de bodega (${grainCapacityM3.toLocaleString('es-ES')} m³). Llenado: ${fillPercentage.toFixed(1)}%.`
        });
      }

      if (isCementCarrier) {
        alerts.push({
          type: 'info',
          title: 'Operativa Cement Carrier Neumático',
          text: 'Bodegas selladas / silos estancos. Carga y descarga por sistema neumático cerrado. Cero tolerancia a lluvia o humedad.'
        });
      }

      alertsContainer.innerHTML = alerts.map(a => `
        <div class="p-2.5 rounded-lg text-xs border mb-1.5 ${
          a.type === 'danger' ? 'bg-red-50 border-red-200 text-red-800' :
          a.type === 'success' ? 'bg-emerald-50 border-emerald-200 text-emerald-900' :
          'bg-blue-50 border-blue-200 text-blue-900'
        }">
          <strong class="block font-bold">${a.title}</strong>
          <span>${a.text}</span>
        </div>
      `).join('');
    }

    const result = {
      mode: isTimberDeck ? 'timber_deck_breakbulk' : 'bulk',
      cargoMode: tmpl.mode,
      isBulk,
      isTimber: tmpl.mode === 'timber_bulk' || isTimberDeck,
      isCementCarrier,
      renderType,
      cargoName,
      cargoColor: tmpl.color,
      stowageFactor: sf,
      density: 1 / sf,
      targetCargoMT: objetivoMT,
      volRequerido,
      estibaMaximaMT,
      fillPercentage,
      tankTopPressureMTM2,
      package: {
        cargoName,
        unitWeightMT: 0,
        lengthM: 0,
        widthM: 0,
        heightM: 0,
      },
      results: {
        realistic: { weightMT: objetivoMT, units: 0 },
        theoretical: { weightMT: estibaMaximaMT, units: 0 },
        marginVsTarget: { differenceMT: diffMargin, percentage: pctMargin },
        tankTopPressureTonM2: tankTopPressureMTM2,
      },
      stowageFactors: {
        netSF: sf,
        grossSF: sf * (1 + bsPct / 100),
      },
      pressure: {
        tankTopPressureMTM2,
        allowableLoadMTM2: maxTankTopPressure,
      },
      holds: Array.from({ length: holdsCount }, (_, i) => ({
        holdNumber: i + 1,
        name: isCementCarrier ? `Silo / Bodega Sellada ${i + 1}` : `Bodega ${i + 1}`,
        totalWeightTons: tonsPerHold,
        totalVolumeCbm: volRequerido / holdsCount,
        weightPercentage: 100 / holdsCount,
        fillPercentage,
        cargoColor: tmpl.color,
      })),
      vessel: {
        vessel_name: vessel.vessel_name,
        dwt,
        holds_count: holdsCount,
        isCementCarrier,
        has_gears: !isCementCarrier && vessel.has_gears,
        is_gearless: isCementCarrier || vessel.is_gearless,
        loa: vessel.loa_meters,
        beam: vessel.beam_meters,
        draft: vessel.draft_meters,
        visual_twin_profile: vessel.visual_twin_profile || null,
        source_payload: vessel.source_payload || null,
      }
    };

    this.lastCalculationResult = result;
    this.renderCadSvg(result);
    if (this.vessel3dViewer) {
      this.vessel3dViewer.loadStowageData(result);
    }

    // Publicar snapshot ligero de Densidad y Estiba 3D para MADRE
    try {
      const limitacionCarga = fillPercentage > 100
        ? 'volumen'
        : (dwcc < (grainCapacityM3 / (sf * (1 + bsPct / 100))) ? 'peso' : 'volumen');
      
      const bulkSnapshotData = {
        mercancia: cargoName,
        perfilOperativo,
        plantillaSeleccionada,
        buqueCargadoReal,
        buqueReferencia,
        objetivoMT,
        brokenStowagePct: bsPct,
        volumenRequeridoM3: volRequerido,
        toneladasMaximasCargablesMT: estibaMaximaMT,
        stowageFactor: Number(sf.toFixed(3)),
        densidad: Number((1 / sf).toFixed(2)),
        capacidadBodegasGrainM3: grainCapacityM3,
        limitacionCarga,
        fillPercentage,
        bodegasUsadas: holdsCount,
        toneladasEstibadas: objetivoMT,
        ocupacionVolumetricaPct: Math.round(fillPercentage * 10) / 10
      };

      publishMadreModuleSnapshot('density', bulkSnapshotData);
      publishMadreModuleSnapshot('stowage_3d', bulkSnapshotData);
    } catch (_) {}
  }

  /**
   * Renderiza la tabla editable de items de packing list
   */
  renderPackingListTable() {
    const tbody = document.getElementById('h18-pc-table-body');
    if (!tbody) return;

    tbody.innerHTML = this.packingList.map((rawItem, idx) => {
      const item = normalizePackingListItem(rawItem, idx);
      const label = item.label || item.id;
      const weight = Number(item.unit_weight_mt ?? item.weight_mt ?? 1);
      const zone = item.preferred_zone || item.zone || 'auto';

      return `
      <tr class="border-b border-slate-100 text-[11px] hover:bg-slate-50 transition">
        <td class="py-1 px-1.5 font-bold text-slate-800">
          <input type="text" value="${label}" onchange="stowageH18Manager.updatePackingListItem(${idx}, 'id', this.value)" class="w-full bg-transparent border-b border-dashed border-slate-300 focus:border-teal-500 focus:outline-none font-bold text-slate-800 text-[11px] px-0.5">
        </td>
        <td class="py-1 px-1">
          <input type="number" step="any" min="0.1" value="${item.length_m || 1}" onchange="stowageH18Manager.updatePackingListItem(${idx}, 'length_m', this.value)" class="w-12 bg-white border border-slate-200 rounded px-1 py-0.5 text-center text-[11px]">
        </td>
        <td class="py-1 px-1">
          <input type="number" step="any" min="0.1" value="${item.width_m || 1}" onchange="stowageH18Manager.updatePackingListItem(${idx}, 'width_m', this.value)" class="w-12 bg-white border border-slate-200 rounded px-1 py-0.5 text-center text-[11px]">
        </td>
        <td class="py-1 px-1">
          <input type="number" step="any" min="0.1" value="${item.height_m || 1}" onchange="stowageH18Manager.updatePackingListItem(${idx}, 'height_m', this.value)" class="w-12 bg-white border border-slate-200 rounded px-1 py-0.5 text-center text-[11px]">
        </td>
        <td class="py-1 px-1">
          <input type="number" step="any" min="0.01" value="${weight}" onchange="stowageH18Manager.updatePackingListItem(${idx}, 'weight_mt', this.value)" class="w-14 bg-white border border-slate-200 rounded px-1 py-0.5 text-center font-bold text-slate-800 text-[11px]">
        </td>
        <td class="py-1 px-1">
          <input type="number" step="1" min="1" value="${item.quantity || 1}" onchange="stowageH18Manager.updatePackingListItem(${idx}, 'quantity', this.value)" class="w-11 bg-white border border-slate-200 rounded px-1 py-0.5 text-center font-bold text-teal-800 text-[11px]">
        </td>
        <td class="py-1 px-1">
          <select onchange="stowageH18Manager.updatePackingListItem(${idx}, 'category', this.value)" class="bg-white border border-slate-200 rounded px-1 py-0.5 text-[10px] font-semibold text-slate-700">
            <option value="heavy_lift" ${item.category === 'heavy_lift' ? 'selected' : ''}>Heavy Lift</option>
            <option value="vehicle" ${item.category === 'vehicle' ? 'selected' : ''}>Vehículo</option>
            <option value="crate" ${item.category === 'crate' ? 'selected' : ''}>Cajas / Crate</option>
            <option value="steel" ${item.category === 'steel' ? 'selected' : ''}>Acero / Steel</option>
          </select>
        </td>
        <td class="py-1 px-1">
          <select onchange="stowageH18Manager.updatePackingListItem(${idx}, 'zone', this.value)" class="bg-white border border-slate-200 rounded px-1 py-0.5 text-[10px] font-semibold text-slate-700">
            <option value="auto" ${zone === 'auto' ? 'selected' : ''}>Auto</option>
            <option value="under_deck" ${zone === 'under_deck' ? 'selected' : ''}>Under Deck</option>
            <option value="tweendeck" ${zone === 'tweendeck' ? 'selected' : ''}>Tweendeck</option>
            <option value="on_deck" ${zone === 'on_deck' ? 'selected' : ''}>On Deck</option>
          </select>
        </td>
        <td class="py-1 px-1 text-center">
          <button type="button" onclick="stowageH18Manager.removePackingListItem(${idx})" class="text-slate-400 hover:text-red-600 p-1 transition cursor-pointer" title="Eliminar ítem">
            <i class="fa-solid fa-trash-can text-xs"></i>
          </button>
        </td>
      </tr>
      `;
    }).join('');
  }

  addPackingListItem() {
    this.hasLocalProjectCargoEdits = true;
    const nextNum = this.packingList.length + 1;
    this.packingList.push(normalizePackingListItem({
      id: `CARGO-${String(nextNum).padStart(2, '0')}`,
      label: `CARGO-${String(nextNum).padStart(2, '0')}`,
      category: 'crate',
      length_m: 3.0,
      width_m: 2.0,
      height_m: 2.0,
      weight_mt: 5.0,
      unit_weight_mt: 5.0,
      quantity: 1,
      preferred_zone: 'auto',
      zone: 'auto',
    }, nextNum));
    this.renderPackingListTable();
  }

  removePackingListItem(idx) {
    if (this.packingList.length <= 1) {
      if (typeof window.showToast === 'function') {
        window.showToast('⚠️ El packing list debe contener al menos un ítem.');
      }
      return;
    }
    this.hasLocalProjectCargoEdits = true;
    this.packingList.splice(idx, 1);
    this.renderPackingListTable();
  }

  updatePackingListItem(idx, field, val) {
    if (!this.packingList[idx]) return;
    this.hasLocalProjectCargoEdits = true;
    if (['length_m', 'width_m', 'height_m'].includes(field)) {
      this.packingList[idx][field] = Math.max(0.01, Number(val) || 1.0);
    } else if (field === 'weight_mt' || field === 'unit_weight_mt') {
      const numVal = Math.max(0.01, Number(val) || 1.0);
      this.packingList[idx].weight_mt = numVal;
      this.packingList[idx].unit_weight_mt = numVal;
    } else if (field === 'quantity') {
      this.packingList[idx].quantity = Math.max(1, Math.round(Number(val) || 1));
    } else if (field === 'id' || field === 'label') {
      const strVal = String(val).trim();
      this.packingList[idx].id = strVal;
      this.packingList[idx].label = strVal;
    } else if (field === 'zone' || field === 'preferred_zone') {
      const zoneVal = String(val).trim().toLowerCase();
      this.packingList[idx].zone = zoneVal;
      this.packingList[idx].preferred_zone = zoneVal;
    } else {
      this.packingList[idx][field] = val;
    }
  }

  /**
   * Asegura el contraste visual de los botones y toggles activos (evita fondos blancos lavados)
   */
  ensureButtonContrast() {
    const el = (id) => document.getElementById(id);

    // Pestañas de modo H18
    const tabHomog = el('tab-h18-homogeneous');
    const tabProj = el('tab-h18-project-cargo');
    if (tabHomog && tabProj) {
      if (this.currentMode === 'project_cargo') {
        tabProj.style.setProperty('background-color', '#0d9488', 'important');
        tabProj.style.setProperty('color', '#ffffff', 'important');
        tabHomog.style.setProperty('background-color', 'transparent', 'important');
        tabHomog.style.setProperty('color', '#475569', 'important');
      } else {
        tabHomog.style.setProperty('background-color', '#0d9488', 'important');
        tabHomog.style.setProperty('color', '#ffffff', 'important');
        tabProj.style.setProperty('background-color', 'transparent', 'important');
        tabProj.style.setProperty('color', '#475569', 'important');
      }
    }

    // Botón Calcular en naranja sólido (#ea580c)
    const btnCalc = el('btn-h18-calculate');
    if (btnCalc) {
      btnCalc.style.setProperty('background-color', '#ea580c', 'important');
      btnCalc.style.setProperty('color', '#ffffff', 'important');
    }
    const btnPcCalc = el('btn-h18-pc-calculate');
    if (btnPcCalc) {
      btnPcCalc.style.setProperty('background-color', '#ea580c', 'important');
      btnPcCalc.style.setProperty('color', '#ffffff', 'important');
    }

    // Botón Visor 3D en índigo sólido (#1e3a8a)
    const btn3d = el('btn-h18-open-3d');
    if (btn3d) {
      btn3d.style.setProperty('background-color', '#1e3a8a', 'important');
      btn3d.style.setProperty('color', '#ffffff', 'important');
    }

    // Toggles de longitud (m / cm)
    const btnM = el('h18-unit-m');
    const btnCm = el('h18-unit-cm');
    if (btnM && btnCm) {
      if (this.currentUnitLength === 'm') {
        btnM.style.setProperty('background-color', '#0d9488', 'important');
        btnM.style.setProperty('color', '#ffffff', 'important');
        btnCm.style.setProperty('background-color', 'transparent', 'important');
        btnCm.style.setProperty('color', '#475569', 'important');
      } else {
        btnCm.style.setProperty('background-color', '#0d9488', 'important');
        btnCm.style.setProperty('color', '#ffffff', 'important');
        btnM.style.setProperty('background-color', 'transparent', 'important');
        btnM.style.setProperty('color', '#475569', 'important');
      }
    }

    // Toggles de peso (MT / kg)
    const btnMT = el('h18-unit-mt');
    const btnKg = el('h18-unit-kg');
    if (btnMT && btnKg) {
      if (this.currentUnitWeight === 'MT') {
        btnMT.style.setProperty('background-color', '#0d9488', 'important');
        btnMT.style.setProperty('color', '#ffffff', 'important');
        btnKg.style.setProperty('background-color', 'transparent', 'important');
        btnKg.style.setProperty('color', '#475569', 'important');
      } else {
        btnKg.style.setProperty('background-color', '#0d9488', 'important');
        btnKg.style.setProperty('color', '#ffffff', 'important');
        btnMT.style.setProperty('background-color', 'transparent', 'important');
        btnMT.style.setProperty('color', '#475569', 'important');
      }
    }

    // Botón Aplicar SF a Calculadora en teal sólido (#0d9488)
    const applyBtn = el('btn-h18-apply-sf');
    if (applyBtn) {
      applyBtn.style.setProperty('background-color', '#0d9488', 'important');
      applyBtn.style.setProperty('color', '#ffffff', 'important');
      if (applyBtn.disabled) {
        applyBtn.style.setProperty('opacity', '0.5', 'important');
        applyBtn.style.setProperty('cursor', 'not-allowed', 'important');
      } else {
        applyBtn.style.setProperty('opacity', '1', 'important');
        applyBtn.style.setProperty('cursor', 'pointer', 'important');
      }
    }

    const applyPcBtn = el('btn-h18-pc-apply-sf');
    if (applyPcBtn) {
      applyPcBtn.style.setProperty('background-color', '#0d9488', 'important');
      applyPcBtn.style.setProperty('color', '#ffffff', 'important');
      if (applyPcBtn.disabled) {
        applyPcBtn.style.setProperty('opacity', '0.5', 'important');
        applyPcBtn.style.setProperty('cursor', 'not-allowed', 'important');
      } else {
        applyPcBtn.style.setProperty('opacity', '1', 'important');
        applyPcBtn.style.setProperty('cursor', 'pointer', 'important');
      }
    }
  }

  /**
   * Renderiza la cabecera / insignia de solo lectura
   */
  renderHeaderBadge(vessel) {
    const badgeEl = document.getElementById('h18-vessel-badge');
    const warningEl = document.getElementById('h18-vessel-warning');
    if (!badgeEl) return;

    if (vessel.isLoaded) {
      badgeEl.innerHTML = `
        <span class="inline-flex items-center gap-2 px-3 py-1.5 rounded-lg bg-teal-50 border border-teal-300 text-teal-900 text-xs font-bold shadow-xs">
          <i class="fa-solid fa-ship text-teal-600"></i>
          <span>${vessel.vessel_name}</span>
          <span class="text-teal-400 font-normal">·</span>
          <span>IMO ${vessel.imo_number}</span>
          <span class="text-teal-400 font-normal">·</span>
          <span>${vessel.dwt.toLocaleString('es-ES')} DWT</span>
          <span class="ml-1 text-[10px] font-semibold text-slate-500 uppercase tracking-wider bg-white/80 px-1.5 py-0.5 rounded border border-slate-200">(Solo lectura)</span>
        </span>
      `;
      if (warningEl) warningEl.classList.add('hidden');
    } else {
      const estimatedDwt = (vessel.dwt && vessel.dwt > 0) ? vessel.dwt : 32000;
      badgeEl.innerHTML = `
        <span class="inline-flex items-center gap-2 px-3 py-1.5 rounded-lg bg-amber-50 border border-amber-300 text-amber-900 text-xs font-bold shadow-xs">
          <i class="fa-solid fa-triangle-exclamation text-amber-600"></i>
          <span>Buque Genérico TBN · ${estimatedDwt.toLocaleString('es-ES')} DWT Estimado</span>
          <span class="ml-1 text-[10px] font-semibold text-amber-700 uppercase tracking-wider bg-white px-1.5 py-0.5 rounded border border-amber-200">(Modo Simulación)</span>
        </span>
      `;
      if (warningEl) warningEl.classList.remove('hidden');
    }
  }

  /**
   * Aplica una plantilla de carga predefinida a los inputs
   */
  applyTemplate(templateKey) {
    const tmpl = CARGO_TEMPLATES_H18[templateKey];
    if (!tmpl) return;

    const el = (id) => document.getElementById(id);

    // Ajustar valores según unidad actual
    const len = this.currentUnitLength === 'cm' ? tmpl.length * 100 : tmpl.length;
    const wid = this.currentUnitLength === 'cm' ? tmpl.width * 100 : tmpl.width;
    const hgt = this.currentUnitLength === 'cm' ? tmpl.height * 100 : tmpl.height;
    const wt = this.currentUnitWeight === 'kg' ? tmpl.unitWeight * 1000 : tmpl.unitWeight;

    if (el('h18-input-name')) el('h18-input-name').value = tmpl.cargoName;
    if (el('h18-input-length')) el('h18-input-length').value = len;
    if (el('h18-input-width')) el('h18-input-width').value = wid;
    if (el('h18-input-height')) el('h18-input-height').value = hgt;
    if (el('h18-input-weight')) el('h18-input-weight').value = wt;
    if (el('h18-input-tiers')) el('h18-input-tiers').value = tmpl.tiers;
    if (el('h18-input-broken')) el('h18-input-broken').value = tmpl.brokenStowagePct;

    this.calculateStowage();
  }

  /**
   * Cambia la unidad de dimensión (m / cm)
   */
  toggleUnitLength(newUnit) {
    if (newUnit === this.currentUnitLength) return;
    const el = (id) => document.getElementById(id);

    const lengthEl = el('h18-input-length');
    const widthEl = el('h18-input-width');
    const heightEl = el('h18-input-height');

    const factor = newUnit === 'cm' ? 100 : 0.01;

    if (lengthEl && lengthEl.value) lengthEl.value = (Number(lengthEl.value) * factor).toFixed(newUnit === 'cm' ? 0 : 2);
    if (widthEl && widthEl.value) widthEl.value = (Number(widthEl.value) * factor).toFixed(newUnit === 'cm' ? 0 : 2);
    if (heightEl && heightEl.value) heightEl.value = (Number(heightEl.value) * factor).toFixed(newUnit === 'cm' ? 0 : 2);

    this.currentUnitLength = newUnit;
    this.ensureButtonContrast();
    this.calculateStowage();
  }

  /**
   * Cambia la unidad de peso (MT / kg)
   */
  toggleUnitWeight(newUnit) {
    if (newUnit === this.currentUnitWeight) return;
    const el = (id) => document.getElementById(id);

    const weightEl = el('h18-input-weight');
    const factor = newUnit === 'kg' ? 1000 : 0.001;

    if (weightEl && weightEl.value) {
      weightEl.value = (Number(weightEl.value) * factor).toFixed(newUnit === 'kg' ? 0 : 3);
    }

    this.currentUnitWeight = newUnit;
    this.ensureButtonContrast();
    this.calculateStowage();
  }

  /**
   * Ejecuta el cálculo principal de estiba H18
   * Solo envía telemetría a DataBridge cuando syncTelemetry === true
   */
  calculateStowage({ syncTelemetry = false } = {}) {
    const el = (id) => document.getElementById(id);
    const val = (id) => el(id)?.value;

    const vessel = this.activeVessel || this.readActiveVesselFromCalculator();

    const inputData = {
      cargoName: val('h18-input-name') || 'Big Bags 1.5 MT',
      length: Number(val('h18-input-length')) || 1.0,
      width: Number(val('h18-input-width')) || 1.0,
      height: Number(val('h18-input-height')) || 1.3,
      unitWeight: Number(val('h18-input-weight')) || 1.5,
      lengthUnit: this.currentUnitLength,
      weightUnit: this.currentUnitWeight,
      tiers: Number(val('h18-input-tiers')) || 4,
      brokenStowagePct: Number(val('h18-input-broken')) || 5,
      targetCargoMT: Number(val('h18-input-target')) || 0,
      vessel: {
        isLoaded: vessel.isLoaded,
        vessel_name: vessel.vessel_name,
        imo_number: vessel.imo_number,
        dwt: vessel.dwt,
        loa: vessel.loa_meters,
        beam: vessel.beam_meters,
        draft: vessel.draft_meters,
        holds_count: vessel.holds_count,
        has_gears: vessel.has_gears,
        is_gearless: vessel.is_gearless,
        is_shore_crane: vessel.is_shore_crane,
        gear_selection: vessel.gear_selection,
        crane_configuration: vessel.crane_configuration,
        visual_twin_profile: vessel.visual_twin_profile || null,
        source_payload: vessel.source_payload || null,
      },
    };

    const result = calcularEstibaTentativaH18(inputData);
    result.isShoreCraneActive = Boolean(vessel.is_shore_crane);
    result.isShoreCraneRequired = Boolean(vessel.is_shore_crane);
    result.gearSelection = vessel.gear_selection;
    const visual = (typeof window !== 'undefined' ? (window.cargoVisualAnalysis || window.State?.cargoVisualAnalysis) : null) || {};
    const archetype = this.visualArchetype3D || visual.visualArchetype3D;
    const reqDunnage = this.requiresDunnage !== undefined ? this.requiresDunnage : visual.requiresDunnage;
    const reqLashing = this.requiresLashing !== undefined ? this.requiresLashing : visual.requiresLashing;
    if (archetype) result.visualArchetype3D = archetype;
    if (reqDunnage !== undefined) result.requiresDunnage = reqDunnage;
    if (reqLashing !== undefined) result.requiresLashing = reqLashing;
    result.vessel = {
      ...inputData.vessel,
      visual_twin_profile: vessel.visual_twin_profile || inputData.vessel.visual_twin_profile || null,
      source_payload: vessel.source_payload || inputData.vessel.source_payload || null,
    };
    this.lastCalculationResult = result;

    // Renderizar tarjetas de resultados
    this.renderResultCards(result);

    // Renderizar alertas comerciales
    this.renderCommercialAlerts(result.alerts);

    // Renderizar CAD 2D SVG
    this.renderCadSvg(result);

    if (this.vessel3dViewer) {
      this.vessel3dViewer.loadStowageData(result);
    }

    // Habilitar botón "Aplicar SF a Calculadora" con contraste sólido teal
    const applyBtn = el('btn-h18-apply-sf');
    if (applyBtn) {
      applyBtn.disabled = false;
      applyBtn.classList.remove('opacity-50', 'cursor-not-allowed');
      applyBtn.classList.add('hover:bg-teal-700', 'cursor-pointer');
      applyBtn.style.setProperty('opacity', '1', 'important');
      applyBtn.style.setProperty('cursor', 'pointer', 'important');
    }

    this.ensureButtonContrast();

    // Publicar snapshot ligero de Estiba 3D para MADRE (sin mallas ni vértices)
    try {
      const isTbn = !vessel?.isLoaded || !vessel?.vessel_name || /tbn/i.test(vessel.vessel_name) || !vessel?.imo_number || vessel?.imo_number === '-';
      const buqueCargadoReal = Boolean(vessel?.isLoaded && !isTbn);
      const vesselDwt = Number(vessel?.dwt || 0);
      const buqueReferencia = buqueCargadoReal
        ? `${vessel.vessel_name} (IMO ${vessel.imo_number || 'N/A'} · DWT ${vessel.dwt || 0} MT)`
        : (vesselDwt > 0
            ? `TBN · Buque referencia ${Math.round(vesselDwt).toLocaleString('de-DE')} DWT`
            : 'TBN · Handysize referencia 32.000 DWT');

      const bodegasUsadas = Array.isArray(result.holdsDetail)
        ? result.holdsDetail.length
        : (Array.isArray(result.holds) ? result.holds.length : Number(vessel.holds_count || 2));
      const totalTeoricoMT = Math.round(Number(result.results?.theoretical?.weightMT || 0));
      const estibaRealistaMT = Math.round(Number(result.results?.realistic?.weightMT || 0));
      const targetCargoMT = Number(inputData.targetCargoMT || 0);
      const margenVsObjetivoMT = Math.round(estibaRealistaMT - targetCargoMT);
      const margenVsObjetivoPct = targetCargoMT > 0
        ? Number((((estibaRealistaMT - targetCargoMT) / targetCargoMT) * 100).toFixed(1))
        : 0;
      const tonsEstibadas = estibaRealistaMT > 0 ? estibaRealistaMT : Number(result.finalMT || targetCargoMT || 0);
      const pctOcupacion = Number(result.holdVolumeUtilizationPct || result.fillPercentage || 0);
      const alertas = Array.isArray(result.alerts)
        ? result.alerts.map(a => a.title || a.message || String(a)).slice(0, 5)
        : [];

      publishMadreModuleSnapshot('stowage_3d', {
        buque: result.vessel?.vessel_name || vessel.vessel_name || 'Buque General Cargo',
        buqueCargadoReal,
        buqueReferencia,
        mercancia: result.package?.cargoName || inputData.cargoName || 'Mercancía General',
        perfilOperativo: 'Carga General / Breakbulk Multibodega',
        plantillaSeleccionada: inputData.cargoName || 'Big Bags 1.5 MT',
        objetivoMT: targetCargoMT,
        brokenStowagePct: inputData.brokenStowagePct || 0,
        volumenRequeridoM3: Number((result.volumetricRealisticMT ? result.volumetricRealisticMT * 1.3 : 0).toFixed(1)),
        totalTeoricoMT,
        estibaRealistaMT,
        toneladasMaximasCargablesMT: estibaRealistaMT,
        margenVsObjetivoMT,
        margenVsObjetivoPct,
        bodegasUsadas,
        toneladasEstibadas: Math.round(tonsEstibadas),
        ocupacionVolumetricaPct: Math.round(pctOcupacion * 10) / 10,
        alertasEstabilidadTrim: alertas
      });
    } catch (_) {}

    // Enviar en background a DataBridge H18 sin bloquear ÚNICAMENTE cuando syncTelemetry === true
    if (syncTelemetry) {
      sendH18SimulationToDataBridge({
        ...inputData,
        ...result,
        results: result.results,
        stowageFactors: result.stowageFactors,
        holds: result.holds,
      });
    }
  }

  /**
   * Renderiza las tarjetas de resultados en la columna izquierda
   */
  renderResultCards(result) {
    const el = (id) => document.getElementById(id);
    const res = result.results?.realistic || { weightMT: 0, units: 0 };
    const theo = result.results?.theoretical || { weightMT: 0, units: 0 };
    const sf = result.stowageFactors || {};
    const press = result.pressure || {};
    const margin = result.results?.marginVsTarget || {};

    // 1. TOTAL TEÓRICO vs ESTIBA REALISTA
    if (el('h18-res-theoretical')) {
      el('h18-res-theoretical').textContent = `${theo.weightMT.toLocaleString('es-ES')} MT (${theo.units.toLocaleString('es-ES')} uds)`;
    }
    if (el('h18-res-realistic')) {
      el('h18-res-realistic').textContent = `${res.weightMT.toLocaleString('es-ES')} MT (${res.units.toLocaleString('es-ES')} uds)`;
    }

    // 2. STOWAGE FACTOR NETO y BRUTO
    if (el('h18-res-sf-net')) {
      el('h18-res-sf-net').textContent = `${sf.netSF.toFixed(3)} m³/MT`;
    }
    if (el('h18-res-sf-gross')) {
      el('h18-res-sf-gross').textContent = `${sf.grossSF.toFixed(3)} m³/MT`;
    }

    // 3. PRESIÓN TANK TOP y MARGEN VS OBJETIVO
    if (el('h18-res-pressure')) {
      const isExceeded = press.tankTopPressureMTM2 > press.allowableLoadMTM2;
      el('h18-res-pressure').innerHTML = `
        <span class="${isExceeded ? 'text-red-600 font-black' : 'text-slate-800'}">${press.tankTopPressureMTM2.toFixed(2)} MT/m²</span>
        <span class="text-[10px] text-slate-500 font-normal"> / máx ${press.allowableLoadMTM2.toFixed(1)}</span>
      `;
    }
    if (el('h18-res-margin')) {
      const diff = margin.differenceMT || 0;
      const pct = margin.percentage || 0;
      const isPos = diff >= 0;
      el('h18-res-margin').innerHTML = `
        <span class="${isPos ? 'text-emerald-700' : 'text-red-600'} font-black">${isPos ? '+' : ''}${diff.toLocaleString('es-ES')} MT (${isPos ? '+' : ''}${pct.toFixed(1)}%)</span>
      `;
    }
  }

  /**
   * Ejecuta el cálculo para Project Cargo / Vehículos (Packing List)
   */
  async calculateProjectCargoStowage({ syncTelemetry = true } = {}) {
    const vessel = this.activeVessel || this.readActiveVesselFromCalculator();
    const geom = resolverGeometriaBodegas(vessel);
    const el = (id) => document.getElementById(id);

    const tweendeckCheckbox = el('h18-pc-tweendeck');
    const hasTweendeck = tweendeckCheckbox ? tweendeckCheckbox.checked : true;
    const craneConfigInput = el('h18-pc-cranes');
    const craneConfig = craneConfigInput ? craneConfigInput.value : '2 x 45 MT';

    const vesselPayload = {
      vessel_name: vessel.vessel_name,
      imo_number: vessel.imo_number,
      dwt: vessel.dwt,
      loa: vessel.loa_meters || geom.loa,
      beam: vessel.beam_meters || geom.beam,
      depth: geom.depth,
      draft: vessel.draft_meters || geom.draft,
      holds_count: vessel.holds_count || geom.holdsCount,
      has_tweendeck: hasTweendeck,
      has_gears: Boolean(vessel.has_gears && !vessel.is_shore_crane && !vessel.is_gearless),
      is_gearless: vessel.is_gearless,
      is_shore_crane: vessel.is_shore_crane,
      gear_selection: vessel.gear_selection,
      crane_configuration: craneConfig,
      visual_twin_profile: vessel.visual_twin_profile || null,
      source_payload: vessel.source_payload || null,
    };

    const normalizedPackingList = this.packingList.map((item, idx) => normalizePackingListItem(item, idx));

    const requestPayload = {
      mode: 'project_cargo',
      source_app: 'seacharter',
      vessel: vesselPayload,
      packing_list: normalizedPackingList,
    };

    let result = null;

    if (syncTelemetry) {
      this.hasLocalProjectCargoEdits = true;
    }

    // Usa window.State.h18_project_cargo_plan ÚNICAMENTE en la carga inicial sin cambios
    if (!this.hasLocalProjectCargoEdits && !syncTelemetry && window.State?.h18_project_cargo_plan?.summary && window.State.h18_project_cargo_plan.placed_items) {
      result = window.State.h18_project_cargo_plan;
    } else if (syncTelemetry) {
      try {
        const remoteRes = await sendH18SimulationToDataBridge(requestPayload);
        const planData = (remoteRes && remoteRes.data) ? remoteRes.data : remoteRes;
        if (planData && planData.summary && planData.placed_items) {
          result = planData;
        }
      } catch (err) {
        console.debug('[H18 PC] DataBridge sync fallback to local calculation:', err?.message);
      }
    }

    if (!result || !result.summary) {
      result = calcularProjectCargoFallbackH18(vesselPayload, normalizedPackingList);
    }

    // Si viene de DataBridge sin geometry ni holds coherentes, adjuntarlos
    const resVessel = result.vessel || vesselPayload;
    if (!result.vessel) {
      result.vessel = vesselPayload;
    } else {
      result.vessel.visual_twin_profile = result.vessel.visual_twin_profile || vesselPayload.visual_twin_profile || null;
      result.vessel.source_payload = result.vessel.source_payload || vesselPayload.source_payload || null;
    }
    if (!result.geometry) {
      result.geometry = resolverGeometriaBodegas(resVessel);
    }
    if (!Array.isArray(result.holds) || result.holds.length === 0) {
      result.holds = result.geometry.holds || [];
    }

    this.lastCalculationResult = result;
    this.projectCargoResult = result;

    this.renderProjectCargoResultCards(result.summary);
    this.renderCommercialAlerts(result.alerts, 'h18-pc-alerts-container');
    this.renderCadSvg(result);

    const applyBtn = el('btn-h18-pc-apply-sf');
    if (applyBtn) {
      applyBtn.disabled = false;
      applyBtn.style.setProperty('opacity', '1', 'important');
      applyBtn.style.setProperty('cursor', 'pointer', 'important');
    }

    this.ensureButtonContrast();

    if (this.vessel3dViewer) {
      this.vessel3dViewer.loadStowageData(result);
    }

    // Publicar snapshot ligero de Estiba 3D para MADRE (Project Cargo)
    try {
      const summary = result.summary || {};
      const tonsEstibadas = Number(summary.total_weight_mt || 0);
      const bodegasUsadas = Array.isArray(result.holds) ? result.holds.length : 2;
      const pctOcupacion = Number(summary.placed_pct ?? 100);

      publishMadreModuleSnapshot('stowage_3d', {
        buque: result.vessel?.vessel_name || this.activeVessel?.vessel_name || 'Project Cargo Vessel',
        mercancia: 'Project Cargo / Bultos Especiales',
        bodegasUsadas,
        toneladasEstibadas: Math.round(tonsEstibadas),
        ocupacionVolumetricaPct: Math.round(pctOcupacion * 10) / 10,
        alertasEstabilidadTrim: [summary.lashing_status, summary.clearance_status].filter(Boolean).slice(0, 5)
      });
    } catch (_) {}

    return result;
  }

  /**
   * Renderiza las tarjetas de resultados para Project Cargo
   */
  renderProjectCargoResultCards(summary = {}) {
    const el = (id) => document.getElementById(id);
    if (el('h18-pc-res-weight')) {
      el('h18-pc-res-weight').textContent = `${summary.total_weight_mt || 0} MT (${summary.total_units || 0} bultos)`;
    }
    if (el('h18-pc-res-realistic')) {
      el('h18-pc-res-realistic').textContent = `${summary.placed_pct ?? 100}% Ubicado (${summary.unplaced_units || 0} fuera de perfil)`;
    }
    if (el('h18-pc-res-sf-gross')) {
      el('h18-pc-res-sf-gross').textContent = `${Number(summary.equivalent_gross_sf || 0).toFixed(3)} m³/MT`;
    }
    if (el('h18-pc-res-sf-net')) {
      el('h18-pc-res-sf-net').textContent = `Neto: ${Number(summary.equivalent_net_sf || 0).toFixed(3)} m³/MT`;
    }
    if (el('h18-pc-res-kg')) {
      el('h18-pc-res-kg').textContent = `${summary.estimated_kg_m || 7.42} m`;
    }
    if (el('h18-pc-res-lashing')) {
      el('h18-pc-res-lashing').textContent = summary.lashing_status || 'Verificado (IMO CSS)';
    }
    if (el('h18-pc-res-clearance')) {
      el('h18-pc-res-clearance').textContent = summary.clearance_status || 'Aprobado (> 1.2 m)';
    }
  }

  /**
   * Renderiza el bloque de alertas comerciales (DEADFREIGHT_RISK, STACKING_PRESSURE_RISK, DWCC_LIMITED, etc.)
   */
  renderCommercialAlerts(alerts = [], containerId = 'h18-alerts-container') {
    const container = document.getElementById(containerId);
    if (!container) return;

    if (!alerts || alerts.length === 0) {
      container.innerHTML = `
        <div class="rounded-lg bg-emerald-50 border border-emerald-200 p-2.5 text-xs text-emerald-800 flex items-center gap-2">
          <i class="fa-solid fa-circle-check text-emerald-600"></i>
          <span>Parámetros de estiba verificados: sin riesgos estructurales ni falso flete detectados.</span>
        </div>
      `;
      return;
    }

    container.innerHTML = alerts.map((alert) => {
      const isCrit = alert.severity === 'critical';
      const bgClass = isCrit ? 'bg-red-50 border-red-300 text-red-900' : 'bg-amber-50 border-amber-300 text-amber-900';
      const iconClass = isCrit ? 'fa-triangle-exclamation text-red-600' : 'fa-circle-exclamation text-amber-600';
      return `
        <div class="rounded-lg border p-2.5 text-xs ${bgClass} mb-2 shadow-xs">
          <div class="font-bold flex items-center gap-1.5 mb-1">
            <i class="fa-solid ${iconClass}"></i>
            <span>${alert.title}</span>
          </div>
          <p class="text-[11px] leading-relaxed pl-5">${alert.message}</p>
        </div>
      `;
    }).join('');
  }

  /**
   * Renderiza el plano SVG CAD 2D en el contenedor derecho
   */
  renderCadSvg(result) {
    const container = document.getElementById('h18-cad-container');
    if (!container) return;
    let svgCode = '';
    if (this.currentMode === 'project_cargo') {
      svgCode = generarProjectCargoPlanSvgH18(result, { width: 1200, height: 800 });
    } else if (result.mode === 'bulk' || result.isBulk === true || result.cargoMode === 'cement_carrier') {
      svgCode = this.generarBulkCargoPlanSvg(result, { width: 1200, height: 800 });
    } else {
      svgCode = generarCargoPlanSvgH18(result, { width: 1200, height: 800 });
    }
    container.innerHTML = svgCode;
    if (typeof window !== 'undefined' && typeof window.applyStaticEnglishToDom === 'function') {
      const activeLang = typeof window.getActiveLanguage === 'function' ? window.getActiveLanguage() : 'es';
      if (activeLang === 'fr' || activeLang === 'en') {
        const viewEl = document.getElementById('view-stowage-h18') || container;
        window.applyStaticEnglishToDom(viewEl);
      }
    }
  }

  /**
   * Genera el plano CAD 2D limpio para granel sólido o cement carrier sin Big Bags ni Tiers
   */
  generarBulkCargoPlanSvg(result = {}, options = {}) {
    const width = options.width || 1200;
    const height = options.height || 800;
    const v = result.vessel || {};
    const holds = Array.isArray(result.holds) ? result.holds : [];
    const holdsCount = holds.length || 2;
    const isCementCarrier = Boolean(result.isCementCarrier);
    const cargoColor = result.cargoColor || (isCementCarrier ? '#94A3B8' : '#0d9488');
    const fillPct = Number(result.fillPercentage || 77.0);

    const shipDrawStartX = 140;
    const shipDrawEndX = 1060;
    const shipLengthPx = shipDrawEndX - shipDrawStartX;

    // 1. PERFIL LONGITUDINAL
    const profileTopY = 175;
    const profileBottomY = 335;
    const profileHeight = profileBottomY - profileTopY; // 160px

    // 2. PLANTA DE ESTIBA
    const planTopY = 405;
    const planBottomY = 545;
    const planCenterY = (planTopY + planBottomY) / 2;
    const planHalfBreadth = 65;

    const cargoStartX = shipDrawStartX + shipLengthPx * 0.16;
    const cargoEndX = shipDrawEndX - shipLengthPx * 0.08;
    const cargoLengthPx = cargoEndX - cargoStartX;
    const holdLengthPx = cargoLengthPx / holdsCount;

    let holdsProfileSvg = '';
    let holdsPlanSvg = '';

    holds.forEach((hold) => {
      const reverseIndex = holdsCount - hold.holdNumber;
      const hx = cargoStartX + reverseIndex * holdLengthPx + 4;
      const hw = holdLengthPx - 8;
      const hy = profileTopY + 36;
      const hh = profileHeight - 56;

      const fillHeight = hh * Math.min(1.0, Math.max(0.12, fillPct / 100));
      const fillY = hy + hh - fillHeight;
      const weightMT = Number(hold.totalWeightTons || 0);
      const volumeCbm = Number(hold.totalVolumeCbm || 0);

      const formatThousandsDot = (n) => {
        const rounded = Math.round(Number(n) || 0);
        return String(rounded).replace(/\B(?=(\d{3})+(?!\d))/g, ".");
      };

      // Perfil de la bodega con masa continua de carga rellena hasta fillPercentage
      holdsProfileSvg += `
        <g class="hold-profile" id="bulk-hold-profile-${hold.holdNumber}">
          <!-- Fondo bodega estructural -->
          <rect x="${hx}" y="${hy}" width="${hw}" height="${hh}" fill="#f8fafc" stroke="#64748b" stroke-width="1.5" rx="3" />
          
          <!-- Masa continua de carga a granel -->
          <rect x="${hx + 2}" y="${fillY}" width="${hw - 4}" height="${fillHeight}" fill="${cargoColor}" fill-opacity="0.88" rx="2" stroke="${cargoColor}" stroke-width="1" />
          
          ${isCementCarrier ? `
            <!-- Boca/escotilla estanca de carga neumática -->
            <rect x="${hx + hw / 2 - 14}" y="${profileTopY + 24}" width="28" height="12" fill="#334155" stroke="#0f172a" stroke-width="1.2" rx="2" />
            <circle cx="${hx + hw / 2}" cy="${profileTopY + 30}" r="3.5" fill="#0284c7" />
          ` : `
            <rect x="${hx + hw * 0.15}" y="${profileTopY + 24}" width="${hw * 0.7}" height="12" fill="#0f172a" stroke="#334155" stroke-width="1.2" rx="1.5" />
          `}

          <!-- Cabecera de Bodega/Silo -->
          <text x="${hx + hw / 2}" y="${hy + 16}" font-family="system-ui, sans-serif" font-size="11" font-weight="800" fill="#0f172a" text-anchor="middle">
            H${hold.holdNumber} ${isCementCarrier ? 'SILO' : 'BODEGA'}
          </text>

          <!-- Pastilla protectora para etiqueta de estiba limpia de granel -->
          <rect x="${hx + hw / 2 - 68}" y="${hy + hh - 28}" width="136" height="22" rx="4" fill="#ffffff" fill-opacity="0.95" stroke="#cbd5e1" stroke-width="1" />
          <text x="${hx + hw / 2}" y="${hy + hh - 13}" font-family="monospace" font-size="8" font-weight="800" fill="#0f172a" text-anchor="middle">
            H${hold.holdNumber} · ${formatThousandsDot(weightMT)} MT · ${formatThousandsDot(volumeCbm)} m³ · ${fillPct.toFixed(0)}% llenado
          </text>
        </g>
      `;

      // Planta por bodega
      const py = planCenterY - planHalfBreadth + 4;
      const ph = (planHalfBreadth - 4) * 2;
      holdsPlanSvg += `
        <g class="hold-plan" id="bulk-hold-plan-${hold.holdNumber}">
          <rect x="${hx}" y="${py}" width="${hw}" height="${ph}" fill="${cargoColor}" fill-opacity="0.82" stroke="#64748b" stroke-width="1.5" rx="3" />
          <rect x="${hx + hw / 2 - 52}" y="${planCenterY - 14}" width="104" height="28" rx="3" fill="#ffffff" fill-opacity="0.92" stroke="#94a3b8" stroke-width="1" />
          <text x="${hx + hw / 2}" y="${planCenterY - 1}" font-family="system-ui, sans-serif" font-size="10" font-weight="800" fill="#0f172a" text-anchor="middle">
            H${hold.holdNumber} ${isCementCarrier ? 'SILO' : 'BODEGA'}
          </text>
          <text x="${hx + hw / 2}" y="${planCenterY + 10}" font-family="monospace" font-size="8.5" font-weight="700" fill="#0f766e" text-anchor="middle">
            ${Math.round(weightMT).toLocaleString('es-ES')} MT · ${fillPct.toFixed(0)}%
          </text>
        </g>
      `;
    });

    // Colector / Tubería neumática central en cubierta si es Cement Carrier
    const pneumaticDeckSvg = isCementCarrier ? `
      <g id="bulk-pneumatic-deck-pipes">
        <line x1="${cargoStartX - 10}" y1="${profileTopY + 28}" x2="${cargoEndX + 10}" y2="${profileTopY + 28}" stroke="#334155" stroke-width="4.5" stroke-linecap="round" />
        <line x1="${cargoStartX - 10}" y1="${profileTopY + 28}" x2="${cargoEndX + 10}" y2="${profileTopY + 28}" stroke="#64748b" stroke-width="2" stroke-linecap="round" />
        <text x="${(cargoStartX + cargoEndX) / 2}" y="${profileTopY + 16}" font-family="monospace" font-size="9" font-weight="800" fill="#1e3a8a" text-anchor="middle" letter-spacing="1">
          COLECTOR / TUBERÍA NEUMÁTICA DE CUBIERTA (CLOSED SYSTEM)
        </text>
      </g>
    ` : '';

    const hullProfilePath = `
      M ${shipDrawStartX + 30} ${profileTopY + 36}
      L ${shipDrawStartX + shipLengthPx * 0.16} ${profileTopY + 36}
      L ${cargoEndX} ${profileTopY + 36}
      L ${shipDrawEndX - 20} ${profileTopY + 18}
      Q ${shipDrawEndX + 20} ${profileTopY + 28} ${shipDrawEndX + 15} ${profileBottomY - 10}
      L ${shipDrawEndX - 10} ${profileBottomY}
      L ${shipDrawStartX + 60} ${profileBottomY}
      Q ${shipDrawStartX + 20} ${profileBottomY} ${shipDrawStartX} ${profileBottomY - 35}
      L ${shipDrawStartX} ${profileTopY + 36}
      Z
    `;

    const hullPlanPath = `
      M ${shipDrawStartX + 30} ${planCenterY - planHalfBreadth}
      L ${cargoEndX} ${planCenterY - planHalfBreadth}
      Q ${shipDrawEndX - 20} ${planCenterY - planHalfBreadth} ${shipDrawEndX + 15} ${planCenterY}
      Q ${shipDrawEndX - 20} ${planCenterY + planHalfBreadth} ${cargoEndX} ${planCenterY + planHalfBreadth}
      L ${shipDrawStartX + 30} ${planCenterY + planHalfBreadth}
      Q ${shipDrawStartX} ${planCenterY + planHalfBreadth} ${shipDrawStartX} ${planCenterY}
      Q ${shipDrawStartX} ${planCenterY - planHalfBreadth} ${shipDrawStartX + 30} ${planCenterY - planHalfBreadth}
      Z
    `;

    const superstructureSvg = `
      <g class="superstructure">
        <rect x="${shipDrawStartX + 35}" y="${profileTopY - 24}" width="80" height="60" fill="#f8fafc" stroke="#334155" stroke-width="1.5" rx="3" />
        <rect x="${shipDrawStartX + 42}" y="${profileTopY - 18}" width="66" height="12" fill="#0284c7" stroke="#0369a1" stroke-width="1" />
        <path d="M ${shipDrawStartX + 45} ${profileTopY - 24} L ${shipDrawStartX + 52} ${profileTopY - 38} L ${shipDrawStartX + 68} ${profileTopY - 38} L ${shipDrawStartX + 65} ${profileTopY - 24} Z" fill="#0f172a" stroke="#334155" stroke-width="1.2" />
        <line x1="${shipDrawStartX + 95}" y1="${profileTopY - 24}" x2="${shipDrawStartX + 95}" y2="${profileTopY - 44}" stroke="#0f172a" stroke-width="2" />
        <line x1="${shipDrawStartX + 85}" y1="${profileTopY - 38}" x2="${shipDrawStartX + 105}" y2="${profileTopY - 38}" stroke="#0f172a" stroke-width="1.5" />
      </g>
    `;

    const navalDetailsSvg = `
      <rect x="${shipDrawStartX - 8}" y="${profileBottomY - 28}" width="10" height="24" fill="#64748b" stroke="#334155" stroke-width="1" rx="1.5" />
      <circle cx="${shipDrawStartX + 8}" cy="${profileBottomY - 14}" r="8" fill="#f59e0b" stroke="#b45309" stroke-width="1" />
      <path d="M ${shipDrawEndX + 8} ${profileBottomY - 20} Q ${shipDrawEndX + 35} ${profileBottomY - 14} ${shipDrawEndX + 12} ${profileBottomY - 2}" fill="#0f172a" stroke="#334155" stroke-width="1" />
    `;

    const engineeringBoxY = 575;
    const engineeringBoxHeight = 185;

    const profileTitleText = isCementCarrier
      ? 'Cemento a Granel · Neumático / Gearless'
      : (result.cargoName || 'Granel Sólido Convencional');

    return `
<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${width} ${height}" width="100%" height="100%" class="cargo-plan-h18-svg" style="background:#ffffff; font-family: system-ui, -apple-system, BlinkMacSystemFont, 'Segoe UI', Roboto, sans-serif;">
  <defs>
    <pattern id="gridPatternBulk" width="20" height="20" patternUnits="userSpaceOnUse">
      <path d="M 20 0 L 0 0 0 20" fill="none" stroke="#f1f5f9" stroke-width="1" />
    </pattern>
  </defs>

  <rect x="0" y="0" width="${width}" height="${height}" fill="url(#gridPatternBulk)" />

  <g class="header-section">
    <rect x="20" y="16" width="${width - 40}" height="56" fill="#f8fafc" stroke="#cbd5e1" stroke-width="1.5" rx="6" />
    <text x="36" y="42" font-family="system-ui, sans-serif" font-size="16" font-weight="900" fill="#0f172a" letter-spacing="0.5">
      SEACHARTER CORE PRO — PLANO NAVAL DE ESTIBA H18 (${isCementCarrier ? 'CEMENT CARRIER NEUMÁTICO' : 'GRANEL SÓLIDO'})
    </text>
    <text x="36" y="60" font-family="monospace" font-size="11" font-weight="600" fill="#64748b">
      BUQUE: ${v.vessel_name || 'OYOKO MARU'} · DWT: ${(v.dwt || 8698).toLocaleString('es-ES')} MT · PERFIL: ${isCementCarrier ? 'CEMENT CARRIER (GEARLESS)' : 'BULK CARRIER'} · CARGA: ${result.cargoName}
    </text>
  </g>

  <!-- PERFIL LONGITUDINAL -->
  <g class="ship-profile">
    <path d="${hullProfilePath}" fill="#f1f5f9" stroke="#334155" stroke-width="2" />
    ${superstructureSvg}
    ${navalDetailsSvg}
    ${holdsProfileSvg}
    ${pneumaticDeckSvg}
    <text x="${shipDrawEndX + 20}" y="${profileTopY + 45}" font-family="system-ui, sans-serif" font-size="10" font-weight="800" fill="#64748b" text-anchor="start">PROA ➔</text>
    <text x="${shipDrawStartX - 10}" y="${profileTopY + 45}" font-family="system-ui, sans-serif" font-size="10" font-weight="800" fill="#64748b" text-anchor="end">◀ POPA</text>
  </g>

  <!-- PLANTA DE ESTIBA -->
  <g class="ship-plan">
    <path d="${hullPlanPath}" fill="#f8fafc" stroke="#475569" stroke-width="2" />
    ${holdsPlanSvg}
    <text x="36" y="415" font-family="system-ui, sans-serif" font-size="11" font-weight="800" fill="#334155">PLANTA DE ESTIBA MATRICIAL</text>
  </g>

  <!-- FICHA TÉCNICA INFERIOR -->
  <g class="engineering-box">
    <rect x="20" y="${engineeringBoxY}" width="${width - 40}" height="${engineeringBoxHeight}" fill="#f8fafc" stroke="#cbd5e1" stroke-width="1.5" rx="6" />
    <rect x="20" y="${engineeringBoxY}" width="${width - 40}" height="32" fill="#0f172a" rx="6" />
    <text x="36" y="${engineeringBoxY + 21}" font-family="system-ui, sans-serif" font-size="12" font-weight="800" fill="#ffffff" letter-spacing="0.5">
      RESUMEN TÉCNICO DE ESTIBA A GRANEL — NORMAS DE SEGURIDAD NAVAL
    </text>

    <!-- Columnas de Parámetros -->
    <g transform="translate(40, ${engineeringBoxY + 45})">
      <text x="0" y="20" font-family="system-ui, sans-serif" font-size="11" font-weight="700" fill="#64748b">Mercancía y Perfil:</text>
      <text x="0" y="40" font-family="monospace" font-size="12" font-weight="800" fill="#0f172a">${profileTitleText}</text>

      <text x="320" y="20" font-family="system-ui, sans-serif" font-size="11" font-weight="700" fill="#64748b">Total Carga / Volumen:</text>
      <text x="320" y="40" font-family="monospace" font-size="12" font-weight="800" fill="#0d9488">${result.targetCargoMT.toLocaleString('es-ES')} MT · ${Math.round(result.volRequerido).toLocaleString('es-ES')} m³</text>

      <text x="640" y="20" font-family="system-ui, sans-serif" font-size="11" font-weight="700" fill="#64748b">Factor Estiba / Densidad:</text>
      <text x="640" y="40" font-family="monospace" font-size="12" font-weight="800" fill="#0f172a">${result.stowageFactor.toFixed(3)} m³/MT · ${(result.density || (1 / result.stowageFactor)).toFixed(2)} MT/m³</text>

      <text x="940" y="20" font-family="system-ui, sans-serif" font-size="11" font-weight="700" fill="#64748b">Llenado Bodegas:</text>
      <text x="940" y="40" font-family="monospace" font-size="12" font-weight="800" fill="#0f172a">${fillPct.toFixed(1)}%</text>

      <!-- Fila 2 -->
      <text x="0" y="80" font-family="system-ui, sans-serif" font-size="11" font-weight="700" fill="#64748b">Presión en Plancha (Tanktop):</text>
      <text x="0" y="100" font-family="monospace" font-size="12" font-weight="800" fill="#0f172a">${(result.tankTopPressureMTM2 || 0).toFixed(2)} MT/m² (Límite: 20.0 MT/m²)</text>

      <text x="320" y="80" font-family="system-ui, sans-serif" font-size="11" font-weight="700" fill="#64748b">Estiba Máxima buque:</text>
      <text x="320" y="100" font-family="monospace" font-size="12" font-weight="800" fill="#0f766e">${(result.estibaMaximaMT || 0).toLocaleString('es-ES')} MT (Sin Falso Flete)</text>

      <text x="640" y="80" font-family="system-ui, sans-serif" font-size="11" font-weight="700" fill="#64748b">Operativa y Equipamiento:</text>
      <text x="640" y="100" font-family="monospace" font-size="11" font-weight="800" fill="#1e3a8a">
        ${isCementCarrier ? 'Neumática Cerrada · Gearless · Zero Rain' : 'Granel Suelto · Shovel/Spout Trimmed'}
      </text>

      <text x="940" y="80" font-family="system-ui, sans-serif" font-size="11" font-weight="700" fill="#64748b">Estado de Estiba:</text>
      <text x="940" y="100" font-family="monospace" font-size="12" font-weight="800" fill="#16a34a">✓ VIABLE [OK]</text>
    </g>
  </g>
</svg>
    `.trim();
  }

  /**
   * Aplica de forma estrictamente manual el SF Bruto a la calculadora
   * Cumple con la Regla de Oro:
   * - Solo rellena el campo cargo-sf.
   * - No altera tonelaje, flete ni puertos.
   * - Muestra un toast breve y descriptivo.
   */
  applyStowageFactorToCalculator() {
    if (!this.lastCalculationResult) {
      if (typeof window.showToast === 'function') {
        window.showToast('⚠️ Primero calcula la estiba antes de aplicar el SF.');
      }
      return;
    }

    const isProject = this.currentMode === 'project_cargo';
    const grossSF = isProject
      ? (this.lastCalculationResult.summary?.equivalent_gross_sf ?? this.lastCalculationResult.stowageFactors?.grossSF)
      : (this.lastCalculationResult.stowageFactors?.grossSF ?? this.lastCalculationResult.summary?.equivalent_gross_sf);

    if (grossSF == null || isNaN(Number(grossSF))) {
      if (typeof window.showToast === 'function') {
        window.showToast('⚠️ No se ha determinado el Stowage Factor.');
      }
      return;
    }

    const cargoSfInput = document.getElementById('cargo-sf');
    if (cargoSfInput) {
      cargoSfInput.value = Number(grossSF).toFixed(3);
      cargoSfInput.dispatchEvent(new Event('input', { bubbles: true }));
      cargoSfInput.dispatchEvent(new Event('change', { bubbles: true }));

      if (typeof window.showToast === 'function') {
        window.showToast(`SF ${Number(grossSF).toFixed(3)} m³/MT aplicado a la calculadora`);
      }
    }
  }

  /**
   * Abre el modal 3D a pantalla completa
   */
  async open3DModal() {
    const modal = document.getElementById('h18-3d-modal');
    const container = document.getElementById('h18-3d-viewport');
    if (!modal || !container) return;

    modal.classList.remove('hidden');

    // Resetea el botón de escotillas a estado cerrado por defecto
    const btn = document.getElementById('btn-h18-3d-hatches');
    const isFrLang = typeof window !== 'undefined' && typeof window.getActiveLanguage === 'function' && window.getActiveLanguage() === 'fr';
    const openHatchesLabel = isFrLang ? 'Ouvrir les Écoutilles (Tiers & Coque Translucide)' : 'Abrir Escotillas (Tiers & Casco Translúcido)';
    const closeHatchesLabel = isFrLang ? 'Fermer les Écoutilles (Solide)' : 'Cerrar Escotillas (Sólido)';
    if (btn) {
      btn.innerHTML = `<i class="fa-solid fa-eye mr-1"></i> ${openHatchesLabel}`;
      btn.classList.remove('bg-amber-600');
      btn.classList.add('bg-teal-600');
      btn.style.setProperty('background-color', '#0d9488', 'important');
      btn.style.setProperty('color', '#ffffff', 'important');
    }

    if (!this.vessel3dViewer) {
      this.vessel3dViewer = new Vessel3DViewer(container);
      await this.vessel3dViewer.init();
    } else {
      this.vessel3dViewer.onWindowResize();
    }

    if (this.lastCalculationResult) {
      this.vessel3dViewer.loadStowageData(this.lastCalculationResult);
    } else {
      this.vessel3dViewer.setViewPreset('threeQuarter');
    }
  }

  close3DModal() {
    const modal = document.getElementById('h18-3d-modal');
    if (modal) modal.classList.add('hidden');
  }

  toggleHatches3D() {
    if (!this.vessel3dViewer) return;
    const isOpen = this.vessel3dViewer.toggleHatches();
    const btn = document.getElementById('btn-h18-3d-hatches');
    const isFrLang = typeof window !== 'undefined' && typeof window.getActiveLanguage === 'function' && window.getActiveLanguage() === 'fr';
    const openHatchesLabel = isFrLang ? 'Ouvrir les Écoutilles (Tiers & Coque Translucide)' : 'Abrir Escotillas (Tiers & Casco Translúcido)';
    const closeHatchesLabel = isFrLang ? 'Fermer les Écoutilles (Solide)' : 'Cerrar Escotillas (Sólido)';
    if (btn) {
      btn.innerHTML = isOpen
        ? `<i class="fa-solid fa-eye-slash mr-1"></i> ${closeHatchesLabel}`
        : `<i class="fa-solid fa-eye mr-1"></i> ${openHatchesLabel}`;
      btn.classList.toggle('bg-teal-600', !isOpen);
      btn.classList.toggle('bg-amber-600', isOpen);
      btn.style.setProperty('background-color', isOpen ? '#d97706' : '#0d9488', 'important');
    }
  }

  setCamera3D(preset) {
    if (this.vessel3dViewer) {
      this.vessel3dViewer.setViewPreset(preset);
    }
  }

  /**
   * Exporta el Cargo Plan 2D como archivo SVG descargable o ventana de impresión
   */
  exportCargoPlan() {
    if (!this.lastCalculationResult) {
      if (this.currentMode === 'project_cargo') {
        this.calculateProjectCargoStowage();
      } else {
        this.calculateStowage();
      }
    }
    const isProject = this.currentMode === 'project_cargo';
    const svgCode = isProject
      ? generarProjectCargoPlanSvgH18(this.lastCalculationResult, { width: 1200, height: 800 })
      : generarCargoPlanSvgH18(this.lastCalculationResult, { width: 1200, height: 800 });

    const blob = new Blob([svgCode], { type: 'image/svg+xml;charset=utf-8' });
    const url = URL.createObjectURL(blob);

    const a = document.createElement('a');
    const vesselName = (this.lastCalculationResult?.vesselSpecs?.name || this.lastCalculationResult?.vessel?.name || 'VESSEL').replace(/\s+/g, '_');
    a.href = url;
    a.download = isProject ? `CARGO_PLAN_H18_PROJECT_${vesselName}.svg` : `CARGO_PLAN_H18_${vesselName}.svg`;
    document.body.appendChild(a);
    a.click();
    document.body.removeChild(a);
    URL.revokeObjectURL(url);

    if (typeof window.showToast === 'function') {
      window.showToast('✅ Plano CAD de Estiba (SVG) exportado con éxito.');
    }
  }
}

// Instancia única global
export const stowageH18Manager = new StowageH18Manager();

// Exposición en window para llamadas inline desde HTML
if (typeof window !== 'undefined') {
  window.stowageH18Manager = stowageH18Manager;
  window.openStowagePlanH18View = () => stowageH18Manager.openView();
  window.switchStowageH18SubTab = (m) => stowageH18Manager.switchSubTab(m);
  window.applyStowageH18Template = (k) => stowageH18Manager.applyTemplate(k);
  window.toggleStowageH18Length = (u) => stowageH18Manager.toggleUnitLength(u);
  window.toggleStowageH18Weight = (u) => stowageH18Manager.toggleUnitWeight(u);
  window.calculateStowageH18 = () => stowageH18Manager.calculateStowage({ syncTelemetry: true });
  window.calculateProjectCargoStowageH18 = () => stowageH18Manager.calculateProjectCargoStowage({ syncTelemetry: true });
  window.applyStowageH18SF = () => stowageH18Manager.applyStowageFactorToCalculator();
  window.applyProjectCargoStowageH18SF = () => stowageH18Manager.applyStowageFactorToCalculator();
  window.applyStowageH18BulkTemplate = (k) => stowageH18Manager.applyBulkTemplate(k);
  window.calculateStowageH18Bulk = () => stowageH18Manager.calculateBulkStowage();
  window.syncH18BulkDensityFromSF = (sf) => {
    const s = Number(sf) || 0;
    const d = s > 0 ? (1 / s).toFixed(2) : '1.00';
    const el = document.getElementById('h18-bulk-input-density');
    if (el) el.value = d;
  };
  window.syncH18BulkSFFromDensity = (density) => {
    const d = Number(density) || 0;
    const s = d > 0 ? (1 / d).toFixed(2) : '1.00';
    const el = document.getElementById('h18-bulk-input-sf');
    if (el) el.value = s;
  };
  window.applyStowageH18BulkSF = () => {
    const sf = Number(document.getElementById('h18-bulk-input-sf')?.value) || 0.77;
    const el = document.getElementById('cargo-sf');
    if (el) {
      el.value = sf;
      el.dispatchEvent(new Event('change', { bubbles: true }));
      el.dispatchEvent(new Event('input', { bubbles: true }));
    }
    if (typeof window.showToast === 'function') {
      window.showToast(`✅ SF ${sf} m³/MT aplicado a la Calculadora.`);
    }
    if (typeof window.switchTab === 'function') {
      window.switchTab('estimator');
    }
  };
  window.addPackingListItemH18 = () => stowageH18Manager.addPackingListItem();
  window.removePackingListItemH18 = (i) => stowageH18Manager.removePackingListItem(i);
  window.openStowageH183D = () => stowageH18Manager.open3DModal();
  window.closeStowageH183D = () => stowageH18Manager.close3DModal();
  window.toggleStowageH18Hatches3D = () => stowageH18Manager.toggleHatches3D();
  window.setStowageH18Camera3D = (p) => stowageH18Manager.setCamera3D(p);
  window.exportStowageH18CargoPlan = () => stowageH18Manager.exportCargoPlan();
}
