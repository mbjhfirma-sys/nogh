# Organizations + Login Identifier Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Make every table and every `lib/data/*.ts` query scoped by
`organization_id` with no cross-tenant leak possible, and make login
resolve unambiguously once more than one organization exists.

**Architecture:** Add an `organizations` table (absorbing
`company_settings`'s fields) and a denormalized `organization_id` column
on every tenant-owned table. Thread `organizationId` onto `AppSession`
via the JWT/session callbacks, and add an `organizationId` filter to
every `lib/data/*.ts` query on top of its existing authorization check.
Switch the login credential from `username` (now scoped per
organization, no longer globally unique) to `email` (already globally
unique in the schema, simply unused for login until now).

**Tech Stack:** Next.js 15 / React 19 / TypeScript, Drizzle ORM + Neon
Postgres, Auth.js v5 (Credentials provider, JWT sessions), Vitest.

**Spec:** `docs/superpowers/specs/2026-12-24-organizations-customers-foundation-design.md`

**Note on scope:** this plan covers only the multi-tenancy + login
portion of that spec — the part that has to exist before anything else
in it can be organization-scoped. The customer/CRM data model and the
email/SMS communication module are separate, later plans against the
same spec, sequenced after this one lands.

## Global Constraints

- One organization per user (no many-to-many membership).
- `users.username` uniqueness becomes scoped to `(organization_id,
  username)`, not global — it's a display handle, not the login
  identifier.
- `users.email` stays globally unique across the whole platform. Login
  switches from username+password to email+password.
- Every currently-tenant-owned table gets its own `organization_id`
  column (denormalized), except a pure attachment table that only ever
  exists through its parent row, which inherits scope through that
  parent instead.
- `AppSession` (`lib/data/session.ts`) carries `organizationId`;
  `auth.ts`'s JWT/session callbacks populate it from the user's own row.
- Never touch `/Users/magnus1970/Nogh` (Normann & Hansen's live repo,
  app, or database) in any way while building this — all work happens in
  `/Users/magnus1970/nogh-platform` and its own Neon database.
- Never regress an existing `lib/data` function's current authorization
  check — `organization_id` is an added filter on top of the existing
  owner-only / owner-or-assigned-carpenter / self-scoped shapes
  (`CLAUDE.md`), never a replacement for them.

## Review Focus

- **A second organization's data must never appear for the first.**
  No task's own tests prove this end-to-end across the whole app at
  once — only Task 13's isolation suite does. If that suite is thin,
  this is the single most expensive thing to get wrong.
- **A function that takes a raw id with no `session` argument**
  (`canLogExtraWork`, `getExtraWorkCaseById` in `extra-work.ts`) is easy
  to leave unscoped since there's no `session.user.organizationId` in
  scope to filter by — Task 8 must change their signatures, not skip them.
- **Two different organizations each seed a carpenter with the same
  `username`** (e.g. both have a "jonas") — login must still resolve the
  right one once it's keyed by email instead, and the composite unique
  constraint must not reject the second organization's insert.
- **The owner's own profile edit / password change** (`settings.ts`'s
  `updateOwnProfile`, `updatePassword`) still only ever touches the
  caller's own row — adding an `organizationId` filter must not change
  *which* row these act on, only add a redundant-but-correct guard.
- **A removed (soft-deleted) carpenter** (`users.archivedAt`) or a
  removed project assignment (`projectAssignments.removedAt`) in one
  organization must not be reachable by a same-named query in another
  organization just because both happen to share low integer ids.

---

### Task 1: `organizations` table + `organization_id` everywhere + migration + seed

**Files:**
- Modify: `db/schema.ts`
- Create: a new Drizzle migration under `drizzle/` (via `db:generate`,
  then hand-edited — see Step 3)
- Modify: `db/seed.ts`
- Test: `db/seed.test.ts` (new)

**Interfaces:**
- Produces: `organizations` table (`id, name, cvr, address, logoUrl,
  weeklyHoursTarget, bonusRatePerHour, createdAt`); an `organizationId:
  number` column, NOT NULL, FK to `organizations.id`, on: `users,
  projects, projectAssignments, scheduleEntries, scheduleActivity,
  extraWorkCases, extraWorkCaseTags, timeEntries, timeEntryActivity,
  tasks, projectPhotos, projectDocuments, projectNotes, messages,
  materialRequests, externalContacts`; `users.username` uniqueness
  becomes `unique(organizationId, username)` instead of a bare
  `.unique()`; `company_settings` is dropped (its data lives in
  `organizations` now); `messageAttachments` and `messageReadCursors` get
  no `organizationId` column (inherit scope through `messageId`/`userId`).
  `db/seed.ts` creates one organization and passes its id to every insert.

