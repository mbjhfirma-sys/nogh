# Materials Catalog (Phase F) Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Build a multi-supplier price-comparison catalog — suppliers,
their imported price lists, automatic per-supplier discount, best-price
surfacing, durable links from quote lines and material requests back to
catalog items, and a purchase-order lifecycle auto-draftable from a
project's approved material requests.

**Architecture:** Four new tables (`suppliers`, `supplierCatalogItems`,
`purchaseOrders`, `purchaseOrderLineItems`), two new nullable FK columns
on existing tables (`quoteLineItems.catalogItemId`,
`materialRequests.catalogItemId`), owner-only CRUD following
`external-contacts.ts`'s shape, CSV import following
`customer-inquiries-import.ts`'s shape, and a new tabbed `/materialer`
navigator following `SettingsNavigator`'s client-component pattern.

**Tech Stack:** Next.js 15 Server Components + Server Actions, Drizzle ORM,
`xlsx` for CSV parsing (already a dependency, used by the existing
customer-inquiries import), Vitest.

**Spec:** `docs/superpowers/specs/2026-12-26-materials-catalog-design.md`

## Global Constraints

- All new tables carry `organizationId` (denormalized, not derived via
  joins) per `CLAUDE.md`'s session-first data-layer rule.
- Suppliers/catalog/purchase-orders are owner-only: every exported
  function in the new `lib/data/suppliers.ts`, `lib/data/catalog.ts`,
  `lib/data/purchase-orders.ts` calls a local, duplicated
  `requireOwner(session)` — never import one from another file.
- `materialRequests`' existing authorization (owner-or-assigned-carpenter,
  unchanged) is never touched. The only change to `lib/data/materials.ts`
  is an additive, nullable `catalogItemId` column and one new owner-only
  function to set it — no existing exported function's signature or
  authorization check changes.
- All user-facing copy (labels, toasts, page titles) is Danish. Code,
  comments, and identifiers stay English.
- `unitPrice` on `purchaseOrderLineItems` is snapshotted at creation time
  (copied from the catalog item or typed manually) — never recomputed
  from the live catalog price after creation.
- Best-price matching across suppliers uses exact normalized-name
  comparison (`.trim().toLowerCase()`), nothing fuzzier.

## Review Focus

- A supplier with `discountPercent` of `0` (the default) must show the
  same price as the raw `unitPrice` — the discount math must not
  accidentally zero out or corrupt a price when there's no discount to
  apply.
- Importing a CSV with a blank or non-numeric `unitPrice` cell for some
  rows must fail only those rows (per-row failure reporting, same as
  `bulkImportInquiries`), not abort the whole import.
- Deleting a supplier that has existing catalog items, purchase orders, or
  quote-line-item links must not silently orphan or corrupt those rows —
  decide and test the cascade/restrict behavior explicitly rather than
  leaving it to the database default.
- Two suppliers both carrying an item whose names differ only by
  whitespace or case (" Spunset 95mm" vs. "spunset 95mm") must still be
  recognized as the same item for best-price comparison, per the
  normalized-name matching rule.
- Auto-drafting a purchase order from a project with approved material
  requests that have no matching catalog item at all (no supplier carries
  anything with a matching name) must produce a sensible result — such
  requests are left out of every auto-drafted PO and reported back to the
  owner as "not matched," not silently dropped with no feedback.

---

## Task 1: Schema — suppliers, catalog items, and the two new link columns

**Files:**
- Modify: `db/schema.ts` (add `suppliers`, `supplierCatalogItems` tables;
  add `catalogItemId` to `quoteLineItems` and `materialRequests`)
- Modify: `db/test-helpers.ts` (import the two new tables; add cleanup
  helpers)
- Modify: `db/seed.ts` (delete-order only — no new seed data required)
- Create: `lib/data/suppliers.ts`
- Create: `lib/data/suppliers.test.ts`
- Create: `lib/data/catalog.ts`
- Create: `lib/data/catalog.test.ts`

**Interfaces:**
- Produces: `Supplier` type (`{ id, organizationId, name, contactEmail,
  contactPhone, discountPercent, notes, createdAt }`); `CatalogItem` type
  (`{ id, organizationId, supplierId, name, sku, unit, unitPrice,
  importedAt }`); `listSuppliers(session)`, `createSupplier(session,
  data)`, `updateSupplier(session, id, data)`, `deleteSupplier(session,
  id)`; `listCatalogItemsForSupplier(session, supplierId)`,
  `createCatalogItem(session, data)`, `deleteCatalogItem(session, id)`,
  `effectivePrice(unitPrice: number, discountPercent: number): number`
  (exported from `lib/data/catalog.ts`, pure function: `unitPrice * (1 -
  discountPercent / 100)`).

