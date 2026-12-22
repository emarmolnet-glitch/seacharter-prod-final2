/**
 * counter-offer-generator.mjs
 * Motor de Reglas Marítimas para Generación Automática de Contraofertas
 * (Email Formal / WhatsApp · EN / ES) y Sincronización de Acuerdos Aceptados (acceptedFixture).
 */

import { classifyCargoAndVesselMode } from './cargo-mode-classifier.mjs';

/**
 * Helper que convierte valores a string seguro sin fallar nunca con TypeError (.trim is not a function)
 * y sin devolver jamás "[object Object]".
 */
export function safeText(val) {
  if (val == null) return '';
  if (typeof val === 'string') return val.trim();
  if (typeof val === 'number') return String(val).trim();
  if (typeof val === 'object') {
    // Si tiene fechas o extremos (from/to, start/end, laydays/cancelling, startDate/endDate)
    const start = val.start || val.from || val.laydays || val.startDate || val.laycan_start || '';
    const end = val.end || val.to || val.cancelling || val.endDate || val.laycan_end || '';
    if (start || end) {
      const sStr = safeText(start);
      const eStr = safeText(end);
      if (sStr && eStr) return `${sStr} - ${eStr}`;
      return sStr || eStr;
    }
    // Intentar extraer name / label / value
    if (val.name != null) return safeText(val.name);
    if (val.label != null) return safeText(val.label);
    if (val.value != null) return safeText(val.value);
    return '';
  }
  return '';
}

/**
 * Resuelve y formatea de forma segura el laycan tanto si es string como si es objeto
 */
export function formatLaycan(s = {}, getElValue = () => '') {
  let raw = '';

  if (s?.laycan != null) {
    if (typeof s.laycan === 'string') {
      raw = s.laycan.trim();
    } else if (typeof s.laycan === 'object') {
      const start = s.laycan.start || s.laycan.from || s.laycan.laydays || s.laycan.startDate || s.laycan.laycan_start || '';
      const end = s.laycan.end || s.laycan.to || s.laycan.cancelling || s.laycan.endDate || s.laycan.laycan_end || '';
      const sStr = safeText(start);
      const eStr = safeText(end);
      if (sStr && eStr) raw = `${sStr} - ${eStr}`;
      else raw = sStr || eStr;
    }
  }

  if (!raw && (s?.laydays || s?.cancelling)) {
    const sStr = safeText(s.laydays);
    const eStr = safeText(s.cancelling);
    if (sStr && eStr) raw = `${sStr} - ${eStr}`;
    else raw = sStr || eStr;
  }

  if (!raw && typeof getElValue === 'function') {
    const mapStart = safeText(getElValue('map-laycan-date'));
    const mapEnd = safeText(getElValue('map-cancelling-date'));
    if (mapStart && mapEnd) raw = `${mapStart} - ${mapEnd}`;
    else if (mapStart) raw = mapStart;
  }

  raw = safeText(raw);
  if (raw.endsWith('-')) raw = raw.slice(0, -1).trim();
  return raw || 'TBA';
}

export const FLAG_ISO_MAP = {
  MH: 'Marshall Islands',
  PA: 'Panama',
  LR: 'Liberia',
  SG: 'Singapore',
  MT: 'Malta',
  CY: 'Cyprus',
  BS: 'Bahamas',
  HK: 'Hong Kong',
  ES: 'Spain',
  DZ: 'Algeria',
  IN: 'India',
  GR: 'Greece',
  TR: 'Turkey',
  AG: 'Antigua & Barbuda',
  VC: 'St. Vincent & Grenadines',
  NL: 'Netherlands',
  NO: 'Norway',
  DK: 'Denmark',
  PT: 'Portugal'
};

export function formatDisplayLaycan(laycanStr, lang = 'en') {
  if (!laycanStr || laycanStr.trim() === '' || /^TBA$/i.test(laycanStr.trim())) {
    return 'TBA';
  }
  const isEn = lang === 'en';
  const monthsEn = ['January', 'February', 'March', 'April', 'May', 'June', 'July', 'August', 'September', 'October', 'November', 'December'];
  const monthsEs = ['enero', 'febrero', 'marzo', 'abril', 'mayo', 'junio', 'julio', 'agosto', 'septiembre', 'octubre', 'noviembre', 'diciembre'];
  const months = isEn ? monthsEn : monthsEs;

  const isoMatch = laycanStr.match(/^(\d{4})-(\d{2})-(\d{2})\s*-\s*(\d{4})-(\d{2})-(\d{2})$/);
  if (isoMatch) {
    const [, y1, m1, d1, y2, m2, d2] = isoMatch;
    const day1 = parseInt(d1, 10);
    const day2 = parseInt(d2, 10);
    const month1 = months[parseInt(m1, 10) - 1];
    const month2 = months[parseInt(m2, 10) - 1];

    if (y1 === y2 && m1 === m2) {
      return `${day1}–${day2} ${month1} ${y1}`;
    }
    if (y1 === y2) {
      return isEn
        ? `${day1} ${month1} – ${day2} ${month2} ${y1}`
        : `${day1} de ${month1} – ${day2} de ${month2} ${y1}`;
    }
    return isEn
      ? `${day1} ${month1} ${y1} – ${day2} ${month2} ${y2}`
      : `${day1} de ${month1} de ${y1} – ${day2} de ${month2} de ${y2}`;
  }

  const singleIsoMatch = laycanStr.match(/^(\d{4})-(\d{2})-(\d{2})$/);
  if (singleIsoMatch) {
    const [, y, m, d] = singleIsoMatch;
    const day = parseInt(d, 10);
    const month = months[parseInt(m, 10) - 1];
    return isEn ? `${day} ${month} ${y}` : `${day} de ${month} ${y}`;
  }

  return laycanStr;
}

export function capitalizePortName(portStr) {
  if (!portStr) return '';
  return portStr.replace(/\(([^)]+)\)/g, (match, inner) => {
    if (/^[a-zA-Z]{2}$/.test(inner.trim())) {
      return `(${inner.trim().toUpperCase()})`;
    }
    const capitalized = inner.replace(/\b([a-zA-ZáéíóúÁÉÍÓÚñÑ]+)\b/g, (word) => {
      if (/^(and|y|de|del|of|en|the|la|el)$/i.test(word)) return word.toLowerCase();
      return word.charAt(0).toUpperCase() + word.slice(1).toLowerCase();
    });
    return `(${capitalized})`;
  });
}

/**
 * Resuelve y sanitiza el contexto de contraoferta a partir de window.State, DOM y datos provistos.
 * NUNCA filtra datos confidenciales internos (OPEX, búnker, PDA, peaje USD, margen neto).
 */
