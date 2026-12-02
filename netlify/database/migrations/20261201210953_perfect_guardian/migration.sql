CREATE TABLE "cargo_inquiries" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid(),
	"position_id" uuid NOT NULL,
	"owner_org_id" uuid NOT NULL,
	"charterer_org_id" uuid NOT NULL,
	"cargo_product" text NOT NULL,
	"cargo_qty_mt" numeric NOT NULL,
	"pol_name" text NOT NULL,
	"pod_name" text NOT NULL,
	"laycan_start" text,
	"laycan_end" text,
	"vetting_snapshot_json" jsonb,
	"status" text DEFAULT 'PENDING' NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "organizations" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid(),
	"name" text NOT NULL UNIQUE,
	"org_type" text NOT NULL,
	"subscription_status" text DEFAULT 'TRIAL' NOT NULL,
	"trial_ends_at" timestamp with time zone,
	"stripe_customer_id" text,
	"vetting_status" text DEFAULT 'PENDING' NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "owner_vessel_positions" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid(),
	"organization_id" uuid NOT NULL,
	"imo_number" text NOT NULL,
	"open_port" text NOT NULL,
	"open_date" text NOT NULL,
	"public_zone_label" text,
	"dwt_range_label" text,
	"commercial_status" text DEFAULT 'OPEN' NOT NULL,
	"is_public_anonymized" boolean DEFAULT true NOT NULL,
	"notes" text,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "users" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid(),
	"organization_id" uuid NOT NULL,
	"email" text NOT NULL UNIQUE,
	"password_hash" text NOT NULL,
	"full_name" text,
	"role" text NOT NULL,
	"is_active" boolean DEFAULT true NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
ALTER TABLE "cargo_inquiries" ADD CONSTRAINT "cargo_inquiries_position_id_owner_vessel_positions_id_fkey" FOREIGN KEY ("position_id") REFERENCES "owner_vessel_positions"("id") ON DELETE CASCADE;--> statement-breakpoint
ALTER TABLE "cargo_inquiries" ADD CONSTRAINT "cargo_inquiries_owner_org_id_organizations_id_fkey" FOREIGN KEY ("owner_org_id") REFERENCES "organizations"("id");--> statement-breakpoint
ALTER TABLE "cargo_inquiries" ADD CONSTRAINT "cargo_inquiries_charterer_org_id_organizations_id_fkey" FOREIGN KEY ("charterer_org_id") REFERENCES "organizations"("id");--> statement-breakpoint
ALTER TABLE "owner_vessel_positions" ADD CONSTRAINT "owner_vessel_positions_organization_id_organizations_id_fkey" FOREIGN KEY ("organization_id") REFERENCES "organizations"("id") ON DELETE CASCADE;--> statement-breakpoint
ALTER TABLE "users" ADD CONSTRAINT "users_organization_id_organizations_id_fkey" FOREIGN KEY ("organization_id") REFERENCES "organizations"("id") ON DELETE CASCADE;