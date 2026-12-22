CREATE TABLE "store_orders" (
	"client_id" uuid NOT NULL,
	"source" text NOT NULL,
	"external_id" text NOT NULL,
	"created_at" timestamp with time zone NOT NULL,
	"day" date NOT NULL,
	"payment" text NOT NULL,
	"outcome" text NOT NULL,
	"total" double precision DEFAULT 0 NOT NULL,
	"net" double precision DEFAULT 0 NOT NULL,
	"channel" text NOT NULL,
	"campaign" text,
	"ad_refs" jsonb DEFAULT '[]'::jsonb NOT NULL,
	"items" jsonb DEFAULT '[]'::jsonb NOT NULL,
	CONSTRAINT "store_orders_client_id_source_external_id_pk" PRIMARY KEY("client_id","source","external_id")
);
--> statement-breakpoint
ALTER TABLE "store_orders" ADD CONSTRAINT "store_orders_client_id_clients_id_fk" FOREIGN KEY ("client_id") REFERENCES "public"."clients"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "store_orders_client_day" ON "store_orders" USING btree ("client_id","day");