export function buildCounterOfferContext(stateParam = null) {
  const globalState = (typeof window !== 'undefined' && window.State) ? window.State : {};
  const s = stateParam && typeof stateParam === 'object' ? stateParam : globalState;

  const doc = typeof document !== 'undefined' ? document : null;
  const getElValue = (id) => (doc?.getElementById(id)?.value ?? '').trim();

  // 1. Buque
  const vesselName = safeText(
    s.vesselName ||
    s.vessel ||
    getElValue('nombre-buque-calculadora') ||
    getElValue('vessel-name') ||
    'TBN'
  ) || 'TBN';

  const imo = safeText(
    s.imo ||
    s.vesselImo ||
    getElValue('vessel-identity-imo') ||
    getElValue('vessel-imo') ||
    ''
  );

  const dwt = Number(
    s.dwt ||
    s.vesselDwt ||
    getElValue('vessel-identity-dwt') ||
    getElValue('vessel-dwt') ||
    0
  ) || 0;

  const yearBuilt = Number(
    s.yearBuilt ||
    s.buildYear ||
    s.year_built ||
    s.vesselYear ||
    getElValue('vessel-identity-year') ||
    0
  ) || 0;

  const rawFlag = safeText(
    s.flag ||
    s.vesselFlag ||
    getElValue('vessel-identity-flag') ||
    getElValue('vessel-flag') ||
    ''
  );
  const flagUpper = rawFlag.trim().toUpperCase();
  const flag = FLAG_ISO_MAP[flagUpper] || rawFlag;

  const isGearless = Boolean(
    s.has_gears === false ||
    s.is_gearless === true ||
    s.gearless === true ||
    /gearless/i.test(String(s.vesselType || s.class || ''))
  );

  const visualAnalysis = s.cargoVisualAnalysis || (typeof window !== 'undefined' ? window.cargoVisualAnalysis : null) || null;
  const rawGear = String(visualAnalysis?.gearSelection || visualAnalysis?.gear_selection || '').trim().toUpperCase();
  const rawGearWarning = String(visualAnalysis?.craneSwlWarning || visualAnalysis?.warning || visualAnalysis?.gearWarning || '').trim();

  const isShoreCraneRequired = Boolean(
    isGearless ||
    rawGear === 'SHORE_CRANE' ||
    rawGear.includes('SHORE') ||
    rawGear.includes('PORTUARIA') ||
    /gr[uú]a portuaria|shore[ -]?crane|gearless|swl insuficiente|insuficiente/i.test(rawGearWarning)
  );

  const gearDescription = isGearless ? 'Gearless' : (isShoreCraneRequired ? 'Shore Crane Required' : (s.gearType || 'Geared'));

  // 2. Carga
  const quantityMT = Number(
    s.cargo ||
    s.cargoQty ||
    s.cargoQuantity ||
    getElValue('cargo-qty') ||
    0
  ) || 0;

  const rawStateProduct = safeText(
    s.cargoProduct ||
    s.cargo_product ||
    s.commodity ||
    s.cargoName ||
    getElValue('cargo-product')
  );

  const isGenericProduct = !rawStateProduct || /maquinaria.*veh[ií]culos.*pesados|piezas\s*especiales\s*\/\s*maquinaria|carga\s*general|dry\s*cargo|general\s*cargo/i.test(rawStateProduct);

  const isMarbleArchetype = Boolean(
    String(visualAnalysis?.visualArchetype3D || '').toLowerCase() === 'marble' ||
    /m[aá]rmol|marble/i.test(String(visualAnalysis?.specificProduct || visualAnalysis?.cargoName || visualAnalysis?.commodity || rawStateProduct || ''))
  );

  const detectedVisualProduct = isMarbleArchetype
    ? 'Marble Blocks'
    : safeText(
        visualAnalysis?.specificProduct ||
        visualAnalysis?.cargoName ||
        visualAnalysis?.commodity
      );

  const cargoProduct = (detectedVisualProduct && (isGenericProduct || isMarbleArchetype))
    ? detectedVisualProduct
    : (rawStateProduct || detectedVisualProduct || 'Dry Cargo');

  const cargoCategory = safeText(
    s.cargoCategory ||
    s.cargoType ||
    s.cargoTypeManual ||
    getElValue('cargo-type') ||
    ''
  );

  const isBreakbulkOrProject = Boolean(
    /breakbulk|proyecto|project|sider[uú]rgica|acero|granito|m[aá]rmol|maquinaria/i.test(`${cargoCategory} ${cargoProduct}`)
  );

  const cargoClassification = classifyCargoAndVesselMode({
    manualCargoMode: s.manualCargoMode || s.cargoModeOverride || s.userCargoMode || s.cargoMode,
    cargoProduct,
    commodity: rawStateProduct,
    cargoCategory,
    vesselName,
    vesselType: s.vesselType || s.vessel_type || s.shipClass || s.vesselClass || '',
    vessel_type: s.vessel_type || s.vesselType || s.shipClass || s.vesselClass || '',
    specialty: s.specialty || s.vesselSpecialty || s.vessel_specialty || '',
    operationalProfile: s.operationalProfile || s.shipProfile || '',
    has_gears: s.has_gears,
    is_gearless: s.is_gearless || isGearless,
    hasDeckCranes: s.hasDeckCranes,
    isCementCarrier: s.isCementCarrier || s.is_cement_carrier,
    is_cement_carrier: s.is_cement_carrier || s.isCementCarrier,
    isPneumatic: s.isPneumatic || s.is_pneumatic,
    visualAnalysis,
    isBagged: s.isBagged
  });

  const requiresDunnageOrLashing = cargoClassification.isBulk
    ? false
    : Boolean(
        visualAnalysis?.requiresDunnage ||
        visualAnalysis?.requiresLashing ||
        cargoClassification.requiresDunnageOrLashing ||
        isBreakbulkOrProject
      );

  const unitWeightMT = Number(
    visualAnalysis?.unitWeightMT ||
    visualAnalysis?.unitWeight ||
    s.projectCargo?.unitWeightMT ||
    s.pesoUnitario ||
    getElValue('unit-weight') ||
    0
  ) || 0;

  const dimensions = visualAnalysis?.dimensions || s.projectCargo?.dimensions || {
    length: Number(s.largo || s.length || 0) || 0,
    width: Number(s.ancho || s.width || 0) || 0,
    height: Number(s.alto || s.height || 0) || 0
  };

  // 3. Ruta y Canal
  const pol = safeText(
    s.pol ||
    s.portPol ||
    getElValue('map-port-pol') ||
    getElValue('port-pol') ||
    'POL'
  ) || 'POL';

  const pod = safeText(
    s.pod ||
    s.portPod ||
    getElValue('map-port-pod') ||
    getElValue('port-pod') ||
    'POD'
  ) || 'POD';

  let rawCanal = safeText(
    s.canal_efectivo ||
    s.canal ||
    s.selectedCanal ||
    getElValue('selected-canal') ||
    'Ninguno'
  );

  if (rawCanal === 'Auto' || !rawCanal) {
    rawCanal = safeText(s.canal_efectivo) || 'Ninguno';
  }

  const canal = rawCanal;
  const isSuez = String(canal).toUpperCase().includes('SUEZ');

  const awrpApplicable = Boolean(
    s.awrpApplicable ||
    s.awrp ||
    s.warRisk ||
    isSuez
  );

  const isAlgeriaPod = /\bDZ\b|ALGERIA|ARGELIA|BEJAIA|ORAN|SKIKDA|ANNABA|MOSTAGANEM|ARZEW|DJEN\s*DJEN/i.test(
    `${pod} ${s.country || ''} ${s.countryPod || ''}`
  );

  const podWaitDays = Number(
    s.podWaitDays ??
    s.smartAdjustments?.anchorageDays ??
    s.anchorageDays ??
    s.podCongestionDays ??
    s.waitDaysPod ??
    getElValue('t-fondeo') ??
    (isAlgeriaPod ? 1.5 : 0)
  ) || (isAlgeriaPod ? 1.5 : 0);

  const isIndiaPol = Boolean(
    /\bIN\b|INDIA|CHENNAI|MADRAS|MUMBAI|KANDLA|MUNDRA|TUTICORIN|VISAKHAPATNAM|PARADIP|KOCHI|HALDIA|KOLKATA/i.test(
      `${pol} ${s.countryPol || ''} ${s.polCountry || ''}`
    )
  );

  const isPartCargo = (s.isPartCargo === false || s.fullCargo === true)
    ? false
    : Boolean(s.isPartCargo || (dwt > 0 && quantityMT > 0 && (quantityMT / dwt) < 0.80));

  const loadRateMT = Number(
    s.loadRate ||
    s.loadingRate ||
    s.ritmoCarga ||
    s.load_rate ||
    getElValue('rate-load') ||
    getElValue('ritmo_nominal_pol') ||
    getElValue('gc-laytime-load-val') ||
    0
  ) || 0;

  const dischargeRateMT = Number(
    s.dischargeRate ||
    s.dischargingRate ||
    s.ritmoDescarga ||
    s.discharge_rate ||
    getElValue('rate-disch') ||
    getElValue('ritmo_nominal_pod') ||
    getElValue('gc-laytime-disch-val') ||
    0
  ) || 0;

  // 4. Negociación (Sección 8 y 10)
  const rawRole = s.commercialRole || s.commercial_role || s.role || globalState.commercialRole || globalState.commercial_role || 'OWNER';
  const roleNorm = String(rawRole).toUpperCase();
  const isChartererRole = roleNorm.includes('CHARTERER') || roleNorm.includes('FLETADOR');

  const chartererTargetInput = doc?.getElementById('negotiation-charterer-target');
  const chartererTargetEdited = chartererTargetInput?.dataset?.userEdited === 'true';

  const initialOwnerOfferVal = Number(
    s.initialOfferUSDMT ||
    s.initialOwnerOffer ||
    s.negotiationOwnerOffer ||
    s.ownerOffer ||
    getElValue('negotiation-owner-offer')
  ) || 0;

  const freightBuyVal = Number(s.freightRate || getElValue('freight-rate')) || 0;
  const freightSellVal = Number(s.freightSell || getElValue('freight-sell')) || 0;
  const chartererTargetVal = Number(s.chartererTarget || s.negotiationChartererTarget || getElValue('negotiation-charterer-target')) || 0;
  const explicitTarget = Number(s.targetFreightUSDMT || s.targetFreight) || 0;

  // Referencia inicial Armador
  const initialOfferUSDMT = initialOwnerOfferVal || freightBuyVal || freightSellVal || 0;

  // En rol OWNER (o si no se editó manualmente #negotiation-charterer-target), priorizar #freight-sell / s.freightSell
  let targetFreightUSDMT = 0;
  if (explicitTarget > 0) {
    targetFreightUSDMT = explicitTarget;
  } else if (isChartererRole || chartererTargetEdited) {
    targetFreightUSDMT = chartererTargetVal || freightSellVal || freightBuyVal || 0;
  } else {
    // Rol OWNER / Armador por defecto
    targetFreightUSDMT = freightSellVal || chartererTargetVal || freightBuyVal || 0;
  }

  const demurrageUSDDay = Number(
    s.demurrageUSDDay ||
    s.agreedDemurrageUSDDay ||
    s.demurrageRate ||
    s.demurrageUsdDay ||
    s.demurrage ||
    getElValue('demurrage-rate') ||
    0
  ) || 0;

  const laycan = formatLaycan(s, getElValue);

  let charterParty = safeText(
    s.charterPartyStandard ||
    s.charterParty ||
    'GENCON 1994'
  ) || 'GENCON 1994';

  if (/^GENCON$/i.test(charterParty.trim())) {
    charterParty = 'GENCON 1994';
  }

  const rawComm = s.commPct ?? s.commissionPct ?? s.commission ?? (doc ? getElValue('comm-pct') : null);
  const commPct = (rawComm !== null && rawComm !== '' && Number.isFinite(Number(rawComm)))
    ? Number(rawComm)
    : 0;

  const offerValidityHours = Number(s.offerValidityHours) || 24;
  const subjectsLiftingHours = Number(s.subjectsLiftingHours) || 48;

  const costeTrincaje = Number(
    s.costeTrincaje ||
    getElValue('input-trincaje') ||
    0
  ) || 0;

  const estibaTerminal = Number(
    s.estibaTerminal ||
    s.stevedoringCosts ||
    getElValue('stevedoring-costs') ||
    0
  ) || 0;

  // 5. Motor de Escudos Legales y Términos Marítimos
  const activeShields = [];
  let terms = 'FIOS';

  if (cargoClassification.mode === 'cement_carrier') {
    terms = 'FIO';
    activeShields.push('FIO_PNEUMATIC');
  } else if (cargoClassification.isBulk) {
    terms = 'FIOT';
    activeShields.push('FIOT_BULK');
  } else if (cargoClassification.mode === 'timber_deck_breakbulk') {
    terms = 'FIOSLSD';
    activeShields.push('FIOSLSD_TIMBER');
  } else if (requiresDunnageOrLashing) {
    if (costeTrincaje === 0 && estibaTerminal === 0) {
      activeShields.push('FIOSLSD');
      terms = 'FIOSLSD';
    } else {
      activeShields.push('FIOS_LASHING_INCLUDED');
      terms = 'FIOS (Lashing/Dunnage Included by Owners)';
    }
  } else {
    terms = 'FIOS';
  }

  // Regla OAP (Over-Age Insurance Premium >= 20 años)
  const currentYear = new Date().getFullYear();
  if (yearBuilt > 0 && (currentYear - yearBuilt >= 20)) {
    activeShields.push('OAP');
  }

  // Regla CONWARTIME / AWRP (Suez o awrpApplicable)
  if (isSuez || awrpApplicable) {
    activeShields.push('CONWARTIME_AWRP');
  }

  // Regla WIBON_NON_REV_FD (Espera >= 1.0 d)
  if (podWaitDays >= 1.0) {
    activeShields.push('WIBON_NON_REV_FD');
  }

  // Regla PAYMENT_BBB_TAXES (Argelia)
  if (isAlgeriaPod) {
    activeShields.push('PAYMENT_BBB_TAXES');
  }

  const deltaUSDMT = targetFreightUSDMT > 0 && initialOfferUSDMT > 0
    ? Math.round((targetFreightUSDMT - initialOfferUSDMT) * 100) / 100
    : 0;

  return {
    vesselName,
    imo,
    dwt,
    yearBuilt,
    flag,
    isGearless,
    isShoreCraneRequired,
    gearDescription,
    quantityMT,
    cargoProduct,
    cargoCategory,
    isBreakbulkOrProject,
    requiresDunnageOrLashing,
    unitWeightMT,
    dimensions,
    pol,
    pod,
    canal,
    isSuez,
    awrpApplicable,
    isAlgeriaPod,
    podWaitDays,
    initialOfferUSDMT,
    targetFreightUSDMT,
    deltaUSDMT,
    demurrageUSDDay,
    laycan,
    charterParty,
    costeTrincaje,
    estibaTerminal,
    terms,
    activeShields,
    cargoClassification,
    cargoMode: cargoClassification.mode,
    isBulk: cargoClassification.isBulk,
    isCementCarrier: cargoClassification.isCementCarrier,
    isPneumatic: cargoClassification.isPneumatic,
    isTimber: cargoClassification.isTimber,
    hasDeckCranes: cargoClassification.hasDeckCranes,
    isMarble: isMarbleArchetype,
    isIndiaPol,
    isPartCargo,
    loadRateMT,
    dischargeRateMT,
    commPct,
    offerValidityHours,
    subjectsLiftingHours
  };
}

