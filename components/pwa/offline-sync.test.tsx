// jsdom has no native IndexedDB - this exercises the real lib/offline-queue.ts
// (not mocked, same reasoning as lib/offline-queue.test.ts and
// components/pwa/sync-status-badge.test.tsx).
import "fake-indexeddb/auto";
import { describe, it, expect, afterEach, vi } from "vitest";
import { render, cleanup, waitFor } from "@testing-library/react";
import { clearQueue, getQueueLength, queueAction } from "@/lib/offline-queue";
import { OfflineSync } from "./offline-sync";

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

  it("tells the active service worker to clear its shell cache on a detected user switch, alongside clearing the queue", async () => {
    const postMessage = vi.fn();
    Object.defineProperty(navigator, "serviceWorker", {
      value: { controller: { postMessage }, addEventListener: vi.fn(), removeEventListener: vi.fn() },
      configurable: true,
    });
    localStorage.setItem(LAST_USER_ID_KEY, "1");
    setOnline(false);

    render(<OfflineSync userId="2" />);

    await waitFor(() => expect(postMessage).toHaveBeenCalledWith({ type: "clear-shell-cache" }));

    delete (navigator as { serviceWorker?: unknown }).serviceWorker;
  });

  it("does not message the service worker when the user did not switch", async () => {
    const postMessage = vi.fn();
    Object.defineProperty(navigator, "serviceWorker", {
      value: { controller: { postMessage }, addEventListener: vi.fn(), removeEventListener: vi.fn() },
      configurable: true,
    });
    localStorage.setItem(LAST_USER_ID_KEY, "2");
    setOnline(false);

    render(<OfflineSync userId="2" />);

    await new Promise((resolve) => setTimeout(resolve, 10));
    expect(postMessage).not.toHaveBeenCalled();

    delete (navigator as { serviceWorker?: unknown }).serviceWorker;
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
