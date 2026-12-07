ALTER TABLE "schedule_item_run" DROP CONSTRAINT "schedule_item_run_status_ck";--> statement-breakpoint
ALTER TABLE "master_schedule_item" ADD COLUMN "start_wait_seconds" integer DEFAULT 0 NOT NULL;--> statement-breakpoint
ALTER TABLE "runtime_schedule_item" ADD COLUMN "start_wait_seconds" integer DEFAULT 0 NOT NULL;--> statement-breakpoint
ALTER TABLE "schedule_item_run" ADD COLUMN "due_at" timestamp with time zone;--> statement-breakpoint
CREATE INDEX "schedule_item_run_waiting_idx" ON "schedule_item_run" USING btree ("due_at") WHERE "schedule_item_run"."status" = 'waiting';--> statement-breakpoint
ALTER TABLE "schedule_item_run" ADD CONSTRAINT "schedule_item_run_status_ck" CHECK ("schedule_item_run"."status" in ('started','finished','not_triggered','skipped_disabled','held','start_requested','cancelled','skipped_on_resume','failed_to_start','lost','waiting'));