/**
 * src/utils/diagnostic360Engine.mjs
 * Motor puro de cálculo y generación del modelo de Diagnóstico 360° para la Calculadora de Viajes.
 * Unifica en una sola pantalla consolidada:
 *  1. Radiografía técnica y económica del viaje
 *  2. Riesgos portuarios y meteorológicos reales
 *  3. Motor de recomendaciones accionables con salto a los módulos 1-10 del Modo Técnico.
 *
 * Mantiene confidencialidad estricta según el rol (OWN, BRK, CHR):
 *  - OWN y BRK: Acceso a TCE Diario ($/día) y % de Comisión.
 *  - CHR: OMITIR estrictamente TCE Diario y % de Comisión.
 *
 * 100% Tema Claro Oficial SeaCharter (cero fondos oscuros bg-slate-800/900/950).
 */

/**
 * Parsea de forma segura magnitudes físicas (calados, eslora, manga, distancias NM, DWT, velocidad, consumos, días).
 * NUNCA aplica multiplicadores de millones/miles (k/M) y descarta unidades textuales (m, MT, NM, kn, días, etc.).
 *
 * @param {any} raw - Valor a parsear
 * @returns {number} Valor numérico
 */
export function parseLocaleNumber(raw) {
  if (raw == null) return 0;
  if (typeof raw === 'number') return Number.isFinite(raw) ? raw : 0;
  let str = String(raw).trim();
  if (!str) return 0;

  // Eliminar unidades físicas comunes (m, mt, nm, kn, dias, días, d, tm, t, etc.)
  str = str.replace(/\b(?:mts?|metros?|meters?|m|mt|tms?|tm|tons?|tn|nm|mn|millas?|kn|nudos?|knots?|d[ií]as?|days?|d|hrs?|horas?|hours?|h)\b/gi, '').trim();

  // Eliminar cualquier carácter que no sea dígito, punto, coma o signo menos
  str = str.replace(/[^0-9.,-]/g, '').trim();
  if (!str) return 0;

  const isNegative = str.startsWith('-');
  str = str.replace(/-/g, '');

  const hasComma = str.includes(',');
  const hasDot = str.includes('.');

  if (hasComma && hasDot) {
    const lastComma = str.lastIndexOf(',');
    const lastDot = str.lastIndexOf('.');
    if (lastComma > lastDot) {
      str = str.replace(/\./g, '').replace(',', '.');
    } else {
      str = str.replace(/,/g, '');
    }
  } else if (hasComma) {
    if (/,\d{3}(?:,\d{3})*$/.test(str) && !/,\d{1,2}$/.test(str)) {
      str = str.replace(/,/g, '');
    } else {
      str = str.replace(',', '.');
    }
  } else if (hasDot) {
    if (/^\d{1,3}\.\d{3}$/.test(str) || /\.\d{3}\.\d{3}/.test(str)) {
      str = str.replace(/\./g, '');
    }
  }

  const val = parseFloat(str);
  const result = Number.isFinite(val) ? (isNegative ? -val : val) : 0;
  return result;
}

/**
 * Parsea de forma segura cadenas monetarias y números con formatos de distintas configuraciones regionales
 * (ej. "$78,450" -> 78450, "78,450.50" -> 78450.5, "78.450" -> 78450, "78.450,50" -> 78450.5, "$78.4k" -> 78400).
 *
 * @param {any} raw - Valor a parsear
 * @returns {number} Valor numérico
 */
export function parseLocaleCurrency(raw) {
  if (raw == null) return 0;
  if (typeof raw === 'number') return Number.isFinite(raw) ? raw : 0;
  let str = String(raw).trim();
  if (!str) return 0;

  // Descartar unidades físicas si se pasaran por error a parseLocaleCurrency
  str = str.replace(/\b(?:mts?|metros?|meters?|nm|mn|kn|nudos?|d[ií]as?|days?)\b/gi, '').trim();

  let multiplier = 1;
  const kMatch = str.match(/([0-9]+(?:[.,][0-9]+)?)\s*k\b/i);
  const mMatch = str.match(/\$([0-9]+(?:[.,][0-9]+)?)\s*[mM]\b/) || str.match(/([0-9]+(?:[.,][0-9]+)?)\s*(?:M|MM)\b/);

  if (kMatch) {
    multiplier = 1000;
    str = kMatch[1];
  } else if (mMatch) {
    multiplier = 1000000;
    str = mMatch[1];
  } else {
    str = str.replace(/[^0-9.,-]/g, '');
  }

  if (!str) return 0;

  const isNegative = str.startsWith('-');
  str = str.replace(/-/g, '');

  const hasComma = str.includes(',');
  const hasDot = str.includes('.');

  if (hasComma && hasDot) {
    const lastComma = str.lastIndexOf(',');
    const lastDot = str.lastIndexOf('.');
    if (lastComma > lastDot) {
      // ej: "78.450,50" -> punto es miles, coma es decimal
      str = str.replace(/\./g, '').replace(',', '.');
    } else {
      // ej: "78,450.50" -> coma es miles, punto es decimal
      str = str.replace(/,/g, '');
    }
  } else if (hasComma) {
    // Solo comas
    if (/,\d{3}(?:,\d{3})*$/.test(str) && !/,\d{1,2}$/.test(str)) {
      str = str.replace(/,/g, '');
    } else if (/,\d{1,2}$/.test(str) && !/,\d{3},/.test(str)) {
      str = str.replace(',', '.');
    } else {
      str = str.replace(/,/g, '');
    }
  } else if (hasDot) {
    // Solo puntos
    // Si tiene formato de miles con punto: e.g. "78.450" o "1.200.000"
    if (multiplier === 1 && (/^\d{1,3}\.\d{3}$/.test(str) || /\.\d{3}\.\d{3}/.test(str))) {
      str = str.replace(/\./g, '');
    }
  }

  const val = parseFloat(str) * multiplier;
  const result = Number.isFinite(val) ? (isNegative ? -val : val) : 0;
  return result;
}

/**
 * Normaliza el rol activo a 'OWN', 'BRK' o 'CHR'.
 */
export function normalizeDiagnosticRole(role) {
  const r = String(role || '').trim().toUpperCase();
  if (r === 'CHARTERER' || r === 'CHR' || r === 'SHIPPER' || r === 'CARGADOR' || r === 'FLETADOR') {
    return 'CHR';
  }
  if (r === 'BROKER' || r === 'BRK') {
    return 'BRK';
  }
  return 'OWN';
}

/**
 * Función pura que construye el modelo estructurado del Diagnóstico 360°.
 *
 * @param {Object} snapshot - Instantánea del estado del cálculo y puertos
 * @param {string} rawRole - Rol activo ('OWN', 'CHR', 'BRK', 'owner', etc.)
 * @returns {Object} Modelo estructurado para la UI
 */
