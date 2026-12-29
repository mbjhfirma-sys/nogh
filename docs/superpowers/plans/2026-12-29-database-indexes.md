# Database indexes — plan

Standard tier (per CLAUDE.md's workflow section): mechanical, additive schema
work — indexes don't change query results, only performance. Executed via
`superpowers:executing-plans` inline, one final reviewer, no per-task review
ceremony.

This is a prior analysis-only audit's output, not a fresh investigation. The
audit produced two lists: List A (62 indexes matching actual filter/search/
sort/join patterns found in `lib/data/*.ts`) and List B (49 unindexed foreign
keys — cascading-delete/join-performance risk). Every column in both lists
was re-verified against the current `db/schema.ts` (read in full) — all 111
exist under the names below, nothing has shifted since the audit.

Dedup check (List B vs. List A): compared every List-B single column against
every List-A composite index's *leading* column on the same table. None
match — List B's columns are consistently the second-or-only FK column a
List-A composite doesn't cover (e.g. `project_assignments` isn't in List B at
all; `purchase_orders.project_id` is List B but List A's composite on that
table leads with `organization_id`, not `project_id`; `invoice_line_items`'
List A composites lead with `organization_id`, while List B's
`source_hours_entry_id`/`source_material_id` are each the composite's
*second* column, not independently indexed). **No List-B item is skipped —
all 49 are genuinely additive.** Total new indexes: 62 + 49 = 111.

Naming convention: follows the existing single-column style already in
`db/schema.ts` (e.g. `customer_contacts_customer_id_idx`) —
`index("<table>_<col1>[_<col2>]_idx").on(t.col1[, t.col2])`. Several tables
(`project_assignments`, `schedule_entries`, `schedule_activity`,
`extra_work_cases`, `time_entries`, `time_entry_activity`, `tasks`,
`qa_checklists`, `qa_checklist_items`, `project_photos`, `project_documents`,
`project_notes`, `messages`, `message_attachments`, `message_read_cursors`,
`material_requests`, `external_contacts`, `user_cost_rates`, `suppliers`,
`supplier_catalog_items`, `purchase_orders`, `purchase_order_line_items`,
`supplier_invoices`, `supplier_invoice_line_items`, `payroll_exports`,
`payroll_export_entries`, `api_keys`, `webhook_subscriptions`,
`webhook_deliveries`) currently use the 2-arg `pgTable("name", {...})` form
with no index block at all — these gain a third-argument `(t) => ({...})`
callback. Tables that already have one (`extra_work_case_tags`, `quotes`,
`quote_line_items`, `invoices`, `invoice_line_items`) keep their existing
entries and gain new keys alongside them.

## Indexes to add, by table

