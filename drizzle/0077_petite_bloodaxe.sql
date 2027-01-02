CREATE TABLE "offpage_links" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"client_id" uuid NOT NULL,
	"domain" text NOT NULL,
	"type" text NOT NULL,
	"status" text DEFAULT 'todo' NOT NULL,
	"source" text DEFAULT 'found' NOT NULL,
	"why" text,
	"found_url" text,
	"keyword" text,
	"score" integer DEFAULT 0 NOT NULL,
	"target_url" text,
	"anchor" text,
	"anchor_kind" text,
	"draft" jsonb,
	"skip_reason" text,
	"live_url" text,
	"built_on" date,
	"built_by" uuid,
	"task_id" uuid,
	"state" text,
	"nofollow" boolean DEFAULT false NOT NULL,
	"noindex" boolean DEFAULT false NOT NULL,
	"misses" integer DEFAULT 0 NOT NULL,
	"checked_at" timestamp with time zone,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "offpage_status_valid" CHECK ("offpage_links"."status" in ('todo','built','skipped'))
);
--> statement-breakpoint
ALTER TABLE "offpage_links" ADD CONSTRAINT "offpage_links_client_id_clients_id_fk" FOREIGN KEY ("client_id") REFERENCES "public"."clients"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "offpage_links" ADD CONSTRAINT "offpage_links_built_by_users_id_fk" FOREIGN KEY ("built_by") REFERENCES "public"."users"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "offpage_links" ADD CONSTRAINT "offpage_links_task_id_tasks_id_fk" FOREIGN KEY ("task_id") REFERENCES "public"."tasks"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
CREATE UNIQUE INDEX "offpage_one_job" ON "offpage_links" USING btree ("client_id","domain") WHERE "offpage_links"."status" = 'todo';--> statement-breakpoint
CREATE UNIQUE INDEX "offpage_live_url" ON "offpage_links" USING btree ("client_id","live_url");--> statement-breakpoint
CREATE INDEX "offpage_client" ON "offpage_links" USING btree ("client_id","status");--> statement-breakpoint
CREATE INDEX "offpage_domain" ON "offpage_links" USING btree ("domain");--> statement-breakpoint
CREATE INDEX "offpage_checked" ON "offpage_links" USING btree ("checked_at");