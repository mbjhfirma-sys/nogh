// jsdom (this project's vitest environment) has no native IndexedDB - `idb`
// needs a real implementation to run against, so this pulls in the in-memory
// fake and installs it as the global IndexedDB for this file only (narrower
// than adding it to vitest.setup.ts, since no other test needs it).
import "fake-indexeddb/auto";
import { openDB } from "idb";
import { afterEach, describe, expect, it, vi } from "vitest";
import {
  callOrQueue,
  clearQueue,
  discardQueueEntry,
  drainQueue,
  getQueueLength,
  getQueuedPayloadBySupersedeKey,
  getQueueStatus,
  listQueueEntries,
  queueAction,
  retryQueueEntry,
} from "./offline-queue";
// fake-indexeddb clones stored values with the global `structuredClone`
// (see node_modules/fake-indexeddb/build/esm/lib/cloneValueForInsertion.js).
// Verified empirically: jsdom's own `File`/`Blob` globals (this project's
// vitest `environment: "jsdom"`) are NOT recognized by Node's native
// `structuredClone` - cloning one silently returns `{}` (every property and
// all bytes gone), both via a bare `structuredClone(file)` call and via the
// full fake-indexeddb/idb stack. Node's own `File`/`Blob` (from `node:buffer`,
// also what the global `File`/`Blob` resolve to outside jsdom) round-trip
// through that exact same stack correctly. This is a jsdom-vs-Node-native-class
// mismatch specific to this test harness, not a real IndexedDB/Blob
// limitation - a real browser's `File`/`Blob` are its own engine's native
// types with no such cross-realm gap. Constructing test files from
// `node:buffer` here (never jsdom's global `File`) is what actually
// exercises genuine Blob-preserving storage, rather than silently passing
// against `{}` or masking the gap with base64.
import { File } from "node:buffer";
// Mirror problem on the reconstruction side: jsdom's own `FormData.append()`
// only recognizes jsdom's own `Blob`/`File` class - given the `node:buffer`
// File above (the one that actually survives storage), it silently coerces
// it to the string "[object File]" instead of attaching it as a file part,
// losing all content. `undici` (already a transitive dependency - it's
// jsdom's own HTTP/fetch implementation, see node_modules/jsdom's own
// dependency on it) provides a `FormData` that, like `node:buffer`'s File,
// is one of Node's own web-platform classes, so the two recognize each
// other correctly. This pairing is the closest single-realm equivalent this
// Node+jsdom harness can produce to a real browser, where `File`/`Blob`/
// `FormData`/IndexedDB are all the same engine's native types with no
// cross-realm gap at all.
import { FormData as NodeFormData } from "undici";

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
  // Some tests below queue types no handler above drains (e.g. an
  // unrecognized type, or addNote/uploadPhoto entries left deliberately
  // undrained to test supersession/clearQueue) - clearQueue empties the
  // store unconditionally so nothing leaks into the next test.
  await clearQueue();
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

