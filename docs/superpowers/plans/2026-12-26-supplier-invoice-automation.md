# Supplier-Invoice AP Automation (Phase G) Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Let the owner upload a supplier invoice PDF, have it extracted
by Claude's document API, auto-matched to a project/purchase order,
reconciled against that order's total, checked for duplicates, and
reviewed (individually or in batch) before becoming a permanent record.

**Architecture:** Two new tables (`supplierInvoices`,
`supplierInvoiceLineItems`), an AI extraction module following
`lib/ai/qa-checklist-draft.ts`'s shape but sending a PDF document block,
a matching/reconciliation/duplicate-detection pipeline in
`lib/data/supplier-invoices.ts`, and a new "Fakturaer" tab on
`/materialer`.

**Tech Stack:** Next.js 15 Server Components + Server Actions, Drizzle
ORM, `@anthropic-ai/sdk` (already a dependency), `@vercel/blob` (already
used by `project-documents`), Vitest.

**Spec:** `docs/superpowers/specs/2026-12-26-supplier-invoice-automation-design.md`

## Global Constraints

- All new tables carry `organizationId` (denormalized) per `CLAUDE.md`'s
  session-first rule.
- Everything in `lib/data/supplier-invoices.ts` is owner-only via a local,
  duplicated `requireOwner(session)` — never imported from another file.
- Never fabricate an extracted value. A field the model couldn't read
  stays `null`; the invoice is still created (with `extractionFailed:
  true`) so the owner can fill it in by hand, not silently dropped.
- The mismatch tolerance is a fixed rule: `abs(extractedTotal -
  matchedPO.total) > max(10, matchedPO.total * 0.01)`. Not configurable
  in this phase.
- Duplicate detection only runs when both the new invoice and an existing
  one have a non-null `invoiceNumber` for the same `supplierId`.
- All user-facing copy is Danish. Code, comments, identifiers stay
  English.
- `ANTHROPIC_API_KEY` is the same env var Phase B/E already use — reuse
  `lib/ai/qa-checklist-draft.ts`'s `getClient()`/not-configured-error
  shape rather than inventing a second convention.

## Review Focus

- A PDF the model can't parse as a readable invoice at all (e.g. a random
  photo) must result in a reviewable row with `extractionFailed: true`
  and every extracted field `null` — never a thrown error that loses the
  upload, and never a fabricated guess at the total.
- Two invoices from the same supplier with the same invoice number must
  be flagged as a duplicate pair; two invoices with the same supplier but
  different invoice numbers, or the same invoice number but different
  suppliers, must not be flagged.
- An extracted total that matches a purchase order's total exactly must
  not be flagged as a mismatch (boundary: the tolerance check is a strict
  `>`, not `>=`, so an exact match or a difference of precisely 10 kr /
  1% is not a false-positive flag).