/**
 * Renderiza el texto de contraoferta estructurado para enviar por Email o WhatsApp en EN o ES.
 * NUNCA incluye OPEX, BÚNKER, PDA, PEAJE CANAL USD NI MARGEN NETO.
 */
export function renderCounterOfferText(ctxParam, { format = 'email', lang = 'en', isAccepted = false } = {}) {
  const ctx = ctxParam || buildCounterOfferContext();
  const isEn = lang === 'en';
  const isEmail = format === 'email';

  const mode = ctx.cargoMode || ctx.cargoClassification?.mode || 'unitized_breakbulk';
  const isBulk = Boolean(ctx.isBulk || ctx.cargoClassification?.isBulk);

  let vesselGearTxt = '';
  if (mode === 'cement_carrier') {
    vesselGearTxt = isEn
      ? 'Gearless Cement Carrier (Pneumatic / Closed System · Shore cranes not required)'
      : 'Cementero Neumático Gearless (Sistema cerrado neumático · Grúas portuarias no requeridas)';
  } else if (ctx.isGearless) {
    vesselGearTxt = isEn ? 'Gearless — Shore cranes required' : 'Gearless (sin grúas) — Se requieren grúas portuarias';
  } else if (ctx.isShoreCraneRequired) {
    vesselGearTxt = isEn ? "Vessel's gear not to be used — Shore cranes required" : 'Medios del buque no utilizables — Se requieren grúas portuarias';
  } else {
    vesselGearTxt = `${isEn ? 'Gear' : 'Grúas'}: ${ctx.gearDescription || 'Geared'}`;
  }

  const vesselParts = [ctx.vesselName];
  if (ctx.flag) vesselParts.push(`${isEn ? 'Flag' : 'Bandera'}: ${ctx.flag}`);
  if (ctx.yearBuilt > 0) vesselParts.push(`${isEn ? 'Built' : 'Año'}: ${ctx.yearBuilt}`);
  if (ctx.dwt > 0) vesselParts.push(`DWT: ${ctx.dwt.toLocaleString('en-US')} ${isEn ? 'MT' : 'TM'}`);
  if (ctx.imo) vesselParts.push(`IMO: ${ctx.imo}`);
  if (vesselGearTxt) vesselParts.push(vesselGearTxt);
  vesselParts.push('All Details About (ADA)');
  const vesselSummary = vesselParts.join(' · ');

  const isMarble = Boolean(ctx.isMarble || /m[aá]rmol|marble/i.test(ctx.cargoProduct || ''));
  const resolvedProduct = isMarble
    ? (isEn ? 'Marble Blocks' : 'Bloques de Mármol')
    : ctx.cargoProduct;

  const displayLaycan = formatDisplayLaycan(ctx.laycan, lang);
  const displayPol = capitalizePortName(ctx.pol);
  const displayPod = capitalizePortName(ctx.pod);

  // Formato Carga
  const qtyFormatted = ctx.quantityMT > 0 ? `${ctx.quantityMT.toLocaleString('en-US')} ${isEn ? 'MT' : 'TM'}` : (isEn ? 'TBA MT' : 'TBA TM');
  const partCargoPrefix = ctx.isPartCargo ? (isEn ? 'Part Cargo (P/C) · ' : 'Carga Parcial (P/C) · ') : '';
  const cargoDescription = `${partCargoPrefix}${qtyFormatted} (5% MOLOO) · ${resolvedProduct}`;

  const dimsList = [];
  if (ctx.unitWeightMT > 0) dimsList.push(`${isEn ? 'Piece unit weight' : 'Peso unitario'}: ${ctx.unitWeightMT} MT`);
  const dimL = Number(ctx.dimensions?.length || ctx.dimensions?.lengthM || 0);
  const dimW = Number(ctx.dimensions?.width || ctx.dimensions?.widthM || 0);
  const dimH = Number(ctx.dimensions?.height || ctx.dimensions?.heightM || 0);
  if (dimL > 0 || dimW > 0 || dimH > 0) {
    dimsList.push(`${isEn ? 'Dims' : 'Dimensiones'}: ${dimL}m x ${dimW}m x ${dimH}m`);
  }
  const dimsText = dimsList.length > 0 ? ` (${dimsList.join(' · ')})` : '';

  // Formato Flete
  const freightFormatted = ctx.targetFreightUSDMT > 0
    ? `USD ${ctx.targetFreightUSDMT.toFixed(2)} / ${isEn ? 'MT' : 'TM'}`
    : (isEn ? 'USD TBA / MT' : 'USD TBA / TM');

  // Formato Demora
  const demurrageFormatted = ctx.demurrageUSDDay > 0
    ? `USD ${Math.round(ctx.demurrageUSDDay).toLocaleString('en-US')} / ${isEn ? 'day' : 'día'}`
    : (isEn ? 'USD TBA / day' : 'USD TBA / día');

  // Plancha & Demora
  const loadRateStr = ctx.loadRateMT > 0 ? `${ctx.loadRateMT.toLocaleString('en-US')} MT PWWD` : '[TBA MT PWWD]';
  const dischRateStr = ctx.dischargeRateMT > 0 ? `${ctx.dischargeRateMT.toLocaleString('en-US')} MT PWWD` : '[TBA MT PWWD]';
  const dischRegime = ctx.isAlgeriaPod ? 'FSHEX UU' : 'SHEX UU';

  // Términos de Estiba / Lashing
  const hasFioslsd = ctx.activeShields.includes('FIOSLSD');
  const hasFiosWithLashing = ctx.activeShields.includes('FIOS_LASHING_INCLUDED');

  // Escudos y cláusulas
  const hasOap = ctx.activeShields.includes('OAP');
  const hasWarRisk = ctx.activeShields.includes('CONWARTIME_AWRP');
  const hasPaymentBbb = ctx.activeShields.includes('PAYMENT_BBB_TAXES');

  if (isEmail) {
    const subjectPrefix = isAccepted
      ? (isEn ? 'FIXTURE RECAP (ON SUBJECTS)' : 'FIXTURE RECAP (ON SUBJECTS)')
      : (isEn ? 'COUNTER-OFFER' : 'CONTRAOFERTA');
    const vesselPrefix = isEn ? 'MV' : 'BM';
    const subject = `${subjectPrefix} - ${vesselPrefix} ${ctx.vesselName} - ${qtyFormatted} ${resolvedProduct} - ${displayPol} / ${displayPod}`;

    const greeting = isEn
      ? `Dear Charterers / Commercial Brokers,\n\nPlease find our formal commercial ${isAccepted ? 'fixture recap' : 'counter-offer'} based on current operational assessment:`
      : `Estimados Fletadores / Brókers Comerciales,\n\n${isAccepted ? 'Adjuntamos nuestro recap de fijación basado en la evaluación operativa actual:' : 'Adjuntamos nuestra contraoferta comercial formal basada en la evaluación operativa actual:'}`;

    const clauses = [];

    // 1. Buque
    clauses.push(isEn
      ? `1. VESSEL: MV ${ctx.vesselName}${ctx.imo ? ` (IMO ${ctx.imo})` : ''} · ${ctx.flag ? `Flag: ${ctx.flag} · ` : ''}${ctx.yearBuilt > 0 ? `Built: ${ctx.yearBuilt} · ` : ''}${ctx.dwt > 0 ? `DWT: ${ctx.dwt.toLocaleString('en-US')} MT · ` : ''}${vesselGearTxt} · All Details About (ADA)`
      : `1. BUQUE: BM ${ctx.vesselName}${ctx.imo ? ` (IMO ${ctx.imo})` : ''} · ${ctx.flag ? `Bandera: ${ctx.flag} · ` : ''}${ctx.yearBuilt > 0 ? `Año: ${ctx.yearBuilt} · ` : ''}${ctx.dwt > 0 ? `DWT: ${ctx.dwt.toLocaleString('en-US')} TM · ` : ''}${vesselGearTxt} · All Details About (ADA)`
    );

    // 2. Carga
    let cargoClause = isEn
      ? `2. CARGO: ${cargoDescription}${dimsText}.`
      : `2. CARGA: ${cargoDescription}${dimsText}.`;

    if (mode === 'cement_carrier') {
      cargoClause += isEn
        ? ` Clean, dry, cement-tight silos/holds, free from hardened lumps or previous cargo contamination. Loading and discharging operations strictly via vessel's closed pneumatic system and manifolds. Zero tolerance to moisture or rain during hose connection and pumping (immediate suspension upon precipitation). Cargo weight to be determined by joint initial/final Draft Survey or certified terminal flowmeter/weighbridge.`
        : ` Silos/bodegas limpios, secos, estancos al cemento y libres de costras, terrones o contaminación previa. Operaciones de carga y descarga exclusivamente mediante sistema neumático cerrado y colectores del buque. Cero tolerancia a humedad o lluvia durante la conexión de mangueras y bombeo (suspensión inmediata ante precipitación). Peso determinado mediante Draft Survey conjunto inicial/final o medidor de flujo/báscula certificada de terminal.`;
    } else if (mode === 'bulk_fertilizer') {
      cargoClause += isEn
        ? ` In bulk. Cargo subject to IMSBC Code requirements (Group B / C). Shippers to declare full cargo properties, chemical composition, TML and moisture certificate prior to loading. Holds to be presented clean, dry, odor-free, free of rust scale and previous cargo residues, with hatch covers strictly weathertight (hose-tested). High hygroscopic sensitivity: loading strictly prohibited under rain or excessive humidity. Hold washing, cleaning and residue disposal per MARPOL Annex V at discharge strictly for Charterers' time and account.`
        : ` A granel. Carga sujeta a los requisitos del Código IMSBC (Grupo B / C). El cargador deberá presentar declaración formal de carga, composición química, límite de humedad transportable (TML) y certificado de humedad previo a la carga. Bodegas limpias, secas, inodoras, libres de óxido suelto y residuos anteriores, con tapas de escotilla estrictamente estancas (hose-tested). Alta sensibilidad higroscópica: estrictamente prohibida la carga o apertura de escotillas bajo lluvia o humedad excesiva. Lavado, limpieza de bodegas y eliminación de residuos conforme a MARPOL Anexo V en descarga por cuenta y tiempo del fletador.`;
    } else if (mode === 'timber_bulk') {
      cargoClause += isEn
        ? ` In bulk. Solid biomass subject to IMSBC Code regulations. Strict moisture control and temperature monitoring required. Enclosed space entry restrictions apply due to oxygen depletion, CO emission and self-heating hazards. Ventilation to be performed strictly in accordance with vessel's manual and shippers' declarations.`
        : ` A granel. Biomasa sólida sujeta al Código IMSBC. Control estricto de humedad y monitoreo continuo de temperatura. Aplican restricciones de acceso a espacios cerrados por riesgo de depleción de oxígeno, emisión de monóxido de carbono (CO) y auto-calentamiento. Ventilación efectuada estrictamente conforme al manual del buque y declaración del cargador.`;
    } else if (mode === 'dry_bulk_general') {
      cargoClause += isEn
        ? ` In bulk. Carriage subject to the IMSBC Code. Shippers to provide official cargo declaration, Group A/B/C classification, and moisture/TML certificates prior to loading. Holds to be passed clean, dry, and suitable for cargo. Cargo weight determined by joint Draft Survey at both ends.`
        : ` A granel. Transporte sujeto al Código IMSBC. El cargador deberá aportar declaración oficial de carga, clasificación Grupo A/B/C y certificados de humedad/TML antes de la carga. Bodegas presentadas limpias, secas y aptas para la carga. Peso determinado por Draft Survey conjunto en ambos puertos.`;
    } else if (mode === 'timber_deck_breakbulk') {
      cargoClause += isEn
        ? ` Timber/Forestry products. Carriage subject to the IMO Code of Safe Practice for Ships Carrying Timber Deck Cargoes (TDC Code). Cargo may be loaded under deck and/or on deck at Charterers'/Shippers' risk and expense, Bills of Lading to be claused "On deck at Charterers' risk". Stanchions/uprights, lashing materials, chains, turnbuckles and stickers/dunnage strictly for Charterers' time, risk and expense. Vessel stability and intact GM to comply strictly with IMO TDC standards.`
        : ` Madera / Productos forestales. Transporte sujeto al Código IMO TDC (Code of Safe Practice for Ships Carrying Timber Deck Cargoes). Carga estibable bajo cubierta y/o sobre cubierta a riesgo, cuenta y gasto del fletador/cargador, conocimientos de embarque (B/L) clausulados "On deck at Charterers' risk". Puntales/estacas (stanchions), trincaje, cadenas, tensores y maderas separadoras (stickers/dunnage) estrictamente por cuenta, riesgo y tiempo del fletador. Estabilidad del buque y GM intacto en estricto cumplimiento con estándares IMO TDC.`;
    }

    if (ctx.isPartCargo) {
      cargoClause += isEn
        ? ` Owners' liberty to complete vessel with other lawful/compatible cargoes and to call at any ports in any order (Completion Liberty).`
        : ` Libertad del Armador para completar el buque con otras cargas lícitas/compatibles y hacer escala en cualquier puerto en cualquier orden (Completion Liberty).`;
    }

    if (!isBulk && mode !== 'timber_deck_breakbulk') {
      if (ctx.unitWeightMT >= 10 || isMarble) {
        cargoClause += isEn
          ? ` Sufficient load-spreading timber/dunnage to be supplied by Charterers to ensure vessel's tanktop strength is strictly respected. Removal and disposal of all lashing/dunnage materials at discharge port strictly for Charterers' time and account.`
          : ` Suministro de maderas de reparto (load-spreading timber/dunnage) suficientes por cuenta del fletador para respetar estrictamente la resistencia de plancha (tanktop strength). La retirada y limpieza de todos los materiales de trincaje/dunnage en puerto de descarga será estrictamente por cuenta y tiempo del fletador.`;
      }

      if (ctx.isBreakbulkOrProject || ctx.requiresDunnageOrLashing || isMarble) {
        cargoClause += isEn
          ? ` Final Packing List and technical drawings to be submitted and approved by Owners/Master prior to lifting subjects.`
          : ` Packing List definitivo y planos técnicos a ser suministrados y aprobados por Armador/Capitán antes de levantar sujetos.`;
      }
    }
    clauses.push(cargoClause);

    // 3. Laycan
    clauses.push(isEn
      ? `3. LAYCAN: ${displayLaycan}`
      : `3. LAYCAN: ${displayLaycan}`
    );

    // 4. Puertos
    const suezText = ctx.isSuez
      ? (isEn ? ' (intended via Suez Canal, always subject to War Risk / CONWARTIME Clause)' : ' (previsto vía Canal de Suez, siempre sujeto a Cláusula de Riesgo de Guerra / CONWARTIME)')
      : (ctx.canal && ctx.canal !== 'Ninguno' ? ` (via ${ctx.canal})` : '');

    clauses.push(isEn
      ? `4. PORTS: 1 safe port, 1 safe berth (1SP 1SB AAAA) ${displayPol} to 1 safe port, 1 safe berth (1SP 1SB AAAA) ${displayPod}${suezText}. Always Accessible, Always Afloat, NAABSA excluded.`
      : `4. PUERTOS: 1 puerto seguro, 1 muelle seguro (1SP 1SB AAAA) ${displayPol} a 1 puerto seguro, 1 muelle seguro (1SP 1SB AAAA) ${displayPod}${suezText}. Siempre Accesible, Siempre a Flote, NAABSA excluido.`
    );

    // 5. Flete y Términos
    let freightBasisTxt = ctx.terms;
    if (mode === 'cement_carrier') {
      freightBasisTxt = isEn ? 'FIO pneumatic' : 'FIO neumático';
    } else if (isBulk) {
      freightBasisTxt = 'FIOT';
    } else if (mode === 'timber_deck_breakbulk') {
      freightBasisTxt = isEn ? 'FIOSLSD (Under/On Deck)' : 'FIOSLSD (Bajo/Sobre Cubierta)';
    }

    clauses.push(isEn
      ? `5. FREIGHT RATE & TERMS: ${freightFormatted} on intaken (B/L) weight on ${freightBasisTxt} basis. Freight deemed fully earned upon shipment, discountless and non-returnable, vessel and/or cargo lost or not lost.`
      : `5. TARIFA DE FLETE & TÉRMINOS: ${freightFormatted} sobre peso conocimiento (B/L) base ${freightBasisTxt}. Flete considerado totalmente devengado al embarque, sin descuento ni devolución, buque y/o carga perdidos o no perdidos.`
    );

    // 6. Condiciones de Pago
    const indiaTaxText = ctx.isIndiaPol
      ? (isEn ? ' Indian Freight Tax (Section 172), if any, strictly for Charterers\' account.' : ' Impuesto sobre Fletes de la India (Indian Freight Tax Section 172), si aplicase, estrictamente por cuenta del fletador.')
      : '';

    clauses.push(isEn
      ? `6. FREIGHT PAYMENT & TAXES: 100% freight payable within 3 banking days after B/L signing, always strictly Before Breaking Bulk (BBB). Bills of Lading to be marked "Freight Payable as per Charter Party". All local freight taxes, port dues on cargo, and any statutory withholdings at both loading and discharging ports are strictly for Charterers' account.${indiaTaxText}`
      : `6. CONDICIONES DE PAGO E IMPUESTOS: 100% del flete pagadero dentro de los 3 días hábiles bancarios tras la firma del B/L, siempre estrictamente Antes de Romper Carga (BBB). Conocimientos de embarque (B/L) marcados "Freight Payable as per Charter Party". Todos los impuestos locales sobre flete, tasas portuarias sobre la carga y retenciones fiscales en ambos puertos de carga y descarga son estrictamente por cuenta del fletador.${indiaTaxText}`
    );

    // 7. Plancha y Demoras
    clauses.push(isEn
      ? `7. LAYTIME & DEMURRAGE: Loading rate: ${loadRateStr} SSHEX UU. Discharging rate: ${dischRateStr} ${dischRegime}. Laytime non-reversible. Notice of Readiness (NOR) time to commence per GENCON 1994 Cl. 6(c) (at 13:00 hours if NOR tendered before noon, or at 06:00 hours next working day if tendered afternoon). Time lost waiting for berth to count as laytime whether in berth or not (WIBON, WCCON, WIFPON, WIPON). Demurrage ${demurrageFormatted} pro rata. Free Despatch (FD). Demurrage payable within 15 banking days against Owners' invoice and Statement of Facts (SOF).`
      : `7. PLANCHA Y DEMORAS: Ritmo de carga: ${loadRateStr} SSHEX UU. Ritmo de descarga: ${dischRateStr} ${dischRegime}. Plancha no reversible. Cómputo de tiempo tras Aviso de Alistamiento (NOR) según GENCON 1994 Cl. 6(c) (a las 13:00 h si NOR antes del mediodía, o a las 06:00 h del siguiente día hábil si después). Tiempo de espera de muelle computará como plancha tanto dentro como fuera de muelle (WIBON, WCCON, WIFPON, WIPON). Demoras ${demurrageFormatted} pro rata. Despacho Libre (Free Despatch - FD). Demoras pagaderas dentro de los 15 días hábiles bancarios contra factura de Armadores y Estado de Hechos (SOF).`
    );

    // 8. Estiba, Trincaje y Grúas
    if (mode === 'cement_carrier') {
      clauses.push(isEn
        ? `8. HANDLING, PNEUMATIC SYSTEM & CLEANLINESS: FIO Pneumatic terms. Loading and discharging operations exclusively conducted via vessel's closed pneumatic system, pipes and manifolds. Shore connections, hoses, pipeline booster pressure to receiving silos, electrical power, and terminal dust filters strictly for Charterers' time, risk and expense. No shore cranes required. Operations to cease immediately during rain/precipitation. Sweeping and clearance of residual heel/stripping agreed upon completion of discharge.`
        : `8. MANIPULACIÓN, SISTEMA NEUMÁTICO Y LIMPIEZA: Términos FIO Neumático. Operaciones de carga y descarga exclusivamente conducidas a través del sistema neumático cerrado, tuberías y colectores del buque. Conexiones de tierra, mangueras, presión de tubería hasta silos receptores, suministro eléctrico y filtros antipolvo de terminal estrictamente por cuenta, riesgo y tiempo del fletador. Grúas portuarias no requeridas. Suspensión inmediata de operaciones en caso de lluvia/precipitación. Barrido y retirada de talón residual (stripping) acordados a la finalización de la descarga.`
      );
    } else if (mode === 'bulk_fertilizer') {
      clauses.push(isEn
        ? `8. STEVEDORING, TRIMMING & HOLD CLEANLINESS: FIOT (Free In & Out and Trimmed). Loading, spout trimming and discharging by Charterers' stevedores free of risk, expense and liability to Owners. Holds to be presented thoroughly washed with fresh water, dried, rust-free and odor-free. Hatch covers to remain tightly sealed during precipitation. Final hold washing and disposal of corrosive washwater/residues after discharge strictly for Charterers' time and account in compliance with MARPOL Annex V.${ctx.hasDeckCranes ? " Ship's cranes and grabs to be in good working order." : " Shore gear/grabs to be supplied by Charterers."}`
        : `8. ESTIBA, TRIMADO Y LIMPIEZA DE BODEGAS: FIOT (Free In & Out and Trimmed). Carga, trimado (spout trimmed) y descarga por estibadores del fletador libres de riesgo, gasto y responsabilidad para el Armador. Bodegas lavadas con agua dulce, secas, libres de óxido suelto y olores. Tapas de escotilla cerradas herméticamente durante precipitaciones. Lavado final de bodegas y eliminación de aguas de lavado corrosivas/residuos tras la descarga estrictamente por cuenta y tiempo del fletador según MARPOL Anexo V.${ctx.hasDeckCranes ? " Grúas y cucharas del buque en buen estado operativo." : " Medios de tierra/cucharas suministrados por el fletador."}`
      );
    } else if (isBulk) {
      clauses.push(isEn
        ? `8. STEVEDORING, TRIMMING & GEAR: FIOT (Free In & Out and Trimmed). Loading, discharging and spout trimming by Charterers' stevedores free of expense, liability and risk to Owners. Holds to be clean, dry and swept to satisfaction of independent surveyor prior to loading.${ctx.hasDeckCranes ? " Ship's cranes and grabs in good order (breakdown not to count as laytime)." : " Shore handling equipment/grabs to be arranged and paid by Charterers."}`
        : `8. ESTIBA, TRIMADO Y MEDIOS: FIOT (Free In & Out and Trimmed). Carga, descarga y trimado (spout trimmed) por estibadores del fletador libres de gasto, responsabilidad y riesgo para el Armador. Bodegas limpias, secas y barridas a satisfacción de perito independiente antes de la carga.${ctx.hasDeckCranes ? " Grúas y cucharas del buque en buen orden de trabajo (parada mecánica no computa plancha)." : " Equipos de manipulación/cucharas de terminal a cargo y coste del fletador."}`
      );
    } else if (mode === 'timber_deck_breakbulk') {
      clauses.push(isEn
        ? `8. STEVEDORING, LASHING & TIMBER DECK GEAR: FIOSLSD (Free In & Out, Stowed, Lashed, Secured & Dunnaged). Loading, stowage under/on deck, uprights/stanchions, wire/chain lashing, securing, dunnage/stickers and unlashing strictly for Charterers' time, risk and expense under Master's supervision. Shore cranes of sufficient SWL to be arranged and paid by Charterers if required.`
        : `8. ESTIBA, TRINCAJE Y MEDIOS FORESTALES: FIOSLSD (Free In & Out, Stowed, Lashed, Secured & Dunnaged). Carga, estiba bajo/sobre cubierta, puntales/estacas (stanchions), trincaje con cadenas/cables, aseguramiento, maderas separadoras (stickers/dunnage) y destrincaje estrictamente por cuenta, riesgo y tiempo del fletador bajo supervisión del Capitán. Grúas portuarias de SWL suficiente a cargo del fletador si se requieren.`
      );
    } else if (hasFioslsd) {
      if (ctx.isShoreCraneRequired) {
        clauses.push(isEn
          ? `8. STEVEDORING, LASHING & GEAR: FIOSLSD (Free In & Out, Stowed, Lashed, Secured & Dunnaged). Loading, stowage, dunnage, lashing and securing strictly for Charterers' risk, time and expense. Shore cranes of sufficient SWL to be arranged, contracted and paid by Charterers at both ports. Final stowage plan subject to Master's technical satisfaction.`
          : `8. ESTIBA, TRINCAJE Y MEDIOS: FIOSLSD (Free In & Out, Stowed, Lashed, Secured & Dunnaged). Carga, estiba, maderas/dunnage, trincaje y aseguramiento estrictamente por cuenta, riesgo y tiempo del fletador. Grúas portuarias de capacidad SWL suficiente a ser contratadas, operadas y pagadas por el fletador en ambos puertos. Plano final de estiba sujeto a aprobación del Capitán.`
        );
      } else {
        clauses.push(isEn
          ? `8. STEVEDORING, LASHING & GEAR: FIOSLSD (Free In & Out, Stowed, Lashed, Secured & Dunnaged). Loading, stowage, dunnage, lashing and securing strictly for Charterers' risk, time and expense. Shore cranes (if required / gearless vessel) to be arranged and paid by Charterers. Final stowage plan subject to Master's technical satisfaction.`
          : `8. ESTIBA, TRINCAJE Y MEDIOS: FIOSLSD (Free In & Out, Stowed, Lashed, Secured & Dunnaged). Carga, estiba, maderas/dunnage, trincaje y aseguramiento estrictamente por cuenta, riesgo y tiempo del fletador. Grúas portuarias (en caso de buque gearless o izado pesado) a cargo y coste del fletador. Plano final de estiba sujeto a aprobación del Capitán.`
        );
      }
    } else if (hasFiosWithLashing) {
      clauses.push(isEn
        ? `8. STEVEDORING & LASHING: FIOS terms with lashing and dunnage included and performed by Owners as agreed. Shore handling and stevedoring at terminal by Charterers. Final packing and piece distribution subject to Master's prior technical approval.`
        : `8. ESTIBA Y TRINCAJE: Términos FIOS con trincaje y dunnage incluidos y ejecutados por el Armador según acuerdo. Manipulación en terminal por cuenta del fletador. Embalaje y distribución final sujetos a aprobación técnica previa del Capitán.`
      );
    } else {
      clauses.push(isEn
        ? `8. STEVEDORING: FIOS (Free In & Out Stowed). Stevedores at both ends to be appointed and paid by Charterers.`
        : `8. ESTIBA: FIOS (Free In & Out Stowed). Estibadores en ambos puertos a ser designados y pagados por el fletador.`
      );
    }

    // 9. Riesgo de Guerra / AWRP
    if (hasWarRisk) {
      const suezPcaspText = ctx.isSuez
        ? (isEn
            ? ', armed guards (PCASP), Kidnap & Ransom (K&R) premium,'
            : ', guardias armados (PCASP), prima de secuestro y rescate (K&R)')
        : '';
      clauses.push(isEn
        ? `${clauses.length + 1}. WAR RISK & ROUTING: BIMCO CONWARTIME 2013 clause deemed incorporated. Vessel has full liberty to deviate at Owners' discretion. Any Additional War Risk Premium (AWRP)${suezPcaspText} and crew war bonuses for transit strictly for Charterers' account against official vouchers.`
        : `${clauses.length + 1}. RIESGO DE GUERRA Y RUTA: Se incorpora la cláusula BIMCO CONWARTIME 2013. El buque mantiene total libertad de ruta a discreción del Armador. Cualquier prima adicional por riesgo de guerra (AWRP)${suezPcaspText} y pluses de guerra de la tripulación por el tránsito serán estrictamente por cuenta del fletador contra comprobantes oficiales.`
      );
    }

    // 10. Prima de Antigüedad (OAP)
    if (hasOap) {
      clauses.push(isEn
        ? `${clauses.length + 1}. OVER-AGE INSURANCE (OAP): Any Over-Age Insurance Premium (OAP) on cargo strictly for Charterers' account.`
        : `${clauses.length + 1}. PRIMA DE EDAD (OAP): Cualquier recargo de prima de seguro marítimo por antigüedad del buque (OAP) sobre la carga será estrictamente por cuenta del fletador.`
      );
    }

    // 11. Daños de Estibadores / Colectores y Silos
    if (mode === 'cement_carrier') {
      clauses.push(isEn
        ? `${clauses.length + 1}. EQUIPMENT DAMAGE & SILO CONTAMINATION: Any damage to vessel's pneumatic manifolds, discharge pipes, compressors, valves, or silo contamination resulting from wet/substandard cargo or terminal operation shall be notified in writing within 24 hours of occurrence. Any damage affecting vessel's seaworthiness, Class, or cargo discharging capability shall be repaired prior to sailing strictly at Charterers' time and expense.`
        : `${clauses.length + 1}. DAÑOS EN EQUIPOS Y CONTAMINACIÓN DE SILOS: Cualquier daño a los colectores neumáticos, tuberías de descarga, compresores, válvulas o contaminación de silos provocada por producto húmedo/no conforme u operativa de terminal será notificado por escrito dentro de las 24 horas de ocurrido. Cualquier daño que afecte a la navegabilidad, Clase o capacidad de descarga del buque será reparado antes del zarpe estrictamente por cuenta y tiempo del fletador.`
      );
    } else {
      clauses.push(isEn
        ? `${clauses.length + 1}. STEVEDORE DAMAGE: Stevedores deemed Charterers' servants. Any stevedore damage to be notified in writing by Master to stevedores/Charterers within 24 hours of occurrence (or prior to sailing). Any damage affecting seaworthiness or class to be fully repaired prior to sailing at Charterers' time and expense.`
        : `${clauses.length + 1}. DAÑOS POR ESTIBADORES: Los estibadores se consideran dependientes del fletador. Cualquier daño causado por estibadores debe ser notificado por escrito por el Capitán dentro de las 24 horas de ocurrido (o antes del zarpe). Cualquier daño que afecte a la navegabilidad o Clase deberá ser totalmente reparado antes del zarpe por cuenta y tiempo del fletador.`
      );
    }

    // 12. Póliza, Consignatarios, Sanciones y Arbitraje
    const commText = ctx.commPct > 0
      ? (isEn ? `Commission: ${ctx.commPct}% on gross freight, deadfreight and demurrage.` : `Comisión: ${ctx.commPct}% sobre flete bruto, falso flete y demoras.`)
      : (isEn ? 'Commission: Net of address commission.' : 'Comisión: Neto de comisión de dirección.');

    clauses.push(isEn
      ? `${clauses.length + 1}. CHARTER PARTY, AGENTS, SANCTIONS & ARBITRATION: Governing proforma charter party: ${ctx.charterParty}. Owners' Agents at both ends. BIMCO Sanctions Clause for Voyage Charter Parties and BIMCO ISPS/MTSA Clause deemed incorporated. English Law and London Arbitration (LMAA Terms) to apply. ${commText}`
      : `${clauses.length + 1}. PÓLIZA, CONSIGNATARIOS, SANCIONES Y ARBITRAJE: Póliza proforma aplicable: ${ctx.charterParty}. Consignatarios del Armador en ambos extremos (Owners' Agents at both ends). Se incorporan la Cláusula de Sanciones BIMCO para Viajes de Fletamento (BIMCO Sanctions Clause for Voyage Charter Parties) y la Cláusula BIMCO ISPS/MTSA. Ley Inglesa y Arbitraje de Londres (Términos LMAA). ${commText}`
    );

    // 13. Sujetos y Validez
    let subjectsItem = '';
    if (mode === 'cement_carrier') {
      subjectsItem = isEn
        ? 'final cargo specification, pneumatic loading/discharging manifold compatibility & silo capacity confirmation'
        : 'especificación final de carga, compatibilidad de colectores neumáticos de carga/descarga y confirmación de capacidad de silos';
    } else if (isBulk) {
      subjectsItem = isEn
        ? 'final cargo declaration (IMSBC) and stowage/trimming plan'
        : 'declaración oficial de carga (IMSBC) y plano de estiba y trimado';
    } else if (mode === 'timber_deck_breakbulk') {
      subjectsItem = isEn
        ? 'final timber deck stowage plan and GM stability calculations'
        : 'plano final de estiba bajo/sobre cubierta y cálculos de estabilidad GM';
    } else {
      subjectsItem = isEn
        ? 'final packing list and stowage plan'
        : 'packing list final y plano de estiba';
    }

    clauses.push(isEn
      ? `${clauses.length + 1}. SUBJECTS & VALIDITY: Subject to: (a) Mutual agreement on formal CP clauses; (b) Shippers'/Receivers' stem and cargo readiness; (c) Owners'/Master's review and technical approval of ${subjectsItem}. All subjects to be lifted within ${ctx.subjectsLiftingHours} working hours from recap acceptance. Counter-offer valid for reply within ${ctx.offerValidityHours} hours from issuance.`
      : `${clauses.length + 1}. SUJETOS Y VALIDEZ: Sujeto a: (a) Acuerdo mutuo en cláusulas formales de póliza; (b) Disponibilidad de carga y confirmación de terminal; (c) Revisión y aprobación técnica de ${subjectsItem} por Armador/Capitán. Sujetos a ser levantados dentro de las ${ctx.subjectsLiftingHours} horas laborables tras aceptación del recap. Contraoferta válida para respuesta dentro de las ${ctx.offerValidityHours} horas desde su emisión.`
    );

    const signoff = isEn
      ? `\nWe await your prompt response.\n\nBest regards,\nCommercial Chartering Desk`
      : `\nQuedamos a la espera de su pronta confirmación.\n\nAtentamente,\nDepartamento Comercial y Fletamentos`;

    return `Subject: ${subject}\n\n${greeting}\n\n${clauses.join('\n\n')}\n${signoff}`;
  }

  // Formato WhatsApp (Compacto y Escaneable)
  if (isEn) {
    const lines = [
      isAccepted ? `*FIXTURE RECAP (ON SUBJECTS)*` : `*COMMERCIAL COUNTER-OFFER / RECAP TERMS*`,
      `🚢 *Vessel:* ${vesselSummary}`,
      `📦 *Cargo:* ${cargoDescription}${dimsText}`,
      `📍 *Route:* 1SP 1SB AAAA ${displayPol} ➔ 1SP 1SB AAAA ${displayPod}${ctx.isSuez ? ' (intended via Suez Canal, always subject to War Risk / CONWARTIME Clause)' : (ctx.canal && ctx.canal !== 'Ninguno' ? ` (via ${ctx.canal})` : '')}`,
      `📅 *Laycan:* ${displayLaycan}`,
      `💰 *Freight Rate:* ${freightFormatted} on intaken (B/L) weight (${ctx.terms}, deemed earned upon shipment)`,
      `💳 *Payment:* ${hasPaymentBbb ? "100% BBB (within 3 b.d. after B/L). Local freight taxes & dues for Charterers' account." : '100% BBB within 3 banking days after B/L.'}${ctx.isIndiaPol ? " Indian Freight Tax (Section 172) strictly for Charterers' account." : ''}`,
      `⏱️ *Laytime & Demurrage:* Loading: ${loadRateStr} (SSHEX UU) / Discharging: ${dischRateStr} (${dischRegime}) · Demurrage: ${demurrageFormatted} (FD, Non-Rev, WIBON, WCCON, WIFPON, WIPON)`,
      `🛡️ *Commercial Shields & Key Clauses:*`
    ];

    if (mode === 'cement_carrier') {
      lines.push(`• *FIO Pneumatic:* Closed system discharge, zero rain tolerance, draft survey/flowmeter, no shore cranes required, manifold & silo integrity.`);
    } else if (mode === 'bulk_fertilizer') {
      lines.push(`• *FIOT Fertilizer:* Free In/Out & Trimmed, IMSBC declaration, clean & weathertight holds, zero rain loading, MARPOL Annex V washwater disposal for Charterers.`);
    } else if (mode === 'timber_bulk') {
      lines.push(`• *FIOT Biomass:* Free In/Out & Trimmed, IMSBC biomass safety, temperature & moisture monitoring, enclosed space safety.`);
    } else if (isBulk) {
      lines.push(`• *FIOT Dry Bulk:* Free In/Out & Spout Trimmed, IMSBC declaration, clean swept holds, Draft Survey at both ends.`);
    } else if (mode === 'timber_deck_breakbulk') {
      lines.push(`• *FIOSLSD Timber:* IMO TDC Code, On Deck at Charterers' risk, uprights/stanchions & lashing strictly for Charterers.`);
    } else if (hasFioslsd) {
      if (ctx.isShoreCraneRequired) {
        lines.push(`• *FIOSLSD & Gear:* Lashing, dunnage & shore cranes of sufficient SWL strictly Charterers' risk & account at both ends.`);
      } else {
        lines.push(`• *FIOSLSD:* Lashing, securing, dunnage & shore cranes strictly Charterers' risk & account.`);
      }
    } else if (hasFiosWithLashing) {
      lines.push(`• *FIOS (Lashing incl.):* Lashing/dunnage by Owners as agreed. Packing list approval required.`);
    }
    if (hasWarRisk) {
      lines.push(`• *War Risk:* BIMCO CONWARTIME 2013 incorporated. AWRP${ctx.isSuez ? ', armed guards (PCASP), K&R' : ''} & crew bonuses for Charterers' account.`);
    }
    if (hasOap) {
      lines.push(`• *OAP:* Over-Age Insurance Premium on cargo strictly for Charterers' account.`);
    }
    if (hasPaymentBbb) {
      lines.push(`• *BBB / Taxes:* 100% Before Breaking Bulk. Local freight dues & taxes for Charterers.${ctx.isIndiaPol ? ' Indian Freight Tax (Section 172) strictly for Charterers.' : ''}`);
    }
    const legalBaseDamageEn = mode === 'cement_carrier'
      ? 'Manifold/silo damage for Charterers (24h notice, repair prior sailing)'
      : 'Stevedore damage for Charterers (24h notice, repair prior sailing)';
    lines.push(`• *Legal Base:* 5% MOLOO · ${legalBaseDamageEn} · ${ctx.charterParty} · Owners' Agents at both ends · BIMCO Sanctions Clause for Voyage Charter Parties · BIMCO ISPS/MTSA Clause · English Law & London Arbitration (LMAA).`);
    lines.push(`_Validity: Counter-offer valid for reply within ${ctx.offerValidityHours} hours. Subjects to be lifted within ${ctx.subjectsLiftingHours} working hours._`);

    return lines.join('\n');
  }

  // WhatsApp en Español
  const linesEs = [
    isAccepted ? `*FIXTURE RECAP (ON SUBJECTS)*` : `*CONTRAOFERTA COMERCIAL / RECAP DE NEGOCIACIÓN*`,
    `🚢 *Buque:* ${vesselSummary}`,
    `📦 *Carga:* ${cargoDescription}${dimsText}`,
    `📍 *Ruta:* 1SP 1SB AAAA ${displayPol} ➔ 1SP 1SB AAAA ${displayPod}${ctx.isSuez ? ' (previsto vía Canal de Suez, siempre sujeto a Cláusula de Riesgo de Guerra / CONWARTIME)' : (ctx.canal && ctx.canal !== 'Ninguno' ? ` (vía ${ctx.canal})` : '')}`,
    `📅 *Laycan:* ${displayLaycan}`,
    `💰 *Flete:* ${freightFormatted} sobre peso conocimiento (B/L) (${ctx.terms}, flete devengado al embarque)`,
    `💳 *Pago:* ${hasPaymentBbb ? '100% BBB (3 días banco tras B/L). Tasas locales e impuestos por Fletador.' : '100% BBB dentro de 3 días bancarios tras B/L.'}${ctx.isIndiaPol ? ' Indian Freight Tax (Sección 172) estrictamente por Fletador.' : ''}`,
    `⏱️ *Plancha y Demoras:* Carga: ${loadRateStr} (SSHEX UU) / Descarga: ${dischRateStr} (${dischRegime}) · Demoras: ${demurrageFormatted} (FD, No-Rev, WIBON, WCCON, WIFPON, WIPON)`,
    `🛡️ *Escudos de Protección y Cláusulas:*`
  ];

  if (mode === 'cement_carrier') {
    linesEs.push(`• *FIO Neumático:* Descarga por sistema cerrado neumático, cero tolerancia a lluvia, Draft Survey/medidor, sin grúas portuarias, integridad de colectores y silos.`);
  } else if (mode === 'bulk_fertilizer') {
    linesEs.push(`• *FIOT Fertilizantes:* FIO y trimado, declaración IMSBC, bodegas limpias y estancas, prohibida carga bajo lluvia, eliminación de residuos MARPOL Anexo V por fletador.`);
  } else if (mode === 'timber_bulk') {
    linesEs.push(`• *FIOT Biomasa:* FIO y trimado, seguridad IMSBC biomasa, control temperatura/humedad, seguridad espacios confinados.`);
  } else if (isBulk) {
    linesEs.push(`• *FIOT Granel Seco:* FIO y trimado, declaración IMSBC, bodegas limpias y barridas, Draft Survey en ambos extremos.`);
  } else if (mode === 'timber_deck_breakbulk') {
    linesEs.push(`• *FIOSLSD Forestal:* Código IMO TDC, Sobre Cubierta a riesgo del fletador, puntales/estacas y trincaje por cuenta del fletador.`);
  } else if (hasFioslsd) {
    if (ctx.isShoreCraneRequired) {
      linesEs.push(`• *FIOSLSD y Grúas:* Trincaje, dunnage y grúas portuarias de SWL suficiente estrictamente por cuenta y riesgo del fletador en ambos puertos.`);
    } else {
      linesEs.push(`• *FIOSLSD:* Trincaje, estiba, dunnage y grúas portuarias por cuenta y riesgo del fletador.`);
    }
  } else if (hasFiosWithLashing) {
    linesEs.push(`• *FIOS (Trincaje incl.):* Trincaje y maderas por Armador según acuerdo. Requiere aprobación técnica previa.`);
  }
  if (hasWarRisk) {
    linesEs.push(`• *Riesgo Guerra:* BIMCO CONWARTIME 2013 incorporada. AWRP${ctx.isSuez ? ', guardias armados (PCASP), K&R' : ''} y pluses de tripulación por cuenta del fletador.`);
  }
  if (hasOap) {
    linesEs.push(`• *OAP:* Recargo de seguro por antigüedad del buque estrictamente por cuenta del fletador.`);
  }
  if (hasPaymentBbb) {
    linesEs.push(`• *BBB / Impuestos:* 100% Antes de Romper Carga. Retenciones e impuestos de flete por el fletador.${ctx.isIndiaPol ? ' Indian Freight Tax (Sección 172) estrictamente por Fletador.' : ''}`);
  }
  const legalBaseDamageEs = mode === 'cement_carrier'
    ? 'Daños a colectores/silos por fletador (aviso 24h, reparar antes de zarpe)'
    : 'Daños estibadores por fletador (aviso 24h, reparar antes de zarpe)';
  linesEs.push(`• *Base Legal:* 5% MOLOO · ${legalBaseDamageEs} · ${ctx.charterParty} · Consignatarios del Armador en ambos extremos · Cláusula BIMCO Sanciones · Cláusula BIMCO ISPS/MTSA · Ley Inglesa y Arbitraje LMAA.`);
  linesEs.push(`_Validez: Contraoferta válida para respuesta dentro de ${ctx.offerValidityHours} horas. Sujetos a levantar dentro de ${ctx.subjectsLiftingHours} horas laborables._`);

  return linesEs.join('\n');
}

