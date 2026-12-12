import type { Config } from "@netlify/functions";
import { getPool } from "../../db/index.js";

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
  latitude: number;
  longitude: number;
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
      SELECT DISTINCT ON (COALESCE(NULLIF(imo_number, ''), UPPER(vessel_name)))
        imo_number,
        vessel_name,
        latitude::float8 AS latitude,
        longitude::float8 AS longitude
      FROM (
        SELECT imo_number, vessel_name, latitude, longitude FROM ais_vessels
        WHERE latitude IS NOT NULL AND longitude IS NOT NULL
        UNION ALL
        SELECT imo_number::text, vessel_name, latitude, longitude FROM vessels_master
        WHERE latitude IS NOT NULL AND longitude IS NOT NULL
      ) combined
      WHERE (imo_number = ANY($1) OR UPPER(vessel_name) = ANY($2))
      ORDER BY COALESCE(NULLIF(imo_number, ''), UPPER(vessel_name))
      `,
      [cleanImos, cleanNames]
    );

    for (const row of result.rows) {
      if (row.latitude != null && row.longitude != null) {
        const numLat = Number(row.latitude);
        const numLon = Number(row.longitude);
        if (Number.isFinite(numLat) && Number.isFinite(numLon)) {
          const match: CoordinateMatch = {
            imo_number: row.imo_number ? String(row.imo_number).trim() : null,
            vessel_name: row.vessel_name ? String(row.vessel_name).trim() : null,
            latitude: numLat,
            longitude: numLon,
          };
          if (match.imo_number) {
            coordMap.set(`imo_${match.imo_number}`, match);
          }
          if (match.vessel_name) {
            coordMap.set(`name_${match.vessel_name.toUpperCase()}`, match);
          }
        }
      }
    }
  } catch (err) {
    console.warn("[broker-match] Warning looking up vessel coordinates in Neon:", err);
  }

  return coordMap;
}

export default async function handler(request: Request) {
  if (request.method === "OPTIONS") {
    return new Response(null, { status: 204, headers });
  }

  if (request.method !== "GET") {
    return Response.json({ success: false, error: "Method not allowed" }, { status: 405, headers });
  }

  try {
    const requestUrl = new URL(request.url);
    const dataBridgeOrigin =
      process.env.DATA_BRIDGE_PROXY_ORIGIN ||
      process.env.DATA_BRIDGE_API_URL ||
      process.env.VITE_DATA_BRIDGE_API_URL ||
      DEFAULT_DATA_BRIDGE_ORIGIN;

    const targetUrl = new URL("/api/broker-match", dataBridgeOrigin.replace(/\/+$/, "") + "/");
    targetUrl.search = requestUrl.search;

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
      // 1. Enriquecer ais_nearest_vessel con lat y lon
      if (owner?.ais_nearest_vessel) {
        const ais = owner.ais_nearest_vessel;
        const imoKey = ais.imo_number || ais.imo ? `imo_${String(ais.imo_number || ais.imo).trim()}` : null;
        const nameKey = ais.vessel_name || ais.name ? `name_${String(ais.vessel_name || ais.name).trim().toUpperCase()}` : null;
        const coord = (imoKey ? coordMap.get(imoKey) : null) || (nameKey ? coordMap.get(nameKey) : null);

        const rawLat = ais.lat ?? ais.latitude ?? ais.ais_lat ?? ais.last_lat ?? ais.position?.lat ?? coord?.latitude;
        const rawLon = ais.lon ?? ais.lng ?? ais.longitude ?? ais.ais_lon ?? ais.ais_lng ?? ais.last_lon ?? ais.position?.lon ?? coord?.longitude;

        if (rawLat != null && rawLon != null && Number.isFinite(Number(rawLat)) && Number.isFinite(Number(rawLon))) {
          const numLat = Number(Number(rawLat).toFixed(5));
          const numLon = Number(Number(rawLon).toFixed(5));
          ais.lat = numLat;
          ais.lon = numLon;
          ais.latitude = numLat;
          ais.longitude = numLon;
        }
      }

      // 2. Enriquecer sample_vessels con lat y lon cuando tengan señal AIS
      if (Array.isArray(owner?.sample_vessels)) {
        for (const sv of owner.sample_vessels) {
          const imoKey = sv.imo || sv.imo_number ? `imo_${String(sv.imo || sv.imo_number).trim()}` : null;
          const nameKey = sv.name || sv.vessel_name ? `name_${String(sv.name || sv.vessel_name).trim().toUpperCase()}` : null;
          const coord = (imoKey ? coordMap.get(imoKey) : null) || (nameKey ? coordMap.get(nameKey) : null);

          const rawLat = sv.lat ?? sv.latitude ?? sv.ais_lat ?? sv.last_lat ?? sv.position?.lat ?? coord?.latitude;
          const rawLon = sv.lon ?? sv.lng ?? sv.longitude ?? sv.ais_lon ?? sv.ais_lng ?? sv.last_lon ?? sv.position?.lon ?? coord?.longitude;

          if (rawLat != null && rawLon != null && Number.isFinite(Number(rawLat)) && Number.isFinite(Number(rawLon))) {
            const numLat = Number(Number(rawLat).toFixed(5));
            const numLon = Number(Number(rawLon).toFixed(5));
            sv.lat = numLat;
            sv.lon = numLon;
            sv.latitude = numLat;
            sv.longitude = numLon;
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

export const config: Config = {
  path: ["/api/broker-match", "/api/broker-match/*"],
};
