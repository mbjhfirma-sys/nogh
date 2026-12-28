# Mobile Offline Capture — Follow-ups Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:executing-plans
> to implement this plan task-by-task (inline, one context, one final
> reviewer) — not subagent-driven-development's per-task ceremony. Steps use
> checkbox (`- [ ]`) syntax for tracking.

**Goal:** Close the 3 items the mobile-offline-capture branch's final
whole-branch review found and explicitly parked as follow-up work rather than
fixing in that pass:

1. No retry/discard UI for a permanently-failed queued entry, plus a
   duplicate-photo re-upload bug on retry.
2. Notes have no offline-queue fallback when a save fails while
   `navigator.onLine` is (incorrectly) reporting true.
3. The service worker caches nothing, so a fully offline cold start can't
   open the app at all.

**Spec:** `docs/superpowers/specs/2026-12-26-mobile-offline-capture-design.md`
(original design — read for Goals/Non-goals this plan must stay consistent
with). No new design doc for this follow-up scope; the three design calls
below are documented inline as this plan's own decisions.

## Current-state findings (read before writing any code)

- `lib/offline-queue.ts` already has `queueAction`/`drainQueue`/
  `getQueueStatus` (`{ pending, failing }`, split by `attempts > 0`) and
  `callOrQueue`. `components/pwa/sync-status-badge.tsx` already renders three
  states (Offline / pending / failing) but is a plain, non-interactive
  `<span>` — clicking it does nothing, and there is no way to see *which*
  entry is stuck or act on it individually.
- `components/carpenter/offline-photo-gallery.tsx` queues a **whole
  multi-file batch** as one `QueuedUploadPhotoPayload { projectId, files:
  File[], note, tag }` entry. `uploadPhotoAction` uploads files in that
  payload sequentially; if file 3 of 3 throws, the whole action throws. A
  retry of that one queue entry (automatic on reconnect, or the new manual
  retry this plan adds) resubmits all 3 files again, duplicating files 1–2's
  `project_photos` rows.
- `components/carpenter/offline-note-list.tsx`'s `handleAdd` calls
  `addNoteAction` **directly, with no try/catch**, whenever
  `navigator.onLine` is true — only the explicit offline branch goes through
  `callOrQueue`. The shared `components/projects/note-list.tsx`'s
  `handleAdd` also has no catch around `onAdd`. So a save that fails while
  the browser *thinks* it's online (flaky job-site wifi) throws uncaught
  inside the `startTransition` callback: no toast, no queue, and the typed
  text is already gone (`setBody("")` ran before the await). Contrast with
  `components/carpenter/tally-card.tsx` (hours), which at least wraps its
  `callOrQueue` call in try/catch and shows an error toast on an online-but-
  failed save — still no queue fallback either, but no silent data loss.
  This plan's fix goes further than hours currently does for notes
  specifically, per the explicit ask; hours' own online-failure handling is
  out of scope (not one of the 3 parked items).
- `public/sw.js` only has `install`/`activate` (skip-waiting/claim) and a
  `sync` listener that asks open tabs to drain the IndexedDB queue — no
  `fetch` listener at all, so nothing is ever served from cache. Middleware
  (`middleware.ts`) already excludes `manifest.json`/`sw.js` from the auth
  redirect and excludes `_next/static`/`_next/image` from its matcher
  entirely (those requests never hit the auth check).

## Design decisions (this plan's architectural calls)

**1. Retry/discard granularity:** any queued entry with `attempts > 0` (the
exact set the badge already labels "Synkroniseringsfejl") gets a manual
Retry/Discard control — not a separate "permanently failed after N attempts"
threshold. The server gives no signal distinguishing "transient, will
succeed on retry" from "will never succeed" (e.g. a removed assignment vs. a
dropped connection look identical from here), so introducing an arbitrary
attempt-count cutoff would be guessing. Every failing entry is surfaced;
retrying one also happens to retry every other failing/pending entry
(`retryQueueEntry` below targets just the one the user clicked, not a full
`drainQueue`, which is a slightly larger primitive but correctly scoped).

