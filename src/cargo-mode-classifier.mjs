/**
 * SeaCharter Core PRO — Clasificador Compartido de Modo de Carga y Buque
 * (Cargo & Vessel Mode Classifier)
 *
 * Función pura y determinista reutilizada por:
 * - Simulador H18 (stowage-h18-module.js, index.html)
 * - Planos 2D (VisualStowagePlan.jsx, voyage-stowage-builder.mjs)
 * - Visor 3D (vessel-3d-viewer.js)
 * - Matriz de Cláusulas (dry-bulk-clause-matrix.mjs, clause-rules-engine.mjs)
 * - Generador de Contraofertas (counter-offer-generator.mjs)
 * - Reporte Ejecutivo Modal y PDF (VoyageExecutiveReportModal.jsx)
 */

function normalizeText(val) {
  return String(val ?? '')
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .toLowerCase()
    .trim();
}

/**
 * Plantillas estándar de factores de estiba y estiba rota por modo/subtipo
 */
export const BULK_CARGO_TEMPLATES = Object.freeze({
  cement_carrier_pneumatic: {
    id: 'cement_carrier_pneumatic',
    name: 'Cemento a Granel (Cement Carrier Neumático)',
    nameEn: 'Bulk Cement (Pneumatic Cement Carrier)',
    sf: 0.77,
    brokenStowagePct: 0,
    term: 'FIO',
    mode: 'cement_carrier',
    renderType: 'bulk_silo_level',
    color: '#94A3B8',
  },
  bulk_cement_conventional: {
    id: 'bulk_cement_conventional',
    name: 'Cemento a Granel (Bulker Convencional)',
    nameEn: 'Bulk Cement (Conventional Bulker)',
    sf: 0.80,
    brokenStowagePct: 2,
    term: 'FIOT',
    mode: 'dry_bulk_general',
    renderType: 'bulk_trimmed',
    color: '#94A3B8',
  },
  clinker_bulk: {
    id: 'clinker_bulk',
    name: 'Clínker a Granel',
    nameEn: 'Bulk Clinker',
    sf: 0.72,
    brokenStowagePct: 2,
    term: 'FIOT',
    mode: 'dry_bulk_general',
    renderType: 'bulk_trimmed',
    color: '#475569',
  },
  fertilizer_urea: {
    id: 'fertilizer_urea',
    name: 'Fertilizante Urea a Granel',
    nameEn: 'Bulk Urea Fertilizer',
    sf: 1.32,
    brokenStowagePct: 2,
    term: 'FIOT',
    mode: 'bulk_fertilizer',
    renderType: 'bulk_trimmed',
    color: '#F1F5F9',
  },
  fertilizer_npk_dap: {
    id: 'fertilizer_npk_dap',
    name: 'Fertilizante NPK / DAP / MAP a Granel',
    nameEn: 'Bulk NPK / DAP / MAP Fertilizer',
    sf: 1.02,
    brokenStowagePct: 2,
    term: 'FIOT',
    mode: 'bulk_fertilizer',
    renderType: 'bulk_trimmed',
    color: '#FCE7F3',
  },
  fertilizer_potash: {
    id: 'fertilizer_potash',
    name: 'Fertilizante Potasa / MOP / SOP a Granel',
    nameEn: 'Bulk Potash Fertilizer',
    sf: 0.90,
    brokenStowagePct: 2,
    term: 'FIOT',
    mode: 'bulk_fertilizer',
    renderType: 'bulk_trimmed',
    color: '#FBCFE8',
  },
  fertilizer_general: {
    id: 'fertilizer_general',
    name: 'Fertilizante a Granel (Genérico)',
    nameEn: 'Bulk Fertilizer (General)',
    sf: 1.10,
    brokenStowagePct: 2,
    term: 'FIOT',
    mode: 'bulk_fertilizer',
    renderType: 'bulk_trimmed',
    color: '#F1F5F9',
  },
  bauxite_mineral: {
    id: 'bauxite_mineral',
    name: 'Bauxita / Mineral de Hierro / Ore',
    nameEn: 'Bauxite / Iron Ore / Minerals',
    sf: 0.82,
    brokenStowagePct: 2,
    term: 'FIOT',
    mode: 'dry_bulk_general',
    renderType: 'bulk_trimmed',
    color: '#D97706',
  },
  grain_wheat_corn: {
    id: 'grain_wheat_corn',
    name: 'Grano / Trigo / Maíz / Cebada',
    nameEn: 'Grain / Wheat / Corn / Barley',
    sf: 1.35,
    brokenStowagePct: 1,
    term: 'FIOST',
    mode: 'dry_bulk_general',
    renderType: 'bulk_trimmed',
    color: '#FDE047',
  },
  coal_bulk: {
    id: 'coal_bulk',
    name: 'Carbón / Coque de Petróleo',
    nameEn: 'Coal / Petcoke',
    sf: 1.25,
    brokenStowagePct: 2,
    term: 'FIOT',
    mode: 'dry_bulk_general',
    renderType: 'bulk_trimmed',
    color: '#1E293B',
  },
  salt_gypsum_slag: {
    id: 'salt_gypsum_slag',
    name: 'Sal / Yeso / Escoria / Áridos',
    nameEn: 'Salt / Gypsum / Slag / Aggregates',
    sf: 0.90,
    brokenStowagePct: 2,
    term: 'FIOT',
    mode: 'dry_bulk_general',
    renderType: 'bulk_trimmed',
    color: '#94A3B8',
  },
  wood_pellets: {
    id: 'wood_pellets',
    name: 'Pellets de Madera (Biomasa)',
    nameEn: 'Wood Pellets (Biomass)',
    sf: 1.52,
    brokenStowagePct: 2,
    term: 'FIOT',
    mode: 'timber_bulk',
    renderType: 'bulk_trimmed',
    color: '#B45309',
  },
  wood_chips: {
    id: 'wood_chips',
    name: 'Astillas de Madera (Wood Chips)',
    nameEn: 'Wood Chips',
    sf: 2.80,
    brokenStowagePct: 2,
    term: 'FIOT',
    mode: 'timber_bulk',
    renderType: 'bulk_trimmed',
    color: '#D97706',
  },
  timber_logs_sawn: {
    id: 'timber_logs_sawn',
    name: 'Madera en Troncos / Aserrada (Forestal)',
    nameEn: 'Timber Logs / Sawn Timber (Forestry)',
    sf: 1.75,
    brokenStowagePct: 12,
    term: 'FIOSLSD',
    mode: 'timber_deck_breakbulk',
    renderType: 'timber_stowage',
    color: '#78350F',
  },
  bulk_custom: {
    id: 'bulk_custom',
    name: 'Granel Personalizado',
    nameEn: 'Custom Dry Bulk',
    sf: 1.00,
    brokenStowagePct: 2,
    term: 'FIOT',
    mode: 'dry_bulk_general',
    renderType: 'bulk_trimmed',
    color: '#64748B',
  },
});

