import test from "node:test";
import assert from "node:assert/strict";
import fs, { readFileSync } from "node:fs";
import { createRequire } from "node:module";
import path from "node:path";
import esbuild from "esbuild";

const require = createRequire(import.meta.url);

function loadTs(relPath) {
  const fullPath = path.resolve(relPath);
  const code = readFileSync(fullPath, "utf8");
  const compiled = esbuild.transformSync(code, { loader: "ts", format: "cjs" }).code;
  const mod = { exports: {} };
  const customRequire = (p) => {
    if (p.startsWith(".")) {
      const resolved = path.resolve(path.dirname(fullPath), p);
      if (path.extname(resolved) === "") {
        const withTs = resolved + ".ts";
        return loadTs(withTs);
      }
      const withTs = resolved.replace(/\.js$/, ".ts").replace(/\.mjs$/, ".mjs");
      if (fs.existsSync(withTs)) return loadTs(withTs);
      if (fs.existsSync(resolved)) return require(resolved);
      return loadTs(withTs);
    }
    return require(p);
  };
  const fn = new Function("module", "exports", "require", compiled);
  fn(mod, mod.exports, customRequire);
  return mod.exports;
}

const marketReportMod = loadTs("./db/market-report.ts");
const templateMod = loadTs("./db/market-report-template.ts");
const portAliasMod = await import("../shared/port-alias-resolver.mjs");

const {
  evaluateCountryOrRouteRisk,
  isPaymentRiskCountry,
  resolveSuggestedBimcoClause,
  buildStrategicCorridors,
  countCorridorAlerts,
  queryGeopoliticalLogbook,
} = marketReportMod;

const {
  buildMarketReportHtmlTemplate,
  renderCountryRiskSemaphoreBlock,
  renderGeopoliticalLogbookBlock,
  renderBimcoContractualAnnexBlock,
} = templateMod;

const { normalizeMaritimePortQuery } = portAliasMod;

