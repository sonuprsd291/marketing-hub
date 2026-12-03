CREATE TABLE "sitemap_files" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"client_id" uuid NOT NULL,
	"url" text NOT NULL,
	"parent" text DEFAULT '' NOT NULL,
	"kind" text DEFAULT 'error' NOT NULL,
	"http" integer DEFAULT 0 NOT NULL,
	"pages" integer DEFAULT 0 NOT NULL,
	"children" integer DEFAULT 0 NOT NULL,
	"bytes" integer DEFAULT 0 NOT NULL,
	"error" text DEFAULT '' NOT NULL,
	"google" jsonb,
	"bing" jsonb,
	"checked_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
ALTER TABLE "index_status" ADD COLUMN "sitemap" text DEFAULT '' NOT NULL;--> statement-breakpoint
ALTER TABLE "sitemap_files" ADD CONSTRAINT "sitemap_files_client_id_clients_id_fk" FOREIGN KEY ("client_id") REFERENCES "public"."clients"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
CREATE UNIQUE INDEX "sitemap_files_uniq" ON "sitemap_files" USING btree ("client_id","url");