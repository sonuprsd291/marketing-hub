ALTER TABLE "gbp_daily" ADD COLUMN "location" text DEFAULT '' NOT NULL;--> statement-breakpoint
UPDATE "gbp_daily" d SET "location" = split_part(ci."config"->>'location', '/locations/', 2) FROM "client_integrations" ci WHERE ci."client_id" = d."client_id" AND ci."provider" = 'gbp' AND ci."config"->>'location' LIKE '%/locations/%';--> statement-breakpoint
ALTER TABLE "gbp_daily" DROP CONSTRAINT "gbp_daily_client_id_date_pk";--> statement-breakpoint
ALTER TABLE "gbp_daily" ADD CONSTRAINT "gbp_daily_client_id_location_date_pk" PRIMARY KEY("client_id","location","date");