export function buildDiagnostic360(snapshot = {}, rawRole = 'OWN') {
  const role = normalizeDiagnosticRole(rawRole);
  const showOwnerBrokerFinancials = (role === 'BRK' || role === 'OWN');

  // Valores numéricos normalizados (magnitudes físicas con parseLocaleNumber)
  const dwt = Math.max(0, parseLocaleNumber(snapshot.dwt));
  const draft = Math.max(0, parseLocaleNumber(snapshot.draft));
  const cargoQty = Math.max(0, parseLocaleNumber(snapshot.cargoQty));
  const loadRate = Math.max(0, parseLocaleNumber(snapshot.loadRate));
  const dischargeRate = Math.max(0, parseLocaleNumber(snapshot.dischargeRate));

  const distanceLaden = Math.max(0, parseLocaleNumber(snapshot.distanceLaden));
  const distanceBallast = Math.max(0, parseLocaleNumber(snapshot.distanceBallast != null ? snapshot.distanceBallast : snapshot.ballastDistance));
  const distanceTotal = Math.max(0, parseLocaleNumber(snapshot.distanceTotal) || (distanceLaden + distanceBallast));

  const seaDays = Math.max(0, parseLocaleNumber(snapshot.seaDays));
  const portDays = Math.max(0, parseLocaleNumber(snapshot.portDays));
  const totalDays = Math.max(0, parseLocaleNumber(snapshot.totalDays) || (seaDays + portDays));

  const speed = Math.max(0, parseLocaleNumber(snapshot.speed) || 12);
  const consSea = Math.max(0, parseLocaleNumber(snapshot.consSea));
  const consPort = Math.max(0, parseLocaleNumber(snapshot.consPort));
  const bunkerTotal = Math.max(0, parseLocaleCurrency(snapshot.bunkerTotal != null ? snapshot.bunkerTotal : snapshot.bunkerCostTotal));
  const opexDaily = Math.max(0, parseLocaleCurrency(snapshot.opexDaily));
  const opexTotal = Math.max(0, parseLocaleCurrency(snapshot.opexTotal) || (opexDaily * totalDays));
  const pdaTotal = Math.max(0, parseLocaleCurrency(snapshot.pdaTotal));

  const breakEven = Math.max(0, parseLocaleCurrency(snapshot.breakEven));
  const freightOwner = Math.max(0, parseLocaleCurrency(snapshot.freightOwner));
  const freightCharterer = Math.max(0, parseLocaleCurrency(snapshot.freightCharterer != null ? snapshot.freightCharterer : snapshot.freightSell));
  const spread = Math.abs(freightOwner - freightCharterer);

  const tceDaily = Math.max(0, parseLocaleCurrency(snapshot.tceDaily != null ? snapshot.tceDaily : snapshot.tce));
  const commissionPct = Math.max(0, parseLocaleCurrency(snapshot.commissionPct != null ? snapshot.commissionPct : snapshot.commission));

  // Análisis de restricciones de calado con parseLocaleNumber
  const polMaxDraft = snapshot.polMaxDraft != null && snapshot.polMaxDraft !== '' ? parseLocaleNumber(snapshot.polMaxDraft) : null;
  const podMaxDraft = snapshot.podMaxDraft != null && snapshot.podMaxDraft !== '' ? parseLocaleNumber(snapshot.podMaxDraft) : null;
  const polDraftMargin = snapshot.polDraftMargin != null && snapshot.polDraftMargin !== ''
    ? parseLocaleNumber(snapshot.polDraftMargin)
    : (polMaxDraft != null && draft > 0 ? Number((polMaxDraft - draft).toFixed(2)) : null);
  const podDraftMargin = snapshot.podDraftMargin != null && snapshot.podDraftMargin !== ''
    ? parseLocaleNumber(snapshot.podDraftMargin)
    : (podMaxDraft != null && draft > 0 ? Number((podMaxDraft - draft).toFixed(2)) : null);

  const hasDraftIncompatibility = Boolean(
    snapshot.draftCompatible === false ||
    (draft > 0 && polMaxDraft != null && polMaxDraft > 0 && draft > polMaxDraft) ||
    (draft > 0 && podMaxDraft != null && podMaxDraft > 0 && draft > podMaxDraft) ||
    (polDraftMargin != null && polDraftMargin < 0) ||
    (podDraftMargin != null && podDraftMargin < 0)
  );

  // Sanitización y deduplicación de restricciones portuarias
  const sanitizeRestrictions = (list) => {
    const raw = Array.isArray(list) ? list : (list ? [String(list)] : []);
    const clean = [];
    const IGNORED = ['VERIFIED', 'AI_AUDITED', 'MANUAL_OVERRIDE', 'ESTIMATED', 'OPERATIVO OK', 'OPERATIVO', 'OK', 'PENDIENTE'];
    raw.forEach((r) => {
      const trimmed = String(r || '').trim();
      if (!trimmed) return;
      if (IGNORED.some(b => trimmed.toUpperCase() === b || trimmed.toUpperCase().startsWith('VERIFIED') || trimmed.toUpperCase() === 'OK')) return;

      // Deduplicar agua dulce: preferir versión con densidad específica si existe
      if (/agua dulce|salobre/i.test(trimmed)) {
        const existingIdx = clean.findIndex(item => /agua dulce|salobre/i.test(item));
        if (existingIdx !== -1) {
          if (/\d/.test(trimmed) && !/\d/.test(clean[existingIdx])) {
            clean[existingIdx] = trimmed;
          }
          return;
        }
      }
      if (/sin nav(egaci[oó]n)? nocturna/i.test(trimmed)) {
        if (clean.some(item => /sin nav(egaci[oó]n)? nocturna/i.test(item))) return;
      }
      if (/ventana de marea/i.test(trimmed)) {
        if (clean.some(item => /ventana de marea/i.test(item))) return;
      }
      if (!clean.includes(trimmed)) clean.push(trimmed);
    });
    return clean;
  };

  const polRestrictions = sanitizeRestrictions(snapshot.polRestrictions);
  const podRestrictions = sanitizeRestrictions(snapshot.podRestrictions);
  const allRestrictions = [...polRestrictions, ...podRestrictions];

  const hasNightNavRestriction = allRestrictions.some(r => /sin nav(egaci[oó]n)? nocturna|nocturn|no night nav/i.test(String(r)));
  const hasTightDraftMargin = Boolean((polDraftMargin != null && polDraftMargin >= 0 && polDraftMargin < 0.5) || (podDraftMargin != null && podDraftMargin >= 0 && podDraftMargin < 0.5));

  // Análisis de Meteorología
  const weatherAlerts = Array.isArray(snapshot.weatherAlerts) ? [...snapshot.weatherAlerts] : [];
  const weatherSummary = String(snapshot.weatherSummary || '').trim();
  const hasWeatherAlert = Boolean(
    snapshot.isWeatherAlert ||
    weatherAlerts.length > 0 ||
    /alerta|temporal|fuerte marejada|chavirage|severe|storm/i.test(weatherSummary)
  );

  // Reglas deterministas de recomendaciones accionables
  const recommendations = [];

  // Regla 1: Flete vs Break-Even
  // En rol OWN/BRK evaluamos flete propuesto por fletador (o flete de venta activo).
  // Si está por debajo de break-even, es CRÍTICO.
  const proposedRefFreight = freightCharterer > 0 ? freightCharterer : (freightOwner > 0 ? freightOwner : 0);
  const isBelowBreakEven = Boolean(breakEven > 0 && proposedRefFreight > 0 && proposedRefFreight < breakEven);

  if (isBelowBreakEven) {
    const deficit = (breakEven - proposedRefFreight).toFixed(2);
    if (role === 'CHR') {
      recommendations.push({
        severity: 'critico',
        tag: 'CRÍTICO',
        title: 'Flete objetivo por debajo del coste Break-Even',
        detail: `Tu flete propuesto ($${proposedRefFreight.toFixed(2)}/MT) genera un déficit de -$${deficit}/MT frente al break-even estimado del buque ($${breakEven.toFixed(2)}/MT). Riesgo alto de que el armador rechace la oferta o no cumpla el servicio.`,
        targetModule: 7,
        actionLabel: 'Ajustar Mód. 7 →'
      });
    } else {
      recommendations.push({
        severity: 'critico',
        tag: 'CRÍTICO',
        title: 'Flete propuesto por debajo del Break-Even',
        detail: `El flete propuesto ($${proposedRefFreight.toFixed(2)}/MT) genera un déficit directo de -$${deficit}/MT frente al break-even ($${breakEven.toFixed(2)}/MT). Flete mínimo sugerido para no perder dinero: $${breakEven.toFixed(2)}/MT.`,
        targetModule: 7,
        actionLabel: 'Ajustar Mód. 7 →'
      });
    }
  }

  // Regla 5a: Calado Incompatible
  if (hasDraftIncompatibility) {
    recommendations.push({
      severity: 'critico',
      tag: 'CALADO',
      title: 'Calado operativo incompatible con puerto',
      detail: `El calado del buque (${draft.toFixed(2)} m) supera el límite máximo permitido en puerto (POL: ${polMaxDraft ? polMaxDraft.toFixed(2) + 'm' : 'N/D'} | POD: ${podMaxDraft ? podMaxDraft.toFixed(2) + 'm' : 'N/D'}). Corregir en Módulo 1 o recortar carga en Módulo 2.`,
      targetModule: 1,
      actionLabel: 'Editar Mód. 1 →'
    });
  }

  // Regla 2: Brecha Armador ↔ Fletador
  if (freightOwner > 0 && freightCharterer > 0 && freightOwner >= breakEven && freightCharterer >= breakEven) {
    if (freightCharterer >= freightOwner) {
      // TARGET IGUALA O SUPERA OFERTA ARMADOR -> CIERRE INMEDIATO
      recommendations.push({
        severity: 'info',
        tag: 'CIERRE INMEDIATO',
        title: 'Target del fletador iguala o supera la oferta del armador',
        detail: `El flete propuesto por el fletador ($${freightCharterer.toFixed(2)}/MT) cubre completamente la oferta del armador ($${freightOwner.toFixed(2)}/MT) con margen positivo de $${(freightCharterer - freightOwner).toFixed(2)}/MT. Operación en zona de cierre inmediato.`,
        targetModule: 10,
        actionLabel: 'Simular Mód. 10 →'
      });
    } else {
      // freightOwner > freightCharterer
      if (spread <= 2.00) {
        const splitRate = ((freightOwner + freightCharterer) / 2).toFixed(2);
        recommendations.push({
          severity: 'info',
          tag: 'ZONA DE CIERRE',
          title: 'Brecha estrecha en zona de cierre directo (≤ $2.00/MT)',
          detail: `La brecha entre armador ($${freightOwner.toFixed(2)}/MT) y fletador ($${freightCharterer.toFixed(2)}/MT) es de solo $${spread.toFixed(2)}/MT. Se recomienda proponer punto medio (split) en $${splitRate}/MT para firmar el fixture.`,
          targetModule: 10,
          actionLabel: 'Simular Mód. 10 →'
        });
      } else {
        recommendations.push({
          severity: 'atencion',
          tag: 'BRECHA AMPLIA',
          title: 'Brecha comercial amplia entre oferta y demanda (> $2.00/MT)',
          detail: `La diferencia entre armador ($${freightOwner.toFixed(2)}/MT) y fletador ($${freightCharterer.toFixed(2)}/MT) es de $${spread.toFixed(2)}/MT. Para no perder la operación, negociar ritmos de carga/descarga o términos de laytime en el simulador.`,
          targetModule: 10,
          actionLabel: 'Simular Mód. 10 →'
        });
      }
    }
  }

  // Regla 3: Lastre en 0 NM
  if (distanceBallast === 0 && distanceLaden > 0) {
    recommendations.push({
      severity: 'atencion',
      tag: 'LASTRE',
      title: 'Distancia en lastre en 0 NM',
      detail: 'El viaje asume entrega directa en puerto de carga (0 NM de lastre). Confirmar la posición real del buque para no infravalorar el coste de reposicionamiento.',
      targetModule: 1,
      actionLabel: 'Editar Mód. 1 →'
    });
  }

  // Regla 4: Coherencia Buque–Ruta
  const vesselTypeStr = String(snapshot.vesselType || '').toLowerCase();
  const isSmallVessel = (dwt > 0 && dwt < 15000) || /mini[- ]?bulker|coaster/i.test(vesselTypeStr);
  const isLongVoyage = distanceTotal > 3500 || distanceLaden > 3500;

  if (isSmallVessel && isLongVoyage) {
    recommendations.push({
      severity: 'atencion',
      tag: 'BUQUE',
      title: 'Buque pequeño asignado a ruta oceánica larga',
      detail: `Buque de porte reducido (${dwt > 0 ? dwt.toLocaleString('en-US') + ' MT DWT' : 'Mini-Bulker'}) realizando una travesía de ${distanceTotal.toLocaleString('en-US')} NM (> 3,500 NM). Alto coste de combustible por tonelada; valorar porte superior o blindar cláusula BAF.`,
      targetModule: 2,
      actionLabel: 'Revisar Mód. 2 →'
    });
  }

  // Regla 5b: Restricciones Portuarias Operativas (Sin nav. nocturna o margen < 0.5m)
  if (hasNightNavRestriction || hasTightDraftMargin) {
    const reason = hasNightNavRestriction
      ? 'Restricción "Sin navegación nocturna" detectada'
      : 'Margen de calado bajo (< 0.5 m)';
    recommendations.push({
      severity: 'atencion',
      tag: 'PUERTO',
      title: 'Restricción operativa portuaria (Espera potencial 12-24h)',
      detail: `${reason}. Puede provocar retrasos de practicaje o atraque condicionado a marea. Revisar márgenes de tiempo en Módulo 4 y cláusula WIBON en Módulo 1.`,
      targetModule: 4,
      actionLabel: 'Ajustar Mód. 4 →'
    });
  }

  // Regla 5c: Alerta Meteorológica
  if (hasWeatherAlert) {
    recommendations.push({
      severity: 'atencion',
      tag: 'METEO',
      title: 'Aviso meteorológico activo en travesía (Open-Meteo)',
      detail: `${weatherSummary || 'Oleaje o vientos desfavorables detectados en derrota'}. Prever margen de contingencia en días de mar y sobreconsumo de búnker.`,
      targetModule: 4,
      actionLabel: 'Ajustar Mód. 4 →'
    });
  }

  // Si no hay alertas, añadir confirmación de operación equilibrada
  if (recommendations.length === 0) {
    recommendations.push({
      severity: 'info',
      tag: 'ÓPTIMO',
      title: 'Operación consistente y lista para cotizar',
      detail: 'Los parámetros técnicos, náuticos y financieros son equilibrados. No se detectan déficits de flete, restricciones críticas de calado ni alertas operativas.',
      targetModule: 6,
      actionLabel: 'Ver Resumen Mód. 6 →'
    });
  }

  // Determinación del Veredicto Global
  let verdictStatus = 'ok';
  let verdictTitle = 'OPERACIÓN CONSISTENTE · LISTA PARA OFERTAR';
  let verdictColor = 'emerald';

  const hasCritical = isBelowBreakEven || hasDraftIncompatibility;
  const hasAttention = recommendations.some(r => r.severity === 'atencion') ||
    (distanceBallast === 0 && distanceLaden > 0) ||
    hasNightNavRestriction ||
    hasTightDraftMargin ||
    (freightOwner > 0 && freightCharterer > 0 && freightOwner > freightCharterer && spread > 2.00) ||
    (isSmallVessel && isLongVoyage);

  if (hasCritical) {
    verdictStatus = 'critico';
    verdictTitle = 'RIESGO DE PÉRDIDA · CORREGIR ANTES DE OFERTAR';
    verdictColor = 'rose';
  } else if (hasAttention) {
    verdictStatus = 'atencion';
    verdictTitle = 'REVISAR ANTES DE OFERTAR';
    verdictColor = 'amber';
  }

  // Subtítulo de cabecera
  const vesselDisplay = snapshot.vesselType || (dwt > 0 ? `${dwt.toLocaleString('en-US')} MT DWT` : 'Buque estándar');
  const dwtDisplay = dwt > 0 ? `${dwt.toLocaleString('en-US')} MT DWT` : 'DWT N/D';
  const polDisplay = snapshot.pol || 'POL';
  const podDisplay = snapshot.pod || 'POD';
  const roleLabelMap = { OWN: 'Armador (OWN)', BRK: 'Broker (BRK)', CHR: 'Fletador / Cargador (CHR)' };
  const roleDisplay = roleLabelMap[role] || role;
  const headerSubtitle = `${vesselDisplay} (${dwtDisplay}) · ${polDisplay} ➔ ${podDisplay} · ${distanceTotal.toLocaleString('en-US')} NM · Rol: ${roleDisplay}`;

  // Cálculos financieros específicos para CHR
  const estimatedTotalFreightCost = freightCharterer > 0 ? freightCharterer * cargoQty : (freightOwner > 0 ? freightOwner * cargoQty : 0);
  const potentialSavingsUsd = (freightOwner > freightCharterer && freightCharterer > 0 && cargoQty > 0)
    ? (freightOwner - freightCharterer) * cargoQty
    : 0;

  // Construcción del modelo de datos para la vista
  const model = {
    role,
    showOwnerBrokerFinancials,
    verdict: {
      status: verdictStatus,
      title: verdictTitle,
      subtitle: headerSubtitle,
      color: verdictColor
    },
    kpis: {
      vesselCargo: {
        title: 'BUQUE Y CARGA',
        vesselName: snapshot.vesselName || 'TBN',
        vesselType: snapshot.vesselType || 'Buque estándar',
        dwt,
        draft,
        cargoQty,
        cargoType: snapshot.cargoType || 'Carga general',
        loadRate,
        dischargeRate
      },
      routingTimes: {
        title: 'DERROTA Y TIEMPOS',
        pol: polDisplay,
        pod: podDisplay,
        distanceLaden,
        distanceBallast,
        distanceTotal,
        hasZeroBallastAlert: distanceBallast === 0 && distanceLaden > 0,
        seaDays,
        portDays,
        totalDays
      },
      consumptionsCosts: {
        title: 'CONSUMOS Y COSTES',
        speed,
        consSea,
        consPort,
        bunkerTotal,
        totalDays
      },
      financials: {
        title: role === 'CHR' ? 'POSICIÓN DE FLETE Y COSTE' : 'FLETES, BREAK-EVEN Y RENTABILIDAD',
        breakEven,
        freightOwner,
        freightCharterer,
        isChartererBelowBreakEven: Boolean(breakEven > 0 && freightCharterer > 0 && freightCharterer < breakEven),
        spread
      }
    },
    recommendations,
    portWeatherIssues: {
      pol: {
        name: polDisplay,
        maxDraft: polMaxDraft,
        effectiveDraft: polMaxDraft,
        draftMargin: polDraftMargin,
        isDraftCritical: Boolean(polMaxDraft != null && draft > 0 && draft > polMaxDraft),
        statusBadge: hasDraftIncompatibility && draft > (polMaxDraft || 999)
          ? 'CALADO CRÍTICO'
          : (hasNightNavRestriction ? 'Sin nav. nocturna' : 'OPERATIVO OK'),
        restrictions: polRestrictions
      },
      pod: {
        name: podDisplay,
        maxDraft: podMaxDraft,
        effectiveDraft: podMaxDraft,
        draftMargin: podDraftMargin,
        isDraftCritical: Boolean(podMaxDraft != null && draft > 0 && draft > podMaxDraft),
        statusBadge: hasDraftIncompatibility && draft > (podMaxDraft || 999)
          ? 'CALADO CRÍTICO'
          : 'OPERATIVO OK',
        restrictions: podRestrictions
      },
      weather: {
        summary: weatherSummary || (hasWeatherAlert ? 'Aviso de viento/olas activo' : 'Condiciones normales de navegación en ruta'),
        isAlert: hasWeatherAlert,
        alerts: weatherAlerts
      }
    }
  };

  // CONTROL ESTRICTO DE CONFIDENCIALIDAD POR ROL
  if (showOwnerBrokerFinancials) {
    model.kpis.consumptionsCosts.opexDaily = opexDaily;
    model.kpis.consumptionsCosts.opexTotal = opexTotal;
    model.kpis.consumptionsCosts.pdaTotal = pdaTotal;
    model.kpis.financials.tceDaily = tceDaily;
    model.kpis.financials.commissionPct = commissionPct;
  } else {
    // CHR: OMITIR estrictamente TCE Diario y % de Comisión
    delete model.kpis.financials.tceDaily;
    delete model.kpis.financials.commissionPct;
    delete model.kpis.consumptionsCosts.opexDaily;
    delete model.kpis.consumptionsCosts.opexTotal;
    delete model.kpis.consumptionsCosts.pdaTotal;

    // Métricas alternativas para fletador
    model.kpis.financials.breakEvenReference = breakEven;
    model.kpis.financials.estimatedTotalFreightCost = estimatedTotalFreightCost;
    model.kpis.financials.potentialSavingsUsd = potentialSavingsUsd;
    model.kpis.consumptionsCosts.operationalExposure = 'Activa según ritmos y estadía';
  }

  return model;
}

