// jsdom has no native IndexedDB - the offline/fallback branches below go
// through the real lib/offline-queue.ts (not mocked), same reasoning as
// components/carpenter/tally-card.test.tsx.
import "fake-indexeddb/auto";
import { describe, it, expect, vi, afterEach } from "vitest";
import { render, screen, fireEvent, cleanup, waitFor } from "@testing-library/react";
import { clearQueue, listQueueEntries } from "@/lib/offline-queue";
import { OfflineNoteList } from "./offline-note-list";
import { addNoteAction } from "@/app/(carpenter)/mine-projekter/[id]/noter/actions";

vi.mock("@/app/(carpenter)/mine-projekter/[id]/noter/actions", () => ({
  addNoteAction: vi.fn(),
}));

function setOnline(value: boolean) {
  Object.defineProperty(navigator, "onLine", { value, configurable: true });
}

function renderList() {
  return render(<OfflineNoteList projectId={5} initialNotes={[]} userName="Mads Jensen" />);
}

function typeAndSubmit(body: string) {
  fireEvent.change(screen.getByPlaceholderText("Skriv en note..."), { target: { value: body } });
  fireEvent.click(screen.getByText("Tilføj"));
}

afterEach(async () => {
  cleanup();
  vi.clearAllMocks();
  setOnline(true);
  await clearQueue();
});

describe("OfflineNoteList", () => {
  it("returns the server note directly on a successful live save while online", async () => {
    setOnline(true);
    const serverNote = { id: 42, body: "Husk skruer", createdAt: new Date(), userName: "Mads Jensen" };
    vi.mocked(addNoteAction).mockResolvedValue(serverNote);
    renderList();

    typeAndSubmit("Husk skruer");

    expect(await screen.findByText("Husk skruer")).toBeInTheDocument();
    expect(await listQueueEntries()).toHaveLength(0);
  });

  it("falls back to queuing when the live save throws while navigator.onLine is true, instead of letting the error propagate", async () => {
    setOnline(true);
    vi.mocked(addNoteAction).mockRejectedValue(new Error("network blip"));
    renderList();

    typeAndSubmit("Husk skruer");

    await waitFor(async () => expect(await listQueueEntries()).toHaveLength(1));
    const [entry] = await listQueueEntries();
    expect(entry.type).toBe("addNote");
    expect(entry.payload).toMatchObject({ projectId: 5, body: "Husk skruer" });
    // The optimistic row still shows up, even though nothing reached the server.
    expect(await screen.findByText("Husk skruer")).toBeInTheDocument();
  });

  it("queues directly, without attempting a live call, when navigator.onLine is false", async () => {
    setOnline(false);
    renderList();

    typeAndSubmit("Husk skruer");

    await waitFor(async () => expect(await listQueueEntries()).toHaveLength(1));
    expect(addNoteAction).not.toHaveBeenCalled();
  });

  it("reuses the same idempotencyKey for the queued fallback as the failed live attempt used", async () => {
    setOnline(true);
    vi.mocked(addNoteAction).mockRejectedValue(new Error("network blip"));
    renderList();

    typeAndSubmit("Husk skruer");

    await waitFor(async () => expect(await listQueueEntries()).toHaveLength(1));
    const [, , liveIdempotencyKey] = vi.mocked(addNoteAction).mock.calls[0];
    const [entry] = await listQueueEntries();
    const queuedPayload = entry.payload as { idempotencyKey: string };
    expect(queuedPayload.idempotencyKey).toBe(liveIdempotencyKey);
    expect(queuedPayload.idempotencyKey).toEqual(expect.any(String));
  });

  it("still saves a note when online over an insecure context (plain HTTP via a LAN IP, where crypto.randomUUID is undefined)", async () => {
    vi.stubGlobal("crypto", { getRandomValues: globalThis.crypto.getRandomValues.bind(globalThis.crypto) });
    setOnline(true);
    const serverNote = { id: 43, body: "Husk skruer", createdAt: new Date(), userName: "Mads Jensen" };
    vi.mocked(addNoteAction).mockResolvedValue(serverNote);
    renderList();

    typeAndSubmit("Husk skruer");

    expect(await screen.findByText("Husk skruer")).toBeInTheDocument();
    vi.unstubAllGlobals();
  });
});
