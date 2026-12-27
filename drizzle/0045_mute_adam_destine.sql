ALTER TABLE "project_notes" ADD COLUMN "idempotency_key" text;--> statement-breakpoint
ALTER TABLE "project_notes" ADD CONSTRAINT "project_notes_idempotency_key_unique" UNIQUE("idempotency_key");