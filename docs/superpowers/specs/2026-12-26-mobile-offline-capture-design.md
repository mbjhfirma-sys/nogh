# Mobile: Offline-First Capture — Design

**Phase I of the platform feature roadmap**
(`docs/superpowers/specs/2026-12-26-platform-feature-roadmap-design.md`)
**Depends on:** nothing unfinished — the roadmap's own framing is confirmed
by reading the live code (below).

## Current state (confirmed by reading the live code)

No PWA infrastructure exists at all: no `manifest.json`, no service
worker, no `workbox`/offline dependency anywhere in the repo. No
`navigator.geolocation` call exists anywhere. Neither `projects` nor
`customerAddresses` has a latitude/longitude column. The carpenter mobile
experience itself (Phase 3) is real and responsive but is an ordinary
server-rendered web app with no offline capability.

Two things the roadmap names for this phase turn out to be **already
built**, found by reading `lib/realtime.ts` and both layouts:
`notifyChange()` fires a Pusher broadcast on every mutation (including
`saveMyDayEntries`), and `<LiveUpdates>` is already mounted in **both**
`app/(carpenter)/layout.tsx` and `app/(owner)/layout.tsx`. A carpenter
saving today's hours on their phone already makes an open desktop Timer
view refresh live, with zero new code. This phase's real incremental work
is offline capture and GPS check-in only — not a new live-sync mechanism.

## Decision: installable PWA, not a native app

The roadmap leaves "native or installable PWA" open, to decide at
brainstorm time. **Ruling: PWA.** A native app means two new codebases
(iOS/Android), their own build toolchains, and app-store distribution —
none of which this session can responsibly scope, build, or verify.
A PWA reuses this exact Next.js/Vercel stack, needs no new deployment
pipeline, and every capability this phase actually needs — offline
storage, background sync, push notifications, geolocation — is a
standard browser Web API, not something only a native app can do.
Cost if wrong: redoing the mobile shell as a native wrapper later is a
real cost, but nothing in this phase's own data model or server actions
is PWA-specific, so a future native client would consume the same
`lib/data` functions unchanged.

## Scope correction: "shared live-timer state" conflicts with a deliberate prior decision

The roadmap names "a shared live-timer state between phone and desktop."
Reading `docs/superpowers/specs/2026-09-22-carpenter-time-registration-redesign-design.md`
(Phase 4, already shipped, approved via visual-companion mockups) shows
this is **not available to rebuild**: that redesign deliberately replaced
a running clock-in/pause/clock-out session with batch self-reported
entry specifically to remove the running timer — "No running timer, no
breaks to start/end" is its own stated goal, not an oversight. Reviving a
live timer here would silently undo an intentional, owner-approved
product decision.

**Ruling:** "shared live state between phone and desktop" is satisfied by
the already-working `notifyChange()`/`<LiveUpdates>` mechanism confirmed
above — no new code. This phase adds nothing that starts, pauses, or
tracks a running session. Flagged here, not silently dropped, since it's
one of the roadmap's own named items.

## Scope correction: GPS check-in needs coordinates no geocoding account can provide

Matching a carpenter's GPS position to "which project is this" needs a
project address as coordinates. No geocoding API key is configured
(same category of gap as `BLOB_READ_WRITE_TOKEN`/the inbound-email
address in Phase G) and this session cannot provision one. Rather than
drop GPS check-in, this design adds **optional, owner-entered**
`latitude`/`longitude` columns to `customerAddresses` (nullable — the
owner pastes coordinates from any map they're already using, e.g. a
long-press on Google Maps; most carpentry firms this size already know
their job sites' addresses well enough that this is a one-time, low-cost
manual step, not a blocker). GPS check-in only ever matches against an
address that has both set; one without them simply never offers a GPS
match, exactly as a project with no team assigned never shows in a
scheduling conflict check elsewhere in this codebase. Automatic
geocoding from the free-text address is named here as the deferred,
additive piece, not built now.

## Goals

- **Offline capture**: a carpenter can open Hjem, log today's hours
  (`saveMyDayEntries`), add a note, or take/attach a QA photo while
  offline; each action queues locally and syncs the moment connectivity
  returns, without the carpenter doing anything to trigger the sync.
