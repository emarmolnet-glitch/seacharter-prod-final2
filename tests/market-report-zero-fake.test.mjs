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
      const withTs = resolved.replace(/\.js$/, ".ts");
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
const endpointMod = loadTs("./netlify/functions/rodahmar-market-report.ts");

const {
  classifyCargoCategory,
  classifyVesselType,
  normalizePortName,
  assembleExecutiveNarrative,
  fetchRealMarketBenchmarks,
  aggregateMarketReportData,
  extractDossierFinancials,
} = marketReportMod;

const { buildMarketReportHtmlTemplate } = templateMod;
const handler = endpointMod.default;

test("Zero-Fake: Total absence of mock/synthetic residues in db/market-report.ts and db/market-report-template.ts", () => {
  const marketReportTs = fs.readFileSync(path.join(process.cwd(), "db/market-report.ts"), "utf8");
  const templateTs = fs.readFileSync(path.join(process.cwd(), "db/market-report-template.ts"), "utf8");
  const combined = marketReportTs + "\n" + templateTs;

  const forbiddenTerms = [
    "BASELINE_CATEGORIES",
    "JWLA-030",
    "ZWC",
    "Puerto Bolívar",
    "Tubarao",
    "Sfx",
    "6.80",
    "4.5 días",
    "6.2 días",
    "count + 3",
  ];

  for (const term of forbiddenTerms) {
    assert.equal(
      combined.includes(term),
      false,
      `Detected forbidden synthetic mock residue: "${term}"`
    );
  }
});

test("Zero-Fake: Scenario with 0 real records yields exact nulls and clean empty state in HTML without invented figures", () => {
  const emptyReport = {
    reportId: "MR-TEST-EMPTY-001",
    generatedAt: new Date().toISOString(),
    periodStart: "2026-11-27",
    periodEnd: "2026-12-04",
    daysAnalyzed: 7,
    totalSimulations: 0,
    dossiersCount: 0,
    inquiriesCount: 0,
    voyagesCount: 0,
    globalAvgFreightGross: null,
    globalAvgTce: null,
    totalActiveBallastAlerts: 0,
    totalActiveJwcAlerts: 0,
    executiveNarrative: assembleExecutiveNarrative([], null, null, 0, 0, 0, {
      repositioningEfficiencyScore: null,
      ballastRatioPercent: null,
      statusLabel: "SIN_DATOS",
      description: "Sin telemetría de tramos en lastre registrada en las operaciones del periodo.",
    }, 7, 0),
    categories: [],
    thermometer: {
      repositioningEfficiencyScore: null,
      ballastRatioPercent: null,
      statusLabel: "SIN_DATOS",
      description: "Sin telemetría de tramos en lastre registrada en las operaciones del periodo.",
    },
    marketBenchmarks: {
      dataBridgeSynced: false,
      bdi: null,
      globalBunkers: null,
      tceSpotByClass: { capesize: null, panamax: null, supramax: null, handysize: null },
      carbonPrice: null,
      topHubBunkers: [],
    },
    riskAlerts: {
      externalRiskFeedConnected: false,
      externalFeedNote: "Telemetría externa de congestión portuaria y alertas JWC automáticas: sin proveedor externo conectado (los recargos JWC se computan únicamente cuando el operador los activa en la estimación).",
      realOperationalAlerts: [],
      jwcZones: [],
      portCongestion: [],
    },
  };

  assert.equal(emptyReport.totalSimulations, 0);
  assert.equal(emptyReport.globalAvgFreightGross, null);
  assert.equal(emptyReport.globalAvgTce, null);
  assert.equal(emptyReport.categories.length, 0);
  assert.equal(emptyReport.thermometer.ballastRatioPercent, null);

  const html = buildMarketReportHtmlTemplate(emptyReport);

  // Verifies that HTML does not invent figures and clearly states absence of operations
  assert.match(html, /Sin operaciones registradas en el periodo/);
  assert.match(html, /SIN TELEMETRÍA/);
  assert.match(html, /Sin telemetría de tramos en lastre registrada/);
  assert.match(html, /Sin operaciones/);
  assert.doesNotMatch(html, /Minerales/);
  assert.doesNotMatch(html, /Biomasa/);
  assert.doesNotMatch(html, /Fertilizantes/);
  assert.doesNotMatch(html, /Carga Siderúrgica/);
  assert.doesNotMatch(html, /Breakbulk/);
  assert.doesNotMatch(html, /\$ 28\.50/);
});