/**
 * Formatea cantidades numéricas con separadores de miles.
 */
function formatNum(val, decimals = 0) {
  const n = Number(val);
  if (!Number.isFinite(n)) return '0';
  return n.toLocaleString('en-US', {
    minimumFractionDigits: decimals,
    maximumFractionDigits: decimals
  });
}

/**
 * Formatea importes monetarios USD.
 */
function formatUsd(val, decimals = 0) {
  const n = Number(val);
  if (!Number.isFinite(n)) return '$0';
  return '$' + n.toLocaleString('en-US', {
    minimumFractionDigits: decimals,
    maximumFractionDigits: decimals
  });
}

/**
 * Genera el HTML 100% Tema Claro oficial para la vista Diagnóstico 360°.
 *
 * @param {Object} model - Modelo producido por buildDiagnostic360
 * @returns {string} HTML seguro y estilizado en tema claro
 */
export function renderDiagnostic360Html(model) {
  if (!model || !model.verdict) return '';

  const { verdict, kpis, recommendations, portWeatherIssues, showOwnerBrokerFinancials } = model;

  // Estilos de cabecera según veredicto
  let headerBgClass = 'bg-emerald-50 border-emerald-200';
  let dotClass = 'bg-emerald-500 shadow-[0_0_8px_rgba(16,185,129,0.5)]';
  let verdictTextClass = 'text-emerald-800';

  if (verdict.status === 'critico') {
    headerBgClass = 'bg-rose-50 border-rose-200';
    dotClass = 'bg-rose-500 shadow-[0_0_8px_rgba(244,63,94,0.5)]';
    verdictTextClass = 'text-rose-800';
  } else if (verdict.status === 'atencion') {
    headerBgClass = 'bg-amber-50 border-amber-200';
    dotClass = 'bg-amber-500 shadow-[0_0_8px_rgba(245,158,11,0.5)]';
    verdictTextClass = 'text-amber-800';
  }

  // Flete Charterer badge color
  const chartererRateColorClass = kpis.financials.isChartererBelowBreakEven
    ? 'text-rose-600'
    : 'text-emerald-700';

  // Badges de recomendaciones
  const renderRecItem = (rec) => {
    let badgeBg = 'bg-sky-50 text-sky-700 border-sky-200';
    let cardBorder = 'border-slate-200 bg-white';

    if (rec.severity === 'critico') {
      badgeBg = 'bg-rose-50 text-rose-700 border-rose-200';
      cardBorder = 'border-rose-200 bg-rose-50/40';
    } else if (rec.severity === 'atencion') {
      badgeBg = 'bg-amber-50 text-amber-800 border-amber-200';
      cardBorder = 'border-amber-200 bg-amber-50/40';
    }

    return `
      <div class="p-3.5 rounded-xl border ${cardBorder} flex flex-col sm:flex-row sm:items-center justify-between gap-3 shadow-xs">
        <div class="flex-1 min-w-0">
          <div class="flex items-center gap-2 mb-1">
            <span class="px-2 py-0.5 rounded-md text-[10px] font-extrabold uppercase tracking-wide border ${badgeBg}">${rec.tag}</span>
            <strong class="text-xs sm:text-sm font-extrabold text-slate-900">${rec.title}</strong>
          </div>
          <p class="text-xs text-slate-600 leading-relaxed">${rec.detail}</p>
        </div>
        <button type="button" onclick="window.jumpToTechnicalModule ? window.jumpToTechnicalModule(${rec.targetModule}) : null" class="shrink-0 px-3.5 py-2 rounded-lg bg-white hover:bg-slate-50 text-sky-900 border border-slate-300 text-xs font-bold transition shadow-xs flex items-center justify-center gap-1.5 cursor-pointer hover:border-sky-400">
          <span>${rec.actionLabel}</span>
        </button>
      </div>
    `;
  };

  // Bloque 1: Cabecera
  const block1Header = `
    <div class="border p-5 rounded-2xl shadow-sm ${headerBgClass}">
      <div class="flex flex-col gap-4 lg:flex-row lg:items-center lg:justify-between">
        <div>
          <div class="flex items-center gap-2.5">
            <span class="w-3.5 h-3.5 rounded-full ${dotClass}"></span>
            <h3 class="font-black text-lg sm:text-xl tracking-tight text-slate-900">
              DIAGNÓSTICO 360° · <span class="${verdictTextClass}">${verdict.title}</span>
            </h3>
          </div>
          <p class="mt-1 text-slate-600 text-xs sm:text-sm font-medium ml-6">
            ${verdict.subtitle}
          </p>
        </div>
        <div class="flex flex-wrap items-center gap-2 sm:shrink-0">
          <button type="button" id="btn-diag360-export" onclick="window.exportDiagnostic360 ? window.exportDiagnostic360() : window.print()" class="px-3.5 py-2 rounded-xl bg-white hover:bg-slate-50 text-slate-700 border border-slate-300 text-xs font-bold transition shadow-xs flex items-center gap-1.5 cursor-pointer">
            <i class="fa-solid fa-print text-rose-600"></i>
            <span>Exportar Ficha 360°</span>
          </button>
          <button type="button" id="btn-diag360-dss" onclick="window.switchTab ? window.switchTab('decisiones') : null" class="px-3.5 py-2 rounded-xl bg-white hover:bg-slate-50 text-sky-900 border border-slate-300 text-xs font-bold transition shadow-xs flex items-center gap-1.5 cursor-pointer">
            <i class="fa-solid fa-brain text-teal-700"></i>
            <span>Abrir Simulador DSS</span>
          </button>
        </div>
      </div>
    </div>
  `;

  // Limpieza de etiqueta de mercancía (evitar paréntesis con números como "(10)")
  const rawCargoType = String(kpis.vesselCargo.cargoType || '').trim();
  const cleanCargoType = (!rawCargoType || /^\d+$/.test(rawCargoType)) ? '' : rawCargoType;
  const cargoTypeBadge = cleanCargoType ? ` <span class="text-[11px] text-slate-500 font-normal">(${cleanCargoType})</span>` : '';

  // Bloque 2: 4 Tarjetas KPI en fila (con ancho y padding explícito para no recortar)
  // Tarjeta 1: BUQUE Y CARGA
  const kpiVesselCard = `
    <div class="bg-white border border-slate-200 rounded-2xl p-4 md:p-5 min-w-0 overflow-hidden shadow-sm flex flex-col justify-between">
      <div>
        <h4 class="text-xs text-sky-900 font-extrabold uppercase tracking-wider mb-3 flex items-center gap-1.5">
          <i class="fa-solid fa-ship text-sky-700"></i> BUQUE Y CARGA
        </h4>
        <div class="space-y-2 text-xs text-slate-600">
          <div class="flex items-baseline justify-between gap-2 min-w-0">
            <span class="shrink-0 text-slate-600 font-medium">Buque:</span>
            <span class="truncate text-right min-w-0" title="${kpis.vesselCargo.vesselName} (${kpis.vesselCargo.vesselType})">
              <strong class="text-slate-900 font-bold">${kpis.vesselCargo.vesselName}</strong>
              <span class="text-[11px] text-slate-500">(${kpis.vesselCargo.vesselType})</span>
            </span>
          </div>
          <div class="flex items-baseline justify-between gap-2 min-w-0">
            <span class="truncate">DWT / Calado:</span>
            <strong class="text-slate-900 font-bold shrink-0 tabular-nums whitespace-nowrap">${formatNum(kpis.vesselCargo.dwt)} MT · ${kpis.vesselCargo.draft.toFixed(2)} m</strong>
          </div>
          <div class="flex items-baseline justify-between gap-2 min-w-0">
            <span class="truncate">Carga:</span>
            <span class="shrink-0 text-right"><strong class="text-slate-900 font-bold tabular-nums whitespace-nowrap">${formatNum(kpis.vesselCargo.cargoQty)} MT</strong>${cargoTypeBadge}</span>
          </div>
          <div class="flex items-baseline justify-between gap-2 min-w-0">
            <span class="truncate">Ritmos C/D:</span>
            <strong class="text-slate-900 font-bold shrink-0 tabular-nums whitespace-nowrap">${formatNum(kpis.vesselCargo.loadRate)} / ${formatNum(kpis.vesselCargo.dischargeRate)} MT/d</strong>
          </div>
        </div>
      </div>
    </div>
  `;

  // Tarjeta 2: DERROTA Y TIEMPOS
  const ballastPill = kpis.routingTimes.hasZeroBallastAlert
    ? `<span class="ml-1.5 px-1.5 py-0.5 rounded bg-amber-50 text-amber-700 border border-amber-200 text-[10px] font-bold">Revisar</span>`
    : '';

  const kpiRoutingCard = `
    <div class="bg-white border border-slate-200 rounded-2xl p-4 md:p-5 min-w-0 overflow-hidden shadow-sm flex flex-col justify-between">
      <div>
        <h4 class="text-xs text-sky-900 font-extrabold uppercase tracking-wider mb-3 flex items-center gap-1.5">
          <i class="fa-solid fa-route text-sky-700"></i> DERROTA Y TIEMPOS
        </h4>
        <div class="space-y-2 text-xs text-slate-600">
          <div class="flex items-baseline justify-between gap-2 min-w-0">
            <span class="truncate">Ruta:</span>
            <strong class="text-slate-900 font-bold shrink-0 truncate max-w-[65%] text-right">${kpis.routingTimes.pol} ➔ ${kpis.routingTimes.pod}</strong>
          </div>
          <div class="flex items-baseline justify-between gap-2 min-w-0">
            <span class="truncate">Millas Carga:</span>
            <strong class="text-slate-900 font-bold shrink-0 tabular-nums whitespace-nowrap">${formatNum(kpis.routingTimes.distanceLaden)} NM</strong>
          </div>
          <div class="flex items-baseline justify-between gap-2 min-w-0">
            <span class="truncate">Millas Lastre:</span>
            <span class="shrink-0 flex items-center gap-1"><strong class="text-slate-900 font-bold tabular-nums whitespace-nowrap">${formatNum(kpis.routingTimes.distanceBallast)} NM</strong>${ballastPill}</span>
          </div>
          <div class="flex items-baseline justify-between gap-2 min-w-0">
            <span class="truncate">Días Mar / Pto:</span>
            <span class="shrink-0 tabular-nums whitespace-nowrap text-right"><strong class="text-slate-900 font-bold">${kpis.routingTimes.seaDays.toFixed(1)} d</strong> / <strong class="text-slate-900 font-bold">${kpis.routingTimes.portDays.toFixed(1)} d</strong> <span class="text-slate-500 font-medium">(Tot: <strong class="text-slate-900 font-bold">${kpis.routingTimes.totalDays.toFixed(1)} d</strong>)</span></span>
          </div>
        </div>
      </div>
    </div>
  `;

  // Tarjeta 3: CONSUMOS Y COSTES
  let consumptionsContent = '';
  if (showOwnerBrokerFinancials) {
    consumptionsContent = `
      <div class="space-y-2 text-xs text-slate-600">
        <div class="flex items-baseline justify-between gap-2 min-w-0">
          <span class="truncate">Velocidad / Consumo:</span>
          <strong class="text-slate-900 font-bold shrink-0 tabular-nums whitespace-nowrap">${kpis.consumptionsCosts.speed.toFixed(1)} kn · ${kpis.consumptionsCosts.consSea.toFixed(1)} MT/d</strong>
        </div>
        <div class="flex items-baseline justify-between gap-2 min-w-0">
          <span class="truncate">Búnker Total:</span>
          <strong class="text-slate-900 font-bold font-mono shrink-0 tabular-nums whitespace-nowrap">${formatUsd(kpis.consumptionsCosts.bunkerTotal)}</strong>
        </div>
        <div class="flex items-baseline justify-between gap-2 min-w-0">
          <span class="truncate">OPEX Estimado:</span>
          <span class="shrink-0 text-right"><strong class="text-slate-900 font-bold font-mono tabular-nums whitespace-nowrap">${formatUsd(kpis.consumptionsCosts.opexTotal)}</strong> <span class="text-[11px] text-slate-500 whitespace-nowrap">(${formatUsd(kpis.consumptionsCosts.opexDaily)}/d)</span></span>
        </div>
        <div class="flex items-baseline justify-between gap-2 min-w-0">
          <span class="truncate">PDAs Portuarios:</span>
          <strong class="text-slate-900 font-bold font-mono shrink-0 tabular-nums whitespace-nowrap">${formatUsd(kpis.consumptionsCosts.pdaTotal)}</strong>
        </div>
      </div>
    `;
  } else {
    consumptionsContent = `
      <div class="space-y-2 text-xs text-slate-600">
        <div class="flex items-baseline justify-between gap-2 min-w-0">
          <span class="truncate">Velocidad Planificada:</span>
          <strong class="text-slate-900 font-bold shrink-0 tabular-nums whitespace-nowrap">${kpis.consumptionsCosts.speed.toFixed(1)} kn</strong>
        </div>
        <div class="flex items-baseline justify-between gap-2 min-w-0">
          <span class="truncate">Consumo Mar Estimado:</span>
          <strong class="text-slate-900 font-bold shrink-0 tabular-nums whitespace-nowrap">${kpis.consumptionsCosts.consSea.toFixed(1)} MT/d</strong>
        </div>
        <div class="flex items-baseline justify-between gap-2 min-w-0">
          <span class="truncate">Búnker Total Estimado:</span>
          <strong class="text-slate-900 font-bold font-mono shrink-0 tabular-nums whitespace-nowrap">${formatUsd(kpis.consumptionsCosts.bunkerTotal)}</strong>
        </div>
        <div class="flex items-baseline justify-between gap-2 min-w-0">
          <span class="truncate">Duración Total Operativa:</span>
          <strong class="text-slate-900 font-bold shrink-0 tabular-nums whitespace-nowrap">${kpis.consumptionsCosts.totalDays.toFixed(1)} días</strong>
        </div>
      </div>
    `;
  }

  const kpiCostsCard = `
    <div class="bg-white border border-slate-200 rounded-2xl p-4 md:p-5 min-w-0 overflow-hidden shadow-sm flex flex-col justify-between">
      <div>
        <h4 class="text-xs text-sky-900 font-extrabold uppercase tracking-wider mb-3 flex items-center gap-1.5">
          <i class="fa-solid fa-gas-pump text-sky-700"></i> CONSUMOS Y COSTES
        </h4>
        ${consumptionsContent}
      </div>
    </div>
  `;

  // Tarjeta 4: FLETES Y RENTABILIDAD
  let financialsContent = '';
  if (showOwnerBrokerFinancials) {
    financialsContent = `
      <div class="space-y-2 text-xs text-slate-600">
        <div class="flex items-baseline justify-between gap-2 min-w-0">
          <span class="truncate">Break-Even:</span>
          <strong class="text-emerald-700 font-mono font-bold shrink-0 tabular-nums whitespace-nowrap">${formatUsd(kpis.financials.breakEven, 2)} / MT</strong>
        </div>
        <div class="flex items-baseline justify-between gap-2 min-w-0">
          <span class="truncate">Propuesto Armador:</span>
          <strong class="text-indigo-700 font-mono font-bold shrink-0 tabular-nums whitespace-nowrap">${formatUsd(kpis.financials.freightOwner, 2)} / MT</strong>
        </div>
        <div class="flex items-baseline justify-between gap-2 min-w-0">
          <span class="truncate">Propuesto Fletador:</span>
          <strong class="${chartererRateColorClass} font-mono font-bold shrink-0 tabular-nums whitespace-nowrap">${formatUsd(kpis.financials.freightCharterer, 2)} / MT</strong>
        </div>
        <div class="flex items-baseline justify-between gap-2 min-w-0">
          <span class="truncate">Brecha:</span>
          <strong class="text-slate-900 font-mono font-bold shrink-0 tabular-nums whitespace-nowrap">${formatUsd(kpis.financials.spread, 2)} / MT</strong>
        </div>
        <div class="border-t border-slate-100 pt-2 flex items-baseline justify-between gap-2 min-w-0">
          <span class="truncate">TCE Diario:</span>
          <strong class="text-sky-900 font-mono font-bold shrink-0 tabular-nums whitespace-nowrap">${formatUsd(kpis.financials.tceDaily)} / día</strong>
        </div>
        <div class="flex items-baseline justify-between gap-2 min-w-0">
          <span class="truncate">Comisión:</span>
          <strong class="text-slate-900 font-mono font-bold shrink-0 tabular-nums whitespace-nowrap">${kpis.financials.commissionPct.toFixed(2)}%</strong>
        </div>
      </div>
    `;
  } else {
    // CHR: Omitimos estrictamente TCE y % de Comisión
    financialsContent = `
      <div class="space-y-2 text-xs text-slate-600">
        <div class="flex items-baseline justify-between gap-2 min-w-0">
          <span class="truncate">Break-Even Ref:</span>
          <strong class="text-emerald-700 font-mono font-bold shrink-0 tabular-nums whitespace-nowrap">${formatUsd(kpis.financials.breakEven, 2)} / MT</strong>
        </div>
        <div class="flex items-baseline justify-between gap-2 min-w-0">
          <span class="truncate">Propuesto Armador:</span>
          <strong class="text-indigo-700 font-mono font-bold shrink-0 tabular-nums whitespace-nowrap">${formatUsd(kpis.financials.freightOwner, 2)} / MT</strong>
        </div>
        <div class="flex items-baseline justify-between gap-2 min-w-0">
          <span class="truncate">Propuesto Fletador:</span>
          <strong class="${chartererRateColorClass} font-mono font-bold shrink-0 tabular-nums whitespace-nowrap">${formatUsd(kpis.financials.freightCharterer, 2)} / MT</strong>
        </div>
        <div class="flex items-baseline justify-between gap-2 min-w-0">
          <span class="truncate">Brecha:</span>
          <strong class="text-slate-900 font-mono font-bold shrink-0 tabular-nums whitespace-nowrap">${formatUsd(kpis.financials.spread, 2)} / MT</strong>
        </div>
        <div class="border-t border-slate-100 pt-2 flex items-baseline justify-between gap-2 min-w-0">
          <span class="truncate">Coste Total Flete:</span>
          <strong class="text-slate-900 font-mono font-bold shrink-0 tabular-nums whitespace-nowrap">${formatUsd(kpis.financials.estimatedTotalFreightCost)}</strong>
        </div>
        <div class="flex items-baseline justify-between gap-2 min-w-0">
          <span class="truncate">Ahorro Potencial:</span>
          <strong class="text-emerald-700 font-mono font-bold shrink-0 tabular-nums whitespace-nowrap">${formatUsd(kpis.financials.potentialSavingsUsd)}</strong>
        </div>
      </div>
    `;
  }

  const kpiFinancialsCard = `
    <div class="bg-white border border-slate-200 rounded-2xl p-4 md:p-5 min-w-0 overflow-hidden shadow-sm flex flex-col justify-between">
      <div>
        <h4 class="text-xs text-sky-900 font-extrabold uppercase tracking-wider mb-3 flex items-center gap-1.5">
          <i class="fa-solid fa-scale-balanced text-sky-700"></i> ${kpis.financials.title}
        </h4>
        ${financialsContent}
      </div>
    </div>
  `;

  const block2Kpis = `
    <div class="grid grid-cols-1 md:grid-cols-2 xl:grid-cols-4 gap-4 w-full">
      ${kpiVesselCard}
      ${kpiRoutingCard}
      ${kpiCostsCard}
      ${kpiFinancialsCard}
    </div>
  `;

  // Bloque 3: Dos Tarjetas Inferiores lado a lado
  // Izquierda: RECOMENDACIONES PARA NO PERDER DINERO
  const recsListHtml = recommendations.map(renderRecItem).join('');
  const leftRecommendationsCard = `
    <div class="bg-white border border-slate-200 rounded-2xl shadow-sm p-5 flex flex-col justify-between">
      <div>
        <div class="flex items-center justify-between pb-3 mb-3 border-b border-slate-100">
          <h4 class="text-sm font-extrabold text-slate-900 uppercase tracking-wide flex items-center gap-2">
            <i class="fa-solid fa-lightbulb text-amber-500"></i> RECOMENDACIONES PARA NO PERDER DINERO
          </h4>
          <span class="text-xs font-bold text-slate-500 bg-slate-100 px-2.5 py-0.5 rounded-full">${recommendations.length} acciones</span>
        </div>
        <div class="space-y-2.5">
          ${recsListHtml}
        </div>
      </div>
    </div>
  `;

  // Derecha: PROBLEMÁTICA PORTUARIA Y METEO
  const pol = portWeatherIssues.pol;
  const pod = portWeatherIssues.pod;
  const weather = portWeatherIssues.weather;

  const polBadgeClass = pol.isDraftCritical
    ? 'bg-rose-50 text-rose-700 border-rose-200'
    : (pol.statusBadge === 'Sin nav. nocturna' ? 'bg-amber-50 text-amber-800 border-amber-200' : 'bg-emerald-50 text-emerald-700 border-emerald-200');

  const podBadgeClass = pod.isDraftCritical
    ? 'bg-rose-50 text-rose-700 border-rose-200'
    : 'bg-emerald-50 text-emerald-700 border-emerald-200';

  const weatherBadgeClass = weather.isAlert
    ? 'bg-amber-50 text-amber-800 border-amber-200'
    : 'bg-emerald-50 text-emerald-700 border-emerald-200';

  const rightPortWeatherCard = `
    <div class="bg-white border border-slate-200 rounded-2xl shadow-sm p-5 flex flex-col justify-between">
      <div>
        <div class="flex items-center justify-between pb-3 mb-3 border-b border-slate-100">
          <h4 class="text-sm font-extrabold text-slate-900 uppercase tracking-wide flex items-center gap-2">
            <i class="fa-solid fa-anchor text-teal-700"></i> PROBLEMÁTICA PORTUARIA Y METEO
          </h4>
        </div>
        <div class="space-y-3">
          <!-- POL Status -->
          <div class="p-3.5 rounded-xl border border-slate-200 bg-slate-50/60">
            <div class="flex items-center justify-between mb-1.5">
              <strong class="text-xs font-bold text-slate-800">POL: ${pol.name}</strong>
              <span class="px-2 py-0.5 rounded text-[10px] font-bold border ${polBadgeClass}">${pol.statusBadge}</span>
            </div>
            <div class="text-xs text-slate-600">
              Calado efectivo: <strong class="text-slate-800">${pol.effectiveDraft != null ? pol.effectiveDraft.toFixed(1) + ' m' : 'N/D'}</strong>
              ${pol.draftMargin != null ? ` · Margen: <strong class="${pol.draftMargin < 0.5 ? 'text-amber-700' : 'text-slate-800'}">${pol.draftMargin.toFixed(1)} m</strong>` : ''}
            </div>
            ${pol.restrictions.length > 0 ? `<div class="mt-1 text-[11px] text-slate-500 font-medium">${pol.restrictions.join(' · ')}</div>` : ''}
          </div>

          <!-- POD Status -->
          <div class="p-3.5 rounded-xl border border-slate-200 bg-slate-50/60">
            <div class="flex items-center justify-between mb-1.5">
              <strong class="text-xs font-bold text-slate-800">POD: ${pod.name}</strong>
              <span class="px-2 py-0.5 rounded text-[10px] font-bold border ${podBadgeClass}">${pod.statusBadge}</span>
            </div>
            <div class="text-xs text-slate-600">
              Calado efectivo: <strong class="text-slate-800">${pod.effectiveDraft != null ? pod.effectiveDraft.toFixed(1) + ' m' : 'N/D'}</strong>
              ${pod.draftMargin != null ? ` · Margen: <strong class="${pod.draftMargin < 0.5 ? 'text-amber-700' : 'text-slate-800'}">${pod.draftMargin.toFixed(1)} m</strong>` : ''}
            </div>
            ${pod.restrictions.length > 0 ? `<div class="mt-1 text-[11px] text-slate-500 font-medium">${pod.restrictions.join(' · ')}</div>` : ''}
          </div>

          <!-- Weather Status (Open-Meteo) -->
          <div class="p-3.5 rounded-xl border border-slate-200 bg-slate-50/60">
            <div class="flex items-center justify-between mb-1.5">
              <strong class="text-xs font-bold text-slate-800 flex items-center gap-1.5">
                <i class="fa-solid fa-cloud-sun text-sky-600"></i> Open-Meteo Resumen
              </strong>
              <span class="px-2 py-0.5 rounded text-[10px] font-bold border ${weatherBadgeClass}">${weather.isAlert ? 'Alerta Activa' : 'Favorable'}</span>
            </div>
            <p class="text-xs text-slate-600 leading-relaxed">${weather.summary}</p>
          </div>
        </div>
      </div>
    </div>
  `;

  const block3Details = `
    <div class="grid grid-cols-1 lg:grid-cols-12 gap-4 w-full">
      <div class="lg:col-span-7">
        ${leftRecommendationsCard}
      </div>
      <div class="lg:col-span-5">
        ${rightPortWeatherCard}
      </div>
    </div>
  `;

  return `
    <div class="flex flex-col gap-4 w-full">
      ${block1Header}
      ${block2Kpis}
      ${block3Details}
    </div>
  `;
}

