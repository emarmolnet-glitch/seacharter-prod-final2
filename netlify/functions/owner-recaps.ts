import type { Context } from '@netlify/functions';
import { getPool } from '../../db/index.js';
import { authenticateOwnerRequest, resolveEffectiveOrgId } from './_shared/owner-auth-helper.js';
import { sanitizeRecapForPortal } from './owner-inquiries.js';

export default async (request: Request, _context: Context) => {
  // CORS Preflight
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
    let portalRecaps: any[] = [];

    // Multi-tenant isolation: strictly filter recaps belonging to this owner organization
    if (effectiveOrgId) {
      try {
        // 1. Fixture recaps linked to cargo inquiries owned by this organization
        const frRes = await pool.query(`
          SELECT fr.*, ci.pol_name, ci.pod_name, ci.cargo_product, ci.cargo_qty_mt, ci.freight_terms
          FROM fixture_recaps fr
          JOIN cargo_inquiries ci ON fr.inquiry_id = ci.id
          WHERE ci.owner_org_id = $1
          ORDER BY fr.updated_at DESC, fr.id DESC
          LIMIT 50;
        `, [effectiveOrgId]);

        // 2. Broker fixtures linked to cargo inquiries owned by this organization where recap was initiated
        const bfRes = await pool.query(`
          SELECT bf.*
          FROM broker_fixtures bf
          JOIN cargo_inquiries ci ON (bf.charterer_cargo_id = ci.id::text OR bf.id::text = ci.broker_fixture_id::text)
          WHERE ci.owner_org_id = $1
            AND (bf.owner_recap_status IS NOT NULL OR bf.final_recap_sent_at IS NOT NULL)
          ORDER BY bf.updated_at DESC
          LIMIT 50;
        `, [effectiveOrgId]);

        const combinedRaw = [...(frRes.rows || []), ...(bfRes.rows || [])];
        const seenIds = new Set<string>();
        for (const raw of combinedRaw) {
          const sanitized = sanitizeRecapForPortal(raw, 'owner');
          if (sanitized && sanitized.id && !seenIds.has(String(sanitized.id))) {
            seenIds.add(String(sanitized.id));
            portalRecaps.push(sanitized);
          }
        }
      } catch (dbErr) {
        console.warn('[owner-recaps] Note querying scoped fixture_recaps:', dbErr);
        portalRecaps = [];
      }
    }

    return Response.json({
      success: true,
      organizationId: effectiveOrgId,
      recaps: portalRecaps,
      count: portalRecaps.length,
    }, {
      headers: {
        'Cache-Control': 'no-store, no-cache, must-revalidate',
        'Access-Control-Allow-Origin': '*',
      },
    });
  } catch (error: any) {
    console.error('[owner-recaps] Error retrieving recaps:', error);
    return Response.json({
      success: false,
      error: `Error de servidor al consultar recaps: ${error?.message || 'Error desconocido'}`
    }, { status: 500 });
  }
};
