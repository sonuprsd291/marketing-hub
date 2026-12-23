CREATE TABLE "ad_workflow" (
	"client_id" uuid PRIMARY KEY NOT NULL,
	"ticks" jsonb DEFAULT '{}'::jsonb NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
ALTER TABLE "ad_workflow" ADD CONSTRAINT "ad_workflow_client_id_clients_id_fk" FOREIGN KEY ("client_id") REFERENCES "public"."clients"("id") ON DELETE cascade ON UPDATE no action;