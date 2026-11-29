CREATE TABLE "social_media" (
	"id" serial PRIMARY KEY NOT NULL,
	"client_id" uuid NOT NULL,
	"platform" text NOT NULL,
	"media_id" text NOT NULL,
	"format" text NOT NULL,
	"caption" text DEFAULT '' NOT NULL,
	"permalink" text,
	"posted_at" timestamp with time zone NOT NULL,
	"views" integer,
	"reach" integer,
	"likes" integer DEFAULT 0 NOT NULL,
	"comments" integer DEFAULT 0 NOT NULL,
	"shares" integer,
	"saves" integer,
	"watch_time_ms" integer,
	"fetched_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
ALTER TABLE "social_media" ADD CONSTRAINT "social_media_client_id_clients_id_fk" FOREIGN KEY ("client_id") REFERENCES "public"."clients"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
CREATE UNIQUE INDEX "social_media_uniq" ON "social_media" USING btree ("client_id","platform","media_id");--> statement-breakpoint
CREATE INDEX "social_media_client_posted" ON "social_media" USING btree ("client_id","posted_at");