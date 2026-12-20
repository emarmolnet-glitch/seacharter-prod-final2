/**
 * brokerMatchingRanker.mjs
 *
 * Módulo puro de ranking, filtrado y sincronización de flota para la Mesa de Operaciones del Bróker.
 * Proporciona:
 * 1. Resolución de país ISO para puertos de carga y descarga (POL / POD).
 * 2. Filtrado estricto de FLOTA SUGERIDA dentro del rango comercial [minDwt, maxDwt].
 * 3. Ordenación de buques compatibles priorizando proximidad AIS al POL y ajuste a idealDwt (Q * 1.15).
 * 4. Recálculo del orden de armadores combinando:
 *    - Ajuste DWT (0–45 pts)
 *    - Distancia AIS al POL (0–40 pts)
 *    - Especialidad / Cartera (0–15 pts)
 */

import { resolvePortCountrySync, normalizePortText } from '../services/dataBridgeBrokerService.mjs';

export const FREQUENT_PORT_COUNTRIES = {
  bejaia: 'DZ',
  aveiro: 'PT',
  tampa: 'US',
  casablanca: 'MA',
  rotterdam: 'NL',
  skikda: 'DZ',
  cartagena: 'ES',
  sfax: 'TN',
  constanta: 'RO',
  algiers: 'DZ',
  arzew: 'DZ',
  oran: 'DZ',
  annaba: 'DZ',
  barcelona: 'ES',
  valencia: 'ES',
  algeciras: 'ES',
  bilbao: 'ES',
  tarragona: 'ES',
  castellon: 'ES',
  sevilla: 'ES',
  huelva: 'ES',
  lisbon: 'PT',
  leixoes: 'PT',
  sines: 'PT',
  antwerp: 'BE',
  gent: 'BE',
  hamburg: 'DE',
  bremen: 'DE',
  monopoli: 'IT',
  genoa: 'IT',
  livorno: 'IT',
  ravenna: 'IT',
  trieste: 'IT',
  marseille: 'FR',
  fos: 'FR',
  lehavre: 'FR',
  dunkirk: 'FR',
  tangermed: 'MA',
  dakar: 'SN',
  douala: 'CM',
  lagos: 'NG',
  abidjan: 'CI',
  tema: 'GH',
  takoradi: 'GH',
  luanda: 'AO',
  santos: 'BR',
  paranagua: 'BR',
  riodejaneiro: 'BR',
  buenosaires: 'AR',
  houston: 'US',
  neworleans: 'US',
};

/**
 * Resuelve el código de país ISO-2 a partir del nombre del puerto, UN/LOCODE o cadena con país.
 * Detecta UN/LOCODE (ej. "ESBCN" -> "ES") y tabla de puertos frecuentes (ej. "bejaia" -> "DZ").
 */
export function resolvePortCountryIso(query, fallback = '') {
  if (!query || typeof query !== 'string') return fallback || '';
  const trimmed = query.trim();
  if (!trimmed) return fallback || '';

  // 1. Código ISO directo de 2 letras
  if (/^[A-Za-z]{2}$/.test(trimmed)) {
    return trimmed.toUpperCase();
  }

  // 2. Extraer código entre paréntesis ej. "Bejaia (DZ)"
  const parenMatch = trimmed.match(/\(([A-Za-z]{2})\)/);
  if (parenMatch && parenMatch[1]) {
    return parenMatch[1].toUpperCase();
  }

  // 3. Normalizar texto para tabla de puertos frecuentes
  const norm = normalizePortText(trimmed).replace(/[^a-z0-9]/g, '');
  if (FREQUENT_PORT_COUNTRIES[norm]) {
    return FREQUENT_PORT_COUNTRIES[norm];
  }

  // 4. Catálogo / helper síncrono existente en dataBridgeBrokerService
  try {
    const fromSync = resolvePortCountrySync(trimmed);
    if (fromSync && typeof fromSync === 'string' && fromSync.length === 2) {
      return fromSync.toUpperCase();
    }
  } catch (_) {}

  // 5. Detección UN/LOCODE (código de 5 caracteres o "XX YYY", donde los 2 primeros caracteres son el país ISO)
  // ej. ESBCN -> ES, PTAVE -> PT, DZBJA -> DZ, NLRTM -> NL
  const unlocodeMatch = trimmed.match(/^([A-Za-z]{2})\s*([A-Za-z0-9]{3})$/);
  if (unlocodeMatch && unlocodeMatch[1]) {
    return unlocodeMatch[1].toUpperCase();
  }

  // 6. Si viene con coma ej. "Barcelona, ES"
  if (trimmed.includes(',')) {
    const lastPart = trimmed.split(',').pop().trim();
    if (/^[A-Za-z]{2}$/.test(lastPart)) {
      return lastPart.toUpperCase();
    }
  }

  return fallback || '';
}

