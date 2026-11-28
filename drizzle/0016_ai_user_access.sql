ALTER TABLE "users" ADD COLUMN "ai_access" text DEFAULT 'default' NOT NULL;--> statement-breakpoint
ALTER TABLE "users" ADD COLUMN "ai_limit" integer;