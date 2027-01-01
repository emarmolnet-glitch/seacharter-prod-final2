/**
 * Laytime & Demurrage / Despatch Calculation Engine (Maritime Standard)
 * Implements standard BIMCO / Gencon / SSHEX / SHINC laytime rules
 * and the "Once on Demurrage, Always on Demurrage" principle.
 */

/**
 * Format decimal hours to readable string: e.g. "3d 04h 30m"
 * @param {number} hours
 * @returns {string}
 */
export function formatHoursToDHM(hours) {
  if (hours === null || hours === undefined || isNaN(hours)) return '0d 00h 00m';
  const isNegative = hours < 0;
  const abs = Math.abs(hours);
  const totalMinutes = Math.round(abs * 60);
  const days = Math.floor(totalMinutes / (24 * 60));
  const remMinAfterDays = totalMinutes % (24 * 60);
  const h = Math.floor(remMinAfterDays / 60);
  const m = remMinAfterDays % 60;

  const pad = (n) => String(n).padStart(2, '0');
  return `${isNegative ? '-' : ''}${days}d ${pad(h)}h ${pad(m)}m`;
}

/**
 * Calculate laytime statement and financial balance
 * @param {Object} params
 * @param {number} [params.cargoQtyMt] Cargo quantity in Metric Tons
 * @param {number} [params.loadDischargeRateMtDay] Rate in MT/day
 * @param {number} [params.allowedHoursOverride] Direct allowed hours override
 * @param {number} [params.turnTimeHours] Turn time / notice time in hours (default 6)
 * @param {string|Date} [params.norAcceptedAt] NOR accepted timestamp
 * @param {number} [params.demurrageRateDay] Demurrage rate in USD/day
 * @param {number} [params.despatchRateDay] Despatch rate in USD/day (typically 50% of demurrage)
 * @param {boolean} [params.onceOnDemurrageAlways=true] Demurrage rule
 * @param {Array} [params.events=[]] Array of SOF events
 * @returns {Object} Calculated laytime statement
 */
