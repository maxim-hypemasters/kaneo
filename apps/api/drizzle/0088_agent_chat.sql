CREATE TABLE "agent_chat_entry" (
	"id" bigserial PRIMARY KEY NOT NULL,
	"task_id" text NOT NULL,
	"run_id" text,
	"attempt" integer,
	"seq" integer,
	"kind" text NOT NULL,
	"code" text,
	"body" text DEFAULT '' NOT NULL,
	"data" jsonb,
	"author_user_id" text,
	"client_id" text,
	"message_id" text,
	"created_at" timestamp DEFAULT (now() AT TIME ZONE 'utc') NOT NULL,
	CONSTRAINT "agent_chat_entry_kind_check" CHECK ("agent_chat_entry"."kind" in ('person', 'hermes', 'tool', 'tool_failed', 'system')),
	CONSTRAINT "agent_chat_entry_code_check" CHECK (("agent_chat_entry"."kind" = 'system') = ("agent_chat_entry"."code" is not null))
);
--> statement-breakpoint
CREATE TABLE "agent_chat_message" (
	"id" text PRIMARY KEY NOT NULL,
	"task_id" text NOT NULL,
	"author_user_id" text,
	"client_id" text NOT NULL,
	"body" text NOT NULL,
	"status" text DEFAULT 'queued' NOT NULL,
	"run_id" text,
	"attempt" integer,
	"rolled_over" boolean DEFAULT false NOT NULL,
	"drop_reason" text,
	"retry_of" text,
	"created_at" timestamp DEFAULT (now() AT TIME ZONE 'utc') NOT NULL,
	CONSTRAINT "agent_chat_message_status_check" CHECK ("agent_chat_message"."status" in ('queued', 'delivered', 'dropped'))
);
--> statement-breakpoint
ALTER TABLE "agent_run" DROP CONSTRAINT "agent_run_kind_check";--> statement-breakpoint
ALTER TABLE "agent_run" ADD COLUMN "follow_up" boolean DEFAULT false NOT NULL;--> statement-breakpoint
ALTER TABLE "agent_run" ADD COLUMN "chat" boolean DEFAULT false NOT NULL;--> statement-breakpoint
ALTER TABLE "agent_run" ADD COLUMN "phase" text;--> statement-breakpoint
ALTER TABLE "workspace_agent_runner" ADD COLUMN "can_chat" boolean DEFAULT false NOT NULL;--> statement-breakpoint
ALTER TABLE "agent_chat_entry" ADD CONSTRAINT "agent_chat_entry_task_id_task_id_fk" FOREIGN KEY ("task_id") REFERENCES "public"."task"("id") ON DELETE cascade ON UPDATE cascade;--> statement-breakpoint
ALTER TABLE "agent_chat_entry" ADD CONSTRAINT "agent_chat_entry_run_id_agent_run_id_fk" FOREIGN KEY ("run_id") REFERENCES "public"."agent_run"("id") ON DELETE set null ON UPDATE cascade;--> statement-breakpoint
ALTER TABLE "agent_chat_entry" ADD CONSTRAINT "agent_chat_entry_author_user_id_user_id_fk" FOREIGN KEY ("author_user_id") REFERENCES "public"."user"("id") ON DELETE set null ON UPDATE cascade;--> statement-breakpoint
ALTER TABLE "agent_chat_entry" ADD CONSTRAINT "agent_chat_entry_message_id_agent_chat_message_id_fk" FOREIGN KEY ("message_id") REFERENCES "public"."agent_chat_message"("id") ON DELETE set null ON UPDATE cascade;--> statement-breakpoint
ALTER TABLE "agent_chat_message" ADD CONSTRAINT "agent_chat_message_task_id_task_id_fk" FOREIGN KEY ("task_id") REFERENCES "public"."task"("id") ON DELETE cascade ON UPDATE cascade;--> statement-breakpoint
ALTER TABLE "agent_chat_message" ADD CONSTRAINT "agent_chat_message_author_user_id_user_id_fk" FOREIGN KEY ("author_user_id") REFERENCES "public"."user"("id") ON DELETE set null ON UPDATE cascade;--> statement-breakpoint
ALTER TABLE "agent_chat_message" ADD CONSTRAINT "agent_chat_message_run_id_agent_run_id_fk" FOREIGN KEY ("run_id") REFERENCES "public"."agent_run"("id") ON DELETE set null ON UPDATE cascade;--> statement-breakpoint
ALTER TABLE "agent_chat_message" ADD CONSTRAINT "agent_chat_message_retry_of_agent_chat_message_id_fk" FOREIGN KEY ("retry_of") REFERENCES "public"."agent_chat_message"("id") ON DELETE set null ON UPDATE cascade;--> statement-breakpoint
CREATE INDEX "agent_chat_entry_task_idx" ON "agent_chat_entry" USING btree ("task_id","id");--> statement-breakpoint
CREATE INDEX "agent_chat_entry_run_idx" ON "agent_chat_entry" USING btree ("run_id");--> statement-breakpoint
CREATE INDEX "agent_chat_entry_message_idx" ON "agent_chat_entry" USING btree ("message_id");--> statement-breakpoint
CREATE UNIQUE INDEX "agent_chat_entry_seq_uidx" ON "agent_chat_entry" USING btree ("run_id","attempt","seq") WHERE "agent_chat_entry"."seq" is not null;--> statement-breakpoint
CREATE UNIQUE INDEX "agent_chat_entry_run_finished_uidx" ON "agent_chat_entry" USING btree ("run_id") WHERE "agent_chat_entry"."code" = 'run_finished';--> statement-breakpoint
CREATE INDEX "agent_chat_entry_prune_idx" ON "agent_chat_entry" USING btree ("created_at") WHERE "agent_chat_entry"."kind" in ('tool', 'tool_failed');--> statement-breakpoint
CREATE UNIQUE INDEX "agent_chat_message_client_uidx" ON "agent_chat_message" USING btree ("task_id","author_user_id","client_id");--> statement-breakpoint
CREATE INDEX "agent_chat_message_task_idx" ON "agent_chat_message" USING btree ("task_id","created_at");--> statement-breakpoint
CREATE INDEX "agent_chat_message_run_idx" ON "agent_chat_message" USING btree ("run_id");--> statement-breakpoint
CREATE INDEX "agent_chat_message_retry_of_idx" ON "agent_chat_message" USING btree ("retry_of");--> statement-breakpoint
CREATE INDEX "agent_chat_message_queued_run_idx" ON "agent_chat_message" USING btree ("run_id") WHERE "agent_chat_message"."status" = 'queued';--> statement-breakpoint
CREATE INDEX "agent_chat_message_prune_idx" ON "agent_chat_message" USING btree ("created_at") WHERE "agent_chat_message"."status" in ('delivered', 'dropped');--> statement-breakpoint
CREATE UNIQUE INDEX "agent_run_active_ask_uidx" ON "agent_run" USING btree ("task_id") WHERE "agent_run"."kind" = 'ask' and "agent_run"."status" in ('queued', 'running');--> statement-breakpoint
ALTER TABLE "agent_run" ADD CONSTRAINT "agent_run_phase_check" CHECK ("agent_run"."phase" is null or "agent_run"."phase" in ('waiting_reply', 'finishing'));--> statement-breakpoint
ALTER TABLE "agent_run" ADD CONSTRAINT "agent_run_kind_check" CHECK ("agent_run"."kind" in ('assess', 'ship', 'start', 'ask'));