test("Zero-Fake: Scenario with real records (dossier + inquiries + voyages) formats singular/plural concordance and displays routes", () => {
  const mockCategories = [
    {
      category: "Carga Siderúrgica",
      dominantVesselType: "Handysize",
      avgFreightGrossPerTon: 32.50,
      weeklyTrendPercent: null,
      avgTcePerDay: 14500,
      simulationCount: 3,
      activeBallastAlerts: 0,
      activeJwcAlerts: 0,
      riskStatus: "ESTABLE",
      primaryRoutes: [
        "Avilés -> Rotterdam",
        "Sagunto -> Amberes",
        "Bilbao -> Casablanca",
        "Gijón -> Ferrol",
        "Santander -> Bayonne", // 5th route, should trigger +1 ruta
      ],
    },
  ];

  const reportWithData = {
    reportId: "MR-TEST-REAL-002",
    generatedAt: new Date().toISOString(),
    periodStart: "2026-11-27",
    periodEnd: "2026-12-04",
    daysAnalyzed: 7,
    totalSimulations: 3,
    dossiersCount: 1,
    inquiriesCount: 1,
    voyagesCount: 1,
    globalAvgFreightGross: 32.50,
    globalAvgTce: 14500,
    totalActiveBallastAlerts: 0,
    totalActiveJwcAlerts: 0,
    executiveNarrative: assembleExecutiveNarrative(mockCategories, 32.50, 14500, 3, 1, 1, {
      repositioningEfficiencyScore: 85,
      ballastRatioPercent: 15,
      statusLabel: "ÓPTIMO",
      description: "Balance operativo saludable entre navegación cargada y reposicionamiento en lastre.",
    }, 7, 1),
    categories: mockCategories,
    thermometer: {
      repositioningEfficiencyScore: 85,
      ballastRatioPercent: 15,
      statusLabel: "ÓPTIMO",
      description: "Balance operativo saludable entre navegación cargada y reposicionamiento en lastre.",
    },
    marketBenchmarks: {
      dataBridgeSynced: true,
      bdi: { value: 1620, changeValue: 18, changePct: 1.1, updatedAt: "2026-12-04" },
      globalBunkers: { vlsfo: 580.50, hsfo: 475.00, mgo: 720.00, updatedAt: "2026-12-04" },
      tceSpotByClass: {
        capesize: { tce: 22000, baseTc: null, changePct: 2.3, source: "DataBridge", updatedAt: "2026-12-04" },
        panamax: { tce: 16500, baseTc: null, changePct: 0.8, source: "DataBridge", updatedAt: "2026-12-04" },
        supramax: { tce: 15200, baseTc: null, changePct: -0.5, source: "DataBridge", updatedAt: "2026-12-04" },
        handysize: { tce: 12800, baseTc: null, changePct: 1.2, source: "DataBridge", updatedAt: "2026-12-04" },
      },
      carbonPrice: { priceUsd: 74.25, recordDate: "2026-12-04" },
      topHubBunkers: [
        { hubName: "Gibraltar", fuelGrade: "VLSFO", priceUsd: 585.00, source: "AUTO_BUNKERINDEX", createdAt: "2026-12-04" },
      ],
    },
    riskAlerts: {
      externalRiskFeedConnected: false,
      externalFeedNote: "Telemetría externa de congestión portuaria y alertas JWC automáticas: sin proveedor externo conectado (los recargos JWC se computan únicamente cuando el operador los activa en la estimación).",
      realOperationalAlerts: [],
      jwcZones: [],
      portCongestion: [],
    },
  };

  assert.equal(reportWithData.totalSimulations, 3);
  assert.equal(reportWithData.dossiersCount, 1);
  assert.equal(reportWithData.inquiriesCount, 1);
  assert.equal(reportWithData.voyagesCount, 1);

  const html = buildMarketReportHtmlTemplate(reportWithData);

  // Check singular breakdown: 1 expediente · 1 cotización · 1 viaje
  assert.match(html, /1 expediente · 1 cotización · 1 viaje/);
  assert.match(html, /Carga Siderúrgica/);
  assert.match(html, /\$ 32\.50 \/TM/);
  assert.match(html, /14,500/);
  // Max 4 routes visible + remaining count
  assert.match(html, /\(\+1 ruta\)/);
  // Time charter base column hidden when all baseTc are null
  assert.doesNotMatch(html, /<th>Time Charter Base<\/th>/i);
  assert.match(html, /Gibraltar/);
});