/**
 * Filtra la FLOTA SUGERIDA con corte estricto [minDwt, maxDwt] y ordena los barcos
 * compatibles poniendo primero el de menor distancia AIS al POL (distanceNm) y
 * menor desviación respecto a idealDwt = Q * 1.15.
 */
export function filterAndRankSuggestedFleet(vessels = [], options = {}) {
  if (!Array.isArray(vessels) || vessels.length === 0) return [];

  const Q = Number(options.cargoQtyMt ?? options.quantity_mt ?? options.quantity ?? 0);
  const minDwt = options.minDwt != null && !isNaN(Number(options.minDwt))
    ? Number(options.minDwt)
    : (Q > 0 ? Math.round(Q * 1.05) : null);
  const maxDwt = options.maxDwt != null && !isNaN(Number(options.maxDwt))
    ? Number(options.maxDwt)
    : (Q > 0 ? Math.round(Q * 1.80) : null);
  const idealDwt = options.idealDwt != null && !isNaN(Number(options.idealDwt))
    ? Number(options.idealDwt)
    : (Q > 0 ? Math.round(Q * 1.15) : null);

  const compatible = [];
  const seenKeys = new Set();

  for (const rawV of vessels) {
    if (!rawV) continue;
    const imo = String(rawV.imo || rawV.vessel_imo || rawV.vesselImo || rawV.imo_number || '').trim();
    const name = String(rawV.name || rawV.vessel_name || rawV.vesselName || '').trim();

    // Deduplicación por IMO o nombre
    const key = imo && imo !== '0' ? `imo_${imo}` : `name_${name.toUpperCase()}`;
    if (seenKeys.has(key)) continue;
    seenKeys.add(key);

    const dwt = Number(rawV.dwt || rawV.vessel_dwt || rawV.vesselDwt || 0);

    // Corte estricto de DWT: descartar si cae fuera de [minDwt, maxDwt]
    if (dwt > 0) {
      if (minDwt != null && minDwt > 0 && dwt < minDwt) continue;
      if (maxDwt != null && maxDwt > 0 && dwt > maxDwt) continue;
    }

    const distVal = rawV.distance_nm ?? rawV.distanceNm ?? rawV.ballast_distance_nm ?? rawV.distance;
    const hasDist = distVal != null && !isNaN(Number(distVal)) && Number(distVal) >= 0;
    const distanceNm = hasDist ? Number(distVal) : null;

    compatible.push({
      ...rawV,
      name: rawV.name || rawV.vessel_name || rawV.vesselName || 'M/V BUQUE',
      vessel_name: rawV.name || rawV.vessel_name || rawV.vesselName || 'M/V BUQUE',
      imo,
      dwt,
      distance_nm: distanceNm,
      distanceNm: distanceNm,
      has_ais: Boolean(rawV.has_ais || hasDist || (rawV.lat != null && rawV.lon != null)),
    });
  }

  // Ordenación: menor distancia AIS al POL y menor desviación respecto a idealDwt = Q * 1.15
  compatible.sort((a, b) => {
    const aHasAis = a.distance_nm != null;
    const bHasAis = b.distance_nm != null;

    if (aHasAis !== bHasAis) {
      return aHasAis ? -1 : 1;
    }

    const aDist = a.distance_nm != null ? a.distance_nm : 5000;
    const bDist = b.distance_nm != null ? b.distance_nm : 5000;

    const aDev = idealDwt && a.dwt > 0 ? Math.abs(a.dwt - idealDwt) : 0;
    const bDev = idealDwt && b.dwt > 0 ? Math.abs(b.dwt - idealDwt) : 0;

    const aDevRatio = idealDwt ? (aDev / idealDwt) : 0;
    const bDevRatio = idealDwt ? (bDev / idealDwt) : 0;

    const aPenalty = aDist + (aDevRatio * 800);
    const bPenalty = bDist + (bDevRatio * 800);

    return aPenalty - bPenalty;
  });

  return compatible;
}

