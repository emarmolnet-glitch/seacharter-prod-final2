-- Migración compatible para circuito de borrador de Recap al armador (RECAP_OWNER)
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
ALTER TABLE "guest_invites" ADD CONSTRAINT "guest_invites_invite_type_check" CHECK ("invite_type" = ANY (ARRAY['SUBMIT_CARGO'::text, 'QUOTE_CARGO'::text, 'DEAL_ROOM'::text, 'RECAP_OWNER'::text]));--> statement-breakpoint

ALTER TABLE "broker_fixtures" ADD COLUMN IF NOT EXISTS "recap_owner_sent_at" timestamp with time zone;--> statement-breakpoint
ALTER TABLE "broker_fixtures" ADD COLUMN IF NOT EXISTS "recap_owner_email" text;--> statement-breakpoint
ALTER TABLE "broker_fixtures" ADD COLUMN IF NOT EXISTS "recap_owner_invite_id" integer;--> statement-breakpoint
ALTER TABLE "broker_fixtures" ADD COLUMN IF NOT EXISTS "owner_recap_status" text;--> statement-breakpoint
ALTER TABLE "broker_fixtures" ADD COLUMN IF NOT EXISTS "owner_recap_notes" text;--> statement-breakpoint
ALTER TABLE "broker_fixtures" ADD COLUMN IF NOT EXISTS "owner_recap_responded_at" timestamp with time zone;
