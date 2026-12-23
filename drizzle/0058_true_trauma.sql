CREATE TABLE "seo_research" (
	"client_id" uuid PRIMARY KEY NOT NULL,
	"groups" jsonb DEFAULT '{}'::jsonb NOT NULL,
	"removed" jsonb DEFAULT '{}'::jsonb NOT NULL,
	"seeds_off" text[] DEFAULT '{}' NOT NULL,
	"rev" integer DEFAULT 0 NOT NULL,
	"confirmed" jsonb,
	"approved" jsonb,
	"ai" jsonb,
	"ai_test" jsonb,
	"places" jsonb DEFAULT '{}'::jsonb NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "seo_research_steps" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"client_id" uuid NOT NULL,
	"n" integer NOT NULL,
	"label" text NOT NULL,
	"by" text NOT NULL,
	"patch" jsonb NOT NULL,
	"state" text DEFAULT 'done' NOT NULL,
	"at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
ALTER TABLE "clients" ADD COLUMN "keyword_rules" jsonb DEFAULT '[]'::jsonb NOT NULL;--> statement-breakpoint
ALTER TABLE "seo_keywords" ADD COLUMN "area" text;--> statement-breakpoint
ALTER TABLE "seo_keywords" ADD COLUMN "group_key" text;--> statement-breakpoint
ALTER TABLE "seo_keywords" ADD COLUMN "locked" text[] DEFAULT '{}' NOT NULL;--> statement-breakpoint
ALTER TABLE "seo_keywords" ADD COLUMN "edited_by" text;--> statement-breakpoint
ALTER TABLE "seo_keywords" ADD COLUMN "edited_at" timestamp with time zone;--> statement-breakpoint
ALTER TABLE "seo_research" ADD CONSTRAINT "seo_research_client_id_clients_id_fk" FOREIGN KEY ("client_id") REFERENCES "public"."clients"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "seo_research_steps" ADD CONSTRAINT "seo_research_steps_client_id_clients_id_fk" FOREIGN KEY ("client_id") REFERENCES "public"."clients"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
CREATE UNIQUE INDEX "seo_research_steps_client_n" ON "seo_research_steps" USING btree ("client_id","n");