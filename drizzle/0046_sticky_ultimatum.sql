ALTER TABLE "project_photos" ADD COLUMN "idempotency_key" text;--> statement-breakpoint
ALTER TABLE "project_photos" ADD CONSTRAINT "project_photos_idempotency_key_unique" UNIQUE("idempotency_key");