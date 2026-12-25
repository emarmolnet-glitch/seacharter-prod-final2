import type { Config } from "@netlify/functions";
import type { QueryResultRow } from "pg";
import { getPool } from "../../db/index.js";
import { createResponseCacheHeaders, getOrSetCachedJson } from "./_shared/response-cache.js";
import comparatorHandler from "./vessel-comparator-search.js";

type VesselMasterRow = QueryResultRow & {
  id?: number | string;
  imo_number?: string | number | null;
  vessel_name?: string | null;
  dwt?: number | null;
  mmsi?: string | null;
  vessel_type?: string | null;
  draft_meters?: number | null;
  flag?: string | null;
  eta?: string | null;
  last_port?: string | null;
  current_destination?: string | null;
  year_built?: string | number | null;
  gross_tonnage?: number | null;
  net_tonnage?: number | null;
  loa_meters?: number | null;
  beam_meters?: number | null;
  service_speed_knots?: number | string | null;
  owner_manager?: string | null;
  owner_company_id?: number | null;
  verifier_name?: string | null;
  has_gears?: boolean | null;
  process_status?: string | null;
  status?: string | null;
  validation_status?: string | null;
  audit_status?: string | null;
  audit_source?: string | null;
  fuel_consumption_laden?: string | number | null;
  fuel_consumption_ballast?: string | number | null;
  port_consumption?: string | number | null;
  source_payload?: unknown;
};

function asRecord(value: unknown): Record<string, unknown> {
  return value && typeof value === "object" && !Array.isArray(value)
    ? (value as Record<string, unknown>)
    : {};
}

function cleanString(value: unknown): string {
  return String(value ?? "").trim();
}

function nullableBoolean(value: unknown): boolean | null {
  if (typeof value === "boolean") return value;
  if (typeof value === "number") return value === 1 ? true : value === 0 ? false : null;
  const normalized = cleanString(value).toLowerCase();
  if (["true", "1", "yes", "si", "sí", "y"].includes(normalized)) return true;
  if (["false", "0", "no", "n"].includes(normalized)) return false;
  return null;
}

