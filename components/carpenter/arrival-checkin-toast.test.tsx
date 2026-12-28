// jsdom has no native IndexedDB - getQueuedPayloadBySupersedeKey/callOrQueue
// below go through the real lib/offline-queue.ts (not mocked), same reasoning
// as components/carpenter/tally-card.test.tsx.
import "fake-indexeddb/auto";
import { describe, it, expect, vi, afterEach } from "vitest";
import { render, screen, fireEvent, cleanup, act, waitFor } from "@testing-library/react";
import { ToastProvider } from "@/components/ui/toast";
import { ArrivalCheckinToast } from "./arrival-checkin-toast";
import { saveMyDayEntriesAction } from "@/app/(carpenter)/hjem/actions";
import { clearQueue, queueAction } from "@/lib/offline-queue";
import { copenhagenDateString } from "@/lib/time";

const TODAY = copenhagenDateString(new Date());

const refresh = vi.fn();
vi.mock("next/navigation", () => ({
  useRouter: () => ({ refresh }),
}));

vi.mock("@/app/(carpenter)/hjem/actions", () => ({
  saveMyDayEntriesAction: vi.fn().mockResolvedValue(undefined),
}));

const candidate = { projectId: 1, projectName: "Villavej 12", lat: 55.6761, lng: 12.5683 };
const farAway = { lat: 0, lng: 0 };

function renderToast(overrides: Partial<React.ComponentProps<typeof ArrivalCheckinToast>> = {}) {
  return render(
    <ToastProvider>
      <ArrivalCheckinToast candidates={[candidate]} savedEntries={[]} date={TODAY} {...overrides} />
    </ToastProvider>
  );
}

function makePosition(point: { lat: number; lng: number }): GeolocationPosition {
  return { coords: { latitude: point.lat, longitude: point.lng } } as GeolocationPosition;
}

let successCallback: PositionCallback;
let watchPositionMock: ReturnType<typeof vi.fn>;
let clearWatchMock: ReturnType<typeof vi.fn>;

function stubGeolocation() {
  watchPositionMock = vi.fn((success: PositionCallback) => {
    successCallback = success;
    return 1;
  });
  clearWatchMock = vi.fn();
  Object.defineProperty(window.navigator, "geolocation", {
    configurable: true,
    value: { watchPosition: watchPositionMock, clearWatch: clearWatchMock },
  });
}

afterEach(async () => {
  cleanup();
  vi.clearAllMocks();
  // @ts-expect-error - cleaning up the test-only stub between tests.
  delete window.navigator.geolocation;
  await clearQueue();
});