export function calculateLaytimeStatement({
  cargoQtyMt = 0,
  loadDischargeRateMtDay = 0,
  allowedHoursOverride = 0,
  turnTimeHours = 6,
  norAcceptedAt = null,
  demurrageRateDay = 5000,
  despatchRateDay = 2500,
  onceOnDemurrageAlways = true,
  events = [],
} = {}) {
  const qty = Number(cargoQtyMt) || 0;
  const rate = Number(loadDischargeRateMtDay) || 0;
  const override = Number(allowedHoursOverride) || 0;
  const turnTime = Number(turnTimeHours) || 0;
  const demRate = Number(demurrageRateDay) || 0;
  const despRate = Number(despatchRateDay) || (demRate > 0 ? demRate / 2 : 0);

  // 1. Calculate allowed hours
  let allowedHours = 0;
  if (override > 0) {
    allowedHours = override;
  } else if (qty > 0 && rate > 0) {
    allowedHours = (qty / rate) * 24;
  }

  // 2. Laytime commenced at
  let laytimeCommencedAt = null;
  if (norAcceptedAt) {
    const acceptedMs = new Date(norAcceptedAt).getTime();
    if (!isNaN(acceptedMs)) {
      laytimeCommencedAt = new Date(acceptedMs + turnTime * 3600 * 1000).toISOString();
    }
  }

  // Check if earliest commence event is earlier
  const sortedEvents = [...(events || [])]
    .filter((e) => e && e.start_at)
    .sort((a, b) => new Date(a.start_at).getTime() - new Date(b.start_at).getTime());

  const commenceEvt = sortedEvents.find(
    (e) =>
      e.event_type === 'COMMENCE_LAYTIME' ||
      e.event_type === 'COMMENCED' ||
      (e.label && /inicio.*plancha|commence/i.test(e.label))
  );

  if (commenceEvt && commenceEvt.start_at) {
    const evtTime = new Date(commenceEvt.start_at).toISOString();
    if (!laytimeCommencedAt || evtTime < laytimeCommencedAt) {
      laytimeCommencedAt = evtTime;
    }
  }

  // 3. Process SOF events
  let usedHours = 0;
  let excludedHours = 0;
  const breakdown = [];

  for (const evt of sortedEvents) {
    const startMs = new Date(evt.start_at).getTime();
    const endMs = evt.end_at ? new Date(evt.end_at).getTime() : startMs;
    const durationHours = Math.max(0, (endMs - startMs) / (1000 * 3600));

    const rawFactor = evt.count_factor !== undefined && evt.count_factor !== null
      ? Number(evt.count_factor)
      : 1;
    const countFactor = isNaN(rawFactor) ? 1 : Math.max(0, Math.min(1, rawFactor));

    let counted = 0;
    let excluded = 0;

    const isAlreadyOnDemurrage = onceOnDemurrageAlways && allowedHours > 0 && usedHours >= allowedHours;

    if (isAlreadyOnDemurrage) {
      // Once on demurrage, always on demurrage -> counts at 100%
      counted = durationHours;
      excluded = 0;
      usedHours += counted;
    } else {
      const standardCounted = durationHours * countFactor;
      const wouldReachDemurrage =
        onceOnDemurrageAlways &&
        allowedHours > 0 &&
        usedHours + standardCounted >= allowedHours;

      if (wouldReachDemurrage && countFactor > 0) {
        // Expiration happens during this event
        const neededToExpiry = allowedHours - usedHours;
        const durationBeforeExpiry = neededToExpiry / countFactor;
        const durationAfterExpiry = Math.max(0, durationHours - durationBeforeExpiry);

        // Before expiry: counts with original factor
        // After expiry: counts 100% because vessel is now on demurrage
        counted = neededToExpiry + durationAfterExpiry;
        excluded = durationHours - counted;
        usedHours += counted;
        excludedHours += Math.max(0, excluded);
      } else {
        counted = standardCounted;
        excluded = durationHours - counted;
        usedHours += counted;
        excludedHours += excluded;
      }
    }

    breakdown.push({
      id: evt.id || null,
      event_type: evt.event_type || 'SOF_INTERVAL',
      label: evt.label || 'SOF Entry',
      start_at: evt.start_at,
      end_at: evt.end_at || evt.start_at,
      durationHours: Math.round(durationHours * 100) / 100,
      count_factor: countFactor,
      countedHours: Math.round(counted * 100) / 100,
      excludedHours: Math.round(excluded * 100) / 100,
      accumulatedUsedHours: Math.round(usedHours * 100) / 100,
      isOnDemurrage: allowedHours > 0 && usedHours > allowedHours,
      remarks: evt.remarks || '',
    });
  }

  // If no SOF events exist yet, return EVEN status with 0 USD balance (statement not started)
  if (sortedEvents.length === 0) {
    return {
      allowedHours: Math.round(allowedHours * 100) / 100,
      usedHours: 0,
      excludedHours: 0,
      netDiffHours: 0,
      status: 'EVEN',
      daysDecimal: 0,
      dailyRateApplied: 0,
      amountUsd: 0,
      laytimeCommencedAt,
      breakdown: [],
    };
  }

  // 4. Net difference & Demurrage / Despatch calculation
  const netDiffHours = Math.round((usedHours - allowedHours) * 100) / 100;
  let status = 'EVEN';
  let daysDecimal = 0;
  let dailyRateApplied = 0;
  let amountUsd = 0;

  if (netDiffHours > 0.005) {
    status = 'DEMURRAGE';
    daysDecimal = Math.round((netDiffHours / 24) * 10000) / 10000;
    dailyRateApplied = demRate;
    amountUsd = Math.round(daysDecimal * dailyRateApplied * 100) / 100;
  } else if (netDiffHours < -0.005) {
    status = 'DESPATCH';
    daysDecimal = Math.round((Math.abs(netDiffHours) / 24) * 10000) / 10000;
    dailyRateApplied = despRate;
    amountUsd = Math.round(daysDecimal * dailyRateApplied * 100) / 100;
  }

  return {
    allowedHours: Math.round(allowedHours * 100) / 100,
    usedHours: Math.round(usedHours * 100) / 100,
    excludedHours: Math.round(excludedHours * 100) / 100,
    netDiffHours,
    status,
    daysDecimal,
    dailyRateApplied,
    amountUsd,
    laytimeCommencedAt,
    breakdown,
  };
}