/**
 * Extrae la instantánea del estado activo de la calculadora desde el DOM y window.State.
 */
export function extractDiagnostic360Snapshot(documentRef = (typeof document !== 'undefined' ? document : null), stateRef = (typeof window !== 'undefined' ? window.State : null)) {
  if (!documentRef) return {};

  const getVal = (id) => {
    const el = documentRef.getElementById(id);
    if (!el) return '';
    return el.value !== undefined && el.value !== '' ? el.value : (el.textContent || '');
  };

  const getText = (id) => String(getVal(id) || '').trim();

  // Helper para resolver el texto legible de la mercancía sin valores numéricos tipo "(10)"
  const getCargoDescription = () => {
    const manualInput = documentRef.getElementById('cargo-type-manual');
    if (manualInput && manualInput.value && manualInput.value.trim() && !/^\d+$/.test(manualInput.value.trim())) {
      return manualInput.value.trim();
    }
    const selectEl = documentRef.getElementById('cargo-type');
    if (selectEl) {
      if (selectEl.tagName === 'SELECT') {
        const optText = selectEl.options[selectEl.selectedIndex]?.text?.trim();
        if (optText && !/^\d+$/.test(optText)) return optText;
      } else if (selectEl.value && !/^\d+$/.test(selectEl.value.trim())) {
        return selectEl.value.trim();
      }
    }
    const execCargo = documentRef.getElementById('exec-cargo-type')?.textContent?.trim();
    if (execCargo && execCargo !== 'N/D' && !/^\d+$/.test(execCargo)) {
      return execCargo;
    }
    if (typeof stateRef?.cargoTypeManual === 'string' && stateRef.cargoTypeManual.trim() && !/^\d+$/.test(stateRef.cargoTypeManual.trim())) {
      return stateRef.cargoTypeManual.trim();
    }
    if (typeof stateRef?.cargoType === 'string' && stateRef.cargoType.trim() && !/^\d+$/.test(stateRef.cargoType.trim())) {
      return stateRef.cargoType.trim();
    }
    return '';
  };

  // Buque y carga con parseLocaleNumber
  const vesselName = getText('vessel-name') || stateRef?.vessel?.name || 'TBN';
  const vesselType = getText('vessel-type') || getText('exec-vessel-type') || stateRef?.vesselType || stateRef?.vessel?.type || 'Buque estándar';
  const dwt = parseLocaleNumber(getVal('vessel-dwt') || stateRef?.vessel?.dwt);
  const draft = parseLocaleNumber(getVal('vessel-draft') || getVal('current-draft') || stateRef?.vessel?.draft);
  const cargoQty = parseLocaleNumber(getVal('cargo-qty') || getVal('exec-cargo-qty') || stateRef?.cargoQty);
  const cargoType = getCargoDescription() || 'Carga declarada';
  const loadRate = parseLocaleNumber(getVal('rate-load') || getVal('exec-load-rate') || stateRef?.loadRate);
  const dischargeRate = parseLocaleNumber(getVal('rate-disch') || getVal('exec-disch-rate') || stateRef?.dischargeRate);

  // Derrota y tiempos con parseLocaleNumber
  const pol = getText('port-pol') || getText('exec-pol') || stateRef?.pol || 'POL';
  const pod = getText('port-pod') || getText('exec-pod') || stateRef?.pod || 'POD';
  const distanceLaden = parseLocaleNumber(getVal('dist-laden') || stateRef?.distanceLaden);
  const distanceBallast = parseLocaleNumber(getVal('dist-ballast') || stateRef?.distanceBallast);
  const distanceTotal = parseLocaleNumber(getVal('dist-total')) || (distanceLaden + distanceBallast);

  const seaDays = parseLocaleNumber(getVal('res-days-sea') || getVal('exec-sea-days') || (typeof window !== 'undefined' && window.executiveOperationalTimes?.seaDays));
  const portDays = parseLocaleNumber(getVal('res-days-port') || getVal('exec-port-days') || (typeof window !== 'undefined' && window.executiveOperationalTimes?.portDays));
  const totalDays = parseLocaleNumber(getVal('res-days-total') || getVal('exec-total-days') || (typeof window !== 'undefined' && window.executiveOperationalTimes?.totalDays)) || (seaDays + portDays);

  // Consumos y costes
  const speed = parseLocaleNumber(getVal('vessel-speed') || getVal('speed-laden') || stateRef?.speed) || 12;
  const consSea = parseLocaleNumber(getVal('cons-sea') || stateRef?.consSea);
  const consPort = parseLocaleNumber(getVal('cons-port') || stateRef?.consPort);
  const bunkerTotal = parseLocaleCurrency(getVal('res-cost-bunker') || getVal('res-bunker-total') || stateRef?.bunkerCostTotal);
  const opexDaily = parseLocaleCurrency(getVal('opex-daily') || stateRef?.opexDaily);
  const opexTotal = parseLocaleCurrency(getVal('res-cost-opex')) || (opexDaily * totalDays);
  const pdaTotal = parseLocaleCurrency(getVal('res-cost-pda') || getVal('pda-total'));

  // Fletes y financieros
  const breakEven = parseLocaleCurrency(getVal('res-breakeven') || getVal('res-cost-base-break-even') || getVal('negotiation-break-even'));

  // Mapeo inequívoco de fletes:
  // Armador (oferta armador): negotiation-owner-offer (Mod 10), freight-rate (Mod 8), exec-buy-freight, res-sug-owner
  const freightOwner = parseLocaleCurrency(
    getVal('negotiation-owner-offer') ||
    getVal('freight-rate') ||
    getVal('exec-buy-freight') ||
    getVal('res-sug-owner') ||
    stateRef?.freightOwner ||
    stateRef?.freightBuy
  );

  // Fletador (target / contraoferta): negotiation-charterer-target (Mod 10), freight-sell (Mod 8), exec-sell-freight, res-sug-charterer
  const freightCharterer = parseLocaleCurrency(
    getVal('negotiation-charterer-target') ||
    getVal('freight-sell') ||
    getVal('exec-sell-freight') ||
    getVal('res-sug-charterer') ||
    stateRef?.freightCharterer ||
    stateRef?.freightSell
  );

  const tceDaily = parseLocaleCurrency(getVal('res-tce-owner') || getVal('negotiation-owner-tce') || getVal('res-tce-label') || getVal('exec-tce'));
  const commissionPct = parseLocaleCurrency(getVal('comm-pct') || getVal('brokerage-commission-pct')) || 2.5;

  // Extracción exhaustiva y deduplicada de restricciones portuarias reales del Módulo 1
  const extractPortRestrictions = (prefix) => {
    const limitsEl = documentRef.getElementById(`port-${prefix}-limits`);
    const portInput = documentRef.getElementById(`port-${prefix}`);
    const portContainer = portInput?.closest('.space-y-1') || limitsEl?.parentElement;
    const found = [];

    const IGNORED = ['VERIFIED', 'AI_AUDITED', 'MANUAL_OVERRIDE', 'ESTIMATED', 'OPERATIVO OK', 'OPERATIVO', 'OK', 'PENDIENTE'];
    const isIgnored = (txt) => {
      if (!txt) return true;
      const upper = txt.trim().toUpperCase();
      return IGNORED.some(b => upper === b || upper.startsWith('VERIFIED') || upper === 'OK');
    };

    const addNotice = (notice) => {
      if (!notice) return;
      const trimmed = notice.trim();
      if (isIgnored(trimmed)) return;

      // Deduplicar agua dulce: si ya tenemos una mención más detallada (ej: "Agua dulce/salobre 1.005") o genérica
      if (/agua dulce|salobre/i.test(trimmed)) {
        const existingIdx = found.findIndex(item => /agua dulce|salobre/i.test(item));
        if (existingIdx !== -1) {
          if (/\d/.test(trimmed) && !/\d/.test(found[existingIdx])) {
            found[existingIdx] = trimmed;
          }
          return;
        }
      }

      // Deduplicar nocturna
      if (/sin nav(egaci[oó]n)? nocturna/i.test(trimmed)) {
        if (found.some(item => /sin nav(egaci[oó]n)? nocturna/i.test(item))) return;
      }

      // Deduplicar marea
      if (/ventana de marea/i.test(trimmed)) {
        if (found.some(item => /ventana de marea/i.test(item))) return;
      }

      if (!found.includes(trimmed)) found.push(trimmed);
    };

    if (limitsEl) {
      // Badges específicos H16
      limitsEl.querySelectorAll('.h16-port-badge, .badge, [data-badge]').forEach((el) => {
        const txt = el.textContent?.trim();
        if (txt) addNotice(txt);
      });

      // Avisos, alertas y listas
      limitsEl.querySelectorAll('li, .h16-port-alert, .h16-port-card__warnings li').forEach((el) => {
        const txt = el.textContent?.trim();
        if (txt && txt.length < 120) {
          if (/sin nav(egaci[oó]n)? nocturna|no night nav/i.test(txt)) {
            addNotice('Sin nav. nocturna');
          } else if (/ventana de marea|tidal window/i.test(txt)) {
            addNotice('Ventana de marea');
          } else if (/agua dulce|salobre|fresh water/i.test(txt)) {
            addNotice('Agua dulce/salobre');
          } else if (!/calado pendiente|auditor[ií]a|wpi/i.test(txt)) {
            addNotice(txt);
          }
        }
      });

      // Texto completo del elemento
      const fullText = (limitsEl.innerText || limitsEl.textContent || '');
      if (/sin nav(egaci[oó]n)? nocturna|no night nav/i.test(fullText)) {
        addNotice('Sin nav. nocturna');
      }
      if (/ventana de marea|tidal window/i.test(fullText)) {
        addNotice('Ventana de marea');
      }
      if (/agua dulce|salobre|fwa/i.test(fullText)) {
        addNotice('Agua dulce/salobre');
      }
    }

    if (portContainer) {
      const containerText = (portContainer.innerText || portContainer.textContent || '');
      if (/sin nav(egaci[oó]n)? nocturna|no night nav/i.test(containerText)) {
        addNotice('Sin nav. nocturna');
      }
      if (/ventana de marea|tidal window/i.test(containerText)) {
        addNotice('Ventana de marea');
      }
    }

    // Ficha H16 en State si está disponible
    if (stateRef?.portRestrictions && stateRef.portRestrictions[prefix]) {
      const pr = stateRef.portRestrictions[prefix];
      if (pr.hasNightNavRestriction || pr.nightNav === false) addNotice('Sin nav. nocturna');
      if (pr.requiresTidalWindow) addNotice('Ventana de marea');
      if (pr.densityCorrectionApplied) addNotice('Agua dulce/salobre');
    }

    return found;
  };

  const polRestrictions = extractPortRestrictions('pol');
  const podRestrictions = extractPortRestrictions('pod');

  // Calados máximos declarados con parseLocaleNumber (evitando falso multiplicador de millones por "m")
  const polDraftEl = documentRef.getElementById('port-pol-draft');
  const podDraftEl = documentRef.getElementById('port-pod-draft');
  const polMaxDraft = polDraftEl && polDraftEl.value ? parseLocaleNumber(polDraftEl.value) : null;
  const podMaxDraft = podDraftEl && podDraftEl.value ? parseLocaleNumber(podDraftEl.value) : null;

  // Compatibilidad de calado
  let draftCompatible = true;
  if (draft > 0) {
    if (polMaxDraft != null && Number.isFinite(polMaxDraft) && polMaxDraft > 0 && draft > polMaxDraft) {
      draftCompatible = false;
    }
    if (podMaxDraft != null && Number.isFinite(podMaxDraft) && podMaxDraft > 0 && draft > podMaxDraft) {
      draftCompatible = false;
    }
  }

  // Meteorología Open-Meteo
  const weatherObj = typeof window !== 'undefined' ? window.SeaCharterMarineForecast : null;
  let weatherSummary = '';
  let isWeatherAlert = false;
  if (weatherObj && weatherObj.summary) {
    weatherSummary = weatherObj.summary;
    isWeatherAlert = Boolean(weatherObj.isAlert);
  }

  return {
    vesselName,
    vesselType,
    dwt,
    draft,
    cargoQty,
    cargoType,
    loadRate,
    dischargeRate,
    pol,
    pod,
    distanceLaden,
    distanceBallast,
    distanceTotal,
    seaDays,
    portDays,
    totalDays,
    speed,
    consSea,
    consPort,
    bunkerTotal,
    opexDaily,
    opexTotal,
    pdaTotal,
    breakEven,
    freightOwner,
    freightCharterer,
    tceDaily,
    commissionPct,
    polMaxDraft: Number.isFinite(polMaxDraft) && polMaxDraft > 0 ? polMaxDraft : null,
    podMaxDraft: Number.isFinite(podMaxDraft) && podMaxDraft > 0 ? podMaxDraft : null,
    draftCompatible,
    polRestrictions,
    podRestrictions,
    weatherSummary,
    isWeatherAlert
  };
}