/**
 * Registra y sincroniza el acuerdo comercial aceptado (acceptedFixture) en window.State
 * y despacha el evento 'fixture-accepted'.
 */
export function markFixtureAccepted(acceptedData = {}) {
  if (typeof window === 'undefined') return acceptedData;

  const ctx = buildCounterOfferContext();
  const currentText = acceptedData.finalText || renderCounterOfferText(ctx, {
    format: acceptedData.format || 'email',
    lang: acceptedData.lang || 'en',
    isAccepted: true
  });

  const acceptedFixture = {
    acceptedAt: new Date().toISOString(),
    agreedFreightUSDMT: Number(acceptedData.agreedFreightUSDMT ?? ctx.targetFreightUSDMT) || 0,
    initialOfferUSDMT: Number(acceptedData.initialOfferUSDMT ?? ctx.initialOfferUSDMT) || 0,
    deltaUSDMT: Number(
      (acceptedData.deltaUSDMT !== undefined
        ? acceptedData.deltaUSDMT
        : ((Number(acceptedData.agreedFreightUSDMT ?? ctx.targetFreightUSDMT) || 0) - (Number(acceptedData.initialOfferUSDMT ?? ctx.initialOfferUSDMT) || 0))
      )
    ),
    agreedDemurrageUSDDay: Number(acceptedData.agreedDemurrageUSDDay ?? ctx.demurrageUSDDay) || 0,
    terms: acceptedData.terms || ctx.terms,
    vesselName: acceptedData.vesselName || ctx.vesselName,
    imo: acceptedData.imo || ctx.imo,
    cargoName: acceptedData.cargoName || ctx.cargoProduct,
    quantityMT: Number(acceptedData.quantityMT ?? ctx.quantityMT) || 0,
    pol: acceptedData.pol || ctx.pol,
    pod: acceptedData.pod || ctx.pod,
    canal: acceptedData.canal || ctx.canal,
    activeShields: Array.isArray(acceptedData.activeShields) ? acceptedData.activeShields : ctx.activeShields,
    finalText: currentText
  };

  if (!window.State) {
    window.State = {};
  }
  window.State.acceptedFixture = acceptedFixture;

  try {
    window.dispatchEvent(new CustomEvent('fixture-accepted', { detail: acceptedFixture }));
  } catch (e) {
    console.warn('Could not dispatch fixture-accepted event:', e);
  }

  return acceptedFixture;
}

