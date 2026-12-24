CREATE TABLE "pda_owner_shares" (
	"id" serial PRIMARY KEY,
	"fixture_id" text NOT NULL,
	"pda_source_id" text,
	"port_role" varchar(10) NOT NULL,
	"port_name" text NOT NULL,
	"owner_email" text NOT NULL,
	"owner_name" text,
	"visibility_mode" varchar(30) DEFAULT 'BLIND_ZERO_LEAK' NOT NULL,
	"payload_json" jsonb NOT NULL,
	"shared_by_user_id" text,
	"email_sent" boolean DEFAULT false NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL
);
