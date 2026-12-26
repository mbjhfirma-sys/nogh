CREATE TYPE "public"."inquiry_priority" AS ENUM('low', 'medium', 'high');--> statement-breakpoint
ALTER TYPE "public"."customer_inquiry_status" ADD VALUE 'quoted' BEFORE 'converted';--> statement-breakpoint
ALTER TABLE "customer_inquiries" ADD COLUMN "win_probability_percent" integer;--> statement-breakpoint
ALTER TABLE "customer_inquiries" ADD COLUMN "expected_value_dkk" real;--> statement-breakpoint
ALTER TABLE "customer_inquiries" ADD COLUMN "priority" "inquiry_priority";--> statement-breakpoint
ALTER TABLE "customer_inquiries" ADD COLUMN "expected_close_date" date;--> statement-breakpoint
ALTER TABLE "customer_inquiries" ADD COLUMN "converted_quote_id" integer;--> statement-breakpoint
ALTER TABLE "organizations" ADD COLUMN "public_form_key" text;--> statement-breakpoint
ALTER TABLE "customer_inquiries" ADD CONSTRAINT "customer_inquiries_converted_quote_id_quotes_id_fk" FOREIGN KEY ("converted_quote_id") REFERENCES "public"."quotes"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "organizations" ADD CONSTRAINT "organizations_public_form_key_unique" UNIQUE("public_form_key");