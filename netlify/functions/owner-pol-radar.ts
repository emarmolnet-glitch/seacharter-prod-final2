import type { Config } from "@netlify/functions";
import { getPool } from "../../db/index.js";
import { extractOwnerSession } from "./_shared/owner-auth-helper.js";

const headers = {
  "Content-Type": "application/json; charset=utf-8",
  "Cache-Control": "no-store, no-cache, must-revalidate",
  Pragma: "no-cache",
  Expires: "0",
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Headers": "Content-Type, Authorization, x-role, x-user-id, x-organization-id",
  "Access-Control-Allow-Methods": "GET, OPTIONS",
};

export type DispatchReadiness = "PORTAL_OWNER" | "CRM_EMAIL_READY" | "CRM_OWNER_NO_EMAIL" | "UNLINKED";
export type LoadCondition = "BALLAST" | "PARTIAL" | "LADEN" | "UNKNOWN";

export interface PolInfo {
  id?: number | string;
  port_name: string;
  unlocode: string | null;
  country_code: string | null;
  lat: number;
  lon: number;
  berth_draft_m: number | null;
}

export interface RadarVesselItem {
  id: number | string;
  imo_number: string | null;
  mmsi: string | null;
  vessel_name: string;
  vessel_type: string | null;
  dwt: number | null;
  draft_meters: number | null;
  service_speed_knots: number | null;
  speed_knots: number;
  flag: string | null;
  latitude: number;
  longitude: number;
  distance_nm: number;
  ballast_days: number;
  dispatch_readiness: DispatchReadiness;
  status: string | null;
  current_destination: string | null;
  owner_manager: string | null;
  owner_name: string | null;
  owner_company_name: string | null;
  owner_company_id: number | null;
  contact_email: string | null;
  contact_phone: string | null;
  desk_email: string | null;
  fallback_email: string | null;
  phone: string | null;
  whatsapp_phone: string | null;
  contact_person: string | null;
  position_updated_at: string | null;
  source_bucket: "ais_vessels" | "vessels_master";
  current_speed_knots?: number | null;
  navigational_status?: string | null;
  is_anchored?: boolean;
  readiness_label?: string | null;
  current_draught_m?: number | null;
  load_ratio?: number | null;
  load_condition?: LoadCondition;
}

function cleanString(val: unknown): string | null {
  if (val == null) return null;
  const s = String(val).trim();
  return s === "" ? null : s;
}

export function classifyReadiness(row: {
  portal_position_id?: string | null;
  desk_email?: string | null;
  fallback_email?: string | null;
  whatsapp_phone?: string | null;
  mc_company_name?: string | null;
  owner_manager?: string | null;
}): DispatchReadiness {
  if (row.portal_position_id) {
    return "PORTAL_OWNER";
  }

  const hasEmail = Boolean(cleanString(row.desk_email) || cleanString(row.fallback_email));
  const hasWhatsapp = Boolean(cleanString(row.whatsapp_phone));
  if (hasEmail || hasWhatsapp) {
    return "CRM_EMAIL_READY";
  }

  const company = cleanString(row.mc_company_name);
  const manager = cleanString(row.owner_manager);
  const invalidManagers = ["N/A", "UNKNOWN", "NONE", "S/D", "SD", "0", "-", "?"];
  const validManager = manager && !invalidManagers.includes(manager.toUpperCase());

  if (company || validManager) {
    return "CRM_OWNER_NO_EMAIL";
  }

  return "UNLINKED";
}

