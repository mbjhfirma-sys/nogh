# Leads / Pre-Sale Pipeline — Design

## Intent and why

Phase C of the platform roadmap
(`docs/superpowers/specs/2026-12-26-platform-feature-roadmap-design.md`).
Leads feed quotes directly, so this phase is sequenced right after the
two cheapest wins (permissions, quote upgrades) and before the bigger
net-new systems. **Corrected while grounding this doc**: the roadmap's
earlier claim that this area has "zero existing foundation" is wrong —
a real inbound-enquiry system already ships
(`db/schema.ts:167-185`'s `customerInquiries`,
`lib/data/customer-inquiries.ts`, and a full owner-facing page at
`app/(owner)/henvendelser/`: list, filter by status, create, follow-up
scheduling, and a follow-up composer that sends email or SMS). This
phase enriches that system rather than building one from zero — though
it is still the largest true gap of the roadmap's first three phases,
since the enrichment includes one genuinely new public-facing surface
(an embeddable contact-form endpoint) that the other two phases didn't.

Confirmed by reading the live code:

- `customerInquiries` has `status` (`pgEnum`: `new`/`contacted`/
  `converted`/`closed`), `followUpAt`, `customerId` (nullable — "an
  enquiry predates a known customer" per its own comment), and basic
  contact fields. No win probability, expected value, priority, or
  expected close date exist.
- `updateInquiryStatus` (`lib/data/customer-inquiries.ts:84-98`) can only
  ever flip `status`/`followUpAt` — there is no way to attach a
  `customerId` to an inquiry after it was created, and no code path
  anywhere creates a quote from an inquiry. The "Markér som
  konverteret" button in `components/inquiries/inquiry-list.tsx:161-164`
  only sets `status: "converted"` — no quote is created, nothing is
  carried over.
- `createQuote`'s `CreateQuoteInput` (`lib/data/quotes.ts:73-86`)
  requires a `customerId` — an inquiry with no linked customer cannot
  become a quote until one exists.
- There is no bulk-import path for inquiries, and no public,
  unauthenticated way to create one — every inquiry today is manually
  typed by the owner into `NewInquiryDialog`.
- `customerNotes` (`db/schema.ts:150-163`: `organizationId`, `customerId`,
  `userId`, `body`) already exists as exactly the place an inquiry's
  free-text `description` should land once it's tied to a real customer.
- The project's one existing genuinely public, session-less write path
  (`app/tilbud-svar/[token]/actions.ts:11-15`) reads the caller's IP via
  `headers().get("x-forwarded-for") ?? "unknown"` for a courtesy log
  field, not an auth check; `lib/login-rate-limit.ts` is the project's
  one existing rate-limiter — a best-effort, in-memory, per-key counter
  with a fixed lockout window, explicitly documented as "not a
  distributed rate limiter" given this project's current scale. Both
  are the conventions this phase's new public endpoint reuses.

## Goals

1. **Pipeline fields**: win probability (%), expected value (DKK),
   priority, and expected close date on each inquiry, editable by the
   owner and shown on the Henvendelser list/cards.
2. **A `quoted` stage** between `contacted` and `converted`, so the
   pipeline can distinguish "a quote is out" from "the deal closed" —
   today's four statuses collapse both into one bucket.
3. **Link a customer to an inquiry after creation** — not just at
   creation time, closing the gap that blocks conversion below.
4. **Real one-click conversion**: turn an inquiry into an actual draft
   quote, carrying the inquiry's `subject` into the quote's `title` and
   its `description` into a `customerNotes` row on the linked customer,
   then take the owner straight to editing that new quote.
5. **Bulk import** of inquiries from a CSV file.
6. **An embeddable public contact-form endpoint** so leads from the
   firm's own website land directly in Henvendelser instead of an email
   inbox someone has to retype.

## Non-goals

- A visual drag-and-drop pipeline board (kanban) — the existing
  status-grouped list view, extended with the new fields, is enough for
  this phase; a kanban UI is a pure presentation upgrade with no new
  data behind it and can be revisited independently later.
- Lead scoring/automation (auto-assigning priority or probability from
  historical conversion rates) — out of scope; the owner sets these
  fields manually, same as every other judgment field in this app
  (e.g. `customers.discountPercent`).
- A hosted, brandable landing page for the contact form — this phase
  ships an embeddable snippet for the owner's *own* existing website,
  not a page-builder (that's the already-skipped Website Builder item).

## Anti-goals (would-ship-but-shouldn't)

- A public inquiry-creation endpoint with no spam/abuse protection — an
  unauthenticated POST that writes rows is a flooding target the moment
  its key leaks or is guessed; the per-IP rate limit and honeypot field
  below are required, not optional polish.
- Letting the new public endpoint leak whether a given `publicFormKey`
  is valid via a different response shape/timing than an invalid one
  (the same enumeration concern `accessToken` already avoids) — both
  must return the same generic acknowledgement.
- A bulk import that silently drops or duplicates rows on a partial
  failure — each row's outcome must be reported back individually, and
  a failed row must never leave a half-written inquiry.

## Approaches considered

**Pipeline stage model — two options:**
1. **Replace the 4-value status enum with a richer stage set** (rejected)
   — `notInArray(status, ["closed", "converted"])` in
   `getOverdueFollowUps` and the UI's `STATUS_LABELS`/`STATUS_ORDER`/
   `STATUS_BADGE_VARIANT` maps all key off the current four literal
   values; renaming or removing any of them is a breaking change to
   every existing row and every place that already branches on them,
   for a benefit (nicer stage names) this phase doesn't need.
2. **Add one new enum value, `quoted`, via `ALTER TYPE ... ADD VALUE`**
   (chosen) — purely additive: existing rows and every existing
   `"closed"`/`"converted"`/`"new"`/`"contacted"` branch keep working
   unchanged; `quoted` naturally falls outside
   `notInArray(status, ["closed", "converted"])`, so an inquiry with a
   quote out still gets follow-up reminders, correctly. Display order in
   the UI is controlled by the existing `STATUS_ORDER` TypeScript array
   (not the enum's internal Postgres order), so inserting `quoted` there
   between `contacted` and `converted` is all the ordering work needed.

**Customer resolution for one-click conversion — two options:**
1. **Auto-create a customer from the inquiry's contact fields** (rejected)
   — `customers.type: "private" | "business"` is required with no
   sensible default to infer from a bare name/email/phone; guessing
   wrong silently mis-files a real customer record, worse than asking.
2. **Require a linked customer before conversion; add the missing
   link-after-creation step** (chosen) — `convertInquiryToQuote` throws a
   clear, specific error when `customerId` is still null, and a new
   `linkInquiryToCustomer` function (plus a plain `<select>` in the
   inquiry card, matching `quote-editor.tsx:223-231`'s existing
   customer-picker convention exactly) lets the owner attach an existing
   customer first. Creating a brand-new customer is one visit to the
   already-existing Kunder page's `NewCustomerDialog`, then back to link
   it — not duplicated here. Genuinely "one click" for the common case
   (an inquiry already matched to a customer), one small extra step only
   for a still-unmatched lead.

**Embeddable form authorization — two options:**
1. **The organization's numeric id in the embed snippet** (rejected) —
   sequential integers are trivially enumerable; anyone could flood
   every organization's inquiries by iterating ids.
2. **A dedicated opaque `organizations.publicFormKey`** (chosen) — same
   shape as `quotes.accessToken`: a random token, not a guessable
   sequence, generated once and shown to the owner to paste into their
   own site. Revocable by regenerating it (a new random value replaces
   the old one, immediately invalidating any previously embedded
   snippet) without touching anything else about the organization.

## Data model additions

All additive:

- `customerInquiries.winProbabilityPercent: integer, nullable` (0-100,
  validated at the write boundary, not a DB constraint — consistent
  with `customers.discountPercent`'s existing convention of leaving
  range validation to the write path).
- `customerInquiries.expectedValueDkk: real, nullable`.
- `customerInquiries.priority: pgEnum("inquiry_priority", ["low", "medium", "high"]), nullable`.
- `customerInquiries.expectedCloseDate: date, nullable`.
- `customerInquiries.convertedQuoteId: integer, nullable, references quotes.id` —
  set by `convertInquiryToQuote`; lets the UI show a "Se tilbud" link on
  a converted inquiry instead of a dead-end status badge.
- `customerInquiryStatusEnum` gains `"quoted"` (`ALTER TYPE ... ADD VALUE`,
  after `"contacted"`).
- `organizations.publicFormKey: text, unique, nullable` — nullable
  because existing organizations (and new ones, until the owner opens
  the embed-code panel) have no form published yet; generated on first
  request to view the embed snippet, not at organization creation.

No change to any existing column, to `quotes`, or to `customerNotes`'s
shape (only a new row written into it by the conversion path, using its
existing columns).

## Where conversion hooks in

A new `convertInquiryToQuote(session, inquiryId)` in
`lib/data/customer-inquiries.ts`:
1. Loads the inquiry (org-scoped, same `requireOwner` pattern as every
   other function in this file). Throws a specific, user-facing error
   if `customerId` is null ("Henvendelsen skal kobles til en kunde
   først") or if `status` is already `"converted"`.
2. If `description` is non-empty, inserts one `customerNotes` row
   (`customerId`, `userId: session.user.id`, `body: description`) —
   the lead's context is never silently dropped.
3. Calls `createQuote` (existing, unchanged) with
   `customerId: inquiry.customerId`, `title: inquiry.subject`, and an
   empty `lineItems` array — the owner fills in pricing in the editor
   exactly like any manually-started quote; this phase does not attempt
   to guess line items from a lead (that's Phase B's AI drafting,
   already available to the owner on the resulting draft regardless).
4. Updates the inquiry: `status: "converted"`,
   `convertedQuoteId: <new quote's id>`.
5. Returns the new quote's id so the UI can navigate straight to
   `app/(owner)/tilbud/[id]`.

A separate `linkInquiryToCustomer(session, inquiryId, customerId)`
closes the "no way to attach a customer after creation" gap identified
above, validating the customer belongs to the same organization with
the same `requireCustomerInOrganization` helper this file already
duplicates locally (`:18-25`).

## Where the embeddable form hooks in

- A new public route, `app/api/public/inquiries/[formKey]/route.ts`
  (`POST`), genuinely session-less like `tilbud-svar`: looks up the
  organization by `publicFormKey` (not by id), and on no match returns
  the exact same generic `{ ok: true }` acknowledgement a real
  submission would (never revealing whether the key was valid — the
  anti-goal above).
- A honeypot field (`website` or similar, never rendered visibly in the
  real embedded form's CSS) — a non-empty value on it means a bot filled
  every field and the submission is silently dropped with the same fake
  `{ ok: true }`.
- A new `lib/public-inquiry-rate-limit.ts`, same shape as
  `lib/login-rate-limit.ts` (in-memory, per-IP, fixed window) — the IP
  read the same way `app/tilbud-svar/[token]/actions.ts:15` already does
  (`headers().get("x-forwarded-for") ?? "unknown"`). Exceeding the limit
  also returns the same generic acknowledgement, never a distinguishable
  "rate limited" response.
- A valid submission calls the existing `createInquiry` with whatever
  subset of `contactName`/`contactEmail`/`contactPhone`/`subject`/
  `description` the form posted (subject is the only field `createInquiry`
  already requires; the public form's own client-side validation must
  guarantee it's non-empty before submitting).
- A new section on Indstillinger ("Indlejret kontaktformular") shows the
  embed snippet (a small `<script>` + form markup, the organization's
  `publicFormKey` baked in) and a "Generér ny nøgle" button that
  overwrites `publicFormKey` with a fresh random value, invalidating any
  previously embedded copy immediately.

## What's left to the builder

- Exact Danish copy for every new field/label (priority options, the
  embed-code panel's instructions, the honeypot field's name).
- The exact CSV column-header-to-field mapping for bulk import, and
  its per-row success/failure report format in the UI.
- The embeddable snippet's exact visual styling (it posts to the new
  route and must work reasonably unstyled on an arbitrary third-party
  site, since this project doesn't control that page's CSS).
- The rate limiter's exact window/threshold constants (follow
  `lib/login-rate-limit.ts`'s existing constants as a starting point,
  scaled for a form submission rather than a login attempt).
