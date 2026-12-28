# N+1 query fixes — plan

Complex tier (per CLAUDE.md's workflow section): this plan, executed via
`superpowers:executing-plans` inline in one session, one final reviewer. No
Drizzle `relations()` exist in this codebase (confirmed by grep) — every fix
below is `inArray()`-based batching plus re-grouping in JS, not an ORM
relation loader.

Inventory below comes from reading all 37 non-test `lib/data/*.ts` files in
full (not a single grep pass — several of these are a loop calling *another*
`lib/data` function, which a regex for `await db.` inside a loop would miss)
plus all 9 `app/api/**/route.ts` files.

## 1. `lib/data/schedule.ts` — `copyPreviousWeekSchedule`

Loop calls `createScheduleEntry` per candidate entry, each of which does
`requireSameOrgProjectAndUser` (2 queries) + insert + `ensureProjectAssignment`
(1-2 queries) + `logActivity` (1 insert) — up to 6 round trips × every shift in
last week's schedule (every carpenter × every day). The clearest instance of
the "loop calling another lib/data function" pattern in this codebase.
**Currently untested** (no test file references this function at all).

Fix: compute `candidates` (today's logic, unchanged), then:
- Batch-validate every distinct `projectId`/`userId` touched via two
  `inArray` selects scoped by `organizationId` (replaces N×2
  `requireSameOrgProjectAndUser` calls) — throw `"Not authorized"` on any
  miss, before any write (strictly safer than today's partial-commit-then-throw).
- One multi-row `db.insert(scheduleEntries).values(...).returning()`.
- `ensureProjectAssignment`'s equivalent batched: one `inArray` select of
  existing `projectAssignments` rows for the touched (project, user) pairs
  (any `removedAt` state — never resurrect, matching `ensureProjectAssignment`'s
  own doc comment), one multi-row insert for the pairs with no existing row.
- One multi-row `scheduleActivity` insert replacing N `logActivity` calls.

Tests (new describe block in `lib/data/schedule.test.ts`): copies a week's
entries, skipping ones that already exist this week (existing dedup logic,
now exercised for the first time); a scheduled carpenter gains project access
exactly like `createScheduleEntry` does (assignment side effect preserved);
rejects when `weekStart`'s own project/user scoping would be violated (craft
via direct insert of a schedule_entries row pointing at a different org's
project, bypassing the normal write path, to exercise the batched auth check).

## 2. `lib/data/invoices.ts` — `generateInvoiceFromProject`

Two separate loops, same function:
- `for (const entry of billableEntries) { await costRateForUserAt(entry.userId, dateString); }`
  — one query per billable time entry (every unbilled hour on the project).
  `dateString` varies per entry (the entry's own day), so this can't be a
  single date-filtered batch — fetch each distinct `userId`'s **full**
  `userCostRates` history once (`inArray(userCostRates.userId, distinctIds)`,
  no date filter), then resolve "rate as of this entry's date" in JS per entry
  with the same tie-break the single-row query used (`effectiveFrom` desc,
  `id` desc).
- `for (const request of billableRequests) { poLine lookup; else catalogItem lookup; }`
  — two potential queries per billable material request. Batch: one
  `inArray(purchaseOrderLineItems.materialRequestId, requestIds)` select, one
  `inArray(supplierCatalogItems.id, neededCatalogItemIds)` select for whatever
  wasn't matched by a PO line, both grouped into maps before the loop that
  builds `lines`/`skippedMaterials` (iteration order and content unchanged).

Authorization: `userCostRates` has no organizationId column and
`costRateForUserAt` never filtered by org today — preserved as-is (not this
plan's job to add new scoping, only to batch the existing query shape
unchanged). `purchaseOrderLineItems`/`supplierCatalogItems` lookups keep the
same (no-org-filter) WHERE shape they had.

Tests (extend `lib/data/invoices.test.ts`'s `generateInvoiceFromProject`
block): multiple time entries from different carpenters with different
historical cost-rate rows each get their own correct rate; multiple material
requests, some matched via PO line, some via catalog item, some unmatched
(→ `skippedMaterials`), all still priced/skipped correctly in one call.

## 3. `lib/data/payroll.ts` — `getPayrollReport`

`for (const [userId, user] of byUser) { await costRateForUserAt(userId, periodStart); }`
— one query per distinct employee in the report (every carpenter with
in-range hours). Unlike invoices.ts's version, every user here is priced
`as of` the **same** `periodStart`, so this batches to one
`inArray(userCostRates.userId, allUserIds)` + `lte(effectiveFrom, periodStart)`
select, picking the best (`effectiveFrom` desc, `id` desc) row per user in JS.

No org-scoping change (same pre-existing gap as invoices.ts's copy, same
reasoning — `userCostRates` carries no organizationId column at all).

Tests (extend `lib/data/payroll.test.ts`'s `getPayrollReport` block): a report
covering several carpenters with different/absent cost-rate history each
still reports the correct `hourlyCostRate`/`overheadPercent`/`totalCost`
(including the existing "null when no row exists" case) in one call.

## 4. `lib/data/projects.ts` — `bulkAssignEmployeesToProject`

`for (const userId of userIds) { await assignEmployeeToProject(session, projectId, userId); }`
— each iteration redundantly re-checks `requireProjectInOrganization` (same
projectId every time) and does its own `requireUserInOrganization` + existing-row
lookup + update-or-insert.

Fix: `requireProjectInOrganization` once; one `inArray(users.id, uniqueUserIds)`
select scoped by org (replaces N `requireUserInOrganization` calls) — throw
`"Not authorized"` if any id misses, before any write (today's version would
partially assign earlier ids in the list before throwing on a bad one later —
no existing test depends on that partial-commit behavior, and failing atomically
is strictly safer); one `inArray` select of existing `projectAssignments` rows
for `(projectId, uniqueUserIds)` (any `removedAt` state); one batched update
(`removedAt: null`) for the ones that exist, one batched insert for the ones
that don't — reproducing `assignEmployeeToProject`'s own upsert-and-never-silently-resurrect-elsewhere semantics exactly.

Existing tests already cover the cross-org-rejection and multi-assign cases
(`lib/data/projects.test.ts`, `lib/data/project-assignments.test.ts`) — these
must keep passing unchanged. Add one new test: a bulk call mixing an
already-soft-removed pair with a brand-new pair in the same call correctly
resurrects one and inserts the other.

## 5. `lib/data/purchase-orders.ts` — `autoDraftPurchaseOrders`

`for (const request of approved) { await findBestPriceAcrossSuppliers(session, request.item); }`
— one query per approved material request (free-text name match against the
supplier catalog). `findBestPriceAcrossSuppliers` itself stays as-is (it's a
public, exported, single-item search used directly by two other call sites —
`app/(owner)/materialer/actions.ts`, `app/(owner)/tilbud/catalog-search-actions.ts`
— and has its own test coverage; not touched).

Fix: add a new, file-local batched helper in `lib/data/catalog.ts`,
`findBestPricesAcrossSuppliers(session, searchNames: string[])`, returning a
`Map<string, matches[]>` keyed by the same `lower(trim(name))` normalization
`findBestPriceAcrossSuppliers` already uses — one query with
`inArray(sql lower(trim(name)), normalizedNames)` instead of N separate exact-match
queries, same org scoping, same per-match shape/sort. `autoDraftPurchaseOrders`
calls it once with every approved, not-yet-drafted request's item name, then
looks up each request's matches from the returned map inside the existing loop
(which still builds `bySupplier`/`unmatched` exactly as before — only the
lookup becomes a map read instead of an `await`).

**Not fixed (ledgered):** the second loop in the same function,
`for (const [supplierId, lineItems] of bySupplier) { await createPurchaseOrder(...); }`,
creates one genuinely separate purchase-order (header + line items) per
distinct matched supplier. Each is its own business record, not a batchable
read — and the iteration count is bounded by distinct suppliers matched for
one project's approved requests (typically 1-3 for a small carpentry firm),
not by request count. Batching heterogeneous multi-table inserts across a
handful of iterations isn't worth the complexity it would add.

Tests (extend `lib/data/purchase-orders.test.ts`'s `autoDraftPurchaseOrders`
block): multiple approved requests for different items, some matching, some
not, still match/group/skip identically to today in one call.

## 6. `lib/data/tasks.ts` — `reorderTasks`

`Promise.all(orderedIds.map((id, index) => db.update(tasks).set({position: index}).where(...)))`
— N parallel UPDATE statements (still N round trips) for a drag-and-drop
reorder, data-driven on however many tasks a project has.

Fix: one `UPDATE tasks SET position = CASE id WHEN ... THEN ... END WHERE id
IN (orderedIds) AND organization_id = :orgId` via Drizzle's `sql`/`sql.join`
(confirmed available in this project's drizzle-orm `^0.45.2`). Preserves the
exact existing behavior that matters for both existing tests: `getProjectDetail`
still runs first and throws for a foreign `projectId` before any update
(`cross-tenant-isolation.test.ts`'s expectation); the per-row `WHERE` still
scopes only by `tasks.id IN (...) AND organizationId = ...` — **not** by
`projectId`, matching today's behavior exactly — so a smuggled foreign-org
task id in `orderedIds` is silently excluded from the `WHERE` match (0 rows
affected for it) rather than throwing (`tasks.test.ts`'s
"never lets reorderTasks move another organization's task" expectation).

Tests: existing two tests in `lib/data/tasks.test.ts` and the one in
`cross-tenant-isolation.test.ts` must keep passing unchanged — they already
cover exactly the two behaviors above. No new test needed beyond confirming
those still pass (which is itself the proof the CASE rewrite preserves
semantics).

## 7. `lib/data/catalog-import.ts` — `bulkImportCatalogItems`

`for (const row of rows) { await createCatalogItem(session, {...}); }` — every
row targets the *same* `supplierId`, so `createCatalogItem`'s own
`requireSupplierInOrg` check is redundantly re-run per row, and every valid
row is its own INSERT round trip. A CSV/Excel bulk import is exactly the
"many rows, same tenant, same table" shape batching is for.

Fix: `requireOwner` + `requireSupplierInOrg` once, up front. Keep the
existing per-row pre-validation loop (`!name` → "Navn er påkrævet",
`unitPrice === null` → "Pris er påkrævet og skal være et tal") exactly as-is,
building `toInsert`/`failures` in the same row-numbered order — then one
multi-row `db.insert(supplierCatalogItems).values(...).returning()` for every
row that passed validation, `created = insertedRows.length`. No per-row DB
failure mode exists today for a row that already passed the in-memory
validation (no unique constraint on this table — confirmed in `db/schema.ts`),
so nothing is lost by no longer isolating each insert in its own `try`.

Tests: existing `lib/data/catalog-import.test.ts` test (mixed valid/invalid
rows, exact `created`/`failures` shape) must keep passing unchanged — that
is the regression check.

## 8. `lib/data/customer-inquiries-import.ts` — `bulkImportInquiries`

Same shape as #7, one level simpler: `for (const row of rows) { await createInquiry(session, rows[i]); }`.
`ParsedInquiryRow` never carries a `customerId`, so `createInquiry`'s only
conditional DB check (`requireCustomerInOrganization`) never runs on this
path — every iteration is a single bare INSERT already. Fix: keep the
existing pre-validation (`!subject` → failure), then one multi-row
`db.insert(customerInquiries).values(...).returning()` for the rows that
passed, same `created`/`failures` shape. No unique constraint on this table
either (confirmed in `db/schema.ts`), so no per-row DB isolation is lost.

Tests: existing `lib/data/customer-inquiries-import.test.ts` test must keep
passing unchanged.

## 9. `app/api/cron/invoice-reminders/route.ts`

```
const orgs = await db.select({ id: organizations.id }).from(organizations);
for (const org of orgs) {
  const [owner] = await db.select(...).from(users).where(and(eq(users.organizationId, org.id), eq(users.role, "owner"))).limit(1);
  ...
}
```
One query per organization on this multi-tenant platform to find its owner.
Fix: one query, `db.select({ id: users.id, organizationId: users.organizationId }).from(users).where(eq(users.role, "owner"))`,
grouped into a `Map<organizationId, ownerId>` before the loop; each org looks
up its own owner from the map instead of querying. Preserves the exact
existing "skip this org if no owner" behavior (`continue` when the map has no
entry) and the exact per-org session shape built from that owner's id.

**Not fixed (ledgered), same function:** the inner
`for (const invoice of dueReminders) { await sendInvoiceReminder(session, invoice.id); }`
and the outer per-org `await getInvoicesNeedingReminder(session)` call are not
batched. Both are either side-effecting (an actual email/SMS send per
invoice, which cannot be collapsed into one query) or deliberately
isolated per-iteration so one organization's/invoice's failure can't abort
the rest of the sweep (the existing `try`/`catch`-per-iteration comments say
so explicitly) — not the "read loop replaceable by one query" shape this plan
targets.

Tests (extend the existing route test for this cron, if one exists —
otherwise add one): multiple organizations, each with its own owner, all get
their reminders processed in a run that only does one extra owner-lookup
query total instead of one per org (assert via a result/behavior check, not
a mocked query-count, since this route hits the real DB like everything
else in this suite).

## Borderline cases considered and deliberately NOT fixed

- **`lib/data/time-entries.ts` `saveMyDayEntries`** — loops over `items`
  (one carpenter's entries for one day), with a per-item `getExtraWorkCaseById`
  + `canLogExtraWork` OR a `projectAssignments` check, then an update-or-insert.
  Technically data-driven (not a fixed constant), but bounded by how many
  distinct projects/cases one person logs in one day — realistically a
  handful, never "many rows." The two validation branches (extra-work case
  vs. plain project) have different queries and different authorization
  logic, so collapsing them into one batched pre-check would add real
  complexity for a loop that's never going to be the cause of a slow page.
- **`lib/data/dashboard.ts` `getActiveProjectsBonusOverview`** —
  `Promise.all(active.map(p => getProjectTimeTargetSplit(session, p.id)))`.
  This is a real instance of the pattern, but the function's own existing
  comment already documents it as a deliberate, scale-appropriate choice
  ("no single aggregate query exists for this — which is fine at this app's
  dashboard scale, a small firm's handful of active jobs"). Properly batching
  it would mean decomposing `getProjectTimeTargetSplit`'s own
  owner-or-assigned-carpenter authorization step (`getProjectDetail`) across
  multiple project ids — touching the authorization-critical tree-walk logic
  broadly for a dashboard card bounded by "how many jobs a small carpentry
  firm has active at once." Left as the prior, documented judgment call.
- **`lib/data/projects.ts` `createProject`'s FK-violation fallback loop**
  (`for (const userId of defaultAssigneeIds) { try { insert } catch {...} }`)
  — explicitly an error-recovery path, only reachable when a listed default
  assignee id vanished between read and write (the code comment says this is
  only reachable in tests today). Not a hot-path N+1; the primary path is
  already one batched insert.
- **`lib/data/purchase-orders.ts` `autoDraftPurchaseOrders`'s PO-creation
  loop** — see item 5 above; one real business record per distinct matched
  supplier, naturally bounded by supplier count, not request count.
- **`app/api/cron/invoice-reminders/route.ts`'s per-invoice/per-org
  side-effecting loops** — see item 9 above.

## Process

- Worktree already created: `.worktrees/n-plus-one-fixes` off `main`, branch
  `n-plus-one-fixes`. Baseline full suite already green (202 files / 1740
  tests) before any change.
- TDD each of items 1-9: a test proving same rows/behavior/authorization
  first (red against the old code where feasible, or a new test for
  currently-untested `copyPreviousWeekSchedule`), then the batched
  implementation, then confirm green. Targeted test file per item during
  implementation.
- Full suite + `npx tsc --noEmit` + `npm run lint` before final review.
- Final whole-branch review on the most capable available model, explicitly
  focused on authorization/scoping correctness in every batched rewrite (per
  dispatch instructions), not just efficiency. Fix genuine Critical/Important
  findings in one consolidated pass.
- Local merge into `main` only (`superpowers:finishing-a-development-branch`
  Option 1). Never push, never open a PR.
