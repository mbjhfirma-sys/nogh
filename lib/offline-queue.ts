import { openDB, type DBSchema, type IDBPDatabase } from "idb";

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

export async function queueAction(type: string, payload: unknown): Promise<string> {
  const db = await getDb();
  const entry: QueuedAction = {
    id: crypto.randomUUID(),
    type,
    payload,
    queuedAt: Date.now(),
  };
  await db.add(STORE_NAME, entry);
  await requestBackgroundSync();
  return entry.id;
}

export async function getQueueLength(): Promise<number> {
  const db = await getDb();
  return db.count(STORE_NAME);
}

type DrainResult = { succeeded: string[]; failed: { id: string; error: string }[] };

// Guards against two `drainQueue` calls running concurrently *within this
// page* (components/pwa/offline-sync.tsx has both an `online` listener and
// a service-worker `message` listener that can each call it independently,
// moments apart). A second caller just awaits the first's in-flight result
// instead of starting a redundant pass - both call sites pass the same
// handler map, so sharing the outcome is equivalent to running twice.
let drainInFlight: Promise<DrainResult> | null = null;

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
    const handler = handlers[entry.type];
    if (!handler) {
      failed.push({ id: entry.id, error: `No handler registered for queued action type "${entry.type}"` });
      continue;
    }
    try {
      await handler(entry.payload);
      // A no-op if another connection's drain already deleted this exact
      // key (same entry, raced from another tab) - never a different record,
      // since `key` came from this entry's own cursor step above.
      await db.delete(STORE_NAME, key);
      succeeded.push(entry.id);
    } catch (error) {
      failed.push({ id: entry.id, error: error instanceof Error ? error.message : String(error) });
    }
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

export async function callOrQueue<T>(type: string, payload: T, liveCall: (payload: T) => Promise<void>): Promise<void> {
  if (navigator.onLine) {
    await liveCall(payload);
    return;
  }
  await queueAction(type, payload);
}
