import type { Context } from '@netlify/functions';
import { getPool } from '../../db/index.js';
import { extractOwnerSession } from './_shared/owner-auth-helper.js';
import { runSmokeCheck } from './_shared/env-smoke-helper.js';

const json = (status: number, body: unknown, extra: Record<string, string> = {}) =>
  new Response(JSON.stringify(body), {
    status,
    headers: { 'Content-Type': 'application/json; charset=utf-8', 'Cache-Control': 'no-store', ...extra },
  });

// En rutas neutras extractOwnerSession concede una sesión demo SUPER_ADMIN a quien no presenta
// credencial o solo envía x-role. Su modo estricto es /auth/me sin rol: exige un usuario activo en BD.
function toStrictAuthRequest(request: Request): Request {
  const url = new URL(request.url);
  url.pathname = '/auth/me';
  url.searchParams.delete('role');
  const headers = new Headers(request.headers);
  headers.delete('x-role');
  return new Request(url, { headers });
}

export default async function handler(request: Request, _context: Context) {
  if (request.method !== 'GET') {
    return json(405, { ok: false, error: 'Método no permitido.' }, { Allow: 'GET' });
  }

  const session = await extractOwnerSession(toStrictAuthRequest(request)).catch(() => null);
  if (!session) return json(401, { ok: false, error: 'Autenticación requerida.' });
  if (!['ADMIN', 'SUPER_ADMIN'].includes(session.role)) {
    return json(403, { ok: false, error: 'Acceso restringido a administradores.' });
  }

  try {
    return json(200, await runSmokeCheck(getPool()));
  } catch {
    return json(500, { ok: false, error: 'No se pudo completar el diagnóstico.' });
  }
}