**2. Note idempotency scheme:** a client-generated `crypto.randomUUID()`
`idempotencyKey`, sent alongside the note body, stored on `project_notes` as
a nullable `unique()` text column (same pattern as `accessToken`/
`publicFormKey` elsewhere in `db/schema.ts` — Postgres unique constraints
don't conflict on NULL, so ordinary non-idempotent inserts, e.g. the owner
side, are unaffected). `createProjectNote` inserts with
`onConflictDoNothing` targeting that column; if nothing was inserted (a
retry racing or replaying an already-succeeded key), it selects and returns
the existing row instead of erroring or duplicating.

**3. Service-worker caching strategy:** no Workbox, no build-time precache
manifest (this project's Next.js build output has content-hashed filenames
with no generated manifest to read from a hand-written static `sw.js`).
Instead, **runtime caching**:
  - Navigation requests (`request.mode === "navigate"`): network-first,
    caching each successful, non-redirected, same-origin response keyed by
    its URL into a `carpenter-shell-<version>` Cache Storage bucket; on
    network failure, serve the most recent cached response for that exact
    URL, or a precached static `/offline.html` if nothing was ever cached
    for it.
  - Other same-origin GET requests (`_next/static/*`, icons, manifest,
    fonts): stale-while-revalidate into a separate `static-assets-<version>`
    bucket.
  - Never intercept non-GET requests or cross-origin requests (Vercel Blob
    images, Pusher) — those always go straight to the network.
  - **Explicit scope call:** this caches *the already-rendered, already-
    authenticated HTML/RSC the browser previously received*, not a fresh
    SSR render — a cached `/hjem` response was only ever written to the
    cache after a real successful (non-redirected, i.e. not bounced to
    `/login`) fetch, so serving it back offline reveals nothing a live
    request wouldn't have, and performs no new authorization decision. The
    trade-off, stated plainly: offline data can be stale (last successful
    load, not live) until the next real online visit — acceptable, since the
    offline queue already covers writes, and the spec's own non-goals
    already rule out fresh offline browsing of never-loaded pages.
  - **Shared-device leak guard:** since the shell cache holds one carpenter's
    rendered pages, it must be cleared on the same user-switch detection
    `components/pwa/offline-sync.tsx` already has for the IndexedDB queue
    (`LAST_USER_ID_KEY`) — extended to also `postMessage` the active service
    worker to clear the shell cache, not just `clearQueue()`.
  - Applies to any route (not just `(carpenter)` paths) — simpler than
    duplicating `middleware.ts`'s prefix lists into a dependency-free static
    script, and caching an owner page's shell is a harmless side benefit,
    not a behavior change to any feature.

## Global Constraints

- No running timer/clock session anywhere, still (unchanged from the
  original plan — nothing here touches that).
- The offline queue keeps replaying every action through its existing,
  unchanged server action — no new parallel "sync" endpoint.
- All user-facing copy is Danish.
- No owner-side feature behavior changes (the SW's shell-caching is
  additive/passive and touches no owner-side component or action).

## Review Focus

- A queued multi-photo upload that partially succeeds, then is retried
  (manually or automatically), must never create a duplicate
  `project_photos` row for a photo that already uploaded successfully.
- Discarding a queued entry must remove exactly that entry and no other.
- A note saved while flaky-online-but-actually-failing must end up queued
  (never silently lost), and a retried/replayed queued note must never
  create two rows for one carpenter keystroke sequence.
- The SW must never serve a cached page across a user switch on a shared
  device, and must never intercept or cache a non-GET or cross-origin
  request.

---

## Task 1: Offline queue — per-entry retry/discard primitives

**Files:**
- Modify: `lib/offline-queue.ts`
- Modify: `lib/offline-queue.test.ts`

**Interfaces:**
- Produces: `listQueueEntries(): Promise<QueuedAction[]>` (every queued
  entry, for the new panel to render); `discardQueueEntry(id: string):
  Promise<void>` (deletes the one entry with that `id`, no-op if already
  gone); `retryQueueEntry(id: string, handlers: Record<string, (payload:
  unknown) => Promise<void>>): Promise<{ ok: true } | { ok: false; error:
  string }>` (finds the one entry, calls its handler, deletes it on success
  or persists an incremented `attempts` on failure — same per-entry
  semantics as `drainQueueOnce`, scoped to a single id instead of the whole
  store).

- [ ] **Step 1: Write failing tests**