/**
 * Expresión regular estricta para bloquear falsos positivos de granel:
 * Si contiene palabras de envases, sacos, palets o piezas unitizadas,
 * NO se clasifica como granel suelto, incluso si menciona 'cemento', 'fertilizante' o 'mineral'.
 */
const PACKAGED_OR_UNITIZED_REGEX = /\b(big\s*bags?|jumbo\s*bags?|fibc|sacos?|bolsas?|bagged|pallets?|palets?|europallets?|crates?|box(?!\s*-?\s*(?:shaped|hold))(?:es)?|cajas?|slings?|pre-?slung|coils?|bobinas?|bloques?|blocks?|marble|marmol|granite|granito|steel\s*beams?|project\s*cargo|vehicles?|vehiculos?|machinery|maquinaria|heavy\s*lift|piezas?)\b/i;

const PROJECT_CARGO_REGEX = /\b(project\s*cargo|proyecto|machinery|maquinaria|vehicles?|vehiculos?|heavy\s*lift|transformad\w*|trafo|chasis|generador\w*)\b/i;

const CEMENT_VESSEL_REGEX = /\b(cement\s*carrier|cementero|pneumatic|neumatico|neumatica|silo|self-?unloader|sealed\s*holds)\b/i;
const CEMENT_CARGO_REGEX = /\b(cement\w*|cemento\w*|opc|portland|bulk\s*cement|cemento\s*a\s*granel)\b/i;

