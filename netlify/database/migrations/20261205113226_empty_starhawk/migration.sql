ALTER TABLE "cargo_inquiries" ADD COLUMN "charterer_response_status" text;--> statement-breakpoint
ALTER TABLE "cargo_inquiries" ADD COLUMN "counter_offer_rate" numeric;--> statement-breakpoint
ALTER TABLE "cargo_inquiries" ADD COLUMN "counter_offer_notes" text;--> statement-breakpoint
ALTER TABLE "cargo_inquiries" ADD COLUMN "counter_offer_at" timestamp with time zone;--> statement-breakpoint
ALTER TABLE "cargo_inquiries" ADD COLUMN "accepted_by_charterer_at" timestamp with time zone;--> statement-breakpoint
ALTER TABLE "cargo_inquiries" ADD COLUMN "contact_unlocked_at" timestamp with time zone;--> statement-breakpoint
ALTER TABLE "cargo_inquiries" ADD COLUMN "contact_unlocked_by" text;--> statement-breakpoint
ALTER TABLE "cargo_inquiries" ADD COLUMN "owner_contact_snapshot" jsonb;--> statement-breakpoint
ALTER TABLE "cargo_inquiries" ADD COLUMN "charterer_contact_snapshot" jsonb;