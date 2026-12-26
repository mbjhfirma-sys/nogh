# Tenant Resolution (Subdomain Routing + Provisioning) Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Give every organization its own subdomain (`<slug>.simpledesk.dk`),
resolved by `middleware.ts` before the existing owner/carpenter/public
gating runs, enforce that a user can only log in on their own
organization's subdomain, show that organization's own name on its login
page, and provide a minimal script to provision a brand-new organization.

**Architecture:** A new `organizations.slug` column (unique, URL-safe) is
the join key between a subdomain and a tenant. Two small, independently
unit-testable pure helpers do the string work with no DB access —
`lib/slug.ts` (name → slug, with collision suffixing left to its one
caller) and `lib/tenant-host.ts` (Host header → resolved slug or "no
tenant"). `middleware.ts` calls the latter, does one DB existence check,
and — exactly like the `jwt` callback in `auth.ts` already does on every
request today — this is a proven-safe place for a DB read in this
codebase's runtime. `auth.ts`'s `authorize()` reuses the same host-resolution
helper (via NextAuth v5's `authorize(credentials, request)` second
argument) to reject a login attempted on the wrong tenant's subdomain.
`app/login/page.tsx` becomes a thin Server Component wrapper around a new
client component (`components/login-form.tsx`, today's page content
renamed and given one new prop) so it can read the resolved slug and show
that organization's real name before the user has authenticated.

**Tech Stack:** Next.js 15 (App Router) Server/Client Components, NextAuth
v5 Credentials provider, Drizzle ORM / Neon Postgres, Vitest.

**Spec:** `docs/superpowers/specs/2026-12-26-tenant-resolution-design.md`

## Global Constraints

- Never run any command against `/Users/magnus1970/Nogh` (Normann &
  Hansen's live repo/DB) — every task in this plan touches only
  `/Users/magnus1970/nogh-platform`.
- All user-facing copy stays Danish.
- No new npm dependency.
- Before running `scripts/create-organization.ts` against a real database,
  the script must print the `DATABASE_URL` host it's about to write to and
  require a typed confirmation — this project's standing practice for any
  mutating one-off script.
- The bare domain (`simpledesk.dk`, `www.simpledesk.dk`) and local dev's
  bare `localhost:3000` must keep working exactly as they do today
  (unauthenticated marketing shell at `/`, `/priser`, `/opret-konto`,
  generic `/login`) — this plan only adds *new* subdomain behavior, it
  never changes bare-domain behavior.
- `organizations.slug` is unique and not null; the dev database currently
  has exactly one row (freshly reseeded) with no existing migration
  history to preserve, so the migration task reseeds rather than backfills
  (see Task 2).

## Review Focus

- The bare domain, `www`, and plain `localhost:3000` must never be treated
  as an unknown subdomain (must not 404, must not require a resolved
  organization to reach `/`, `/priser`, `/opret-konto`, or `/login`).
  (Task 4, Task 5)
- Two organizations whose names slugify to the same string (e.g. "Hansen
  Tømrer ApS" and "Hansen Tømrer") must each get a distinct, stable slug,
  not a silent overwrite or a thrown unique-constraint error surfaced to
  the signup form. (Task 3)
- A correct email + password submitted on a *different* tenant's
  subdomain than the one that account belongs to must fail exactly like a
  wrong password — same generic error message, same rate-limit bump — so
  the response never discloses which emails exist on a given tenant.
  (Task 6)
- A subdomain whose leftmost label matches no organization's slug (a
  typo, or a deleted tenant) must 404, not redirect to the bare domain or
  silently fall through to generic behavior. (Task 5)
- `scripts/create-organization.ts` must refuse to proceed without an
  explicit confirmation naming the exact database host it would write to.
  (Task 8)

---

## Task 1: `lib/slug.ts` — name-to-slug helper

**Files:**
- Create: `lib/slug.ts`
- Test: `lib/slug.test.ts`

**Interfaces:**
- Produces: `slugify(input: string): string` — lowercase, transliterates
  `æ`→`ae`, `ø`→`oe`, `å`→`aa` (same three substitutions
  `lib/data/organizations.ts`'s existing `deriveUsername` already uses),
  replaces every run of one-or-more characters outside `[a-z0-9]` with a
  single `-`, trims leading/trailing `-`, and falls back to `"org"` if the
  result is empty (e.g. an input of just punctuation). Does not truncate
  length and does not add a numeric suffix — collision handling is the
  caller's job (Task 3), since only the caller knows what "already taken"
  means for its own table.

- [ ] **Step 1: Write the failing tests**

```typescript
import { describe, it, expect } from "vitest";
import { slugify } from "./slug";

describe("slugify", () => {
  it("lowercases and hyphenates spaces", () => {
    expect(slugify("Hansen Tømrer ApS")).toBe("hansen-toemrer-aps");
  });
  it("transliterates æ, ø, å", () => {
    expect(slugify("Åse & Søn")).toBe("aase-soen");
  });
  it("collapses runs of punctuation to one hyphen", () => {
    expect(slugify("A.B.C.  Byg---Co")).toBe("a-b-c-byg-co");
  });
  it("trims leading/trailing hyphens", () => {
    expect(slugify("-Byg!")).toBe("byg");
  });
  it("falls back to \"org\" for an empty result", () => {
    expect(slugify("!!!")).toBe("org");
  });
});
```

- [ ] **Step 2: Run tests to verify they fail**

Run: `npx vitest run lib/slug.test.ts`
Expected: FAIL with "slugify is not a function" (module doesn't exist yet)

- [ ] **Step 3: Implement `slugify` in `lib/slug.ts`**

- [ ] **Step 4: Run tests to verify they pass**

Run: `npx vitest run lib/slug.test.ts`
Expected: PASS, all 5 tests

- [ ] **Step 5: Commit**

```bash
git add lib/slug.ts lib/slug.test.ts
git commit -m "feat: add slugify helper for organization subdomains"
```

---

## Task 2: `organizations.slug` schema column + migration + seed

**Files:**
- Modify: `db/schema.ts` (the `organizations` table, ~line 39-52)
- Modify: `db/seed.ts` (the one seeded organization row)
- Modify: `db/seed.test.ts` (if it asserts the organization row's shape)
- Create: a new Drizzle migration (via `npm run db:generate`)

**Interfaces:**
- Consumes: nothing from Task 1.
- Produces: `organizations.slug` — `text("slug").notNull().unique()`, with
  a database-level random default (see Step 1) — every later task in this
  plan reads/writes this column.

**Why a database-level default, not a bare `NOT NULL`:** confirmed by
grepping the whole repo (`grep -rln "insert(organizations)"`) before
writing this task — **28 files** insert an `organizations` row directly
(most test files create a second "Org B" inline for cross-tenant
isolation checks, each with its own local helper rather than a shared
one; `db/test-helpers.ts`'s own `getDefaultOrganizationId` fallback does
the same). Requiring every one of those 28 call sites to supply a slug
would turn this task into an unrelated 28-file mechanical sweep. A
database-level default sidesteps that entirely: any insert that doesn't
specify `slug` gets a harmless, collision-proof random one automatically
(nothing outside this plan's own production code paths — signup,
provisioning, seed — needs a *meaningful* slug), while every insert that
*does* specify `slug` (Task 3's `createOrganizationWithOwner`, the
provisioning script, the seed file) overrides the default exactly as
normal for any column default.

- [ ] **Step 1: Add the column**

In `db/schema.ts`, add
`` slug: text("slug").notNull().unique().default(sql`gen_random_uuid()`), ``
to the `organizations` table definition, directly after `name`
(`gen_random_uuid()` is a Postgres built-in since v13, available on Neon
with no extension to enable; import `sql` from `drizzle-orm` at the top
of the file if it isn't already imported there).

- [ ] **Step 2: Generate the migration**

Run: `npm run db:generate`
Expected: a new `drizzle/00XX_<name>.sql` adding the `slug` column with a
`NOT NULL` + `UNIQUE` constraint and a `gen_random_uuid()` default, plus
the matching `drizzle/meta/*` snapshot/journal entries.

- [ ] **Step 3: Update the seed data**

In `db/seed.ts`, add `slug: "normann-hansen"` to the one organization row
it inserts (`"Normann & Hansen (dev)"`) — explicit here since this is the
one seeded row a human might actually visit by subdomain in local dev.

- [ ] **Step 4: Apply the migration and reseed**

Run: `npm run db:migrate && npm run db:seed`

Before running either, print the resolved `DATABASE_URL` host and confirm
it is this project's own Neon dev database, not Normann & Hansen's
(`ep-little-sun-a5tc0dq7-pooler` — must never match).

Expected: both commands exit 0.

- [ ] **Step 5: Fix any test asserting the organization row's exact shape**

Run: `npx vitest run db/seed.test.ts`
If it fails on a row-shape assertion that doesn't yet expect `slug`,
update that one assertion to include `slug: "normann-hansen"`.

- [ ] **Step 6: Run the full suite to confirm the default avoided any breakage**

Run: `npm test`
Expected: PASS, with no fixes needed in any of the 28 files identified
above — the whole point of the default from Step 1. If any test *does*
fail here, it means that test asserts something about `organizations`
rows that a random `slug` value violates (e.g. a snapshot/shape
assertion) — fix that specific assertion, not the insert call.

- [ ] **Step 7: Commit**

```bash
git add db/schema.ts db/seed.ts db/seed.test.ts drizzle/
git commit -m "feat: add organizations.slug column"
```

---

## Task 3: Wire slug generation into organization creation

**Files:**
- Modify: `lib/data/organizations.ts`
- Modify: `lib/data/organizations.test.ts`

**Interfaces:**
- Consumes: `slugify(input: string): string` (Task 1);
  `organizations.slug` (Task 2).
- Produces: `createOrganizationWithOwner`'s returned `organization` object
  now includes `slug`. No other function in this plan calls into this
  file's collision-retry logic directly — it is this file's own concern.

- [ ] **Step 1: Write the failing tests**

Add to `lib/data/organizations.test.ts` (following that file's existing
`createOrganizationWithOwner` test setup/teardown pattern):

```typescript
it("derives a slug from the company name", async () => {
  const { organization } = await createOrganizationWithOwner({ ...validInput, companyName: "Hansen Tømrer ApS" });
  expect(organization.slug).toBe("hansen-toemrer-aps");
});

it("appends a numeric suffix when the derived slug is already taken", async () => {
  await createOrganizationWithOwner({ ...validInput, companyName: "Byg A/S", ownerEmail: "first@example.com" });
  const { organization } = await createOrganizationWithOwner({ ...validInput, companyName: "Byg A/S", ownerEmail: "second@example.com" });
  expect(organization.slug).toBe("byg-as-2");
});
```

(Use this file's real cleanup pattern — e.g. its existing
`afterEach`/tracked-id deletion — for both organizations created here, not
a blanket delete.)

- [ ] **Step 2: Run tests to verify they fail**

Run: `npx vitest run lib/data/organizations.test.ts`
Expected: FAIL — `organization.slug` is `undefined` (schema has the column
since Task 2, but nothing sets it yet).

- [ ] **Step 3: Implement the collision-retry loop in `createOrganizationWithOwner`**

Compute `const baseSlug = slugify(input.companyName.trim())` where the
existing `addressLine` is computed. Before the `db.batch` insert, loop:
try `baseSlug`, then `${baseSlug}-2`, `${baseSlug}-3`, ... querying
`organizations` by slug (same `db.select(...).limit(1)` shape the file
already uses for the `existingCvr` check) until one is unused; pass that
value as `slug` in the `organizations` insert's `.values({...})`. This
check-then-insert has the same benign race as the existing `existingEmail`
pre-check right above it in this file (the `db.batch`'s own unique
constraint is the real backstop; a concurrent collision on the exact same
slug is already handled by `isUniqueViolation` catching a `23505` and
this function's caller getting a thrown error to retry the whole signup,
exactly like today's email-collision path).

- [ ] **Step 4: Run tests to verify they pass**

Run: `npx vitest run lib/data/organizations.test.ts`
Expected: PASS, both new tests plus every pre-existing test in the file.

- [ ] **Step 5: Commit**

```bash
git add lib/data/organizations.ts lib/data/organizations.test.ts
git commit -m "feat: derive a unique slug when creating an organization"
```

---

## Task 4: `lib/tenant-host.ts` — Host header resolution helper

**Files:**
- Create: `lib/tenant-host.ts`
- Test: `lib/tenant-host.test.ts`

**Interfaces:**
- Consumes: nothing.
- Produces: `resolveSlugFromHost(host: string | null): string | null` —
  returns `null` for a bare/no-tenant host, otherwise the candidate slug
  (not yet checked against the DB — that's the caller's job in Tasks 5-6,
  since only they know whether to 404 or merely skip a check on a miss).
  Consumed by `middleware.ts` (Task 5) and `auth.ts` (Task 6).

- [ ] **Step 1: Write the failing tests**

```typescript
import { describe, it, expect } from "vitest";
import { resolveSlugFromHost } from "./tenant-host";

describe("resolveSlugFromHost", () => {
  it("returns null for the bare production domain", () => {
    expect(resolveSlugFromHost("simpledesk.dk")).toBeNull();
  });
  it("returns null for www on the production domain", () => {
    expect(resolveSlugFromHost("www.simpledesk.dk")).toBeNull();
  });
  it("returns null for bare localhost with a port", () => {
    expect(resolveSlugFromHost("localhost:3000")).toBeNull();
  });
  it("returns null for a null host", () => {
    expect(resolveSlugFromHost(null)).toBeNull();
  });
  it("returns the slug for a production subdomain", () => {
    expect(resolveSlugFromHost("acme.simpledesk.dk")).toBe("acme");
  });
  it("returns the slug for a local dev subdomain", () => {
    expect(resolveSlugFromHost("acme.localhost:3000")).toBe("acme");
  });
});
```

- [ ] **Step 2: Run tests to verify they fail**

Run: `npx vitest run lib/tenant-host.test.ts`
Expected: FAIL with "resolveSlugFromHost is not a function"

- [ ] **Step 3: Implement `resolveSlugFromHost` in `lib/tenant-host.ts`**

Strip a trailing `:<port>` before splitting on `.`. Treat the host as
"no tenant" (return `null`) when, after stripping the port, it equals
`"simpledesk.dk"`, `"www.simpledesk.dk"`, or `"localhost"` — otherwise, if
it ends with `".simpledesk.dk"` or `".localhost"`, return everything
before that suffix as the slug. Any other host (shouldn't occur in
practice, since Vercel/local dev are the only two deployments this app
has) also returns `null` rather than guessing.

- [ ] **Step 4: Run tests to verify they pass**

Run: `npx vitest run lib/tenant-host.test.ts`
Expected: PASS, all 6 tests

- [ ] **Step 5: Commit**

```bash
git add lib/tenant-host.ts lib/tenant-host.test.ts
git commit -m "feat: add Host header to tenant-slug resolution helper"
```

---

## Task 5: `middleware.ts` subdomain routing

**Files:**
- Modify: `middleware.ts`
- Modify: `middleware.test.ts`

**Interfaces:**
- Consumes: `resolveSlugFromHost(host): string | null` (Task 4);
  `organizations.slug` (Task 2).
- Produces: every downstream Server Component can read the resolved
  organization's slug via `headers().get("x-org-slug")` — consumed by
  Task 7 (login page).

- [ ] **Step 1: Write the failing tests**

Add to `middleware.test.ts`, following its existing `fakeRequest`/
`callMiddleware` pattern (extend `fakeRequest` to also accept and set a
`host` header on the constructed request object, and mock `@/db` the same
way this file already mocks `@/auth` — a `vi.mock("@/db", ...)` returning
a stub whose `select().from().where().limit()` chain resolves to
`[{ slug: "acme" }]` or `[]` as each test needs):

```typescript
describe("subdomain resolution", () => {
  it("passes through unchanged on the bare domain", async () => {
    const res = await callMiddleware("/login", null, { host: "simpledesk.dk" });
    expect(res.status).toBe(200);
  });
  it("404s on a subdomain matching no organization", async () => {
    const res = await callMiddleware("/login", null, { host: "ghost.simpledesk.dk" }, /* db returns [] */);
    expect(res.status).toBe(404);
  });
  it("passes through and sets x-org-slug for a known subdomain", async () => {
    const res = await callMiddleware("/login", null, { host: "acme.simpledesk.dk" }, /* db returns [{slug:"acme"}] */);
    expect(res.status).toBe(200);
    expect(res.headers.get("x-middleware-request-x-org-slug")).toBe("acme");
  });
});
```

(The exact mock shape for "db returns X" is this task's own call — match
whatever minimal stub shape lets `middleware.ts`'s new code path run; the
point proven is the three status/header outcomes above. Next.js's
request-header-mutation convention surfaces an added request header on
the response under the `x-middleware-request-<name>` key in tests that
inspect the returned `NextResponse` directly, as this file's existing
`callMiddleware` helper does.)

- [ ] **Step 2: Run tests to verify they fail**

Run: `npx vitest run middleware.test.ts`
Expected: FAIL — bare-domain case gets today's unrelated redirect/pass
behavior by coincidence, but the 404 and `x-org-slug` cases fail outright
since the resolution code doesn't exist yet.

- [ ] **Step 3: Implement subdomain resolution in `middleware.ts`**

At the top of the `auth((req) => { ... })` handler, before the existing
`pathname` logic: call `resolveSlugFromHost(req.headers.get("host"))`. If
`null`, fall through to today's logic completely unchanged. If a slug
string, query `organizations` for a row with that slug (`limit(1)`); if
none found, return a 404 response; if found, clone the request headers,
set `x-org-slug` to the resolved slug, and continue into the existing
logic via `NextResponse.next({ request: { headers: <cloned headers> } })`
instead of a bare `NextResponse.next()` at every one of this function's
existing pass-through return points (the ones that don't already redirect
elsewhere).

- [ ] **Step 4: Run tests to verify they pass**

Run: `npx vitest run middleware.test.ts`
Expected: PASS — every pre-existing test in this file plus the three new
ones.

- [ ] **Step 5: Commit**

```bash
git add middleware.ts middleware.test.ts
git commit -m "feat: resolve organization from subdomain in middleware"
```

---

## Task 6: `auth.ts` cross-tenant login rejection

**Files:**
- Modify: `auth.ts`
- Modify: `auth.test.ts`

**Interfaces:**
- Consumes: `resolveSlugFromHost(host): string | null` (Task 4);
  `organizations.slug` (Task 2).
- Produces: nothing new for later tasks — this is the login boundary
  itself.

- [ ] **Step 1: Write the failing tests**

Add to `auth.test.ts`, following its existing `authorize(...)` call
pattern and DB-seeding setup:

```typescript
it("rejects valid credentials submitted on a different organization's subdomain", async () => {
  // seed a second organization + user the same way this file's existing
  // tests seed their one user, with a known slug e.g. "other-co"
  const fakeRequest = new Request("https://other-co.simpledesk.dk/login", {
    headers: { host: "other-co.simpledesk.dk" },
  });
  const result = await authorize(
    { email: "jonas.b@example.com", password: "test-password-123" },
    fakeRequest
  );
  expect(result).toBeNull();
});

it("accepts valid credentials with no request (existing callers unaffected)", async () => {
  const result = await authorize({ email: "jonas.b@example.com", password: "test-password-123" });
  expect(result).not.toBeNull();
});
```

- [ ] **Step 2: Run tests to verify they fail**

Run: `npx vitest run auth.test.ts`
Expected: FAIL on the first new test — `authorize` doesn't look at the
host at all yet, so a correct password succeeds regardless of subdomain.

- [ ] **Step 3: Extend `authorize`'s signature and add the check**

Change the exported `authorize` function's signature to
`authorize(credentials, request?: Request)`. After the existing
`user`/`valid` check and before the final `return { id: user.id, ... }`:
if `request` is provided, resolve the slug from
`request.headers.get("host")`; if that resolves to a non-null slug, look
up the organization with that slug and compare its `id` to `user
.organizationId`. On a mismatch, call `registerLoginFailure(email)` and
`return null` — the exact same failure path the existing bad-password
branch already takes, so the response is indistinguishable from a wrong
password. Update the `Credentials({ authorize })` registration below to
pass both arguments through (NextAuth v5 already calls the provider's
`authorize` with `(credentials, request)`; this file's wrapper just needs
to stop discarding the second one).

- [ ] **Step 4: Run tests to verify they pass**

Run: `npx vitest run auth.test.ts`
Expected: PASS, both new tests plus every pre-existing test in the file.

- [ ] **Step 5: Commit**

```bash
git add auth.ts auth.test.ts
git commit -m "fix: reject login attempted on the wrong organization's subdomain"
```

---

## Task 7: Per-tenant name on the login page

**Files:**
- Create: `components/login-form.tsx` (today's `app/login/page.tsx`
  default-export content, moved here and renamed to `LoginForm`, with one
  new prop)
- Modify: `app/login/page.tsx` (becomes a Server Component wrapper)
- Modify: `app/login/page.test.tsx` (import path only)
- Modify: `components/login-loader.tsx`
- Modify: `lib/data/organizations.ts` (one new read function)
- Test: `lib/data/organizations.test.ts`

**Interfaces:**
- Consumes: `headers().get("x-org-slug")` (Task 5); `organizations.slug`
  (Task 2).
- Produces: nothing later in this plan depends on this task — it's a
  leaf.

- [ ] **Step 1: Write the failing test for the new data read**

Add to `lib/data/organizations.test.ts`:

```typescript
it("returns the organization's name for a known slug", async () => {
  // using an organization created by this file's existing test helpers
  const name = await getOrganizationNameBySlug(testOrg.slug);
  expect(name).toBe(testOrg.name);
});

it("returns null for an unknown slug", async () => {
  const name = await getOrganizationNameBySlug("no-such-slug");
  expect(name).toBeNull();
});
```

- [ ] **Step 2: Run test to verify it fails**

Run: `npx vitest run lib/data/organizations.test.ts`
Expected: FAIL with "getOrganizationNameBySlug is not a function"

- [ ] **Step 3: Implement `getOrganizationNameBySlug(slug: string): Promise<string | null>` in `lib/data/organizations.ts`**

No `AppSession` parameter — same no-session, pre-auth pattern this file's
`createOrganizationWithOwner` already uses, since this is read by the
login page before anyone is signed in. A plain `db.select({ name:
organizations.name }).from(organizations).where(eq(organizations.slug,
slug)).limit(1)`, returning `row?.name ?? null`.

- [ ] **Step 4: Run test to verify it passes**

Run: `npx vitest run lib/data/organizations.test.ts`
Expected: PASS

- [ ] **Step 5: Move the login page's content into `components/login-form.tsx`**

Copy `app/login/page.tsx`'s entire current content (the `"use client"`
default-exported `LoginPage` function and its `DEV_ACCOUNTS` constant)
into `components/login-form.tsx`, renaming the export to `LoginForm` and
adding one new prop: `{ orgName }: { orgName: string | null }`. Replace
both hardcoded `"Simpledesk"` brand-text spans (added in the prior
branding-rename commit) with `{orgName ?? "Simpledesk"}`. Pass `orgName`
through to `<LoginLoader orgName={orgName} />`.

- [ ] **Step 6: Replace `app/login/page.tsx` with a Server Component wrapper**

```typescript
import { headers } from "next/headers";
import { LoginForm } from "@/components/login-form";
import { getOrganizationNameBySlug } from "@/lib/data/organizations";

export default async function LoginPage() {
  const slug = (await headers()).get("x-org-slug");
  const orgName = slug ? await getOrganizationNameBySlug(slug) : null;
  return <LoginForm orgName={orgName} />;
}
```

- [ ] **Step 7: Thread `orgName` into `LoginLoader`**

Add `orgName: string | null` as a new prop on `LoginLoader`; use
`orgName ?? "Simpledesk"` in place of the literal `"Simpledesk"` text this
component was given in the prior branding-rename commit (both the
`aria-label` and the visible wordmark span).

- [ ] **Step 8: Fix the existing page test's import**

In `app/login/page.test.tsx`, change `import LoginPage from "./page"` to
`import { LoginForm as LoginPage } from "@/components/login-form"` (the
alias keeps every existing `<LoginPage ... />` usage in that file
unchanged) and pass `orgName={null}` explicitly wherever it's rendered,
matching this test file's existing render calls.

- [ ] **Step 9: Run the full suite**

Run: `npm test`
Expected: PASS

- [ ] **Step 10: Commit**

```bash
git add components/login-form.tsx app/login/page.tsx app/login/page.test.tsx components/login-loader.tsx lib/data/organizations.ts lib/data/organizations.test.ts
git commit -m "feat: show the resolved organization's name on its own login page"
```

---

## Task 8: Provisioning script

**Files:**
- Create: `scripts/create-organization.ts`

**Interfaces:**
- Consumes: `slugify` (Task 1); `createOrganizationWithOwner` (existing,
  extended by Task 3).

- [ ] **Step 1: Implement the script**

`npx tsx scripts/create-organization.ts <company-name> <owner-name> <owner-email>`:
1. Print the resolved `DATABASE_URL`'s host and require the operator to
   type `yes` on stdin to continue (same pattern as this session's prior
   one-off diagnostic/backup scripts in this repo's history — a plain
   `readline` prompt, no new dependency).
2. Generate a temporary password (e.g. a random 16-character string).
3. Call `createOrganizationWithOwner({ companyName, ownerName, ownerEmail, ownerPassword: tempPassword })`.
4. Print the created organization's `slug` and the one-time
   `tempPassword` to stdout, with a note that it is shown once and not
   stored anywhere.

- [ ] **Step 2: Manually verify against the dev database**

Run: `npx tsx scripts/create-organization.ts "Test Byg ApS" "Test Owner" owner@test-byg.dk`
Confirm it prints the `DATABASE_URL` host, waits for `yes`, then prints a
slug and a password; confirm via a one-off read-only query that the
organization and user rows exist; then delete both test rows directly
(this script has no delete mode — clean up manually, same discipline as
every other dev-database experiment in this project's history).

- [ ] **Step 3: Commit**

```bash
git add scripts/create-organization.ts
git commit -m "feat: add operator script to provision a new organization"
```
