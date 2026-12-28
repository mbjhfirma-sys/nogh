import { openDB, type DBSchema, type IDBPDatabase } from "idb";
import { generateId } from "./uuid";

const DB_NAME = "offline-queue";
const STORE_NAME = "offline-queue";
const DB_VERSION = 1;
// Matches the tag public/sw.js's "sync" listener checks for - keep these in sync.
const SYNC_TAG = "sync-offline-queue";

// Background Sync (https://w3c.github.io/ServiceWorker/#sync-manager) isn't
// part of TypeScript's lib.dom.d.ts (Safari/Firefox never shipped it), so
// it needs the same local ambient-type treatment components/pwa/install-prompt.tsx
// gives BeforeInstallPromptEvent for the same reason.
interface SyncManager {
  register(tag: string): Promise<void>;
}
interface ServiceWorkerRegistrationWithSync extends ServiceWorkerRegistration {
  sync: SyncManager;
}

export interface QueuedAction {
  id: string;
  type: string;
  payload: unknown;
  queuedAt: number;
  // 0 until the first failed drain attempt; incremented (never reset) each
  // time a handler call for this entry throws. Lets a reader distinguish
  // "never attempted yet" from "has failed at least once" - see
  // getQueueStatus below, added so the sync-status UI can tell a healthy
  // first-attempt-pending queue apart from a permanently-failing one
  // instead of showing identical text for both forever.
  attempts: number;
  // Set only when the caller passed `supersedeKey` to queueAction/callOrQueue
  // (e.g. "saveMyDayEntries:2026-12-27"). Lets a later same-key call find and
  // delete this entry before it can replay stale, out-of-order data - see
  // queueAction/callOrQueue below.
  supersedeKey?: string;
}

interface OfflineQueueSchema extends DBSchema {
  [STORE_NAME]: {
    // Autoincrement, not `id` (a random uuid), as the primary key: a cursor
    // (drainQueue's read, below) iterates in primary-key order, and
    // insertion order is what drainQueue needs to preserve - a uuid keyPath
    // would sort lexically instead.
    key: number;
    value: QueuedAction;
  };
}

let dbPromise: Promise<IDBPDatabase<OfflineQueueSchema>> | null = null;

function getDb(): Promise<IDBPDatabase<OfflineQueueSchema>> {
  if (!dbPromise) {
    dbPromise = openDB<OfflineQueueSchema>(DB_NAME, DB_VERSION, {
      upgrade(db) {
        db.createObjectStore(STORE_NAME, { autoIncrement: true });
      },
    });
  }
  return dbPromise;
}

// Best-effort only: the `online` listener in components/pwa/offline-sync.tsx
// is the primary drain path and works regardless of this. Registration is
// skipped (not just caught) when the API is absent, and any failure within
// it (unsupported browser quirks, a rejected `.ready` promise) is swallowed -
// this must never be the reason queueAction itself throws.
async function requestBackgroundSync(): Promise<void> {
  if (typeof navigator === "undefined" || !("serviceWorker" in navigator)) return;
  if (typeof window === "undefined" || !("SyncManager" in window)) return;
  try {
    const registration = (await navigator.serviceWorker.ready) as ServiceWorkerRegistrationWithSync;
    await registration.sync.register(SYNC_TAG);
  } catch {
    // Unsupported or registration failed - no-op, see comment above.
  }
}

// Deletes every queued entry whose supersedeKey matches - used by queueAction
// and callOrQueue below so a fresh same-day save can never leave a stale,
// conflicting entry sitting in the queue to replay out of order later.
async function deleteEntriesBySupersedeKey(db: IDBPDatabase<OfflineQueueSchema>, supersedeKey: string): Promise<void> {
  const tx = db.transaction(STORE_NAME, "readwrite");
  let cursor = await tx.store.openCursor();
  while (cursor) {
    if (cursor.value.supersedeKey === supersedeKey) {
      await cursor.delete();
    }
    cursor = await cursor.continue();
  }
  await tx.done;
}

