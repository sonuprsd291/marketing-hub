CREATE TABLE "gbp_items" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"client_id" uuid NOT NULL,
	"location" text NOT NULL,
	"kind" text NOT NULL,
	"data" jsonb NOT NULL,
	"media_id" uuid,
	"scheduled_at" timestamp with time zone,
	"source" text DEFAULT 'person' NOT NULL,
	"status" text DEFAULT 'draft' NOT NULL,
	"error" text,
	"google_name" text,
	"approved_by" text,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"sent_at" timestamp with time zone
);
--> statement-breakpoint
CREATE TABLE "gbp_products" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"client_id" uuid NOT NULL,
	"name" text NOT NULL,
	"category" text DEFAULT '' NOT NULL,
	"price" text DEFAULT '' NOT NULL,
	"description" text DEFAULT '' NOT NULL,
	"link" text DEFAULT '' NOT NULL,
	"media_id" uuid,
	"source" text DEFAULT 'person' NOT NULL,
	"done_at" timestamp with time zone,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
ALTER TABLE "gbp_checks" ADD COLUMN "changes" jsonb DEFAULT '[]'::jsonb NOT NULL;--> statement-breakpoint
ALTER TABLE "gbp_items" ADD CONSTRAINT "gbp_items_client_id_clients_id_fk" FOREIGN KEY ("client_id") REFERENCES "public"."clients"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "gbp_products" ADD CONSTRAINT "gbp_products_client_id_clients_id_fk" FOREIGN KEY ("client_id") REFERENCES "public"."clients"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "gbp_items_client" ON "gbp_items" USING btree ("client_id","status");--> statement-breakpoint
CREATE INDEX "gbp_items_due" ON "gbp_items" USING btree ("status","scheduled_at");--> statement-breakpoint
CREATE INDEX "gbp_products_client" ON "gbp_products" USING btree ("client_id");