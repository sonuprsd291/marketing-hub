ALTER TABLE "clients" ADD COLUMN "serp_location" text;--> statement-breakpoint
ALTER TABLE "serp_ranks" ADD COLUMN "device" text;--> statement-breakpoint
ALTER TABLE "serp_ranks" ADD COLUMN "location" text;--> statement-breakpoint
ALTER TABLE "serp_ranks" ADD COLUMN "local_pack" integer;--> statement-breakpoint
ALTER TABLE "serp_ranks" ADD COLUMN "ai_overview" boolean DEFAULT false NOT NULL;