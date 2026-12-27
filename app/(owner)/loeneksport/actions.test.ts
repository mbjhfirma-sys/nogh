import { describe, it, expect, vi, beforeEach } from "vitest";

vi.mock("next/cache", () => ({ revalidatePath: vi.fn() }));
vi.mock("@/lib/realtime", () => ({ notifyChange: vi.fn() }));
vi.mock("@/lib/data/session", () => ({
  requireOwnerSession: vi.fn().mockResolvedValue({ user: { id: 1, role: "owner", organizationId: 1 } }),
}));
vi.mock("@/lib/data/payroll", () => ({
  markPeriodAsPaid: vi.fn(),
}));

import { markPeriodAsPaidAction } from "./actions";
import { markPeriodAsPaid } from "@/lib/data/payroll";
import { revalidatePath } from "next/cache";
import { notifyChange } from "@/lib/realtime";
import { requireOwnerSession } from "@/lib/data/session";

beforeEach(() => {
  vi.mocked(markPeriodAsPaid).mockReset().mockResolvedValue(undefined);
  vi.mocked(revalidatePath).mockReset();
  vi.mocked(notifyChange).mockReset();
  vi.mocked(requireOwnerSession).mockClear();
});

describe("markPeriodAsPaidAction", () => {
  it("requires an owner session, marks the period paid, then revalidates and notifies", async () => {
    await markPeriodAsPaidAction("2026-12-15", "2026-12-21");

    expect(requireOwnerSession).toHaveBeenCalled();
    expect(markPeriodAsPaid).toHaveBeenCalledWith(expect.anything(), "2026-12-15", "2026-12-21");
    expect(revalidatePath).toHaveBeenCalledWith("/loeneksport");
    expect(notifyChange).toHaveBeenCalled();
  });

  it("propagates an error from markPeriodAsPaid without revalidating or notifying", async () => {
    vi.mocked(markPeriodAsPaid).mockRejectedValue(new Error("Not authorized"));

    await expect(markPeriodAsPaidAction("2026-12-15", "2026-12-21")).rejects.toThrow("Not authorized");
    expect(revalidatePath).not.toHaveBeenCalled();
    expect(notifyChange).not.toHaveBeenCalled();
  });
});
