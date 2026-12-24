-- Hand-edited (see db/schema.ts's comment on timeEntries.bonusEligible for
-- the convention): drizzle-kit only knows the end state, not how to get
-- there with existing data in every table, so the straight `generate` output
-- (every organization_id ADD COLUMN ... NOT NULL in one shot) is reordered
-- and backfill statements are inserted by hand: create organizations, seed
-- its one row, add every organization_id column nullable, backfill it,
-- THEN enforce NOT NULL and add the FK constraints.

-- 1. The new tenant root.
CREATE TABLE "organizations" (
	"id" serial PRIMARY KEY NOT NULL,
	"name" text NOT NULL,
	"cvr" text,
	"address" text,
	"logo_url" text,
	"weekly_hours_target" integer DEFAULT 37 NOT NULL,
	"bonus_rate_per_hour" real DEFAULT 25 NOT NULL,
	"created_at" timestamp DEFAULT now() NOT NULL
);
--> statement-breakpoint

-- 2. Seed exactly one organization: carry over today's single
-- company_settings row if one exists, otherwise fall back to the schema's
-- own column defaults under a dev-only name. At most one of these two
-- INSERTs ever does anything.
INSERT INTO "organizations" ("name", "cvr", "address", "logo_url", "weekly_hours_target", "bonus_rate_per_hour")
SELECT "name", "cvr", "address", "logo_url", "weekly_hours_target", "bonus_rate_per_hour" FROM "company_settings" LIMIT 1;
--> statement-breakpoint
INSERT INTO "organizations" ("name")
SELECT 'Normann & Hansen (dev)' WHERE NOT EXISTS (SELECT 1 FROM "organizations");
--> statement-breakpoint

-- 3. Add organization_id nullable on all sixteen tenant-owned tables -
-- backfilled below before NOT NULL is enforced.
ALTER TABLE "users" ADD COLUMN "organization_id" integer;
--> statement-breakpoint
ALTER TABLE "projects" ADD COLUMN "organization_id" integer;
--> statement-breakpoint
ALTER TABLE "project_assignments" ADD COLUMN "organization_id" integer;
--> statement-breakpoint
ALTER TABLE "schedule_entries" ADD COLUMN "organization_id" integer;
--> statement-breakpoint
ALTER TABLE "schedule_activity" ADD COLUMN "organization_id" integer;
--> statement-breakpoint
ALTER TABLE "extra_work_cases" ADD COLUMN "organization_id" integer;
--> statement-breakpoint
ALTER TABLE "extra_work_case_tags" ADD COLUMN "organization_id" integer;
--> statement-breakpoint
ALTER TABLE "time_entries" ADD COLUMN "organization_id" integer;
--> statement-breakpoint
ALTER TABLE "time_entry_activity" ADD COLUMN "organization_id" integer;
--> statement-breakpoint
ALTER TABLE "tasks" ADD COLUMN "organization_id" integer;
--> statement-breakpoint
ALTER TABLE "project_photos" ADD COLUMN "organization_id" integer;
--> statement-breakpoint
ALTER TABLE "project_documents" ADD COLUMN "organization_id" integer;
--> statement-breakpoint
ALTER TABLE "project_notes" ADD COLUMN "organization_id" integer;
--> statement-breakpoint
ALTER TABLE "messages" ADD COLUMN "organization_id" integer;
--> statement-breakpoint
ALTER TABLE "material_requests" ADD COLUMN "organization_id" integer;
--> statement-breakpoint
ALTER TABLE "external_contacts" ADD COLUMN "organization_id" integer;
--> statement-breakpoint

