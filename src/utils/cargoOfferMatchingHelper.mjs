/**
 * Helper puro de cruce y normalización de ofertas (broker_fixtures) por carga activa en Mesa Bróker.
 * Permite comparar de forma equivalente '86', 'CRG-86', 'OC-86', 'RDM/...' o 'BPO-...'.
 */

/**
 * Normaliza referencias de carga para comparación equivalente:
 * - '86', 'CRG-86', 'OC-86', 'crg_86' -> '86'
 * - 'RDM/2026-9999' -> 'rdm/2026-9999'
 * - 'BPO-123' -> 'bpo-123'
 * - valores vacíos o nulos -> ''
 *
 * @param {string|number|null|undefined} val
 * @returns {string}
 */
export function normalizeCargoRef(val) {
  if (val == null) return '';
  const str = String(val).trim();
  if (!str) return '';
  // Elimina prefijo 'CRG-', 'CRG_', 'OC-', 'OC_' manteniendo solo el ID numérico
  const matchPrefix = str.match(/^(?:CRG|OC)[-_]?(\d+)$/i);
  if (matchPrefix) {
    return matchPrefix[1];
  }
  return str.toLowerCase();
}

/**
 * Determina si un fixture corresponde a una carga dada mediante cruce de:
 * expediente_id, charterer_cargo_id, cargo_route_id, id, rawId, reference, etc.
 *
 * @param {Object} cargo
 * @param {Object} fixture
 * @returns {boolean}
 */
export function isCargoMatchingFixture(cargo, fixture) {
  if (!cargo || !fixture) return false;

  // 1. Enlace explícito por ID de fixture si la carga lo referencia
  const cargoLinkedFixtureId = String(cargo.broker_fixture_id || cargo.brokerFixtureId || '').trim();
  if (cargoLinkedFixtureId && cargoLinkedFixtureId === String(fixture.id).trim()) {
    return true;
  }

  // 2. Extraer todos los identificadores/referencias posibles de la carga
  const cargoCandidates = new Set();
  const rawCargoValues = [
    cargo.id,
    cargo.rawId,
    cargo.raw_id,
    cargo.expediente_id,
    cargo.reference,
    cargo.ref_code,
    cargo.charterer_cargo_id,
    cargo.order_reference,
    cargo.cargo_route_id,
  ];

  for (const v of rawCargoValues) {
    if (v != null) {
      const s = String(v).trim();
      if (s) {
        cargoCandidates.add(s.toLowerCase());
        const norm = normalizeCargoRef(s);
        if (norm) cargoCandidates.add(norm);
      }
    }
  }

  // 3. Extraer todos los identificadores/referencias de la carga en el fixture
  const fixtureCandidates = new Set();
  const rawFixtureValues = [
    fixture.expediente_id,
    fixture.charterer_cargo_id,
    fixture.cargo_route_id,
    fixture.cargo_inquiry_id,
    fixture.inquiry_id,
  ];

  for (const v of rawFixtureValues) {
    if (v != null) {
      const s = String(v).trim();
      if (s) {
        fixtureCandidates.add(s.toLowerCase());
        const norm = normalizeCargoRef(s);
        if (norm) fixtureCandidates.add(norm);
      }
    }
  }

  // 4. Comprobar intersección de referencias normalizadas
  for (const fc of fixtureCandidates) {
    if (cargoCandidates.has(fc)) {
      return true;
    }
  }

  return false;
}

/**
 * Obtiene las ofertas activas recibidas en broker_fixtures para una carga específica.
 *
 * @param {Object} cargo
 * @param {Array} fixturesList
 * @returns {Array}
 */
export function getOffersForCargo(cargo, fixturesList) {
  if (!cargo || !Array.isArray(fixturesList)) return [];
  return fixturesList.filter((f) => {
    // Excluir ofertas fallidas/canceladas/rechazadas
    const st = String(f.status || '').toUpperCase();
    if (['FAILED', 'CANCELLED', 'REJECTED'].includes(st)) {
      return false;
    }
    return isCargoMatchingFixture(cargo, f);
  });
}