/**
 * Función que salta a un módulo concreto del Modo Técnico (1-10)
 * activando el Modo Técnico, abriendo el módulo y haciendo scrollIntoView suave.
 *
 * @param {number} moduleNumber - Número de módulo del 1 al 10
 */
export function jumpToTechnicalModule(moduleNumber) {
  if (typeof window !== 'undefined' && typeof window.setCalculatorMode === 'function') {
    window.setCalculatorMode('tech');
  }

  if (typeof document === 'undefined') return;

  const moduleMap = {
    1: document.getElementById('route-header-title'),
    2: document.getElementById('vessel-header-title'),
    3: document.getElementById('costs-header-title'),
    4: document.getElementById('eta-radar') || document.getElementById('smart-adjustment-alert'),
    5: document.getElementById('btn-market-report'),
    6: document.getElementById('summary-header-title'),
    7: document.getElementById('freight-analysis-title'),
    8: document.querySelector('.estimator-commercial-close') || document.getElementById('negotiation-bottom-line-title'),
    9: document.getElementById('stress-test-panel'),
    10: document.getElementById('charterer-negotiation-simulator')
  };

  const targetEl = moduleMap[moduleNumber];
  if (!targetEl) return;

  const section = targetEl.closest('.collapsible-section') || targetEl;
  if (!section) return;

  if (section.collapsibleSection) {
    section.collapsibleSection.isOpen = true;
    section.collapsibleSection.update();
  } else if (section.__collapsibleSection) {
    section.__collapsibleSection.isOpen = true;
    section.__collapsibleSection.update();
  } else {
    section.classList.remove('is-collapsed');
    const collapse = section.querySelector('.collapsible-section__collapse');
    if (collapse) {
      collapse.classList.remove('is-collapsed');
      collapse.setAttribute('aria-hidden', 'false');
    }
    const toggle = section.querySelector('.collapsible-section__toggle');
    if (toggle) {
      toggle.setAttribute('aria-expanded', 'true');
    }
  }

  section.dataset.userManuallyOpened = 'true';

  setTimeout(() => {
    section.scrollIntoView({ behavior: 'smooth', block: 'start' });
  }, 60);
}

