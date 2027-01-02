ALTER TABLE "linkedin_daily" ADD COLUMN "org_id" text DEFAULT '' NOT NULL;--> statement-breakpoint
ALTER TABLE "merchant_daily" ADD COLUMN "account_id" text DEFAULT '' NOT NULL;--> statement-breakpoint
ALTER TABLE "merchant_products" ADD COLUMN "account_id" text DEFAULT '' NOT NULL;--> statement-breakpoint
ALTER TABLE "linkedin_daily" DROP CONSTRAINT "linkedin_daily_client_id_date_pk";--> statement-breakpoint
ALTER TABLE "merchant_daily" DROP CONSTRAINT "merchant_daily_client_id_date_pk";--> statement-breakpoint
ALTER TABLE "merchant_products" DROP CONSTRAINT "merchant_products_client_id_offer_id_pk";--> statement-breakpoint
ALTER TABLE "linkedin_daily" ADD CONSTRAINT "linkedin_daily_client_id_org_id_date_pk" PRIMARY KEY("client_id","org_id","date");--> statement-breakpoint
ALTER TABLE "merchant_daily" ADD CONSTRAINT "merchant_daily_client_id_account_id_date_pk" PRIMARY KEY("client_id","account_id","date");--> statement-breakpoint
ALTER TABLE "merchant_products" ADD CONSTRAINT "merchant_products_client_id_account_id_offer_id_pk" PRIMARY KEY("client_id","account_id","offer_id");--> statement-breakpoint
-- Which account or page the rows so far are from is unknown: they stay, without one, and are not shown. So the linked one counts as not read yet until its next good sync, which reads 90 days.
UPDATE "client_integrations" SET "created_at" = "last_sync_at", "last_sync_at" = NULL WHERE "provider" IN ('merchant', 'linkedin') AND "last_sync_at" IS NOT NULL;
