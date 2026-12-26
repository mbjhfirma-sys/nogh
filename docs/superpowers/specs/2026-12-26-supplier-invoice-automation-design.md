# Supplier-Invoice AP Automation — Design

**Phase G of the platform feature roadmap**
(`docs/superpowers/specs/2026-12-26-platform-feature-roadmap-design.md`)
**Depends on:** Phase F's `suppliers`/`supplierCatalogItems`/`purchaseOrders`
data model (merged into `main`).

## Current state (confirmed by reading the live code)

No invoice or expense concept exists anywhere — grepping `db/schema.ts` for
`invoice`/`expense` returns nothing. This phase is, as the roadmap says,
genuinely novel: there is nothing to extend, only new ground to build on
top of Phase F's suppliers/purchase-orders.

## Scope correction against the roadmap's own wording

The roadmap names "a dedicated inbound invoice email address per org" as
part of this phase. That requires provisioning a real inbound-email
service (e.g. an inbound-parse webhook with a provider and a DNS record on
a domain this project doesn't own yet) — the same category of external
setup `CLAUDE.md` already documents as "not currently configured in this
environment" for `BLOB_READ_WRITE_TOKEN`. Building it now would mean
either inventing a fake provider integration nobody can turn on, or
blocking this whole phase on infrastructure decisions outside this
session's reach. This design instead builds:

- **A manual PDF upload** (reusing the exact `@vercel/blob` client-upload
  pattern `lib/data/documents.ts`/`project-documents` already use) as the
  real, working ingestion path today.
- **The ingestion pipeline itself** (extract → match → reconcile →
  dedupe → review queue) built so that it is fed by a `blobUrl`, not by
  "however the PDF arrived" — so wiring in a real inbound-email webhook
  later is an additive second entry point into the same pipeline, not a
  redesign. This is called out explicitly as the deferred piece, not
  silently dropped.

## Goals

- Owner uploads a supplier invoice PDF; Claude's document/vision API
  (`@anthropic-ai/sdk`, already a dependency since Phase B) extracts
  supplier name, invoice number, invoice date, line items, and total.
- Auto-match the extracted invoice to the right project/purchase order:
  first by an explicit PO reference number appearing in the extracted
  text, falling back to supplier-name match against an open purchase
  order for that supplier.
- Totals reconciliation: flag when the extracted total differs from the
  matched purchase order's total by more than a fixed tolerance.
- Duplicate detection: flag an invoice whose supplier + extracted invoice
  number already exists, holding it for review rather than silently
  re-recording it.
- A review queue (single or batch approval) where the owner can correct
  any extracted field before approving; approving is the one point where
  a `supplierInvoices` row becomes a permanent record ("posts").

## Non-goals / anti-goals

- No live inbound-email ingestion (see scope correction above) — flagged,
  not silently dropped.
- No general-ledger/double-entry accounting. "Posting a cost" in this
  phase means only: the approved invoice becomes an immutable record
  linked to its supplier/project/purchase order. Turning that record into
  an actual accounting entry is Phase H's job.
- No OCR fallback for a non-PDF or unreadable scan. If the model's
  extraction doesn't parse as valid structured data after one retry
  (mirroring `qa-checklist-draft.ts`'s retry-once pattern), the invoice is
  held in the review queue with every field blank and a clear "kunne ikke
  læses automatisk" flag — the owner fills it in by hand rather than the
  system fabricating numbers. Never silently guess a total or line item.
- No duplicate detection when the invoice number itself couldn't be
  extracted — there's no reliable key to match on, so such an invoice is
  never auto-flagged as a duplicate (it still goes through the normal
  review queue; the owner can see and merge-by-eye if needed).

## Data model

New tables (organization-scoped, additive):

- `supplierInvoices`: `id`, `organizationId`, `supplierId` (FK, nullable
  until matched), `projectId` (FK, nullable), `purchaseOrderId` (FK,
  nullable), `blobUrl`, `filename`, `invoiceNumber` (nullable, extracted
  or owner-entered), `invoiceDate` (date, nullable), `extractedTotal`
  (real, nullable), `status` (enum: `pending_review` / `approved` /
  `rejected`), `mismatchFlag` (boolean, default false — total vs. matched
  PO beyond tolerance), `duplicateOfId` (self-referencing FK, nullable),
  `extractionFailed` (boolean, default false), `reviewedBy` (FK to users,
  nullable), `reviewedAt` (nullable), `createdAt`.
- `supplierInvoiceLineItems`: `id`, `supplierInvoiceId` (FK, cascade
  delete), `description`, `quantity` (real), `unitPrice` (real),
  `lineTotal` (real) — extracted, editable in the review queue before
  approval.

## Reconciliation tolerance

A mismatch is flagged when `abs(extractedTotal - matchedPO.total) >
max(10, matchedPO.total * 0.01)` — more than 10 kr or 1%, whichever is
larger. A fixed, simple, explainable rule; not configurable in this
phase (YAGNI — add a setting only if a real case shows the fixed
tolerance is wrong for this business).

## Matching algorithm

1. If the extracted text contains a number matching an existing
   `purchaseOrders.id` for the caller's organization (a plain
   `#<id>`-style reference the owner is expected to have written on their
   own PO, or the model finds verbatim in the supplier's invoice text),
   match directly to that PO (and its project/supplier).
2. Otherwise, match the extracted supplier name against `suppliers.name`
   (same normalized exact-match rule Phase F's `findBestPriceAcrossSuppliers`
   uses) and, if exactly one open (`sent` or `confirmed` status) purchase
   order exists for that supplier, match to it.
3. Otherwise, leave `supplierId`/`projectId`/`purchaseOrderId` null — the
   invoice sits in the review queue for the owner to match by hand. No
   guessing beyond rules 1-2.

## Authorization

Owner-only throughout, duplicated local `requireOwner(session)` per
`CLAUDE.md`'s convention, matching `lib/data/suppliers.ts`/
`lib/data/purchase-orders.ts`.

## UI

A new "Fakturaer" tab on `/materialer`'s navigator (alongside Phase F's
Leverandører/Katalog/Indkøbsordrer): an upload control, a review-queue
list (grouped by status, mismatch/duplicate/extraction-failed flags shown
as badges), and a detail view where the owner edits extracted fields and
approves or rejects — individually or via a batch "Godkend valgte" action
over a checkbox-selected set.

## Reused patterns

- AI extraction: `lib/ai/qa-checklist-draft.ts`'s lazy-client/
  not-configured-error/retry-once/zod-validated shape, adapted to send a
  `document` content block (base64 PDF) instead of a text prompt.
- File upload: `lib/data/documents.ts`'s `blobUrl` pattern.
- Owner-only CRUD: `lib/data/suppliers.ts`'s shape.