```typescript
it("listQueueEntries returns every queued entry with its id, type, payload, attempts", async () => { ... });
it("discardQueueEntry removes exactly the matching entry, leaving others untouched", async () => { ... });
it("discardQueueEntry is a no-op when the id is not found", async () => { ... });
it("retryQueueEntry succeeds and removes the entry when its handler succeeds", async () => { ... });
it("retryQueueEntry leaves the entry queued with attempts incremented when its handler throws, and reports the error", async () => { ... });
it("retryQueueEntry only replays the targeted entry, not any other queued entry", async () => { ... });
```

- [ ] **Step 2: Run tests, verify they fail**
- [ ] **Step 3: Implement the three functions** (cursor-based scan by `id`,
  same pairing-safety reasoning `drainQueueOnce` already documents for why a
  cursor beats a separate `getAll`/`getAllKeys` pair)
- [ ] **Step 4: Run tests, verify they pass**
- [ ] **Step 5: Run full test suite, verify green; `npx tsc --noEmit` clean**
- [ ] **Step 6: Commit**

```bash
git add lib/offline-queue.ts lib/offline-queue.test.ts
git commit -m "feat: add per-entry retry/discard primitives to the offline queue"
```

---

## Task 2: Retry/discard UI on the sync-status badge

**Files:**
- Modify: `components/pwa/sync-status-badge.tsx`
- Modify: `components/pwa/sync-status-badge.test.tsx`

**Interfaces:**
- Consumes: `listQueueEntries`/`discardQueueEntry`/`retryQueueEntry` (Task
  1), `offlineQueueHandlers` (already exported from
  `components/pwa/offline-sync.tsx`), `useToast`.
- Produces: the badge becomes a `<button>` when `status.failing > 0`;
  clicking it toggles an open panel listing every entry with `attempts > 0`
  (Danish type label — "Timeregistrering" / "Note" / "Foto" — plus a relative
  timestamp via `lib/time.ts`'s `formatRelativeCopenhagen` and the attempt
  count), each with "Prøv igen" (retry) and "Slet" (discard) buttons. A
  successful retry shows a success toast and removes the row; a failed retry
  shows an error toast and leaves it with its incremented count; discard
  shows a toast and removes the row immediately. The pending-only state
  (no failing entries) stays a non-interactive badge, unchanged.

- [ ] **Step 1: Write failing tests**

```typescript
it("renders the failing badge as a clickable button, not a plain span", () => { ... });
it("opens a panel listing a failing entry's type label and attempt count when clicked", async () => { ... });
it("retrying a failing entry that now succeeds removes it from the panel and updates the count", async () => { ... });
it("retrying a failing entry that fails again leaves it listed with an incremented attempt count", async () => { ... });
it("discarding a failing entry removes it from the panel and the queue", async () => { ... });
it("does not render the panel toggle when there are no failing entries (pending-only state)", () => { ... });
```

- [ ] **Step 2: Run tests, verify they fail**
- [ ] **Step 3: Implement the panel inside `sync-status-badge.tsx`**
- [ ] **Step 4: Run tests, verify they pass**
- [ ] **Step 5: Run full test suite, verify green; `npx tsc --noEmit` clean**
- [ ] **Step 6: Commit**

```bash
git add components/pwa/sync-status-badge.tsx components/pwa/sync-status-badge.test.tsx
git commit -m "feat: add manual retry/discard UI for failed offline-queue entries"
```

---

## Task 3: Stop the duplicate-photo re-upload on retry

**Files:**
- Modify: `components/carpenter/offline-photo-gallery.tsx`
- Modify: `components/pwa/offline-sync.tsx`
- Create: `components/carpenter/offline-photo-gallery.test.tsx`

**Interfaces:**
- Changes `QueuedUploadPhotoPayload` from `{ projectId, files: File[], note,
  tag }` to `{ projectId, file: File, note, tag }` — one queue entry per
  photo when offline, so a per-entry retry (Task 1/2, or the automatic
  reconnect drain) only ever resubmits the one file that entry holds.
  `buildPhotoFormData` keeps its existing `{ files: File[] }`-shaped
  parameter (used to build a combined multi-file FormData for the live
  online path, and reused with a single-element array when replaying one
  queued entry) — only the queued payload shape changes, not that helper.
  `handleUpload` branches explicitly: online → one combined
  `uploadPhotoAction` call with every selected file (unchanged batch
  behavior); offline → one `queueAction("uploadPhoto", { projectId, file,
  note, tag })` per file.