- [ ] **Step 1: Write the failing test**

```ts
// db/seed.test.ts
import { describe, it, expect } from "vitest";
import { db } from "./index";
import { organizations, users, projects } from "./schema";

describe("seed", () => {
  it("creates exactly one organization and scopes every seeded row to it", async () => {
    const orgs = await db.select().from(organizations);
    expect(orgs.length).toBeGreaterThanOrEqual(1);
    const orgId = orgs[0].id;

    const allUsers = await db.select().from(users);
    expect(allUsers.length).toBeGreaterThan(0);
    expect(allUsers.every((u) => u.organizationId === orgId)).toBe(true);

    const allProjects = await db.select().from(projects);
    expect(allProjects.every((p) => p.organizationId === orgId)).toBe(true);
  });
});
```

- [ ] **Step 2: Run test to verify it fails**

Run: `npx dotenv -e .env.local -- npx vitest run db/seed.test.ts`
Expected: FAIL — `organizations` doesn't exist yet (import/column error).

- [ ] **Step 3: Implement the schema change and migration**

In `db/schema.ts`: add the `organizations` table exactly as specified
above (copy `company_settings`'s column defaults verbatim: `
weeklyHoursTarget` default `37`, `bonusRatePerHour` default `25`). Add
`organizationId: integer("organization_id").notNull().references(() =>
organizations.id)` to each of the sixteen tables listed above. Replace
`users.username`'s `.unique()` with a table-level `unique().on(t.organizationId,
t.username)` (same pattern already used for `extraWorkCaseTags`'s
composite unique in this file). Leave `users.email`'s `.unique()`
exactly as it is today. Delete the `companySettings` table export.

Run `npm run db:generate` to produce the migration, then hand-edit the
generated SQL file (same convention this repo already uses for
hand-written CHECK constraints — see the comments on
`timeEntries.bonusEligible` and `projectPhotos`'s tag columns) to, in
order: create `organizations`; insert one row into it, sourced from
today's single `company_settings` row if one exists, else the schema's
own defaults with `name = 'Normann & Hansen (dev)'`; add every
`organization_id` column as **nullable**; `UPDATE` every one of the
sixteen tables, setting `organization_id` to that one new organization's
id; alter every `organization_id` column to `NOT NULL`; add the FK
constraints; drop the old bare-unique index on `users.username` and add
the composite unique index; drop `company_settings`.

Run `npm run db:migrate` against `nogh-platform`'s own database — first
print `DATABASE_URL`'s host and confirm it is NOT
`ep-little-sun-a5tc0dq7...` (Normann & Hansen's production host) before
running it.

- [ ] **Step 4: Update `db/seed.ts`**

Before any other insert, insert one `organizations` row and capture its
id. Pass `organizationId` into every `db.insert(...)` call this file
already makes (`users`, `projects`, `projectAssignments`,
`scheduleEntries`, `timeEntries`, `tasks`).

- [ ] **Step 5: Run test to verify it passes**

Run: `npx dotenv -e .env.local -- npx vitest run db/seed.test.ts`
Expected: PASS

- [ ] **Step 6: Commit**

```bash
git add db/schema.ts db/seed.ts db/seed.test.ts drizzle/
git commit -m "feat: add organizations table and organization_id across the schema"
```

---

### Task 2: `AppSession` carries `organizationId`; login switches to email

**Files:**
- Modify: `lib/data/session.ts`
- Modify: `auth.ts`
- Modify: `lib/login-rate-limit.ts` (keyed by email instead of username)
- Test: `lib/data/session.test.ts` (new), `auth.test.ts` (new, or
  wherever this repo's convention for testing `auth.ts`'s `authorize`
  callback already lives — check for one before creating a new file)

**Interfaces:**
- Consumes: Task 1's `organizations`/`organizationId` columns,
  `users.email` (globally unique).
- Produces: `AppSession.user.organizationId: number`; `auth.ts`'s
  Credentials provider accepts `{ email, password }`, not `{ username,
  password }`.

- [ ] **Step 1: Write the failing test**

```ts
// lib/data/session.test.ts
import { describe, it, expect } from "vitest";
import type { AppSession } from "./session";

describe("AppSession", () => {
  it("has an organizationId on user", () => {
    const session: AppSession = {
      user: { id: 1, role: "owner", organizationId: 7 },
    };
    expect(session.user.organizationId).toBe(7);
  });
});
```

Also add, in `auth.test.ts` (check for an existing test file covering
`auth.ts`'s `authorize` callback before creating a new one):

```ts
it("resolves the right user by email when two organizations each have a user with the same username", async () => {
  // ...seed org A's "jonas"/jonas.a@example.com and org B's "jonas"/jonas.b@example.com...
  const result = await authorize({ email: "jonas.b@example.com", password: "..." });
  expect(result?.id).toBe(jonasB.id);
  expect(result?.organizationId).toBe(orgB.id);
});
```

- [ ] **Step 2: Run test to verify it fails**

Run: `npx dotenv -e .env.local -- npx vitest run lib/data/session.test.ts auth.test.ts`
Expected: FAIL — TypeScript error, `organizationId` not assignable to
`AppSession["user"]` (the type doesn't have that field yet); the
`authorize` test fails too since `auth.ts` still looks up by `username`.

- [ ] **Step 3: Implement**

In `lib/data/session.ts`: add `organizationId: number` to
`AppSession["user"]`.

In `auth.ts`: change the Credentials provider's `credentials` block to
`email: { label: "Email", type: "email" }` instead of `username`. In
`authorize`, look up by `eq(users.email, email)` instead of
`eq(users.username, username)` (no normalization needed the way
`normalizeUsername` was — emails are matched as stored; if this repo's
`db/seed.ts` or existing user rows ever contain mixed-case emails,
lowercase-trim before the lookup the same way `normalizeUsername` does,
reusing or adding an equivalent `normalizeEmail` in `lib/username.ts` —
whichever this task's implementer finds is already true of the seeded
data). Pull `organizationId` alongside `id, name, role` in the returned
user object. In the `jwt` callback, add `token.organizationId` to the
re-read `db.select({...})` and copy it onto the token exactly like
`name`/`role` already are. In the `session` callback's `Object.assign`,
add `organizationId: token.organizationId as number`.

In `lib/login-rate-limit.ts`: no signature change needed — it's already
keyed by whatever string `auth.ts` passes it; `auth.ts`'s calls to
`isLockedOut`/`registerLoginFailure` now pass the normalized email
instead of the normalized username. Update the file's doc comment
("keyed by normalized username") to say email instead.

- [ ] **Step 4: Run test to verify it passes**

Run: `npx dotenv -e .env.local -- npx vitest run lib/data/session.test.ts auth.test.ts`
Expected: PASS

Also run the existing auth-adjacent tests this repo already has (if any
test currently signs in via `username` in a test helper, e.g. a shared
test-login utility under `lib/data/*.test.ts` or a `tests/` helper —
grep for `signIn(` and `credentials.*username` across the test suite
before this step and update every call site to pass `email` instead).

- [ ] **Step 5: Commit**

```bash
git add lib/data/session.ts auth.ts lib/login-rate-limit.ts lib/data/session.test.ts
git commit -m "feat: carry organizationId on session; switch login to email"
```

---

### Task 3: `lib/data/projects.ts` — organization-scope every query

This is the reference task: every later lib/data task applies the same
transformation this one establishes.

**Files:**
- Modify: `lib/data/projects.ts` (29 exported functions)
- Test: `lib/data/projects.test.ts` (existing — add cases, don't replace)

**Interfaces:**
- Consumes: Task 2's `AppSession.user.organizationId`.
- Produces: no signature changes — every exported function keeps its
  existing parameters and return shape; only query bodies change.

- [ ] **Step 1: Write the failing test**

Seed a second organization and a project inside it (a local helper in
the test file is fine — insert directly via `db`, not through
`lib/data`, since this test is specifically proving `lib/data` enforces
the boundary). Then:

```ts
it("never returns another organization's project to listProjects", async () => {
  // ...insert org B + a project scoped to org B directly via db...
  const sessionA: AppSession = { user: { id: ownerAId, role: "owner", organizationId: orgAId } };
  const result = await listProjects(sessionA);
  expect(result.find((p) => p.id === orgBProjectId)).toBeUndefined();
});

it("throws for getProjectDetail across organizations even for an owner", async () => {
  const sessionA: AppSession = { user: { id: ownerAId, role: "owner", organizationId: orgAId } };
  await expect(getProjectDetail(sessionA, orgBProjectId)).rejects.toThrow();
});
```

- [ ] **Step 2: Run test to verify it fails**

Run: `npx dotenv -e .env.local -- npx vitest run lib/data/projects.test.ts -t "organization"`
Expected: FAIL — both orgs' projects currently come back from
`listProjects`; `getProjectDetail` doesn't throw for a cross-org id.

- [ ] **Step 3: Implement**

Add `eq(projects.organizationId, session.user.organizationId)` into
every `db.select()...from(projects)`/`.where(...)` in this file (combine
with existing `and(...)` conditions where one is already there, e.g.
`getProjectDetail`'s owner-or-assigned-carpenter check). For functions
that take a `projectId` but look it up via a join through
`projectAssignments` or another table, add the same `organizationId`
equality on whichever side is more convenient — `projects.organizationId`
if `projects` is already joined in, otherwise `session.user.organizationId`
compared directly once the row is fetched (throw if it doesn't match,
same as a not-found/not-authorized case today). For `createProject`
and any other insert, set `organizationId: session.user.organizationId`
on the inserted row.

- [ ] **Step 4: Run test to verify it passes**

Run: `npx dotenv -e .env.local -- npx vitest run lib/data/projects.test.ts`
Expected: PASS (new tests and all pre-existing ones in this file)

- [ ] **Step 5: Commit**

```bash
git add lib/data/projects.ts lib/data/projects.test.ts
git commit -m "feat: scope projects.ts queries by organizationId"
```

---

### Task 4: `lib/data/time-entries.ts` — organization-scope every query

**Files:**
- Modify: `lib/data/time-entries.ts` (14 exported functions)
- Test: `lib/data/time-entries.test.ts` (existing — add cases)

**Interfaces:**
- Consumes: Task 3's pattern; Task 2's `AppSession.user.organizationId`.
- Produces: no signature changes.

- [ ] **Step 1: Write the failing test**

Same shape as Task 3's: seed a second organization with its own project
and time entry; assert `getTodayTeamStatus`/`listWeekTimeEntriesForReview`
(owner-only, cross-carpenter views) never surface the other
organization's rows, and that `getMyDayStatus`/`saveMyDayEntries`
(self-scoped — no `userId` parameter, derives scope from
`session.user.id`) still can't be tricked into reading/writing another
organization's project even if a project id from that org is passed in
as `projectId`.

- [ ] **Step 2: Run test to verify it fails**

Run: `npx dotenv -e .env.local -- npx vitest run lib/data/time-entries.test.ts -t "organization"`
Expected: FAIL

- [ ] **Step 3: Implement**

Apply Task 3's pattern. Pay particular attention to
`saveMyDayEntries`/`createTimeEntry`, which accept a caller-supplied
`projectId` — these must verify that project belongs to
`session.user.organizationId` (not just that the caller is assigned to
it) before writing, exactly the same way `clockIn`'s existing
`project_assignments` check already guards against an arbitrary project
id (`CLAUDE.md`'s documented self-scoped shape) — this is an added
check alongside it, not a replacement.

- [ ] **Step 4: Run test to verify it passes**

Run: `npx dotenv -e .env.local -- npx vitest run lib/data/time-entries.test.ts`
Expected: PASS

- [ ] **Step 5: Commit**

```bash
git add lib/data/time-entries.ts lib/data/time-entries.test.ts
git commit -m "feat: scope time-entries.ts queries by organizationId"
```

---

### Task 5: `lib/data/users.ts` — organization-scope + username uniqueness

**Files:**
- Modify: `lib/data/users.ts` (11 exported functions)
- Test: `lib/data/users.test.ts` (existing — add cases)

**Interfaces:**
- Consumes: Task 3's pattern; Task 1's composite
  `unique(organizationId, username)` constraint.
- Produces: no signature changes.

- [ ] **Step 1: Write the failing test**

Seed a second organization with its own carpenter, and archive one of
organization B's carpenters (`archivedAt` set). Assert
`listCarpenters`/`getCarpenter`/`setCarpenterArchived` for organization
A's owner session never see or touch organization B's carpenter —
including that organization B's *archived* carpenter never shows up in
organization A's `listCarpenters(session, { includeArchived: true })`
result, specifically because a careless fix might filter archived-ness
correctly while still forgetting the organization filter on that one
code path. Also assert `createCarpenter`/`updateCarpenterUsername`
allow the *same* username in two different organizations (the composite
constraint, not a global one) while still rejecting a duplicate within
one organization.

- [ ] **Step 2: Run test to verify it fails**

Run: `npx dotenv -e .env.local -- npx vitest run lib/data/users.test.ts -t "organization"`
Expected: FAIL

- [ ] **Step 3: Implement**

Apply Task 3's pattern. `createCarpenter` sets
`organizationId: session.user.organizationId` on the new row (the owner
creating them is always in the same organization the new carpenter
joins, by construction — there's no cross-organization carpenter
creation in this plan). `updateCarpenterUsername`'s own uniqueness check
(if it does one before relying on the DB constraint) adds
`organizationId` to that check too, so it is checking the same thing the
new composite DB constraint checks.

- [ ] **Step 4: Run test to verify it passes**

Run: `npx dotenv -e .env.local -- npx vitest run lib/data/users.test.ts`
Expected: PASS

- [ ] **Step 5: Commit**

```bash
git add lib/data/users.ts lib/data/users.test.ts
git commit -m "feat: scope users.ts queries by organizationId"
```

---

### Task 6: `lib/data/settings.ts` — rewire onto `organizations`

**Files:**
- Modify: `lib/data/settings.ts` (10 exported functions)
- Test: `lib/data/settings.test.ts` (existing — add cases)

**Interfaces:**
- Consumes: Task 1's `organizations` table (replacing `companySettings`).
- Produces: no signature changes — `getCompanySettings`,
  `updateCompanySettings`, `getWeeklyHoursTarget`,
  `updateWeeklyHoursTarget`, `getBonusRatePerHour`,
  `updateBonusRatePerHour` keep reading/writing the same shape of data,
  now sourced from the caller's own `organizations` row instead of the
  single `company_settings` row.

- [ ] **Step 1: Write the failing test**

Seed a second organization with different `weeklyHoursTarget`/
`bonusRatePerHour` values. Assert organization A's owner session reads
back organization A's values from `getWeeklyHoursTarget`/
`getBonusRatePerHour`, not organization B's (today, with a single
`company_settings` row, there is only ever one value platform-wide — this
test is only meaningful once two organizations' rows actually differ).

Also assert, for a session whose user happens to share something (same
role, same low id range) with a user in organization B: `updateOwnProfile`/
`updateMyPhone`/`updatePassword` still only ever change *the calling
user's own row* — call each with organization A's session, then re-read
organization A's own user row (and, separately, organization B's
same-shaped user row) directly via `db` to confirm only the former
changed. This is what proves the new `organizationId` filter added in
Step 3 is additive, not a different (wrong) row selector.

- [ ] **Step 2: Run test to verify it fails**

Run: `npx dotenv -e .env.local -- npx vitest run lib/data/settings.test.ts -t "organization"`
Expected: FAIL to compile/run — `companySettings` no longer exists as of
Task 1, so this file's current `db.select().from(companySettings)` calls
are already broken by Task 1's migration; this task is what fixes that.

- [ ] **Step 3: Implement**

Replace every `companySettings` reference in this file with
`organizations`, filtered by `eq(organizations.id,
session.user.organizationId)` instead of reading the single row
unconditionally. `getOwnProfile`/`updateOwnProfile`/`updateMyPhone`/
`updatePassword` (the caller's own user row, not the company) get the
same `eq(users.organizationId, session.user.organizationId)` guard
added alongside their existing `eq(users.id, session.user.id)` — per
Review Focus, this must not change which row they act on, only add a
redundant-but-correct check.

- [ ] **Step 4: Run test to verify it passes**

Run: `npx dotenv -e .env.local -- npx vitest run lib/data/settings.test.ts`
Expected: PASS

- [ ] **Step 5: Commit**

```bash
git add lib/data/settings.ts lib/data/settings.test.ts
git commit -m "feat: back settings.ts with organizations instead of company_settings"
```

---

### Task 7: `lib/data/materials.ts` — organization-scope every query

**Files:**
- Modify: `lib/data/materials.ts` (10 exported functions)
- Test: `lib/data/materials.test.ts` (existing — add cases)

**Interfaces:**
- Consumes: Task 3's pattern.
- Produces: no signature changes.

- [ ] **Step 1: Write the failing test**

Same shape as Task 3's, against `listMaterialRequests`/
`getMaterialRequestStats` (owner-wide views) and `getMyMaterialRequests`
(self-scoped).

- [ ] **Step 2: Run test to verify it fails**

Run: `npx dotenv -e .env.local -- npx vitest run lib/data/materials.test.ts -t "organization"`
Expected: FAIL

- [ ] **Step 3: Implement**

Apply Task 3's pattern. `requestMaterial`'s insert sets `organizationId`
from the session.

- [ ] **Step 4: Run test to verify it passes**

Run: `npx dotenv -e .env.local -- npx vitest run lib/data/materials.test.ts`
Expected: PASS

- [ ] **Step 5: Commit**

```bash
git add lib/data/materials.ts lib/data/materials.test.ts
git commit -m "feat: scope materials.ts queries by organizationId"
```

---

### Task 8: `lib/data/extra-work.ts` — organization-scope, including the two session-less helpers

**Files:**
- Modify: `lib/data/extra-work.ts` (14 exported functions)
- Modify: every call site of `canLogExtraWork` and `getExtraWorkCaseById`
  (grep for both names across `lib/data/` and `app/` before starting —
  at minimum `time-entries.ts`'s logging path is expected to call
  `canLogExtraWork`)
- Test: `lib/data/extra-work.test.ts` (existing — add cases)

**Interfaces:**
- Consumes: Task 3's pattern.
- Produces: `canLogExtraWork(organizationId: number, userId: number,
  caseProjectId: number): Promise<boolean>` and
  `getExtraWorkCaseById(organizationId: number, caseId: number)` — both
  gain a leading `organizationId` parameter; every call site updated to
  pass `session.user.organizationId`.

- [ ] **Step 1: Write the failing test**

For the session-taking functions, same shape as Task 3's. For the two
session-less helpers specifically:

```ts
it("getExtraWorkCaseById never returns another organization's case", async () => {
  // ...insert org B's extra-work case directly via db...
  const result = await getExtraWorkCaseById(orgAId, orgBCaseId);
  expect(result).toBeUndefined();
});
```

- [ ] **Step 2: Run test to verify it fails**

Run: `npx dotenv -e .env.local -- npx vitest run lib/data/extra-work.test.ts -t "organization"`
Expected: FAIL — current signature doesn't take an `organizationId` at
all, so this call doesn't type-check yet.

- [ ] **Step 3: Implement**

Apply Task 3's pattern to every `session`-taking function. Change
`canLogExtraWork` and `getExtraWorkCaseById` to take `organizationId:
number` as their first parameter and add the matching `eq(...,
organizationId)` filter. Update every call site found by the grep above
to pass `session.user.organizationId`.

- [ ] **Step 4: Run test to verify it passes**

Run: `npx dotenv -e .env.local -- npx vitest run lib/data/extra-work.test.ts`
Expected: PASS

Also run the full suite once here specifically, since this task changes
two function signatures with call sites outside this file:

Run: `npm test`
Expected: all pass (no broken call site left behind)

- [ ] **Step 5: Commit**

```bash
git add lib/data/extra-work.ts lib/data/extra-work.test.ts lib/data/time-entries.ts
git commit -m "feat: scope extra-work.ts queries by organizationId"
```

---

### Task 9: `lib/data/schedule.ts` + `lib/data/messages.ts` — organization-scope every query

**Files:**
- Modify: `lib/data/schedule.ts` (8 exported functions)
- Modify: `lib/data/messages.ts` (7 exported functions)
- Test: `lib/data/schedule.test.ts`, `lib/data/messages.test.ts`
  (existing — add cases to each)

**Interfaces:**
- Consumes: Task 3's pattern.
- Produces: no signature changes. `messageAttachments` and
  `messageReadCursors` stay without their own `organizationId` column
  (Task 1) — scope them in `messages.ts` by joining through
  `messages.organizationId` / `users.organizationId` instead of adding a
  column.

- [ ] **Step 1: Write the failing test**

Same shape as Task 3's, one test per file: `scheduleActivity`/
`scheduleEntries` reads for `schedule.ts`; broadcast vs. direct messages
and their attachments for `messages.ts` (a direct message between two
organization-A users must never be readable by an organization-B
session, and an attachment on an organization-A message must not
resolve for an organization-B caller even if it guesses the attachment's
numeric id).

- [ ] **Step 2: Run test to verify it fails**

Run: `npx dotenv -e .env.local -- npx vitest run lib/data/schedule.test.ts lib/data/messages.test.ts -t "organization"`
Expected: FAIL

- [ ] **Step 3: Implement**

Apply Task 3's pattern to both files. In `messages.ts`, attachment/
read-cursor lookups join to `messages`/`users` to recover the
organization id for the filter, rather than reading a column that
doesn't exist on those two tables.

- [ ] **Step 4: Run test to verify it passes**

Run: `npx dotenv -e .env.local -- npx vitest run lib/data/schedule.test.ts lib/data/messages.test.ts`
Expected: PASS

- [ ] **Step 5: Commit**

```bash
git add lib/data/schedule.ts lib/data/messages.ts lib/data/schedule.test.ts lib/data/messages.test.ts
git commit -m "feat: scope schedule.ts and messages.ts queries by organizationId"
```

---

### Task 10: `lib/data/tasks.ts` + `lib/data/external-contacts.ts` + `lib/data/notifications.ts` — organization-scope every query

**Files:**
- Modify: `lib/data/tasks.ts` (4), `lib/data/external-contacts.ts` (3),
  `lib/data/notifications.ts` (3)
- Test: the existing `*.test.ts` for each (add cases to each)

**Interfaces:**
- Consumes: Task 3's pattern.
- Produces: no signature changes.

- [ ] **Step 1: Write the failing test**

Same shape as Task 3's, one case per file.

- [ ] **Step 2: Run test to verify it fails**

Run: `npx dotenv -e .env.local -- npx vitest run lib/data/tasks.test.ts lib/data/external-contacts.test.ts lib/data/notifications.test.ts -t "organization"`
Expected: FAIL

- [ ] **Step 3: Implement**

Apply Task 3's pattern to all three files.

- [ ] **Step 4: Run test to verify it passes**

Run: `npx dotenv -e .env.local -- npx vitest run lib/data/tasks.test.ts lib/data/external-contacts.test.ts lib/data/notifications.test.ts`
Expected: PASS

- [ ] **Step 5: Commit**

```bash
git add lib/data/tasks.ts lib/data/external-contacts.ts lib/data/notifications.ts lib/data/tasks.test.ts lib/data/external-contacts.test.ts lib/data/notifications.test.ts
git commit -m "feat: scope tasks.ts, external-contacts.ts and notifications.ts by organizationId"
```

---

### Task 11: `lib/data/dashboard.ts` + `lib/data/documents.ts` + `lib/data/notes.ts` + `lib/data/photos.ts` — organization-scope every query

**Files:**
- Modify: `lib/data/dashboard.ts` (2), `lib/data/documents.ts` (2),
  `lib/data/notes.ts` (2), `lib/data/photos.ts` (2)
- Test: the existing `*.test.ts` for each (add cases to each)

**Interfaces:**
- Consumes: Task 3's pattern.
- Produces: no signature changes.

- [ ] **Step 1: Write the failing test**

Same shape as Task 3's, one case per file.

- [ ] **Step 2: Run test to verify it fails**

Run: `npx dotenv -e .env.local -- npx vitest run lib/data/dashboard.test.ts lib/data/documents.test.ts lib/data/notes.test.ts lib/data/photos.test.ts -t "organization"`
Expected: FAIL

- [ ] **Step 3: Implement**

Apply Task 3's pattern to all four files.

- [ ] **Step 4: Run test to verify it passes**

Run: `npx dotenv -e .env.local -- npx vitest run lib/data/dashboard.test.ts lib/data/documents.test.ts lib/data/notes.test.ts lib/data/photos.test.ts`
Expected: PASS

- [ ] **Step 5: Commit**

```bash
git add lib/data/dashboard.ts lib/data/documents.ts lib/data/notes.ts lib/data/photos.ts lib/data/dashboard.test.ts lib/data/documents.test.ts lib/data/notes.test.ts lib/data/photos.test.ts
git commit -m "feat: scope dashboard.ts, documents.ts, notes.ts and photos.ts by organizationId"
```

---

### Task 12: Login page + dev quick-login panel switch to email

**Files:**
- Modify: `app/login/page.tsx`
- Modify: `app/login/actions.ts`

**Interfaces:**
- Consumes: Task 2's email-based `authorize`/`loginAction`.
- Produces: no new exported interface — this is the UI layer for Task 2.

- [ ] **Step 1: Write the failing test**

This repo doesn't appear to have component tests for `app/login/page.tsx`
today (check for one before adding a new pattern this repo doesn't use
elsewhere). Treat this task's "test" as the manual verification in Step
4, consistent with how this repo verifies other pages that have no
existing component-test convention — but still write the one thing that
is unit-testable:

```ts
// app/login/actions.test.ts
import { describe, it, expect } from "vitest";
import { loginAction } from "./actions";

describe("loginAction", () => {
  it("passes email, not username, to signIn", async () => {
    const formData = new FormData();
    formData.set("email", "martin@normann-hansen.dk");
    formData.set("password", "wrong-password");
    const result = await loginAction(formData);
    expect(result.error).toBeDefined(); // wrong password, but no crash on missing fields
  });
});
```

- [ ] **Step 2: Run test to verify it fails**

Run: `npx dotenv -e .env.local -- npx vitest run app/login/actions.test.ts`
Expected: FAIL — `actions.ts` still reads `formData.get("username")`, so
today's test either errors differently or the field is silently absent.

- [ ] **Step 3: Implement**

In `app/login/actions.ts`: read `formData.get("email")` instead of
`formData.get("username")`, pass `{ email, password, redirect: false }`
to `signIn("credentials", ...)`. Update the Danish error copy if it
names "brugernavn" specifically (e.g. "Forkert brugernavn eller
adgangskode." → "Forkert email eller adgangskode.").

In `app/login/page.tsx`: rename the `username` ref/state/field to
`email` throughout (`usernameRef` → `emailRef`, the `submit`/
`handleQuickLogin` parameter, the `<input id="email" name="email"
type="email" autoComplete="email" .../>`, its label text "Brugernavn" →
"Email", and the label's `htmlFor`/`id` pair). Update `DEV_ACCOUNTS` to
carry each seeded user's `email` instead of `username` (read the exact
values from `db/seed.ts` after Task 1 — the owner's is
`martin@normann-hansen.dk`, and the six carpenters' emails follow the
`firstname.lastname@normann-hansen.dk` pattern already in that file).

- [ ] **Step 4: Run test to verify it passes**

Run: `npx dotenv -e .env.local -- npx vitest run app/login/actions.test.ts`
Expected: PASS

Then manually verify in the browser: `npm run dev`, load `/login`, log
in with the owner's email + `Micheal123`, confirm the dashboard renders;
try one dev quick-login button too.

- [ ] **Step 5: Commit**

```bash
git add app/login/page.tsx app/login/actions.ts app/login/actions.test.ts
git commit -m "feat: switch login page and dev quick-login to email"
```

---

### Task 13: Cross-tenant isolation test suite

**Files:**
- Create: `lib/data/cross-tenant-isolation.test.ts`

**Interfaces:**
- Consumes: every task above.
- Produces: nothing downstream — this is the spec's own stated
  correctness bar (Verification section of the approved roadmap plan):
  "seed two organizations, and for every `lib/data` function, assert
  organization A's session can never read or write organization B's
  rows."

- [ ] **Step 1: Write the failing test**

A single `beforeAll` seeds two full organizations (each with an owner,
two carpenters, a project, a time entry, an extra-work case, a material
request, a message) directly via `db` (not through `lib/data`, so the
fixture itself can't be wrong in the same way the code under test could
be). Then one test per `lib/data` file's primary owner-wide read
function, asserting organization A's owner session's result set never
contains any row whose id is known to belong to organization B — e.g.:

```ts
it("no lib/data owner-wide list function leaks organization B's rows into organization A's session", async () => {
  const sessionA: AppSession = { user: { id: ownerA.id, role: "owner", organizationId: orgA.id } };
  const results = await Promise.all([
    listProjects(sessionA),
    listCarpenters(sessionA),
    listMaterialRequests(sessionA),
    listAllOpenExtraWorkCases(sessionA),
    // ...one call per owner-wide list function across the files touched above
  ]);
  for (const list of results) {
    expect(list.some((row: any) => row.organizationId === orgB.id)).toBe(false);
  }
});
```

- [ ] **Step 2: Run test to verify it fails**

Run: `npx dotenv -e .env.local -- npx vitest run lib/data/cross-tenant-isolation.test.ts`
Expected: at this point in the plan it should already PASS if Tasks 1–12
were done correctly — if it fails here, that's a real regression in an
earlier task, not a new feature to build. Treat any failure as a bug to
fix in the file it points at (via `superpowers:systematic-debugging`),
not as this task's own implementation step.

- [ ] **Step 3: N/A — this task adds no production code**

- [ ] **Step 4: Run full suite to confirm nothing regressed**

Run: `npm test`
Expected: all pass

- [ ] **Step 5: Commit**

```bash
git add lib/data/cross-tenant-isolation.test.ts
git commit -m "test: add cross-tenant isolation suite across lib/data"
```

---

## Final acceptance

- `npm test` and `npx tsc --noEmit` both clean.
- Re-run the read-only row-count snapshot against Normann & Hansen's
  real production database (same script used for Phase 0) and confirm
  it is still unchanged — this plan never runs a single command against
  that database.
- Log in locally (`npm run dev`) with the owner's email, confirm the
  dashboard renders real data exactly as it did before this plan.
