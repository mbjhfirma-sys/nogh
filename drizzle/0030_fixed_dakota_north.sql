CREATE TYPE "public"."photo_qa_status" AS ENUM('ok', 'deviation', 'not_relevant');--> statement-breakpoint
CREATE TYPE "public"."qa_checklist_status" AS ENUM('draft', 'sent', 'signed');--> statement-breakpoint
CREATE TABLE "qa_checklist_items" (
	"id" serial PRIMARY KEY NOT NULL,
	"organization_id" integer NOT NULL,
	"checklist_id" integer NOT NULL,
	"description" text NOT NULL,
	"position" integer DEFAULT 0 NOT NULL,
	"created_at" timestamp DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "qa_checklists" (
	"id" serial PRIMARY KEY NOT NULL,
	"organization_id" integer NOT NULL,
	"project_id" integer NOT NULL,
	"version" integer DEFAULT 1 NOT NULL,
	"status" "qa_checklist_status" DEFAULT 'draft' NOT NULL,
	"access_token" text,
	"sent_at" timestamp,
	"signed_at" timestamp,
	"signed_by_name" text,
	"signed_by_ip" text,
	"created_at" timestamp DEFAULT now() NOT NULL,
	CONSTRAINT "qa_checklists_access_token_unique" UNIQUE("access_token")
);
--> statement-breakpoint
ALTER TABLE "project_photos" ADD COLUMN "qa_status" "photo_qa_status";--> statement-breakpoint
ALTER TABLE "project_photos" ADD COLUMN "checklist_item_id" integer;--> statement-breakpoint
ALTER TABLE "project_photos" ADD COLUMN "paired_photo_id" integer;--> statement-breakpoint
ALTER TABLE "qa_checklist_items" ADD CONSTRAINT "qa_checklist_items_organization_id_organizations_id_fk" FOREIGN KEY ("organization_id") REFERENCES "public"."organizations"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "qa_checklist_items" ADD CONSTRAINT "qa_checklist_items_checklist_id_qa_checklists_id_fk" FOREIGN KEY ("checklist_id") REFERENCES "public"."qa_checklists"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "qa_checklists" ADD CONSTRAINT "qa_checklists_organization_id_organizations_id_fk" FOREIGN KEY ("organization_id") REFERENCES "public"."organizations"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "qa_checklists" ADD CONSTRAINT "qa_checklists_project_id_projects_id_fk" FOREIGN KEY ("project_id") REFERENCES "public"."projects"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "project_photos" ADD CONSTRAINT "project_photos_checklist_item_id_qa_checklist_items_id_fk" FOREIGN KEY ("checklist_item_id") REFERENCES "public"."qa_checklist_items"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "project_photos" ADD CONSTRAINT "project_photos_paired_photo_id_project_photos_id_fk" FOREIGN KEY ("paired_photo_id") REFERENCES "public"."project_photos"("id") ON DELETE set null ON UPDATE no action;