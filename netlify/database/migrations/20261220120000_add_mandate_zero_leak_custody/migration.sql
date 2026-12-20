CREATE TABLE IF NOT EXISTS "broker_private_orders" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid(),
	"broker_user_id" text,
	"pol_name" text,
	"pol_country" character(2),
	"pod_name" text,
	"pod_country" character(2),
	"corridor" text,
	"cargo_product" text,
	"cargo_qty_mt" numeric,
	"load_rate_mt_day" numeric,
	"discharge_rate_mt_day" numeric,
	"laytime_pol" text,
	"laytime_pod" text,
	"laydays_start_at" date,
	"cancelling_at" date,
	"loading_terms" text,
	"freight_target" numeric,
	"commission_pct" numeric,
	"charterer_name" text,
	"company_name" text,
	"contact_name" text,
	"vat_id" text,
	"email" text,
	"phone" text,
	"cargo_source" text,
	"shipper_plan_tier" text,
	"kyc_status" text,
	"has_photos" boolean,
	"has_h18" boolean,
	"notes" text,
	"status" text,
	"mandate_type" text,
	"mandate_doc_sha256" text,
	"mandate_status" text,
	"mandate_doc_data" text,
	"mandate_doc_mime" text,
	"mandate_doc_name" text,
	"mandate_doc_size" integer,
	"created_at" timestamp with time zone DEFAULT now(),
	"updated_at" timestamp with time zone DEFAULT now()
);--> statement-breakpoint
ALTER TABLE "broker_private_orders" ADD COLUMN IF NOT EXISTS "mandate_type" text;--> statement-breakpoint
ALTER TABLE "broker_private_orders" ADD COLUMN IF NOT EXISTS "mandate_doc_sha256" text;--> statement-breakpoint
ALTER TABLE "broker_private_orders" ADD COLUMN IF NOT EXISTS "mandate_status" text;--> statement-breakpoint
ALTER TABLE "broker_private_orders" ADD COLUMN IF NOT EXISTS "mandate_doc_data" text;--> statement-breakpoint
ALTER TABLE "broker_private_orders" ADD COLUMN IF NOT EXISTS "mandate_doc_mime" text;--> statement-breakpoint
ALTER TABLE "broker_private_orders" ADD COLUMN IF NOT EXISTS "mandate_doc_name" text;--> statement-breakpoint
ALTER TABLE "broker_private_orders" ADD COLUMN IF NOT EXISTS "mandate_doc_size" integer;--> statement-breakpoint
ALTER TABLE "cargo_inquiries" ADD COLUMN IF NOT EXISTS "mandate_type" text;--> statement-breakpoint
ALTER TABLE "cargo_inquiries" ADD COLUMN IF NOT EXISTS "mandate_doc_sha256" text;--> statement-breakpoint
ALTER TABLE "cargo_inquiries" ADD COLUMN IF NOT EXISTS "mandate_status" text;--> statement-breakpoint
ALTER TABLE "users" DROP CONSTRAINT IF EXISTS "users_role_check";--> statement-breakpoint
ALTER TABLE "users" ADD CONSTRAINT "users_role_check" CHECK ("role" = ANY (ARRAY['SUPER_ADMIN'::text, 'OWNER'::text, 'CHARTERER'::text, 'BROKER'::text]));