export async function queueAction(type: string, payload: unknown, options?: { supersedeKey?: string }): Promise<string> {
  const db = await getDb();
  if (options?.supersedeKey) {
    await deleteEntriesBySupersedeKey(db, options.supersedeKey);
  }
  const entry: QueuedAction = {
    id: generateId(),
    type,
    payload,
    queuedAt: Date.now(),
    attempts: 0,
    supersedeKey: options?.supersedeKey,
  };
  await db.add(STORE_NAME, entry);
  // Fire-and-forget: requestBackgroundSync awaits navigator.serviceWorker.ready,
  // which per spec can stay pending forever if registration silently failed.
  // It already swallows its own errors internally - it must not be allowed to
  // block every offline save on a broken service worker registration.
  void requestBackgroundSync();
  return entry.id;
}

export async function getQueueLength(): Promise<number> {
  const db = await getDb();
  return db.count(STORE_NAME);
}

// Deletes every entry in the queue, regardless of type or supersedeKey. Used
// when a different carpenter logs in on the same browser (see
// components/pwa/offline-sync.tsx) so one carpenter's not-yet-synced actions
// can never silently replay under a different carpenter's session.
export async function clearQueue(): Promise<void> {
  const db = await getDb();
  await db.clear(STORE_NAME);
}

// Reads the payload of the first queued entry matching supersedeKey, or null
// if none is queued. Lets a caller (e.g. arrival-checkin-toast.tsx) merge
// against "the latest not-yet-synced state" instead of a stale server snapshot.
export async function getQueuedPayloadBySupersedeKey<T>(supersedeKey: string): Promise<T | null> {
  const db = await getDb();
  let cursor = await db.transaction(STORE_NAME, "readonly").store.openCursor();
  while (cursor) {
    if (cursor.value.supersedeKey === supersedeKey) {
      return cursor.value.payload as T;
    }
    cursor = await cursor.continue();
  }
  return null;
}

// For the sync-status badge (components/pwa/sync-status-badge.tsx): splits
// the queue into entries still on their first attempt versus ones that have
// failed at least once, so the UI can show a distinct "sync error" state
// instead of the same "pending" text forever for an entry the server keeps
// rejecting.
export async function getQueueStatus(): Promise<{ pending: number; failing: number }> {
  const db = await getDb();
  let pending = 0;
  let failing = 0;
  let cursor = await db.transaction(STORE_NAME, "readonly").store.openCursor();
  while (cursor) {
    // `attempts` defaults to undefined for an entry queued before this field
    // existed (an install mid-upgrade) - treat that as pending, not failing.
    if ((cursor.value.attempts ?? 0) > 0) failing += 1;
    else pending += 1;
    cursor = await cursor.continue();
  }
  return { pending, failing };
}

type DrainResult = { succeeded: string[]; failed: { id: string; error: string }[] };

// Guards against two `drainQueue` calls running concurrently *within this
// page* (components/pwa/offline-sync.tsx has both an `online` listener and
// a service-worker `message` listener that can each call it independently,
// moments apart). A second caller just awaits the first's in-flight result
// instead of starting a redundant pass - both call sites pass the same
// handler map, so sharing the outcome is equivalent to running twice.
let drainInFlight: Promise<DrainResult> | null = null;

// IDs currently being processed (handler called, resolution not yet
// written) *within this tab*. Guards against a manual retry
// (components/pwa/sync-status-badge.tsx, e.g. a double-tap, or a retry
// racing an in-flight drain re-processing the same entry) double-invoking
// one entry's handler - found by the final review to duplicate a photo
// upload. Deliberately in-memory and tab-scoped, not persisted: matches
// `drainInFlight`'s own same-tab-only scope. A true cross-tab double-send
// on the exact same entry (two separate open tabs) remains the same
// pre-existing, accepted limitation the cursor-based reads below already
// document - safe against losing or misattributing an entry across tabs,
// not against two tabs both calling one entry's handler.
const inFlightEntryIds = new Set<string>();