describe("ArrivalCheckinToast", () => {
  it("renders the toast when a watchPosition update matches a candidate within range", () => {
    stubGeolocation();
    renderToast();

    expect(screen.queryByText(/Jeg er ankommet til/)).not.toBeInTheDocument();

    act(() => successCallback(makePosition(candidate)));

    expect(screen.getByText(/Jeg er ankommet til Villavej 12/)).toBeInTheDocument();
  });

  it("does not render when no candidate is within range", () => {
    stubGeolocation();
    renderToast();

    act(() => successCallback(makePosition(farAway)));

    expect(screen.queryByText(/Jeg er ankommet til/)).not.toBeInTheDocument();
  });

  it("dismissing hides the toast without calling watchPosition again for the same match", () => {
    stubGeolocation();
    renderToast();

    act(() => successCallback(makePosition(candidate)));
    expect(screen.getByText(/Jeg er ankommet til Villavej 12/)).toBeInTheDocument();
    expect(watchPositionMock).toHaveBeenCalledTimes(1);

    fireEvent.click(screen.getByLabelText("Luk"));
    expect(screen.queryByText(/Jeg er ankommet til/)).not.toBeInTheDocument();

    // A further GPS update reporting the same match must not bring the
    // toast back, and must not re-subscribe to watchPosition to achieve that.
    act(() => successCallback(makePosition(candidate)));
    expect(screen.queryByText(/Jeg er ankommet til/)).not.toBeInTheDocument();
    expect(watchPositionMock).toHaveBeenCalledTimes(1);
  });

  it("accepting merges a new entry for the matched project alongside today's existing saved entries", async () => {
    stubGeolocation();
    renderToast({ savedEntries: [{ projectId: 2, extraWorkCaseId: null, name: "Skolegade 4", hours: 3 }] });

    act(() => successCallback(makePosition(candidate)));
    // getQueuedPayloadBySupersedeKey/callOrQueue now chain two real
    // IndexedDB round trips (via fake-indexeddb) before saveMyDayEntriesAction
    // runs - fake-indexeddb's continuations don't reliably settle within a
    // single `await act(async () => {...})` microtask flush, so this polls
    // instead (same pattern tally-card.test.tsx already uses for its own
    // real-offline-queue assertions).
    fireEvent.click(screen.getByRole("button", { name: /Tilføj/ }));

    await waitFor(() =>
      expect(saveMyDayEntriesAction).toHaveBeenCalledWith(
        [
          { projectId: 2, hours: 3 },
          { projectId: 1, hours: 1 },
        ],
        TODAY
      )
    );
    expect(refresh).toHaveBeenCalled();
  });

  it("accepting a project already among today's saved entries just dismisses, without re-saving", async () => {
    stubGeolocation();
    renderToast({ savedEntries: [{ projectId: 1, extraWorkCaseId: null, name: "Villavej 12", hours: 2 }] });

    act(() => successCallback(makePosition(candidate)));
    fireEvent.click(screen.getByRole("button", { name: /Tilføj/ }));

    await waitFor(() => expect(screen.queryByText(/Jeg er ankommet til/)).not.toBeInTheDocument());
    expect(saveMyDayEntriesAction).not.toHaveBeenCalled();
  });

  it("merges into a still-queued same-day save instead of the stale savedEntries prop, when one exists", async () => {
    await queueAction(
      "saveMyDayEntries",
      { items: [{ projectId: 5, hours: 2 }], date: TODAY },
      { supersedeKey: `saveMyDayEntries:${TODAY}` }
    );
    stubGeolocation();
    // The stale prop still claims projectId 2 - the queued state (projectId
    // 5) must win, since that's what will actually land on the server.
    renderToast({ savedEntries: [{ projectId: 2, extraWorkCaseId: null, name: "Skolegade 4", hours: 3 }] });

    act(() => successCallback(makePosition(candidate)));
    fireEvent.click(screen.getByRole("button", { name: /Tilføj/ }));

    await waitFor(() =>
      expect(saveMyDayEntriesAction).toHaveBeenCalledWith(
        [
          { projectId: 5, hours: 2 },
          { projectId: 1, hours: 1 },
        ],
        TODAY
      )
    );
  });

  it("shows a success confirmation after accepting, so the carpenter knows the tap registered", async () => {
    stubGeolocation();
    renderToast();

    act(() => successCallback(makePosition(candidate)));
    await act(async () => {
      fireEvent.click(screen.getByRole("button", { name: /Tilføj/ }));
    });

    expect(await screen.findByText(/1 time registreret på Villavej 12/)).toBeInTheDocument();
  });

  it("declines to check in and shows an error toast when the rendered page is a different calendar day than today (final-review finding C1)", async () => {
    stubGeolocation();
    // A service-worker-cached page from a prior day: `date` was baked into
    // the server-rendered HTML then, not now - writing against it would log
    // the GPS check-in under the wrong day.
    renderToast({ date: "2020-01-01" });

    act(() => successCallback(makePosition(candidate)));
    await act(async () => {
      fireEvent.click(screen.getByRole("button", { name: /Tilføj/ }));
    });

    expect(saveMyDayEntriesAction).not.toHaveBeenCalled();
    expect(await screen.findByText(/forældet/i)).toBeInTheDocument();
    expect(screen.queryByText(/Jeg er ankommet til/)).not.toBeInTheDocument();
  });
});
