import { drizzle } from "drizzle-orm/node-postgres";
import { Pool, type Pool as PgPool } from "pg";
import { requireDatabaseConnectionString } from "./connection-string.js";
import * as schema from "./schema.js";

let pool: PgPool | null = null;
let applicationSchemaReady: Promise<void> | null = null;

function isMutationQuery(text: string): boolean {
  return /^(INSERT|UPDATE|DELETE|ALTER|DROP|TRUNCATE)\b/i.test(text.trim());
}

function isTestEnvironment(): boolean {
  return Boolean(
    process.env.NODE_TEST_CONTEXT ||
    process.env.NODE_ENV === "test" ||
    (typeof process !== "undefined" && process.argv?.some(a => a.includes("--test") || a.includes(".test.")))
  );
}

export function setTestPool(customPool: PgPool | null) {
  pool = customPool;
}

export function getPool() {
  if (pool) return pool;

  const connectionString = requireDatabaseConnectionString();
  const isRemote = !connectionString.includes("localhost") && !connectionString.includes("127.0.0.1");

  const rawPool = new Pool({
    connectionString,
    ssl: isRemote ? { rejectUnauthorized: false } : false,
  });

  const originalQuery = rawPool.query.bind(rawPool);
  rawPool.query = function (queryTextOrConfig: any, values?: any, callback?: any) {
    const text = typeof queryTextOrConfig === "string" ? queryTextOrConfig : queryTextOrConfig?.text || "";
    if (isRemote && isTestEnvironment() && process.env.ALLOW_LIVE_DB_TESTS !== "true" && isMutationQuery(text)) {
      throw new Error(`[SAFETY_GUARD] Remote database write blocked in test environment (${text.slice(0, 60)}...). Set ALLOW_LIVE_DB_TESTS=true to allow writes.`);
    }
    return (originalQuery as any)(queryTextOrConfig, values, callback);
  } as any;

  pool = rawPool;
  return pool;
}

export const db = drizzle({ client: getPool(), schema });

