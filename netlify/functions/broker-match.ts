import type { Config } from "@netlify/functions";
import { getPool } from "../../db/index.js";
import { extractOwnerSession, requireSessionForEndpoint } from "./_shared/owner-auth-helper.js";

const headers = {
  "content-type": "application/json; charset=utf-8",
  "cache-control": "no-store, no-cache, must-revalidate",
  "access-control-allow-origin": "*",
  "access-control-allow-headers": "Content-Type, Authorization, x-api-key",
  "access-control-allow-methods": "GET, OPTIONS",
};

const DEFAULT_DATA_BRIDGE_ORIGIN = "https://calm-shortbread-55bcfc.netlify.app";

interface CoordinateMatch {
  imo_number: string | null;
  vessel_name: string | null;
  latitude: number | null;
  longitude: number | null;
  dwt: number | null;
  gross_tonnage: number | null;
  net_tonnage: number | null;
  loa_meters: number | null;
  beam_meters: number | null;
  draft_meters: number | null;
}

async function lookupVesselCoordinates(
  imos: string[],
  names: string[]
): Promise<Map<string, CoordinateMatch>> {
  const coordMap = new Map<string, CoordinateMatch>();
  const cleanImos = imos.map((i) => String(i).trim()).filter(Boolean);
  const cleanNames = names.map((n) => String(n).trim().toUpperCase()).filter(Boolean);

  if (cleanImos.length === 0 && cleanNames.length === 0) {
    return coordMap;
  }

  try {
    const pool = getPool();
    const result = await pool.query<CoordinateMatch>(
      `
      SELECT
        imo_number,
        vessel_name,
        latitude::float8 AS latitude,
        longitude::float8 AS longitude,
        dwt::float8 AS dwt,
        gross_tonnage::float8 AS gross_tonnage,
        net_tonnage::float8 AS net_tonnage,
        loa_meters::float8 AS loa_meters,
        beam_meters::float8 AS beam_meters,
        draft_meters::float8 AS draft_meters
      FROM (
        SELECT
          imo_number::text,
          vessel_name,
          latitude,
          longitude,
          dwt::float8 AS dwt,
          gross_tonnage::float8 AS gross_tonnage,
          net_tonnage::float8 AS net_tonnage,
          loa_meters::float8 AS loa_meters,
          beam_meters::float8 AS beam_meters,
          NULLIF(regexp_replace(COALESCE(draught, ''), '[^0-9.]', '', 'g'), '')::float8 AS draft_meters
        FROM ais_vessels
        UNION ALL
        SELECT
          COALESCE(imo_number, imo)::text AS imo_number,
          vessel_name,
          latitude,
          longitude,
          dwt::float8 AS dwt,
          gross_tonnage::float8 AS gross_tonnage,
          net_tonnage::float8 AS net_tonnage,
          loa_meters::float8 AS loa_meters,
          beam_meters::float8 AS beam_meters,
          draft_meters::float8 AS draft_meters
        FROM vessels_master
      ) combined
      WHERE (imo_number = ANY($1) OR UPPER(vessel_name) = ANY($2))
      `,
      [cleanImos, cleanNames]
    );

    for (const row of result.rows) {
      const imoKey = row.imo_number ? `imo_${String(row.imo_number).trim()}` : null;
      const nameKey = row.vessel_name ? `name_${String(row.vessel_name).trim().toUpperCase()}` : null;

      const mergeInto = (existing?: CoordinateMatch | null): CoordinateMatch => {
        const base: CoordinateMatch = existing ? { ...existing } : {
          imo_number: row.imo_number ? String(row.imo_number).trim() : null,
          vessel_name: row.vessel_name ? String(row.vessel_name).trim() : null,
          latitude: null,
          longitude: null,
          dwt: null,
          gross_tonnage: null,
          net_tonnage: null,
          loa_meters: null,
          beam_meters: null,
          draft_meters: null,
        };

        if (row.latitude != null && Number.isFinite(Number(row.latitude))) {
          base.latitude = Number(row.latitude);
        }
        if (row.longitude != null && Number.isFinite(Number(row.longitude))) {
          base.longitude = Number(row.longitude);
        }
        if (row.dwt != null && Number.isFinite(Number(row.dwt))) {
          base.dwt = Number(row.dwt);
        }
        if (row.gross_tonnage != null && Number.isFinite(Number(row.gross_tonnage))) {
          base.gross_tonnage = Number(row.gross_tonnage);
        }
        if (row.net_tonnage != null && Number.isFinite(Number(row.net_tonnage))) {
          base.net_tonnage = Number(row.net_tonnage);
        }
        if (row.loa_meters != null && Number.isFinite(Number(row.loa_meters))) {
          base.loa_meters = Number(row.loa_meters);
        }
        if (row.beam_meters != null && Number.isFinite(Number(row.beam_meters))) {
          base.beam_meters = Number(row.beam_meters);
        }
        if (row.draft_meters != null && Number.isFinite(Number(row.draft_meters))) {
          base.draft_meters = Number(row.draft_meters);
        }
        if (row.imo_number && !base.imo_number) {
          base.imo_number = String(row.imo_number).trim();
        }
        if (row.vessel_name && !base.vessel_name) {
          base.vessel_name = String(row.vessel_name).trim();
        }
        return base;
      };

      if (imoKey) {
        coordMap.set(imoKey, mergeInto(coordMap.get(imoKey)));
      }
      if (nameKey) {
        coordMap.set(nameKey, mergeInto(coordMap.get(nameKey)));
      }
    }
  } catch (err) {
    console.warn("[broker-match] Warning looking up vessel coordinates in Neon:", err);
  }

  return coordMap;
}

