# Invoicing & Accounting Sync — Design

**Phase H of the platform feature roadmap**
(`docs/superpowers/specs/2026-12-26-platform-feature-roadmap-design.md`)
**Depends on:** Phase B's `quotes`/`quoteLineItems` model and Phase G's
`supplierInvoices` ("posting a cost" — this phase is where that eventually
feeds an accounting entry), both merged into `main`.

## Current state (confirmed by reading the live code)

No invoice/billing concept exists for customers — grepping `db/schema.ts`
for `invoice`/`accounting`/`billing`/`ledger` returns only
`customerAddresses.isBilling`, a boolean marking which address is the
billing address, not an actual invoice. `quotes`/`quoteLineItems` (Phase
B) already carry a `status` of `accepted`, `costPricePerUnit` +
`sellPricePerUnit` per line, and a token-based customer-facing view
(`accessToken`, `getQuoteByToken`, `acceptQuoteByToken`) — the exact shape
an invoice needs, just never carried past acceptance. There is no cron/
scheduled-job infrastructure anywhere in the repo (no `vercel.json`, no
`app/api/cron/*`) — `getOverdueQuoteFollowUps`/`sendQuoteFollowUp` (Phase
B) are owner-triggered from the Tilbud dashboard, not automatic. The
roadmap's framing of this phase as "the gap flagged as larger than it
looks" is confirmed: it is the single biggest remaining phase.

## Scope correction against the roadmap's own wording

The roadmap names three things that need real external accounts this
session cannot provision, the same category `CLAUDE.md` already documents
for `BLOB_READ_WRITE_TOKEN`:

- **Online payments** — taking an actual card/MobilePay payment requires a
  real payment processor account (e.g. Stripe) with live API keys.
- **Two-way accounting sync (QuickBooks/Xero)** — both require registering
  an OAuth app with that provider's developer portal and a real set of
  customer credentials to connect to.
- **Automated reminder sequences** need a scheduled trigger. Vercel Cron
  (a `vercel.json` entry + an API route) needs no new external account —
  it rides on this project's existing Vercel hosting — but it cannot be
  end-to-end verified from this dev session without a live deployment.

This design builds the full invoicing engine, PDF, customer-facing
view, paid/outstanding/overdue dashboard, and the reminder logic itself
as real, working, fully tested code. It stops short of:

- **Taking an actual payment.** The customer-facing invoice page shows a
  "Markér som betalt" control for the *owner* (manual reconciliation,
  e.g. after a bank transfer) rather than a working checkout. The
  `invoices.status` enum includes `paid` from day one specifically so a
  real payment integration later only has to flip that status via a
  webhook — purely additive, never a redesign.
- **Any real QuickBooks/Xero connection.** `invoices` carries an
  `externalAccountingId` column (nullable, unused today) so a future sync
  job has somewhere to record "this is QBO/Xero invoice X" without a
  schema change. No OAuth flow, no API calls to either provider.
- **Deploying or triggering the cron job for real.** The reminder logic
  (`getInvoicesNeedingReminder` + `sendInvoiceReminder`) is a plain,
  fully-tested function. The `app/api/cron/invoice-reminders/route.ts`
  wrapper follows Vercel's documented cron-route shape (checking
  `CRON_SECRET`) but its actual scheduled trigger cannot be exercised
  outside a live Vercel deployment — flagged, not silently assumed
  working.

Each deferred piece is named here, not dropped, matching Phase G's
inbound-email precedent.

## Goals

- Generate an invoice from an **accepted quote** (carries over its line
  items, customer, project, and discount as-is — the quote's own
  `costPricePerUnit`/`sellPricePerUnit` split already matches what an
  invoice line needs) or from a **project directly** (pulls that
  project's logged hours and used materials since its last invoice, at a
  configurable sell price — see Billing rates below).
