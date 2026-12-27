CREATE TABLE "gbp_changes" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"client_id" uuid NOT NULL,
	"location" text NOT NULL,
	"edit" text NOT NULL,
	"before" jsonb,
	"after" jsonb,
	"source" text DEFAULT 'person' NOT NULL,
	"status" text DEFAULT 'draft' NOT NULL,
	"error" text,
	"approved_by" text,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"applied_at" timestamp with time zone
);
--> statement-breakpoint
ALTER TABLE "gbp_changes" ADD CONSTRAINT "gbp_changes_client_id_clients_id_fk" FOREIGN KEY ("client_id") REFERENCES "public"."clients"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "gbp_changes_client" ON "gbp_changes" USING btree ("client_id","status");--> statement-breakpoint
CREATE UNIQUE INDEX "gbp_changes_one_draft" ON "gbp_changes" USING btree ("client_id","location","edit") WHERE "gbp_changes"."status" = 'draft';