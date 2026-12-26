# Granular team permissions (Roadmap Phase A) — design

## Intent and why

This is Phase A of `docs/superpowers/specs/2026-12-26-platform-feature-roadmap-design.md`:
the foundational phase, sequenced first because almost every later phase
(quotes, invoicing, materials, payroll) needs to know "can this person see
economy data" and "can this person do X beyond the baseline for their
role." Byggers.com/dk's live Team & rettigheder area has 5 named roles,
86 individual rights with all/own scoping per functional area, a
server-enforced economy-visibility toggle, and an effective-dated hourly
cost rate + overhead % per person.

**Grounded in the current codebase** (read directly, not assumed):
`auth.ts` and `lib/data/session.ts` hardcode `role: "owner" | "carpenter"`
as a Postgres enum (`db/schema.ts:17`, `pgEnum("role", ["owner",
"carpenter"])`) and a TypeScript union, used both for the two
`app/(owner)/*` / `app/(carpenter)/*` route groups (gated in
`middleware.ts` and each group's own `layout.tsx`) and for 15 separate
local `requireOwner(session)` throws across `lib/data/*.ts`. There is
**no existing role-conditional UI pattern** anywhere in the app — a grep
for in-page role checks on owner-only screens found none, because
visibility today is handled entirely by which route group a person can
reach, not by hiding fields on a shared page. There is no cost-rate or
overhead concept anywhere in `db/schema.ts` today.

## Goals, non-goals, anti-goals

**Goals:**
- An extensible permission-key catalog and a per-organization custom-role
  system that later phases can gate features on, without another schema
  migration each time a new permission is needed.
- A real, working, end-to-end example of the model in use (not just
  plumbing with no visible effect).
- Effective-dated hourly cost rate + overhead % per person, as the data
  foundation Phase H (invoicing) and Phase J (payroll) will consume.

**Non-goals (deliberately deferred, not forgotten):**
- **Not** replacing the binary `owner`/`carpenter` role or the two route
  groups it drives. That split is load-bearing for `middleware.ts` and
  every route group's `layout.tsx`; rebuilding it into a fully
  data-driven, role-agnostic routing system is a much larger, separate
  effort with a much larger blast radius, and nothing today requires it —
  Byggers' own 5 roles still map cleanly onto "one owner-equivalent
  (Administrator) + several carpenter-equivalents with different extra
  rights," not onto a world with no owner/carpenter distinction at all.
- **Not** enumerating all ~86 of Byggers' rights now. The permission
  catalog is a plain TypeScript list (see Approach), trivially extended
  later with no migration — so starting with a small, real set and
  growing it as each later phase needs a new key is the right amount of
  work now, not a gap.
- **Not** retrofitting economy-hiding onto every existing owner-only
  screen. The owner's own pages stay exactly as they are — the owner
  always sees everything, unchanged. The one concrete enforcement example
  (see Approach) is additive on the *carpenter* side only: a carpenter
  granted the new permission sees **more** than the carpenter baseline
  today, never less than what any user sees today. Zero regression risk.

**Anti-goals:**
- A role/permission system so generic (admin-defined permission keys
  stored as rows, dynamic scope grammar, etc.) that it becomes its own
  multi-week subproject. The catalog is code, not data; scope is a fixed
  two-value enum (`"all" | "own"`), not a query language.

## Approaches considered

1. **Full rebuild**: replace the binary role enum entirely with a
   database-driven roles table that also controls route-group access,
   reworking `middleware.ts` to be data-driven. Rejected for this phase —
   highest risk, touches the file every other phase and this whole app's
   routing already depends on, for a benefit (letting a custom role
   replace "carpenter" as a route-group key) nothing has asked for yet.
2. **Boolean flags only** (`canViewEconomy`, `canManageAssignments`, …
   as plain columns on `users`): simplest possible, but every new right a
   later phase needs becomes its own migration + its own ad hoc check
   function, and there's no named-role concept at all (Byggers' owners
   clearly value being able to name and reuse a role across several
   people, not tick boxes per person). Rejected — too little structure
   for a foundation five more phases will build on.
3. **Additive roles + fixed permission-key catalog** (chosen): a new,
   purely additive layer alongside the untouched binary role. A
   per-organization `roles` table holds named custom roles (seed every
   new org with Byggers-inspired presets: Projektleder, Bogholder,
   Lærling — Administrator and Medarbejder are already the existing
   owner/carpenter baseline and need no row). A fixed, code-defined list
   of permission keys (`lib/permissions.ts`) is each either
   `"all" | "own"`-scoped or a plain boolean. A `role_permissions` join
   table grants keys to a role. `users.customRoleId` (nullable) assigns a
   carpenter to a custom role; a carpenter with none behaves exactly as
   today. This is the smallest model that is still a real foundation,
   not a dead end.

## Data model

```
roles              id, organization_id (FK), name, created_at
                   unique(organization_id, name)

role_permissions   id, role_id (FK), permission_key (text), scope ("all" | "own" | null)
                   unique(role_id, permission_key)

user_cost_rates    id, user_id (FK), hourly_cost_rate (real), overhead_percent (real),
                   effective_from (date), created_at
                   -- effective-dated, never mutated in place, mirroring this
                   -- project's existing append-only pattern for history
                   -- (schedule_entries' date+time strings, quotes' versioning)

users              + custom_role_id (nullable FK to roles.id)
                   -- null = plain carpenter baseline, unchanged from today
```