-- 4. Backfill: step 2 guarantees exactly one organizations row exists at
-- this point in the migration, so every pre-existing row everywhere belongs
-- to it.
UPDATE "users" SET "organization_id" = (SELECT "id" FROM "organizations" LIMIT 1);
--> statement-breakpoint
UPDATE "projects" SET "organization_id" = (SELECT "id" FROM "organizations" LIMIT 1);
--> statement-breakpoint
UPDATE "project_assignments" SET "organization_id" = (SELECT "id" FROM "organizations" LIMIT 1);
--> statement-breakpoint
UPDATE "schedule_entries" SET "organization_id" = (SELECT "id" FROM "organizations" LIMIT 1);
--> statement-breakpoint
UPDATE "schedule_activity" SET "organization_id" = (SELECT "id" FROM "organizations" LIMIT 1);
--> statement-breakpoint
UPDATE "extra_work_cases" SET "organization_id" = (SELECT "id" FROM "organizations" LIMIT 1);
--> statement-breakpoint
UPDATE "extra_work_case_tags" SET "organization_id" = (SELECT "id" FROM "organizations" LIMIT 1);
--> statement-breakpoint
UPDATE "time_entries" SET "organization_id" = (SELECT "id" FROM "organizations" LIMIT 1);
--> statement-breakpoint
UPDATE "time_entry_activity" SET "organization_id" = (SELECT "id" FROM "organizations" LIMIT 1);
--> statement-breakpoint
UPDATE "tasks" SET "organization_id" = (SELECT "id" FROM "organizations" LIMIT 1);
--> statement-breakpoint
UPDATE "project_photos" SET "organization_id" = (SELECT "id" FROM "organizations" LIMIT 1);
--> statement-breakpoint
UPDATE "project_documents" SET "organization_id" = (SELECT "id" FROM "organizations" LIMIT 1);
--> statement-breakpoint
UPDATE "project_notes" SET "organization_id" = (SELECT "id" FROM "organizations" LIMIT 1);
--> statement-breakpoint
UPDATE "messages" SET "organization_id" = (SELECT "id" FROM "organizations" LIMIT 1);
--> statement-breakpoint
UPDATE "material_requests" SET "organization_id" = (SELECT "id" FROM "organizations" LIMIT 1);
--> statement-breakpoint
UPDATE "external_contacts" SET "organization_id" = (SELECT "id" FROM "organizations" LIMIT 1);
--> statement-breakpoint

-- 5. Every row now has a value - enforce NOT NULL.
ALTER TABLE "users" ALTER COLUMN "organization_id" SET NOT NULL;
--> statement-breakpoint
ALTER TABLE "projects" ALTER COLUMN "organization_id" SET NOT NULL;
--> statement-breakpoint
ALTER TABLE "project_assignments" ALTER COLUMN "organization_id" SET NOT NULL;
--> statement-breakpoint
ALTER TABLE "schedule_entries" ALTER COLUMN "organization_id" SET NOT NULL;
--> statement-breakpoint
ALTER TABLE "schedule_activity" ALTER COLUMN "organization_id" SET NOT NULL;
--> statement-breakpoint
ALTER TABLE "extra_work_cases" ALTER COLUMN "organization_id" SET NOT NULL;
--> statement-breakpoint
ALTER TABLE "extra_work_case_tags" ALTER COLUMN "organization_id" SET NOT NULL;
--> statement-breakpoint
ALTER TABLE "time_entries" ALTER COLUMN "organization_id" SET NOT NULL;
--> statement-breakpoint
ALTER TABLE "time_entry_activity" ALTER COLUMN "organization_id" SET NOT NULL;
--> statement-breakpoint
ALTER TABLE "tasks" ALTER COLUMN "organization_id" SET NOT NULL;
--> statement-breakpoint
ALTER TABLE "project_photos" ALTER COLUMN "organization_id" SET NOT NULL;
--> statement-breakpoint
ALTER TABLE "project_documents" ALTER COLUMN "organization_id" SET NOT NULL;
--> statement-breakpoint
ALTER TABLE "project_notes" ALTER COLUMN "organization_id" SET NOT NULL;
--> statement-breakpoint
ALTER TABLE "messages" ALTER COLUMN "organization_id" SET NOT NULL;
--> statement-breakpoint
ALTER TABLE "material_requests" ALTER COLUMN "organization_id" SET NOT NULL;
--> statement-breakpoint
ALTER TABLE "external_contacts" ALTER COLUMN "organization_id" SET NOT NULL;
--> statement-breakpoint