/**
 * Monta y abre el modal de la contraoferta en document.body (Tema Claro Corporativo)
 */
export function openCounterOfferModal(initialOptions = {}) {
  try {
    if (typeof document === 'undefined') return null;

    const existing = document.getElementById('counter-offer-modal');
    if (existing) {
      existing.remove();
    }

  let currentFormat = initialOptions.format || 'email';
  let currentLang = initialOptions.lang || 'en';
  let currentRate = null;
  let ctx = buildCounterOfferContext();

  const modalContainer = document.createElement('div');
  modalContainer.id = 'counter-offer-modal';
  modalContainer.setAttribute('data-modal-backdrop', 'true');
  modalContainer.className = 'sc-modal-backdrop fixed inset-0 z-50 flex items-center justify-center p-3 sm:p-4 bg-slate-950/60 backdrop-blur-xs';
  modalContainer.setAttribute('role', 'dialog');
  modalContainer.setAttribute('aria-modal', 'true');
  modalContainer.setAttribute('aria-labelledby', 'counter-offer-modal-title');
  modalContainer.style.cssText = 'position: fixed; inset: 0; z-index: 9999; background: rgba(15, 23, 42, 0.35); backdrop-filter: blur(4px); display: flex; align-items: center; justify-content: center; padding: 2vh 3vw;';

  const shieldLabels = {
    FIOSLSD: { label: 'FIOSLSD (Dunnage/Lashing Fletador)', color: 'bg-emerald-100 text-emerald-800 border-emerald-300' },
    FIOS_LASHING_INCLUDED: { label: 'FIOS (Trincaje Armador)', color: 'bg-blue-100 text-blue-800 border-blue-300' },
    OAP: { label: 'OAP (Over-Age Ins. Fletador)', color: 'bg-amber-100 text-amber-800 border-amber-300' },
    CONWARTIME_AWRP: { label: 'CONWARTIME / AWRP (Riesgo Guerra)', color: 'bg-rose-100 text-rose-800 border-rose-300' },
    WIBON_NON_REV_FD: { label: 'WIBON / Non-Rev / Free Despatch', color: 'bg-purple-100 text-purple-800 border-purple-300' },
    PAYMENT_BBB_TAXES: { label: '100% BBB / Impuestos Fletador', color: 'bg-teal-100 text-teal-800 border-teal-300' }
  };

  const renderContent = () => {
    ctx = buildCounterOfferContext();
    if (currentRate !== null) {
      ctx.targetFreightUSDMT = currentRate;
      if (ctx.initialOfferUSDMT > 0) {
        ctx.deltaUSDMT = Math.round((currentRate - ctx.initialOfferUSDMT) * 100) / 100;
      }
    } else {
      currentRate = ctx.targetFreightUSDMT;
    }
    const text = renderCounterOfferText(ctx, { format: currentFormat, lang: currentLang });

    const shieldsHtml = ctx.activeShields.map((sh) => {
      const meta = shieldLabels[sh] || { label: sh, color: 'bg-slate-100 text-slate-800 border-slate-300' };
      return `<span class="inline-flex items-center px-2 py-0.5 rounded-full text-[10px] font-bold border ${meta.color} shadow-xs">🛡️ ${meta.label}</span>`;
    }).join(' ');

    modalContainer.innerHTML = `
      <div style="width: 94vw; max-width: 1680px; height: 90vh; max-height: 92vh; display: flex; flex-direction: column; background: #ffffff; border: 1px solid #cbd5e1; border-radius: 16px; padding: 20px 24px; color: #0f172a; box-shadow: 0 25px 50px -12px rgba(15, 23, 42, 0.25); overflow: hidden;">
        <!-- Cabecera -->
        <div class="flex items-center justify-between border-b border-slate-200 pb-3 mb-4">
          <div class="flex items-center gap-2">
            <span class="flex h-3 w-3 rounded-full bg-cyan-600"></span>
            <div>
              <h3 id="counter-offer-modal-title" class="text-base sm:text-lg font-black uppercase tracking-tight text-slate-900 flex items-center gap-2">
                <i class="fa-solid fa-file-signature text-cyan-600"></i>
                ${currentLang === 'en' ? 'Counter-Offer Generator & Fixture Shield' : 'Generador de Contraofertas & Blindaje Operativo'}
              </h3>
              <p class="text-xs text-slate-500 font-semibold mt-0.5">
                ${ctx.vesselName} · ${ctx.quantityMT > 0 ? `${ctx.quantityMT.toLocaleString('en-US')} MT` : 'TBA'} · ${ctx.pol} ➔ ${ctx.pod}
              </p>
            </div>
          </div>
          <button type="button" id="btn-close-counter-offer-modal" class="rounded-lg p-1.5 text-slate-400 hover:bg-slate-100 hover:text-slate-700 transition cursor-pointer" title="Cerrar (ESC)">
            <i class="fa-solid fa-xmark text-lg"></i>
          </button>
        </div>

        <!-- Barra de Controles (Formato + Tarifa + Idioma) -->
        <div class="flex flex-wrap items-center justify-between gap-3 mb-3 bg-slate-50 p-2.5 rounded-xl border border-slate-200">
          <div class="inline-flex rounded-lg border border-slate-300 bg-white p-1 gap-1 shadow-2xs">
            <button type="button" id="btn-format-email" style="padding: 6px 14px; font-size: 12px; font-weight: 700; border-radius: 8px; border: 1px solid; transition: all 0.2s; cursor: pointer; ${currentFormat === 'email' ? 'background:#0891b2; color:#ffffff; border-color:#0e7490;' : 'background:#ffffff; color:#475569; border-color:#cbd5e1;'}">
              <i class="fa-solid fa-envelope mr-1"></i> Email Formal
            </button>
            <button type="button" id="btn-format-whatsapp" style="padding: 6px 14px; font-size: 12px; font-weight: 700; border-radius: 8px; border: 1px solid; transition: all 0.2s; cursor: pointer; ${currentFormat === 'whatsapp' ? 'background:#059669; color:#ffffff; border-color:#047857;' : 'background:#ffffff; color:#475569; border-color:#cbd5e1;'}">
              <i class="fa-brands fa-whatsapp mr-1"></i> WhatsApp
            </button>
          </div>

          <!-- Input compacto de Tarifa ($/MT) -->
          <div class="flex items-center gap-2 bg-white px-3 py-1 rounded-lg border border-slate-300 shadow-2xs">
            <label for="counter-offer-rate-input" class="text-xs font-black uppercase tracking-wider text-slate-700 whitespace-nowrap flex items-center gap-1">
              <i class="fa-solid fa-dollar-sign text-emerald-600"></i>
              <span>${currentLang === 'en' ? 'Rate ($/MT):' : 'Tarifa ($/TM):'}</span>
            </label>
            <input type="number" id="counter-offer-rate-input" min="0" step="0.01" value="${ctx.targetFreightUSDMT > 0 ? ctx.targetFreightUSDMT.toFixed(2) : ''}" placeholder="0.00" style="width: 88px; height: 28px; padding: 2px 6px; font-size: 13px; font-weight: 800; color: #0f172a; text-align: right; border: 1px solid #cbd5e1; border-radius: 6px; background: #ffffff; outline: none;" class="focus:border-cyan-500 focus:ring-1 focus:ring-cyan-500 font-mono">
          </div>

          <div class="inline-flex rounded-lg border border-slate-300 bg-white p-1 gap-1 shadow-2xs">
            <button type="button" id="btn-lang-en" style="padding: 6px 12px; font-size: 12px; font-weight: 700; border-radius: 8px; border: 1px solid; transition: all 0.2s; cursor: pointer; ${currentLang === 'en' ? 'background:#1d4ed8; color:#ffffff; border-color:#1e40af;' : 'background:#ffffff; color:#475569; border-color:#cbd5e1;'}">
              🇬🇧 English
            </button>
            <button type="button" id="btn-lang-es" style="padding: 6px 12px; font-size: 12px; font-weight: 700; border-radius: 8px; border: 1px solid; transition: all 0.2s; cursor: pointer; ${currentLang === 'es' ? 'background:#1d4ed8; color:#ffffff; border-color:#1e40af;' : 'background:#ffffff; color:#475569; border-color:#cbd5e1;'}">
              🇪🇸 Español
            </button>
          </div>
        </div>

        <!-- Fila de Chips / Badges de Escudos Activos -->
        <div class="mb-3 flex flex-wrap gap-1.5 items-center">
          <span class="text-[10px] font-black uppercase text-slate-500 tracking-wider mr-1">${currentLang === 'en' ? 'Active Shields:' : 'Escudos Activos:'}</span>
          ${shieldsHtml || '<span class="text-[10px] text-slate-400 font-semibold italic">Standard terms</span>'}
        </div>

        <!-- Textarea editable con texto de contraoferta ocupando todo el alto restante -->
        <div style="flex: 1 1 auto; min-height: 0; display: flex; margin-bottom: 16px;">
          <textarea id="counter-offer-textarea" style="width: 100%; height: 100%; font-size: 14px; line-height: 1.65; padding: 16px 20px; resize: none; background: #ffffff; color: #0f172a; border: 1px solid #cbd5e1; border-radius: 12px; font-family: ui-monospace, SFMono-Regular, Menlo, Monaco, Consolas, monospace;" spellcheck="false">${text}</textarea>
        </div>

        <!-- Mensaje de Feedback -->
        <div id="counter-offer-status" class="hidden mb-3 p-2 rounded-lg text-xs font-bold text-center"></div>

        <!-- Botones de Acción -->
        <div class="flex flex-wrap items-center justify-between gap-2 border-t border-slate-200 pt-3">
          <div class="flex items-center gap-2">
            <button type="button" id="btn-copy-counter-offer" class="inline-flex items-center gap-1.5 px-3 py-2 rounded-lg border border-slate-300 bg-white text-slate-800 text-xs font-bold hover:bg-slate-50 shadow-sm transition active:scale-95 cursor-pointer">
              <i class="fa-solid fa-copy text-slate-500"></i>
              <span id="copy-btn-label">${currentLang === 'en' ? 'Copy Text' : 'Copiar Texto'}</span>
            </button>
            <button type="button" id="btn-mailto-counter-offer" class="inline-flex items-center gap-1.5 px-3 py-2 rounded-lg border border-slate-300 bg-white text-slate-800 text-xs font-bold hover:bg-slate-50 shadow-sm transition active:scale-95 cursor-pointer">
              <i class="fa-solid fa-arrow-up-right-from-square text-cyan-600"></i>
              <span>${currentLang === 'en' ? 'Open in Email' : 'Abrir en Email'}</span>
            </button>
          </div>

          <div class="flex items-center gap-2">
            <button type="button" id="btn-accept-fixture" style="background:#059669; color:#ffffff; border-color:#047857; font-weight:800; padding: 8px 18px; border-radius: 8px; border: 1px solid #047857; font-size: 12px; cursor: pointer; box-shadow: 0 2px 4px rgba(5, 150, 105, 0.2);" class="inline-flex items-center gap-1.5 hover:bg-emerald-700 transition active:scale-95">
              <i class="fa-solid fa-handshake"></i>
              <span>${currentLang === 'en' ? 'Mark as Accepted (Fix in Report)' : 'Marcar como Aceptada (Fijar en Reporte)'}</span>
            </button>
          </div>
        </div>
      </div>
    `;

    // Conectar Listeners
    modalContainer.querySelector('#btn-close-counter-offer-modal')?.addEventListener('click', closeModal);

    const rateInput = modalContainer.querySelector('#counter-offer-rate-input');
    rateInput?.addEventListener('input', (e) => {
      const parsed = parseFloat(e.target.value);
      const newRate = Number.isFinite(parsed) && parsed >= 0 ? parsed : 0;
      currentRate = newRate;
      ctx.targetFreightUSDMT = newRate;
      if (ctx.initialOfferUSDMT > 0) {
        ctx.deltaUSDMT = Math.round((newRate - ctx.initialOfferUSDMT) * 100) / 100;
      }
      const newText = renderCounterOfferText(ctx, { format: currentFormat, lang: currentLang });
      const textarea = modalContainer.querySelector('#counter-offer-textarea');
      if (textarea) textarea.value = newText;
    });

    modalContainer.querySelector('#btn-format-email')?.addEventListener('click', () => {
      currentFormat = 'email';
      renderContent();
    });

    modalContainer.querySelector('#btn-format-whatsapp')?.addEventListener('click', () => {
      currentFormat = 'whatsapp';
      renderContent();
    });

    modalContainer.querySelector('#btn-lang-en')?.addEventListener('click', () => {
      currentLang = 'en';
      renderContent();
    });

    modalContainer.querySelector('#btn-lang-es')?.addEventListener('click', () => {
      currentLang = 'es';
      renderContent();
    });

    modalContainer.querySelector('#btn-copy-counter-offer')?.addEventListener('click', () => {
      const textarea = modalContainer.querySelector('#counter-offer-textarea');
      const textToCopy = textarea ? textarea.value : '';
      if (typeof navigator !== 'undefined' && navigator.clipboard?.writeText) {
        navigator.clipboard.writeText(textToCopy).catch(() => {});
      }
      const label = modalContainer.querySelector('#copy-btn-label');
      if (label) {
        const original = label.textContent;
        label.textContent = currentLang === 'en' ? 'Copied ✓' : 'Copiado ✓';
        setTimeout(() => { label.textContent = original; }, 2000);
      }
    });

    modalContainer.querySelector('#btn-mailto-counter-offer')?.addEventListener('click', () => {
      const textarea = modalContainer.querySelector('#counter-offer-textarea');
      const fullText = textarea ? textarea.value : '';
      let subject = `COUNTER-OFFER - ${ctx.vesselName} - ${ctx.quantityMT} MT`;
      let body = fullText;

      const subjectMatch = fullText.match(/^Subject:\s*(.+)$/m);
      if (subjectMatch) {
        subject = subjectMatch[1].trim();
        body = fullText.replace(/^Subject:\s*.+\n\n?/m, '').trim();
      }

      const mailtoUrl = `mailto:?subject=${encodeURIComponent(subject)}&body=${encodeURIComponent(body)}`;
      if (typeof window !== 'undefined') {
        window.location.href = mailtoUrl;
      }
    });

    modalContainer.querySelector('#btn-accept-fixture')?.addEventListener('click', () => {
      const textarea = modalContainer.querySelector('#counter-offer-textarea');
      const finalText = textarea ? textarea.value : '';

      const finalRateInput = modalContainer.querySelector('#counter-offer-rate-input');
      const parsedRate = finalRateInput ? parseFloat(finalRateInput.value) : NaN;
      const agreedRate = Number.isFinite(parsedRate) && parsedRate >= 0 ? parsedRate : (currentRate || ctx.targetFreightUSDMT);

      const acceptedFixture = markFixtureAccepted({
        finalText,
        format: currentFormat,
        lang: currentLang,
        agreedFreightUSDMT: agreedRate,
        initialOfferUSDMT: ctx.initialOfferUSDMT,
        deltaUSDMT: ctx.initialOfferUSDMT > 0 ? Math.round((agreedRate - ctx.initialOfferUSDMT) * 100) / 100 : 0,
        agreedDemurrageUSDDay: ctx.demurrageUSDDay,
        terms: ctx.terms,
        vesselName: ctx.vesselName,
        imo: ctx.imo,
        cargoName: ctx.cargoProduct,
        quantityMT: ctx.quantityMT,
        pol: ctx.pol,
        pod: ctx.pod,
        canal: ctx.canal,
        activeShields: ctx.activeShields
      });

      const statusEl = modalContainer.querySelector('#counter-offer-status');
      if (statusEl) {
        statusEl.className = 'mb-3 p-3 rounded-xl text-xs font-bold text-center bg-emerald-50 text-emerald-900 border border-emerald-300 shadow-sm flex flex-col sm:flex-row items-center justify-between gap-2';
        statusEl.innerHTML = `
          <span>✓ ${currentLang === 'en' ? 'Fixture accepted! P&L synchronized in Executive Report.' : '¡Acuerdo aceptado! P&L sincronizado en el Reporte Ejecutivo.'}</span>
          <button type="button" id="btn-open-executive-from-modal" class="px-3 py-1 bg-emerald-700 text-white rounded-md hover:bg-emerald-800 text-[11px] font-bold shadow-xs">
            ${currentLang === 'en' ? 'View Executive Report ➔' : 'Ver Reporte Ejecutivo ➔'}
          </button>
        `;
        statusEl.classList.remove('hidden');

        statusEl.querySelector('#btn-open-executive-from-modal')?.addEventListener('click', () => {
          closeModal();
          if (typeof window.openExecutiveReport === 'function') {
            window.openExecutiveReport(false);
          } else if (typeof window.mountVoyageExecutiveReport === 'function') {
            window.mountVoyageExecutiveReport(null, { isOpen: true, voyageData: window.State });
          }
        });
      }
    });
  };

  const closeModal = () => {
    modalContainer.remove();
    document.removeEventListener('keydown', handleEsc);
  };

  const handleEsc = (e) => {
    if (e.key === 'Escape' || e.key === 'Esc') {
      closeModal();
    }
  };

  modalContainer.addEventListener('click', (e) => {
    if (e.target === modalContainer) {
      closeModal();
    }
  });

  document.addEventListener('keydown', handleEsc);

  renderContent();
  document.body.appendChild(modalContainer);

  return modalContainer;
  } catch (err) {
    console.error('Error opening counter-offer modal:', err);
    return null;
  }
}

export function closeCounterOfferModal() {
  const modal = typeof document !== 'undefined' ? document.getElementById('counter-offer-modal') : null;
  if (modal) {
    modal.remove();
  }
}

// Global binding para invocación directa desde onclick en index.html
if (typeof window !== 'undefined') {
  window.safeText = safeText;
  window.formatLaycan = formatLaycan;
  window.buildCounterOfferContext = buildCounterOfferContext;
  window.renderCounterOfferText = renderCounterOfferText;
  window.markFixtureAccepted = markFixtureAccepted;
  window.openCounterOfferModal = openCounterOfferModal;
  window.closeCounterOfferModal = closeCounterOfferModal;
}
