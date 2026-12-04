ALTER TABLE "cargo_inquiries" ADD COLUMN IF NOT EXISTS "load_rate_mt_day" integer;--> statement-breakpoint
ALTER TABLE "cargo_inquiries" ADD COLUMN IF NOT EXISTS "discharge_rate_mt_day" integer;--> statement-breakpoint
ALTER TABLE "cargo_inquiries" ADD COLUMN IF NOT EXISTS "load_laytime_terms" text;--> statement-breakpoint
ALTER TABLE "cargo_inquiries" ADD COLUMN IF NOT EXISTS "discharge_laytime_terms" text;--> statement-breakpoint
ALTER TABLE "cargo_inquiries" ADD COLUMN IF NOT EXISTS "freight_terms" text;
