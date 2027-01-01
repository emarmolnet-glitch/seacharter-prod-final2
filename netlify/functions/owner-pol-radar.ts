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

export interface BlindSpecs {
  loa_approx_m: number | null;
  beam_approx_m: number | null;
  draft_max_m: number | null;
  current_draught_m: number | null;
  geared: boolean | null;
  gear_summary: string | null;
  holds_count: number | null;
  hatches_count: number | null;
  grain_cbm_approx: number | null;
  bale_cbm_approx: number | null;
  age_bracket: "< 10" | "10-15" | "15-20" | "> 20" | null;
  iacs_classed: boolean | null;
  box_shaped: boolean | null;
}

export interface PolInfo {
  id?: number | string;
  port_name: string;
  unlocode: string | null;
  country_code: string | null;
  lat: number;
  lon: number;
  berth_draft_m: number | null;
}

export interface NearbyPortSummary {
  port_name: string;
  country_code: string | null;
  vessel_count: number;
  min_distance_nm: number;
  min_ballast_days: number;
}

export interface RadarVesselItem {
  id: number | string;
  imo_number: string | null;
  mmsi: string | null;
  vessel_name: string;
  vessel_type: string | null;
  dwt: number | null;
  draft_meters: number | null;
  built_year?: number | null;
  loa?: number | null;
  beam?: number | null;
  service_speed_knots: number | null;
  speed_knots: number;
  flag: string | null;
  latitude: number;
  longitude: number;
  distance_nm: number;
  distance_nm_to_pol?: number;
  ballast_days: number;
  estimated_ballast_days?: number;
  search_ring?: 1 | 2 | 3;
  nearest_port_name?: string | null;
  nearest_port_country?: string | null;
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
  blind_specs?: BlindSpecs | null;
}

function cleanString(val: unknown): string | null {
  if (val == null) return null;
  const s = String(val).trim();
  return s === "" ? null : s;
}

export function haversineNm(lat1: number, lon1: number, lat2: number, lon2: number): number {
  const R = 6371.0 / 1.852; // nautical miles
  const dLat = ((lat2 - lat1) * Math.PI) / 180;
  const dLon = ((lon2 - lon1) * Math.PI) / 180;
  const a =
    Math.sin(dLat / 2) * Math.sin(dLat / 2) +
    Math.cos((lat1 * Math.PI) / 180) *
      Math.cos((lat2 * Math.PI) / 180) *
      Math.sin(dLon / 2) *
      Math.sin(dLon / 2);
  const c = 2 * Math.asin(Math.min(1.0, Math.sqrt(a)));
  return R * c;
}

export function computeAgeBracket(yearBuilt: number | string | null | undefined, referenceYear = new Date().getFullYear()): "< 10" | "10-15" | "15-20" | "> 20" | null {
  if (yearBuilt == null) return null;
  const y = Number(yearBuilt);
  if (!Number.isFinite(y) || y < 1850 || y > referenceYear + 2) return null;
  const age = referenceYear - y;
  if (age < 10) return "< 10";
  if (age <= 15) return "10-15";
  if (age <= 20) return "15-20";
  return "> 20";
}

