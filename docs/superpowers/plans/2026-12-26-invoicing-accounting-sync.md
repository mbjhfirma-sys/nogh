# Invoicing & Accounting Sync (Phase H) Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Let the owner generate a customer-facing invoice from an
accepted quote or directly from a project's logged hours/materials,
send it (PDF + email + a public token link), track paid/outstanding/
overdue status on a dashboard, and trigger (or eventually auto-trigger)
aging reminders — with an external-ID placeholder for a future real
accounting sync and a manual "mark as paid" standing in for a future
real payment integration.

**Architecture:** Two new tables (`invoices`, `invoiceLineItems`) plus
two new nullable `organizations` columns
(`defaultHourlyBillingRate`/`defaultMaterialMarkupPercent`); two
generation entry points (`generateInvoiceFromQuote`,
`generateInvoiceFromProject`) in `lib/data/invoices.ts`; a PDF module
(`lib/invoice-pdf.tsx`) and public token page mirroring `lib/quote-pdf.tsx`
and `/tilbud-svar/[token]` exactly; a reminder-escalation pair of
functions callable both from the dashboard and from an (unverified in
this session) Vercel Cron route; a new "Fakturaer" owner page.

**Tech Stack:** Next.js 15 Server Components + Server Actions, Drizzle
ORM, `@react-pdf/renderer` (already a dependency), Resend via
`lib/email.ts` (already a dependency), Vitest.

**Spec:** `docs/superpowers/specs/2026-12-26-invoicing-accounting-sync-design.md`

## Global Constraints

- All new tables carry `organizationId` (denormalized) per `CLAUDE.md`'s
  session-first rule.
- Everything in `lib/data/invoices.ts` is owner-only via a local,
  duplicated `requireOwner(session)` — never imported from another file.
- `resolveOrganizationName`/`resolveCustomerAddressText`-style helpers are
  duplicated locally in `lib/data/invoices.ts`, matching
  `lib/data/qa-checklists.ts`'s own duplicate of
  `resolveOrganizationName` rather than importing from `quotes.ts`.