- [ ] **Step 1: Write failing tests**

```typescript
it("uploads all selected files in one combined call when online", async () => { ... });
it("queues one entry per file when offline, not one entry for the whole batch", async () => { ... });
it("a queued multi-photo batch's entries can each be retried independently, so retrying one failed file never resubmits a sibling that already succeeded and was removed", async () => { ... });
```

- [ ] **Step 2: Run tests, verify they fail**
- [ ] **Step 3: Implement the payload/handler change** in both
  `offline-photo-gallery.tsx` (producer) and `offline-sync.tsx`'s
  `uploadPhoto` handler (consumer, reconstructs `FormData` from the single
  `file`)
- [ ] **Step 4: Run tests, verify they pass**
- [ ] **Step 5: Run full test suite, verify green; `npx tsc --noEmit` clean**
- [ ] **Step 6: Commit**

```bash
git add components/carpenter/offline-photo-gallery.tsx components/carpenter/offline-photo-gallery.test.tsx components/pwa/offline-sync.tsx
git commit -m "fix: queue one offline-photo entry per file to stop duplicate re-uploads on retry"
```

---

## Task 4: Note idempotency key (schema + data layer)

**Files:**
- Modify: `db/schema.ts` (`projectNotes` gains `idempotencyKey`)
- Modify: `lib/data/notes.ts`
- Modify: `lib/data/notes.test.ts`
- Modify: `app/(carpenter)/mine-projekter/[id]/noter/actions.ts`

**Interfaces:**
- `createProjectNote(session, projectId, body, idempotencyKey?: string)` —
  when `idempotencyKey` is given, inserts with `onConflictDoNothing`
  targeting the new unique column; if the insert returned nothing (the key
  already exists), selects and returns that existing row instead of
  inserting a duplicate or throwing.
- `addNoteAction(projectId, body, idempotencyKey?: string)` forwards the
  optional key through unchanged — the owner-side noter actions file calls
  `createProjectNote` with no key (existing behavior, untouched).

- [ ] **Step 1: Write failing tests**

```typescript
it("a fresh idempotencyKey inserts a new note as usual", async () => { ... });
it("replaying the same idempotencyKey returns the original note instead of creating a second one", async () => { ... });
it("omitting idempotencyKey still inserts normally (existing behavior unaffected)", async () => { ... });
it("two different idempotencyKeys on the same project both insert, independently", async () => { ... });
```

- [ ] **Step 2: Run tests, verify they fail**
- [ ] **Step 3: Add the column**

```typescript
idempotencyKey: text("idempotency_key").unique(),
```

