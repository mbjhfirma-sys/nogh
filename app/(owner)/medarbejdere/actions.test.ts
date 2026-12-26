import { describe, it, expect, vi, beforeEach } from "vitest";

vi.mock("next/cache", () => ({ revalidatePath: vi.fn() }));
vi.mock("@/lib/data/session", () => ({
  requireOwnerSession: vi.fn().mockResolvedValue({ user: { id: 1, role: "owner", organizationId: 1 } }),
}));
vi.mock("@/lib/data/users", () => ({
  createCarpenter: vi.fn(),
  resetCarpenterPassword: vi.fn(),
  updateCarpenterUsername: vi.fn(),
  setCarpenterArchived: vi.fn(),
}));
vi.mock("@/lib/data/roles", () => ({ assignRoleToUser: vi.fn() }));
vi.mock("@/lib/data/cost-rates", () => ({ setUserCostRate: vi.fn() }));

import { revalidatePath } from "next/cache";
import { assignRoleAction, setCostRateAction } from "./actions";
import { assignRoleToUser } from "@/lib/data/roles";
import { setUserCostRate } from "@/lib/data/cost-rates";

beforeEach(() => {
  vi.mocked(assignRoleToUser).mockReset();
  vi.mocked(setUserCostRate).mockReset();
  vi.mocked(revalidatePath).mockClear();
});

describe("assignRoleAction", () => {
  it("calls assignRoleToUser with the owner session, userId and roleId, and revalidates the profile", async () => {
    vi.mocked(assignRoleToUser).mockResolvedValue(undefined);

    await assignRoleAction(7, 3);

    expect(assignRoleToUser).toHaveBeenCalledWith(expect.objectContaining({ user: expect.objectContaining({ role: "owner" }) }), 7, 3);
    expect(revalidatePath).toHaveBeenCalledWith("/medarbejdere");
    expect(revalidatePath).toHaveBeenCalledWith("/medarbejdere/7");
  });

  it("supports clearing a role back to the baseline with roleId: null", async () => {
    vi.mocked(assignRoleToUser).mockResolvedValue(undefined);
    await assignRoleAction(7, null);
    expect(assignRoleToUser).toHaveBeenCalledWith(expect.anything(), 7, null);
  });

  it("propagates a thrown error rather than swallowing it", async () => {
    vi.mocked(assignRoleToUser).mockRejectedValue(new Error("Role not found"));
    await expect(assignRoleAction(7, 99)).rejects.toThrow("Role not found");
  });
});

describe("setCostRateAction", () => {
  it("calls setUserCostRate with the owner session, userId and input, and revalidates the profile", async () => {
    vi.mocked(setUserCostRate).mockResolvedValue(undefined);
    const input = { hourlyCostRate: 220, overheadPercent: 32, effectiveFrom: "2026-01-01" };

    await setCostRateAction(7, input);

    expect(setUserCostRate).toHaveBeenCalledWith(expect.objectContaining({ user: expect.objectContaining({ role: "owner" }) }), 7, input);
    expect(revalidatePath).toHaveBeenCalledWith("/medarbejdere/7");
  });
  // (not revalidating "/medarbejdere" here - the employee list doesn't show cost rate)
});
