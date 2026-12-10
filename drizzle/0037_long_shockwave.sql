CREATE TABLE "keyword_research" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"client_id" uuid NOT NULL,
	"seeds" text[] DEFAULT '{}' NOT NULL,
	"url" text,
	"location_code" integer NOT NULL,
	"language_code" text NOT NULL,
	"source" text NOT NULL,
	"currency" text,
	"ideas" jsonb DEFAULT '[]'::jsonb NOT NULL,
	"goal" text,
	"strategy" jsonb,
	"cost_usd" double precision DEFAULT 0 NOT NULL,
	"created_by" uuid,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
ALTER TABLE "keyword_research" ADD CONSTRAINT "keyword_research_client_id_clients_id_fk" FOREIGN KEY ("client_id") REFERENCES "public"."clients"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "keyword_research" ADD CONSTRAINT "keyword_research_created_by_users_id_fk" FOREIGN KEY ("created_by") REFERENCES "public"."users"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "keyword_research_client_created" ON "keyword_research" USING btree ("client_id","created_at");