/**
 * Da formato al texto de la pastilla/aviso de oferta(s) recibida(s):
 * - 1 oferta: Oferta recibida · $26.50/MT · OFF-256 →
 * - N ofertas: N Ofertas recibidas (mejor: $XX.XX/MT) →
 *
 * @param {Array} offers
 * @returns {string|null}
 */
export function formatOfferBadgeLabel(offers) {
  if (!offers || offers.length === 0) return null;

  if (offers.length === 1) {
    const f = offers[0];
    const rate = Number(f.freight_rate_usd ?? f.freight_rate ?? 0);
    const basis = String(f.rate_basis || 'PER_MT').toUpperCase();
    const unit = basis === 'LUMPSUM' ? ' LS' : basis === 'TCE_DAY' ? '/d' : '/MT';
    const rateStr = rate > 0 ? `$${rate.toFixed(2)}${unit}` : 'Cotizada';
    const offRef = `OFF-${f.id}`;
    return `Oferta recibida · ${rateStr} · ${offRef} →`;
  }

  // Múltiples ofertas: buscar la mejor (menor tarifa en USD)
  const validRates = offers
    .map((f) => ({
      rate: Number(f.freight_rate_usd ?? f.freight_rate ?? 0),
      basis: String(f.rate_basis || 'PER_MT').toUpperCase(),
    }))
    .filter((o) => o.rate > 0);

  if (validRates.length > 0) {
    const minRate = Math.min(...validRates.map((o) => o.rate));
    const bestOffer = validRates.find((o) => o.rate === minRate);
    const unit = bestOffer?.basis === 'LUMPSUM' ? ' LS' : bestOffer?.basis === 'TCE_DAY' ? '/d' : '/MT';
    return `${offers.length} Ofertas recibidas (mejor: $${minRate.toFixed(2)}${unit}) →`;
  }

  return `${offers.length} Ofertas recibidas →`;
}

/**
 * Obtiene las ofertas de circular marítima recibidas (status != 'INVITED') asociadas a una carga.
 * Cruza por cargo_id y por circular_ref.
 *
 * @param {Object} cargo
 * @param {Array} allCircularOffers
 * @returns {Array}
 */
export function getCircularOffersForCargo(cargo, allCircularOffers = []) {
  if (!cargo || !Array.isArray(allCircularOffers) || allCircularOffers.length === 0) return [];
  const cargoCandidates = new Set();
  const rawValues = [
    cargo.id,
    cargo.rawId,
    cargo.raw_id,
    cargo.expediente_id,
    cargo.reference,
    cargo.ref_code,
    cargo.charterer_cargo_id,
    cargo.order_reference,
    cargo.cargo_route_id,
  ];

  for (const v of rawValues) {
    if (v != null) {
      const s = String(v).trim();
      if (s) {
        cargoCandidates.add(s.toLowerCase());
        const norm = normalizeCargoRef(s);
        if (norm) cargoCandidates.add(norm);
      }
    }
  }

  return allCircularOffers.filter((o) => {
    const st = String(o.status || '').toUpperCase();
    if (st === 'INVITED' || st === 'DECLINED') return false;

    if (o.cargo_id != null) {
      const cId = String(o.cargo_id).trim().toLowerCase();
      if (cargoCandidates.has(cId) || cargoCandidates.has(normalizeCargoRef(cId))) return true;
    }
    if (o.circular_ref != null) {
      const cRef = String(o.circular_ref).trim().toLowerCase();
      if (cargoCandidates.has(cRef) || cargoCandidates.has(normalizeCargoRef(cRef))) return true;
    }
    return false;
  });
}

/**
 * Obtiene las ofertas de circular marítima recibidas (status != 'INVITED') asociadas a un fixture.
 * Cruza por fixture_id, circular_ref y cargo_id.
 *
 * @param {Object} fixture
 * @param {Array} allCircularOffers
 * @returns {Array}
 */