- [ ] **Step 1: Write failing tests for `lib/data/suppliers.ts`**

```typescript
// lib/data/suppliers.test.ts
it("creates a supplier scoped to the caller's organization", async () => { ... });
it("rejects a non-owner session", async () => { ... });
it("lists only the caller's organization's suppliers", async () => { ... });
it("deletes a supplier and cascades its catalog items", async () => { ... });
```

- [ ] **Step 2: Run tests, verify they fail** (module not found)

- [ ] **Step 3: Add `suppliers` table to `db/schema.ts`**

```typescript
export const suppliers = pgTable("suppliers", {
  id: serial("id").primaryKey(),
  organizationId: integer("organization_id").notNull().references(() => organizations.id),
  name: text("name").notNull(),
  contactEmail: text("contact_email"),
  contactPhone: text("contact_phone"),
  discountPercent: real("discount_percent").notNull().default(0),
  notes: text("notes"),
  createdAt: timestamp("created_at").notNull().defaultNow(),
});
```

- [ ] **Step 4: Implement `lib/data/suppliers.ts`** following
  `lib/data/external-contacts.ts`'s shape exactly (local
  `requireOwner(session)`, `listSuppliers` filtered by
  `organizationId`, `createSupplier`/`updateSupplier` trimming `name`
  and rejecting blank, `deleteSupplier` scoped by both `id` and
  `organizationId`). Cascade: delete the supplier's catalog items first
  (same delete-before-parent ordering `db/test-helpers.ts` already uses
  for `qaChecklistItems`/`qaChecklists`), inside one function.

- [ ] **Step 5: Run tests, verify they pass**

- [ ] **Step 6: Write failing tests for `lib/data/catalog.ts`**

```typescript
// lib/data/catalog.test.ts
it("creates a catalog item under a supplier owned by the caller's organization", async () => { ... });
it("rejects creating a catalog item under another organization's supplier", async () => { ... });
describe("effectivePrice", () => {
  it("returns the raw price when discountPercent is 0", () => {
    expect(effectivePrice(100, 0)).toBe(100);
  });
  it("applies the discount", () => {
    expect(effectivePrice(100, 10)).toBe(90);
  });
});
```

- [ ] **Step 7: Run tests, verify they fail**

- [ ] **Step 8: Add `supplierCatalogItems` table to `db/schema.ts`**

```typescript
export const supplierCatalogItems = pgTable("supplier_catalog_items", {
  id: serial("id").primaryKey(),
  organizationId: integer("organization_id").notNull().references(() => organizations.id),
  supplierId: integer("supplier_id").notNull().references(() => suppliers.id, { onDelete: "cascade" }),
  name: text("name").notNull(),
  sku: text("sku"),
  unit: text("unit"),
  unitPrice: real("unit_price").notNull(),
  importedAt: timestamp("imported_at").notNull().defaultNow(),
});
```

Also add `catalogItemId` to `quoteLineItems` and `materialRequests`:

```typescript
catalogItemId: integer("catalog_item_id").references(() => supplierCatalogItems.id, { onDelete: "set null" }),
```

