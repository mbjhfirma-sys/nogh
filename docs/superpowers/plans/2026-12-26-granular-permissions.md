# Granular Team Permissions Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Add an additive, per-organization custom-role + permission-key
system on top of the existing binary owner/carpenter role, plus an
effective-dated hourly cost rate + overhead % per person, proven end to
end by one concrete feature: a carpenter granted `economy.view` gets a new
Timer tab on their assigned projects.

**Architecture:** New tables (`roles`, `role_permissions`,
`user_cost_rates`) and a nullable `users.custom_role_id`, all additive —
nothing existing is modified or removed. A fixed, code-defined permission
catalog (`lib/permissions.ts`) avoids a migration every time a later
roadmap phase needs a new right. `hasPermission()` reuses `auth.ts`'s
existing per-request DB-refresh pattern rather than inventing a second
session-freshness mechanism.

**Tech Stack:** Drizzle ORM / Postgres (Neon), Next.js 15 Server
Components + Server Actions, Auth.js v5, Vitest.

**Spec:** `docs/superpowers/specs/2026-12-26-granular-permissions-design.md`

## Global Constraints

- Every new table is organization-scoped: `roles.organization_id` directly;
  `role_permissions` and `user_cost_rates` inherit scope through their
  parent row (`roles.id` / `users.id`) — never add a redundant
  `organization_id` column to either, join through the parent instead.
- Role CRUD and cost-rate assignment are owner-only (`requireOwner`
  pattern, matching the other 15 files already using it).
- Permission keys live only in `lib/permissions.ts`'s `PERMISSION_KEYS`
  const — never add a `permission_key` enum or lookup table.
- `session.user.role === "owner"` always satisfies every permission check
  — ownership is never diminished by this system.
- A permission grant never substitutes for `project_assignments` — every
  project-scoped read still goes through the existing
  `getProjectDetail(session, projectId)` check unchanged.
- All UI copy in Danish; code/comments/identifiers in English.
- Before any DB-mutating command (migration, seed), print and confirm the
  `DATABASE_URL` host first. Never touch `/Users/magnus1970/Nogh`.
- Do not start this plan's implementation until `tenant-resolution` has
  merged to `main` — `auth.ts` is touched by both; read it fresh at that
  point rather than trusting this plan's line references.

## Review Focus

- A role's granted permissions must never leak cross-organization — query
  `role_permissions` joined to `roles` filtered by
  `roles.organization_id = session.user.organizationId`, never by
  `role_permissions.role_id` alone (Task 2, Task 3).
- Deleting a role still assigned to one or more users must not leave a
  dangling `users.custom_role_id` or crash the next request — resolved as:
  deleting a role sets every assigned user's `custom_role_id` back to
  `null` (same transaction/batch), restoring the carpenter baseline
  rather than erroring (Task 2).
- `hasPermission()` must short-circuit on `role === "owner"` before ever
  consulting `custom_role_id` — a naive implementation that only checks
  `role_permissions` would incorrectly return `false` for an owner with no
  custom role (Task 3).
- The new carpenter Timer route must still 404 for a carpenter who holds
  `economy.view` but isn't assigned to that specific project — the
  permission grant and the project assignment are independent checks, and
  both must pass (Task 7).
- An effective-dated cost-rate lookup must pick the row with the latest
  `effective_from` that is `<= today`, not the most recently *inserted*
  row — test with a rate entered out of chronological order (an
  earlier-dated correction inserted after a later-dated one already
  exists) (Task 4).

---

### Task 1: Schema, migration, and the permission catalog

**Files:**
- Modify: `db/schema.ts`
- Create: `lib/permissions.ts`
- Test: `lib/permissions.test.ts`

