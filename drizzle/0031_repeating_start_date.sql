ALTER TABLE "tasks" ADD COLUMN "start_date" date;--> statement-breakpoint
-- Repeating work counts from the day it was created, or its first log if earlier.
UPDATE "tasks" t SET "start_date" = LEAST(("created_at" AT TIME ZONE 'Asia/Kolkata')::date, COALESCE((SELECT min(l."day") FROM "task_logs" l WHERE l."task_id" = t."id" AND l."kind" = 'work'), 'infinity'::date))
WHERE "recurrence" <> 'none' AND "start_date" IS NULL;
