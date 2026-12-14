ALTER TABLE "index_status" ADD COLUMN "origin" text DEFAULT 'sitemap' NOT NULL;--> statement-breakpoint
ALTER TABLE "index_status" ADD COLUMN "crawl" jsonb;--> statement-breakpoint
ALTER TABLE "index_status" ADD COLUMN "crawled_at" timestamp with time zone;