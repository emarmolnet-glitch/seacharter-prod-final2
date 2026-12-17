import type { Config } from "@netlify/functions";
import type { QueryResultRow } from "pg";
import { getPool } from "../../db/index.js";

type VesselDossierRow = QueryResultRow & {
  imo_number?: number | string | null;
  vessel_name?: string | null;
  vessel_type?: string | null;
  dwt?: number | null;
  draft_meters?: number | null;
  flag?: string | null;
  year_built?: number | string | null;
  owner_manager?: string | null;
  owner_company_id?: number | null;
  verifier_name?: string | null;
  audit_status?: string | null;
  validation_status?: string | null;
  status?: string | null;
  source_payload?: unknown;
  mc_company_name?: string | null;
  mc_country_code?: string | null;
  mc_desk_email?: string | null;
  mc_fallback_email?: string | null;
  mc_phone?: string | null;
  mc_whatsapp_phone?: string | null;
  mc_contact_person?: string | null;
  mc_website_url?: string | null;
  mc_domain?: string | null;
  mc_company_role?: string | null;
};

function asRecord(value: unknown): Record<string, unknown> {
  return value && typeof value === "object" && !Array.isArray(value)
    ? (value as Record<string, unknown>)
    : {};
}

function cleanString(value: unknown): string {
  return String(value ?? "").trim();
}

function cleanImoDigits(value: unknown): string {
  return String(value ?? "").replace(/\D/g, "");
}

const DEFAULT_EMPTY_DOSSIER = Object.freeze({
  armador_manager: "Sin dato en DataBridge",
  pais: "Sin dato en DataBridge",
  correo_fletamento: "Sin dato en DataBridge",
  desk_email: null,
  fallback_email: null,
  web_oficial: "Sin dato en DataBridge",
  clase_iacs: "Sin dato en DataBridge",
  ano_edad: "Sin dato en DataBridge",
  year_built: null,
  age_years: null,
  estado_vetting: "Sin dato en DataBridge",
});