- [ ] **Step 4: Update `createProjectNote`/`addNoteAction`**
- [ ] **Step 5: Run tests, verify they pass**
- [ ] **Step 6: `npm run db:generate` + review the generated SQL + confirm
  `DATABASE_URL`'s host is `ep-summer-credit-bol7ki8h-pooler...` + `npm run
  db:migrate`**
- [ ] **Step 7: Run full test suite, verify green**
- [ ] **Step 8: Commit**

```bash
git add db/schema.ts lib/data/notes.ts lib/data/notes.test.ts "app/(carpenter)/mine-projekter/[id]/noter/actions.ts" drizzle/
git commit -m "feat: add an idempotency key to project notes"
```

---

## Task 5: Route carpenter note saves through the offline-queue fallback

**Files:**
- Modify: `components/carpenter/offline-note-list.tsx`
- Modify: `components/pwa/offline-sync.tsx`
- Create: `components/carpenter/offline-note-list.test.tsx`

**Interfaces:**
- Consumes: `callOrQueue` (existing), the new `idempotencyKey` parameter
  (Task 4).
- `OfflineNoteList.handleAdd` generates one `crypto.randomUUID()`
  `idempotencyKey` per submission attempt (not per retry — the same key is
  reused if this exact call later gets queued and replayed, which is the
  whole point). It tries the live call directly when online; **on failure,
  it now falls back to queueing** (matching the explicit ask — stronger than
  `tally-card.tsx`'s current online-failure handling, which only toasts) via
  `callOrQueue`'s offline path reused directly (not the live branch, since
  the live attempt already ran and failed) — i.e. `queueAction("addNote",
  { projectId, body, idempotencyKey })` on any live-call failure, or
  immediately when `navigator.onLine` is already false.
- `offline-sync.tsx`'s `addNote` handler forwards `idempotencyKey` from the
  payload to `addNoteAction`.

- [ ] **Step 1: Write failing tests**

```typescript
it("returns the server note directly on a successful live save while online", async () => { ... });
it("falls back to queuing when the live save throws while navigator.onLine is true, instead of letting the error propagate", async () => { ... });
it("queues directly, without attempting a live call, when navigator.onLine is false", async () => { ... });
it("reuses the same idempotencyKey for the queued fallback as the failed live attempt used", async () => { ... });
```

- [ ] **Step 2: Run tests, verify they fail**
- [ ] **Step 3: Implement the catch-and-queue fallback**
- [ ] **Step 4: Run tests, verify they pass**
- [ ] **Step 5: Run full test suite, verify green; `npx tsc --noEmit` clean**
- [ ] **Step 6: Commit**

```bash
git add components/carpenter/offline-note-list.tsx components/carpenter/offline-note-list.test.tsx components/pwa/offline-sync.tsx
git commit -m "fix: queue a carpenter note save that fails while reportedly online instead of losing it"
```

---

## Task 6: Service worker runtime caching for offline cold start

**Files:**
- Modify: `public/sw.js`
- Create: `public/offline.html`
- Modify: `components/pwa/offline-sync.tsx` (clear the shell cache on user
  switch, alongside the existing `clearQueue()`)

**Interfaces:**
- `public/sw.js` gains a `fetch` listener: network-first-with-cache-fallback
  for navigations (caching into `carpenter-shell-<version>`,
  non-redirected/`ok` responses only), stale-while-revalidate for other
  same-origin GET requests (into `static-assets-<version>`); never
  intercepts non-GET or cross-origin requests. `install` precaches
  `/offline.html`. `activate` deletes any cache name not matching the
  current version (cache-busting on SW update). A `message` listener handles
  `{ type: "clear-shell-cache" }` by deleting the shell cache bucket
  (alongside the pre-existing `sync` listener, untouched).
- `offline-sync.tsx`'s user-switch detection additionally does
  `navigator.serviceWorker?.controller?.postMessage({ type:
  "clear-shell-cache" })`.

- [ ] **Step 1: Write `public/offline.html`** — static, no build step, no JS
  dependency: Danish copy explaining the app is offline and this page hasn't
  been loaded before, with a "Prøv igen" button (`location.reload()`).
- [ ] **Step 2: Implement the `fetch`/updated `install`/`activate`/`message`
  listeners in `public/sw.js`**
- [ ] **Step 3: Update `offline-sync.tsx`'s user-switch branch**
- [ ] **Step 4: Manual verification** (no automated test — this project has
  no precedent for unit-testing `sw.js`'s raw `ServiceWorkerGlobalScope`
  script, per Task 1 of the original plan also leaving it untested): in a
  real browser, load `/hjem`, go offline (devtools Network throttling), hard
  reload — confirm the cached page renders instead of the browser's own
  offline error page. Load a never-visited carpenter route while offline —
  confirm `/offline.html` renders instead of an error page.
- [ ] **Step 5: Run full test suite, verify green (no regression in
  existing PWA tests)**
- [ ] **Step 6: Commit**

```bash
git add public/sw.js public/offline.html components/pwa/offline-sync.tsx
git commit -m "feat: cache the carpenter app shell so Hjem can open from a fully offline cold start"
```

---

## Final review and merge

- [ ] Whole-branch review (most capable available model) — one consolidated
  fix pass for genuine Critical/Important findings, no open-ended rounds.
- [ ] Full test suite green; `npx tsc --noEmit` clean; `npm run lint` clean.
- [ ] Merge locally into `main` (`superpowers:finishing-a-development-branch`
  Option 1) — verify tests on the merged result, clean up the worktree.
- [ ] Never push, never open a PR.
