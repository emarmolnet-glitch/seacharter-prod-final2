import type { Context } from '@netlify/functions';
import { getPool } from '../../db/index.js';
import { authenticateOwnerRequest, resolveEffectiveOrgId } from './_shared/owner-auth-helper.js';
import { syncVerifiedOwnerFleet, ensureFleetSyncColumns, resolveVerifiedCompanyFromInvites, normalizeCompanyName } from './_shared/owner-fleet-sync.js';
import { classifyVesselAisIntelligence, computeFleetAisSummary, buildVesselOpenSuggestion } from './_shared/ais-draft-intelligence.js';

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

    let autolinkAttempted = false;
    let autolinkSyncedCount = positions.length;
    let autolinkLastError: string | null = null;
    let currentLinkedCompanyId: string | null = null;
    const orgNameNormalized = normalizeCompanyName(session.orgName || '');

    // Si aún no tiene buques registrados pero tiene invitación, linked_company_id o razón social verificada, sincronizar su flota automáticamente
    if (positions.length === 0) {
      autolinkAttempted = true;
      try {
        await ensureFleetSyncColumns(pool);

        const orgRes = await pool.query(
          `SELECT name, linked_company_id FROM organizations WHERE id = $1;`,
          [effectiveOrgId]
        );
        const orgRow = orgRes.rows[0];
        let targetCompanyId = orgRow?.linked_company_id || null;
        currentLinkedCompanyId = targetCompanyId;
        const orgName = orgRow?.name || session.orgName || '';
        let offeredImos: string[] = [];

        // Si linked_company_id es NULL o no tiene buques en vessels_master, auto-resolver o autocurar
        if (session.email || orgName) {
          if (!targetCompanyId) {
            const resolved = await resolveVerifiedCompanyFromInvites(pool, session.email || '', null, orgName);
            if (resolved.verifiedCompanyId) {
              targetCompanyId = resolved.verifiedCompanyId;
              currentLinkedCompanyId = targetCompanyId;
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
              const resolved = await resolveVerifiedCompanyFromInvites(pool, session.email || '', null, orgName);
              if (resolved.verifiedCompanyId && resolved.verifiedCompanyId !== targetCompanyId) {
                try {
                  await pool.query(
                    `UPDATE organizations SET linked_company_id = $1 WHERE id = $2;`,
                    [resolved.verifiedCompanyId, effectiveOrgId]
                  );
                  targetCompanyId = resolved.verifiedCompanyId;
                  currentLinkedCompanyId = targetCompanyId;
                  offeredImos = resolved.offeredImos || [];
                } catch (upErr) {
                  console.warn('[owner-fleet] Note updating healed linked_company_id:', upErr);
                }
              }
            }
          }
        }

        if (targetCompanyId || offeredImos.length > 0) {
          let syncRes = await syncVerifiedOwnerFleet(pool, effectiveOrgId, targetCompanyId, offeredImos, orgName);
          autolinkSyncedCount = syncRes.synced_vessels_count;
          if (syncRes.error) autolinkLastError = syncRes.error;

          // Autocuración: si dio 0 buques pero resolveVerifiedCompanyFromInvites resolvió un verifiedCompanyId distinto con buques:
          if (syncRes.synced_vessels_count === 0 && session.email) {
            const resolved = await resolveVerifiedCompanyFromInvites(pool, session.email, null, orgName);
            if (resolved.verifiedCompanyId && resolved.verifiedCompanyId !== targetCompanyId) {
              const healRes = await syncVerifiedOwnerFleet(pool, effectiveOrgId, resolved.verifiedCompanyId, resolved.offeredImos, orgName);
              if (healRes.synced_vessels_count > 0) {
                try {
                  await pool.query(
                    `UPDATE organizations SET linked_company_id = $1 WHERE id = $2;`,
                    [resolved.verifiedCompanyId, effectiveOrgId]
                  );
                  targetCompanyId = resolved.verifiedCompanyId;
                  currentLinkedCompanyId = targetCompanyId;
                  syncRes = healRes;
                  autolinkSyncedCount = healRes.synced_vessels_count;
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
            autolinkSyncedCount = positions.length;
          }
        }
      } catch (syncErr: any) {
        autolinkLastError = syncErr?.message ? String(syncErr.message) : String(syncErr);
        console.warn('[owner-fleet] Note syncing fleet on demand:', syncErr?.message || syncErr);
      }
    } else {
      try {
        const orgRes = await pool.query(
          `SELECT linked_company_id FROM organizations WHERE id = $1;`,
          [effectiveOrgId]
        );
        currentLinkedCompanyId = orgRes.rows[0]?.linked_company_id || null;
      } catch (_) {}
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

    // 1. Batch query vessels_master for all unique IMOs in fleet
    const imoInts = Array.from(
      new Set(
        positions
          .map((p) => parseInt(String(p.imo_number).trim(), 10))
          .filter((n) => !isNaN(n))
      )
    );

    const vmMapByImo = new Map<number, any>();
    if (imoInts.length > 0) {
      try {
        const vmRes = await pool.query(
          `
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
            ${selVmMmsi},
            imo_number
          FROM vessels_master
          WHERE imo_number = ANY($1::int[]);
        `,
          [imoInts]
        );
        for (const row of vmRes.rows) {
          if (row.imo_number !== null && row.imo_number !== undefined) {
            vmMapByImo.set(Number(row.imo_number), row);
          }
        }
      } catch (vmErr) {
        console.warn('[owner-fleet] Note batch querying vessels_master:', vmErr);
      }
    }

    // 2. Defensive inspection of ais_vessels columns and batch query
    let aisCols = new Set<string>();
    let hasAisTable = false;
    try {
      const aCheck = await pool.query(
        `SELECT 1 FROM information_schema.tables WHERE LOWER(table_name) = 'ais_vessels' LIMIT 1;`
      );
      hasAisTable = Boolean(aCheck.rows && aCheck.rows.length > 0);
      if (hasAisTable) {
        const colRes = await pool.query(
          `SELECT column_name FROM information_schema.columns WHERE LOWER(table_name) = 'ais_vessels'`
        );
        aisCols = new Set<string>(colRes.rows.map((r: any) => String(r.column_name).toLowerCase()));
      }
    } catch (_) {}

    const hasAisCol = (c: string) => aisCols.has(c.toLowerCase());
    const selAisImo = hasAisCol('imo_number') ? 'imo_number::text' : 'NULL AS imo_number';
    const selAisMmsi = hasAisCol('mmsi') ? 'mmsi::text' : 'NULL AS mmsi';
    const selAisLat = hasAisCol('latitude') ? 'latitude' : 'NULL AS latitude';
    const selAisLon = hasAisCol('longitude') ? 'longitude' : 'NULL AS longitude';
    const selAisName = hasAisCol('vessel_name') ? 'vessel_name AS ais_vessel_name' : 'NULL AS ais_vessel_name';
    const selAisSpeed = hasAisCol('speed')
      ? 'speed'
      : hasAisCol('sog')
      ? 'sog AS speed'
      : 'NULL AS speed';
    const selAisDraught = hasAisCol('draught')
      ? 'draught'
      : hasAisCol('draft_meters')
      ? 'draft_meters AS draught'
      : 'NULL AS draught';
    const selAisNavStatus = hasAisCol('navigational_status')
      ? 'navigational_status'
      : hasAisCol('status')
      ? 'status AS navigational_status'
      : 'NULL AS navigational_status';
    const selAisDest = hasAisCol('destination') ? 'destination' : 'NULL AS destination';
    const selAisEta = hasAisCol('eta') ? 'eta' : 'NULL AS eta';
    const selAisLastSeen = hasAisCol('last_seen_at')
      ? 'last_seen_at'
      : hasAisCol('updated_at')
      ? 'updated_at AS last_seen_at'
      : 'NULL AS last_seen_at';
    const selAisRaw = hasAisCol('raw_data') ? 'raw_data' : 'NULL AS raw_data';

    const orderClause = hasAisCol('last_seen_at')
      ? hasAisCol('updated_at')
        ? 'ORDER BY COALESCE(last_seen_at, updated_at) DESC NULLS LAST'
        : 'ORDER BY last_seen_at DESC NULLS LAST'
      : hasAisCol('updated_at')
      ? 'ORDER BY updated_at DESC NULLS LAST'
      : '';

    const imoStrs = Array.from(new Set(positions.map((p) => String(p.imo_number).trim()).filter(Boolean)));
    const mmsiStrs = Array.from(
      new Set(
        Array.from(vmMapByImo.values())
          .map((vm) => (vm?.mmsi ? String(vm.mmsi).trim() : ''))
          .filter(Boolean)
      )
    );

    const aisMapByImo = new Map<string, any>();
    const aisMapByMmsi = new Map<string, any>();

    if (hasAisTable && (imoStrs.length > 0 || mmsiStrs.length > 0)) {
      try {
        const whereClauses: string[] = [];
        const params: any[] = [];

        if (hasAisCol('imo_number') && imoStrs.length > 0) {
          params.push(imoStrs);
          whereClauses.push(`imo_number::text = ANY($${params.length}::text[])`);
        }
        if (hasAisCol('mmsi') && mmsiStrs.length > 0) {
          params.push(mmsiStrs);
          whereClauses.push(`mmsi::text = ANY($${params.length}::text[])`);
        }

        if (whereClauses.length > 0) {
          const aisRes = await pool.query(
            `
            SELECT 
              ${selAisImo},
              ${selAisMmsi},
              ${selAisName},
              ${selAisLat},
              ${selAisLon},
              ${selAisSpeed},
              ${selAisDraught},
              ${selAisNavStatus},
              ${selAisDest},
              ${selAisEta},
              ${selAisLastSeen},
              ${selAisRaw}
            FROM ais_vessels
            WHERE ${whereClauses.join(' OR ')}
            ${orderClause};
          `,
            params
          );

          for (const r of aisRes.rows) {
            const rImo = r.imo_number ? String(r.imo_number).trim() : '';
            const rMmsi = r.mmsi ? String(r.mmsi).trim() : '';
            if (rImo && !aisMapByImo.has(rImo)) {
              aisMapByImo.set(rImo, r);
            }
            if (rMmsi && !aisMapByMmsi.has(rMmsi)) {
              aisMapByMmsi.set(rMmsi, r);
            }
          }
        }
      } catch (aisErr) {
        console.warn('[owner-fleet] Note batch querying ais_vessels:', aisErr);
      }
    }

    // 3. Batch UN/LOCODE resolution via ports_master
    const unlocodeCandidates = new Set<string>();
    for (const r of aisMapByImo.values()) {
      const d = r.destination || (r.raw_data && (r.raw_data.destination || r.raw_data.Destination));
      if (d && typeof d === 'string') {
        const m = d.trim().replace(/^[\s>.:=~/_\\-]+/, '').match(/^([A-Za-z]{2})\s*([A-Za-z0-9]{3})/);
        if (m) unlocodeCandidates.add((m[1] + m[2]).toUpperCase());
      }
    }
    for (const vm of vmMapByImo.values()) {
      const d = vm?.current_destination;
      if (d && typeof d === 'string') {
        const m = d.trim().replace(/^[\s>.:=~/_\\-]+/, '').match(/^([A-Za-z]{2})\s*([A-Za-z0-9]{3})/);
        if (m) unlocodeCandidates.add((m[1] + m[2]).toUpperCase());
      }
    }

    const portsByCode: Record<string, string> = {};
    if (unlocodeCandidates.size > 0) {
      try {
        const pCheck = await pool.query(
          `SELECT 1 FROM information_schema.tables WHERE LOWER(table_name) = 'ports_master' LIMIT 1;`
        );
        if (pCheck.rows && pCheck.rows.length > 0) {
          const pRes = await pool.query(
            `SELECT unlocode, port_name, country_code FROM ports_master WHERE UPPER(unlocode) = ANY($1::text[]);`,
            [Array.from(unlocodeCandidates)]
          );
          for (const row of pRes.rows) {
            if (row.unlocode) {
              const code = String(row.unlocode).toUpperCase();
              const country = row.country_code ? ` (${row.country_code})` : '';
              portsByCode[code] = `${row.port_name || code}${country}`;
            }
          }
        }
      } catch (pErr) {
        console.warn('[owner-fleet] Note resolving ports_master:', pErr);
      }
    }

    // 4. For each position, assemble enriched vessel data with AIS intelligence
    const fleet = positions.map((pos) => {
      const imoStr = String(pos.imo_number).trim();
      const imoInt = parseInt(imoStr, 10);
      const vmRow = !isNaN(imoInt) ? (vmMapByImo.get(imoInt) || null) : null;
      const mmsiCandidate = vmRow?.mmsi ? String(vmRow.mmsi).trim() : '';
      const aisRow = aisMapByImo.get(imoStr) || (mmsiCandidate ? aisMapByMmsi.get(mmsiCandidate) : null) || null;

      // Match active voyage if any
      const activeVoyage =
        voyages.find((v) => String(v.imo_number).trim() === imoStr && !v.closed_at) || null;

      // Determine final coordinates: live AIS > voyage AIS > vessels_master
      const latitude = aisRow?.latitude ?? activeVoyage?.ais_latitude ?? vmRow?.vm_lat ?? null;
      const longitude = aisRow?.longitude ?? activeVoyage?.ais_longitude ?? vmRow?.vm_lon ?? null;

      // Extract raw telemetry defensively
      const rawDraught =
        aisRow?.draught ??
        aisRow?.raw_data?.draught ??
        aisRow?.raw_data?.draft ??
        aisRow?.raw_data?.Draught ??
        null;
      const rawSpeed =
        aisRow?.speed ??
        aisRow?.raw_data?.speed ??
        aisRow?.raw_data?.sog ??
        aisRow?.raw_data?.SOG ??
        activeVoyage?.average_speed_knots ??
        null;
      const rawNav =
        aisRow?.navigational_status ??
        aisRow?.raw_data?.navigational_status ??
        aisRow?.raw_data?.nav_status ??
        aisRow?.raw_data?.NavigationalStatus ??
        null;
      const rawDest =
        aisRow?.destination ??
        aisRow?.raw_data?.destination ??
        aisRow?.raw_data?.Destination ??
        vmRow?.current_destination ??
        null;
      const rawEta =
        aisRow?.eta ??
        aisRow?.raw_data?.eta ??
        aisRow?.raw_data?.ETA ??
        activeVoyage?.dynamic_eta_at ??
        vmRow?.eta ??
        null;
      const rawDate = aisRow?.last_seen_at ?? activeVoyage?.ais_updated_at ?? null;

      const aisIntelligence = classifyVesselAisIntelligence({
        currentDraught: rawDraught,
        maxDraft: vmRow?.draft_meters ?? null,
        sog: rawSpeed,
        navStatus: rawNav,
        rawDestination: rawDest,
        eta: rawEta,
        aisUpdatedAt: rawDate,
        portsByCode,
      });

      // Commercial Availability & 1-Click AIS Open Suggestion
      const hasOngoingVoyage = activeVoyage !== null;
      const {
        isAutoSyncedUnconfirmed,
        commercialAvailability,
        isOpenConfirmed,
        openSuggestion,
      } = buildVesselOpenSuggestion({
        aisIntelligence,
        commercialStatus: pos.commercial_status,
        openPort: pos.open_port,
        notes: pos.notes,
        hasActiveVoyage: hasOngoingVoyage,
      });

      const statusCategory = isOpenConfirmed ? 'OPEN' : (commercialAvailability === 'EN_OPERATIVA' ? 'EN_OPERATIVA' : 'UNCONFIRMED');

      // Suppress fictitious openPort and openDate for auto-synced or unconfirmed vessels
      const shouldSuppressOpenDetails = isAutoSyncedUnconfirmed || (!isOpenConfirmed && commercialAvailability !== 'EN_OPERATIVA');
      const resolvedOpenPort = shouldSuppressOpenDetails ? null : pos.open_port;
      const resolvedOpenDate = shouldSuppressOpenDetails ? '' : (pos.open_date ? String(pos.open_date).slice(0, 10) : '');

      return {
        id: pos.id,
        positionId: pos.id,
        imoNumber: pos.imo_number,
        vesselName: vmRow?.vessel_name || aisRow?.ais_vessel_name || `M/V Buque IMO ${pos.imo_number}`,
        openPort: resolvedOpenPort,
        openDate: resolvedOpenDate,
        commercialStatus: pos.commercial_status,
        commercialAvailability,
        isOpenConfirmed,
        openSuggestion,
        statusCategory, // 'OPEN' | 'EN_OPERATIVA' | 'UNCONFIRMED'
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
        activeVoyage: activeVoyage
          ? {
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
            }
          : null,
        // AIS Draft & Kinematic Intelligence
        aisIntelligence,
      };
    });

    const fleetAisSummary = computeFleetAisSummary(fleet);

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
      sync_diagnostics: {
        linked_company_id: currentLinkedCompanyId,
        org_name_normalized: orgNameNormalized,
        autolink_attempted: autolinkAttempted,
        synced_count: autolinkSyncedCount,
        last_error: autolinkLastError,
      },
      fleet,
      voyages,
      fleetAisSummary,
      stats: {
        totalVessels: fleet.length,
        openCount: fleet.filter(v => v.isOpenConfirmed).length,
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