test("1. Página 1: Bejaia -> Aveiro, Béjaïa -> Aveiro y Dzbja -> Aveiro se consolidan en una sola ruta y muestran riesgo de pago (DZ) en lugar de ESTABLE", () => {
  // Test port alias query normalization for all 3 variations
  const var1 = normalizeMaritimePortQuery("Bejaia");
  const var2 = normalizeMaritimePortQuery("Béjaïa");
  const var3 = normalizeMaritimePortQuery("Dzbja");
  const pod = normalizeMaritimePortQuery("Aveiro");

  assert.equal(var1.cleanName, "Bejaia");
  assert.equal(var1.countryCode, "DZ");
  assert.equal(var2.cleanName, "Bejaia");
  assert.equal(var2.countryCode, "DZ");
  assert.equal(var3.cleanName, "Bejaia");
  assert.equal(var3.countryCode, "DZ");
  assert.equal(pod.cleanName, "Aveiro");
  assert.equal(pod.countryCode, "PT");

  // Route string consolidation
  const route1 = `${var1.cleanName} -> ${pod.cleanName}`;
  const route2 = `${var2.cleanName} -> ${pod.cleanName}`;
  const route3 = `${var3.cleanName} -> ${pod.cleanName}`;

  const routesSet = new Set([route1, route2, route3]);
  assert.equal(routesSet.size, 1, "All 3 orthographic/unlocode variations must collapse into exactly 1 consolidated route");
  assert.equal(Array.from(routesSet)[0], "Bejaia -> Aveiro");

  // Test Risk evaluation: DZ triggers RIESGO PAGO / DZ
  const riskEval = evaluateCountryOrRouteRisk(["DZ", "PT"]);
  assert.equal(riskEval.level, "RIESGO_PAGO");
  assert.equal(riskEval.badge, "RIESGO PAGO / DZ");
  assert.equal(riskEval.iso, "DZ");

  // Test HTML rendering on Page 1
  const reportData = {
    reportId: "MR-TEST-PAGE1-001",
    generatedAt: new Date().toISOString(),
    periodStart: "2026-12-08",
    periodEnd: "2026-12-15",
    daysAnalyzed: 7,
    totalSimulations: 3,
    dossiersCount: 3,
    inquiriesCount: 0,
    voyagesCount: 0,
    globalAvgFreightGross: 29.5,
    globalAvgTce: 13500,
    totalActiveBallastAlerts: 0,
    totalActiveJwcAlerts: 0,
    executiveNarrative: "Operaciones auditadas en corredor Bejaia -> Aveiro.",
    categories: [
      {
        category: "Carga General",
        dominantVesselType: "Handysize",
        avgFreightGrossPerTon: 29.5,
        weeklyTrendPercent: null,
        avgTcePerDay: 13500,
        simulationCount: 3,
        activeBallastAlerts: 0,
        activeJwcAlerts: 0,
        riskStatus: "RIESGO PAGO / DZ",
        primaryRoutes: ["Bejaia -> Aveiro"],
      },
    ],
    thermometer: {
      repositioningEfficiencyScore: 85,
      ballastRatioPercent: 15,
      statusLabel: "ÓPTIMO",
      description: "Balance operativo saludable.",
    },
    marketBenchmarks: { dataBridgeSynced: false, bdi: null, globalBunkers: null, tceSpotByClass: { capesize: null, panamax: null, supramax: null, handysize: null }, carbonPrice: null, topHubBunkers: [] },
    spotHistory: { classes: { capesize: { vesselClass: "Capesize", rates: [], latestRate: null, deltaPct: null }, panamax: { vesselClass: "Panamax", rates: [], latestRate: null, deltaPct: null }, supramax: { vesselClass: "Supramax", rates: [], latestRate: null, deltaPct: null }, handysize: { vesselClass: "Handysize", rates: [], latestRate: null, deltaPct: null } }, overallDeltaPct: null, trendLabel: "▬ Estable", marketBalance: "SIN_DATOS", bdiKpi: null },
    bunkerHistory: { dailySeries: [], latestPrices: { vlsfo: null, ifo380: null, mgo: null, date: null } },
    geopoliticalLogbook: { kpis: { navtex: 0, warRiskJwc: 0, disrupciones: 0, sanciones: 0, total: 0 }, topAlerts: [] },
    riskAlerts: { externalRiskFeedConnected: false, externalFeedNote: "", realOperationalAlerts: [], jwcZones: [], portCongestion: [] },
  };

  const html = buildMarketReportHtmlTemplate(reportData);

  assert.match(html, /Bejaia -> Aveiro/);
  assert.doesNotMatch(html, /Béjaïa -> Aveiro/);
  assert.doesNotMatch(html, /Dzbja -> Aveiro/);
  assert.match(html, /badge-risk-warn.*RIESGO PAGO \/ DZ/);
  assert.doesNotMatch(html, /<span class="badge badge-risk-ok">ESTABLE<\/span>/);
});

