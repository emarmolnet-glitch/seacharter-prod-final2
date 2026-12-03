ALTER TABLE "organizations" ADD COLUMN IF NOT EXISTS "databridge_company_id" integer;--> statement-breakpoint
ALTER TABLE "organizations" ADD COLUMN IF NOT EXISTS "tax_id_vat" text;--> statement-breakpoint
ALTER TABLE "organizations" ADD COLUMN IF NOT EXISTS "country_code" char(2);--> statement-breakpoint
ALTER TABLE "organizations" ADD COLUMN IF NOT EXISTS "fiscal_address" text;--> statement-breakpoint
ALTER TABLE "organizations" ADD COLUMN IF NOT EXISTS "contact_email" text;--> statement-breakpoint
ALTER TABLE "organizations" ADD COLUMN IF NOT EXISTS "kyc_level" smallint DEFAULT 0 NOT NULL;--> statement-breakpoint
ALTER TABLE "organizations" ADD COLUMN IF NOT EXISTS "kyc_status" text DEFAULT 'UNVERIFIED' NOT NULL;--> statement-breakpoint
ALTER TABLE "organizations" ADD COLUMN IF NOT EXISTS "kyc_valid_until" date;--> statement-breakpoint
CREATE INDEX IF NOT EXISTS "organizations_tax_id_vat_idx" ON "organizations" ("tax_id_vat");--> statement-breakpoint
CREATE INDEX IF NOT EXISTS "organizations_databridge_company_id_idx" ON "organizations" ("databridge_company_id");
