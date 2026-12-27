import { openDB, type DBSchema, type IDBPDatabase } from "idb";

const DB_NAME = "offline-queue";
const STORE_NAME = "offline-queue";
const DB_VERSION = 1;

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

export async function queueAction(type: string, payload: unknown): Promise<string> {
  const db = await getDb();
  const entry: QueuedAction = {
    id: crypto.randomUUID(),
    type,
    payload,
    queuedAt: Date.now(),
  };
  await db.add(STORE_NAME, entry);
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
