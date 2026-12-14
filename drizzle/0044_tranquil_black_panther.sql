CREATE TABLE "gsc_appearance" (
	"client_id" uuid NOT NULL,
	"date" date NOT NULL,
	"appearance" text NOT NULL,
	"page" text DEFAULT '' NOT NULL,
	"clicks" integer DEFAULT 0 NOT NULL,
	"impressions" integer DEFAULT 0 NOT NULL,
	"position_sum" double precision DEFAULT 0 NOT NULL
);
--> statement-breakpoint
CREATE TABLE "gsc_fact_days" (
	"client_id" uuid NOT NULL,
	"date" date NOT NULL,
	"query_rows" integer DEFAULT 0 NOT NULL,
	"page_rows" integer DEFAULT 0 NOT NULL,
	"capped" boolean DEFAULT false NOT NULL,
	"appearance" boolean DEFAULT false NOT NULL,
	"loaded_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "gsc_fact_days_client_id_date_pk" PRIMARY KEY("client_id","date")
);
--> statement-breakpoint
CREATE TABLE "gsc_facts" (
	"client_id" uuid NOT NULL,
	"date" date NOT NULL,
	"query" text NOT NULL,
	"page" text DEFAULT '' NOT NULL,
	"country" text DEFAULT '' NOT NULL,
	"device" text DEFAULT '' NOT NULL,
	"clicks" integer DEFAULT 0 NOT NULL,
	"impressions" integer DEFAULT 0 NOT NULL,
	"position_sum" double precision DEFAULT 0 NOT NULL
);
--> statement-breakpoint
ALTER TABLE "gsc_appearance" ADD CONSTRAINT "gsc_appearance_client_id_clients_id_fk" FOREIGN KEY ("client_id") REFERENCES "public"."clients"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "gsc_fact_days" ADD CONSTRAINT "gsc_fact_days_client_id_clients_id_fk" FOREIGN KEY ("client_id") REFERENCES "public"."clients"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "gsc_facts" ADD CONSTRAINT "gsc_facts_client_id_clients_id_fk" FOREIGN KEY ("client_id") REFERENCES "public"."clients"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "gsc_appearance_client_date" ON "gsc_appearance" USING btree ("client_id","date");--> statement-breakpoint
CREATE INDEX "gsc_facts_client_date" ON "gsc_facts" USING btree ("client_id","date");--> statement-breakpoint
CREATE INDEX "gsc_facts_client_query" ON "gsc_facts" USING btree ("client_id","query");--> statement-breakpoint
CREATE INDEX "gsc_facts_client_page" ON "gsc_facts" USING btree ("client_id","page");