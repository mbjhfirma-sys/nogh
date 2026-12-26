# Mobile: Offline-First Capture (Phase I) Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Make the carpenter `(carpenter)` experience installable and
usable with intermittent connectivity: hour-logging, notes, and QA photo
uploads taken offline queue locally and sync automatically once online,
and a foreground GPS check-in pre-fills which project today's entry is
for — without reintroducing any running timer and without needing a
geocoding account.

**Architecture:** A PWA shell (`public/manifest.json` + a service worker
registered from a small client component) layered onto the existing
`(carpenter)` routes with no change to their server-rendering; a generic
IndexedDB outbox (`lib/offline-queue.ts`) that queues a call to an
existing server action and replays it unchanged once online, used by
three call sites (`saveMyDayEntriesAction`, `addNoteAction`,
`uploadPhotoAction`); two new nullable columns on `customerAddresses`;
a `useGeolocationCheckIn` hook on Hjem only.

**Tech Stack:** Next.js 15 (App Router) Service Worker + Web App Manifest
(no new npm dependency needed — a hand-written service worker is enough
for this scope), `idb` (a small, well-known IndexedDB wrapper — add as a
dependency; check `package.json` first in case it's already present),
Vitest + `fake-indexeddb` for testing the offline queue.

**Spec:** `docs/superpowers/specs/2026-12-26-mobile-offline-capture-design.md`

## Global Constraints

- No running timer/clock session is reintroduced anywhere, in any form —
  every queued or replayed action is still a batch/retrospective write
  through an existing, unchanged server action.
- GPS check-in only ever offers a match against a `customerAddresses` row
  that has both `latitude` and `longitude` set (owner-entered) — never a
  geocoded guess from the free-text address.
- The offline queue replays each action through its *existing* server
  action, never a new parallel "sync" endpoint — so every authorization
  check already in that action applies identically to a replayed call.
- Service-worker/offline behavior degrades gracefully: a browser with no
  Background Sync support (Safari/iOS) still queues in IndexedDB and
  drains on the next `online` event while the app is open; it must never
  throw or appear broken for lacking that API.
- All user-facing copy is Danish. Code, comments, identifiers stay
  English.
- This plan touches `(carpenter)` routes/components only — no owner-side
  behavior changes except the two new address fields and their form
  inputs (Task 2).

## Review Focus

- Logging today's hours while offline, then returning online, must
  result in exactly the same `time_entries` rows `saveMyDayEntries`
  would have written if called live — never a duplicate pair from one
  queued-then-replayed call.
- Queuing two offline saves for the *same day* (e.g. the carpenter edits
  their draft twice while offline, each tap queuing a save) and then
  coming online must replay both in the order they were queued, with the
  later one's whole-day replace winning — matching `saveMyDayEntries`'s
  already-existing same-day replace behavior, never replaying them out
  of order.
- A queued photo upload must survive a page reload while still offline
  (the Blob itself persists in IndexedDB, not just an in-memory queue
  that a reload would lose).
- The GPS check-in prompt must never appear for a project whose address
  has no `latitude`/`longitude` set, and must never appear for a project
  the carpenter isn't assigned to, even if they happen to be standing at
  its address.
- A replayed action the server rejects (e.g. the carpenter's assignment
  to that project was removed while they were offline) must surface as a
  visible, dismissible sync error — never retried silently forever, and
  never silently dropped with no trace.

---

## Task 1: PWA shell — manifest and service worker

**Files:**
- Create: `public/manifest.json`
- Create: `public/sw.js`
- Create: `components/pwa/service-worker-registration.tsx`
- Create: `components/pwa/install-prompt.tsx`
- Create: `components/pwa/install-prompt.test.tsx`
- Modify: `app/(carpenter)/layout.tsx` (mount
  `ServiceWorkerRegistration`/`InstallPrompt`)
- Modify: `app/layout.tsx` (add the `<link rel="manifest">` tag)

**Interfaces:**
- Produces: `ServiceWorkerRegistration` (client component, registers
  `/sw.js` in a `useEffect`, no-ops if `navigator.serviceWorker` is
  undefined); `InstallPrompt` (client component, listens for
  `beforeinstallprompt`, shows a dismissible banner, stores
  "dismissed"/"installed" in `localStorage` so it never reappears once
  either happens; no-ops entirely if the event never fires, e.g. already
  installed or an unsupported browser).

- [ ] **Step 1: Write failing tests for `InstallPrompt`**

```typescript
it("shows the install banner when beforeinstallprompt fires", () => { ... });
it("does not render if already dismissed this browser (localStorage flag set)", () => { ... });
it("sets the dismissed flag and hides when the user dismisses it", () => { ... });
```

- [ ] **Step 2: Run tests, verify they fail**

- [ ] **Step 3: Implement `InstallPrompt`**

- [ ] **Step 4: Run tests, verify they pass**

- [ ] **Step 5: Write `manifest.json`** (`name`/`short_name`: the
  organization-neutral product name already used in `app/layout.tsx`'s
  metadata — read that file first and match it exactly; `display:
  "standalone"`; `start_url: "/hjem"`; icons — reuse whatever app icon
  asset already exists under `public/`, check first rather than
  generating a new one)

- [ ] **Step 6: Write `public/sw.js`**: a minimal service worker whose
  only job in this task is to exist and activate (`install`/`activate`
  listeners calling `self.skipWaiting()`/`clients.claim()`) — Task 3
  extends it with the actual offline-queue sync listener. No caching
  strategy in this task (YAGNI until Task 3 needs it for the queue).

- [ ] **Step 7: Implement `ServiceWorkerRegistration`**, mount both new
  components in `app/(carpenter)/layout.tsx`, add the manifest link tag

- [ ] **Step 8: Run full test suite, verify green; `npx tsc --noEmit`
  clean**

- [ ] **Step 9: Commit**

```bash
git add public/manifest.json public/sw.js components/pwa/ "app/(carpenter)/layout.tsx" app/layout.tsx
git commit -m "feat: add PWA manifest, service worker shell, and install prompt"
```

---

## Task 2: Owner-entered address coordinates

**Files:**
- Modify: `db/schema.ts` (`customerAddresses` gains `latitude`/`longitude`)
- Modify: `lib/data/customers.ts`
- Modify: `lib/data/customers.test.ts`
- Modify: `app/(owner)/kunder/actions.ts`
- Modify: `components/customers/address-list.tsx`

**Interfaces:**
- Produces: `latitude`/`longitude` on the `Address` type (both `real`,
  nullable); `addAddress`/`updateAddress` (both already exist in
  `lib/data/customers.ts` per `CLAUDE.md`'s session-first convention —
  read their current signatures first) accept optional `latitude`/
  `longitude` in their `data` parameter, same shape as the existing
  `isBilling`/`ean` optional fields.

- [ ] **Step 1: Write failing tests**

```typescript
it("saves latitude/longitude on a new address when provided", async () => { ... });
it("leaves latitude/longitude null when not provided", async () => { ... });
it("updates an existing address's coordinates", async () => { ... });
```

- [ ] **Step 2: Run tests, verify they fail**

- [ ] **Step 3: Add the two columns to `customerAddresses`**

```typescript
latitude: real("latitude"),
longitude: real("longitude"),
```

- [ ] **Step 4: Update `addAddress`/`updateAddress`**

- [ ] **Step 5: Run tests, verify they pass**

- [ ] **Step 6: `npm run db:generate` + review + `npm run db:migrate`**
  (confirm DB host first)

- [ ] **Step 7: Add two optional number inputs ("Breddegrad"/"Længdegrad")
  to the address form in `address-list.tsx`**, with a one-line hint
  ("Indsæt koordinater fra f.eks. Google Maps for at aktivere
  GPS-tjek-ind") — read the file first to match its existing form-field
  style exactly.

- [ ] **Step 8: Run full test suite, verify green**

- [ ] **Step 9: Commit**

```bash
git add db/schema.ts lib/data/customers.ts lib/data/customers.test.ts "app/(owner)/kunder/actions.ts" components/customers/address-list.tsx drizzle/
git commit -m "feat: add owner-entered address coordinates for GPS check-in"
```

---

## Task 3: Offline queue infrastructure, wired to hour-logging

**Files:**
- Create: `lib/offline-queue.ts`
- Create: `lib/offline-queue.test.ts`
- Modify: `public/sw.js`
- Modify: `app/(carpenter)/hjem/*` client component that calls
  `saveMyDayEntriesAction` (read it first to find the exact call site)

**Interfaces:**
- Produces: `queueAction(type: string, payload: unknown): Promise<string>`
  (stores `{ id: uuid, type, payload, queuedAt }` in an IndexedDB object
  store named `offline-queue`, via the `idb` package; returns the
  queued-entry id); `drainQueue(handlers: Record<string, (payload:
  unknown) => Promise<void>>): Promise<{ succeeded: string[]; failed: {
  id: string; error: string }[] }>` (reads every queued entry in
  insertion order, calls the matching handler, deletes a succeeded
  entry, leaves a failed one queued and reports it rather than retrying
  in a loop); `getQueueLength(): Promise<number>` (for the sync-status
  badge, Task 6); `callOrQueue<T>(type: string, payload: T, liveCall: (p:
  T) => Promise<void>): Promise<void>` (the single call site helper: if
  `navigator.onLine`, calls `liveCall` directly and never touches the
  queue; if offline, calls `queueAction` instead — this is what Hjem's
  component calls instead of calling `saveMyDayEntriesAction` directly).

- [ ] **Step 1: Write failing tests** (using `fake-indexeddb` — add as a
  dev dependency if not already present)

```typescript
it("queues an action and returns its id", async () => { ... });
it("drains the queue in insertion order, calling the matching handler for each", async () => { ... });
it("removes a succeeded entry from the queue", async () => { ... });
it("leaves a failed entry queued and reports it, without retrying automatically", async () => { ... });
it("callOrQueue calls liveCall directly when navigator.onLine is true, never queuing", async () => { ... });
it("callOrQueue queues instead of calling liveCall when navigator.onLine is false", async () => { ... });
```

- [ ] **Step 2: Run tests, verify they fail**

- [ ] **Step 3: Implement `lib/offline-queue.ts`**

- [ ] **Step 4: Run tests, verify they pass**

- [ ] **Step 5: Wire Hjem's save-entries call site through
  `callOrQueue("saveMyDayEntries", { items, date },
  (p) => saveMyDayEntriesAction(p.items, p.date))`**, and add a `window`
  `online` event listener (in the same component or a small shared hook)
  that calls `drainQueue` with a handler map resolving `"saveMyDayEntries"`
  back to `saveMyDayEntriesAction` the moment connectivity returns.

- [ ] **Step 6: Extend `public/sw.js`** with a `sync` event listener
  (Background Sync API) that also triggers a drain where the browser
  supports it — guarded so its absence (Safari/iOS) is a silent no-op,
  never a thrown error, per Global Constraints' graceful-degradation
  rule.

- [ ] **Step 7: Run full test suite, verify green; `npx tsc --noEmit`
  clean**

- [ ] **Step 8: Commit**

```bash
git add lib/offline-queue.ts lib/offline-queue.test.ts public/sw.js "app/(carpenter)/hjem/" package.json package-lock.json
git commit -m "feat: add offline queue infrastructure, wired to hour-logging"
```

---

## Task 4: Offline queue for notes and photo uploads

**Files:**
- Modify: the client component(s) calling `addNoteAction` under
  `app/(carpenter)/mine-projekter/[id]/noter/` (read first)
- Modify: the client component(s) calling `uploadPhotoAction` under
  `app/(carpenter)/mine-projekter/[id]/kvalitetssikring/` (read first)
- Modify: `lib/offline-queue.ts`
- Modify: `lib/offline-queue.test.ts`

**Interfaces:**
- Consumes: `callOrQueue`/`queueAction`/`drainQueue` (Task 3).
- Produces: nothing new exported — this task is wiring the two
  remaining call sites through the same queue, plus one addition:
  `queueAction`'s payload type for the photo case stores the raw `File`/
  `Blob` directly (IndexedDB natively supports storing Blobs — no
  base64 encoding needed) alongside `projectId`, and the photo handler
  passed to `drainQueue` reconstructs a `FormData` from the stored Blob
  before calling `uploadPhotoAction(projectId, formData)`.

- [ ] **Step 1: Write failing tests**

```typescript
it("queues a note action offline and replays it through addNoteAction once online", async () => { ... });
it("queues a photo upload offline, storing the Blob, and replays it as a reconstructed FormData once online", async () => { ... });
it("a queued photo survives being read back from IndexedDB as the same Blob (not corrupted by serialization)", async () => { ... });
```

- [ ] **Step 2: Run tests, verify they fail**

- [ ] **Step 3: Wire both call sites through `callOrQueue`, and extend the
  `online`-event drain handler map with `"addNote"`/`"uploadPhoto"`**

- [ ] **Step 4: Run tests, verify they pass**

- [ ] **Step 5: Run full test suite, verify green**

- [ ] **Step 6: Commit**

```bash
git add lib/offline-queue.ts lib/offline-queue.test.ts "app/(carpenter)/mine-projekter/"
git commit -m "feat: queue notes and photo uploads offline"
```

---

## Task 5: GPS-triggered arrival check-in

**Files:**
- Create: `lib/geolocation-checkin.ts`
- Create: `lib/geolocation-checkin.test.ts`
- Create: `components/carpenter/arrival-checkin-toast.tsx`
- Create: `components/carpenter/arrival-checkin-toast.test.tsx`
- Modify: `app/(carpenter)/hjem/page.tsx` (pass the carpenter's assigned
  projects' addresses-with-coordinates down to the new component)

**Interfaces:**
- Produces: `distanceMeters(a: { lat: number; lng: number }, b: { lat:
  number; lng: number }): number` (haversine formula — a pure function,
  easy to unit-test with known coordinate pairs and expected distances);
  `findArrivalMatch(position: { lat: number; lng: number }, candidates: {
  projectId: number; projectName: string; lat: number; lng: number }[]):
  { projectId: number; projectName: string } | null` (returns the
  nearest candidate within a fixed 150-meter radius, or `null` — a fixed
  constant, not configurable in this phase, matching this project's
  established YAGNI stance on new settings); `ArrivalCheckinToast`
  (client component: calls `navigator.geolocation.watchPosition` if the
  API exists and permission is already granted or grantable, matches via
  `findArrivalMatch`, shows a dismissible toast offering to pre-fill
  today's draft entry for that project; no-ops entirely, with no error
  shown, if geolocation is unavailable or permission is denied — this is
  an optional convenience, never a blocking requirement).

- [ ] **Step 1: Write failing tests for `distanceMeters`/`findArrivalMatch`**

```typescript
it("computes a known distance between two coordinate pairs within 1 meter of the expected haversine result", () => { ... });
it("returns the nearest candidate within 150 meters", () => { ... });
it("returns null when no candidate is within 150 meters", () => { ... });
it("returns null when candidates is empty", () => { ... });
```

- [ ] **Step 2: Run tests, verify they fail**

- [ ] **Step 3: Implement both functions**

- [ ] **Step 4: Run tests, verify they pass**

- [ ] **Step 5: Write failing tests for `ArrivalCheckinToast`** (mock
  `navigator.geolocation.watchPosition`; assert the toast renders on a
  match and not otherwise; assert dismissing it hides it without calling
  `watchPosition` again for the same match)

- [ ] **Step 6: Run tests, verify they fail**

- [ ] **Step 7: Implement `ArrivalCheckinToast`**

- [ ] **Step 8: Run tests, verify they pass**

- [ ] **Step 9: Wire it into `app/(carpenter)/hjem/page.tsx`**, passing
  only assigned projects whose `customerAddresses` row has both
  coordinates set (filter server-side before passing to the client
  component, never leak every project's data to the client to filter
  there).

- [ ] **Step 10: Run full test suite, verify green; `npx tsc --noEmit`
  clean**

- [ ] **Step 11: Commit**

```bash
git add lib/geolocation-checkin.ts lib/geolocation-checkin.test.ts components/carpenter/arrival-checkin-toast.tsx components/carpenter/arrival-checkin-toast.test.tsx "app/(carpenter)/hjem/page.tsx"
git commit -m "feat: add GPS-triggered arrival check-in on Hjem"
```

---

## Task 6: Sync-status UI

**Files:**
- Create: `components/pwa/sync-status-badge.tsx`
- Create: `components/pwa/sync-status-badge.test.tsx`
- Modify: `app/(carpenter)/layout.tsx` (mount the badge in the header)

**Interfaces:**
- Consumes: `getQueueLength` (Task 3).
- Produces: `SyncStatusBadge` (client component: polls `getQueueLength`
  on an interval and on the `online`/`offline` window events, showing
  "Offline" when `!navigator.onLine`, "Afventer synkronisering (N)" when
  online with `N > 0` queued, nothing when online with an empty queue).

- [ ] **Step 1: Write failing tests**

```typescript
it("shows Offline when navigator.onLine is false", () => { ... });
it("shows a pending count when online with a non-empty queue", () => { ... });
it("renders nothing when online with an empty queue", () => { ... });
```

- [ ] **Step 2: Run tests, verify they fail**

- [ ] **Step 3: Implement `SyncStatusBadge`**

- [ ] **Step 4: Run tests, verify they pass**

- [ ] **Step 5: Mount it in `app/(carpenter)/layout.tsx`'s header**

- [ ] **Step 6: Run full test suite, verify green; `npx tsc --noEmit`
  clean**

- [ ] **Step 7: Commit**

```bash
git add components/pwa/sync-status-badge.tsx components/pwa/sync-status-badge.test.tsx "app/(carpenter)/layout.tsx"
git commit -m "feat: add offline sync-status badge to the carpenter header"
```
