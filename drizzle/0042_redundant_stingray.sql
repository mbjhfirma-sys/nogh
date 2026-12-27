CREATE TABLE "payroll_export_entries" (
	"id" serial PRIMARY KEY NOT NULL,
	"payroll_export_id" integer NOT NULL,
	"time_entry_id" integer NOT NULL
);
--> statement-breakpoint
CREATE TABLE "payroll_exports" (
	"id" serial PRIMARY KEY NOT NULL,
	"organization_id" integer NOT NULL,
	"period_start" date NOT NULL,
	"period_end" date NOT NULL,
	"exported_at" timestamp DEFAULT now() NOT NULL,
	"exported_by" integer NOT NULL
);
--> statement-breakpoint
ALTER TABLE "payroll_export_entries" ADD CONSTRAINT "payroll_export_entries_payroll_export_id_payroll_exports_id_fk" FOREIGN KEY ("payroll_export_id") REFERENCES "public"."payroll_exports"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "payroll_export_entries" ADD CONSTRAINT "payroll_export_entries_time_entry_id_time_entries_id_fk" FOREIGN KEY ("time_entry_id") REFERENCES "public"."time_entries"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "payroll_exports" ADD CONSTRAINT "payroll_exports_organization_id_organizations_id_fk" FOREIGN KEY ("organization_id") REFERENCES "public"."organizations"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "payroll_exports" ADD CONSTRAINT "payroll_exports_exported_by_users_id_fk" FOREIGN KEY ("exported_by") REFERENCES "public"."users"("id") ON DELETE no action ON UPDATE no action;