**Interfaces:**
- Produces: `roles` table (`id`, `organizationId`, `name`, `createdAt`,
  unique on `(organizationId, name)`); `rolePermissions` table (`id`,
  `roleId`, `permissionKey: text`, `scope: text | null`, unique on
  `(roleId, permissionKey)`); `userCostRates` table (`id`, `userId`,
  `hourlyCostRate: real`, `overheadPercent: real`,
  `effectiveFrom: date`, `createdAt`); `users.customRoleId: integer | null`
  referencing `roles.id`. `lib/permissions.ts` exports
  `PERMISSION_KEYS: readonly { key: string; label: string; scope: "all" | "own" | null }[]`
  and `type PermissionKey = (typeof PERMISSION_KEYS)[number]["key"]`, seeded
  with exactly these four entries: `economy.view` (label "Se økonomi",
  scope `null`), `assignments.manage` (label "Administrer tildelinger",
  scope `"all"`), `schedule.manage` (label "Administrer planlægning",
  scope `"all"`), `hours.approve` (label "Godkend timer", scope `"all"`).

- [ ] **Step 1: Write the failing test**

```ts
// lib/permissions.test.ts
import { describe, it, expect } from "vitest";
import { PERMISSION_KEYS } from "@/lib/permissions";

describe("PERMISSION_KEYS", () => {
  it("includes economy.view as a boolean (null-scope) permission", () => {
    const entry = PERMISSION_KEYS.find((p) => p.key === "economy.view");
    expect(entry).toBeDefined();
    expect(entry?.scope).toBeNull();
  });

  it("has unique keys", () => {
    const keys = PERMISSION_KEYS.map((p) => p.key);
    expect(new Set(keys).size).toBe(keys.length);
  });
});
```

- [ ] **Step 2: Run test to verify it fails**

Run: `npm test -- lib/permissions.test.ts`
Expected: FAIL with "Cannot find module '@/lib/permissions'"

- [ ] **Step 3: Implement `lib/permissions.ts`**

Export `PERMISSION_KEYS` and `PermissionKey` exactly as specified in
Interfaces above.

- [ ] **Step 4: Run test to verify it passes**

Run: `npm test -- lib/permissions.test.ts`
Expected: PASS

- [ ] **Step 5: Add the three tables and the `users.customRoleId` column to `db/schema.ts`**

