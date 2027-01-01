#!/usr/bin/env node
// Smoke check de entorno, de solo lectura y sin secretos.
// Uso: node scripts/smoke-env-check.mjs   (con fichero local: node --env-file=.env scripts/smoke-env-check.mjs)
// Sale con 1 si la conexión a base de datos o RESEND_API_KEY faltan o no son válidas; con 0 en otro caso.
import { fileURLToPath } from 'node:url';
import { build } from 'esbuild';
import pg from 'pg';

// Compila el helper en memoria para que endpoint y CLI compartan exactamente la misma lógica.
async function loadHelper() {
  const { outputFiles } = await build({
    entryPoints: [fileURLToPath(new URL('../netlify/functions/_shared/env-smoke-helper.ts', import.meta.url))],
    bundle: true, write: false, format: 'esm', platform: 'node', logLevel: 'silent',
  });
  return import(`data:text/javascript;base64,${Buffer.from(outputFiles[0].contents).toString('base64')}`);
}

function createPool(source) {
  const connectionString = process.env[source].trim();
  const isLocal = connectionString.includes('localhost') || connectionString.includes('127.0.0.1');
  const pool = new pg.Pool({
    connectionString,
    ssl: isLocal ? false : { rejectUnauthorized: false },
    max: 1,
    connectionTimeoutMillis: 8000,
    query_timeout: 8000,
  });
  pool.on('error', () => {});
  return pool;
}

let pool = null;
try {
  const { checkEnvironment, runSmokeCheck } = await loadHelper();
  const database = checkEnvironment().checks.DATABASE_URL;
  if (['ok', 'fallback'].includes(database.status)) {
    try {
      pool = createPool(database.source);
    } catch {
      // URL con esquema correcto pero ilegible para pg: se informa como base de datos no disponible.
    }
  }

  const { env, db, hygiene, checked_at } = await runSmokeCheck(pool);
  console.log(`Smoke check de entorno · ${checked_at}`);
  console.table(Object.fromEntries(Object.entries(env.checks).map(([name, check]) => [
    name, { estado: check.status, critica: check.critical ? 'sí' : 'no', origen: check.source || '-' },
  ])));
  console.log(`ENABLE_BLIND_EMAIL_ALERTS: ${env.flags.ENABLE_BLIND_EMAIL_ALERTS}`);
  console.log(db.connected ? `Base de datos: conectada (${db.latency_ms} ms)` : `Base de datos: sin conexión (${db.error})`);
  if (db.connected) {
    console.table(Object.fromEntries(Object.entries(db.tables).map(([name, present]) => [
      name, { existe: present === null ? 'sin comprobar' : present ? 'sí' : 'no' },
    ])));
  }
  if (hygiene.status === 'ok') {
    console.log(`Usuarios activos: ${hygiene.active_users} · demo/bloqueados: ${hygiene.demo_or_blocked} · reales: ${hygiene.real}`);
  }
  console.log(`Variables críticas: ${env.ok ? 'OK' : 'FALLO'}`);
  if (env.ok && !db.ok) console.log('AVISO: la base de datos no está lista; no altera el código de salida.');
  process.exitCode = env.ok ? 0 : 1;
} catch (err) {
  // El mensaje puede contener datos de conexión: solo se muestra el tipo de error.
  console.error(`[smoke-env-check] No se pudo ejecutar (${err?.code || err?.name || 'Error'}).`);
  process.exitCode = 1;
} finally {
  await pool?.end().catch(() => {});
}
