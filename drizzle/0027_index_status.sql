CREATE TABLE "index_status" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"client_id" uuid NOT NULL,
	"url" text NOT NULL,
	"in_sitemap" boolean DEFAULT true NOT NULL,
	"state" text DEFAULT 'unchecked' NOT NULL,
	"reason" text DEFAULT '' NOT NULL,
	"verdict" text DEFAULT '' NOT NULL,
	"coverage" text DEFAULT '' NOT NULL,
	"robots" text DEFAULT '' NOT NULL,
	"indexing" text DEFAULT '' NOT NULL,
	"fetch_state" text DEFAULT '' NOT NULL,
	"google_canonical" text DEFAULT '' NOT NULL,
	"user_canonical" text DEFAULT '' NOT NULL,
	"last_crawl" timestamp with time zone,
	"checked_at" timestamp with time zone,
	"first_seen" timestamp with time zone DEFAULT now() NOT NULL,
	"last_seen" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
ALTER TABLE "index_status" ADD CONSTRAINT "index_status_client_id_clients_id_fk" FOREIGN KEY ("client_id") REFERENCES "public"."clients"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
CREATE UNIQUE INDEX "index_status_uniq" ON "index_status" USING btree ("client_id","url");--> statement-breakpoint
CREATE INDEX "index_status_client_state" ON "index_status" USING btree ("client_id","state");