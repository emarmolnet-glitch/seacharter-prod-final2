import type { Config, Context } from '@netlify/functions';
import { getPool } from '../../db/index.js';
import { authenticateOwnerRequest, checkTenantAccess, resolveEffectiveOrgId } from './_shared/owner-auth-helper.js';

export default async (request: Request, context: Context) => {
  // CORS Preflight
  if (request.method === 'OPTIONS') {
    return new Response(null, {
      status: 204,
      headers: {
        'Access-Control-Allow-Origin': '*',
        'Access-Control-Allow-Methods': 'GET, POST, OPTIONS',
        'Access-Control-Allow-Headers': 'Content-Type, Authorization, x-user-id, x-organization-id, x-role',
      },
    });
  }

  const auth = await authenticateOwnerRequest(request);
  if (!auth.session) {
    return Response.json({ success: false, error: auth.error }, { status: auth.status });
  }

  const session = auth.session;
  const pool = getPool();
  const url = new URL(request.url);

  // Parse path: /api/v1/owner/inquiries/:id/decision or /api/v1/owner/inquiries
  const segments = url.pathname.split('/').filter(Boolean);
  const inqIdx = segments.indexOf('inquiries');
  const pathId = inqIdx >= 0 && segments.length > inqIdx + 1 ? segments[inqIdx + 1] : null;
  const inquiryId = (context?.params as any)?.id || pathId;
  const isDecisionAction = url.pathname.endsWith('/decision') || (inqIdx >= 0 && segments.length > inqIdx + 2 && segments[inqIdx + 2] === 'decision');

  try {
    // ------------------------------------------------------------------------
    // GET /api/v1/owner/inquiries -> List cargo inquiries with vetting snapshots
    // ------------------------------------------------------------------------
    if (request.method === 'GET') {
      const effectiveOrgId = resolveEffectiveOrgId(request, session);

      const inqRes = await pool.query(`
        SELECT 
          ci.id,
          ci.position_id,
          ci.owner_org_id,
          ci.charterer_org_id,
          ci.cargo_product,
          ci.cargo_qty_mt,
          ci.pol_name,
          ci.pod_name,
          ci.laycan_start,
          ci.laycan_end,
          ci.vetting_snapshot_json,
          ci.status,
          ci.created_at,
          p.imo_number,
          p.open_port,
          p.open_date,
          p.commercial_status,
          p.dwt_range_label,
          o.name as charterer_name,
          o.vetting_status as charterer_vetting_status
        FROM cargo_inquiries ci
        JOIN owner_vessel_positions p ON ci.position_id = p.id
        LEFT JOIN organizations o ON ci.charterer_org_id = o.id
        WHERE ci.owner_org_id = $1
        ORDER BY ci.created_at DESC;
      `, [effectiveOrgId]);

      // Enrich with vessel name from vessels_master
      const inquiries = await Promise.all(inqRes.rows.map(async (row) => {
        let vesselName = `M/V IMO ${row.imo_number}`;
        const imoInt = parseInt(String(row.imo_number), 10);
        if (!isNaN(imoInt)) {
          const vm = await pool.query('SELECT vessel_name FROM vessels_master WHERE imo_number = $1 LIMIT 1;', [imoInt]);
          if (vm.rows[0]?.vessel_name) {
            vesselName = vm.rows[0].vessel_name;
          }
        }

        return {
          id: row.id,
          positionId: row.position_id,
          ownerOrgId: row.owner_org_id,
          chartererOrgId: row.charterer_org_id,
          chartererName: row.charterer_name || 'Fletador Internacional',
          chartererVettingStatus: row.charterer_vetting_status || 'VERIFIED',
          cargoProduct: row.cargo_product,
          cargoQtyMt: Number(row.cargo_qty_mt) || 0,
          polName: row.pol_name,
          podName: row.pod_name,
          laycanStart: row.laycan_start ? String(row.laycan_start).slice(0, 10) : null,
          laycanEnd: row.laycan_end ? String(row.laycan_end).slice(0, 10) : null,
          vettingSnapshot: row.vetting_snapshot_json || {},
          status: row.status, // 'PENDING' | 'QUOTED' | 'REJECTED'
          createdAt: row.created_at,
          vessel: {
            imoNumber: row.imo_number,
            vesselName,
            openPort: row.open_port,
            openDate: row.open_date ? String(row.open_date).slice(0, 10) : null,
            commercialStatus: row.commercial_status,
            dwtRangeLabel: row.dwt_range_label,
          }
        };
      }));

      return Response.json({
        success: true,
        organizationId: effectiveOrgId,
        inquiries,
        stats: {
          total: inquiries.length,
          pending: inquiries.filter(i => i.status === 'PENDING').length,
          quoted: inquiries.filter(i => i.status === 'QUOTED').length,
          rejected: inquiries.filter(i => i.status === 'REJECTED').length,
        }
      }, {
        headers: {
          'Cache-Control': 'no-store, no-cache, must-revalidate',
          'Access-Control-Allow-Origin': '*',
        }
      });
    }

    // ------------------------------------------------------------------------
    // POST /api/v1/owner/inquiries/:id/decision -> QUOTED or REJECTED
    // ------------------------------------------------------------------------
    if (request.method === 'POST') {
      if (!inquiryId) {
        return Response.json({ success: false, error: 'Debe especificar el ID de la consulta.' }, { status: 400 });
      }

      // Fetch existing inquiry
      const existingRes = await pool.query(
        'SELECT * FROM cargo_inquiries WHERE id = $1;',
        [inquiryId]
      );

      if (existingRes.rows.length === 0) {
        return Response.json({ success: false, error: 'Consulta de carga no encontrada (HTTP 404).' }, { status: 404 });
      }

      const existing = existingRes.rows[0];

      // Multi-tenant check: strict 403 on cross-organization access
      if (!checkTenantAccess(session, existing.owner_org_id)) {
        return Response.json({
          success: false,
          error: 'Acceso denegado: No tiene permisos sobre consultas de otra organización (HTTP 403 Forbidden).'
        }, { status: 403 });
      }

      let body: any = {};
      try {
        body = await request.json();
      } catch {
        return Response.json({ success: false, error: 'Cuerpo de solicitud JSON no válido (HTTP 400)' }, { status: 400 });
      }

      const decision = String(body.decision || body.status || '').trim().toUpperCase();

      if (!['QUOTED', 'REJECTED'].includes(decision)) {
        return Response.json({
          success: false,
          error: `Decisión no válida: "${decision}". Se requiere "QUOTED" o "REJECTED".`
        }, { status: 400 });
      }

      // Update vetting_snapshot_json with decision details if provided
      let currentSnapshot = existing.vetting_snapshot_json || {};
      if (typeof currentSnapshot === 'object') {
        currentSnapshot = {
          ...currentSnapshot,
          ownerDecision: {
            decision,
            decidedAt: new Date().toISOString(),
            decidedByUserId: session.userId,
            decidedByEmail: session.email,
            notes: body.notes || null,
            quoteFreightUsd: body.quote_freight_usd || body.quoteFreightUsd || null,
          }
        };
      }

      const updateRes = await pool.query(`
        UPDATE cargo_inquiries
        SET 
          status = $1,
          vetting_snapshot_json = $2::jsonb
        WHERE id = $3
        RETURNING *;
      `, [decision, JSON.stringify(currentSnapshot), inquiryId]);

      const updated = updateRes.rows[0];

      return Response.json({
        success: true,
        message: decision === 'QUOTED'
          ? 'Consulta de carga marcada como COTIZADA (QUOTED) exitosamente.'
          : 'Consulta de carga RECHAZADA (REJECTED) exitosamente.',
        inquiry: updated,
      }, {
        headers: { 'Access-Control-Allow-Origin': '*' }
      });
    }

    return Response.json({ success: false, error: 'Método no permitido (HTTP 405)' }, { status: 405 });

  } catch (error: any) {
    console.error('[owner-inquiries] Error handling inquiries:', error);
    return Response.json({
      success: false,
      error: `Error de servidor: ${error?.message || 'Error desconocido'}`
    }, { status: 500 });
  }
};

export const config: Config = {
  path: [
    '/api/v1/owner/inquiries',
    '/api/v1/owner/inquiries/:id/decision',
    '/api/v1/owner/inquiries/:id',
  ],
};
