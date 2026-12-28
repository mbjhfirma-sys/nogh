# Roadmap gaps bundle — plan

Five small, independent fixes against the "Not built yet" list in CLAUDE.md.
Standard tier (per CLAUDE.md's workflow section): short plan, implement inline,
targeted tests during implementation, full suite + one final review before merge.

## 1. SSRF gap in webhook URL validator (security — do first)

`lib/data/webhooks.ts`'s `isPrivateOrLocalHostname` splits an IPv6 literal on
`:` and checks only the first group (`fc00::/7`, `fe80::/10`). An IPv4-mapped
IPv6 literal like `::ffff:169.254.169.254` has first group `""`, so it slips
past both checks and reaches the metadata endpoint unblocked.

Fix: before the existing checks, detect the IPv4-mapped-IPv6 shape
(`::ffff:a.b.c.d`, or the zero-padded full form `0:0:0:0:0:ffff:a.b.c.d`) via
`/^(?:[0:]*:)?ffff:(\d{1,3}\.\d{1,3}\.\d{1,3}\.\d{1,3})$/i` and, when it
matches, run the *existing* IPv4 range checks against the extracted dotted
address instead of the original string. No new range logic — same
127/10/172.16-31/192.168/169.254 checks already there, now reachable through
the v4-mapped form. A plain public IPv6 literal (no `ffff:` v4-mapped prefix)
is untouched and keeps falling through to the existing fc00/fe80 checks.

Tests (`lib/data/webhooks.test.ts`, extending the existing
"createWebhookSubscription URL/event-type validation (I5, SSRF)" describe
block, same end-to-end-through-createWebhookSubscription style as its
neighbors):
- `https://` URL with host `[::ffff:169.254.169.254]` is rejected (the
  exact literal from the brief).
- A legitimate public IPv6 literal (`https://[2001:4860:4860::8888]/hooks`)
  is still accepted.

## 2. Reopening a converted/closed inquiry

`lib/data/customer-inquiries.ts`'s `updateInquiryStatus` already accepts any
target status including `"contacted"` from `"converted"`/`"closed"` — no
data-layer change needed, and `updateInquiryStatusAction` in
`app/(owner)/henvendelser/actions.ts` already passes any status through
with no restriction either. The only missing piece is the UI: nothing
currently offers that transition.

**Judgment call: reopen target is `"contacted"`.** A converted or closed
inquiry has, by construction, already been contacted (closed can also mean
"lost", but "contacted" is still accurate — it was never un-contacted) — and
`"contacted"` is the least presumptive of the two non-terminal statuses to
drop back into (vs. `"new"`, which would be actively wrong: the lead isn't new).

Change: `components/inquiries/inquiry-list.tsx` — where `canFollowUp` is
`false` (status is `closed` or `converted`), render a "Genåbn" button instead
of the current follow-up/convert button group, wired to the existing
`handleStatusChange`/`updateInquiryStatusAction(id, "contacted")` path
(widen `handleStatusChange`'s status param from the literal `"closed"` to
`"closed" | "contacted"`, and branch its success toast message on which one).

Tests (`components/inquiries/inquiry-list.test.tsx`, RTL + mocked actions,
matching the existing "status buttons" describe block style): a closed
inquiry and a converted inquiry each show "Genåbn"; clicking it calls
`updateInquiryStatusAction(id, "contacted")`; a non-terminal-status inquiry
does not show "Genåbn".

## 3. Clearing a project's description/start/end date

Same pattern as commit `24b2708` (customer field clearing): `updateProjectSchema`
in `app/(owner)/projekter/validation.ts` already has `description`/`startDate`/
`endDate` as `.optional()` but not `.nullable()`, and `parseUpdateProjectInput`
feeds them through `formData.get(...) || undefined` rather than the
`clearableField` helper already defined in that same file (used today only for
`customerId`/`customerAddressId`) — so a blank submission is silently dropped
instead of clearing the column. Both columns are nullable in `db/schema.ts`
already (`description`/`start_date`/`end_date`), so no migration is needed.

Changes:
- `app/(owner)/projekter/validation.ts`: add `.nullable()` to those three
  schema fields, switch `parseUpdateProjectInput` to use `clearableField` for
  them (same as `customerId`/`customerAddressId` already do).
- `lib/data/projects.ts`'s `updateProject`: widen `description`/`startDate`/
  `endDate` in its `data` parameter type from `?: string` to `?: string | null`.
  The `.set()` call already passes these fields straight through (same as
  `customerId`), so no logic change there — just the type.
- No UI change: `components/projects/edit-project-dialog.tsx` already always
  renders these three fields (unlike the conditionally-rendered customer
  selects), so `formData.has(...)` is already true and a blank submission
  already reaches the server as `""` today — it's just discarded before this
  fix.

Tests (`lib/data/projects.test.ts` for `updateProject`, plus
`app/(owner)/projekter/validation.test.ts` for the schema/parse function,
matching customers' `24b2708` test additions): clearing each of the three
fields to `null` via an explicit-blank update succeeds and persists; omitting
a field from the update leaves its current value untouched.

## 4. Payment terms on a customer record

Add `paymentTermsDays: integer("payment_terms_days")` to the `customers`
table in `db/schema.ts` (nullable, no DB default — `null` means "use the
platform default," resolved at invoice time, same as the fixed 14-day
default today) + a generated migration.

- `lib/data/customers.ts`: add `paymentTermsDays?: number | null` to both
  `Customer`, `createCustomer`'s `data` param (plain `number`, not nullable —
  nothing to clear on create) and `updateCustomer`'s `data` param (`number |
  null`, clearable like the other optional fields). The existing
  `.insert(...).values({ ...data })`-shaped calls already pass it through
  once it's in the type.
- `app/(owner)/kunder/validation.ts`: add `paymentTermsDays:
  z.coerce.number().int().positive().optional()` to `createCustomerSchema`
  (inherits `.nullable()` on `updateCustomerSchema` automatically via
  `.extend()` — need to add it to the nullable-fields list same as the other
  four), parse via the plain `|| undefined` pattern on create and
  `clearableField` on update (same as every other optional field in that file).
- UI: `components/customers/new-customer-dialog.tsx` and
  `edit-customer-dialog.tsx` — add a "Betalingsbetingelser (dage)" number
  input next to discount (new-customer's gets `defaultValue={14}` so a new
  customer starts with the Danish-market default pre-filled but editable/
  clearable; edit's gets `defaultValue={paymentTermsDays ?? ""}`). Wire the
  new prop through `app/(owner)/kunder/[id]/page.tsx`'s `EditCustomerDialog`
  call and display it in the info tab.
- `lib/data/invoices.ts`'s `sendInvoice`: the `customer` select already
  fetches `name`/`email` for the invoice's (always-present, `customerId` is
  `NOT NULL`) linked customer — add `paymentTermsDays` to that select and
  change `const dueAt = addDays(issuedAt, 14)` to
  `addDays(issuedAt, customer?.paymentTermsDays ?? 14)`.

Tests: `lib/data/customers.test.ts` (set on create, clear via update to
`null`, falls back correctly when unset) and `lib/data/invoices.test.ts`
(`sendInvoice` uses the customer's `paymentTermsDays` when set, falls back to
14 when `null`).

## 5. `xlsx` package security posture

`npm audit` (run against this worktree) shows `xlsx@0.18.5` (pinned, matches
`package.json`) carries two high-severity advisories: Prototype Pollution
(`GHSA-4r6h-8v6p-xvw6`, fixed `>=0.19.3`) and ReDoS (`GHSA-5pgg-2g8v-p4x9`,
fixed `>=0.20.2`). `fixAvailable: false` — SheetJS stopped publishing fixed
versions to the npm registry after 0.18.5; the real fixes live only on
SheetJS's own CDN, outside npm's normal update path.

Three call sites, all found via grep: `lib/customer-import.ts`
(`importCustomersFromExcel`), `lib/data/customer-inquiries-import.ts`
(`parseInquiryCsv`), `lib/data/catalog-import.ts` (`parseCatalogCsv`). All
three: (a) require `session.user.role === "owner"` either directly or via
their caller, and (b) parse a file the owner themselves selected from their
own filesystem through an upload `<input>` — never a file sourced from
another tenant, a public endpoint, or any other untrusted party. Both
advisories require a malicious *file content* to trigger (a crafted
cell triggering prototype pollution during parse, or a crafted numeric-ish
string triggering catastrophic backtracking) — there is no attacker-controlled
input path to either call site in this app.

**Decision: (a) accept the risk, documented here, package version unchanged.**
Swapping to an alternative (e.g. `exceljs`) is not a contained change: 
`importCustomersFromExcel`'s `parseDiscount` depends on SheetJS-specific
`CellObject`/`cellNF`/number-format-string internals (`cell.z`, `cell.t`,
`decode_range`, `encode_cell`) to distinguish a percent-formatted cell from a
raw fraction — a different library's object model would require re-deriving
that logic from scratch with no equivalent primitive guaranteed, for a file
format (Excel percent-cell semantics) that's inherently SheetJS's territory.
That makes a swap invasive for a risk that's already owner-initiated/
owner-controlled-input, so per the brief's own guidance this defaults to
accept-and-document rather than swap. No code change for this item beyond
this plan entry — revisit if SheetJS ever republishes a fixed version to npm,
or if either import path ever accepts a file from someone other than the
owner.

## Process

- Branch `roadmap-gaps-bundle`, worktree at
  `.worktrees/roadmap-gaps-bundle` off `main`.
- TDD each of 1-4 (5 is a documentation-only decision, no code/tests).
- Targeted tests per fix; full suite + `tsc --noEmit` + `lint` before final
  review.
- Final whole-branch review on the most capable available model.
- Local merge into `main` only; never push.