const FERTILIZER_REGEX = /\b(fertiliz\w*|abonos?|urea|dap|map|npk|potash|potasa|muriate|mop|sop|ammonium\s*sulphate|sulfato\s*amonico|ammonium\s*nitrate|nitrato\s*amonico|phosphate|fosfato)\b/i;

const TIMBER_BULK_REGEX = /\b(wood\s*pellets?|pellets?\s*de\s*madera|pellets?|wood\s*chips?|astillas?(?:\s*de\s*madera)?|sawdust|serrin|biomasa|biomass)\b/i;

const TIMBER_FORESTRY_REGEX = /\b(timber|madera|logs?|troncos?|rollizos?|lumber|sawn\s*timber|madera\s*aserrada|plywood|contrachapado|pulp|celulosa|forestry|forestal)\b/i;

const DRY_BULK_GENERAL_REGEX = /\b(clinker|clinquer|bauxite|bauxita|coal|carbon|grain|granos?|wheat|trigo|corn|maize|maiz|barley|cebada|soy\w*|soja|iron\s*ore|ore|mineral\w*|gypsum|yeso|slag|escoria|salt|sal|sugar|azucar|limestone|caliza|cal\b|aggregate|aridos?|sand\b|arena|gravel|grava|petcoke|coque|scrap|chatarra|bulk|a\s*granel|granel)\b/i;

/**
 * Clasifica de forma pura y determinista el modo de carga y buque.
 *
 * @param {object|string} input Datos de contexto de carga, buque y overrides manuales
 * @returns {object} Metadata completa del perfil clasificado
 */