async function loadFreshDataBridgeVesselSearch(req: Request) {
  if (req.method !== "GET" && req.method !== "POST") {
    return Response.json({ success: false, error: "Method not allowed" }, { status: 405 });
  }

  try {
    let searchTerm = "";
    if (req.method === "GET") {
      const url = new URL(req.url);
      searchTerm = cleanString(
        url.searchParams.get("q") ||
        url.searchParams.get("query") ||
        url.searchParams.get("search") ||
        url.searchParams.get("imo") ||
        url.searchParams.get("imo_number")
      );
    } else {
      const body = await req.json().catch(() => ({}));
      const payload = asRecord(body);
      searchTerm = cleanString(
        payload.q ||
        payload.query ||
        payload.vessel_name ||
        payload.imo_number ||
        payload.imo ||
        payload.search
      );
    }

    const pool = getPool();

    if (!searchTerm || searchTerm.toUpperCase() === "TBN") {
      // Query portfolio vessels from vessels_master for dual-sourcing / bulk loading
      const allQueryResult = await pool.query<VesselMasterRow>(
        `
          SELECT
            imo_number,
            vessel_name,
            dwt,
            mmsi,
            vessel_type,
            draft_meters,
            flag,
            latitude,
            longitude,
            eta,
            last_port,
            current_destination,
            year_built,
            gross_tonnage,
            net_tonnage,
            loa_meters,
            beam_meters,
            service_speed_knots,
            owner_manager,
            has_gears,
            process_status,
            status,
            validation_status,
            audit_status,
            audit_source,
            fuel_consumption_laden,
            fuel_consumption_ballast,
            port_consumption,
            source_payload
          FROM vessels_master
          WHERE (status = 'EN_CARTERA' OR validation_status = 'VALIDADO')
            AND UPPER(COALESCE(status, '')) NOT IN ('PENDING', 'PENDING_AUDIT')
            AND UPPER(COALESCE(audit_status, '')) NOT IN ('PENDING', 'IN_DUE_DILIGENCE', 'REJECTED')
            AND UPPER(COALESCE(process_status, '')) NOT IN ('PENDING_REVIEW', 'DUE_DILIGENCE')
          ORDER BY fecha_ultima_actualizacion DESC NULLS LAST
          LIMIT 1000
        `
      ).catch(() => ({ rows: [] as VesselMasterRow[] }));

      const mappedVessels = (allQueryResult.rows || []).map((row) => {
        const sourcePayload = asRecord(row.source_payload);
        const metadata = asRecord(sourcePayload.MetaData || sourcePayload.metadata);
        const h15 = asRecord(sourcePayload.h15_technical_sheet || sourcePayload.h15TechnicalSheet);
        const hasScrubber = nullableBoolean(sourcePayload.has_scrubber ?? sourcePayload.hasScrubber ?? sourcePayload.scrubber ?? metadata.HasScrubber);
        const rawFuelLaden = row.fuel_consumption_laden
          ?? sourcePayload.fuel_consumption_laden
          ?? (h15.vlsfo_sea_design_mt_day ? `${h15.vlsfo_sea_design_mt_day} MT/día VLSFO${h15.vlsfo_sea_eco_mt_day ? ` (Eco: ${h15.vlsfo_sea_eco_mt_day} MT)` : ''}` : null)
          ?? sourcePayload.cons_sea
          ?? null;
        const rawFuelBallast = row.fuel_consumption_ballast
          ?? sourcePayload.fuel_consumption_ballast
          ?? (h15.vlsfo_sea_ballast_mt_day ? `${h15.vlsfo_sea_ballast_mt_day} MT/día VLSFO` : null)
          ?? sourcePayload.cons_ballast
          ?? null;
        const rawPort = row.port_consumption
          ?? sourcePayload.port_consumption
          ?? sourcePayload.fuel_consumption_port
          ?? (h15.mgo_port_working_mt_day ? `${h15.mgo_port_working_mt_day} MT/día MGO${h15.mgo_port_idle_mt_day ? ` (Idle: ${h15.mgo_port_idle_mt_day} MT)` : ''}` : null)
          ?? sourcePayload.cons_port
          ?? null;

        return {
          vessel_name: row.vessel_name || sourcePayload.vessel_name || metadata.ShipName || 'Buque Data Bridge',
          vesselName: row.vessel_name || sourcePayload.vessel_name || metadata.ShipName || 'Buque Data Bridge',
          imo: row.imo_number || sourcePayload.imo || metadata.IMO || null,
          imo_number: row.imo_number || sourcePayload.imo_number || metadata.IMO || null,
          dwt: row.dwt ?? (sourcePayload.dwt as number | null) ?? (metadata.DWT as number | null) ?? null,
          mmsi: row.mmsi || (sourcePayload.mmsi as string | null) || null,
          vessel_type: row.vessel_type || (sourcePayload.vessel_type as string | null) || null,
          latitude: row.latitude ?? (sourcePayload.latitude as number | null) ?? null,
          longitude: row.longitude ?? (sourcePayload.longitude as number | null) ?? null,
          lat: row.latitude ?? (sourcePayload.latitude as number | null) ?? null,
          lng: row.longitude ?? (sourcePayload.longitude as number | null) ?? null,
          draft: row.draft_meters ?? (sourcePayload.draft as number | null) ?? null,
          flag: row.flag || (sourcePayload.flag as string | null) || (metadata.Flag as string | null) || null,
          gross_tonnage: row.gross_tonnage ?? (sourcePayload.gross_tonnage as number | null) ?? (sourcePayload.gt as number | null) ?? null,
          gt: row.gross_tonnage ?? (sourcePayload.gross_tonnage as number | null) ?? (sourcePayload.gt as number | null) ?? null,
          net_tonnage: row.net_tonnage ?? (sourcePayload.net_tonnage as number | null) ?? (sourcePayload.nt as number | null) ?? null,
      nrt: row.net_tonnage ?? (sourcePayload.net_tonnage as number | null) ?? (sourcePayload.nt as number | null) ?? null,
          loa_meters: row.loa_meters ?? (sourcePayload.loa_meters as number | null) ?? (sourcePayload.loa as number | null) ?? null,
          loa: row.loa_meters ?? (sourcePayload.loa_meters as number | null) ?? (sourcePayload.loa as number | null) ?? null,
          beam_meters: row.beam_meters ?? (sourcePayload.beam_meters as number | null) ?? (sourcePayload.beam as number | null) ?? null,
          beam: row.beam_meters ?? (sourcePayload.beam_meters as number | null) ?? (sourcePayload.beam as number | null) ?? null,
          service_speed_knots: row.service_speed_knots ?? sourcePayload.service_speed_knots ?? h15.service_speed_knots ?? null,
          spd_ballast: row.service_speed_knots ?? sourcePayload.spd_ballast ?? null,
          spd_laden: row.service_speed_knots ?? sourcePayload.spd_laden ?? null,
          fuel_consumption_laden: rawFuelLaden,
          fuel_consumption_ballast: rawFuelBallast,
          port_consumption: rawPort,
          fuel_consumption_port: rawPort ?? sourcePayload.fuel_consumption_port ?? null,
          cons_sea: h15.vlsfo_sea_design_mt_day ?? sourcePayload.cons_sea ?? null,
          cons_port: h15.mgo_port_working_mt_day ?? sourcePayload.cons_port ?? null,
          cons_ballast: h15.vlsfo_sea_ballast_mt_day ?? sourcePayload.cons_ballast ?? null,
          h15_technical_sheet: Object.keys(h15).length > 0 ? h15 : null,
          vlsfo_sea_design_mt_day: h15.vlsfo_sea_design_mt_day ?? null,
          vlsfo_sea_eco_mt_day: h15.vlsfo_sea_eco_mt_day ?? null,
          vlsfo_sea_ballast_mt_day: h15.vlsfo_sea_ballast_mt_day ?? null,
          mgo_port_working_mt_day: h15.mgo_port_working_mt_day ?? null,
          mgo_port_idle_mt_day: h15.mgo_port_idle_mt_day ?? null,
          source_payload: sourcePayload,
          visual_twin_profile: (row as any).visual_twin_profile ?? sourcePayload.visual_twin_profile ?? sourcePayload.visualTwinProfile ?? null,
          has_scrubber: hasScrubber,
          hasScrubber,
          audit_status: row.audit_status || null,
          auditStatus: row.audit_status || null,
          audit_source: row.audit_source || null,
          data_source: 'databridge'
        };
      });

      return Response.json({
        success: true,
        vessel: mappedVessels[0] || null,
        vessels: mappedVessels,
        data: mappedVessels,
        count: mappedVessels.length,
        message: "Flota de Data Bridge cargada con éxito"
      }, { status: 200 });
    }

    // Extract base search name/IMO if parenthesized
    const parenIndex = searchTerm.indexOf("(");
    if (parenIndex !== -1) {
      searchTerm = searchTerm.substring(0, parenIndex).trim();
    }

    // Extract digits for clean IMO check
    const imoDigits = searchTerm.replace(/\D/g, "");

    // Local-first lookup: targeted searches must include freshly saved Due Diligence
    // records even while they are still pending portfolio validation.
    const queryResult = await pool.query<VesselMasterRow>(
      `
        SELECT
          COALESCE(imo_number, imo) AS imo_number,
          COALESCE(imo_number, imo) AS imo,
          vessel_name,
          dwt,
          mmsi,
          vessel_type,
          draft_meters,
          flag,
          latitude,
          longitude,
          eta,
          last_port,
          current_destination,
          year_built,
          gross_tonnage,
          net_tonnage,
          loa_meters,
          beam_meters,
          service_speed_knots,
          owner_manager,
          owner_company_id,
          verifier_name,
          has_gears,
          process_status,
          status,
          validation_status,
          audit_status,
          audit_source,
          fuel_consumption_laden,
          fuel_consumption_ballast,
          port_consumption,
          source_payload
        FROM vessels_master
        WHERE (
          COALESCE(imo_number, imo)::text = $1
          OR ($3 != '' AND COALESCE(imo_number, imo)::text = $3)
          OR mmsi = $1
          OR ($3 != '' AND mmsi = $3)
          OR vessel_name ILIKE $2
        )
        ORDER BY
          CASE
            WHEN COALESCE(imo_number, imo)::text = $1 OR ($3 != '' AND COALESCE(imo_number, imo)::text = $3) THEN 0
            WHEN mmsi = $1 OR ($3 != '' AND mmsi = $3) THEN 1
            WHEN LOWER(vessel_name) = LOWER($1) THEN 2
            WHEN audit_status IS NOT NULL THEN 3
            ELSE 4
          END,
          fecha_ultima_actualizacion DESC NULLS LAST
        LIMIT 1
      `,
      [searchTerm, `%${searchTerm}%`, imoDigits],
    );

    if (!queryResult.rows || queryResult.rows.length === 0) {
      return Response.json({
        success: false,
        vessel: null,
        vessels: [],
        data: [],
        message: "Buque no encontrado en Data Bridge",
      }, { status: 200 });
    }

    const row = queryResult.rows[0];
    const sourcePayload = asRecord(row.source_payload);
    const metadata = asRecord(sourcePayload.MetaData || sourcePayload.metadata);
    const h15 = asRecord(sourcePayload.h15_technical_sheet || sourcePayload.h15TechnicalSheet);
    const hasScrubber = nullableBoolean(sourcePayload.has_scrubber ?? sourcePayload.hasScrubber ?? sourcePayload.scrubber ?? metadata.HasScrubber);
    const rawFuelLaden = row.fuel_consumption_laden
      ?? sourcePayload.fuel_consumption_laden
      ?? (h15.vlsfo_sea_design_mt_day ? `${h15.vlsfo_sea_design_mt_day} MT/día VLSFO${h15.vlsfo_sea_eco_mt_day ? ` (Eco: ${h15.vlsfo_sea_eco_mt_day} MT)` : ''}` : null)
      ?? sourcePayload.cons_sea
      ?? null;
    const rawFuelBallast = row.fuel_consumption_ballast
      ?? sourcePayload.fuel_consumption_ballast
      ?? (h15.vlsfo_sea_ballast_mt_day ? `${h15.vlsfo_sea_ballast_mt_day} MT/día VLSFO` : null)
      ?? sourcePayload.cons_ballast
      ?? null;
    const rawPort = row.port_consumption
      ?? sourcePayload.port_consumption
      ?? sourcePayload.fuel_consumption_port
      ?? (h15.mgo_port_working_mt_day ? `${h15.mgo_port_working_mt_day} MT/día MGO${h15.mgo_port_idle_mt_day ? ` (Idle: ${h15.mgo_port_idle_mt_day} MT)` : ''}` : null)
      ?? sourcePayload.cons_port
      ?? null;

    let companyRow: Record<string, unknown> | null = null;
    try {
      if (row.owner_company_id) {
        const mcRes = await pool.query('SELECT * FROM maritime_companies WHERE id = $1 LIMIT 1', [row.owner_company_id]);
        companyRow = (mcRes.rows?.[0] as Record<string, unknown>) || null;
      } else if (row.owner_manager) {
        const mcRes = await pool.query('SELECT * FROM maritime_companies WHERE LOWER(TRIM(company_name)) = LOWER(TRIM($1)) LIMIT 1', [row.owner_manager]);
        companyRow = (mcRes.rows?.[0] as Record<string, unknown>) || null;
      }
    } catch (_) {}

    const currentYear = new Date().getFullYear();
    const rawYear = row.year_built || sourcePayload.built_year || metadata.Year_Built;
    const yearBuiltNum = Number(rawYear) > 1800 && Number(rawYear) <= 2100 ? Number(rawYear) : null;
    const age = yearBuiltNum ? Math.max(0, currentYear - yearBuiltNum) : null;
    const anoEdad = yearBuiltNum ? `${yearBuiltNum} (${age} años)` : "Sin dato en DataBridge";

    const armadorManager = cleanString(
      companyRow?.company_name ||
      row.owner_manager ||
      sourcePayload.owner_manager ||
      metadata.Owner
    );

    const pais = cleanString(
      companyRow?.country_code ||
      row.flag ||
      sourcePayload.flag ||
      metadata.Flag
    );

    const deskEmail = cleanString(companyRow?.desk_email || sourcePayload.desk_email);
    const fallbackEmail = cleanString(companyRow?.fallback_email || sourcePayload.fallback_email);
    const correoFletamento = deskEmail || fallbackEmail || null;

    let webOficial = cleanString(
      companyRow?.website_url ||
      companyRow?.domain ||
      sourcePayload.website ||
      sourcePayload.website_url ||
      metadata.Website
    );
    if (webOficial && !/^https?:\/\//i.test(webOficial)) {
      webOficial = `https://${webOficial}`;
    }

    const claseIacs = cleanString(
      row.verifier_name ||
      sourcePayload.verifier_name ||
      sourcePayload.classification_society ||
      metadata.Classification_Society
    );

    const estadoVetting = cleanString(
      row.audit_status ||
      row.validation_status ||
      row.status ||
      sourcePayload.audit_status
    );

    const dossier = {
      armador_manager: armadorManager || "Sin dato en DataBridge",
      pais: pais || "Sin dato en DataBridge",
      correo_fletamento: correoFletamento || "Sin dato en DataBridge",
      desk_email: deskEmail || null,
      fallback_email: fallbackEmail || null,
      web_oficial: webOficial || "Sin dato en DataBridge",
      clase_iacs: claseIacs || "Sin dato en DataBridge",
      ano_edad: anoEdad,
      year_built: yearBuiltNum,
      age_years: age,
      estado_vetting: estadoVetting || "Sin dato en DataBridge",
    };

    const vesselData = {
      vessel_name: row.vessel_name || sourcePayload.vessel_name || metadata.ShipName || searchTerm,
      vesselName: row.vessel_name || sourcePayload.vessel_name || metadata.ShipName || searchTerm,
      imo: row.imo_number || sourcePayload.imo || metadata.IMO || null,
      imo_number: row.imo_number || sourcePayload.imo_number || metadata.IMO || null,
      dwt: row.dwt ?? (sourcePayload.dwt as number | null) ?? (metadata.DWT as number | null) ?? null,
      mmsi: row.mmsi || (sourcePayload.mmsi as string | null) || null,
      vessel_type: row.vessel_type || (sourcePayload.vessel_type as string | null) || null,
      latitude: row.latitude ?? (sourcePayload.latitude as number | null) ?? null,
      longitude: row.longitude ?? (sourcePayload.longitude as number | null) ?? null,
      lat: row.latitude ?? (sourcePayload.latitude as number | null) ?? null,
      lng: row.longitude ?? (sourcePayload.longitude as number | null) ?? null,
      draft: row.draft_meters ?? (sourcePayload.draft as number | null) ?? null,
      draft_meters: row.draft_meters ?? (sourcePayload.draft as number | null) ?? null,
      flag: row.flag || (sourcePayload.flag as string | null) || (metadata.Flag as string | null) || null,
      year_built: row.year_built || (sourcePayload.built_year as string | number | null) || (metadata.Year_Built as string | number | null) || null,
      built_year: row.year_built || (sourcePayload.built_year as string | number | null) || (metadata.Year_Built as string | number | null) || null,
      gross_tonnage: row.gross_tonnage ?? (sourcePayload.gross_tonnage as number | null) ?? (sourcePayload.gt as number | null) ?? null,
      gt: row.gross_tonnage ?? (sourcePayload.gross_tonnage as number | null) ?? (sourcePayload.gt as number | null) ?? null,
      net_tonnage: row.net_tonnage ?? (sourcePayload.net_tonnage as number | null) ?? (sourcePayload.nt as number | null) ?? null,
      nrt: row.net_tonnage ?? (sourcePayload.net_tonnage as number | null) ?? (sourcePayload.nt as number | null) ?? null,
      loa_meters: row.loa_meters ?? (sourcePayload.loa_meters as number | null) ?? (sourcePayload.loa as number | null) ?? null,
      beam_meters: row.beam_meters ?? (sourcePayload.beam_meters as number | null) ?? (sourcePayload.beam as number | null) ?? null,
      service_speed_knots: row.service_speed_knots ?? sourcePayload.service_speed_knots ?? h15.service_speed_knots ?? null,
      has_scrubber: hasScrubber,
      hasScrubber,
      owner_manager: row.owner_manager || null,
      has_gears: row.has_gears ?? null,
      status: row.status,
      validation_status: row.validation_status,
      audit_status: row.audit_status,
      auditStatus: row.audit_status,
      audit_source: row.audit_source,
      spd_ballast: row.service_speed_knots ?? sourcePayload.spd_ballast ?? null,
      spd_laden: row.service_speed_knots ?? sourcePayload.spd_laden ?? null,
      fuel_consumption_laden: rawFuelLaden,
      fuel_consumption_ballast: rawFuelBallast,
      port_consumption: rawPort,
      fuel_consumption_port: rawPort ?? sourcePayload.fuel_consumption_port ?? null,
      cons_sea: h15.vlsfo_sea_design_mt_day ?? sourcePayload.cons_sea ?? null,
      cons_port: h15.mgo_port_working_mt_day ?? sourcePayload.cons_port ?? null,
      cons_ballast: h15.vlsfo_sea_ballast_mt_day ?? sourcePayload.cons_ballast ?? null,
      h15_technical_sheet: Object.keys(h15).length > 0 ? h15 : null,
      vlsfo_sea_design_mt_day: h15.vlsfo_sea_design_mt_day ?? null,
      vlsfo_sea_eco_mt_day: h15.vlsfo_sea_eco_mt_day ?? null,
      vlsfo_sea_ballast_mt_day: h15.vlsfo_sea_ballast_mt_day ?? null,
      mgo_port_working_mt_day: h15.mgo_port_working_mt_day ?? null,
      mgo_port_idle_mt_day: h15.mgo_port_idle_mt_day ?? null,
      source_payload: sourcePayload,
      visual_twin_profile: (row as any).visual_twin_profile ?? sourcePayload.visual_twin_profile ?? sourcePayload.visualTwinProfile ?? null,
      loa: row.loa_meters ?? (sourcePayload.loa_meters as number | null) ?? (sourcePayload.loa as number | null) ?? null,
      beam: row.beam_meters ?? (sourcePayload.beam_meters as number | null) ?? (sourcePayload.beam as number | null) ?? null,
      vessel_class: sourcePayload.vessel_class || row.vessel_type || null,
      specialty_type: sourcePayload.specialty_type || row.vessel_type || null,
      dossier,
      databridge_dossier: dossier,
      data_source: 'vessels_master',
      local_first: true,
    };

    return Response.json({
      success: true,
      vessel: vesselData,
      vessels: [vesselData],
      data: vesselData,
      results: [vesselData],
      items: [vesselData],
      exactMatch: vesselData,
      dossier,
      databridge_dossier: dossier,
    }, { status: 200, headers: CORS_HEADERS });
  } catch (error) {
    const errorMessage = error instanceof Error ? error.message : String(error);
    console.error("[databridge-vessel-search] Query failed:", errorMessage);
    return Response.json(
      { success: false, vessel: null, vessels: [], data: [], message: "Buque no encontrado en Data Bridge", error: errorMessage },
      { status: 500, headers: CORS_HEADERS },
    );
  }
}