type ProcessOutcome = { outcome: "succeeded" } | { outcome: "failed"; error: string } | { outcome: "skipped" };

async function processEntry(
  db: IDBPDatabase<OfflineQueueSchema>,
  key: number,
  entry: QueuedAction,
  handler: ((payload: unknown) => Promise<void>) | undefined
): Promise<ProcessOutcome> {
  if (inFlightEntryIds.has(entry.id)) return { outcome: "skipped" };
  if (!handler) {
    const error = `No handler registered for queued action type "${entry.type}"`;
    // Without this, an unrecognized-type entry's attempts never increments,
    // so getQueueStatus reads it back as "pending" forever instead of
    // "failing" - the same miscategorization the catch branch below guards
    // against for a handler that throws.
    await db.put(STORE_NAME, { ...entry, attempts: (entry.attempts ?? 0) + 1 }, key);
    return { outcome: "failed", error };
  }

  inFlightEntryIds.add(entry.id);
  try {
    await handler(entry.payload);
    // A no-op if another connection already deleted this exact key (the
    // same entry, raced from another tab's drain, or discarded by this
    // tab's own retry/discard panel while this handler call was in
    // flight) - never a different record, since `key` came from this
    // entry's own cursor/lookup step.
    await db.delete(STORE_NAME, key);
    return { outcome: "succeeded" };
  } catch (error) {
    const message = error instanceof Error ? error.message : String(error);
    // Re-reads before writing the incremented attempt count, inside one
    // readwrite transaction, so a concurrent discard that removed this
    // entry while the handler was in flight stays removed - `db.put` on a
    // key that no longer exists would otherwise recreate it from
    // scratch, resurrecting something the carpenter explicitly deleted.
    const tx = db.transaction(STORE_NAME, "readwrite");
    const current = await tx.store.get(key);
    if (current) {
      // `?? 0` guards a pre-upgrade entry with no `attempts` field at all:
      // `undefined + 1` is `NaN`, which would stay `NaN` forever and get
      // read back by getQueueStatus's own `?? 0` fallback as pending, not
      // failing - the exact miscategorization this field exists to avoid.
      await tx.store.put({ ...current, attempts: (current.attempts ?? 0) + 1 }, key);
    }
    await tx.done;
    return { outcome: "failed", error: message };
  } finally {
    inFlightEntryIds.delete(entry.id);
  }
}

async function drainQueueOnce(handlers: Record<string, (payload: unknown) => Promise<void>>): Promise<DrainResult> {
  const db = await getDb();

  // Read every {key, entry} pair from a single cursor pass so a key can
  // never be mismatched to the wrong entry. The previous approach - a
  // separate getAll() plus getAllKeys() - paired them by array index, which
  // broke the instant a *different* connection (another open tab, since
  // IndexedDB is shared per-origin, not per-tab) deleted a record between
  // those two independent calls: one array would shift relative to the
  // other, and the loop below would delete an unrelated, not-yet-processed
  // entry's record under a stale key - silently dropping it without its
  // handler ever running. A cursor's key and value always come from the
  // same step, so this pairing can't drift regardless of what a concurrent
  // drain (in this tab or another) does in between steps.
  const pairs: { key: number; entry: QueuedAction }[] = [];
  const readTx = db.transaction(STORE_NAME, "readonly");
  let cursor = await readTx.store.openCursor();
  while (cursor) {
    pairs.push({ key: cursor.key, entry: cursor.value });
    cursor = await cursor.continue();
  }
  await readTx.done;

  const succeeded: string[] = [];
  const failed: { id: string; error: string }[] = [];

  for (const { key, entry } of pairs) {
    const result = await processEntry(db, key, entry, handlers[entry.type]);
    if (result.outcome === "succeeded") succeeded.push(entry.id);
    else if (result.outcome === "failed") failed.push({ id: entry.id, error: result.error });
    // "skipped" (already being processed by a concurrent manual retry in
    // this tab) is neither a success nor a failure - the entry is left
    // exactly as it is for the next drain pass to pick up.
  }

  return { succeeded, failed };
}