const STATIC_PORT_COUNTRIES: Record<string, string> = {
  bejaia: "DZ",
  skikda: "DZ",
  algiers: "DZ",
  arzew: "DZ",
  oran: "DZ",
  annaba: "DZ",
  barcelona: "ES",
  valencia: "ES",
  algeciras: "ES",
  bilbao: "ES",
  tarragona: "ES",
  cartagena: "ES",
  castellon: "ES",
  sevilla: "ES",
  huelva: "ES",
  aveiro: "PT",
  lisbon: "PT",
  leixoes: "PT",
  sines: "PT",
  rotterdam: "NL",
  amsterdam: "NL",
  antwerp: "BE",
  gent: "BE",
  hamburg: "DE",
  bremen: "DE",
  monopoli: "IT",
  genoa: "IT",
  livorno: "IT",
  ravenna: "IT",
  trieste: "IT",
  marseille: "FR",
  fos: "FR",
  lehavre: "FR",
  dunkirk: "FR",
  casablanca: "MA",
  tangermed: "MA",
  dakar: "SN",
  douala: "CM",
  lagos: "NG",
  abidjan: "CI",
  tema: "GH",
  constanta: "RO",
  sfax: "TN",
  tampa: "US",
};

async function resolveCountryForPort(portInput: string, explicitCountry = ""): Promise<string> {
  const cleanExp = String(explicitCountry || "").trim().toUpperCase();
  if (/^[A-Z]{2}$/.test(cleanExp)) {
    return cleanExp;
  }

  const cleanPort = String(portInput || "").trim();
  if (!cleanPort) return "";

  // 1. Direct 2-letter country code
  if (/^[A-Za-z]{2}$/.test(cleanPort)) {
    return cleanPort.toUpperCase();
  }

  // 2. Extract country code in parenthesis e.g. "Valencia (ES)", "Skikda (DZ)"
  const parenMatch = cleanPort.match(/\(([A-Za-z]{2})\)/);
  if (parenMatch && parenMatch[1]) {
    return parenMatch[1].toUpperCase();
  }

  // 3. UN/LOCODE detection e.g. "ESVLC", "DZSKI"
  const unlocodeMatch = cleanPort.match(/^([A-Za-z]{2})\s*([A-Za-z0-9]{3})$/);
  if (unlocodeMatch && unlocodeMatch[1]) {
    return unlocodeMatch[1].toUpperCase();
  }

  // 4. Static normalized lookup
  const norm = cleanPort.toLowerCase().normalize("NFD").replace(/[\u0300-\u036f]/g, "").replace(/[^a-z0-9]/g, "");
  if (STATIC_PORT_COUNTRIES[norm]) {
    return STATIC_PORT_COUNTRIES[norm];
  }

  // 5. Neon Database query to ports_master
  try {
    const pool = getPool();
    const res = await pool.query<{ country_code: string }>(
      `SELECT country_code FROM ports_master 
       WHERE UPPER(TRIM(port_name)) = UPPER(TRIM($1)) 
          OR UPPER(TRIM(unlocode)) = UPPER(TRIM($1))
       LIMIT 1;`,
      [cleanPort.replace(/\s*\([A-Za-z]{2}\)$/, "")]
    );
    if (res.rows && res.rows[0]?.country_code) {
      const dbCode = String(res.rows[0].country_code).trim().toUpperCase();
      if (/^[A-Z]{2}$/.test(dbCode)) {
        return dbCode;
      }
    }
  } catch (dbErr) {
    console.warn("[broker-match] Note looking up port country in Neon ports_master:", dbErr);
  }

  return "";
}

