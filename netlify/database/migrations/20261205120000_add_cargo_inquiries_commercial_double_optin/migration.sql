ALTER TABLE "cargo_inquiries" ADD COLUMN IF NOT EXISTS "charterer_response_status" text;--> statement-breakpoint
ALTER TABLE "cargo_inquiries" ADD COLUMN IF NOT EXISTS "counter_offer_rate" numeric;--> statement-breakpoint
ALTER TABLE "cargo_inquiries" ADD COLUMN IF NOT EXISTS "counter_offer_notes" text;--> statement-breakpoint
ALTER TABLE "cargo_inquiries" ADD COLUMN IF NOT EXISTS "counter_offer_at" timestamp with time zone;--> statement-breakpoint
ALTER TABLE "cargo_inquiries" ADD COLUMN IF NOT EXISTS "accepted_by_charterer_at" timestamp with time zone;--> statement-breakpoint
ALTER TABLE "cargo_inquiries" ADD COLUMN IF NOT EXISTS "contact_unlocked_at" timestamp with time zone;--> statement-breakpoint
ALTER TABLE "cargo_inquiries" ADD COLUMN IF NOT EXISTS "contact_unlocked_by" text;--> statement-breakpoint
ALTER TABLE "cargo_inquiries" ADD COLUMN IF NOT EXISTS "owner_contact_snapshot" jsonb;--> statement-breakpoint
ALTER TABLE "cargo_inquiries" ADD COLUMN IF NOT EXISTS "charterer_contact_snapshot" jsonb;--> statement-breakpoint
ALTER TABLE "cargo_inquiries" DROP CONSTRAINT IF EXISTS "cargo_inquiries_status_check";--> statement-breakpoint
ALTER TABLE "cargo_inquiries" ADD CONSTRAINT "cargo_inquiries_status_check" CHECK ("status" = ANY (ARRAY['PENDING'::text, 'QUOTED'::text, 'COUNTER_OFFER'::text, 'ACCEPTED_PENDING_OWNER'::text, 'CONTACT_UNLOCKED'::text, 'DECLINED'::text, 'REJECTED'::text]));
