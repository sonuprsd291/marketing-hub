ALTER TABLE "task_logs" ADD COLUMN "outcome" text;--> statement-breakpoint
ALTER TABLE "task_logs" ADD COLUMN "target" integer;--> statement-breakpoint
ALTER TABLE "task_logs" ADD COLUMN "done_count" integer;--> statement-breakpoint
ALTER TABLE "task_logs" ADD COLUMN "reason" text;--> statement-breakpoint
ALTER TABLE "tasks" ADD COLUMN "end_date" date;--> statement-breakpoint
ALTER TABLE "tasks" ADD COLUMN "target" integer;--> statement-breakpoint
ALTER TABLE "tasks" ADD COLUMN "work_date" date;--> statement-breakpoint
CREATE INDEX "tasks_work_date" ON "tasks" USING btree ("work_date");--> statement-breakpoint
ALTER TABLE "task_logs" ADD CONSTRAINT "task_logs_outcome_valid" CHECK ("task_logs"."outcome" is null or "task_logs"."outcome" in ('done','partial','skipped','blocked'));--> statement-breakpoint
ALTER TABLE "tasks" ADD CONSTRAINT "tasks_target_valid" CHECK ("tasks"."target" is null or "tasks"."target" between 1 and 1000);--> statement-breakpoint
-- Work date for finished tasks: the due date when closed late (so late-closed November work stays in November), else the day it was closed (IST).
UPDATE "tasks" SET "work_date" = CASE
  WHEN "due_date" IS NOT NULL AND "due_date" < ("completed_at" AT TIME ZONE 'Asia/Kolkata')::date THEN "due_date"
  ELSE ("completed_at" AT TIME ZONE 'Asia/Kolkata')::date END
WHERE "status" = 'done' AND "completed_at" IS NOT NULL AND "work_date" IS NULL;--> statement-breakpoint
-- Repeating work can't be "Done": reopen it (with a note in its history) so each day is logged instead.
INSERT INTO "task_logs" ("task_id", "kind", "note")
SELECT "id", 'status', 'Done → In progress (repeating work stays open; log each day instead)' FROM "tasks" WHERE "recurrence" <> 'none' AND "status" = 'done';--> statement-breakpoint
UPDATE "tasks" SET "status" = 'in_progress', "completed_at" = NULL, "work_date" = NULL, "updated_at" = now() WHERE "recurrence" <> 'none' AND "status" = 'done';--> statement-breakpoint
-- Quantities written into titles, e.g. "Article Submission (2)", become the task's target.
UPDATE "tasks" SET "target" = (regexp_match("title", '\(([1-9][0-9]{0,2})\)\s*$'))[1]::int, "title" = btrim(regexp_replace("title", '\s*\(([1-9][0-9]{0,2})\)\s*$', ''))
WHERE "target" IS NULL AND "title" ~ '\S\s*\(([1-9][0-9]{0,2})\)\s*$';
