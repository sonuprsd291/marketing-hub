ALTER TABLE "keyword_research" ADD COLUMN "gsc" jsonb;--> statement-breakpoint
ALTER TABLE "keyword_research" ADD COLUMN "seed_origin" jsonb DEFAULT '{}'::jsonb NOT NULL;