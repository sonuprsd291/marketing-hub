ALTER TABLE "tasks" DROP CONSTRAINT "tasks_recurrence_valid";--> statement-breakpoint
ALTER TABLE "task_logs" ADD COLUMN "links" jsonb DEFAULT '[]'::jsonb NOT NULL;--> statement-breakpoint
ALTER TABLE "tasks" ADD COLUMN "repeat_days" jsonb DEFAULT '[]'::jsonb NOT NULL;--> statement-breakpoint
ALTER TABLE "tasks" ADD CONSTRAINT "tasks_recurrence_valid" CHECK ("tasks"."recurrence" in ('none','daily','weekly','monthly'));