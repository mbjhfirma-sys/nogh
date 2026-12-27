// jsdom (this project's vitest environment) has no native IndexedDB - `idb`
// needs a real implementation to run against, so this pulls in the in-memory
// fake and installs it as the global IndexedDB for this file only (narrower
// than adding it to vitest.setup.ts, since no other test needs it).
import "fake-indexeddb/auto";
import { openDB } from "idb";
import { afterEach, describe, expect, it, vi } from "vitest";
import { callOrQueue, drainQueue, getQueueLength, queueAction } from "./offline-queue";

// Mirrors the private DB_NAME/STORE_NAME constants in ./offline-queue.ts -
// only the one test below that opens its own raw connection (to reproduce
// the exact bug drainQueue's cursor-based read fixes) needs these; every
// other test goes through the public queueAction/drainQueue/getQueueLength API.
const RAW_DB_NAME = "offline-queue";
const RAW_STORE_NAME = "offline-queue";

// Each test needs a clean store - offline-queue.ts caches its IDB connection
// at module scope, so deleting the underlying (fake) database out from under
// that cached connection would leave it pointing at nothing. Draining with an
// always-succeeding handler clears every entry (including ones a "failed"
// test deliberately left behind) through the same connection instead.
afterEach(async () => {
  await drainQueue({ saveMyDayEntries: async () => {} });
});

describe("queueAction / drainQueue / getQueueLength", () => {
  it("queues an action and returns its id", async () => {
    const id = await queueAction("saveMyDayEntries", { items: [{ projectId: 1, hours: 2 }], date: "2026-12-27" });

    expect(typeof id).toBe("string");
    expect(id.length).toBeGreaterThan(0);
    expect(await getQueueLength()).toBe(1);
  });

  it("drains the queue in insertion order, calling the matching handler for each", async () => {
    await queueAction("saveMyDayEntries", { order: 1 });
    await queueAction("saveMyDayEntries", { order: 2 });
    await queueAction("saveMyDayEntries", { order: 3 });

    const calledWith: unknown[] = [];
    const result = await drainQueue({
      saveMyDayEntries: async (payload) => {
        calledWith.push(payload);
      },
    });

    expect(calledWith).toEqual([{ order: 1 }, { order: 2 }, { order: 3 }]);
    expect(result.succeeded.length).toBe(3);
    expect(result.failed).toEqual([]);
  });

  it("removes a succeeded entry from the queue", async () => {
    await queueAction("saveMyDayEntries", { items: [] });
    expect(await getQueueLength()).toBe(1);

    await drainQueue({ saveMyDayEntries: async () => {} });

    expect(await getQueueLength()).toBe(0);
  });

  it("leaves a failed entry queued and reports it, without retrying automatically", async () => {
    await queueAction("saveMyDayEntries", { items: [] });

    const result = await drainQueue({
      saveMyDayEntries: async () => {
        throw new Error("network down");
      },
    });

    expect(result.succeeded).toEqual([]);
    expect(result.failed.length).toBe(1);
    expect(result.failed[0].error).toContain("network down");
    expect(await getQueueLength()).toBe(1);
  });
});

