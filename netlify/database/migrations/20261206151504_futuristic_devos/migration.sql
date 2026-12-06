ALTER TABLE "session_sync" ADD COLUMN "module_type" text DEFAULT 'vessel_tracking';--> statement-breakpoint
ALTER TABLE "session_sync" DROP CONSTRAINT "session_sync_pkey";--> statement-breakpoint
ALTER TABLE "session_sync" ADD PRIMARY KEY ("sync_id","module_type");--> statement-breakpoint
ALTER TABLE "session_sync" ALTER COLUMN "user_id" DROP NOT NULL;--> statement-breakpoint
CREATE INDEX "session_sync_user_id_idx" ON "session_sync" ("user_id");