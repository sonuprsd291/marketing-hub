CREATE TABLE "gsc_page_days" (
	"client_id" uuid NOT NULL,
	"date" date NOT NULL,
	"page" text NOT NULL,
	"clicks" integer DEFAULT 0 NOT NULL,
	"impressions" integer DEFAULT 0 NOT NULL,
	"position_sum" double precision DEFAULT 0 NOT NULL
);
--> statement-breakpoint
ALTER TABLE "gsc_fact_days" ADD COLUMN "page_totals" boolean DEFAULT false NOT NULL;--> statement-breakpoint
ALTER TABLE "seo_keywords" ADD COLUMN "volume_key" text;--> statement-breakpoint
ALTER TABLE "gsc_page_days" ADD CONSTRAINT "gsc_page_days_client_id_clients_id_fk" FOREIGN KEY ("client_id") REFERENCES "public"."clients"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "gsc_page_days_client_date" ON "gsc_page_days" USING btree ("client_id","date");--> statement-breakpoint
CREATE INDEX "gsc_page_days_client_page" ON "gsc_page_days" USING btree ("client_id","page");--> statement-breakpoint
UPDATE "seo_keywords" k SET "volume_key" = substr(md5(v."searches" || ':' || v."trend"::text), 1, 10) FROM "keyword_volumes" v WHERE v."client_id" = k."client_id" AND v."keyword" = k."keyword" AND v."searches" = k."searches" AND v."searches" > 0 AND jsonb_array_length(v."trend") > 0;
