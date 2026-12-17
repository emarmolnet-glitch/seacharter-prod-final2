import type { Config } from "@netlify/functions";

declare const process: { env: Record<string, string | undefined> };

const DEFAULT_DATA_BRIDGE_ORIGIN = "https://calm-shortbread-55bcfc.netlify.app";
const headers = {
  "cache-control": "no-store",
  "content-type": "application/json; charset=utf-8",
};

function readEnvironmentValue(...names: string[]) {
  for (const name of names) {
    const value = String(process.env[name] || "").trim();
    if (value) return value;
  }
  return "";
}

function getDataBridgeOrigin() {
  const raw = readEnvironmentValue(
    "DATA_BRIDGE_API_URL",
    "DATA_BRIDGE_URL",
    "VITE_DATA_BRIDGE_API_URL",
    "VITE_DATA_BRIDGE_URL",
  ) || DEFAULT_DATA_BRIDGE_ORIGIN;
  try {
    return new URL(raw).origin;
  } catch {
    return DEFAULT_DATA_BRIDGE_ORIGIN;
  }
}

function createUpstreamHeaders() {
  const upstreamHeaders = new Headers({ Accept: "application/json" });
  const apiSecret = readEnvironmentValue("DATA_BRIDGE_API_SECRET", "VITE_DATA_BRIDGE_API_SECRET");
  const apiKey = readEnvironmentValue("DATA_BRIDGE_API_KEY", "VITE_DATA_BRIDGE_API_KEY");
  if (apiSecret) upstreamHeaders.set("authorization", `Bearer ${apiSecret}`);
  if (apiKey) upstreamHeaders.set("x-api-key", apiKey);
  return upstreamHeaders;
}

function positiveMarketPrice(value: unknown): number | null {
  if (value === null || value === undefined || value === "") return null;
  if (typeof value === "number") return Number.isFinite(value) && value > 0 ? value : null;
  if (typeof value === "string") {
    const cleaned = value.replace(/[^0-9.-]/g, "").trim();
    const price = Number(cleaned);
    return Number.isFinite(price) && price > 0 ? price : null;
  }
  return null;
}

export default async function handler(req: Request) {
  if (req.method !== "GET") {
    return Response.json({ success: false, error: "Method not allowed" }, { status: 405, headers });
  }

  let targetUrl: URL;
  try {
    targetUrl = new URL("/api/get-market-data", `${getDataBridgeOrigin().replace(/\/+$/, "")}/`);
  } catch {
    return Response.json({ success: false, error: "Data Bridge target is not configured" }, { status: 503, headers });
  }

  try {
    const upstreamResponse = await fetch(targetUrl, {
      headers: createUpstreamHeaders(),
      cache: "no-store",
      signal: AbortSignal.timeout(15_000),
    });
    const payload = await upstreamResponse.json().catch(() => null);
    if (!upstreamResponse.ok) {
      return Response.json({
        success: false,
        error: "Data Bridge market data unavailable",
        status: "UNAVAILABLE",
        partial: false,
        missingFields: ["vlsfo", "hsfo", "mgo"],
        sources: {
          vlsfo: { name: "Unavailable", isLive: false, date: null },
          hsfo: { name: "Unavailable", isLive: false, date: null },
          ifo380: { name: "Unavailable", isLive: false, date: null },
          mgo: { name: "Unavailable", isLive: false, date: null },
          lsmgo: { name: "Unavailable", isLive: false, date: null },
        }
      }, {
        status: 502,
        headers,
      });
    }

    const record = payload?.data && typeof payload.data === "object" && !Array.isArray(payload.data)
      ? payload.data
      : (payload && typeof payload === "object" && !Array.isArray(payload) ? payload : {});

    const candidates = [
      record,
      record?.bunkers,
      record?.fuels,
      record?.market_data,
      record?.marketData,
      payload?.bunkers,
      payload?.data?.bunkers,
    ].filter((c): c is Record<string, unknown> => Boolean(c && typeof c === "object" && !Array.isArray(c)));

    const findPrice = (...keys: string[]): number | null => {
      for (const container of candidates) {
        for (const k of keys) {
          const val = positiveMarketPrice(container[k]);
          if (val !== null) return val;
        }
      }
      return null;
    };

    const vlsfo = positiveMarketPrice(record?.vlsfo) ?? findPrice("vlsfo", "VLSFO", "bunker_price_vlsfo", "vlsfo_price", "vlsfoUsdTon", "vlsfo_usd_ton", "price_vlsfo");
    const hsfo = positiveMarketPrice(record?.hsfo) ?? findPrice("hsfo", "HSFO", "ifo380", "IFO380", "ifo_380", "bunker_price_hsfo", "hsfo_price", "ifo380UsdTon", "price_hsfo", "price_ifo380");
    const mgo = positiveMarketPrice(record?.mgo) ?? findPrice("mgo", "MGO", "lsmgo", "LSMGO", "mgo_price", "lsmgo_price", "bunker_price_mgo", "mgoUsdTon", "price_mgo", "price_lsmgo");

    const missingFields: string[] = [];
    if (!vlsfo) missingFields.push("vlsfo");
    if (!hsfo) missingFields.push("hsfo");
    if (!mgo) missingFields.push("mgo");

    const dateStr = String(record?.date || record?.created_at || new Date().toISOString().slice(0, 10));
    const upstreamSource = String(record?.source || "Data Bridge / Oil Price API").trim();

    const sourcesHsfo = hsfo ? { name: upstreamSource, isLive: true, date: dateStr } : { name: "Unavailable", isLive: false, date: null };
    const sourcesMgo = mgo ? { name: upstreamSource, isLive: true, date: dateStr } : { name: "Unavailable", isLive: false, date: null };
    const sources = {
      vlsfo: vlsfo ? { name: upstreamSource, isLive: true, date: dateStr } : { name: "Unavailable", isLive: false, date: null },
      hsfo: sourcesHsfo,
      ifo380: sourcesHsfo,
      mgo: sourcesMgo,
      lsmgo: sourcesMgo,
    };

    if (missingFields.length === 3) {
      return Response.json({
        success: false,
        error: "Data Bridge returned incomplete bunker prices",
        partial: false,
        missingFields,
        sources,
        status: "UNAVAILABLE",
      }, {
        status: 502,
        headers,
      });
    }

    const isPartial = missingFields.length > 0;
    return Response.json({
      success: true,
      ...record,
      vlsfo,
      hsfo,
      ifo380: hsfo,
      mgo,
      lsmgo: mgo,
      partial: isPartial,
      missingFields,
      sources,
      status: isPartial ? "PARTIAL" : "OK",
      date: dateStr,
      updated_at: record?.created_at || record?.updated_at || new Date().toISOString(),
    }, { headers });
  } catch (error) {
    console.error("[get-market-data] Data Bridge request failed", error);
    return Response.json({
      success: false,
      error: "No se pudo consultar el mercado de combustibles",
      status: "UNAVAILABLE",
      partial: false,
      missingFields: ["vlsfo", "hsfo", "mgo"],
      sources: {
        vlsfo: { name: "Unavailable", isLive: false, date: null },
        hsfo: { name: "Unavailable", isLive: false, date: null },
        ifo380: { name: "Unavailable", isLive: false, date: null },
        mgo: { name: "Unavailable", isLive: false, date: null },
        lsmgo: { name: "Unavailable", isLive: false, date: null },
      }
    }, {
      status: 502,
      headers,
    });
  }
}

/* path: "/api/get-market-data" */
export const config: Config = {
  path: ["/api/get-market-data", "/api/bunker-prices"],
};
