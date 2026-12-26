# Materials: Supplier Price-Comparison Catalog — Design

**Phase F of the platform feature roadmap**
(`docs/superpowers/specs/2026-12-26-platform-feature-roadmap-design.md`)

## Current state (confirmed by reading the live code)

`materialRequests` (`db/schema.ts:514-527`) is a free-text request/approval
workflow only: a carpenter types an `item` name and `quantity` string, the
owner approves/rejects/fulfills. There is no supplier concept anywhere —
confirmed by grepping the whole codebase for `supplier`/`catalog`: the only
hits are an unrelated permission-key comment and a carpenter time-entry UI
type named `CatalogItem`. No pricing, no vendor, nothing structured. The
owner-facing `/materialer` page (`app/(owner)/materialer/page.tsx`) is a
single, untabbed view: stat cards + `MaterialRequestsTable`. This phase's
roadmap claim — "zero existing foundation" — is accurate, unlike Phase C
and D's roadmap sections, which were wrong when first drafted.

## Goals

- A multi-supplier catalog: each supplier's own price list, imported in
  bulk (CSV, same pattern as Phase C's inquiry import).
- A per-supplier negotiated discount, applied automatically to that
  supplier's listed prices when computing the effective price.
- Best-price-across-suppliers surfaced when the same material is carried
  by more than one supplier.
- A durable link from a quote line item (and a material request) back to
  the catalog item it was priced from.
- Purchase orders: draft → sent → confirmed → received, auto-draftable
  from a project's approved material requests, grouped by best-price
  supplier.

## Non-goals / anti-goals

- No canonical product taxonomy or barcode/SKU matching across suppliers.
  "Best price across suppliers" uses a simple normalized-name match
  (trimmed, lowercased) — good enough for a carpentry firm's own typed-in
  catalog, and cheap to refine later if it proves too blunt.
- No supplier-facing portal or API. A purchase order's "sent" status is
  set by the owner after they've emailed/called the supplier themselves —
  this phase does not build supplier-side acceptance, unlike quotes'
  customer-facing accept/reject flow.
- No automatic re-import/sync from a supplier's live price feed. Catalog
  data is refreshed by re-running the CSV import when the owner has an
  updated price list.
- No partial-receipt tracking on purchase orders (received is all-or-
  nothing). Partial delivery reconciliation is a real need but adds a
  second dimension (quantity-received-so-far per line) this phase can
  defer — flagged here as a known gap, not silently dropped.

## Approaches considered

**Discount location:** per-supplier (on the `suppliers` row) vs. per-
catalog-item. Chosen: per-supplier. A negotiated discount is a
relationship-level term with one supplier, not a property of any single
item they sell — matches how the roadmap phrases it ("per-supplier
negotiated discount") and avoids re-entering the same percentage on every
imported row.

**Best-price matching:** exact normalized-name match (chosen) vs. a fuzzy/
trigram match vs. a manual "these are the same item" linking UI. Exact
match is the cheapest to build and ship, is transparent to the owner (no
surprising mismatches), and degrades safely — worst case it just doesn't
group two suppliers' listings of the same item if they're named
differently, which is the same as today (no comparison at all).

**Purchase order auto-draft:** one PO per supplier (chosen) vs. a single
multi-supplier PO vendors would reject. Grouping by best-price supplier
means a project's pending material requests naturally split into one
draft PO per supplier that offers the best price for at least one
requested item.

## Data model

New tables (all organization-scoped, additive, `organizationId` denormalized
per `CLAUDE.md`'s session-first convention):

- `suppliers`: `id`, `organizationId`, `name`, `contactEmail`,
  `contactPhone`, `discountPercent` (real, default 0), `notes`, `createdAt`.
- `supplierCatalogItems`: `id`, `organizationId`, `supplierId` (FK, cascade
  delete), `name`, `sku` (supplier's own item code, nullable), `unit` (e.g.
  "stk", "m", "kg" — free text), `unitPrice` (real, the supplier's listed
  price before discount), `importedAt`.
- `purchaseOrders`: `id`, `organizationId`, `projectId` (FK, nullable — a
  stock order with no project is allowed), `supplierId` (FK), `status`
  (enum: `draft`/`sent`/`confirmed`/`received`), `createdAt`, `sentAt`,
  `confirmedAt`, `receivedAt`.
- `purchaseOrderLineItems`: `id`, `purchaseOrderId` (FK, cascade delete),
  `catalogItemId` (FK, nullable — a manually-typed line is still allowed),
  `description`, `quantity` (real), `unitPrice` (real, snapshotted at
  creation time so a later catalog price change doesn't retroactively
  change a sent order), `lineTotal` (real, computed and stored).

Modified tables:
- `quoteLineItems` gains `catalogItemId` (FK to `supplierCatalogItems`,
  nullable) — set when the owner picks a priced catalog item while editing
  a quote line, mirroring how `needsPricing`/`sectionName` were added in
  Phase B.
- `materialRequests` gains `catalogItemId` (FK, nullable) — set when the
  carpenter's free-text request is later matched to a real catalog item by
  the owner (not required at request time; the free-text flow is
  unchanged).

## Authorization

Suppliers, catalog items, and purchase orders are owner-only — this is
procurement/pricing data, with the same shape as `external-contacts.ts`'s
`requireOwner(session)` (duplicated locally, never imported, per
`CLAUDE.md`). Carpenters' existing material-request flow (`materials.ts`)
is untouched and keeps its current authorization — this phase only adds an
optional, owner-set `catalogItemId` to that existing table; it never
changes who can read or write a material request.

## UI

A new tab navigator on `/materialer` (client component, same pattern as
`SettingsNavigator`): **Anmodninger** (today's existing view, unchanged),
**Leverandører** (supplier list + create/edit/delete, discount field),
**Katalog** (per-supplier catalog browse + CSV import + best-price view
across suppliers for a searched item name), **Indkøbsordrer** (purchase
order list, detail view with line items and a status-advance control,
"Opret indkøbsordre" action that auto-drafts from a project's approved,
unfulfilled material requests).

The quote editor (`components/quotes/quote-editor.tsx`) gains an optional
"Vælg fra katalog" control on a line item that opens a catalog search and
fills in the description/unit price from the chosen (discount-applied)
catalog item, setting `catalogItemId`.

## Reused patterns

- CSV import: `parseInquiryCsv`/`bulkImportInquiries` pattern
  (`lib/data/customer-inquiries-import.ts`) → `parseCatalogCsv`/
  `bulkImportCatalogItems`, fixed header set `name,sku,unit,unitPrice`.
- Owner-only CRUD: `lib/data/external-contacts.ts`'s shape for
  `lib/data/suppliers.ts`.
- Versioned, status-tracked documents: quotes'
  `draft`/`sent`/... status-enum pattern for `purchaseOrders.status`
  (no token/public-link machinery needed here, since there's no
  supplier-facing accept/reject step).