Follow this file's existing conventions: `serial("id").primaryKey()`,
`integer(...).notNull().references(() => ...)` for required FKs,
`unique()` builder for composite uniqueness (see the existing `users`
table's `uniq` constraint for the pattern), a one-line comment on
`userCostRates` explaining why it's append-only/effective-dated rather
than a mutable column (mirror the style of the existing `bonusRatePerHour`
comment). `users.customRoleId` is nullable, no default — `null` is the
carpenter baseline, unchanged from today.

- [ ] **Step 6: Confirm `DATABASE_URL` host, then generate and apply the migration**

Run: `node -e "require('dotenv').config({path:'.env.local'}); console.log(process.env.DATABASE_URL.match(/@([^/]+)/)[1])"`
Expected: prints nogh-platform's own Neon host — confirm before continuing.

Run: `npm run db:generate` then `npm run db:migrate`
Expected: a new file under `drizzle/`, migration applies with no errors.

- [ ] **Step 7: Commit**

```bash
git add db/schema.ts lib/permissions.ts lib/permissions.test.ts drizzle/
git commit -m "feat: add roles/permissions schema and the permission-key catalog"
```

---

### Task 2: Role CRUD (`lib/data/roles.ts`)

**Files:**
- Create: `lib/data/roles.ts`
- Test: `lib/data/roles.test.ts`

**Interfaces:**
- Consumes: `PERMISSION_KEYS`/`PermissionKey` from Task 1.
- Produces: `createRole(session: AppSession, input: { name: string; grants: { key: PermissionKey; scope?: "all" | "own" }[] }): Promise<Role>`;
  `listRoles(session: AppSession): Promise<RoleWithGrants[]>`;
  `updateRole(session: AppSession, roleId: number, input: { name?: string; grants?: { key: PermissionKey; scope?: "all" | "own" }[] }): Promise<RoleWithGrants>`
  (when `grants` is provided, replace the role's full grant set, not a
  merge); `deleteRole(session: AppSession, roleId: number): Promise<void>`;
  `assignRoleToUser(session: AppSession, userId: number, roleId: number | null): Promise<void>`.
  `seedDefaultRoles(organizationId: number): Promise<void>` — no
  `AppSession` param (called from signup/seed, before any session exists,
  same shape as `deriveUsername`); creates three roles named "Projektleder",
  "Bogholder", "Lærling" with no grants yet (empty grant sets — exact
  starting grants per preset are the owner's to configure after creation,
  not pre-decided here).

- [ ] **Step 1: Write the failing tests**

```ts
// lib/data/roles.test.ts — representative cases; write one test per
// bullet below, following this file's existing describe/it style
// (see lib/data/settings.test.ts for the createOrg/ownerSession/
// carpenterSession local-helper pattern to reuse here)

// - createRole + listRoles round-trip: created role appears with its grants
// - updateRole replaces grants wholesale (old grant gone, new grant present)
// - deleteRole removes the role AND nulls custom_role_id on every user
//   who had it assigned (query users after delete, assert customRoleId is null)
// - a non-owner session (carpenterSession) is rejected by every exported
//   function above with "Not authorized"
// - organization A's listRoles never includes organization B's roles,
//   even when both have a role named identically (name uniqueness is
//   per-organization, not global - assert both can coexist)
// - seedDefaultRoles(organizationId) creates exactly 3 roles named
//   "Projektleder", "Bogholder", "Lærling" scoped to that org
```

- [ ] **Step 2: Run tests to verify they fail**

Run: `npm test -- lib/data/roles.test.ts`
Expected: FAIL with "Cannot find module '@/lib/data/roles'"

- [ ] **Step 3: Implement `lib/data/roles.ts`**

Follow this project's established pattern: a local
`requireOwner(session: AppSession)` throwing `"Not authorized"` (copy the
exact shape from `lib/data/tasks.ts:7-9`), every query filtered by
`session.user.organizationId`. `updateRole`'s grant replacement is a
delete-then-insert of that role's `role_permissions` rows, not a diff.

- [ ] **Step 4: Run tests to verify they pass**

Run: `npm test -- lib/data/roles.test.ts`
Expected: PASS

- [ ] **Step 5: Commit**

```bash
git add lib/data/roles.ts lib/data/roles.test.ts
git commit -m "feat: add role CRUD and default-role seeding"
```

---

### Task 3: `hasPermission()` and `auth.ts` wiring

**Files:**
- Create: `lib/data/permissions.ts`
- Modify: `auth.ts`, `lib/data/session.ts`, `types/next-auth.d.ts`
- Test: `lib/data/permissions.test.ts`

**Interfaces:**
- Consumes: `PermissionKey` from Task 1; `users.customRoleId`,
  `role_permissions` from Task 1/2.
- Produces: `hasPermission(session: AppSession, key: PermissionKey): boolean`
  — **synchronous**, reading from `session.user.permissionKeys` (a new
  `string[]` field), not a fresh DB query, so call sites never need
  `await`. `AppSession.user.permissionKeys: string[]` (new field,
  defaults to `[]`).

- [ ] **Step 1: Write the failing tests**

```ts
// lib/data/permissions.test.ts
// - hasPermission returns true for any key when session.user.role === "owner",
//   even with permissionKeys: [] (the short-circuit from Review Focus)
// - hasPermission returns false for a carpenter session with
//   permissionKeys: [] and any key
// - hasPermission returns true for a carpenter session whose
//   permissionKeys includes the key being checked
// - hasPermission returns false for a carpenter session whose
//   permissionKeys includes a different key than the one being checked
```

- [ ] **Step 2: Run tests to verify they fail**

Run: `npm test -- lib/data/permissions.test.ts`
Expected: FAIL with "Cannot find module '@/lib/data/permissions'"

- [ ] **Step 3: Implement `hasPermission` in `lib/data/permissions.ts`**

```ts
export function hasPermission(session: AppSession, key: PermissionKey): boolean {
  if (session.user.role === "owner") return true;
  return session.user.permissionKeys.includes(key);
}
```

- [ ] **Step 4: Run tests to verify they pass**

Run: `npm test -- lib/data/permissions.test.ts`
Expected: PASS

- [ ] **Step 5: Extend `AppSession` and the JWT/session callbacks**

In `lib/data/session.ts`, add `permissionKeys: string[]` to
`AppSession["user"]`. In `auth.ts`'s `jwt` callback (the existing block at
lines 57-68 that re-reads `name`/`role`/`organizationId` from the DB on
every request), after loading `dbUser`, also look up
`dbUser.customRoleId`'s granted `role_permissions.permissionKey` rows
(empty array when `customRoleId` is `null`) and set
`token.permissionKeys`. In the `session` callback, assign
`permissionKeys: (token.permissionKeys as string[]) ?? []` alongside the
existing `Object.assign(session.user, ...)` block. Add the matching field
to `types/next-auth.d.ts`'s module augmentation next to the existing
`role`/`organizationId` declarations.