export function getCircularOffersForFixture(fixture, allCircularOffers = []) {
  if (!fixture || !Array.isArray(allCircularOffers) || allCircularOffers.length === 0) return [];
  const fixId = String(fixture.id || '').trim();
  const ref = String(fixture.reference || fixture.fixture_reference || '').trim().toLowerCase();
  const normRef = normalizeCargoRef(ref);
  const cargoId = String(fixture.charterer_cargo_id || fixture.cargo_route_id || '').trim().toLowerCase();
  const normCargoId = normalizeCargoRef(cargoId);

  return allCircularOffers.filter((o) => {
    const st = String(o.status || '').toUpperCase();
    if (st === 'INVITED' || st === 'DECLINED') return false;

    if (o.fixture_id != null && String(o.fixture_id).trim() === fixId) return true;
    if (ref && o.circular_ref) {
      const oRef = String(o.circular_ref).trim().toLowerCase();
      if (oRef === ref || normalizeCargoRef(oRef) === normRef) return true;
    }
    if (cargoId && o.cargo_id) {
      const oCargo = String(o.cargo_id).trim().toLowerCase();
      if (oCargo === cargoId || normalizeCargoRef(oCargo) === normCargoId) return true;
    }
    return false;
  });
}

/**
 * Formatea el badge con autoría exacta para ofertas de circular:
 * - 1 oferta: 1 oferta · ${shipowner_name} · ${vessel_name} · ${rateStr}
 * - Varias ofertas: ${count} ofertas · Mejor: ${best.shipowner_name} (${bestRateStr})
 *
 * @param {Array} offers
 * @returns {string|null}
 */
export function formatCircularOfferBadge(offers = []) {
  if (!Array.isArray(offers) || offers.length === 0) return null;

  const formatRate = (o) => {
    const r = Number(o.freight_rate || 0);
    const isLump = String(o.freight_basis || 'USD_MT').toUpperCase() === 'LUMPSUM';
    return r > 0 ? (isLump ? `$${r.toLocaleString('en-US')} LS` : `$${r.toFixed(2)}/MT`) : 'Cotizada';
  };

  if (offers.length === 1) {
    const o = offers[0];
    const sName = o.shipowner_name || 'Armador';
    const vName = o.vessel_name || 'TBN';
    const rStr = formatRate(o);
    return `1 oferta · ${sName} · ${vName} · ${rStr}`;
  }

  // Varias ofertas: ordenar por tarifa ascendente
  const valid = [...offers].sort((a, b) => {
    const rA = Number(a.freight_rate) || 999999;
    const rB = Number(b.freight_rate) || 999999;
    return rA - rB;
  });

  const best = valid[0];
  const bestOwner = best.shipowner_name || 'Armador';
  const bestRateStr = formatRate(best);
  return `${offers.length} ofertas · Mejor: ${bestOwner} (${bestRateStr})`;
}

/**
 * Normaliza el nombre de un buque para comparación flexible:
 * - Limpia espacios múltiples
 * - Pasa a minúsculas
 * - Elimina prefijos 'm/v', 'mv', 'm.v.', 'm/s', 'ms' al inicio
 *
 * @param {string|null|undefined} name
 * @returns {string}
 */
export function normalizeVesselForMatch(name) {
  if (!name || typeof name !== 'string') return '';
  let str = name.trim().toLowerCase().replace(/\s+/g, ' ');
  str = str.replace(/^(?:m\/v|mv|m\.v\.|m\/s|ms)\s+/i, '').trim();
  return str;
}

/**
 * Determina de forma estricta y única si una oferta específica es la actualmente activa en el fixture.
 *
 * @param {Object} offer
 * @param {Object} fixture
 * @returns {boolean}
 */
