# Tenant Resolution (Subdomain Routing + Provisioning) — Design

## Intent and why

Simpledesk (the platform's product name; domain `simpledesk.dk`) is multi-tenant
at the data layer already — every table is scoped by `organizationId`, and a
logged-in session carries it (`auth.ts`, `lib/data/session.ts`). But nothing
today tells an *unauthenticated* request, or the login form itself, which
organization it is for. Every tenant currently shares one bare login page at
`/login`, with no way to show that tenant's own name/branding before they've
authenticated, and no boundary stopping a user from typing another tenant's
email on the right page (there's no "page" per tenant yet at all).

This phase gives each organization its own subdomain
(`<slug>.simpledesk.dk`), resolved by `middleware.ts` before auth runs, so the
rest of the app (and a later phase's branding work) has a reliable answer to
"which company is this visit for" from the very first request.

## Goals

- Each organization gets a unique, URL-safe slug and its own subdomain.
- `middleware.ts` resolves the requesting organization from the subdomain on
  every request, before the existing owner/carpenter/public gating runs.
- The login page can show the resolved organization's own name (full
  branding — logo — is Phase 3's job; this phase only has to make the name
  available to pass in).
- A user can only sign in on their own organization's subdomain — logging in
  with valid credentials on the wrong tenant's subdomain fails, the same way
  a wrong password does.
- A minimal script provisions a brand-new organization (name, slug, first
  owner user) — no self-serve "create a company" UI (YAGNI, matches the
  original roadmap's own call).
- Normann & Hansen's live production app and database are not touched by any
  part of this phase.

## Non-goals / anti-goals

- No self-serve organization creation UI or flow.
- No per-organization custom domains (only `<slug>.simpledesk.dk` subdomains).
- No change to what a session can access once logged in — this phase is
  about which subdomain a login is *allowed to happen on*, not new
  authorization logic inside `lib/data`.
- Not responsible for actually rendering per-tenant branding (logo, colors)
  — that's the next phase; this phase only resolves and exposes the
  organization's name/slug.

## Constraints

- Must not touch `/Users/magnus1970/Nogh` (Normann & Hansen's live repo/DB)
  in any way.
- All user-facing copy stays Danish.
- No new npm dependency — subdomain parsing from the `Host` header is plain
  string work, not a routing library.
- `/`, `/priser`, `/opret-konto` (the public marketing shell, Task:
  saas-shell-pages) continue to work unauthenticated on the **bare domain**
  (`simpledesk.dk` / `www.simpledesk.dk`) and in local dev on bare
  `localhost:3000` — they are not tenant-scoped and must not require a
  subdomain to resolve.
- Self-serve signup (`/opret-konto`) is itself how a *new* organization comes
  to exist today in the one case that matters right now (a prospective
  customer signing up) — this phase's provisioning script is for
  operator-run setup (e.g. seeding Normann & Hansen's own tenant later in
  Phase 5), not a replacement for that flow. The two should not conflict:
  `/opret-konto`'s existing server action already creates an organization
  row; this phase adds the `slug` column that action must now also populate
  (a per-signup slug, e.g. derived from the company name with a numeric
  suffix on collision).

## Approach

Subdomain-per-tenant, resolved in middleware — this is what the original
roadmap sketched and the owner confirmed (over holding off, or skipping
tenant routing for now).

**Local dev:** modern browsers resolve `<anything>.localhost` to `127.0.0.1`
with no `/etc/hosts` edit, and Next.js's dev server already binds
`0.0.0.0` (see `package.json`'s `next dev -H 0.0.0.0`), so
`acme.localhost:3000` works out of the box. No dev-only special-casing
needed beyond that.

**Schema:** add `organizations.slug` (`text`, unique, not null) — lowercase,
`[a-z0-9-]+`, derived from the company name at creation time (signup action
and the new provisioning script both go through one shared `lib/slug.ts`
helper: lowercase, strip accents/punctuation, collapse whitespace to `-`,
then append `-2`, `-3`, ... on collision).

**Middleware resolution:** extract the leftmost label of the `Host` header.
Three cases:
1. Host is the bare domain or `www` (`simpledesk.dk`, `localhost:3000`,
   `www.simpledesk.dk`) → no tenant; only the existing `PUBLIC_PATHS` /
   `PUBLIC_PREFIXES` routes and `/login` are reachable without a resolved
   organization. (Today's behavior, unchanged.)
2. Host's leftmost label matches a real `organizations.slug` → that
   request is "for" that organization; stash the slug on a request header
   (`x-org-slug`) middleware sets before calling `NextResponse.next()`, so
   Server Components can read it via `headers()` without a second DB
   round-trip of their own for the common case, and so `/login` can do one
   lookup itself to fetch the name to display.
3. Host's leftmost label doesn't match any slug → 404 (Next's default
   not-found), not a redirect to the bare domain — a typo'd or defunct
   subdomain should look exactly as absent as it is, not silently bounce
   somewhere that implies it half-worked.

**Login enforcement:** `authorize()` in `auth.ts` already loads the user row
by email before checking the password. Add one more check alongside the
existing lockout check: if the request resolved an organization (case 2
above) and the user's `organizationId` doesn't match it, fail the same way
a bad password does (`registerLoginFailure` + `return null`) — no
distinct error message that would let someone probe which emails exist on
a given tenant. On the bare domain (case 1) or an unresolved subdomain
(case 3 — which never reaches the login form at all, see above), login is
unaffected by this check, preserving today's behavior for the current
single-tenant dev flow until every real tenant actually has a subdomain.

**Provisioning script:** `scripts/create-organization.ts`, run via
`npx tsx scripts/create-organization.ts <name> <owner-email>` — generates
the slug from `<name>`, creates the `organizations` row, creates one owner
`users` row with a freshly generated temporary password that the script
prints once to stdout (not stored anywhere, not emailed — matches this
project's existing pattern of no out-of-band secret delivery). Must print
and require a non-interactive confirmation of which `DATABASE_URL` it's
about to write to before doing anything, per this project's standing
safety practice for any mutating one-off script.

## What's left to the builder

- Exact `x-org-slug` header plumbing and whether the login page reads it
  via `headers()` or middleware passes the organization's display name
  directly (either is fine; avoid a second DB round-trip only if it's
  free, don't contort the design to save one query).
- Exact slug-collision retry loop shape in `lib/slug.ts`.
- Whether `/opret-konto`'s existing action needs a schema/validation change
  beyond adding the slug (read the current action before assuming).
- Test strategy for middleware's new branching (this project already has
  `middleware.test.ts` covering the existing owner/carpenter/public logic —
  extend it, don't replace its structure).