- [ ] **Step 6: Run the full suite to confirm no regression in `auth.test.ts`**

Run: `npm test -- auth.test.ts`
Expected: PASS (existing tests unaffected; a carpenter with no
`customRoleId` gets `permissionKeys: []`)

- [ ] **Step 7: Commit**

```bash
git add lib/data/permissions.ts lib/data/permissions.test.ts auth.ts lib/data/session.ts types/next-auth.d.ts
git commit -m "feat: add hasPermission and load granted permission keys into the session"
```

---

### Task 4: Effective-dated cost rates

**Files:**
- Create: `lib/data/cost-rates.ts`
- Test: `lib/data/cost-rates.test.ts`

**Interfaces:**
- Produces: `setUserCostRate(session: AppSession, userId: number, input: { hourlyCostRate: number; overheadPercent: number; effectiveFrom: string }): Promise<void>`
  (inserts a new row — never updates an existing one, per the spec's
  append-only history); `getCurrentUserCostRate(session: AppSession, userId: number): Promise<{ hourlyCostRate: number; overheadPercent: number; effectiveFrom: string } | null>`
  — returns the row with the latest `effectiveFrom` that is
  `<= copenhagenDateString(new Date())` (use `lib/time.ts`'s
  `copenhagenDateString`, per this project's timezone convention — never
  raw `new Date().toISOString()`), or `null` if none exists yet.

- [ ] **Step 1: Write the failing tests**

```ts
// lib/data/cost-rates.test.ts
// - setUserCostRate then getCurrentUserCostRate returns it
// - two rates set (an earlier effectiveFrom and a later one, both in the
//   past), getCurrentUserCostRate returns the one with the LATER
//   effectiveFrom, not the one inserted most recently in wall-clock time
//   - insert the later-dated one first, then the earlier-dated one
//     second, and assert the result is still the later-dated row
//     (pins the Review Focus case: insertion order must not matter)
// - a rate with effectiveFrom in the future is not returned by
//   getCurrentUserCostRate today
// - non-owner session is rejected by setUserCostRate
// - getCurrentUserCostRate for a user with no rate set returns null
```

- [ ] **Step 2: Run tests to verify they fail**

Run: `npm test -- lib/data/cost-rates.test.ts`
Expected: FAIL with "Cannot find module '@/lib/data/cost-rates'"

- [ ] **Step 3: Implement `lib/data/cost-rates.ts`**

Same `requireOwner` + org-scoping pattern as Task 2 (verify the target
`userId` belongs to `session.user.organizationId` before any read/write).
`getCurrentUserCostRate` orders by `effectiveFrom` descending, filtered to
`effectiveFrom <= :today`, limit 1.

- [ ] **Step 4: Run tests to verify they pass**

Run: `npm test -- lib/data/cost-rates.test.ts`
Expected: PASS

- [ ] **Step 5: Commit**

```bash
git add lib/data/cost-rates.ts lib/data/cost-rates.test.ts
git commit -m "feat: add effective-dated hourly cost rate + overhead data functions"
```

---

### Task 5: Owner UI — manage roles in Indstillinger

