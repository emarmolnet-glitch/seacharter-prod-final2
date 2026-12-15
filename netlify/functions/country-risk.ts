import { getPool } from "../../db/index.js";

function cleanText(value: unknown): string {
  return typeof value === "string" ? value.trim() : "";
}

function normalizeArray(value: unknown): string[] {
  if (Array.isArray(value)) {
    return value.map((item) => String(item).trim()).filter(Boolean);
  }
  if (typeof value === "string") {
    const trimmed = value.trim();
    if (!trimmed) return [];
    if (trimmed.startsWith("[") && trimmed.endsWith("]")) {
      try {
        const parsed = JSON.parse(trimmed);
        if (Array.isArray(parsed)) return parsed.map((item) => String(item).trim()).filter(Boolean);
      } catch {
        // Fall back to comma splitting below
      }
    }
    if (trimmed.startsWith("{") && trimmed.endsWith("}")) {
      // PostgreSQL array literal format: {item1,item2}
      return trimmed
        .slice(1, -1)
        .split(",")
        .map((item) => item.replace(/^"|"$/g, "").trim())
        .filter(Boolean);
    }
    return trimmed.split(",").map((s) => s.trim()).filter(Boolean);
  }
  return [];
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

function formatCountryRiskRow(row: Record<string, unknown>) {
  return {
    country_code: String(row.country_code || "").toUpperCase(),
    country_name_es: String(row.country_name_es || row.country_code || ""),
    country_name_en: String(row.country_name_en || row.country_code || ""),
    risk_level: String(row.risk_level || "LOW").toUpperCase(),
    ofac_regime: String(row.ofac_regime || "NONE"),
    eu_regime: String(row.eu_regime || "NONE"),
    un_regime: String(row.un_regime || "NONE"),
    uk_ofsi_regime: String(row.uk_ofsi_regime || "NONE"),
    jwc_war_risk: row.jwc_war_risk === true || String(row.jwc_war_risk) === "true",
    jwc_notes: row.jwc_notes ? String(row.jwc_notes) : null,
    maritime_restrictions: String(row.maritime_restrictions || ""),
    banking_pi_impact: String(row.banking_pi_impact || ""),
    sensitive_cargoes: normalizeArray(row.sensitive_cargoes),
    recommended_bimco_clauses: normalizeArray(row.recommended_bimco_clauses),
    summary_es: String(row.summary_es || ""),
    audit_status: String(row.audit_status || "VERIFIED"),
    audit_source: String(row.audit_source || "OFAC / UE / UN / UK OFSI / Joint War Committee"),
    last_verified_at: row.last_verified_at
      ? new Date(row.last_verified_at as string | number | Date).toISOString()
      : new Date().toISOString(),
  };
}

export default async function countryRiskHandler(request: Request) {
  const url = new URL(request.url);

  // 1. POST /api/country-risk (proxy estricto hacia DataBridge cuando force_refresh: true)
  if (request.method === "POST") {
    let body: Record<string, unknown> = {};
    try {
      body = (await request.json()) as Record<string, unknown>;
    } catch {
      body = {};
    }

    const forceRefresh = body.force_refresh === true || body.force_refresh === "true"
      || url.searchParams.get("force_refresh") === "true";

    if (forceRefresh) {
      const origin = getDataBridgeOrigin();
      const targetEndpoint = `${origin}/api/country-risk`;
      const secret = process.env.DATABRIDGE_BRIDGE_SECRET
        || process.env.DATA_BRIDGE_API_SECRET
        || process.env.DATA_BRIDGE_API_KEY
        || "";

      const rawCode = cleanText(body.country_code) || cleanText(body.code) || cleanText(url.searchParams.get("code"));

      try {
        const proxyRes = await fetch(targetEndpoint, {
          method: "POST",
          headers: {
            "Content-Type": "application/json",
            Accept: "application/json",
            ...(secret ? { Authorization: `Bearer ${secret}`, "x-api-key": secret } : {}),
          },
          body: JSON.stringify({
            country_code: rawCode ? rawCode.toUpperCase() : null,
            force_refresh: true,
          }),
          signal: AbortSignal.timeout(22_000),
        });

        if (!proxyRes.ok) {
          const errText = await proxyRes.text().catch(() => "");
          console.error(`[country-risk] DataBridge respondió HTTP ${proxyRes.status}:`, errText);
          return Response.json(
            { error: `Error conectando con DataBridge (${proxyRes.status}): ${errText.slice(0, 150)}` },
            { status: 502, headers: { "Content-Type": "application/json" } }
          );
        }

        const auditedJson = await proxyRes.json();
        return Response.json(auditedJson, {
          headers: { "Content-Type": "application/json", "Cache-Control": "no-store" },
        });
      } catch (proxyErr) {
        console.error("[country-risk] Falló el proxy hacia DataBridge:", proxyErr);
        return Response.json(
          { error: "No fue posible conectar con el servicio DataBridge para el refresco del riesgo país." },
          { status: 502, headers: { "Content-Type": "application/json" } }
        );
      }
    }
  }

  // 2. GET /api/country-risk (consulta directa a country_risk_master en Neon PostgreSQL)
  const singleCode = (cleanText(url.searchParams.get("code")) || cleanText(url.searchParams.get("country_code"))).toUpperCase();
  const multiCodes = cleanText(url.searchParams.get("codes"));

  if (!singleCode && !multiCodes) {
    return Response.json(
      { error: "Debe indicarse parámetro 'code' o 'codes' para consultar country-risk." },
      { status: 400, headers: { "Content-Type": "application/json" } }
    );
  }

  const pool = getPool();
  if (!pool) {
    return Response.json(
      { error: "Base de datos no disponible." },
      { status: 503, headers: { "Content-Type": "application/json" } }
    );
  }

  try {
    if (multiCodes) {
      const codeList = multiCodes
        .split(",")
        .map((c) => c.trim().toUpperCase())
        .filter(Boolean);

      if (codeList.length === 0) {
        return Response.json(
          { error: "Lista de códigos 'codes' inválida." },
          { status: 400, headers: { "Content-Type": "application/json" } }
        );
      }

      const selectSql = `
        SELECT
          country_code, country_name_es, country_name_en, risk_level,
          ofac_regime, eu_regime, un_regime, uk_ofsi_regime,
          jwc_war_risk, jwc_notes, maritime_restrictions, banking_pi_impact,
          sensitive_cargoes, recommended_bimco_clauses, summary_es,
          audit_status, audit_source, last_verified_at
        FROM country_risk_master
        WHERE country_code = ANY($1::varchar[])
      `;
      const result = await pool.query(selectSql, [codeList]);
      const formatted = (result.rows || []).map((row: Record<string, unknown>) => formatCountryRiskRow(row));

      return Response.json(
        { countries: formatted },
        {
          headers: {
            "Content-Type": "application/json",
            "Cache-Control": "public, max-age=300, stale-while-revalidate=600",
          },
        }
      );
    }

    const selectSql = `
      SELECT
        country_code, country_name_es, country_name_en, risk_level,
        ofac_regime, eu_regime, un_regime, uk_ofsi_regime,
        jwc_war_risk, jwc_notes, maritime_restrictions, banking_pi_impact,
        sensitive_cargoes, recommended_bimco_clauses, summary_es,
        audit_status, audit_source, last_verified_at
      FROM country_risk_master
      WHERE country_code = $1
      LIMIT 1
    `;
    const result = await pool.query(selectSql, [singleCode]);

    if (!result.rows || result.rows.length === 0) {
      return Response.json(
        { error: `País no encontrado en country_risk_master (${singleCode}).` },
        { status: 404, headers: { "Content-Type": "application/json" } }
      );
    }

    const formatted = formatCountryRiskRow(result.rows[0]);
    return Response.json(formatted, {
      headers: {
        "Content-Type": "application/json",
        "Cache-Control": "public, max-age=300, stale-while-revalidate=600",
      },
    });
  } catch (error) {
    console.error("[country-risk] Error consultando country_risk_master:", error);
    return Response.json(
      { error: error instanceof Error ? error.message : "Error interno consultando country-risk." },
      { status: 500, headers: { "Content-Type": "application/json" } }
    );
  }
}