-- 6. FK constraints.
ALTER TABLE "users" ADD CONSTRAINT "users_organization_id_organizations_id_fk" FOREIGN KEY ("organization_id") REFERENCES "public"."organizations"("id") ON DELETE no action ON UPDATE no action;
--> statement-breakpoint
ALTER TABLE "projects" ADD CONSTRAINT "projects_organization_id_organizations_id_fk" FOREIGN KEY ("organization_id") REFERENCES "public"."organizations"("id") ON DELETE no action ON UPDATE no action;
--> statement-breakpoint
ALTER TABLE "project_assignments" ADD CONSTRAINT "project_assignments_organization_id_organizations_id_fk" FOREIGN KEY ("organization_id") REFERENCES "public"."organizations"("id") ON DELETE no action ON UPDATE no action;
--> statement-breakpoint
ALTER TABLE "schedule_entries" ADD CONSTRAINT "schedule_entries_organization_id_organizations_id_fk" FOREIGN KEY ("organization_id") REFERENCES "public"."organizations"("id") ON DELETE no action ON UPDATE no action;
--> statement-breakpoint
ALTER TABLE "schedule_activity" ADD CONSTRAINT "schedule_activity_organization_id_organizations_id_fk" FOREIGN KEY ("organization_id") REFERENCES "public"."organizations"("id") ON DELETE no action ON UPDATE no action;
--> statement-breakpoint
ALTER TABLE "extra_work_cases" ADD CONSTRAINT "extra_work_cases_organization_id_organizations_id_fk" FOREIGN KEY ("organization_id") REFERENCES "public"."organizations"("id") ON DELETE no action ON UPDATE no action;
--> statement-breakpoint
ALTER TABLE "extra_work_case_tags" ADD CONSTRAINT "extra_work_case_tags_organization_id_organizations_id_fk" FOREIGN KEY ("organization_id") REFERENCES "public"."organizations"("id") ON DELETE no action ON UPDATE no action;
--> statement-breakpoint
ALTER TABLE "time_entries" ADD CONSTRAINT "time_entries_organization_id_organizations_id_fk" FOREIGN KEY ("organization_id") REFERENCES "public"."organizations"("id") ON DELETE no action ON UPDATE no action;
--> statement-breakpoint
ALTER TABLE "time_entry_activity" ADD CONSTRAINT "time_entry_activity_organization_id_organizations_id_fk" FOREIGN KEY ("organization_id") REFERENCES "public"."organizations"("id") ON DELETE no action ON UPDATE no action;
--> statement-breakpoint
ALTER TABLE "tasks" ADD CONSTRAINT "tasks_organization_id_organizations_id_fk" FOREIGN KEY ("organization_id") REFERENCES "public"."organizations"("id") ON DELETE no action ON UPDATE no action;
--> statement-breakpoint
ALTER TABLE "project_photos" ADD CONSTRAINT "project_photos_organization_id_organizations_id_fk" FOREIGN KEY ("organization_id") REFERENCES "public"."organizations"("id") ON DELETE no action ON UPDATE no action;
--> statement-breakpoint
ALTER TABLE "project_documents" ADD CONSTRAINT "project_documents_organization_id_organizations_id_fk" FOREIGN KEY ("organization_id") REFERENCES "public"."organizations"("id") ON DELETE no action ON UPDATE no action;
--> statement-breakpoint
ALTER TABLE "project_notes" ADD CONSTRAINT "project_notes_organization_id_organizations_id_fk" FOREIGN KEY ("organization_id") REFERENCES "public"."organizations"("id") ON DELETE no action ON UPDATE no action;
--> statement-breakpoint
ALTER TABLE "messages" ADD CONSTRAINT "messages_organization_id_organizations_id_fk" FOREIGN KEY ("organization_id") REFERENCES "public"."organizations"("id") ON DELETE no action ON UPDATE no action;
--> statement-breakpoint
ALTER TABLE "material_requests" ADD CONSTRAINT "material_requests_organization_id_organizations_id_fk" FOREIGN KEY ("organization_id") REFERENCES "public"."organizations"("id") ON DELETE no action ON UPDATE no action;
--> statement-breakpoint
ALTER TABLE "external_contacts" ADD CONSTRAINT "external_contacts_organization_id_organizations_id_fk" FOREIGN KEY ("organization_id") REFERENCES "public"."organizations"("id") ON DELETE no action ON UPDATE no action;
--> statement-breakpoint

-- 7. users.username moves from a global unique index to one scoped per organization.
ALTER TABLE "users" DROP CONSTRAINT "users_username_unique";
--> statement-breakpoint
ALTER TABLE "users" ADD CONSTRAINT "users_organization_id_username_unique" UNIQUE("organization_id","username");
--> statement-breakpoint

-- 8. company_settings' single row now lives in organizations.
ALTER TABLE "company_settings" DISABLE ROW LEVEL SECURITY;
--> statement-breakpoint
DROP TABLE "company_settings" CASCADE;
