CREATE TABLE "seo_keyword_backups" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"client_id" uuid NOT NULL,
	"cleared_by" text,
	"rows" jsonb NOT NULL,
	"count" integer NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
ALTER TABLE "seo_keywords" ADD COLUMN "ai_check" jsonb;--> statement-breakpoint
ALTER TABLE "seo_services" ADD COLUMN "kind" text DEFAULT 'auto' NOT NULL;--> statement-breakpoint
ALTER TABLE "seo_keyword_backups" ADD CONSTRAINT "seo_keyword_backups_client_id_clients_id_fk" FOREIGN KEY ("client_id") REFERENCES "public"."clients"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "seo_keyword_backups_client" ON "seo_keyword_backups" USING btree ("client_id","created_at");