import { getPool } from "../../db/index.js";
import { normalizeMaritimePortQuery } from "../../shared/port-alias-resolver.mjs";

interface PortInfoQuery {
  unlocode?: string | null;
  port_name?: string | null;
  country_code?: string | null;
  name?: string | null;
  query?: string | null;
  force_refresh?: boolean | string | null;
}

function cleanText(value: unknown): string {
  return typeof value === "string" ? value.trim() : "";
}

function toNullableNumber(value: unknown): number | null {
  if (value === null || value === undefined || value === "") return null;
  const num = Number(value);
  return Number.isFinite(num) ? num : null;
}

function getDataBridgeOrigin(): string {
  const envUrl = process.env.DATABRIDGE_BASE_URL
    || process.env.DATA_BRIDGE_PROXY_ORIGIN
    || process.env.DATA_BRIDGE_API_URL
    || process.env.VITE_DATA_BRIDGE_API_URL
    || "https://calm-shortbread-55bcfc.netlify.app";
  try {
    const parsed = new URL(envUrl.trim());
    return parsed.origin;
  } catch {
    return "https://calm-shortbread-55bcfc.netlify.app";
  }
}

export default async function portInfoHandler(request: Request) {
  const url = new URL(request.url);
  let params: PortInfoQuery = {};

  if (request.method === "POST") {
    try {
      params = (await request.json()) as PortInfoQuery;
    } catch {
      params = {};
    }
  }

  const unlocodeParam = (cleanText(params.unlocode) || cleanText(url.searchParams.get("unlocode")) || cleanText(url.searchParams.get("code"))).toUpperCase();
  const rawPortName = cleanText(params.port_name) || cleanText(params.name) || cleanText(params.query)
    || cleanText(url.searchParams.get("port_name")) || cleanText(url.searchParams.get("name"))
    || cleanText(url.searchParams.get("port")) || cleanText(url.searchParams.get("q"));

  const normalized = normalizeMaritimePortQuery(rawPortName);
  const unlocode = unlocodeParam || normalized.unlocode || "";
  let countryCode = (cleanText(params.country_code) || cleanText(url.searchParams.get("country_code")) || normalized.countryCode || "").toUpperCase();
  const cleanPortName = normalized.cleanName || rawPortName.replace(/\s*\([^)]*\)/g, "").trim();
  const normalizedCandidate = normalized.normalizedName || cleanPortName.toLowerCase();

  const forceRefresh = params.force_refresh === true || params.force_refresh === "true"
    || url.searchParams.get("force_refresh") === "true" || url.searchParams.get("force") === "true";

  if (!unlocode && !cleanPortName) {
    return Response.json(
      { error: "Debe indicarse unlocode o nombre de puerto para consultar port-info." },
      { status: 400, headers: { "Content-Type": "application/json" } }
    );
  }

  // 1. Si force_refresh es true, actuar como proxy estricto hacia DataBridge Hija 16 V2.0
  if (forceRefresh) {
    const origin = getDataBridgeOrigin();
    const targetEndpoint = `${origin}/api/hija16-port-audit`;
    const secret = process.env.DATABRIDGE_BRIDGE_SECRET
      || process.env.DATA_BRIDGE_API_SECRET
      || process.env.DATA_BRIDGE_API_KEY
      || "";

    try {
      const proxyRes = await fetch(targetEndpoint, {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          Accept: "application/json",
          ...(secret ? { Authorization: `Bearer ${secret}`, "x-api-key": secret } : {}),
        },
        body: JSON.stringify({
          unlocode: unlocode || null,
          port_name: cleanPortName || null,
          country_code: countryCode || null,
          force_refresh: true,
        }),
        signal: AbortSignal.timeout(22_000),
      });

      if (!proxyRes.ok) {
        const errText = await proxyRes.text().catch(() => "");
        console.error(`[port-info] DataBridge Hija 16 respondió HTTP ${proxyRes.status}:`, errText);
        return Response.json(
          { error: `Error conectando con DataBridge Hija 16 (${proxyRes.status}): ${errText.slice(0, 150)}` },
          { status: 502, headers: { "Content-Type": "application/json" } }
        );
      }

      const auditedJson = await proxyRes.json();
      const payload = (
        auditedJson && typeof auditedJson === "object"
          ? ((auditedJson as { port?: unknown; data?: unknown }).port
            ?? (auditedJson as { port?: unknown; data?: unknown }).data
            ?? auditedJson)
          : auditedJson
      ) as Record<string, unknown>;
      return Response.json(formatPortInfoResponse(payload), {
        headers: { "Content-Type": "application/json", "Cache-Control": "no-store" },
      });
    } catch (proxyErr) {
      console.error("[port-info] Falló el proxy hacia DataBridge Hija 16:", proxyErr);
      return Response.json(
        { error: "No fue posible conectar con el servicio DataBridge Hija 16 V2.0 para el rescate del puerto." },
        { status: 502, headers: { "Content-Type": "application/json" } }
      );
    }
  }

  // 2. Consulta de lectura en Neon ports_master (sin force_refresh)
  const pool = getPool();
  if (!pool) {
    return Response.json(
      { error: "Base de datos no disponible." },
      { status: 503, headers: { "Content-Type": "application/json" } }
    );
  }

  try {
    const selectSql = `
      SELECT
        unlocode, port_name, country_code, channel_draft_low_m, channel_draft_high_m,
        berth_draft_m, lw_draft_m, hw_draft_m, tidal_range_m, tidal_window_required,
        ukc_min_m, water_density, max_loa_m, max_beam_m, max_dwt, night_navigation_allowed,
        geared_vessel_required, terminales_json, audit_status, audit_confidence,
        audit_source, fecha_ultima_actualizacion
      FROM ports_master
      WHERE ($1::text IS NOT NULL AND unlocode = $1)
         OR ($2::text IS NOT NULL AND LOWER(port_name) = LOWER($2))
         OR ($3::text IS NOT NULL AND LOWER(port_name) = LOWER($3))
         OR ($2::text IS NOT NULL AND LOWER(port_name) LIKE '%' || LOWER($2) || '%')
         OR ($3::text IS NOT NULL AND LOWER(port_name) LIKE '%' || LOWER($3) || '%')
      ORDER BY
        CASE
          WHEN $1::text IS NOT NULL AND unlocode = $1 THEN 0
          WHEN $2::text IS NOT NULL AND LOWER(port_name) = LOWER($2) AND ($4::text IS NULL OR country_code = $4) THEN 1
          WHEN $3::text IS NOT NULL AND LOWER(port_name) = LOWER($3) AND ($4::text IS NULL OR country_code = $4) THEN 2
          WHEN $2::text IS NOT NULL AND LOWER(port_name) = LOWER($2) THEN 3
          WHEN $3::text IS NOT NULL AND LOWER(port_name) = LOWER($3) THEN 4
          ELSE 5
        END,
        priority_tier ASC
      LIMIT 1;
    `;
    const result = await pool.query(selectSql, [
      unlocode || null,
      cleanPortName || null,
      normalizedCandidate || null,
      countryCode || null,
    ]);

    if (!result.rows || result.rows.length === 0) {
      return Response.json(
        { error: `Puerto no encontrado en ports_master (${unlocode || cleanPortName}).` },
        { status: 404, headers: { "Content-Type": "application/json" } }
      );
    }

    const row = result.rows[0];
    return Response.json(formatPortInfoResponse(row), {
      headers: {
        "Content-Type": "application/json",
        "Cache-Control": "public, max-age=60, stale-while-revalidate=300",
      },
    });
  } catch (error) {
    console.error("[port-info] Error consultando puerto:", error);
    return Response.json(
      { error: error instanceof Error ? error.message : "Error interno consultando port-info." },
      { status: 500, headers: { "Content-Type": "application/json" } }
    );
  }
}

