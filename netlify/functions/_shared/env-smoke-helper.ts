import { isDemoOrBlockedEmail } from './blind-email-helper.js';
import { getAuthTransitionFlags, getSessionSecretStatus } from './session-token-helper.js';

// Diagnóstico de entorno de solo lectura. Nada de lo que devuelve este módulo contiene valores de
// variables, correos ni mensajes de error crudos: solo estados, booleanos, nombres de clave y conteos.

export type CheckStatus = 'ok' | 'missing' | 'fallback' | 'invalid' | 'blocked';
export interface EnvCheck {
  status: CheckStatus;
  critical: boolean;
  source?: string;
}
type EnvSource = Record<string, string | undefined>;
interface QueryablePool {
  query: (sql: string, values?: any[]) => Promise<{ rows: any[] }>;
}

// Mismo orden y mismo placeholder que db/connection-string.ts: se evalúa la clave que usará la app.
const DATABASE_KEYS = [
  'DATABASE_URL', 'NETLIFY_DATABASE_URL', 'NETLIFY_DB_URL', 'NEON_DATABASE_URL', 'POSTGRES_URL', 'POSTGRES_PRISMA_URL',
];
const DATABASE_PLACEHOLDER = 'tu_valor_real_de_la_variable';

export const CORE_TABLES = [
  'users', 'charter_negotiations', 'broker_fixtures', 'post_fixture_dossiers', 'commercial_blind_alerts',
] as const;

const read = (env: EnvSource, key: string) => String(env[key] || '').trim();

function checkDatabaseUrl(env: EnvSource): EnvCheck {
  const source = DATABASE_KEYS.find((key) => read(env, key) && read(env, key) !== DATABASE_PLACEHOLDER);
  if (!source) return { status: 'missing', critical: true };
  if (!/^postgres(ql)?:\/\/\S+$/i.test(read(env, source))) return { status: 'invalid', critical: true, source };
  return { status: source === 'DATABASE_URL' ? 'ok' : 'fallback', critical: true, source };
}

function checkPublicUrl(env: EnvSource): EnvCheck {
  const source = ['PUBLIC_APP_URL', 'URL'].find((key) => read(env, key));
  if (!source) return { status: 'fallback', critical: false };
  let secure = false;
  try {
    secure = new URL(read(env, source)).protocol === 'https:';
  } catch {}
  return { status: secure ? 'ok' : 'invalid', critical: false, source };
}

// BROKER_ALERT_EMAIL tiene prioridad aunque esté bloqueada, igual que al enviar: ADMIN_ALERT_EMAIL no la rescata.
function checkAlertEmail(env: EnvSource): EnvCheck {
  const source = ['BROKER_ALERT_EMAIL', 'ADMIN_ALERT_EMAIL'].find((key) => env[key]);
  if (!source || !read(env, source)) return { status: 'missing', critical: false };
  const email = read(env, source);
  if (!isDemoOrBlockedEmail(email)) return { status: 'ok', critical: false, source };
  return { status: /^[^\s@,;<>"]+@[^\s@,;<>"]+$/.test(email) ? 'blocked' : 'invalid', critical: false, source };
}

export function checkEnvironment(env: EnvSource = process.env) {
  const checks = {
    DATABASE_URL: checkDatabaseUrl(env),
    RESEND_API_KEY: { status: read(env, 'RESEND_API_KEY') ? 'ok' : 'missing', critical: true } as EnvCheck,
    RESEND_FROM_EMAIL: { status: read(env, 'RESEND_FROM_EMAIL') ? 'ok' : 'fallback', critical: false } as EnvCheck,
    PUBLIC_APP_URL: checkPublicUrl(env),
    ALERT_EMAIL: checkAlertEmail(env),
    SESSION_SECRET: { status: getSessionSecretStatus(env), critical: false } as EnvCheck,
  };
  return {
    ok: Object.values(checks).every((check) => !check.critical || ['ok', 'fallback'].includes(check.status)),
    checks,
    flags: {
      ENABLE_BLIND_EMAIL_ALERTS: env.ENABLE_BLIND_EMAIL_ALERTS !== 'false',
      ...getAuthTransitionFlags(env),
    },
  };
}

// Los mensajes de pg pueden incluir host, usuario o base de datos: solo sale el código.
function safeErrorCode(err: any): string {
  const code = String(err?.code || '');
  return /^[A-Z0-9_]{2,40}$/.test(code) ? code : 'QUERY_FAILED';
}

export async function checkDatabase(pool?: QueryablePool | null) {
  const tables: Record<string, boolean | null> = Object.fromEntries(CORE_TABLES.map((table) => [table, null]));
  const db = { ok: false, connected: false, latency_ms: null as number | null, tables, error: null as string | null };
  if (!pool) return { ...db, error: 'POOL_UNAVAILABLE' };

  try {
    const startedAt = Date.now();
    await pool.query('SELECT 1');
    db.latency_ms = Date.now() - startedAt;
    db.connected = true;
  } catch (err) {
    return { ...db, error: safeErrorCode(err) };
  }

  try {
    const { rows } = await pool.query(
      'SELECT t.name, to_regclass(t.name) IS NOT NULL AS present FROM unnest($1::text[]) AS t(name)',
      [[...CORE_TABLES]]
    );
    for (const table of CORE_TABLES) tables[table] = rows.some((row) => row.name === table && row.present === true);
    db.ok = CORE_TABLES.every((table) => tables[table]);
  } catch (err) {
    db.error = safeErrorCode(err);
  }
  return db;
}

export async function checkUserHygiene(pool?: QueryablePool | null) {
  const empty = { status: 'unavailable' as 'ok' | 'unavailable', active_users: null, demo_or_blocked: null, real: null };
  if (!pool) return empty;
  try {
    // Solo se leen dominios agregados; los clasifica la misma regla que bloquea los envíos.
    const { rows } = await pool.query(
      `SELECT LOWER(SPLIT_PART(TRIM(email), '@', 2)) AS domain, COUNT(*)::int AS total
       FROM users WHERE is_active = true GROUP BY 1`
    );
    let active = 0;
    let demo = 0;
    for (const row of rows) {
      const total = Number(row.total) || 0;
      active += total;
      if (isDemoOrBlockedEmail(`x@${row.domain || ''}`)) demo += total;
    }
    return { status: 'ok' as const, active_users: active, demo_or_blocked: demo, real: active - demo };
  } catch {
    return empty;
  }
}

export async function runSmokeCheck(pool?: QueryablePool | null, env: EnvSource = process.env) {
  const envReport = checkEnvironment(env);
  const db = await checkDatabase(pool);
  const hygiene = await checkUserHygiene(db.connected ? pool : null);
  return { ok: envReport.ok && db.ok, checked_at: new Date().toISOString(), env: envReport, db, hygiene };
}