- [ ] **Step 9: Implement `lib/data/catalog.ts`**: `listCatalogItemsForSupplier`
  (verify the supplier belongs to the caller's org before listing, throw
  "Not authorized" otherwise — same cross-org check style as
  `getProjectDetail`), `createCatalogItem` (verify supplier ownership the
  same way), `deleteCatalogItem`, and the pure `effectivePrice` function
  (no session needed — it's pure arithmetic).

- [ ] **Step 10: Run tests, verify they pass**

- [ ] **Step 11: Add the two new tables to `db/test-helpers.ts`'s imports
  and `deleteTestProject`/cleanup helpers** so tests can create and tear
  down suppliers/catalog items without leaking rows. Order: catalog items
  before suppliers (FK direction), same as the `qaChecklistItems`-before-
  `qaChecklists` pattern already in the file.

- [ ] **Step 12: Run `npm run db:generate`, review the generated SQL,
  run `npm run db:migrate`** (confirm `DATABASE_URL` host first, per
  `CLAUDE.md`)

- [ ] **Step 13: Run full test suite, verify all green**

- [ ] **Step 14: Commit**

```bash
git add db/schema.ts db/test-helpers.ts lib/data/suppliers.ts lib/data/suppliers.test.ts lib/data/catalog.ts lib/data/catalog.test.ts drizzle/
git commit -m "feat: add suppliers and catalog-item schema with owner CRUD"
```

---

## Task 2: CSV import for a supplier's catalog

**Files:**
- Create: `lib/data/catalog-import.ts`
- Create: `lib/data/catalog-import.test.ts`

**Interfaces:**
- Consumes: `createCatalogItem(session, data)` from Task 1.
- Produces: `parseCatalogCsv(csvText: string): ParsedCatalogRow[]` where
  `ParsedCatalogRow = { name: string; sku?: string; unit?: string;
  unitPrice: number | null }` (header set: `name,sku,unit,unitPrice`;
  `unitPrice` is `null`, not `0`, when the cell is blank or non-numeric —
  the caller reports that as a row failure rather than importing a
  phantom free item); `bulkImportCatalogItems(session, supplierId,
  rows: ParsedCatalogRow[]): Promise<{ created: number; failures: {
  row: number; reason: string }[] }>`.

- [ ] **Step 1: Write failing tests**

```typescript
it("parses a CSV with name, sku, unit, and unitPrice columns", () => { ... });
it("returns null unitPrice for a blank or non-numeric cell", () => { ... });
it("imports valid rows and reports failures for invalid ones without aborting", async () => {
  const rows = [
    { name: "Skrue 4x40", sku: "SK440", unit: "stk", unitPrice: 0.5 },
    { name: "", sku: "", unit: "", unitPrice: null },
    { name: "Søm 3x80", sku: "SM380", unit: "stk", unitPrice: null },
  ];
  const result = await bulkImportCatalogItems(ownerSession, supplier.id, rows);
  expect(result.created).toBe(1);
  expect(result.failures).toEqual([
    { row: 2, reason: "Navn er påkrævet" },
    { row: 3, reason: "Pris er påkrævet og skal være et tal" },
  ]);
});
```

- [ ] **Step 2: Run tests, verify they fail**

- [ ] **Step 3: Implement `parseCatalogCsv`** following
  `parseInquiryCsv`'s exact structure (`XLSX.read`/`sheet_to_json` with
  `defval: ""`), parsing `unitPrice` with `Number(...)`, returning `null`
  when the result is `NaN` or the trimmed cell is empty.

- [ ] **Step 4: Implement `bulkImportCatalogItems`** following
  `bulkImportInquiries`'s loop-with-per-row-try/catch structure exactly,
  validating `name` truthy and `unitPrice` non-null before calling
  `createCatalogItem`.

- [ ] **Step 5: Run tests, verify they pass**

- [ ] **Step 6: Commit**

```bash
git add lib/data/catalog-import.ts lib/data/catalog-import.test.ts
git commit -m "feat: add CSV import for a supplier's catalog"
```

---

## Task 3: Best-price-across-suppliers lookup

**Files:**
- Modify: `lib/data/catalog.ts`
- Modify: `lib/data/catalog.test.ts`

**Interfaces:**
- Consumes: `effectivePrice` (Task 1).
- Produces: `findBestPriceAcrossSuppliers(session, searchName: string):
  Promise<{ supplierId: number; supplierName: string; catalogItemId:
  number; itemName: string; rawPrice: number; effectivePrice: number }[]>`
  — every catalog item across the caller's organization's suppliers whose
  `name`, normalized (`.trim().toLowerCase()`), equals the normalized
  `searchName`, sorted ascending by `effectivePrice`.

- [ ] **Step 1: Write failing tests**

```typescript
it("surfaces the lowest effective price across suppliers for a matching name", async () => {
  // supplier A: "Spunset 95mm" at 100kr, 0% discount -> 100
  // supplier B: " spunset 95mm " at 120kr, 20% discount -> 96
  const results = await findBestPriceAcrossSuppliers(ownerSession, "Spunset 95mm");
  expect(results[0].supplierName).toBe("Supplier B");
  expect(results[0].effectivePrice).toBe(96);
});
it("does not match items with a different name", async () => { ... });
it("rejects a non-owner session", async () => { ... });
```

- [ ] **Step 2: Run tests, verify they fail**

- [ ] **Step 3: Implement `findBestPriceAcrossSuppliers`**: join
  `supplierCatalogItems` to `suppliers`, filter by the caller's
  `organizationId` and by SQL `lower(trim(name)) = lower(trim($1))`,
  compute `effectivePrice` in application code after fetching (small
  result sets — no need to push the discount arithmetic into SQL), sort
  ascending.