test("2. Página 3: Renderiza Semáforo Global (EMBARGO, JWC, Control Cambiario) desde country_risk_master + tabla de 6 corredores", () => {
  const reportData = {
    reportId: "MR-TEST-PAGE3-001",
    generatedAt: new Date().toISOString(),
    periodStart: "2026-12-08",
    periodEnd: "2026-12-15",
    daysAnalyzed: 7,
    totalSimulations: 0,
    dossiersCount: 0,
    inquiriesCount: 0,
    voyagesCount: 0,
    globalAvgFreightGross: null,
    globalAvgTce: null,
    totalActiveBallastAlerts: 0,
    totalActiveJwcAlerts: 0,
    executiveNarrative: "Sin operaciones en el periodo.",
    categories: [],
    thermometer: { repositioningEfficiencyScore: null, ballastRatioPercent: null, statusLabel: "SIN_DATOS", description: "" },
    marketBenchmarks: { dataBridgeSynced: false, bdi: null, globalBunkers: null, tceSpotByClass: { capesize: null, panamax: null, supramax: null, handysize: null }, carbonPrice: null, topHubBunkers: [] },
    countryRiskSemaphore: {
      totalMonitoredCountries: 239,
      lastVerifiedAt: "2026-12-15T08:31:59.914Z",
      embargoJurisdictions: [
        { countryCode: "CU", countryNameEs: "Cuba", ofacRegime: "EMBARGO INTEGRAL", euRegime: "SANCTIONED", unRegime: "TARGETED", ukOfsiRegime: "EMBARGO", maritimeRestrictions: "Regla 180 días EE. UU." },
        { countryCode: "IR", countryNameEs: "Irán", ofacRegime: "SECONDARY SANCTIONS", euRegime: "RESTRICTED", unRegime: "RES_2231", ukOfsiRegime: "SANCTIONED", maritimeRestrictions: "Embargo petrolero secundario total EE. UU." },
      ],
      jwcJurisdictions: [
        { countryCode: "YE", countryNameEs: "Yemen / Mar Rojo", jwcNotes: "Área JWC activa en Bab el-Mandeb y Golfo de Adén. Notificación 48-72h y prima AWRP." },
        { countryCode: "RU", countryNameEs: "Rusia / Mar Negro", jwcNotes: "Aguas rusas en Mar Negro. Price Cap G7." },
      ],
      paymentRiskJurisdictions: [
        { countryCode: "DZ", countryNameEs: "Argelia", bankingPiImpact: "Control de cambios estricto del Banco Central y domiciliación previa obligatoria. Demoras 30-60 días." },
        { countryCode: "AR", countryNameEs: "Argentina", bankingPiImpact: "Restricciones cambiarias de acceso al Mercado Único y Libre de Cambios (BCRA)." },
      ],
      strategicCorridors: buildStrategicCorridors([]),
    },
    riskAlerts: { externalRiskFeedConnected: false, externalFeedNote: "", realOperationalAlerts: [], jwcZones: [], portCongestion: [] },
  };

  const html = buildMarketReportHtmlTemplate(reportData);

  // Check Page 3 Title & Semaphore Block
  assert.match(html, /Semáforo Global de Jurisdicciones Críticas/);
  assert.match(html, /EMBARGOS INTEGRALES/);
  assert.match(html, /ZONAS JWC WAR RISK/);
  assert.match(html, /CONTROL CAMBIARIO & PAGO/);

  // Check Embargo Countries
  assert.match(html, /Cuba \(CU\)/);
  assert.match(html, /Irán \(IR\)/);
  assert.match(html, /Regla 180 días EE\. UU\./);

  // Check JWC Countries
  assert.match(html, /Yemen \/ Mar Rojo \(YE\)/);
  assert.match(html, /Notificación 48–72h H&M/);
  assert.match(html, /AWRP para cuenta del Fletador/);

  // Check Payment Risk Countries
  assert.match(html, /Argelia \(DZ\)/);
  assert.match(html, /Argentina \(AR\)/);
  assert.match(html, /Demoras 30-60 días/);
  assert.match(html, /239 países auditados en Neon/);

  // Check 6 Strategic Corridors Table
  assert.match(html, /Mediterráneo Occidental (&|&amp;) Norte de África/);
  assert.match(html, /Mar Rojo (&|&amp;) Canal de Suez/);
  assert.match(html, /Mar Negro (&|&amp;) Danubio/);
  assert.match(html, /África Occidental \/ Golfo de Guinea/);
  assert.match(html, /Canal de Panamá/);
  assert.match(html, /Norte de Europa (&|&amp;) Báltico/);
});