export function buildTargetBrokerMatchUrl(
  requestUrl: URL,
  resolvedLoadCountry: string,
  resolvedDischCountry: string,
  dataBridgeOrigin: string = DEFAULT_DATA_BRIDGE_ORIGIN
): URL {
  const polParam =
    requestUrl.searchParams.get("polName") ||
    requestUrl.searchParams.get("pol") ||
    requestUrl.searchParams.get("loadPort") ||
    "";
  const podParam =
    requestUrl.searchParams.get("podName") ||
    requestUrl.searchParams.get("pod") ||
    requestUrl.searchParams.get("dischargePort") ||
    "";
  const scope = (requestUrl.searchParams.get("scope") || "").trim().toLowerCase();
  const manualCountryFilter = requestUrl.searchParams.get("manualCountryFilter") === "true";

  const targetUrl = new URL("/api/broker-match", dataBridgeOrigin.replace(/\/+$/, "") + "/");
  targetUrl.search = requestUrl.search;

  if (polParam) targetUrl.searchParams.set("polName", polParam);
  if (podParam) targetUrl.searchParams.set("podName", podParam);

  if (scope === "owners" && !manualCountryFilter) {
    targetUrl.searchParams.delete("loadCountry");
    targetUrl.searchParams.delete("dischargeCountry");
    targetUrl.searchParams.delete("polCountry");
    targetUrl.searchParams.delete("podCountry");
  } else if (scope === "agents" || manualCountryFilter) {
    if (resolvedLoadCountry) {
      targetUrl.searchParams.set("loadCountry", resolvedLoadCountry);
      targetUrl.searchParams.set("polCountry", resolvedLoadCountry);
    }
    if (resolvedDischCountry) {
      targetUrl.searchParams.set("dischargeCountry", resolvedDischCountry);
      targetUrl.searchParams.set("podCountry", resolvedDischCountry);
    }
  } else {
    targetUrl.searchParams.delete("loadCountry");
    targetUrl.searchParams.delete("dischargeCountry");
    targetUrl.searchParams.delete("polCountry");
    targetUrl.searchParams.delete("podCountry");
  }

  if (targetUrl.searchParams.get("corridor")?.toUpperCase() === "ALL") {
    targetUrl.searchParams.delete("corridor");
  }

  return targetUrl;
}

