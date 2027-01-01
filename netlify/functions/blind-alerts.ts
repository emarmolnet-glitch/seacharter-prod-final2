import type { Context } from '@netlify/functions';
import { getPool } from '../../db/index.js';
import { extractOwnerSession, requireSessionForEndpoint } from './_shared/owner-auth-helper.js';
import {
  ensureBlindAlertsTable,
  sanitizeBlindText,
  emitBlindAlert,
} from './_shared/blind-alerts-helper.js';

export { sanitizeBlindText, emitBlindAlert };

function getCorsHeaders(req: Request) {
  const origin = req.headers.get('origin') || '';
  const headers: Record<string, string> = {
    'Content-Type': 'application/json; charset=utf-8',
    'Cache-Control': 'no-store, no-cache, must-revalidate',
    Pragma: 'no-cache',
    Expires: '0',
    'Access-Control-Allow-Methods': 'GET, POST, OPTIONS',
    'Access-Control-Allow-Headers': 'Content-Type, Authorization, x-role, x-user-id, x-organization-id, X-Requested-With',
    Vary: 'Origin',
  };
  if (origin) {
    headers['Access-Control-Allow-Origin'] = origin;
    headers['Access-Control-Allow-Credentials'] = 'true';
  } else {
    headers['Access-Control-Allow-Origin'] = '*';
  }
  return headers;
}

function normalizeAlertRole(role?: string | null): string {
  const r = String(role || '').trim().toUpperCase();
  if (['SHIPPER', 'FLETADOR', 'CHARTERER'].includes(r)) return 'CHARTERER';
  if (['OWNER', 'ARMADOR', 'SHIPOWNER'].includes(r)) return 'OWNER';
  return r || 'BROKER';
}

export default async function handler(request: Request, context: Context) {
  const cors = getCorsHeaders(request);

  if (request.method === 'OPTIONS') {
    return new Response(null, { status: 204, headers: cors });
  }

  const auth = await requireSessionForEndpoint(request);
  if (!auth.ok) {
    return new Response(
      JSON.stringify({ success: false, error: 'Autenticación requerida. (401 Unauthorized)' }),
      { status: 401, headers: cors }
    );
  }
  const session = auth.session!;

  // x-role solo puede sobreescribir la sesión de un SUPER_ADMIN. userRole se comparte entre GET y POST.
  const headerRole = request.headers.get('x-role');
  const userRole = normalizeAlertRole(session.role === 'SUPER_ADMIN' && headerRole ? headerRole : session.role);
  const userId = session.userId || session.id || session.email || null;

  const pool = getPool();
  await ensureBlindAlertsTable(pool);

  const url = new URL(request.url);

  // --- GET Endpoint ---
  if (request.method === 'GET') {
    try {
      const unreadOnly = url.searchParams.get('unreadOnly') === 'true';
      const limit = Math.min(parseInt(url.searchParams.get('limit') || '30', 10), 100);

      const allowedRoles = (userRole === 'BROKER' || userRole === 'SUPER_ADMIN')
        ? ['BROKER', 'ALL']
        : [userRole, 'ALL'];

      let query = `
        SELECT * FROM commercial_blind_alerts
        WHERE target_role = ANY($1::text[])
          AND ($2::text IS NULL OR target_user_id IS NULL OR target_user_id = $2)
      `;
      const params: any[] = [allowedRoles, userId];

      if (unreadOnly) {
        query += ` AND is_read = FALSE`;
      }

      query += ` ORDER BY created_at DESC LIMIT $3`;
      params.push(limit);

      const res = await pool.query(query, params);

      const countRes = await pool.query(
        `SELECT COUNT(*)::int AS count FROM commercial_blind_alerts
         WHERE target_role = ANY($1::text[])
           AND ($2::text IS NULL OR target_user_id IS NULL OR target_user_id = $2)
           AND is_read = FALSE`,
        [allowedRoles, userId]
      );
      const unreadCount = countRes.rows?.[0]?.count || 0;

      return new Response(
        JSON.stringify({
          success: true,
          alerts: res.rows || [],
          unreadCount,
        }),
        { status: 200, headers: cors }
      );
    } catch (err: any) {
      console.error('[blind-alerts] GET error:', err);
      return new Response(
        JSON.stringify({ success: false, error: err.message || 'Error al obtener alertas ciegas' }),
        { status: 500, headers: cors }
      );
    }
  }

  // --- POST Endpoint ---
  if (request.method === 'POST') {
    try {
      const body = await request.json().catch(() => ({}));
      const { action } = body;

      if (action === 'MARK_READ') {
        const { alertId } = body;
        if (!alertId) {
          return new Response(
            JSON.stringify({ success: false, error: 'alertId es requerido' }),
            { status: 400, headers: cors }
          );
        }

        const allowedRoles = (userRole === 'BROKER' || userRole === 'SUPER_ADMIN')
          ? ['BROKER', 'ALL']
          : [userRole, 'ALL'];

        await pool.query(
          `UPDATE commercial_blind_alerts
           SET is_read = TRUE
           WHERE id = $1
             AND target_role = ANY($2::text[])
             AND ($3::text IS NULL OR target_user_id IS NULL OR target_user_id = $3)`,
          [alertId, allowedRoles, userId]
        );

        return new Response(JSON.stringify({ success: true, alertId }), { status: 200, headers: cors });
      }

      if (action === 'MARK_ALL_READ') {
        const allowedRoles = (userRole === 'BROKER' || userRole === 'SUPER_ADMIN')
          ? ['BROKER', 'ALL']
          : [userRole, 'ALL'];

        await pool.query(
          `UPDATE commercial_blind_alerts
           SET is_read = TRUE
           WHERE target_role = ANY($1::text[])
             AND ($2::text IS NULL OR target_user_id IS NULL OR target_user_id = $2)
             AND is_read = FALSE`,
          [allowedRoles, userId]
        );

        return new Response(JSON.stringify({ success: true }), { status: 200, headers: cors });
      }

      if (action === 'CREATE_ALERT') {
        if (!['BROKER', 'SUPER_ADMIN'].includes(session.role)) {
          return new Response(
            JSON.stringify({ success: false, error: 'Solo BROKER o SUPER_ADMIN pueden crear alertas directas. (403 Forbidden)' }),
            { status: 403, headers: cors }
          );
        }

        const {
          targetRole = 'BROKER',
          targetUserId = null,
          cargoId = null,
          referenceCode = null,
          module = 'NEGOTIATION',
          eventType = 'INFO',
          severity = 'INFO',
          title = 'Nueva Alerta Comercial',
          message = '',
          metadata = {},
          zeroLeakMasked = true,
        } = body;

        const alert = await emitBlindAlert(pool, {
          targetRole,
          targetUserId,
          cargoId,
          referenceCode,
          module,
          eventType,
          severity,
          title,
          message,
          metadata,
          zeroLeakMasked,
        });

        return new Response(JSON.stringify({ success: true, alert }), { status: 201, headers: cors });
      }

      return new Response(
        JSON.stringify({ success: false, error: `Acción no soportada: ${action}` }),
        { status: 400, headers: cors }
      );
    } catch (err: any) {
      console.error('[blind-alerts] POST error:', err);
      return new Response(
        JSON.stringify({ success: false, error: err.message || 'Error en blind-alerts' }),
        { status: 500, headers: cors }
      );
    }
  }

  return new Response(
    JSON.stringify({ success: false, error: `Método no permitido: ${request.method}` }),
    { status: 405, headers: cors }
  );
}
