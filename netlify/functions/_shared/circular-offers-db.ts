import type { Pool } from 'pg';

let tableEnsuredPromise: Promise<void> | null = null;

/**
 * Ensures the circular_offers table and its indexes exist in PostgreSQL/Neon.
 * Fully idempotent, safe for multi-tenant and test environments.
 * Runs statements separately so it works with all pg/PGlite drivers without multi-statement prepared query errors.
 */
export async function ensureCircularOffersTable(pool: Pool | any): Promise<void> {
  if (!pool || typeof pool.query !== 'function') return;

  if (!tableEnsuredPromise) {
    tableEnsuredPromise = (async () => {
      // 1. Create table
      await pool.query(`
        CREATE TABLE IF NOT EXISTS circular_offers (
          id SERIAL PRIMARY KEY,
          token_hash TEXT UNIQUE NOT NULL,
          circular_ref TEXT NOT NULL,
          fixture_id TEXT,
          cargo_id TEXT,
          broker_user_id TEXT,
          broker_email TEXT,
          lang TEXT DEFAULT 'en',
          shipowner_company_id TEXT,
          shipowner_name TEXT NOT NULL,
          shipowner_email TEXT NOT NULL,
          circular_snapshot_json JSONB NOT NULL,
          status TEXT NOT NULL DEFAULT 'INVITED',
          vessel_name TEXT,
          vessel_imo TEXT,
          vessel_dwt NUMERIC,
          freight_rate NUMERIC,
          freight_basis TEXT DEFAULT 'USD_MT',
          proposed_laycan TEXT,
          offer_validity TEXT,
          shipowner_notes TEXT,
          source TEXT DEFAULT 'MAGIC_LINK',
          expires_at TIMESTAMPTZ NOT NULL DEFAULT (NOW() + INTERVAL '15 days'),
          submitted_at TIMESTAMPTZ,
          created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
          updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
        );
      `);

      // 2. Create indexes individually
      await pool.query(`
        CREATE INDEX IF NOT EXISTS circular_offers_circular_ref_idx ON circular_offers (circular_ref);
      `);

      await pool.query(`
        CREATE INDEX IF NOT EXISTS circular_offers_cargo_id_idx ON circular_offers (cargo_id);
      `);

      await pool.query(`
        CREATE INDEX IF NOT EXISTS circular_offers_status_idx ON circular_offers (status);
      `);
    })().catch((err) => {
      tableEnsuredPromise = null;
      console.warn('[circular-offers-db] Error creating circular_offers table:', err);
      throw err;
    });
  }

  return tableEnsuredPromise;
}

export function resetTableEnsuredCache(): void {
  tableEnsuredPromise = null;
}
