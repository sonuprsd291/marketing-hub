CREATE TABLE "ctr_auto_runs" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"client_id" uuid NOT NULL,
	"page" text NOT NULL,
	"run_day" date NOT NULL,
	"status" text DEFAULT 'running' NOT NULL,
	"idea_id" uuid,
	"error" text,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "ctr_automations" (
	"client_id" uuid PRIMARY KEY NOT NULL,
	"enabled" boolean DEFAULT false NOT NULL,
	"days" jsonb DEFAULT '[]'::jsonb NOT NULL,
	"time" text DEFAULT '09:00' NOT NULL,
	"timezone" text DEFAULT 'Asia/Kolkata' NOT NULL,
	"pages_per_run" integer DEFAULT 2 NOT NULL,
	"enabled_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
ALTER TABLE "ctr_auto_runs" ADD CONSTRAINT "ctr_auto_runs_client_id_clients_id_fk" FOREIGN KEY ("client_id") REFERENCES "public"."clients"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "ctr_automations" ADD CONSTRAINT "ctr_automations_client_id_clients_id_fk" FOREIGN KEY ("client_id") REFERENCES "public"."clients"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
CREATE UNIQUE INDEX "ctr_auto_runs_client_page_day" ON "ctr_auto_runs" USING btree ("client_id","page","run_day");--> statement-breakpoint
CREATE INDEX "ctr_auto_runs_client_created" ON "ctr_auto_runs" USING btree ("client_id","created_at");