describe("queueAction over an insecure context (plain HTTP via a LAN IP)", () => {
  afterEach(() => {
    vi.unstubAllGlobals();
  });

  it("still queues an entry when crypto.randomUUID is unavailable, falling back to crypto.getRandomValues", async () => {
    // crypto.randomUUID() is secure-context-only; carpenters reach this app
    // over plain HTTP via a LAN IP on their phones, where it's undefined.
    vi.stubGlobal("crypto", { getRandomValues: globalThis.crypto.getRandomValues.bind(globalThis.crypto) });

    const id = await queueAction("saveMyDayEntries", { items: [] });

    expect(typeof id).toBe("string");
    expect(id.length).toBeGreaterThan(0);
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

describe("notes and photo uploads (Task 4)", () => {
  it("queues a note action offline and replays it through addNoteAction once online", async () => {
    const addNoteAction = vi.fn().mockResolvedValue(undefined);

    await queueAction("addNote", { projectId: 42, body: "Husk at bestille skruer" });
    expect(await getQueueLength()).toBe(1);

    const result = await drainQueue({
      addNote: async (payload) => {
        const { projectId, body } = payload as { projectId: number; body: string };
        await addNoteAction(projectId, body);
      },
    });

    expect(addNoteAction).toHaveBeenCalledWith(42, "Husk at bestille skruer");
    expect(result.succeeded.length).toBe(1);
    expect(await getQueueLength()).toBe(0);
  });

  it("queues a photo upload offline, storing the Blob, and replays it as a reconstructed FormData once online", async () => {
    const uploadPhotoAction = vi.fn().mockResolvedValue(undefined);
    const file = new File(["fake-image-bytes"], "photo.jpg", { type: "image/jpeg" });

    // The queued payload carries the raw File/Blob plus plain fields - never
    // a live FormData instance, which isn't structured-clone-able and so
    // can't be stored in IndexedDB at all.
    await queueAction("uploadPhoto", { projectId: 7, files: [file], note: "Facade efter reparation", tag: null });
    expect(await getQueueLength()).toBe(1);

    const result = await drainQueue({
      uploadPhoto: async (payload) => {
        const { projectId, files, note, tag } = payload as {
          projectId: number;
          files: File[];
          note: string | null;
          tag: string | null;
        };
        const formData = new NodeFormData();
        for (const f of files) formData.append("file", f);
        if (note) formData.append("note", note);
        if (tag) formData.append("tag", tag);
        await uploadPhotoAction(projectId, formData);
      },
    });

    expect(result.succeeded.length).toBe(1);
    expect(uploadPhotoAction).toHaveBeenCalledTimes(1);
    const [calledProjectId, calledFormData] = uploadPhotoAction.mock.calls[0] as [number, NodeFormData];
    expect(calledProjectId).toBe(7);
    expect(calledFormData).toBeInstanceOf(NodeFormData);
    const uploadedFile = calledFormData.get("file") as InstanceType<typeof File>;
    expect(uploadedFile.name).toBe("photo.jpg");
    expect(uploadedFile.type).toBe("image/jpeg");
    expect(await uploadedFile.text()).toBe("fake-image-bytes");
    expect(calledFormData.get("note")).toBe("Facade efter reparation");
  });

  it("a queued photo survives being read back from IndexedDB as the same Blob (not corrupted by serialization)", async () => {
    const originalBytes = "fake-image-bytes-for-corruption-check";
    const file = new File([originalBytes], "survives.jpg", { type: "image/jpeg" });

    await queueAction("uploadPhoto", { projectId: 9, files: [file], note: null, tag: null });

    let capturedFile: File | null = null;
    await drainQueue({
      uploadPhoto: async (payload) => {
        const { files } = payload as { files: File[] };
        capturedFile = files[0];
      },
    });

    expect(capturedFile).not.toBeNull();
    expect(capturedFile!.name).toBe("survives.jpg");
    expect(capturedFile!.type).toBe("image/jpeg");
    expect(capturedFile!.size).toBe(originalBytes.length);
    expect(await capturedFile!.text()).toBe(originalBytes);
  });
});

describe("attempts tracking and getQueueStatus (Task 6 ruling)", () => {
  it("a freshly queued entry counts as pending, not failing", async () => {
    await queueAction("saveMyDayEntries", { items: [] });

    expect(await getQueueStatus()).toEqual({ pending: 1, failing: 0 });
  });

  it("an entry that failed once counts as failing, not pending", async () => {
    await queueAction("saveMyDayEntries", { items: [] });

    await drainQueue({
      saveMyDayEntries: async () => {
        throw new Error("rejected by server");
      },
    });

    expect(await getQueueStatus()).toEqual({ pending: 0, failing: 1 });
  });

  it("persists the incremented attempt count across multiple failed drain passes, not resetting it", async () => {
    await queueAction("saveMyDayEntries", { items: [] });
    const failing = async () => {
      throw new Error("still rejected");
    };

    await drainQueue({ saveMyDayEntries: failing });
    await drainQueue({ saveMyDayEntries: failing });
    await drainQueue({ saveMyDayEntries: failing });

    const raw = await openDB(RAW_DB_NAME, 1);
    try {
      const [entry] = await raw.getAll(RAW_STORE_NAME);
      expect(entry.attempts).toBe(3);
    } finally {
      raw.close();
    }
  });

  it("counts a mix of a pending and a failing entry correctly, independent of each other", async () => {
    await queueAction("saveMyDayEntries", { order: 1 });
    await queueAction("saveMyDayEntries", { order: 2 });

    let callCount = 0;
    await drainQueue({
      saveMyDayEntries: async () => {
        callCount += 1;
        if (callCount === 1) throw new Error("first fails");
      },
    });
    // The first entry failed (attempts -> 1, still queued); the second
    // succeeded and was removed. Queue a fresh pending one back in so the
    // queue now holds exactly one failing and one pending entry.
    await queueAction("saveMyDayEntries", { order: 3 });

    expect(await getQueueStatus()).toEqual({ pending: 1, failing: 1 });
  });

  it("categorizes a pre-upgrade entry (no attempts field at all) as failing, not pending, once it fails - not NaN-miscategorized as pending forever", async () => {
    // Bypasses queueAction (which always sets attempts: 0) to simulate a
    // record a client stored before this field existed - a realistic case,
    // since this whole plan's premise is actions staying queued across
    // sessions/days while offline.
    const raw = await openDB(RAW_DB_NAME, 1);
    try {
      await raw.add(RAW_STORE_NAME, { id: "pre-upgrade", type: "saveMyDayEntries", payload: { items: [] }, queuedAt: Date.now() });
    } finally {
      raw.close();
    }

    await drainQueue({
      saveMyDayEntries: async () => {
        throw new Error("rejected by server");
      },
    });

    // Without the `?? 0` guard on the write side, `undefined + 1` is `NaN`,
    // which the read side's own `?? 0` fallback (only intercepts null/
    // undefined, not NaN) would then read back as pending.
    expect(await getQueueStatus()).toEqual({ pending: 0, failing: 1 });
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

  it("offline: a second save for the same supersedeKey replaces the first, leaving only the latest payload queued", async () => {
    vi.stubGlobal("navigator", { onLine: false });
    const liveCall = vi.fn().mockResolvedValue(undefined);

    await callOrQueue("saveMyDayEntries", { items: [{ hours: 1 }], date: "2026-12-27" }, liveCall, {
      supersedeKey: "saveMyDayEntries:2026-12-27",
    });
    await callOrQueue("saveMyDayEntries", { items: [{ hours: 2 }], date: "2026-12-27" }, liveCall, {
      supersedeKey: "saveMyDayEntries:2026-12-27",
    });

    expect(await getQueueLength()).toBe(1);
    expect(await getQueuedPayloadBySupersedeKey("saveMyDayEntries:2026-12-27")).toEqual({ items: [{ hours: 2 }], date: "2026-12-27" });
  });

  it("online: a successful live save still clears a stale same-key entry left over from an earlier offline attempt", async () => {
    vi.stubGlobal("navigator", { onLine: false });
    const liveCall = vi.fn().mockResolvedValue(undefined);
    await callOrQueue("saveMyDayEntries", { items: [{ hours: 1 }], date: "2026-12-27" }, liveCall, {
      supersedeKey: "saveMyDayEntries:2026-12-27",
    });
    expect(await getQueueLength()).toBe(1);

    vi.unstubAllGlobals();
    vi.stubGlobal("navigator", { onLine: true });
    await callOrQueue("saveMyDayEntries", { items: [{ hours: 3 }], date: "2026-12-27" }, liveCall, {
      supersedeKey: "saveMyDayEntries:2026-12-27",
    });

    expect(liveCall).toHaveBeenCalledWith({ items: [{ hours: 3 }], date: "2026-12-27" });
    expect(await getQueueLength()).toBe(0);
  });

  it("online: a failed live save does not clear a stale same-key queued entry (nothing is lost)", async () => {
    // navigator.onLine is unreliable on flaky job-site networks - it can be
    // true while the request itself still fails. If the stale entry were
    // cleared before attempting the call (the original, buggy ordering),
    // a failed retry here would silently lose both the earlier legitimate
    // save and the new attempt. Clearing only after a successful call
    // means a failure leaves the earlier save queued and recoverable.
    vi.stubGlobal("navigator", { onLine: false });
    const liveCall = vi.fn().mockResolvedValue(undefined);
    await callOrQueue("saveMyDayEntries", { items: [{ hours: 1 }], date: "2026-12-27" }, liveCall, {
      supersedeKey: "saveMyDayEntries:2026-12-27",
    });
    expect(await getQueueLength()).toBe(1);

    vi.unstubAllGlobals();
    vi.stubGlobal("navigator", { onLine: true });
    const failingLiveCall = vi.fn().mockRejectedValue(new Error("network error"));

    await expect(
      callOrQueue("saveMyDayEntries", { items: [{ hours: 3 }], date: "2026-12-27" }, failingLiveCall, {
        supersedeKey: "saveMyDayEntries:2026-12-27",
      })
    ).rejects.toThrow("network error");

    expect(await getQueueLength()).toBe(1);
    expect(await getQueuedPayloadBySupersedeKey("saveMyDayEntries:2026-12-27")).toEqual({ items: [{ hours: 1 }], date: "2026-12-27" });
  });
});

describe("clearQueue", () => {
  it("deletes every queued entry regardless of type", async () => {
    await queueAction("saveMyDayEntries", { items: [] });
    await queueAction("addNote", { projectId: 1, body: "x" });
    expect(await getQueueLength()).toBe(2);

    await clearQueue();

    expect(await getQueueLength()).toBe(0);
  });
});

describe("supersedeKey on queueAction", () => {
  it("deletes an existing entry with a matching supersedeKey before adding the new one", async () => {
    await queueAction("saveMyDayEntries", { items: [{ hours: 1 }] }, { supersedeKey: "saveMyDayEntries:2026-12-27" });
    await queueAction("saveMyDayEntries", { items: [{ hours: 5 }] }, { supersedeKey: "saveMyDayEntries:2026-12-27" });

    expect(await getQueueLength()).toBe(1);
    expect(await getQueuedPayloadBySupersedeKey("saveMyDayEntries:2026-12-27")).toEqual({ items: [{ hours: 5 }] });
  });

  it("leaves entries under a different supersedeKey untouched", async () => {
    await queueAction("saveMyDayEntries", { items: [] }, { supersedeKey: "saveMyDayEntries:2026-12-26" });
    await queueAction("saveMyDayEntries", { items: [] }, { supersedeKey: "saveMyDayEntries:2026-12-27" });

    expect(await getQueueLength()).toBe(2);
  });

  it("leaves entries queued with no supersedeKey untouched when a keyed entry is added", async () => {
    await queueAction("addNote", { projectId: 1, body: "x" });
    await queueAction("saveMyDayEntries", { items: [] }, { supersedeKey: "saveMyDayEntries:2026-12-27" });

    expect(await getQueueLength()).toBe(2);
  });
});

describe("getQueuedPayloadBySupersedeKey", () => {
  it("returns null when no entry matches", async () => {
    await queueAction("saveMyDayEntries", { items: [] }, { supersedeKey: "saveMyDayEntries:2026-12-26" });

    expect(await getQueuedPayloadBySupersedeKey("saveMyDayEntries:2026-12-27")).toBeNull();
  });
});

describe("listQueueEntries / discardQueueEntry / retryQueueEntry (Task 1 of the followups plan)", () => {
  it("listQueueEntries returns every queued entry with its id, type, payload, attempts", async () => {
    await queueAction("saveMyDayEntries", { items: [{ hours: 2 }] });
    await queueAction("addNote", { projectId: 1, body: "x" });

    const entries = await listQueueEntries();

    expect(entries.length).toBe(2);
    expect(entries[0]).toMatchObject({ type: "saveMyDayEntries", payload: { items: [{ hours: 2 }] }, attempts: 0 });
    expect(entries[1]).toMatchObject({ type: "addNote", payload: { projectId: 1, body: "x" }, attempts: 0 });
    expect(typeof entries[0].id).toBe("string");
  });

  it("discardQueueEntry removes exactly the matching entry, leaving others untouched", async () => {
    const keptId = await queueAction("saveMyDayEntries", { order: 1 });
    const discardedId = await queueAction("saveMyDayEntries", { order: 2 });

    await discardQueueEntry(discardedId);

    const entries = await listQueueEntries();
    expect(entries.map((e) => e.id)).toEqual([keptId]);
  });

  it("discardQueueEntry is a no-op when the id is not found", async () => {
    await queueAction("saveMyDayEntries", { order: 1 });

    await expect(discardQueueEntry("does-not-exist")).resolves.toBeUndefined();
    expect(await getQueueLength()).toBe(1);
  });

  it("retryQueueEntry succeeds and removes the entry when its handler succeeds", async () => {
    const id = await queueAction("saveMyDayEntries", { items: [] });
    const handler = vi.fn().mockResolvedValue(undefined);

    const result = await retryQueueEntry(id, { saveMyDayEntries: handler });

    expect(result).toEqual({ ok: true });
    expect(handler).toHaveBeenCalledWith({ items: [] });
    expect(await getQueueLength()).toBe(0);
  });

  it("retryQueueEntry leaves the entry queued with attempts incremented when its handler throws, and reports the error", async () => {
    const id = await queueAction("saveMyDayEntries", { items: [] });

    const result = await retryQueueEntry(id, {
      saveMyDayEntries: async () => {
        throw new Error("still rejected");
      },
    });

    expect(result).toEqual({ ok: false, error: "still rejected" });
    const [entry] = await listQueueEntries();
    expect(entry.attempts).toBe(1);
  });

  it("retryQueueEntry only replays the targeted entry, not any other queued entry", async () => {
    const targetId = await queueAction("saveMyDayEntries", { order: 1 });
    await queueAction("saveMyDayEntries", { order: 2 });
    const handler = vi.fn().mockResolvedValue(undefined);

    await retryQueueEntry(targetId, { saveMyDayEntries: handler });

    expect(handler).toHaveBeenCalledTimes(1);
    expect(handler).toHaveBeenCalledWith({ order: 1 });
    const remaining = await listQueueEntries();
    expect(remaining.map((e) => e.payload)).toEqual([{ order: 2 }]);
  });
});

describe("same-tab concurrency between drain and manual retry/discard (final-review findings C1/I1/I2)", () => {
  it("a manual retry racing an in-flight drain of the same entry only calls the handler once, not twice", async () => {
    const id = await queueAction("saveMyDayEntries", { items: [] });
    let callCount = 0;
    let releaseHandler: () => void = () => {};
    const gate = new Promise<void>((resolve) => {
      releaseHandler = resolve;
    });
    const handler = async () => {
      callCount += 1;
      await gate;
    };

    const drainPromise = drainQueue({ saveMyDayEntries: handler });
    // Lets drainQueueOnce's cursor read and claim run before the retry races it.
    await new Promise((resolve) => setTimeout(resolve, 0));
    const retryPromise = retryQueueEntry(id, { saveMyDayEntries: handler });
    releaseHandler();
    await Promise.all([drainPromise, retryPromise]);

    expect(callCount).toBe(1);
  });

  it("discarding an entry while its retry is still failing does not resurrect it once the retry's failure write lands", async () => {
    const id = await queueAction("saveMyDayEntries", { items: [] });
    let releaseFailure: () => void = () => {};
    const gate = new Promise<void>((resolve) => {
      releaseFailure = resolve;
    });

    const retryPromise = retryQueueEntry(id, {
      saveMyDayEntries: async () => {
        await gate;
        throw new Error("still rejected");
      },
    });
    await new Promise((resolve) => setTimeout(resolve, 0));
    await discardQueueEntry(id);
    releaseFailure();
    await retryPromise;

    expect(await getQueueLength()).toBe(0);
  });
});

describe("drainQueueOnce with an unrecognized action type", () => {
  it("persists an attempts increment for an unhandled type so getQueueStatus reports it as failing, not pending forever", async () => {
    await queueAction("someFutureActionType", { foo: "bar" });

    const result = await drainQueue({ saveMyDayEntries: async () => {} });

    expect(result.failed.length).toBe(1);
    expect(await getQueueStatus()).toEqual({ pending: 0, failing: 1 });
  });
});