/**
 * Calcula la puntuación por ajuste de DWT (0–45 pts).
 * Óptimo en idealDwt = Q * 1.15, penalizando desviaciones dentro de [minDwt, maxDwt],
 * y 0 puntos si cae fuera del corte estricto.
 */
export function calculateDwtScore(dwt, options = {}) {
  const numDwt = Number(dwt || 0);
  if (numDwt <= 0) return 0;

  const Q = Number(options.cargoQtyMt ?? options.quantity_mt ?? options.quantity ?? 0);
  const minDwt = options.minDwt != null ? Number(options.minDwt) : (Q > 0 ? Math.round(Q * 1.05) : null);
  const maxDwt = options.maxDwt != null ? Number(options.maxDwt) : (Q > 0 ? Math.round(Q * 1.80) : null);
  const idealDwt = options.idealDwt != null ? Number(options.idealDwt) : (Q > 0 ? Math.round(Q * 1.15) : null);

  if (minDwt && numDwt < minDwt) return 0;
  if (maxDwt && numDwt > maxDwt) return 0;

  if (!idealDwt || idealDwt <= 0) return 25;

  const dev = Math.abs(numDwt - idealDwt);
  const maxAllowedDev = Math.max(idealDwt - (minDwt || idealDwt * 0.9), (maxDwt || idealDwt * 1.5) - idealDwt, 1000);

  const fitRatio = Math.max(0, 1 - (dev / maxAllowedDev));
  const score = Math.round(5 + (fitRatio * 40));
  return Math.max(0, Math.min(45, score));
}

/**
 * Calcula la puntuación por distancia AIS al POL (0–40 pts).
 * 40 pts si <= 50 NM, decreciendo linealmente hasta 0 pts en 2500 NM.
 * 0 pts si no hay telemetría AIS o distancia disponible.
 */
export function calculateAisDistanceScore(distanceNm) {
  if (distanceNm == null || isNaN(Number(distanceNm)) || Number(distanceNm) < 0) {
    return 0;
  }
  const dist = Number(distanceNm);
  if (dist <= 50) return 40;
  if (dist >= 2500) return 0;

  const score = Math.round(40 * (1 - (dist - 50) / 2450));
  return Math.max(0, Math.min(40, score));
}

/**
 * Calcula la puntuación por especialidad y cartera (0–15 pts).
 * Combina afinidad con la mercancía (ej. cement carrier / neumático) y presencia en cartera / favoritos.
 */
