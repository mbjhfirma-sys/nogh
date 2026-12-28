# CLAUDE.md

This file provides guidance to Claude Code (claude.ai/code) when working with code in this repository.

Internal tool for the Danish carpentry firm **Normann & Hansen**: workforce and
project management. Next.js 15 (App Router) + React 19 + TypeScript + Tailwind,
Drizzle ORM against Neon Postgres, Auth.js v5, Vitest.

All user-facing copy is **Danish** — page titles, labels, toasts, metadata. Code,
comments and identifiers stay English.

## Development workflow: be a direct engineer, not a default orchestrator

Implement directly in the current session by default. Having subagents/forks/
Superpowers skills available is not a reason to use them — delegate only when
it gives a concrete speed, isolation, or context-management benefit.

Classify every task and match the process to it:

- **Simple** (styling, config, text, small components, minor bugs): implement
  directly, no plan doc, no agents, targeted verification only.
- **Standard** (ordinary features/endpoints/pages): a short mental plan,
  implement inline following existing conventions, run the relevant tests,
  review your own diff. No agents unless there's a concrete reason.
- **Complex** (architectural changes, multi-system work): write a focused
  plan, then execute it with `superpowers:executing-plans` (inline, one
  context, one final reviewer) — **not** `subagent-driven-development`'s
  fresh-implementer-plus-fresh-reviewer-per-task ceremony, even though that's
  the "recommended" default in `writing-plans`' handoff. This applies to
  forks/subagents too: when dispatching a fork to execute a plan, its dispatch
  prompt must say to use `executing-plans`, not leave the skill choice to it.
- **Critical** (auth, payments, migrations, anything touching the safety
  rules below): full risk analysis, specialized review, comprehensive tests —
  this is the one tier where heavier process earns its cost.

Other standing efficiency rules:
- Run targeted tests during implementation; save full-suite runs for before
  and after a merge, not after every task.
- Keep status updates terse — report progress, findings, decisions, and
  blockers only. Don't restate an unchanged plan/ledger/constraints on every
  idle check-in, and don't poll in a loop.
- Make the smallest complete change that fulfills the request; don't expand
  scope, refactor unrelated code, or add abstractions beyond what's asked.
- Proceed on reasonable, reversible decisions without asking first; ask only
  when requirements are genuinely ambiguous or the decision is high-risk.

None of the above relaxes the safety rules just below — they apply at every
task size, regardless of process tier.

## Safety rules (always apply, every task size)

- **Never touch `/Users/magnus1970/Nogh`.** That is a separate, unrelated
  repo: Normann & Hansen's live, in-production app with real users and a
  real database. Never read, write, `cd` into, or run any command against it
  or anything inside it. This repo (`nogh-platform`) and its own database/
  Vercel project/Pusher app/Blob store are fully independent of N&H's.
