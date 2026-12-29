DROP INDEX "invoices_organization_id_idx";--> statement-breakpoint
DROP INDEX "quotes_organization_id_idx";--> statement-breakpoint
CREATE INDEX "customer_inquiries_organization_id_idx" ON "customer_inquiries" USING btree ("organization_id");