test("3. Página 4: Descarta opiniones, hashtags (#trade), noticias > 15 días, conserva alertas operativas con DD/MM/YYYY y badge NUEVA (<=72h), y 4 KPIs en rejilla", async () => {
  const now = new Date("2026-12-15T12:00:00Z");

  const mockRows = [
    // Noise item with #trade
    {
      id: "noise-1",
      titular: "Container shipping updates #trade #tariffs",
      extracto: "General opinion on trade tariffs",
      categoria: "ARANCELES",
      severidad: "MEDIA",
      filtros_inteligentes: {},
      fecha_publicacion: new Date("2026-12-14T10:00:00Z"),
    },
    // Noise item with opinion / overcapacity in 2027
    {
      id: "noise-2",
      titular: "TOP MARITIME & EXIM NEWS: overcapacity in 2027",
      extracto: "Industry outlook and planning considerations for 2027",
      categoria: "MERCADO_SPOT",
      severidad: "MEDIA",
      filtros_inteligentes: {},
      fecha_publicacion: new Date("2026-12-14T10:00:00Z"),
    },
    // Noise item older than 15 days (> 15 days old relative to 2026-12-15)
    {
      id: "noise-old",
      titular: "Port closure due to hurricane damage",
      extracto: "Temporary disruption in Gulf of Mexico",
      categoria: "CONGESTION_PORTUARIA",
      severidad: "ALTA",
      filtros_inteligentes: {},
      fecha_publicacion: new Date("2026-11-20T10:00:00Z"), // 25 days old
    },
    // VALID item 1: <= 72h (Dec 14 relative to Dec 15) -> Should have badge NUEVA
    {
      id: "valid-1",
      titular: "Ataque con drones en Bab el-Mandeb contra buque mercante",
      extracto: "Fuerzas navales aliadas responden. Joint War Committee eleva prima de riesgo bélico.",
      categoria: "WAR RISK / JWC",
      severidad: "ALTA",
      filtros_inteligentes: { puertos_pol_pod: ["Hodeidah"] },
      fecha_publicacion: new Date("2026-12-14T10:00:00Z"), // 26 hours old -> <= 72h
    },
    // VALID item 2: 5 days old (Dec 10 relative to Dec 15) -> Valid within 15 days, but > 72h
    {
      id: "valid-2",
      titular: "Huelga de estibadores convocada en terminales de contenedores",
      extracto: "Demoras estimadas de 4 a 6 días en atraque y operativa de carga.",
      categoria: "CONGESTION_PORTUARIA",
      severidad: "MEDIA",
      filtros_inteligentes: { puertos_pol_pod: ["Mostaganem"] },
      fecha_publicacion: new Date("2026-12-10T10:00:00Z"), // 5 days old
    },
    // VALID item 3: 8 days old (Dec 07 relative to Dec 15) -> Valid within 15 days
    {
      id: "valid-3",
      titular: "Aviso NAVTEX: Temporal de fuerza 8 en Derrota del Golfo de Vizcaya",
      extracto: "Olas de más de 6 metros afectando la navegación de buques menores a 10.000 DWT.",
      categoria: "NAVTEX",
      severidad: "MEDIA",
      filtros_inteligentes: {},
      fecha_publicacion: new Date("2026-12-07T10:00:00Z"), // 8 days old
    },
  ];

  const mockPool = {
    query: async () => ({ rows: mockRows }),
  };

  const logbookRes = await queryGeopoliticalLogbook(mockPool, now);

  // Check noise discarded
  assert.equal(logbookRes.topAlerts.some((a) => a.titular.includes("#trade")), false, "Must discard hashtags (#trade)");
  assert.equal(logbookRes.topAlerts.some((a) => a.titular.includes("overcapacity in 2027")), false, "Must discard opinion/bulletins");
  assert.equal(logbookRes.topAlerts.some((a) => a.titular.includes("hurricane damage")), false, "Must discard alerts older than 15 days");

  // Check surviving valid alerts
  assert.equal(logbookRes.topAlerts.length, 3);
  const newAlert = logbookRes.topAlerts.find((a) => a.id === "valid-1");
  assert.ok(newAlert);
  assert.equal(newAlert.isNew, true, "Alert of <= 72h must have isNew: true");
  assert.equal(newAlert.fechaPublicacion, "14/12/2026", "Must format date as DD/MM/YYYY");
  assert.match(newAlert.suggestedClause, /CONWARTIME 2013 \/ VOYWAR 2013/);

  const olderAlert = logbookRes.topAlerts.find((a) => a.id === "valid-2");
  assert.ok(olderAlert);
  assert.equal(olderAlert.isNew, false, "Alert of > 72h must not have isNew: true");
  assert.equal(olderAlert.fechaPublicacion, "10/12/2026");

  // HTML Rendering verification
  const reportData = {
    reportId: "MR-TEST-PAGE4-001",
    generatedAt: now.toISOString(),
    periodStart: "2026-12-08",
    periodEnd: "2026-12-15",
    daysAnalyzed: 7,
    totalSimulations: 0,
    dossiersCount: 0,
    inquiriesCount: 0,
    voyagesCount: 0,
    globalAvgFreightGross: null,
    globalAvgTce: null,
    totalActiveBallastAlerts: 0,
    totalActiveJwcAlerts: 0,
    executiveNarrative: "",
    categories: [],
    thermometer: { repositioningEfficiencyScore: null, ballastRatioPercent: null, statusLabel: "SIN_DATOS", description: "" },
    marketBenchmarks: { dataBridgeSynced: false, bdi: null, globalBunkers: null, tceSpotByClass: { capesize: null, panamax: null, supramax: null, handysize: null }, carbonPrice: null, topHubBunkers: [] },
    geopoliticalLogbook: logbookRes,
    riskAlerts: { externalRiskFeedConnected: false, externalFeedNote: "", realOperationalAlerts: [], jwcZones: [], portCongestion: [] },
  };

  const html = buildMarketReportHtmlTemplate(reportData);

  // Check 4 KPI grid
  assert.match(html, /grid-template-columns:\s*repeat\(4,\s*minmax\(0,\s*1fr\)\)/);
  assert.match(html, /NAVTEX & AVISOS/);
  assert.match(html, /WAR RISK \/ JWC/);
  assert.match(html, /DISRUPCIONES PORTUARIAS/);
  assert.match(html, /SANCIONES & ARANCELES/);

  // Check Date and NUEVA badge
  assert.match(html, /14\/12\/2026\s*<span class="badge badge-new">NUEVA<\/span>/);
  assert.match(html, /10\/12\/2026/);
  assert.doesNotMatch(html, />Vigente</);

  // Check empty state notice when < 3 alerts
  const emptyReportData = {
    ...reportData,
    geopoliticalLogbook: { kpis: { navtex: 0, warRiskJwc: 0, disrupciones: 0, sanciones: 0, total: 0 }, topAlerts: [] },
  };
  const emptyHtml = buildMarketReportHtmlTemplate(emptyReportData);
  assert.match(emptyHtml, /Sin nuevas disrupciones críticas registradas en los últimos 15 días/);
});

