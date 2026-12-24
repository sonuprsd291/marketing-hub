CREATE TABLE "creator_collabs" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"client_id" uuid NOT NULL,
	"username" text NOT NULL,
	"month" text NOT NULL,
	"stage" text DEFAULT 'shortlisted' NOT NULL,
	"followers" integer,
	"reason" text,
	"product" text,
	"deliverables" text,
	"brief" text,
	"fee" numeric,
	"paid" boolean DEFAULT false NOT NULL,
	"reel_date" date,
	"draft_url" text,
	"post_url" text,
	"ad_permission" text DEFAULT 'none' NOT NULL,
	"ad_id" text,
	"note" text,
	"created_by" text,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "creator_messages" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"collab_id" uuid NOT NULL,
	"text" text NOT NULL,
	"status" text DEFAULT 'draft' NOT NULL,
	"sent_via" text,
	"error" text,
	"created_by" text,
	"decided_by" text,
	"decided_at" timestamp with time zone,
	"sent_at" timestamp with time zone,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
ALTER TABLE "creator_collabs" ADD CONSTRAINT "creator_collabs_client_id_clients_id_fk" FOREIGN KEY ("client_id") REFERENCES "public"."clients"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "creator_messages" ADD CONSTRAINT "creator_messages_collab_id_creator_collabs_id_fk" FOREIGN KEY ("collab_id") REFERENCES "public"."creator_collabs"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
CREATE UNIQUE INDEX "creator_collabs_once" ON "creator_collabs" USING btree ("client_id","username","month");--> statement-breakpoint
CREATE INDEX "creator_collabs_month" ON "creator_collabs" USING btree ("month");--> statement-breakpoint
CREATE INDEX "creator_messages_collab" ON "creator_messages" USING btree ("collab_id");--> statement-breakpoint
CREATE INDEX "creator_messages_status" ON "creator_messages" USING btree ("status");