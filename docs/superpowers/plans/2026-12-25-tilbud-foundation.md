# Tilbud (Quotes) Foundation Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Build the full quote-to-project pipeline: owner builds a priced
tilbud with line items, sends it to the customer via a secure one-time
link, the customer accepts or rejects it without an account, and
acceptance converts the tilbud into a real project.

**Architecture:** New `quotes` / `quote_line_items` tables (session-first
`lib/data/quotes.ts`, same authorization shape as every prior module —
owner-only, every caller-supplied id org-checked). A small set of pure
calculation functions (`lib/quote-calculations.ts`) compute totals/VAT/
coverage so the UI, the PDF, and the public accept page all render the
same numbers from one source of truth. A new unauthenticated route
(`/tilbud/[token]`) is this platform's first customer-facing page that
exposes real business data — its own careful authorization story (the
token itself, not a session).

**Tech Stack:** Next.js 15 (App Router) + React 19 + TypeScript + Tailwind,
Drizzle ORM against Neon Postgres, Vitest. New dependency:
`@react-pdf/renderer` for PDF generation.

**Spec:** `docs/superpowers/specs/2026-12-25-tilbud-foundation-design.md`

## Global Constraints

- Every exported function in `lib/data/quotes.ts` takes the caller's
  `AppSession` first and enforces its own authorization (owner-only,
  `requireOwner`), except the three public/token-based functions, which
  take a token instead of a session and are documented as such.
- Every table gets `organizationId`, denormalized, same as every table
  customers-foundation added. Every `lib/data/quotes.ts` function filters
  by `session.user.organizationId` on every read and write.
- A caller-supplied `customerId`/`customerAddressId`/`projectId` is always
  checked to belong to the caller's own organization before use — same
  rule customers-foundation's Review Focus established, same tests
  (`cross-tenant-isolation.test.ts`) prove it.
- VAT (moms) is a flat 25%, applied once to the discounted sell-price
  total. Not configurable per line or per organization in this plan.
- All user-facing copy is Danish. Code, comments, and identifiers are
  English.
- Tests hit the real shared Neon dev database. Every `afterEach` cleans up
  only the rows its own test created. A test file whose own cleanup
  sweeps a broad read (e.g. `listQuotes`) gets its own dedicated
  organization, exactly like `lib/data/customers.test.ts` and
  `lib/customer-import.test.ts` already do (`createOwnerInNewOrg`-style
  pattern) — this was the exact root cause of a real bug in the prior
  module; do not reintroduce it.
- The one-time-link token (`quotes.accessToken`) is generated with Node's
  `crypto.randomBytes(32)`, base64url-encoded. It is regenerated (not
  reused) every time a quote is (re-)sent, invalidating any previously
  sent link.
- The public `/tilbud/[token]` route and its server actions take no
  `AppSession` — the token is the sole authorization. A wrong or already-
  superseded token must behave identically to a not-found quote (no
  information leak about *why* it failed).
- Converting an accepted quote to a project calls the existing
  `createProject` from `lib/data/projects.ts` unchanged — no new
  project-creation code path.

## Review Focus

- **A quote's line items and totals must never be visible or acceptable
  through a stale or superseded token.** Re-sending a quote (or creating a
  new version) must invalidate the previous `accessToken` immediately —
  test that the old token 404s (or renders the same not-found state) the
  moment a new one is issued, not just that a new token exists.
- **Accepting a quote for organization A must never be reachable with a
  token, customer id, or quote id belonging to organization B**, even
  though the accept flow has no session at all — the token itself is the
  only thing standing between an anonymous visitor and a real conversion
  into a project. Test that `getQuoteByToken`/`acceptQuoteByToken`/
  `rejectQuoteByToken` only ever resolve the exact quote the token was
  issued for, never leak another organization's quote by y matching
  something else on the row.
- **A quote can be accepted (and thus converted into a project) exactly
  once.** Test that a second `acceptQuoteByToken` call against an
  already-accepted or already-rejected quote is rejected and creates no
  second project — the UI should never be the only thing preventing a
  double-click or a replayed request from double-converting.
- **The calculation functions must match the vision's own worked example
  exactly** (120 timer @ cost 300/sell 550 = 36.000/66.000 kr.; materialer
  40.000/52.000; stillads 8.000/10.000; transport 2.000/3.000; total cost
  86.000, total sell 131.000, dækningsbidrag 45.000 kr., dækningsgrad
  34,35 %, kundepris inkl. moms 163.750 kr. with 0% discount) — this is
  the plan's one concrete, spec-given ground truth and deserves an exact
  test, not just a rounding-tolerant one.
- **A rejected or expired-by-superseding quote must still be fully
  readable by the owner** (list, detail, PDF) even though its public
  token no longer resolves — don't let "invalidate the token" accidentally
  also block the owner's own authenticated access to the same data.

---

### Task 1: Schema — `quotes` and `quote_line_items`

**Files:**
- Modify: `db/schema.ts` (add `quoteStatusEnum`, `quotes`, `quoteLineItems`)
- Modify: `db/seed.ts` (delete order: `quote_line_items` then `quotes`,
  after `projects`/the customer tables are deleted, before
  organizations/users)
- Create: `drizzle/00XX_*.sql` via `npm run db:generate`
- Test: `db/schema-quotes.test.ts` (mirror `db/schema-customers.test.ts`'s
  existing conventions for this repo — read that file first for the exact
  pattern: what it asserts, how it inserts/cleans up)

