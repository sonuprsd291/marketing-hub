CREATE TABLE "map_branches" (
	"client_id" uuid NOT NULL,
	"location" text NOT NULL,
	"lat" double precision,
	"lng" double precision,
	"reach_km" integer DEFAULT 5 NOT NULL,
	"weekly" boolean DEFAULT false NOT NULL,
	"keywords" text[] DEFAULT '{}' NOT NULL,
	CONSTRAINT "map_branches_client_id_location_pk" PRIMARY KEY("client_id","location")
);
--> statement-breakpoint
CREATE TABLE "map_scans" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"client_id" uuid NOT NULL,
	"location" text NOT NULL,
	"place_id" text NOT NULL,
	"keyword" text NOT NULL,
	"date" date NOT NULL,
	"lat" double precision NOT NULL,
	"lng" double precision NOT NULL,
	"reach_km" integer NOT NULL,
	"expected" integer DEFAULT 0 NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "map_spots" (
	"scan_id" uuid NOT NULL,
	"point" integer NOT NULL,
	"rank" integer,
	"top" jsonb DEFAULT '[]'::jsonb NOT NULL,
	CONSTRAINT "map_spots_scan_id_point_pk" PRIMARY KEY("scan_id","point")
);
--> statement-breakpoint
ALTER TABLE "map_branches" ADD CONSTRAINT "map_branches_client_id_clients_id_fk" FOREIGN KEY ("client_id") REFERENCES "public"."clients"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "map_scans" ADD CONSTRAINT "map_scans_client_id_clients_id_fk" FOREIGN KEY ("client_id") REFERENCES "public"."clients"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "map_spots" ADD CONSTRAINT "map_spots_scan_id_map_scans_id_fk" FOREIGN KEY ("scan_id") REFERENCES "public"."map_scans"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
CREATE UNIQUE INDEX "map_scans_once_a_day" ON "map_scans" USING btree ("client_id","location","keyword","date");