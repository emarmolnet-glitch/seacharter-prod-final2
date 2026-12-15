import { getPool, ensureApplicationSchema } from "./index.js";
import { fetchLatestCarbonPrice } from "../netlify/functions/lib/carbon-price.mjs";
import { normalizeMaritimePortQuery } from "../shared/port-alias-resolver.mjs";

export interface CategoryMarketSummary {
  category: string;
  dominantVesselType: string;
  avgFreightGrossPerTon: number | null;
  weeklyTrendPercent: number | null; // null if no previous week data
  avgTcePerDay: number | null;
  simulationCount: number;
  activeBallastAlerts: number;
  activeJwcAlerts: number;
  riskStatus: "ESTABLE" | "PRECAUCIÓN" | "ALTO RIESGO" | string;
  primaryRoutes: string[];
  routeCountryCodes?: string[];
}

export interface CountryRiskMasterRecord {
  country_code: string;
  country_name_es: string;
  country_name_en: string;
  risk_level: string;
  ofac_regime: string;
  eu_regime: string;
  un_regime: string;
  uk_ofsi_regime: string;
  jwc_war_risk: boolean;
  jwc_notes: string | null;
  maritime_restrictions: string;
  banking_pi_impact: string;
  sensitive_cargoes: string[];
  recommended_bimco_clauses: string[];
  summary_es: string;
  last_verified_at: string | null;
}

export interface CountryRiskJurisdictionItem {
  countryCode: string;
  countryNameEs: string;
  countryNameEn: string;
  riskLevel: string;
  ofacRegime: string;
  euRegime: string;
  unRegime: string;
  ukOfsiRegime: string;
  jwcWarRisk: boolean;
  jwcNotes: string | null;
  maritimeRestrictions: string;
  bankingPiImpact: string;
  sensitiveCargoes: string[];
  recommendedBimcoClauses: string[];
  summaryEs: string;
  lastVerifiedAt: string;
}

export interface StrategicCorridorStatus {
  corridor: string;
  riskLevel: string;
  warRiskJwc: string;
  disruptionsAvgDelay: string;
  regulationBimcoKey: string;
  activeAlertsCount: number;
}

export interface CountryRiskSemaphoreData {
  totalMonitoredCountries: number;
  lastVerifiedAt: string | null;
  embargoJurisdictions: CountryRiskJurisdictionItem[];
  jwcJurisdictions: CountryRiskJurisdictionItem[];
  paymentRiskJurisdictions: CountryRiskJurisdictionItem[];
  strategicCorridors: StrategicCorridorStatus[];
  allRows?: CountryRiskMasterRecord[];
}

export interface HubBunkerPrice {
  hubName: string;
  fuelGrade: string;
  priceUsd: number;
  source: string | null;
  createdAt: string;
}

export interface RealMarketBenchmarks {
  dataBridgeSynced: boolean;
  bdi: {
    value: number | null;
    changeValue: number | null;
    changePct: number | null;
    updatedAt: string | null;
  } | null;
  globalBunkers: {
    vlsfo: number | null;
    hsfo: number | null;
    mgo: number | null;
    updatedAt: string | null;
  } | null;
  tceSpotByClass: {
    capesize: { tce: number | null; baseTc: number | null; changePct: number | null; source: string | null; updatedAt: string | null } | null;
    panamax: { tce: number | null; baseTc: number | null; changePct: number | null; source: string | null; updatedAt: string | null } | null;
    supramax: { tce: number | null; baseTc: number | null; changePct: number | null; source: string | null; updatedAt: string | null } | null;
    handysize: { tce: number | null; baseTc: number | null; changePct: number | null; source: string | null; updatedAt: string | null } | null;
  };
  carbonPrice: {
    priceUsd: number | null;
    recordDate: string | null;
  } | null;
  topHubBunkers: HubBunkerPrice[];
}

export interface SpotClassHistory {
  vesselClass: "Capesize" | "Panamax" | "Supramax" | "Handysize";
  rates: Array<{ date: string; rate: number }>;
  latestRate: number | null;
  deltaPct: number | null; // variation between latest and ~7 days ago (or previous available)
}

export interface SpotMarketHistory {
  classes: {
    capesize: SpotClassHistory;
    panamax: SpotClassHistory;
    supramax: SpotClassHistory;
    handysize: SpotClassHistory;
  };
  overallDeltaPct: number | null;
  trendLabel: "▲ Alcista" | "▼ Bajista" | "▬ Estable" | "N/D";
  marketBalance:
    | "FAVORECE AL ARMADOR (Owners' Market)"
    | "FAVORECE AL FLETADOR (Charterers' Market)"
    | "MERCADO EQUILIBRADO (Balanced)"
    | "SIN_DATOS";
  bdiKpi: {
    value: number | null;
    changePct: number | null;
    source: string;
    recordDate: string | null;
  } | null;
}

export interface DailyBunkerAverage {
  date: string; // YYYY-MM-DD
  vlsfo: number | null;
  ifo380: number | null;
  mgo: number | null;
}

export interface BunkerMarketHistory {
  dailySeries: DailyBunkerAverage[];
  latestPrices: {
    vlsfo: number | null;
    ifo380: number | null;
    mgo: number | null;
    date: string | null;
  };
}

export interface LogbookAlertItem {
  id: string;
  fechaPublicacion: string;
  corredorPuerto: string;
  titular: string;
  extracto: string;
  categoria: string;
  nivel: "ALTA" | "MEDIA" | "BAJA";
  isNew?: boolean;
  suggestedClause?: string;
  unlocode?: string | null;
}

export interface GeopoliticalLogbookSummary {
  kpis: {
    navtex: number;
    warRiskJwc: number;
    disrupciones: number;
    sanciones: number;
    total: number;
  };
  topAlerts: LogbookAlertItem[];
}

export const DEFAULT_SPOT_HISTORY: SpotMarketHistory = {
  classes: {
    capesize: { vesselClass: "Capesize", rates: [], latestRate: null, deltaPct: null },
    panamax: { vesselClass: "Panamax", rates: [], latestRate: null, deltaPct: null },
    supramax: { vesselClass: "Supramax", rates: [], latestRate: null, deltaPct: null },
    handysize: { vesselClass: "Handysize", rates: [], latestRate: null, deltaPct: null },
  },
  overallDeltaPct: null,
  trendLabel: "N/D",
  marketBalance: "SIN_DATOS",
  bdiKpi: null,
};

export const DEFAULT_BUNKER_HISTORY: BunkerMarketHistory = {
  dailySeries: [],
  latestPrices: { vlsfo: null, ifo380: null, mgo: null, date: null },
};

export const DEFAULT_GEOPOLITICAL_LOGBOOK: GeopoliticalLogbookSummary = {
  kpis: { navtex: 0, warRiskJwc: 0, disrupciones: 0, sanciones: 0, total: 0 },
  topAlerts: [],
};

export interface MarketReportData {
  reportId: string;
  generatedAt: string;
  periodStart: string;
  periodEnd: string;
  daysAnalyzed: number;
  totalSimulations: number; // exact count of real records (dossiers + inquiries + voyages deduplicated)
  dossiersCount: number;
  inquiriesCount: number;
  voyagesCount: number;
  globalAvgFreightGross: number | null;
  globalAvgTce: number | null;
  totalActiveBallastAlerts: number;
  totalActiveJwcAlerts: number;
  executiveNarrative: string;
  categories: CategoryMarketSummary[];
  thermometer: {
    repositioningEfficiencyScore: number | null; // 0 - 100 or null if no data
    ballastRatioPercent: number | null; // null if no data
    statusLabel: "ÓPTIMO" | "MODERADO" | "ALTO RIESGO DE REPOSICIONAMIENTO" | "SIN_DATOS";
    description: string;
  };
  marketBenchmarks: RealMarketBenchmarks;
  spotHistory?: SpotMarketHistory;
  bunkerHistory?: BunkerMarketHistory;
  geopoliticalLogbook?: GeopoliticalLogbookSummary;
  countryRiskSemaphore?: CountryRiskSemaphoreData;
  riskAlerts: {
    externalRiskFeedConnected: false;
    externalFeedNote: string;
    realOperationalAlerts: Array<{
      reference: string;
      type: "JWLA_WAR_RISK" | "HIGH_BALLAST" | "OPERATIONAL_DELAY";
      description: string;
      detectedAt: string;
    }>;
    jwcZones: Array<{
      zone: string;
      surchargeDesc: string;
      impactPerTon: number;
      level: "ALTO" | "CRÍTICO";
    }>;
    portCongestion: Array<{
      port: string;
      waitingDaysAvg: number;
      impactTcePerDay: number;
      status: "CONGESTIONADO" | "DEMORA MODERADA";
    }>;
  };
}

export interface AggregateMarketReportOptions {
  days?: number;
  accountKey?: string | null;
  organizationId?: string | null;
}

export function classifyCargoCategory(cargoText?: string | null): string {
  const clean = String(cargoText || "").trim().toLowerCase();
  if (!clean) return "Carga General";
  if (/sider|acier|steel|bobina|scrap|chatarra|palanquilla|alambron|tubo|perfil/.test(clean)) return "Carga Siderúrgica";
  if (/fertiliz|urea|dap|map|npk|potasa|nitrat|sulfat/.test(clean)) return "Fertilizantes";
  if (/biomasa|biomass|pellet|astilla|cascarilla|orujillo|madera/.test(clean)) return "Biomasa";
  if (/breakbulk|maquinaria|proyecto|saco|ensacado|big\s*bag|cajas|piezas/.test(clean)) return "Breakbulk";
  if (/mineral|hierro|iron|bauxita|carbon|coal|cobre|clinker|cemento|yeso/.test(clean)) return "Minerales";
  if (/grano|trigo|soja|maiz|wheat|corn|barley|cereal|pienso|feed/.test(clean)) return "Granos y Cereales";
  if (/granel\s*\/\s*general|general\s*cargo|carga\s*general|dry\s*bulk|granel/.test(clean)) return "Carga General";
  return clean.charAt(0).toUpperCase() + clean.slice(1);
}

export function classifyVesselType(dwt?: number | null, declaredType?: string | null): string {
  const text = String(declaredType || "").toLowerCase();
  if (text.includes("coaster") || text.includes("minibulker") || (dwt && dwt < 10000)) return "Coaster / General Cargo";
  if (text.includes("capesize") || text.includes("cape") || (dwt && dwt >= 100000)) return "Capesize";
  if (text.includes("kamsarmax") || text.includes("panamax") || (dwt && dwt >= 65000)) return "Supramax / Kamsarmax";
  if (text.includes("supramax") || text.includes("ultramax") || (dwt && dwt >= 40000)) return "Supramax / Ultramax";
  if (dwt && dwt >= 10000) return "Handysize";
  if (text.includes("handy")) return "Handysize";
  return declaredType ? String(declaredType).trim() : "Handysize";
}

export function normalizePortName(portText?: string | null): string {
  let clean = String(portText || "").trim();
  if (!clean) return "";
  // Remove country code suffixes like (ES), (DZ), (PT), (MA), (GH), [ES], etc.
  clean = clean.replace(/\s*[\(\[]([A-Za-z]{2,3})[\)\]]/gi, "").trim();
  // Strip trailing punctuation
  clean = clean.replace(/[,;.\-]+$/, "").trim();
  // Normalize double spaces
  clean = clean.replace(/\s+/g, " ");
  // Title case words
  return clean
    .toLowerCase()
    .split(/\s+/)
    .map((w) => w.charAt(0).toUpperCase() + w.slice(1))
    .join(" ");
}

