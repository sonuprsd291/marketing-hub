ALTER TABLE "index_status" ADD COLUMN "bing_state" text DEFAULT 'unchecked' NOT NULL;--> statement-breakpoint
ALTER TABLE "index_status" ADD COLUMN "bing_reason" text DEFAULT '' NOT NULL;--> statement-breakpoint
ALTER TABLE "index_status" ADD COLUMN "bing_http" integer;--> statement-breakpoint
ALTER TABLE "index_status" ADD COLUMN "bing_note" text DEFAULT '' NOT NULL;--> statement-breakpoint
ALTER TABLE "index_status" ADD COLUMN "bing_discovered" timestamp with time zone;--> statement-breakpoint
ALTER TABLE "index_status" ADD COLUMN "bing_crawl" timestamp with time zone;--> statement-breakpoint
ALTER TABLE "index_status" ADD COLUMN "bing_checked_at" timestamp with time zone;