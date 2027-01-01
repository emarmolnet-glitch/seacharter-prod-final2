#!/usr/bin/env node
import crypto from 'node:crypto';
import pg from 'pg';

const DATABASE_CONNECTION_ENV_KEYS = [
  'DATABASE_URL',
  'NETLIFY_DATABASE_URL',
  'NETLIFY_DB_URL',
  'NEON_DATABASE_URL',
  'POSTGRES_URL',
  'POSTGRES_PRISMA_URL',
];

export function getDatabaseConnectionString() {
  for (const key of DATABASE_CONNECTION_ENV_KEYS) {
    const val = (process.env[key] || '').trim();
    if (val && val !== 'tu_valor_real_de_la_variable') {
      return val;
    }
  }
  return null;
}

export function hashPassword(rawPassword) {
  const salt = crypto.randomBytes(16).toString('hex');
  const derivedKey = crypto.scryptSync(rawPassword, salt, 64).toString('hex');
  return `scrypt:${salt}:${derivedKey}`;
}

const DEMO_BASIC_EMAIL = 'demo-shipper@rodamar-test.local';
const DEMO_PRO_EMAIL = 'demo-shipper-pro@rodamar-test.local';

// El seed solo puede tocar cuentas con dominio reservado, nunca las de clientes reales.
export function assertDemoEmail(email) {
  if (!/^[^\s@]+@[^\s@]+\.(local|test)$/i.test(String(email || ''))) {
    throw new Error('[seed-demo-charterer-pro] Seed bloqueado: solo se permiten cuentas *.local o *.test.');
  }
}

export async function seedDemoChartererPro(options = {}) {
  [DEMO_BASIC_EMAIL, DEMO_PRO_EMAIL].forEach(assertDemoEmail);

  const connectionString = options.connectionString || getDatabaseConnectionString();
  if (!connectionString && !options.pool) {
    throw new Error('No se encontró ninguna variable de conexión a base de datos (DATABASE_URL / NETLIFY_DB_URL).');
  }

  const isRemote = connectionString && !connectionString.includes('localhost') && !connectionString.includes('127.0.0.1');
  const pool = options.pool || new pg.Pool({
    connectionString,
    ssl: isRemote ? { rejectUnauthorized: false } : false,
  });

  const shouldClosePool = !options.pool;

  try {
    console.log('[seed-demo-charterer-pro] 1. Asegurando columna public.organizations.plan_tier...');
    await pool.query(`ALTER TABLE organizations ADD COLUMN IF NOT EXISTS plan_tier TEXT;`);

    console.log('[seed-demo-charterer-pro] 2. Marcando demo-shipper@rodamar-test.local con plan_tier = CHARTERER_60...');
    const basicUpdateRes = await pool.query(`
      UPDATE organizations o
      SET plan_tier = 'CHARTERER_60'
      FROM users u
      WHERE u.organization_id = o.id
        AND LOWER(u.email) = $1
      RETURNING o.id, o.name, o.plan_tier;
    `, [DEMO_BASIC_EMAIL]);
    console.log(`[seed-demo-charterer-pro] Cuentas básicas actualizadas: ${basicUpdateRes.rowCount}`);

    console.log('[seed-demo-charterer-pro] 3. Creando o actualizando organización "Shipper PRO Demo S.L."...');
    const orgRes = await pool.query(`
      INSERT INTO organizations (
        id, name, org_type, subscription_status, plan_tier, vetting_status,
        kyc_status, kyc_level, country_code, tax_id_vat, contact_email
      )
      VALUES (
        'e87b1a23-4c5d-6e7f-8a9b-0c1d2e3f4a5b',
        'Shipper PRO Demo S.L.',
        'CHARTERER',
        'ACTIVE',
        'CHARTERER_PRO',
        'VERIFIED',
        'VERIFIED_L2',
        2,
        'ES',
        'B88776655',
        'demo-shipper-pro@rodamar-test.local'
      )
      ON CONFLICT (name) DO UPDATE SET
        org_type = 'CHARTERER',
        subscription_status = 'ACTIVE',
        plan_tier = 'CHARTERER_PRO',
        vetting_status = 'VERIFIED',
        kyc_status = 'VERIFIED_L2',
        kyc_level = 2,
        country_code = 'ES',
        tax_id_vat = 'B88776655',
        contact_email = 'demo-shipper-pro@rodamar-test.local'
      RETURNING id, name, org_type, subscription_status, plan_tier, kyc_status;
    `);

    const org = orgRes.rows[0];
    console.log('[seed-demo-charterer-pro] Organización configurada:', org);

    console.log('[seed-demo-charterer-pro] 4. Creando usuario demo-shipper-pro@rodamar-test.local si no existe...');
    const passwordHash = hashPassword('CharterPro2026!');

    const userRes = await pool.query(`
      INSERT INTO users (
        id, organization_id, email, password_hash, full_name, role, is_active
      )
      VALUES (
        'f98c2b34-5d6e-7f8a-9b0c-1d2e3f4a5b6c',
        $1,
        $3,
        $2,
        'Demo Shipper PRO',
        'CHARTERER',
        true
      )
      ON CONFLICT (email) DO NOTHING
      RETURNING id, email, role, is_active;
    `, [org.id, passwordHash, DEMO_PRO_EMAIL]);

    // Sin fila devuelta, la cuenta ya existía y se conserva tal cual (contraseña incluida).
    const created = userRes.rows.length > 0;
    const user = created
      ? userRes.rows[0]
      : (await pool.query('SELECT id, email, role, is_active FROM users WHERE email = $1;', [DEMO_PRO_EMAIL])).rows[0];
    console.log(`[seed-demo-charterer-pro] Usuario ${created ? 'creado' : 'ya existente, sin cambios'}:`, user);

    console.log('[seed-demo-charterer-pro] ✅ Cuenta Demo Cargador PRO sembrada exitosamente.');
    return {
      success: true,
      organization: org,
      user,
    };
  } finally {
    if (shouldClosePool) {
      await pool.end().catch(() => {});
    }
  }
}

// Ejecutar si es invocado directamente vía `node scripts/seed-demo-charterer-pro.mjs`
if (import.meta.url === `file://${process.argv[1]}`) {
  seedDemoChartererPro()
    .then(() => {
      console.log('Script finalizado con código 0.');
      process.exit(0);
    })
    .catch((err) => {
      console.error('[seed-demo-charterer-pro] Error:', err);
      process.exit(1);
    });
}
