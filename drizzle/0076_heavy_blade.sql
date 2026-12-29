CREATE TABLE "gbp_insights" (
	"client_id" uuid PRIMARY KEY NOT NULL,
	"data" jsonb NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "local_competitor_checks" (
	"competitor_id" uuid NOT NULL,
	"month" text NOT NULL,
	"rating" double precision NOT NULL,
	"reviews" integer NOT NULL,
	"checked_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "local_competitor_checks_competitor_id_month_pk" PRIMARY KEY("competitor_id","month")
);
--> statement-breakpoint
CREATE TABLE "local_competitors" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"client_id" uuid NOT NULL,
	"location" text NOT NULL,
	"name" text NOT NULL,
	"maps_url" text DEFAULT '' NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
ALTER TABLE "gbp_insights" ADD CONSTRAINT "gbp_insights_client_id_clients_id_fk" FOREIGN KEY ("client_id") REFERENCES "public"."clients"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "local_competitor_checks" ADD CONSTRAINT "local_competitor_checks_competitor_id_local_competitors_id_fk" FOREIGN KEY ("competitor_id") REFERENCES "public"."local_competitors"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "local_competitors" ADD CONSTRAINT "local_competitors_client_id_clients_id_fk" FOREIGN KEY ("client_id") REFERENCES "public"."clients"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "local_competitors_client" ON "local_competitors" USING btree ("client_id");