export function assembleExecutiveNarrative(
  categories: CategoryMarketSummary[],
  globalAvgFreight: number | null,
  globalAvgTce: number | null,
  totalSimulations: number,
  dossiersCount: number,
  inquiriesCount: number,
  thermometer: MarketReportData["thermometer"],
  daysAnalyzed: number,
  voyagesCount: number = 0
): string {
  if (totalSimulations === 0) {
    return `Durante los últimos **${daysAnalyzed} días** no se han registrado simulaciones de viaje, expedientes cerrados ni cotizaciones activas en SeaCharter Core PRO. Las referencias operativas permanecen en espera de nuevos fixtures o consultas. Consulte los índices SPOT y precios de búnker reales sincronizados desde DataBridge en la sección de inteligencia de mercado.`;
  }

  const freightNote = globalAvgFreight !== null
    ? `registrando una tarifa media All-In Gross de **$${globalAvgFreight.toFixed(2)}/TM**`
    : `sin fletes unitarios computables`;

  const tceNote = globalAvgTce !== null
    ? `y un TCE promedio de **$${globalAvgTce.toLocaleString("en-US")}/día**`
    : ``;

  const breakdownParts: string[] = [];
  if (dossiersCount > 0) {
    breakdownParts.push(`**${dossiersCount} ${dossiersCount === 1 ? "expediente de viaje" : "expedientes de viaje"}**`);
  }
  if (inquiriesCount > 0) {
    breakdownParts.push(`**${inquiriesCount} ${inquiriesCount === 1 ? "cotización firme" : "cotizaciones firmes"}**`);
  }
  if (voyagesCount > 0) {
    breakdownParts.push(`**${voyagesCount} ${voyagesCount === 1 ? "viaje auditado" : "viajes auditados"}**`);
  }
  const breakdownStr = breakdownParts.length > 0 ? ` (${breakdownParts.join(" · ")})` : "";

  let categoriesSummary = "";
  if (categories.length > 0) {
    const names = categories.map((c) => c.category).join(", ");
    categoriesSummary = ` La actividad analizada se distribuye en ${categories.length} categoría(s): **${names}**.`;
  }

  let thermometerNote = "";
  if (thermometer.ballastRatioPercent !== null && thermometer.repositioningEfficiencyScore !== null) {
    thermometerNote = ` El diagnóstico operacional de reposicionamiento marca **${thermometer.statusLabel}** (Ratio de lastre: ${thermometer.ballastRatioPercent}%, Score de eficiencia: ${thermometer.repositioningEfficiencyScore}/100).`;
  } else {
    thermometerNote = ` No se registraron tramos de lastre auditables en las operaciones de la muestra.`;
  }

  return `Durante los últimos **${daysAnalyzed} días**, SeaCharter Core PRO ha auditado e indexado **${totalSimulations} operaciones reales**${breakdownStr}, ${freightNote} ${tceNote}.${categoriesSummary}${thermometerNote}`;
}

declare const process: { env: Record<string, string | undefined> };

function readEnv(...names: string[]): string {
  for (const name of names) {
    const val = String(process.env[name] || "").trim();
    if (val) return val;
  }
  return "";
}

export async function fetchRealMarketBenchmarks(): Promise<RealMarketBenchmarks> {
  const origin = readEnv(
    "DATA_BRIDGE_PROXY_ORIGIN",
    "DATA_BRIDGE_API_URL",
    "DATA_BRIDGE_URL",
    "VITE_DATA_BRIDGE_API_URL",
    "VITE_DATA_BRIDGE_URL"
  ) || "https://calm-shortbread-55bcfc.netlify.app";

  let dataBridgeSynced = false;
  let bdi: RealMarketBenchmarks["bdi"] = null;
  let globalBunkers: RealMarketBenchmarks["globalBunkers"] = null;
  const tceSpotByClass: RealMarketBenchmarks["tceSpotByClass"] = {
    capesize: null,
    panamax: null,
    supramax: null,
    handysize: null,
  };

  try {
    const headers = new Headers({ Accept: "application/json" });
    const apiSecret = readEnv("DATA_BRIDGE_API_SECRET", "VITE_DATA_BRIDGE_API_SECRET");
    const apiKey = readEnv("DATA_BRIDGE_API_KEY", "VITE_DATA_BRIDGE_API_KEY");
    if (apiSecret) headers.set("authorization", `Bearer ${apiSecret}`);
    if (apiKey) headers.set("x-api-key", apiKey);

    const targetUrl = new URL("/api/get-market-data", `${origin.replace(/\/+$/, "")}/`);
    const resp = await fetch(targetUrl, {
      headers,
      signal: AbortSignal.timeout(5000),
    });

    if (resp.ok) {
      const payload = await resp.json().catch(() => null);
      const record = payload?.data && typeof payload.data === "object" ? payload.data : payload;

      if (record && typeof record === "object") {
        dataBridgeSynced = true;

        // BDI
        const bdiRaw = record.bdi || record.baltic_dry_index || record.balticDryIndex;
        if (bdiRaw && typeof bdiRaw === "object") {
          const val = Number(bdiRaw.value ?? bdiRaw.index ?? record.bdi_index);
          bdi = {
            value: Number.isFinite(val) && val > 0 ? val : null,
            changeValue: Number.isFinite(Number(bdiRaw.change_value ?? bdiRaw.change)) ? Number(bdiRaw.change_value ?? bdiRaw.change) : null,
            changePct: Number.isFinite(Number(bdiRaw.change_pct ?? bdiRaw.variation_pct)) ? Number(bdiRaw.change_pct ?? bdiRaw.variation_pct) : null,
            updatedAt: bdiRaw.updated_at || record.bdi_updated_at || null,
          };
        } else if (Number.isFinite(Number(record.bdi_index ?? record.bdi))) {
          const val = Number(record.bdi_index ?? record.bdi);
          bdi = {
            value: val > 0 ? val : null,
            changeValue: Number.isFinite(Number(record.bdi_change_value)) ? Number(record.bdi_change_value) : null,
            changePct: Number.isFinite(Number(record.bdi_change_pct)) ? Number(record.bdi_change_pct) : null,
            updatedAt: record.bdi_updated_at || record.updated_at || null,
          };
        }

        // Global Bunkers
        const vlsfo = Number(record.vlsfo);
        const hsfo = Number(record.hsfo ?? record.ifo380);
        const mgo = Number(record.mgo);
        if (Number.isFinite(vlsfo) || Number.isFinite(hsfo) || Number.isFinite(mgo)) {
          globalBunkers = {
            vlsfo: Number.isFinite(vlsfo) && vlsfo > 0 ? vlsfo : null,
            hsfo: Number.isFinite(hsfo) && hsfo > 0 ? hsfo : null,
            mgo: Number.isFinite(mgo) && mgo > 0 ? mgo : null,
            updatedAt: record.bunkers_updated_at || record.updated_at || null,
          };
        }

        // TCE Spot by class
        const spotContainer = record.tceSpotByClass || record.tce_spot_by_class || record.predictive_v2?.metrics || record.predictiveV2?.metrics;
        if (spotContainer && typeof spotContainer === "object") {
          const classes = ["capesize", "panamax", "supramax", "handysize"] as const;
          for (const cls of classes) {
            const clsObj = spotContainer[cls] || spotContainer[cls.toUpperCase()] || spotContainer[cls.charAt(0).toUpperCase() + cls.slice(1)];
            if (clsObj && typeof clsObj === "object") {
              const tce = Number(clsObj.theoreticalSpotTce ?? clsObj.theoretical_spot_tce ?? clsObj.tceSpot ?? clsObj.tce_spot ?? clsObj.value);
              const baseTcRaw = clsObj.baseTc !== undefined && clsObj.baseTc !== null
                ? Number(clsObj.baseTc)
                : clsObj.base_tc !== undefined && clsObj.base_tc !== null
                ? Number(clsObj.base_tc)
                : clsObj.tc !== undefined && clsObj.tc !== null
                ? Number(clsObj.tc)
                : null;
              const baseTc = Number.isFinite(baseTcRaw) && baseTcRaw! > 0 ? baseTcRaw : null;
              const changePct = Number(clsObj.baseTcChangePct ?? clsObj.changePct ?? clsObj.change_pct ?? clsObj.variation_pct);
              const updatedAt = clsObj.updatedAt || clsObj.updated_at || clsObj.tce_spot_updated_at || record.tce_spot_updated_at || record.updated_at || null;

              tceSpotByClass[cls] = {
                tce: Number.isFinite(tce) && tce > 0 ? tce : null,
                baseTc,
                changePct: Number.isFinite(changePct) ? changePct : null,
                source: clsObj.source ? String(clsObj.source) : null,
                updatedAt: updatedAt ? String(updatedAt) : null,
              };
            }
          }
        }
      }
    }
  } catch (err) {
    console.warn("[market-report] DataBridge market telemetry unreachable, setting dataBridgeSynced=false:", err instanceof Error ? err.message : String(err));
    dataBridgeSynced = false;
  }

  // Neon DB Queries: Top Hub Bunkers (Ordered by created_at DESC first, max 8) & Carbon Price
  let topHubBunkers: HubBunkerPrice[] = [];
  let carbonPrice: RealMarketBenchmarks["carbonPrice"] = null;

  try {
    const pool = getPool();

    // 1. bunker_prices_log: latest distinct per hub & grade, ordered by created_at DESC, hub_name ASC, max 8
    const bunkerRes = await pool.query<{
      hub_name: string;
      fuel_grade: string;
      price: number | string;
      source: string | null;
      created_at: string | Date;
    }>(`
      WITH latest_bunkers AS (
        SELECT DISTINCT ON (
          UPPER(BTRIM(hub_name)),
          UPPER(REPLACE(BTRIM(fuel_grade), ' ', ''))
        )
          BTRIM(hub_name) AS hub_name,
          UPPER(REPLACE(BTRIM(fuel_grade), ' ', '')) AS fuel_grade,
          price::float8 AS price,
          source,
          created_at
        FROM bunker_prices_log
        WHERE price IS NOT NULL
          AND price > 0
          AND NULLIF(BTRIM(hub_name), '') IS NOT NULL
          AND NULLIF(BTRIM(fuel_grade), '') IS NOT NULL
        ORDER BY
          UPPER(BTRIM(hub_name)),
          UPPER(REPLACE(BTRIM(fuel_grade), ' ', '')),
          created_at DESC,
          id DESC
      )
      SELECT *
      FROM latest_bunkers
      ORDER BY created_at DESC, hub_name ASC
      LIMIT 8;
    `).catch(() => ({ rows: [] }));

    topHubBunkers = bunkerRes.rows.map((r: any) => ({
      hubName: r.hub_name,
      fuelGrade: r.fuel_grade,
      priceUsd: Number(r.price),
      source: r.source || null,
      createdAt: r.created_at instanceof Date ? r.created_at.toISOString().slice(0, 10) : String(r.created_at).slice(0, 10),
    }));

    // 2. market_carbon_prices
    const carbonRes = await fetchLatestCarbonPrice(pool).catch(() => null);
    if (carbonRes && typeof carbonRes === "object") {
      carbonPrice = {
        priceUsd: carbonRes.priceUsd,
        recordDate: carbonRes.recordDate,
      };
    }
  } catch (dbErr) {
    console.warn("[market-report] Could not query bunker_prices_log or carbon from Neon:", dbErr instanceof Error ? dbErr.message : String(dbErr));
  }

  return {
    dataBridgeSynced,
    bdi,
    globalBunkers,
    tceSpotByClass,
    carbonPrice,
    topHubBunkers,
  };
}

