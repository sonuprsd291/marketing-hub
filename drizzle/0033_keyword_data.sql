CREATE TABLE "api_spend" (
	"provider" text NOT NULL,
	"month" text NOT NULL,
	"cost_usd" double precision DEFAULT 0 NOT NULL,
	"calls" integer DEFAULT 0 NOT NULL,
	CONSTRAINT "api_spend_provider_month_pk" PRIMARY KEY("provider","month")
);
--> statement-breakpoint
CREATE TABLE "keyword_volumes" (
	"client_id" uuid NOT NULL,
	"keyword" text NOT NULL,
	"searches" integer,
	"competition" text,
	"competition_index" integer,
	"low_bid" double precision,
	"high_bid" double precision,
	"trend" jsonb DEFAULT '[]'::jsonb NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "keyword_volumes_client_id_keyword_pk" PRIMARY KEY("client_id","keyword")
);
--> statement-breakpoint
CREATE TABLE "serp_ranks" (
	"keyword_id" uuid NOT NULL,
	"date" date NOT NULL,
	"position" integer,
	"url" text,
	"depth" integer DEFAULT 100 NOT NULL,
	"checked_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "serp_ranks_keyword_id_date_pk" PRIMARY KEY("keyword_id","date")
);
--> statement-breakpoint
ALTER TABLE "clients" ADD COLUMN "serp_tracking" boolean DEFAULT false NOT NULL;--> statement-breakpoint
ALTER TABLE "keyword_volumes" ADD CONSTRAINT "keyword_volumes_client_id_clients_id_fk" FOREIGN KEY ("client_id") REFERENCES "public"."clients"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "serp_ranks" ADD CONSTRAINT "serp_ranks_keyword_id_rank_keywords_id_fk" FOREIGN KEY ("keyword_id") REFERENCES "public"."rank_keywords"("id") ON DELETE cascade ON UPDATE no action;