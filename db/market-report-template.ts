import type { MarketReportData } from "./market-report.js";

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

  // Top Hub Bunkers Table (Max 8 rows)
  const hubRows = data.marketBenchmarks?.topHubBunkers && data.marketBenchmarks.topHubBunkers.length > 0
    ? data.marketBenchmarks.topHubBunkers
        .slice(0, 8)
        .map(
          (h) => `
        <tr>
          <td class="col-cat"><strong>${h.hubName}</strong></td>
          <td class="col-center font-mono">${h.fuelGrade}</td>
          <td class="col-num"><strong>$ ${h.priceUsd.toFixed(2)}</strong> /TM</td>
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
      padding: 8px 16px;
    }

    /* KPI Summary Row */
    .kpi-grid {
      display: grid;
      grid-template-columns: repeat(4, 1fr);
      gap: 8px;
      margin-bottom: 10px;
    }
    .kpi-card {
      background: #FFFFFF;
      border: 1px solid #E2E8F0;
      border-top: 3px solid #00875A;
      border-radius: 5px;
      padding: 6px 10px;
      box-shadow: 0 1px 2px rgba(0, 0, 0, 0.02);
    }
    .kpi-card-blue { border-top-color: #0284C7; }
    .kpi-card-slate { border-top-color: #334155; }
    .kpi-card-amber { border-top-color: #D97706; }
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
      font-size: 8pt;
      font-weight: 800;
      color: #0F172A;
      text-transform: uppercase;
      border-bottom: 1.5px solid #E2E8F0;
      padding-bottom: 2px;
      margin-bottom: 6px;
      display: flex;
      align-items: center;
      gap: 5px;
      letter-spacing: 0.2px;
    }
    .section-title::before {
      content: "";
      display: inline-block;
      width: 4px;
      height: 10px;
      background: #00875A;
      border-radius: 2px;
    }

    .exec-summary-box {
      background: #F8FAFC;
      border: 1px solid #E2E8F0;
      border-left: 3.5px solid #00875A;
      border-radius: 5px;
      padding: 8px 12px;
      margin-bottom: 10px;
      font-size: 7.5pt;
      color: #1E293B;
      line-height: 1.45;
    }

    table.market-table {
      width: 100%;
      border-collapse: collapse;
      font-size: 7.5pt;
      background: #FFFFFF;
      border: 1px solid #E2E8F0;
      margin-bottom: 8px;
    }
    table.market-table th {
      background: #F1F5F9;
      color: #1E293B;
      text-align: left;
      padding: 5px 8px;
      font-size: 7pt;
      text-transform: uppercase;
      font-weight: 800;
      letter-spacing: 0.2px;
      border-bottom: 1.5px solid #CBD5E1;
    }
    table.market-table th.col-num { text-align: right; }
    table.market-table th.col-center { text-align: center; }
    table.market-table td {
      padding: 5px 8px;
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
      <div class="kpi-card kpi-card-blue">
        <div class="kpi-label">TCE Promedio Global</div>
        <div class="kpi-value">${avgTceStr}</div>
        <div class="kpi-sub">${avgTceSub}</div>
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
        Página 1 de 2 · Continúa en Página 2 con Inteligencia DataBridge
      </div>
    </footer>

  </div>

  <!-- ===================================================================== -->
  <!-- PÁGINA 2: INTELIGENCIA DE MERCADO REAL (DATABRIDGE & NEON LOGS)       -->
  <!-- ===================================================================== -->
  <div class="page-break"></div>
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

    <!-- Bloque 1: Índices y TCE Spot de Referencia (DataBridge) -->
    <div class="section-title">Índices SPOT y Fletes Teóricos por Clase (DataBridge Telemetry)</div>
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

    <!-- Bloque 2: Precios de Búnker por Hub (Neon Log & DataBridge) -->
    <div class="section-title">Mercado de Búnkers por Hub y Precios Globales</div>
    <div class="kpi-grid" style="margin-bottom: 8px;">
      <div class="kpi-card">
        <div class="kpi-label">VLSFO Global</div>
        <div class="kpi-value">${vlsfoStr}</div>
        <div class="kpi-sub">USD / TM</div>
      </div>
      <div class="kpi-card kpi-card-blue">
        <div class="kpi-label">HSFO / IFO380 Global</div>
        <div class="kpi-value">${hsfoStr}</div>
        <div class="kpi-sub">USD / TM</div>
      </div>
      <div class="kpi-card kpi-card-slate">
        <div class="kpi-label">MGO Global</div>
        <div class="kpi-value">${mgoStr}</div>
        <div class="kpi-sub">USD / TM</div>
      </div>
      <div class="kpi-card kpi-card-amber">
        <div class="kpi-label">EU ETS / CBAM Carbon</div>
        <div class="kpi-value">${carbonStr}</div>
        <div class="kpi-sub">${carbon?.recordDate || "Mercado Oficial"}</div>
      </div>
    </div>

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

    <!-- Bloque 3: Alertas Operativas y Riesgo JWC / Congestión -->
    <div class="section-title">Alertas Operativas y Estado de Conectividad de Riesgo Geográfico</div>
    <div class="notice-box">
      <strong>Transparencia de Integración:</strong> ${data.riskAlerts.externalFeedNote}
    </div>
    ${alertsContent}
    ${legacyJwcRows}

    <!-- Footer Página 2 -->
    <footer class="footer">
      <div class="footer-left">
        <strong>SeaCharter Core PRO</strong> · Datos agregados de operaciones reales en Neon (${data.totalSimulations} registros) y telemetría sincronizada de DataBridge · Política Zero-Fake
      </div>
      <div class="footer-right">
        Página 2 de 2 · Informe Técnico Certificado
      </div>
    </footer>

  </div>

</body>
</html>`;
}