export async function querySpotMarketHistory(pool: any): Promise<SpotMarketHistory> {
  const defaultHistory: SpotMarketHistory = {
    classes: {
      capesize: { vesselClass: "Capesize", rates: [], latestRate: null, deltaPct: null },
      panamax: { vesselClass: "Panamax", rates: [], latestRate: null, deltaPct: null },
      supramax: { vesselClass: "Supramax", rates: [], latestRate: null, deltaPct: null },
      handysize: { vesselClass: "Handysize", rates: [], latestRate: null, deltaPct: null },
    },
    overallDeltaPct: null,
    trendLabel: "N/D",
    marketBalance: "SIN_DATOS",
    bdiKpi: null,
  };

  try {
    const seriesByClass: Record<string, Array<{ date: string; rate: number }>> = {
      Capesize: [],
      Panamax: [],
      Supramax: [],
      Handysize: [],
      BDI: [],
    };

    let bdiVal: number | null = null;
    let bdiChange: number | null = null;
    let bdiSource = "Baltic Exchange";
    let bdiDate: string | null = null;

    // 1. Prioritize real 30-day history from market_intelligence_logs
    try {
      const intelLogsQuery = `
        SELECT
          record_date,
          COALESCE(NULLIF(bdi_index, 0), NULLIF(bdi, 0))::float8 AS bdi_val,
          capesize_tce_spot::float8 AS capesize_rate,
          panamax_tce_spot::float8 AS panamax_rate,
          supramax_tce_spot::float8 AS supramax_rate,
          handysize_tce_spot::float8 AS handysize_rate,
          source
        FROM market_intelligence_logs
        WHERE record_date >= (
          SELECT COALESCE(MAX(record_date), CURRENT_DATE) - INTERVAL '30 days'
          FROM market_intelligence_logs
        )
        ORDER BY record_date ASC;
      `;
      const intelLogsRes = await pool.query(intelLogsQuery);
      if (intelLogsRes && Array.isArray(intelLogsRes.rows) && intelLogsRes.rows.length > 0) {
        for (const row of intelLogsRes.rows) {
          const dt = row.record_date instanceof Date
            ? row.record_date.toISOString().slice(0, 10)
            : String(row.record_date).slice(0, 10);

          const cape = Number(row.capesize_rate);
          if (Number.isFinite(cape) && cape > 0) {
            seriesByClass.Capesize.push({ date: dt, rate: cape });
          }

          const pan = Number(row.panamax_rate);
          if (Number.isFinite(pan) && pan > 0) {
            seriesByClass.Panamax.push({ date: dt, rate: pan });
          }

          const supra = Number(row.supramax_rate);
          if (Number.isFinite(supra) && supra > 0) {
            seriesByClass.Supramax.push({ date: dt, rate: supra });
          }

          const handy = Number(row.handysize_rate);
          if (Number.isFinite(handy) && handy > 0) {
            seriesByClass.Handysize.push({ date: dt, rate: handy });
          }

          const bdi = Number(row.bdi_val);
          if (Number.isFinite(bdi) && bdi > 0) {
            seriesByClass.BDI.push({ date: dt, rate: bdi });
            bdiVal = bdi;
            bdiDate = dt;
            bdiSource = row.source || "DataBridge Intelligence";
          }
        }
      }
    } catch (_) {
      // market_intelligence_logs query failed or table not available; fallback will handle
    }

    // 2. Query BDI KPI fallback if not obtained from market_intelligence_logs
    if (bdiVal === null || bdiVal <= 0) {
      try {
        const intelRes = await pool.query(`
          SELECT bdi, record_date, source
          FROM market_intel_indices
          WHERE bdi IS NOT NULL AND bdi > 0
          ORDER BY record_date DESC, created_at DESC
          LIMIT 1;
        `);
        if (intelRes.rows && intelRes.rows.length > 0) {
          bdiVal = Number(intelRes.rows[0].bdi);
          bdiDate = intelRes.rows[0].record_date instanceof Date
            ? intelRes.rows[0].record_date.toISOString().slice(0, 10)
            : String(intelRes.rows[0].record_date).slice(0, 10);
          bdiSource = intelRes.rows[0].source || "Baltic Intel";
        }
      } catch (_) {}

      if (bdiVal === null || bdiVal <= 0) {
        try {
          const spotBdiRes = await pool.query(`
            SELECT spot_rate, daily_change_pct, record_date
            FROM market_spot_rates
            WHERE index_name = 'BDI' AND spot_rate > 0
            ORDER BY record_date DESC, created_at DESC
            LIMIT 1;
          `);
          if (spotBdiRes.rows && spotBdiRes.rows.length > 0) {
            bdiVal = Number(spotBdiRes.rows[0].spot_rate);
            bdiChange = spotBdiRes.rows[0].daily_change_pct !== null ? Number(spotBdiRes.rows[0].daily_change_pct) : null;
            bdiDate = spotBdiRes.rows[0].record_date instanceof Date
              ? spotBdiRes.rows[0].record_date.toISOString().slice(0, 10)
              : String(spotBdiRes.rows[0].record_date).slice(0, 10);
            bdiSource = "Baltic Exchange";
          }
        } catch (_) {}
      }
    }

    // 3. Fallback to market_spot_rates for any class or BDI missing data
    const missingCapesize = seriesByClass.Capesize.length === 0;
    const missingPanamax = seriesByClass.Panamax.length === 0;
    const missingSupramax = seriesByClass.Supramax.length === 0;
    const missingHandysize = seriesByClass.Handysize.length === 0;
    const missingBdi = seriesByClass.BDI.length === 0;

    if (missingCapesize || missingPanamax || missingSupramax || missingHandysize || missingBdi) {
      try {
        const query = `
          WITH window_anchor AS (
            SELECT COALESCE(
              MAX(record_date) FILTER (WHERE record_date >= NOW() - INTERVAL '30 days'),
              MAX(record_date),
              NOW()::date
            ) AS anchor_date
            FROM market_spot_rates
            WHERE index_name ILIKE ANY(ARRAY['%Capesize%', '%Panamax%', '%Supramax%', '%Handysize%', '%BCI%', '%BPI%', '%BSI%', '%BHSI%', '%BDI%'])
          )
          SELECT
            index_name,
            record_date,
            spot_rate::float8 AS spot_rate,
            daily_change_pct::float8 AS daily_change_pct
          FROM market_spot_rates, window_anchor
          WHERE record_date >= (anchor_date - INTERVAL '30 days')
            AND index_name ILIKE ANY(ARRAY['%Capesize%', '%Panamax%', '%Supramax%', '%Handysize%', '%BCI%', '%BPI%', '%BSI%', '%BHSI%', '%BDI%'])
          ORDER BY record_date ASC, created_at ASC;
        `;
        const res = await pool.query(query).catch(() => ({ rows: [] }));

        for (const row of res.rows) {
          const raw = String(row.index_name || "").toUpperCase();
          const dt = row.record_date instanceof Date
            ? row.record_date.toISOString().slice(0, 10)
            : String(row.record_date).slice(0, 10);
          const rate = Number(row.spot_rate);
          if (!Number.isFinite(rate) || rate <= 0) continue;

          if (missingCapesize && (raw.includes("CAPE") || raw === "BCI")) {
            seriesByClass.Capesize.push({ date: dt, rate });
          } else if (missingPanamax && (raw.includes("PANAMAX") || raw === "BPI")) {
            seriesByClass.Panamax.push({ date: dt, rate });
          } else if (missingSupramax && (raw.includes("SUPRAMAX") || raw === "BSI")) {
            seriesByClass.Supramax.push({ date: dt, rate });
          } else if (missingHandysize && (raw.includes("HANDY") || raw === "BHSI")) {
            seriesByClass.Handysize.push({ date: dt, rate });
          } else if (missingBdi && (raw === "BDI" || raw.includes("BALTIC DRY INDEX"))) {
            seriesByClass.BDI.push({ date: dt, rate });
          }
        }
      } catch (_) {}
    }

    function cleanAndDedupe(arr: Array<{ date: string; rate: number }>) {
      const map = new Map<string, number>();
      for (const item of arr) {
        map.set(item.date, item.rate);
      }
      return Array.from(map.entries())
        .map(([date, rate]) => ({ date, rate }))
        .sort((a, b) => a.date.localeCompare(b.date));
    }

    function computeClassDelta(vesselClass: "Capesize" | "Panamax" | "Supramax" | "Handysize", rawArr: Array<{ date: string; rate: number }>): SpotClassHistory {
      const cleaned = cleanAndDedupe(rawArr);
      if (cleaned.length === 0) {
        return { vesselClass, rates: [], latestRate: null, deltaPct: null };
      }
      const latest = cleaned[cleaned.length - 1];
      if (cleaned.length === 1) {
        return { vesselClass, rates: cleaned, latestRate: latest.rate, deltaPct: null };
      }

      const lastTime = new Date(latest.date).getTime();
      let prior: { date: string; rate: number } | null = null;
      for (let i = cleaned.length - 2; i >= 0; i--) {
        const diffDays = Math.round((lastTime - new Date(cleaned[i].date).getTime()) / (1000 * 3600 * 24));
        if (diffDays >= 5 && diffDays <= 9) {
          prior = cleaned[i];
          break;
        }
      }
      if (!prior) {
        prior = cleaned[cleaned.length - 2];
      }

      const deltaPct = prior && prior.rate > 0
        ? Number((((latest.rate - prior.rate) / prior.rate) * 100).toFixed(1))
        : null;

      return {
        vesselClass,
        rates: cleaned,
        latestRate: latest.rate,
        deltaPct,
      };
    }

    const capesize = computeClassDelta("Capesize", seriesByClass.Capesize);
    const panamax = computeClassDelta("Panamax", seriesByClass.Panamax);
    const supramax = computeClassDelta("Supramax", seriesByClass.Supramax);
    const handysize = computeClassDelta("Handysize", seriesByClass.Handysize);

    const bdiCleaned = cleanAndDedupe(seriesByClass.BDI);
    let bdiDelta: number | null = null;
    if (bdiCleaned.length > 1) {
      const lastBdi = bdiCleaned[bdiCleaned.length - 1];
      let priorBdi = null;
      const lastTime = new Date(lastBdi.date).getTime();
      for (let i = bdiCleaned.length - 2; i >= 0; i--) {
        const diffDays = Math.round((lastTime - new Date(bdiCleaned[i].date).getTime()) / (1000 * 3600 * 24));
        if (diffDays >= 5 && diffDays <= 9) {
          priorBdi = bdiCleaned[i];
          break;
        }
      }
      priorBdi = priorBdi || bdiCleaned[bdiCleaned.length - 2];
      if (priorBdi && priorBdi.rate > 0) {
        bdiDelta = Number((((lastBdi.rate - priorBdi.rate) / priorBdi.rate) * 100).toFixed(1));
      }
    }

    const classDeltas = [capesize.deltaPct, panamax.deltaPct, supramax.deltaPct, handysize.deltaPct].filter(
      (v): v is number => v !== null
    );

    let overallDeltaPct: number | null = null;
    if (classDeltas.length > 0) {
      overallDeltaPct = Number((classDeltas.reduce((a, b) => a + b, 0) / classDeltas.length).toFixed(1));
    } else if (bdiDelta !== null) {
      overallDeltaPct = bdiDelta;
    }

    let trendLabel: SpotMarketHistory["trendLabel"] = "▬ Estable";
    let marketBalance: SpotMarketHistory["marketBalance"] = "MERCADO EQUILIBRADO (Balanced)";
    if (overallDeltaPct !== null) {
      if (overallDeltaPct > 2) {
        trendLabel = "▲ Alcista";
        marketBalance = "FAVORECE AL ARMADOR (Owners' Market)";
      } else if (overallDeltaPct < -2) {
        trendLabel = "▼ Bajista";
        marketBalance = "FAVORECE AL FLETADOR (Charterers' Market)";
      } else {
        trendLabel = "▬ Estable";
        marketBalance = "MERCADO EQUILIBRADO (Balanced)";
      }
    } else {
      trendLabel = "N/D";
      marketBalance = "SIN_DATOS";
    }

    if ((bdiVal === null || bdiVal <= 0) && bdiCleaned.length > 0) {
      bdiVal = bdiCleaned[bdiCleaned.length - 1].rate;
      bdiDate = bdiCleaned[bdiCleaned.length - 1].date;
    }

    return {
      classes: {
        capesize,
        panamax,
        supramax,
        handysize,
      },
      overallDeltaPct,
      trendLabel,
      marketBalance,
      bdiKpi: bdiVal ? {
        value: bdiVal,
        changePct: bdiChange ?? bdiDelta,
        source: bdiSource,
        recordDate: bdiDate,
      } : null,
    };
  } catch (err) {
    console.warn("[market-report] Failed to query spot history from Neon:", err instanceof Error ? err.message : String(err));
    return defaultHistory;
  }
}