export function isOfferActiveOnFixture(offer, fixture) {
  if (!offer || !fixture) return false;

  // 1. Coincidencia explícita por UID seleccionado: NUNCA hacer fallthrough cuando selected_offer_uid existe
  if (fixture.selected_offer_uid) {
    return String(fixture.selected_offer_uid) === String(offer.uid);
  }

  // 2. Tarifa activa del fixture con prioridad
  const activeRate = Number(fixture.freight_rate_usd ?? fixture.owner_quoted_rate_usd ?? fixture.freight_rate ?? 0);
  if (!Number.isFinite(activeRate) || activeRate <= 0) return false;

  const offerRate = Number(offer.freight_rate || 0);
  if (offerRate !== activeRate) return false;

  // 3. Buque activo normalizado (sin prefijos M/V)
  const activeVessel = normalizeVesselForMatch(fixture.vessel_name || fixture.linked_vessel_name || '');
  const offerVessel = normalizeVesselForMatch(offer.vessel_name || '');
  if (!activeVessel || activeVessel !== offerVessel) return false;

  // 4. Armador activo normalizado (leído solo de owner_name / linked_owner_name / shipowner_name, NUNCA counterparty_name)
  const activeOwner = String(fixture.owner_name || fixture.linked_owner_name || fixture.shipowner_name || '').trim().toLowerCase();
  const offerOwner = String(offer.shipowner_name || '').trim().toLowerCase();
  if (activeOwner && offerOwner && activeOwner !== offerOwner) return false;

  return true;
}

/**
 * Combina en una sola lista normalizada TODAS las ofertas asociadas a una carga
 * procedentes de broker_fixtures y de circular_offers sin ocultar ninguna.
 * Ordena por tarifa ascendente y, en empate, por fecha más reciente.
 *
 * @param {Object} cargo
 * @param {Array} fixtures
 * @param {Array} allCircularOffers
 * @returns {Array}
 */