export function classifyCargoAndVesselMode(input = {}) {
  const data = typeof input === 'string' ? { cargoProduct: input } : (input || {});

  // Extraer override explícito del usuario
  const manualMode = data.manualCargoMode
    || data.manualMode
    || data.cargoModeOverride
    || data.userCargoMode
    || data.cargoMode
    || data.modeOverride;

  // Unificar texto descriptivo de la mercancía y buque
  const visualAnalysis = data.visualAnalysis || data.cargoVisualAnalysis || {};
  const cargoText = [
    data.cargoProduct,
    data.cargo_product,
    data.commodity,
    data.cargoName,
    data.cargoType,
    data.cargoCategory,
    data.specificProduct,
    visualAnalysis.specificProduct,
    visualAnalysis.cargoName,
    visualAnalysis.commodity,
    visualAnalysis.category,
    visualAnalysis.visualArchetype3D,
    data.productName
  ].filter(Boolean).join(' ');

  const vesselText = [
    data.vesselType,
    data.vessel_type,
    data.shipType,
    data.shipClass,
    data.vesselClass,
    data.vesselName,
    data.operationalProfile,
    data.shipProfile,
    data.specialty,
    data.vesselSpecialty,
    data.vessel_specialty,
    data.description,
    data.vesselDescription
  ].filter(Boolean).join(' ');

  const normalizedCargo = normalizeText(cargoText);
  const normalizedVessel = normalizeText(vesselText);

  // Verificar si es clínker explícitamente para desambiguar de cemento
  const isClinker = /\b(clinker|clinquer)\b/i.test(normalizedCargo);

  // Verificar presencia explícita de envase / bulto unitizado
  const isPackagedMatch = PACKAGED_OR_UNITIZED_REGEX.test(normalizedCargo) ||
    Boolean(data.isBagged) ||
    Boolean(visualAnalysis.isBagged) ||
    String(visualAnalysis.visualArchetype3D || '').toLowerCase() === 'big_bags' ||
    String(visualAnalysis.visualArchetype3D || '').toLowerCase() === 'marble';

  const isProjectMatch = PROJECT_CARGO_REGEX.test(normalizedCargo) ||
    data.isProjectCargo === true ||
    data.currentMode === 'project_cargo';

  // Verificar indicios de buque cementero (aceptando isCementCarrier e is_cement_carrier)
  const isVesselCementCarrier = CEMENT_VESSEL_REGEX.test(normalizedVessel) ||
    data.isCementCarrier === true ||
    data.is_cement_carrier === true ||
    data.isPneumatic === true ||
    data.is_pneumatic === true ||
    normalizeText(data.operationalProfile) === 'pneumatic' ||
    normalizeText(data.specialty).includes('cement') ||
    normalizeText(data.vessel_specialty).includes('cement') ||
    normalizeText(data.vesselSpecialty).includes('cement');

  // Resolver grúas del buque (deck cranes)
  let hasDeckCranes = true;
  if (data.hasDeckCranes !== undefined) {
    hasDeckCranes = Boolean(data.hasDeckCranes);
  } else if (data.has_gears !== undefined) {
    hasDeckCranes = Boolean(data.has_gears);
  } else if (data.is_gearless === true || data.isGearless === true) {
    hasDeckCranes = false;
  }

  // A) REGLA 1: Override explícito del usuario
  if (manualMode) {
    const validModes = [
      'cement_carrier',
      'bulk_fertilizer',
      'dry_bulk_general',
      'timber_bulk',
      'timber_deck_breakbulk',
      'unitized_breakbulk',
      'project_cargo'
    ];
    if (validModes.includes(manualMode)) {
      return buildModeResponse(manualMode, {
        subType: 'user_override',
        hasDeckCranes: manualMode === 'cement_carrier' ? false : hasDeckCranes,
        isPackagedOverride: false,
        normalizedCargo,
        isVesselCementCarrier
      });
    }
  }

  // B) REGLA 2: Regla de envase / unitizado (bloquea falsos positivos de granel)
  if (isPackagedMatch || isProjectMatch) {
    const hadBulkWords = CEMENT_CARGO_REGEX.test(normalizedCargo) ||
      FERTILIZER_REGEX.test(normalizedCargo) ||
      DRY_BULK_GENERAL_REGEX.test(normalizedCargo);

    const isUnitizedCommodity = /\b(marble|marmol|granito|granite|bloques?|blocks?|big\s*bags?|jumbo\s*bags?|fibc|sacos?|bolsas?|pallets?|palets?|europallets?|coils?|bobinas?|crates?|cajas?)\b/i.test(normalizedCargo);

    if (isProjectMatch && !isUnitizedCommodity) {
      return buildModeResponse('project_cargo', {
        subType: 'project_cargo_unitized',
        hasDeckCranes,
        isPackagedOverride: hadBulkWords,
        normalizedCargo,
        isVesselCementCarrier
      });
    }

    return buildModeResponse('unitized_breakbulk', {
      subType: 'unitized_breakbulk',
      hasDeckCranes,
      isPackagedOverride: hadBulkWords,
      normalizedCargo,
      isVesselCementCarrier
    });
  }

  // Prioridad estricta de Clínker: nunca clasifica como cemento ni cement carrier
  if (isClinker) {
    return buildModeResponse('dry_bulk_general', {
      subType: 'clinker_bulk',
      hasDeckCranes,
      isPackagedOverride: false,
      normalizedCargo,
      isVesselCementCarrier: false
    });
  }

  // C) REGLA 3: Cement Carrier / Cemento a granel
  if (!isClinker && CEMENT_CARGO_REGEX.test(normalizedCargo)) {
    if (isVesselCementCarrier) {
      return buildModeResponse('cement_carrier', {
        subType: 'bulk_cement_pneumatic',
        hasDeckCranes: data.hasDeckCranes !== undefined ? Boolean(data.hasDeckCranes) : false,
        isPackagedOverride: false,
        normalizedCargo,
        isVesselCementCarrier: true
      });
    }
    // Cemento a granel en bulker convencional
    return buildModeResponse('dry_bulk_general', {
      subType: 'bulk_cement_conventional',
      hasDeckCranes,
      isPackagedOverride: false,
      normalizedCargo,
      isVesselCementCarrier: false
    });
  }

  // Si el buque es explícitamente Cement Carrier y no hay indicación de otro producto contradictorio
  if (!isClinker && isVesselCementCarrier && (!normalizedCargo || /cemento|cement|granel|bulk|dry/i.test(normalizedCargo))) {
    return buildModeResponse('cement_carrier', {
      subType: 'bulk_cement_pneumatic',
      hasDeckCranes: data.hasDeckCranes !== undefined ? Boolean(data.hasDeckCranes) : false,
      isPackagedOverride: false,
      normalizedCargo,
      isVesselCementCarrier: true
    });
  }

  // D) REGLA 4: Fertilizantes a granel
  if (FERTILIZER_REGEX.test(normalizedCargo)) {
    let subType = 'fertilizer_general';
    if (/urea/i.test(normalizedCargo)) subType = 'fertilizer_urea';
    else if (/npk|dap|map|fosfat/i.test(normalizedCargo)) subType = 'fertilizer_npk_dap';
    else if (/potas|potash|mop|sop/i.test(normalizedCargo)) subType = 'fertilizer_potash';

    return buildModeResponse('bulk_fertilizer', {
      subType,
      hasDeckCranes,
      isPackagedOverride: false,
      normalizedCargo,
      isVesselCementCarrier
    });
  }

  // E) REGLA 5: Madera a granel (Biomasa / Pellets / Chips)
  if (TIMBER_BULK_REGEX.test(normalizedCargo)) {
    const subType = /wood\s*chips?|astillas/i.test(normalizedCargo) ? 'wood_chips' : 'wood_pellets';
    return buildModeResponse('timber_bulk', {
      subType,
      hasDeckCranes,
      isPackagedOverride: false,
      normalizedCargo,
      isVesselCementCarrier
    });
  }

  // F) REGLA 6: Madera forestal / cubierta
  if (TIMBER_FORESTRY_REGEX.test(normalizedCargo)) {
    return buildModeResponse('timber_deck_breakbulk', {
      subType: 'timber_logs_sawn',
      hasDeckCranes,
      isPackagedOverride: false,
      normalizedCargo,
      isVesselCementCarrier
    });
  }

  // G) REGLA 7: Granel seco general
  if (DRY_BULK_GENERAL_REGEX.test(normalizedCargo)) {
    let subType = 'bulk_custom';
    if (/clinker|clinquer/i.test(normalizedCargo)) subType = 'clinker_bulk';
    else if (/bauxit|mineral|ore|iron/i.test(normalizedCargo)) subType = 'bauxite_mineral';
    else if (/grain|trigo|maiz|corn|wheat|cebada|barley|soja|soy/i.test(normalizedCargo)) subType = 'grain_wheat_corn';
    else if (/carbon|coal|coke|petcoke/i.test(normalizedCargo)) subType = 'coal_bulk';
    else if (/sal\b|salt|yeso|gypsum|slag|escoria|arido/i.test(normalizedCargo)) subType = 'salt_gypsum_slag';

    return buildModeResponse('dry_bulk_general', {
      subType,
      hasDeckCranes,
      isPackagedOverride: false,
      normalizedCargo,
      isVesselCementCarrier
    });
  }

  // H) Fallback por defecto si no encajó en ninguna categoría anterior
  // Si la mercancía está vacía o es genérica, evaluar tipo de buque
  if (isVesselCementCarrier) {
    return buildModeResponse('cement_carrier', {
      subType: 'bulk_cement_pneumatic',
      hasDeckCranes: false,
      isPackagedOverride: false,
      normalizedCargo,
      isVesselCementCarrier: true
    });
  }

  // Default general: Carga unitizada breakbulk
  return buildModeResponse('unitized_breakbulk', {
    subType: 'unitized_general',
    hasDeckCranes,
    isPackagedOverride: false,
    normalizedCargo,
    isVesselCementCarrier
  });
}

