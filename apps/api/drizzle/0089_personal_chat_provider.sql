CREATE TABLE "assistant_call" (
	"id" text PRIMARY KEY NOT NULL,
	"connection_id" text NOT NULL,
	"expires_at" timestamp NOT NULL,
	"prompt" text,
	"reply" text
);
--> statement-breakpoint
CREATE TABLE "assistant_connection" (
	"id" text PRIMARY KEY NOT NULL,
	"member_id" text NOT NULL,
	"provider" text NOT NULL,
	"token_hash" text NOT NULL,
	"expires_at" timestamp NOT NULL,
	"last_seen_at" timestamp,
	CONSTRAINT "assistant_connection_member_id_unique" UNIQUE("member_id"),
	CONSTRAINT "assistant_connection_token_hash_unique" UNIQUE("token_hash")
);
--> statement-breakpoint
ALTER TABLE "assistant_call" ADD CONSTRAINT "assistant_call_connection_id_assistant_connection_id_fk" FOREIGN KEY ("connection_id") REFERENCES "public"."assistant_connection"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "assistant_connection" ADD CONSTRAINT "assistant_connection_member_id_workspace_member_id_fk" FOREIGN KEY ("member_id") REFERENCES "public"."workspace_member"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "assistant_call_connection_idx" ON "assistant_call" USING btree ("connection_id");--> statement-breakpoint
CREATE INDEX "assistant_call_expiry_idx" ON "assistant_call" USING btree ("expires_at");