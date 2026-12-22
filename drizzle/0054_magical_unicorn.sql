ALTER TABLE "alerts" ADD COLUMN "ai_explanation" text;--> statement-breakpoint
ALTER TABLE "alerts" ADD COLUMN "ai_explained_at" timestamp with time zone;