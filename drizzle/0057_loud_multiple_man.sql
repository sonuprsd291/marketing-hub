CREATE TABLE "ad_rule_hits" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"rule_id" uuid NOT NULL,
	"client_id" uuid NOT NULL,
	"object_id" text NOT NULL,
	"object_name" text NOT NULL,
	"campaign_id" text DEFAULT '' NOT NULL,
	"day" date NOT NULL,
	"outcome" text NOT NULL,
	"note" text DEFAULT '' NOT NULL,
	"change_id" uuid,
	"result" jsonb,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "ad_rules" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"client_id" uuid NOT NULL,
	"name" text NOT NULL,
	"spec" jsonb NOT NULL,
	"mode" text DEFAULT 'off' NOT NULL,
	"last_run_at" timestamp with time zone,
	"last_note" text,
	"created_by" text,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
ALTER TABLE "ad_rule_hits" ADD CONSTRAINT "ad_rule_hits_rule_id_ad_rules_id_fk" FOREIGN KEY ("rule_id") REFERENCES "public"."ad_rules"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "ad_rule_hits" ADD CONSTRAINT "ad_rule_hits_client_id_clients_id_fk" FOREIGN KEY ("client_id") REFERENCES "public"."clients"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "ad_rule_hits" ADD CONSTRAINT "ad_rule_hits_change_id_ad_changes_id_fk" FOREIGN KEY ("change_id") REFERENCES "public"."ad_changes"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "ad_rules" ADD CONSTRAINT "ad_rules_client_id_clients_id_fk" FOREIGN KEY ("client_id") REFERENCES "public"."clients"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
CREATE UNIQUE INDEX "ad_rule_hits_once" ON "ad_rule_hits" USING btree ("rule_id","object_id","day");--> statement-breakpoint
CREATE INDEX "ad_rule_hits_client" ON "ad_rule_hits" USING btree ("client_id","created_at");--> statement-breakpoint
CREATE INDEX "ad_rules_client" ON "ad_rules" USING btree ("client_id");