**Interfaces:**
- Produces: `quotes` table — `id, organizationId, customerId (FK customers,
  not null), customerAddressId (FK customer_addresses, nullable),
  quoteNumber (text, not null), version (integer, not null, default 1),
  title (text, not null), status (quoteStatusEnum, default "draft"),
  discountPercent (real, nullable), accessToken (text, nullable, unique),
  sentAt (timestamp, nullable), respondedAt (timestamp, nullable),
  respondedByName (text, nullable), respondedByIp (text, nullable),
  rejectionReason (text, nullable), followUpAt (timestamp, nullable),
  projectId (FK projects, nullable), createdAt (timestamp, default now),
  updatedAt (timestamp, default now)`.
- Produces: `quoteLineItems` table — `id, organizationId, quoteId (FK
  quotes, not null), position (integer, not null), description (text, not
  null), category (text, nullable), quantity (real, not null, default 1),
  unit (text, nullable), costPricePerUnit (real, not null),
  sellPricePerUnit (real, not null), createdAt (timestamp, default now)`.
- Produces: `quoteStatusEnum = pgEnum("quote_status", ["draft", "sent",
  "accepted", "rejected"])`.
- Indexes: on `quotes.customerId`, `quotes.organizationId`, a unique index
  on `quotes.accessToken` (nullable-unique — Postgres allows multiple
  nulls under a unique index, which is exactly what's needed for
  never-sent draft quotes), and on `quoteLineItems.quoteId`.
- Consumes: `customers`, `customerAddresses`, `projects`, `organizations`
  tables (read their exact column/id types from `db/schema.ts` directly —
  do not guess).

- [ ] Write `db/schema-quotes.test.ts` asserting: a quote can be inserted
      with a customer and no address; `accessToken` can be null for
      multiple draft quotes without a unique-constraint violation (insert
      at least two quotes with `accessToken: null` in the same test and
      confirm both succeed); a `quote_line_items` row requires `quoteId`;
      deleting a quote's organization is blocked while quote rows
      reference it (FK integrity), same style assertion
      `db/schema-customers.test.ts` already makes for its own tables.
- [ ] Run the test, confirm it fails (tables don't exist yet).
- [ ] Add `quoteStatusEnum`, `quotes`, `quoteLineItems` to `db/schema.ts`,
      following this file's existing conventions exactly (see
      `customers`/`customerAddresses`/`projects` for the index/FK
      patterns to copy).
- [ ] Run `npm run db:generate`, inspect the generated SQL, confirm it's
      purely additive (two new tables, no column changes to existing
      ones).
- [ ] Run `npm run db:migrate` against the dev database.
- [ ] Run the schema test, confirm it passes.
- [ ] Update `db/seed.ts`'s delete order: add `quoteLineItems` and
      `quotes` deletes, positioned after `projects` (quotes reference
      customers/customerAddresses/projects) and before the customer-
      domain tables' own deletes (quotes reference customers, so quotes
      must go first) — read the current delete order in `db/seed.ts`
      carefully before placing these; get the FK direction right rather
      than guessing.
- [ ] Commit.

---

### Task 2: Quote calculations

**Files:**
- Create: `lib/quote-calculations.ts`
- Test: `lib/quote-calculations.test.ts`

**Interfaces:**
- Produces: `type QuoteLineItemInput = { quantity: number; costPricePerUnit:
  number; sellPricePerUnit: number }`.
- Produces: `computeLineTotals(item: QuoteLineItemInput): { costTotal:
  number; sellTotal: number }`.
- Produces: `type QuoteTotals = { costTotal: number; sellTotal: number;
  discountedSellTotal: number; coverageAmount: number; coveragePercent:
  number; vatAmount: number; totalInclVat: number }`.
- Produces: `computeQuoteTotals(lineItems: QuoteLineItemInput[],
  discountPercent: number | null): QuoteTotals`. `coverageAmount` =
  `discountedSellTotal - costTotal`. `coveragePercent` =
  `(coverageAmount / discountedSellTotal) * 100` (0 if
  `discountedSellTotal` is 0 — avoid a divide-by-zero `NaN`/`Infinity`).
  `vatAmount` = `discountedSellTotal * 0.25`. `totalInclVat` =
  `discountedSellTotal + vatAmount`.
- Consumed by: `lib/data/quotes.ts` (Task 3), `lib/quote-pdf.tsx` (Task 5),
  the owner UI (Task 11), the public accept page (Task 13) — this is the
  one place all four render totals from, so every caller must use this
  module rather than recomputing inline.

- [ ] Write the Review Focus "worked example" test first, verbatim from
      the spec: four line items (120 × cost 300/sell 550; 1 × cost 40000/
      sell 52000; 1 × cost 8000/sell 10000; 1 × cost 2000/sell 3000),
      `discountPercent: null`, assert `costTotal === 86000`, `sellTotal
      === 131000`, `coverageAmount === 45000`, `coveragePercent` is
      approximately `34.35` (use `toBeCloseTo(34.35, 2)`), `vatAmount ===
      32750`, `totalInclVat === 163750`.
