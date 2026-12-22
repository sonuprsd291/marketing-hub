CREATE TABLE "seo_keyword_runs" (
	"client_id" uuid NOT NULL,
	"source" text NOT NULL,
	"found" integer NOT NULL,
	"added" integer NOT NULL,
	"excluded" integer DEFAULT 0 NOT NULL,
	"already" integer NOT NULL,
	"reasons" jsonb DEFAULT '{}'::jsonb NOT NULL,
	"skipped" jsonb DEFAULT '[]'::jsonb NOT NULL,
	"note" text,
	"at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "seo_keyword_runs_client_id_source_pk" PRIMARY KEY("client_id","source")
);
--> statement-breakpoint
ALTER TABLE "seo_keywords" ADD COLUMN "allowed" boolean DEFAULT false NOT NULL;--> statement-breakpoint
ALTER TABLE "seo_keyword_runs" ADD CONSTRAINT "seo_keyword_runs_client_id_clients_id_fk" FOREIGN KEY ("client_id") REFERENCES "public"."clients"("id") ON DELETE cascade ON UPDATE no action;