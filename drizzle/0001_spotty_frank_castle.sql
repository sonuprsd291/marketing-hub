ALTER TABLE "campaign_stats" ADD COLUMN "purchases" double precision DEFAULT 0 NOT NULL;--> statement-breakpoint
ALTER TABLE "campaign_stats" ADD COLUMN "purchase_revenue" double precision DEFAULT 0 NOT NULL;--> statement-breakpoint
ALTER TABLE "clients" ADD COLUMN "business_type" text DEFAULT 'lead_gen' NOT NULL;--> statement-breakpoint
ALTER TABLE "clients" ADD COLUMN "reporting" jsonb;--> statement-breakpoint
ALTER TABLE "metrics_daily" ADD COLUMN "purchases" double precision DEFAULT 0 NOT NULL;--> statement-breakpoint
ALTER TABLE "metrics_daily" ADD COLUMN "purchase_revenue" double precision DEFAULT 0 NOT NULL;