export function mergeAllOffersForCargo(cargo, fixtures = [], allCircularOffers = []) {
  if (!cargo) return [];

  const list = [];

  // 1. Ofertas existentes en broker_fixtures
  const matchedFixtures = getOffersForCargo(cargo, fixtures);
  for (const f of matchedFixtures) {
    const rate = Number(f.freight_rate_usd ?? f.owner_quoted_rate ?? f.owner_quoted_rate_usd ?? f.owner_quoted_freight ?? f.freight_rate ?? 0);
    if (!Number.isFinite(rate) || rate <= 0) continue; // Evitar falsas ofertas de expedientes borrador sin flete cotizado
    const basis = String(f.rate_basis || 'USD_MT').toUpperCase() === 'LUMPSUM' ? 'LUMPSUM' : 'USD_MT';

    // ATENCIÓN: counterparty_name es el FLETADOR/CARGADOR en Neon, NO el armador
    const realOwnerName = f.linked_owner_name || f.owner_name || f.shipowner_name || null;
    const shipownerName = realOwnerName || 'Armador';
    const shipownerEmail = f.owner_email || f.shipowner_email || '';
    const vesselName = f.vessel_name || f.linked_vessel_name || 'TBN';
    const vesselImo = f.vessel_imo || f.linked_vessel_imo || null;
    const vesselDwt = f.vessel_dwt || f.linked_vessel_dwt || null;
    const proposedLaycan = (f.laycan_start && f.laycan_end ? `${String(f.laycan_start).slice(0, 10)} - ${String(f.laycan_end).slice(0, 10)}` : (f.laycan_window || f.laycan || 'Prompt'));
    const submittedAt = f.updated_at || f.created_at || null;

    const normVessel = normalizeVesselForMatch(vesselName);
    const vesselRateKey = `${normVessel}_${rate}`;

    list.push({
      uid: `fix_${f.id}`,
      id: f.id,
      fixtureId: f.id,
      originType: 'FIXTURE',
      sourceLabel: 'Pipeline / Oferta',
      reference: f.reference || f.fixture_reference || `FIX-${f.id}`,
      shipowner_name: shipownerName,
      hasRealOwner: Boolean(realOwnerName),
      shipowner_email: shipownerEmail,
      vessel_name: vesselName,
      vessel_imo: vesselImo,
      vessel_dwt: vesselDwt,
      freight_rate: rate,
      freight_basis: basis,
      proposed_laycan: proposedLaycan,
      offer_validity: f.offer_validity || f.validity || 'Standard',
      shipowner_notes: f.notes || '',
      submitted_at: submittedAt,
      isActiveOnFixture: false,
      rawFixture: f,
      vesselRateKey,
    });
  }

  // 2. Ofertas recibidas en circular_offers (deduplicando repetidas en circular_offers por normOwner + normVessel + rate)
  const matchedCirc = getCircularOffersForCargo(cargo, allCircularOffers);
  const dedupedCirc = [];
  const circKeys = new Map();
  for (const o of matchedCirc) {
    const rate = Number(o.freight_rate || 0);
    if (!Number.isFinite(rate) || rate <= 0) continue;
    const sOwner = String(o.shipowner_name || 'Armador').trim().toLowerCase();
    const sVessel = normalizeVesselForMatch(o.vessel_name || 'TBN');
    const cKey = `${sOwner}_${sVessel}_${rate}`;
    const existing = circKeys.get(cKey);
    if (existing) {
      if (existing.source !== 'MAGIC_LINK' && o.source === 'MAGIC_LINK') {
        const idx = dedupedCirc.indexOf(existing);
        if (idx !== -1) dedupedCirc[idx] = o;
        circKeys.set(cKey, o);
      }
    } else {
      circKeys.set(cKey, o);
      dedupedCirc.push(o);
    }
  }

  for (const o of dedupedCirc) {
    const rate = Number(o.freight_rate || 0);
    if (!Number.isFinite(rate) || rate <= 0) continue;
    const basis = String(o.freight_basis || 'USD_MT').toUpperCase() === 'LUMPSUM' ? 'LUMPSUM' : 'USD_MT';
    const shipownerName = o.shipowner_name || 'Armador';
    const vesselName = o.vessel_name || 'TBN';
    const normVessel = normalizeVesselForMatch(vesselName);
    const vesselRateKey = `${normVessel}_${rate}`;
    const sourceLabel = o.source === 'MAGIC_LINK' ? 'Magic Link' : (o.source === 'MANUAL_EMAIL' || o.source === 'MANUAL' ? 'Manual' : (o.source ? String(o.source) : 'Manual'));

    // Coincidencia por buque normalizado + tarifa con fila de broker_fixtures
    const existingFixIdx = list.findIndex((item) =>
      item.originType === 'FIXTURE' &&
      item.vesselRateKey === vesselRateKey
    );

    if (existingFixIdx !== -1) {
      // FUSIONAR: sustituir datos por los reales de circular_offers (armador real, sourceLabel, etc.)
      const existing = list[existingFixIdx];
      existing.uid = `circ_${o.id}`;
      existing.id = o.id;
      existing.shipowner_name = shipownerName;
      existing.sourceLabel = sourceLabel;
      existing.shipowner_email = o.shipowner_email || existing.shipowner_email || '';
      existing.vessel_name = vesselName;
      existing.vessel_imo = o.vessel_imo || existing.vessel_imo || null;
      existing.vessel_dwt = o.vessel_dwt || existing.vessel_dwt || null;
      existing.proposed_laycan = o.proposed_laycan || existing.proposed_laycan || 'Prompt';
      existing.offer_validity = o.offer_validity || existing.offer_validity || 'Firm';
      existing.shipowner_notes = o.shipowner_notes || existing.shipowner_notes || '';
      existing.submitted_at = o.submitted_at || o.created_at || existing.submitted_at;
      existing.circularOfferId = o.id;
      existing.rawOffer = o;
      continue;
    }

    const existingOther = list.find((item) => item.vesselRateKey === vesselRateKey);
    if (existingOther) {
      continue;
    }

    list.push({
      uid: `circ_${o.id}`,
      id: o.id,
      fixtureId: o.fixture_id ? Number(o.fixture_id) : null,
      originType: 'CIRCULAR',
      sourceLabel,
      reference: o.circular_ref || 'CIRCULAR',
      shipowner_name: shipownerName,
      shipowner_email: o.shipowner_email || '',
      vessel_name: vesselName,
      vessel_imo: o.vessel_imo || null,
      vessel_dwt: o.vessel_dwt || null,
      freight_rate: rate,
      freight_basis: basis,
      proposed_laycan: o.proposed_laycan || 'Prompt',
      offer_validity: o.offer_validity || 'Firm',
      shipowner_notes: o.shipowner_notes || '',
      submitted_at: o.submitted_at || o.created_at || null,
      isActiveOnFixture: false,
      rawOffer: o,
      vesselRateKey,
    });
  }

  // Ordenar siempre por tarifa ascendente (menor tarifa primero) y en empate por fecha más reciente
  list.sort((a, b) => {
    const rA = Number(a.freight_rate) || 999999;
    const rB = Number(b.freight_rate) || 999999;
    if (rA !== rB) return rA - rB;
    const tA = new Date(a.submitted_at || 0).getTime();
    const tB = new Date(b.submitted_at || 0).getTime();
    return tB - tA;
  });

  // Garantizar de forma estricta que como MÁXIMO 1 elemento tenga isActiveOnFixture: true
  const linkedFix = matchedFixtures.find((f) => String(f.id) === String(cargo.broker_fixture_id || cargo.brokerFixtureId)) || matchedFixtures[0] || null;
  let cargoActiveFound = false;
  for (const item of list) {
    if (!cargoActiveFound && linkedFix && isOfferActiveOnFixture(item, linkedFix)) {
      item.isActiveOnFixture = true;
      cargoActiveFound = true;
    } else {
      item.isActiveOnFixture = false;
    }
  }

  return list;
}

