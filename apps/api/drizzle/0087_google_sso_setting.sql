CREATE TABLE "google_sso_setting" (
	"id" text PRIMARY KEY DEFAULT 'google' NOT NULL,
	"enabled" boolean DEFAULT false NOT NULL,
	"client_id" text,
	"client_secret_ciphertext" text,
	"client_secret_hint" text,
	"allowed_domains" text[] DEFAULT '{}'::text[] NOT NULL,
	"allow_domain_sign_up" boolean DEFAULT false NOT NULL,
	"auto_join_workspace_id" text,
	"auto_join_role" text,
	"updated_by_user_id" text,
	"created_at" timestamp DEFAULT (now() AT TIME ZONE 'utc') NOT NULL,
	"updated_at" timestamp DEFAULT (now() AT TIME ZONE 'utc') NOT NULL,
	CONSTRAINT "google_sso_setting_id_check" CHECK ("google_sso_setting"."id" = 'google')
);
--> statement-breakpoint
ALTER TABLE "google_sso_setting" ADD CONSTRAINT "google_sso_setting_auto_join_workspace_id_workspace_id_fk" FOREIGN KEY ("auto_join_workspace_id") REFERENCES "public"."workspace"("id") ON DELETE set null ON UPDATE cascade;--> statement-breakpoint
ALTER TABLE "google_sso_setting" ADD CONSTRAINT "google_sso_setting_updated_by_user_id_user_id_fk" FOREIGN KEY ("updated_by_user_id") REFERENCES "public"."user"("id") ON DELETE set null ON UPDATE cascade;