- [ ] Run it, confirm it fails (module doesn't exist).
- [ ] Implement `computeLineTotals` and `computeQuoteTotals`.
- [ ] Run it, confirm it passes.
- [ ] Add tests for: a 10% `discountPercent` (confirm VAT and coverage are
      computed on the *discounted* total, not the pre-discount one); a
      quote with zero line items (`discountedSellTotal` 0 — confirm
      `coveragePercent` is `0`, not `NaN`); a negative-coverage case
      (sell price below cost price on a line — confirm it's allowed to
      compute a negative `coverageAmount`/`coveragePercent` rather than
      throwing, since flagging that in the UI is a presentation concern,
      not this module's).
- [ ] Commit.

---

### Task 3: `lib/data/quotes.ts` — core CRUD

**Files:**
- Create: `lib/data/quotes.ts`
- Test: `lib/data/quotes.test.ts`

**Interfaces:**
- Consumes: `AppSession` from `lib/data/session.ts`; `computeQuoteTotals`
  from Task 2 (for any convenience total-including getter, optional —
  the UI may also call it directly against raw line items).
- Produces: `export type Quote = typeof quotes.$inferSelect` (re-exported),
  `export type QuoteLineItem = typeof quoteLineItems.$inferSelect`.
- Produces: `export type CreateQuoteInput = { customerId: number;
  customerAddressId?: number | null; title: string; discountPercent?:
  number | null; lineItems: { description: string; category?: string |
  null; quantity: number; unit?: string | null; costPricePerUnit: number;
  sellPricePerUnit: number }[] }`.
- Produces: `createQuote(session: AppSession, data: CreateQuoteInput):
  Promise<Quote>` — `requireOwner(session)`; checks `customerId` (and
  `customerAddressId` if present, and that it belongs to that
  `customerId`, same pair-check `projects` already enforces) belongs to
  `session.user.organizationId`, throws otherwise; generates
  `quoteNumber` as `"<currentYear>-<4-digit sequence>"`, the sequence
  being `1 + ` the highest existing sequence for this organization and
  year (query existing `quotes` rows for this org whose `quoteNumber`
  starts with the current year, parse the suffix, take the max); inserts
  the quote row (`version: 1`, `status: "draft"`) and all line items in
  one transaction (`db.transaction`).
- Produces: `getQuoteDetail(session: AppSession, quoteId: number):
  Promise<Quote & { lineItems: QuoteLineItem[] }>` — org-checked, throws
  if not found or wrong organization (never distinguish the two error
  messages — same "Not authorized"/"not found" convention
  `getProjectDetail` already uses).
- Produces: `listQuotes(session: AppSession): Promise<Quote[]>` —
  org-scoped, ordered newest first (`desc(quotes.id)`, matching the
  ordering convention the final review asked `listCustomers`/
  `listInquiries` to adopt).
- Produces: `type UpdateQuoteDraftInput = Omit<CreateQuoteInput,
  "customerId"> & { customerId?: number }` (customer can be changed on a
  draft; once sent, see Task 6 — updating is draft-only). `
  updateQuoteDraft(session: AppSession, quoteId: number, data:
  UpdateQuoteDraftInput): Promise<Quote>` — throws if the quote's current
  `status !== "draft"` ("Kun kladder kan redigeres" or similar); replaces
  all line items for this quote (delete + re-insert in the same
  transaction — simpler and safer than diffing an edited line-item array
  against stored rows) and updates the quote's own fields.

- [ ] Write a failing test for `createQuote`: creates a quote with two
      line items for a customer in the caller's own organization, asserts
      the returned quote has `status: "draft"`, `version: 1`, a
      `quoteNumber` matching `/^\d{4}-\d{4}$/`, and that
      `getQuoteDetail` returns both line items.
- [ ] Run it, confirm it fails.
- [ ] Implement `createQuote` and `getQuoteDetail`.
- [ ] Run it, confirm it passes.
- [ ] Write a failing test: `createQuote` with a `customerId` belonging to
      a different organization throws and inserts no row (check via a
      direct `db.select` count, same assertion style
      `cross-tenant-isolation.test.ts` already uses elsewhere).
- [ ] Run, confirm fails, implement the org check, confirm passes.
- [ ] Write a failing test: `createQuote` with a `customerAddressId` that
      belongs to a *different* customer than the given `customerId`
      (both in the caller's own org) throws — same mismatched-pair rule
      `createProject`/`updateProject` already enforce.
- [ ] Run, confirm fails, implement, confirm passes.
- [ ] Write a failing test: two quotes created for the same organization
      in the same year get sequential `quoteNumber`s (e.g. `"2027-0001"`,
      `"2027-0002"`); a quote created for a *different* organization in
      the same year independently starts its own sequence at `"-0001"`.
- [ ] Run, confirm fails, implement the per-org-per-year sequence,
      confirm passes.
- [ ] Write a failing test for `updateQuoteDraft`: updates a draft's title
      and replaces its line items entirely (fewer lines than before);
      confirm the old lines are gone and only the new ones exist.
- [ ] Run, confirm fails, implement, confirm passes.
- [ ] Write a failing test: `updateQuoteDraft` on a quote whose status is
      not `"draft"` throws and changes nothing.
- [ ] Run, confirm fails, implement, confirm passes.
- [ ] Write a failing test for `listQuotes`: returns only the caller's
      organization's quotes, newest first.
- [ ] Run, confirm fails, implement, confirm passes.
- [ ] Commit.

---

### Task 4: Versions and duplication

**Files:**
- Modify: `lib/data/quotes.ts`
- Modify: `lib/data/quotes.test.ts`

**Interfaces:**
- Consumes: `createQuote`, `getQuoteDetail` from Task 3.
- Produces: `createNewVersion(session: AppSession, quoteId: number):
  Promise<Quote>` — org-checked; throws if the source quote's status is
  `"draft"` (a draft is already editable in place — a new version is for
  revising something already sent/accepted/rejected); inserts a new
  `quotes` row with the same `quoteNumber`, `version: <source + 1>`,
  `status: "draft"`, copying `customerId`/`customerAddressId`/`title`/
  `discountPercent` and a fresh copy of all line items; the new row has
  no `accessToken`/`sentAt`/`respondedAt`/`projectId` (a new version is
  its own fresh lifecycle).
- Produces: `listQuoteVersions(session: AppSession, quoteNumber: string):
  Promise<Quote[]>` — org-checked (quoteNumber alone isn't org-scoped
  information, so this must still filter by the caller's
  `organizationId`), all versions of one quote number, oldest first.
- Produces: `duplicateQuote(session: AppSession, quoteId: number,
  targetCustomerId: number, targetCustomerAddressId?: number | null):
  Promise<Quote>` — org-checked on both the source quote and the target
  customer/address; creates a brand-new quote (new `quoteNumber`,
  `version: 1`) for `targetCustomerId`, copying the source's `title`,
  `discountPercent`, and line items. This is the "optionally duplicate a
  previous tilbud" substitute for templates the spec calls out — it may
  target the *same* customer (a quick re-quote) or a different one.

- [ ] Write a failing test: `createNewVersion` on a `"sent"` quote creates
      a second row, same `quoteNumber`, `version: 2`, `status: "draft"`,
      with its own copy of the line items (editing the new version's
      lines does not change the original's).
- [ ] Run, confirm fails, implement, confirm passes.
- [ ] Write a failing test: `createNewVersion` on a `"draft"` quote
      throws.
- [ ] Run, confirm fails, implement, confirm passes.
- [ ] Write a failing test: `listQuoteVersions` returns all versions of
      one `quoteNumber` oldest-first, and returns nothing for a
      `quoteNumber` that belongs to a different organization even if it
      happens to collide as a bare string (construct this case
      explicitly, since `quoteNumber` is only unique per-organization-
      per-year, not globally).
- [ ] Run, confirm fails, implement, confirm passes.
- [ ] Write a failing test: `duplicateQuote` to the same customer
      produces a new quote with a different `quoteNumber` and `version:
      1`, same line items; `duplicateQuote` to a different customer in
      the same org works the same way; `duplicateQuote` to a customer in
      a different organization throws.
- [ ] Run, confirm fails, implement, confirm passes.
- [ ] Commit.

---

### Task 5: PDF generation

**Files:**
- Add dependency: `@react-pdf/renderer` (`npm install @react-pdf/renderer`)
- Create: `lib/quote-pdf.tsx`
- Test: `lib/quote-pdf.test.ts`

**Interfaces:**
- Consumes: `Quote`, `QuoteLineItem` types from `lib/data/quotes.ts`;
  `computeQuoteTotals` from `lib/quote-calculations.ts`; the customer's
  `name`/address for the document header (pass these in explicitly as
  plain strings rather than re-querying inside this module — keep it a
  pure rendering function, not a data-access one).
- Produces: `type QuotePdfData = { quote: Pick<Quote, "quoteNumber" |
  "version" | "title" | "discountPercent">; customerName: string;
  customerAddress: string | null; lineItems: QuoteLineItem[] }`.
- Produces: `async function renderQuotePdf(data: QuotePdfData):
  Promise<Buffer>` — renders a one-or-more-page PDF: header (Nogh, quote
  number + version, title, date), customer name/address, a line-item
  table (description, quantity, unit, sell price per unit, line sell
  total — cost prices are internal and never appear on the customer-
  facing PDF), the totals block (sell total, discount if any, VAT,
  total incl. VAT — again no cost price or dækningsgrad, that's an
  owner-only number, never shown to the customer).

- [ ] Write a failing test: `renderQuotePdf` with a minimal
      `QuotePdfData` resolves to a non-empty `Buffer` whose first bytes
      are the PDF magic number (`%PDF`).
- [ ] Run it, confirm it fails (module doesn't exist / dependency not
      installed yet).
- [ ] Install `@react-pdf/renderer`, implement `renderQuotePdf`.
- [ ] Run it, confirm it passes.
- [ ] Write a failing test asserting the rendered PDF's extracted text
      (use `@react-pdf/renderer`'s own render-to-string/buffer and a
      simple text-search, or pdf-parse if already reachable — pick
      whichever is simplest; do not add a new heavy parsing dependency
      just for this one test if a simpler check suffices) does NOT
      contain any cost-price number from the input, confirming the
      customer-facing PDF never leaks internal cost/coverage data.
- [ ] Run, confirm fails, fix the template, confirm passes.
- [ ] Commit.

---

### Task 6: Sending a quote

**Files:**
- Modify: `lib/data/quotes.ts`
- Modify: `lib/data/quotes.test.ts`

**Interfaces:**
- Consumes: `renderQuotePdf` (Task 5), `sendEmail` from `lib/email.ts`
  (same function `lib/data/customer-communications.ts` already wraps —
  read that file first for the exact call shape, including how it
  attaches to `customer_communications` logging, and follow the same
  convention for quotes: log a `customer_communications` row for a sent
  quote too, `channel: "email"`, so it shows up in the customer's
  existing communication history alongside everything else).
- Produces: `sendQuote(session: AppSession, quoteId: number):
  Promise<Quote>` — `requireOwner`, org-checked; throws if the quote has
  no line items, or if its customer has no email address (a Danish error
  message — can't send a quote nowhere); generates a fresh `accessToken`
  (`crypto.randomBytes(32).toString("base64url")`), sets `status:
  "sent"`, `sentAt: now`, `followUpAt: now + 5 days` (pick a sensible
  default — document it as a constant,
  `QUOTE_FOLLOW_UP_DELAY_DAYS = 5`, not a magic number inline); renders
  the PDF via `renderQuotePdf`; sends an email to the customer's primary
  contact/customer email with the PDF attached and a link to
  `${baseUrl}/tilbud/${accessToken}` in the body (same
  `NEXT_PUBLIC_APP_URL`-style base-URL convention this codebase already
  uses elsewhere for links in emails — check `lib/data/customer-
  communications.ts`/`henvendelser/actions.ts` for the exact env var
  name already established, don't invent a new one); logs a
  `customer_communications` row; if the email send fails (the `{ ok:
  false }` shape `lib/email.ts` returns, per the recent fix wave), the
  quote's status is NOT advanced to `"sent"` and no token is persisted —
  surface the failure to the caller instead.
- Produces: a re-send of an already-`"sent"` quote is allowed (same
  function, callable again) and regenerates the token, invalidating the
  old one (Review Focus item 1) — this does NOT create a new version;
  it's the same quote, same status, just a fresh link and a fresh email.

- [ ] Write a failing test: `sendQuote` on a draft with line items and a
      customer that has an email sets `status: "sent"`, a non-null
      `accessToken` and `sentAt`, and a `followUpAt` 5 days out; asserts
      `sendEmail` (mocked, same pattern as `lib/data/customer-
      communications.test.ts`) was called once with the customer's email
      and a body containing the generated token.
- [ ] Run, confirm fails, implement, confirm passes.
- [ ] Write a failing test (Review Focus item 1): calling `sendQuote`
      again on the same quote generates a *different* `accessToken` than
      before, and the previous token no longer resolves via
      `getQuoteByToken` (this test can be written now against a
      not-yet-implemented `getQuoteByToken` stub if Task 7 hasn't landed
      — reorder if needed, or write this specific assertion as part of
      Task 7 instead and note the cross-reference here; use your
      judgment on the cleanest split, it's fine either way as long as
      the assertion exists once by the end of Task 7).
- [ ] Write a failing test: `sendQuote` on a quote with no line items
      throws and sends no email.
- [ ] Write a failing test: `sendQuote` on a quote whose customer has no
      email throws and sends no email.
- [ ] Write a failing test: a quote in a different organization than the
      caller throws (`sendQuote` is still owner/org-scoped even though
      what it produces is a public link).
- [ ] Run all, confirm the right ones fail, implement the remaining
      pieces, confirm all pass.
- [ ] Commit.

---

### Task 7: Public token-based accept/reject

**Files:**
- Modify: `lib/data/quotes.ts`
- Modify: `lib/data/quotes.test.ts`

**Interfaces:**
- Consumes: `createProject` from `lib/data/projects.ts` (exact signature —
  read it, don't guess; it is not `Partial<>` on `name`/`address` per the
  prior module's own hard-won lesson).
- Produces: `getQuoteByToken(token: string): Promise<(Quote & {
  lineItems: QuoteLineItem[]; customerName: string; customerAddress:
  string | null }) | null>` — **no `AppSession` parameter at all**, the
  token is the sole lookup key; returns `null` for an unknown token, an
  already-superseded token (Review Focus item 1), or a token whose quote
  has since been converted/rejected in a way that should no longer be
  viewable (your call whether an already-accepted quote's token should
  still resolve read-only to show a "already accepted" confirmation
  state, vs. return null — pick the one that gives the best customer
  experience for "I clicked an old email link", document the choice as
  a comment, and make the public page in Task 13 match it).
- Produces: `acceptQuoteByToken(token: string, respondedByName: string,
  respondedByIp: string): Promise<{ quote: Quote; project: { id: number
  } }>` — resolves the token the same way `getQuoteByToken` does; throws
  (does not silently no-op) if the quote's status is not `"sent"`
  (Review Focus item 3 — exactly-once acceptance); in one transaction:
  sets `status: "accepted"`, `respondedAt`, `respondedByName`,
  `respondedByIp`; calls `createProject` with the quote's `title` as the
  project `name`, the resolved `customerAddress` (or a sensible fallback
  if null — the owner's own address-entry convention, check what
  `createProject` currently requires for `address` when no customer
  address exists) as `address`, `customerId`, `customerAddressId`; sets
  the quote's `projectId` to the new project's id.
- Produces: `rejectQuoteByToken(token: string, respondedByName: string,
  respondedByIp: string, rejectionReason?: string | null): Promise<Quote>`
  — same resolution and exactly-once rule as accept, sets `status:
  "rejected"`, `respondedAt`, `respondedByName`, `respondedByIp`,
  `rejectionReason`.

- [ ] Write a failing test: `getQuoteByToken` with a valid, freshly-sent
      token returns the quote with its line items and the customer's
      name/address; with an unknown token returns `null`.
- [ ] Run, confirm fails, implement, confirm passes.
- [ ] Write the Review Focus test (item 1): after `sendQuote` is called a
      second time on the same quote, the *original* token's
      `getQuoteByToken` call returns `null` (or the chosen "superseded"
      state — match whatever Task 7's own `getQuoteByToken` doc comment
      decided), while the new token resolves correctly.
- [ ] Run, confirm fails, implement, confirm passes.
- [ ] Write a failing test (Review Focus item 2, cross-tenant): a token
      for organization A's quote never resolves organization B's data
      under any constructed input — there is no session to even attempt
      a cross-org call with here, so this test instead confirms the
      lookup is strictly scoped to the exact `accessToken` row and
      nothing else (e.g. confirm two orgs can have quotes with
      colliding `quoteNumber`s and `getQuoteByToken` still returns the
      right one for each token).
- [ ] Write a failing test: `acceptQuoteByToken` on a valid `"sent"` quote
      creates a project with the right name/address/customer link,
      returns its id, and the quote's own `status` becomes `"accepted"`
      with `respondedAt`/`respondedByName`/`respondedByIp` set.
- [ ] Run, confirm fails, implement, confirm passes.
- [ ] Write the Review Focus test (item 3): calling `acceptQuoteByToken`
      a second time on an already-accepted quote throws and creates no
      second project (assert the project count for that quote's
      customer is still exactly 1).
- [ ] Run, confirm fails, implement, confirm passes.
- [ ] Write a failing test: `rejectQuoteByToken` sets `status: "rejected"`
      with the given reason, and a second call (accept or reject) on an
      already-rejected quote throws.
- [ ] Run, confirm fails, implement, confirm passes.
- [ ] Commit.

---

### Task 8: Follow-up

**Files:**
- Modify: `lib/data/quotes.ts`
- Modify: `lib/data/quotes.test.ts`

**Interfaces:**
- Consumes: `sendEmail`/`sendSms` wrappers, same pattern
  `lib/data/customer-inquiries.ts`'s `getOverdueFollowUps`/follow-up send
  already established — read that file first and mirror its shape for
  quotes rather than inventing a new one.
- Produces: `getOverdueQuoteFollowUps(session: AppSession):
  Promise<Quote[]>` — org-scoped, `status === "sent"` and `followUpAt` in
  the past.
- Produces: `sendQuoteFollowUp(session: AppSession, quoteId: number):
  Promise<Quote>` — org-checked; throws if the quote's status isn't
  `"sent"`; sends a short reminder email (reusing the existing
  `accessToken`, not a new one — a follow-up is not a re-send, the
  original link is still valid) via `sendEmail`, logs a
  `customer_communications` row, and reschedules `followUpAt` forward by
  `QUOTE_FOLLOW_UP_DELAY_DAYS` again from now.

- [ ] Write a failing test: `getOverdueQuoteFollowUps` returns a sent
      quote whose `followUpAt` is in the past, excludes one whose
      `followUpAt` is in the future, and excludes one that's already
      `"accepted"`/`"rejected"` even if its stale `followUpAt` is in the
      past.
- [ ] Run, confirm fails, implement, confirm passes.
- [ ] Write a failing test: `sendQuoteFollowUp` sends an email, logs a
      communication row, and reschedules `followUpAt` to a later date
      than the one it had.
- [ ] Run, confirm fails, implement, confirm passes.
- [ ] Write a failing test: `sendQuoteFollowUp` on a non-`"sent"` quote
      throws.
- [ ] Run, confirm fails, implement, confirm passes.
- [ ] Commit.

---

### Task 9: Owner-facing validation and server actions

**Files:**
- Create: `app/(owner)/tilbud/validation.ts`
- Create: `app/(owner)/tilbud/actions.ts`
- Test: `app/(owner)/tilbud/validation.test.ts`
- Test: `app/(owner)/tilbud/actions.test.ts`

**Interfaces:**
- Consumes: every function from `lib/data/quotes.ts` (Tasks 3, 4, 6, 8);
  `requireOwnerSession` from `lib/data/session.ts`.
- Produces: a Zod schema for creating/updating a quote's top-level fields
  (`customerId`, `customerAddressId`, `title`, `discountPercent`) plus a
  schema for one line item (`description`, `category`, `quantity`,
  `unit`, `costPricePerUnit`, `sellPricePerUnit`) — mirror
  `app/(owner)/kunder/validation.ts`'s style (coercion from `FormData`
  where relevant) but note the line items array won't come from a plain
  `FormData` the same way a flat form does — the UI (Task 11) will most
  naturally post structured JSON for this one (a line-item table isn't a
  single flat form), so these actions should accept typed arguments
  directly rather than parsing `FormData`, same as how some existing
  owner actions in this codebase already take typed arguments instead of
  a raw `FormData` — check an existing example (e.g. an action that takes
  a typed object already) before deciding, and follow that precedent.
- Produces: server actions wrapping each `lib/data/quotes.ts` function:
  `createQuoteAction`, `updateQuoteDraftAction`, `createNewVersionAction`,
  `duplicateQuoteAction`, `sendQuoteAction`, `sendQuoteFollowUpAction` —
  each validates its input, calls `requireOwnerSession()`, calls the
  matching `lib/data/quotes.ts` function, `revalidatePath("/tilbud")` (and
  the specific quote's own path) on success, returns `{ data } | { error
  }` same shape every other action module in this codebase already uses.

- [ ] Write failing validation tests for the top-level quote schema and
      line-item schema (valid input parses; a negative `quantity` /
      `costPricePerUnit` / `sellPricePerUnit` is rejected; a
      `discountPercent` outside 0–100 is rejected, mirroring
      `createCustomerSchema`'s existing discount rule).
- [ ] Run, confirm fail, implement, confirm pass.
- [ ] Write failing action tests (mock `lib/data/quotes.ts`, same pattern
      `app/(owner)/projekter/actions.test.ts` already uses) for each
      action: happy path calls the right data-layer function with the
      right arguments and returns `{ data }`; the data-layer function
      throwing is caught and returned as `{ error: message }`.
- [ ] Run, confirm fail, implement, confirm pass.
- [ ] Commit.

---

### Task 10: Owner UI — quote list + nav

**Files:**
- Create: `app/(owner)/tilbud/page.tsx`
- Create: `components/quotes/quote-list.tsx`
- Create: `components/quotes/quote-status-badge.tsx`
- Modify: `components/sidebar-v2.tsx` (add a "Tilbud" nav entry —
  **do this in this task, not as an afterthought**; the final review of
  the prior module found a shipped page with no nav link to it at all)
- Modify: `middleware.ts` (add `/tilbud` to `OWNER_PREFIXES` — it's an
  owner-only authenticated route; the *public* `/tilbud/[token]` route
  from Task 13 is a different, unauthenticated path and must NOT be
  added here — re-read `middleware.ts`'s existing `PUBLIC_PATHS`/
  `PUBLIC_PREFIXES` pattern before touching it, since `/tilbud` and
  `/tilbud/[token]` share a prefix but need opposite treatment; a prefix
  match alone would wrongly gate the public page behind login)
- Test: `components/quotes/quote-list.test.tsx`

**Interfaces:**
- Consumes: `listQuotes` from `lib/data/quotes.ts`.
- Produces: a list page showing quote number, version, customer name,
  title, status badge, sell total (computed via `computeQuoteTotals`),
  sent date — linking each row to `/tilbud/[id]`. A "Nyt tilbud" button
  linking to a creation flow (Task 11 decides whether that's a separate
  route or a dialog — Task 10 just needs the link target to exist by the
  time Task 11 lands; use your judgment on the exact target path and
  note it here isn't binding).

- [ ] Write a failing component test asserting the list renders quotes
      with their status badges and totals, and an empty state when there
      are none.
- [ ] Run, confirm fail, implement `quote-status-badge.tsx` and
      `quote-list.tsx`, confirm pass.
- [ ] Wire `app/(owner)/tilbud/page.tsx` to fetch via `listQuotes` and
      render `QuoteList`.
- [ ] Add the sidebar nav entry and the `middleware.ts` owner-prefix
      entry, being careful about the public-route carve-out described
      above.
- [ ] Commit.

---

### Task 11: Owner UI — quote editor (create/edit a draft)

**Files:**
- Create: `app/(owner)/tilbud/ny/page.tsx` (or fold creation into
  `[id]/page.tsx` with an `id === "ny"` special case — your call, note
  which you picked and why; a dedicated route is simpler to reason
  about and is the better default unless something concrete argues
  otherwise)
- Create: `app/(owner)/tilbud/[id]/page.tsx`
- Create: `components/quotes/quote-editor.tsx` (customer/address picker —
  reuse the same cascading customer→address pattern
  `new-project-dialog.tsx`/`edit-project-dialog.tsx` already built; title;
  discount; a line-item table: add/remove/reorder rows, each with
  description/category/quantity/unit/cost/sell)
- Create: `components/quotes/quote-totals-card.tsx` (renders
  `computeQuoteTotals`'s output — cost total, sell total, dækningsbidrag,
  dækningsgrad %, VAT, total incl. VAT, all owner-only numbers)
- Test: `components/quotes/quote-editor.test.tsx`
- Test: `components/quotes/quote-totals-card.test.tsx`

**Interfaces:**
- Consumes: `createQuoteAction`, `updateQuoteDraftAction` (Task 9);
  `listCustomers`, `listAddressesForCustomer`/`listCustomerAddressesAction`
  (customers-foundation, already exists — reuse, don't reimplement);
  `computeQuoteTotals` (Task 2).
- Produces: a working create/edit flow for a draft quote; totals update
  live as line items change (client-side, calling
  `computeQuoteTotals` directly — it's a pure function, safe to import
  into a client component).

- [ ] Write a failing test for `quote-totals-card.tsx`: given a fixed set
      of line items and a discount, renders the exact numbers
      `computeQuoteTotals` would produce (reuse the Review Focus worked
      example's numbers here too, for a concrete assertion).
- [ ] Run, confirm fail, implement, confirm pass.
- [ ] Write a failing test for `quote-editor.tsx`: adding a line item row
      updates the rendered totals; removing one does too; submitting
      calls `createQuoteAction`/`updateQuoteDraftAction` with the
      expected shape.
- [ ] Run, confirm fail, implement, confirm pass.
- [ ] Wire the two page files.
- [ ] Commit.

---

### Task 12: Owner UI — send, version history, duplicate

**Files:**
- Create: `components/quotes/send-quote-dialog.tsx`
- Create: `components/quotes/quote-version-history.tsx`
- Create: `components/quotes/duplicate-quote-dialog.tsx`
- Modify: `app/(owner)/tilbud/[id]/page.tsx` (render these alongside the
  editor/totals from Task 11 — the detail page's full picture)
- Test: component tests for each new component

**Interfaces:**
- Consumes: `sendQuoteAction`, `sendQuoteFollowUpAction`,
  `createNewVersionAction`, `duplicateQuoteAction` (Task 9);
  `listQuoteVersions` (Task 4, needs a thin action wrapper added here if
  Task 9 didn't already add one — check first).
- Produces: a send button/dialog (confirms the customer has an email,
  shows a preview of what will be sent, confirms send); a version-history
  list (quote number, each version, its status, a link to view each);
  a duplicate-to-customer dialog (customer picker, submits
  `duplicateQuoteAction`, navigates to the new quote).

- [ ] Write failing tests for each new component's core interaction
      (opening the send dialog and confirming calls `sendQuoteAction`;
      the version history renders every version with its status; the
      duplicate dialog's customer picker submits the right ids).
- [ ] Run, confirm fail, implement each, confirm pass.
- [ ] Wire all three into `app/(owner)/tilbud/[id]/page.tsx`.
- [ ] Commit.

---

### Task 13: Public accept/reject page

**Files:**
- Create: `app/tilbud/[token]/page.tsx`
- Create: `app/tilbud/[token]/actions.ts`
- Create: `components/quotes/public-quote-view.tsx`
- Create: `components/quotes/accept-reject-form.tsx`
- Modify: `middleware.ts` (add `/tilbud/` — note the trailing structure:
  this needs to be public while plain `/tilbud` (no further segment,
  Task 10's owner list) stays gated — read how `PUBLIC_PREFIXES` already
  handles `/opret-konto` for the analogous case and adapt that pattern
  rather than a broad prefix match that would also expose the owner list)
- Test: `app/tilbud/[token]/actions.test.ts`
- Test: `components/quotes/public-quote-view.test.tsx`

**Interfaces:**
- Consumes: `getQuoteByToken`, `acceptQuoteByToken`, `rejectQuoteByToken`
  (Task 7).
- Produces: `app/tilbud/[token]/page.tsx` — a Server Component, no
  `auth()` check inside it (this page is intentionally public), calls
  `getQuoteByToken(params.token)`, `notFound()` if `null`; renders
  `PublicQuoteView` (quote number/title, customer name, line items —
  *sell* prices only, never cost — totals via `computeQuoteTotals`, a
  link to download the PDF) plus `AcceptRejectForm` when the quote's
  status is still `"sent"` (and a simple "already besvaret"/thank-you
  state otherwise, matching whatever Task 7 chose for a superseded/
  already-responded token).
- Produces: server actions `acceptQuoteAction(token: string, name:
  string)` and `rejectQuoteAction(token: string, name: string, reason?:
  string)` in `app/tilbud/[token]/actions.ts` — reading the caller's IP
  from the request (Next.js server actions can read headers via
  `headers()`; use the standard `x-forwarded-for` header, falling back to
  a sensible default string like `"unknown"` if absent — don't throw if
  the IP can't be determined, it's an audit-trail nicety, not a
  correctness requirement) and calling `acceptQuoteByToken`/
  `rejectQuoteByToken`, `revalidatePath` the token's own page on success.
- Produces: a PDF download — simplest correct option: a route handler
  `app/tilbud/[token]/pdf/route.ts` (`GET`) that re-resolves the token via
  `getQuoteByToken`, 404s the same way the page does for an invalid
  token, and streams `renderQuotePdf`'s output with a `Content-Type:
  application/pdf` header — not a pre-generated stored file, so a PDF
  always reflects the quote's current state even if viewed before vs.
  after a status change.

- [ ] Write a failing test: `acceptQuoteAction` with a valid token and a
      name calls `acceptQuoteByToken` with that name and some IP string,
      returns success.
- [ ] Run, confirm fail, implement, confirm pass.
- [ ] Write a failing test: `rejectQuoteAction` similarly, with an
      optional reason.
- [ ] Run, confirm fail, implement, confirm pass.
- [ ] Write a failing test: an invalid token passed to either action
      returns a clean `{ error }`, never throws an unhandled exception
      up to Next.js's own error boundary.
- [ ] Run, confirm fail, implement, confirm pass.
- [ ] Write a failing component test for `public-quote-view.tsx`:
      renders sell prices and totals, asserts cost prices/dækningsgrad
      never appear anywhere in the rendered output (same anti-leak
      assertion as the PDF's own test in Task 5).
- [ ] Run, confirm fail, implement, confirm pass.
- [ ] Wire `page.tsx` and the `pdf/route.ts` handler.
- [ ] Update `middleware.ts`'s public-route handling for `/tilbud/
      [token]` and its `/pdf` sub-path, confirmed NOT to also expose
      `/tilbud` (the owner list) or `/tilbud/ny`/`/tilbud/[id]` (the
      owner editor) — write this check as an explicit test or a manual
      curl-based verification step, your call, but confirm it, don't
      assume the prefix logic is right by inspection alone.
- [ ] Commit.

---

### Task 14: Follow-up surfacing on the owner side

**Files:**
- Modify: `app/(owner)/tilbud/page.tsx` or `app/(owner)/dashboard/page.tsx`
  (your call which is the better home — check how the existing
  inquiries overdue-follow-up banner is surfaced today, in `app/(owner)/
  henvendelser/page.tsx` or the dashboard, and follow that same
  placement convention for consistency rather than inventing a new
  pattern)
- Modify: whichever component already renders the inquiries' overdue
  banner, or create an equivalent `components/quotes/overdue-follow-ups-
  banner.tsx` if the existing one isn't easily shared
- Test: a test for the new/modified banner

**Interfaces:**
- Consumes: `getOverdueQuoteFollowUps` (Task 8).

- [ ] Write a failing test asserting the banner renders when
      `getOverdueQuoteFollowUps` returns rows, and renders nothing when
      it returns an empty array.
- [ ] Run, confirm fail, implement, confirm pass.
- [ ] Wire it into the chosen page.
- [ ] Commit.

---

### Task 15: Cross-tenant isolation coverage

**Files:**
- Modify: `lib/data/cross-tenant-isolation.test.ts`

**Interfaces:**
- Consumes: every exported function from `lib/data/quotes.ts`.

- [ ] Extend `seedOrg`/`teardownOrg` in this file to also seed/tear down
      one quote (with a line item) per organization, in the correct FK
      order (quote line items before the quote itself; the quote before
      its customer, since the quote references the customer).
- [ ] Add a test: no `lib/data` owner-wide read function (`listQuotes`)
      leaks organization B's rows into organization A's session's
      results — extend the existing combined "no lib/data owner-wide
      read function leaks..." test rather than writing a new one, same
      convention Task 16 of the prior module followed.
- [ ] Add a test: `getQuoteDetail`/`updateQuoteDraft`/`sendQuote`/
      `sendQuoteFollowUp`/`createNewVersion`/`duplicateQuote` all throw
      for a cross-organization quote id even for an owner of the
      *other* organization.
- [ ] Add a test: `createQuote`/`duplicateQuote` reject a foreign
      `customerId` or `customerAddressId` and create no row (mirror the
      exact pattern Task 16 of the prior module used for
      `createProject`/`updateProject`).
- [ ] Add the Review Focus test for the public/token path: seed two
      organizations' quotes, confirm `getQuoteByToken`/
      `acceptQuoteByToken`/`rejectQuoteByToken` with organization B's
      token never resolves or mutates organization A's data, and
      vice versa — this is the one path in this whole plan with *no*
      session to check, so this test is this plan's single most
      important one; do not treat it as "the same test again", write it
      deliberately.
- [ ] Run the whole file, confirm all pass.
- [ ] Commit.

---

### Task 16: Final docs and seed/migration sanity

**Files:**
- Modify: `CLAUDE.md` (add a "Tilbud foundation" Phase-status entry,
  matching the style the prior module's own final-review fix added for
  "Organizations foundation"/"Customers foundation"; document the new
  `@react-pdf/renderer` dependency and the public `/tilbud/[token]`
  route's unauthenticated nature in the Architecture section)
- Verify: `npm run db:seed` still completes successfully end-to-end
  against the dev database after Task 1's delete-order changes (actually
  run it, don't just read the code — this exact class of bug shipped
  silently in the prior module until a full-suite run surfaced it)

- [ ] Run `npm run db:seed`, confirm it completes without error.
- [ ] Update `CLAUDE.md`.
- [ ] Run the full suite (`npm test`) and `npx tsc --noEmit` one more
      time, confirm both clean.
- [ ] Commit.
