ALTER TABLE "merchant_products" ALTER COLUMN "clicks_30" DROP DEFAULT;--> statement-breakpoint
ALTER TABLE "merchant_products" ALTER COLUMN "clicks_30" DROP NOT NULL;--> statement-breakpoint
ALTER TABLE "merchant_products" ALTER COLUMN "impressions_30" DROP DEFAULT;--> statement-breakpoint
ALTER TABLE "merchant_products" ALTER COLUMN "impressions_30" DROP NOT NULL;