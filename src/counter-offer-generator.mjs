/**
 * counter-offer-generator.mjs
 * Motor de Reglas Marítimas para Generación Automática de Contraofertas
 * (Email Formal / WhatsApp · EN / ES) y Sincronización de Acuerdos Aceptados (acceptedFixture).
 */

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

  const flag = safeText(
    s.flag ||
    s.vesselFlag ||
    getElValue('vessel-identity-flag') ||
    ''
  );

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

  const requiresDunnageOrLashing = Boolean(
    visualAnalysis?.requiresDunnage ||
    visualAnalysis?.requiresLashing ||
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

  const charterParty = safeText(
    s.charterPartyStandard ||
    s.charterParty ||
    'GENCON 1994'
  ) || 'GENCON 1994';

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

  // Regla FIOSLSD / FIOS
  if (requiresDunnageOrLashing) {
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
    isMarble: isMarbleArchetype
  };
}

/**
 * Renderiza el texto de contraoferta estructurado para enviar por Email o WhatsApp en EN o ES.
 * NUNCA incluye OPEX, BÚNKER, PDA, PEAJE CANAL USD NI MARGEN NETO.
 */
export function renderCounterOfferText(ctxParam, { format = 'email', lang = 'en' } = {}) {
  const ctx = ctxParam || buildCounterOfferContext();
  const isEn = lang === 'en';
  const isEmail = format === 'email';

  const vesselParts = [ctx.vesselName];
  if (ctx.flag) vesselParts.push(`${isEn ? 'Flag' : 'Bandera'}: ${ctx.flag}`);
  if (ctx.yearBuilt > 0) vesselParts.push(`${isEn ? 'Built' : 'Año'}: ${ctx.yearBuilt}`);
  if (ctx.dwt > 0) vesselParts.push(`DWT: ${ctx.dwt.toLocaleString('en-US')} MT`);
  if (ctx.imo) vesselParts.push(`IMO: ${ctx.imo}`);
  if (ctx.gearDescription) vesselParts.push(`${isEn ? 'Gear' : 'Grúas'}: ${ctx.gearDescription}`);
  const vesselSummary = vesselParts.join(' · ');

  const isMarble = Boolean(ctx.isMarble || /m[aá]rmol|marble/i.test(ctx.cargoProduct || ''));
  const resolvedProduct = isMarble
    ? (isEn ? 'Marble Blocks' : 'Bloques de Mármol')
    : ctx.cargoProduct;

  // Formato Carga
  const qtyFormatted = ctx.quantityMT > 0 ? `${ctx.quantityMT.toLocaleString('en-US')} ${isEn ? 'MT' : 'TM'}` : (isEn ? 'TBA MT' : 'TBA TM');
  let cargoDescription = `${qtyFormatted} (+/- 5% MOLOO) · ${resolvedProduct}`;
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
  const laytimeTerms = ctx.isAlgeriaPod ? 'FSHEX UU' : 'SHEX UU';
  const hasWibon = ctx.activeShields.includes('WIBON_NON_REV_FD');

  // Términos de Estiba / Lashing
  const hasFioslsd = ctx.activeShields.includes('FIOSLSD');
  const hasFiosWithLashing = ctx.activeShields.includes('FIOS_LASHING_INCLUDED');

  // Escudos y cláusulas
  const hasOap = ctx.activeShields.includes('OAP');
  const hasWarRisk = ctx.activeShields.includes('CONWARTIME_AWRP');
  const hasPaymentBbb = ctx.activeShields.includes('PAYMENT_BBB_TAXES');

  if (isEmail) {
    const subject = isEn
      ? `COUNTER-OFFER / FIXTURE RECAP - MV ${ctx.vesselName} - ${qtyFormatted} ${resolvedProduct} - ${ctx.pol} / ${ctx.pod}`
      : `CONTRAOFERTA / RECAP DE NEGOCIACIÓN - BM ${ctx.vesselName} - ${qtyFormatted} ${resolvedProduct} - ${ctx.pol} / ${ctx.pod}`;

    const greeting = isEn
      ? `Dear Charterers / Commercial Brokers,\n\nPlease find our formal commercial counter-offer / fixture recap based on current operational assessment:`
      : `Estimados Fletadores / Brókers Comerciales,\n\nAdjuntamos nuestra contraoferta comercial formal / recap de fijación basada en la evaluación operativa actual:`;

    const clauses = [];

    // 1. Buque
    clauses.push(isEn
      ? `1. VESSEL: MV ${ctx.vesselName}${ctx.imo ? ` (IMO ${ctx.imo})` : ''} · ${ctx.flag ? `Flag: ${ctx.flag} · ` : ''}${ctx.yearBuilt > 0 ? `Built: ${ctx.yearBuilt} · ` : ''}${ctx.dwt > 0 ? `DWT: ${ctx.dwt.toLocaleString('en-US')} MT · ` : ''}${ctx.gearDescription}`
      : `1. BUQUE: BM ${ctx.vesselName}${ctx.imo ? ` (IMO ${ctx.imo})` : ''} · ${ctx.flag ? `Bandera: ${ctx.flag} · ` : ''}${ctx.yearBuilt > 0 ? `Año: ${ctx.yearBuilt} · ` : ''}${ctx.dwt > 0 ? `DWT: ${ctx.dwt.toLocaleString('en-US')} TM · ` : ''}${ctx.gearDescription}`
    );

    // 2. Carga
    let cargoClause = isEn
      ? `2. CARGO: ${cargoDescription}${dimsText}.`
      : `2. CARGA: ${cargoDescription}${dimsText}.`;
    if (ctx.isBreakbulkOrProject || ctx.requiresDunnageOrLashing) {
      cargoClause += isEn
        ? ` Final Packing List and technical drawings to be submitted and approved by Owners/Master prior to lifting subjects.`
        : ` Packing List definitivo y planos técnicos a ser suministrados y aprobados por Armador/Capitán antes de levantar sujetos.`;
    }
    clauses.push(cargoClause);

    // 3. Laycan
    clauses.push(isEn
      ? `3. LAYCAN: ${ctx.laycan}`
      : `3. LAYCAN: ${ctx.laycan}`
    );

    // 4. Puertos
    clauses.push(isEn
      ? `4. PORTS: 1 safe port, 1 safe berth ${ctx.pol} to 1 safe port, 1 safe berth ${ctx.pod}${ctx.canal && ctx.canal !== 'Ninguno' ? ` (via ${ctx.canal})` : ''}. Always Safely Afloat (NAABSA excluded).`
      : `4. PUERTOS: 1 puerto seguro, 1 muelle seguro ${ctx.pol} a 1 puerto seguro, 1 muelle seguro ${ctx.pod}${ctx.canal && ctx.canal !== 'Ninguno' ? ` (vía ${ctx.canal})` : ''}. Buque siempre a flote (NAABSA excluido).`
    );

    // 5. Flete y Términos
    clauses.push(isEn
      ? `5. FREIGHT RATE & TERMS: ${freightFormatted} on ${ctx.terms} basis.`
      : `5. TARIFA DE FLETE & TÉRMINOS: ${freightFormatted} base ${ctx.terms}.`
    );

    // 6. Condiciones de Pago
    if (hasPaymentBbb) {
      clauses.push(isEn
        ? `6. FREIGHT PAYMENT: 100% freight payable within 3 banking days after B/L signing, always strictly Before Breaking Bulk (BBB). All local freight taxes, port dues on cargo, and any statutory withholdings at discharge port are strictly for Charterers' account.`
        : `6. CONDICIONES DE PAGO: 100% del flete pagadero dentro de los 3 días hábiles bancarios tras la firma de los conocimientos de embarque (B/L), siempre estrictamente Antes de Romper Carga (BBB). Todos los impuestos locales sobre flete, tasas portuarias sobre la carga y retenciones fiscales en destino son estrictamente por cuenta del fletador.`
      );
    } else {
      clauses.push(isEn
        ? `6. FREIGHT PAYMENT: 100% freight payable within 3 banking days after B/L signing, always Before Breaking Bulk (BBB).`
        : `6. CONDICIONES DE PAGO: 100% del flete pagadero dentro de los 3 días hábiles bancarios tras la firma del B/L, siempre Antes de Romper Carga (BBB).`
      );
    }

    // 7. Plancha y Demoras
    let laytimeClause = '';
    if (hasWibon) {
      laytimeClause = isEn
        ? `7. LAYTIME & DEMURRAGE: Demurrage ${demurrageFormatted} pro rata. Free Despatch (FD) to apply at both ends. Laytime non-reversible. NOR tenderable WIBON, WCCON, WIFPON, WIPON. ${laytimeTerms} to apply at discharging port.`
        : `7. PLANCHA Y DEMORAS: Demoras ${demurrageFormatted} pro rata. Despacho Libre (Free Despatch - FD) en ambos extremos. Plancha no reversible. NOR válida WIBON, WCCON, WIFPON, WIPON. Término ${laytimeTerms} aplicable en puerto de descarga.`;
    } else {
      laytimeClause = isEn
        ? `7. LAYTIME & DEMURRAGE: Demurrage ${demurrageFormatted} pro rata. Free Despatch (FD). Laytime ${laytimeTerms} at both ends.`
        : `7. PLANCHA Y DEMORAS: Demoras ${demurrageFormatted} pro rata. Despacho Libre (FD). Plancha ${laytimeTerms} en ambos extremos.`;
    }
    clauses.push(laytimeClause);

    // 8. Estiba, Trincaje y Grúas
    if (hasFioslsd) {
      clauses.push(isEn
        ? `8. STEVEDORING, LASHING & GEAR: FIOSLSD (Free In & Out, Stowed, Lashed, Secured & Dunnaged). Loading, stowage, dunnage, lashing and securing strictly for Charterers' risk, time and expense. Shore cranes (if required / gearless vessel) to be arranged and paid by Charterers. Final stowage plan subject to Master's technical satisfaction.`
        : `8. ESTIBA, TRINCAJE Y MEDIOS: FIOSLSD (Free In & Out, Stowed, Lashed, Secured & Dunnaged). Carga, estiba, maderas/dunnage, trincaje y aseguramiento estrictamente por cuenta, riesgo y tiempo del fletador. Grúas portuarias (en caso de buque gearless o izado pesado) a cargo y coste del fletador. Plano final de estiba sujeto a aprobación del Capitán.`
      );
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
      clauses.push(isEn
        ? `9. WAR RISK & ROUTING: BIMCO CONWARTIME 2013 clause deemed incorporated. Vessel has full liberty to deviate at Owners' discretion. Any Additional War Risk Premium (AWRP) and crew war bonuses for transit strictly for Charterers' account against official vouchers.`
        : `9. RIESGO DE GUERRA Y RUTA: Se incorpora la cláusula BIMCO CONWARTIME 2013. El buque mantiene total libertad de ruta a discreción del Armador. Cualquier prima adicional por riesgo de guerra (AWRP) y pluses de guerra de la tripulación por el tránsito serán estrictamente por cuenta del fletador contra comprobantes oficiales.`
      );
    }

    // 10. Prima de Antigüedad (OAP)
    if (hasOap) {
      clauses.push(isEn
        ? `10. OVER-AGE INSURANCE (OAP): Any Over-Age Insurance Premium (OAP) on cargo strictly for Charterers' account.`
        : `10. PRIMA DE EDAD (OAP): Cualquier recargo de prima de seguro marítimo por antigüedad del buque (OAP) sobre la carga será estrictamente por cuenta del fletador.`
      );
    }

    // 11. Daños de Estibadores
    clauses.push(isEn
      ? `${clauses.length + 1}. STEVEDORE DAMAGE: Stevedore damage, if any, to be notified immediately and settled directly between Charterers and Stevedores, Charterers remaining ultimately responsible.`
      : `${clauses.length + 1}. DAÑOS POR ESTIBADORES: Los daños causados por estibadores deberán ser notificados inmediatamente y resueltos entre fletadores y estibadores, permaneciendo el fletador como responsable último.`
    );

    // 12. Póliza y Arbitraje
    clauses.push(isEn
      ? `${clauses.length + 1}. CHARTER PARTY & ARBITRATION: Governing proforma charter party: ${ctx.charterParty}. English Law and London Arbitration (LMAA Terms) to apply.`
      : `${clauses.length + 1}. PÓLIZA Y ARBITRAJE: Póliza proforma aplicable: ${ctx.charterParty}. Ley Inglesa y Arbitraje de Londres (Términos LMAA).`
    );

    // 13. Sujetos
    clauses.push(isEn
      ? `${clauses.length + 1}. SUBJECTS: Subject to: (a) Mutual agreement on formal CP clauses; (b) Shippers'/Receivers' stem and cargo readiness; (c) Owners'/Master's review and technical approval of final packing list.`
      : `${clauses.length + 1}. SUJETOS: Sujeto a: (a) Acuerdo mutuo en cláusulas formales de póliza; (b) Disponibilidad de carga y confirmación de terminal; (c) Revisión y aprobación técnica del packing list final por Armador/Capitán.`
    );

    const signoff = isEn
      ? `\nWe await your prompt response.\n\nBest regards,\nCommercial Chartering Desk`
      : `\nQuedamos a la espera de su pronta confirmación.\n\nAtentamente,\nDepartamento Comercial y Fletamentos`;

    return `Subject: ${subject}\n\n${greeting}\n\n${clauses.join('\n\n')}\n${signoff}`;
  }

  // Formato WhatsApp (Compacto y Escaneable)
  if (isEn) {
    const lines = [
      `*COMMERCIAL COUNTER-OFFER / RECAP TERMS*`,
      `🚢 *Vessel:* ${vesselSummary}`,
      `📦 *Cargo:* ${cargoDescription}${dimsText}`,
      `📍 *Route:* ${ctx.pol} ➔ ${ctx.pod}${ctx.canal && ctx.canal !== 'Ninguno' ? ` (via ${ctx.canal})` : ''}`,
      `📅 *Laycan:* ${ctx.laycan}`,
      `💰 *Freight Rate:* ${freightFormatted} (${ctx.terms})`,
      `💳 *Payment:* ${hasPaymentBbb ? "100% BBB (within 3 b.d. after B/L). Local freight taxes & dues for Charterers' account." : '100% BBB within 3 banking days after B/L.'}`,
      `⏱️ *Demurrage:* ${demurrageFormatted} (Free Despatch) · Laytime: ${hasWibon ? `Non-Rev / WIBON / ${laytimeTerms}` : laytimeTerms}`,
      `🛡️ *Commercial Shields & Key Clauses:*`
    ];

    if (hasFioslsd) {
      lines.push(`• *FIOSLSD:* Lashing, securing, dunnage & shore cranes strictly Charterers' risk & account.`);
    } else if (hasFiosWithLashing) {
      lines.push(`• *FIOS (Lashing incl.):* Lashing/dunnage by Owners as agreed. Packing list approval required.`);
    }
    if (hasWarRisk) {
      lines.push(`• *War Risk:* BIMCO CONWARTIME 2013 incorporated. AWRP & crew bonuses for Charterers' account.`);
    }
    if (hasOap) {
      lines.push(`• *OAP:* Over-Age Insurance Premium on cargo strictly for Charterers' account.`);
    }
    if (hasPaymentBbb) {
      lines.push(`• *BBB / Taxes:* 100% Before Breaking Bulk. Local freight dues & taxes for Charterers.`);
    }
    lines.push(`• *Legal Base:* 5% MOLOO · Stevedore damage for Charterers · ${ctx.charterParty} · English Law & London Arbitration (LMAA).`);
    lines.push(`_Sub: Final packing list & technical approval prior to lifting subjects._`);

    return lines.join('\n');
  }

  // WhatsApp en Español
  const linesEs = [
    `*CONTRAOFERTA COMERCIAL / RECAP DE NEGOCIACIÓN*`,
    `🚢 *Buque:* ${vesselSummary}`,
    `📦 *Carga:* ${cargoDescription}${dimsText}`,
    `📍 *Ruta:* ${ctx.pol} ➔ ${ctx.pod}${ctx.canal && ctx.canal !== 'Ninguno' ? ` (vía ${ctx.canal})` : ''}`,
    `📅 *Laycan:* ${ctx.laycan}`,
    `💰 *Flete:* ${freightFormatted} (${ctx.terms})`,
    `💳 *Pago:* ${hasPaymentBbb ? '100% BBB (3 días banco tras B/L). Tasas locales e impuestos por Fletador.' : '100% BBB dentro de 3 días bancarios tras B/L.'}`,
    `⏱️ *Demoras:* ${demurrageFormatted} (Free Despatch) · Plancha: ${hasWibon ? `No-Rev / WIBON / ${laytimeTerms}` : laytimeTerms}`,
    `🛡️ *Escudos de Protección y Cláusulas:*`
  ];

  if (hasFioslsd) {
    linesEs.push(`• *FIOSLSD:* Trincaje, estiba, dunnage y grúas portuarias por cuenta y riesgo del fletador.`);
  } else if (hasFiosWithLashing) {
    linesEs.push(`• *FIOS (Trincaje incl.):* Trincaje y maderas por Armador según acuerdo. Requiere aprobación técnica previa.`);
  }
  if (hasWarRisk) {
    linesEs.push(`• *Riesgo Guerra:* BIMCO CONWARTIME 2013 incorporada. AWRP y pluses de tripulación por cuenta del fletador.`);
  }
  if (hasOap) {
    linesEs.push(`• *OAP:* Recargo de seguro por antigüedad del buque estrictamente por cuenta del fletador.`);
  }
  if (hasPaymentBbb) {
    linesEs.push(`• *BBB / Impuestos:* 100% Antes de Romper Carga. Retenciones e impuestos de flete por el fletador.`);
  }
  linesEs.push(`• *Base Legal:* 5% MOLOO · Daños estibadores por fletador · ${ctx.charterParty} · Ley Inglesa y Arbitraje Londres (LMAA).`);
  linesEs.push(`_Sujeto a aprobación técnica final y packing list definitivo._`);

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
    lang: acceptedData.lang || 'en'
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
  modalContainer.className = 'fixed inset-0 z-50 flex items-center justify-center p-3 sm:p-4 bg-slate-950/60 backdrop-blur-xs';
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
