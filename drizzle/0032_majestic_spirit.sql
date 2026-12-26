CREATE TYPE "public"."quote_template" AS ENUM('standard', 'minimal', 'detailed');--> statement-breakpoint
ALTER TABLE "quote_line_items" ADD COLUMN "section_name" text;--> statement-breakpoint
ALTER TABLE "quote_line_items" ADD COLUMN "needs_pricing" boolean DEFAULT false NOT NULL;--> statement-breakpoint
ALTER TABLE "quotes" ADD COLUMN "view_count" integer DEFAULT 0 NOT NULL;--> statement-breakpoint
ALTER TABLE "quotes" ADD COLUMN "last_viewed_at" timestamp;--> statement-breakpoint
ALTER TABLE "quotes" ADD COLUMN "template" "quote_template" DEFAULT 'standard' NOT NULL;