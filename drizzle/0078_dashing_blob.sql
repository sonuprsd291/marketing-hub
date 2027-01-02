ALTER TABLE "merchant_daily" ADD COLUMN "account_id" text DEFAULT '' NOT NULL;--> statement-breakpoint
ALTER TABLE "merchant_products" ADD COLUMN "account_id" text DEFAULT '' NOT NULL;--> statement-breakpoint
ALTER TABLE "linkedin_daily" ADD COLUMN "org_id" text DEFAULT '' NOT NULL;--> statement-breakpoint
-- Rows stored so far don't say which account or page they came from. When the latest sync failed they can be another one's: that link counts as never read, and its next good sync reads 90 days again.
UPDATE "client_integrations" SET "last_sync_at" = NULL, "created_at" = now() WHERE "provider" IN ('merchant', 'linkedin') AND "last_error" IS NOT NULL;--> statement-breakpoint
-- Every other link: the days it can have read itself (from 90 days before it was made) are marked with its account or page. The rest stays stored without one, and is not shown. Nothing is deleted.
UPDATE "merchant_daily" d SET "account_id" = ci."config"->>'accountId' FROM "client_integrations" ci WHERE ci."client_id" = d."client_id" AND ci."provider" = 'merchant' AND ci."last_sync_at" IS NOT NULL AND ci."config"->>'accountId' IS NOT NULL AND d."date" >= (ci."created_at" AT TIME ZONE 'UTC')::date - 90;--> statement-breakpoint
UPDATE "merchant_products" p SET "account_id" = ci."config"->>'accountId' FROM "client_integrations" ci WHERE ci."client_id" = p."client_id" AND ci."provider" = 'merchant' AND ci."last_sync_at" IS NOT NULL AND ci."config"->>'accountId' IS NOT NULL;--> statement-breakpoint
UPDATE "linkedin_daily" d SET "org_id" = ci."config"->>'orgId' FROM "client_integrations" ci WHERE ci."client_id" = d."client_id" AND ci."provider" = 'linkedin' AND ci."last_sync_at" IS NOT NULL AND ci."config"->>'orgId' IS NOT NULL AND d."date" >= (ci."created_at" AT TIME ZONE 'UTC')::date - 90;--> statement-breakpoint
ALTER TABLE "merchant_daily" DROP CONSTRAINT "merchant_daily_client_id_date_pk";--> statement-breakpoint
ALTER TABLE "merchant_products" DROP CONSTRAINT "merchant_products_client_id_offer_id_pk";--> statement-breakpoint
ALTER TABLE "linkedin_daily" DROP CONSTRAINT "linkedin_daily_client_id_date_pk";--> statement-breakpoint
ALTER TABLE "merchant_daily" ADD CONSTRAINT "merchant_daily_client_id_account_id_date_pk" PRIMARY KEY("client_id","account_id","date");--> statement-breakpoint
ALTER TABLE "merchant_products" ADD CONSTRAINT "merchant_products_client_id_account_id_offer_id_pk" PRIMARY KEY("client_id","account_id","offer_id");--> statement-breakpoint
ALTER TABLE "linkedin_daily" ADD CONSTRAINT "linkedin_daily_client_id_org_id_date_pk" PRIMARY KEY("client_id","org_id","date");