- **Confirm the DB host before any database-mutating command**
  (`db:migrate`, `db:seed`, `reset`, any raw write/throwaway script —
  `db:generate` only writes local files, so it's exempt). Print and check
  `DATABASE_URL`'s host from `.env.local` first: it must be exactly
  `ep-summer-credit-bol7ki8h-pooler.c-11.us-east-2.aws.neon.tech`. Never
  `ep-little-sun-a5tc0dq7-pooler` — that's N&H's production host, and a
  copy-paste mistake pointing a mutating command at it would be irreversible
  against real customer data.
- **Local-merge-only.** Finished branches merge locally into `main` without
  asking first (once tests/final review are clean) — but never push to any
  remote, never open a pull request, without separate explicit confirmation.

## Commands

```bash
npm run dev                # dev server (default port 3000)
npm run build              # production build
npm run test               # full suite: dotenv -e .env.local -- vitest run
npm run test:watch         # watch mode
npm run db:seed            # (re)seed the dev database from db/seed.ts
npm run reset              # alias for db:seed
npm run dev:fresh          # db:seed + rm -rf .next + dev
npm run db:generate        # drizzle-kit generate (create a migration from schema.ts)
npm run db:migrate         # drizzle-kit migrate (apply migrations)
npm run lint               # next lint
npx tsc --noEmit           # type check (no dedicated script)
```

Tests hit the real Neon dev database — there is no separate test database and no
mocking layer. Every `afterEach` cleans up only the rows its own test created
(scoped by user/project id); avoid reintroducing a blanket `db.delete(timeEntries)`
or similar — one used to sit in several `lib/data/time-entries.test.ts` blocks and
caused the full suite to flake by deleting rows a concurrently-running test file
was still asserting on.

## Environment

`.env.local` (git-ignored) supplies:

- `DATABASE_URL` — Neon Postgres connection string. Required.
- `AUTH_SECRET` — Auth.js v5 session/JWT secret. Required.
- `BLOB_READ_WRITE_TOKEN` — Vercel Blob token, read implicitly by `@vercel/blob`.
  Only needed for file uploads on the Kvalitetssikring (photos) and Dokumenter tabs.
  **Not currently configured in this environment** — those uploads fail until it is set
  (the UI now surfaces a Danish error toast rather than falsely reporting success).
- `PUSHER_APP_ID`, `PUSHER_KEY`, `PUSHER_SECRET`, `PUSHER_CLUSTER` — Pusher Channels
  app credentials, read by `lib/realtime.ts`'s `notifyChange()` to push a "changed"
  event to every open tab after a mutation. `NEXT_PUBLIC_PUSHER_KEY` /
  `NEXT_PUBLIC_PUSHER_CLUSTER` are the client-safe copies `components/live-updates.tsx`
  subscribes with. If any of the six is missing, both sides degrade silently to
  no live updates rather than throwing — see the missing-env-var guards in those
  two files. Must be set on the production host too, not just `.env.local`.
- `RESEND_API_KEY`, `RESEND_FROM_EMAIL` — Resend email credentials, read by
  `lib/email.ts`'s `sendEmail()` (`RESEND_FROM_EMAIL` is the verified sender, e.g.
  `Nogh <noreply@…>`). **Not currently configured in this environment** — if either is
  missing, `sendEmail()` returns `{ ok: false, error: "..." }` (distinct from a real
  provider-side failure, which returns the same shape with the provider's own error)
  rather than throwing, so email silently degrades to disabled rather than breaking
  the action that sent it. Must be set on the production host too, not just `.env.local`.
- `GATEWAYAPI_API_TOKEN` — GatewayAPI SMS token, read by `lib/sms.ts`'s `sendSms()`.
  **Not currently configured in this environment** — same `{ ok: false, error }`
  degrade-silently framing as `sendEmail()` above. Must be set on the production
  host too, not just `.env.local`.
- `RESEND_WEBHOOK_SECRET`, `GATEWAYAPI_WEBHOOK_SECRET` — optional signing secrets
  checked by `app/api/webhooks/resend/route.ts` and `app/api/webhooks/gatewayapi/route.ts`
  (Resend's `svix-*` headers; GatewayAPI's `X-Gwapi-Signature` JWT). **Not currently
  configured in this environment** — while unset, both webhooks accept unverified
  requests, same as before this check existed. Set both before real provider keys go
  live, so a forged delivery-status callback can't flip another tenant's message status.
- `APP_URL` — base URL for customer-facing links in emails, e.g. a sent quote's
  `/tilbud-svar/<token>` link built by `lib/data/quotes.ts`'s `sendQuote`. Server-only
  (deliberately no `NEXT_PUBLIC_` prefix, unlike the Pusher pair above) and falls
  back to `http://localhost:3000` when unset, so dev/tests work unconfigured. Must
  be set to the real production origin on the production host.
- `WEBHOOK_SECRET_ENCRYPTION_KEY` — 32-byte hex key (`openssl rand -hex 32`) for
  AES-256-GCM encryption of outbound webhook subscription secrets, read by
  `lib/webhook-delivery.ts`'s `encryptWebhookSecret`/`decryptWebhookSecret`
  (Phase K). Unlike the optional integrations above, there is no silent
  degradation here: `createWebhookSubscription` and `deliverWebhook` both throw
  `WEBHOOK_ENCRYPTION_NOT_CONFIGURED` while it's unset. Must be set on the
  production Vercel deployment too, not just `.env.local` — and once set in
  production, never rotated without re-encrypting existing subscriptions'
  secrets first, or every existing delivery starts failing to decrypt.

## Architecture

### Session-first data layer

The central rule: **every exported function in `lib/data/*.ts` takes the caller's
session as its first argument and enforces authorization itself.** No page, layout,
or server action queries Drizzle directly — they call a `lib/data` function.

Two authorization shapes:

- **Owner-only** — a local `requireOwner(session)` throwing `"Not authorized"`
  (`schedule.ts`, most of `time-entries.ts`, mutations in `tasks.ts`).
- **Owner-or-assigned-carpenter** — delegate to `getProjectDetail(session, projectId)`
  in `lib/data/projects.ts`, which checks `project_assignments` for non-owners and
  throws if there is no assignment. `photos.ts`, `documents.ts`, `notes.ts` and
  `tasks.ts` all route their project-scoped reads *and* mutations through it, so a
  mutation can never touch a project the caller cannot see.

A third shape covers self-scoped carpenter functions (`getMyStatus`, `clockIn`/
`startBreak`/`endBreak`/`clockOut`, `getMyWeekHours`, `getMyWeekSchedule`,
`listMyProjects`): no `userId` parameter at all — every one derives its scope
from `session.user.id`, so there is no call site that could pass an arbitrary
user's id. `clockIn` additionally checks `project_assignments` before opening
a work entry, since the project id *is* caller-supplied there.

Phase K (Integrations & Public API) adds a fourth, no-session-at-all shape:
`resolveApiKey` (`lib/data/api-keys.ts`) resolves a request's `Authorization:
Bearer <key>` to a bare `{ organizationId }` — there is no session until
*after* the key resolves. `lib/data/public-api.ts`'s `list*ForApi` functions
take that `organizationId` directly rather than a session, by design (see the
Phase K design doc's Authentication section) — never the existing
owner-scoped `lib/data` functions reused as-is. `emitWebhookEvent`
(`lib/data/webhooks.ts`) likewise takes `organizationId` directly: an
internal fire-and-forget helper, never called from a route or action
directly, only from `createProject`/`acceptQuoteByToken`/`markInvoicePaid`.

### Routing and auth

- Auth.js v5 (`auth.ts`) with a **Credentials** provider, JWT session strategy,
  bcrypt password hashes in `users.password_hash`. The `jwt`/`session` callbacks
  carry `id` and `role` onto the session.
- `lib/data/session.ts` exposes `requireSession()` and `requireOwnerSession()` —
  this is how pages and server actions obtain the `AppSession` they pass into
  `lib/data` functions.
- `app/(owner)/*` and `app/(carpenter)/*` are gated **twice** each
  (defense-in-depth): `middleware.ts` redirects a non-owner off the owner
  prefixes (`/dashboard`, `/kalender`, `/projekter`, `/medarbejdere`, `/timer`,
  `/indstillinger`) to `/hjem`, and a non-carpenter off the carpenter prefixes
  (`/hjem`, `/mit-kalender`, `/mine-projekter`, `/mine-timer`) to `/dashboard`;
  each route group's own `layout.tsx` re-checks the session server-side and
  redirects to `/login`. Route groups don't create separate URL namespaces, so
  the carpenter routes use their own paths throughout rather than reusing
  `/kalender`, `/projekter`, `/timer`.
- After login, `app/page.tsx` resolves the actual landing route by role
  (`owner` → `/dashboard`, `carpenter` → `/hjem`) — `app/login/actions.ts`
  redirects to `/` and lets it decide, rather than hardcoding a destination.
- Unauthenticated requests are redirected to `/login` by the middleware,
  **except** `/tilbud-svar/[token]` and its `/pdf` sub-route — the public,
  session-free quote accept/reject page a customer reaches from their email,
  scoped entirely by the `accessToken` column's own DB-uniqueness rather than
  by any auth check. It lives at that distinct top-level path, not under
  `/tilbud`, specifically to avoid colliding with the owner-only quote detail
  page at `/tilbud/[id]`.

### Data flow

Server Components read via `lib/data`; mutations are server actions in
`app/(owner)/**/actions.ts` that call the same `lib/data` functions and
`revalidatePath`. Client components hold only local UI state — note that
`components/calendar/week-grid.tsx` seeds `useState` from its `entries` prop, so
`app/(owner)/kalender/page.tsx` passes `key={weekStart}` to force a remount when the
week changes.

A quote's PDF is rendered server-side with `@react-pdf/renderer`
(`lib/quote-pdf.tsx`'s `renderQuotePdf`), fresh on every request rather than
from a stored file, so a download always reflects the quote's current state.
`sendQuote` in `lib/data/quotes.ts` calls it to attach the PDF to the sent
email, `app/tilbud-svar/[token]/pdf/route.ts` calls it for the public page's
own download link, and `app/(owner)/tilbud/[id]/pdf/route.ts` for the owner's,
which works in every status (no token needed).

## Timezone convention

The business is Danish and reasons in **Copenhagen local time**, not UTC and not
server-local time. All date/time computation relative to "now" — what day is today,
what time is it — goes through `lib/time.ts`:

- `copenhagenDateString(date)` → `"YYYY-MM-DD"` for that instant in Copenhagen
- `copenhagenMinutesSinceMidnight(date)` → minutes since Copenhagen midnight
- `formatCopenhagenTime(date)` → `"HH:MM"` in Copenhagen

Do not reintroduce `new Date().toISOString().slice(0, 10)` or
`.toISOString().slice(11, 16)` for user-facing days/times — that is UTC, and has
already produced three separate bugs in this repo (wrong "today", a calendar week
off by one near midnight, and a clock-in time an hour or two early).

Timestamps are stored as Postgres `timestamp` **without** time zone
(`db/schema.ts`); `schedule_entries` uses `date` + `time` columns and pure
`"YYYY-MM-DD"` / `"HH:MM"` strings. Helpers that operate on already-resolved date
strings (`addWeeks`, `formatWeekLabel` in `lib/calendar-week.ts`) do UTC math on
purpose — there is no ambiguity once the day is resolved.

**Known limitation (accepted, not fixed):** the day-boundary range queries in
`lib/data/time-entries.ts` build bounds as `new Date(today + "T00:00:00")` — server-local,
not DST-precise. Near midnight these can be off by up to the DST offset. The *day*
they compute is now correct (via `lib/time.ts`); only the query bounds are approximate.

## Dev-only quick login

`app/login/page.tsx` has a `process.env.NODE_ENV === "development"` gated panel with
one-click login buttons for all 7 seeded accounts (1 owner, 6 carpenters). It is
tree-shaken out of production builds — verified.

Seeded credentials live in `db/seed.ts`: `owner123` (martin@normann-hansen.dk) and
`carpenter123` (the six carpenters). These are **placeholder dev credentials** —
rotate them before any deployment with real users.

## Phase status

**Phase 1 — owner-only core, built:** Dashboard, Kalender (weekly schedule grid
with drag-to-move), Projekter list + create, and Project Detail's seven tabs
(Overblik, Opgaver, Materialer, Timer, Kvalitetssikring, Dokumenter, Noter) —
"Kvalitetssikring" is where photo upload/gallery lives, not a separate
"Billeder" tab.

**Phase 2 — built:** Medarbejdere (employee list + create dialog, per-employee
detail with Oversigt/Kalender/Timer/Projekter tabs), company-wide Timer overview
(`/timer`, weekly MAN–FRE + total table with click-to-drill-down into a day's
entries — edit existing work entries or add new ones), and Indstillinger
(company profile form + password change).

**Phase 3 — built:** the carpenter mobile experience under
`app/(carpenter)/...`, its own bottom-tab-nav route group: Hjem (today's work
and time logging, via the retrospective daily-entry model — `saveMyDayEntries`
in `lib/data/time-entries.ts`, superseding an earlier live clock-in concept),
Mit Kalender (read-only own-schedule list), Mine Projekter (assigned-projects grid
+ six-tab detail — Overblik/Opgaver/Materialer/Kvalitetssikring/Dokumenter/Noter,
reusing `PhotoGallery`/`NoteList`/`DocumentList` via injected server-action props
rather than duplicating them), and Mine Timer (own weekly hours, read-only).
`/kommer-snart` is gone — carpenters now have a real landing page.

**Phase 4 — built:** the Project→Etape→Blok tree (`projects.parentProjectId`,
depth capped at two hops), extra-work cases (`extra_work_cases`), and the
bonus/time-target engine (`lib/time-balance.ts`, `components/projects/time-target-card.tsx`
— target/used/potential-bonus/over-target, rendered on both owner and carpenter
project views) with multi-level hours rollups (`getProjectTimeTargetSplit`,
`getProjectPhaseSummaries`, `getBlokHoursSummaries`, `getProjectHours` in
`lib/data/projects.ts` / `lib/data/time-entries.ts`).

**Phase 5 — built:** connecting hours, assignments, calendar and photos more
tightly:
- A unified, filterable hours drill-down (`getProjectHoursTree`,
  `getProjectHoursDetail` in `lib/data/projects.ts`, rendered by
  `components/projects/hours-tree-view.tsx` on the project Timer tab) plus a
  cross-project historical comparison page (`/projekter/sammenlign`).
- Employee assignment management: `createProject` now defaults to assigning
  every active (non-archived) carpenter to a new top-level project, or
  inherits the parent's current team for a new Etape/Blok;
  `project_assignments.removed_at` soft-removes an assignment (preserving
  history access, blocking new time-logging) without ever being silently
  resurrected by scheduling; `users.archived_at` excludes a departed carpenter
  from those defaults. Managed from a `TeamManagementPanel` on each project's
  Overblik tab; Kalender's shift dialog warns if scheduling a removed carpenter.
- Kalender's week grid can toggle on a registered-time overlay next to the
  planned schedule (`getWeekActualTimeEntries`, `lib/calendar-actual-diff.ts`),
  plus a missing-registrations banner in the sidebar.
- `project_photos` gained optional `task_id`/`extra_work_case_id` tagging (at
  most one set, enforced by a DB CHECK constraint) with filtering in
  `PhotoGallery`.

Phases 1–5 above predate this repo's split into a multi-tenant platform (see
the top of this file) and describe Normann & Hansen's original single-tenant
tool. Everything below is this platform's own, built on top of it, and all
of it is merged to `main`:

**Organizations foundation — built:** every table gained an `organization_id`
column and every `lib/data` function an organization-scoped authorization
check, on top of the owner/carpenter roles from Phase 1 (a cross-tenant
isolation test suite, `lib/data/cross-tenant-isolation.test.ts`, is this
migration's backstop); email login replaced username login; a redesigned
sidebar (`components/sidebar-v2.tsx`) and dashboard landed alongside it.

**Customers foundation — built:** a customer record (contacts, addresses,
notes), a `henvendelser` (inquiries) pipeline with follow-up tracking and
overdue flagging, CVR company lookup (cvrapi.dk) and Excel customer import,
real email/SMS sending (Resend/GatewayAPI) with delivery-status webhooks, and
linking a `projects` row to a customer/address. Built on top of organizations
foundation.

**Tilbud foundation — built:** the quote ("tilbud") lifecycle — draft → sent →
accepted/rejected (`quotes.status`), with versioning (`createNewVersion`) and
duplication (`duplicateQuote`) alongside the owner-facing create/edit/send
flow under `/tilbud`; PDF generation via `@react-pdf/renderer`
(`lib/quote-pdf.tsx`, new dependency); sending a quote by email with the PDF
attached (`sendQuote`) and overdue follow-up reminders (`sendQuoteFollowUp`,
`getOverdueQuoteFollowUps`); and the public, token-based accept/reject page
at `/tilbud-svar/[token]` (no session — scoped entirely by the `accessToken`
column's own DB-uniqueness), whose acceptance converts the quote into a real
project. The owner's quote list highlights quotes overdue for follow-up.
Built on top of customers foundation.

**Phases A–K — built:** the Byggers.com-parity roadmap (strategy doc:
`docs/superpowers/specs/2026-12-26-platform-feature-roadmap-design.md`).
Granular team permissions (role matrix, per-area rights, economy-visibility
toggle, effective-dated cost rate + overhead); quote upgrades (AI-assisted
drafting from past line items, view tracking, visual templates, grouped
line-item sections); leads-pipeline enrichment (win probability, priority,
expected close date, bulk import, real lead→quote conversion); scheduling's
proactive conflict warning in the shift create/edit dialog
(`hasOverlappingEntry`); the QA/photo tab upgrade (AI-derived checklists,
deviation tagging, before/after pairing, version-locking, e-signature);
materials supplier-catalog with best-price lookup and purchase orders;
supplier-invoice AP automation (review-queue CRUD; OCR/auto-match scope per
its own design doc); invoicing & accounting sync (generate from quote or
project, PDF/send, reminder escalation via `app/api/cron/invoice-reminders`,
public token page `/faktura-svar/[token]`); mobile offline-first capture
(installable PWA, offline queue for hours/notes/photos, GPS-triggered
arrival check-in, sync-status badge — plus a follow-up pass adding
retry/discard UI, an offline fallback for notes, and app-shell caching for a
fully offline cold start); payroll export (`/loeneksport`, normal/overtime
split, CSV); and integrations (API keys, public REST read API under
`/api/v1` for projects/customers/quotes/invoices, outbound webhooks
(`quote.accepted`/`project.created`/`invoice.paid`) with signed
delivery/retry/auto-disable, an Integrationer owner UI, and an SMS channel
on invoice reminders alongside the existing email one).

**Not built yet:**
- Google Calendar two-way sync, a formal Zapier app listing, and Meta Ads
  lead import — deliberately out of scope: each needs an external developer
  account/OAuth setup only the owner can create (Google Cloud, a Zapier
  partner review, a Meta for Developers app). The public API + webhooks
  already cover most of what Zapier would add.
- A computed total/amount on `/api/v1/invoices` and the `invoice.paid`
  webhook payload — `ApiInvoice` carries every other invoice field but no
  total, matching `ApiQuote`'s own precedent (amounts live in line items,
  which neither public-API resource exposes); a consumer has to derive it
  elsewhere. Additive if ever needed.
- Online payments on the customer-facing invoice page — invoicing tracks
  paid/outstanding/overdue, but there is no payment gateway/checkout flow;
  deliberately not built (owner's call).
- A residual SSRF gap in the webhook URL validator
  (`lib/data/webhooks.ts`'s `isPrivateOrLocalHostname`): an IPv4-mapped
  IPv6 literal bypasses the private-IP check.
- Payment terms on a customer record; the `xlsx` package's two known
  advisories, unresolved; reopening a converted/closed inquiry from the UI;
  clearing a project's description/start/end date (only customer/address
  clearing was built).
- Marketplace, the "Byggepladsen" community/gamification ladder, a website
  builder, and standalone reviews — deliberately not phased: a different
  business model (consumer/network-effect platform) than workforce/project
  management software; revisit only if that strategy changes.
- Migrating Normann & Hansen's own production data onto this platform —
  explicitly the last step, only once everything else is built and the
  owner is satisfied with it.

Scope and design for Phases 1–3 live in
`docs/superpowers/specs/2026-08-31-normann-hansen-phase1-design.md` and
`docs/superpowers/plans/2026-08-31-normann-hansen-phase1.md`. The carpenter
time-registration model (Phase 4's retrospective daily-entry design,
superseding an earlier live clock-in concept) is documented in
`docs/superpowers/specs/2026-09-22-carpenter-time-registration-redesign-design.md`.