/**
 * Combina en una sola lista normalizada TODAS las ofertas asociadas a un fixture
 * procedentes de broker_fixtures (el propio fixture o hermanos) y de circular_offers.
 * Ordena por tarifa ascendente y, en empate, por fecha más reciente.
 *
 * @param {Object} fixture
 * @param {Array} allFixtures
 * @param {Array} allCircularOffers
 * @returns {Array}
 */
export function mergeAllOffersForFixture(fixture, allFixtures = [], allCircularOffers = [], allCargoes = []) {
  if (!fixture) return [];

  const list = [];

  const fixId = String(fixture.id || '');
  const cargoId = String(fixture.charterer_cargo_id || fixture.cargo_route_id || '');
  const ref = String(fixture.reference || fixture.fixture_reference || '').trim().toLowerCase();

  const relatedFixtures = (allFixtures || []).filter((f) => {
    if (String(f.id) === fixId) return true;
    if (cargoId && String(f.charterer_cargo_id || f.cargo_route_id || '') === cargoId) return true;
    if (ref && String(f.reference || f.fixture_reference || '').trim().toLowerCase() === ref) return true;
    return false;
  });

  const fixturesToProcess = relatedFixtures.length > 0 ? relatedFixtures : [fixture];

  for (const f of fixturesToProcess) {
    const rate = Number(f.freight_rate_usd ?? f.owner_quoted_rate ?? f.owner_quoted_rate_usd ?? f.owner_quoted_freight ?? f.freight_rate ?? 0);
    if (!Number.isFinite(rate) || rate <= 0) continue; // Evitar falsas ofertas de expedientes borrador sin flete cotizado

    const basis = String(f.rate_basis || 'USD_MT').toUpperCase() === 'LUMPSUM' ? 'LUMPSUM' : 'USD_MT';

    // ATENCIÓN: counterparty_name es el FLETADOR/CARGADOR en Neon, NO el armador
    const realOwnerName = f.linked_owner_name || f.owner_name || f.shipowner_name || null;
    const shipownerName = realOwnerName || 'Armador';
    const shipownerEmail = f.owner_email || f.shipowner_email || '';
    const vesselName = f.vessel_name || f.linked_vessel_name || 'TBN';
    const vesselImo = f.vessel_imo || f.linked_vessel_imo || null;
    const vesselDwt = f.vessel_dwt || f.linked_vessel_dwt || null;
    const proposedLaycan = (f.laycan_start && f.laycan_end ? `${String(f.laycan_start).slice(0, 10)} - ${String(f.laycan_end).slice(0, 10)}` : (f.laycan_window || f.laycan || 'Prompt'));
    const submittedAt = f.updated_at || f.created_at || null;

    const normVessel = normalizeVesselForMatch(vesselName);
    const vesselRateKey = `${normVessel}_${rate}`;

    list.push({
      uid: `fix_${f.id}`,
      id: f.id,
      fixtureId: f.id,
      originType: 'FIXTURE',
      sourceLabel: 'Pipeline / Oferta',
      reference: f.reference || f.fixture_reference || `FIX-${f.id}`,
      shipowner_name: shipownerName,
      hasRealOwner: Boolean(realOwnerName),
      shipowner_email: shipownerEmail,
      vessel_name: vesselName,
      vessel_imo: vesselImo,
      vessel_dwt: vesselDwt,
      freight_rate: rate,
      freight_basis: basis,
      proposed_laycan: proposedLaycan,
      offer_validity: f.offer_validity || f.validity || 'Standard',
      shipowner_notes: f.notes || '',
      submitted_at: submittedAt,
      isActiveOnFixture: false,
      rawFixture: f,
      vesselRateKey,
    });
  }

  // 2. Ofertas de circular_offers directamente vinculadas al fixture
  const directCircOffers = getCircularOffersForFixture(fixture, allCircularOffers);

  // Cruce extendido a través de cargas asociadas en allCargoes (ej. circular ORD-CRG-86 vinculada al fixture OFF-250)
  const cargoCircOffers = [];
  if (Array.isArray(allCargoes) && allCargoes.length > 0) {
    for (const c of allCargoes) {
      if (isCargoMatchingFixture(c, fixture)) {
        const cOffers = getCircularOffersForCargo(c, allCircularOffers);
        cargoCircOffers.push(...cOffers);
      }
    }
  }

  const allMatchedCirc = [...directCircOffers, ...cargoCircOffers];

  // Deduplicar filas repetidas dentro de circular_offers con idéntico normOwner + normVessel + rate (priorizando MAGIC_LINK)
  const dedupedCirc = [];
  const circKeys = new Map();
  for (const o of allMatchedCirc) {
    const rate = Number(o.freight_rate || 0);
    if (!Number.isFinite(rate) || rate <= 0) continue;
    const sOwner = String(o.shipowner_name || 'Armador').trim().toLowerCase();
    const sVessel = normalizeVesselForMatch(o.vessel_name || 'TBN');
    const cKey = `${sOwner}_${sVessel}_${rate}`;
    const existing = circKeys.get(cKey);
    if (existing) {
      if (existing.source !== 'MAGIC_LINK' && o.source === 'MAGIC_LINK') {
        const idx = dedupedCirc.indexOf(existing);
        if (idx !== -1) dedupedCirc[idx] = o;
        circKeys.set(cKey, o);
      }
    } else {
      circKeys.set(cKey, o);
      dedupedCirc.push(o);
    }
  }

  for (const o of dedupedCirc) {
    const rate = Number(o.freight_rate || 0);
    if (!Number.isFinite(rate) || rate <= 0) continue;

    const basis = String(o.freight_basis || 'USD_MT').toUpperCase() === 'LUMPSUM' ? 'LUMPSUM' : 'USD_MT';
    const shipownerName = o.shipowner_name || 'Armador';
    const vesselName = o.vessel_name || 'TBN';
    const normVessel = normalizeVesselForMatch(vesselName);
    const vesselRateKey = `${normVessel}_${rate}`;
    const sourceLabel = o.source === 'MAGIC_LINK' ? 'Magic Link' : (o.source === 'MANUAL_EMAIL' || o.source === 'MANUAL' ? 'Manual' : (o.source ? String(o.source) : 'Manual'));

    // Coincidencia por buque normalizado + tarifa con fila de broker_fixtures
    const existingFixIdx = list.findIndex((item) =>
      item.originType === 'FIXTURE' &&
      item.vesselRateKey === vesselRateKey
    );

    if (existingFixIdx !== -1) {
      // FUSIONAR: sustituir datos por los reales de circular_offers (armador real, sourceLabel, etc.)
      const existing = list[existingFixIdx];
      existing.uid = `circ_${o.id}`;
      existing.id = o.id;
      existing.shipowner_name = shipownerName;
      existing.sourceLabel = sourceLabel;
      existing.shipowner_email = o.shipowner_email || existing.shipowner_email || '';
      existing.vessel_name = vesselName;
      existing.vessel_imo = o.vessel_imo || existing.vessel_imo || null;
      existing.vessel_dwt = o.vessel_dwt || existing.vessel_dwt || null;
      existing.proposed_laycan = o.proposed_laycan || existing.proposed_laycan || 'Prompt';
      existing.offer_validity = o.offer_validity || existing.offer_validity || 'Firm';
      existing.shipowner_notes = o.shipowner_notes || existing.shipowner_notes || '';
      existing.submitted_at = o.submitted_at || o.created_at || existing.submitted_at;
      existing.circularOfferId = o.id;
      existing.rawOffer = o;
      continue;
    }

    // Deduplicación contra cualquier otra fila en list con mismo buque normalizado + tarifa
    const existingOther = list.find((item) => item.vesselRateKey === vesselRateKey);
    if (existingOther) {
      continue;
    }

    list.push({
      uid: `circ_${o.id}`,
      id: o.id,
      fixtureId: o.fixture_id ? Number(o.fixture_id) : null,
      originType: 'CIRCULAR',
      sourceLabel,
      reference: o.circular_ref || 'CIRCULAR',
      shipowner_name: shipownerName,
      shipowner_email: o.shipowner_email || '',
      vessel_name: vesselName,
      vessel_imo: o.vessel_imo || null,
      vessel_dwt: o.vessel_dwt || null,
      freight_rate: rate,
      freight_basis: basis,
      proposed_laycan: o.proposed_laycan || 'Prompt',
      offer_validity: o.offer_validity || 'Firm',
      shipowner_notes: o.shipowner_notes || '',
      submitted_at: o.submitted_at || o.created_at || null,
      isActiveOnFixture: false,
      rawOffer: o,
      vesselRateKey,
    });
  }

  // Ordenar siempre por tarifa ascendente (menor tarifa primero) y en empate por fecha más reciente
  list.sort((a, b) => {
    const rA = Number(a.freight_rate) || 999999;
    const rB = Number(b.freight_rate) || 999999;
    if (rA !== rB) return rA - rB;
    const tA = new Date(a.submitted_at || 0).getTime();
    const tB = new Date(b.submitted_at || 0).getTime();
    return tB - tA;
  });

  // Garantizar de forma estricta que como MÁXIMO 1 elemento tenga isActiveOnFixture: true
  let activeFound = false;
  for (const item of list) {
    if (!activeFound && isOfferActiveOnFixture(item, fixture)) {
      item.isActiveOnFixture = true;
      activeFound = true;
    } else {
      item.isActiveOnFixture = false;
    }
  }

  return list;
}

