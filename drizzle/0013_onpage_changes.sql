CREATE TABLE "repo_connections" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"client_id" uuid NOT NULL,
	"provider" text DEFAULT 'github' NOT NULL,
	"repo" text NOT NULL,
	"branch" text DEFAULT 'main' NOT NULL,
	"secret" text NOT NULL,
	"batching" text DEFAULT 'weekly' NOT NULL,
	"status" text DEFAULT 'ok' NOT NULL,
	"last_error" text,
	"data" jsonb DEFAULT '{}'::jsonb NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "repo_connections_client_id_unique" UNIQUE("client_id")
);
--> statement-breakpoint
CREATE TABLE "seo_changes" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"client_id" uuid NOT NULL,
	"url" text NOT NULL,
	"field" text NOT NULL,
	"target" jsonb DEFAULT '{}'::jsonb NOT NULL,
	"before" text DEFAULT '' NOT NULL,
	"after" text NOT NULL,
	"reason" text DEFAULT '' NOT NULL,
	"source" text DEFAULT 'manual' NOT NULL,
	"source_id" text,
	"status" text DEFAULT 'draft' NOT NULL,
	"route" text,
	"applied" jsonb DEFAULT '{}'::jsonb NOT NULL,
	"error" text,
	"approved_by" text,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"approved_at" timestamp with time zone,
	"applied_at" timestamp with time zone,
	"verified_at" timestamp with time zone,
	"rolled_back_at" timestamp with time zone
);
--> statement-breakpoint
ALTER TABLE "repo_connections" ADD CONSTRAINT "repo_connections_client_id_clients_id_fk" FOREIGN KEY ("client_id") REFERENCES "public"."clients"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "seo_changes" ADD CONSTRAINT "seo_changes_client_id_clients_id_fk" FOREIGN KEY ("client_id") REFERENCES "public"."clients"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "seo_changes_client_status" ON "seo_changes" USING btree ("client_id","status");