export function drainQueue(handlers: Record<string, (payload: unknown) => Promise<void>>): Promise<DrainResult> {
  if (drainInFlight) return drainInFlight;
  drainInFlight = drainQueueOnce(handlers).finally(() => {
    drainInFlight = null;
  });
  return drainInFlight;
}

// Every queued entry, for the manual retry/discard panel
// (components/pwa/sync-status-badge.tsx) to render.
export async function listQueueEntries(): Promise<QueuedAction[]> {
  const db = await getDb();
  return db.getAll(STORE_NAME);
}

// Finds the one entry whose `id` matches `id` - a cursor scan, not a
// separate getAll()/getAllKeys() pair, for the same reason drainQueueOnce's
// own comment gives: a cursor's key and value always come from the same
// step, so they can never be mismatched by a concurrent connection's write
// landing in between two independent reads.
async function findEntryById(
  db: IDBPDatabase<OfflineQueueSchema>,
  id: string
): Promise<{ key: number; entry: QueuedAction } | null> {
  const tx = db.transaction(STORE_NAME, "readonly");
  let cursor = await tx.store.openCursor();
  while (cursor) {
    if (cursor.value.id === id) return { key: cursor.key, entry: cursor.value };
    cursor = await cursor.continue();
  }
  await tx.done;
  return null;
}

// Deletes exactly the one entry the carpenter chose to discard from the
// retry/discard panel - a no-op (not an error) if it's already gone, e.g.
// another tab's drain already succeeded on it moments earlier.
export async function discardQueueEntry(id: string): Promise<void> {
  const db = await getDb();
  const found = await findEntryById(db, id);
  if (!found) return;
  await db.delete(STORE_NAME, found.key);
}

// Replays exactly the one entry the carpenter chose to retry - routed
// through the same processEntry used by drainQueueOnce so a retry racing an
// in-flight drain (or another retry) of this exact entry can never
// double-invoke its handler, scoped to a single id instead of the whole
// store so retrying one stuck entry never re-sends any sibling entry that's
// unrelated to it.
export async function retryQueueEntry(
  id: string,
  handlers: Record<string, (payload: unknown) => Promise<void>>
): Promise<{ ok: true } | { ok: false; error: string }> {
  const db = await getDb();
  const found = await findEntryById(db, id);
  if (!found) return { ok: false, error: `Queued entry "${id}" not found` };
  const { key, entry } = found;
  const result = await processEntry(db, key, entry, handlers[entry.type]);
  if (result.outcome === "succeeded") return { ok: true };
  if (result.outcome === "failed") return { ok: false, error: result.error };
  return { ok: false, error: "already in progress" };
}

export async function callOrQueue<T>(
  type: string,
  payload: T,
  liveCall: (payload: T) => Promise<void>,
  options?: { supersedeKey?: string }
): Promise<void> {
  if (navigator.onLine) {
    await liveCall(payload);
    // Only clear a stale queued entry for this key once the live save has
    // actually succeeded: navigator.onLine is a coarse, unreliable signal
    // on the flaky job-site networks this app targets (it can be true
    // while the request itself still fails), so clearing *before* the
    // call - as this used to do - could delete a previously-queued,
    // legitimately-unsynced save and then lose the new attempt too if
    // liveCall throws, with nothing left queued for either. queueAction's
    // own offline path (below) already supersedes correctly on its own.
    if (options?.supersedeKey) {
      const db = await getDb();
      await deleteEntriesBySupersedeKey(db, options.supersedeKey);
    }
    return;
  }
  await queueAction(type, payload, options);
}