- **GPS-triggered arrival check-in**: when the PWA is open and the
  carpenter's current position (via `navigator.geolocation`) is within a
  fixed radius of an assigned project's address that has coordinates set,
  show a one-tap "Jeg er ankommet til [project]" prompt that pre-fills
  today's draft entry for that project (still batch/retrospective — it
  only pre-selects which project, never starts a clock).
- **Installable**: a manifest + service worker so the carpenter can add
  the app to their home screen and it opens full-screen, app-like.

## Non-goals / anti-goals

- No native app, no app-store listing (see Decision above).
- No reintroduced running timer/clock session (see scope correction
  above) — ever, in any form, including a "silent" background one.
- No background geolocation while the PWA is fully closed. Neither iOS
  nor Android reliably grants a PWA (no native wrapper) continuous
  location access once it's not open — the check-in prompt only ever
  appears while a carpenter has Hjem open in the foreground. This is a
  real platform limitation, not an implementation gap to "fix" later
  without a native wrapper.
- No automatic address geocoding (see scope correction above).
- No offline access to data the carpenter hasn't already loaded this
  session (e.g. browsing a project never opened before, while offline,
  shows nothing new) — only the specific write actions listed under
  Goals get an offline queue. Read-only offline browsing of arbitrary
  pages is YAGNI until a real carpenter complaint shows it's needed.

## Browser-capability constraint: Background Sync API support

The Background Sync API (what lets a queued write retry automatically
even after the tab/app is closed and reopened later, without the
carpenter reopening it themselves at exactly the right moment) is
supported on Chromium-based browsers (Chrome/Edge on Android and desktop)
but **not on Safari/iOS** as of this writing. This design still queues
every offline write in IndexedDB regardless of browser; on a browser
without Background Sync, the queue simply drains the next time the app
is opened online (a `navigator.onLine` check + a listener on the
`online` event inside the already-open app), rather than silently in the
background. Flagged explicitly so "offline support" is never assumed to
mean "sync even if you never reopen the app" on an iPhone.

## Data model

- `customerAddresses` gains `latitude` (real, nullable) and `longitude`
  (real, nullable) — owner-entered, per the GPS scope correction.
- No new server-side table for the offline queue itself — it lives
  entirely client-side (IndexedDB), since a queued-but-not-yet-synced
  action has, by definition, not reached the server yet. Each queued
  action is `{ id: string (uuid), type: "saveMyDayEntries" | "addNote" |
  "addPhoto", payload: <already-existing server-action's own input
  shape>, queuedAt: string }`, replayed through the exact same server
  action a connected client would call — no new "sync" endpoint, no
  duplicate validation logic to maintain.

## Sync and conflict handling

Every queued action replays through its existing server action
unchanged (`saveMyDayEntriesAction`, the note/photo actions already used
elsewhere), so every authorization check and validation rule already in
place applies identically whether the call came from a live tap or a
replayed queue entry. `saveMyDayEntries` already replaces a whole day's
entries atomically (per its existing design), so replaying a queued
save from this morning after replaying a queued save from this
afternoon for the *same day* is exactly the "last write wins, whole-day
replace" behavior that function already has online — no new conflict
logic needed. A queued action that the server rejects (e.g. a project
removed from the carpenter's assignments while they were offline) surfaces
as a dismissible error in the sync-status UI, same as any other failed
server action, never retried silently forever.

## UI

A sync-status indicator (small badge: "Synkroniseret" / "Afventer
synkronisering (N)" / "Offline") in the carpenter header, visible on
every `(carpenter)` page. The GPS check-in prompt is a dismissible toast
on Hjem only, appearing while the page has geolocation permission and a
match is found — never a modal that blocks the page. An "Installer app"
hint (using the `beforeinstallprompt` event where the browser fires it)
on first carpenter login, dismissible and never shown again once
dismissed or once already installed (`display-mode: standalone`
detection).

## Reused patterns

- Live sync: `lib/realtime.ts`'s existing `notifyChange()`/`<LiveUpdates>`
  — no changes needed, confirmed already wired to both layouts.
- Server actions: every offline-queued action replays the exact existing
  action (`saveMyDayEntriesAction` etc.) — no new validation surface.
- Missing-external-capability disclosure style: matches `CLAUDE.md`'s
  existing `BLOB_READ_WRITE_TOKEN` note and Phase G/H's own scope
  corrections.