export async function queryPolRadar(params: {
  pol?: string | null;
  port?: string | null;
  polUnlocode?: string | null;
  polName?: string | null;
  lat?: number | null;
  polLat?: number | null;
  lon?: number | null;
  polLon?: number | null;
  radiusNm?: number;
  radius?: number;
  minDwt?: number | null;
  maxDwt?: number | null;
  maxDraft?: number | null;
  vesselType?: string | null;
  limit?: number;
  onlyBallast?: boolean;
  onlyAnchored?: boolean;
  poolOverride?: any;
}) {
  const pool = params.poolOverride || getPool();

  const radiusNm = Math.min(1500, Math.max(1, Number(params.radiusNm ?? params.radius) || 350));
  const limit = Math.min(150, Math.max(1, Number(params.limit) || 60));

  let pol: PolInfo | null = null;
  const rawPol = cleanString(params.pol || params.port || params.polUnlocode || params.polName);

  if (rawPol) {
    const portRes = await pool.query(
      `
      SELECT id, unlocode, port_name, country_code, lat, lon, berth_draft_m
      FROM ports_master
      WHERE UPPER(TRIM(unlocode)) = UPPER(TRIM($1))
         OR UPPER(TRIM(port_name)) = UPPER(TRIM($1))
         OR port_name ILIKE $2
      ORDER BY (CASE WHEN UPPER(TRIM(unlocode)) = UPPER(TRIM($1)) THEN 0 WHEN UPPER(TRIM(port_name)) = UPPER(TRIM($1)) THEN 1 ELSE 2 END), id ASC
      LIMIT 1;
      `,
      [rawPol, `%${rawPol}%`]
    );

    if (portRes.rows.length > 0) {
      const r = portRes.rows[0];
      pol = {
        id: r.id,
        port_name: r.port_name,
        unlocode: cleanString(r.unlocode),
        country_code: cleanString(r.country_code),
        lat: Number(r.lat),
        lon: Number(r.lon),
        berth_draft_m: r.berth_draft_m != null ? Number(r.berth_draft_m) : null,
      };
    }
  }

  const effectiveLat = params.lat != null ? params.lat : params.polLat;
  const effectiveLon = params.lon != null ? params.lon : params.polLon;

  if (!pol && effectiveLat != null && effectiveLon != null && !isNaN(Number(effectiveLat)) && !isNaN(Number(effectiveLon))) {
    pol = {
      port_name: rawPol || "Coordenadas POL",
      unlocode: null,
      country_code: null,
      lat: Number(effectiveLat),
      lon: Number(effectiveLon),
      berth_draft_m: null,
    };
  }

  if (!pol) {
    return {
      success: false,
      status: 404,
      error: "Puerto de origen (POL) no encontrado o coordenadas no suministradas.",
    };
  }

  const polLat = pol.lat;
  const polLon = pol.lon;

  // Bounding box approximation (1 deg lat ~ 60 nm)
  const deltaLat = (radiusNm / 60.0) * 1.15;
  const cosLat = Math.max(0.01, Math.cos((polLat * Math.PI) / 180));
  const deltaLon = Math.min(180, (radiusNm / (60.0 * cosLat)) * 1.15);

  const minLat = polLat - deltaLat;
  const maxLat = polLat + deltaLat;
  const minLon = polLon - deltaLon;
  const maxLon = polLon + deltaLon;

  const sqlParams: any[] = [
    polLat, // $1
    polLon, // $2
    radiusNm, // $3
    minLat, // $4
    maxLat, // $5
    minLon, // $6
    maxLon, // $7
  ];

  let whereExtra = "";

  if (params.minDwt != null && !isNaN(Number(params.minDwt))) {
    sqlParams.push(Number(params.minDwt));
    whereExtra += ` AND vm.dwt >= $${sqlParams.length}`;
  }

  if (params.maxDwt != null && !isNaN(Number(params.maxDwt))) {
    sqlParams.push(Number(params.maxDwt));
    whereExtra += ` AND vm.dwt <= $${sqlParams.length}`;
  }

  if (params.maxDraft != null && !isNaN(Number(params.maxDraft))) {
    sqlParams.push(Number(params.maxDraft));
    whereExtra += ` AND vm.draft_meters <= $${sqlParams.length}`;
  }

  if (params.vesselType && cleanString(params.vesselType)) {
    sqlParams.push(`%${cleanString(params.vesselType)}%`);
    whereExtra += ` AND vm.vessel_type ILIKE $${sqlParams.length}`;
  }

  sqlParams.push(limit);
  const limitParamIndex = sqlParams.length;

  let filterExtra = "";
  if (params.onlyBallast) {
    filterExtra += " AND cv.load_condition = 'BALLAST'";
  }
  if (params.onlyAnchored) {
    filterExtra += " AND cv.is_anchored = true";
  }

  const radarQuery = `
    WITH ais_by_imo AS (
      SELECT DISTINCT ON (imo_number::text)
        imo_number::text AS imo_key,
        latitude,
        longitude,
        speed AS live_speed,
        navigational_status,
        COALESCE(speed, service_speed_knots) AS ais_speed,
        destination,
        draught,
        CASE
          WHEN REGEXP_REPLACE(TRIM(COALESCE(draught, '')), '\\s*m$', '', 'i') ~ '^[0-9]+([.,][0-9]+)?$'
          THEN REPLACE(REGEXP_REPLACE(TRIM(draught), '\\s*m$', '', 'i'), ',', '.')::numeric
          ELSE NULL
        END AS ais_draught_m,
        last_seen_at,
        updated_at
      FROM ais_vessels
      WHERE imo_number IS NOT NULL AND NULLIF(TRIM(imo_number::text), '') IS NOT NULL
      ORDER BY imo_number::text, last_seen_at DESC NULLS LAST, updated_at DESC NULLS LAST
    ),
    ais_by_mmsi AS (
      SELECT DISTINCT ON (mmsi::text)
        mmsi::text AS mmsi_key,
        latitude,
        longitude,
        speed AS live_speed,
        navigational_status,
        COALESCE(speed, service_speed_knots) AS ais_speed,
        destination,
        draught,
        CASE
          WHEN REGEXP_REPLACE(TRIM(COALESCE(draught, '')), '\\s*m$', '', 'i') ~ '^[0-9]+([.,][0-9]+)?$'
          THEN REPLACE(REGEXP_REPLACE(TRIM(draught), '\\s*m$', '', 'i'), ',', '.')::numeric
          ELSE NULL
        END AS ais_draught_m,
        last_seen_at,
        updated_at
      FROM ais_vessels
      WHERE mmsi IS NOT NULL AND NULLIF(TRIM(mmsi::text), '') IS NOT NULL
      ORDER BY mmsi::text, last_seen_at DESC NULLS LAST, updated_at DESC NULLS LAST
    ),
    portal_positions AS (
      SELECT DISTINCT ON (ovp.imo_number::text)
        ovp.imo_number::text AS imo_key,
        ovp.id AS portal_position_id,
        org.name AS portal_org_name
      FROM owner_vessel_positions ovp
      LEFT JOIN organizations org ON org.id = ovp.organization_id
      WHERE ovp.imo_number IS NOT NULL AND NULLIF(TRIM(ovp.imo_number::text), '') IS NOT NULL
        AND ovp.organization_id::text <> '821aee12-9e1b-4f12-a123-55f04ce8e999'
      ORDER BY ovp.imo_number::text, ovp.updated_at DESC NULLS LAST, ovp.id DESC
    ),
    candidate_vessels AS (
      SELECT
        vm.id,
        CASE
          WHEN vm.imo_number IS NOT NULL AND NULLIF(TRIM(vm.imo_number::text), '') IS NOT NULL
          THEN CAST(vm.imo_number AS text)
          ELSE NULL
        END AS imo_number,
        CASE
          WHEN vm.mmsi IS NOT NULL AND NULLIF(TRIM(vm.mmsi::text), '') IS NOT NULL
          THEN CAST(vm.mmsi AS text)
          ELSE NULL
        END AS mmsi,
        vm.vessel_name,
        vm.vessel_type,
        vm.dwt,
        vm.draft_meters,
        vm.service_speed_knots,
        COALESCE(avi.live_speed, avm.live_speed) AS current_speed_knots,
        COALESCE(avi.navigational_status, avm.navigational_status) AS navigational_status,
        (
          COALESCE(avi.navigational_status, avm.navigational_status) = '1'
          OR COALESCE(avi.navigational_status, avm.navigational_status) ~* '(ANCHOR|FONDEAD|AT ANCHOR)'
          OR (
            COALESCE(avi.live_speed, avm.live_speed) IS NOT NULL
            AND COALESCE(avi.live_speed, avm.live_speed) <= 0.5
            AND COALESCE(avi.destination, avm.destination, vm.current_destination, '') ~* '(ANCH|FONDEAD|ROAD)'
          )
        ) AS is_anchored,
        COALESCE(avi.ais_speed, avm.ais_speed) AS ais_speed_knots,
        vm.flag,
        vm.owner_manager,
        vm.owner_company_id,
        vm.status,
        vm.current_destination AS vm_current_destination,
        COALESCE(avi.destination, avm.destination) AS ais_destination,
        COALESCE(avi.updated_at, avi.last_seen_at, avm.updated_at, avm.last_seen_at, vm.fecha_ultima_actualizacion, vm.updated_at, vm.detected_at) AS position_updated_at,
        CASE
          WHEN (
            avi.latitude IS NOT NULL AND avi.longitude IS NOT NULL
            AND avi.latitude <> 0 AND avi.longitude <> 0
            AND COALESCE(avi.last_seen_at, avi.updated_at) >= (NOW() - INTERVAL '7 days')
          )
          THEN avi.latitude
          WHEN (
            avm.latitude IS NOT NULL AND avm.longitude IS NOT NULL
            AND avm.latitude <> 0 AND avm.longitude <> 0
            AND COALESCE(avm.last_seen_at, avm.updated_at) >= (NOW() - INTERVAL '7 days')
          )
          THEN avm.latitude
          ELSE vm.latitude
        END AS eff_latitude,
        CASE
          WHEN (
            avi.latitude IS NOT NULL AND avi.longitude IS NOT NULL
            AND avi.latitude <> 0 AND avi.longitude <> 0
            AND COALESCE(avi.last_seen_at, avi.updated_at) >= (NOW() - INTERVAL '7 days')
          )
          THEN avi.longitude
          WHEN (
            avm.latitude IS NOT NULL AND avm.longitude IS NOT NULL
            AND avm.latitude <> 0 AND avm.longitude <> 0
            AND COALESCE(avm.last_seen_at, avm.updated_at) >= (NOW() - INTERVAL '7 days')
          )
          THEN avm.longitude
          ELSE vm.longitude
        END AS eff_longitude,
        CASE
          WHEN (
            avi.latitude IS NOT NULL AND avi.longitude IS NOT NULL
            AND avi.latitude <> 0 AND avi.longitude <> 0
            AND COALESCE(avi.last_seen_at, avi.updated_at) >= (NOW() - INTERVAL '7 days')
          )
          THEN 'ais_vessels'
          WHEN (
            avm.latitude IS NOT NULL AND avm.longitude IS NOT NULL
            AND avm.latitude <> 0 AND avm.longitude <> 0
            AND COALESCE(avm.last_seen_at, avm.updated_at) >= (NOW() - INTERVAL '7 days')
          )
          THEN 'ais_vessels'
          ELSE 'vessels_master'
        END AS source_bucket,
        mc.company_name AS mc_company_name,
        mc.desk_email,
        mc.fallback_email,
        mc.phone,
        mc.whatsapp_phone,
        mc.contact_person,
        pp.portal_position_id,
        pp.portal_org_name,
        COALESCE(avi.ais_draught_m, avm.ais_draught_m) AS raw_ais_draught_m,
        CASE
          WHEN (
            COALESCE(avi.ais_draught_m, avm.ais_draught_m) IS NOT NULL
            AND COALESCE(avi.ais_draught_m, avm.ais_draught_m) > 0.5
            AND COALESCE(avi.ais_draught_m, avm.ais_draught_m) <= 35
            AND vm.draft_meters IS NOT NULL
            AND vm.draft_meters > 1.0
          )
          THEN (
            CASE
              WHEN (COALESCE(avi.ais_draught_m, avm.ais_draught_m) / vm.draft_meters) <= 0.73 THEN 'BALLAST'
              WHEN (COALESCE(avi.ais_draught_m, avm.ais_draught_m) / vm.draft_meters) < 0.85 THEN 'PARTIAL'
              WHEN (COALESCE(avi.ais_draught_m, avm.ais_draught_m) / vm.draft_meters) <= 1.25 THEN 'LADEN'
              ELSE 'UNKNOWN'
            END
          )
          ELSE 'UNKNOWN'
        END AS load_condition
      FROM vessels_master vm
      LEFT JOIN ais_by_imo avi ON (
        vm.imo_number IS NOT NULL
        AND NULLIF(TRIM(vm.imo_number::text), '') IS NOT NULL
        AND avi.imo_key = vm.imo_number::text
      )
      LEFT JOIN ais_by_mmsi avm ON (
        vm.mmsi IS NOT NULL
        AND NULLIF(TRIM(vm.mmsi::text), '') IS NOT NULL
        AND avm.mmsi_key = vm.mmsi::text
      )
      LEFT JOIN maritime_companies mc ON mc.id = vm.owner_company_id
      LEFT JOIN portal_positions pp ON (
        vm.imo_number IS NOT NULL
        AND NULLIF(TRIM(vm.imo_number::text), '') IS NOT NULL
        AND pp.imo_key = vm.imo_number::text
      )
      WHERE UPPER(TRIM(COALESCE(vm.status, ''))) NOT IN ('DISCARDED', 'REJECTED')
        ${whereExtra}
    ),
    filtered_coords AS (
      SELECT
        cv.*,
        (
          6371.0 / 1.852 * 2.0 * ASIN(
            LEAST(1.0, SQRT(
              POWER(SIN(RADIANS(eff_latitude - $1) / 2.0), 2) +
              COS(RADIANS($1)) * COS(RADIANS(eff_latitude)) *
              POWER(SIN(RADIANS(eff_longitude - $2) / 2.0), 2)
            ))
          )
        ) AS distance_nm
      FROM candidate_vessels cv
      WHERE eff_latitude IS NOT NULL
        AND eff_longitude IS NOT NULL
        AND (eff_latitude <> 0 OR eff_longitude <> 0)
        AND eff_latitude BETWEEN $4 AND $5
        AND eff_longitude BETWEEN $6 AND $7
        ${filterExtra}
    )
    SELECT *
    FROM filtered_coords
    WHERE distance_nm <= $3
    ORDER BY distance_nm ASC
    LIMIT $${limitParamIndex};
  `;

  const queryResult = await pool.query(radarQuery, sqlParams);

  let portalOwnerCount = 0;
  let crmEmailReadyCount = 0;
  let crmOwnerNoEmailCount = 0;
  let unlinkedCount = 0;
  let ballastCount = 0;
  let anchoredCount = 0;

  const vessels: RadarVesselItem[] = queryResult.rows.map((row: any) => {
    const readiness = classifyReadiness(row);

    if (readiness === "PORTAL_OWNER") portalOwnerCount++;
    else if (readiness === "CRM_EMAIL_READY") crmEmailReadyCount++;
    else if (readiness === "CRM_OWNER_NO_EMAIL") crmOwnerNoEmailCount++;
    else unlinkedCount++;

    const distNm = Number(Number(row.distance_nm).toFixed(1));
    const rawSpeed = Number(row.service_speed_knots || row.ais_speed_knots);
    const speed = rawSpeed > 1 ? rawSpeed : 11.5;
    const ballastDays = Number((distNm / (speed * 24.0)).toFixed(2));

    const ownerName =
      cleanString(row.portal_org_name) ||
      cleanString(row.mc_company_name) ||
      cleanString(row.owner_manager) ||
      null;

    const deskEmail = cleanString(row.desk_email);
    const fallbackEmail = cleanString(row.fallback_email);
    const contactEmail = deskEmail || fallbackEmail || null;

    const phone = cleanString(row.phone);
    const whatsappPhone = cleanString(row.whatsapp_phone);
    const contactPhone = phone || whatsappPhone || null;

    const imo = row.imo_number != null && cleanString(String(row.imo_number)) ? String(row.imo_number).trim() : null;
    const mmsi = row.mmsi != null && cleanString(String(row.mmsi)) ? String(row.mmsi).trim() : null;

    const vesselName = row.vessel_name
      ? row.vessel_name
      : (imo ? `Buque IMO ${imo}` : (mmsi ? `Buque MMSI ${mmsi}` : `Buque ID ${row.id}`));

    const posUpdate = row.position_updated_at || null;

    // Load condition & AIS draught parsing
    let currentDraughtM: number | null = null;
    if (row.raw_ais_draught_m != null) {
      const d = Number(row.raw_ais_draught_m);
      if (!isNaN(d) && d > 0.5 && d <= 35) {
        currentDraughtM = Number(d.toFixed(1));
      }
    }

    const maxDraft = row.draft_meters != null ? Number(row.draft_meters) : null;
    let loadRatio: number | null = null;
    let loadCondition: LoadCondition = (row.load_condition as LoadCondition) || "UNKNOWN";

    if (currentDraughtM != null && maxDraft != null && maxDraft > 1.0) {
      const ratio = currentDraughtM / maxDraft;
      loadRatio = Number(ratio.toFixed(2));
      if (ratio <= 0.73) {
        loadCondition = "BALLAST";
      } else if (ratio > 0.73 && ratio < 0.85) {
        loadCondition = "PARTIAL";
      } else if (ratio >= 0.85 && ratio <= 1.25) {
        loadCondition = "LADEN";
      } else {
        loadCondition = "UNKNOWN";
      }
    } else {
      loadCondition = "UNKNOWN";
    }

    if (loadCondition === "BALLAST") ballastCount++;
    if (Boolean(row.is_anchored)) anchoredCount++;

    return {
      id: row.id,
      imo_number: imo,
      mmsi,
      vessel_name: vesselName,
      vessel_type: cleanString(row.vessel_type),
      dwt: row.dwt != null ? Math.round(Number(row.dwt)) : null,
      draft_meters: row.draft_meters != null ? Number(Number(row.draft_meters).toFixed(1)) : null,
      service_speed_knots: row.service_speed_knots != null ? Number(Number(row.service_speed_knots).toFixed(1)) : null,
      speed_knots: Number(speed.toFixed(1)),
      status: cleanString(row.status),
      current_destination: cleanString(row.ais_destination) || cleanString(row.vm_current_destination) || null,
      current_speed_knots: row.current_speed_knots != null ? Number(Number(row.current_speed_knots).toFixed(1)) : null,
      navigational_status: cleanString(row.navigational_status),
      is_anchored: Boolean(row.is_anchored),
      flag: cleanString(row.flag),
      latitude: Number(Number(row.eff_latitude).toFixed(4)),
      longitude: Number(Number(row.eff_longitude).toFixed(4)),
      distance_nm: distNm,
      ballast_days: ballastDays,
      dispatch_readiness: readiness,
      owner_manager: cleanString(row.owner_manager),
      owner_name: ownerName,
      owner_company_name: ownerName,
      owner_company_id: row.owner_company_id != null ? Number(row.owner_company_id) : null,
      contact_email: contactEmail,
      contact_phone: contactPhone,
      desk_email: deskEmail,
      fallback_email: fallbackEmail,
      phone,
      whatsapp_phone: whatsappPhone,
      contact_person: cleanString(row.contact_person),
      position_updated_at: posUpdate ? new Date(posUpdate).toISOString() : null,
      source_bucket: row.source_bucket === "ais_vessels" ? "ais_vessels" : "vessels_master",
      current_draught_m: currentDraughtM,
      load_ratio: loadRatio,
      load_condition: loadCondition,
    };
  });

  return {
    success: true,
    status: 200,
    pol,
    summary: {
      totalCandidates: vessels.length,
      portalOwnerCount,
      crmEmailReadyCount,
      crmOwnerNoEmailCount,
      unlinkedCount,
      ballastCount,
      anchoredCount,
      total_candidates: vessels.length,
      portal_owner_count: portalOwnerCount,
      crm_email_ready_count: crmEmailReadyCount,
      crm_owner_no_email_count: crmOwnerNoEmailCount,
      unlinked_count: unlinkedCount,
      ballast_count: ballastCount,
      anchored_count: anchoredCount,
    },
    vessels,
  };
}