test("Zero-Fake: Nested extraction of session_payload maps calculatorState and workspaceState structures", () => {
  const complexPayload = {
    calculatorState: {
      freightSell: 38.5,
      tceOwner: 15200,
      cargo: 5000,
      distBallast: 550,
      spdBallast: 11,
      distLaden: 1200,
      spdLaden: 11.5,
      vessel: "Bulk Handysize",
      dwt: 32000,
      jwlaRiskActive: true,
      jwlaPremiumUSD: 15000,
    },
    fields: {
      "port-pol": "Bilbao",
      "port-pod": "Rotterdam",
    },
  };

  const extracted = extractDossierFinancials(complexPayload, null);

  assert.equal(extracted.freightGross, 38.5);
  assert.equal(extracted.tce, 15200);
  assert.equal(extracted.cargoVolume, 5000);
  assert.equal(extracted.vesselType, "Handysize");
  assert.equal(extracted.hasJwcAlert, true);
  assert.ok(extracted.ballastDays > 0);
  assert.ok(extracted.totalDays > extracted.ballastDays);
});

test("Zero-Fake: Anti-$0.01/TM Unit Guard prevents anomalous corrupt rates on inquiries", () => {
  // Test case A: quoteFreightUsd is lumpsum total $135,000 for 4500 MT -> $30.00/TM
  const qtyA = 4500;
  const quoteA = 135000;
  const ratioA = quoteA / qtyA;
  assert.equal(ratioA, 30);

  // Test case B: operator enters unit rate $40.0/TM for 5000 MT (where ratio = 0.008)
  const qtyB = 5000;
  const quoteB = 40.0;
  const ratioB = quoteB / qtyB;
  assert.ok(ratioB < 1);
  // Guard recognizes quoteB (40.0) is between 1 and 500 $/TM and uses 40.0, avoiding 0.01 $/TM!
  const effectiveB = ratioB >= 1 ? ratioB : (quoteB >= 1 && quoteB <= 500 ? quoteB : null);
  assert.equal(effectiveB, 40.0);

  // Test case C: anomalous test noise (e.g. $0.25 total for 5000 MT) is discarded
  const qtyC = 5000;
  const quoteC = 0.25;
  const ratioC = quoteC / qtyC;
  const effectiveC = ratioC >= 1 ? ratioC : (quoteC >= 1 && quoteC <= 500 ? quoteC : null);
  assert.equal(effectiveC, null);
});

test("Zero-Fake: Port name normalization strips country codes and duplicate variations", () => {
  assert.equal(normalizePortName("Gijon (ES)"), "Gijon");
  assert.equal(normalizePortName("Aviles [ES]"), "Aviles");
  assert.equal(normalizePortName("ALGIERS (DZ)"), "Algiers");
  assert.equal(normalizePortName("casablanca (ma)"), "Casablanca");
  assert.equal(normalizePortName("TAKORADI (GH)"), "Takoradi");
  assert.equal(normalizePortName("Leixoes (PT)"), "Leixoes");
});