/**
 * Imprime o exporta de forma limpia la ficha 360° en una sola página A4
 * mediante un iframe aislado, sin invocar window.print() sobre la ventana principal
 * y sin imprimir pantallas ajenas (GENCON, Auditoría MADRE, etc.).
 */
export function exportDiagnostic360(targetDoc = (typeof document !== 'undefined' ? document : null)) {
  if (typeof window === 'undefined' || !targetDoc) return;

  const rawRole = (typeof window.getGlobalViewMode === 'function')
    ? window.getGlobalViewMode()
    : 'OWN';

  const snapshot = extractDiagnostic360Snapshot(targetDoc, window.State || null);
  const model = buildDiagnostic360(snapshot, rawRole);

  // Rescatar referencia del expediente si existe
  let expeditionRef = '';
  if (window.State?.contractRef) expeditionRef = window.State.contractRef;
  else if (window.State?.projectRef) expeditionRef = window.State.projectRef;
  else if (typeof window.getActiveContractRef === 'function') expeditionRef = window.getActiveContractRef();
  if (!expeditionRef) {
    const refEl = targetDoc.getElementById('contract-reference-tag')
      || targetDoc.getElementById('dossier-current-ref')
      || targetDoc.getElementById('active-fixture-ref')
      || targetDoc.querySelector('[data-contract-ref]');
    if (refEl) {
      expeditionRef = (refEl.value || refEl.textContent || '').trim();
    }
  }
  if (!expeditionRef) {
    const rdmMatch = targetDoc.body?.innerText?.match(/RDM\/\d{4}-\d+/);
    if (rdmMatch) expeditionRef = rdmMatch[0];
  }
  if (!expeditionRef) {
    expeditionRef = `RDM/${new Date().getFullYear()}-360`;
  }

  const printHtml = buildDiagnostic360PrintDocument(model, expeditionRef);

  // Remover iframe previo si existiera
  const existingFrame = targetDoc.getElementById('diag360-print-frame');
  if (existingFrame && existingFrame.parentNode) {
    existingFrame.parentNode.removeChild(existingFrame);
  }

  // Crear iframe oculto temporal
  const iframe = targetDoc.createElement('iframe');
  iframe.id = 'diag360-print-frame';
  iframe.style.position = 'fixed';
  iframe.style.right = '0';
  iframe.style.bottom = '0';
  iframe.style.width = '0';
  iframe.style.height = '0';
  iframe.style.border = '0';
  iframe.style.visibility = 'hidden';

  const cleanup = () => {
    try {
      if (iframe && iframe.parentNode) {
        iframe.parentNode.removeChild(iframe);
      }
    } catch (_) {}
  };

  targetDoc.body.appendChild(iframe);

  const doc = iframe.contentWindow?.document || iframe.contentDocument;
  if (doc) {
    doc.open();
    doc.write(printHtml);
    doc.close();

    const triggerPrint = () => {
      try {
        iframe.contentWindow?.focus();
        iframe.contentWindow?.print();
      } catch (e) {
        console.error('Error al imprimir Ficha 360°:', e);
      }
    };

    if (iframe.contentWindow) {
      iframe.contentWindow.onafterprint = cleanup;
    }

    if (doc.readyState === 'complete') {
      setTimeout(triggerPrint, 100);
    } else {
      iframe.onload = () => {
        setTimeout(triggerPrint, 100);
      };
    }

    // Fallback de limpieza por si onafterprint no dispara
    const fallbackTimer = setTimeout(cleanup, 60000);
    if (fallbackTimer && typeof fallbackTimer.unref === 'function') {
      fallbackTimer.unref();
    }
  }
}