- [ ] **Step 4: Run tests, verify they pass**

- [ ] **Step 5: Commit**

```bash
git add lib/data/catalog.ts lib/data/catalog.test.ts
git commit -m "feat: add best-price-across-suppliers lookup"
```

---

## Task 4: Purchase orders — schema and lifecycle

**Files:**
- Modify: `db/schema.ts` (add `purchaseOrderStatusEnum`, `purchaseOrders`,
  `purchaseOrderLineItems`)
- Modify: `db/test-helpers.ts`
- Create: `lib/data/purchase-orders.ts`
- Create: `lib/data/purchase-orders.test.ts`
- Modify: `lib/data/suppliers.ts` (make `deleteSupplier` reject a
  supplier that has any purchase orders, rather than letting a raw FK
  violation surface — `purchaseOrders.supplierId` has no `onDelete`,
  i.e. `NO ACTION`/restrict, so without this check the DB throws an
  unhandled constraint error instead of a clear Danish message)
- Modify: `lib/data/suppliers.test.ts`

**Interfaces:**
- Consumes: `Supplier`/`CatalogItem` types (Task 1).
- Produces: `PurchaseOrder` type, `PurchaseOrderLineItem` type;
  `createPurchaseOrder(session, data: { supplierId: number; projectId?:
  number; lineItems: { catalogItemId?: number; description: string;
  quantity: number; unitPrice: number }[] })` (computes and stores
  `lineTotal = quantity * unitPrice` per line); `listPurchaseOrders
  (session, filter?: { projectId?: number })`; `getPurchaseOrder(session,
  id)`; `advancePurchaseOrderStatus(session, id, toStatus:
  "sent"|"confirmed"|"received")` (rejects an out-of-order transition,
  e.g. `draft` → `received` directly, with a clear Danish error message;
  sets the matching timestamp column); `deletePurchaseOrder(session, id)`
  (only while `status === "draft"`, otherwise throws).

- [ ] **Step 1: Write failing tests**

```typescript
it("creates a purchase order with line totals computed from quantity and unitPrice", async () => { ... });
it("advances draft -> sent -> confirmed -> received in order", async () => { ... });
it("rejects skipping a status (draft -> confirmed)", async () => { ... });
it("rejects deleting a non-draft purchase order", async () => { ... });
it("rejects a non-owner session for every function", async () => { ... });
```

Also add to `lib/data/suppliers.test.ts`:

```typescript
it("rejects deleting a supplier that has a purchase order", async () => {
  // create supplier, create a purchase order for it, then:
  await expect(deleteSupplier(ownerSession, supplier.id)).rejects.toThrow(
    "Kan ikke slette en leverandør med indkøbsordrer"
  );
});
```

- [ ] **Step 2: Run tests, verify they fail**

- [ ] **Step 3: Add schema**

```typescript
export const purchaseOrderStatusEnum = pgEnum("purchase_order_status", ["draft", "sent", "confirmed", "received"]);

export const purchaseOrders = pgTable("purchase_orders", {
  id: serial("id").primaryKey(),
  organizationId: integer("organization_id").notNull().references(() => organizations.id),
  projectId: integer("project_id").references(() => projects.id, { onDelete: "set null" }),
  supplierId: integer("supplier_id").notNull().references(() => suppliers.id),
  status: purchaseOrderStatusEnum("status").notNull().default("draft"),
  createdAt: timestamp("created_at").notNull().defaultNow(),
  sentAt: timestamp("sent_at"),
  confirmedAt: timestamp("confirmed_at"),
  receivedAt: timestamp("received_at"),
});

export const purchaseOrderLineItems = pgTable("purchase_order_line_items", {
  id: serial("id").primaryKey(),
  purchaseOrderId: integer("purchase_order_id").notNull().references(() => purchaseOrders.id, { onDelete: "cascade" }),
  catalogItemId: integer("catalog_item_id").references(() => supplierCatalogItems.id, { onDelete: "set null" }),
  description: text("description").notNull(),
  quantity: real("quantity").notNull(),
  unitPrice: real("unit_price").notNull(),
  lineTotal: real("line_total").notNull(),
});
```

- [ ] **Step 4: Implement `lib/data/purchase-orders.ts`**. The status
  order is `["draft", "sent", "confirmed", "received"]`; `advance...`
  checks `toStatus` is exactly one step past the current status's index,
  else throws `"Kan ikke springe status over"`.