export function calculateSpecialtyScore(owner = {}, options = {}) {
  let score = 0;
  const cargoProd = String(options.cargoProduct || '').toLowerCase();

  const reasonsText = Array.isArray(owner.match_reasons) ? owner.match_reasons.join(' ').toLowerCase() : '';
  const specialtiesText = Array.isArray(owner.specialties) ? owner.specialties.join(' ').toLowerCase() : String(owner.specialties || '').toLowerCase();
  const companyName = String(owner.company_name || '').toLowerCase();
  const allText = `${reasonsText} ${specialtiesText} ${companyName}`;

  if (cargoProd.includes('cemento') || cargoProd.includes('cement')) {
    if (allText.includes('cement') || allText.includes('cemento') || allText.includes('pneumatic') || allText.includes('neumatico')) {
      score += 8;
    } else if (allText.includes('bulk') || allText.includes('granel')) {
      score += 4;
    }
  } else if (cargoProd) {
    if (allText.includes(cargoProd)) {
      score += 8;
    } else if (allText.includes('bulk') || allText.includes('general')) {
      score += 4;
    }
  } else {
    score += 4;
  }

  if (owner.is_favorite) score += 4;
  if (owner.in_portfolio || owner.is_contact) score += 3;

  return Math.max(0, Math.min(15, Math.round(score)));
}

/**
 * Recalcula el orden de los armadores cuando hay una carga activa con Q > 0.
 * Combina:
 *   - Ajuste de DWT (0–45 pts)
 *   - Distancia AIS al POL (0–40 pts)
 *   - Especialidad / Cartera (0–15 pts)
 * Y sincroniza la flota sugerida de cada armador poniendo al mejor buque primero.
 */
export function rankBrokerShipowners(shipowners = [], options = {}) {
  if (!Array.isArray(shipowners) || shipowners.length === 0) return [];

  const Q = Number(options.cargoQtyMt ?? options.quantity_mt ?? options.quantity ?? 0);
  if (!Q || Q <= 0) return shipowners;

  const minDwt = options.minDwt != null ? Number(options.minDwt) : Math.round(Q * 1.05);
  const maxDwt = options.maxDwt != null ? Number(options.maxDwt) : Math.round(Q * 1.80);
  const idealDwt = options.idealDwt != null ? Number(options.idealDwt) : Math.round(Q * 1.15);

  const ranked = shipowners.map((owner) => {
    const rawSamples = Array.isArray(owner.sample_vessels) ? owner.sample_vessels : [];
    const aisV = owner.ais_nearest_vessel;

    // Filtrar y ordenar la flota sugerida del armador
    const filteredFleet = filterAndRankSuggestedFleet(
      [...(aisV ? [aisV] : []), ...rawSamples],
      {
        cargoQtyMt: Q,
        minDwt,
        maxDwt,
        idealDwt,
      }
    );

    const bestVessel = filteredFleet[0] || null;

    const effectiveDwt = bestVessel ? bestVessel.dwt : (owner.matching_dwt_min || owner.dwt || 0);
    const effectiveDist = bestVessel?.distance_nm ?? aisV?.distance_nm ?? owner.distance_nm;

    const dwtScore = calculateDwtScore(effectiveDwt, { cargoQtyMt: Q, minDwt, maxDwt, idealDwt });
    const aisScore = calculateAisDistanceScore(effectiveDist);
    const specialtyScore = calculateSpecialtyScore(owner, options);

    const totalScore = Math.min(100, Math.round(dwtScore + aisScore + specialtyScore));
    const updatedAisVessel = bestVessel?.has_ais ? bestVessel : (aisV || bestVessel);

    return {
      ...owner,
      match_score: totalScore,
      score_breakdown: {
        dwtScore,
        aisScore,
        specialtyScore,
        totalScore,
      },
      selectable_vessels: filteredFleet,
      sample_vessels: filteredFleet,
      ais_nearest_vessel: updatedAisVessel,
    };
  });

  ranked.sort((a, b) => (b.match_score || 0) - (a.match_score || 0));

  return ranked;
}

export default {
  FREQUENT_PORT_COUNTRIES,
  resolvePortCountryIso,
  filterAndRankSuggestedFleet,
  calculateDwtScore,
  calculateAisDistanceScore,
  calculateSpecialtyScore,
  rankBrokerShipowners,
};
