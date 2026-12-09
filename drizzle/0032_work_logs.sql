CREATE TABLE "work_logs" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"user_id" uuid,
	"client_id" uuid,
	"task_id" uuid,
	"day" date NOT NULL,
	"service" text DEFAULT 'other' NOT NULL,
	"note" text NOT NULL,
	"minutes" integer NOT NULL,
	"link" text,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "work_logs_minutes_valid" CHECK ("work_logs"."minutes" between 1 and 1440),
	CONSTRAINT "work_logs_note_valid" CHECK (length("work_logs"."note") between 1 and 2000)
);
--> statement-breakpoint
ALTER TABLE "work_logs" ADD CONSTRAINT "work_logs_user_id_users_id_fk" FOREIGN KEY ("user_id") REFERENCES "public"."users"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "work_logs" ADD CONSTRAINT "work_logs_client_id_clients_id_fk" FOREIGN KEY ("client_id") REFERENCES "public"."clients"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "work_logs" ADD CONSTRAINT "work_logs_task_id_tasks_id_fk" FOREIGN KEY ("task_id") REFERENCES "public"."tasks"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "work_logs_user_day" ON "work_logs" USING btree ("user_id","day");--> statement-breakpoint
CREATE INDEX "work_logs_client_day" ON "work_logs" USING btree ("client_id","day");--> statement-breakpoint
CREATE INDEX "work_logs_day" ON "work_logs" USING btree ("day");