- [ ] **Step 5: Modify `deleteSupplier` in `lib/data/suppliers.ts`** to
  check for any existing purchase orders for that supplier first and
  throw `"Kan ikke slette en leverandør med indkøbsordrer"` before
  attempting the delete.

- [ ] **Step 6: Run tests, verify they pass**

- [ ] **Step 7: Add the two new tables to `db/test-helpers.ts`** (line
  items before orders, FK direction)

- [ ] **Step 8: `npm run db:generate` + review + `npm run db:migrate`**
  (confirm DB host first)

- [ ] **Step 9: Run full test suite, verify green**

- [ ] **Step 10: Commit**

```bash
git add db/schema.ts db/test-helpers.ts lib/data/purchase-orders.ts lib/data/purchase-orders.test.ts lib/data/suppliers.ts lib/data/suppliers.test.ts drizzle/
git commit -m "feat: add purchase order schema and status lifecycle"
```

---

## Task 5: Auto-draft a purchase order from a project's material requests

**Files:**
- Modify: `lib/data/purchase-orders.ts`
- Modify: `lib/data/purchase-orders.test.ts`
- Modify: `lib/data/materials.ts` (add `catalogItemId` support: a new
  `setMaterialRequestCatalogItem(session, requestId, catalogItemId)`
  owner-only function; the existing request/approve/reject/fulfill
  functions and their authorization are untouched)
- Modify: `lib/data/materials.test.ts`

**Interfaces:**
- Consumes: `findBestPriceAcrossSuppliers` (Task 3), `createPurchaseOrder`
  (Task 4), `listMaterialRequests` (existing, from `lib/data/materials.ts`).
- Produces: `autoDraftPurchaseOrders(session, projectId: number):
  Promise<{ ordersCreated: PurchaseOrder[]; unmatched: { requestId:
  number; item: string }[] }>` — for every `approved` material request on
  the project with no existing `fulfilled`/decided-away status, looks up
  `findBestPriceAcrossSuppliers` by the request's `item` text; requests
  that resolve to a supplier are grouped by that supplier into one draft
  PO per supplier (quantity taken from the request's free-text
  `quantity` field passed through as the line description, since it is
  not itself numeric — store the request's quantity string appended to
  the description, and use `quantity: 1` with `unitPrice` equal to the
  matched effective price, since the request's quantity is not reliably
  a parseable number); requests with no match are returned in
  `unmatched`, not dropped silently.

- [ ] **Step 1: Write failing tests**

```typescript
it("auto-drafts one purchase order per best-price supplier from approved requests", async () => { ... });
it("returns unmatched requests without creating an order for them", async () => { ... });
it("ignores pending and rejected requests", async () => { ... });
```

- [ ] **Step 2: Run tests, verify they fail**

- [ ] **Step 3: Implement `autoDraftPurchaseOrders`**

- [ ] **Step 4: Implement `setMaterialRequestCatalogItem` in
  `lib/data/materials.ts`**, following the file's existing
  `requireOwner`/scoping pattern for its other mutations.

- [ ] **Step 5: Run tests, verify they pass**

- [ ] **Step 6: Run full test suite, verify green**

- [ ] **Step 7: Commit**

```bash
git add lib/data/purchase-orders.ts lib/data/purchase-orders.test.ts lib/data/materials.ts lib/data/materials.test.ts
git commit -m "feat: auto-draft purchase orders from approved material requests"
```

---

## Task 6: Owner UI — Leverandører and Katalog tabs

**Files:**
- Create: `components/materials/materials-navigator.tsx`
- Create: `components/materials/materials-navigator.test.tsx`
- Create: `components/materials/supplier-list.tsx`
- Create: `components/materials/supplier-form-dialog.tsx`
- Create: `components/materials/catalog-import-dialog.tsx`
- Create: `components/materials/catalog-browser.tsx`
- Modify: `app/(owner)/materialer/page.tsx` (wrap the existing stat
  cards + `MaterialRequestsTable` as the "Anmodninger" section inside the
  new navigator, rather than replacing them)
- Create: `app/(owner)/materialer/actions.ts` (new server actions:
  `createSupplierAction`, `updateSupplierAction`, `deleteSupplierAction`,
  `importCatalogAction`, `deleteCatalogItemAction`)
- Create: `app/(owner)/materialer/actions.test.ts`

**Interfaces:**
- Consumes: everything from Tasks 1-3.

- [ ] **Step 1: Write failing tests for the new server actions**
  (mirroring `app/(owner)/henvendelser/actions.test.ts`'s shape for
  create/delete actions with `FormData`)