/**
 * Ensambla el objeto canónico de metadata del modo clasificado
 */
function buildModeResponse(mode, { subType = '', hasDeckCranes = true, isPackagedOverride = false, normalizedCargo = '', isVesselCementCarrier = false }) {
  switch (mode) {
    case 'cement_carrier': {
      const tmpl = BULK_CARGO_TEMPLATES.cement_carrier_pneumatic;
      return {
        mode: 'cement_carrier',
        subType: subType || 'bulk_cement_pneumatic',
        isBulk: true,
        isCementCarrier: true,
        isPneumatic: true,
        isTimber: false,
        isPackagedOverride: false,
        defaultTerm: 'FIO',
        defaultSF: tmpl.sf,
        defaultBrokenStowagePct: tmpl.brokenStowagePct,
        density: Math.round((1 / tmpl.sf) * 100) / 100,
        hasDeckCranes: false, // Cement Carrier Neumático es gearless por diseño operativo
        imsbcNote: 'Carga transportada en sistema neumático cerrado. Clasificación técnica según declaración oficial de embarcador y MSDS. Cero tolerancia a humedad / precipitación.',
        requiresDunnageOrLashing: false,
        renderType: 'bulk_silo_level',
        badgeLabel: 'Perfil: Cement Carrier (Neumático)',
        badgeLabelEn: 'Profile: Cement Carrier (Pneumatic)',
        cargoColor: tmpl.color,
      };
    }

    case 'bulk_fertilizer': {
      let tmpl = BULK_CARGO_TEMPLATES.fertilizer_general;
      if (subType === 'fertilizer_urea') tmpl = BULK_CARGO_TEMPLATES.fertilizer_urea;
      else if (subType === 'fertilizer_npk_dap') tmpl = BULK_CARGO_TEMPLATES.fertilizer_npk_dap;
      else if (subType === 'fertilizer_potash') tmpl = BULK_CARGO_TEMPLATES.fertilizer_potash;

      return {
        mode: 'bulk_fertilizer',
        subType: subType || 'fertilizer_general',
        isBulk: true,
        isCementCarrier: false,
        isPneumatic: false,
        isTimber: false,
        isPackagedOverride: false,
        defaultTerm: 'FIOT',
        defaultSF: tmpl.sf,
        defaultBrokenStowagePct: tmpl.brokenStowagePct,
        density: Math.round((1 / tmpl.sf) * 100) / 100,
        hasDeckCranes,
        imsbcNote: 'Código IMSBC (Grupo B o C según formulación). Carga higroscópica y corrosiva: bodegas limpias, secas y tapas estancas certificadas. Prohibida carga bajo lluvia.',
        requiresDunnageOrLashing: false,
        renderType: 'bulk_trimmed',
        badgeLabel: 'Perfil: Fertilizante a Granel',
        badgeLabelEn: 'Profile: Bulk Fertilizer',
        cargoColor: tmpl.color,
      };
    }

    case 'timber_bulk': {
      const tmpl = subType === 'wood_chips' ? BULK_CARGO_TEMPLATES.wood_chips : BULK_CARGO_TEMPLATES.wood_pellets;
      return {
        mode: 'timber_bulk',
        subType: subType || 'wood_pellets',
        isBulk: true,
        isCementCarrier: false,
        isPneumatic: false,
        isTimber: true,
        isPackagedOverride: false,
        defaultTerm: 'FIOT',
        defaultSF: tmpl.sf,
        defaultBrokenStowagePct: tmpl.brokenStowagePct,
        density: Math.round((1 / tmpl.sf) * 100) / 100,
        hasDeckCranes,
        imsbcNote: 'Biomasa / Pellets IMSBC Grupo B. Monitoreo obligatorio de temperatura y gases (CO/O2). Restricción de entrada a espacios cerrados por riesgo de asfixia.',
        requiresDunnageOrLashing: false,
        renderType: 'bulk_trimmed',
        badgeLabel: 'Perfil: Madera a Granel (Biomasa)',
        badgeLabelEn: 'Profile: Timber Bulk (Biomass)',
        cargoColor: tmpl.color,
      };
    }

    case 'timber_deck_breakbulk': {
      const tmpl = BULK_CARGO_TEMPLATES.timber_logs_sawn;
      return {
        mode: 'timber_deck_breakbulk',
        subType: subType || 'timber_logs_sawn',
        isBulk: false,
        isCementCarrier: false,
        isPneumatic: false,
        isTimber: true,
        isPackagedOverride: false,
        defaultTerm: 'FIOSLSD',
        defaultSF: tmpl.sf,
        defaultBrokenStowagePct: tmpl.brokenStowagePct,
        density: Math.round((1 / tmpl.sf) * 100) / 100,
        hasDeckCranes,
        imsbcNote: 'Sujeto al Código IMO TDC (Code of Safe Practice for Ships Carrying Timber Deck Cargoes). Estabilidad GM con superficie libre y estacas/trincaje certificado.',
        requiresDunnageOrLashing: true,
        renderType: 'timber_stowage',
        badgeLabel: 'Perfil: Madera / Forestales',
        badgeLabelEn: 'Profile: Timber / Forestry',
        cargoColor: tmpl.color,
      };
    }

    case 'dry_bulk_general': {
      let tmpl = BULK_CARGO_TEMPLATES.bulk_custom;
      if (subType === 'bulk_cement_conventional') tmpl = BULK_CARGO_TEMPLATES.bulk_cement_conventional;
      else if (subType === 'clinker_bulk') tmpl = BULK_CARGO_TEMPLATES.clinker_bulk;
      else if (subType === 'bauxite_mineral') tmpl = BULK_CARGO_TEMPLATES.bauxite_mineral;
      else if (subType === 'grain_wheat_corn') tmpl = BULK_CARGO_TEMPLATES.grain_wheat_corn;
      else if (subType === 'coal_bulk') tmpl = BULK_CARGO_TEMPLATES.coal_bulk;
      else if (subType === 'salt_gypsum_slag') tmpl = BULK_CARGO_TEMPLATES.salt_gypsum_slag;

      return {
        mode: 'dry_bulk_general',
        subType: subType || 'dry_bulk_general',
        isBulk: true,
        isCementCarrier: false,
        isPneumatic: false,
        isTimber: false,
        isPackagedOverride: false,
        defaultTerm: tmpl.term || 'FIOT',
        defaultSF: tmpl.sf,
        defaultBrokenStowagePct: tmpl.brokenStowagePct,
        density: Math.round((1 / tmpl.sf) * 100) / 100,
        hasDeckCranes,
        imsbcNote: 'Regulado por Código IMSBC (Grupo A licuable, B químico o C inerte). Clasificación final según declaración oficial de carga del cargador y Draft Survey.',
        requiresDunnageOrLashing: false,
        renderType: 'bulk_trimmed',
        badgeLabel: 'Perfil: Granel Seco Convencional',
        badgeLabelEn: 'Profile: Dry Bulk General',
        cargoColor: tmpl.color,
      };
    }

    case 'project_cargo': {
      return {
        mode: 'project_cargo',
        subType: subType || 'project_cargo',
        isBulk: false,
        isCementCarrier: false,
        isPneumatic: false,
        isTimber: false,
        isPackagedOverride,
        defaultTerm: 'FIOSLSD',
        defaultSF: 2.00,
        defaultBrokenStowagePct: 15,
        density: 0.50,
        hasDeckCranes,
        imsbcNote: 'Project Cargo / Heavy Lift: sujeto a Código CSS de la OMI, manual de sujeción de carga y cálculo de aceleraciones.',
        requiresDunnageOrLashing: true,
        renderType: 'project_cargo',
        badgeLabel: 'Perfil: Project Cargo / Vehículos',
        badgeLabelEn: 'Profile: Project Cargo / Vehicles',
        cargoColor: '#0D9488',
      };
    }

    case 'unitized_breakbulk':
    default: {
      const isMarble = /marmol|marble/i.test(normalizedCargo);
      const sf = isMarble ? 0.40 : 0.95;
      return {
        mode: 'unitized_breakbulk',
        subType: isMarble ? 'marble_blocks' : (subType || 'unitized_breakbulk'),
        isBulk: false,
        isCementCarrier: false,
        isPneumatic: false,
        isTimber: false,
        isPackagedOverride,
        defaultTerm: 'FIOSLSD',
        defaultSF: sf,
        defaultBrokenStowagePct: isMarble ? 15 : 8,
        density: Math.round((1 / sf) * 100) / 100,
        hasDeckCranes,
        imsbcNote: 'Carga unitizada / fraccionada regulada por Código CSS OMI. Requiere dunnage, eslingas certificadas y trincaje técnico según plan de estiba.',
        requiresDunnageOrLashing: true,
        renderType: 'unitized_grid',
        badgeLabel: isMarble ? 'Perfil: Carga Unitizada (Bloques de Mármol)' : 'Perfil: Carga Unitizada / Breakbulk',
        badgeLabelEn: isMarble ? 'Profile: Unitized (Marble Blocks)' : 'Profile: Unitized Breakbulk',
        cargoColor: isMarble ? '#E2E8F0' : '#38BDF8',
      };
    }
  }
}

// Compatibilidad con entorno navegador directo
if (typeof window !== 'undefined') {
  window.classifyCargoAndVesselMode = classifyCargoAndVesselMode;
  window.BULK_CARGO_TEMPLATES = BULK_CARGO_TEMPLATES;
}

export default classifyCargoAndVesselMode;
