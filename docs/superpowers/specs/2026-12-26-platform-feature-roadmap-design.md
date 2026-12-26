# Simpledesk feature roadmap: closing the gap with byggers.com/dk

## Intent and why

The user has named byggers.com/dk — a Danish, AI-native, multi-tenant SaaS for
trade businesses (carpenters, masons, plumbers, electricians, painters,
general contractors) — as Simpledesk's explicit product target: "this is
what we are trying to create so i must match also with the same kinda
advancement." This document is the comprehensive build roadmap that follows
from the full-site competitive analysis done on 2026-12-26 (21 pages
fetched: homepage, platform overview, 19 feature subpages).

This is a strategy/sequencing document, not an implementation plan. Each
phase below gets its own normal `superpowers:brainstorming` →
spec → `superpowers:writing-plans` cycle when its turn comes, exactly like
every feature already built in this project (organizations-foundation,
tilbud-foundation, tenant-resolution, tenant-branding). Writing one
line-by-line implementation plan for twelve-plus feature areas today would
be speculative on details that should be decided when each phase is
actually brainstormed against Simpledesk's then-current code — this
document decides the one thing that can't wait: **what to build and in
what order**, and marks clearly which of Byggers' own features are live
versus still unshipped on their own site.

## Goals, non-goals, anti-goals

**Goals:**
- Reach and in places exceed feature parity with everything Byggers has
  *actually shipped*.
- Treat Byggers' own unshipped ("Kommer snart") roadmap items as signal
  about where the market is headed, not as a shipped bar to match blindly.
- Sequence the work so early phases unblock or de-risk later ones
  (permissions before anything role-sensitive; the materials/supplier
  catalog before supplier-invoice AP automation that depends on it).

**Non-goals:**
- Not matching every Byggers feature regardless of fit — some of their
  roadmap (consumer marketplace, gamified community ladder, a generic
  website builder) serves a different business model than "workforce and
  project management for trade businesses," and copying them would be
  scope creep, not parity. Flagged explicitly below with reasoning; final
  call is the user's.
- Not re-litigating phases already shipped (owner/carpenter core, Phase
  1-5 of the original N&H tool, organizations-foundation,
  tilbud-foundation) — this roadmap starts from current state and adds.

**Anti-goals:**
- A roadmap so detailed it goes stale the moment one phase's actual
  implementation reveals a different path. Each phase is deliberately
  left to be re-verified against live code when it's brainstormed, not
  pre-specified here.

## Current Simpledesk state (what's already built, per CLAUDE.md's Phase history + the organizations/tilbud-foundation work merged this session)

- **Quotes ("Tilbud")** — tilbud-foundation (merged 2026-12-26) already
  gives: quote creation, versioning (`createNewVersion`), a public
  token-based accept/decline page (`/tilbud-svar/<token>`), a status
  pipeline (draft/sent/accepted/declined), PDF export. **Gap vs. Byggers is
  smaller than it first looked**: what's missing is AI-assisted drafting
  from a price catalog/natural-language description, open/view tracking on
  the link, multiple visual templates, margin-hidden-from-customer display,
  and grouped line-item sections — not the whole module.
- **Scheduling (Kalender)** — drag-to-move weekly grid, an actual-vs-planned
  overlay (Phase 5), **and** double-booking conflict detection plus
  booked-vs-target capacity math, both already shipped and visible in
  the grid (`lib/calendar-capacity.ts`, wired into `week-grid.tsx`).
  Real gap: purely retrospective — no overlap warning at the point of
  creating/editing a shift.
- **QA/photos (Kvalitetssikring)** — photo upload/gallery with
  task/extra-work-case tagging (Phase 1, extended Phase 5). Gap: AI-derived
  checklists from quote lines, OK/deviation/not-relevant tagging,
  missing-photo enforcement, before/after pairing, version-locking on send,
  customer e-signature, stale-QA flagging.
