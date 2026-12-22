CREATE TABLE "seo_releases" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"client_id" uuid NOT NULL,
	"url" text NOT NULL,
	"key" text NOT NULL,
	"changed_on" date NOT NULL,
	"freeze_until" date NOT NULL,
	"source" text DEFAULT 'hub' NOT NULL,
	"note" text,
	"by" text,
	"change_ids" text[] DEFAULT '{}' NOT NULL,
	"baseline" jsonb,
	"result" jsonb,
	"ended_at" timestamp with time zone,
	"end_reason" text,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
ALTER TABLE "seo_releases" ADD CONSTRAINT "seo_releases_client_id_clients_id_fk" FOREIGN KEY ("client_id") REFERENCES "public"."clients"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "seo_releases_client_key" ON "seo_releases" USING btree ("client_id","key");--> statement-breakpoint
CREATE INDEX "seo_releases_client_freeze" ON "seo_releases" USING btree ("client_id","freeze_until");