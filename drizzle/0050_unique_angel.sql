CREATE TABLE "ai_visibility_checks" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"client_id" uuid NOT NULL,
	"month" date NOT NULL,
	"prompt" text NOT NULL,
	"assistant" text NOT NULL,
	"present" boolean DEFAULT false NOT NULL,
	"said" text,
	"sources" text[] DEFAULT '{}' NOT NULL,
	"created_by" uuid,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "seo_hidden_queries" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"client_id" uuid NOT NULL,
	"page_id" uuid NOT NULL,
	"question" text NOT NULL,
	"type" text DEFAULT 'what' NOT NULL,
	"source" text DEFAULT 'manual' NOT NULL,
	"placement" text DEFAULT 'todo' NOT NULL,
	"answered" boolean DEFAULT false NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "seo_keywords" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"client_id" uuid NOT NULL,
	"keyword" text NOT NULL,
	"service_id" uuid,
	"seed_group" text DEFAULT 'other' NOT NULL,
	"sources" text[] DEFAULT '{}' NOT NULL,
	"searches" integer,
	"volume_known" boolean DEFAULT false NOT NULL,
	"impressions" integer DEFAULT 0 NOT NULL,
	"clicks" integer DEFAULT 0 NOT NULL,
	"position" double precision,
	"gsc_page" text,
	"difficulty" integer,
	"cpc" double precision,
	"intent" text DEFAULT 'transactional' NOT NULL,
	"serp_shows" text,
	"serp_checked_at" timestamp with time zone,
	"verdict" text DEFAULT 'pending' NOT NULL,
	"exclude_reason" text,
	"priority" text,
	"note" text,
	"cluster" text,
	"page_id" uuid,
	"role" text,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "seo_open_facts" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"client_id" uuid NOT NULL,
	"page_id" uuid,
	"question" text NOT NULL,
	"status" text DEFAULT 'open' NOT NULL,
	"answer" text,
	"source_url" text,
	"asked_at" timestamp with time zone,
	"answered_at" timestamp with time zone,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "seo_pages" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"client_id" uuid NOT NULL,
	"service_id" uuid,
	"pillar" text,
	"cluster" text,
	"url" text,
	"title" text,
	"page_type" text DEFAULT 'service' NOT NULL,
	"intent" text DEFAULT 'transactional' NOT NULL,
	"primary_keyword" text,
	"action" text DEFAULT 'improve' NOT NULL,
	"merge_into" text,
	"note" text,
	"status" text DEFAULT 'todo' NOT NULL,
	"sort" double precision DEFAULT 0 NOT NULL,
	"brief" jsonb DEFAULT '{}'::jsonb NOT NULL,
	"audit" jsonb DEFAULT '{}'::jsonb NOT NULL,
	"indexing" jsonb DEFAULT '{}'::jsonb NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "seo_services" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"client_id" uuid NOT NULL,
	"name" text NOT NULL,
	"segments" text[] DEFAULT '{}' NOT NULL,
	"problems" text[] DEFAULT '{}' NOT NULL,
	"alternatives" text[] DEFAULT '{}' NOT NULL,
	"areas" text[] DEFAULT '{}' NOT NULL,
	"pillar_url" text,
	"sort" integer DEFAULT 0 NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "seo_workflow" (
	"client_id" uuid PRIMARY KEY NOT NULL,
	"ticks" jsonb DEFAULT '{}'::jsonb NOT NULL,
	"audits" jsonb DEFAULT '{}'::jsonb NOT NULL,
	"indexnow_key" text,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
ALTER TABLE "ai_visibility_checks" ADD CONSTRAINT "ai_visibility_checks_client_id_clients_id_fk" FOREIGN KEY ("client_id") REFERENCES "public"."clients"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "ai_visibility_checks" ADD CONSTRAINT "ai_visibility_checks_created_by_users_id_fk" FOREIGN KEY ("created_by") REFERENCES "public"."users"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "seo_hidden_queries" ADD CONSTRAINT "seo_hidden_queries_client_id_clients_id_fk" FOREIGN KEY ("client_id") REFERENCES "public"."clients"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "seo_hidden_queries" ADD CONSTRAINT "seo_hidden_queries_page_id_seo_pages_id_fk" FOREIGN KEY ("page_id") REFERENCES "public"."seo_pages"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "seo_keywords" ADD CONSTRAINT "seo_keywords_client_id_clients_id_fk" FOREIGN KEY ("client_id") REFERENCES "public"."clients"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "seo_keywords" ADD CONSTRAINT "seo_keywords_service_id_seo_services_id_fk" FOREIGN KEY ("service_id") REFERENCES "public"."seo_services"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "seo_keywords" ADD CONSTRAINT "seo_keywords_page_id_seo_pages_id_fk" FOREIGN KEY ("page_id") REFERENCES "public"."seo_pages"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "seo_open_facts" ADD CONSTRAINT "seo_open_facts_client_id_clients_id_fk" FOREIGN KEY ("client_id") REFERENCES "public"."clients"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "seo_open_facts" ADD CONSTRAINT "seo_open_facts_page_id_seo_pages_id_fk" FOREIGN KEY ("page_id") REFERENCES "public"."seo_pages"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "seo_pages" ADD CONSTRAINT "seo_pages_client_id_clients_id_fk" FOREIGN KEY ("client_id") REFERENCES "public"."clients"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "seo_pages" ADD CONSTRAINT "seo_pages_service_id_seo_services_id_fk" FOREIGN KEY ("service_id") REFERENCES "public"."seo_services"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "seo_services" ADD CONSTRAINT "seo_services_client_id_clients_id_fk" FOREIGN KEY ("client_id") REFERENCES "public"."clients"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "seo_workflow" ADD CONSTRAINT "seo_workflow_client_id_clients_id_fk" FOREIGN KEY ("client_id") REFERENCES "public"."clients"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "ai_visibility_client_month" ON "ai_visibility_checks" USING btree ("client_id","month");--> statement-breakpoint
CREATE UNIQUE INDEX "seo_hidden_queries_page_question" ON "seo_hidden_queries" USING btree ("page_id","question");--> statement-breakpoint
CREATE UNIQUE INDEX "seo_keywords_client_keyword" ON "seo_keywords" USING btree ("client_id","keyword");--> statement-breakpoint
CREATE INDEX "seo_keywords_page" ON "seo_keywords" USING btree ("page_id");--> statement-breakpoint
CREATE INDEX "seo_open_facts_client" ON "seo_open_facts" USING btree ("client_id");--> statement-breakpoint
CREATE INDEX "seo_pages_client" ON "seo_pages" USING btree ("client_id");--> statement-breakpoint
CREATE INDEX "seo_services_client" ON "seo_services" USING btree ("client_id");