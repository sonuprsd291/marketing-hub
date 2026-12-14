CREATE TABLE "gsc_monthly" (
	"id" serial PRIMARY KEY NOT NULL,
	"client_id" uuid NOT NULL,
	"month" text NOT NULL,
	"kind" text NOT NULL,
	"key" text NOT NULL,
	"clicks" integer DEFAULT 0 NOT NULL,
	"impressions" integer DEFAULT 0 NOT NULL,
	"position" double precision DEFAULT 0 NOT NULL
);
--> statement-breakpoint
ALTER TABLE "gsc_monthly" ADD CONSTRAINT "gsc_monthly_client_id_clients_id_fk" FOREIGN KEY ("client_id") REFERENCES "public"."clients"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
CREATE UNIQUE INDEX "gsc_monthly_key" ON "gsc_monthly" USING btree ("client_id","month","kind","key");--> statement-breakpoint
CREATE INDEX "gsc_monthly_client_month" ON "gsc_monthly" USING btree ("client_id","month");