export default async function handler(request: Request) {
  if (request.method === "OPTIONS") {
    return new Response(null, { status: 204, headers });
  }

  if (request.method !== "GET") {
    return Response.json({ success: false, error: "Method not allowed" }, { status: 405, headers });
  }

  // Multi-tenant check: requires authenticated session; CHARTERER is strictly forbidden
  const auth = await requireSessionForEndpoint(request, {
    allowedRoles: ['BROKER', 'ADMIN', 'SUPER_ADMIN', 'OWNER'],
  });
  if (!auth.ok) {
    return auth.response!;
  }
  if (auth.effectiveRole === "CHARTERER") {
    return Response.json(
      { success: false, error: "Acceso denegado. El rol Fletador (CHARTERER) no tiene acceso al directorio de agentes portuarios (HTTP 403 Forbidden)." },
      { status: 403, headers }
    );
  }

  try {
    const requestUrl = new URL(request.url);

    // Resolve parameter aliases
    const polParam = requestUrl.searchParams.get("polName") || requestUrl.searchParams.get("pol") || requestUrl.searchParams.get("loadPort") || "";
    const podParam = requestUrl.searchParams.get("podName") || requestUrl.searchParams.get("pod") || requestUrl.searchParams.get("dischargePort") || "";
    const loadCountryParam = requestUrl.searchParams.get("loadCountry") || requestUrl.searchParams.get("polCountry") || requestUrl.searchParams.get("pol_country_code") || "";
    const dischCountryParam = requestUrl.searchParams.get("dischargeCountry") || requestUrl.searchParams.get("podCountry") || requestUrl.searchParams.get("pod_country_code") || "";

    const resolvedLoadCountry = await resolveCountryForPort(polParam, loadCountryParam);
    const resolvedDischCountry = await resolveCountryForPort(podParam, dischCountryParam);

    const dataBridgeOrigin =
      process.env.DATA_BRIDGE_PROXY_ORIGIN ||
      process.env.DATA_BRIDGE_API_URL ||
      process.env.VITE_DATA_BRIDGE_API_URL ||
      DEFAULT_DATA_BRIDGE_ORIGIN;

    const targetUrl = buildTargetBrokerMatchUrl(
      requestUrl,
      resolvedLoadCountry,
      resolvedDischCountry,
      dataBridgeOrigin
    );

    const forwardHeaders = new Headers({
      Accept: "application/json",
      "Content-Type": "application/json",
    });

    const apiKey =
      process.env.DATA_BRIDGE_API_KEY ||
      process.env.VITE_DATA_BRIDGE_API_KEY;
    if (apiKey) {
      forwardHeaders.set("x-api-key", apiKey);
    }

    const upstreamResponse = await fetch(targetUrl.toString(), {
      method: "GET",
      headers: forwardHeaders,
      signal: AbortSignal.timeout(12000),
    });

    if (!upstreamResponse.ok) {
      const errorText = await upstreamResponse.text().catch(() => "");
      return new Response(errorText || JSON.stringify({ success: false, error: "DataBridge error" }), {
        status: upstreamResponse.status,
        headers,
      });
    }

    const data = await upstreamResponse.json();

    const imosToLookup = new Set<string>();
    const namesToLookup = new Set<string>();

    const shipownersList = Array.isArray(data?.shipowners) ? data.shipowners : [];

    for (const owner of shipownersList) {
      const ais = owner?.ais_nearest_vessel;
      if (ais) {
        if (ais.imo_number) imosToLookup.add(String(ais.imo_number).trim());
        if (ais.imo) imosToLookup.add(String(ais.imo).trim());
        if (ais.vessel_name) namesToLookup.add(String(ais.vessel_name).trim());
        if (ais.name) namesToLookup.add(String(ais.name).trim());
      }
      if (Array.isArray(owner?.sample_vessels)) {
        for (const sv of owner.sample_vessels) {
          if (sv?.imo) imosToLookup.add(String(sv.imo).trim());
          if (sv?.imo_number) imosToLookup.add(String(sv.imo_number).trim());
          if (sv?.name) namesToLookup.add(String(sv.name).trim());
          if (sv?.vessel_name) namesToLookup.add(String(sv.vessel_name).trim());
        }
      }
    }

    const coordMap = await lookupVesselCoordinates(
      Array.from(imosToLookup),
      Array.from(namesToLookup)
    );

    for (const owner of shipownersList) {
      // Helper para enriquecer buques con dimensiones reales de vessels_master y aliases
      const enrichTargetVessel = (target: any) => {
        if (!target) return;
        const imoKey = target.imo_number || target.imo ? `imo_${String(target.imo_number || target.imo).trim()}` : null;
        const nameKey = target.vessel_name || target.name ? `name_${String(target.vessel_name || target.name).trim().toUpperCase()}` : null;
        const match = (imoKey ? coordMap.get(imoKey) : null) || (nameKey ? coordMap.get(nameKey) : null);

        if (match) {
          if (match.dwt != null && target.dwt == null) target.dwt = match.dwt;
          if (match.gross_tonnage != null) {
            target.gross_tonnage = match.gross_tonnage;
            target.gt = match.gross_tonnage;
          }
          if (match.net_tonnage != null) {
            target.net_tonnage = match.net_tonnage;
            target.nrt = match.net_tonnage;
          }
          if (match.loa_meters != null) {
            target.loa_meters = match.loa_meters;
            target.loa = match.loa_meters;
          }
          if (match.beam_meters != null) {
            target.beam_meters = match.beam_meters;
            target.beam = match.beam_meters;
          }
          if (match.draft_meters != null) {
            target.draft_meters = match.draft_meters;
            target.draft = match.draft_meters;
          }
          if (match.imo_number && !target.imo && !target.imo_number) {
            target.imo = match.imo_number;
            target.imo_number = match.imo_number;
          }
        }

        // Aliases normalizados y coherencia de nombres de columna
        if (target.gross_tonnage != null && target.gt == null) target.gt = target.gross_tonnage;
        if (target.gt != null && target.gross_tonnage == null) target.gross_tonnage = target.gt;
        if (target.net_tonnage != null && target.nrt == null) target.nrt = target.net_tonnage;
        if (target.nrt != null && target.net_tonnage == null) target.net_tonnage = target.nrt;
        if (target.loa_meters != null && target.loa == null) target.loa = target.loa_meters;
        if (target.loa != null && target.loa_meters == null) target.loa_meters = target.loa;
        if (target.beam_meters != null && target.beam == null) target.beam = target.beam_meters;
        if (target.beam != null && target.beam_meters == null) target.beam_meters = target.beam;
        if (target.draft_meters != null && target.draft == null) target.draft = target.draft_meters;
        if (target.draft != null && target.draft_meters == null) target.draft_meters = target.draft;
        if (target.imo_number && !target.imo) target.imo = target.imo_number;
        if (target.imo && !target.imo_number) target.imo_number = target.imo;

        const rawLat = target.lat ?? target.latitude ?? target.ais_lat ?? target.last_lat ?? target.position?.lat ?? match?.latitude;
        const rawLon = target.lon ?? target.lng ?? target.longitude ?? target.ais_lon ?? target.ais_lng ?? target.last_lon ?? target.position?.lon ?? match?.longitude;

        if (rawLat != null && rawLon != null && Number.isFinite(Number(rawLat)) && Number.isFinite(Number(rawLon))) {
          const numLat = Number(Number(rawLat).toFixed(5));
          const numLon = Number(Number(rawLon).toFixed(5));
          target.lat = numLat;
          target.lon = numLon;
          target.latitude = numLat;
          target.longitude = numLon;
        }
      };

      // 1. Enriquecer ais_nearest_vessel con dimensiones y coordenadas
      if (owner?.ais_nearest_vessel) {
        enrichTargetVessel(owner.ais_nearest_vessel);
      }

      // 2. Enriquecer sample_vessels con dimensiones y coordenadas
      if (Array.isArray(owner?.sample_vessels)) {
        for (const sv of owner.sample_vessels) {
          enrichTargetVessel(sv);
          if (sv.lat != null && sv.lon != null) {
            sv.has_ais = true;
          }
        }
      }
    }

    // Mantener sincronizado data.owners con data.shipowners
    if (Array.isArray(data?.owners) && data.owners.length === shipownersList.length) {
      data.owners = shipownersList;
    }

    return Response.json(data, { status: 200, headers });
  } catch (err: any) {
    console.error("[broker-match] Handler error:", err);
    return Response.json(
      { success: false, error: err?.message || "Error procesando matching de armadores" },
      { status: 500, headers }
    );
  }
}
