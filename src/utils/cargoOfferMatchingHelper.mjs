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
