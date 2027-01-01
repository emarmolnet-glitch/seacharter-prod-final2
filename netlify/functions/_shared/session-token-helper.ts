import { createHmac, timingSafeEqual } from 'node:crypto';

// Tokens de sesión firmados: scp1.<base64url(payload)>.<base64url(hmacSha256)>.
// Este módulo nunca registra ni devuelve el secreto, y no existe secreto por defecto.

type EnvSource = Record<string, string | undefined>;

export interface SessionClaims {
  sub: string;
  role: string;
  org: string | null;
  iat: number;
  exp: number;
}
export type VerifyFailure = 'missing_secret' | 'malformed' | 'invalid_signature' | 'expired';
export type VerifyResult = { ok: true; claims: SessionClaims } | { ok: false; reason: VerifyFailure };

const PREFIX = 'scp1';
const MIN_SECRET_LENGTH = 32;
const DEFAULT_TTL_HOURS = 72;
const MAX_TTL_HOURS = 720;

const readSecret = (env: EnvSource) => String(env.SESSION_SECRET || '').trim();

export function getSessionSecretStatus(env: EnvSource = process.env): 'ok' | 'invalid' | 'missing' {
  const secret = readSecret(env);
  if (!secret) return 'missing';
  return secret.length >= MIN_SECRET_LENGTH ? 'ok' : 'invalid';
}

/** Flags efectivos de la transición 5B-1: permisivos salvo 'false' explícito. */
export function getAuthTransitionFlags(env: EnvSource = process.env) {
  return {
    ALLOW_LEGACY_SESSION_AUTH: env.ALLOW_LEGACY_SESSION_AUTH !== 'false',
    ALLOW_ANONYMOUS_DEMO_SESSION:
      env.ALLOW_ANONYMOUS_DEMO_SESSION !== 'false' && env.DISABLE_DEMO_FALLBACK !== 'true',
  };
}

export function getSessionTtlSeconds(env: EnvSource = process.env): number {
  const raw = String(env.SESSION_TTL_HOURS || '').trim();
  const hours = raw ? Number(raw) : DEFAULT_TTL_HOURS;
  const safeHours = Number.isFinite(hours) ? Math.min(MAX_TTL_HOURS, Math.max(1, hours)) : DEFAULT_TTL_HOURS;
  return Math.floor(safeHours * 3600);
}

export function isSignedSessionToken(value: unknown): value is string {
  return typeof value === 'string' && value.trim().startsWith(`${PREFIX}.`);
}

const computeSignature = (body: string, secret: string) =>
  createHmac('sha256', secret).update(body).digest('base64url');

export function signSessionToken(
  claims: { userId: string; role: string; organizationId?: string | null },
  env: EnvSource = process.env
): string | null {
  if (getSessionSecretStatus(env) !== 'ok' || !claims.userId) return null;
  const iat = Math.floor(Date.now() / 1000);
  const payload: SessionClaims = {
    sub: String(claims.userId),
    role: String(claims.role || ''),
    org: claims.organizationId || null,
    iat,
    exp: iat + getSessionTtlSeconds(env),
  };
  const body = `${PREFIX}.${Buffer.from(JSON.stringify(payload)).toString('base64url')}`;
  return `${body}.${computeSignature(body, readSecret(env))}`;
}

export function verifySessionToken(token: unknown, env: EnvSource = process.env): VerifyResult {
  if (getSessionSecretStatus(env) !== 'ok') return { ok: false, reason: 'missing_secret' };
  if (!isSignedSessionToken(token)) return { ok: false, reason: 'malformed' };
  const parts = token.trim().split('.');
  if (parts.length !== 3 || !parts.every((part) => /^[A-Za-z0-9_-]+$/.test(part))) {
    return { ok: false, reason: 'malformed' };
  }

  // Se compara la firma codificada (no la decodificada) para no aceptar variantes de base64url.
  const expected = Buffer.from(computeSignature(`${parts[0]}.${parts[1]}`, readSecret(env)));
  const received = Buffer.from(parts[2]);
  if (received.length !== expected.length || !timingSafeEqual(received, expected)) {
    return { ok: false, reason: 'invalid_signature' };
  }

  let claims: any;
  try {
    claims = JSON.parse(Buffer.from(parts[1], 'base64url').toString('utf8'));
  } catch {
    return { ok: false, reason: 'malformed' };
  }
  if (!claims || typeof claims.sub !== 'string' || !claims.sub || !Number.isFinite(claims.exp)) {
    return { ok: false, reason: 'malformed' };
  }
  if (claims.exp <= Date.now() / 1000) return { ok: false, reason: 'expired' };
  return { ok: true, claims };
}

function readSessionCookies(request: Request): string[] {
  return (request.headers.get('cookie') || '')
    .split(';')
    .map((pair) => pair.trim())
    .filter((pair) => /^(seacharter|owner)_user_id=/.test(pair))
    .map((pair) => pair.slice(pair.indexOf('=') + 1).trim());
}

/** Token scp1. presentado en Authorization o, en su defecto, en la cookie de sesión. */
export function findSignedSessionToken(request: Request): string | null {
  const bearer = (request.headers.get('authorization') || '').replace(/^bearer\s+/i, '').trim();
  return [bearer, ...readSessionCookies(request)].find(isSignedSessionToken) || null;
}

export function buildSignedSessionCookie(token: string, request: Request, env: EnvSource = process.env): string {
  const isHttps =
    new URL(request.url).protocol === 'https:' ||
    (request.headers.get('x-forwarded-proto') || '').split(',')[0].trim() === 'https';
  // Max-Age = TTL: el navegador descarta la cookie al caducar en vez de seguir enviando un token rechazado.
  return `seacharter_user_id=${token}; Path=/; Max-Age=${getSessionTtlSeconds(env)}; HttpOnly; SameSite=Lax${isHttps ? '; Secure' : ''}`;
}

/** Evita que un proxy reenvíe a servicios externos la credencial firmada del usuario. */
export function stripSignedSessionHeaders(headers: Headers): void {
  if (isSignedSessionToken((headers.get('authorization') || '').replace(/^bearer\s+/i, ''))) {
    headers.delete('authorization');
  }
  const cookie = headers.get('cookie');
  if (!cookie) return;
  const pairs = cookie.split(';').map((pair) => pair.trim());
  const kept = pairs.filter((pair) => !isSignedSessionToken(pair.slice(pair.indexOf('=') + 1)));
  if (kept.length === pairs.length) return;
  if (kept.length) headers.set('cookie', kept.join('; '));
  else headers.delete('cookie');
}
