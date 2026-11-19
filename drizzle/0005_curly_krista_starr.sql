CREATE TABLE "site_content_snapshots" (
	"client_id" uuid NOT NULL,
	"provider" text NOT NULL,
	"site_url" text NOT NULL,
	"articles" jsonb DEFAULT '[]'::jsonb NOT NULL,
	"complete" boolean DEFAULT false NOT NULL,
	"error" text,
	"checked_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
ALTER TABLE "site_content_snapshots" ADD CONSTRAINT "site_content_snapshots_client_id_clients_id_fk" FOREIGN KEY ("client_id") REFERENCES "public"."clients"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
CREATE UNIQUE INDEX "site_content_snapshots_client_provider" ON "site_content_snapshots" USING btree ("client_id","provider");