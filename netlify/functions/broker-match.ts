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
