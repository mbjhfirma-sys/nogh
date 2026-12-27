// jsdom has no native IndexedDB - this exercises the real lib/offline-queue.ts
// (not mocked, same reasoning as components/carpenter/tally-card.test.tsx and
// lib/offline-queue.test.ts) so the badge's polling is tested against the
// actual queueAction/drainQueue/getQueueStatus contract.
import "fake-indexeddb/auto";
import { describe, it, expect, afterEach } from "vitest";
import { render, screen, cleanup, waitFor, act } from "@testing-library/react";
import { drainQueue, queueAction } from "@/lib/offline-queue";
import { SyncStatusBadge } from "./sync-status-badge";

function setOnline(value: boolean) {
  Object.defineProperty(navigator, "onLine", { value, configurable: true });
}

afterEach(async () => {
  cleanup();
  setOnline(true);
  // Clears any entry a test left queued, regardless of its attempts count -
  // drainQueueOnce calls the handler unconditionally, so a successful handler
  // removes it either way. Mirrors lib/offline-queue.test.ts's own cleanup.
  await drainQueue({ saveMyDayEntries: async () => {} });
});

describe("SyncStatusBadge", () => {
  it("shows Offline when navigator.onLine is false", async () => {
    setOnline(false);
    render(<SyncStatusBadge />);

    expect(await screen.findByText("Offline")).toBeInTheDocument();
  });

  it("shows a pending count when online with a non-empty, non-failing queue", async () => {
    setOnline(true);
    await queueAction("saveMyDayEntries", { items: [] });

    render(<SyncStatusBadge />);

    expect(await screen.findByText("Afventer synkronisering (1)")).toBeInTheDocument();
  });

  it("renders nothing when online with an empty queue", async () => {
    setOnline(true);

    const { container } = render(<SyncStatusBadge />);

    await waitFor(() => {
      expect(container).toBeEmptyDOMElement();
    });
  });

  it("shows a distinct failing-sync message when online with failing entries", async () => {
    setOnline(true);
    await queueAction("saveMyDayEntries", { items: [] });
    await drainQueue({
      saveMyDayEntries: async () => {
        throw new Error("assignment removed");
      },
    });

    render(<SyncStatusBadge />);

    expect(await screen.findByText("Synkroniseringsfejl (1)")).toBeInTheDocument();
    expect(screen.queryByText(/afventer synkronisering/i)).not.toBeInTheDocument();
  });

  it("re-checks immediately on the online/offline window events rather than only on the poll interval", async () => {
    setOnline(false);
    render(<SyncStatusBadge />);
    expect(await screen.findByText("Offline")).toBeInTheDocument();

    await queueAction("saveMyDayEntries", { items: [] });
    setOnline(true);
    await act(async () => {
      window.dispatchEvent(new Event("online"));
    });

    expect(await screen.findByText("Afventer synkronisering (1)")).toBeInTheDocument();
  });
});
