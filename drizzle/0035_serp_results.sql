CREATE TABLE "serp_results" (
	"keyword_id" uuid NOT NULL,
	"date" date NOT NULL,
	"domain" text NOT NULL,
	"position" integer NOT NULL,
	"url" text,
	CONSTRAINT "serp_results_keyword_id_date_domain_pk" PRIMARY KEY("keyword_id","date","domain")
);
--> statement-breakpoint
ALTER TABLE "serp_results" ADD CONSTRAINT "serp_results_keyword_id_rank_keywords_id_fk" FOREIGN KEY ("keyword_id") REFERENCES "public"."rank_keywords"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "serp_results_date" ON "serp_results" USING btree ("date");