export default async (req: Request) => {
  if (req.method !== "GET" && req.method !== "POST") {
    return Response.json({ success: false, error: "Method not allowed" }, { status: 405 });
  }

  let searchTerm = "";
  let vesselName = "";
  let fallbackOwner = "";
  let fallbackFlag = "";
  let fallbackYear = "";
  let fallbackDwt = "";
  let fallbackClass = "";
  let fallbackVetting = "";
  let fallbackEmail = "";
  let fallbackWebsite = "";

  if (req.method === "GET") {
    const url = new URL(req.url);
    searchTerm = cleanString(
      url.searchParams.get("imo") ||
      url.searchParams.get("imo_number") ||
      url.searchParams.get("q") ||
      url.searchParams.get("query") ||
      url.searchParams.get("search")
    );
    vesselName = cleanString(
      url.searchParams.get("name") ||
      url.searchParams.get("vessel_name") ||
      url.searchParams.get("vesselName")
    );
    fallbackOwner = cleanString(url.searchParams.get("fallback_owner") || url.searchParams.get("owner"));
    fallbackFlag = cleanString(url.searchParams.get("fallback_flag") || url.searchParams.get("flag"));
    fallbackYear = cleanString(url.searchParams.get("fallback_year") || url.searchParams.get("yearBuilt") || url.searchParams.get("year_built"));
    fallbackDwt = cleanString(url.searchParams.get("fallback_dwt") || url.searchParams.get("dwt"));
    fallbackClass = cleanString(url.searchParams.get("fallback_class") || url.searchParams.get("class"));
    fallbackVetting = cleanString(url.searchParams.get("fallback_vetting") || url.searchParams.get("vetting"));
    fallbackEmail = cleanString(url.searchParams.get("fallback_email") || url.searchParams.get("email"));
    fallbackWebsite = cleanString(url.searchParams.get("fallback_website") || url.searchParams.get("website"));
  } else {
    const body = await req.json().catch(() => ({}));
    const payload = asRecord(body);
    searchTerm = cleanString(
      payload.imo ||
      payload.imo_number ||
      payload.q ||
      payload.query ||
      payload.search
    );
    vesselName = cleanString(
      payload.name ||
      payload.vessel_name ||
      payload.vesselName
    );
    fallbackOwner = cleanString(payload.fallback_owner || payload.owner);
    fallbackFlag = cleanString(payload.fallback_flag || payload.flag);
    fallbackYear = cleanString(payload.fallback_year || payload.yearBuilt || payload.year_built);
    fallbackDwt = cleanString(payload.fallback_dwt || payload.dwt);
    fallbackClass = cleanString(payload.fallback_class || payload.class);
    fallbackVetting = cleanString(payload.fallback_vetting || payload.vetting);
    fallbackEmail = cleanString(payload.fallback_email || payload.email);
    fallbackWebsite = cleanString(payload.fallback_website || payload.website);
  }

  if (!searchTerm && !vesselName) {
    return Response.json({
      success: true,
      found: false,
      vessel: null,
      dossier: { ...DEFAULT_EMPTY_DOSSIER },
      message: "No search term provided",
    }, { status: 200 });
  }

  const imoDigits = cleanImoDigits(searchTerm);
  const cleanName = cleanString(vesselName || (!imoDigits ? searchTerm : ""));
  const nameLike = cleanName ? `%${cleanName}%` : "";
  const searchLike = searchTerm ? `%${searchTerm}%` : "";

  try {
    const pool = getPool();
    let rows: VesselDossierRow[] = [];

    // Attempt join with maritime_companies
    try {
      const result = await pool.query<VesselDossierRow>(
        `
          SELECT
            vm.imo_number,
            vm.vessel_name,
            vm.vessel_type,
            vm.dwt,
            vm.draft_meters,
            vm.flag,
            vm.year_built,
            vm.owner_manager,
            vm.owner_company_id,
            vm.verifier_name,
            vm.audit_status,
            vm.validation_status,
            vm.status,
            vm.source_payload,
            mc.company_name AS mc_company_name,
            mc.country_code AS mc_country_code,
            mc.desk_email AS mc_desk_email,
            mc.fallback_email AS mc_fallback_email,
            mc.phone AS mc_phone,
            mc.whatsapp_phone AS mc_whatsapp_phone,
            mc.contact_person AS mc_contact_person,
            mc.website_url AS mc_website_url,
            mc.domain AS mc_domain,
            mc.company_role AS mc_company_role
          FROM vessels_master vm
          LEFT JOIN maritime_companies mc ON (
            mc.id = vm.owner_company_id
            OR (vm.owner_company_id IS NULL AND vm.owner_manager IS NOT NULL AND LOWER(TRIM(mc.company_name)) = LOWER(TRIM(vm.owner_manager)))
          )
          WHERE (
            ($1 != '' AND REGEXP_REPLACE(COALESCE(vm.imo_number::text, ''), '\\D', '', 'g') = $1)
            OR ($2 != '' AND REGEXP_REPLACE(COALESCE(vm.imo_number::text, ''), '\\D', '', 'g') = $2)
            OR ($3 != '' AND LOWER(TRIM(vm.vessel_name)) = LOWER(TRIM($3)))
            OR ($4 != '' AND vm.vessel_name ILIKE $4)
            OR ($5 != '' AND vm.vessel_name ILIKE $5)
            OR ($1 != '' AND COALESCE(vm.mmsi::text, '') = $1)
            OR ($2 != '' AND COALESCE(vm.mmsi::text, '') = $2)
          )
          ORDER BY
            CASE
              WHEN $1 != '' AND REGEXP_REPLACE(COALESCE(vm.imo_number::text, ''), '\\D', '', 'g') = $1 THEN 0
              WHEN $2 != '' AND REGEXP_REPLACE(COALESCE(vm.imo_number::text, ''), '\\D', '', 'g') = $2 THEN 1
              WHEN $3 != '' AND LOWER(TRIM(vm.vessel_name)) = LOWER(TRIM($3)) THEN 2
              WHEN $4 != '' AND vm.vessel_name ILIKE $4 THEN 3
              WHEN vm.audit_status IS NOT NULL THEN 4
              ELSE 5
            END,
            vm.fecha_ultima_actualizacion DESC NULLS LAST
          LIMIT 1
        `,
        [imoDigits, searchTerm, cleanName, nameLike, searchLike]
      );
      rows = result.rows || [];
    } catch (joinErr) {
      console.warn("[databridge-vessel-dossier] Join query failed, falling back to vessels_master only:", joinErr);
      const fallbackResult = await pool.query<VesselDossierRow>(
        `
          SELECT
            imo_number,
            vessel_name,
            vessel_type,
            dwt,
            draft_meters,
            flag,
            year_built,
            owner_manager,
            owner_company_id,
            verifier_name,
            audit_status,
            validation_status,
            status,
            source_payload
          FROM vessels_master
          WHERE (
            ($1 != '' AND REGEXP_REPLACE(COALESCE(imo_number::text, ''), '\\D', '', 'g') = $1)
            OR ($2 != '' AND REGEXP_REPLACE(COALESCE(imo_number::text, ''), '\\D', '', 'g') = $2)
            OR ($3 != '' AND LOWER(TRIM(vessel_name)) = LOWER(TRIM($3)))
            OR ($4 != '' AND vessel_name ILIKE $4)
            OR ($5 != '' AND vessel_name ILIKE $5)
            OR ($1 != '' AND COALESCE(mmsi::text, '') = $1)
            OR ($2 != '' AND COALESCE(mmsi::text, '') = $2)
          )
          ORDER BY
            CASE
              WHEN $1 != '' AND REGEXP_REPLACE(COALESCE(imo_number::text, ''), '\\D', '', 'g') = $1 THEN 0
              WHEN $2 != '' AND REGEXP_REPLACE(COALESCE(imo_number::text, ''), '\\D', '', 'g') = $2 THEN 1
              WHEN $3 != '' AND LOWER(TRIM(vessel_name)) = LOWER(TRIM($3)) THEN 2
              WHEN $4 != '' AND vessel_name ILIKE $4 THEN 3
              WHEN audit_status IS NOT NULL THEN 4
              ELSE 5
            END,
            fecha_ultima_actualizacion DESC NULLS LAST
          LIMIT 1
        `,
        [imoDigits, searchTerm, cleanName, nameLike, searchLike]
      );
      rows = fallbackResult.rows || [];
    }

    if (!rows.length) {
      if (cleanName || fallbackOwner || fallbackFlag || fallbackYear) {
        const yearBuiltNum = Number(fallbackYear) > 1800 && Number(fallbackYear) <= 2100 ? Number(fallbackYear) : null;
        const currentYear = new Date().getFullYear();
        const age = yearBuiltNum ? Math.max(0, currentYear - yearBuiltNum) : null;
        const anoEdad = yearBuiltNum ? `${yearBuiltNum} (${age} años)` : "Sin dato en DataBridge";

        const fallbackDossier = {
          armador_manager: fallbackOwner || "Sin dato en DataBridge",
          pais: fallbackFlag || "Sin dato en DataBridge",
          correo_fletamento: fallbackEmail || "Sin dato en DataBridge",
          desk_email: fallbackEmail || null,
          fallback_email: null,
          web_oficial: fallbackWebsite || "Sin dato en DataBridge",
          clase_iacs: fallbackClass || "Sin dato en DataBridge",
          ano_edad: anoEdad,
          year_built: yearBuiltNum,
          age_years: age,
          estado_vetting: fallbackVetting || "Sin dato en DataBridge",
        };

        return Response.json({
          success: true,
          found: true,
          source: "candidate_fallback",
          vessel: {
            imo: imoDigits || null,
            imo_number: imoDigits || null,
            vessel_name: cleanName || searchTerm,
            vesselName: cleanName || searchTerm,
            dwt: fallbackDwt ? Number(fallbackDwt) : null,
            flag: fallbackFlag || null,
            year_built: yearBuiltNum,
            owner_manager: fallbackOwner || null,
            dossier: fallbackDossier,
          },
          dossier: fallbackDossier,
          message: "Datos hidratados desde información de buque candidato/nominado",
        }, {
          status: 200,
          headers: {
            "content-type": "application/json; charset=utf-8",
            "cache-control": "no-store",
          },
        });
      }

      return Response.json({
        success: true,
        found: false,
        vessel: null,
        dossier: { ...DEFAULT_EMPTY_DOSSIER },
        message: "Buque no encontrado en DataBridge",
      }, { status: 200 });
    }

    const row = rows[0];
    const sourcePayload = asRecord(row.source_payload);
    const metadata = asRecord(sourcePayload.MetaData || sourcePayload.metadata);

    const currentYear = new Date().getFullYear();
    const rawYear = row.year_built || sourcePayload.built_year || metadata.Year_Built || fallbackYear;
    const yearBuiltNum = Number(rawYear) > 1800 && Number(rawYear) <= 2100 ? Number(rawYear) : null;
    const age = yearBuiltNum ? Math.max(0, currentYear - yearBuiltNum) : null;
    const anoEdad = yearBuiltNum ? `${yearBuiltNum} (${age} años)` : "Sin dato en DataBridge";

    const armadorManager = cleanString(
      row.mc_company_name ||
      row.owner_manager ||
      sourcePayload.owner_manager ||
      metadata.Owner ||
      metadata.ShipManager ||
      fallbackOwner
    );

    const pais = cleanString(
      row.mc_country_code ||
      row.flag ||
      sourcePayload.flag ||
      metadata.Flag ||
      metadata.Country ||
      fallbackFlag
    );

    const deskEmail = cleanString(row.mc_desk_email || sourcePayload.desk_email || fallbackEmail);
    const fallbackEmailVal = cleanString(row.mc_fallback_email || sourcePayload.fallback_email);
    const correoFletamento = deskEmail || fallbackEmailVal || null;

    let webOficial = cleanString(
      row.mc_website_url ||
      row.mc_domain ||
      sourcePayload.website ||
      sourcePayload.website_url ||
      metadata.Website ||
      fallbackWebsite
    );
    if (webOficial && !/^https?:\/\//i.test(webOficial)) {
      webOficial = `https://${webOficial}`;
    }

    const claseIacs = cleanString(
      row.verifier_name ||
      sourcePayload.verifier_name ||
      sourcePayload.classification_society ||
      metadata.Classification_Society ||
      metadata.Class ||
      fallbackClass
    );

    const estadoVetting = cleanString(
      row.audit_status ||
      row.validation_status ||
      row.status ||
      sourcePayload.audit_status ||
      fallbackVetting
    );

    const dossier = {
      armador_manager: armadorManager || "Sin dato en DataBridge",
      pais: pais || "Sin dato en DataBridge",
      correo_fletamento: correoFletamento || "Sin dato en DataBridge",
      desk_email: deskEmail || null,
      fallback_email: fallbackEmailVal || null,
      web_oficial: webOficial || "Sin dato en DataBridge",
      clase_iacs: claseIacs || "Sin dato en DataBridge",
      ano_edad: anoEdad,
      year_built: yearBuiltNum,
      age_years: age,
      estado_vetting: estadoVetting || "Sin dato en DataBridge",
    };

    const vesselData = {
      imo: row.imo_number ? String(row.imo_number) : null,
      imo_number: row.imo_number ? String(row.imo_number) : null,
      vessel_name: row.vessel_name || sourcePayload.vessel_name || metadata.ShipName || searchTerm,
      vesselName: row.vessel_name || sourcePayload.vessel_name || metadata.ShipName || searchTerm,
      dwt: row.dwt ?? (sourcePayload.dwt as number | null) ?? null,
      draft_meters: row.draft_meters ?? (sourcePayload.draft as number | null) ?? null,
      flag: row.flag || (sourcePayload.flag as string | null) || null,
      year_built: yearBuiltNum,
      owner_manager: armadorManager || row.owner_manager || null,
      verifier_name: row.verifier_name || null,
      audit_status: row.audit_status || null,
      source_payload: sourcePayload,
      visual_twin_profile: (row as any).visual_twin_profile ?? sourcePayload.visual_twin_profile ?? sourcePayload.visualTwinProfile ?? null,
      dossier,
    };

    return Response.json({
      success: true,
      found: true,
      vessel: vesselData,
      dossier,
    }, {
      status: 200,
      headers: {
        "content-type": "application/json; charset=utf-8",
        "cache-control": "no-store",
      },
    });
  } catch (error) {
    console.error("[databridge-vessel-dossier] Handler error:", error);
    return Response.json({
      success: false,
      found: false,
      vessel: null,
      dossier: { ...DEFAULT_EMPTY_DOSSIER },
      error: error instanceof Error ? error.message : String(error),
    }, { status: 500 });
  }
};

export const config: Config = {
  path: "/api/databridge-vessel-dossier",
  method: ["GET", "POST"],
};
