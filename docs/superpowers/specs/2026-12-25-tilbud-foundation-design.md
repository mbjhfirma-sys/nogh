# Tilbud (Quotes) Foundation — Design

**Status:** design, written without a live brainstorming conversation (the
owner's standing instruction this session is to keep implementing without
stopping to ask); every open question below is resolved as a documented
ruling instead. Treat each ruling as reversible — flag anything that should
be revisited.
**Relates to:** `docs/product-vision.md` §3 ("Tilbud og tilbudsberegning"),
§4 (Projektstyring — the project gets a Fakturering/Økonomi tab later, out
of scope here), §15 (digital-approval auth model — already resolved: secure
one-time link per document, not customer login accounts).

## Intent and why

Nogh's Fase 2 pipeline is `Kunde → Besigtigelse og opmåling →
Tilbudsberegning → Kundegodkendelse → Projektoprettelse → Planlægning →
Timer og materialer → Ekstraarbejde → Kvalitetssikring → Aflevering →
Fakturakladde → Regnskab`. Customers-foundation built the first link
(`Kunde`). This project builds the next three links at once, because
they're one pipeline, not three features: an owner builds a priced quote,
the customer accepts it digitally without needing an account, and
acceptance creates the real project — carrying the customer/address link
customers-foundation already built on `projects`.

Nothing downstream of this (Planlægning onward) already exists as a gap;
Projektoprettelse already works via `createProject`. This project's job is
everything upstream of that: pricing a tilbud and getting it accepted.

## Goals

- A tilbud: number + version history, line items with cost price and sell
  price per item, automatic totals (sum cost, sum sell, dækningsbidrag,
  dækningsgrad %), a quote-level discount, Danish moms (VAT) applied once
  on top, PDF export.
- Digital customer acceptance via a secure one-time link (no customer
  account) — accept or reject, with an audit trail (who, when, from which
  link/token).
- Accepting a tilbud converts it into a real project (via the existing
  `createProject`), carrying over name, address, customer, and customer
  address.
- Automatic follow-up on a sent-but-not-yet-answered tilbud, reusing the
  email/SMS sending infrastructure customers-foundation already built.
- A clear status lifecycle an owner can see at a glance: Kladde (draft) →
  Sendt → Accepteret / Afvist / Udløbet.

## Non-goals / anti-goals (v1)

These are real line items in the vision doc's §3 wishlist. Deferring them
is a judgment call, not an oversight — each is its own ruling below, with
why and what it costs if wrong.

- **Skabeloner (templates).** A template is its own entity (reusable line
  item sets, possibly per project type) with its own CRUD, versioning, and
  UI — a second full feature wrapped around the first. **Ruling:** v1 ships
  tilbud creation from scratch (optionally duplicating a previous tilbud,
  see below) without a template system. Cost if wrong: an owner repeatedly
  retypes similar line items until templates land in a follow-on; cheap to
  add later since it would sit on top of the same `quote_line_items` shape.
- **Underentreprenører as a distinct cost category.** **Ruling:** modeled
  as a line item like any other (a `category` field on each line, free text
  or a small enum — see schema below) rather than a separate subsystem.
  Cost if wrong: no dedicated subcontractor reporting view in v1; trivial
  to add a filter on `category` later since the data is already there.
- **Tilvalg/alternativer (customer-toggleable options).** Conditional
  pricing the customer picks from before accepting is a materially
  different acceptance flow (the accept page would need interactive
  recalculation) from a fixed-price accept/reject. **Ruling:** out of v1
  entirely. Cost if wrong: a customer who wants options priced separately
  gets a second tilbud instead of one with toggles — workable, not elegant;
  this is the single largest deferred item and the one most likely to need
  revisiting first.
- **Statistik over vundne/tabte tilbud.** A reporting layer on top of
  status data this project already captures (every status transition is
  timestamped). **Ruling:** the data this needs is captured from day one;
  the dashboard/report view itself is a cheap, independent follow-on once
  enough real tilbud exist to make a chart meaningful — building it now
  against zero real data would be guessing at what's worth showing.
- **Version history as full diffing/redlining.** The vision asks for
  "tilbudsnummer + versionshistorik". **Ruling:** v1 gives each new version
  of a tilbud its own row (same `quote_number`, incrementing `version`),
  so the history exists and is queryable, but there is no UI diff between
  versions in v1 — just a list of past versions, each viewable in full.

## Constraints

- Everything scoped by `organization_id`, same as every table customers-
  foundation added — no exception.
- Danish user-facing copy, English code/comments/identifiers.
- Tests hit the real shared Neon dev database (no mocking layer) — same
  cleanup discipline as every prior module: scoped `afterEach`, a
  dedicated organization per test file where a broad read (e.g.
  `listQuotes`) could otherwise sweep up another concurrently-running
  test's rows.
- The one-time-link accept page is this platform's **first** unauthenticated,
  customer-facing page that exposes real business data (a priced quote) —
  materially more sensitive than the public marketing pages. Its token
  must be unguessable and single-purpose (scoped to exactly one tilbud,
  not a general customer login), and expire.
- No real payment or financial provider integration happens here — this
  project stops at "tilbud accepted → project created". Fakturering
  (§10) is its own future module.

## Decisions made as the builder's call

- **PDF generation library: `@react-pdf/renderer`.** Server-side PDF
  generation from React components, pure-JS (no headless-browser process
  to manage, unlike Puppeteer/Playwright), actively maintained, and the
  simplest fit for a Next.js server action. **Ruling.** Cost if wrong: a
  rendering limitation (e.g. complex multi-page table pagination) forces
  a swap to a browser-based renderer later — the PDF-producing function
  is a single, replaceable module, not spread through the codebase.
- **One-time-link mechanics: a random opaque token (not a JWT), stored
  on the quote row itself (`accessToken`), checked by a public route at
  `/tilbud/[token]`.** Not a JWT, because nothing needs to be *encoded* in
  it (the token is purely a lookup key) and an opaque random token can't
  leak metadata the way a decoded JWT payload can. Generated with Node's
  `crypto.randomBytes`, length 32 bytes (256 bits) base64url-encoded —
  far beyond brute-force range. Regenerating a new token when a tilbud is
  re-sent invalidates any old link, so an outdated quote PDF floating in
  someone's inbox stops being a live link. No explicit expiry date in v1
  beyond "sent → replaced by a new version" naturally invalidating the old
  token; the vision's own "automatisk opfølgning" already handles the
  stale-and-unanswered case without needing a hard expiry deadline.
  **Ruling.** Cost if wrong: if a hard expiry is wanted later, it's one new
  nullable `expiresAt` column and one check in the public route — additive,
  not a redesign.
- **Acceptance itself: typed full name + an explicit "Jeg accepterer dette
  tilbud" checkbox + a submit button, not a drawn signature or a
  third-party e-signature/ID provider (Penneo, MitID Erhverv, etc.).**
  This matches how comparable Danish trade-industry SaaS tools (e.g.
  byggeriets egne tilbudsværktøjer) commonly handle quote acceptance, and
  the owner already chose "secure one-time link" over real accounts for
  exactly this class of lower-ceremony approval. The audit trail (name
  typed, timestamp, IP address, the token used) is what makes this
  defensible, not a cryptographic signature. **Ruling.** Cost if wrong: a
  customer disputes having accepted — thin but real risk, same class of
  risk the vision's own chosen auth model (link, not login) already
  accepted; a proper e-signature provider is an additive swap behind the
  same accept endpoint if this ever needs to be stronger.
- **Converting an accepted tilbud to a project reuses `createProject`
  unchanged** (`lib/data/projects.ts`), passing `name`, `address`,
  `customerId`, `customerAddressId` straight through. No new project-
  creation code path. A tilbud gains a nullable `projectId` once converted,
  so "already converted" is a simple null-check, and a tilbud can only be
  converted once (enforced in `lib/data/quotes.ts`, not just in the UI).
- **Line items live in their own table (`quote_line_items`), not a JSON
  column on `quotes`.** Matches this project's established pattern
  (`customer_contacts`, `customer_addresses` are their own tables, not
  JSON blobs on `customers`) — keeps each line queryable/orderable and
  each version's lines cleanly scoped by `quoteId`.
- **VAT (moms) is a single flat 25% applied to the sell-price total after
  the quote-level discount**, matching the vision's own worked example
  (`kundepris inkl. moms` = discounted sell total × 1.25). Not configurable
  per line item in v1 — Danish standard VAT is a flat rate for this kind
  of work, and the vision's example shows no per-line VAT variation.
  **Ruling.**
- **A quote-level discount is a single optional percent, not a free-form
  adjustment per line** — mirrors `customers.discountPercent`'s existing
  shape (a flat percent is the established pattern in this codebase for
  "apply a discount"), applied to the sell-price total before VAT.

## Schema

New tables, additive migration, no changes to existing tables except one
new nullable FK column.

```
quoteStatusEnum: "draft" | "sent" | "accepted" | "rejected"

