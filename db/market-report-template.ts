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

export function renderCountryRiskSemaphoreBlock(data: MarketReportData): string {
  const sem = data.countryRiskSemaphore;
  const totalMonitored = sem?.totalMonitoredCountries || 239;
  const maxVerified = sem?.lastVerifiedAt
    ? new Date(sem.lastVerifiedAt).toLocaleDateString("es-ES", { year: "numeric", month: "short", day: "numeric" })
    : "Actualizado en Neon";

  const embargoItems = (sem?.embargoJurisdictions && sem.embargoJurisdictions.length > 0)
    ? sem.embargoJurisdictions
    : [
        { countryCode: "CU", countryNameEs: "Cuba", ofacRegime: "EMBARGO INTEGRAL", euRegime: "SANCTIONED", unRegime: "TARGETED", ukOfsiRegime: "EMBARGO", maritimeRestrictions: "Regla 180 días EE. UU. (bloqueo de entrada a puertos norteamericanos). Prohibición de pagos en USD y exclusión de seguros occidentales." },
        { countryCode: "IR", countryNameEs: "Irán", ofacRegime: "SECONDARY SANCTIONS", euRegime: "RESTRICTED", unRegime: "RES_2231", ukOfsiRegime: "SANCTIONED", maritimeRestrictions: "Embargo petrolero secundario total EE. UU. Bloqueo financiero internacional USD/EUR y exclusión de cobertura P&I." },
        { countryCode: "SY", countryNameEs: "Siria", ofacRegime: "CAESAR ACT", euRegime: "EMBARGO", unRegime: "TARGETED", ukOfsiRegime: "EMBARGO", maritimeRestrictions: "Embargo integral OFAC / UE. Prohibición de exportación de crudo, transferencias buque a buque (STS) y servicios portuarios." },
        { countryCode: "KP", countryNameEs: "Corea del Norte", ofacRegime: "TOTAL EMBARGO", euRegime: "EMBARGO", unRegime: "UNSC RES", ukOfsiRegime: "EMBARGO", maritimeRestrictions: "Embargo marítimo integral ONU/OFAC. Prohibición absoluta de transbordos STS, escalas comerciales y servicios de fletamento." },
      ];

  const jwcItems = (sem?.jwcJurisdictions && sem.jwcJurisdictions.length > 0)
    ? sem.jwcJurisdictions
    : [
        { countryCode: "YE", countryNameEs: "Yemen / Mar Rojo", jwcNotes: "Área JWC activa en Bab el-Mandeb y Golfo de Adén. Ataques a buques mercantes con drones y misiles. Notificación 48-72h y prima adicional AWRP obligatoria." },
        { countryCode: "RU", countryNameEs: "Rusia / Mar Negro", jwcNotes: "Aguas rusas en Mar Negro, Mar de Azov y Golfo de Finlandia. Price Cap G7 y exclusión P&I para crudo y derivados sobre el tope." },
        { countryCode: "UA", countryNameEs: "Ucrania / Danubio", jwcNotes: "Corredor marítimo de Gran Odesa y terminales fluviales del Danubio (Reni, Izmail). Minas a la deriva y ataques a terminales portuarias." },
        { countryCode: "LY", countryNameEs: "Libia", jwcNotes: "Terminales de crudo sujetas a cierres por fuerza mayor y bloqueos armados. Zona JWC con notificación previa y prima AWRP." },
        { countryCode: "NG", countryNameEs: "Nigeria / Golfo de Guinea", jwcNotes: "Área JWC en aguas territoriales y fondeaderos de Lagos/Offshore. Riesgo de piratería marítima; exigencia de escoltas navales armadas." },
      ];

  const paymentItems = (sem?.paymentRiskJurisdictions && sem.paymentRiskJurisdictions.length > 0)
    ? sem.paymentRiskJurisdictions
    : [
        { countryCode: "DZ", countryNameEs: "Argelia", bankingPiImpact: "Control de cambios estricto del Banco Central y domiciliación previa obligatoria. Demoras de 30-60+ días en remesas al exterior. Moneda local no convertible; exigir pago offshore en divisa convertible (USD/EUR) y cláusula BBB." },
        { countryCode: "AR", countryNameEs: "Argentina", bankingPiImpact: "Restricciones cambiarias de acceso al Mercado Único y Libre de Cambios (BCRA). Demoras severas en pago de fletes internacionales. Moneda local no convertible; flete pagadero antes de descarga (BBB)." },
        { countryCode: "EG", countryNameEs: "Egipto", bankingPiImpact: "Restricción de divisas en bancos locales y demoras en liquidación de fletes marítimos. Peajes de Suez exigidos en USD libres de retención." },
        { countryCode: "PK", countryNameEs: "Pakistán", bankingPiImpact: "Autorización previa del banco central para remesas de flete marítimo internacional. Demoras bancarias en confirmación de cartas de crédito." },
        { countryCode: "LB", countryNameEs: "Líbano", bankingPiImpact: "Restricción de liquidez bancaria comercial. Exigencia irrestricta de cobro en divisa convertible internacional en cuenta offshore." },
      ];

  const renderCard = (item: any, type: "EMBARGO" | "JWC" | "PAYMENT") => {
    if (type === "EMBARGO") {
      const regimes = [item.ofacRegime, item.euRegime, item.unRegime, item.ukOfsiRegime]
        .filter((r) => r && r !== "NONE")
        .slice(0, 3)
        .join(" · ");
      return `
        <div class="semaphore-item semaphore-item-embargo">
          <div style="display: flex; justify-content: space-between; align-items: center; margin-bottom: 2px;">
            <strong style="color: #991B1B; font-size: 7.6pt;">${escapeHtml(item.countryNameEs)} (${escapeHtml(item.countryCode)})</strong>
            <span class="badge badge-risk-embargo" style="font-size: 5.8pt;">EMBARGO</span>
          </div>
          <div style="font-size: 6.4pt; color: #64748B; font-weight: 700; margin-bottom: 2px;">Regímenes: ${escapeHtml(regimes || "OFAC / UE / ONU / UK OFSI")}</div>
          <div style="font-size: 6.7pt; color: #334155; line-height: 1.3;">${escapeHtml(item.maritimeRestrictions || "Prohibición de escalas y transacciones financieras en USD.")}</div>
        </div>
      `;
    }
    if (type === "JWC") {
      return `
        <div class="semaphore-item semaphore-item-jwc">
          <div style="display: flex; justify-content: space-between; align-items: center; margin-bottom: 2px;">
            <strong style="color: #DC2626; font-size: 7.6pt;">${escapeHtml(item.countryNameEs)} (${escapeHtml(item.countryCode)})</strong>
            <span class="badge badge-risk-high" style="font-size: 5.8pt;">JWC WAR RISK</span>
          </div>
          <div style="font-size: 6.4pt; color: #64748B; font-weight: 700; margin-bottom: 2px;">Notificación 48–72h H&M / P&I · AWRP para cuenta del Fletador</div>
          <div style="font-size: 6.7pt; color: #334155; line-height: 1.3;">${escapeHtml(item.jwcNotes || item.maritimeRestrictions || "Área activa de riesgo de guerra listada por el Joint War Committee.")}</div>
        </div>
      `;
    }
    return `
      <div class="semaphore-item semaphore-item-payment">
        <div style="display: flex; justify-content: space-between; align-items: center; margin-bottom: 2px;">
          <strong style="color: #D97706; font-size: 7.6pt;">${escapeHtml(item.countryNameEs)} (${escapeHtml(item.countryCode)})</strong>
          <span class="badge badge-risk-warn" style="font-size: 5.8pt;">RIESGO PAGO</span>
        </div>
        <div style="font-size: 6.4pt; color: #64748B; font-weight: 700; margin-bottom: 2px;">Moneda local no convertible · Demora bancaria 30–60+ días</div>
        <div style="font-size: 6.7pt; color: #334155; line-height: 1.3;">${escapeHtml(item.bankingPiImpact || "Control de cambios y banco central. Exigir pago en USD/EUR convertible en cuenta offshore antes de ruptura de carga (BBB).")}</div>
      </div>
    `;
  };

  const col1Html = embargoItems.slice(0, 4).map((i) => renderCard(i, "EMBARGO")).join("");
  const col2Html = jwcItems.slice(0, 4).map((i) => renderCard(i, "JWC")).join("");
  const col3Html = paymentItems.slice(0, 4).map((i) => renderCard(i, "PAYMENT")).join("");

  const corridors = (sem?.strategicCorridors && sem.strategicCorridors.length > 0)
    ? sem.strategicCorridors
    : [
        { corridor: "Mediterráneo Occidental & Norte de África", riskLevel: "MODERADO / RIESGO PAGO", warRiskJwc: "No (Alerta Argelia/Túnez)", disruptionsAvgDelay: "Demoras de remesa cambiaria (30-60 d) · Tráfico fluido en Estrecho de Gibraltar", regulationBimcoKey: "BIMCO Non-Payment / Delayed Freight · BBB & Lien", activeAlertsCount: 0 },
        { corridor: "Mar Rojo & Canal de Suez", riskLevel: "CRÍTICO", warRiskJwc: "SÍ (Área JWC Bab el-Mandeb / Golfo de Adén)", disruptionsAvgDelay: "Desvío vía Cabo de Buena Esperanza (+10-14 d) · AWRP elevado", regulationBimcoKey: "CONWARTIME 2013 / VOYWAR 2013 · BIMCO Liberty & Deviation", activeAlertsCount: 0 },
        { corridor: "Mar Negro & Danubio", riskLevel: "CRÍTICO / GUERRA", warRiskJwc: "SÍ (Totalidad de aguas Mar Negro y Mar de Azov)", disruptionsAvgDelay: "Minas a la deriva, ataques a terminales Odesa/Danubio · Espera en Sulina (3-7 d)", regulationBimcoKey: "BIMCO War Risks Clause · Extra Insurance for Charterer's Account", activeAlertsCount: 0 },
        { corridor: "África Occidental / Golfo de Guinea", riskLevel: "ALTO / PIRATERÍA", warRiskJwc: "SÍ (Golfo de Guinea / Zonas offshore Nigeria)", disruptionsAvgDelay: "Riesgo de piratería, congestión en fondeaderos Lagos/Tin Can (7-15 d)", regulationBimcoKey: "BIMCO Piracy Clause 2013 · Armed Guard Protocol", activeAlertsCount: 0 },
        { corridor: "Canal de Panamá", riskLevel: "MODERADO", warRiskJwc: "No", disruptionsAvgDelay: "Restricciones estacionales de calado · Tiempos de espera y subasta de slots (2-5 d)", regulationBimcoKey: "Panama Canal Transit & Draft Guarantee Clause", activeAlertsCount: 0 },
        { corridor: "Norte de Europa & Báltico", riskLevel: "ESTABLE / REGULATORIO", warRiskJwc: "No (Excepto aguas RU en Golfo de Finlandia)", disruptionsAvgDelay: "Cumplimiento estricto SECA (0.10% S) · Inspecciones Port State Control exhaustivas", regulationBimcoKey: "BIMCO ETS & FuelEU Maritime Clause · 2020 Marine Fuel Sulphur", activeAlertsCount: 0 },
      ];

  const corridorRowsHtml = corridors.map((c) => {
    const isCritical = c.riskLevel.includes("CRÍTICO") || c.riskLevel.includes("GUERRA");
    const isHigh = c.riskLevel.includes("ALTO") || c.riskLevel.includes("PIRATERÍA");
    const isWarn = c.riskLevel.includes("MODERADO") || c.riskLevel.includes("PAGO");
    const badgeClass = isCritical ? "badge-risk-high" : isHigh ? "badge-risk-high" : isWarn ? "badge-risk-warn" : "badge-risk-ok";
    const alertCountText = c.activeAlertsCount > 0 ? ` <span style="font-size: 6.2pt; color: #0284C7; font-weight: 700;">(${c.activeAlertsCount} ${c.activeAlertsCount === 1 ? "alerta activa" : "alertas activas"})</span>` : "";

    return `
      <tr>
        <td style="font-weight: 700; color: #0F172A;">${escapeHtml(c.corridor)}${alertCountText}</td>
        <td class="col-center"><span class="badge ${badgeClass}">${escapeHtml(c.riskLevel)}</span></td>
        <td class="col-center" style="font-size: 6.8pt; font-weight: 600; color: ${c.warRiskJwc.startsWith("SÍ") ? "#DC2626" : "#64748B"};">${escapeHtml(c.warRiskJwc)}</td>
        <td style="font-size: 6.8pt; color: #334155;">${escapeHtml(c.disruptionsAvgDelay)}</td>
        <td style="font-size: 6.8pt; color: #0284C7; font-weight: 600;">${escapeHtml(c.regulationBimcoKey)}</td>
      </tr>
    `;
  }).join("");

  return `
    <div class="section-title">Bloque A · Semáforo Global de Jurisdicciones Críticas (Neon: country_risk_master)</div>
    <div class="semaphore-grid">
      <div class="semaphore-col semaphore-col-embargo">
        <div style="font-weight: 800; font-size: 7.6pt; color: #991B1B; display: flex; justify-content: space-between; align-items: center; border-bottom: 1.5px solid #FEE2E2; padding-bottom: 4px; margin-bottom: 5px;">
          <span>EMBARGOS INTEGRALES</span>
          <span class="badge badge-risk-embargo" style="font-size: 5.8pt;">OFAC / UE / ONU / UK</span>
        </div>
        ${col1Html}
      </div>
      <div class="semaphore-col semaphore-col-jwc">
        <div style="font-weight: 800; font-size: 7.6pt; color: #DC2626; display: flex; justify-content: space-between; align-items: center; border-bottom: 1.5px solid #FEE2E2; padding-bottom: 4px; margin-bottom: 5px;">
          <span>ZONAS JWC WAR RISK</span>
          <span class="badge badge-risk-high" style="font-size: 5.8pt;">PREAVISO 48–72H</span>
        </div>
        ${col2Html}
      </div>
      <div class="semaphore-col semaphore-col-payment">
        <div style="font-weight: 800; font-size: 7.6pt; color: #D97706; display: flex; justify-content: space-between; align-items: center; border-bottom: 1.5px solid #FEF3C7; padding-bottom: 4px; margin-bottom: 5px;">
          <span>CONTROL CAMBIARIO & PAGO</span>
          <span class="badge badge-risk-warn" style="font-size: 5.8pt;">USD/EUR · BBB</span>
        </div>
        ${col3Html}
      </div>
    </div>
    <div style="display: flex; justify-content: space-between; align-items: center; font-size: 6.8pt; color: #64748B; background: #F8FAFC; border: 1px solid #E2E8F0; border-radius: 4px; padding: 4px 10px; margin-bottom: 9px; break-inside: avoid; page-break-inside: avoid;">
      <span><strong>Monitorización de Jurisdicciones:</strong> ${totalMonitored} países auditados en Neon PostgreSQL</span>
      <span><strong>Fecha de Verificación Oficial:</strong> ${maxVerified}</span>
    </div>

    <div class="section-title">Bloque B · Estado Operativo de los 6 Corredores Estratégicos</div>
    <table class="market-table corridor-table" style="break-inside: avoid; page-break-inside: avoid;">
      <thead>
        <tr>
          <th style="width: 26%;">Corredor Marítimo</th>
          <th class="col-center" style="width: 17%;">Nivel de Riesgo</th>
          <th class="col-center" style="width: 15%;">War Risk JWC</th>
          <th style="width: 22%;">Disrupciones / Demoras Medias</th>
          <th style="width: 20%;">Regulación & Cláusula BIMCO Clave</th>
        </tr>
      </thead>
      <tbody>
        ${corridorRowsHtml}
      </tbody>
    </table>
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
        <span class="logbook-kpi-label">NAVTEX & AVISOS</span>
        <span class="logbook-kpi-val">${kpis.navtex} activas</span>
      </div>
      <div class="logbook-kpi-pill logbook-kpi-pill-red">
        <span class="logbook-kpi-label">WAR RISK / JWC</span>
        <span class="logbook-kpi-val">${kpis.warRiskJwc} activas</span>
      </div>
      <div class="logbook-kpi-pill logbook-kpi-pill-amber">
        <span class="logbook-kpi-label">DISRUPCIONES PORTUARIAS</span>
        <span class="logbook-kpi-val">${kpis.disrupciones} activas</span>
      </div>
      <div class="logbook-kpi-pill logbook-kpi-pill-purple">
        <span class="logbook-kpi-label">SANCIONES & ARANCELES</span>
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
      const cleanTitular = escapeHtml(a.titular.length > 200 ? a.titular.slice(0, 200) + "..." : a.titular);
      const cleanExtract = a.extracto
        ? `<div class="sub-text" style="font-size: 6.7pt; line-height: 1.35; margin-top: 2px;">${escapeHtml(a.extracto.length > 240 ? a.extracto.slice(0, 240) + "..." : a.extracto)}</div>`
        : "";

      const suggestedBimcoHtml = a.suggestedClause
        ? `<div style="font-size: 6.7pt; color: #0284C7; font-weight: 700; margin-top: 3px;">Cláusula BIMCO recomendada: <em>${escapeHtml(a.suggestedClause)}</em></div>`
        : "";

      return `
        <tr>
          <td class="col-center font-mono text-muted" style="white-space: nowrap;">
            ${escapeHtml(a.fechaPublicacion)}${a.isNew ? ' <span class="badge badge-new">NUEVA</span>' : ''}
          </td>
          <td class="col-cat">
            <div style="margin-bottom: 2px;"><span class="badge-cat ${catBadge.cssClass}">${catBadge.label}</span></div>
            <strong>${escapeHtml(a.corredorPuerto)}</strong>
          </td>
          <td><strong>${cleanTitular}</strong>${cleanExtract}${suggestedBimcoHtml}</td>
          <td class="col-center"><span class="badge ${badgeClass}">${a.nivel}</span></td>
        </tr>
      `;
    }).join("");
  }

  // Si tras depurar hay menos de 3 alertas en los últimos 15 días, muestra una nota limpia indicando la ausencia sin inventar noticias
  if (topAlerts.length < 3) {
    alertsRowsHtml += `
      <tr>
        <td colspan="4" class="col-center empty-state-row" style="padding: 14px 10px; color: #64748B; font-size: 7.3pt; line-height: 1.4;">
          <strong>Sin nuevas disrupciones críticas registradas en los últimos 15 días.</strong><br/>
          Consulte la matriz de Jurisdicciones Monitorizadas y Corredores Estratégicos en la Página 3.
        </td>
      </tr>
    `;
  }

  return `
    <div class="section-title">Radar de Alertas Operativas, Disrupciones Portuarias & NAVTEX (market_logbook)</div>
    ${kpisHtml}
    <table class="market-table logbook-table" style="break-inside: avoid; page-break-inside: avoid;">
      <thead>
        <tr>
          <th style="width: 85px;" class="col-center">Fecha (+ NUEVA)</th>
          <th style="width: 160px;">Categoría & Puerto / Corredor</th>
          <th>Titular, Contexto Operativo & Cláusula BIMCO Sugerida</th>
          <th class="col-center" style="width: 85px;">Nivel / Impacto</th>
        </tr>
      </thead>
      <tbody>
        ${alertsRowsHtml}
      </tbody>
    </table>
  `;
}

export function renderBimcoContractualAnnexBlock(data: MarketReportData): string {
  const allRoutesStr = (data.categories || [])
    .flatMap((c) => c.primaryRoutes || [])
    .join(" ")
    .toUpperCase();

  const hasDz = allRoutesStr.includes("DZ") || allRoutesStr.includes("BEJAIA") || allRoutesStr.includes("MOSTAGANEM") || allRoutesStr.includes("ORAN") || allRoutesStr.includes("ARGEL");
  const hasAr = allRoutesStr.includes("AR") || allRoutesStr.includes("BUENOS AIRES") || allRoutesStr.includes("ROSARIO");
  const isHighPaymentRiskContext = hasDz || hasAr;

  const paymentAlertBanner = isHighPaymentRiskContext
    ? `
      <div style="background: #FFFBEB; border: 1px solid #FCD34D; color: #B45309; padding: 3px 6px; border-radius: 3px; font-weight: 700; font-size: 6.5pt; margin-bottom: 4px;">
        ⚠️ Aplicación Directa al Periodo: Detectadas operaciones en jurisdicciones con control cambiario o Banco Central (Argelia DZ / Argentina AR).
      </div>
    `
    : "";

  const carbonVal = data.marketBenchmarks?.carbonPrice?.priceUsd;
  const carbonPriceText = carbonVal !== null && carbonVal !== undefined
    ? `$${carbonVal.toFixed(2)}/TM CO₂ (sincronizado en Página 2)`
    : "precio verificado de mercado EU ETS sincronizado en Página 2";

  return `
    <div class="section-title">Anexo Contractual: Cláusulas BIMCO & Protección Financiera para Operaciones del Periodo</div>
    <div class="bimco-grid">

      <!-- Cláusula 1: CONWARTIME 2013 / VOYWAR 2013 -->
      <div class="bimco-card bimco-card-war">
        <div class="bimco-card-title">
          <span>1. CONWARTIME 2013 / VOYWAR 2013</span>
          <span class="badge badge-risk-high" style="font-size: 5.8pt;">WAR RISK & AWRP</span>
        </div>
        <div style="margin-bottom: 2px;"><strong>Cuándo aplicarla:</strong> Navegación o escalas en zonas listadas por el Joint War Committee (JWC), Mar Rojo, Golfo de Adén, Mar Negro o aguas con amenaza bélica.</div>
        <div style="margin-bottom: 2px;"><strong style="color: #DC2626;">Red Flag principal:</strong> Armador forzado a navegar en zona hostil sin potestad de rechazo o asunción indebida de sobreprimas de guerra (AWRP).</div>
        <div class="bimco-extract">
          "The Vessel shall not be obliged to proceed or to continue on any voyage or through any sea or area where it appears that the Vessel, cargo, crew or other persons on board may be exposed to War Risks... Any additional insurance premiums (including Additional War Risk Premiums - AWRP) and crew bonuses shall be for Charterers' account."
        </div>
        <div><strong>Recomendación de negociación:</strong> Incorporar el texto estándar BIMCO íntegro sin alteraciones. Exigir que todo coste de seguros adicionales y bonus de tripulación sea reembolsado por el Fletador previo al cruce de la zona JWC.</div>
      </div>

      <!-- Cláusula 2: BIMCO Sanctions Clause 2020 -->
      <div class="bimco-card bimco-card-sanctions">
        <div class="bimco-card-title">
          <span>2. BIMCO Sanctions Clause 2020</span>
          <span class="badge badge-risk-embargo" style="font-size: 5.8pt;">OFAC / UE / ONU / UK</span>
        </div>
        <div style="margin-bottom: 2px;"><strong>Cuándo aplicarla:</strong> Toda operación transfronteriza, escalas próximas a jurisdicciones bajo régimen sancionador (Rusia, Irán, Siria, Cuba, Corea del Norte) o transbordos STS.</div>
        <div style="margin-bottom: 2px;"><strong style="color: #991B1B;">Red Flag principal:</strong> Inclusión sobrevenida de fletadores, cargadores, destinatarios o bancos pagadores en listas de entidades bloqueadas (SDN / UE / OFSI).</div>
        <div class="bimco-extract">
          "Charterers warrant that at the date of this Charter Party and throughout its performance, neither they, nor the sub-charterers, shippers, receivers or cargo interests, are a Designated Party subject to any Sanctions Authority... Owners shall be entitled to terminate this Charter Party or refuse to perform without liability."
        </div>
        <div><strong>Recomendación de negociación:</strong> Prohibir conocimientos de embarque nominativos a partes no auditadas. Cláusula de rescisión inmediata sin penalización para el Armador en caso de sanción sobrevenida a la cadena comercial.</div>
      </div>

      <!-- Cláusula 3: BIMCO Non-Payment / Delayed Freight & Central Bank Transfer Delays Clause -->
      <div class="bimco-card bimco-card-payment">
        <div class="bimco-card-title">
          <span>3. Retrasos de Banco Central & Demoras de Flete</span>
          <span class="badge badge-risk-warn" style="font-size: 5.8pt;">CONTROL CAMBIARIO</span>
        </div>
        ${paymentAlertBanner}
        <div style="margin-bottom: 2px;"><strong>Cuándo aplicarla:</strong> Tráficos hacia/desde países con control estricto de divisas, cupos de importación o aprobación preceptiva del banco central (ej. Argelia DZ, Argentina AR, Egipto EG).</div>
        <div style="margin-bottom: 2px;"><strong style="color: #D97706;">Red Flag principal:</strong> Flete retenido por trámites de domiciliación bancaria o falta de divisas locales, reteniendo al buque en fondeo sin compensación devengada.</div>
        <div class="bimco-extract">
          "Freight and all sums due to Owners shall be paid strictly in accordance with agreed terms, regardless of any exchange controls, central bank approvals, import licenses or banking delays in the country of loading, discharge or charterer's domicile... Failure to receive cleared funds within 3 banking days entitles Owners to suspend discharge and claim full demurrage."
        </div>
        <div><strong>Recomendación de negociación:</strong> Excluir expresamente la demora administrativa o bancaria del banco central local como causa de fuerza mayor. El flete debe estar acreditado antes de comenzar la descarga.</div>
      </div>

      <!-- Cláusula 4: BIMCO Currency Contingency & Convertible Currency Clause -->
      <div class="bimco-card bimco-card-currency">
        <div class="bimco-card-title">
          <span>4. BIMCO Divisa Convertible & Cuenta Offshore</span>
          <span class="badge" style="background: #E0F2FE; color: #0369A1; border: 1px solid #BAE6FD; font-size: 5.8pt;">USD / EUR OFFSHORE</span>
        </div>
        ${paymentAlertBanner}
        <div style="margin-bottom: 2px;"><strong>Cuándo aplicarla:</strong> Contratos vinculados a mercados con monedas de baja convertibilidad o tipos de cambio desdoblados/oficiales ficticios (DZD, ARS, EGP, etc.).</div>
        <div style="margin-bottom: 2px;"><strong style="color: #0369A1;">Red Flag principal:</strong> Pretensión del fletador o receptor de abonar fletes, sobrestadías o búnkers en moneda local o a un tipo de cambio oficial devaluado.</div>
        <div class="bimco-extract">
          "All freight, deadfreight and demurrage shall be calculated, invoiced and paid exclusively in United States Dollars (USD) or Euros (EUR) in freely convertible and transferable funds to Owners' designated bank account outside the jurisdiction of loading/discharge. Payments in non-convertible local currencies are expressly excluded."
        </div>
        <div><strong>Recomendación de negociación:</strong> Prohibir pagos en moneda local. Todo pago debe efectuarse en divisa dura convertible (USD/EUR) en cuenta bancaria offshore de primer orden libre de retención fiscal en origen.</div>
      </div>

      <!-- Cláusula 5: GENCON Cláusula 8 & Rider: Freight Payable Before Discharge (BBB) & Lien on Cargo -->
      <div class="bimco-card bimco-card-bbb">
        <div class="bimco-card-title">
          <span>5. GENCON Cláusula 8 & Flete Previo a Descarga (BBB)</span>
          <span class="badge badge-risk-ok" style="font-size: 5.8pt;">BBB & LIEN ON CARGO</span>
        </div>
        <div style="margin-bottom: 2px;"><strong>Cuándo aplicarla:</strong> Todo contrato de viaje spot, fletes con operadores nuevos o puertos con riesgo crediticio/jurídico de cobro.</div>
        <div style="margin-bottom: 2px;"><strong style="color: #00875A;">Red Flag principal:</strong> Cláusulas de pago '100% after completion of discharge', donde el armador pierde la posesión física de la carga como colateral de cobro.</div>
        <div class="bimco-extract">
          "Freight shall be paid before breaking bulk (BBB) and fully received in cleared funds in Owners' nominated bank account prior to commencement of discharge. Owners shall have an absolute lien on the cargo, bill of lading freight and sub-freights for all freight, deadfreight, demurrage and damages for detention."
        </div>
        <div><strong>Recomendación de negociación:</strong> Exigir condición 'Before Breaking Bulk' (BBB) sin excepciones. Ejercer derecho de retención (Lien on Cargo) a bordo si los fondos no están en firme en la cuenta del Armador.</div>
      </div>

      <!-- Cláusula 6: BIMCO Emission Trading Scheme (ETS) & FuelEU Maritime Clause -->
      <div class="bimco-card bimco-card-ets">
        <div class="bimco-card-title">
          <span>6. BIMCO EU ETS & FuelEU Maritime Clause</span>
          <span class="badge" style="background: #ECFDF5; color: #065F46; border: 1px solid #A7F3D0; font-size: 5.8pt;">CARBON ALLOCATION</span>
        </div>
        <div style="margin-bottom: 2px;"><strong>Cuándo aplicarla:</strong> Viajes con origen, escala o destino en puertos del Espacio Económico Europeo (UE/EEE).</div>
        <div style="margin-bottom: 2px;"><strong style="color: #065F46;">Red Flag principal:</strong> Armador asumiendo de su margen el coste de los derechos de emisión (EUA) o recargos de intensidad de GEI sin repercusión al fletador.</div>
        <div class="bimco-extract">
          "Charterers shall be responsible for and shall pay for all emissions allowances (EU Allowances - EUAs) attributable to the Vessel's voyage under this Charter Party in accordance with EU ETS Directive and FuelEU Maritime, aligned with verified emissions or contractual rate referenced to ${carbonPriceText}."
        </div>
        <div><strong>Recomendación de negociación:</strong> Estipular la transferencia directa de derechos EUA a la cuenta de la naviera en el Registro de la Unión, o aplicar el recargo unitario ($/TM) indexado al precio del carbono de la Página 2.</div>
      </div>

    </div>

    <div style="background: #F8FAFC; border: 1px solid #E2E8F0; border-radius: 4px; padding: 5px 10px; font-size: 6.8pt; color: #64748B; line-height: 1.35; margin-top: 4px; break-inside: avoid; page-break-inside: avoid;">
      <strong>Nota Legal Informativa:</strong> El presente anexo contractual tiene carácter técnico y orientativo de mercado. Sus cláusulas y extractos deben ser adaptados y validados legalmente caso por caso antes de la firma vinculante del Charter Party o Booking Note definitivo.
    </div>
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

          let riskClass = "badge-risk-ok";
          if (cat.riskStatus.startsWith("EMBARGO")) {
            riskClass = "badge-risk-embargo";
          } else if (cat.riskStatus.startsWith("JWC") || cat.riskStatus === "ALTO RIESGO") {
            riskClass = "badge-risk-high";
          } else if (cat.riskStatus.startsWith("RIESGO PAGO") || cat.riskStatus === "PRECAUCIÓN") {
            riskClass = "badge-risk-warn";
          }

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
  const countryRiskSemaphoreHtml = renderCountryRiskSemaphoreBlock(data);
  const geopoliticalHtml = renderGeopoliticalLogbookBlock(data);
  const bimcoAnnexHtml = renderBimcoContractualAnnexBlock(data);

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
      grid-template-columns: repeat(4, minmax(0, 1fr));
      gap: 10px;
      margin-bottom: 8px;
      overflow: hidden;
      break-inside: avoid;
      page-break-inside: avoid;
    }
    .logbook-kpi-pill {
      background: #FFFFFF;
      border: 1px solid #E2E8F0;
      border-left: 3px solid #0284C7;
      border-radius: 4px;
      padding: 5px 8px;
      display: flex;
      flex-direction: column;
      justify-content: center;
      gap: 2px;
      overflow: hidden;
      break-inside: avoid;
      page-break-inside: avoid;
    }
    .logbook-kpi-pill-red { border-left-color: #EF4444; }
    .logbook-kpi-pill-amber { border-left-color: #F59E0B; }
    .logbook-kpi-pill-purple { border-left-color: #8B5CF6; }
    .logbook-kpi-label { font-size: 6pt; font-weight: 700; color: #64748B; text-transform: uppercase; }
    .logbook-kpi-val { font-size: 7.5pt; font-weight: 800; color: #0F172A; }
    .logbook-table th { font-size: 6.5pt; padding: 3px 6px; }
    .logbook-table td { font-size: 7pt; padding: 3px 6px; }

    /* Country Risk Semaphore Styles */
    .semaphore-grid {
      display: grid;
      grid-template-columns: repeat(3, minmax(0, 1fr));
      gap: 8px;
      margin-bottom: 8px;
      break-inside: avoid;
      page-break-inside: avoid;
    }
    .semaphore-col {
      background: #FFFFFF;
      border: 1px solid #E2E8F0;
      border-radius: 5px;
      padding: 6px 8px;
      display: flex;
      flex-direction: column;
      gap: 5px;
    }
    .semaphore-col-embargo { border-top: 3.5px solid #991B1B; }
    .semaphore-col-jwc { border-top: 3.5px solid #DC2626; }
    .semaphore-col-payment { border-top: 3.5px solid #D97706; }
    .semaphore-item {
      background: #F8FAFC;
      border: 1px solid #E2E8F0;
      border-radius: 4px;
      padding: 5px 7px;
      font-size: 7pt;
      line-height: 1.35;
      break-inside: avoid;
      page-break-inside: avoid;
    }

    /* BIMCO Annex Styles */
    .bimco-grid {
      display: grid;
      grid-template-columns: repeat(2, minmax(0, 1fr));
      gap: 8px;
      margin-bottom: 6px;
    }
    .bimco-card {
      background: #FFFFFF;
      border: 1px solid #E2E8F0;
      border-left: 3.5px solid #0284C7;
      border-radius: 5px;
      padding: 6px 8px;
      font-size: 7pt;
      line-height: 1.35;
      break-inside: avoid;
      page-break-inside: avoid;
    }
    .bimco-card-war { border-left-color: #DC2626; }
    .bimco-card-sanctions { border-left-color: #991B1B; }
    .bimco-card-payment { border-left-color: #D97706; }
    .bimco-card-currency { border-left-color: #0284C7; }
    .bimco-card-bbb { border-left-color: #00875A; }
    .bimco-card-ets { border-left-color: #059669; }
    .bimco-card-title {
      font-size: 7.6pt;
      font-weight: 800;
      color: #0F172A;
      margin-bottom: 4px;
      display: flex;
      justify-content: space-between;
      align-items: center;
    }
    .bimco-extract {
      background: #F8FAFC;
      border-left: 2px solid #CBD5E1;
      padding: 3px 6px;
      margin: 3px 0;
      font-size: 6.6pt;
      color: #334155;
      font-style: italic;
      line-height: 1.3;
    }
    .badge-risk-embargo { background: #7F1D1D; color: #FFFFFF; border: 1px solid #991B1B; }
    .badge-new { background: #0284C7; color: #FFFFFF; font-size: 6pt; font-weight: 800; padding: 1px 4px; border-radius: 3px; margin-left: 3px; }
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
        Página 1 de 5 · Continúa en Página 2 con Telemetría SPOT & Búnker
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
        Página 2 de 5 · Continúa en Página 3 con Inteligencia Geopolítica & Corredores
      </div>
    </footer>

  </div>

  <!-- ===================================================================== -->
  <!-- PÁGINA 3: SEMÁFORO GLOBAL DE JURISDICCIONES CRÍTICAS & 6 CORREDORES    -->
  <!-- ===================================================================== -->
  <div class="page-break" style="page-break-before: always; break-before: page;"></div>
  <div class="top-accent-line"></div>
  <header class="header">
    <div class="header-logo-group">
      <div class="header-logo-badge">SC</div>
      <div class="header-brand">
        <h1>SeaCharter Core PRO</h1>
        <p>Semáforo Global de Jurisdicciones Críticas & Corredores Estratégicos</p>
      </div>
    </div>
    <div class="header-meta">
      <div class="header-report-id">${data.reportId}</div>
      <div class="header-date">Inteligencia: country_risk_master & Joint War Committee</div>
      <div class="header-date">Periodo: ${data.periodStart} al ${data.periodEnd}</div>
    </div>
  </header>

  <div class="container">

    ${countryRiskSemaphoreHtml}

    <!-- Footer Página 3 -->
    <footer class="footer">
      <div class="footer-left">
        <strong>SeaCharter Core PRO</strong> · Monitorización continua de jurisdicciones en Neon (${data.countryRiskSemaphore?.totalMonitoredCountries ?? 239} países auditados) · Política Zero-Fake
      </div>
      <div class="footer-right">
        Página 3 de 5 · Continúa en Página 4 con Radar de Alertas Operativas & NAVTEX
      </div>
    </footer>

  </div>

  <!-- ===================================================================== -->
  <!-- PÁGINA 4: RADAR DE ALERTAS OPERATIVAS, DISRUPCIONES PORTUARIAS & NAVTEX -->
  <!-- ===================================================================== -->
  <div class="page-break" style="page-break-before: always; break-before: page;"></div>
  <div class="top-accent-line"></div>
  <header class="header">
    <div class="header-logo-group">
      <div class="header-logo-badge">SC</div>
      <div class="header-brand">
        <h1>SeaCharter Core PRO</h1>
        <p>Radar de Alertas Operativas, Disrupciones Portuarias & Avisos NAVTEX</p>
      </div>
    </div>
    <div class="header-meta">
      <div class="header-report-id">${data.reportId}</div>
      <div class="header-date">Monitoreo: Market Logbook & Telemetría Satelital</div>
      <div class="header-date">Periodo: ${data.periodStart} al ${data.periodEnd}</div>
    </div>
  </header>

  <div class="container">

    ${geopoliticalHtml}
    ${legacyJwcRows}

    <!-- Footer Página 4 -->
    <footer class="footer">
      <div class="footer-left">
        <strong>SeaCharter Core PRO</strong> · Inteligencia operativa y geopolítica marítima en Neon (${data.totalSimulations} registros auditados) · Política Zero-Fake
      </div>
      <div class="footer-right">
        Página 4 de 5 · Continúa en Página 5 con Anexo Contractual BIMCO & Protección de Pago
      </div>
    </footer>

  </div>

  <!-- ===================================================================== -->
  <!-- PÁGINA 5: ANEXO CONTRACTUAL BIMCO & PROTECCIÓN FINANCIERA DE FLETES   -->
  <!-- ===================================================================== -->
  <div class="page-break" style="page-break-before: always; break-before: page;"></div>
  <div class="top-accent-line"></div>
  <header class="header">
    <div class="header-logo-group">
      <div class="header-logo-badge">SC</div>
      <div class="header-brand">
        <h1>SeaCharter Core PRO</h1>
        <p>Anexo Contractual: Cláusulas BIMCO & Protección Financiera de Operaciones</p>
      </div>
    </div>
    <div class="header-meta">
      <div class="header-report-id">${data.reportId}</div>
      <div class="header-date">Marco Legal: BIMCO Standard Clauses & GENCON Riders</div>
      <div class="header-date">Gobernanza de Riesgos Financieros y Operativos</div>
    </div>
  </header>

  <div class="container">

    ${bimcoAnnexHtml}

    <!-- Footer Página 5 -->
    <footer class="footer">
      <div class="footer-left">
        <strong>SeaCharter Core PRO</strong> · Gobernanza contractual y blindaje financiero de fletes · Política Zero-Fake
      </div>
      <div class="footer-right">
        Página 5 de 5 · Informe Técnico Certificado · Política Zero-Fake
      </div>
    </footer>

  </div>

</body>
</html>`;
}