const CORS_HEADERS = {
  "Content-Type": "application/json; charset=utf-8",
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Headers": "Content-Type, Authorization, x-api-key, x-user-id",
  "Access-Control-Allow-Methods": "GET, POST, OPTIONS",
};

export default async (req: Request) => {
  if (req.method === "OPTIONS") {
    return new Response(null, { status: 204, headers: CORS_HEADERS });
  }
  if (req.method !== "GET" && req.method !== "POST") return loadFreshDataBridgeVesselSearch(req);
  const requestKey = req.method === "GET"
    ? Object.fromEntries(Array.from(new URL(req.url).searchParams.entries()).sort(([left], [right]) => left.localeCompare(right)))
    : await req.clone().json().catch(() => ({}));
  try {
    const url = req.method === "GET" ? new URL(req.url) : null;
    if (url && (url.searchParams.get("similarTo") || url.searchParams.get("mode") === "similar" || url.searchParams.get("comparator"))) {
      return comparatorHandler(req);
    }
    const cached = await getOrSetCachedJson({
      namespace: "databridge-vessel-search-v1",
      key: { method: req.method, request: requestKey },
      ttlMs: 5 * 60 * 1000,
      staleTtlMs: 30 * 60 * 1000,
      producer: async () => {
        const response = await loadFreshDataBridgeVesselSearch(req);
        const body = await response.json();
        if (response.status >= 500) throw new Error("Data Bridge vessel search origin unavailable");
        return { body, status: response.status };
      },
    });
    return Response.json(cached.value.body, {
      status: cached.value.status,
      headers: {
        ...CORS_HEADERS,
        ...createResponseCacheHeaders(cached, 300, 1_800),
      },
    });
  } catch (error) {
    console.error("[databridge-vessel-search] Cache and origin unavailable.", error instanceof Error ? error.message : String(error));
    return Response.json({ success: false, error: "Data Bridge vessel search temporarily unavailable" }, { status: 503, headers: { ...CORS_HEADERS, "cache-control": "no-store" } });
  }
};