quotes
  id, organizationId, customerId (FK customers, required),
  customerAddressId (FK customer_addresses, nullable - same optionality
    projects.customerAddressId already has),
  quoteNumber (text, e.g. "2027-0001" - generated, see below),
  version (integer, default 1),
  title (text, required - what the quote is for, shown to the customer),
  status (quoteStatusEnum, default "draft"),
  discountPercent (real, nullable),
  accessToken (text, unique, nullable until first sent),
  sentAt (timestamp, nullable),
  respondedAt (timestamp, nullable),
  respondedByName (text, nullable - the typed name at acceptance/rejection),
  respondedByIp (text, nullable),
  rejectionReason (text, nullable - optional free text the customer can add),
  followUpAt (timestamp, nullable - same reuse-the-henvendelser-pattern
    idea: set when sent, owner can see/reschedule it, send a follow-up
    message that updates it),
  projectId (FK projects, nullable - set once converted),
  createdAt, updatedAt

quote_line_items
  id, organizationId, quoteId (FK quotes),
  position (integer - manual ordering, not createdAt - the owner reorders
    lines on a quote, same idea as schedule_entries' explicit ordering),
  description (text, required),
  category (text, nullable - free text, e.g. "Underentreprenør", "Transport",
    "Stillads" - not an enum: the vision's own example list isn't closed,
    and a free-text filter is cheap; an enum would need a migration every
    time the owner uses a new cost category),
  quantity (real, default 1),
  unit (text, nullable - "timer", "stk", "m2", free text),
  costPricePerUnit (real, required, in DKK),
  sellPricePerUnit (real, required, in DKK)
```

`quoteNumber` generation: `"<year>-<4-digit sequence>"`, sequence reset
per organization per year (not globally) — mirrors how a real Danish firm
numbers its own quotes, and keeps one tenant's sequence invisible to
another (no cross-tenant information leak via a shared counter). Computed
at creation time as `max(existing quoteNumber's sequence for this org and
year) + 1`, not a separate counter table — a tilbud is created rarely
enough (not a high-concurrency hot path) that a race here is an acceptable,
extremely unlikely risk; **ruling**, revisit with a dedicated sequence if
quote creation ever becomes concurrent/high-volume.

A new version of an existing tilbud: a new `quotes` row, same
`quoteNumber`, `version` incremented, its own fresh `quote_line_items`,
status reset to `"draft"`. The previous version's row is untouched (that
*is* the version history).

## Out of scope (confirmed, not revisited here)

Templates, customer-toggleable options/alternatives, win/loss statistics
dashboard, version diffing UI, third-party e-signature integration, per-line
VAT, a sequence-table-backed quote numbering scheme. See "Non-goals" above
for the reasoning on each.