/**
 * Genera el documento HTML5 completo y autónomo para imprimir en 1 página A4
 * la Ficha Diagnóstico 360° aislada de la SPA.
 *
 * @param {Object} model - Modelo estructurado de buildDiagnostic360
 * @param {string} expeditionRef - Referencia del expediente (ej. RDM/2026-1395)
 * @returns {string} Documento HTML5 para imprimir
 */
export function buildDiagnostic360PrintDocument(model, expeditionRef = '') {
  if (!model || !model.verdict) return '';

  const { verdict, kpis, recommendations, portWeatherIssues, showOwnerBrokerFinancials, role } = model;

  const dateStr = new Date().toISOString().slice(0, 10);
  const refStr = expeditionRef || 'RDM/2026-DIAG360';

  const roleLabelMap = {
    OWN: 'Armador (Shipowner)',
    BRK: 'Broker (Corredor Marítimo)',
    CHR: 'Fletador / Cargador (Charterer / Shipper)'
  };
  const roleLabel = roleLabelMap[role] || role;

  // Header verdict styling
  let verdictBorderColor = '#10b981';
  let verdictBgColor = '#ecfdf5';
  let verdictTextColor = '#065f46';
  let dotColor = '#10b981';

  if (verdict.status === 'critico') {
    verdictBorderColor = '#f43f5e';
    verdictBgColor = '#fff1f2';
    verdictTextColor = '#9f1239';
    dotColor = '#f43f5e';
  } else if (verdict.status === 'atencion') {
    verdictBorderColor = '#f59e0b';
    verdictBgColor = '#fffbeb';
    verdictTextColor = '#92400e';
    dotColor = '#f59e0b';
  }

  const chartererRateColor = kpis.financials.isChartererBelowBreakEven ? '#e11d48' : '#047857';

  // Cargo clean text
  const rawCargoType = String(kpis.vesselCargo.cargoType || '').trim();
  const cleanCargoType = (!rawCargoType || /^\d+$/.test(rawCargoType)) ? '' : rawCargoType;
  const cargoBadgeHtml = cleanCargoType ? ` <span style="color:#64748b; font-weight:normal;">(${cleanCargoType})</span>` : '';

  // Recommendations rows (WITHOUT UI BUTTONS!)
  const recsHtml = (recommendations || []).map((rec) => {
    let tagBg = '#f1f5f9';
    let tagColor = '#334155';
    let tagBorder = '#cbd5e1';

    if (rec.severity === 'critico') {
      tagBg = '#fff1f2';
      tagColor = '#be123c';
      tagBorder = '#fecdd3';
    } else if (rec.severity === 'atencion') {
      tagBg = '#fffbeb';
      tagColor = '#b45309';
      tagBorder = '#fde68a';
    } else if (rec.tag === 'CIERRE INMEDIATO' || rec.tag === 'ZONA DE CIERRE') {
      tagBg = '#f0fdf4';
      tagColor = '#15803d';
      tagBorder = '#bbf7d0';
    }

    return `
      <div style="padding: 5px 8px; margin-bottom: 4px; border: 1px solid #e2e8f0; border-radius: 6px; background: #ffffff;">
        <div style="display: flex; align-items: center; gap: 6px; margin-bottom: 2px;">
          <span style="display: inline-block; padding: 1px 5px; font-size: 8px; font-weight: 800; text-transform: uppercase; border-radius: 4px; background: ${tagBg}; color: ${tagColor}; border: 1px solid ${tagBorder};">${rec.tag}</span>
          <strong style="font-size: 10px; color: #0f172a;">${rec.title}</strong>
        </div>
        <p style="margin: 0; font-size: 9px; line-height: 1.3; color: #475569;">${rec.detail}</p>
      </div>
    `;
  }).join('');

  // Consumptions & Costs
  let consumptionsRows = '';
  if (showOwnerBrokerFinancials) {
    consumptionsRows = `
      <div style="display: flex; justify-content: space-between; margin-bottom: 3px;">
        <span style="color: #64748b;">Velocidad / Consumo:</span>
        <strong style="color: #0f172a;">${kpis.consumptionsCosts.speed.toFixed(1)} kn · ${kpis.consumptionsCosts.consSea.toFixed(1)} MT/d</strong>
      </div>
      <div style="display: flex; justify-content: space-between; margin-bottom: 3px;">
        <span style="color: #64748b;">Búnker Total:</span>
        <strong style="font-family: monospace; color: #0f172a;">${formatUsd(kpis.consumptionsCosts.bunkerTotal)}</strong>
      </div>
      <div style="display: flex; justify-content: space-between; margin-bottom: 3px;">
        <span style="color: #64748b;">OPEX Estimado:</span>
        <strong style="font-family: monospace; color: #0f172a;">${formatUsd(kpis.consumptionsCosts.opexTotal)} <span style="font-size: 9px; color: #64748b;">(${formatUsd(kpis.consumptionsCosts.opexDaily)}/d)</span></strong>
      </div>
      <div style="display: flex; justify-content: space-between;">
        <span style="color: #64748b;">PDAs Portuarios:</span>
        <strong style="font-family: monospace; color: #0f172a;">${formatUsd(kpis.consumptionsCosts.pdaTotal)}</strong>
      </div>
    `;
  } else {
    consumptionsRows = `
      <div style="display: flex; justify-content: space-between; margin-bottom: 3px;">
        <span style="color: #64748b;">Velocidad Planificada:</span>
        <strong style="color: #0f172a;">${kpis.consumptionsCosts.speed.toFixed(1)} kn</strong>
      </div>
      <div style="display: flex; justify-content: space-between; margin-bottom: 3px;">
        <span style="color: #64748b;">Consumo Estimado:</span>
        <strong style="color: #0f172a;">${kpis.consumptionsCosts.consSea.toFixed(1)} MT/d</strong>
      </div>
      <div style="display: flex; justify-content: space-between; margin-bottom: 3px;">
        <span style="color: #64748b;">Búnker Estimado:</span>
        <strong style="font-family: monospace; color: #0f172a;">${formatUsd(kpis.consumptionsCosts.bunkerTotal)}</strong>
      </div>
      <div style="display: flex; justify-content: space-between;">
        <span style="color: #64748b;">Duración Operativa:</span>
        <strong style="color: #0f172a;">${kpis.consumptionsCosts.totalDays.toFixed(1)} días</strong>
      </div>
    `;
  }

  // Financials rows
  let financialsRows = '';
  if (showOwnerBrokerFinancials) {
    financialsRows = `
      <div style="display: flex; justify-content: space-between; margin-bottom: 3px;">
        <span style="color: #64748b;">Break-Even:</span>
        <strong style="font-family: monospace; color: #047857;">${formatUsd(kpis.financials.breakEven, 2)} / MT</strong>
      </div>
      <div style="display: flex; justify-content: space-between; margin-bottom: 3px;">
        <span style="color: #64748b;">Propuesto Armador:</span>
        <strong style="font-family: monospace; color: #3730a3;">${formatUsd(kpis.financials.freightOwner, 2)} / MT</strong>
      </div>
      <div style="display: flex; justify-content: space-between; margin-bottom: 3px;">
        <span style="color: #64748b;">Propuesto Fletador:</span>
        <strong style="font-family: monospace; color: ${chartererRateColor};">${formatUsd(kpis.financials.freightCharterer, 2)} / MT</strong>
      </div>
      <div style="display: flex; justify-content: space-between; margin-bottom: 3px;">
        <span style="color: #64748b;">Brecha:</span>
        <strong style="font-family: monospace; color: #0f172a;">${formatUsd(kpis.financials.spread, 2)} / MT</strong>
      </div>
      <div style="display: flex; justify-content: space-between; border-top: 1px solid #f1f5f9; padding-top: 3px; margin-bottom: 2px;">
        <span style="color: #64748b;">TCE Diario:</span>
        <strong style="font-family: monospace; color: #0c4a6e;">${formatUsd(kpis.financials.tceDaily)} / día</strong>
      </div>
      <div style="display: flex; justify-content: space-between;">
        <span style="color: #64748b;">Comisión:</span>
        <strong style="font-family: monospace; color: #0f172a;">${kpis.financials.commissionPct.toFixed(2)}%</strong>
      </div>
    `;
  } else {
    financialsRows = `
      <div style="display: flex; justify-content: space-between; margin-bottom: 3px;">
        <span style="color: #64748b;">Break-Even Ref:</span>
        <strong style="font-family: monospace; color: #047857;">${formatUsd(kpis.financials.breakEven, 2)} / MT</strong>
      </div>
      <div style="display: flex; justify-content: space-between; margin-bottom: 3px;">
        <span style="color: #64748b;">Propuesto Armador:</span>
        <strong style="font-family: monospace; color: #3730a3;">${formatUsd(kpis.financials.freightOwner, 2)} / MT</strong>
      </div>
      <div style="display: flex; justify-content: space-between; margin-bottom: 3px;">
        <span style="color: #64748b;">Propuesto Fletador:</span>
        <strong style="font-family: monospace; color: ${chartererRateColor};">${formatUsd(kpis.financials.freightCharterer, 2)} / MT</strong>
      </div>
      <div style="display: flex; justify-content: space-between; margin-bottom: 3px;">
        <span style="color: #64748b;">Brecha:</span>
        <strong style="font-family: monospace; color: #0f172a;">${formatUsd(kpis.financials.spread, 2)} / MT</strong>
      </div>
      <div style="display: flex; justify-content: space-between; border-top: 1px solid #f1f5f9; padding-top: 3px; margin-bottom: 2px;">
        <span style="color: #64748b;">Coste Flete Total:</span>
        <strong style="font-family: monospace; color: #0f172a;">${formatUsd(kpis.financials.estimatedTotalFreightCost)}</strong>
      </div>
      <div style="display: flex; justify-content: space-between;">
        <span style="color: #64748b;">Ahorro Potencial:</span>
        <strong style="font-family: monospace; color: #047857;">${formatUsd(kpis.financials.potentialSavingsUsd)}</strong>
      </div>
    `;
  }

  const pol = portWeatherIssues.pol;
  const pod = portWeatherIssues.pod;
  const weather = portWeatherIssues.weather;

  return `<!DOCTYPE html>
<html lang="es">
<head>
  <meta charset="utf-8">
  <title>Ficha Diagnóstico 360° · ${refStr}</title>
  <style>
    @page {
      size: A4 portrait;
      margin: 10mm;
    }
    * {
      box-sizing: border-box;
      -webkit-print-color-adjust: exact !important;
      print-color-adjust: exact !important;
    }
    html, body {
      margin: 0;
      padding: 0;
      width: 100%;
      height: 100%;
      background: #ffffff;
      color: #0f172a;
      font-family: -apple-system, BlinkMacSystemFont, "Segoe UI", Roboto, Helvetica, Arial, sans-serif;
      font-size: 10px;
      line-height: 1.35;
    }
    .page-container {
      width: 100%;
      max-width: 190mm;
      margin: 0 auto;
      page-break-after: avoid;
      break-after: avoid;
    }
    .header-bar {
      display: flex;
      justify-content: space-between;
      align-items: center;
      border-bottom: 2px solid #0284c7;
      padding-bottom: 6px;
      margin-bottom: 8px;
    }
    .header-brand {
      font-size: 13px;
      font-weight: 800;
      color: #002060;
      letter-spacing: -0.02em;
    }
    .header-meta {
      font-size: 9px;
      color: #64748b;
      font-weight: 600;
      text-align: right;
    }
    .verdict-banner {
      border: 1.5px solid ${verdictBorderColor};
      background: ${verdictBgColor};
      border-radius: 8px;
      padding: 8px 12px;
      margin-bottom: 8px;
    }
    .verdict-title {
      font-size: 12px;
      font-weight: 800;
      color: ${verdictTextColor};
      margin: 0 0 2px 0;
      display: flex;
      align-items: center;
      gap: 6px;
    }
    .verdict-dot {
      display: inline-block;
      width: 8px;
      height: 8px;
      border-radius: 50%;
      background: ${dotColor};
    }
    .verdict-subtitle {
      font-size: 9.5px;
      color: #475569;
      margin: 0;
      font-weight: 500;
    }
    .kpi-grid {
      display: grid;
      grid-template-columns: repeat(4, 1fr);
      gap: 6px;
      margin-bottom: 8px;
    }
    .kpi-card {
      border: 1px solid #e2e8f0;
      border-radius: 8px;
      background: #ffffff;
      padding: 7px;
    }
    .kpi-card-title {
      font-size: 8.5px;
      font-weight: 800;
      color: #0369a1;
      text-transform: uppercase;
      letter-spacing: 0.04em;
      margin-bottom: 6px;
      border-bottom: 1px solid #f1f5f9;
      padding-bottom: 3px;
    }
    .lower-grid {
      display: grid;
      grid-template-columns: 1.15fr 0.85fr;
      gap: 8px;
    }
    .section-card {
      border: 1px solid #e2e8f0;
      border-radius: 8px;
      background: #ffffff;
      padding: 8px;
    }
    .section-title {
      font-size: 9.5px;
      font-weight: 800;
      color: #0f172a;
      text-transform: uppercase;
      letter-spacing: 0.03em;
      margin-bottom: 6px;
      border-bottom: 1px solid #e2e8f0;
      padding-bottom: 4px;
      display: flex;
      justify-content: space-between;
      align-items: center;
    }
    .port-item {
      padding: 5px 8px;
      border: 1px solid #e2e8f0;
      border-radius: 6px;
      background: #f8fafc;
      margin-bottom: 5px;
    }
    .footer-note {
      margin-top: 8px;
      padding-top: 4px;
      border-top: 1px solid #cbd5e1;
      font-size: 8px;
      color: #94a3b8;
      display: flex;
      justify-content: space-between;
    }
  </style>
</head>
<body>
  <div class="page-container">
    <div class="header-bar">
      <div>
        <div class="header-brand">SeaCharter Core PRO · Ficha Diagnóstico 360°</div>
        <div style="font-size: 8.5px; color: #64748b; font-weight: 600;">Radiografía Operativa, Riesgos Náuticos y Viabilidad Económica</div>
      </div>
      <div class="header-meta">
        <div><strong>Expediente:</strong> ${refStr}</div>
        <div><strong>Fecha:</strong> ${dateStr} · <strong>Rol:</strong> ${roleLabel}</div>
      </div>
    </div>

    <div class="verdict-banner">
      <div class="verdict-title">
        <span class="verdict-dot"></span>
        <span>DIAGNÓSTICO 360° · ${verdict.title}</span>
      </div>
      <p class="verdict-subtitle">${verdict.subtitle}</p>
    </div>

    <div class="kpi-grid">
      <!-- BUQUE Y CARGA -->
      <div class="kpi-card">
        <div class="kpi-card-title">BUQUE Y CARGA</div>
        <div style="display: flex; justify-content: space-between; margin-bottom: 3px;">
          <span style="color: #64748b;">Buque:</span>
          <strong style="color: #0f172a;">${kpis.vesselCargo.vesselName}</strong>
        </div>
        <div style="display: flex; justify-content: space-between; margin-bottom: 3px;">
          <span style="color: #64748b;">Tipo:</span>
          <strong style="color: #0f172a;">${kpis.vesselCargo.vesselType}</strong>
        </div>
        <div style="display: flex; justify-content: space-between; margin-bottom: 3px;">
          <span style="color: #64748b;">DWT / Calado:</span>
          <strong style="color: #0f172a;">${formatNum(kpis.vesselCargo.dwt)} MT · ${kpis.vesselCargo.draft.toFixed(2)} m</strong>
        </div>
        <div style="display: flex; justify-content: space-between; margin-bottom: 3px;">
          <span style="color: #64748b;">Carga:</span>
          <strong style="color: #0f172a;">${formatNum(kpis.vesselCargo.cargoQty)} MT${cargoBadgeHtml}</strong>
        </div>
        <div style="display: flex; justify-content: space-between;">
          <span style="color: #64748b;">Ritmos C/D:</span>
          <strong style="color: #0f172a;">${formatNum(kpis.vesselCargo.loadRate)} / ${formatNum(kpis.vesselCargo.dischargeRate)} MT/d</strong>
        </div>
      </div>

      <!-- DERROTA Y TIEMPOS -->
      <div class="kpi-card">
        <div class="kpi-card-title">DERROTA Y TIEMPOS</div>
        <div style="display: flex; justify-content: space-between; margin-bottom: 3px;">
          <span style="color: #64748b;">Ruta:</span>
          <strong style="color: #0f172a;">${kpis.routingTimes.pol} ➔ ${kpis.routingTimes.pod}</strong>
        </div>
        <div style="display: flex; justify-content: space-between; margin-bottom: 3px;">
          <span style="color: #64748b;">Millas Carga:</span>
          <strong style="color: #0f172a;">${formatNum(kpis.routingTimes.distanceLaden)} NM</strong>
        </div>
        <div style="display: flex; justify-content: space-between; margin-bottom: 3px;">
          <span style="color: #64748b;">Millas Lastre:</span>
          <strong style="color: #0f172a;">${formatNum(kpis.routingTimes.distanceBallast)} NM ${kpis.routingTimes.hasZeroBallastAlert ? '(Revisar)' : ''}</strong>
        </div>
        <div style="display: flex; justify-content: space-between; margin-bottom: 3px;">
          <span style="color: #64748b;">Días Navegación:</span>
          <strong style="color: #0f172a;">${kpis.routingTimes.seaDays.toFixed(1)} días</strong>
        </div>
        <div style="display: flex; justify-content: space-between;">
          <span style="color: #64748b;">Días Puerto / Tot:</span>
          <strong style="color: #0f172a;">${kpis.routingTimes.portDays.toFixed(1)} d (${kpis.routingTimes.totalDays.toFixed(1)} d)</strong>
        </div>
      </div>

      <!-- CONSUMOS Y COSTES -->
      <div class="kpi-card">
        <div class="kpi-card-title">CONSUMOS Y COSTES</div>
        ${consumptionsRows}
      </div>

      <!-- FLETES Y RENTABILIDAD -->
      <div class="kpi-card">
        <div class="kpi-card-title">${kpis.financials.title}</div>
        ${financialsRows}
      </div>
    </div>

    <div class="lower-grid">
      <!-- RECOMENDACIONES PARA NO PERDER DINERO -->
      <div class="section-card">
        <div class="section-title">
          <span>RECOMENDACIONES PARA NO PERDER DINERO</span>
          <span style="font-size: 8px; color: #64748b; font-weight: bold;">${(recommendations || []).length} ACCIONES</span>
        </div>
        ${recsHtml}
      </div>

      <!-- PROBLEMÁTICA PORTUARIA Y METEO -->
      <div class="section-card">
        <div class="section-title">
          <span>PROBLEMÁTICA PORTUARIA Y METEO</span>
        </div>

        <div class="port-item">
          <div style="display: flex; justify-content: space-between; font-weight: bold; margin-bottom: 2px;">
            <span>POL: ${pol.name}</span>
            <span style="font-size: 8px; padding: 1px 4px; border-radius: 3px; background: #f1f5f9; color: #334155;">${pol.statusBadge}</span>
          </div>
          <div style="font-size: 8.5px; color: #64748b;">
            Calado: <strong>${pol.effectiveDraft != null ? pol.effectiveDraft.toFixed(1) + ' m' : 'N/D'}</strong>
            ${pol.draftMargin != null ? ` · Margen: <strong>${pol.draftMargin.toFixed(1)} m</strong>` : ''}
          </div>
          ${pol.restrictions && pol.restrictions.length > 0 ? `<div style="font-size: 8px; color: #b45309; margin-top: 1px;">${pol.restrictions.join(' · ')}</div>` : ''}
        </div>

        <div class="port-item">
          <div style="display: flex; justify-content: space-between; font-weight: bold; margin-bottom: 2px;">
            <span>POD: ${pod.name}</span>
            <span style="font-size: 8px; padding: 1px 4px; border-radius: 3px; background: #f1f5f9; color: #334155;">${pod.statusBadge}</span>
          </div>
          <div style="font-size: 8.5px; color: #64748b;">
            Calado: <strong>${pod.effectiveDraft != null ? pod.effectiveDraft.toFixed(1) + ' m' : 'N/D'}</strong>
            ${pod.draftMargin != null ? ` · Margen: <strong>${pod.draftMargin.toFixed(1)} m</strong>` : ''}
          </div>
          ${pod.restrictions && pod.restrictions.length > 0 ? `<div style="font-size: 8px; color: #b45309; margin-top: 1px;">${pod.restrictions.join(' · ')}</div>` : ''}
        </div>

        <div class="port-item" style="margin-bottom: 0;">
          <div style="display: flex; justify-content: space-between; font-weight: bold; margin-bottom: 2px;">
            <span>Open-Meteo Resumen</span>
            <span style="font-size: 8px; padding: 1px 4px; border-radius: 3px; background: ${weather.isAlert ? '#fffbeb' : '#f0fdf4'}; color: ${weather.isAlert ? '#b45309' : '#15803d'};">${weather.isAlert ? 'Alerta' : 'Favorable'}</span>
          </div>
          <div style="font-size: 8.5px; color: #475569; line-height: 1.25;">${weather.summary}</div>
        </div>
      </div>
    </div>

    <div class="footer-note">
      <span>SeaCharter Core PRO · Sistema de Estimación Náutica y Soporte a la Decisión Marítima</span>
      <span>Documento confidencial emitido para uso operativo</span>
    </div>
  </div>
</body>
</html>`;
}