- A paid/outstanding/overdue dashboard: every invoice's status, due date,
  and days overdue, in one list (mirrors the Tilbud list's shape).
- Branded PDF (reusing `lib/quote-pdf.tsx`'s exact `@react-pdf/renderer`
  pattern) and a token-based customer-facing view (reusing
  `quotes.accessToken`'s exact pattern) showing the invoice and its
  payment status.
- Reminder logic that finds overdue, unpaid invoices and emails a
  reminder, escalating by how overdue (first reminder at 7 days overdue,
  a firmer one at 21 days) — triggerable manually from the dashboard
  today, and by the (unverified) cron route later.

## Non-goals / anti-goals

- No real payment processing (see scope correction).
- No general-ledger/double-entry bookkeeping. This phase's "accounting
  sync" is the external-ID placeholder only — never fabricate a believable-
  looking QuickBooks/Xero sync that isn't actually connected to anything.
- No partial payments / payment plans. An invoice is `pending` until the
  owner marks it `paid` in full; splitting a single invoice's payment
  across multiple dates is out of scope (YAGNI — Byggers doesn't appear to
  ship this either, per the roadmap's own research).
- No automatic write-off or cancellation of old overdue invoices — an
  invoice stays `overdue` indefinitely until the owner acts; the system
  never changes financial state on its own beyond sending a reminder email.
- No invoice editing after it's sent. Like a quote past `sent`, correcting
  a mistake means voiding (`status: "void"`) and issuing a new invoice
  with a new number — never silently mutating a number already shown to a
  customer.

## Billing rates: a new, explicit decision

Quotes already separate cost from sell price per line. Generating an
invoice from a *project* (not from an already-priced quote) needs the
same split for hours and materials that were never quoted line-by-line,
and no such customer-facing rate exists today — `userCostRates`
(Phase A) is the firm's *internal* cost for payroll/profitability, never
shown to a customer. This design adds two new nullable
`organizations` columns: `defaultHourlyBillingRate` (kr/hour charged to
customers for logged time) and `defaultMaterialMarkupPercent` (applied to
a material's known purchase cost — from `purchaseOrderLineItems`/
`materialRequests` where available, else the line's manually-entered
cost). Both null until the owner sets them in Indstillinger (no invoice
generation from a project is possible until they are set — refuse with a
clear message rather than inventing a rate). Either can be overridden per
generated line item before the invoice is finalized, same as a quote line
today.

## Data model

New tables/columns (organization-scoped, additive):

- `invoices`: `id`, `organizationId`, `customerId` (FK), `projectId` (FK,
  nullable), `quoteId` (FK, nullable — set when generated from a quote),
  `invoiceNumber` (text, unique per org), `status` (enum: `draft` /
  `sent` / `paid` / `overdue` / `void`), `issuedAt` (date, nullable until
  sent), `dueAt` (date, nullable until sent — `issuedAt` + a configurable
  net-days term, default 14), `paidAt` (timestamp, nullable),
  `accessToken` (text, unique, nullable — same convention as
  `quotes.accessToken`), `lastReminderAt` (timestamp, nullable),
  `reminderCount` (integer, default 0), `externalAccountingId` (text,
  nullable, unused — see scope correction), `createdAt`.
- `invoiceLineItems`: `id`, `organizationId`, `invoiceId` (FK, cascade
  delete), `position`, `description`, `quantity` (real),
  `costPricePerUnit` (real), `sellPricePerUnit` (real), `sourceHoursEntryId`
  (FK to `timeEntries`, nullable, `set null` — traces an hours line back
  to its source entry so the "since last invoice" window in Generate from
  project below can exclude already-invoiced entries), `sourceMaterialId`
  (FK to `materialRequests`, nullable, `set null`, same purpose),
  `createdAt`.
- `organizations` gains `defaultHourlyBillingRate` (real, nullable) and
  `defaultMaterialMarkupPercent` (real, nullable).

## Generate-from-project: the "since last invoice" window

A project can be invoiced more than once (e.g. monthly). Generating from
a project pulls every `timeEntries` row and every fulfilled
`materialRequests` row for that project that is **not yet referenced by
any existing `invoiceLineItems.sourceHoursEntryId` /
`sourceMaterialId`** — this is the whole rule; no date-range picker, no
separate "already invoiced" flag to keep in sync. Hours are priced at
`organizations.defaultHourlyBillingRate`; materials at their known
purchase cost (via the already-wired `purchaseOrderLineItems`/
`catalogItemId` links from Phases F/G where available, else the
`materialRequests` row's manually-entered cost if any) times
`(1 + defaultMaterialMarkupPercent / 100)`. Materials with no cost on
record at all are skipped with a note in the generation result (never
invoiced at a fabricated price of 0 or guessed).

## Reminder escalation

`getInvoicesNeedingReminder(session)` returns every `sent`/`overdue`
invoice where `dueAt < today` and either `lastReminderAt` is null and
`today - dueAt >= 7`, or `lastReminderAt` is more than 14 days ago and
`today - dueAt >= 21` (so at most two reminders: a first at 7 days
overdue, a firmer one at 21). `sendInvoiceReminder` emails the customer
(reusing `lib/email.ts`), sets `status: "overdue"` if not already, and
bumps `lastReminderAt`/`reminderCount`. Fixed thresholds, not
configurable in this phase (YAGNI, same stance Phase G took on its
mismatch tolerance).

## Authorization

Owner-only throughout (`requireOwner(session)`, duplicated locally per
`CLAUDE.md`'s convention). The customer-facing token view
(`getInvoiceByToken`) is unauthenticated by design, mirroring
`getQuoteByToken` exactly — no session, no org check, token is the only
gate.

## UI

A new top-level "Fakturaer" owner page: a dashboard list (status badge,
due date, days-overdue) with filters for paid/outstanding/overdue;
"Opret faktura" flow offering "Fra tilbud" (pick an accepted quote) or
"Fra projekt" (pick a project, preview the generated lines before
saving); a detail view with the PDF download, a "Send påmindelse" manual
trigger, and "Markér som betalt"/"Markér som annulleret" actions. The
customer-facing token page mirrors the quote's public page's layout
(branding, line items, total, due date, and current status) plus the
"Markér som betalt" note explained above in place of a real checkout.

## Reused patterns

- PDF: `lib/quote-pdf.tsx`'s exact `@react-pdf/renderer` shape, as
  `lib/invoice-pdf.tsx`.
- Customer-facing token access: `quotes.accessToken`/`getQuoteByToken`/
  `recordQuoteView`'s exact shape.
- Email: `lib/email.ts`'s `sendEmail`, same missing-env-var-guard
  convention already documented in `CLAUDE.md`.
- Owner-only CRUD: `lib/data/quotes.ts`'s shape.
