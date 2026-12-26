# Per-Tenant Branding (De-Brand the Post-Login UI) — Design

## Intent and why

Checked directly against the running code (not the original roadmap sketch,
which pre-dates several since-built features): `organizations.logoUrl` has
existed since Phase 1, is editable today on the owner's Indstillinger page
(`components/settings/company-settings-form.tsx`), and is saved to the DB —
but nothing in the app ever reads it back. Every post-login surface
(`components/sidebar-v2.tsx`, `components/carpenter-sidebar.tsx`,
`components/welcome-dialog.tsx`, `components/login-loader.tsx`) instead
hardcodes a company name and/or a static `/logo.svg` file. Until just now
that static file was literally Normann & Hansen's own real wordmark (their
actual company name baked into the generic platform asset) — already
replaced with a generic Simpledesk mark as an immediate correctness fix, but
the deeper problem stands: a second tenant signing up today would see
"Simpledesk" (or worse, another company's name) in their own sidebar
forever, with a working settings field that does nothing.

This phase wires those surfaces to the logged-in user's own organization,
closing that gap.

## Goals

- `sidebar-v2.tsx`, `carpenter-sidebar.tsx`, `welcome-dialog.tsx`, and
  `login-loader.tsx` each show the current session's own organization name
  and, if set, its `logoUrl` — falling back to the generic Simpledesk mark
  and name when an organization hasn't uploaded one.
- One shared, cheap way to fetch "my organization's branding" from a
  session — not four separate ad-hoc queries copy-pasted across these
  files.
- Dead code removed: `components/sidebar.tsx` (confirmed unused —
  `sidebar-v2.tsx` replaced it; grepping the whole tree for an import of
  `@/components/sidebar` outside `sidebar-v2` returns nothing) and its test
  file `components/sidebar.test.tsx`.

## Non-goals / anti-goals

- Not responsible for the **pre-login** `/login` page's own branding —
  showing a tenant's name/logo before they've authenticated depends on
  subdomain resolution (the tenant-resolution phase), which is a separate,
  independent piece of work. This phase only touches surfaces that render
  after a session exists.
- No new logo *upload* UI — `logoUrl` is already a plain URL field on
  Indstillinger; this phase only makes reading it actually do something.
  (Whether logo upload should later move to a real file-upload widget
  using the existing Vercel Blob integration, the way Kvalitetssikring
  photos work, is a reasonable future idea but a different piece of work.)
- No change to `organizations.name`/`logoUrl`'s existing shape or the
  settings form that edits them.

## Constraints

- Must not touch `/Users/magnus1970/Nogh` (Normann & Hansen's live
  repo/DB).
- All user-facing copy stays Danish.
- No change to any existing `lib/data` authorization shape — this adds one
  new read, not new mutations.
- `components/carpenter-sidebar.tsx`'s and `components/sidebar-v2.tsx`'s
  existing prop contracts stay intact for every other caller; branding is
  additive (new optional-with-fallback data), never a breaking prop
  rename.
- `logoUrl` may be empty/null (most organizations, including every
  freshly-provisioned one via the tenant-resolution phase's script, won't
  have one) — every surface's fallback path (generic mark + "Simpledesk")
  must look intentional, not like a broken image.

## Approach

Add one small `lib/data` read — `getOrganizationBranding(session)` in
`lib/data/settings.ts` (alongside the existing `getCompanySettings` /
`getWeeklyHoursTarget` pattern in that same file) — returning
`{ name: string; logoUrl: string | null }`, no `requireOwner` (branding is
read by every role, the same non-sensitive-shared-constant reasoning
`getWeeklyHoursTarget` already uses in that file). The four UI surfaces
each call it from their nearest Server Component ancestor and receive the
result as props, matching how this codebase already threads session-derived
data down to client components (e.g. `OwnerShell`, `TeamManagementPanel`).

Logo rendering: a small shared `<OrgLogo>` presentational component
(new, `components/org-logo.tsx`) takes `{ name, logoUrl }` and renders
either `<img src={logoUrl} alt={name}>` or the existing `LogoMark` +
generic "Simpledesk" wordmark from `components/marketing/brand.tsx` (reused
here, not duplicated — it's already exported and has no marketing-specific
dependency). This is the one piece of shared logic that keeps the fallback
behavior identical across all four call sites instead of four copies of an
`if (logoUrl) ... else ...`.

## What's left to the builder

- Exact prop-threading path from each page's Server Component down to
  `sidebar-v2.tsx` / `carpenter-sidebar.tsx` / `welcome-dialog.tsx` /
  `login-loader.tsx` — read each file's current call site(s) first; some
  may already receive a `session`-shaped prop one level up that just needs
  one more field added, others may not.
- `login-loader.tsx` is a client component with no server-side data
  fetching of its own today — whether its parent already has a server
  boundary to source branding from, or needs one added, is a one-file
  read away from being obvious.
- Whether `lib/quote-pdf.test.ts`'s existing
  `expect(text).not.toContain("Nogh")` assertion (now stale — it predates
  this rename and was never about this phase's scope) should be updated to
  assert against "Simpledesk" instead, while in the area; not load-bearing
  either way.
- Exact fallback image sizing/aspect-ratio handling for an uploaded
  `logoUrl` of arbitrary dimensions (the four call sites currently use
  fixed heights like `h-7`, `h-10 lg:h-14` for the static asset) — pick
  whatever keeps today's layout stable for the no-logo fallback case,
  since that is the common case for a while.
