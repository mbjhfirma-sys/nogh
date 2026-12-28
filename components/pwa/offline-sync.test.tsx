// jsdom has no native IndexedDB - this exercises the real lib/offline-queue.ts
// (not mocked, same reasoning as lib/offline-queue.test.ts and
// components/pwa/sync-status-badge.test.tsx).
import "fake-indexeddb/auto";
import { describe, it, expect, afterEach, vi } from "vitest";
import { render, cleanup, waitFor } from "@testing-library/react";
import { clearQueue, getQueueLength, queueAction } from "@/lib/offline-queue";
import { SHELL_CACHE_NAME } from "@/lib/shell-cache";
import { OfflineSync, DRAIN_POLL_INTERVAL_MS } from "./offline-sync";

const addNoteAction = vi.fn().mockResolvedValue(undefined);
vi.mock("@/app/(carpenter)/hjem/actions", () => ({
  saveMyDayEntriesAction: vi.fn().mockResolvedValue(undefined),
}));
vi.mock("@/app/(carpenter)/mine-projekter/[id]/noter/actions", () => ({
  addNoteAction: (...args: unknown[]) => addNoteAction(...args),
}));
vi.mock("@/app/(carpenter)/mine-projekter/[id]/kvalitetssikring/actions", () => ({
  uploadPhotoAction: vi.fn().mockResolvedValue(undefined),
}));

const LAST_USER_ID_KEY = "offline-queue-last-user-id";

function setOnline(value: boolean) {
  Object.defineProperty(navigator, "onLine", { value, configurable: true });
}

afterEach(async () => {
  cleanup();
  localStorage.clear();
  vi.clearAllMocks();
  setOnline(true);
  await clearQueue();
});

describe("OfflineSync", () => {
  it("drains the queue on mount when already online", async () => {
    localStorage.setItem(LAST_USER_ID_KEY, "42");
    await queueAction("addNote", { projectId: 1, body: "Husk skruer" });
    setOnline(true);

    render(<OfflineSync userId="42" />);

    await waitFor(() => expect(addNoteAction).toHaveBeenCalledWith(1, "Husk skruer", undefined));
    await waitFor(async () => expect(await getQueueLength()).toBe(0));
  });

  it("registers a periodic poll that retries a note queued via the online-fallback path with no further online/offline transition (final-review finding I4)", async () => {
    const setIntervalSpy = vi.spyOn(window, "setInterval");
    localStorage.setItem(LAST_USER_ID_KEY, "42");
    setOnline(true);

    render(<OfflineSync userId="42" />);
    await new Promise((resolve) => setTimeout(resolve, 10));
    // Queued *after* mount, simulating the online-fallback path (a live
    // save that reported navigator.onLine=true but still threw) rather
    // than something already queued before this component ever mounted -
    // the existing mount-time drain above would otherwise mask this gap.
    await queueAction("addNote", { projectId: 1, body: "Husk skruer" });
    expect(addNoteAction).not.toHaveBeenCalled();

    // Invokes the registered interval's own callback directly rather than
    // waiting out real time or fighting fake timers against fake-indexeddb's
    // own internal scheduling, which deadlocks the two against each other.
    const poll = setIntervalSpy.mock.calls.find(([, delay]) => delay === DRAIN_POLL_INTERVAL_MS)?.[0] as (() => void) | undefined;
    expect(poll).toBeTypeOf("function");
    poll!();

    await waitFor(() => expect(addNoteAction).toHaveBeenCalledWith(1, "Husk skruer", undefined));
  });

  it("does not drain on mount when offline", async () => {
    localStorage.setItem(LAST_USER_ID_KEY, "42");
    await queueAction("addNote", { projectId: 1, body: "Husk skruer" });
    setOnline(false);

    render(<OfflineSync userId="42" />);

    // Give any stray microtask a chance to run, then confirm nothing drained.
    await new Promise((resolve) => setTimeout(resolve, 10));
    expect(addNoteAction).not.toHaveBeenCalled();
    expect(await getQueueLength()).toBe(1);
  });

  it("clears the queue when the stored last-user-id differs from the userId prop", async () => {
    localStorage.setItem(LAST_USER_ID_KEY, "1");
    await queueAction("addNote", { projectId: 1, body: "Carpenter 1's note" });
    setOnline(false);

    render(<OfflineSync userId="2" />);

    await waitFor(async () => expect(await getQueueLength()).toBe(0));
    expect(localStorage.getItem(LAST_USER_ID_KEY)).toBe("2");
  });

  it("does not clear the queue when the stored last-user-id matches the userId prop", async () => {
    localStorage.setItem(LAST_USER_ID_KEY, "2");
    await queueAction("addNote", { projectId: 1, body: "Still mine" });
    setOnline(false);

    render(<OfflineSync userId="2" />);

    // Give the mount-time effect a chance to run before asserting nothing changed.
    await new Promise((resolve) => setTimeout(resolve, 10));
    expect(await getQueueLength()).toBe(1);
  });

  it("clears its shell cache directly on a detected user switch, alongside clearing the queue", async () => {
    const deleteMock = vi.fn().mockResolvedValue(true);
    Object.defineProperty(globalThis, "caches", { value: { delete: deleteMock }, configurable: true });
    localStorage.setItem(LAST_USER_ID_KEY, "1");
    setOnline(false);

    render(<OfflineSync userId="2" />);

    await waitFor(() => expect(deleteMock).toHaveBeenCalledWith(SHELL_CACHE_NAME));

    // @ts-expect-error - cleaning up the test-only stub.
    delete globalThis.caches;
  });

  it("does not clear the shell cache when the user did not switch", async () => {
    const deleteMock = vi.fn().mockResolvedValue(true);
    Object.defineProperty(globalThis, "caches", { value: { delete: deleteMock }, configurable: true });
    localStorage.setItem(LAST_USER_ID_KEY, "2");
    setOnline(false);

    render(<OfflineSync userId="2" />);

    await new Promise((resolve) => setTimeout(resolve, 10));
    expect(deleteMock).not.toHaveBeenCalled();

    // @ts-expect-error - cleaning up the test-only stub.
    delete globalThis.caches;
  });

  it("does not clear the queue on the very first run (no stored last-user-id yet), and stores the id", async () => {
    await queueAction("addNote", { projectId: 1, body: "First run ever" });
    setOnline(false);

    render(<OfflineSync userId="3" />);

    await new Promise((resolve) => setTimeout(resolve, 10));
    expect(await getQueueLength()).toBe(1);
    expect(localStorage.getItem(LAST_USER_ID_KEY)).toBe("3");
  });
});