export default async (req: Request) => {
  if (req.method === "OPTIONS") {
    return new Response(null, { status: 204, headers });
  }

  if (req.method !== "GET") {
    return new Response(JSON.stringify({ success: false, error: "Method not allowed" }), {
      status: 405,
      headers,
    });
  }

  const url = new URL(req.url);
  const pool = getPool();

  try {
    // Explicit credential validation: Bearer token, session cookie, or x-user-id
    const authHeader = req.headers.get("authorization") || req.headers.get("Authorization") || "";
    const bearerToken = authHeader.toLowerCase().startsWith("bearer ") ? authHeader.slice(7).trim() : "";
    const xUserId = req.headers.get("x-user-id")?.trim() || "";

    const cookieHeader = req.headers.get("cookie") || "";
    let cookieUserId = "";
    if (cookieHeader) {
      const match = cookieHeader.match(/(?:^|;\s*)(?:seacharter_user_id|owner_user_id)=([^;]+)/i);
      if (match) {
        cookieUserId = decodeURIComponent(match[1].trim());
      }
    }

    const explicitCredential = bearerToken || xUserId || cookieUserId;
    if (!explicitCredential) {
      return new Response(
        JSON.stringify({ success: false, error: "Autenticación requerida." }),
        { status: 401, headers }
      );
    }

    const session = await extractOwnerSession(req);
    if (!session) {
      return new Response(
        JSON.stringify({ success: false, error: "Autenticación requerida." }),
        { status: 401, headers }
      );
    }

    // Prevent inheriting SUPER_ADMIN or other roles via fallback if credential did not match a real active user
    const matchesCredential =
      (bearerToken && (session.userId === bearerToken || (session.email || "").toLowerCase() === bearerToken.toLowerCase())) ||
      (xUserId && session.userId === xUserId) ||
      (cookieUserId && session.userId === cookieUserId);

    if (!matchesCredential) {
      return new Response(
        JSON.stringify({ success: false, error: "Autenticación requerida." }),
        { status: 401, headers }
      );
    }

    // Mode: Ports query / autocomplete
    const portsQuery = url.searchParams.get("portsQuery") || url.searchParams.get("q");
    const isPortsMode = url.searchParams.get("mode") === "ports" || url.searchParams.has("portsQuery");

    if (isPortsMode) {
      const q = cleanString(portsQuery) || "";
      if (!q) {
        return new Response(JSON.stringify({ success: true, ports: [] }), {
          status: 200,
          headers,
        });
      }

      const portsRes = await pool.query(
        `
        SELECT id, unlocode, port_name, country_code, lat, lon, berth_draft_m
        FROM ports_master
        WHERE port_name ILIKE $1 OR unlocode ILIKE $1
        ORDER BY (CASE WHEN UPPER(TRIM(unlocode)) = UPPER(TRIM($2)) THEN 0 WHEN port_name ILIKE $2 || '%' THEN 1 ELSE 2 END), port_name ASC
        LIMIT 15;
        `,
        [`%${q}%`, q]
      );

      const ports = portsRes.rows.map((r: any) => ({
        id: r.id,
        unlocode: cleanString(r.unlocode),
        port_name: r.port_name,
        country_code: cleanString(r.country_code),
        lat: Number(r.lat),
        lon: Number(r.lon),
        berth_draft_m: r.berth_draft_m != null ? Number(r.berth_draft_m) : null,
      }));

      return new Response(JSON.stringify({ success: true, ports }), {
        status: 200,
        headers,
      });
    }

    // Mode: Radar proximity to POL (Fail-closed role enforcement)
    const role = String(session.role || "").toUpperCase();
    const requestedBlind =
      url.searchParams.get("blind") === "1" ||
      url.searchParams.get("blind") === "true" ||
      url.searchParams.get("view") === "charterer";

    let isBlindMode = false;

    if (role === "SUPER_ADMIN" || role === "ADMIN") {
      isBlindMode = requestedBlind;
    } else if (role === "CHARTERER") {
      const orgRes = await pool.query(
        `SELECT subscription_status, trial_ends_at FROM organizations WHERE id::text = $1 LIMIT 1`,
        [session.organizationId]
      );
      const orgRow = orgRes.rows[0];
      const subStatus = String(orgRow?.subscription_status || session.subscriptionStatus || "").toUpperCase();
      const trialEnds = orgRow?.trial_ends_at || session.trialEndsAt;
      const isTrialValid = subStatus === "TRIAL" && trialEnds && new Date(trialEnds) > new Date();
      const hasValidSub = subStatus === "ACTIVE" || isTrialValid;

      if (!hasValidSub) {
        return new Response(
          JSON.stringify({
            success: false,
            code: "SUBSCRIPTION_REQUIRED",
            error: "Se requiere suscripción activa para consultar el Radar POL.",
          }),
          { status: 403, headers }
        );
      }

      isBlindMode = true;
    } else if (role === "OWNER") {
      return new Response(
        JSON.stringify({
          success: false,
          code: "OWNER_FORBIDDEN",
          error: "El Radar POL no está disponible para cuentas de armador.",
        }),
        { status: 403, headers }
      );
    } else {
      return new Response(
        JSON.stringify({
          success: false,
          code: "FORBIDDEN",
          error: "Acceso no autorizado para este rol.",
        }),
        { status: 403, headers }
      );
    }

    const polParam = url.searchParams.get("pol") || url.searchParams.get("port") || url.searchParams.get("polUnlocode") || url.searchParams.get("polName");
    const latParam = url.searchParams.get("lat") || url.searchParams.get("polLat");
    const lonParam = url.searchParams.get("lon") || url.searchParams.get("polLon");
    const radiusNmParam = url.searchParams.get("radiusNm") || url.searchParams.get("radius");
    const minDwtParam = url.searchParams.get("minDwt");
    const maxDwtParam = url.searchParams.get("maxDwt");
    const maxDraftParam = url.searchParams.get("maxDraft");
    const vesselTypeParam = url.searchParams.get("vesselType");
    const limitParam = url.searchParams.get("limit");
    const onlyBallastParam = url.searchParams.get("onlyBallast") === "1" || url.searchParams.get("onlyBallast") === "true";
    const onlyAnchoredParam = url.searchParams.get("onlyAnchored") === "1" || url.searchParams.get("onlyAnchored") === "true";

    const result = await queryPolRadar({
      pol: polParam,
      lat: latParam != null ? parseFloat(latParam) : null,
      lon: lonParam != null ? parseFloat(lonParam) : null,
      radiusNm: radiusNmParam != null ? parseFloat(radiusNmParam) : 350,
      minDwt: minDwtParam != null ? parseFloat(minDwtParam) : null,
      maxDwt: maxDwtParam != null ? parseFloat(maxDwtParam) : null,
      maxDraft: maxDraftParam != null ? parseFloat(maxDraftParam) : null,
      vesselType: vesselTypeParam,
      limit: limitParam != null ? parseInt(limitParam, 10) : 60,
      onlyBallast: onlyBallastParam,
      onlyAnchored: onlyAnchoredParam,
    });

    if (result.success && isBlindMode && Array.isArray(result.vessels)) {
      const getReadinessLabel = (readiness: DispatchReadiness): string => {
        if (readiness === "PORTAL_OWNER") return "Armador en Portal";
        if (readiness === "CRM_EMAIL_READY") return "Red Directa SeaCharter";
        return "Mercado AIS";
      };

      const blindedVessels = result.vessels.map((v: RadarVesselItem, idx: number) => ({
        ...v,
        vessel_name: `Buque Verificado #${idx + 1}`,
        imo_number: null,
        mmsi: null,
        owner_manager: null,
        owner_name: null,
        owner_company_name: null,
        owner_company_id: null,
        contact_email: null,
        contact_phone: null,
        desk_email: null,
        fallback_email: null,
        phone: null,
        whatsapp_phone: null,
        contact_person: null,
        flag: null,
        current_destination: null,
        position_updated_at: null,
        current_draught_m: null,
        load_ratio: null,
        latitude: v.latitude != null ? Math.round(Number(v.latitude) * 20) / 20 : null,
        longitude: v.longitude != null ? Math.round(Number(v.longitude) * 20) / 20 : null,
        readiness_label: getReadinessLabel(v.dispatch_readiness),
      }));

      return new Response(
        JSON.stringify({
          ...result,
          blindMode: true,
          vessels: blindedVessels,
        }),
        {
          status: result.status || 200,
          headers,
        }
      );
    }

    return new Response(
      JSON.stringify({
        ...result,
        blindMode: false,
      }),
      {
        status: result.status || (result.success ? 200 : 400),
        headers,
      }
    );
  } catch (err: any) {
    console.error("[owner-pol-radar] Error processing radar query:", err);
    return new Response(
      JSON.stringify({
        success: false,
        error: "Error interno al consultar el radar de proximidad al POL.",
        details: err?.message || String(err),
      }),
      { status: 500, headers }
    );
  }
};

export const config: Config = {
  path: ["/api/v1/owner/pol-radar", "/api/v1/owner/pol-radar/*"],
};