export async function queryBunkerPricesHistory(pool: any): Promise<BunkerMarketHistory> {
  const defaultHistory: BunkerMarketHistory = {
    dailySeries: [],
    latestPrices: { vlsfo: null, ifo380: null, mgo: null, date: null },
  };

  try {
    const query = `
      SELECT
        DATE(created_at) AS record_date,
        CASE WHEN UPPER(BTRIM(fuel_grade)) = 'HSFO' THEN 'IFO380' ELSE UPPER(BTRIM(fuel_grade)) END AS fuel_grade,
        ROUND(AVG(price::float8)::numeric, 2)::float8 AS avg_price
      FROM bunker_prices_log
      WHERE created_at >= NOW() - INTERVAL '30 days'
        AND price IS NOT NULL
        AND price > 0
        AND UPPER(BTRIM(fuel_grade)) IN ('VLSFO', 'IFO380', 'HSFO', 'MGO')
      GROUP BY DATE(created_at), CASE WHEN UPPER(BTRIM(fuel_grade)) = 'HSFO' THEN 'IFO380' ELSE UPPER(BTRIM(fuel_grade)) END
      ORDER BY record_date ASC;
    `;
    const res = await pool.query(query).catch(() => ({ rows: [] }));

    const datesMap = new Map<string, { vlsfo: number | null; ifo380: number | null; mgo: number | null }>();

    for (const row of res.rows) {
      const dt = row.record_date instanceof Date
        ? row.record_date.toISOString().slice(0, 10)
        : String(row.record_date).slice(0, 10);
      const grade = String(row.fuel_grade || "").toUpperCase();
      const price = Number(row.avg_price);
      if (!Number.isFinite(price) || price <= 0) continue;

      if (!datesMap.has(dt)) {
        datesMap.set(dt, { vlsfo: null, ifo380: null, mgo: null });
      }
      const dayRecord = datesMap.get(dt)!;
      if (grade === "VLSFO") dayRecord.vlsfo = price;
      else if (grade === "IFO380") dayRecord.ifo380 = price;
      else if (grade === "MGO") dayRecord.mgo = price;
    }

    const dailySeries: DailyBunkerAverage[] = Array.from(datesMap.entries())
      .map(([date, prices]) => ({
        date,
        vlsfo: prices.vlsfo,
        ifo380: prices.ifo380,
        mgo: prices.mgo,
      }))
      .sort((a, b) => a.date.localeCompare(b.date));

    let latestPrices = { vlsfo: null as number | null, ifo380: null as number | null, mgo: null as number | null, date: null as string | null };
    for (let i = dailySeries.length - 1; i >= 0; i--) {
      const d = dailySeries[i];
      if (latestPrices.vlsfo === null && d.vlsfo !== null) latestPrices.vlsfo = d.vlsfo;
      if (latestPrices.ifo380 === null && d.ifo380 !== null) latestPrices.ifo380 = d.ifo380;
      if (latestPrices.mgo === null && d.mgo !== null) latestPrices.mgo = d.mgo;
      if (!latestPrices.date && (d.vlsfo !== null || d.ifo380 !== null || d.mgo !== null)) {
        latestPrices.date = d.date;
      }
      if (latestPrices.vlsfo !== null && latestPrices.ifo380 !== null && latestPrices.mgo !== null) break;
    }

    return {
      dailySeries,
      latestPrices,
    };
  } catch (err) {
    console.warn("[market-report] Failed to query bunker history from Neon:", err instanceof Error ? err.message : String(err));
    return defaultHistory;
  }
}

export type GeopoliticalAlertCategory = "WAR RISK / JWC" | "NAVTEX" | "SANCIONES" | "DISRUPCIÓN";

export function classifyLogbookAlertCategory(r: {
  categoria?: string | null;
  titular?: string | null;
  extracto?: string | null;
}): GeopoliticalAlertCategory {
  const cat = String(r.categoria || "").toUpperCase();
  const tit = String(r.titular || "").toUpperCase();
  const ext = String(r.extracto || "").toUpperCase();
  const text = `${tit} ${ext}`;

  // 1. SANCIONES & ARANCELES
  if (
    cat.includes("ARANCEL") ||
    cat.includes("SANCION") ||
    cat.includes("SANCTION") ||
    cat.includes("EMBARGO") ||
    text.includes("SANCTION") ||
    text.includes("SANCION") ||
    text.includes("TARIFF") ||
    text.includes("ARANCEL") ||
    text.includes("EMBARGO") ||
    text.includes("OFAC")
  ) {
    return "SANCIONES";
  }

  // 2. WAR RISK / JWC & CONFLICTOS
  if (
    cat.includes("GEOPOLITICA") ||
    /\bWAR\b|\bWARS\b/.test(cat) ||
    cat.includes("JWC") ||
    cat.includes("CONFLICT") ||
    cat.includes("JWLA") ||
    /\bWAR\b|\bWARS\b/.test(text) ||
    text.includes("JWC") ||
    text.includes("CONFLICT") ||
    text.includes("GUERRA") ||
    text.includes("MISSILE") ||
    text.includes("ATTACK") ||
    text.includes("ATAQUE") ||
    text.includes("DRONE") ||
    text.includes("BAB EL") ||
    text.includes("RED SEA") ||
    text.includes("MAR ROJO") ||
    text.includes("HODEIDAH") ||
    text.includes("YEMEN") ||
    text.includes("GULF OF ADEN")
  ) {
    return "WAR RISK / JWC";
  }

  // 3. NAVTEX & AVISOS MARÍTIMOS / METEOROLOGÍA
  if (
    cat.includes("SPOT") ||
    cat.includes("NAVTEX") ||
    cat.includes("AVISO") ||
    tit.includes("NAVTEX") ||
    tit.includes("AVISO") ||
    tit.includes("MARITIME") ||
    tit.includes("NOTICE TO MARINERS") ||
    text.includes("SECURITY ROUTING") ||
    text.includes("METEOROLOG") ||
    text.includes("DERROTA") ||
    text.includes("TEMPORAL") ||
    text.includes("OLEAJE") ||
    text.includes("SQUALL")
  ) {
    return "NAVTEX";
  }

  // 4. DISRUPCIÓN / CONGESTIÓN / PUERTOS / DEMORAS / HUELGAS
  return "DISRUPCIÓN";
}

export function resolveSuggestedBimcoClause(cat: string, titular?: string | null, extracto?: string | null): string {
  const text = `${cat} ${titular || ""} ${extracto || ""}`.toUpperCase();
  if (cat === "WAR RISK / JWC" || text.includes("WAR RISK") || text.includes("HUTI") || text.includes("MISSILE") || text.includes("DRONE") || text.includes("JWC")) {
    return "CONWARTIME 2013 / VOYWAR 2013";
  }
  if (cat === "SANCIONES" || text.includes("OFAC") || text.includes("EMBARGO") || text.includes("PRICE CAP") || text.includes("SANCTION")) {
    return "BIMCO Sanctions Clause 2020";
  }
  if (cat === "NAVTEX" || text.includes("METEO") || text.includes("WEATHER") || text.includes("DERROTA") || text.includes("TIDE")) {
    return "BIMCO Liberty and Deviation Clause 2010";
  }
  if (text.includes("STRIKE") || text.includes("HUELGA") || text.includes("LABOR")) {
    return "BIMCO Strike Clause / GENCON";
  }
  return "BIMCO Port Congestion & Detention Clause";
}

export function isPaymentRiskCountry(code: string, risk?: any): boolean {
  const c = String(code || "").toUpperCase().trim();
  if (["DZ", "AR", "PK", "LB", "EG"].includes(c)) return true;
  if (!risk) return false;
  if (String(risk.risk_level || "").toUpperCase() === "HIGH") return true;
  const combined = `${risk.banking_pi_impact || ""} ${risk.maritime_restrictions || ""} ${risk.summary_es || ""}`;
  const pattern = /banco central|central bank|domiciliaci[oó]n|control cambiario|exchange control|demoras? de pago|payment delay|retrasos? en transferencias?|transfer delay|restricci[oó]n de divisas|currency restrict|carta de cr[eé]dito|letter of credit/i;
  return pattern.test(combined);
}

export function evaluateCountryOrRouteRisk(
  countries: string[],
  countryMap?: Map<string, CountryRiskMasterRecord>
): {
  badge: string;
  level: "EMBARGO" | "JWC" | "RIESGO_PAGO" | "ESTABLE";
  iso: string | null;
} {
  const codes = countries.map((c) => String(c || "").toUpperCase().trim()).filter(Boolean);

  // 1. EMBARGO (rojo oscuro)
  for (const c of codes) {
    const risk = countryMap?.get(c);
    if (risk && risk.risk_level === "EMBARGO") {
      return { badge: `EMBARGO / ${c}`, level: "EMBARGO", iso: c };
    }
    if (["CU", "IR", "KP", "SY"].includes(c)) {
      return { badge: `EMBARGO / ${c}`, level: "EMBARGO", iso: c };
    }
  }

  // 2. JWC WAR RISK (rojo)
  for (const c of codes) {
    const risk = countryMap?.get(c);
    if (risk && (risk.jwc_war_risk || risk.risk_level === "CRITICAL")) {
      return { badge: `JWC WAR RISK / ${c}`, level: "JWC", iso: c };
    }
    if (["YE", "LY", "RU", "UA", "NG", "IL", "SD", "SO"].includes(c)) {
      return { badge: `JWC WAR RISK / ${c}`, level: "JWC", iso: c };
    }
  }

  // 3. RIESGO PAGO (ámbar)
  for (const c of codes) {
    const risk = countryMap?.get(c);
    if (isPaymentRiskCountry(c, risk)) {
      return { badge: `RIESGO PAGO / ${c}`, level: "RIESGO_PAGO", iso: c };
    }
  }

  // 4. ESTABLE (verde)
  return { badge: "ESTABLE", level: "ESTABLE", iso: null };
}

export function countCorridorAlerts(corridorId: string, maritimeRows: any[] = []): number {
  let count = 0;
  for (const r of maritimeRows) {
    const text = `${r.titular || ""} ${r.extracto || ""} ${JSON.stringify(r.filtros_inteligentes || "")}`.toLowerCase();
    switch (corridorId) {
      case "MED":
        if (/mediterran|argelia|algeria|bejaia|mostaganem|gibraltar|aveiro|espana|portugal|marruecos|morocco|valencia|barcelona/.test(text)) count++;
        break;
      case "RED_SEA":
        if (/mar rojo|red sea|suez|houthi|huti|bab el-mandeb|yemen|ad[eé]n/.test(text)) count++;
        break;
      case "BLACK_SEA":
        if (/mar negro|black sea|danubio|danube|ucrania|ukraine|russia|rusia|odesa|constanta|sulina/.test(text)) count++;
        break;
      case "WEST_AFRICA":
        if (/guinea|nigeria|lagos|tin can|west africa|[aá]frica occidental|pirat/.test(text)) count++;
        break;
      case "PANAMA":
        if (/panam[aá]|panama canal|canal de panam[aá]|gatun/.test(text)) count++;
        break;
      case "BALTIC":
        if (/baltic|b[aá]ltico|rotterdam|antwerp|norte de europa|north sea|mar del norte|seca|fueleu|ets/.test(text)) count++;
        break;
    }
  }
  return count;
}

