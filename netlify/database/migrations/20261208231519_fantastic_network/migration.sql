CREATE TABLE IF NOT EXISTS "maritime_companies" (
	"id" serial PRIMARY KEY,
	"company_name" text,
	"desk_email" text,
	"fallback_email" text,
	"phone" text,
	"whatsapp_phone" text,
	"contact_person" text,
	"country_code" text,
	"company_role" text,
	"status" text,
	"cargo_segments" text[] DEFAULT '{}'::text[],
	"fleet_count" integer DEFAULT 0,
	"website_url" text,
	"enrichment_status" text DEFAULT 'PENDING',
	"enrichment_attempts" integer DEFAULT 0,
	"last_enriched_at" timestamp with time zone,
	"created_at" timestamp with time zone DEFAULT now(),
	"updated_at" timestamp with time zone DEFAULT now()
);
--> statement-breakpoint
ALTER TABLE "maritime_companies" ADD COLUMN IF NOT EXISTS "cargo_segments" text[] DEFAULT '{}'::text[];
--> statement-breakpoint
ALTER TABLE "maritime_companies" ADD COLUMN IF NOT EXISTS "fleet_count" integer DEFAULT 0;
--> statement-breakpoint
ALTER TABLE "maritime_companies" ADD COLUMN IF NOT EXISTS "website_url" text;
--> statement-breakpoint
ALTER TABLE "maritime_companies" ADD COLUMN IF NOT EXISTS "enrichment_status" text DEFAULT 'PENDING';
--> statement-breakpoint
ALTER TABLE "maritime_companies" ADD COLUMN IF NOT EXISTS "enrichment_attempts" integer DEFAULT 0;
--> statement-breakpoint
ALTER TABLE "maritime_companies" ADD COLUMN IF NOT EXISTS "last_enriched_at" timestamp with time zone;
--> statement-breakpoint
CREATE INDEX IF NOT EXISTS "maritime_companies_enrichment_idx" ON "maritime_companies" ("enrichment_status","last_enriched_at");