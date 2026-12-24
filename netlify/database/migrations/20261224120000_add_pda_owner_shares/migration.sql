CREATE TABLE IF NOT EXISTS "pda_owner_shares" (
  "id" SERIAL PRIMARY KEY,
  "fixture_id" TEXT NOT NULL,
  "pda_source_id" TEXT,
  "port_role" VARCHAR(10) NOT NULL,
  "port_name" TEXT NOT NULL,
  "owner_email" TEXT NOT NULL,
  "owner_name" TEXT,
  "visibility_mode" VARCHAR(30) NOT NULL DEFAULT 'BLIND_ZERO_LEAK',
  "payload_json" JSONB NOT NULL,
  "shared_by_user_id" TEXT,
  "email_sent" BOOLEAN NOT NULL DEFAULT FALSE,
  "created_at" TIMESTAMPTZ NOT NULL DEFAULT NOW()
);--> statement-breakpoint

CREATE INDEX IF NOT EXISTS "idx_pda_owner_shares_fixture_id" ON "pda_owner_shares"("fixture_id");--> statement-breakpoint
CREATE INDEX IF NOT EXISTS "idx_pda_owner_shares_owner_email" ON "pda_owner_shares"("owner_email");--> statement-breakpoint
