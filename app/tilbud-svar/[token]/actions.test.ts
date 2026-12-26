import { describe, it, expect, vi, beforeEach } from "vitest";

vi.mock("next/cache", () => ({ revalidatePath: vi.fn() }));
vi.mock("next/headers", () => ({ headers: vi.fn() }));
vi.mock("@/lib/realtime", () => ({ notifyChange: vi.fn() }));
vi.mock("@/lib/data/quotes", () => ({
  QUOTE_RESPONSE_INVALID: "Tilbuddet kan ikke findes, eller er allerede besvaret",
  acceptQuoteByToken: vi.fn(),
  rejectQuoteByToken: vi.fn(),
}));

import { revalidatePath } from "next/cache";
import { headers } from "next/headers";
import { acceptQuoteByToken, rejectQuoteByToken } from "@/lib/data/quotes";
import { notifyChange } from "@/lib/realtime";
import { acceptQuoteAction, rejectQuoteAction } from "./actions";

function mockHeaders(entries: Record<string, string> = {}) {
  vi.mocked(headers).mockResolvedValue(new Headers(entries) as never);
}

describe("acceptQuoteAction", () => {
  beforeEach(() => {
    vi.mocked(acceptQuoteByToken).mockReset();
    vi.mocked(revalidatePath).mockClear();
    vi.mocked(notifyChange).mockClear();
    mockHeaders({ "x-forwarded-for": "203.0.113.5" });
  });

  it("calls acceptQuoteByToken with the token, name, and the caller's IP, and returns success", async () => {
    const result = { quote: { id: 1, status: "accepted" }, project: { id: 9 } } as never;
    vi.mocked(acceptQuoteByToken).mockResolvedValueOnce(result);

    const outcome = await acceptQuoteAction("tok-123", "Jens Jensen");

    expect(acceptQuoteByToken).toHaveBeenCalledWith("tok-123", "Jens Jensen", "203.0.113.5");
    expect(outcome.data).toEqual(result);
    expect(outcome.error).toBeUndefined();
    expect(revalidatePath).toHaveBeenCalledWith("/tilbud-svar/tok-123");
    expect(notifyChange).toHaveBeenCalledTimes(1);
  });

  it("falls back to \"unknown\" when x-forwarded-for is absent, without throwing", async () => {
    mockHeaders({});
    vi.mocked(acceptQuoteByToken).mockResolvedValueOnce({
      quote: { id: 1, status: "accepted" },
      project: { id: 9 },
    } as never);

    await acceptQuoteAction("tok-123", "Jens Jensen");

    expect(acceptQuoteByToken).toHaveBeenCalledWith("tok-123", "Jens Jensen", "unknown");
  });

  it("returns a clean error, never an unhandled throw, for an invalid or already-responded token", async () => {
    vi.mocked(acceptQuoteByToken).mockRejectedValueOnce(
      new Error("Tilbuddet kan ikke findes, eller er allerede besvaret")
    );

    const outcome = await acceptQuoteAction("bad-token", "Jens Jensen");

    expect(outcome.error).toBe("Tilbuddet kan ikke findes, eller er allerede besvaret");
    expect(outcome.data).toBeUndefined();
    expect(revalidatePath).not.toHaveBeenCalled();
    expect(notifyChange).not.toHaveBeenCalled();
  });
});

describe("rejectQuoteAction", () => {
  beforeEach(() => {
    vi.mocked(rejectQuoteByToken).mockReset();
    vi.mocked(revalidatePath).mockClear();
    vi.mocked(notifyChange).mockClear();
    mockHeaders({ "x-forwarded-for": "203.0.113.5" });
  });

  it("calls rejectQuoteByToken with the token, name, IP, and an optional reason", async () => {
    const rejected = { id: 1, status: "rejected" } as never;
    vi.mocked(rejectQuoteByToken).mockResolvedValueOnce(rejected);

    const outcome = await rejectQuoteAction("tok-456", "Mette Nielsen", "For dyrt");

    expect(rejectQuoteByToken).toHaveBeenCalledWith("tok-456", "Mette Nielsen", "203.0.113.5", "For dyrt");
    expect(outcome.data).toEqual(rejected);
    expect(revalidatePath).toHaveBeenCalledWith("/tilbud-svar/tok-456");
    expect(notifyChange).toHaveBeenCalledTimes(1);
  });

  it("passes undefined when no reason is given", async () => {
    vi.mocked(rejectQuoteByToken).mockResolvedValueOnce({ id: 1, status: "rejected" } as never);

    await rejectQuoteAction("tok-456", "Mette Nielsen");

    expect(rejectQuoteByToken).toHaveBeenCalledWith("tok-456", "Mette Nielsen", "203.0.113.5", undefined);
  });

  it("returns a clean error, never an unhandled throw, for an invalid or already-responded token", async () => {
    vi.mocked(rejectQuoteByToken).mockRejectedValueOnce(
      new Error("Tilbuddet kan ikke findes, eller er allerede besvaret")
    );

    const outcome = await rejectQuoteAction("bad-token", "Mette Nielsen");

    expect(outcome.error).toBe("Tilbuddet kan ikke findes, eller er allerede besvaret");
    expect(outcome.data).toBeUndefined();
    expect(revalidatePath).not.toHaveBeenCalled();
    expect(notifyChange).not.toHaveBeenCalled();
  });
});

describe("unexpected failures", () => {
  it.each([
    ["acceptQuoteAction", () => vi.mocked(acceptQuoteByToken), () => acceptQuoteAction("tok", "Jens")],
    ["rejectQuoteAction", () => vi.mocked(rejectQuoteByToken), () => rejectQuoteAction("tok", "Jens")],
  ] as const)("%s never shows an internal error message to the customer", async (_name, dataFn, act) => {
    const consoleError = vi.spyOn(console, "error").mockImplementation(() => {});
    mockHeaders({});
    const internal = new Error('Failed query: update "quotes" set ...');
    dataFn().mockRejectedValueOnce(internal);

    const outcome = await act();

    expect(outcome.error).toBe("Noget gik galt. Prøv igen, eller kontakt virksomheden bag tilbuddet.");
    expect(outcome.data).toBeUndefined();
    // Hidden from the customer, but not from us.
    expect(consoleError).toHaveBeenCalledWith(expect.any(String), internal);
    consoleError.mockRestore();
  });
});