export function isIacsClassed(classSociety: string | null | undefined): boolean | null {
  if (classSociety == null) return null;
  const raw = String(classSociety).trim();
  if (!raw || raw === "-" || /^(n\/?a|unknown|ninguna|desconocida|sin dato)$/i.test(raw)) return null;

  const upper = raw.toUpperCase();
  const acronyms = ["DNV", "DNV-GL", "DNVGL", "GL", "LR", "ABS", "BV", "CLASSNK", "NK", "NKK", "CCS", "KR", "RINA", "IRS", "PRS", "CRS", "RMRS"];
  const tokens = upper.replace(/[^A-Z0-9-]/g, " ").split(/\s+/).filter(Boolean);
  if (tokens.some((t) => acronyms.includes(t))) {
    return true;
  }

  const iacsNamePattern = /\b(DET\s+NORSKE\s+VERITAS|LLOYD'?S?(?:\s+REGISTER)?|AMERICAN\s+BUREAU\s+OF\s+SHIPPING|BUREAU\s+VERITAS|NIPPON\s+KAIJI\s+KYOKAI|CHINA\s+CLASSIFICATION\s+SOCIETY|KOREAN\s+REGISTER(?:\s+OF\s+SHIPPING)?|REGISTRO\s+ITALIANO\s+NAVALE|INDIAN\s+REGISTER\s+OF\s+SHIPPING|POLISH\s+REGISTER\s+OF\s+SHIPPING|CROATIAN\s+REGISTER\s+OF\s+SHIPPING|RUSSIAN\s+MARITIME\s+REGISTER(?:\s+OF\s+SHIPPING)?)\b/i;
  if (iacsNamePattern.test(raw)) {
    return true;
  }

  return false;
}

export function buildGearSpecs(hasGearsVal: any, gearDetailsVal: any): { geared: boolean | null; gear_summary: string | null } {
  let geared: boolean | null = null;
  if (typeof hasGearsVal === "boolean") {
    geared = hasGearsVal;
  } else if (hasGearsVal != null && hasGearsVal !== "") {
    const s = String(hasGearsVal).trim().toLowerCase();
    if (["true", "t", "1", "yes", "si", "geared"].includes(s)) geared = true;
    else if (["false", "f", "0", "no", "gearless"].includes(s)) geared = false;
  }

  const rawDetails = gearDetailsVal != null ? String(gearDetailsVal).trim() : "";

  if (geared === null && rawDetails) {
    if (/gearless/i.test(rawDetails)) {
      geared = false;
    } else if (/crane|derrick|gear|swl/i.test(rawDetails)) {
      geared = true;
    }
  }

  if (geared === false) {
    return { geared: false, gear_summary: "Gearless" };
  }

  if (geared === true) {
    const match = rawDetails.match(/(\d+)\s*[xX*]\s*(\d+(?:[.,]\d+)?)\s*(?:mt|t|tons?|tonnes?)?(?:\s*swl)?/i);
    if (match) {
      const count = match[1];
      const swl = match[2].replace(",", ".");
      return { geared: true, gear_summary: `Geared (${count} x ${swl}t SWL)` };
    }
    const singleSwlMatch = rawDetails.match(/(\d+(?:[.,]\d+)?)\s*(?:mt|t|tons?|tonnes?)\s*swl/i);
    if (singleSwlMatch) {
      const swl = singleSwlMatch[1].replace(",", ".");
      return { geared: true, gear_summary: `Geared (${swl}t SWL)` };
    }
    return { geared: true, gear_summary: "Geared" };
  }

  return { geared: null, gear_summary: null };
}

const vesselsMasterColumnsCache = new WeakMap<object, { cols: Set<string>; cachedAt: number }>();
let fallbackColumnsCache: { cols: Set<string>; cachedAt: number } | null = null;

export async function getVesselsMasterColumns(pool: any): Promise<Set<string>> {
  const now = Date.now();
  if (pool && typeof pool === "object") {
    const cached = vesselsMasterColumnsCache.get(pool);
    if (cached && now - cached.cachedAt < 60_000) {
      return cached.cols;
    }
  } else if (fallbackColumnsCache && now - fallbackColumnsCache.cachedAt < 60_000) {
    return fallbackColumnsCache.cols;
  }

  try {
    const res = await pool.query(
      `SELECT column_name FROM information_schema.columns WHERE LOWER(table_name) = 'vessels_master'`
    );
    const cols = new Set<string>(res.rows.map((r: any) => String(r.column_name).toLowerCase()));
    if (pool && typeof pool === "object") {
      vesselsMasterColumnsCache.set(pool, { cols, cachedAt: now });
    } else {
      fallbackColumnsCache = { cols, cachedAt: now };
    }
    return cols;
  } catch (err) {
    return new Set<string>();
  }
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
  autoExpand?: boolean;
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

  const cols = await getVesselsMasterColumns(pool);

  const pickCol = (candidates: string[], alias: string) => {
    for (const c of candidates) {
      if (cols.has(c.toLowerCase())) {
        return `vm."${c}" AS "${alias}"`;
      }
    }
    return `NULL AS "${alias}"`;
  };

  const sqlLoa = pickCol(["loa_meters", "loa", "length_overall"], "spec_loa");
  const sqlBeam = pickCol(["beam_meters", "beam", "breadth"], "spec_beam");
  const sqlYearBuilt = pickCol(["year_built", "built_year"], "spec_year_built");
  const sqlHasGears = pickCol(["has_gears", "geared"], "spec_has_gears");
  const sqlGearDetails = pickCol(["gear_details", "cranes_swl", "cranes", "deck_cranes"], "spec_gear_details");
  const sqlHolds = pickCol(["holds_count", "holds"], "spec_holds");
  const sqlHatches = pickCol(["hatches_count", "hatches"], "spec_hatches");
  const sqlGrain = pickCol(["grain_capacity", "grain_cbm"], "spec_grain");
  const sqlBale = pickCol(["bale_capacity", "bale_cbm"], "spec_bale");
  const sqlClass = pickCol(["classification_society", "class_society", "class"], "spec_class");
  const sqlBoxShaped = pickCol(["box_shaped"], "spec_box_shaped");
  const sqlSourcePayload = pickCol(["source_payload"], "spec_source_payload");
  const sqlOwnerCompanyId = cols.has("owner_company_id") ? `vm.owner_company_id` : `NULL::integer AS owner_company_id`;
  const sqlSpeed = cols.has("service_speed_knots") ? `vm.service_speed_knots` : `NULL::numeric AS service_speed_knots`;
  const sqlDest = cols.has("current_destination") ? `vm.current_destination AS vm_current_destination` : `NULL::text AS vm_current_destination`;
  const sqlDestRef = cols.has("current_destination") ? "vm.current_destination" : "NULL";
  const sqlOwnerManager = cols.has("owner_manager") ? `vm.owner_manager` : `NULL::text AS owner_manager`;
  const sqlMcJoin = cols.has("owner_company_id") ? `LEFT JOIN maritime_companies mc ON mc.id = vm.owner_company_id` : `LEFT JOIN maritime_companies mc ON false`;

  const posUpdatedCols = [
    "avi.updated_at",
    "avi.last_seen_at",
    "avm.updated_at",
    "avm.last_seen_at",
    cols.has("fecha_ultima_actualizacion") ? "vm.fecha_ultima_actualizacion" : null,
    cols.has("updated_at") ? "vm.updated_at" : null,
    cols.has("detected_at") ? "vm.detected_at" : null,
  ].filter(Boolean);
  const sqlPosUpdated = `COALESCE(${posUpdatedCols.join(", ")}) AS position_updated_at`;

  async function executeRadarQueryForRadius(searchRadiusNm: number): Promise<any[]> {
    // Bounding box approximation (1 deg lat ~ 60 nm)
    const deltaLat = (searchRadiusNm / 60.0) * 1.15;
    const cosLat = Math.max(0.01, Math.cos((polLat * Math.PI) / 180));
    const deltaLon = Math.min(180, (searchRadiusNm / (60.0 * cosLat)) * 1.15);

    const minLat = polLat - deltaLat;
    const maxLat = polLat + deltaLat;
    const minLon = polLon - deltaLon;
    const maxLon = polLon + deltaLon;

    const sqlParams: any[] = [
      polLat, // $1
      polLon, // $2
      searchRadiusNm, // $3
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
          ${sqlSpeed},
          COALESCE(avi.live_speed, avm.live_speed) AS current_speed_knots,
          COALESCE(avi.navigational_status, avm.navigational_status) AS navigational_status,
          (
            COALESCE(avi.navigational_status, avm.navigational_status) = '1'
            OR COALESCE(avi.navigational_status, avm.navigational_status) ~* '(ANCHOR|FONDEAD|AT ANCHOR)'
            OR (
              COALESCE(avi.live_speed, avm.live_speed) IS NOT NULL
              AND COALESCE(avi.live_speed, avm.live_speed) <= 0.5
              AND COALESCE(avi.destination, avm.destination, ${sqlDestRef}, '') ~* '(ANCH|FONDEAD|ROAD)'
            )
          ) AS is_anchored,
          COALESCE(avi.ais_speed, avm.ais_speed) AS ais_speed_knots,
          vm.flag,
          ${sqlOwnerManager},
          ${sqlOwnerCompanyId},
          vm.status,
          ${sqlDest},
          ${sqlLoa},
          ${sqlBeam},
          ${sqlYearBuilt},
          ${sqlHasGears},
          ${sqlGearDetails},
          ${sqlHolds},
          ${sqlHatches},
          ${sqlGrain},
          ${sqlBale},
          ${sqlClass},
          ${sqlBoxShaped},
          ${sqlSourcePayload},
          COALESCE(avi.destination, avm.destination) AS ais_destination,
          ${sqlPosUpdated},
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
        ${sqlMcJoin}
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
    return queryResult.rows;
  }

  // Cascading Expansion:
  // Ring 1 (Local / Prompt): 0 - 150 NM
  // Ring 2 (Zone / Corridor): 150 - 350 NM (if Ring 1 < 3 suitable vessels)
  // Ring 3 (Ballast positioning): 350 - 600 NM (if Ring 2 is still empty)
  const autoExpand = params.autoExpand !== false;
  let searchRing: 1 | 2 | 3 = 1;
  let effectiveRadiusNm: number = 150;
  let expandedSearch = false;
  let candidateRows: any[] = [];

  if (!autoExpand) {
    candidateRows = await executeRadarQueryForRadius(radiusNm);
    searchRing = radiusNm <= 150 ? 1 : (radiusNm <= 350 ? 2 : 3);
    effectiveRadiusNm = radiusNm;
    expandedSearch = false;
  } else if (params.radiusNm != null && params.radiusNm < 150) {
    // Strict small radius requested (e.g. 5 NM)
    const tightRows = await executeRadarQueryForRadius(params.radiusNm);
    if (tightRows.length >= 3) {
      candidateRows = tightRows;
      searchRing = 1;
      effectiveRadiusNm = params.radiusNm;
      expandedSearch = false;
    } else {
      const ring1Rows = await executeRadarQueryForRadius(150);
      if (ring1Rows.length >= 3) {
        candidateRows = ring1Rows;
        searchRing = 1;
        effectiveRadiusNm = 150;
        expandedSearch = false;
      } else {
        const ring2Rows = await executeRadarQueryForRadius(350);
        if (ring2Rows.length === 0) {
          const ring3Rows = await executeRadarQueryForRadius(600);
          candidateRows = ring3Rows;
          searchRing = 3;
          effectiveRadiusNm = 600;
          expandedSearch = true;
        } else {
          candidateRows = ring2Rows;
          searchRing = 2;
          effectiveRadiusNm = 350;
          expandedSearch = true;
        }
      }
    }
  } else {
    // Standard Cascading Search:
    // Ring 1 (150 NM)
    const ring1Rows = await executeRadarQueryForRadius(150);
    if (ring1Rows.length >= 3) {
      candidateRows = ring1Rows;
      searchRing = 1;
      effectiveRadiusNm = 150;
      expandedSearch = false;
    } else {
      // Ring 2 (350 NM)
      const ring2Rows = await executeRadarQueryForRadius(350);
      if (ring2Rows.length === 0) {
        // Ring 3 (600 NM)
        const ring3Rows = await executeRadarQueryForRadius(600);
        candidateRows = ring3Rows;
        searchRing = 3;
        effectiveRadiusNm = 600;
        expandedSearch = true;
      } else {
        candidateRows = ring2Rows;
        searchRing = 2;
        effectiveRadiusNm = 350;
        expandedSearch = true;
      }
    }
  }

  // Pre-fetch ports_master for nearest port calculation
  let masterPorts: Array<{ port_name: string; country_code: string | null; lat: number; lon: number }> = [];
  try {
    const portsRes = await pool.query(`
      SELECT unlocode, port_name, country_code, lat, lon
      FROM ports_master
      WHERE lat IS NOT NULL AND lon IS NOT NULL AND (lat <> 0 OR lon <> 0)
    `);
    masterPorts = portsRes.rows.map((r: any) => ({
      port_name: String(r.port_name),
      country_code: cleanString(r.country_code),
      lat: Number(r.lat),
      lon: Number(r.lon),
    }));
  } catch (pErr) {
    console.warn("[owner-pol-radar] Failed to fetch ports_master for nearest port resolution:", pErr);
  }

  let portalOwnerCount = 0;
  let crmEmailReadyCount = 0;
  let crmOwnerNoEmailCount = 0;
  let unlinkedCount = 0;
  let ballastCount = 0;
  let anchoredCount = 0;

  const vessels: RadarVesselItem[] = candidateRows.map((row: any) => {
    const readiness = classifyReadiness(row);

    if (readiness === "PORTAL_OWNER") portalOwnerCount++;
    else if (readiness === "CRM_EMAIL_READY") crmEmailReadyCount++;
    else if (readiness === "CRM_OWNER_NO_EMAIL") crmOwnerNoEmailCount++;
    else unlinkedCount++;

    const distNm = Number(Number(row.distance_nm).toFixed(1));
    const rawServiceSpeed = Number(row.service_speed_knots);
    const speed = (rawServiceSpeed && rawServiceSpeed > 1) ? rawServiceSpeed : 12.0;
    const ballastDays = Number((distNm / (speed * 24.0)).toFixed(2));
    const estimatedBallastDays = Number((distNm / (speed * 24.0)).toFixed(1));

    // Determine individual vessel's search ring
    let vRing: 1 | 2 | 3 = 1;
    if (distNm > 350) {
      vRing = 3;
    } else if (distNm > 150) {
      vRing = 2;
    } else {
      vRing = 1;
    }

    // Nearest port resolution from ports_master
    let nearestPortName: string | null = null;
    let nearestPortCountry: string | null = null;

    const vLat = Number(row.eff_latitude);
    const vLon = Number(row.eff_longitude);

    if (masterPorts.length > 0 && !isNaN(vLat) && !isNaN(vLon)) {
      let minDist = Infinity;
      let closestPort = masterPorts[0];
      for (const p of masterPorts) {
        const d = haversineNm(vLat, vLon, p.lat, p.lon);
        if (d < minDist) {
          minDist = d;
          closestPort = p;
        }
      }
      nearestPortName = closestPort.port_name;
      nearestPortCountry = closestPort.country_code;
    } else {
      nearestPortName = pol.port_name;
      nearestPortCountry = pol.country_code;
    }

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

    let payloadObj: any = null;
    if (row.spec_source_payload) {
      if (typeof row.spec_source_payload === "object") {
        payloadObj = row.spec_source_payload;
      } else if (typeof row.spec_source_payload === "string") {
        try {
          payloadObj = JSON.parse(row.spec_source_payload);
        } catch (_) {}
      }
    }
    const h15 = payloadObj?.h15_technical_sheet || {};

    const rawLoa = row.spec_loa ?? payloadObj?.loa_meters ?? payloadObj?.loa ?? payloadObj?.length_overall ?? h15.loa_meters ?? h15.loa ?? h15.length_overall;
    const rawBeam = row.spec_beam ?? payloadObj?.beam_meters ?? payloadObj?.beam ?? payloadObj?.breadth ?? h15.beam_meters ?? h15.beam ?? h15.breadth;
    const rawYearBuilt = row.spec_year_built ?? payloadObj?.year_built ?? payloadObj?.built_year ?? h15.year_built ?? h15.built_year;
    const rawHasGears = row.spec_has_gears ?? payloadObj?.has_gears ?? payloadObj?.geared ?? h15.has_gears ?? h15.geared;
    const rawGearDetails = row.spec_gear_details ?? payloadObj?.gear_details ?? payloadObj?.cranes_swl ?? payloadObj?.cranes ?? payloadObj?.deck_cranes ?? h15.gear_details ?? h15.cranes_swl ?? h15.cranes ?? h15.deck_cranes;
    const rawHolds = row.spec_holds ?? payloadObj?.holds_count ?? payloadObj?.holds ?? h15.holds_count ?? h15.holds;
    const rawHatches = row.spec_hatches ?? payloadObj?.hatches_count ?? payloadObj?.hatches ?? h15.hatches_count ?? h15.hatches;
    const rawGrain = row.spec_grain ?? payloadObj?.grain_capacity ?? payloadObj?.grain_cbm ?? h15.grain_capacity ?? h15.grain_cbm;
    const rawBale = row.spec_bale ?? payloadObj?.bale_capacity ?? payloadObj?.bale_cbm ?? h15.bale_capacity ?? h15.bale_cbm;
    const rawClassSociety = row.spec_class ?? payloadObj?.classification_society ?? payloadObj?.class_society ?? payloadObj?.class ?? h15.classification_society ?? h15.class_society ?? h15.class;
    const rawBoxShaped = row.spec_box_shaped ?? payloadObj?.box_shaped ?? h15.box_shaped;

    const gearSpecs = buildGearSpecs(rawHasGears, rawGearDetails);

    const blindSpecs: BlindSpecs = {
      loa_approx_m: rawLoa != null && !isNaN(Number(rawLoa)) && Number(rawLoa) > 0 ? Math.round(Number(rawLoa)) : null,
      beam_approx_m: rawBeam != null && !isNaN(Number(rawBeam)) && Number(rawBeam) > 0 ? Math.round(Number(rawBeam)) : null,
      draft_max_m: maxDraft != null && !isNaN(Number(maxDraft)) && Number(maxDraft) > 0 ? Number(Number(maxDraft).toFixed(1)) : null,
      current_draught_m: currentDraughtM != null ? Number(Number(currentDraughtM).toFixed(1)) : null,
      geared: gearSpecs.geared,
      gear_summary: gearSpecs.gear_summary,
      holds_count: rawHolds != null && !isNaN(Number(rawHolds)) && Number(rawHolds) > 0 ? Math.trunc(Number(rawHolds)) : null,
      hatches_count: rawHatches != null && !isNaN(Number(rawHatches)) && Number(rawHatches) > 0 ? Math.trunc(Number(rawHatches)) : null,
      grain_cbm_approx: rawGrain != null && !isNaN(Number(rawGrain)) && Number(rawGrain) > 0 ? Math.round(Number(rawGrain) / 100) * 100 : null,
      bale_cbm_approx: rawBale != null && !isNaN(Number(rawBale)) && Number(rawBale) > 0 ? Math.round(Number(rawBale) / 100) * 100 : null,
      age_bracket: computeAgeBracket(rawYearBuilt),
      iacs_classed: isIacsClassed(rawClassSociety),
      box_shaped: typeof rawBoxShaped === "boolean"
        ? rawBoxShaped
        : (rawBoxShaped != null && /^(true|1|yes|si)$/i.test(String(rawBoxShaped))
            ? true
            : (rawBoxShaped != null && /^(false|0|no)$/i.test(String(rawBoxShaped))
                ? false
                : (/box/i.test(String(row.vessel_type || "")) ? true : null))),
    };

    return {
      id: row.id,
      imo_number: imo,
      mmsi,
      vessel_name: vesselName,
      vessel_type: cleanString(row.vessel_type),
      dwt: row.dwt != null ? Math.round(Number(row.dwt)) : null,
      draft_meters: row.draft_meters != null ? Number(Number(row.draft_meters).toFixed(1)) : null,
      built_year: rawYearBuilt != null && !isNaN(Number(rawYearBuilt)) && Number(rawYearBuilt) > 1900 ? Number(rawYearBuilt) : null,
      loa: rawLoa != null && !isNaN(Number(rawLoa)) && Number(rawLoa) > 0 ? Number(Number(rawLoa).toFixed(1)) : null,
      beam: rawBeam != null && !isNaN(Number(rawBeam)) && Number(rawBeam) > 0 ? Number(Number(rawBeam).toFixed(1)) : null,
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
      distance_nm_to_pol: distNm,
      ballast_days: ballastDays,
      estimated_ballast_days: estimatedBallastDays,
      search_ring: vRing,
      nearest_port_name: nearestPortName,
      nearest_port_country: nearestPortCountry,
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
      blind_specs: blindSpecs,
    };
  });

  const nearbyPortsSummary: NearbyPortSummary[] = [];
  if (expandedSearch) {
    const portMap = new Map<string, NearbyPortSummary>();
    for (const v of vessels) {
      if (!v.nearest_port_name) continue;
      const key = `${v.nearest_port_name}__${v.nearest_port_country || ""}`;
      const existing = portMap.get(key);
      const vDist = v.distance_nm_to_pol ?? v.distance_nm;
      const vDays = v.estimated_ballast_days ?? v.ballast_days;
      if (!existing) {
        portMap.set(key, {
          port_name: v.nearest_port_name,
          country_code: v.nearest_port_country,
          vessel_count: 1,
          min_distance_nm: vDist,
          min_ballast_days: vDays,
        });
      } else {
        existing.vessel_count += 1;
        if (vDist < existing.min_distance_nm) {
          existing.min_distance_nm = vDist;
        }
        if (vDays < existing.min_ballast_days) {
          existing.min_ballast_days = vDays;
        }
      }
    }
    nearbyPortsSummary.push(
      ...Array.from(portMap.values()).sort(
        (a, b) => b.vessel_count - a.vessel_count || a.min_distance_nm - b.min_distance_nm
      )
    );
  }

  return {
    success: true,
    status: 200,
    pol,
    search_ring: searchRing,
    effective_radius_nm: effectiveRadiusNm,
    expanded_search: expandedSearch,
    nearby_ports_summary: nearbyPortsSummary,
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
      search_ring: searchRing,
      effective_radius_nm: effectiveRadiusNm,
      expanded_search: expandedSearch,
      nearby_ports_summary: nearbyPortsSummary,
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
      const match = cookieHeader.match(/(?:^|;\s*)(?:seacharter_user_id|owner_user_id|broker_user_id)=([^;]+)/i);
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
      session.authMode === "signed" ||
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
      isBlindMode = requestedBlind;
    } else if (role === "BROKER") {
      isBlindMode = Boolean(requestedBlind);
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

      const blindedVessels = result.vessels.map((v: RadarVesselItem, idx: number) => {
        const item: any = {
          id: v.id,
          vessel_name: `Buque Candidato #${idx + 1}`,
          vessel_type: v.vessel_type,
          dwt: v.dwt,
          draft_meters: v.draft_meters,
          built_year: v.built_year ?? (v.blind_specs?.age_bracket ? null : null),
          loa: v.loa ?? v.blind_specs?.loa_approx_m ?? null,
          beam: v.beam ?? v.blind_specs?.beam_approx_m ?? null,
          service_speed_knots: v.service_speed_knots,
          speed_knots: v.speed_knots,
          status: v.status,
          current_destination: null,
          current_speed_knots: v.current_speed_knots,
          navigational_status: v.navigational_status,
          is_anchored: v.is_anchored,
          flag: null,
          latitude: v.latitude != null ? Math.round(Number(v.latitude) * 20) / 20 : null,
          longitude: v.longitude != null ? Math.round(Number(v.longitude) * 20) / 20 : null,
          distance_nm: v.distance_nm,
          distance_nm_to_pol: v.distance_nm_to_pol ?? v.distance_nm,
          ballast_days: v.ballast_days,
          estimated_ballast_days: v.estimated_ballast_days ?? v.ballast_days,
          search_ring: v.search_ring,
          nearest_port_name: v.nearest_port_name,
          nearest_port_country: v.nearest_port_country,
          dispatch_readiness: v.dispatch_readiness,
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
          position_updated_at: null,
          source_bucket: v.source_bucket,
          current_draught_m: v.current_draught_m,
          load_ratio: null,
          load_condition: v.load_condition,
          readiness_label: getReadinessLabel(v.dispatch_readiness),
          imo_number: null,
          mmsi: null,
          blind_specs: v.blind_specs || null,
        };
        return item;
      });

      const blindedSummary = result.summary ? {
        ...result.summary,
        portalOwnerCount: undefined,
        portal_owner_count: undefined,
        crmEmailReadyCount: undefined,
        crm_email_ready_count: undefined,
        crmOwnerNoEmailCount: undefined,
        crm_owner_no_email_count: undefined,
      } : result.summary;

      return new Response(
        JSON.stringify({
          ...result,
          blindMode: true,
          summary: blindedSummary,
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
