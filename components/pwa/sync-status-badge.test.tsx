// jsdom has no native IndexedDB - this exercises the real lib/offline-queue.ts
// (not mocked, same reasoning as components/carpenter/tally-card.test.tsx and
// lib/offline-queue.test.ts) so the badge's polling is tested against the
// actual queueAction/drainQueue/getQueueStatus contract.
import "fake-indexeddb/auto";
import { describe, it, expect, afterEach, vi } from "vitest";
import { render, screen, cleanup, waitFor, act, fireEvent } from "@testing-library/react";
import { ToastProvider } from "@/components/ui/toast";
import { clearQueue, drainQueue, queueAction } from "@/lib/offline-queue";
import { SyncStatusBadge } from "./sync-status-badge";

// offline-sync.tsx's offlineQueueHandlers (consumed by the retry button
// below) imports these three "use server" action modules - mocked the same
// way components/pwa/offline-sync.test.tsx mocks them, so a retry in these
// tests never actually hits the network/DB.
const saveMyDayEntriesAction = vi.fn().mockResolvedValue(undefined);
vi.mock("@/app/(carpenter)/hjem/actions", () => ({
  saveMyDayEntriesAction: (...args: unknown[]) => saveMyDayEntriesAction(...args),
}));
vi.mock("@/app/(carpenter)/mine-projekter/[id]/noter/actions", () => ({
  addNoteAction: vi.fn().mockResolvedValue(undefined),
}));
vi.mock("@/app/(carpenter)/mine-projekter/[id]/kvalitetssikring/actions", () => ({
  uploadPhotoAction: vi.fn().mockResolvedValue(undefined),
}));

function setOnline(value: boolean) {
  Object.defineProperty(navigator, "onLine", { value, configurable: true });
}

function renderBadge() {
  return render(
    <ToastProvider>
      <SyncStatusBadge />
    </ToastProvider>
  );
}

// Queues an entry and drains it with an always-throwing handler, landing it
// in the store with attempts: 1 - the "failing" state the badge/panel below
// already distinguishes from a fresh, first-attempt-pending entry.
async function queueFailingEntry(payload: unknown = { items: [] }) {
  await queueAction("saveMyDayEntries", payload);
  await drainQueue({
    saveMyDayEntries: async () => {
      throw new Error("assignment removed");
    },
  });
}

afterEach(async () => {
  cleanup();
  setOnline(true);
  vi.clearAllMocks();
  await clearQueue();
});

describe("SyncStatusBadge", () => {
  it("shows Offline when navigator.onLine is false", async () => {
    setOnline(false);
    renderBadge();

    expect(await screen.findByText("Offline")).toBeInTheDocument();
  });

  it("shows a pending count when online with a non-empty, non-failing queue", async () => {
    setOnline(true);
    await queueAction("saveMyDayEntries", { items: [] });

    renderBadge();

    expect(await screen.findByText("Afventer synkronisering (1)")).toBeInTheDocument();
  });

  it("renders nothing when online with an empty queue", async () => {
    setOnline(true);

    renderBadge();

    // Not container.toBeEmptyDOMElement(): renderBadge() now wraps with
    // ToastProvider (needed for the retry/discard panel's toasts below),
    // which always renders its own empty toast-list div regardless of the
    // status indicator's own state - querying for the indicator itself is
    // what "renders nothing" actually means here.
    await waitFor(() => {
      expect(screen.queryByRole("status")).not.toBeInTheDocument();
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

    renderBadge();

    expect(await screen.findByText("Synkroniseringsfejl (1)")).toBeInTheDocument();
    expect(screen.queryByText(/afventer synkronisering/i)).not.toBeInTheDocument();
  });

  it("re-checks immediately on the online/offline window events rather than only on the poll interval", async () => {
    setOnline(false);
    renderBadge();
    expect(await screen.findByText("Offline")).toBeInTheDocument();

    await queueAction("saveMyDayEntries", { items: [] });
    setOnline(true);
    await act(async () => {
      window.dispatchEvent(new Event("online"));
    });

    expect(await screen.findByText("Afventer synkronisering (1)")).toBeInTheDocument();
  });
});

describe("SyncStatusBadge retry/discard panel (followups Task 2)", () => {
  it("renders the failing badge as a clickable button, not a plain span", async () => {
    setOnline(true);
    await queueFailingEntry();
    renderBadge();

    const badgeText = await screen.findByText("Synkroniseringsfejl (1)");
    expect(badgeText.closest("button")).not.toBeNull();
  });

  it("does not render the panel toggle when there are no failing entries (pending-only state)", async () => {
    setOnline(true);
    await queueAction("saveMyDayEntries", { items: [] });
    renderBadge();

    const badgeText = await screen.findByText("Afventer synkronisering (1)");
    expect(badgeText.closest("button")).toBeNull();
  });

  it("opens a panel listing a failing entry's type label and attempt count when clicked", async () => {
    setOnline(true);
    await queueFailingEntry();
    renderBadge();

    fireEvent.click(await screen.findByText("Synkroniseringsfejl (1)"));

    expect(await screen.findByText("Timeregistrering")).toBeInTheDocument();
    expect(screen.getByText(/1 forsøg/)).toBeInTheDocument();
  });

  it("retrying a failing entry that now succeeds removes it from the panel and updates the count", async () => {
    setOnline(true);
    await queueFailingEntry();
    saveMyDayEntriesAction.mockResolvedValueOnce(undefined);
    renderBadge();
    fireEvent.click(await screen.findByText("Synkroniseringsfejl (1)"));
    await screen.findByText("Timeregistrering");

    fireEvent.click(screen.getByText("Prøv igen"));

    await waitFor(() => expect(screen.queryByText("Timeregistrering")).not.toBeInTheDocument());
    await waitFor(() => expect(screen.queryByText(/synkroniseringsfejl/i)).not.toBeInTheDocument());
  });

  it("retrying a failing entry that fails again leaves it listed with an incremented attempt count", async () => {
    setOnline(true);
    await queueFailingEntry();
    saveMyDayEntriesAction.mockRejectedValueOnce(new Error("still rejected"));
    renderBadge();
    fireEvent.click(await screen.findByText("Synkroniseringsfejl (1)"));
    await screen.findByText(/1 forsøg/);

    fireEvent.click(screen.getByText("Prøv igen"));

    expect(await screen.findByText(/2 forsøg/)).toBeInTheDocument();
    expect(await screen.findByText("Synkroniseringsfejl (1)")).toBeInTheDocument();
  });

  it("discarding a failing entry removes it from the panel and the queue", async () => {
    setOnline(true);
    await queueFailingEntry();
    renderBadge();
    fireEvent.click(await screen.findByText("Synkroniseringsfejl (1)"));
    await screen.findByText("Timeregistrering");

    fireEvent.click(screen.getByText("Slet"));

    await waitFor(() => expect(screen.queryByText("Timeregistrering")).not.toBeInTheDocument());
    await waitFor(() => expect(screen.queryByText(/synkroniseringsfejl/i)).not.toBeInTheDocument());
  });
});
