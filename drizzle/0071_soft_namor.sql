CREATE TABLE "gbp_checks" (
	"client_id" uuid NOT NULL,
	"location" text NOT NULL,
	"facts" jsonb,
	"facts_at" timestamp with time zone,
	"facts_error" text,
	"keywords" jsonb,
	"keywords_at" timestamp with time zone,
	"keywords_error" text,
	CONSTRAINT "gbp_checks_client_id_location_pk" PRIMARY KEY("client_id","location")
);
--> statement-breakpoint
ALTER TABLE "gbp_checks" ADD CONSTRAINT "gbp_checks_client_id_clients_id_fk" FOREIGN KEY ("client_id") REFERENCES "public"."clients"("id") ON DELETE cascade ON UPDATE no action;