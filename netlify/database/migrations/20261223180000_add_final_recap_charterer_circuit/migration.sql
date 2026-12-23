-- Migración compatible para circuito de envío de Fixture Recap Definitivo al Cargador (FINAL_RECAP_CHARTERER)
ALTER TABLE "broker_fixtures" ADD COLUMN IF NOT EXISTS "final_recap_sent_at" timestamp with time zone;--> statement-breakpoint
ALTER TABLE "broker_fixtures" ADD COLUMN IF NOT EXISTS "final_recap_email" text;--> statement-breakpoint
ALTER TABLE "broker_fixtures" ADD COLUMN IF NOT EXISTS "charterer_recap_status" text;--> statement-breakpoint
ALTER TABLE "broker_fixtures" ADD COLUMN IF NOT EXISTS "charterer_recap_notes" text;--> statement-breakpoint
ALTER TABLE "broker_fixtures" ADD COLUMN IF NOT EXISTS "charterer_recap_responded_at" timestamp with time zone;
