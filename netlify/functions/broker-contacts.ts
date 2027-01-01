import type { Config } from '@netlify/functions';
import { requireSessionForEndpoint } from './_shared/owner-auth-helper.js';

const CORS_HEADERS = {
  'Content-Type': 'application/json; charset=utf-8',
  'Cache-Control': 'no-store, no-cache, must-revalidate',
  'Access-Control-Allow-Origin': '*',
  'Access-Control-Allow-Methods': 'GET, POST, PATCH, DELETE, OPTIONS',
  'Access-Control-Allow-Headers': 'Content-Type, Authorization, x-user-id, x-organization-id, x-role, x-api-key',
};

const DEFAULT_DATABRIDGE_ORIGIN = 'https://calm-shortbread-55bcfc.netlify.app';

export default async function handler(request: Request) {
  if (request.method === 'OPTIONS') {
    return new Response(null, { status: 204, headers: CORS_HEADERS });
  }

  const auth = await requireSessionForEndpoint(request, {
    allowedRoles: ['BROKER', 'ADMIN', 'SUPER_ADMIN'],
  });
  if (!auth.ok) {
    return auth.response!;
  }

  const url = new URL(request.url);
  const apiOrigin =
    process.env.DATABRIDGE_API_URL ||
    process.env.DATABRIDGE_ORIGIN ||
    process.env.DATA_BRIDGE_PROXY_ORIGIN ||
    DEFAULT_DATABRIDGE_ORIGIN;
  const apiKey =
    process.env.DATABRIDGE_API_KEY ||
    process.env.DATA_BRIDGE_API_KEY ||
    '';

  // Anti-IDOR: forzar el brokerUserId verificado por sesión salvo SUPER_ADMIN
  const query = new URLSearchParams(url.search);
  query.set('brokerUserId', auth.effectiveBrokerUserId);

  // Conservar cualquier subruta tras /broker-contacts
  const marker = '/broker-contacts';
  const idx = url.pathname.indexOf(marker);
  const subpath = idx !== -1 ? url.pathname.slice(idx + marker.length) : '';
  const targetPath = `/api/broker-contacts${subpath}`;
  const upstreamUrl = `${apiOrigin.replace(/\/+$/, '')}${targetPath}?${query.toString()}`;

  const forwardHeaders: Record<string, string> = {
    'Content-Type': 'application/json',
    Accept: 'application/json',
  };
  if (apiKey) forwardHeaders['x-api-key'] = apiKey;

  // Anti-IDOR también en body JSON para POST/PATCH
  let bodyData: string | undefined = undefined;
  if (request.method !== 'GET' && request.method !== 'HEAD') {
    const rawText = await request.text();
    if (['POST', 'PATCH'].includes(request.method) && rawText.trim()) {
      try {
        const bodyObj = JSON.parse(rawText);
        if (!auth.isSuperUser && typeof bodyObj === 'object' && bodyObj !== null) {
          if ('brokerUserId' in bodyObj) bodyObj.brokerUserId = auth.effectiveUserId;
          if ('broker_user_id' in bodyObj) bodyObj.broker_user_id = auth.effectiveUserId;
        }
        bodyData = JSON.stringify(bodyObj);
      } catch (_) {
        bodyData = rawText;
      }
    } else {
      bodyData = rawText;
    }
  }

  try {
    const upstreamRes = await fetch(upstreamUrl, {
      method: request.method,
      headers: forwardHeaders,
      body: bodyData,
      signal: AbortSignal.timeout(4000),
    });

    const contentType = upstreamRes.headers.get('content-type') || '';
    const isJson = contentType.includes('application/json');
    const data = isJson ? await upstreamRes.json().catch(() => ({})) : await upstreamRes.text().catch(() => '');

    if (upstreamRes.ok) {
      return isJson
        ? Response.json(data, { status: upstreamRes.status, headers: CORS_HEADERS })
        : new Response(data, { status: upstreamRes.status, headers: { ...CORS_HEADERS, 'Content-Type': contentType || 'text/plain' } });
    }

    // En POST/PATCH/DELETE no exitoso: propagar el código HTTP y el JSON/texto de error real de DataBridge
    if (request.method !== 'GET' && request.method !== 'HEAD') {
      return isJson
        ? Response.json(data, { status: upstreamRes.status, headers: CORS_HEADERS })
        : Response.json({ success: false, error: String(data) }, { status: upstreamRes.status, headers: CORS_HEADERS });
    }
  } catch (err: any) {
    console.warn('[broker-contacts] Upstream DataBridge network/timeout notice:', err);
    // En mutaciones de escritura, responder 502 en fallo de red/timeout
    if (request.method !== 'GET' && request.method !== 'HEAD') {
      return Response.json(
        { success: false, error: `Error de conexión con DataBridge: ${err?.message || 'timeout o error de red'}` },
        { status: 502, headers: CORS_HEADERS }
      );
    }
  }

  // Fallback 200 con array vacío ÚNICAMENTE para GET
  return Response.json(
    {
      success: true,
      count: 0,
      counts: { total: 0, favorites: 0, shipowners: 0, charterers: 0, portAgents: 0, coBrokers: 0 },
      contacts: [],
    },
    { status: 200, headers: CORS_HEADERS }
  );
}

export const config: Config = {
  path: [
    '/api/broker-contacts',
    '/api/broker-contacts/*',
    '/.netlify/functions/broker-contacts',
    '/.netlify/functions/broker-contacts/*',
  ],
};