- Invoice numbers are `F-YYYY-NNNN` (an `F-` prefix distinguishes them at
  a glance from quote numbers' own `YYYY-NNNN`), assigned by a
  `nextInvoiceNumber` that reads-then-inserts exactly like `quotes.ts`'s
  `nextQuoteNumber` — same small accepted race window, same convention.
- An invoice is never generated from a project until both
  `organizations.defaultHourlyBillingRate` and
  `defaultMaterialMarkupPercent` are set (non-null) for that org; refuse
  with a clear Danish error rather than inventing a rate. Generating from
  a quote never needs either column (the quote's own line items are
  carried over as-is).
- No payment is ever taken by this phase. `markInvoicePaid` is an
  owner-only manual status change; there is no customer-facing "pay"
  action anywhere.
- All user-facing copy is Danish. Code, comments, identifiers stay
  English.

## Review Focus

- Generating an invoice from a project with `defaultHourlyBillingRate`/
  `defaultMaterialMarkupPercent` unset must refuse clearly, not generate
  an invoice priced at 0 or crash.
- Generating a second invoice from the same project must never re-bill an
  hours entry or material already pulled onto an earlier invoice for that
  project — the "since last invoice" window (via
  `invoiceLineItems.sourceHoursEntryId`/`sourceMaterialId`) is the only
  guard; a test must prove a second generation call picks up only the
  entries added since the first.
- `markInvoicePaid` must be rejected on an already-`paid` or `void`
  invoice (status-gated, exactly-once-transition, same pattern
  `advancePurchaseOrderStatus`/`approveSupplierInvoice` already use
  elsewhere in this codebase) — never silently re-applied.
- `getInvoicesNeedingReminder` must not return an invoice that was already
  reminded within the last 14 days, and must not return a `paid` or
  `void` invoice even if its due date has passed.
- The public `/faktura-svar/[token]` page must render for a `sent`,
  `overdue`, or `paid` invoice by token alone (no session), and must 404
  (not leak any data) for an unknown or `draft` token — a draft invoice
  has no `accessToken` yet, so this is the same "null token never
  matches" guarantee `quotes.accessToken` already relies on.

---

## Task 1: Schema, numbering, and status-gated core CRUD

**Files:**
- Modify: `db/schema.ts` (add `invoiceStatusEnum`, `invoices`,
  `invoiceLineItems`; add `defaultHourlyBillingRate`/
  `defaultMaterialMarkupPercent` to `organizations`)
- Modify: `db/test-helpers.ts`
- Create: `lib/data/invoices.ts`
- Create: `lib/data/invoices.test.ts`

**Interfaces:**
- Produces: `Invoice`/`InvoiceLineItem` types;
  `listInvoices(session, filter?: { status?: Invoice["status"] })`
  (ordered newest-first); `getInvoice(session, id)` (with its line
  items); `markInvoicePaid(session, id)` (sets `status: "paid"`,
  `paidAt` — only from `sent`/`overdue`); `voidInvoice(session, id)`
  (sets `status: "void"` — from any status except `void` itself); a
  file-local `nextInvoiceNumber(organizationId)` (not exported — Tasks 2
  and 3 call it internally from the same file).

- [ ] **Step 1: Write failing tests**

```typescript
it("assigns sequential F-YYYY-NNNN invoice numbers per organization per year", async () => { ... });
it("lists invoices filtered by status, newest first", async () => { ... });
it("marks a sent invoice as paid, setting paidAt", async () => { ... });
it("rejects marking an already-paid invoice as paid again", async () => { ... });
it("rejects marking a void invoice as paid", async () => { ... });
it("voids an invoice from any non-void status", async () => { ... });
it("rejects voiding an already-void invoice", async () => { ... });
it("rejects a non-owner session for every function", async () => { ... });
```

(Insert test fixture rows directly via `db.insert(invoices)`/`db.insert(invoiceLineItems)`
through `db/test-helpers.ts` — generation itself is Tasks 2/3, not this one.)

- [ ] **Step 2: Run tests, verify they fail**

- [ ] **Step 3: Add schema**

```typescript
export const invoiceStatusEnum = pgEnum("invoice_status", ["draft", "sent", "paid", "overdue", "void"]);

export const invoices = pgTable("invoices", {
  id: serial("id").primaryKey(),
  organizationId: integer("organization_id").notNull().references(() => organizations.id),
  customerId: integer("customer_id").notNull().references(() => customers.id),
  projectId: integer("project_id").references(() => projects.id, { onDelete: "set null" }),
  quoteId: integer("quote_id").references(() => quotes.id, { onDelete: "set null" }),
  invoiceNumber: text("invoice_number").notNull(),
  status: invoiceStatusEnum("status").notNull().default("draft"),
  issuedAt: date("issued_at"),
  dueAt: date("due_at"),
  paidAt: timestamp("paid_at"),
  accessToken: text("access_token").unique(),
  lastReminderAt: timestamp("last_reminder_at"),
  reminderCount: integer("reminder_count").notNull().default(0),
  externalAccountingId: text("external_accounting_id"),
  createdAt: timestamp("created_at").notNull().defaultNow(),
});

export const invoiceLineItems = pgTable("invoice_line_items", {
  id: serial("id").primaryKey(),
  organizationId: integer("organization_id").notNull().references(() => organizations.id),
  invoiceId: integer("invoice_id").notNull().references(() => invoices.id, { onDelete: "cascade" }),
  position: integer("position").notNull(),
  description: text("description").notNull(),
  quantity: real("quantity").notNull(),
  costPricePerUnit: real("cost_price_per_unit").notNull(),
  sellPricePerUnit: real("sell_price_per_unit").notNull(),
  sourceHoursEntryId: integer("source_hours_entry_id").references(() => timeEntries.id, { onDelete: "set null" }),
  sourceMaterialId: integer("source_material_id").references(() => materialRequests.id, { onDelete: "set null" }),
  createdAt: timestamp("created_at").notNull().defaultNow(),
});
```

Add to `organizations`: `defaultHourlyBillingRate: real("default_hourly_billing_rate")`,
`defaultMaterialMarkupPercent: real("default_material_markup_percent")`
(both nullable, no default — see Global Constraints).

- [ ] **Step 4: Implement `lib/data/invoices.ts`**, following
  `lib/data/purchase-orders.ts`'s status-gated-update shape for
  `markInvoicePaid`/`voidInvoice`, and `quotes.ts`'s `nextQuoteNumber`
  shape (adapted to the `F-` prefix) for `nextInvoiceNumber`.

- [ ] **Step 5: Run tests, verify they pass**

- [ ] **Step 6: Add `invoices`/`invoiceLineItems` to `db/test-helpers.ts`**
  (line items before invoices, FK direction)

- [ ] **Step 7: `npm run db:generate` + review + `npm run db:migrate`**
  (confirm DB host first)

- [ ] **Step 8: Run full test suite, verify green**

- [ ] **Step 9: Commit**

```bash
git add db/schema.ts db/test-helpers.ts lib/data/invoices.ts lib/data/invoices.test.ts drizzle/
git commit -m "feat: add invoice schema, numbering, and status-gated CRUD"
```

---

## Task 2: Generate an invoice from an accepted quote

**Files:**
- Modify: `lib/data/invoices.ts`
- Modify: `lib/data/invoices.test.ts`

**Interfaces:**
- Consumes: `nextInvoiceNumber` (Task 1, same file).
- Produces: `generateInvoiceFromQuote(session, quoteId): Promise<Invoice>`
  — reads the quote (must be `status: "accepted"`, else throw a clear
  error), copies every `quoteLineItems` row for it into new
  `invoiceLineItems` rows 1:1 (`description`, `quantity`,
  `costPricePerUnit`, `sellPricePerUnit` carried over verbatim;
  `sourceHoursEntryId`/`sourceMaterialId` both null — a quote's line
  items were never tied to a specific hours entry or material request),
  creates the `invoices` row (`customerId`/`projectId` from the quote,
  `quoteId` set, `status: "draft"`, `invoiceNumber` from
  `nextInvoiceNumber`).

- [ ] **Step 1: Write failing tests**

```typescript
it("generates a draft invoice from an accepted quote, copying its line items 1:1", async () => { ... });
it("rejects generating from a quote that is not accepted", async () => { ... });
it("carries the quote's customerId and projectId onto the invoice", async () => { ... });
```

- [ ] **Step 2: Run tests, verify they fail**

- [ ] **Step 3: Implement `generateInvoiceFromQuote`**

- [ ] **Step 4: Run tests, verify they pass**

- [ ] **Step 5: Commit**

```bash
git add lib/data/invoices.ts lib/data/invoices.test.ts
git commit -m "feat: generate an invoice from an accepted quote"
```

---

## Task 3: Generate an invoice from a project, and the billing-rate settings

**Files:**
- Modify: `lib/data/invoices.ts`
- Modify: `lib/data/invoices.test.ts`
- Modify: `lib/data/settings.ts` (billing-rate get/update)
- Modify: `lib/data/settings.test.ts`
- Modify: `app/(owner)/indstillinger/actions.ts`
- Modify: `components/settings/settings-navigator.tsx` (or its company-profile
  section — read the current file first to place two new number inputs
  next to `weeklyHoursTarget`/`bonusRatePerHour`)

**Interfaces:**
- Consumes: `organizations.defaultHourlyBillingRate`/
  `defaultMaterialMarkupPercent` (Task 1).
- Produces: `generateInvoiceFromProject(session, projectId):
  Promise<Invoice>` — throws a clear error if either billing-rate column
  is null for the caller's org; otherwise selects every `timeEntries` row
  for the project not already referenced by any `invoiceLineItems.sourceHoursEntryId`,
  and every fulfilled `materialRequests` row for the project not already
  referenced by any `invoiceLineItems.sourceMaterialId`; prices hours at
  `defaultHourlyBillingRate` (cost price = the entry owner's current
  `userCostRates.hourlyCostRate` row effective at the entry's date if one
  exists, else `0` (`invoiceLineItems.costPricePerUnit` is `NOT NULL`) — shown as 0
  cost, never blocking generation on missing cost data, since cost here
  is for the owner's own margin visibility, not something that can block
  billing the customer); prices materials at their known purchase cost
  (via `purchaseOrderLineItems`/`catalogItemId` where linked, else the
  request's own recorded cost if any) times `(1 +
  defaultMaterialMarkupPercent / 100)`, **skipping** (not zero-pricing)
  any material with no cost on record at all, collecting those skips into
  the function's return value as a `skippedMaterials: string[]` alongside
  the created `Invoice` so the caller can show the owner what was left
  out. Creates the `invoices` row (`status: "draft"`, `projectId` set,
  `customerId` from the project, `quoteId` null).

- [ ] **Step 1: Write failing tests**

```typescript
it("rejects generating from a project when defaultHourlyBillingRate is unset", async () => { ... });
it("rejects generating from a project when defaultMaterialMarkupPercent is unset", async () => { ... });
it("generates an invoice pricing logged hours at the org's defaultHourlyBillingRate", async () => { ... });
it("generates an invoice pricing a fulfilled material at its cost plus the org's markup", async () => { ... });
it("excludes an hours entry already invoiced on a prior generateInvoiceFromProject call", async () => {
  // generate once, then log one more time entry, generate again - the
  // second invoice's line items must cover only the new entry.
});
it("skips (does not zero-price) a material with no recorded cost, returning it in skippedMaterials", async () => { ... });
```

- [ ] **Step 2: Run tests, verify they fail**

- [ ] **Step 3: Implement `generateInvoiceFromProject`**

- [ ] **Step 4: Run tests, verify they pass**

- [ ] **Step 5: Read `lib/data/settings.ts` and
  `app/(owner)/indstillinger/actions.ts`** to match their existing
  company-profile update shape exactly, then add
  `defaultHourlyBillingRate`/`defaultMaterialMarkupPercent` as two more
  fields on the same update function and server action (write the
  failing test for this update first, per TDD, before adding the
  fields).

- [ ] **Step 6: Add the two number inputs to the company-profile form**,
  next to the existing `weeklyHoursTarget`/`bonusRatePerHour` inputs.

- [ ] **Step 7: Run full test suite, verify green**

- [ ] **Step 8: Commit**

```bash
git add lib/data/invoices.ts lib/data/invoices.test.ts lib/data/settings.ts lib/data/settings.test.ts "app/(owner)/indstillinger/" components/settings/
git commit -m "feat: generate an invoice from a project, with billing-rate settings"
```

---

## Task 4: PDF, send, and the public customer-facing page

**Files:**
- Create: `lib/invoice-pdf.tsx`
- Create: `lib/invoice-pdf.test.tsx`
- Modify: `lib/data/invoices.ts`
- Modify: `lib/data/invoices.test.ts`
- Create: `app/(owner)/fakturaer/[id]/pdf/route.ts`
- Create: `app/faktura-svar/[token]/page.tsx`
- Modify: `middleware.ts` (add the `/faktura-svar/` public-path carve-out,
  exactly where `/tilbud-svar/` and the QA e-signature path already are)

**Interfaces:**
- Consumes: `lib/email.ts`'s `sendEmail`; the `organizations`/`customers`
  row shapes already read by `quotes.ts`'s `resolveOrganizationName`/
  `resolveCustomerAddressText` (reimplemented locally here, per Global
  Constraints).
- Produces: `renderInvoicePdf(data: InvoicePdfData): Promise<Buffer>`
  (mirrors `renderQuotePdf`'s exact `@react-pdf/renderer` structure —
  header/org branding, line items table, total, due date);
  `getInvoicePdfData(session, id): Promise<InvoicePdfData>`;
  `sendInvoice(session, id): Promise<Invoice>` (only from `status:
  "draft"` — sets `issuedAt: today`, `dueAt: today + 14 days`, a fresh
  `accessToken`, `status: "sent"`; renders the PDF, emails it to the
  customer via `sendEmail` with the PDF attached and a link to
  `/faktura-svar/[token]`, logs a `customerCommunications` row exactly
  as `sendQuote` does in its own `db.batch`; throws a clear error if the
  invoice has no line items); `getInvoiceByToken(token): Promise<Invoice
  & { lineItems: InvoiceLineItem[] } | null>` (unauthenticated, mirrors
  `getQuoteByToken`); `recordInvoiceView(token): Promise<void>` (mirrors
  `recordQuoteView` — best-effort, never throws on an unknown token).

- [ ] **Step 1: Write failing tests for `lib/invoice-pdf.tsx`**
  (`renderInvoicePdf` returns a non-empty `Buffer` for a minimal
  `InvoicePdfData` fixture — same smoke-test depth `quote-pdf.test.tsx`
  already uses; read that file first to match its test style exactly)

- [ ] **Step 2: Run tests, verify they fail**

- [ ] **Step 3: Implement `renderInvoicePdf`/`InvoicePdfData`**

- [ ] **Step 4: Run tests, verify they pass**

- [ ] **Step 5: Write failing tests for `sendInvoice`/`getInvoiceByToken`/`recordInvoiceView`**

```typescript
it("sends a draft invoice, setting issuedAt/dueAt/accessToken/status", async () => { ... });
it("rejects sending an invoice with no line items", async () => { ... });
it("rejects sending an already-sent invoice", async () => { ... });
it("returns a sent invoice by its accessToken with no session", async () => { ... });
it("returns null for an unknown token", async () => { ... });
it("returns null for a draft invoice's token (none exists, but guards the null case explicitly)", async () => { ... });
```

- [ ] **Step 6: Run tests, verify they fail**

- [ ] **Step 7: Implement `sendInvoice`/`getInvoiceByToken`/`recordInvoiceView`**
  in `lib/data/invoices.ts`, mirroring `sendQuote`/`getQuoteByToken`/
  `recordQuoteView`'s exact shapes (including `sendQuote`'s
  optimistic-concurrency `unchangedSinceRead` pattern on the update).

- [ ] **Step 8: Run tests, verify they pass**

- [ ] **Step 9: Implement the PDF route and the public page**, reading
  `app/(owner)/tilbud/[id]/pdf/route.ts` and
  `app/tilbud-svar/[token]/page.tsx` first to match their shape (the
  public page calls `recordInvoiceView` once on load, then renders the
  invoice read-only — no accept/reject actions, since this phase takes
  no customer-facing action at all).

- [ ] **Step 10: Add the `/faktura-svar/` carve-out to `middleware.ts`**

- [ ] **Step 11: Run full test suite, verify green; `npx tsc --noEmit` clean**

- [ ] **Step 12: Commit**

```bash
git add lib/invoice-pdf.tsx lib/invoice-pdf.test.tsx lib/data/invoices.ts lib/data/invoices.test.ts "app/(owner)/fakturaer/" app/faktura-svar/ middleware.ts
git commit -m "feat: add invoice PDF, send flow, and public customer-facing page"
```

---

## Task 5: Reminder escalation

**Files:**
- Modify: `lib/data/invoices.ts`
- Modify: `lib/data/invoices.test.ts`
- Create: `app/api/cron/invoice-reminders/route.ts`
- Create: `vercel.json`

**Interfaces:**
- Consumes: `sendEmail` (via `sendInvoice`'s already-imported shape).
- Produces: `getInvoicesNeedingReminder(session):
  Promise<Invoice[]>` (every `sent`/`overdue` invoice for the org where
  `dueAt < today` and (`lastReminderAt` is null and `today - dueAt >= 7`)
  or (`lastReminderAt <= today - 14 days` and `today - dueAt >= 21`));
  `sendInvoiceReminder(session, id): Promise<Invoice>` (emails the
  customer a reminder via `sendEmail` reusing the invoice's existing
  `accessToken` link, sets `status: "overdue"`, bumps
  `lastReminderAt`/`reminderCount`).

- [ ] **Step 1: Write failing tests**

```typescript
it("returns a sent invoice 7 days past its due date with no prior reminder", async () => { ... });
it("does not return a sent invoice only 3 days past its due date", async () => { ... });
it("does not return an invoice reminded 5 days ago even if 21 days overdue", async () => { ... });
it("returns an invoice reminded 15 days ago and 21+ days overdue, for the second/firmer reminder", async () => { ... });
it("does not return a paid or void invoice regardless of how overdue its dueAt is", async () => { ... });
it("sendInvoiceReminder sets status to overdue and bumps lastReminderAt/reminderCount", async () => { ... });
```

- [ ] **Step 2: Run tests, verify they fail**

- [ ] **Step 3: Implement both functions**

- [ ] **Step 4: Run tests, verify they pass**

- [ ] **Step 5: Add the cron route and `vercel.json` entry**, following
  Vercel's documented cron-route shape (checking the request's
  `Authorization` header against `process.env.CRON_SECRET`, calling
  `getInvoicesNeedingReminder`/`sendInvoiceReminder` for every
  organization). Note in a code comment, matching `CLAUDE.md`'s existing
  `BLOB_READ_WRITE_TOKEN` disclosure style, that `CRON_SECRET` is not
  configured in this environment and the schedule itself cannot be
  exercised without a live Vercel deployment — the route is reachable
  and testable by calling it directly with the right header, which this
  task's tests do; it is not claimed to have been proven to fire on a
  real schedule.

- [ ] **Step 6: Write a failing test calling the route handler directly**
  (valid `CRON_SECRET` header → 200 and reminders sent; missing/wrong
  header → 401, nothing sent)

- [ ] **Step 7: Run tests, verify they pass**

- [ ] **Step 8: Run full test suite, verify green**

- [ ] **Step 9: Commit**

```bash
git add lib/data/invoices.ts lib/data/invoices.test.ts app/api/cron/ vercel.json
git commit -m "feat: add invoice reminder escalation and its cron route"
```

---

## Task 6: Owner dashboard, generation flow, and detail view

**Files:**
- Create: `app/(owner)/fakturaer/page.tsx`
- Create: `app/(owner)/fakturaer/actions.ts`
- Create: `app/(owner)/fakturaer/actions.test.ts`
- Create: `app/(owner)/fakturaer/[id]/page.tsx`
- Create: `components/invoices/invoice-list.tsx`
- Create: `components/invoices/generate-invoice-dialog.tsx`
- Create: `components/invoices/invoice-detail.tsx`
- Modify: `components/sidebar.tsx` (add the "Fakturaer" nav entry)
- Modify: `middleware.ts` (add `/fakturaer` to the owner-prefix list
  alongside `/kalender`/`/projekter`/etc., per `CLAUDE.md`'s existing
  double-gating convention)

**Interfaces:**
- Consumes: everything from Tasks 1-5.

- [ ] **Step 1: Write failing tests for the server actions**
  (`generateInvoiceFromQuoteAction(quoteId)`,
  `generateInvoiceFromProjectAction(projectId)`,
  `sendInvoiceAction(id)`, `markInvoicePaidAction(id)`,
  `voidInvoiceAction(id)`, `sendInvoiceReminderAction(id)` — each a thin
  wrapper calling its `lib/data/invoices.ts` function and
  `revalidatePath("/fakturaer")`)

- [ ] **Step 2: Run tests, verify they fail**

- [ ] **Step 3: Implement the server actions**

- [ ] **Step 4: Run tests, verify they pass**

- [ ] **Step 5: Implement `InvoiceList`** (status badge, due date,
  days-overdue, filter tabs for paid/outstanding/overdue, same list shape
  `/tilbud`'s own list already uses) and the `/fakturaer` page wiring it
  to `listInvoices` + `getInvoicesNeedingReminder` (surfaced as a banner,
  same shape as Kalender's missing-registrations banner from Phase 5 of
  the original roadmap).

- [ ] **Step 6: Implement `GenerateInvoiceDialog`** ("Fra tilbud": a
  picker over accepted quotes with no invoice yet; "Fra projekt": a
  project picker, previewing the generated lines — including any
  `skippedMaterials` note from Task 3 — before the owner confirms
  creation).

- [ ] **Step 7: Implement `InvoiceDetail`/`/fakturaer/[id]`** (PDF
  download link, "Send faktura", "Markér som betalt", "Annullér",
  "Send påmindelse" actions, each shown only when the invoice's current
  status allows it).

- [ ] **Step 8: Add the sidebar entry and the `middleware.ts` owner-prefix
  entry**

- [ ] **Step 9: Run full test suite, verify green; `npx tsc --noEmit`
  clean**

- [ ] **Step 10: Commit**

```bash
git add "app/(owner)/fakturaer/" components/invoices/ components/sidebar.tsx middleware.ts
git commit -m "feat: add invoice dashboard, generation flow, and detail view"
```
