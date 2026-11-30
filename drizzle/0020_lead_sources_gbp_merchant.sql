CREATE TABLE "client_integrations" (
	"client_id" uuid NOT NULL,
	"provider" text NOT NULL,
	"config" jsonb DEFAULT '{}'::jsonb NOT NULL,
	"secret" text,
	"last_sync_at" timestamp with time zone,
	"last_error" text,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "client_integrations_client_id_provider_pk" PRIMARY KEY("client_id","provider")
);
--> statement-breakpoint
CREATE TABLE "crm_leads" (
	"client_id" uuid NOT NULL,
	"origin" text NOT NULL,
	"external_id" text NOT NULL,
	"created_at" timestamp with time zone NOT NULL,
	"channel" text NOT NULL,
	"source" text,
	"stage_name" text,
	"stage_type" text DEFAULT 'open' NOT NULL,
	"stage_changed_at" timestamp with time zone,
	"value" double precision DEFAULT 0 NOT NULL,
	"invoiced" double precision DEFAULT 0 NOT NULL,
	"paid" double precision DEFAULT 0 NOT NULL,
	"campaign" text,
	"ad_group" text,
	"ad" text,
	"term" text,
	"landing_path" text,
	"form_name" text,
	"product" text,
	"city" text,
	"forwarded" boolean DEFAULT false NOT NULL,
	CONSTRAINT "crm_leads_client_id_origin_external_id_pk" PRIMARY KEY("client_id","origin","external_id")
);
--> statement-breakpoint
CREATE TABLE "gbp_daily" (
	"client_id" uuid NOT NULL,
	"date" date NOT NULL,
	"views" integer DEFAULT 0 NOT NULL,
	"search_views" integer DEFAULT 0 NOT NULL,
	"maps_views" integer DEFAULT 0 NOT NULL,
	"calls" integer DEFAULT 0 NOT NULL,
	"website_clicks" integer DEFAULT 0 NOT NULL,
	"directions" integer DEFAULT 0 NOT NULL,
	"bookings" integer DEFAULT 0 NOT NULL,
	CONSTRAINT "gbp_daily_client_id_date_pk" PRIMARY KEY("client_id","date")
);
--> statement-breakpoint
CREATE TABLE "gbp_reviews" (
	"name" text PRIMARY KEY NOT NULL,
	"client_id" uuid NOT NULL,
	"reviewer" text,
	"rating" integer DEFAULT 0 NOT NULL,
	"comment" text,
	"created_at" timestamp with time zone NOT NULL,
	"updated_at" timestamp with time zone,
	"reply" text,
	"replied_at" timestamp with time zone,
	"draft" text,
	"drafted_by" text
);
--> statement-breakpoint
CREATE TABLE "merchant_daily" (
	"client_id" uuid NOT NULL,
	"date" date NOT NULL,
	"clicks" integer DEFAULT 0 NOT NULL,
	"impressions" integer DEFAULT 0 NOT NULL,
	"ad_clicks" integer DEFAULT 0 NOT NULL,
	"free_clicks" integer DEFAULT 0 NOT NULL,
	"conversions" double precision DEFAULT 0 NOT NULL,
	"conversion_value" double precision DEFAULT 0 NOT NULL,
	CONSTRAINT "merchant_daily_client_id_date_pk" PRIMARY KEY("client_id","date")
);
--> statement-breakpoint
CREATE TABLE "merchant_products" (
	"client_id" uuid NOT NULL,
	"offer_id" text NOT NULL,
	"title" text,
	"status" text,
	"availability" text,
	"price" double precision,
	"clicks_30" integer DEFAULT 0 NOT NULL,
	"impressions_30" integer DEFAULT 0 NOT NULL,
	"issues" jsonb DEFAULT '[]'::jsonb NOT NULL,
	"fetched_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "merchant_products_client_id_offer_id_pk" PRIMARY KEY("client_id","offer_id")
);
--> statement-breakpoint
ALTER TABLE "client_integrations" ADD CONSTRAINT "client_integrations_client_id_clients_id_fk" FOREIGN KEY ("client_id") REFERENCES "public"."clients"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "crm_leads" ADD CONSTRAINT "crm_leads_client_id_clients_id_fk" FOREIGN KEY ("client_id") REFERENCES "public"."clients"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "gbp_daily" ADD CONSTRAINT "gbp_daily_client_id_clients_id_fk" FOREIGN KEY ("client_id") REFERENCES "public"."clients"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "gbp_reviews" ADD CONSTRAINT "gbp_reviews_client_id_clients_id_fk" FOREIGN KEY ("client_id") REFERENCES "public"."clients"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "merchant_daily" ADD CONSTRAINT "merchant_daily_client_id_clients_id_fk" FOREIGN KEY ("client_id") REFERENCES "public"."clients"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "merchant_products" ADD CONSTRAINT "merchant_products_client_id_clients_id_fk" FOREIGN KEY ("client_id") REFERENCES "public"."clients"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "crm_leads_client_created" ON "crm_leads" USING btree ("client_id","created_at");--> statement-breakpoint
CREATE INDEX "gbp_reviews_client" ON "gbp_reviews" USING btree ("client_id","created_at");