CREATE TABLE "ai_usage" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"at" timestamp with time zone DEFAULT now() NOT NULL,
	"provider_id" text NOT NULL,
	"provider_label" text NOT NULL,
	"model" text NOT NULL,
	"tier" text DEFAULT 'free' NOT NULL,
	"feature" text DEFAULT 'Other' NOT NULL,
	"client" text,
	"prompt_tokens" integer DEFAULT 0 NOT NULL,
	"completion_tokens" integer DEFAULT 0 NOT NULL,
	"estimated" boolean DEFAULT false NOT NULL,
	"cost_usd" double precision DEFAULT 0 NOT NULL
);
--> statement-breakpoint
CREATE INDEX "ai_usage_at_idx" ON "ai_usage" USING btree ("at");--> statement-breakpoint
CREATE INDEX "ai_usage_provider_at_idx" ON "ai_usage" USING btree ("provider_id","at");