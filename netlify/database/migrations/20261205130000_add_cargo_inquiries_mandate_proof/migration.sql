ALTER TABLE "cargo_inquiries" ADD COLUMN IF NOT EXISTS "mandate_proof_data" text;--> statement-breakpoint
ALTER TABLE "cargo_inquiries" ADD COLUMN IF NOT EXISTS "mandate_proof_mime" text;--> statement-breakpoint
ALTER TABLE "cargo_inquiries" ADD COLUMN IF NOT EXISTS "mandate_proof_name" text;--> statement-breakpoint
ALTER TABLE "cargo_inquiries" ADD COLUMN IF NOT EXISTS "mandate_proof_size" integer;
