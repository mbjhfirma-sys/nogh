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
    // Autoincrement, not `id` (a random uuid), as the primary key: getAll()/
    // getAllKeys() iterate in primary-key order, and insertion order is what
    // drainQueue needs to preserve - a uuid keyPath would sort lexically instead.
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

export async function drainQueue(
  handlers: Record<string, (payload: unknown) => Promise<void>>,
): Promise<{ succeeded: string[]; failed: { id: string; error: string }[] }> {
  const db = await getDb();
  // Paired by index: getAll()/getAllKeys() both iterate in primary-key
  // (insertion) order, so entries[i] and keys[i] always refer to the same record.
  const entries = await db.getAll(STORE_NAME);
  const keys = await db.getAllKeys(STORE_NAME);

  const succeeded: string[] = [];
  const failed: { id: string; error: string }[] = [];

  for (let i = 0; i < entries.length; i++) {
    const entry = entries[i];
    const key = keys[i];
    const handler = handlers[entry.type];
    if (!handler) {
      failed.push({ id: entry.id, error: `No handler registered for queued action type "${entry.type}"` });
      continue;
    }
    try {
      await handler(entry.payload);
      await db.delete(STORE_NAME, key);
      succeeded.push(entry.id);
    } catch (error) {
      failed.push({ id: entry.id, error: error instanceof Error ? error.message : String(error) });
    }
  }

  return { succeeded, failed };
}

export async function callOrQueue<T>(type: string, payload: T, liveCall: (payload: T) => Promise<void>): Promise<void> {
  if (navigator.onLine) {
    await liveCall(payload);
    return;
  }
  await queueAction(type, payload);
}
