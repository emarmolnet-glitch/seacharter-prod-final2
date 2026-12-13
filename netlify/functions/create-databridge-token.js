const crypto = require('crypto');

const CORS_HEADERS = {
  'Access-Control-Allow-Origin': '*',
  'Access-Control-Allow-Headers': 'Content-Type, Authorization, x-user-id, x-organization-id, x-role',
  'Access-Control-Allow-Methods': 'GET, POST, OPTIONS',
};

function normalizeRole(rawRole) {
  const r = String(rawRole || '').trim().toUpperCase();
  if (r === 'SUPER_ADMIN' || r === 'ADMIN' || r === 'SUPERADMIN' || r === 'ROOT') {
    return 'SUPER_ADMIN';
  }
  if (r === 'OWNER' || r === 'SHIPOWNER' || r === 'OWN') {
    return 'OWNER';
  }
  if (r === 'CHARTERER' || r === 'CHR' || r === 'SHIPPER' || r === 'FLETADOR' || r === 'CARGADOR') {
    return 'CHARTERER';
  }
  return 'BROKER';
}

function parseBoolean(val) {
  if (typeof val === 'boolean') return val;
  if (typeof val === 'string') {
    const s = val.trim().toLowerCase();
    return s === 'true' || s === '1' || s === 'yes';
  }
  if (typeof val === 'number') return val === 1;
  return false;
}

function buildResponse(payload, status = 200, isWebRequest = false) {
  const bodyStr = JSON.stringify(payload);
  if (isWebRequest) {
    return new Response(bodyStr, {
      status,
      headers: {
        'content-type': 'application/json; charset=utf-8',
        'cache-control': 'no-store',
        ...CORS_HEADERS,
      },
    });
  }
  return {
    statusCode: status,
    headers: {
      'Content-Type': 'application/json; charset=utf-8',
      'Cache-Control': 'no-store',
      ...CORS_HEADERS,
    },
    body: bodyStr,
  };
}

async function handler(reqOrEvent, context) {
  const isWebRequest = typeof Request !== 'undefined' && (reqOrEvent instanceof Request || typeof reqOrEvent?.json === 'function');
  const method = (isWebRequest ? reqOrEvent.method : (reqOrEvent?.httpMethod || 'GET')).toUpperCase();

  // CORS Preflight
  if (method === 'OPTIONS') {
    if (isWebRequest) {
      return new Response(null, {
        status: 204,
        headers: CORS_HEADERS,
      });
    }
    return {
      statusCode: 204,
      headers: CORS_HEADERS,
      body: '',
    };
  }

  if (method !== 'POST') {
    return buildResponse({ error: 'Method Not Allowed' }, 405, isWebRequest);
  }

  let body = {};
  if (isWebRequest) {
    try {
      body = await reqOrEvent.json();
    } catch (_) {
      body = {};
    }
  } else {
    try {
      body = typeof reqOrEvent.body === 'string' ? JSON.parse(reqOrEvent.body) : (reqOrEvent.body || {});
    } catch (_) {
      body = {};
    }
  }

  let rawRole = body?.role;
  let rawPlan = body?.plan;
  let isBrokerGuest = parseBoolean(body?.isBrokerGuest);
  let sessionRef = String(body?.sessionRef || '').trim();
  let email = String(body?.email || '').trim();

  // Si existe sesión de usuario o autenticación en backend o Neon, prioriza el rol/plan real de base de datos
  try {
    const headerEmail = isWebRequest
      ? (reqOrEvent.headers?.get ? reqOrEvent.headers.get('x-user-email') : '')
      : (reqOrEvent.headers?.['x-user-email'] || '');
    const lookupEmail = email || headerEmail;
    if (lookupEmail) {
      const { getPool } = require('../../db/index.js');
      const pool = getPool();
      if (pool) {
        const queryRes = await pool.query(
          `SELECT u.role as user_role, o.org_type, o.subscription_status
           FROM users u
           JOIN organizations o ON u.organization_id = o.id
           WHERE LOWER(u.email) = LOWER($1) AND u.is_active = true
           LIMIT 1`,
          [lookupEmail]
        );
        if (queryRes && queryRes.rows && queryRes.rows.length > 0) {
          const row = queryRes.rows[0];
          if (row.user_role) rawRole = row.user_role;
          else if (row.org_type) rawRole = row.org_type;
          if (row.subscription_status === 'ACTIVE' && !rawPlan) {
            rawPlan = 'PRO';
          }
        }
      }
    }
  } catch (_) {
    // Verificación opcional de base de datos no bloqueante
  }

  const role = normalizeRole(rawRole);
  const plan = String(rawPlan || '').trim();
  const planUpper = plan.toUpperCase();

  // Escalera de 3 niveles SOLO para CHARTERER:
  if (role === 'CHARTERER') {
    // 1. Si role === 'CHARTERER' y isBrokerGuest === true: responde 403 { allowed: false, hidden: true }
    if (isBrokerGuest) {
      return buildResponse({ allowed: false, hidden: true }, 403, isWebRequest);
    }

    // 2. Si role === 'CHARTERER' y String(plan || '').toUpperCase() !== 'PRO': responde 200 { allowed: false, upgradeRequired: true }
    if (planUpper !== 'PRO') {
      return buildResponse({ allowed: false, upgradeRequired: true }, 200, isWebRequest);
    }
  }

  // Para SUPER_ADMIN, BROKER, OWNER y CHARTERER con plan === 'PRO':
  const secret = process.env.DATABRIDGE_BRIDGE_SECRET || process.env.DATA_BRIDGE_API_SECRET || 'databridge-default-bridge-secret-2026';
  const tokenPayload = {
    role,
    plan: plan || 'STANDARD',
    isBrokerGuest: Boolean(isBrokerGuest),
    sessionRef: sessionRef || '',
    exp: Date.now() + 15 * 60 * 1000,
  };

  const payloadBase64 = Buffer.from(JSON.stringify(tokenPayload)).toString('base64url');
  const hmacBase64 = crypto.createHmac('sha256', secret).update(payloadBase64).digest('base64url');
  const token = `${payloadBase64}.${hmacBase64}`;

  const defaultBaseUrl = 'https://calm-shortbread-55bcfc.netlify.app/data-bridge.html';
  const baseUrl = process.env.DATABRIDGE_BASE_URL || defaultBaseUrl;
  const url = `${baseUrl}#bridge_token=${token}`;

  return buildResponse({ allowed: true, token, url }, 200, isWebRequest);
}

module.exports = handler;
module.exports.handler = handler;
module.exports.default = handler;