/**
 * Actualiza dinámicamente el contenedor del DOM de Diagnóstico 360°.
 */
export function updateDiagnostic360View() {
  if (typeof document === 'undefined') return;
  const container = document.getElementById('diagnostic-360-dashboard');
  if (!container) return;

  const rawRole = (typeof window !== 'undefined' && typeof window.getGlobalViewMode === 'function')
    ? window.getGlobalViewMode()
    : 'OWN';

  const snapshot = extractDiagnostic360Snapshot(document, typeof window !== 'undefined' ? window.State : null);
  const model = buildDiagnostic360(snapshot, rawRole);
  container.innerHTML = renderDiagnostic360Html(model);

  if ((window.__SEACHARTER_LANG__ === 'en' || window.__SEACHARTER_LANG__ === 'fr' || (typeof getActiveLanguage === 'function' && (getActiveLanguage() === 'en' || getActiveLanguage() === 'fr'))) && typeof window.applyStaticEnglishToDom === 'function') {
    window.applyStaticEnglishToDom(container);
  }
}

// Exposición global en window para que el runtime de la calculadora y los listeners puedan invocarlo
if (typeof window !== 'undefined') {
  window.SeaCharterDiagnostic360 = {
    parseLocaleNumber,
    parseLocaleCurrency,
    normalizeDiagnosticRole,
    buildDiagnostic360,
    buildDiagnostic360PrintDocument,
    extractDiagnostic360Snapshot,
    renderDiagnostic360Html,
    jumpToTechnicalModule,
    exportDiagnostic360,
    updateDiagnostic360View
  };
  window.parseLocaleNumber = parseLocaleNumber;
  window.parseLocaleCurrency = parseLocaleCurrency;
  window.buildDiagnostic360PrintDocument = buildDiagnostic360PrintDocument;
  window.jumpToTechnicalModule = jumpToTechnicalModule;
  window.exportDiagnostic360 = exportDiagnostic360;
  window.updateDiagnostic360View = updateDiagnostic360View;
}