- Approving an invoice with no matched project/purchase order (the
  owner's own hand-picked match from the review UI) must still succeed —
  matching is a convenience, not a requirement for approval.
- Rejecting an invoice must be reversible-by-re-review (status returns to
  the queue in a `rejected` state the owner can still see and act on
  later, e.g. re-upload or manually match), not a hard delete that loses
  the uploaded PDF and extracted data.

---

## Task 1: Schema and extraction-free CRUD

**Files:**
- Modify: `db/schema.ts` (add `supplierInvoiceStatusEnum`,
  `supplierInvoices`, `supplierInvoiceLineItems`)
- Modify: `db/test-helpers.ts`
- Create: `lib/data/supplier-invoices.ts`
- Create: `lib/data/supplier-invoices.test.ts`

**Interfaces:**
- Produces: `SupplierInvoice`/`SupplierInvoiceLineItem` types;
  `createSupplierInvoice(session, data: { blobUrl: string; filename:
  string })` (creates a bare row with every extracted field null,
  `status: "pending_review"` — extraction is a separate step, Task 2);
  `listSupplierInvoices(session, filter?: { status?: "pending_review" |
  "approved" | "rejected" })`; `getSupplierInvoice(session, id)` (with its
  line items); `updateSupplierInvoiceFields(session, id, data: {
  supplierId?: number | null; projectId?: number | null;
  purchaseOrderId?: number | null; invoiceNumber?: string | null;
  invoiceDate?: string | null; lineItems?: { description: string;
  quantity: number; unitPrice: number }[] })` (owner's manual
  corrections before approval — replaces the full line-item set when
  `lineItems` is given, recomputing `extractedTotal` as their sum);
  `approveSupplierInvoice(session, id)` (sets `status: "approved"`,
  `reviewedBy`, `reviewedAt` — only from `pending_review`);
  `rejectSupplierInvoice(session, id)` (sets `status: "rejected"`,
  `reviewedBy`, `reviewedAt` — only from `pending_review`).

- [ ] **Step 1: Write failing tests**

```typescript
it("creates a bare supplier invoice row pending extraction", async () => { ... });
it("lists invoices filtered by status", async () => { ... });
it("updates manual fields and recomputes extractedTotal from the given line items", async () => { ... });
it("approves a pending invoice with no matched project or purchase order, setting reviewedBy/reviewedAt", async () => {
  // createSupplierInvoice's row has projectId/purchaseOrderId null by default -
  // approving must not require a match, only a pending_review status.
});
it("rejects a pending invoice without deleting its row or blobUrl", async () => {
  // after rejectSupplierInvoice, the row must still appear in
  // listSupplierInvoices({ status: "rejected" }) with blobUrl intact -
  // rejecting is a status change, never a delete.
});
it("rejects approving an already-approved invoice", async () => { ... });
it("rejects a non-owner session for every function", async () => { ... });
```

- [ ] **Step 2: Run tests, verify they fail**

- [ ] **Step 3: Add schema**

```typescript
export const supplierInvoiceStatusEnum = pgEnum("supplier_invoice_status", ["pending_review", "approved", "rejected"]);

export const supplierInvoices = pgTable("supplier_invoices", {
  id: serial("id").primaryKey(),
  organizationId: integer("organization_id").notNull().references(() => organizations.id),
  supplierId: integer("supplier_id").references(() => suppliers.id),
  projectId: integer("project_id").references(() => projects.id, { onDelete: "set null" }),
  purchaseOrderId: integer("purchase_order_id").references(() => purchaseOrders.id, { onDelete: "set null" }),
  blobUrl: text("blob_url").notNull(),
  filename: text("filename").notNull(),
  invoiceNumber: text("invoice_number"),
  invoiceDate: date("invoice_date"),
  extractedTotal: real("extracted_total"),
  status: supplierInvoiceStatusEnum("status").notNull().default("pending_review"),
  mismatchFlag: boolean("mismatch_flag").notNull().default(false),
  duplicateOfId: integer("duplicate_of_id").references((): AnyPgColumn => supplierInvoices.id),
  extractionFailed: boolean("extraction_failed").notNull().default(false),
  reviewedBy: integer("reviewed_by").references(() => users.id, { onDelete: "set null" }),
  reviewedAt: timestamp("reviewed_at"),
  createdAt: timestamp("created_at").notNull().defaultNow(),
});

export const supplierInvoiceLineItems = pgTable("supplier_invoice_line_items", {
  id: serial("id").primaryKey(),
  supplierInvoiceId: integer("supplier_invoice_id").notNull().references(() => supplierInvoices.id, { onDelete: "cascade" }),
  description: text("description").notNull(),
  quantity: real("quantity").notNull(),
  unitPrice: real("unit_price").notNull(),
  lineTotal: real("line_total").notNull(),
});
```

(Use the same `AnyPgColumn`-typed self-reference style `materialRequests
.convertedQuoteId`/`projectPhotos.pairedPhotoId` already use for a
nullable self/forward reference — check `db/schema.ts` for the exact
import if not already in scope.)

- [ ] **Step 4: Implement `lib/data/supplier-invoices.ts`**, following
  `lib/data/purchase-orders.ts`'s shape for status-gated updates
  (`approveSupplierInvoice`/`rejectSupplierInvoice` check `status =
  'pending_review'` in the `WHERE` clause, same exactly-once-transition
  pattern `advancePurchaseOrderStatus` uses).

- [ ] **Step 5: Run tests, verify they pass**

- [ ] **Step 6: Add the two new tables to `db/test-helpers.ts`** (line
  items before invoices, FK direction)

- [ ] **Step 7: `npm run db:generate` + review + `npm run db:migrate`**
  (confirm DB host first)

- [ ] **Step 8: Run full test suite, verify green**

- [ ] **Step 9: Commit**

```bash
git add db/schema.ts db/test-helpers.ts lib/data/supplier-invoices.ts lib/data/supplier-invoices.test.ts drizzle/
git commit -m "feat: add supplier invoice schema and review-queue CRUD"
```

---

## Task 2: AI extraction from an uploaded PDF

**Files:**
- Create: `lib/ai/invoice-extraction.ts`
- Create: `lib/ai/invoice-extraction.test.ts`

**Interfaces:**
- Produces: `INVOICE_EXTRACTION_NOT_CONFIGURED` (exported error-message
  constant, mirroring `QA_CHECKLIST_DRAFT_NOT_CONFIGURED`);
  `extractInvoiceFromPdf(pdfBase64: string): Promise<{ supplierName:
  string | null; invoiceNumber: string | null; invoiceDate: string | null;
  total: number | null; lineItems: { description: string; quantity:
  number; unitPrice: number }[]; extractionFailed: boolean }>` — never
  throws on a parse failure (that's what `extractionFailed: true` is
  for); only throws `INVOICE_EXTRACTION_NOT_CONFIGURED` when
  `ANTHROPIC_API_KEY` is unset, same as `qa-checklist-draft.ts`'s
  `getClient()`.

- [ ] **Step 1: Write failing tests**

```typescript
it("throws INVOICE_EXTRACTION_NOT_CONFIGURED when ANTHROPIC_API_KEY is unset", async () => { ... });
it("returns extractionFailed: true with all-null fields when the model's response doesn't parse", async () => {
  // stub the Anthropic client to return invalid JSON on both attempts
});
it("returns the parsed fields when the model responds with valid JSON", async () => {
  // stub the client to return a valid extraction payload
});
```

- [ ] **Step 2: Run tests, verify they fail**

- [ ] **Step 3: Implement `extractInvoiceFromPdf`**: build a message with
  one content block `{ type: "document", source: { type: "base64",
  media_type: "application/pdf", data: pdfBase64 } }` followed by a text
  block instructing the model (in Danish, matching
  `qa-checklist-draft.ts`'s prompt-writing style) to respond with JSON
  matching the zod schema `z.object({ supplierName: z.string().nullable(),
  invoiceNumber: z.string().nullable(), invoiceDate: z.string().nullable(),
  total: z.number().nullable(), lineItems: z.array(z.object({
  description: z.string(), quantity: z.number(), unitPrice: z.number()
  })) })`. Retry once on parse/validation failure (same loop shape as
  `requestDraftItems`); on the second failure, return `{ ...allNulls,
  lineItems: [], extractionFailed: true }` instead of throwing.

- [ ] **Step 4: Run tests, verify they pass**

- [ ] **Step 5: Commit**

```bash
git add lib/ai/invoice-extraction.ts lib/ai/invoice-extraction.test.ts
git commit -m "feat: add AI invoice extraction from an uploaded PDF"
```

---

## Task 3: Matching, reconciliation, and duplicate detection

**Files:**
- Modify: `lib/data/supplier-invoices.ts`
- Modify: `lib/data/supplier-invoices.test.ts`

**Interfaces:**
- Consumes: `extractInvoiceFromPdf` (Task 2), `createSupplierInvoice`
  (Task 1, used internally to create the bare row before extraction
  runs), `findBestPriceAcrossSuppliers`-style normalized-name matching
  convention (Task 1's own file, not an import from `catalog.ts` —
  suppliers are matched directly here, not via catalog items).
- Produces: `processUploadedInvoice(session, data: { blobUrl: string;
  filename: string; pdfBase64: string }): Promise<SupplierInvoice>` — the
  single entry point the upload UI calls: creates the bare row (Task 1's
  `createSupplierInvoice`), runs extraction, matches
  supplier/project/purchaseOrder per the design doc's 3-step algorithm,
  computes `mismatchFlag` against a matched PO's total, checks for a
  duplicate (same `supplierId` + non-null `invoiceNumber` among existing
  `pending_review`/`approved` invoices) setting `duplicateOfId`, and
  persists every extracted/derived field onto the row in one update.

- [ ] **Step 1: Write failing tests**

```typescript
it("matches a PO by explicit reference number found in the extracted text", async () => { ... });
it("falls back to matching the supplier's single open purchase order", async () => { ... });
it("leaves supplierId/projectId/purchaseOrderId null when no match is found", async () => { ... });
it("flags a mismatch when the extracted total differs from the matched PO's total by more than 10kr/1%", async () => { ... });
it("does not flag a mismatch when the extracted total exactly matches the matched PO's total", async () => { ... });
it("flags a duplicate when the same supplier + invoice number already exists", async () => { ... });
it("does not flag a duplicate when the invoice number could not be extracted", async () => { ... });
it("creates a reviewable row with extractionFailed true when extraction fails, without throwing", async () => { ... });
```

(Stub `extractInvoiceFromPdf` per-test via `vi.mock("@/lib/ai/invoice-extraction")`
rather than calling the real Anthropic API.)

- [ ] **Step 2: Run tests, verify they fail**

- [ ] **Step 3: Implement `processUploadedInvoice`** per the design
  doc's matching algorithm and the tolerance rule in Global Constraints.

- [ ] **Step 4: Run tests, verify they pass**

- [ ] **Step 5: Run full test suite, verify green**

- [ ] **Step 6: Commit**

```bash
git add lib/data/supplier-invoices.ts lib/data/supplier-invoices.test.ts
git commit -m "feat: add invoice matching, reconciliation, and duplicate detection"
```

---

## Task 4: Review-queue UI and server actions

**Files:**
- Create: `app/(owner)/materialer/invoice-actions.ts`
- Create: `app/(owner)/materialer/invoice-actions.test.ts`
- Create: `components/materials/invoice-upload-dialog.tsx`
- Create: `components/materials/invoice-review-queue.tsx`
- Create: `components/materials/invoice-detail-dialog.tsx`
- Modify: `components/materials/materials-navigator.tsx` (add
  `fakturaer` section)

**Interfaces:**
- Consumes: everything from Tasks 1-3; the client-side Blob upload
  pattern already used wherever `project-documents` uploads a file (read
  that component for the exact `@vercel/blob`
  `upload(...)`/`handleUploadUrl` call shape before writing
  `invoice-upload-dialog.tsx`).

- [ ] **Step 1: Write failing tests for the new server actions**
  (`uploadSupplierInvoiceAction(blobUrl, filename, pdfBase64)` — calls
  `processUploadedInvoice` (Task 3) directly, not `createSupplierInvoice`,
  since extraction/matching/reconciliation must run as part of this
  action; `updateSupplierInvoiceFieldsAction`, `approveSupplierInvoiceAction`,
  `rejectSupplierInvoiceAction`, `batchApproveSupplierInvoicesAction(ids:
  number[])` — approves each id via `approveSupplierInvoice`, collecting
  per-id failures rather than aborting the batch on the first error, same
  shape as `bulkImportInquiries`/`bulkImportCatalogItems`)

- [ ] **Step 2: Run tests, verify they fail**

- [ ] **Step 3: Implement the server actions**, each calling its matching
  `lib/data` function and `revalidatePath("/materialer")`.

- [ ] **Step 4: Run tests, verify they pass**

- [ ] **Step 5: Implement `InvoiceUploadDialog`** (client-side Blob
  upload, then calls `uploadSupplierInvoiceAction` with the resulting
  `blobUrl` plus a base64-encoded copy of the same file for extraction).

- [ ] **Step 6: Implement `InvoiceReviewQueue`** (list grouped by status
  with mismatch/duplicate/extraction-failed badges, checkbox selection,
  a "Godkend valgte" batch button) and `InvoiceDetailDialog` (editable
  fields + line items, approve/reject buttons).

- [ ] **Step 7: Add the `fakturaer` section to `MaterialsNavigator`**

- [ ] **Step 8: Run full test suite, verify green; `npx tsc --noEmit`
  clean**

- [ ] **Step 9: Commit**

```bash
git add "app/(owner)/materialer/" components/materials/
git commit -m "feat: add supplier invoice review-queue UI"
```
