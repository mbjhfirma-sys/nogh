# Per-Tenant Branding Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Every post-login surface (owner sidebar, carpenter sidebar,
welcome dialog) shows the logged-in user's own organization's name and, if
set, its `logoUrl` — falling back to the generic Simpledesk mark when an
organization hasn't uploaded one — instead of a hardcoded default. Dead
code (`components/sidebar.tsx`, its test, and one stale test assertion) is
removed along the way.

**Architecture:** One new read, `getOrganizationBranding(session)` in
`lib/data/settings.ts`, alongside that file's existing
`getCompanySettings`/`getWeeklyHoursTarget` (same file, same "shared
non-sensitive constant, no `requireOwner`" reasoning `getWeeklyHoursTarget`
already documents there). Both `app/(owner)/layout.tsx` and
`app/(carpenter)/layout.tsx` — the two Server Components that already
fetch session-derived data once per request and thread it down through
`OwnerShell`/`CarpenterShell` as props — call it once and pass the result
down to `Sidebar`/`CarpenterSidebar` and directly to `WelcomeDialog`. A
single new presentational component, `components/org-logo.tsx`, renders
either the organization's own `logoUrl` or the existing `LogoMark` +
"Simpledesk" wordmark from `components/marketing/brand.tsx`, so the
fallback behavior is written once and reused at both sidebar call sites
and in the welcome dialog, not copy-pasted three times. This plan is
scoped to **post-login surfaces only** — the login page's own pre-auth
branding is a different plan's concern (tenant resolution), since it
depends on subdomain resolution this plan does not touch; this plan
shares no file with that one.

**Tech Stack:** Next.js 15 (App Router) Server/Client Components,
Drizzle ORM / Neon Postgres, Vitest + Testing Library.

**Spec:** `docs/superpowers/specs/2026-12-26-tenant-branding-design.md`

## Global Constraints