export async function ensureApplicationSchema() {
  applicationSchemaReady ??= getPool().query(`
    CREATE TABLE IF NOT EXISTS "AppConfig" (
      "key" TEXT PRIMARY KEY,
      "value" TEXT NOT NULL,
      "updated_at" TIMESTAMPTZ NOT NULL DEFAULT NOW()
    );

    CREATE TABLE IF NOT EXISTS app_state (
      key TEXT PRIMARY KEY,
      current_session_ref TEXT,
      value JSONB NOT NULL DEFAULT '{}'::jsonb,
      created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
      updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
    );

    CREATE INDEX IF NOT EXISTS app_state_current_session_ref_idx
      ON app_state (current_session_ref) WHERE current_session_ref IS NOT NULL;

    CREATE TABLE IF NOT EXISTS user_sessions (
      session_id TEXT PRIMARY KEY,
      current_session_ref TEXT,
      session_data JSONB NOT NULL DEFAULT '{}'::jsonb,
      created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
      updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
    );

    CREATE INDEX IF NOT EXISTS user_sessions_current_session_ref_idx
      ON user_sessions (current_session_ref) WHERE current_session_ref IS NOT NULL;

    CREATE TABLE IF NOT EXISTS session_sync (
      user_id TEXT,
      sync_id TEXT NOT NULL,
      module_type TEXT NOT NULL DEFAULT 'vessel_tracking',
      last_sync_data JSONB NOT NULL,
      last_action_module TEXT NOT NULL,
      updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
      PRIMARY KEY (sync_id, module_type),
      CONSTRAINT session_sync_payload_object_check
        CHECK (jsonb_typeof(last_sync_data) = 'object')
    );

    ALTER TABLE session_sync
      DROP CONSTRAINT IF EXISTS session_sync_vessel_array_check;

    ALTER TABLE session_sync
      DROP CONSTRAINT IF EXISTS session_sync_user_id_key;

    ALTER TABLE session_sync
      DROP CONSTRAINT IF EXISTS session_sync_ref_id_key;

    DROP INDEX IF EXISTS session_sync_user_id_key;
    DROP INDEX IF EXISTS session_sync_ref_id_key;

    ALTER TABLE session_sync
      ALTER COLUMN user_id TYPE TEXT USING user_id::text;

    ALTER TABLE session_sync
      ADD COLUMN IF NOT EXISTS last_action_module TEXT;

    ALTER TABLE session_sync
      ADD COLUMN IF NOT EXISTS sync_id TEXT;

    ALTER TABLE session_sync
      ADD COLUMN IF NOT EXISTS module_type TEXT NOT NULL DEFAULT 'vessel_tracking';

    CREATE INDEX IF NOT EXISTS "session_sync_user_id_idx" ON "session_sync" ("user_id");

    UPDATE session_sync
    SET
      last_sync_data = CASE
        WHEN jsonb_typeof(last_sync_data) = 'array'
          THEN jsonb_build_object(
            'vessels', last_sync_data,
            'updated_at', COALESCE(updated_at, NOW())
          )
        WHEN jsonb_typeof(last_sync_data) = 'object' AND NOT (last_sync_data ? 'vessels')
          THEN jsonb_build_object(
            'vessels', '[]'::jsonb,
            'updated_at', COALESCE(updated_at, NOW())
          ) || last_sync_data
        ELSE last_sync_data
      END,
      last_action_module = COALESCE(last_action_module, 'CORE_PRO_MATCHING');

    UPDATE session_sync
    SET sync_id = COALESCE(
      NULLIF(BTRIM(sync_id), ''),
      NULLIF(BTRIM(last_sync_data->>'syncId'), ''),
      gen_random_uuid()::text
    )
    WHERE sync_id IS NULL OR BTRIM(sync_id) = '';

    UPDATE session_sync
    SET last_sync_data = jsonb_set(last_sync_data, '{syncId}', to_jsonb(sync_id), true)
    WHERE last_sync_data->>'syncId' IS DISTINCT FROM sync_id;

    ALTER TABLE session_sync
      ALTER COLUMN last_action_module SET NOT NULL;

    ALTER TABLE session_sync
      ALTER COLUMN sync_id SET NOT NULL;

    DO $schema_update$
    BEGIN
      IF NOT EXISTS (
        SELECT 1
        FROM pg_constraint
        WHERE conname = 'session_sync_payload_object_check'
          AND conrelid = 'session_sync'::regclass
      ) THEN
        ALTER TABLE session_sync
          ADD CONSTRAINT session_sync_payload_object_check
          CHECK (jsonb_typeof(last_sync_data) = 'object');
      END IF;
    END
    $schema_update$;

    CREATE TABLE IF NOT EXISTS ia_reports (
      id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
      status TEXT NOT NULL DEFAULT 'PENDING',
      progress INTEGER NOT NULL DEFAULT 0,
      attempt_count INTEGER NOT NULL DEFAULT 0,
      request_payload JSONB NOT NULL,
      report_data JSONB,
      error_message TEXT,
      started_at TIMESTAMPTZ,
      completed_at TIMESTAMPTZ,
      created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
      updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
    );

    ALTER TABLE ia_reports ADD COLUMN IF NOT EXISTS progress INTEGER NOT NULL DEFAULT 0;
    ALTER TABLE ia_reports ADD COLUMN IF NOT EXISTS attempt_count INTEGER NOT NULL DEFAULT 0;
    ALTER TABLE ia_reports ADD COLUMN IF NOT EXISTS started_at TIMESTAMPTZ;
    ALTER TABLE ia_reports ADD COLUMN IF NOT EXISTS completed_at TIMESTAMPTZ;

    CREATE TABLE IF NOT EXISTS pipeline_inbox (
      id SERIAL PRIMARY KEY,
      sync_id TEXT,
      imo_number TEXT,
      vessel_name TEXT,
      source TEXT NOT NULL DEFAULT 'CORE_PRO',
      status TEXT NOT NULL DEFAULT 'PENDING',
      payload JSONB NOT NULL,
      error_message TEXT,
      created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
      updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
    );

    ALTER TABLE pipeline_inbox ADD COLUMN IF NOT EXISTS sync_id TEXT;
    ALTER TABLE pipeline_inbox ADD COLUMN IF NOT EXISTS imo_number TEXT;
    ALTER TABLE pipeline_inbox ADD COLUMN IF NOT EXISTS vessel_name TEXT;
    ALTER TABLE pipeline_inbox ADD COLUMN IF NOT EXISTS source TEXT;
    ALTER TABLE pipeline_inbox ADD COLUMN IF NOT EXISTS status TEXT;
    ALTER TABLE pipeline_inbox ADD COLUMN IF NOT EXISTS payload JSONB;
    ALTER TABLE pipeline_inbox ADD COLUMN IF NOT EXISTS error_message TEXT;
    ALTER TABLE pipeline_inbox ADD COLUMN IF NOT EXISTS created_at TIMESTAMPTZ;
    ALTER TABLE pipeline_inbox ADD COLUMN IF NOT EXISTS updated_at TIMESTAMPTZ;

    DO $pipeline_contract$
    BEGIN
      IF EXISTS (
        SELECT 1 FROM information_schema.columns
        WHERE table_schema = 'public' AND table_name = 'pipeline_inbox' AND column_name = 'raw_payload'
      ) THEN
        EXECUTE 'UPDATE pipeline_inbox SET payload = COALESCE(payload, raw_payload, ''{}''::jsonb)';
      ELSE
        UPDATE pipeline_inbox SET payload = COALESCE(payload, '{}'::jsonb);
      END IF;

      IF EXISTS (
        SELECT 1 FROM information_schema.columns
        WHERE table_schema = 'public' AND table_name = 'pipeline_inbox' AND column_name = 'origin'
      ) THEN
        EXECUTE 'UPDATE pipeline_inbox SET source = COALESCE(NULLIF(BTRIM(source), ''''), NULLIF(BTRIM(origin), ''''), ''CORE_PRO'')';
      ELSE
        UPDATE pipeline_inbox SET source = COALESCE(NULLIF(BTRIM(source), ''), 'CORE_PRO');
      END IF;

      IF EXISTS (
        SELECT 1 FROM information_schema.columns
        WHERE table_schema = 'public' AND table_name = 'pipeline_inbox' AND column_name = 'processed'
      ) THEN
        EXECUTE 'UPDATE pipeline_inbox SET status = COALESCE(NULLIF(BTRIM(status), ''''), CASE WHEN processed IS TRUE THEN ''PROCESSED'' ELSE ''PENDING'' END)';
      ELSE
        UPDATE pipeline_inbox SET status = COALESCE(NULLIF(BTRIM(status), ''), 'PENDING');
      END IF;

      IF EXISTS (
        SELECT 1 FROM information_schema.columns
        WHERE table_schema = 'public' AND table_name = 'pipeline_inbox' AND column_name = 'received_at'
      ) THEN
        EXECUTE 'UPDATE pipeline_inbox SET created_at = COALESCE(created_at, received_at, NOW()), updated_at = COALESCE(updated_at, received_at, created_at, NOW())';
      ELSE
        UPDATE pipeline_inbox
        SET created_at = COALESCE(created_at, NOW()), updated_at = COALESCE(updated_at, created_at, NOW());
      END IF;
    END
    $pipeline_contract$;

    UPDATE pipeline_inbox
    SET
      sync_id = COALESCE(
        NULLIF(BTRIM(sync_id), ''),
        NULLIF(BTRIM(payload->>'syncId'), ''),
        NULLIF(BTRIM(payload->>'sync_id'), ''),
        NULLIF(BTRIM(payload->>'batch_id'), '')
      ),
      imo_number = COALESCE(
        NULLIF(BTRIM(imo_number), ''),
        NULLIF(BTRIM(payload->>'imo_number'), ''),
        NULLIF(BTRIM(payload->>'imoNumber'), ''),
        NULLIF(BTRIM(payload->>'imo'), ''),
        NULLIF(BTRIM(payload->>'IMO'), '')
      ),
      vessel_name = COALESCE(
        NULLIF(BTRIM(vessel_name), ''),
        NULLIF(BTRIM(payload->>'vessel_name'), ''),
        NULLIF(BTRIM(payload->>'vesselName'), ''),
        NULLIF(BTRIM(payload->>'name'), ''),
        NULLIF(BTRIM(payload->>'ShipName'), '')
      );

    ALTER TABLE pipeline_inbox ALTER COLUMN source SET DEFAULT 'CORE_PRO';
    ALTER TABLE pipeline_inbox ALTER COLUMN source SET NOT NULL;
    ALTER TABLE pipeline_inbox ALTER COLUMN status SET DEFAULT 'PENDING';
    ALTER TABLE pipeline_inbox ALTER COLUMN status SET NOT NULL;
    ALTER TABLE pipeline_inbox ALTER COLUMN payload SET DEFAULT '{}'::jsonb;
    ALTER TABLE pipeline_inbox ALTER COLUMN payload SET NOT NULL;
    ALTER TABLE pipeline_inbox ALTER COLUMN created_at SET DEFAULT NOW();
    ALTER TABLE pipeline_inbox ALTER COLUMN created_at SET NOT NULL;
    ALTER TABLE pipeline_inbox ALTER COLUMN updated_at SET DEFAULT NOW();
    ALTER TABLE pipeline_inbox ALTER COLUMN updated_at SET NOT NULL;

    CREATE INDEX IF NOT EXISTS pipeline_inbox_sync_id_idx
      ON pipeline_inbox (sync_id) WHERE sync_id IS NOT NULL;
    CREATE INDEX IF NOT EXISTS pipeline_inbox_imo_number_idx
      ON pipeline_inbox (imo_number) WHERE imo_number IS NOT NULL;
    CREATE INDEX IF NOT EXISTS pipeline_inbox_status_created_at_idx
      ON pipeline_inbox (status, created_at DESC);

    CREATE TABLE IF NOT EXISTS pda_vessel_confirmations (
      id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
      estimation_id TEXT,
      vessel_name TEXT NOT NULL,
      imo_number TEXT,
      pol TEXT,
      pod TEXT,
      previous_vessel JSONB NOT NULL,
      actual_vessel JSONB NOT NULL,
      operational_validation JSONB NOT NULL,
      financial_breakdown JSONB NOT NULL,
      created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
    );

    CREATE INDEX IF NOT EXISTS pda_vessel_confirmations_imo_created_idx
      ON pda_vessel_confirmations (imo_number, created_at DESC);

    CREATE TABLE IF NOT EXISTS charter_dossiers (
      id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
      account_key TEXT NOT NULL DEFAULT 'default-account',
      reference TEXT NOT NULL,
      pol TEXT,
      pod TEXT,
      cargo_name TEXT,
      cargo_volume DOUBLE PRECISION,
      charterer TEXT,
      internal_notes TEXT,
      status TEXT NOT NULL DEFAULT 'BORRADOR',
      session_payload JSONB NOT NULL,
      created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
      updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
      CONSTRAINT charter_dossiers_status_check
        CHECK (status IN ('BORRADOR', 'COTIZADO', 'FIJADO')),
      CONSTRAINT charter_dossiers_payload_object_check
        CHECK (jsonb_typeof(session_payload) = 'object')
    );

    ALTER TABLE charter_dossiers ADD COLUMN IF NOT EXISTS internal_notes TEXT;

    CREATE UNIQUE INDEX IF NOT EXISTS charter_dossiers_account_reference_uidx
      ON charter_dossiers (account_key, reference);
    CREATE INDEX IF NOT EXISTS charter_dossiers_account_updated_idx
      ON charter_dossiers (account_key, updated_at DESC);

    CREATE TABLE IF NOT EXISTS pda_estimations (
      id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
      calculation_key TEXT NOT NULL,
      estimation_id TEXT,
      session_id TEXT,
      pol TEXT,
      pod TEXT,
      pda_total DOUBLE PRECISION NOT NULL,
      pda_pol DOUBLE PRECISION NOT NULL,
      pda_pod DOUBLE PRECISION NOT NULL,
      pol_breakdown JSONB NOT NULL,
      pod_breakdown JSONB NOT NULL,
      calculation_mode TEXT NOT NULL DEFAULT 'parametric-estimator',
      currency VARCHAR(3) NOT NULL DEFAULT 'USD',
      vessel_name TEXT,
      imo_number TEXT,
      cargo_quantity DOUBLE PRECISION,
      calculation_context JSONB NOT NULL,
      calculated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
      created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
      updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
      CONSTRAINT pda_estimations_values_nonnegative_check
        CHECK (pda_total >= 0 AND pda_pol >= 0 AND pda_pod >= 0),
      CONSTRAINT pda_estimations_pol_breakdown_array_check
        CHECK (jsonb_typeof(pol_breakdown) = 'array'),
      CONSTRAINT pda_estimations_pod_breakdown_array_check
        CHECK (jsonb_typeof(pod_breakdown) = 'array'),
      CONSTRAINT pda_estimations_context_object_check
        CHECK (jsonb_typeof(calculation_context) = 'object')
    );

    CREATE UNIQUE INDEX IF NOT EXISTS pda_estimations_calculation_key_uidx
      ON pda_estimations (calculation_key);
    CREATE INDEX IF NOT EXISTS pda_estimations_estimation_updated_idx
      ON pda_estimations (estimation_id, updated_at DESC);
    CREATE INDEX IF NOT EXISTS pda_estimations_session_updated_idx
      ON pda_estimations (session_id, updated_at DESC);

    CREATE TABLE IF NOT EXISTS forwarder_projects (
      id SERIAL PRIMARY KEY,
      project_ref VARCHAR(255) UNIQUE,
      client_name VARCHAR(255),
      status VARCHAR(50) DEFAULT 'Borrador',
      global_margin_percentage NUMERIC DEFAULT 15,
      documents JSONB DEFAULT '[]'::jsonb,
      items JSONB DEFAULT '[]'::jsonb,
      land_origin VARCHAR(255),
      land_destination VARCHAR(255),
      land_distance NUMERIC,
      land_freight_cost NUMERIC,
      created_at TIMESTAMPTZ DEFAULT NOW(),
      updated_at TIMESTAMPTZ DEFAULT NOW()
    );

    ALTER TABLE forwarder_projects ADD COLUMN IF NOT EXISTS land_origin VARCHAR(255);
    ALTER TABLE forwarder_projects ADD COLUMN IF NOT EXISTS land_destination VARCHAR(255);
    ALTER TABLE forwarder_projects ADD COLUMN IF NOT EXISTS land_distance NUMERIC;
    ALTER TABLE forwarder_projects ADD COLUMN IF NOT EXISTS land_freight_cost NUMERIC;
    ALTER TABLE forwarder_projects ADD COLUMN IF NOT EXISTS route_and_chartering JSONB;
    ALTER TABLE forwarder_projects ADD COLUMN IF NOT EXISTS valor_total_mercancia_usd NUMERIC;
    ALTER TABLE forwarder_projects ADD COLUMN IF NOT EXISTS land_freight_sale NUMERIC;
    ALTER TABLE forwarder_projects ADD COLUMN IF NOT EXISTS project_title VARCHAR(255);
    ALTER TABLE forwarder_projects ADD COLUMN IF NOT EXISTS description TEXT;

    DO $market_contacts_schema$
    BEGIN
      IF NOT EXISTS (SELECT 1 FROM pg_type WHERE typname = 'ContactRole') THEN
        CREATE TYPE "ContactRole" AS ENUM ('OWNER', 'BROKER', 'AGENT', 'LOGISTICS', 'CHARTERER', 'SHIPMANAGEMENT');
      ELSE
        BEGIN
          ALTER TYPE "ContactRole" ADD VALUE IF NOT EXISTS 'SHIPMANAGEMENT';
        EXCEPTION WHEN OTHERS THEN
          NULL;
        END;
      END IF;

      CREATE TABLE IF NOT EXISTS "Market_Contacts" (
        id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
        company_name TEXT NOT NULL,
        contact_name TEXT,
        email TEXT,
        phone TEXT,
        emails TEXT[] DEFAULT '{}'::text[],
        phones TEXT[] DEFAULT '{}'::text[],
        country TEXT,
        contact_role "ContactRole" NOT NULL DEFAULT 'BROKER',
        notes TEXT,
        linked_imos TEXT[] DEFAULT '{}'::text[],
        "createdAt" TIMESTAMPTZ DEFAULT NOW(),
        "updatedAt" TIMESTAMPTZ DEFAULT NOW()
      );

      ALTER TABLE "Market_Contacts" ADD COLUMN IF NOT EXISTS linked_imos TEXT[] DEFAULT '{}'::text[];
      ALTER TABLE "Market_Contacts" ADD COLUMN IF NOT EXISTS emails TEXT[] DEFAULT '{}'::text[];
      ALTER TABLE "Market_Contacts" ADD COLUMN IF NOT EXISTS phones TEXT[] DEFAULT '{}'::text[];
    END
    $market_contacts_schema$;

    CREATE TABLE IF NOT EXISTS multimodal_operations (
      id SERIAL PRIMARY KEY,
      referencia VARCHAR(100) NOT NULL,
      modalidad VARCHAR(100) NOT NULL,
      coste_api NUMERIC(12, 2) NOT NULL,
      venta_agencia NUMERIC(12, 2) NOT NULL,
      fee_plataforma NUMERIC(12, 2) NOT NULL DEFAULT 50.00,
      estado VARCHAR(50) NOT NULL DEFAULT 'Cotizado',
      metadata JSONB DEFAULT '{}'::jsonb,
      created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
      updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
    );

    CREATE INDEX IF NOT EXISTS multimodal_operations_ref_idx
      ON multimodal_operations (referencia);
    CREATE INDEX IF NOT EXISTS multimodal_operations_created_at_idx
      ON multimodal_operations (created_at DESC);

    ALTER TABLE cargo_inquiries ADD COLUMN IF NOT EXISTS charterer_response_status TEXT;
    ALTER TABLE cargo_inquiries ADD COLUMN IF NOT EXISTS counter_offer_rate NUMERIC;
    ALTER TABLE cargo_inquiries ADD COLUMN IF NOT EXISTS counter_offer_notes TEXT;
    ALTER TABLE cargo_inquiries ADD COLUMN IF NOT EXISTS counter_offer_at TIMESTAMPTZ;
    ALTER TABLE cargo_inquiries ADD COLUMN IF NOT EXISTS accepted_by_charterer_at TIMESTAMPTZ;
    ALTER TABLE cargo_inquiries ADD COLUMN IF NOT EXISTS contact_unlocked_at TIMESTAMPTZ;
    ALTER TABLE cargo_inquiries ADD COLUMN IF NOT EXISTS contact_unlocked_by TEXT;
    ALTER TABLE cargo_inquiries ADD COLUMN IF NOT EXISTS owner_contact_snapshot JSONB;
    ALTER TABLE cargo_inquiries ADD COLUMN IF NOT EXISTS charterer_contact_snapshot JSONB;
    ALTER TABLE cargo_inquiries ADD COLUMN IF NOT EXISTS mandate_proof_data TEXT;
    ALTER TABLE cargo_inquiries ADD COLUMN IF NOT EXISTS mandate_proof_mime TEXT;
    ALTER TABLE cargo_inquiries ADD COLUMN IF NOT EXISTS mandate_proof_name TEXT;
    ALTER TABLE cargo_inquiries ADD COLUMN IF NOT EXISTS mandate_proof_size INTEGER;

    ALTER TABLE cargo_inquiries DROP CONSTRAINT IF EXISTS cargo_inquiries_status_check;
    ALTER TABLE cargo_inquiries ADD CONSTRAINT cargo_inquiries_status_check CHECK (status = ANY (ARRAY['PENDING'::text, 'QUOTED'::text, 'COUNTER_OFFER'::text, 'ACCEPTED_PENDING_OWNER'::text, 'CONTACT_UNLOCKED'::text, 'DECLINED'::text, 'REJECTED'::text]));
  `).then(() => undefined).catch((error: unknown) => {
    applicationSchemaReady = null;
    throw error;
  });

  return applicationSchemaReady;
}
