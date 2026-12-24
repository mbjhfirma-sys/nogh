# Organizations + Customers Foundation — Design

**Status:** approved design, pending implementation plan.
**Relates to:** `docs/product-vision.md` (the full platform vision this
project is the first slice of) and the already-approved infra-bootstrap
roadmap plan's "Phase 1" (organizations) and "Phase 5" (N&H migration,
still untouched and out of scope here).

## Intent and why

Nogh (grown from Normann & Hansen's single-tenant tool) is meant to
become a real multi-tenant platform serving more than one carpentry
company, with a proper customer register (CRM) as one of its first
business-facing modules — today there is no tenant concept at all (one
database = one company) and no customer concept at all (`projects` has
no link to who it's for; the only contact-like table, `external_contacts`,
is a bare name/title/phone list).

This project builds both at once, in that order, because `customers`
must be scoped by `organization_id` from the day it exists — building it
before `organizations` would mean re-migrating it immediately after.

## Goals

- Every table and every `lib/data/*.ts` query scoped by `organization_id`,
  with no cross-tenant leak possible.
- A real `customers` register: private/erhverv, CVR, multiple contacts,
  multiple addresses (with one marked for billing/EAN), payment terms, a
  discount note, internal notes, Excel import, CVR lookup.
- `Henvendelser` (inquiries) as a first-class pipeline with follow-up
  reminders, upstream of `customers`/`projects`.
- Real outbound email and SMS sending (e.g. a follow-up on an open
  Henvendelse), automatically logged to the right customer's
  communication history — plus a manual "log something I sent another
  way" entry point for anything outside the system, like a phone call.
- Login resolves unambiguously once more than one organization exists —
  switching the login identifier from `username` to `email`.
- A `projects` ↔ `customer_addresses` link, making the owner's "digital
  ejendomskort" idea a query, not new data modeling.
- Normann & Hansen's live app and production data stay completely
  untouched — this is built and proven entirely in the `nogh-platform`
  repo/database, same standing rule as the infra-bootstrap phase.

## Non-goals (deferred on purpose, not forgotten — see `docs/product-vision.md`)

- **Subdomain-based tenant resolution / company provisioning UI.** Not
  needed for correctness: `organizationId` travels on the logged-in
  user's own session, not on the URL, so data isolation works with zero
  routing changes. Build this when a real second company needs onboarding.
- **Two-way email/SMS (a threaded inbox, replying from inside Nogh).**
  This project sends and logs outbound messages only — reading replies
  back in is a different, much larger project (effectively a small email
  client) and isn't needed for a communication history to be useful.
- **Full product-level customer pricing** (section 8's Varekatalog
  doesn't exist yet). Customers get one discount-percent + note for now.
- **Quotes/tilbud and invoices** (vision sections 3 and 10). Customer
  "history" shows projects only, until those modules exist and also carry
  `customerId`.
- **New user roles** (customer login, subcontractor access). Still only
  owner/carpenter.
- **Flexible Excel column-mapping.** v1 import expects a fixed column
  order; a friendlier mapper can come later if the fixed format is
  painful in practice.

## Anti-goals

- Never touch `/Users/magnus1970/Nogh` (Normann & Hansen's live repo,
  app, or database) in any way while building this.
- Never regress an existing `lib/data` function's current authorization
  check — `organization_id` is an added filter on top of the existing
  owner-only / owner-or-assigned-carpenter / self-scoped shapes
  (`CLAUDE.md`), never a replacement for them.

## Constraints

- One organization per user (no many-to-many membership).
- `users.username` uniqueness becomes scoped to `(organization_id,
  username)`, not global — it's a display handle, not the login
  identifier.
- `users.email` stays globally unique across the whole platform (not
  scoped per organization) — this is what makes login resolvable
  without needing subdomain/tenant resolution first. Login switches from
  username+password to email+password.
- Every currently-tenant-owned table gets its own `organization_id`
  column (denormalized, not inherited through a join) — a pure
  junction/attachment table (e.g. an attachment row that only ever
  exists through its parent message) inherits scope through its parent
  instead. The exact table-by-table list is the implementation plan's
  job, not this design's.
- `AppSession` (`lib/data/session.ts`) carries `organizationId`;
  `auth.ts`'s JWT/session callbacks populate it from the user's own row.

## Approaches considered (decided in conversation, 2026-12-24)

**Customer richness.** *Minimal now* (name/type/CVR/address/phone/email/
note — just enough for `projects.customerId`) vs. *full CRM now*
(multiple contacts/addresses, billing address, EAN, payment terms,
discount note, history views, Excel import, CVR lookup). Minimal is less
work now but means re-expanding the table shape almost immediately once
the CRM feature work starts. **Chosen: full CRM now.**

**Tenant resolution timing.** *Design subdomain routing now* vs. *defer
until a real second company exists*. Deferring costs nothing today since
correctness doesn't depend on it (see Non-goals), and building routing
against a single real tenant would be designing blind. **Chosen: defer.**

**Mail/SMS history.** *Manual log only* vs. *real sending with automatic
logging*. A draft of this doc proposed manual log now, with real sending
as a follow-on project — that staging was Claude's own call, made
without checking back first, and it contradicted what the owner had
already said when asked directly. Brought back explicitly: **confirmed —
real sending now, as part of this project.** This pulls in choosing an
email provider and an SMS provider and standing up new infrastructure
(new accounts, new env vars), the same shape as adding Pusher/Blob in
Phase 0 — see Goals, Constraints, and "What's left to the builder" below.

**Login identifier.** Caught by the design review, not one of the
original three questions: once `username` is scoped per organization
instead of globally unique, login can't resolve which user is meant
without already knowing the organization — and tenant resolution is
deferred. Two options: keep `username` login and accept the ambiguity as
a known gap until Phase 2 (tenant resolution) closes it; or switch login
to `email`, already globally unique in the schema today and simply
unused for login so far, permanently resolving the ambiguity with no
dependency on subdomain routing. **Chosen: switch login to email.**
`username` stays in the schema as a per-organization display handle, not
removed — just no longer the login identifier.

## Decisions made as the builder's call (stated here so they're visible, not hidden)

- **Henvendelser (inquiries) is a new table**, not a note field — an
  inquiry is the contact *before* there's necessarily a project, tilbud,
  or even a known customer, and "automatic follow-up" needs a
  `followUpAt` date and a status to follow up *on*. The reminder surfaces
  on the Henvendelser list itself for v1 — there's no built "Afventende
  handlinger" dashboard section yet, only a name in `product-vision.md`'s
  menu sketch; wiring the same reminder into a dashboard section once
  that gets built is a natural, separate follow-on. Given real sending is
  now in scope (see Approaches above), an overdue `followUpAt` can also
  drive an actual sent follow-up message, not just an in-app reminder —
  the implementation plan decides whether that's automatic or a one-click
  "send follow-up" action from the reminder.
- **CVR lookup uses a simple external API** (e.g. cvrapi.dk-style lookup
  by CVR number) called from a server action, not the official
  Erhvervsstyrelsen data-agreement API — cheap to swap later behind the
  same function signature if it ever needs to change.
- **Price agreements are one discount-percent field + one free-text
  note** per customer, not itemized per product (see Non-goals).
- **"Digital ejendomskort" is a view, not new data model beyond
  `customer_addresses`.** `projects` gets an optional
  `customerAddressId` FK (nullable — a project can still just have its
  free-text `address` with no linked customer, exactly like today). The
  "ejendomskort" page is: given a `customer_addresses` row, list every
  project that ever pointed at it, newest first, with its photos/
  documents (already taggable) alongside.
- **Customer notes mirror the existing `project_notes` pattern**
  (a table of timestamped, user-attributed notes), not a single text
  field — consistent with how the codebase already models notes
  elsewhere, and lets more than one person leave more than one note.

## What's left to the builder (the implementation plan)

- The exact table list needing `organization_id`, and which of those (if
  any) can instead inherit scope through a parent FK.
- Exact column lists/types for `customers`, `customer_contacts`,
  `customer_addresses`, `customer_inquiries`, `customer_communications`,
  `customer_notes`, and the `projects.customerId` /
  `projects.customerAddressId` additions.
- The migration path for `company_settings` → `organizations` (one
  existing row becomes one organization row) and for backfilling
  `organization_id` on `nogh-platform`'s own existing seed data — not
  Normann & Hansen's real data, which stays untouched and is explicitly
  Phase 5's job, later.
- Which `lib/data/*.ts` functions need the `organization_id` filter added
  (in practice: all of them) and how `requireOwner`/
  `getProjectDetail`-style checks thread it through without duplicating
  logic per file.
- The CVR-lookup API's exact request/response shape and error handling
  (e.g. CVR not found, API unavailable).
- The Excel importer's exact expected column order/format and its
  validation/error-reporting behavior for malformed rows.
- UI for: kundekartotek (list + detail), henvendelser (pipeline/list +
  follow-up reminders), the communication log (history view + a compose/
  send form), the ejendomskort view, and wiring a customer (and
  optionally a specific customer address) onto project creation/edit.
- Login page copy and the dev-only quick-login panel both change from
  username to email as the field that's typed/passed — mechanical, since
  `db/seed.ts` already gives every seeded user a unique email.
- **Email/SMS provider choice and account setup.** Proposed: an email
  provider such as Resend (simple API, pairs well with Next.js) and an
  SMS provider such as GatewayAPI (Danish-market SMS gateway, handles
  Danish numbers/pricing directly) — both swappable later behind one
  send function each. Creating the actual accounts and env vars (new
  `.env.local` entries, new Vercel project env vars) follows the same
  confirm-each-step pattern used for Pusher/Blob in Phase 0 — not
  something to do silently.
- Delivery-status handling: provider webhooks for sent/delivered/bounced/
  failed, and how those update the matching `customer_communications`
  row (e.g. by the provider's own message id).
- **Sends must not fire for real during `npm test` or local dev without
  explicit opt-in** — same missing-env-var-guard pattern already used for
  Pusher/Blob (`CLAUDE.md`), so the test suite and casual local dev never
  accidentally email or text a real customer.
- Test coverage for cross-tenant isolation specifically (per the original
  roadmap plan's own verification criterion: seed two organizations,
  assert organization A's session can never read or write organization
  B's rows) — this is this project's real correctness bar, not just
  normal feature tests.