test("4. Página 5: Incluye las 6 cláusulas protectoras BIMCO/GENCON (retrasos de Banco Central, divisa convertible, BBB/Lien)", () => {
  const reportData = {
    reportId: "MR-TEST-PAGE5-001",
    generatedAt: new Date().toISOString(),
    periodStart: "2026-12-08",
    periodEnd: "2026-12-15",
    daysAnalyzed: 7,
    totalSimulations: 1,
    dossiersCount: 1,
    inquiriesCount: 0,
    voyagesCount: 0,
    globalAvgFreightGross: 30,
    globalAvgTce: 12000,
    totalActiveBallastAlerts: 0,
    totalActiveJwcAlerts: 0,
    executiveNarrative: "",
    categories: [
      {
        category: "Carga General",
        dominantVesselType: "Handysize",
        avgFreightGrossPerTon: 30,
        weeklyTrendPercent: null,
        avgTcePerDay: 12000,
        simulationCount: 1,
        activeBallastAlerts: 0,
        activeJwcAlerts: 0,
        riskStatus: "RIESGO PAGO / DZ",
        primaryRoutes: ["Bejaia -> Aveiro"],
      },
    ],
    thermometer: { repositioningEfficiencyScore: null, ballastRatioPercent: null, statusLabel: "SIN_DATOS", description: "" },
    marketBenchmarks: { dataBridgeSynced: false, bdi: null, globalBunkers: null, tceSpotByClass: { capesize: null, panamax: null, supramax: null, handysize: null }, carbonPrice: { priceUsd: 74.5, recordDate: "2026-12-15" }, topHubBunkers: [] },
    riskAlerts: { externalRiskFeedConnected: false, externalFeedNote: "", realOperationalAlerts: [], jwcZones: [], portCongestion: [] },
  };

  const html = buildMarketReportHtmlTemplate(reportData);

  // 1. CONWARTIME 2013 / VOYWAR 2013
  assert.match(html, /CONWARTIME 2013 \/ VOYWAR 2013/);
  assert.match(html, /Additional War Risk Premiums - AWRP/);

  // 2. BIMCO Sanctions Clause 2020
  assert.match(html, /BIMCO Sanctions Clause 2020/);
  assert.match(html, /Designated Party subject to any Sanctions Authority/);

  // 3. Central Bank Transfer Delays / Non-Payment Clause
  assert.match(html, /Retrasos de Banco Central & Demoras de Flete/);
  assert.match(html, /central bank approvals, import licenses or banking delays/);
  assert.match(html, /Argelia DZ \/ Argentina AR/); // Direct application warning for DZ route!

  // 4. BIMCO Currency Contingency & Convertible Currency
  assert.match(html, /BIMCO Divisa Convertible & Cuenta Offshore/);
  assert.match(html, /freely convertible and transferable funds to Owners/);

  // 5. GENCON Cláusula 8: Before Breaking Bulk (BBB) & Lien on Cargo
  assert.match(html, /GENCON Cláusula 8 & Flete Previo a Descarga \(BBB\)/);
  assert.match(html, /paid before breaking bulk \(BBB\) and fully received in cleared funds/);
  assert.match(html, /absolute lien on the cargo/);

  // 6. BIMCO Emission Trading Scheme (ETS) & FuelEU Maritime Clause
  assert.match(html, /BIMCO EU ETS & FuelEU Maritime Clause/);
  assert.match(html, /EU Allowances - EUAs/);
  assert.match(html, /\$74\.50\/TM CO₂/); // Uses real carbon price from Page 2!
});

