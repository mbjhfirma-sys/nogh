ALTER TABLE "customer_addresses" ADD COLUMN IF NOT EXISTS "latitude" real;--> statement-breakpoint
ALTER TABLE "customer_addresses" ADD COLUMN IF NOT EXISTS "longitude" real;