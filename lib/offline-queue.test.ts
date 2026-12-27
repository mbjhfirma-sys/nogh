// jsdom (this project's vitest environment) has no native IndexedDB - `idb`
// needs a real implementation to run against, so this pulls in the in-memory
// fake and installs it as the global IndexedDB for this file only (narrower
// than adding it to vitest.setup.ts, since no other test needs it).
import "fake-indexeddb/auto";
import { afterEach, describe, expect, it, vi } from "vitest";
import { callOrQueue, drainQueue, getQueueLength, queueAction } from "./offline-queue";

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