function formatPortInfoResponse(row: Record<string, unknown>) {
  const terminales = Array.isArray(row.terminales_json)
    ? row.terminales_json
    : typeof row.terminales_json === "string"
      ? JSON.parse(row.terminales_json)
      : (Array.isArray(row.terminals) ? row.terminals : []);

  return {
    unlocode: row.unlocode ? String(row.unlocode) : null,
    port_name: String(row.port_name || row.name || ""),
    country_code: String(row.country_code || row.countryCode || ""),
    channel_draft_low_m: toNullableNumber(row.channel_draft_low_m ?? row.channelDraftLowM),
    channel_draft_high_m: toNullableNumber(row.channel_draft_high_m ?? row.channelDraftHighM),
    berth_draft_m: toNullableNumber(row.berth_draft_m ?? row.berthDraftM),
    lw_draft_m: toNullableNumber(row.lw_draft_m ?? row.lwDraftM),
    hw_draft_m: toNullableNumber(row.hw_draft_m ?? row.hwDraftM),
    tidal_range_m: toNullableNumber(row.tidal_range_m ?? row.tidalRangeM),
    tidal_window_required: row.tidal_window_required === true || row.tidalWindowRequired === true
      ? true
      : (row.tidal_window_required === false || row.tidalWindowRequired === false ? false : null),
    ukc_min_m: toNullableNumber(row.ukc_min_m ?? row.ukcMinM),
    water_density: toNullableNumber(row.water_density ?? row.waterDensity),
    max_loa_m: toNullableNumber(row.max_loa_m ?? row.maxLoaM),
    max_beam_m: toNullableNumber(row.max_beam_m ?? row.maxBeamM),
    max_dwt: toNullableNumber(row.max_dwt ?? row.maxDwt),
    night_navigation_allowed: row.night_navigation_allowed === true || row.nightNavigationAllowed === true
      ? true
      : (row.night_navigation_allowed === false || row.nightNavigationAllowed === false ? false : null),
    geared_vessel_required: row.geared_vessel_required === true || row.gearedVesselRequired === true
      ? true
      : (row.geared_vessel_required === false || row.gearedVesselRequired === false ? false : null),
    terminales_json: terminales,
    audit_status: String(row.audit_status || row.auditStatus || "MISSING_DATA"),
    audit_confidence: String(row.audit_confidence || row.auditConfidence || "LOW"),
    audit_source: String(row.audit_source || row.auditSource || "WPI Legacy"),
    fecha_ultima_actualizacion: row.fecha_ultima_actualizacion || row.fechaUltimaActualizacion
      ? new Date((row.fecha_ultima_actualizacion || row.fechaUltimaActualizacion) as string | number | Date).toISOString()
      : new Date().toISOString(),
  };
}
