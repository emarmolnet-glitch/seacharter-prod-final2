import type { Config, Context } from "@netlify/functions";
import { getPool } from "../../db/index.js";

const phaseLabels: Record<string, string> = {
  APPROACHING_POL: "Aproximación a puerto de carga",
  AT_POL: "En puerto de carga",
  LOADING: "En carga",
  IN_TRANSIT: "En tránsito",
  AT_POD: "En puerto de descarga",
  DISCHARGING: "En descarga",
  COMPLETED: "Completado",
};

export default async (request: Request, context: Context) => {
  // CORS Preflight
  if (request.method === "OPTIONS") {
    return new Response(null, {
      status: 204,
      headers: {
        "Access-Control-Allow-Origin": "*",
        "Access-Control-Allow-Methods": "GET, POST, OPTIONS",
        "Access-Control-Allow-Headers": "Content-Type, Authorization, x-user-id, x-organization-id, x-role",
      },
    });
  }

  const pool = getPool();
  const url = new URL(request.url);

  // --------------------------------------------------------------------------
  // GET /api/v1/owner/voyage-active?imo=...
  // --------------------------------------------------------------------------
  if (request.method === "GET") {
    const rawImo = url.searchParams.get("imo") || "";
    const cleanImo = rawImo.replace(/\D/g, "");

    if (!cleanImo) {
      return Response.json({ success: false, error: "El parámetro 'imo' es obligatorio." }, { status: 400 });
    }

    try {
      // 1. Fetch active voyage in voyages_tracking for this IMO
      const voyageRes = await pool.query(
        `SELECT 
          contract_ref,
          vessel_name,
          imo_number,
          mmsi,
          cargo_name,
          cargo_quantity_mt,
          pol_code,
          pol_name,
          pol_latitude,
          pol_longitude,
          pod_code,
          pod_name,
          pod_latitude,
          pod_longitude,
          laydays_start_at,
          cancelling_at,
          loading_rate_mt_day,
          discharge_rate_mt_day,
          demurrage_usd,
          current_status,
          current_phase,
          route_progress_pct,
          remaining_distance_nm,
          average_speed_knots,
          dynamic_eta_at,
          ais_latitude,
          ais_longitude,
          ais_updated_at,
          alerts,
          updated_at
        FROM voyages_tracking
        WHERE imo_number = $1 AND closed_at IS NULL
        ORDER BY updated_at DESC
        LIMIT 1;`,
        [cleanImo]
      );

      const row = voyageRes.rows[0];

      // 2. Fetch technical particulars & latest AIS telemetry from vessels_master & ais_vessels
      let vesselParticulars: any = null;
      try {
        const imoInt = parseInt(cleanImo, 10);
        let vmRow: any = null;
        if (!isNaN(imoInt)) {
          const vmRes = await pool.query(
            `SELECT vessel_name, dwt, vessel_type, flag, mmsi, latitude, longitude
             FROM vessels_master WHERE imo_number = $1 LIMIT 1;`,
            [imoInt]
          );
          vmRow = vmRes.rows[0];
        }

        const aisRes = await pool.query(
          `SELECT latitude, longitude, speed_knots, heading, last_seen_at, mmsi, vessel_name
           FROM ais_vessels WHERE imo_number = $1 ORDER BY last_seen_at DESC LIMIT 1;`,
          [cleanImo]
        );
        const ais = aisRes.rows[0];

        vesselParticulars = {
          imo: cleanImo,
          name: row?.vessel_name || vmRow?.vessel_name || ais?.vessel_name || `Buque IMO ${cleanImo}`,
          vesselName: row?.vessel_name || vmRow?.vessel_name || ais?.vessel_name || `Buque IMO ${cleanImo}`,
          mmsi: row?.mmsi || ais?.mmsi || vmRow?.mmsi || null,
          vesselType: vmRow?.vessel_type || "Bulk Carrier",
          dwt: vmRow?.dwt ? Number(vmRow.dwt) : null,
          latitude: ais?.latitude ?? row?.ais_latitude ?? vmRow?.latitude ?? null,
          longitude: ais?.longitude ?? row?.ais_longitude ?? vmRow?.longitude ?? null,
          speed: ais?.speed_knots != null ? Number(ais.speed_knots) : (row?.average_speed_knots != null ? Number(row.average_speed_knots) : null),
          heading: ais?.heading != null ? Number(ais.heading) : null,
          lastSeenAt: ais?.last_seen_at || row?.ais_updated_at || null,
        };
      } catch (err) {
        console.warn("[owner-voyage-active] Vessel particulars lookup warning:", err);
      }

      // 3. Fetch laytime statement if active voyage exists
      let laytimeData: any = null;
      if (row?.contract_ref) {
        try {
          const ltRes = await pool.query(
            `SELECT allowed_hours, demurrage_rate_usd_day, laytime_rule, used_seconds, demurrage_usd
             FROM laytime_statements
             WHERE upper(contract_ref) = upper($1)
             ORDER BY updated_at DESC LIMIT 1;`,
            [row.contract_ref]
          );
          if (ltRes.rows[0]) {
            laytimeData = {
              allowedHours: Number(ltRes.rows[0].allowed_hours) || 0,
              demurrageRateUSD: Number(ltRes.rows[0].demurrage_rate_usd_day) || Number(row.demurrage_usd) || 0,
              terms: ltRes.rows[0].laytime_rule || "SHINC",
              usedHours: ltRes.rows[0].used_seconds ? Number(ltRes.rows[0].used_seconds) / 3600 : 0,
            };
          }
        } catch (ltErr) {
          console.warn("[owner-voyage-active] laytime lookup warning:", ltErr);
        }
      }

      if (!row) {
        return Response.json(
          {
            success: true,
            voyage: null,
            vessel: vesselParticulars,
            laytime: null,
            message: "No existe operativa previa en Neon para este buque. Listo para completar parámetros.",
          },
          { headers: { "Cache-Control": "no-store" } }
        );
      }

      const voyage = {
        reference: row.contract_ref,
        vesselName: row.vessel_name || vesselParticulars?.name || `Buque IMO ${cleanImo}`,
        imo: row.imo_number,
        mmsi: row.mmsi || vesselParticulars?.mmsi || null,
        vesselType: vesselParticulars?.vesselType || "Bulk Carrier",
        dwt: vesselParticulars?.dwt || null,
        cargoType: row.cargo_name,
        cargoQty: Number(row.cargo_quantity_mt) || 0,
        cargoUnit: "MT",
        loadPort: row.pol_name,
        dischargePort: row.pod_name,
        polLat: row.pol_latitude,
        polLng: row.pol_longitude,
        podLat: row.pod_latitude,
        podLng: row.pod_longitude,
        laydaysStartAt: row.laydays_start_at,
        cancellingAt: row.cancelling_at,
        loadingRateMtDay: Number(row.loading_rate_mt_day) || null,
        dischargeRateMtDay: Number(row.discharge_rate_mt_day) || null,
        demurrageUsd: Number(row.demurrage_usd) || 0,
        operationalPhase: row.current_status,
        operationalPhaseLabel: phaseLabels[row.current_status] || row.current_status,
        currentPhase: row.current_phase || 1,
        routeProgressPct: Number(row.route_progress_pct) || 0,
        remainingDistanceNm: Number(row.remaining_distance_nm) || null,
        averageSpeedKnots: Number(row.average_speed_knots) || null,
        dynamicEtaAt: row.dynamic_eta_at,
        live: {
          aisUpdatedAt: row.ais_updated_at || vesselParticulars?.lastSeenAt || null,
          latitude: row.ais_latitude ?? vesselParticulars?.latitude ?? null,
          longitude: row.ais_longitude ?? vesselParticulars?.longitude ?? null,
          speedKnots: Number(row.average_speed_knots) || vesselParticulars?.speed || null,
          remainingDistanceNm: Number(row.remaining_distance_nm) || null,
          dynamicEtaAt: row.dynamic_eta_at,
        },
        alerts: Array.isArray(row.alerts) ? row.alerts : [],
        updatedAt: row.updated_at,
      };

      return Response.json(
        {
          success: true,
          voyage,
          vessel: vesselParticulars,
          laytime: laytimeData || {
            allowedHours: (Number(row.cargo_quantity_mt) > 0 && Number(row.loading_rate_mt_day) > 0)
              ? (Number(row.cargo_quantity_mt) / Number(row.loading_rate_mt_day)) * 24
              : 120,
            demurrageRateUSD: Number(row.demurrage_usd) || 0,
            terms: "SHINC",
          },
        },
        { headers: { "Cache-Control": "no-store" } }
      );
    } catch (error: any) {
      console.error("[owner-voyage-active] GET failed:", error);
      return Response.json({ success: false, error: error.message || "Error al consultar viaje en Neon" }, { status: 500 });
    }
  }

  // --------------------------------------------------------------------------
  // POST /api/v1/owner/voyage-active -> Upsert operational record by IMO
  // --------------------------------------------------------------------------
  if (request.method === "POST") {
    let body: any = {};
    try {
      body = await request.json();
    } catch {
      return Response.json({ success: false, error: "JSON no válido" }, { status: 400 });
    }

    const cleanImo = String(body.imo || body.imoNumber || "").replace(/\D/g, "");
    if (!cleanImo || cleanImo.length < 6) {
      return Response.json({ success: false, error: "El número IMO es obligatorio (mínimo 6 dígitos)." }, { status: 400 });
    }

    const vesselName = String(body.vesselName || body.name || `Buque IMO ${cleanImo}`).trim();
    const mmsi = body.mmsi ? String(body.mmsi).trim() : null;
    const pol = String(body.pol || body.loadPort || "POL").trim();
    const pod = String(body.pod || body.dischargePort || "POD").trim();
    const polLat = Number.isFinite(Number(body.polLat)) ? Number(body.polLat) : 0;
    const polLng = Number.isFinite(Number(body.polLng)) ? Number(body.polLng) : 0;
    const podLat = Number.isFinite(Number(body.podLat)) ? Number(body.podLat) : 0;
    const podLng = Number.isFinite(Number(body.podLng)) ? Number(body.podLng) : 0;
    const laydaysStartAt = body.laydaysStartAt ? new Date(body.laydaysStartAt) : null;
    const cancellingAt = body.cancellingAt ? new Date(body.cancellingAt) : null;
    const cargoQuantityMt = Number.isFinite(Number(body.cargoQuantityMt ?? body.cargoQty)) ? Number(body.cargoQuantityMt ?? body.cargoQty) : 0;
    const cargoName = String(body.cargoName || body.cargoType || "Granel / General Cargo").trim();
    const loadingRateMtDay = Number.isFinite(Number(body.loadingRateMtDay)) ? Number(body.loadingRateMtDay) : null;
    const dischargeRateMtDay = Number.isFinite(Number(body.dischargeRateMtDay)) ? Number(body.dischargeRateMtDay) : null;
    const demurrageUsd = Number.isFinite(Number(body.demurrageUsd)) ? Number(body.demurrageUsd) : 0;
    const aisLatitude = Number.isFinite(Number(body.aisLatitude ?? body.latitude)) ? Number(body.aisLatitude ?? body.latitude) : null;
    const aisLongitude = Number.isFinite(Number(body.aisLongitude ?? body.longitude)) ? Number(body.aisLongitude ?? body.longitude) : null;

    try {
      // 1. Check if an active (unclosed) voyage exists for this IMO
      const existingRes = await pool.query(
        `SELECT id, contract_ref FROM voyages_tracking WHERE imo_number = $1 AND closed_at IS NULL ORDER BY updated_at DESC LIMIT 1;`,
        [cleanImo]
      );

      let targetRef = existingRes.rows[0]?.contract_ref;
      let isNew = false;

      if (!targetRef) {
        // Generate automatic internal operational reference
        isNew = true;
        const suffix = Date.now().toString().slice(-4);
        targetRef = `OP-${cleanImo}-${suffix}`;

        // Insert new record
        await pool.query(
          `INSERT INTO voyages_tracking (
            contract_ref,
            imo_number,
            vessel_name,
            mmsi,
            pol_name,
            pol_latitude,
            pol_longitude,
            pod_name,
            pod_latitude,
            pod_longitude,
            laydays_start_at,
            cancelling_at,
            cargo_name,
            cargo_quantity_mt,
            loading_rate_mt_day,
            discharge_rate_mt_day,
            demurrage_usd,
            current_status,
            current_phase,
            ais_latitude,
            ais_longitude,
            ais_updated_at,
            updated_at
          ) VALUES (
            $1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11, $12, $13, $14, $15, $16, $17, 'APPROACHING_POL', 1, $18, $19, NOW(), NOW()
          );`,
          [
            targetRef,
            cleanImo,
            vesselName,
            mmsi,
            pol,
            polLat,
            polLng,
            pod,
            podLat,
            podLng,
            laydaysStartAt,
            cancellingAt,
            cargoName,
            cargoQuantityMt,
            loadingRateMtDay,
            dischargeRateMtDay,
            demurrageUsd,
            aisLatitude,
            aisLongitude,
          ]
        );
      } else {
        // Update existing record
        await pool.query(
          `UPDATE voyages_tracking SET
            vessel_name = COALESCE(NULLIF($2, ''), vessel_name),
            mmsi = COALESCE($3, mmsi),
            pol_name = COALESCE(NULLIF($4, ''), pol_name),
            pol_latitude = CASE WHEN $5 != 0 THEN $5 ELSE pol_latitude END,
            pol_longitude = CASE WHEN $6 != 0 THEN $6 ELSE pol_longitude END,
            pod_name = COALESCE(NULLIF($7, ''), pod_name),
            pod_latitude = CASE WHEN $8 != 0 THEN $8 ELSE pod_latitude END,
            pod_longitude = CASE WHEN $9 != 0 THEN $9 ELSE pod_longitude END,
            laydays_start_at = COALESCE($10, laydays_start_at),
            cancelling_at = COALESCE($11, cancelling_at),
            cargo_name = COALESCE(NULLIF($12, ''), cargo_name),
            cargo_quantity_mt = CASE WHEN $13 > 0 THEN $13 ELSE cargo_quantity_mt END,
            loading_rate_mt_day = COALESCE($14, loading_rate_mt_day),
            discharge_rate_mt_day = COALESCE($15, discharge_rate_mt_day),
            demurrage_usd = CASE WHEN $16 > 0 THEN $16 ELSE demurrage_usd END,
            ais_latitude = COALESCE($17, ais_latitude),
            ais_longitude = COALESCE($18, ais_longitude),
            ais_updated_at = NOW(),
            updated_at = NOW()
          WHERE contract_ref = $1;`,
          [
            targetRef,
            vesselName,
            mmsi,
            pol,
            polLat,
            polLng,
            pod,
            podLat,
            podLng,
            laydaysStartAt,
            cancellingAt,
            cargoName,
            cargoQuantityMt,
            loadingRateMtDay,
            dischargeRateMtDay,
            demurrageUsd,
            aisLatitude,
            aisLongitude,
          ]
        );
      }

      // 2. Also ensure laytime_statements row for this contractRef
      const effectiveRate = loadingRateMtDay || dischargeRateMtDay || 10000;
      const allowedHours = cargoQuantityMt > 0 && effectiveRate > 0 ? (cargoQuantityMt / effectiveRate) * 24 : 120;
      try {
        const existingStmtRes = await pool.query(
          `SELECT id FROM laytime_statements WHERE upper(contract_ref) = upper($1) AND operation = 'LOAD' LIMIT 1;`,
          [targetRef]
        );
        if (existingStmtRes.rows[0]) {
          await pool.query(
            `UPDATE laytime_statements SET
              quantity_mt = $2,
              rate_mt_day = $3,
              allowed_hours = $4,
              demurrage_rate_usd_day = $5,
              statement_as_of_at = NOW(),
              updated_at = NOW()
             WHERE id = $1;`,
            [existingStmtRes.rows[0].id, cargoQuantityMt, effectiveRate, allowedHours, demurrageUsd]
          );
        } else {
          await pool.query(
            `INSERT INTO laytime_statements (
              contract_ref,
              operation,
              quantity_mt,
              rate_mt_day,
              allowed_hours,
              demurrage_rate_usd_day,
              statement_as_of_at,
              status,
              updated_at
            ) VALUES ($1, 'LOAD', $2, $3, $4, $5, NOW(), 'CALCULATED', NOW());`,
            [targetRef, cargoQuantityMt, effectiveRate, allowedHours, demurrageUsd]
          );
        }
      } catch (ltErr) {
        console.warn("[owner-voyage-active] laytime_statements sync warning:", ltErr);
      }

      // 3. Return the fully saved voyage and calculated laytime
      const returnRes = await pool.query(
        `SELECT * FROM voyages_tracking WHERE contract_ref = $1 LIMIT 1;`,
        [targetRef]
      );
      const updatedRow = returnRes.rows[0];

      return Response.json({
        success: true,
        isNew,
        reference: targetRef,
        voyage: {
          reference: updatedRow.contract_ref,
          vesselName: updatedRow.vessel_name,
          imo: updatedRow.imo_number,
          mmsi: updatedRow.mmsi,
          cargoType: updatedRow.cargo_name,
          cargoQty: Number(updatedRow.cargo_quantity_mt),
          cargoUnit: "MT",
          loadPort: updatedRow.pol_name,
          dischargePort: updatedRow.pod_name,
          polLat: updatedRow.pol_latitude,
          polLng: updatedRow.pol_longitude,
          podLat: updatedRow.pod_latitude,
          podLng: updatedRow.pod_longitude,
          laydaysStartAt: updatedRow.laydays_start_at,
          cancellingAt: updatedRow.cancelling_at,
          loadingRateMtDay: Number(updatedRow.loading_rate_mt_day),
          dischargeRateMtDay: Number(updatedRow.discharge_rate_mt_day),
          demurrageUsd: Number(updatedRow.demurrage_usd),
          operationalPhase: updatedRow.current_status,
          operationalPhaseLabel: phaseLabels[updatedRow.current_status] || updatedRow.current_status,
          currentPhase: updatedRow.current_phase,
          routeProgressPct: Number(updatedRow.route_progress_pct) || 0,
          remainingDistanceNm: Number(updatedRow.remaining_distance_nm),
          averageSpeedKnots: Number(updatedRow.average_speed_knots),
          dynamicEtaAt: updatedRow.dynamic_eta_at,
          live: {
            aisUpdatedAt: updatedRow.ais_updated_at,
            latitude: updatedRow.ais_latitude,
            longitude: updatedRow.ais_longitude,
            speedKnots: Number(updatedRow.average_speed_knots),
            remainingDistanceNm: Number(updatedRow.remaining_distance_nm),
            dynamicEtaAt: updatedRow.dynamic_eta_at,
          },
          alerts: Array.isArray(updatedRow.alerts) ? updatedRow.alerts : [],
          updatedAt: updatedRow.updated_at,
        },
        laytime: {
          allowedHours,
          demurrageRateUSD: demurrageUsd,
          terms: "SHINC",
        },
        message: isNew ? "Operativa creada y guardada en Neon con éxito." : "Operativa actualizada con éxito en Neon.",
      });
    } catch (error: any) {
      console.error("[owner-voyage-active] POST failed:", error);
      return Response.json({ success: false, error: error.message || "Error al guardar operativa en Neon" }, { status: 500 });
    }
  }

  return Response.json({ success: false, error: "Método no permitido" }, { status: 405 });
};

export const config: Config = {
  path: "/api/v1/owner/voyage-active",
};