/**
 * Da formato unificado al badge de ofertas recibidas para una carga o embarque:
 * - 0 -> null
 * - 1 -> 1 oferta · ${shipowner_name} · ${vessel_name} · ${rateStr}
 * - >1 -> ${count} ofertas · Mejor: ${best.shipowner_name} (${bestRateStr})
 *
 * @param {Array} mergedOffers
 * @returns {string|null}
 */
export function formatUnifiedOffersBadge(mergedOffers = []) {
  if (!Array.isArray(mergedOffers) || mergedOffers.length === 0) return null;

  const formatRate = (o) => {
    const r = Number(o.freight_rate || 0);
    const isLump = String(o.freight_basis || 'USD_MT').toUpperCase() === 'LUMPSUM';
    return r > 0 ? (isLump ? `$${r.toLocaleString('en-US')} LS` : `$${r.toFixed(2)}/MT`) : 'Cotizada';
  };

  if (mergedOffers.length === 1) {
    const o = mergedOffers[0];
    const sName = o.shipowner_name || 'Armador';
    const vName = o.vessel_name || 'TBN';
    const rStr = formatRate(o);
    return `1 oferta · ${sName} · ${vName} · ${rStr}`;
  }

  // La lista ya viene ordenada por tarifa ascendente
  const best = mergedOffers[0];
  const bestRateStr = formatRate(best);
  return `${mergedOffers.length} ofertas recibidas · Desde ${bestRateStr} · Ver todas →`;
}
