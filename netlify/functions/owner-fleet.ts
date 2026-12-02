import type { Config, Context } from '@netlify/functions';
import { getPool } from '../../db/index.js';
import { authenticateOwnerRequest, resolveEffectiveOrgId } from './_shared/owner-auth-helper.js';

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

    const positions = positionsRes.rows;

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

    // 3. For each position, enrich with technical particulars from vessels_master and live AIS from ais_vessels
    const fleet = await Promise.all(positions.map(async (pos) => {
      const imoStr = String(pos.imo_number).trim();
      const imoInt = parseInt(imoStr, 10);

      // Query vessels_master
      let vmRow: any = null;
      if (!isNaN(imoInt)) {
        const vmRes = await pool.query(`
          SELECT 
            vessel_name,
            dwt,
            vessel_type,
            flag,
            year_built,
            gross_tonnage,
            net_tonnage,
            draft_meters,
            loa_meters,
            beam_meters,
            latitude as vm_lat,
            longitude as vm_lon,
            owner_manager,
            has_gears,
            mmsi
          FROM vessels_master
          WHERE imo_number = $1
          LIMIT 1;
        `, [imoInt]);
        vmRow = vmRes.rows[0] || null;
      }

      // Query ais_vessels for live coordinates
      let aisRow: any = null;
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

export const config: Config = {
  path: '/api/v1/owner/fleet',
};
