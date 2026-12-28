# Integrations follow-ups — Plan

Two previously-descoped items from the `integrations-public-api` phase
(`docs/superpowers/specs/2026-12-26-integrations-public-api-design.md`), now
unblocked: invoicing and the SMS wrapper both exist on `main`.

The design doc already specifies both precisely:

> **SMS invoice reminders**: `sendInvoiceReminder` sends an SMS (via
> `sendSms`) in addition to the existing email, whenever the customer's
> primary contact (or the customer itself) has a phone number on file.
>
> SMS reminders never replace the email reminder; they're additive. An
> invoice reminder with no phone number on file behaves exactly as today
> (email only), never an error.

> **Public REST API**: read endpoints for projects, customers, quotes, and
> invoices... **Outbound webhooks**: `quote.accepted`, `invoice.paid`,
> `project.created`.

So: SMS fires on *every* reminder send (both the 7-day and 21-day escalation
steps), not conditionally on step — the design doc is unconditional on "has a
phone number", not on which step this is.

## Task 1: SMS invoice-reminder channel

**`lib/data/invoices.ts`**
- Add a local `normalizeDanishPhone` (same body as
  `customer-communications.ts`'s/`henvendelser/actions.ts`'s own — duplicated
  per this repo's established per-file convention, not imported).
- Add `resolveInvoiceRecipientPhone(customerId, customerPhone, organizationId)`,
  mirroring `resolveInvoiceRecipientEmail` exactly: primary `customerContacts`
  row's phone, falling back to the customer's own `phone`.
- In `sendInvoiceReminder`, after the email send succeeds and the invoice
  row/communication-log `db.batch` commits: resolve the phone, and if one
  exists, call `sendSms` and, only on success, insert a second
  `customerCommunications` row (`channel: "sms"`). Wrap this in try/catch so
  a provider failure (or an unconfigured `GATEWAYAPI_API_TOKEN`, which
  `sendSms` already degrades to `{ ok: false }` for) never fails the
  reminder — the email already sent; SMS here is strictly additive. No
  phone on file → behaves exactly as today.
- Import `sendSms` from `@/lib/sms`.

**Tests (`lib/data/invoices.test.ts`)**
- Extend `importMockedSendInvoice` to also mock `@/lib/sms` (`sendSmsMock`),
  same two-mock shape as `customer-communications.test.ts`.
- New cases in `describe("sendInvoiceReminder")`:
  - sends SMS in addition to email when the customer has a phone number.
  - sends SMS to the primary contact's phone when set, not the customer's own.
  - does not call `sendSms` when there's no phone on file anywhere, and the
    reminder still succeeds (status still flips to overdue, email still sent).
  - a failing/unconfigured SMS send doesn't fail `sendInvoiceReminder` (email
    result still returned, status still updated).

No change needed to `app/api/cron/invoice-reminders/route.ts` or its test —
it calls `sendInvoiceReminder` opaquely; its own test file's only path that
reaches real send logic returns 401 before any send is attempted.

## Task 2: `/api/v1/invoices` + `invoice.paid` webhook event

**`lib/data/public-api.ts`**
- Add `ApiInvoice` type: every `invoices` column except `accessToken` (the
  customer-facing bearer link — same exclusion reasoning as `ApiQuote`
  dropping `accessToken`/`respondedByIp`).
- Add `toApiInvoice(row)` shaping helper (for a caller with a full row
  already in hand, same role as `toApiQuote`).
- Add `listInvoicesForApi(organizationId)`: explicit column list excluding
  `accessToken`, ordered `desc(invoices.id)` — same shape as
  `listQuotesForApi`.

**`app/api/v1/invoices/route.ts`** (new) — identical shape to
`app/api/v1/quotes/route.ts`: `requireApiKey` → `listInvoicesForApi` →
`NextResponse.json`, catching `ApiAuthError` as 401.

**`lib/data/webhooks.ts`**
- Add `"invoice.paid"` to `KNOWN_EVENT_TYPES`.

**`lib/data/invoices.ts`**
- Import `scheduleWebhookEvent` from `./webhooks` and `toApiInvoice` from
  `./public-api`.
- In `markInvoicePaid`, after the update succeeds, call
  `scheduleWebhookEvent(session.user.organizationId, "invoice.paid",
  toApiInvoice(updated))`.

**`components/settings/webhook-subscriptions-panel.tsx`**
- Add `{ value: "invoice.paid", label: "Faktura betalt" }` to `EVENT_TYPES`.

**Tests**
- `lib/data/public-api.test.ts`: add `describe("listInvoicesForApi")` with
  the same three cases as the other three resources (org-scoped, cross-tenant
  exclusion, `accessToken` never leaks).
- `lib/data/webhooks.test.ts`: the existing "rejects an unknown event type"
  case uses `eventTypes: ["invoice.paid"]` as its example of an unknown type
  — swap it for a genuinely-unknown type (e.g. `"invoice.overdue"`) now that
  `invoice.paid` is known.
- `lib/data/invoices.test.ts`: new test in `describe("markInvoicePaid")`
  mirroring `quotes.test.ts`'s I6 webhook test — fresh org (not the shared
  default), real `createWebhookSubscription` + `fetch` stub bypassing
  `neon.tech`, mark an invoice paid, `vi.waitFor` the delivery, assert
  `body.event === "invoice.paid"`, `body.data.id`, and that
  `body.data` has no `accessToken` property.

No route-level test file needed for `app/api/v1/invoices/route.ts` — the
other three `/api/v1/*` routes have none either; their data-layer functions
carry the real test coverage.

## Verification

- Targeted: `npm run test -- invoices.test.ts public-api.test.ts webhooks.test.ts quotes.test.ts webhook-delivery.test.ts` during implementation.
- `npx tsc --noEmit`.
- Full suite before merge.

Baseline note: `lib/webhook-delivery.test.ts`'s two retry/backoff timing
tests failed on the pre-change baseline run (2 failed, 1719 passed) — appears
to be a pre-existing timer flake unrelated to this work; re-confirm at final
review rather than treating as a regression if still failing in isolation.
