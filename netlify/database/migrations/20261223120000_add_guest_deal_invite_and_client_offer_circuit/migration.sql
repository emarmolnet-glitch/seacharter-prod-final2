-- Migración compatible para circuito de oferta a cliente y deal room invitado (DEAL_ROOM)
CREATE TABLE IF NOT EXISTS "guest_invites" (
  "id" serial PRIMARY KEY,
  "token_hash" text NOT NULL,
  "invite_type" text NOT NULL,
  "expediente_id" text,
  "company_id" integer,
  "company_name" text,
  "invited_role" text,
  "invited_email" text NOT NULL,
  "protect_agency_nomination" boolean NOT NULL DEFAULT false,
  "max_uses" integer NOT NULL DEFAULT 1,
  "use_count" integer NOT NULL DEFAULT 0,
  "status" text NOT NULL DEFAULT 'SENT',
  "expires_at" timestamp with time zone NOT NULL,
  "opened_at" timestamp with time zone,
  "submitted_at" timestamp with time zone,
  "created_by" text,
  "created_at" timestamp with time zone NOT NULL DEFAULT now()
);--> statement-breakpoint

DO $$
BEGIN
  -- Si existe un check constraint en guest_invites para invite_type, eliminarlo de forma segura e idempotente
  IF EXISTS (
    SELECT 1 FROM information_schema.constraint_column_usage
    WHERE table_name = 'guest_invites' AND column_name = 'invite_type'
  ) THEN
    EXECUTE (
      SELECT 'ALTER TABLE "guest_invites" DROP CONSTRAINT IF EXISTS ' || quote_ident(constraint_name)
      FROM information_schema.constraint_column_usage
      WHERE table_name = 'guest_invites' AND column_name = 'invite_type'
      LIMIT 1
    );
  END IF;
END $$;--> statement-breakpoint

ALTER TABLE "guest_invites" DROP CONSTRAINT IF EXISTS "guest_invites_invite_type_check";--> statement-breakpoint
ALTER TABLE "guest_invites" ADD CONSTRAINT "guest_invites_invite_type_check" CHECK ("invite_type" = ANY (ARRAY['SUBMIT_CARGO'::text, 'QUOTE_CARGO'::text, 'DEAL_ROOM'::text]));--> statement-breakpoint

CREATE TABLE IF NOT EXISTS "broker_fixtures" (
  "id" serial PRIMARY KEY,
  "broker_user_id" text NOT NULL,
  "cargo_route_id" text,
  "company_id" bigint,
  "counterparty_name" text NOT NULL,
  "counterparty_email" text,
  "vessel_name" text,
  "vessel_imo" text,
  "load_port" text NOT NULL,
  "discharge_port" text NOT NULL,
  "cargo_type" text,
  "quantity_mt" numeric,
  "laycan_start" date,
  "laycan_end" date,
  "freight_rate_usd" numeric,
  "rate_basis" text NOT NULL DEFAULT 'PER_MT',
  "status" text NOT NULL DEFAULT 'INDICATION',
  "created_at" timestamp with time zone NOT NULL DEFAULT now(),
  "updated_at" timestamp with time zone NOT NULL DEFAULT now()
);--> statement-breakpoint

ALTER TABLE "broker_fixtures" ADD COLUMN IF NOT EXISTS "client_offer_sent_at" timestamp with time zone;--> statement-breakpoint
ALTER TABLE "broker_fixtures" ADD COLUMN IF NOT EXISTS "client_offer_rate_usd" numeric;--> statement-breakpoint
ALTER TABLE "broker_fixtures" ADD COLUMN IF NOT EXISTS "client_offer_notes" text;--> statement-breakpoint
ALTER TABLE "broker_fixtures" ADD COLUMN IF NOT EXISTS "client_email" text;--> statement-breakpoint
ALTER TABLE "broker_fixtures" ADD COLUMN IF NOT EXISTS "client_name" text;--> statement-breakpoint
ALTER TABLE "broker_fixtures" ADD COLUMN IF NOT EXISTS "client_is_registered" boolean DEFAULT false;--> statement-breakpoint
ALTER TABLE "broker_fixtures" ADD COLUMN IF NOT EXISTS "client_response_status" text;--> statement-breakpoint
ALTER TABLE "broker_fixtures" ADD COLUMN IF NOT EXISTS "client_counter_rate_usd" numeric;--> statement-breakpoint
ALTER TABLE "broker_fixtures" ADD COLUMN IF NOT EXISTS "client_counter_notes" text;--> statement-breakpoint
ALTER TABLE "broker_fixtures" ADD COLUMN IF NOT EXISTS "client_responded_at" timestamp with time zone;--> statement-breakpoint
ALTER TABLE "broker_fixtures" ADD COLUMN IF NOT EXISTS "deal_invite_id" integer;--> statement-breakpoint
ALTER TABLE "broker_fixtures" ADD COLUMN IF NOT EXISTS "timeline_events_json" jsonb DEFAULT '[]'::jsonb;