- **Permissions** — binary owner-vs-carpenter, with
  owner-or-assigned-carpenter project scoping (CLAUDE.md's "two
  authorization shapes"). Gap: a configurable, granular rights matrix with
  all/own scoping per area and an economy-visibility toggle.
- **Materials** — a per-project materials tab exists (Phase 1); depth
  relative to Byggers' multi-supplier price-comparison catalog is unverified
  and should be re-checked against live code when this phase is brainstormed.
- **Invoicing/economy** — hours, bonus/time-target engine, and project
  budget rollups exist; **actual customer-facing invoicing (generate and
  send an invoice, track paid/overdue) does not appear to be built yet** —
  flagged as a bigger gap than it might look from the feature name alone.
- **Leads/pre-sale CRM** — smaller gap than first assumed. Confirmed by
  reading the live code: `customerInquiries`
  (`db/schema.ts:167-185`) already tracks inbound enquiries with a
  4-stage status (`new`/`contacted`/`converted`/`closed`), a follow-up
  date, contact info, and an optional link to a matched customer, with a
  full owner-facing page already shipped (`app/(owner)/henvendelser/`:
  list, create dialog, status updates, overdue-follow-up surfacing).
  What's genuinely missing: win probability, expected value, priority,
  and expected close date fields; a richer pipeline than the current
  4 statuses; bulk import; an embeddable public contact-form endpoint;
  and real one-click lead→quote conversion (today "converted" is just a
  manually-set status with no actual quote created or data carried
  over — `createQuote` takes no `inquiryId` at all).
- **Mobile** — a carpenter-facing mobile web experience exists (Phase 3,
  bottom-tab nav), but it's a responsive web app, not an installable app
  with offline-first capture, geofence auto-check-in, or home-screen
  widgets.
- **Payroll, integrations (Calendar/Zapier/Meta Ads/public API), marketplace,
  community/gamification, website builder** — none exist.

## Byggers.com/dk feature status, fully marked (live vs. unshipped on their own site)

**LIVE on Byggers today** (the real parity bar): Leads/CRM pipeline, Quotes
with Mester AI drafting, Projects (single-level, no phase/blok hierarchy
shown), Time tracking (live timer + geofence auto-check-in), Scheduling
(conflict detection + capacity), Invoicing with automated reminders +
two-way QuickBooks/Xero sync, Materials/supplier price-comparison catalog,
Quality assurance (AI checklists, e-signature, version-locking), Customers,
Team & granular permissions (86 rights), Mester AI assistant (read-only),
Integrations (Google Calendar, Zapier, Meta Ads import, public API +
webhooks, SMS reminders, card payments via unnamed provider).

**UNSHIPPED on Byggers' own site ("Kommer snart") — roadmap signal, not a
shipped bar:** Mobile app (lock-screen camera shortcut, home-screen
widgets, offline-first capture, GPS auto-check-in, voice access to Mester
AI), Payroll (pay-period approval, normal/overtime split, cost-rate +
overhead export), Marketplace (homeowner-facing job board with one-tap
business interest), Purchase orders (auto-drafted supplier orders from
low-stock materials), Supplier-invoice AP automation (OCR, auto-match,
reconciliation, duplicate detection — the most technically interesting
unshipped item), Online payments (as a distinct checkout flow), Reviews
(post-job rating feeding a public score), Website builder, "Byggepladsen"
community/gamification (revenue-tier ladder, public reputation score,
forum, public feature-request wishlist).

## Recommendation on the unshipped items: build, adapt, or skip

The user asked that every unshipped item be marked (done above) and folded
into the plan. My recommendation, to confirm or override:

| Item | Recommendation | Why |
|---|---|---|
| Supplier-invoice AP automation | **Build** (Phase F below) | Genuine differentiator even though Byggers hasn't shipped it either; real document-AI applied to a workflow few competitors touch. |
| Mobile offline-first capture + GPS check-in | **Build** (Phase I) | Job sites lose signal regardless of what Byggers ships — this is a real need, not a copy. |
| Payroll export | **Build** (Phase J, small) | Cheap once Phase A's cost-rate+overhead model exists; bookkeepers will ask for it. |
| Purchase orders | **Build, folded into Phase G** (materials) | Natural extension of the supplier-catalog work already planned there. |
| Online payments | **Fold into Phase H** (invoicing), not a separate phase | Redundant as a standalone item — it's a checkout flow on an invoice. |
| Reviews | **Defer, revisit only if Marketplace is ever built** | Low standalone value; exists mainly to feed a marketplace reputation score. |
| Marketplace | **Skip for now** | A two-sided consumer lead marketplace is a different business (demand-gen platform) from workforce/project-management software. Revisit only if Simpledesk's own strategy shifts toward being a lead-gen channel for customers, not before. |
| "Byggepladsen" community/gamification | **Skip for now** | A revenue-tier status ladder and public reputation score are network-effect retention mechanics that only pay off with a large multi-tenant base. Premature at current scale; revisit post-launch if customer growth warrants it. |
| Website builder | **Skip** | Scope creep into a different product category (CMS/site builder). The lead-capture need it serves is already covered more cheaply by an embeddable contact-form script (see Phase C). |

## The roadmap, in build order

Ordering logic: foundational/cross-cutting pieces first (permissions,
since almost everything downstream needs role-aware visibility), then
highest-revenue-leverage (quotes), then the areas with the smallest
gap-to-close relative to value (scheduling, QA — both already have a
tab to extend rather than a module to build from zero), then the larger
net-new subsystems (leads/CRM, materials+supplier AP, invoicing), then the
most expensive/highest-risk builds last (mobile, integrations, payroll).

### Phase A — Granular team permissions
Replace the binary owner/carpenter model with a configurable rights
matrix: named roles (seed with Byggers' five as a starting point —
Administrator, Projektleder, Medarbejder, Bogholder, Lærling — editable),
per-functional-area rights with all/own scoping, a server-enforced
economy-visibility toggle (hide prices/costs/margins/budgets/hourly rates
for roles without it), and an effective-dated hourly cost rate + overhead
% per person (this also seeds Phase J's payroll export later). Goes first
because quotes, invoicing, materials, and QA all need to know "can this
role see economy data" — building those first and retrofitting
permissions later would mean touching every one of them twice.

### Phase B — Quote upgrades: AI drafting + tracked send
Building on tilbud-foundation's existing versioning/accept-link/PDF work
(confirmed by reading `db/schema.ts`: `quoteLineItems` already has
separate `costPricePerUnit`/`sellPricePerUnit` per line, so
margin-hidden-from-customer display is mostly a read-side UI decision,
not a schema change — but there is no `accessToken`-view-tracking column
and no grouping/section concept on line items yet, so those two are real
schema gaps). **Sequencing correction, found reading the live schema**:
there is no price-catalog/materials table yet (that's Phase F) — AI
drafting in this phase should draft from a free-text job description
using the organization's own *past quote line items* (queried by
similar description/category) as its price reference, not a formal
catalog. This makes Phase B genuinely independent of Phase F rather than
secretly depending on it; re-evaluate drafting-from-catalog as a Phase B
follow-up once Phase F ships, not as a blocking prerequisite now. Open/view
tracking on the accept link, multiple visual templates, and grouped
line-item sections remain as before. Highest revenue leverage —
quotes are the top-of-funnel moment — and the smallest true gap of any
major area since the base module already ships.

### Phase C — Leads / pre-sale pipeline
**Sequencing correction, found reading the live schema**: this is not a
net-new subsystem — `customerInquiries` and the Henvendelser page already
ship basic inbound-enquiry tracking (4-stage status, follow-up date,
contact info). This phase enriches it rather than building from zero: add
win probability, expected value, priority, and expected close date
fields; bulk import and an embeddable contact-form script for genuinely
new lead capture; and real one-click lead→quote conversion that creates
an actual quote carrying over customer/notes (today's "converted" status
has no such wiring). Still sequenced after the cheaper wins (A, B) but
before the bigger net-new systems (materials/AP, invoicing) since it
feeds quotes directly — the existing data layer's organization-scoping
and owner-only pattern (`requireOwner`, same as every other
`lib/data/*.ts` file) is reused rather than rebuilt.

### Phase D — Scheduling: proactive conflict warning
**Major correction, found reading the live code**: this phase is
already almost entirely shipped, not upcoming work. `lib/calendar-capacity.ts`
already implements both double-booking detection
(`findConflictingEntryIds`) and booked-vs-target capacity math
(`buildCapacityRows`/`computeWeeklyMinutesByCarpenter`, fed the
organization's real `weeklyHoursTarget`, not a hardcoded default); both
are already fully wired into `components/calendar/week-grid.tsx` — a
live "⚠ Konflikter (N)" filter chip, per-entry conflict highlighting,
and a `CapacityPanel` showing each carpenter's booked-vs-target hours
with over/under color coding. The one genuine remaining gap: detection
is purely retrospective — `components/calendar/assignment-dialog.tsx`
(the shift create/edit dialog) has no overlap check at all, so an owner
only discovers a double-booking after saving, by noticing the grid's
conflict filter. The real scope of this phase is just that one proactive
check: warn (non-blocking, since a deliberate double-booking is
sometimes legitimate — e.g. a short overlap during a handoff) in the
dialog itself when the carpenter/day/time being entered overlaps one of
that carpenter's existing shifts, reusing the same overlap math already
in `lib/calendar-capacity.ts` rather than duplicating it. Small enough
that it does not need its own worktree/fork cycle — implemented directly,
TDD, in a short follow-up to this doc.

### Phase E — QA/photo tab upgrade
Extend the existing Kvalitetssikring tab: AI-generated checklists derived
from a quote's line items, OK/deviation/not-relevant photo tagging,
missing-photo enforcement, before/after pairing on repaired deviations,
version-locking once a report is sent, customer e-signature, and a
stale-QA red flag on the project list. Like Phase D, this upgrades an
existing tab rather than building new ground.

### Phase F — Materials: supplier price-comparison catalog
Multi-supplier catalog import, per-supplier negotiated discount applied
automatically, best-price-across-suppliers surfaced, and a durable
link from each quote/invoice line back to its source catalog item.
Includes purchase orders (auto-drafted supplier orders, tracked
draft→sent→confirmed→received) as a natural extension once the
supplier/catalog data model exists. This is the precondition for Phase G.

### Phase G — Supplier-invoice AP automation
OCR/document-AI extraction of incoming supplier PDFs (a dedicated inbound
invoice email address per org), auto-match to the right project via
order/reference/delivery-address, totals reconciliation, duplicate and
amount-mismatch detection holding suspect invoices for review, and a
single/batch approval workflow before a cost posts. The most technically
ambitious item on the list and explicitly unshipped by Byggers too — built
because it's a genuine differentiator, not because a competitor has it.
Depends on Phase F's supplier/catalog data model.

### Phase H — Invoicing & accounting sync
The gap flagged as larger than it looks: actual customer-facing invoicing
(generate from an accepted quote or a project, carrying over logged hours
and materials at marked-up cost), a paid/outstanding/overdue dashboard,
automated reminder sequences as invoices age, branding on the invoice PDF
and a customer-facing payment page, and two-way accounting sync (QuickBooks
and Xero named by Byggers; open to using whichever APIs fit Simpledesk's
Danish customer base best — SKAT/Danish bookkeeping norms need their own
look when this phase is brainstormed). Online payments (flagged above)
folds in here as the payment step on that customer-facing page.

### Phase I — Mobile: offline-first capture
A real mobile experience (native or installable PWA — decide at
brainstorm time) with offline time/photo/note capture and background
sync, GPS-triggered arrival check-in pre-filling a draft time entry, and a
shared live-timer state between phone and desktop. Sequenced late because
it's the most expensive build and depends on nothing else being
unfinished underneath it (time tracking, projects, QA are all already
stable by this point).

### Phase J — Payroll export
Pay-period-scoped hour approval, normal/overtime split per person, and an
exportable report using Phase A's effective-dated cost-rate + overhead
model. Small once Phase A exists — Byggers explicitly doesn't run payroll
itself either, just prepares the export for a bookkeeper/payroll bureau,
and that's the right scope for Simpledesk too.

### Phase K — Integrations
Two-way Google Calendar sync, Zapier, Meta Ads lead import (feeding Phase
C's pipeline), SMS reminders, and a public developer API with webhooks.
Sequenced last because each integration is additive and none of the
earlier phases depend on it — this is where Simpledesk becomes
embeddable in a customer's existing toolchain once the core product is
solid.

## What's deliberately not phased (see recommendation table above)

Marketplace, "Byggepladsen" community/gamification, website builder, and
standalone reviews are not given phases. They're the four items most tied
to Byggers becoming a two-sided, network-effect consumer platform rather
than workforce/project-management software — a different strategic bet
than "match their advancement" implies on its own. Revisit if and when
Simpledesk's own growth strategy calls for them.

## Verification

Each phase, when its turn comes, follows this project's existing
convention exactly: `superpowers:brainstorming` (re-verifying the
"current state" claims above against live code, since several are marked
unverified) → a dated design doc in `docs/superpowers/specs/` → the
user's approval → `superpowers:writing-plans` → execution (subagent-driven
or inline, per the plan's own recommendation) → whole-branch review →
`superpowers:finishing-a-development-branch`'s integration menu. No phase
starts implementation before its own design doc is approved — this
roadmap sets order and intent, not permission to build.
