CREATE TABLE "ai_cache" (
	"key" text PRIMARY KEY NOT NULL,
	"value" text NOT NULL,
	"feature" text,
	"expires_at" timestamp with time zone NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "ai_feedback" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"client_id" uuid NOT NULL,
	"feature" text NOT NULL,
	"outcome" text NOT NULL,
	"ai_text" text DEFAULT '' NOT NULL,
	"final_text" text DEFAULT '' NOT NULL,
	"note" text,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
ALTER TABLE "alerts" ADD COLUMN "ai_explanation" text;--> statement-breakpoint
ALTER TABLE "alerts" ADD COLUMN "ai_explained_at" timestamp with time zone;--> statement-breakpoint
ALTER TABLE "reports" ADD COLUMN "team_summary" text;--> statement-breakpoint
ALTER TABLE "ai_feedback" ADD CONSTRAINT "ai_feedback_client_id_clients_id_fk" FOREIGN KEY ("client_id") REFERENCES "public"."clients"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "ai_feedback_client_feature" ON "ai_feedback" USING btree ("client_id","feature","created_at");