export function buildStrategicCorridors(maritimeRows: any[] = []): StrategicCorridorStatus[] {
  return [
    {
      corridor: "Mediterráneo Occidental & Norte de África",
      riskLevel: "MODERADO / RIESGO PAGO",
      warRiskJwc: "No (Alerta Argelia/Túnez)",
      disruptionsAvgDelay: "Demoras de remesa cambiaria (30-60 d) · Tráfico fluido en Estrecho de Gibraltar",
      regulationBimcoKey: "BIMCO Non-Payment / Delayed Freight · BBB & Lien",
      activeAlertsCount: countCorridorAlerts("MED", maritimeRows),
    },
    {
      corridor: "Mar Rojo & Canal de Suez",
      riskLevel: "CRÍTICO",
      warRiskJwc: "SÍ (Área JWC Bab el-Mandeb / Golfo de Adén)",
      disruptionsAvgDelay: "Desvío vía Cabo de Buena Esperanza (+10-14 d) · AWRP elevado",
      regulationBimcoKey: "CONWARTIME 2013 / VOYWAR 2013 · BIMCO Liberty & Deviation",
      activeAlertsCount: countCorridorAlerts("RED_SEA", maritimeRows),
    },
    {
      corridor: "Mar Negro & Danubio",
      riskLevel: "CRÍTICO / GUERRA",
      warRiskJwc: "SÍ (Totalidad de aguas Mar Negro y Mar de Azov)",
      disruptionsAvgDelay: "Minas a la deriva, ataques a puertos Danubio/Odesa · Espera en fondeo (3-7 d)",
      regulationBimcoKey: "BIMCO War Risks Clause · Extra Insurance for Charterer's Account",
      activeAlertsCount: countCorridorAlerts("BLACK_SEA", maritimeRows),
    },
    {
      corridor: "África Occidental / Golfo de Guinea",
      riskLevel: "ALTO / PIRATERÍA",
      warRiskJwc: "SÍ (Golfo de Guinea / Zonas offshore Nigeria)",
      disruptionsAvgDelay: "Riesgo de piratería marítima, congestión en fondeaderos Lagos/Tin Can (7-15 d)",
      regulationBimcoKey: "BIMCO Piracy Clause 2013 · Armed Guard Protocol",
      activeAlertsCount: countCorridorAlerts("WEST_AFRICA", maritimeRows),
    },
    {
      corridor: "Canal de Panamá",
      riskLevel: "MODERADO",
      warRiskJwc: "No",
      disruptionsAvgDelay: "Restricciones estacionales de calado · Tiempos de espera y subasta de slots (2-5 d)",
      regulationBimcoKey: "Panama Canal Transit & Draft Guarantee Clause",
      activeAlertsCount: countCorridorAlerts("PANAMA", maritimeRows),
    },
    {
      corridor: "Norte de Europa & Báltico",
      riskLevel: "ESTABLE / REGULATORIO",
      warRiskJwc: "No (Excepto aguas RU en Golfo de Finlandia)",
      disruptionsAvgDelay: "Cumplimiento estricto SECA (0.10% S) · Inspecciones Port State Control intensivas",
      regulationBimcoKey: "BIMCO ETS & FuelEU Maritime Clause · 2020 Marine Fuel Sulphur",
      activeAlertsCount: countCorridorAlerts("BALTIC", maritimeRows),
    },
  ];
}

export async function queryCountryRiskData(pool: any): Promise<CountryRiskSemaphoreData> {
  const defaultData: CountryRiskSemaphoreData = {
    totalMonitoredCountries: 0,
    lastVerifiedAt: null,
    embargoJurisdictions: [],
    jwcJurisdictions: [],
    paymentRiskJurisdictions: [],
    strategicCorridors: buildStrategicCorridors([]),
    allRows: [],
  };

  if (!pool) return defaultData;

  try {
    const res = await pool.query(`
      SELECT
        country_code,
        country_name_es,
        country_name_en,
        risk_level,
        ofac_regime,
        eu_regime,
        un_regime,
        uk_ofsi_regime,
        jwc_war_risk,
        jwc_notes,
        maritime_restrictions,
        banking_pi_impact,
        sensitive_cargoes,
        recommended_bimco_clauses,
        summary_es,
        last_verified_at
      FROM country_risk_master
      ORDER BY country_code ASC;
    `);

    const rows = res.rows || [];
    const totalMonitoredCountries = rows.length;
    let maxVerifiedAt: string | null = null;

    const embargoJurisdictions: CountryRiskJurisdictionItem[] = [];
    const jwcJurisdictions: CountryRiskJurisdictionItem[] = [];
    const paymentRiskJurisdictions: CountryRiskJurisdictionItem[] = [];
    const allRows: CountryRiskMasterRecord[] = [];

    for (const r of rows) {
      const code = String(r.country_code || "").toUpperCase().trim();
      const level = String(r.risk_level || "LOW").toUpperCase();
      const isJwc = r.jwc_war_risk === true || String(r.jwc_war_risk) === "true";
      const verifiedAt = r.last_verified_at ? new Date(r.last_verified_at).toISOString() : null;
      if (verifiedAt && (!maxVerifiedAt || verifiedAt > maxVerifiedAt)) {
        maxVerifiedAt = verifiedAt;
      }

      const item: CountryRiskJurisdictionItem = {
        countryCode: code,
        countryNameEs: String(r.country_name_es || code),
        countryNameEn: String(r.country_name_en || code),
        riskLevel: level,
        ofacRegime: String(r.ofac_regime || "NONE"),
        euRegime: String(r.eu_regime || "NONE"),
        unRegime: String(r.un_regime || "NONE"),
        ukOfsiRegime: String(r.uk_ofsi_regime || "NONE"),
        jwcWarRisk: isJwc,
        jwcNotes: r.jwc_notes ? String(r.jwc_notes) : null,
        maritimeRestrictions: String(r.maritime_restrictions || ""),
        bankingPiImpact: String(r.banking_pi_impact || ""),
        sensitiveCargoes: Array.isArray(r.sensitive_cargoes) ? r.sensitive_cargoes : [],
        recommendedBimcoClauses: Array.isArray(r.recommended_bimco_clauses) ? r.recommended_bimco_clauses : [],
        summaryEs: String(r.summary_es || ""),
        lastVerifiedAt: verifiedAt || new Date().toISOString(),
      };

      allRows.push({
        country_code: code,
        country_name_es: item.countryNameEs,
        country_name_en: item.countryNameEn,
        risk_level: level,
        ofac_regime: item.ofacRegime,
        eu_regime: item.euRegime,
        un_regime: item.unRegime,
        uk_ofsi_regime: item.ukOfsiRegime,
        jwc_war_risk: isJwc,
        jwc_notes: item.jwcNotes,
        maritime_restrictions: item.maritimeRestrictions,
        banking_pi_impact: item.bankingPiImpact,
        sensitive_cargoes: item.sensitiveCargoes,
        recommended_bimco_clauses: item.recommendedBimcoClauses,
        summary_es: item.summaryEs,
        last_verified_at: verifiedAt,
      });

      // Columna 1: Embargos integrales (OFAC / UE / ONU / UK OFSI)
      if (level === "EMBARGO") {
        embargoJurisdictions.push(item);
      }

      // Columna 2: Zonas JWC War Risk
      if (isJwc || level === "CRITICAL" || ["YE", "LY", "UA", "RU", "NG", "IL", "SD", "SO"].includes(code)) {
        jwcJurisdictions.push(item);
      }

      // Columna 3: Control Cambiario, Banco Central & Riesgo de Pago (excluyendo países bajo EMBARGO para no duplicar columnas)
      if (level !== "EMBARGO" && isPaymentRiskCountry(code, r as any)) {
        paymentRiskJurisdictions.push(item);
      }
    }

    const sortByPriority = (items: CountryRiskJurisdictionItem[], priorityCodes: string[]): CountryRiskJurisdictionItem[] => {
      return [...items].sort((a, b) => {
        const idxA = priorityCodes.indexOf(a.countryCode);
        const idxB = priorityCodes.indexOf(b.countryCode);
        const pA = idxA !== -1 ? idxA : 999;
        const pB = idxB !== -1 ? idxB : 999;
        if (pA !== pB) return pA - pB;
        return a.countryCode.localeCompare(b.countryCode);
      });
    };

    const sortedEmbargo = sortByPriority(embargoJurisdictions, ["CU", "IR", "SY", "KP"]);
    const sortedJwc = sortByPriority(jwcJurisdictions, ["YE", "UA", "RU", "LY", "NG", "IL", "SO", "SD"]);
    const sortedPayment = sortByPriority(paymentRiskJurisdictions, ["DZ", "AR", "EG", "PK", "LB"]);

    return {
      totalMonitoredCountries,
      lastVerifiedAt: maxVerifiedAt,
      embargoJurisdictions: sortedEmbargo,
      jwcJurisdictions: sortedJwc,
      paymentRiskJurisdictions: sortedPayment,
      strategicCorridors: buildStrategicCorridors([]),
      allRows,
    };
  } catch (err) {
    console.warn("[market-report] Failed to query country_risk_master:", err instanceof Error ? err.message : String(err));
    return defaultData;
  }
}

