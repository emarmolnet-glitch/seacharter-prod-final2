import type { MarketReportData } from "./market-report.js";

function escapeHtml(str: string): string {
  return String(str || "")
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;")
    .replace(/'/g, "&#039;");
}

export function renderSpotRatesSvg(data: MarketReportData): string {
  const spot = data.spotHistory;
  const classes = spot?.classes;
  const bdi = spot?.bdiKpi || (data.marketBenchmarks?.bdi ? {
    value: data.marketBenchmarks.bdi.value,
    changePct: data.marketBenchmarks.bdi.changePct,
    source: data.marketBenchmarks.dataBridgeSynced ? "DataBridge" : "Neon DB",
    recordDate: data.marketBenchmarks.bdi.updatedAt,
  } : null);

  const bdiValStr = bdi?.value !== null && bdi?.value !== undefined ? bdi.value.toLocaleString("en-US") : "N/D";
  const bdiChangeStr = bdi?.changePct !== null && bdi?.changePct !== undefined
    ? ` (${bdi.changePct >= 0 ? "+" : ""}${bdi.changePct.toFixed(1)}%)`
    : "";

  const mbSpot = data.marketBenchmarks?.tceSpotByClass;
  const getBenchItem = (name: string) => {
    if (!mbSpot) return null;
    const lower = name.toLowerCase();
    for (const key of Object.keys(mbSpot)) {
      if (key.toLowerCase() === lower) {
        return mbSpot[key];
      }
    }
    return null;
  };

  const capeBench = getBenchItem("Capesize");
  const panamaxBench = getBenchItem("Panamax");
  const supraBench = getBenchItem("Supramax");
  const handyBench = getBenchItem("Handysize");

  const capeRate = capeBench?.tce && capeBench.tce > 0 ? capeBench.tce : null;
  const panamaxRate = panamaxBench?.tce && panamaxBench.tce > 0 ? panamaxBench.tce : null;
  const supraRate = supraBench?.tce && supraBench.tce > 0 ? supraBench.tce : null;
  const handyRate = handyBench?.tce && handyBench.tce > 0 ? handyBench.tce : null;

  const hasDataBridgeTce = Boolean(capeRate || panamaxRate || supraRate || handyRate);

  const renderDataBridgeBarFallback = () => {
    const benchSeries = [
      { name: "Capesize", color: "#0284C7", rate: capeRate, changePct: capeBench?.changePct ?? null },
      { name: "Panamax", color: "#0D9488", rate: panamaxRate, changePct: panamaxBench?.changePct ?? null },
      { name: "Supramax", color: "#D97706", rate: supraRate, changePct: supraBench?.changePct ?? null },
      { name: "Handysize", color: "#059669", rate: handyRate, changePct: handyBench?.changePct ?? null },
    ];

    const maxVal = Math.max(...benchSeries.map((s) => s.rate || 0), 1000);
    const chartHeight = 105;
    const barW = 55;
    const gap = 45;
    const startX = 85;

    const bars = benchSeries.map((s, idx) => {
      const val = s.rate || 0;
      const barH = Math.max(4, Math.round((val / maxVal) * 70));
      const x = startX + idx * (barW + gap);
      const y = 88 - barH;
      const valStr = val > 0 ? `$${val.toLocaleString("en-US")}/d` : "N/D";
      return `
        <rect x="${x}" y="${y}" width="${barW}" height="${barH}" rx="3" fill="${s.color}" opacity="0.9" />
        <text x="${x + barW / 2}" y="${y - 4}" text-anchor="middle" font-size="7" font-weight="800" fill="#0F172A">${valStr}</text>
        <text x="${x + barW / 2}" y="100" text-anchor="middle" font-size="7" font-weight="700" fill="#334155">${s.name}</text>
      `;
    }).join("");

    const benchLegendHtml = benchSeries
      .map((s) => {
        const rateStr = s.rate !== null && s.rate > 0 ? `$${s.rate.toLocaleString("en-US")}/d` : "N/D";
        const deltaStr = s.changePct !== null ? ` (${s.changePct >= 0 ? "+" : ""}${s.changePct.toFixed(1)}%)` : "";
        return `<span><span class="legend-dot" style="background: ${s.color};"></span><strong>${s.name}</strong>: ${rateStr}${deltaStr}</span>`;
      })
      .join("");

    return `
      <div class="chart-container" style="break-inside: avoid; page-break-inside: avoid;">
        <div class="chart-header">
          <span class="chart-title">Comparativa de Tarifas Spot por Clase (DataBridge · Telemetría Actual)</span>
          <div style="display: flex; gap: 8px; align-items: center;">
            <div class="chart-legend">${benchLegendHtml}</div>
            <span class="bdi-kpi-badge">BDI: <strong>${bdiValStr} pts</strong>${bdiChangeStr}</span>
          </div>
        </div>
        <svg viewBox="0 0 480 ${chartHeight}" style="width: 100%; height: auto; max-height: 85px; display: block;">
          <line x1="45" y1="88" x2="445" y2="88" stroke="#E2E8F0" stroke-width="1.5" />
          ${bars}
        </svg>
      </div>
    `;
  };

  if (!classes) {
    if (hasDataBridgeTce) {
      return renderDataBridgeBarFallback();
    }
    return `
      <div class="chart-container" style="break-inside: avoid; page-break-inside: avoid;">
        <div class="chart-header">
          <span class="chart-title">Evolución de Tarifas SPOT (Neon Market Spot Rates)</span>
          <span class="bdi-kpi-badge">BDI: <strong>${bdiValStr} pts</strong>${bdiChangeStr}</span>
        </div>
        <svg viewBox="0 0 540 32" style="width: 100%; height: auto; max-height: 32px; display: block; margin: 4px 0;">
          <rect x="0" y="0" width="540" height="32" rx="4" fill="#F8FAFC" stroke="#E2E8F0" stroke-width="1" />
          <text x="270" y="20" text-anchor="middle" font-size="7" font-family="sans-serif" fill="#94A3B8">Sin lecturas históricas de tarifas SPOT registradas en Neon.</text>
        </svg>
      </div>
    `;
  }

  const seriesList = [
    { name: "Capesize", color: "#0284C7", hist: classes.capesize },
    { name: "Panamax", color: "#0D9488", hist: classes.panamax },
    { name: "Supramax", color: "#D97706", hist: classes.supramax },
    { name: "Handysize", color: "#059669", hist: classes.handysize },
  ];

  const allDatesSet = new Set<string>();
  for (const s of seriesList) {
    for (const r of s.hist.rates) {
      allDatesSet.add(r.date);
    }
  }
  const allDates = Array.from(allDatesSet).sort();

  if (allDates.length === 0) {
    if (hasDataBridgeTce) {
      return renderDataBridgeBarFallback();
    }
    return `
      <div class="chart-container" style="break-inside: avoid; page-break-inside: avoid;">
        <div class="chart-header">
          <span class="chart-title">Evolución de Tarifas SPOT (Neon Market Spot Rates)</span>
          <span class="bdi-kpi-badge">BDI: <strong>${bdiValStr} pts</strong>${bdiChangeStr}</span>
        </div>
        <svg viewBox="0 0 540 32" style="width: 100%; height: auto; max-height: 32px; display: block; margin: 4px 0;">
          <rect x="0" y="0" width="540" height="32" rx="4" fill="#F8FAFC" stroke="#E2E8F0" stroke-width="1" />
          <text x="270" y="20" text-anchor="middle" font-size="7" font-family="sans-serif" fill="#94A3B8">Sin lecturas históricas de tarifas SPOT registradas en Neon.</text>
        </svg>
      </div>
    `;
  }

  const legendHtml = seriesList
    .map((s) => {
      const rateStr = s.hist.latestRate !== null ? `$${s.hist.latestRate.toLocaleString("en-US")}/d` : "N/D";
      const deltaStr = s.hist.deltaPct !== null ? ` (${s.hist.deltaPct >= 0 ? "+" : ""}${s.hist.deltaPct.toFixed(1)}%)` : "";
      return `<span><span class="legend-dot" style="background: ${s.color};"></span><strong>${s.name}</strong>: ${rateStr}${deltaStr}</span>`;
    })
    .join("");

  // Single date bar chart comparison without inventing fake points
  if (allDates.length === 1) {
    const singleDate = allDates[0];
    const maxVal = Math.max(...seriesList.map((s) => s.hist.latestRate || 0), 1000);
    const chartHeight = 105;
    const barW = 55;
    const gap = 45;
    const startX = 85;

    const bars = seriesList.map((s, idx) => {
      const val = s.hist.latestRate || 0;
      const barH = Math.max(4, Math.round((val / maxVal) * 70));
      const x = startX + idx * (barW + gap);
      const y = 88 - barH;
      return `
        <rect x="${x}" y="${y}" width="${barW}" height="${barH}" rx="3" fill="${s.color}" opacity="0.9" />
        <text x="${x + barW / 2}" y="${y - 4}" text-anchor="middle" font-size="7" font-weight="800" fill="#0F172A">$${val.toLocaleString("en-US")}/d</text>
        <text x="${x + barW / 2}" y="100" text-anchor="middle" font-size="7" font-weight="700" fill="#334155">${s.name}</text>
      `;
    }).join("");

    return `
      <div class="chart-container" style="break-inside: avoid; page-break-inside: avoid;">
        <div class="chart-header">
          <span class="chart-title">Evolución Spot por Clase (Neon · Fecha Única: ${singleDate})</span>
          <div style="display: flex; gap: 8px; align-items: center;">
            <div class="chart-legend">${legendHtml}</div>
            <span class="bdi-kpi-badge">BDI: <strong>${bdiValStr} pts</strong>${bdiChangeStr}</span>
          </div>
        </div>
        <svg viewBox="0 0 540 ${chartHeight}" style="width: 100%; height: auto; max-height: 105px; display: block;">
          <line x1="50" y1="88" x2="500" y2="88" stroke="#CBD5E1" stroke-width="1" />
          ${bars}
        </svg>
      </div>
    `;
  }

  // Multiline SVG chart (2 or more dates)
  const width = 680;
  const height = 85;
  const padLeft = 45;
  const padRight = 20;
  const padTop = 10;
  const padBottom = 16;
  const plotW = width - padLeft - padRight;
  const plotH = height - padTop - padBottom;

  const allRates: number[] = [];
  for (const s of seriesList) {
    for (const r of s.hist.rates) {
      allRates.push(r.rate);
    }
  }
  const minR = Math.max(0, Math.floor(Math.min(...allRates) * 0.9));
  const maxR = Math.ceil(Math.max(...allRates) * 1.08) || 1000;
  const range = maxR - minR || 1;

  const gridCount = 3;
  let gridLines = "";
  for (let i = 0; i <= gridCount; i++) {
    const yVal = padTop + (plotH / gridCount) * i;
    const rateVal = Math.round(maxR - (range / gridCount) * i);
    gridLines += `
      <line x1="${padLeft}" y1="${yVal}" x2="${padLeft + plotW}" y2="${yVal}" stroke="#F1F5F9" stroke-width="1" stroke-dasharray="2,2"/>
      <text x="${padLeft - 6}" y="${yVal + 3}" text-anchor="end" font-size="5.5" font-family="monospace" fill="#94A3B8">$${rateVal.toLocaleString("en-US")}</text>
    `;
  }

  let dateTicks = "";
  const step = Math.max(1, Math.floor((allDates.length - 1) / Math.min(6, allDates.length - 1)));
  const sampledIndices = new Set<number>([0, allDates.length - 1]);
  for (let i = 0; i < allDates.length; i += step) {
    sampledIndices.add(i);
  }
  const sortedSampled = Array.from(sampledIndices).sort((a, b) => a - b);
  for (const idx of sortedSampled) {
    const dt = allDates[idx];
    const x = padLeft + (idx / (allDates.length - 1)) * plotW;
    const shortLabel = dt.slice(5).replace("-", "/"); // MM/DD
    dateTicks += `
      <line x1="${x}" y1="${padTop}" x2="${x}" y2="${padTop + plotH}" stroke="#F8FAFC" stroke-width="1"/>
      <text x="${x}" y="${padTop + plotH + 10}" text-anchor="middle" font-size="5.5" font-family="monospace" fill="#64748B">${shortLabel}</text>
    `;
  }

  let pathsHtml = "";
  for (const s of seriesList) {
    if (s.hist.rates.length === 0) continue;
    const points = s.hist.rates
      .map((r) => {
        const dateIdx = allDates.indexOf(r.date);
        if (dateIdx < 0) return null;
        const x = padLeft + (dateIdx / (allDates.length - 1)) * plotW;
        const y = padTop + plotH - ((r.rate - minR) / range) * plotH;
        return { x: Number(x.toFixed(1)), y: Number(y.toFixed(1)), rate: r.rate };
      })
      .filter((p): p is { x: number; y: number; rate: number } => p !== null);

    if (points.length >= 2) {
      const dPath = points.map((p, idx) => (idx === 0 ? `M ${p.x} ${p.y}` : `L ${p.x} ${p.y}`)).join(" ");
      pathsHtml += `<path d="${dPath}" fill="none" stroke="${s.color}" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"/>`;
    }
    for (const p of points) {
      pathsHtml += `<circle cx="${p.x}" cy="${p.y}" r="2.2" fill="${s.color}" stroke="#FFFFFF" stroke-width="1"/>`;
    }
  }

  return `
    <div class="chart-container" style="break-inside: avoid; page-break-inside: avoid;">
      <div class="chart-header">
        <span class="chart-title">Evolución Spot 30 Días (Baltic Spot Rates Neon)</span>
        <div style="display: flex; gap: 8px; align-items: center;">
          <div class="chart-legend">${legendHtml}</div>
          <span class="bdi-kpi-badge">BDI: <strong>${bdiValStr} pts</strong>${bdiChangeStr}</span>
        </div>
      </div>
      <svg viewBox="0 0 ${width} ${height}" style="width: 100%; height: auto; max-height: 85px; display: block;">
        ${gridLines}
        ${dateTicks}
        ${pathsHtml}
      </svg>
    </div>
  `;
}

export function renderBunkerPricesSvg(data: MarketReportData): string {
  const bunkerHist = data.bunkerHistory;
  const series = bunkerHist?.dailySeries || [];

  const latest = bunkerHist?.latestPrices || { vlsfo: null, ifo380: null, mgo: null, date: null };
  const vlsfoStr = latest.vlsfo ? `$${latest.vlsfo.toFixed(2)}` : (data.marketBenchmarks?.globalBunkers?.vlsfo ? `$${data.marketBenchmarks.globalBunkers.vlsfo.toFixed(2)}` : "N/D");
  const ifoStr = latest.ifo380 ? `$${latest.ifo380.toFixed(2)}` : (data.marketBenchmarks?.globalBunkers?.hsfo ? `$${data.marketBenchmarks.globalBunkers.hsfo.toFixed(2)}` : "N/D");
  const mgoStr = latest.mgo ? `$${latest.mgo.toFixed(2)}` : (data.marketBenchmarks?.globalBunkers?.mgo ? `$${data.marketBenchmarks.globalBunkers.mgo.toFixed(2)}` : "N/D");

  const legendHtml = `
    <span><span class="legend-dot" style="background: #10B981;"></span><strong>VLSFO</strong>: ${vlsfoStr}/TM</span>
    <span><span class="legend-dot" style="background: #6366F1;"></span><strong>IFO380</strong>: ${ifoStr}/TM</span>
    <span><span class="legend-dot" style="background: #F59E0B;"></span><strong>MGO</strong>: ${mgoStr}/TM</span>
  `;

  if (series.length === 0) {
    return `
      <div class="chart-container" style="break-inside: avoid; page-break-inside: avoid;">
        <div class="chart-header">
          <span class="chart-title">Evolución Precios de Búnker (Promedios Globales 30 Días)</span>
          <div class="chart-legend">${legendHtml}</div>
        </div>
        <svg viewBox="0 0 540 32" style="width: 100%; height: auto; max-height: 32px; display: block; margin: 4px 0;">
          <rect x="0" y="0" width="540" height="32" rx="4" fill="#F8FAFC" stroke="#E2E8F0" stroke-width="1" />
          <text x="270" y="20" text-anchor="middle" font-size="7" font-family="sans-serif" fill="#94A3B8">Sin lecturas históricas de búnkers en Neon para el periodo de 30 días.</text>
        </svg>
      </div>
    `;
  }

  const width = 680;
  const height = 85;
  const padLeft = 45;
  const padRight = 20;
  const padTop = 10;
  const padBottom = 16;
  const plotW = width - padLeft - padRight;
  const plotH = height - padTop - padBottom;

  const allPrices: number[] = [];
  for (const row of series) {
    if (row.vlsfo) allPrices.push(row.vlsfo);
    if (row.ifo380) allPrices.push(row.ifo380);
    if (row.mgo) allPrices.push(row.mgo);
  }
  const minP = Math.max(0, Math.floor((Math.min(...allPrices) || 400) * 0.9));
  const maxP = Math.ceil((Math.max(...allPrices) || 1200) * 1.05);
  const range = maxP - minP || 1;

  const gridCount = 3;
  let gridLines = "";
  for (let i = 0; i <= gridCount; i++) {
    const yVal = padTop + (plotH / gridCount) * i;
    const priceVal = Math.round(maxP - (range / gridCount) * i);
    gridLines += `
      <line x1="${padLeft}" y1="${yVal}" x2="${padLeft + plotW}" y2="${yVal}" stroke="#F1F5F9" stroke-width="1" stroke-dasharray="2,2"/>
      <text x="${padLeft - 6}" y="${yVal + 3}" text-anchor="end" font-size="5.5" font-family="monospace" fill="#94A3B8">$${priceVal}</text>
    `;
  }

  const numDates = series.length;
  let dateTicks = "";
  const step = Math.max(1, Math.floor((numDates - 1) / Math.min(6, numDates - 1)));
  const sampledIndices = new Set<number>([0, numDates - 1]);
  for (let i = 0; i < numDates; i += step) {
    sampledIndices.add(i);
  }
  const sortedSampled = Array.from(sampledIndices).sort((a, b) => a - b);
  for (const idx of sortedSampled) {
    const dt = series[idx].date;
    const x = numDates === 1 ? padLeft + plotW / 2 : padLeft + (idx / (numDates - 1)) * plotW;
    const shortLabel = dt.slice(5).replace("-", "/"); // MM/DD
    dateTicks += `
      <line x1="${x}" y1="${padTop}" x2="${x}" y2="${padTop + plotH}" stroke="#F8FAFC" stroke-width="1"/>
      <text x="${x}" y="${padTop + plotH + 10}" text-anchor="middle" font-size="5.5" font-family="monospace" fill="#64748B">${shortLabel}</text>
    `;
  }

  function buildLinePath(key: "vlsfo" | "ifo380" | "mgo", color: string): string {
    const pts = series
      .map((row, idx) => {
        const val = row[key];
        if (!val || val <= 0) return null;
        const x = numDates === 1 ? padLeft + plotW / 2 : padLeft + (idx / (numDates - 1)) * plotW;
        const y = padTop + plotH - ((val - minP) / range) * plotH;
        return { x: Number(x.toFixed(1)), y: Number(y.toFixed(1)) };
      })
      .filter((p): p is { x: number; y: number } => p !== null);

    if (pts.length === 0) return "";
    let res = "";
    if (pts.length >= 2) {
      const d = pts.map((p, i) => (i === 0 ? `M ${p.x} ${p.y}` : `L ${p.x} ${p.y}`)).join(" ");
      res += `<path d="${d}" fill="none" stroke="${color}" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"/>`;
    }
    for (const p of pts) {
      res += `<circle cx="${p.x}" cy="${p.y}" r="2.2" fill="${color}" stroke="#FFFFFF" stroke-width="1"/>`;
    }
    return res;
  }

  const vlsfoPath = buildLinePath("vlsfo", "#10B981");
  const ifoPath = buildLinePath("ifo380", "#6366F1");
  const mgoPath = buildLinePath("mgo", "#F59E0B");

  return `
    <div class="chart-container" style="break-inside: avoid; page-break-inside: avoid;">
      <div class="chart-header">
        <span class="chart-title">Evolución de Precios de Búnker (Promedios Globales 30 Días · USD/TM)</span>
        <div class="chart-legend">${legendHtml}</div>
      </div>
      <svg viewBox="0 0 ${width} ${height}" style="width: 100%; height: auto; max-height: 85px; display: block;">
        ${gridLines}
        ${dateTicks}
        ${vlsfoPath}
        ${ifoPath}
        ${mgoPath}
      </svg>
    </div>
  `;
}

function getCategoryBadge(categoria?: string | null): { label: string; cssClass: string } {
  const cat = String(categoria || "").toUpperCase();
  if (cat.includes("WAR") || cat.includes("JWC") || cat.includes("GEOPOLITICA") || cat.includes("CONFLICT")) {
    return { label: "WAR RISK", cssClass: "badge-cat-warrisk" };
  }
  if (cat.includes("NAVTEX") || cat.includes("AVISO") || cat.includes("SPOT") || cat.includes("METEOROLOG")) {
    return { label: "NAVTEX", cssClass: "badge-cat-navtex" };
  }
  if (cat.includes("SANCION") || cat.includes("SANCTION") || cat.includes("ARANCEL") || cat.includes("TARIFF")) {
    return { label: "SANCIONES", cssClass: "badge-cat-sanciones" };
  }
  return { label: "DISRUPCIÓN", cssClass: "badge-cat-disrupcion" };
}

export function renderGeopoliticalLogbookBlock(data: MarketReportData): string {
  const logbook = data.geopoliticalLogbook;
  const kpis = logbook?.kpis || { navtex: 0, warRiskJwc: 0, disrupciones: 0, sanciones: 0, total: 0 };
  const topAlerts = logbook?.topAlerts || [];

  const kpisHtml = `
    <div class="logbook-kpi-grid">
      <div class="logbook-kpi-pill">
        <span class="logbook-kpi-label">NAVTEX & Avisos</span>
        <span class="logbook-kpi-val">${kpis.navtex} activas</span>
      </div>
      <div class="logbook-kpi-pill logbook-kpi-pill-red">
        <span class="logbook-kpi-label">War Risk / JWC</span>
        <span class="logbook-kpi-val">${kpis.warRiskJwc} activas</span>
      </div>
      <div class="logbook-kpi-pill logbook-kpi-pill-amber">
        <span class="logbook-kpi-label">Disrupciones Portuarias</span>
        <span class="logbook-kpi-val">${kpis.disrupciones} activas</span>
      </div>
      <div class="logbook-kpi-pill logbook-kpi-pill-purple">
        <span class="logbook-kpi-label">Sanciones & Aranceles</span>
        <span class="logbook-kpi-val">${kpis.sanciones} activas</span>
      </div>
    </div>
  `;

  let alertsRowsHtml = "";
  if (topAlerts.length > 0) {
    alertsRowsHtml = topAlerts.map((a) => {
      const rawNivel = String(a.nivel || "").toUpperCase();
      const badgeClass =
        rawNivel === "ALTA" || rawNivel === "ALTO" || rawNivel === "CRITICO" || rawNivel === "CRÍTICO"
          ? "badge-risk-high"
          : rawNivel === "BAJA" || rawNivel === "BAJO"
          ? "badge-risk-ok"
          : "badge-risk-warn";

      const catBadge = getCategoryBadge(a.categoria);
      const cleanTitular = escapeHtml(a.titular.length > 220 ? a.titular.slice(0, 220) + "..." : a.titular);
      const cleanExtract = a.extracto
        ? `<div class="sub-text" style="font-size: 6.8pt; line-height: 1.35; margin-top: 2px;">${escapeHtml(a.extracto.length > 280 ? a.extracto.slice(0, 280) + "..." : a.extracto)}</div>`
        : "";

      return `
        <tr>
          <td class="col-center font-mono text-muted" style="white-space: nowrap;">${escapeHtml(a.fechaPublicacion)}</td>
          <td class="col-cat">
            <div style="margin-bottom: 2px;"><span class="badge-cat ${catBadge.cssClass}">${catBadge.label}</span></div>
            <strong>${escapeHtml(a.corredorPuerto)}</strong>
          </td>
          <td><strong>${cleanTitular}</strong>${cleanExtract}</td>
          <td class="col-center"><span class="badge ${badgeClass}">${a.nivel}</span></td>
        </tr>
      `;
    }).join("");
  } else {
    alertsRowsHtml = `
      <tr>
        <td colspan="4" class="col-center empty-state-row">
          Sin alertas geopolíticas ni avisos NAVTEX registrados en Neon.
        </td>
      </tr>
    `;
  }

  return `
    <div class="section-title">Alertas Operativas y Geopolítica Marítima (Market Logbook & NAVTEX)</div>
    ${kpisHtml}
    <table class="market-table logbook-table">
      <thead>
        <tr>
          <th style="width: 75px;" class="col-center">Fecha</th>
          <th style="width: 155px;">Categoría & Corredor / Puerto</th>
          <th>Titular & Contexto Operativo</th>
          <th class="col-center" style="width: 85px;">Nivel / Impacto</th>
        </tr>
      </thead>
      <tbody>
        ${alertsRowsHtml}
      </tbody>
    </table>
  `;
}

export function buildMarketReportHtmlTemplate(data: MarketReportData): string {
  const formattedDate = new Date(data.generatedAt).toLocaleDateString("es-ES", {
    weekday: "long",
    year: "numeric",
    month: "long",
    day: "numeric",
    hour: "2-digit",
    minute: "2-digit",
  });

  const formattedNarrative = (data.executiveNarrative || "")
    .replace(/\*\*(.*?)\*\*/g, "<strong>$1</strong>");

  // Format operations breakdown with strict singular/plural concordance
  const opBreakdownParts: string[] = [];
  if (data.dossiersCount > 0) {
    opBreakdownParts.push(`${data.dossiersCount} ${data.dossiersCount === 1 ? "expediente" : "expedientes"}`);
  }
  if (data.inquiriesCount > 0) {
    opBreakdownParts.push(`${data.inquiriesCount} ${data.inquiriesCount === 1 ? "cotización" : "cotizaciones"}`);
  }
  if (data.voyagesCount > 0) {
    opBreakdownParts.push(`${data.voyagesCount} ${data.voyagesCount === 1 ? "viaje" : "viajes"}`);
  }
  const opBreakdownStr = opBreakdownParts.length > 0 ? opBreakdownParts.join(" · ") : "0 operaciones";

  // Category Rows (Only real categories with max 4 visible routes)
  const categoryRows = data.categories.length > 0
    ? data.categories
        .map((cat) => {
          const trendSign = cat.weeklyTrendPercent !== null && cat.weeklyTrendPercent >= 0 ? "+" : "";
          const trendClass =
            cat.weeklyTrendPercent === null
              ? "trend-neutral"
              : cat.weeklyTrendPercent >= 0
              ? "trend-up"
              : "trend-down";
          const trendLabel = cat.weeklyTrendPercent !== null ? `${trendSign}${cat.weeklyTrendPercent.toFixed(1)}%` : "N/D";

          const freightLabel = cat.avgFreightGrossPerTon !== null ? `$ ${cat.avgFreightGrossPerTon.toFixed(2)} /TM` : "N/D";
          const tceLabel = cat.avgTcePerDay !== null ? `$ ${cat.avgTcePerDay.toLocaleString("en-US")} /día` : "N/D";

          const riskClass =
            cat.riskStatus === "ALTO RIESGO"
              ? "badge-risk-high"
              : cat.riskStatus === "PRECAUCIÓN"
              ? "badge-risk-warn"
              : "badge-risk-ok";

          let routesLabel = "Ruta libre / Operativa SPOT";
          if (cat.primaryRoutes.length > 0) {
            const visible = cat.primaryRoutes.slice(0, 4);
            const remaining = cat.primaryRoutes.length - 4;
            routesLabel = visible.join(" · ");
            if (remaining > 0) {
              routesLabel += ` (+${remaining} ${remaining === 1 ? "ruta" : "rutas"})`;
            }
          }

          return `
          <tr>
            <td class="col-cat">
              <strong>${cat.category}</strong>
              <div class="sub-text">${routesLabel}</div>
            </td>
            <td class="col-vessel">${cat.dominantVesselType}</td>
            <td class="col-num"><strong>${freightLabel}</strong></td>
            <td class="col-num ${trendClass}">${trendLabel}</td>
            <td class="col-num">${tceLabel}</td>
            <td class="col-center"><span class="sim-pill">${cat.simulationCount}</span></td>
            <td class="col-center"><span class="badge ${riskClass}">${cat.riskStatus}</span></td>
          </tr>
        `;
        })
        .join("")
    : `
      <tr>
        <td colspan="7" class="col-center empty-state-row">
          Sin operaciones registradas en el periodo de ${data.daysAnalyzed} días.
        </td>
      </tr>
    `;

  // Thermometer HTML
  let thermometerHtml = "";
  if (data.thermometer.ballastRatioPercent !== null && data.thermometer.repositioningEfficiencyScore !== null) {
    const thermometerClass =
      data.thermometer.statusLabel === "ALTO RIESGO DE REPOSICIONAMIENTO"
        ? "thermometer-high"
        : data.thermometer.statusLabel === "MODERADO"
        ? "thermometer-warn"
        : "thermometer-ok";

    thermometerHtml = `
      <div class="thermometer-container ${thermometerClass}">
        <div class="thermometer-header">
          <span class="thermometer-title">Eficiencia de Flujo de Reposicionamiento: ${data.thermometer.repositioningEfficiencyScore} / 100</span>
          <span class="badge ${thermometerClass === "thermometer-high" ? "badge-risk-high" : thermometerClass === "thermometer-warn" ? "badge-risk-warn" : "badge-risk-ok"}">
            ${data.thermometer.statusLabel}
          </span>
        </div>
        <div class="gauge-bar-bg">
          <div class="gauge-bar-fill" style="width: ${data.thermometer.repositioningEfficiencyScore}%;"></div>
        </div>
        <div class="gauge-labels">
          <span>0% Alto Lastre</span>
          <span>Ratio de Lastre Real: ${data.thermometer.ballastRatioPercent}%</span>
          <span>100% Eficiencia Óptima</span>
        </div>
        <div class="thermometer-desc">
          ${data.thermometer.description}
        </div>
      </div>
    `;
  } else {
    thermometerHtml = `
      <div class="thermometer-container thermometer-neutral">
        <div class="thermometer-header">
          <span class="thermometer-title">Termómetro Operativo y Reposicionamiento (DSS Auto-Ballast)</span>
          <span class="badge badge-risk-neutral">SIN TELEMETRÍA</span>
        </div>
        <div class="thermometer-desc text-muted">
          ${data.thermometer.description}
        </div>
      </div>
    `;
  }

  // TCE Spot Table (Dynamically hides Time Charter Base if no baseTc delivered by DataBridge)
  const spot = data.marketBenchmarks?.tceSpotByClass;
  const spotList = [
    { name: "Capesize", data: spot?.capesize },
    { name: "Panamax", data: spot?.panamax },
    { name: "Supramax", data: spot?.supramax },
    { name: "Handysize", data: spot?.handysize },
  ];
  const hasAnyBaseTc = spotList.some(({ data: clsData }) => clsData?.baseTc !== null && clsData?.baseTc !== undefined);

  const spotRows = spotList
    .map(({ name, data: clsData }) => {
      const tceStr = clsData?.tce !== null && clsData?.tce !== undefined ? `$ ${clsData.tce.toLocaleString("en-US")} /día` : "N/D";
      const baseStr = clsData?.baseTc !== null && clsData?.baseTc !== undefined ? `$ ${clsData.baseTc.toLocaleString("en-US")} /día` : "N/D";
      const changeStr = clsData?.changePct !== null && clsData?.changePct !== undefined ? `${clsData.changePct >= 0 ? "+" : ""}${clsData.changePct.toFixed(1)}%` : "—";
      const sourceStr = clsData?.source ? `${clsData.source}` : (data.marketBenchmarks?.dataBridgeSynced ? "DataBridge Hub" : "N/D");
      const dateStr = clsData?.updatedAt ? clsData.updatedAt.slice(0, 10) : "—";

      const baseCell = hasAnyBaseTc ? `<td class="col-num">${baseStr}</td>` : "";

      return `
      <tr>
        <td class="col-cat"><strong>${name}</strong></td>
        <td class="col-num"><strong>${tceStr}</strong></td>
        ${baseCell}
        <td class="col-center">${changeStr}</td>
        <td class="col-center text-muted">${sourceStr}</td>
        <td class="col-center text-muted">${dateStr}</td>
      </tr>
    `;
    })
    .join("");

  // Top Hub Bunkers Table (Show up to 6-8 rows with Page 2 space)
  const hubRows = data.marketBenchmarks?.topHubBunkers && data.marketBenchmarks.topHubBunkers.length > 0
    ? data.marketBenchmarks.topHubBunkers
        .slice(0, 8)
        .map(
          (h) => `
        <tr>
          <td class="col-cat"><strong>${h.hubName}</strong></td>
          <td class="col-center font-mono">${h.fuelGrade}</td>
          <td class="col-num"><strong>$ ${(Number(h.priceUsd ?? (h as any).price ?? 0)).toFixed(2)}</strong> /TM</td>
          <td class="col-center text-muted">${h.source || "Neon Log"}</td>
          <td class="col-center text-muted">${h.createdAt}</td>
        </tr>
      `
        )
        .join("")
    : `
      <tr>
        <td colspan="5" class="col-center empty-state-row">
          Sin lecturas recientes en el registro histórico de búnkers de Neon.
        </td>
      </tr>
    `;

  // Real Alerts HTML
  let alertsContent = "";
  if (data.riskAlerts.realOperationalAlerts.length > 0) {
    alertsContent = data.riskAlerts.realOperationalAlerts
      .map(
        (a) => `
      <div class="risk-card risk-card-jwc">
        <div class="risk-card-header">
          <span class="risk-title"><i class="icon">⚠️</i> Alerta Real en ${a.reference}</span>
          <span class="badge badge-risk-warn">${a.type}</span>
        </div>
        <div class="risk-desc">${a.description}</div>
        <div class="risk-impact">Registrado: ${a.detectedAt}</div>
      </div>
    `
      )
      .join("");
  } else {
    alertsContent = `
      <div class="empty-state-box">
        No se han detectado alertas operativas de alto lastre ni primas JWLA activadas en las operaciones del periodo.
      </div>
    `;
  }

  // Backwards compatibility check for tests inspecting riskAlerts.jwcZones
  const jwcLength = data.riskAlerts?.jwcZones ? data.riskAlerts.jwcZones.length : 0;
  const legacyJwcRows = jwcLength > 0
    ? data.riskAlerts.jwcZones.map((z: any) => `<div>${z.zone}</div>`).join("")
    : "";

  const bdi = data.marketBenchmarks?.bdi;
  const bdiValueStr = bdi?.value !== null && bdi?.value !== undefined ? bdi.value.toLocaleString("en-US") : "N/D";
  const bdiChangeStr = bdi?.changePct !== null && bdi?.changePct !== undefined ? ` (${bdi.changePct >= 0 ? "+" : ""}${bdi.changePct.toFixed(1)}%)` : "";

  const globalBunkers = data.marketBenchmarks?.globalBunkers;
  const vlsfoStr = globalBunkers?.vlsfo ? `$ ${globalBunkers.vlsfo.toFixed(2)}` : "N/D";
  const hsfoStr = globalBunkers?.hsfo ? `$ ${globalBunkers.hsfo.toFixed(2)}` : "N/D";
  const mgoStr = globalBunkers?.mgo ? `$ ${globalBunkers.mgo.toFixed(2)}` : "N/D";

  const carbon = data.marketBenchmarks?.carbonPrice;
  const carbonStr = carbon?.priceUsd !== null && carbon?.priceUsd !== undefined ? `$ ${carbon.priceUsd.toFixed(2)} /tCO2e` : "N/D";

  const avgFreightStr = data.globalAvgFreightGross !== null ? `$ ${data.globalAvgFreightGross.toFixed(2)}` : "N/D";
  const avgTceStr = data.globalAvgTce !== null ? `$ ${data.globalAvgTce.toLocaleString("en-US")}` : "N/D";

  const avgFreightSub = data.globalAvgFreightGross !== null
    ? "$/TM (All-In FIOST)"
    : data.totalSimulations > 0
    ? "Sin flete computable"
    : "Sin operaciones";

  const avgTceSub = data.globalAvgTce !== null
    ? "USD / día navegación"
    : data.totalSimulations > 0
    ? "Sin TCE computable"
    : "Sin operaciones";

  const spotHist = data.spotHistory;
  const deltaPct = spotHist?.overallDeltaPct ?? (spotHist as any)?.deltaPct ?? null;
  let trendValStr = "▬ Estable";
  let trendTextClass = "trend-neutral";
  let trendCardClass = "kpi-card-blue";
  let marketBalanceBadgeHtml = '<span class="badge badge-risk-neutral">MERCADO EQUILIBRADO (Balanced)</span>';

  if (deltaPct !== null) {
    if (deltaPct > 2) {
      trendValStr = `▲ Alcista (+${deltaPct.toFixed(1)}%)`;
      trendTextClass = "trend-up";
      trendCardClass = "kpi-card-green";
      marketBalanceBadgeHtml = '<span class="badge badge-risk-ok">FAVORECE AL ARMADOR (Owners\' Market)</span>';
    } else if (deltaPct < -2) {
      trendValStr = `▼ Bajista (${deltaPct.toFixed(1)}%)`;
      trendTextClass = "trend-down";
      trendCardClass = "kpi-card-red";
      marketBalanceBadgeHtml = '<span class="badge badge-risk-high">FAVORECE AL FLETADOR (Charterers\' Market)</span>';
    } else {
      trendValStr = `▬ Estable (${deltaPct >= 0 ? "+" : ""}${deltaPct.toFixed(1)}%)`;
      trendTextClass = "trend-neutral";
      trendCardClass = "kpi-card-blue";
      marketBalanceBadgeHtml = '<span class="badge badge-balance">MERCADO EQUILIBRADO (Balanced)</span>';
    }
  } else {
    trendValStr = "▬ Estable";
    trendTextClass = "trend-neutral";
    trendCardClass = "kpi-card-blue";
    marketBalanceBadgeHtml = '<span class="badge badge-risk-neutral">MERCADO EQUILIBRADO (Balanced)</span>';
  }

  const spotSvgHtml = renderSpotRatesSvg(data);
  const bunkerSvgHtml = renderBunkerPricesSvg(data);
  const geopoliticalHtml = renderGeopoliticalLogbookBlock(data);

  return `<!DOCTYPE html>
<html lang="es">
<head>
  <meta charset="UTF-8">
  <title>SeaCharter Core PRO - Market Report - ${data.reportId}</title>
  <style>
    @page {
      size: A4;
      margin: 8mm 10mm;
    }
    * {
      box-sizing: border-box;
      margin: 0;
      padding: 0;
    }
    body {
      font-family: -apple-system, BlinkMacSystemFont, "Segoe UI", Roboto, Helvetica, Arial, sans-serif;
      color: #0F172A;
      background: #FFFFFF;
      font-size: 8.5pt;
      line-height: 1.35;
      -webkit-print-color-adjust: exact;
      print-color-adjust: exact;
    }

    .page-break {
      page-break-before: always;
      break-before: page;
    }

    .top-accent-line {
      height: 3px;
      background: linear-gradient(90deg, #00875A 0%, #0284C7 50%, #0F172A 100%);
    }

    .header {
      background: #FFFFFF;
      padding: 8px 16px;
      display: flex;
      justify-content: space-between;
      align-items: center;
      border-bottom: 1.5px solid #E2E8F0;
    }
    .header-logo-group {
      display: flex;
      align-items: center;
      gap: 10px;
    }
    .header-logo-badge {
      width: 32px;
      height: 32px;
      background: #ECFDF5;
      border: 1.5px solid #10B981;
      border-radius: 6px;
      display: flex;
      align-items: center;
      justify-content: center;
      font-weight: 900;
      color: #00875A;
      font-size: 13px;
      letter-spacing: -0.5px;
    }
    .header-brand h1 {
      font-size: 12pt;
      font-weight: 800;
      color: #0F172A;
      letter-spacing: -0.2px;
      text-transform: uppercase;
    }
    .header-brand p {
      font-size: 7.5pt;
      color: #0284C7;
      font-weight: 600;
    }
    .header-meta {
      text-align: right;
    }
    .header-report-id {
      display: inline-block;
      background: #F0F9FF;
      border: 1px solid #BAE6FD;
      padding: 2px 8px;
      border-radius: 4px;
      font-family: monospace;
      font-size: 7.5pt;
      font-weight: 800;
      color: #0284C7;
      margin-bottom: 2px;
    }
    .header-date {
      font-size: 7pt;
      color: #64748B;
      font-weight: 500;
    }

    .container {
      padding: 4px 14px;
    }

    /* KPI Summary Row */
    .kpi-grid {
      display: grid;
      grid-template-columns: repeat(4, 1fr);
      gap: 6px;
      margin-bottom: 6px;
    }
    .kpi-card {
      background: #FFFFFF;
      border: 1px solid #E2E8F0;
      border-top: 3px solid #00875A;
      border-radius: 5px;
      padding: 5px 8px;
      box-shadow: 0 1px 2px rgba(0, 0, 0, 0.02);
    }
    .kpi-card-blue { border-top-color: #0284C7; }
    .kpi-card-slate { border-top-color: #334155; }
    .kpi-card-amber { border-top-color: #D97706; }
    .kpi-card-green { border-top-color: #10B981; }
    .kpi-card-red { border-top-color: #EF4444; }

    .chart-container {
      background: #FFFFFF;
      border: 1px solid #E2E8F0;
      border-radius: 5px;
      padding: 6px 10px;
      margin-bottom: 7px;
      break-inside: avoid;
      page-break-inside: avoid;
    }
    .chart-header {
      display: flex;
      justify-content: space-between;
      align-items: center;
      margin-bottom: 3px;
    }
    .chart-title {
      font-size: 7pt;
      font-weight: 800;
      color: #0F172A;
      text-transform: uppercase;
      letter-spacing: 0.2px;
    }
    .chart-legend {
      display: flex;
      gap: 8px;
      font-size: 6.5pt;
      color: #475569;
    }
    .legend-dot {
      display: inline-block;
      width: 6px;
      height: 6px;
      border-radius: 50%;
      margin-right: 3px;
      vertical-align: middle;
    }
    .bdi-kpi-badge {
      background: #FEF3C7;
      color: #B45309;
      border: 1px solid #FDE68A;
      padding: 1px 6px;
      border-radius: 3px;
      font-size: 6.5pt;
      font-weight: 800;
      font-family: monospace;
      white-space: nowrap;
    }

    .logbook-kpi-grid {
      display: grid;
      grid-template-columns: repeat(4, 1fr);
      gap: 5px;
      margin-bottom: 4px;
    }
    .logbook-kpi-pill {
      background: #F8FAFC;
      border: 1px solid #E2E8F0;
      border-left: 3px solid #0284C7;
      border-radius: 4px;
      padding: 2.5px 6px;
      display: flex;
      justify-content: space-between;
      align-items: center;
    }
    .logbook-kpi-pill-red { border-left-color: #EF4444; }
    .logbook-kpi-pill-amber { border-left-color: #F59E0B; }
    .logbook-kpi-pill-purple { border-left-color: #8B5CF6; }
    .logbook-kpi-label { font-size: 6pt; font-weight: 700; color: #64748B; text-transform: uppercase; }
    .logbook-kpi-val { font-size: 7pt; font-weight: 800; color: #0F172A; }
    .logbook-table th { font-size: 6.5pt; padding: 3px 6px; }
    .logbook-table td { font-size: 7pt; padding: 3px 6px; }
    .badge-cat {
      display: inline-block;
      padding: 1px 5px;
      border-radius: 3px;
      font-size: 6pt;
      font-weight: 800;
      letter-spacing: 0.3px;
      text-transform: uppercase;
      white-space: nowrap;
    }
    .badge-cat-warrisk { background: #FEE2E2; color: #991B1B; border: 1px solid #FECACA; }
    .badge-cat-navtex { background: #E0F2FE; color: #075985; border: 1px solid #BAE6FD; }
    .badge-cat-sanciones { background: #F3E8FF; color: #6B21A8; border: 1px solid #E9D5FF; }
    .badge-cat-disrupcion { background: #FEF3C7; color: #92400E; border: 1px solid #FDE68A; }
    .kpi-label {
      font-size: 6.5pt;
      text-transform: uppercase;
      font-weight: 800;
      color: #64748B;
      letter-spacing: 0.4px;
    }
    .kpi-value {
      font-size: 11pt;
      font-weight: 900;
      color: #0F172A;
      margin-top: 1px;
      font-family: monospace;
    }
    .kpi-sub {
      font-size: 6.5pt;
      color: #059669;
      font-weight: 600;
      margin-top: 1px;
    }

    .section-title {
      font-size: 7.5pt;
      font-weight: 800;
      color: #0F172A;
      text-transform: uppercase;
      border-bottom: 1.5px solid #E2E8F0;
      padding-bottom: 1px;
      margin-bottom: 4px;
      display: flex;
      align-items: center;
      gap: 5px;
      letter-spacing: 0.2px;
    }
    .section-title::before {
      content: "";
      display: inline-block;
      width: 4px;
      height: 9px;
      background: #00875A;
      border-radius: 2px;
    }

    .exec-summary-box {
      background: #F8FAFC;
      border: 1px solid #E2E8F0;
      border-left: 3.5px solid #00875A;
      border-radius: 5px;
      padding: 6px 10px;
      margin-bottom: 6px;
      font-size: 7.5pt;
      color: #1E293B;
      line-height: 1.4;
    }

    table.market-table {
      width: 100%;
      border-collapse: collapse;
      font-size: 7pt;
      background: #FFFFFF;
      border: 1px solid #E2E8F0;
      margin-bottom: 5px;
    }
    table.market-table th {
      background: #F1F5F9;
      color: #1E293B;
      text-align: left;
      padding: 3px 6px;
      font-size: 6.5pt;
      text-transform: uppercase;
      font-weight: 800;
      letter-spacing: 0.2px;
      border-bottom: 1.5px solid #CBD5E1;
    }
    table.market-table th.col-num { text-align: right; }
    table.market-table th.col-center { text-align: center; }
    table.market-table td {
      padding: 3px 6px;
      border-bottom: 1px solid #E2E8F0;
      vertical-align: middle;
      color: #1E293B;
    }
    table.market-table tr:nth-child(even) td { background: #F8FAFC; }
    .col-cat strong { color: #0F172A; font-size: 7.5pt; }
    .sub-text { font-size: 6.5pt; color: #64748B; margin-top: 1px; }
    .col-vessel { font-size: 7pt; color: #334155; font-weight: 600; }
    .trend-up { color: #16A34A; font-weight: 800; }
    .trend-down { color: #DC2626; font-weight: 800; }
    .trend-neutral { color: #64748B; font-weight: 600; }
    .sim-pill {
      background: #F0F9FF;
      color: #0284C7;
      border: 1px solid #BAE6FD;
      padding: 1px 6px;
      border-radius: 8px;
      font-weight: 800;
      font-size: 7pt;
    }

    .badge {
      display: inline-block;
      padding: 1px 6px;
      border-radius: 3px;
      font-size: 6.5pt;
      font-weight: 800;
      text-transform: uppercase;
    }
    .badge-risk-ok { background: #ECFDF5; color: #15803D; border: 1px solid #A7F3D0; }
    .badge-risk-warn { background: #FEF3C7; color: #B45309; border: 1px solid #FDE68A; }
    .badge-risk-high { background: #FEE2E2; color: #B91C1C; border: 1px solid #FECACA; }
    .badge-risk-neutral { background: #F1F5F9; color: #475569; border: 1px solid #CBD5E1; }

    .thermometer-container {
      background: #FFFFFF;
      border: 1px solid #E2E8F0;
      border-radius: 5px;
      padding: 8px 12px;
      margin-bottom: 10px;
    }
    .thermometer-header {
      display: flex;
      justify-content: space-between;
      align-items: center;
      margin-bottom: 6px;
    }
    .thermometer-title {
      font-size: 7.5pt;
      font-weight: 800;
      color: #0F172A;
      text-transform: uppercase;
    }
    .gauge-bar-bg {
      height: 8px;
      background: #E2E8F0;
      border-radius: 4px;
      overflow: hidden;
      margin-bottom: 4px;
    }
    .gauge-bar-fill { height: 100%; border-radius: 4px; }
    .thermometer-ok .gauge-bar-fill { background: linear-gradient(90deg, #10B981, #059669); }
    .thermometer-warn .gauge-bar-fill { background: linear-gradient(90deg, #F59E0B, #D97706); }
    .thermometer-high .gauge-bar-fill { background: linear-gradient(90deg, #EF4444, #B91C1C); }
    .gauge-labels {
      display: flex;
      justify-content: space-between;
      font-size: 6.5pt;
      color: #64748B;
      font-weight: 700;
      text-transform: uppercase;
    }
    .thermometer-desc { font-size: 7pt; color: #475569; margin-top: 4px; }

    .notice-box {
      background: #F8FAFC;
      border: 1px solid #E2E8F0;
      border-left: 3px solid #0284C7;
      border-radius: 4px;
      padding: 6px 10px;
      margin-bottom: 8px;
      font-size: 7pt;
      color: #334155;
      line-height: 1.35;
    }

    .risk-card {
      background: #FFFFFF;
      border: 1px solid #E2E8F0;
      border-left: 3px solid #F59E0B;
      border-radius: 4px;
      padding: 6px 8px;
      margin-bottom: 5px;
    }
    .risk-card-jwc { border-left-color: #EF4444; }
    .risk-card-header {
      display: flex;
      justify-content: space-between;
      align-items: center;
      margin-bottom: 2px;
    }
    .risk-title { font-size: 7.5pt; font-weight: 800; color: #0F172A; }
    .risk-desc { font-size: 7pt; color: #475569; margin-bottom: 2px; }
    .risk-impact { font-size: 6.5pt; color: #64748B; }

    .empty-state-row {
      padding: 12px !important;
      color: #64748B;
      font-style: italic;
      font-size: 7.5pt;
    }
    .empty-state-box {
      background: #F8FAFC;
      border: 1px dashed #CBD5E1;
      border-radius: 5px;
      padding: 8px;
      text-align: center;
      color: #64748B;
      font-size: 7.5pt;
      margin-bottom: 8px;
    }

    .footer {
      border-top: 1px solid #E2E8F0;
      padding-top: 6px;
      margin-top: 8px;
      display: flex;
      justify-content: space-between;
      align-items: center;
      font-size: 6.5pt;
      color: #64748B;
    }
    .footer-left strong { color: #00875A; }
    .text-muted { color: #64748B; }
    .font-mono { font-family: monospace; }
  </style>
</head>
<body>

  <!-- ===================================================================== -->
  <!-- PÁGINA 1: RESUMEN OPERATIVO REAL (SEACHARTER CORE PRO)                -->
  <!-- ===================================================================== -->
  <div class="top-accent-line"></div>
  <header class="header">
    <div class="header-logo-group">
      <div class="header-logo-badge">SC</div>
      <div class="header-brand">
        <h1>SeaCharter Core PRO</h1>
        <p>Reporte de Mercado & Auditoría de Operaciones</p>
      </div>
    </div>
    <div class="header-meta">
      <div class="header-report-id">${data.reportId}</div>
      <div class="header-date">Emisión: ${formattedDate}</div>
      <div class="header-date">Periodo analizado: ${data.periodStart} al ${data.periodEnd} (${data.daysAnalyzed} días)</div>
    </div>
  </header>

  <div class="container">

    <!-- KPI Row -->
    <div class="kpi-grid">
      <div class="kpi-card">
        <div class="kpi-label">Flete Promedio Gross</div>
        <div class="kpi-value">${avgFreightStr}</div>
        <div class="kpi-sub">${avgFreightSub}</div>
      </div>
      <div class="kpi-card ${trendCardClass}">
        <div class="kpi-label">Tendencia de Mercado</div>
        <div class="kpi-value ${trendTextClass}">${trendValStr}</div>
        <div class="kpi-sub" style="margin-top: 2px;">${marketBalanceBadgeHtml}</div>
      </div>
      <div class="kpi-card kpi-card-slate">
        <div class="kpi-label">Operaciones Auditadas</div>
        <div class="kpi-value">${data.totalSimulations}</div>
        <div class="kpi-sub">${opBreakdownStr}</div>
      </div>
      <div class="kpi-card kpi-card-amber">
        <div class="kpi-label">Baltic Dry Index (BDI)</div>
        <div class="kpi-value">${bdiValueStr}</div>
        <div class="kpi-sub">${data.marketBenchmarks?.dataBridgeSynced ? `DataBridge Spot${bdiChangeStr}` : "No sincronizado"}</div>
      </div>
    </div>

    <!-- Resumen Ejecutivo Real -->
    <div class="section-title">Resumen Ejecutivo de Operaciones Reales</div>
    <div class="exec-summary-box">
      ${formattedNarrative}
    </div>

    <!-- Tabla Dinámica de Categorías y Rutas Reales -->
    <div class="section-title">Índice Multicategoría y Operaciones del Periodo</div>
    <table class="market-table">
      <thead>
        <tr>
          <th>Categoría / Rutas Auditadas</th>
          <th>Tipo de Buque</th>
          <th class="col-num">Flete Gross ($/TM)</th>
          <th class="col-num">Tendencia Semanal</th>
          <th class="col-num">TCE Promedio ($/día)</th>
          <th class="col-center">Operaciones</th>
          <th class="col-center">Estado de Riesgo</th>
        </tr>
      </thead>
      <tbody>
        ${categoryRows}
      </tbody>
    </table>

    <!-- Termómetro Operativo y Reposicionamiento (DSS Auto-Ballast) -->
    <div class="section-title">Termómetro Operativo y Reposicionamiento (DSS Auto-Ballast)</div>
    ${thermometerHtml}

    <!-- Footer Página 1 -->
    <footer class="footer">
      <div class="footer-left">
        <strong>SeaCharter Core PRO</strong> · Operaciones auditadas en Neon (${data.totalSimulations} registros) · Política Zero-Fake
      </div>
      <div class="footer-right">
        Página 1 de 3 · Continúa en Página 2 con Inteligencia DataBridge
      </div>
    </footer>

  </div>

  <!-- ===================================================================== -->
  <!-- PÁGINA 2: INTELIGENCIA DE MERCADO REAL (DATABRIDGE & NEON LOGS)       -->
  <!-- ===================================================================== -->
  <div class="page-break" style="page-break-before: always; break-before: page;"></div>
  <div class="top-accent-line"></div>
  <header class="header">
    <div class="header-logo-group">
      <div class="header-logo-badge">SC</div>
      <div class="header-brand">
        <h1>SeaCharter Core PRO</h1>
        <p>Telemetría de Mercado SPOT, Búnker & Trazabilidad DataBridge</p>
      </div>
    </div>
    <div class="header-meta">
      <div class="header-report-id">${data.reportId}</div>
      <div class="header-date">Sincronización: ${data.marketBenchmarks?.dataBridgeSynced ? "DataBridge En Vivo" : "Local / Offline"}</div>
      <div class="header-date">Carbono EU ETS: ${carbonStr}</div>
    </div>
  </header>

  <div class="container">

    <!-- Bloque 1: Índices SPOT y Evolución por Clase (Neon) -->
    <div class="section-title">Evolución de Tarifas SPOT por Clase & Baltic Dry Index (BDI)</div>
    ${spotSvgHtml}
    <table class="market-table">
      <thead>
        <tr>
          <th>Clase de Buque</th>
          <th class="col-num">TCE SPOT Teórico</th>
          ${hasAnyBaseTc ? '<th class="col-num">Time Charter Base</th>' : ""}
          <th class="col-center">Variación %</th>
          <th class="col-center">Fuente de Datos</th>
          <th class="col-center">Fecha Valor</th>
        </tr>
      </thead>
      <tbody>
        ${spotRows}
      </tbody>
    </table>

    <!-- Bloque 2: Precios de Búnker por Hub & Promedios 30 Días (Neon) -->
    <div class="section-title">Evolución de Precios de Búnker & Mercado por Hub</div>
    ${bunkerSvgHtml}
    <table class="market-table">
      <thead>
        <tr>
          <th>Hub Portuario</th>
          <th class="col-center">Tipo de Combustible</th>
          <th class="col-num">Precio Registrado ($/TM)</th>
          <th class="col-center">Fuente</th>
          <th class="col-center">Fecha Registro</th>
        </tr>
      </thead>
      <tbody>
        ${hubRows}
      </tbody>
    </table>

    <!-- Footer Página 2 -->
    <footer class="footer">
      <div class="footer-left">
        <strong>SeaCharter Core PRO</strong> · Telemetría sincronizada de DataBridge & Registro de Búnkers · Política Zero-Fake
      </div>
      <div class="footer-right">
        Página 2 de 3 · Continúa en Página 3 con Geopolítica & NAVTEX
      </div>
    </footer>

  </div>

  <!-- ===================================================================== -->
  <!-- PÁGINA 3: GEOPOLÍTICA, AVISOS NAVTEX & LOGBOOK DE MERCADO              -->
  <!-- ===================================================================== -->
  <div class="page-break" style="page-break-before: always; break-before: page;"></div>
  <div class="top-accent-line"></div>
  <header class="header">
    <div class="header-logo-group">
      <div class="header-logo-badge">SC</div>
      <div class="header-brand">
        <h1>SeaCharter Core PRO</h1>
        <p>Alertas Operativas, Inteligencia Geopolítica & Avisos NAVTEX</p>
      </div>
    </div>
    <div class="header-meta">
      <div class="header-report-id">${data.reportId}</div>
      <div class="header-date">Monitoreo: Market Logbook & Telemetría Satelital</div>
      <div class="header-date">Periodo: ${data.periodStart} al ${data.periodEnd}</div>
    </div>
  </header>

  <div class="container">

    <!-- Bloque 3: Alertas Operativas, Geopolítica & NAVTEX (market_logbook) -->
    ${geopoliticalHtml}
    ${legacyJwcRows}

    <!-- Footer Página 3 -->
    <footer class="footer">
      <div class="footer-left">
        <strong>SeaCharter Core PRO</strong> · Inteligencia operativa y geopolítica marítima en Neon (${data.totalSimulations} registros auditados) · Política Zero-Fake
      </div>
      <div class="footer-right">
        Página 3 de 3 · Informe Técnico Certificado
      </div>
    </footer>

  </div>

</body>
</html>`;
}
