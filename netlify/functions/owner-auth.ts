import type { Config, Context } from '@netlify/functions';
import { getPool } from '../../db/index.js';
import {
  authenticateOwnerRequest,
  ensureSeedData,
  RDM_ADMIN_ORG_ID,
  DEMO_OWNER_ORG_ID,
} from './_shared/owner-auth-helper.js';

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

  const pool = getPool();
  await ensureSeedData(pool);
  const url = new URL(request.url);

  try {
    // ------------------------------------------------------------------------
    // GET /api/v1/owner/auth/me -> Returns current user, org & subscription
    // ------------------------------------------------------------------------
    if (request.method === 'GET') {
      const auth = await authenticateOwnerRequest(request);
      if (!auth.session) {
        return Response.json({ success: false, error: auth.error }, { status: auth.status });
      }

      return Response.json({
        success: true,
        user: {
          id: auth.session.userId,
          email: auth.session.email,
          fullName: auth.session.fullName,
          role: auth.session.role,
        },
        organization: {
          id: auth.session.organizationId,
          name: auth.session.orgName,
          orgType: auth.session.orgType,
          subscriptionStatus: auth.session.subscriptionStatus,
          trialEndsAt: auth.session.trialEndsAt,
          vettingStatus: auth.session.vettingStatus,
          taxIdVat: auth.session.taxIdVat || null,
          fiscalAddress: auth.session.fiscalAddress || null,
          contactEmail: auth.session.contactEmail || null,
          countryCode: auth.session.countryCode || null,
        }
      }, {
        headers: { 'Access-Control-Allow-Origin': '*' }
      });
    }

    // ------------------------------------------------------------------------
    // POST /api/v1/owner/auth/login or /switch -> Authenticate or switch role
    // ------------------------------------------------------------------------
    if (request.method === 'POST') {
      let body: any = {};
      try {
        body = await request.json();
      } catch {
        body = {};
      }

      const role = String(body.role || 'OWNER').toUpperCase();
      const email = body.email ? String(body.email).trim().toLowerCase() : '';

      let targetUserQuery = `
        SELECT 
          u.id as user_id,
          u.organization_id,
          u.email,
          u.full_name,
          u.role,
          o.name as org_name,
          o.org_type,
          o.subscription_status,
          o.trial_ends_at,
          o.vetting_status
        FROM users u
        JOIN organizations o ON u.organization_id = o.id
        WHERE u.is_active = true
      `;

      let rows: any[] = [];
      if (email) {
        const res = await pool.query(`${targetUserQuery} AND LOWER(u.email) = $1 LIMIT 1;`, [email]);
        rows = res.rows;
      } else if (role === 'SUPER_ADMIN') {
        const res = await pool.query(`${targetUserQuery} AND u.role = 'SUPER_ADMIN' LIMIT 1;`);
        rows = res.rows;
      } else {
        const res = await pool.query(`${targetUserQuery} AND u.role = 'OWNER' LIMIT 1;`);
        rows = res.rows;
      }

      if (rows.length === 0) {
        return Response.json({ success: false, error: 'Credenciales o usuario no encontrado.' }, { status: 404 });
      }

      const user = rows[0];

      return Response.json({
        success: true,
        message: `Sesión iniciada con éxito como ${user.role} (${user.org_name}).`,
        session: {
          token: user.user_id,
          userId: user.user_id,
          organizationId: user.organization_id,
          role: user.role,
          email: user.email,
          fullName: user.full_name,
          orgName: user.org_name,
          subscriptionStatus: user.subscription_status,
        }
      }, {
        headers: {
          'Access-Control-Allow-Origin': '*',
          'Set-Cookie': `seacharter_user_id=${user.user_id}; Path=/; SameSite=Lax`,
        }
      });
    }

    return Response.json({ success: false, error: 'Método no permitido (HTTP 405)' }, { status: 405 });

  } catch (error: any) {
    console.error('[owner-auth] Error in auth endpoint:', error);
    return Response.json({
      success: false,
      error: `Error de servidor: ${error?.message || 'Error desconocido'}`
    }, { status: 500 });
  }
};

export const config: Config = {
  path: [
    '/api/v1/owner/auth/me',
    '/api/v1/owner/auth/switch',
    '/api/v1/owner/auth/login',
    '/api/v1/owner/auth',
    '/api/v1/owner/auth/*',
  ],
};