export async function queryGeopoliticalLogbook(pool: any, reportDate?: Date | string): Promise<GeopoliticalLogbookSummary & { allMaritimeRows?: any[] }> {
  const defaultSummary: GeopoliticalLogbookSummary & { allMaritimeRows?: any[] } = {
    kpis: { navtex: 0, warRiskJwc: 0, disrupciones: 0, sanciones: 0, total: 0 },
    topAlerts: [],
    allMaritimeRows: [],
  };

  try {
    const query = `
      SELECT
        id,
        titular,
        extracto,
        resumen,
        categoria,
        severidad,
        filtros_inteligentes,
        fecha_publicacion,
        fecha_publicacion_original
      FROM market_logbook
      ORDER BY fecha_publicacion DESC NULLS LAST, id DESC
      LIMIT 150;
    `;
    const res = await pool.query(query).catch(() => ({ rows: [] }));

    let navtexCount = 0;
    let warRiskCount = 0;
    let disrupcionesCount = 0;
    let sancionesCount = 0;

    const isNonMaritimeNoise = (titular?: string | null, extracto?: string | null, resumen?: string | null): boolean => {
      const combined = `${titular || ""} ${extracto || ""} ${resumen || ""}`.toLowerCase();
      return (
        combined.includes("#trade") ||
        combined.includes("#tariffs") ||
        combined.includes("overcapacity in 2027") ||
        combined.includes("top maritime & exim news") ||
        combined.includes("cyclical industries") ||
        combined.includes("investors can buy into") ||
        combined.includes("freight market outlook") ||
        combined.includes("planning considerations") ||
        combined.includes("higher gas prices") ||
        combined.includes("gas prices to rising costs") ||
        combined.includes("gasolina al consumidor") ||
        combined.includes("airport") ||
        combined.includes("airline") ||
        combined.includes("rwandair") ||
        combined.includes("flight") ||
        combined.includes("police") ||
        combined.includes("snoozing")
      );
    };

    const parseAlertDate = (fp: any, fpo?: any): Date | null => {
      if (fp instanceof Date && !isNaN(fp.getTime())) return fp;
      if (fp && typeof fp === "string") {
        const d = new Date(fp);
        if (!isNaN(d.getTime())) return d;
      }
      if (fpo && typeof fpo === "string") {
        const d = new Date(fpo);
        if (!isNaN(d.getTime())) return d;
      }
      return null;
    };

    const maritimeRows = res.rows
      .filter((r: any) => !isNonMaritimeNoise(r.titular, r.extracto, r.resumen))
      .map((r: any) => {
        const cat = classifyLogbookAlertCategory(r);
        return { ...r, _category: cat };
      });

    const repDate = reportDate ? new Date(reportDate) : new Date();
    const nowMs = repDate.getTime();
    const fifteenDaysMs = 15 * 24 * 60 * 60 * 1000;
    const seventyTwoHoursMs = 72 * 60 * 60 * 1000;

    // Filter alerts to keep those with verified date <= 15 days old relative to report date
    const recentOperationalRows = maritimeRows.filter((r: any) => {
      const d = parseAlertDate(r.fecha_publicacion, r.fecha_publicacion_original);
      if (!d) return false;
      const ageMs = nowMs - d.getTime();
      return ageMs >= -24 * 3600 * 1000 && ageMs <= fifteenDaysMs;
    });

    for (const r of recentOperationalRows) {
      if (r._category === "NAVTEX") {
        navtexCount++;
      } else if (r._category === "WAR RISK / JWC") {
        warRiskCount++;
      } else if (r._category === "SANCIONES") {
        sancionesCount++;
      } else {
        disrupcionesCount++;
      }
    }

    const getSevRank = (sev?: string | null): number => {
      const s = String(sev || "").toUpperCase();
      if (s === "ALTA" || s === "ALTO" || s === "CRITICO" || s === "CRÍTICO") return 3;
      if (s === "MEDIA" || s === "MEDIO" || s === "MODERADO") return 2;
      return 1;
    };

    const getDateVal = (r: any): number => {
      const d = parseAlertDate(r.fecha_publicacion, r.fecha_publicacion_original);
      return d ? d.getTime() : 0;
    };

    const compareAlerts = (a: any, b: any): number => {
      const sevDiff = getSevRank(b.severidad) - getSevRank(a.severidad);
      if (sevDiff !== 0) return sevDiff;

      const dateA = getDateVal(a);
      const dateB = getDateVal(b);
      if (dateB !== dateA) return dateB - dateA;

      return String(b.id || "").localeCompare(String(a.id || ""));
    };

    recentOperationalRows.sort(compareAlerts);

    const priorityCategories: GeopoliticalAlertCategory[] = [
      "WAR RISK / JWC",
      "NAVTEX",
      "SANCIONES",
      "DISRUPCIÓN",
    ];

    const selectedIds = new Set<string>();
    const selectedAlerts: any[] = [];

    // Paso 1: Asegurar al menos 2 de cada categoría si existen en la ventana de 15 días
    for (const cat of priorityCategories) {
      const catAlerts = recentOperationalRows.filter(
        (r: any) => r._category === cat && !selectedIds.has(String(r.id))
      );
      if (catAlerts.length > 0) {
        const toPick = catAlerts.slice(0, 2);
        for (const item of toPick) {
          selectedIds.add(String(item.id));
          selectedAlerts.push(item);
        }
      }
    }

    // Paso 2: Completar hasta 8–10 filas con las siguientes de mayor severidad
    const targetCount = Math.min(10, Math.max(8, selectedAlerts.length, recentOperationalRows.length));
    const effectiveLimit = Math.min(targetCount, recentOperationalRows.length);

    for (const r of recentOperationalRows) {
      if (selectedAlerts.length >= effectiveLimit) break;
      if (!selectedIds.has(String(r.id))) {
        selectedIds.add(String(r.id));
        selectedAlerts.push(r);
      }
    }

    selectedAlerts.sort(compareAlerts);

    const topAlerts: LogbookAlertItem[] = selectedAlerts.slice(0, 10).map((r: any) => {
      const alertDate = parseAlertDate(r.fecha_publicacion, r.fecha_publicacion_original);
      let dt = "Vigente";
      let isNew = false;
      if (alertDate) {
        const day = String(alertDate.getDate()).padStart(2, "0");
        const month = String(alertDate.getMonth() + 1).padStart(2, "0");
        const year = alertDate.getFullYear();
        dt = `${day}/${month}/${year}`;
        const ageMs = nowMs - alertDate.getTime();
        isNew = ageMs >= 0 && ageMs <= seventyTwoHoursMs;
      }

      const filtros = r.filtros_inteligentes || {};
      let corridor = "Global / Rutas Transoceánicas";
      let foundUnlocode: string | null = null;

      if (Array.isArray(filtros.puertos_pol_pod) && filtros.puertos_pol_pod.length > 0) {
        corridor = filtros.puertos_pol_pod.slice(0, 2).map((p: string) => {
          const res = normalizeMaritimePortQuery(p);
          if (res?.unlocode) {
            foundUnlocode = res.unlocode;
            return `${res.cleanName} (${res.unlocode})`;
          }
          return p;
        }).join(" · ");
      } else if (Array.isArray(filtros.paises_implicados) && filtros.paises_implicados.length > 0) {
        corridor = filtros.paises_implicados.slice(0, 2).join(" · ");
      }

      const rawSev = String(r.severidad || "").toUpperCase();
      const nivel: "ALTA" | "MEDIA" | "BAJA" =
        rawSev === "ALTA" || rawSev === "ALTO" || rawSev === "CRITICO" || rawSev === "CRÍTICO"
          ? "ALTA"
          : rawSev === "BAJA" || rawSev === "BAJO"
          ? "BAJA"
          : "MEDIA";

      const cat = r._category || classifyLogbookAlertCategory(r);
      const suggestedClause = resolveSuggestedBimcoClause(cat, r.titular, r.extracto || r.resumen);

      return {
        id: String(r.id),
        fechaPublicacion: dt,
        corredorPuerto: corridor,
        titular: String(r.titular || "Alerta de Tráfico Marítimo"),
        extracto: String(r.extracto || r.resumen || "").trim(),
        categoria: cat,
        nivel,
        isNew,
        suggestedClause,
        unlocode: foundUnlocode,
      };
    });

    return {
      kpis: {
        navtex: navtexCount,
        warRiskJwc: warRiskCount,
        disrupciones: disrupcionesCount,
        sanciones: sancionesCount,
        total: recentOperationalRows.length,
      },
      topAlerts,
      allMaritimeRows: maritimeRows,
    };
  } catch (err) {
    console.warn("[market-report] Failed to query market_logbook from Neon:", err instanceof Error ? err.message : String(err));
    return defaultSummary;
  }
}

interface RawOperationRecord {
  sourceType: "DOSSIER" | "INQUIRY" | "VOYAGE";
  reference: string;
  category: string;
  vesselType: string;
  pol: string | null;
  pod: string | null;
  cargoVolume: number | null;
  freightGross: number | null;
  tce: number | null;
  ballastDays: number | null;
  totalDays: number | null;
  hasBallastAlert: boolean;
  hasJwcAlert: boolean;
  alertDetails: string | null;
  createdAt: Date;
}

/**
 * Deep recursive search for positive finite numbers from a list of candidate keys in nested objects
 */
function findFirstNumber(sources: any[], keys: string[]): number | null {
  for (const src of sources) {
    if (!src || typeof src !== "object") continue;
    for (const k of keys) {
      const val = Number(src[k]);
      if (Number.isFinite(val) && val > 0) {
        return val;
      }
    }
  }
  return null;
}

/**
 * Deep extractor for dossier session_payload resolving nested structures
 * (calculatorState, workspaceState.calculatorObjects, results, calculation, state, voyage, summary, etc.)
 */
export function extractDossierFinancials(payload: any, declaredVolume?: number | null) {
  if (!payload || typeof payload !== "object") {
    return {
      freightGross: null,
      tce: null,
      ballastDays: null,
      totalDays: null,
      hasBallastAlert: false,
      hasJwcAlert: false,
      vesselType: "Handysize",
      cargoVolume: declaredVolume || null,
      cargoName: null,
    };
  }

  const cs = payload.calculatorState || {};
  const wsCalc = payload.workspaceState?.calculatorObjects || {};
  const vf = wsCalc.voyageFinancials || {};
  const results = payload.results || {};
  const calc = payload.calculation || {};
  const state = payload.state || {};
  const voyage = payload.voyage || {};
  const summary = payload.summary || {};
  const rc = payload.route_and_chartering || {};

  const sources = [payload, cs, vf, results, calc, state, voyage, summary, rc];

  // 1. Cargo Volume (MT)
  const volKeys = ["cargoVolume", "cargo_volume", "cargo", "cargoQty", "cargoQuantityMt", "cargo_quantity_mt", "cargo_qty_mt", "cargo_qty"];
  const volume = findFirstNumber([declaredVolume ? { cargoVolume: declaredVolume } : null, ...sources], volKeys);

  // 2. Unit Freight Rate ($/TM)
  const freightRateKeys = [
    "allInRateGross", "freightGross", "grossFreight", "fleteBruto", "flete_bruto", "freight_gross",
    "freightRate", "freightSell", "freight_rate_sell_usd", "freight_rate_cost_usd", "flete_venta_usd_mt",
    "flete_compra_usd_mt", "freightPerTon", "allInFreight", "sugCharterer", "sugOwner", "breakEven", "freightBaseMT",
  ];
  let freightGross = findFirstNumber(sources, freightRateKeys);

  // If no direct unit rate, check total revenue / volume
  if (freightGross === null && volume && volume > 0) {
    const revenueKeys = ["totalFreightUsd", "totalRevenue", "totalCost", "lumpsumFinalBase", "lumpsumTargetBase", "total_freight_usd", "fleteTotal"];
    const totalRev = findFirstNumber(sources, revenueKeys);
    if (totalRev !== null && totalRev >= volume) {
      const derived = totalRev / volume;
      if (derived >= 1 && derived <= 1000) {
        freightGross = Number(derived.toFixed(2));
      }
    }
  }

  // 3. Daily TCE ($/day)
  const tceKeys = [
    "tce", "tceDaily", "tce_daily", "tceOwner", "tce_owner", "tceCalculated", "tce_promedio",
    "tcePerDay", "netTce", "netProfitOwner", "tcePromedio",
  ];
  let tce = findFirstNumber(sources, tceKeys);
  // Outlier guard for Dry Bulk / Voyage operations: exclude aberrant test values (> $100,000/day)
  if (tce !== null && (tce > 100000 || tce <= 0)) {
    tce = null;
  }

  // 4. Ballast Days & Total Days
  const ballastKeys = ["ballastDays", "ballast_days", "seaDaysBallast", "daysBallast"];
  let ballastDays = findFirstNumber(sources, ballastKeys);

  const totalDaysKeys = ["totalDays", "total_days", "voyageDays", "durationDays"];
  let totalDays = findFirstNumber(sources, totalDaysKeys);

  // Derive days from distance / speed if explicit days absent
  if (ballastDays === null) {
    const distBallast = findFirstNumber(sources, ["distBallast", "distanceBallast", "dist_ballast"]);
    const spdBallast = findFirstNumber(sources, ["spdBallast", "speedBallast", "spd_ballast"]) || 11;
    if (distBallast && distBallast > 0 && spdBallast > 0) {
      ballastDays = Number((distBallast / (spdBallast * 24)).toFixed(2));
    }
  }

  if (totalDays === null) {
    const distLaden = findFirstNumber(sources, ["distLaden", "distanceLaden", "dist_laden"]);
    const spdLaden = findFirstNumber(sources, ["spdLaden", "speedLaden", "spd_laden"]) || 11;
    let ladenDays = 0;
    if (distLaden && distLaden > 0 && spdLaden > 0) {
      ladenDays = distLaden / (spdLaden * 24);
    }
    const bDays = ballastDays || 0;
    if (bDays + ladenDays > 0) {
      totalDays = Number((bDays + ladenDays).toFixed(2));
    }
  }

  // 5. Vessel Type
  const vesselText = String(cs.vessel || payload.vesselType || payload.vessel_type || cs.class || payload.class || "").trim();
  const dwtVal = findFirstNumber(sources, ["dwt", "vesselDwtFixed", "vesselDwt", "vessel_dwt"]);
  const vesselType = classifyVesselType(dwtVal, vesselText);

  // 6. JWLA / War risk
  const hasJwcAlert = Boolean(
    payload.jwlaRiskActive || payload.jwlaActive || payload.jwcActive || payload.jwcPremium ||
    cs.jwlaRiskActive || (Number(cs.jwlaPremiumUSD) > 0) || (Number(payload.jwlaPremiumUSD) > 0)
  );

  const hasBallastAlert = Boolean(
    payload.ballastAlert || payload.highBallast || cs.ballastAlert || (ballastDays !== null && ballastDays > 10)
  );

  // 7. Cargo Name
  const cargoName = String(
    payload.cargoName || payload.cargo_name || cs.cargoTypeManual || cs.cargoType || payload.cargoType || payload.commodity || ""
  ).trim() || null;

  return {
    freightGross,
    tce,
    ballastDays,
    totalDays,
    hasBallastAlert,
    hasJwcAlert,
    vesselType,
    cargoVolume: volume,
    cargoName,
  };
}