`permission_key` values are not an enum column (so adding one is a code
change, not a migration) — validated at the application layer against the
`PERMISSION_KEYS` const in `lib/permissions.ts`. Initial catalog, sized to
what this phase's one concrete example and the next few roadmap phases
are already known to need:

- `"economy.view"` (boolean) — see Owner carpenters' projects' budget/
  time-target figures that are otherwise owner-only.
- `"assignments.manage"` (scope `"all" | "own"`) — manage
  `project_assignments` beyond the carpenter's own projects.
- `"schedule.manage"` (scope `"all" | "own"`) — create/edit
  `schedule_entries` beyond the carpenter's own.
- `"hours.approve"` (scope `"all" | "own"`) — approve `time_entries`
  beyond the carpenter's own week.

(Only `"economy.view"` is wired to an actual enforcement point in this
phase's scope, below — the other three are seeded into the catalog and
the roles UI now, since they're exactly what Phase C/D/H will reach for
next, but no `lib/data` function checks them yet. Each later phase wires
its own, same as every permission key will be added over time.)

## The one concrete enforcement example

**Corrected after reading the live code** — the carpenter project view
already shows a personal `TimeTargetCard` (own hours vs. target), so that
component is not a usable example; the real owner-only surface is the
**Timer tab** on a project (`app/(owner)/projekter/[id]/timer/page.tsx`),
which renders `HoursTreeView` backed by `getProjectHoursTree` and
`getProjectPhaseSummaries` — the full etape/blok hours rollup. Carpenters
have no route for this today (`app/(carpenter)/mine-projekter/[id]/`
has only six tabs: overblik/opgaver/materialer/kvalitetssikring/
dokumenter/noter — no timer). Notably, **the data functions themselves are
already not owner-restricted** — both delegate to `getProjectDetail(session,
projectId)`, which already allows owner-or-assigned-carpenter (confirmed at
`lib/data/projects.ts:247` and `:327`). The gap is purely a missing route,
not a data-layer authorization hole.

So the example is: a carpenter whose `custom_role_id` grants
`"economy.view"` gets a **new** `app/(carpenter)/mine-projekter/[id]/timer/page.tsx`
route (and its tab, conditionally rendered by `CarpenterProjectTabs` from a
new `showTimer` prop computed in the carpenter project `layout.tsx` via
`hasPermission(session, "economy.view")`), reusing the existing
`HoursTreeView` component and existing, already-authorized data functions
completely unchanged. This is additive in the strongest sense: new route,
zero changes to any data function, zero changes to any owner screen, and
the carpenter baseline (no custom role) is pixel-identical to today since
the tab simply doesn't render without the permission.

## How a check reads

```ts
// lib/data/permissions.ts
export async function hasPermission(
  session: AppSession,
  key: PermissionKey
): Promise<boolean>
```

`session.user.role === "owner"` always returns `true` (the owner is not
diminished by this system). Otherwise it looks up the carpenter's
`customRoleId` → `role_permissions` for that key. Loaded via the same
per-request DB round-trip `auth.ts`'s `jwt` callback already does to
refresh `name`/`role`/`organizationId` on every request (see `auth.ts:57-68`)
— extending that existing freshness pattern rather than inventing a
second one, so a role change takes effect on the person's very next
request, same as a role or name change does today.

## What's left to the builder (writing-plans)

- Exact migration SQL and Drizzle schema additions.
- The `lib/data/roles.ts` CRUD surface (owner-only: create/update/delete a
  role, list an org's roles, assign a carpenter to one) and its tests.
- The owner-only Roller-management UI (where in Indstillinger or
  Medarbejder it lives is a plan-level call, not decided here) and the
  cost-rate entry UI on a carpenter's profile.
- Wiring the one concrete `economy.view` check into the carpenter project
  detail page.
- Seeding the three preset custom roles (Projektleder, Bogholder, Lærling)
  for every org — exact starting grants per preset is a plan-level call,
  since the spec only requires the roles exist and be editable, not that
  their starting grants be exhaustively right on day one.

## Sequencing note

This phase's `auth.ts` changes (extending the `jwt` callback) land on top
of whatever `tenant-resolution` already changed there (it's mid-flight as
of this writing, also touching `auth.ts` for cross-tenant login
rejection). **Do not start this phase's implementation until
`tenant-resolution` has merged to `main`** — read `auth.ts` fresh at that
point rather than assuming this document's line numbers still hold.

## Verification

Cross-tenant/cross-org isolation is not new risk here (no new
tenant-scoping decisions — `roles` inherits `organization_id` the same way
every other table already does), so the review focus is narrower than a
multi-tenancy phase: (1) a carpenter with no custom role sees exactly what
they see today, on every existing screen — regression tests on the
carpenter project-detail page prove this; (2) a carpenter granted
`economy.view` sees the new Timer tab and one without it does not, on the
same project, same data, and a carpenter who isn't even assigned to the
project still gets `notFound()` regardless of permission (the existing
`getProjectDetail` assignment check is unchanged, so a permission grant
never substitutes for an assignment); (3) `role_permissions` and `user_cost_rates` are
both scoped so organization A's roles grant nothing to organization B's
users even if a permission key or role name collides; (4) deleting a role
that's still assigned to a carpenter doesn't orphan `users.custom_role_id`
into a dangling FK (decide: restrict the delete, or null the assignment —
plan-level call).