- [ ] **Step 2: Run tests, verify they fail**

- [ ] **Step 3: Implement the server actions** in
  `app/(owner)/materialer/actions.ts`, each calling its matching
  `lib/data` function and `revalidatePath("/materialer")`.

- [ ] **Step 4: Run tests, verify they pass**

- [ ] **Step 5: Write a failing test for `MaterialsNavigator`**
  (mirroring `settings-navigator.test.tsx`'s shape: default section,
  click-to-switch section)

- [ ] **Step 6: Run test, verify it fails**

- [ ] **Step 7: Implement `MaterialsNavigator`** following
  `SettingsNavigator`'s exact tab-pill pattern (`useLayoutEffect`-measured
  active pill, `SECTIONS` array), with sections `anmodninger` (renders
  the existing stats + table, passed through as children/props),
  `leverandorer` (renders `SupplierList`), `katalog` (renders
  `CatalogBrowser`, which lets the owner pick a supplier and either view
  its items or open `CatalogImportDialog`).

- [ ] **Step 8: Implement `SupplierList`, `SupplierFormDialog`,
  `CatalogImportDialog`, `CatalogBrowser`** as plain client components
  using existing primitives (`Card`, `Dialog`/`Toast` patterns already
  used by `ExternalContactsPanel`/`RolesPanel` — read one of those two
  for the exact dialog/toast wiring convention before writing these).

- [ ] **Step 9: Update `app/(owner)/materialer/page.tsx`** to render
  `MaterialsNavigator`, passing `suppliers` (via `listSuppliers`) as a
  prop alongside the existing `requests`/`stats`.

- [ ] **Step 10: Run tests, verify they pass**

- [ ] **Step 11: Run full test suite, verify green; `npx tsc --noEmit`
  clean**

- [ ] **Step 12: Commit**

```bash
git add components/materials/ "app/(owner)/materialer/"
git commit -m "feat: add supplier and catalog management UI to Materialer"
```

---

## Task 7: Purchase orders UI and quote-editor catalog linking

**Files:**
- Create: `components/materials/purchase-order-list.tsx`
- Create: `components/materials/purchase-order-detail.tsx`
- Modify: `components/materials/materials-navigator.tsx` (add
  `indkobsordrer` section)
- Modify: `app/(owner)/materialer/actions.ts` (add
  `autoDraftPurchaseOrdersAction`, `advancePurchaseOrderStatusAction`)
- Modify: `app/(owner)/materialer/actions.test.ts`
- Modify: `components/quotes/quote-editor.tsx` (add an optional "Vælg fra
  katalog" control per line item)
- Modify: `components/quotes/quote-editor.test.tsx`
- Create: `app/(owner)/tilbud/catalog-search-actions.ts` (a thin
  `searchCatalogAction(query: string)` wrapping
  `findBestPriceAcrossSuppliers`, scoped owner-only via
  `requireOwnerSession`)

**Interfaces:**
- Consumes: everything from Tasks 1-6.

- [ ] **Step 1: Write failing tests for the two new server actions**

- [ ] **Step 2: Run tests, verify they fail**

- [ ] **Step 3: Implement `autoDraftPurchaseOrdersAction`,
  `advancePurchaseOrderStatusAction`, `searchCatalogAction`**

- [ ] **Step 4: Run tests, verify they pass**

- [ ] **Step 5: Implement `PurchaseOrderList`/`PurchaseOrderDetail`** —
  list grouped by status, detail view showing line items/total and a
  single "Fremad" button that calls `advancePurchaseOrderStatusAction`
  with the next status in sequence (disabled once `received`).

- [ ] **Step 6: Write a failing test for the quote-editor catalog
  control**: selecting a catalog search result fills the line's
  description and unit price and sets `catalogItemId` on save.

- [ ] **Step 7: Run test, verify it fails**

- [ ] **Step 8: Implement the "Vælg fra katalog" control** in
  `quote-editor.tsx`: a small inline search box per line item that calls
  `searchCatalogAction`, lists results with supplier name and effective
  price, and on pick sets the line's description/price/`catalogItemId`.

- [ ] **Step 9: Run tests, verify they pass**

- [ ] **Step 10: Run full test suite, verify green; `npx tsc --noEmit`
  clean**

- [ ] **Step 11: Commit**

```bash
git add components/materials/ components/quotes/ "app/(owner)/materialer/" "app/(owner)/tilbud/"
git commit -m "feat: add purchase order UI and catalog linking in the quote editor"
```