export async function aggregateMarketReportData(
  options: AggregateMarketReportOptions = {}
): Promise<MarketReportData> {
  const days = Math.max(1, Math.min(90, Number(options.days) || 7));
  const accountKey = options.accountKey?.trim() || null;
  const organizationId = options.organizationId?.trim() || null;

  const now = new Date();
  const windowStart = new Date(now.getTime() - days * 24 * 60 * 60 * 1000);
  const prevWindowStart = new Date(now.getTime() - 2 * days * 24 * 60 * 60 * 1000);

  const periodStartStr = windowStart.toISOString().slice(0, 10);
  const periodEndStr = now.toISOString().slice(0, 10);

  const currentRecords: RawOperationRecord[] = [];
  const prevRecords: RawOperationRecord[] = [];

  try {
    await ensureApplicationSchema();
    const pool = getPool();

    // -------------------------------------------------------------
    // Query 1: charter_dossiers (Current & Previous window)
    // -------------------------------------------------------------
    const dossierQuery = `
      SELECT
        reference,
        cargo_name,
        pol,
        pod,
        cargo_volume,
        status,
        session_payload,
        created_at,
        updated_at
      FROM charter_dossiers
      WHERE updated_at >= $1
        AND ($2::text IS NULL OR account_key = $2);
    `;
    const dossierRes = await pool.query(dossierQuery, [prevWindowStart, accountKey]).catch(() => ({ rows: [] }));

    for (const row of dossierRes.rows) {
      const updatedAt = new Date(row.updated_at || row.created_at);
      const isCurrent = updatedAt >= windowStart;
      const payload = row.session_payload || {};

      const extracted = extractDossierFinancials(payload, Number(row.cargo_volume));

      const rawCargo = row.cargo_name || extracted.cargoName;
      const category = classifyCargoCategory(rawCargo);

      const rec: RawOperationRecord = {
        sourceType: "DOSSIER",
        reference: String(row.reference || "RDM-EXP"),
        category,
        vesselType: extracted.vesselType,
        pol: row.pol || payload.pol || payload.loadPort || payload.calculatorState?.pol || null,
        pod: row.pod || payload.pod || payload.dischargePort || payload.calculatorState?.pod || null,
        cargoVolume: extracted.cargoVolume,
        freightGross: extracted.freightGross,
        tce: extracted.tce,
        ballastDays: extracted.ballastDays,
        totalDays: extracted.totalDays,
        hasBallastAlert: extracted.hasBallastAlert,
        hasJwcAlert: extracted.hasJwcAlert,
        alertDetails: extracted.hasJwcAlert ? `Prima de guerra JWLA activada por operador en expediente ${row.reference}` : null,
        createdAt: updatedAt,
      };

      if (isCurrent) {
        currentRecords.push(rec);
      } else {
        prevRecords.push(rec);
      }
    }

    // -------------------------------------------------------------
    // Query 2: cargo_inquiries with status = 'QUOTED'
    // -------------------------------------------------------------
    const inquiryQuery = `
      SELECT
        ci.id,
        ci.cargo_product,
        ci.cargo_qty_mt,
        ci.pol_name,
        ci.pod_name,
        ci.freight_terms,
        ci.vetting_snapshot_json,
        ci.status,
        ci.created_at,
        ovp.dwt_range_label
      FROM cargo_inquiries ci
      LEFT JOIN owner_vessel_positions ovp ON ci.position_id = ovp.id
      WHERE ci.status = 'QUOTED'
        AND ci.created_at >= $1
        AND ($2::uuid IS NULL OR ci.charterer_org_id = $2 OR ci.owner_org_id = $2);
    `;
    const inquiryRes = await pool.query(inquiryQuery, [prevWindowStart, organizationId]).catch(() => ({ rows: [] }));

    for (const row of inquiryRes.rows) {
      const createdAt = new Date(row.created_at);
      const isCurrent = createdAt >= windowStart;

      const snapshot = row.vetting_snapshot_json || {};
      const ownerDecision = snapshot.ownerDecision || {};
      const quoteFreightUsd = Number(ownerDecision.quoteFreightUsd);

      if (!Number.isFinite(quoteFreightUsd) || quoteFreightUsd <= 0) {
        continue;
      }

      const qty = Number(row.cargo_qty_mt);
      const validQty = Number.isFinite(qty) && qty > 0 ? qty : null;

      // Anti-$0.01/TM Unit Guard:
      // In OwnerPortalWorkspace, operators sometimes enter quoteFreightUsd as a unit rate $/TM (e.g. 40.0 $/TM)
      // or as a total lumpsum (e.g. $135,000 for 4500 MT -> $30/TM).
      let unitFreight: number | null = null;
      if (validQty) {
        const directRatio = quoteFreightUsd / validQty;
        if (directRatio >= 1) {
          // It was a real lumpsum USD total
          unitFreight = Number(directRatio.toFixed(2));
        } else {
          // directRatio < 1: check if quoteFreightUsd itself is already a plausible unit rate ($1 - $500 / TM)
          if (quoteFreightUsd >= 1 && quoteFreightUsd <= 500) {
            unitFreight = Number(quoteFreightUsd.toFixed(2));
          } else {
            // Discard corrupt/anomalous test value (< 1 $/TM) to protect market averages
            console.warn(`[market-report] Discarded anomalous quoteFreightUsd (${quoteFreightUsd} for ${validQty} MT = ${directRatio.toFixed(4)} $/TM) from inquiry ${row.id}`);
            unitFreight = null;
          }
        }
      } else if (quoteFreightUsd >= 1 && quoteFreightUsd <= 500) {
        unitFreight = Number(quoteFreightUsd.toFixed(2));
      }

      const category = classifyCargoCategory(row.cargo_product);
      const vesselType = row.dwt_range_label ? String(row.dwt_range_label).trim() : "Handysize";

      const rec: RawOperationRecord = {
        sourceType: "INQUIRY",
        reference: `INQ-${String(row.id).slice(0, 8)}`,
        category,
        vesselType,
        pol: row.pol_name || null,
        pod: row.pod_name || null,
        cargoVolume: validQty,
        freightGross: unitFreight,
        tce: null,
        ballastDays: null,
        totalDays: null,
        hasBallastAlert: false,
        hasJwcAlert: false,
        alertDetails: null,
        createdAt,
      };

      if (isCurrent) {
        currentRecords.push(rec);
      } else {
        prevRecords.push(rec);
      }
    }

    // -------------------------------------------------------------
    // Query 3: voyages_tracking (deduplicating by contract_ref)
    // -------------------------------------------------------------
    const seenRefs = new Set(currentRecords.map((r) => r.reference.toUpperCase()));
    const voyageQuery = `
      SELECT
        contract_ref,
        cargo_name,
        cargo_quantity_mt,
        pol_name,
        pod_name,
        commercial_details,
        ballast_route,
        laden_route,
        alerts,
        created_at,
        updated_at
      FROM voyages_tracking
      WHERE updated_at >= $1;
    `;
    const voyageRes = await pool.query(voyageQuery, [windowStart]).catch(() => ({ rows: [] }));

    for (const row of voyageRes.rows) {
      const ref = String(row.contract_ref || "").trim().toUpperCase();
      if (!ref || seenRefs.has(ref)) {
        continue;
      }
      seenRefs.add(ref);

      const comm = row.commercial_details || {};
      const freight = Number(
        comm.freightGrossRate ?? comm.freightGross ?? comm.freight_gross ?? comm.freightRate ?? comm.flete ?? comm.allInFreight
      );
      const validFreight = Number.isFinite(freight) && freight > 0 ? freight : null;

      const tce = Number(comm.tcePerDay ?? comm.tce ?? comm.tce_promedio ?? comm.tceDaily ?? comm.tceOwner);
      // Outlier guard for Dry Bulk / Voyage operations: exclude aberrant test values (> $100,000/day)
      const validTce = Number.isFinite(tce) && tce > 0 && tce <= 100000 ? tce : null;

      const qty = Number(row.cargo_quantity_mt);
      const validQty = Number.isFinite(qty) && qty > 0 ? qty : null;

      const category = classifyCargoCategory(row.cargo_name);

      currentRecords.push({
        sourceType: "VOYAGE",
        reference: String(row.contract_ref),
        category,
        vesselType: "Handysize",
        pol: row.pol_name || null,
        pod: row.pod_name || null,
        cargoVolume: validQty,
        freightGross: validFreight,
        tce: validTce,
        ballastDays: null,
        totalDays: null,
        hasBallastAlert: false,
        hasJwcAlert: Boolean(comm.jwlaActive || comm.jwlaRiskActive || comm.warRiskActive),
        alertDetails: null,
        createdAt: new Date(row.updated_at || row.created_at),
      });
    }
  } catch (err) {
    console.warn("[market-report] Error querying Neon database for real operations:", err instanceof Error ? err.message : String(err));
  }

  // ---------------------------------------------------------------
  // Pure Mathematical Aggregation (ZERO-FAKE)
  // ---------------------------------------------------------------
  const totalSims = currentRecords.length;
  const dossiersCount = currentRecords.filter((r) => r.sourceType === "DOSSIER").length;
  const inquiriesCount = currentRecords.filter((r) => r.sourceType === "INQUIRY").length;
  const voyagesCount = currentRecords.filter((r) => r.sourceType === "VOYAGE").length;

  // Global Average Freight Gross (Weighted by MT if available, else arithmetic)
  const recordsWithFreight = currentRecords.filter((r): r is RawOperationRecord & { freightGross: number } => r.freightGross !== null && r.freightGross > 0);
  let globalAvgFreight: number | null = null;
  if (recordsWithFreight.length > 0) {
    const totalWeightedVol = recordsWithFreight.reduce((sum, r) => sum + (r.cargoVolume && r.cargoVolume > 0 ? r.cargoVolume : 0), 0);
    if (totalWeightedVol > 0 && recordsWithFreight.every((r) => r.cargoVolume && r.cargoVolume > 0)) {
      const sumWeighted = recordsWithFreight.reduce((sum, r) => sum + r.freightGross * (r.cargoVolume || 1), 0);
      globalAvgFreight = Number((sumWeighted / totalWeightedVol).toFixed(2));
    } else {
      const sum = recordsWithFreight.reduce((s, r) => s + r.freightGross, 0);
      globalAvgFreight = Number((sum / recordsWithFreight.length).toFixed(2));
    }
  }

  // Global Average TCE (Sanitized by Outlier Guard <= $100,000/day)
  const recordsWithTce = currentRecords.filter((r): r is RawOperationRecord & { tce: number } => r.tce !== null && r.tce > 0 && r.tce <= 100000);
  let globalAvgTce: number | null = null;
  if (recordsWithTce.length > 0) {
    const sumTce = recordsWithTce.reduce((s, r) => s + r.tce, 0);
    globalAvgTce = Math.round(sumTce / recordsWithTce.length);
  }

  // Total Alerts
  const totalBallastAlerts = currentRecords.filter((r) => r.hasBallastAlert).length;
  const totalJwcAlerts = currentRecords.filter((r) => r.hasJwcAlert).length;

  // Real Market Telemetry (DataBridge & Neon)
  const marketBenchmarks = await fetchRealMarketBenchmarks();

  // Parallel market intelligence queries directly to Neon: Spot history, Bunker history, Geopolitics, Country Risk
  let spotHistory: SpotMarketHistory = DEFAULT_SPOT_HISTORY;
  let bunkerHistory: BunkerMarketHistory = DEFAULT_BUNKER_HISTORY;
  let geopoliticalLogbook: GeopoliticalLogbookSummary = DEFAULT_GEOPOLITICAL_LOGBOOK;
  let countryRiskSemaphore: CountryRiskSemaphoreData = {
    totalMonitoredCountries: 0,
    lastVerifiedAt: null,
    embargoJurisdictions: [],
    jwcJurisdictions: [],
    paymentRiskJurisdictions: [],
    strategicCorridors: buildStrategicCorridors([]),
    allRows: [],
  };

  const countryRiskMap = new Map<string, CountryRiskMasterRecord>();

  try {
    const pool = getPool();
    const [spotRes, bunkerRes, logbookRes, countryRiskRes] = await Promise.all([
      querySpotMarketHistory(pool).catch(() => DEFAULT_SPOT_HISTORY),
      queryBunkerPricesHistory(pool).catch(() => DEFAULT_BUNKER_HISTORY),
      queryGeopoliticalLogbook(pool, now).catch(() => DEFAULT_GEOPOLITICAL_LOGBOOK),
      queryCountryRiskData(pool).catch(() => null),
    ]);
    spotHistory = spotRes;
    bunkerHistory = bunkerRes;
    geopoliticalLogbook = logbookRes;

    if (countryRiskRes) {
      countryRiskSemaphore = countryRiskRes;
      if (countryRiskRes.allRows) {
        for (const row of countryRiskRes.allRows) {
          countryRiskMap.set(row.country_code, row);
        }
      }
    }

    const logbookMaritimeRows = (logbookRes as any)?.allMaritimeRows || [];
    countryRiskSemaphore.strategicCorridors = buildStrategicCorridors(logbookMaritimeRows);
  } catch (err) {
    console.warn("[market-report] Could not execute parallel market intelligence queries:", err instanceof Error ? err.message : String(err));
  }

  // Dynamic grouping by distinct categories actually present
  const distinctCategories = Array.from(new Set(currentRecords.map((r) => r.category)));
  const categories: CategoryMarketSummary[] = distinctCategories.map((catKey) => {
    const catSims = currentRecords.filter((s) => s.category === catKey);
    const count = catSims.length;

    // Freight for this category
    const fVals = catSims.map((s) => s.freightGross).filter((v): v is number => v !== null && v > 0);
    const catFreight = fVals.length > 0 ? Number((fVals.reduce((a, b) => a + b, 0) / fVals.length).toFixed(2)) : null;

    // TCE for this category (Sanitized by Outlier Guard <= $100,000/day)
    const tVals = catSims.map((s) => s.tce).filter((v): v is number => v !== null && v > 0 && v <= 100000);
    const catTce = tVals.length > 0 ? Math.round(tVals.reduce((a, b) => a + b, 0) / tVals.length) : null;

    // Dominant vessel type
    const vesselTypeCounts: Record<string, number> = {};
    for (const s of catSims) {
      vesselTypeCounts[s.vesselType] = (vesselTypeCounts[s.vesselType] || 0) + 1;
    }
    const dominantVesselType = Object.entries(vesselTypeCounts).sort((a, b) => b[1] - a[1])[0]?.[0] || "Handysize";

    // Primary routes (consolidated via shared/port-alias-resolver.mjs)
    const routesSet = new Set<string>();
    const routeCountries: string[] = [];

    for (const s of catSims) {
      const polRes = normalizeMaritimePortQuery(s.pol);
      const podRes = normalizeMaritimePortQuery(s.pod);
      const polClean = polRes?.cleanName || normalizePortName(s.pol);
      const podClean = podRes?.cleanName || normalizePortName(s.pod);

      if (polClean && podClean && polClean.toLowerCase() !== podClean.toLowerCase()) {
        routesSet.add(`${polClean} -> ${podClean}`);
      }

      if (polRes?.countryCode) routeCountries.push(polRes.countryCode);
      if (podRes?.countryCode) routeCountries.push(podRes.countryCode);
    }
    const primaryRoutes = Array.from(routesSet);

    // Cross-check POL & POD ISO-2 countries against country_risk_master
    const riskEval = evaluateCountryOrRouteRisk(routeCountries, countryRiskMap);

    // Real weekly trend compared to previous window
    const prevCatSims = prevRecords.filter((s) => s.category === catKey);
    const prevFVals = prevCatSims.map((s) => s.freightGross).filter((v): v is number => v !== null && v > 0);
    let weeklyTrendPercent: number | null = null;
    if (catFreight !== null && prevFVals.length > 0) {
      const prevCatFreight = prevFVals.reduce((a, b) => a + b, 0) / prevFVals.length;
      if (prevCatFreight > 0) {
        weeklyTrendPercent = Number((((catFreight - prevCatFreight) / prevCatFreight) * 100).toFixed(1));
      }
    }

    const bAlerts = catSims.filter((s) => s.hasBallastAlert).length;
    const jAlerts = catSims.filter((s) => s.hasJwcAlert).length;

    let riskStatus: CategoryMarketSummary["riskStatus"] = "ESTABLE";
    if (riskEval.level === "EMBARGO") {
      riskStatus = riskEval.badge;
    } else if (riskEval.level === "JWC") {
      riskStatus = riskEval.badge;
    } else if (riskEval.level === "RIESGO_PAGO") {
      riskStatus = riskEval.badge;
    } else if (jAlerts > 0 || bAlerts > 2) {
      riskStatus = "ALTO RIESGO";
    } else if (bAlerts > 0) {
      riskStatus = "PRECAUCIÓN";
    } else {
      riskStatus = "ESTABLE";
    }

    return {
      category: catKey,
      dominantVesselType,
      avgFreightGrossPerTon: catFreight,
      weeklyTrendPercent,
      avgTcePerDay: catTce,
      simulationCount: count,
      activeBallastAlerts: bAlerts,
      activeJwcAlerts: jAlerts,
      riskStatus,
      primaryRoutes,
      routeCountryCodes: Array.from(new Set(routeCountries)),
    };
  });

  // Ballast Ratio & Repositioning Thermometer
  const recordsWithBallast = currentRecords.filter(
    (r) => r.ballastDays !== null && r.totalDays !== null && r.totalDays > 0
  );
  let ballastRatio: number | null = null;
  let efficiencyScore: number | null = null;
  let thermometerStatus: MarketReportData["thermometer"]["statusLabel"] = "SIN_DATOS";
  let thermometerDesc = "Sin telemetría de tramos en lastre registrada en las operaciones del periodo.";

  if (recordsWithBallast.length > 0) {
    const totalBallastDays = recordsWithBallast.reduce((sum, r) => sum + (r.ballastDays || 0), 0);
    const totalDays = recordsWithBallast.reduce((sum, r) => sum + (r.totalDays || 0), 0);
    if (totalDays > 0) {
      ballastRatio = Math.min(100, Math.round((totalBallastDays / totalDays) * 100));
      efficiencyScore = Math.max(0, 100 - ballastRatio);

      if (ballastRatio > 35) {
        thermometerStatus = "ALTO RIESGO DE REPOSICIONAMIENTO";
        thermometerDesc = "Elevado porcentaje de navegación en lastre detectado en la muestra de operaciones. Se recomiendan triangulaciones de retorno prioritarias.";
      } else if (ballastRatio > 20) {
        thermometerStatus = "MODERADO";
        thermometerDesc = "Uso moderado de tramos de reposicionamiento en las operaciones auditadas.";
      } else {
        thermometerStatus = "ÓPTIMO";
        thermometerDesc = "Balance operativo saludable entre navegación cargada y reposicionamiento en lastre.";
      }
    }
  }

  const thermometerData = {
    repositioningEfficiencyScore: efficiencyScore,
    ballastRatioPercent: ballastRatio,
    statusLabel: thermometerStatus,
    description: thermometerDesc,
  };

  const executiveNarrative = assembleExecutiveNarrative(
    categories,
    globalAvgFreight,
    globalAvgTce,
    totalSims,
    dossiersCount,
    inquiriesCount,
    thermometerData,
    days,
    voyagesCount
  );



  // Real Operational Alerts
  const realOperationalAlerts: MarketReportData["riskAlerts"]["realOperationalAlerts"] = [];
  for (const r of currentRecords) {
    if (r.hasJwcAlert) {
      realOperationalAlerts.push({
        reference: r.reference,
        type: "JWLA_WAR_RISK",
        description: r.alertDetails || "Recargo de guerra JWLA computado por el operador en el cálculo de viaje.",
        detectedAt: r.createdAt.toISOString().slice(0, 10),
      });
    }
    if (r.hasBallastAlert) {
      realOperationalAlerts.push({
        reference: r.reference,
        type: "HIGH_BALLAST",
        description: `Posicionamiento en lastre elevado (${r.ballastDays ?? ">10"} días) registrado en ${r.reference}.`,
        detectedAt: r.createdAt.toISOString().slice(0, 10),
      });
    }
  }

  const reportId = `MR-${now.getFullYear()}${String(now.getMonth() + 1).padStart(2, "0")}${String(now.getDate()).padStart(2, "0")}-${Math.floor(100 + Math.random() * 900)}`;

  return {
    reportId,
    generatedAt: now.toISOString(),
    periodStart: periodStartStr,
    periodEnd: periodEndStr,
    daysAnalyzed: days,
    totalSimulations: totalSims,
    dossiersCount,
    inquiriesCount,
    voyagesCount,
    globalAvgFreightGross: globalAvgFreight,
    globalAvgTce: globalAvgTce,
    totalActiveBallastAlerts: totalBallastAlerts,
    totalActiveJwcAlerts: totalJwcAlerts,
    executiveNarrative,
    categories,
    thermometer: thermometerData,
    marketBenchmarks,
    spotHistory,
    bunkerHistory,
    geopoliticalLogbook,
    countryRiskSemaphore,
    riskAlerts: {
      externalRiskFeedConnected: false,
      externalFeedNote:
        "Telemetría externa de congestión portuaria y alertas JWC automáticas: sin proveedor externo conectado (los recargos JWC se computan únicamente cuando el operador los activa en la estimación).",
      realOperationalAlerts,
      jwcZones: [],
      portCongestion: [],
    },
  };
}

// Backwards compatibility alias for existing cron or callers
export async function aggregateLast7DaysMarketData(): Promise<MarketReportData> {
  return aggregateMarketReportData({ days: 7 });
}