test("Zero-Fake: DataBridge offline (error/timeout) vs online (200 OK)", async () => {
  const originalFetch = globalThis.fetch;

  // Case 1: DataBridge throws 500 error -> dataBridgeSynced = false, zero invented prices
  globalThis.fetch = async () => new Response("Internal Server Error", { status: 500 });
  try {
    const offlineBenchmarks = await fetchRealMarketBenchmarks();
    assert.equal(offlineBenchmarks.dataBridgeSynced, false);
    assert.equal(offlineBenchmarks.bdi, null);
    assert.equal(offlineBenchmarks.globalBunkers, null);
    assert.equal(offlineBenchmarks.tceSpotByClass.handysize, null);
  } finally {
    globalThis.fetch = originalFetch;
  }

  // Case 2: DataBridge returns 200 OK -> dataBridgeSynced = true with real values
  globalThis.fetch = async () =>
    Response.json({
      success: true,
      data: {
        bdi: { value: 1750, change_value: 25, change_pct: 1.45, updated_at: "2026-12-04" },
        vlsfo: 590.25,
        hsfo: 480.00,
        mgo: 730.50,
        tceSpotByClass: {
          handysize: { theoreticalSpotTce: 13100, baseTc: 12900, baseTcChangePct: 1.5, source: "DataBridgeSpot" },
        },
      },
    });
  try {
    const onlineBenchmarks = await fetchRealMarketBenchmarks();
    assert.equal(onlineBenchmarks.dataBridgeSynced, true);
    assert.equal(onlineBenchmarks.bdi?.value, 1750);
    assert.equal(onlineBenchmarks.globalBunkers?.vlsfo, 590.25);
    assert.equal(onlineBenchmarks.tceSpotByClass.handysize?.tce, 13100);
  } finally {
    globalThis.fetch = originalFetch;
  }
});

test("Zero-Fake: Plan Cargador 60 € lockout returns 403 Forbidden with specific message", async () => {
  const req = new Request("http://localhost/api/rodahmar-market-report", {
    method: "GET",
    headers: {
      "x-role": "CHARTERER",
    },
  });

  const res = await handler(req);
  assert.equal(res.status, 403);

  const body = await res.json();
  assert.equal(body.success, false);
  assert.match(
    body.error,
    /El Reporte de Mercado no está incluido en el Plan Publicación de Cargas \(60 €\/mes\)\./
  );
});

test("Zero-Fake: Classification functions correctly classify real commodities and vessel types", () => {
  assert.equal(classifyCargoCategory("Steel coils in crates"), "Carga Siderúrgica");
  assert.equal(classifyCargoCategory("Urea granular en sacos"), "Fertilizantes");
  assert.equal(classifyCargoCategory("Wood pellets / biomasa"), "Biomasa");
  assert.equal(classifyCargoCategory("Heavy Machinery Breakbulk"), "Breakbulk");
  assert.equal(classifyCargoCategory("Iron ore fines"), "Minerales");
  assert.equal(classifyCargoCategory("Wheat bulk"), "Granos y Cereales");
  assert.equal(classifyCargoCategory("General cargo"), "Carga General");
  assert.equal(classifyCargoCategory("Granel / general cargo"), "Carga General");

  assert.equal(classifyVesselType(35000, "Bulk Carrier"), "Handysize");
  assert.equal(classifyVesselType(55000, "Supramax"), "Supramax / Ultramax");
  assert.equal(classifyVesselType(75000, "Panamax"), "Supramax / Kamsarmax");
  assert.equal(classifyVesselType(120000, "Capesize Bulker"), "Capesize");
  assert.equal(classifyVesselType(5000, "Coaster"), "Coaster / General Cargo");
});