**Files:**
- Modify: `app/(owner)/indstillinger/page.tsx`, `app/(owner)/indstillinger/actions.ts`
- Create: `components/settings/roles-panel.tsx`
- Test: `components/settings/roles-panel.test.tsx`, add cases to `app/(owner)/indstillinger/actions.test.ts` (create this file if it doesn't exist)

**Interfaces:**
- Consumes: `createRole`/`listRoles`/`updateRole`/`deleteRole` from Task 2;
  `PERMISSION_KEYS` from Task 1.
- Produces: a `RolesPanel` client component rendered on the settings page
  listing the organization's roles, each with a checkbox per
  `PERMISSION_KEYS` entry (plus an all/own radio pair where `scope !==
  null`) and a delete button; a create-role form (name + the same
  grant-picker). Server actions `createRoleAction`, `updateRoleAction`,
  `deleteRoleAction` in `indstillinger/actions.ts`, each calling its
  `lib/data/roles.ts` counterpart and `revalidatePath("/indstillinger")`.

- [ ] **Step 1: Write the failing tests**

Follow this project's existing pattern for a settings server action test
(read `app/(owner)/indstillinger/actions.ts`'s current tests, if any, or
`lib/data/roles.test.ts` from Task 2 for the assertion style) — one test
per action confirming it calls through to `lib/data/roles.ts` and
revalidates the page; one component test confirming `RolesPanel` renders
a checkbox for every `PERMISSION_KEYS` entry and calls the create action
on form submit.

- [ ] **Step 2: Run tests to verify they fail**

Run: `npm test -- components/settings/roles-panel.test.tsx app/\(owner\)/indstillinger/actions.test.ts`
Expected: FAIL (component/actions don't exist yet)

- [ ] **Step 3: Implement the server actions and `RolesPanel`**

Danish copy: "Roller og rettigheder" as the section heading, "Se økonomi"
etc. from `PERMISSION_KEYS`' own `label` field (don't hardcode Danish
labels a second time in the component — read them from the catalog).

- [ ] **Step 4: Run tests to verify they pass**

Run: `npm test -- components/settings/roles-panel.test.tsx "app/(owner)/indstillinger/actions.test.ts"`
Expected: PASS

- [ ] **Step 5: Commit**

```bash
git add app/\(owner\)/indstillinger/ components/settings/roles-panel.tsx components/settings/roles-panel.test.tsx
git commit -m "feat: add owner-only role management UI in Indstillinger"
```

---

### Task 6: Owner UI — assign role + cost rate on a carpenter's profile

**Files:**
- Modify: `app/(owner)/medarbejdere/[id]/oversigt/page.tsx`, `app/(owner)/medarbejdere/actions.ts`
- Test: add cases to `app/(owner)/medarbejdere/actions.test.ts` (or create it if none exists)

**Interfaces:**
- Consumes: `assignRoleToUser` from Task 2, `setUserCostRate`/
  `getCurrentUserCostRate` from Task 4, `listRoles` from Task 2.
- Produces: `assignRoleAction(userId: number, roleId: number | null): Promise<void>`
  and `setCostRateAction(userId: number, input: { hourlyCostRate: number; overheadPercent: number; effectiveFrom: string }): Promise<void>`
  in `medarbejdere/actions.ts`, both calling their `lib/data` counterpart
  and `revalidatePath`.

- [ ] **Step 1: Write the failing tests**

One test per action, same call-through + revalidate pattern as Task 5.

- [ ] **Step 2: Run tests to verify they fail**

Run: `npm test -- "app/(owner)/medarbejdere/actions.test.ts"`
Expected: FAIL (actions don't exist yet)

- [ ] **Step 3: Implement the actions and add the role-picker + cost-rate form to the Oversigt tab**

Role picker: a `<select>` populated from `listRoles(session)` plus a
baseline "Ingen (standard)" option mapping to `null`. Cost-rate form:
three inputs (hourly rate, overhead %, effective-from date) plus the
current rate (from `getCurrentUserCostRate`) shown read-only above the
form as context.

- [ ] **Step 4: Run tests to verify they pass**

Run: `npm test -- "app/(owner)/medarbejdere/actions.test.ts"`
Expected: PASS

- [ ] **Step 5: Commit**

```bash
git add "app/(owner)/medarbejdere/"
git commit -m "feat: assign a custom role and hourly cost rate on a carpenter's profile"
```

---

### Task 7: Seed default roles at signup, and the carpenter Timer tab

**Files:**
- Modify: `lib/data/organizations.ts`, `db/seed.ts`, `components/carpenter/project-tabs.tsx`, `app/(carpenter)/mine-projekter/[id]/layout.tsx`
- Create: `app/(carpenter)/mine-projekter/[id]/timer/page.tsx`
- Test: `app/(carpenter)/mine-projekter/[id]/timer/page.test.tsx` (or the
  project's existing convention for testing a Server Component page —
  check an existing carpenter page test, e.g.
  `app/(carpenter)/mine-projekter/[id]/overblik/page.test.tsx`, for the
  pattern to follow if one exists; otherwise a `lib/data` integration
  test calling the page's data dependencies directly is sufficient)

**Interfaces:**
- Consumes: `seedDefaultRoles` from Task 2; `hasPermission` from Task 3;
  `getProjectHoursTree`/`getProjectPhaseSummaries` from existing
  `lib/data/projects.ts` (unchanged); existing `HoursTreeView` component
  (unchanged).
- Produces: `CarpenterProjectTabs` gains an optional
  `showTimer?: boolean` prop (default `false`) that conditionally renders
  a 7th tab entry (`{ slug: "timer", label: "Timer" }`) after
  "Kvalitetssikring".

- [ ] **Step 1: Write the failing test for seeding**

Add a case to `lib/data/roles.test.ts` (from Task 2, now extending it):
after `createOrganizationWithOwner` signs up a new org,
`listRoles(ownerSession)` returns the three preset roles.

- [ ] **Step 2: Run test to verify it fails**

Run: `npm test -- lib/data/roles.test.ts`
Expected: FAIL (signup doesn't call `seedDefaultRoles` yet)

- [ ] **Step 3: Call `seedDefaultRoles(organizationId)` from `createOrganizationWithOwner`**

After the existing `db.batch([...])` call succeeds, immediately follow
with `await seedDefaultRoles(organizationId)` before the function
returns. Also call it from `db/seed.ts` for the seeded Normann & Hansen
organization, following that file's existing call-ordering convention.

- [ ] **Step 4: Run test to verify it passes**

Run: `npm test -- lib/data/roles.test.ts`
Expected: PASS

- [ ] **Step 5: Write the failing tests for the Timer tab's access control**

```
// Test against the route's underlying data path (or the page component,
// per this project's existing carpenter-page test convention):
// - a carpenter assigned to the project, with economy.view granted,
//   gets the project's hours tree data (reusing getProjectHoursTree -
//   no new data-layer test needed here since that function is untouched;
//   assert via hasPermission + getProjectDetail both succeeding)
// - a carpenter assigned to the project WITHOUT economy.view: the page
//   calls notFound() (or equivalent redirect) - never renders hours data
// - a carpenter WITH economy.view but NOT assigned to this project:
//   still notFound() - getProjectDetail's existing assignment check is
//   the gate, unchanged by this feature (pins Review Focus's point 4)
```

- [ ] **Step 6: Run tests to verify they fail**

Run the test file created/extended in Step 5.
Expected: FAIL (route doesn't exist yet)

- [ ] **Step 7: Implement the route, tab, and layout wiring**

`app/(carpenter)/mine-projekter/[id]/timer/page.tsx`: call
`requireSession()`, then `if (!hasPermission(session, "economy.view")) notFound();`,
then `getProjectDetail(session, projectId)` (throws/caught → `notFound()`
exactly like the existing carpenter layout does — see
`app/(carpenter)/mine-projekter/[id]/layout.tsx`'s try/catch), then
`getProjectHoursTree`/`getProjectPhaseSummaries`, rendering the existing
`HoursTreeView`. In the carpenter project `layout.tsx`, compute
`const showTimer = hasPermission(session, "economy.view");` and pass it
to `<CarpenterProjectTabs projectId={projectId} showTimer={showTimer} />`.

- [ ] **Step 8: Run tests to verify they pass**

Run the test file from Step 5/6.
Expected: PASS

- [ ] **Step 9: Run the full suite**

Run: `npm test`
Expected: PASS, no regressions (the carpenter baseline — no custom role —
renders identically to before this task across every existing carpenter
page test)

- [ ] **Step 10: Commit**

```bash
git add lib/data/organizations.ts db/seed.ts components/carpenter/project-tabs.tsx "app/(carpenter)/mine-projekter/[id]/"
git commit -m "feat: seed default roles at signup and add the permission-gated carpenter Timer tab"
```
