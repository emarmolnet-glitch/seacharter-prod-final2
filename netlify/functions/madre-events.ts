import type { Config } from '@netlify/functions';
import { requireSessionForEndpoint } from './_shared/owner-auth-helper.js';

const CORS_HEADERS = {
  'Content-Type': 'application/json; charset=utf-8',
  'Cache-Control': 'no-store, no-cache, must-revalidate',
  'Access-Control-Allow-Origin': '*',
  'Access-Control-Allow-Methods': 'GET, OPTIONS',
  'Access-Control-Allow-Headers': 'Content-Type, Authorization, x-user-id, x-organization-id, x-role, x-api-key',
};

const DEFAULT_MADRE_EVENTS_ORIGIN = 'https://calm-shortbread-55bcfc.netlify.app';

export default async function handler(request: Request) {
  if (request.method === 'OPTIONS') {
    return new Response(null, { status: 204, headers: CORS_HEADERS });
  }

  const auth = await requireSessionForEndpoint(request);
  if (!auth.ok) {
    return auth.response!;
  }

  const url = new URL(request.url);
  const apiOrigin =
    process.env.DATABRIDGE_API_URL ||
    process.env.DATABRIDGE_ORIGIN ||
    process.env.DATA_BRIDGE_PROXY_ORIGIN ||
    DEFAULT_MADRE_EVENTS_ORIGIN;
  const apiKey =
    process.env.DATABRIDGE_API_KEY ||
    process.env.DATA_BRIDGE_API_KEY ||
    '';

  const query = new URLSearchParams(url.search);
  const queryRole = (url.searchParams.get('role') || '').trim().toLowerCase();
  const validRoles = ['broker', 'owner', 'charterer', 'admin'];

  // Supervisión multi-mesa: si auth.isSuperUser y llega ?role= válido, respetarlo.
  // Para cualquier otro usuario, forzar auth.effectiveRole.toLowerCase() (cero escalada).
  const effectiveRole =
    auth.isSuperUser && validRoles.includes(queryRole)
      ? queryRole
      : auth.effectiveRole.toLowerCase();

  query.set('role', effectiveRole);
  query.set('brokerUserId', auth.effectiveBrokerUserId);

  const upstreamUrl = `${apiOrigin.replace(/\/+$/, '')}/api/madre-events?${query.toString()}`;

  const forwardHeaders: Record<string, string> = {
    Accept: 'application/json',
  };
  if (apiKey) forwardHeaders['x-api-key'] = apiKey;

  try {
    const upstreamRes = await fetch(upstreamUrl, {
      method: 'GET',
      headers: forwardHeaders,
      signal: AbortSignal.timeout(3500),
    });

    if (upstreamRes.ok) {
      const data = await upstreamRes.json().catch(() => ({}));
      return Response.json(data, { status: upstreamRes.status, headers: CORS_HEADERS });
    }
  } catch (err) {
    console.warn('[madre-events] Upstream DataBridge notice:', err);
  }

  return Response.json(
    {
      success: true,
      events: [],
    },
    { status: 200, headers: CORS_HEADERS }
  );
}

export const config: Config = {
  path: ['/api/madre-events', '/.netlify/functions/madre-events'],
};