- Never run any command against `/Users/magnus1970/Nogh` (Normann &
  Hansen's live repo/DB).
- All user-facing copy stays Danish.
- No change to any existing `lib/data` authorization shape — this adds
  one read, no mutations.
- `OwnerShell`/`CarpenterShell`/`Sidebar`/`CarpenterSidebar`'s existing
  props stay intact for every other caller — the new `orgName`/`orgLogoUrl`
  props are additive, never a rename.
- An organization with no `logoUrl` (the common case — every freshly
  provisioned one) must render the generic fallback cleanly, never a
  broken `<img>`.

## Review Focus

- An organization with `logoUrl: null` must render the generic Simpledesk
  mark everywhere, not an empty/broken image — exercised at all three
  call sites (owner sidebar, carpenter sidebar, welcome dialog). (Tasks 3-5)
- An organization *with* a `logoUrl` set must actually render that image,
  not silently keep showing the fallback. (Tasks 3-5)
- `getOrganizationBranding` must be readable by a carpenter session, not
  just an owner session — branding is shared, non-sensitive data, the
  same reasoning this file's existing `getWeeklyHoursTarget` already
  documents, and carpenters see the sidebar and welcome dialog too.
  (Task 1)
- Deleting `components/sidebar.tsx` must not break any remaining import
  of it (confirm via a repo-wide grep before deleting, not just trusting
  the recon already done when this plan was written). (Task 6)
- The owner's existing per-organization `logoUrl` set via the
  Indstillinger settings form must be the exact value these new surfaces
  read — no second, divergent source of truth. (Task 1)

---

## Task 1: `getOrganizationBranding` data read

**Files:**
- Modify: `lib/data/settings.ts`
- Modify: `lib/data/settings.test.ts`

**Interfaces:**
- Consumes: `organizations.name`, `organizations.logoUrl` (existing
  columns).
- Produces: `getOrganizationBranding(session: AppSession): Promise<{ name: string; logoUrl: string | null }>`
  — consumed by Tasks 3, 4, 5.

- [ ] **Step 1: Write the failing tests**

Add to `lib/data/settings.test.ts`, following this file's existing
`ownerSession`/`carpenterSession` test-helper pattern:

```typescript
it("returns the organization's name and logoUrl for an owner session", async () => {
  const branding = await getOrganizationBranding(ownerSession(owner));
  expect(branding).toEqual({ name: org.name, logoUrl: null });
});

it("returns branding for a carpenter session too (shared, non-sensitive)", async () => {
  const branding = await getOrganizationBranding(carpenterSession(carpenter));
  expect(branding.name).toBe(org.name);
});

it("reflects a logoUrl once the owner sets one via updateCompanySettings", async () => {
  await updateCompanySettings(ownerSession(owner), { name: org.name, logoUrl: "https://example.com/logo.png" });
  const branding = await getOrganizationBranding(ownerSession(owner));
  expect(branding.logoUrl).toBe("https://example.com/logo.png");
});
```

- [ ] **Step 2: Run tests to verify they fail**

Run: `npx vitest run lib/data/settings.test.ts`
Expected: FAIL with "getOrganizationBranding is not a function"

- [ ] **Step 3: Implement `getOrganizationBranding` in `lib/data/settings.ts`**

Alongside `getWeeklyHoursTarget` (no `requireOwner` call, same reasoning
that function's doc comment already gives): select `{ name:
organizations.name, logoUrl: organizations.logoUrl }` from `organizations`
where `id` equals `session.user.organizationId`, `limit(1)`; return the
row, or `{ name: "Simpledesk", logoUrl: null }` if somehow absent (dead
code path in practice — every session's `organizationId` references a
real row — but a session-derived function returning `undefined` is worse
than a safe generic default here).

- [ ] **Step 4: Run tests to verify they pass**

Run: `npx vitest run lib/data/settings.test.ts`
Expected: PASS, all 3 new tests plus every pre-existing test in the file.

- [ ] **Step 5: Commit**

```bash
git add lib/data/settings.ts lib/data/settings.test.ts
git commit -m "feat: add getOrganizationBranding data read"
```

---

## Task 2: `<OrgLogo>` shared presentational component

**Files:**
- Create: `components/org-logo.tsx`
- Test: `components/org-logo.test.tsx`

**Interfaces:**
- Consumes: `LogoMark` from `components/marketing/brand.tsx` (existing,
  exported, no marketing-specific dependency).
- Produces: `OrgLogo({ name, logoUrl, className }: { name: string; logoUrl: string | null; className?: string }): JSX.Element`
  — consumed by Tasks 3, 4, 5.

- [ ] **Step 1: Write the failing tests**

```typescript
import { describe, it, expect } from "vitest";
import { render, screen } from "@testing-library/react";
import { OrgLogo } from "./org-logo";

describe("OrgLogo", () => {
  it("renders the organization's own logoUrl when set", () => {
    render(<OrgLogo name="Acme Byg" logoUrl="https://example.com/logo.png" />);
    const img = screen.getByAltText("Acme Byg");
    expect(img.tagName).toBe("IMG");
    expect(img).toHaveAttribute("src", "https://example.com/logo.png");
  });

  it("falls back to the generic Simpledesk mark when logoUrl is null", () => {
    render(<OrgLogo name="Acme Byg" logoUrl={null} />);
    expect(screen.queryByRole("img", { name: "Acme Byg" })).not.toBeInTheDocument();
    expect(screen.getByText("Simpledesk")).toBeInTheDocument();
  });
});
```

- [ ] **Step 2: Run tests to verify they fail**

Run: `npx vitest run components/org-logo.test.tsx`
Expected: FAIL — module doesn't exist yet.

- [ ] **Step 3: Implement `OrgLogo` in `components/org-logo.tsx`**

If `logoUrl` is set, render a plain `<img src={logoUrl} alt={name} className={className} />`
(an organization-supplied URL, not a local asset — no `next/image`
domain-allowlist entry exists for arbitrary tenant logo hosts, matching
how `sidebar-v2.tsx`/`carpenter-sidebar.tsx` already render `/logo.svg`
today via a plain `<img>`, not `next/image`). Otherwise render
`<LogoMark className={className} />` followed by the literal text
`"Simpledesk"` (reusing `components/marketing/brand.tsx`'s exported
`LogoMark`, not a new duplicate mark).

- [ ] **Step 4: Run tests to verify they pass**

Run: `npx vitest run components/org-logo.test.tsx`
Expected: PASS, both tests

- [ ] **Step 5: Commit**

```bash
git add components/org-logo.tsx components/org-logo.test.tsx
git commit -m "feat: add shared OrgLogo component with generic fallback"
```

---

## Task 3: Wire branding into the owner sidebar

**Files:**
- Modify: `app/(owner)/layout.tsx`
- Modify: `components/owner-shell.tsx`
- Modify: `components/sidebar-v2.tsx`
- Modify: `components/sidebar-v2.test.tsx` (create if it doesn't already
  exist as part of this task — confirmed absent during design)

**Interfaces:**
- Consumes: `getOrganizationBranding(session)` (Task 1); `OrgLogo` (Task 2).
- Produces: nothing later in this plan depends on this task.

- [ ] **Step 1: Write the failing test**

```typescript
import { describe, it, expect } from "vitest";
import { render, screen } from "@testing-library/react";
import { SidebarV2 } from "./sidebar-v2";

it("renders the organization's own name/logo via OrgLogo", () => {
  render(
    <SidebarV2
      hasUnreadMessages={false}
      open={false}
      onClose={() => {}}
      userName="Micheal"
      collapsed={false}
      onToggleCollapse={() => {}}
      orgName="Acme Byg"
      orgLogoUrl={null}
    />
  );
  expect(screen.getByText("Simpledesk")).toBeInTheDocument();
});
```

(Match this project's convention of wrapping a component needing
`usePathname()` in whatever test setup `sidebar-v2.tsx`'s own imports
require — check `components/carpenter-sidebar.test.tsx`, which already
renders a sibling client component using the same `next/navigation` hook,
for the exact mocking pattern to copy.)

- [ ] **Step 2: Run test to verify it fails**

Run: `npx vitest run components/sidebar-v2.test.tsx`
Expected: FAIL — `SidebarV2` has no `orgName`/`orgLogoUrl` props yet, and
nothing in it renders `OrgLogo`.

- [ ] **Step 3: Thread branding through `SidebarV2`**

Add `orgName: string; orgLogoUrl: string | null` to `SidebarV2`'s props
type. Replace the existing `<img src="/logo.svg" alt="Simpledesk" .../>`
(from the prior branding-rename commit) with
`<OrgLogo name={orgName} logoUrl={orgLogoUrl} className="h-7 w-auto max-w-none" />`.

- [ ] **Step 4: Thread branding through `OwnerShell`**

Add `orgName: string; orgLogoUrl: string | null` to `OwnerShell`'s props
type; pass both straight through to its `<Sidebar .../>` element.

- [ ] **Step 5: Fetch and pass branding from `app/(owner)/layout.tsx`**

Add `getOrganizationBranding(session as AppSession)` to the existing
`Promise.all([...])` this layout already runs; destructure its result as
`branding`; pass `orgName={branding.name}` and
`orgLogoUrl={branding.logoUrl}` to `<OwnerShell ...>`.

- [ ] **Step 6: Run tests to verify they pass**

Run: `npx vitest run components/sidebar-v2.test.tsx components/owner-shell.test.tsx`
Expected: PASS (if `owner-shell.test.tsx` already exists and constructs
`<OwnerShell>` by hand, it will need the two new required props added to
its existing render calls — fix it the same way `sidebar-v2.test.tsx`
was just written, not left failing).

- [ ] **Step 7: Run the full suite**

Run: `npm test`
Expected: PASS

- [ ] **Step 8: Commit**

```bash
git add "app/(owner)/layout.tsx" components/owner-shell.tsx components/owner-shell.test.tsx components/sidebar-v2.tsx components/sidebar-v2.test.tsx
git commit -m "feat: show the organization's own branding in the owner sidebar"
```

---

## Task 4: Wire branding into the carpenter sidebar

**Files:**
- Modify: `app/(carpenter)/layout.tsx`
- Modify: `components/carpenter-shell.tsx`
- Modify: `components/carpenter-sidebar.tsx`
- Modify: `components/carpenter-sidebar.test.tsx`

**Interfaces:**
- Consumes: `getOrganizationBranding(session)` (Task 1); `OrgLogo` (Task 2).
- Produces: nothing later in this plan depends on this task.

- [ ] **Step 1: Write the failing test**

Following `components/carpenter-sidebar.test.tsx`'s existing render-call
pattern, add a case asserting that with `orgLogoUrl={null}` the rendered
output contains the text `"Simpledesk"` (same assertion shape as Task 3's
new sidebar test), and update every pre-existing render call in that file
to pass the two new required props.

- [ ] **Step 2: Run test to verify it fails**

Run: `npx vitest run components/carpenter-sidebar.test.tsx`
Expected: FAIL — `CarpenterSidebar` has no `orgName`/`orgLogoUrl` props yet.

- [ ] **Step 3: Thread branding through `CarpenterSidebar`**

Add `orgName: string; orgLogoUrl: string | null` to its props type.
Replace the existing `<img src="/logo.svg" alt="Simpledesk" .../>` with
`<OrgLogo name={orgName} logoUrl={orgLogoUrl} className="h-10 lg:h-14 w-auto min-w-0" />`.

- [ ] **Step 4: Thread branding through `CarpenterShell`**

Add `orgName: string; orgLogoUrl: string | null` to its props type; pass
both through to `<CarpenterSidebar .../>`.

- [ ] **Step 5: Fetch and pass branding from `app/(carpenter)/layout.tsx`**

Add `getOrganizationBranding(session as AppSession)` to the existing
`Promise.all([...])`; pass `orgName`/`orgLogoUrl` to `<CarpenterShell ...>`.

- [ ] **Step 6: Run tests to verify they pass**

Run: `npx vitest run components/carpenter-sidebar.test.tsx components/carpenter-shell.test.tsx`
Expected: PASS (update `carpenter-shell.test.tsx`'s existing render calls
with the two new required props if it constructs `<CarpenterShell>`
directly).

- [ ] **Step 7: Run the full suite**

Run: `npm test`
Expected: PASS

- [ ] **Step 8: Commit**

```bash
git add "app/(carpenter)/layout.tsx" components/carpenter-shell.tsx components/carpenter-shell.test.tsx components/carpenter-sidebar.tsx components/carpenter-sidebar.test.tsx
git commit -m "feat: show the organization's own branding in the carpenter sidebar"
```

---

## Task 5: Wire branding into the welcome dialog

**Files:**
- Modify: `app/(owner)/layout.tsx`
- Modify: `app/(carpenter)/layout.tsx`
- Modify: `components/welcome-dialog.tsx`
- Modify: `components/welcome-dialog.test.tsx` (if it exists — confirm
  during this task)

**Interfaces:**
- Consumes: `getOrganizationBranding(session)` result already fetched by
  Tasks 3-4's layout changes (no new data fetch — both layouts already
  call `getOrganizationBranding` by this point in the plan).
- Produces: nothing later in this plan depends on this task.

- [ ] **Step 1: Write the failing test**

Following `components/welcome-dialog.test.tsx`'s existing pattern (or, if
no such file exists, create one mirroring `components/org-logo.test.tsx`'s
render style): assert that `<WelcomeDialog show orgName="Acme Byg" orgLogoUrl={null} />`
renders the text `"Simpledesk"` (the fallback), and that passing a
`orgLogoUrl` renders an `<img>` with that `src`.

- [ ] **Step 2: Run test to verify it fails**

Run: `npx vitest run components/welcome-dialog.test.tsx`
Expected: FAIL — `WelcomeDialog` has no `orgName`/`orgLogoUrl` props yet.

- [ ] **Step 3: Thread branding through `WelcomeDialog`**

Add `orgName: string; orgLogoUrl: string | null` to its props type.
Replace its existing inline `<svg>` mark (added in the prior
branding-rename commit) with `<OrgLogo name={orgName} logoUrl={orgLogoUrl} className="h-6 w-auto" />`.

- [ ] **Step 4: Pass branding from both layouts**

In `app/(owner)/layout.tsx` and `app/(carpenter)/layout.tsx`, pass
`orgName={branding.name}` and `orgLogoUrl={branding.logoUrl}` to the
existing `<WelcomeDialog show={...} />` element (the same `branding`
value Tasks 3/4 already fetched in each layout — no new query here).

- [ ] **Step 5: Run tests to verify they pass**

Run: `npx vitest run components/welcome-dialog.test.tsx`
Expected: PASS

- [ ] **Step 6: Run the full suite**

Run: `npm test`
Expected: PASS

- [ ] **Step 7: Commit**

```bash
git add "app/(owner)/layout.tsx" "app/(carpenter)/layout.tsx" components/welcome-dialog.tsx components/welcome-dialog.test.tsx
git commit -m "feat: show the organization's own branding in the welcome dialog"
```

---

## Task 6: Remove dead code and fix the stale platform-name assertion

**Files:**
- Delete: `components/sidebar.tsx`
- Delete: `components/sidebar.test.tsx`
- Modify: `lib/quote-pdf.test.ts`

**Interfaces:**
- Consumes: nothing from earlier tasks in this plan.

- [ ] **Step 1: Confirm `components/sidebar.tsx` is truly unused**

Run: `grep -rn "from \"@/components/sidebar\"" --include="*.tsx" --include="*.ts" app components | grep -v sidebar-v2`
Expected: no output. If this finds a real import, stop — do not delete;
that import needs its own fix first, outside this task's scope as
written.

- [ ] **Step 2: Delete the dead files**

```bash
git rm components/sidebar.tsx components/sidebar.test.tsx
```

- [ ] **Step 3: Fix the stale assertion in `lib/quote-pdf.test.ts`**

Change `expect(text).not.toContain("Nogh")` (in the test `"is headed by
the sending organization's own name, not the platform's"`) to
`expect(text).not.toContain("Simpledesk")` — same intent (the PDF must
show the tenant's name, not the platform's), updated for the current
platform name.

- [ ] **Step 4: Run the full suite**

Run: `npm test`
Expected: PASS

- [ ] **Step 5: Commit**

```bash
git add -u
git commit -m "chore: remove dead sidebar component and fix stale platform-name assertion"
```
