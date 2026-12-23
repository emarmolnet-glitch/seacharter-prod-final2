-- Migración segura e idempotente para admitir invite_type = 'PDA_REQUEST' en guest_invites
DO $$
BEGIN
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
ALTER TABLE "guest_invites" ADD CONSTRAINT "guest_invites_invite_type_check" CHECK ("invite_type" = ANY (ARRAY['SUBMIT_CARGO'::text, 'QUOTE_CARGO'::text, 'DEAL_ROOM'::text, 'RECAP_OWNER'::text, 'PDA_REQUEST'::text]));--> statement-breakpoint
