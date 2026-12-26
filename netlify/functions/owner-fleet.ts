import type { Context } from '@netlify/functions';
import { getPool } from '../../db/index.js';
import { authenticateOwnerRequest, resolveEffectiveOrgId } from './_shared/owner-auth-helper.js';
import { syncVerifiedOwnerFleet, ensureFleetSyncColumns, resolveVerifiedCompanyFromInvites } from './_shared/owner-fleet-sync.js';

export default async (request: Request, context: Context) => {
  // CORS & method check
  if (request.method === 'OPTIONS') {
    return new Response(null, {
      status: 204,
      headers: {
        'Access-Control-Allow-Origin': '*',
        'Access-Control-Allow-Methods': 'GET, OPTIONS',
        'Access-Control-Allow-Headers': 'Content-Type, Authorization, x-user-id, x-organization-id, x-role',
      },
    });
  }

  if (request.method !== 'GET') {
    return Response.json({ success: false, error: 'Método no permitido (HTTP 405)' }, { status: 405 });
  }

  const auth = await authenticateOwnerRequest(request);
  if (!auth.session) {
    return Response.json({ success: false, error: auth.error }, { status: auth.status });
  }

  const session = auth.session;
  const effectiveOrgId = resolveEffectiveOrgId(request, session);
  const pool = getPool();

  try {
    // 1. Fetch owner vessel positions
    const positionsRes = await pool.query(`
      SELECT 
        p.id,
        p.organization_id,
        p.imo_number,
        p.open_port,
        p.open_date,
        p.public_zone_label,
        p.dwt_range_label,
        p.commercial_status,
        p.is_public_anonymized,
        p.notes,
        p.updated_at
      FROM owner_vessel_positions p
      WHERE p.organization_id = $1
      ORDER BY p.open_date ASC, p.updated_at DESC;
    `, [effectiveOrgId]);

    let positions = positionsRes.rows;

    // Si aún no tiene buques registrados pero tiene invitación o linked_company_id verificado, sincronizar su flota automáticamente
    if (positions.length === 0) {
      try {
        await ensureFleetSyncColumns(pool);

        const orgRes = await pool.query(
          `SELECT linked_company_id FROM organizations WHERE id = $1;`,
          [effectiveOrgId]
        );
        let targetCompanyId = orgRes.rows[0]?.linked_company_id || null;
        let offeredImos: string[] = [];

        // Si linked_company_id es NULL o no tiene buques en vessels_master, auto-resolver o autocurar
        if (session.email) {
          if (!targetCompanyId) {
            const resolved = await resolveVerifiedCompanyFromInvites(pool, session.email);
            if (resolved.verifiedCompanyId) {
              targetCompanyId = resolved.verifiedCompanyId;
              try {
                await pool.query(
                  `UPDATE organizations SET linked_company_id = $1 WHERE id = $2 AND linked_company_id IS NULL;`,
                  [targetCompanyId, effectiveOrgId]
                );
              } catch (upErr) {
                console.warn('[owner-fleet] Note saving resolved linked_company_id:', upErr);
              }
            }
            offeredImos = resolved.offeredImos || [];
          } else {
            // Verificar si targetCompanyId actual tiene buques reales
            let currentHasVessels = false;
            try {
              const chk = await pool.query(
                `SELECT 1 FROM vessels_master WHERE owner_company_id = $1::integer LIMIT 1;`,
                [parseInt(targetCompanyId, 10)]
              );
              currentHasVessels = Boolean(chk.rows && chk.rows.length > 0);
            } catch (_) {}

            if (!currentHasVessels) {
              const resolved = await resolveVerifiedCompanyFromInvites(pool, session.email);
              if (resolved.verifiedCompanyId && resolved.verifiedCompanyId !== targetCompanyId) {
                try {
                  await pool.query(
                    `UPDATE organizations SET linked_company_id = $1 WHERE id = $2;`,
                    [resolved.verifiedCompanyId, effectiveOrgId]
                  );
                  targetCompanyId = resolved.verifiedCompanyId;
                  offeredImos = resolved.offeredImos || [];
                } catch (upErr) {
                  console.warn('[owner-fleet] Note updating healed linked_company_id:', upErr);
                }
              }
            }
          }
        }

        if (targetCompanyId || offeredImos.length > 0) {
          let syncRes = await syncVerifiedOwnerFleet(pool, effectiveOrgId, targetCompanyId, offeredImos);

          // Autocuración: si dio 0 buques pero resolveVerifiedCompanyFromInvites resolvió un verifiedCompanyId distinto con buques:
          if (syncRes.synced_vessels_count === 0 && session.email) {
            const resolved = await resolveVerifiedCompanyFromInvites(pool, session.email);
            if (resolved.verifiedCompanyId && resolved.verifiedCompanyId !== targetCompanyId) {
              const healRes = await syncVerifiedOwnerFleet(pool, effectiveOrgId, resolved.verifiedCompanyId, resolved.offeredImos);
              if (healRes.synced_vessels_count > 0) {
                try {
                  await pool.query(
                    `UPDATE organizations SET linked_company_id = $1 WHERE id = $2;`,
                    [resolved.verifiedCompanyId, effectiveOrgId]
                  );
                  targetCompanyId = resolved.verifiedCompanyId;
                  syncRes = healRes;
                } catch (healErr) {
                  console.warn('[owner-fleet] Note updating healed linked_company_id on fleet fetch:', healErr);
                }
              }
            }
          }

          if (syncRes.synced_vessels_count > 0) {
            const rePositionsRes = await pool.query(`
              SELECT 
                p.id,
                p.organization_id,
                p.imo_number,
                p.open_port,
                p.open_date,
                p.public_zone_label,
                p.dwt_range_label,
                p.commercial_status,
                p.is_public_anonymized,
                p.notes,
                p.updated_at
              FROM owner_vessel_positions p
              WHERE p.organization_id = $1
              ORDER BY p.open_date ASC, p.updated_at DESC;
            `, [effectiveOrgId]);
            positions = rePositionsRes.rows;
          }
        }
      } catch (syncErr: any) {
        console.warn('[owner-fleet] Note syncing fleet on demand:', syncErr?.message || syncErr);
      }
    }

    // 2. Fetch all voyages for this organization (or matching IMO)
    const voyagesRes = await pool.query(`
      SELECT 
        v.id,
        v.contract_ref,
        v.current_status,
        v.current_phase,
        v.vessel_name,
        v.imo_number,
        v.mmsi,
        v.cargo_name,
        v.cargo_quantity_mt,
        v.pol_name,
        v.pod_name,
        v.dynamic_eta_at,
        v.route_progress_pct,
        v.demurrage_usd,
        v.port_costs_usd,
        v.closed_at,
        v.owner_org_id,
        v.charterer_org_id,
        v.ais_latitude,
        v.ais_longitude,
        v.ais_updated_at,
        v.remaining_distance_nm,
        v.average_speed_knots
      FROM voyages_tracking v
      WHERE v.owner_org_id = $1
      ORDER BY v.updated_at DESC;
    `, [effectiveOrgId]);

    const voyages = voyagesRes.rows;

    // Inspect available columns on vessels_master once to ensure resilience across environments
    let vmCols = new Set<string>();
    try {
      const colRes = await pool.query(
        `SELECT column_name FROM information_schema.columns WHERE LOWER(table_name) = 'vessels_master'`
      );
      vmCols = new Set<string>(colRes.rows.map((r: any) => String(r.column_name).toLowerCase()));
    } catch (_) {}

    const hasVmCol = (c: string) => vmCols.size === 0 || vmCols.has(c.toLowerCase());
    const selVmName = hasVmCol('vessel_name') ? 'vessel_name' : 'NULL AS vessel_name';
    const selVmDwt = hasVmCol('dwt') ? 'dwt' : 'NULL AS dwt';
    const selVmType = hasVmCol('vessel_type') ? 'vessel_type' : 'NULL AS vessel_type';
    const selVmFlag = hasVmCol('flag') ? 'flag' : 'NULL AS flag';
    const selVmYear = hasVmCol('year_built') ? 'year_built' : 'NULL AS year_built';
    const selVmGross = hasVmCol('gross_tonnage') ? 'gross_tonnage' : 'NULL AS gross_tonnage';
    const selVmNet = hasVmCol('net_tonnage') ? 'net_tonnage' : 'NULL AS net_tonnage';
    const selVmDraft = hasVmCol('draft_meters') ? 'draft_meters' : 'NULL AS draft_meters';
    const selVmLoa = hasVmCol('loa_meters') ? 'loa_meters' : 'NULL AS loa_meters';
    const selVmBeam = hasVmCol('beam_meters') ? 'beam_meters' : 'NULL AS beam_meters';
    const selVmLat = hasVmCol('latitude') ? 'latitude as vm_lat' : 'NULL AS vm_lat';
    const selVmLon = hasVmCol('longitude') ? 'longitude as vm_lon' : 'NULL AS vm_lon';
    const selVmOwner = hasVmCol('owner_manager') ? 'owner_manager' : 'NULL AS owner_manager';
    const selVmGears = hasVmCol('has_gears') ? 'has_gears' : 'NULL AS has_gears';
    const selVmMmsi = hasVmCol('mmsi') ? 'mmsi' : 'NULL AS mmsi';

    // Check if ais_vessels exists for reading cached positions
    let hasAisTable = false;
    try {
      const aCheck = await pool.query(`SELECT 1 FROM information_schema.tables WHERE LOWER(table_name) = 'ais_vessels' LIMIT 1;`);
      hasAisTable = Boolean(aCheck.rows && aCheck.rows.length > 0);
    } catch (_) {}

    // 3. For each position, enrich with technical particulars from vessels_master and live AIS from ais_vessels
    const fleet = await Promise.all(positions.map(async (pos) => {
      const imoStr = String(pos.imo_number).trim();
      const imoInt = parseInt(imoStr, 10);

      // Query vessels_master
      let vmRow: any = null;
      if (!isNaN(imoInt)) {
        const vmRes = await pool.query(`
          SELECT 
            ${selVmName},
            ${selVmDwt},
            ${selVmType},
            ${selVmFlag},
            ${selVmYear},
            ${selVmGross},
            ${selVmNet},
            ${selVmDraft},
            ${selVmLoa},
            ${selVmBeam},
            ${selVmLat},
            ${selVmLon},
            ${selVmOwner},
            ${selVmGears},
            ${selVmMmsi}
          FROM vessels_master
          WHERE imo_number = $1
          LIMIT 1;
        `, [imoInt]);
        vmRow = vmRes.rows[0] || null;
      }

      // Query ais_vessels for live coordinates
      let aisRow: any = null;
      if (hasAisTable) {
        try {
          const aisRes = await pool.query(`
            SELECT 
              latitude,
              longitude,
              last_seen_at,
              mmsi,
              vessel_name as ais_vessel_name
            FROM ais_vessels
            WHERE imo_number = $1
            ORDER BY last_seen_at DESC
            LIMIT 1;
          `, [imoStr]);
          aisRow = aisRes.rows[0] || null;
        } catch (_) {}
      }

      // Match active voyage if any
      const activeVoyage = voyages.find(v => 
        String(v.imo_number).trim() === imoStr && !v.closed_at
      ) || null;

      // Determine final coordinates: live AIS > voyage AIS > vessels_master
      const latitude = aisRow?.latitude ?? activeVoyage?.ais_latitude ?? vmRow?.vm_lat ?? null;
      const longitude = aisRow?.longitude ?? activeVoyage?.ais_longitude ?? vmRow?.vm_lon ?? null;

      // Determine status category: OPEN vs EN_OPERATIVA
      const isCommerciallyOpen = pos.commercial_status === 'OPEN';
      const hasOngoingVoyage = activeVoyage !== null;
      const statusCategory = (isCommerciallyOpen && !hasOngoingVoyage) ? 'OPEN' : 'EN_OPERATIVA';

      return {
        id: pos.id,
        positionId: pos.id,
        imoNumber: pos.imo_number,
        vesselName: vmRow?.vessel_name || aisRow?.ais_vessel_name || `M/V Buque IMO ${pos.imo_number}`,
        openPort: pos.open_port,
        openDate: pos.open_date ? String(pos.open_date).slice(0, 10) : '',
        commercialStatus: pos.commercial_status,
        statusCategory, // 'OPEN' | 'EN_OPERATIVA'
        publicZoneLabel: pos.public_zone_label || 'Zona Comercial Fletamento',
        dwtRangeLabel: pos.dwt_range_label || (vmRow?.dwt ? `${Math.round(vmRow.dwt / 1000)}k MT` : 'Handysize / Bulker'),
        isPublicAnonymized: pos.is_public_anonymized,
        notes: pos.notes || '',
        updatedAt: pos.updated_at,
        // Technical particulars
        dwt: vmRow?.dwt || null,
        vesselType: vmRow?.vessel_type || 'Bulk Carrier',
        flag: vmRow?.flag || null,
        yearBuilt: vmRow?.year_built || null,
        draftMeters: vmRow?.draft_meters || null,
        loaMeters: vmRow?.loa_meters || null,
        beamMeters: vmRow?.beam_meters || null,
        hasGears: vmRow?.has_gears ?? true,
        // Live positioning
        latitude,
        longitude,
        lastSeenAt: aisRow?.last_seen_at || activeVoyage?.ais_updated_at || null,
        mmsi: aisRow?.mmsi || vmRow?.mmsi || activeVoyage?.mmsi || null,
        // Active Voyage & SOF
        activeVoyage: activeVoyage ? {
          contractRef: activeVoyage.contract_ref,
          currentStatus: activeVoyage.current_status,
          currentPhase: activeVoyage.current_phase,
          cargoName: activeVoyage.cargo_name,
          cargoQuantityMt: activeVoyage.cargo_quantity_mt,
          polName: activeVoyage.pol_name,
          podName: activeVoyage.pod_name,
          dynamicEtaAt: activeVoyage.dynamic_eta_at,
          routeProgressPct: activeVoyage.route_progress_pct,
          demurrageUsd: activeVoyage.demurrage_usd,
        } : null,
      };
    }));

    return Response.json({
      success: true,
      organizationId: effectiveOrgId,
      organization: {
        id: session.organizationId,
        name: session.orgName,
        orgType: session.orgType,
        subscriptionStatus: session.subscriptionStatus,
        vettingStatus: session.vettingStatus,
      },
      user: {
        userId: session.userId,
        email: session.email,
        fullName: session.fullName,
        role: session.role,
      },
      fleet,
      voyages,
      stats: {
        totalVessels: fleet.length,
        openCount: fleet.filter(v => v.statusCategory === 'OPEN').length,
        operationalCount: fleet.filter(v => v.statusCategory === 'EN_OPERATIVA').length,
        activeVoyagesCount: voyages.filter(v => !v.closed_at).length,
      }
    }, {
      headers: {
        'Cache-Control': 'no-store, no-cache, must-revalidate',
        'Access-Control-Allow-Origin': '*',
      }
    });

  } catch (error: any) {
    console.error('[owner-fleet] Error retrieving fleet:', error);
    return Response.json({
      success: false,
      error: `Error de servidor al consultar flota: ${error?.message || 'Error desconocido'}`
    }, { status: 500 });
  }
};