describe("drainQueue concurrency", () => {
  it("reproduces the exact bug the cursor-based read fixes: a naive getAll()+getAllKeys() pairing deletes the wrong record once another connection deletes one in between", async () => {
    await queueAction("saveMyDayEntries", { order: 1 });
    await queueAction("saveMyDayEntries", { order: 2 });
    await queueAction("saveMyDayEntries", { order: 3 });

    const raw = await openDB(RAW_DB_NAME, 1);
    try {
      // This is drainQueue's OLD read, exactly as it was before the fix:
      // two separate, non-atomic calls, paired by array index.
      const entriesTmp = await raw.getAll(RAW_STORE_NAME);
      const keysBeforeDelete = await raw.getAllKeys(RAW_STORE_NAME);

      // A second tab's drain finishes processing and removes the SECOND
      // entry's record right in that gap - a real possibility, since
      // IndexedDB is shared per-origin rather than per-tab.
      await raw.delete(RAW_STORE_NAME, keysBeforeDelete[1]);
      const keysTmp = await raw.getAllKeys(RAW_STORE_NAME);

      // The naive pairing now lines entries[1] (order: 2, already gone)
      // up with keysTmp[1] - which is actually the THIRD entry's key, not
      // a key for "order: 2" at all. Deleting "by position" at this point
      // would remove the THIRD entry's still-unprocessed record before its
      // own handler ever ran - silently dropping it without a trace. This
      // is the mismatch drainQueue's single cursor-based read structurally
      // cannot produce, because it never does two separate reads to pair.
      expect(entriesTmp.length).toBe(3);
      expect(keysTmp.length).toBe(2);
      expect(entriesTmp[1].payload).toEqual({ order: 2 });
      expect(keysTmp[1]).toBe(keysBeforeDelete[2]); // the THIRD entry's real key
      expect(keysTmp[1]).not.toBe(keysBeforeDelete[1]); // not "order: 2"'s own key
    } finally {
      raw.close();
    }
  });

  it("coalesces two concurrent calls from the same page into a single pass, not a doubled one", async () => {
    await queueAction("saveMyDayEntries", { order: 1 });
    await queueAction("saveMyDayEntries", { order: 2 });

    let callCount = 0;
    const handler = async () => {
      callCount += 1;
      await new Promise((resolve) => setTimeout(resolve, 5));
    };

    // components/pwa/offline-sync.tsx's `online` listener and its
    // service-worker `message` listener can each call drainQueue
    // independently, moments apart - this is that scenario.
    const [resultA, resultB] = await Promise.all([
      drainQueue({ saveMyDayEntries: handler }),
      drainQueue({ saveMyDayEntries: handler }),
    ]);

    // The second call joined the first's in-flight pass rather than
    // starting a redundant one of its own.
    expect(resultA).toBe(resultB);
    expect(callCount).toBe(2);
    expect(await getQueueLength()).toBe(0);
  });

  it("never loses or misreports an entry when two independent connections (simulating two open browser tabs) drain concurrently", async () => {
    // IndexedDB is shared per-origin, not per-tab: two tabs each hold their
    // own JS module state (so their own `drainInFlight` guards don't see
    // each other) but read and write the exact same underlying store.
    // `vi.resetModules()` plus a fresh dynamic import gives each "tab" its
    // own independent `dbPromise`/`drainInFlight`, both backed by the same
    // fake-indexeddb global this file already installed above.
    vi.resetModules();
    const tabA = await import("./offline-queue");
    vi.resetModules();
    const tabB = await import("./offline-queue");

    const totalEntries = 5;
    for (let i = 1; i <= totalEntries; i++) {
      await tabA.queueAction("saveMyDayEntries", { order: i });
    }

    const processed: string[] = [];
    function recordingHandler() {
      return async (payload: unknown) => {
        // A small delay so the two drains' cursor/delete steps actually
        // interleave in time, rather than one finishing before the other
        // even starts.
        await new Promise((resolve) => setTimeout(resolve, Math.random() * 5));
        processed.push(JSON.stringify(payload));
      };
    }

    await Promise.all([
      tabA.drainQueue({ saveMyDayEntries: recordingHandler() }),
      tabB.drainQueue({ saveMyDayEntries: recordingHandler() }),
    ]);

    // Every originally queued entry was handled by at least one of the two
    // drains. The old getAll()/getAllKeys() index-pairing bug could delete
    // an entry's physical record under a *different*, not-yet-processed
    // entry's stale key once a concurrent drain's delete shifted one array
    // out of sync with the other - silently dropping that other entry
    // (removed from the store, but its handler never called, and never
    // reported in anyone's succeeded/failed list) without a trace.
    for (let i = 1; i <= totalEntries; i++) {
      expect(processed).toContain(JSON.stringify({ order: i }));
    }
    // And nothing is left stuck in the store under a key nobody could
    // address (e.g. a trailing `undefined` from a length-mismatched keys
    // array) - true "drained," not just "reported drained."
    expect(await tabA.getQueueLength()).toBe(0);
  });
});

describe("queueAction background sync registration", () => {
  afterEach(() => {
    vi.unstubAllGlobals();
  });

  it("does not throw when the Background Sync API is unavailable", async () => {
    // jsdom (this project's test environment) has neither `navigator.serviceWorker`
    // nor `window.SyncManager` by default - this is the real default-case
    // behavior, not a contrived stub.
    await expect(queueAction("saveMyDayEntries", { items: [] })).resolves.toEqual(expect.any(String));
  });

  it("registers background sync with the tag public/sw.js listens for, when the API is available", async () => {
    const register = vi.fn().mockResolvedValue(undefined);
    vi.stubGlobal("navigator", {
      onLine: true,
      serviceWorker: { ready: Promise.resolve({ sync: { register } }) },
    });
    vi.stubGlobal("window", { SyncManager: class {} });

    await queueAction("saveMyDayEntries", { items: [] });

    expect(register).toHaveBeenCalledWith("sync-offline-queue");
  });

  it("does not throw when registration itself rejects", async () => {
    const register = vi.fn().mockRejectedValue(new Error("registration failed"));
    vi.stubGlobal("navigator", {
      onLine: true,
      serviceWorker: { ready: Promise.resolve({ sync: { register } }) },
    });
    vi.stubGlobal("window", { SyncManager: class {} });

    await expect(queueAction("saveMyDayEntries", { items: [] })).resolves.toEqual(expect.any(String));
  });
});

describe("callOrQueue", () => {
  afterEach(() => {
    vi.unstubAllGlobals();
  });

  it("calls liveCall directly when navigator.onLine is true, never queuing", async () => {
    vi.stubGlobal("navigator", { onLine: true });
    const liveCall = vi.fn().mockResolvedValue(undefined);

    await callOrQueue("saveMyDayEntries", { items: [], date: "2026-12-27" }, liveCall);

    expect(liveCall).toHaveBeenCalledWith({ items: [], date: "2026-12-27" });
    expect(await getQueueLength()).toBe(0);
  });

  it("queues instead of calling liveCall when navigator.onLine is false", async () => {
    vi.stubGlobal("navigator", { onLine: false });
    const liveCall = vi.fn().mockResolvedValue(undefined);

    await callOrQueue("saveMyDayEntries", { items: [], date: "2026-12-27" }, liveCall);

    expect(liveCall).not.toHaveBeenCalled();
    expect(await getQueueLength()).toBe(1);
  });
});