- **organizations**: `cvr` [A]
- **users**: `(organization_id, role)` [A]; `custom_role_id` [A]
- **customers**: `organization_id` [A]
- **customer_contacts**: `organization_id` [B]
- **customer_addresses**: `organization_id` [B]
- **customer_notes**: `organization_id` [B]; `user_id` [B]
- **customer_inquiries**: `converted_quote_id` [B]
- **customer_communications**: `organization_id` [B]; `sent_by_user_id` [B]
- **projects**: `(organization_id, status)` [A]; `parent_project_id` [A]
- **project_assignments**: `(project_id, user_id)` [A]; `(user_id, removed_at)` [A]; `(organization_id, removed_at)` [A]
- **schedule_entries**: `(organization_id, date)` [A]; `(user_id, date)` [A]; `project_id` [A]
- **schedule_activity**: `(organization_id, created_at)` [A]; `(target_user_id, created_at)` [A]; `actor_user_id` [B]; `project_id` [B]
- **extra_work_cases**: `project_id` [A]; `(organization_id, status)` [A]; `created_by` [B]
- **extra_work_case_tags**: `project_id` [A]; `organization_id` [B]
- **time_entries**: `(organization_id, started_at)` [A]; `(user_id, started_at)` [A]; `(project_id, started_at)` [A]; `extra_work_case_id` [A]
- **time_entry_activity**: `(organization_id, created_at)` [A]; `actor_user_id` [B]; `target_user_id` [B]; `project_id` [B]
- **tasks**: `project_id` [A]; `organization_id` [B]; `assigned_to` [B]
- **qa_checklists**: `project_id` [A]; `organization_id` [B]
- **qa_checklist_items**: `checklist_id` [A]; `organization_id` [B]
- **project_photos**: `(project_id, created_at)` [A]; `organization_id` [A]; `checklist_item_id` [A]; `user_id` [B]; `task_id` [B]; `extra_work_case_id` [B]; `paired_photo_id` [B]
- **project_documents**: `(project_id, created_at)` [A]; `organization_id` [A]; `uploaded_by` [B]
- **project_notes**: `(project_id, created_at)` [A]; `organization_id` [A]; `user_id` [B]
- **messages**: `(organization_id, type)` [A]; `sender_user_id` [B]; `recipient_user_id` [B]
- **message_attachments**: `message_id` [A]
- **message_read_cursors**: `(user_id, other_user_id)` [A]; `other_user_id` [B]
- **material_requests**: `(organization_id, status)` [A]; `project_id` [A]; `requested_by` [A]; `(organization_id, decided_at)` [A]; `decided_by` [B]; `catalog_item_id` [B]
- **external_contacts**: `organization_id` [A]
- **quotes**: `(organization_id, status)` [A]; `(organization_id, quote_number)` [A]; `project_id` [A]; `customer_address_id` [B]
- **quote_line_items**: `organization_id` [B]; `catalog_item_id` [B]
- **user_cost_rates**: `(user_id, effective_from)` [A]
- **suppliers**: `organization_id` [A]
- **supplier_catalog_items**: `supplier_id` [A]; `organization_id` [B]
- **purchase_orders**: `(organization_id, project_id)` [A]; `(organization_id, supplier_id)` [A]; `project_id` [B]
- **purchase_order_line_items**: `purchase_order_id` [A]; `material_request_id` [A]; `organization_id` [B]; `catalog_item_id` [B]
- **supplier_invoices**: `(organization_id, status)` [A]; `(organization_id, supplier_id)` [A]; `project_id` [B]; `purchase_order_id` [B]; `duplicate_of_id` [B]; `reviewed_by` [B]
- **supplier_invoice_line_items**: `supplier_invoice_id` [A]; `organization_id` [B]
- **invoices**: `(organization_id, status)` [A]; `(organization_id, invoice_number)` [A]; `customer_id` [B]; `project_id` [B]; `quote_id` [B]
- **invoice_line_items**: `(organization_id, source_hours_entry_id)` [A]; `(organization_id, source_material_id)` [A]; `source_hours_entry_id` [B]; `source_material_id` [B]
- **payroll_exports**: `organization_id` [B]; `exported_by` [B]
- **payroll_export_entries**: `time_entry_id` [A]; `payroll_export_id` [B]
- **api_keys**: `organization_id` [A]; `key_prefix` [A]
- **webhook_subscriptions**: `(organization_id, disabled_at)` [A]
- **webhook_deliveries**: `webhook_subscription_id` [A]

111 indexes total across 41 tables.

## Steps

1. Edit `db/schema.ts`: add every index above, grouped by table, as a small
   number of commits (roughly one commit per logical group of tables, e.g.
   core/org tables, customer tables, project/schedule tables, time tables,
   QA/photo/document tables, messaging tables, commerce tables, payroll/API
   tables) — not one commit per index.
2. `npm run db:generate` — produces a migration file. Read the generated SQL
   in full: confirm it is purely `CREATE INDEX` statements, nothing
   destructive, no accidental column/table drops, no uniqueness constraints
   (every one of these must be a plain `index()`, never `uniqueIndex()`).
3. Confirm `DATABASE_URL`'s host (must be exactly
   `ep-summer-credit-bol7ki8h-pooler.c-11.us-east-2.aws.neon.tech`), then
   `npm run db:migrate`.
4. Run the full test suite before (done) and after the migration — indexes
   must not change behavior, only performance. Any failure post-migration
   means an index was misspecified (e.g. accidental uniqueness).
5. Final whole-branch review on the most capable available model: check for
   (a) no false `uniqueIndex()` anywhere in this diff, (b) no column-name
   typos against the live schema, (c) no duplicate/redundant index pairs.
   Fix genuine Critical/Important findings in one consolidated pass.
6. Merge locally into `main` (`superpowers:finishing-a-development-branch`
   Option 1). Never push, never open a PR.