test("5. Paginación limpia Página 1 de 5 hasta Página 5 de 5, saltos de página entre secciones y CERO bg-slate-900", () => {
  const reportData = {
    reportId: "MR-TEST-PAGE-PAGINATION",
    generatedAt: new Date().toISOString(),
    periodStart: "2026-12-08",
    periodEnd: "2026-12-15",
    daysAnalyzed: 7,
    totalSimulations: 0,
    dossiersCount: 0,
    inquiriesCount: 0,
    voyagesCount: 0,
    globalAvgFreightGross: null,
    globalAvgTce: null,
    totalActiveBallastAlerts: 0,
    totalActiveJwcAlerts: 0,
    executiveNarrative: "",
    categories: [],
    thermometer: { repositioningEfficiencyScore: null, ballastRatioPercent: null, statusLabel: "SIN_DATOS", description: "" },
    marketBenchmarks: { dataBridgeSynced: false, bdi: null, globalBunkers: null, tceSpotByClass: { capesize: null, panamax: null, supramax: null, handysize: null }, carbonPrice: null, topHubBunkers: [] },
    riskAlerts: { externalRiskFeedConnected: false, externalFeedNote: "", realOperationalAlerts: [], jwcZones: [], portCongestion: [] },
  };

  const html = buildMarketReportHtmlTemplate(reportData);

  // Check 5 footers with continuity text
  assert.match(html, /Página 1 de 5 · Continúa en Página 2 con Telemetría SPOT & Búnker/);
  assert.match(html, /Página 2 de 5 · Continúa en Página 3 con Inteligencia Geopolítica & Corredores/);
  assert.match(html, /Página 3 de 5 · Continúa en Página 4 con Radar de Alertas Operativas & NAVTEX/);
  assert.match(html, /Página 4 de 5 · Continúa en Página 5 con Anexo Contractual BIMCO & Protección de Pago/);
  assert.match(html, /Página 5 de 5 · Informe Técnico Certificado · Política Zero-Fake/);

  // Count explicit page-break divs (must have 4 page breaks between the 5 pages)
  const pageBreakMatches = html.match(/page-break-before:\s*always;\s*break-before:\s*page;/g) || [];
  assert.equal(pageBreakMatches.length >= 4, true, "Must have explicit page break dividers between all 5 pages");

  // Verify total absence of bg-slate-900 (High contrast light theme requirement)
  assert.doesNotMatch(html, /bg-slate-900/);
  assert.doesNotMatch(html, /background:\s*#0f172a/i);

  // Also verify CSS file / template code has zero bg-slate-900
  const templateCode = fs.readFileSync(path.join(process.cwd(), "db/market-report-template.ts"), "utf8");
  assert.doesNotMatch(templateCode, /bg-slate-900/);
});
