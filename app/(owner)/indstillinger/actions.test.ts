import { describe, it, expect, vi, beforeEach } from "vitest";

vi.mock("next/cache", () => ({ revalidatePath: vi.fn() }));
vi.mock("@/lib/realtime", () => ({ notifyChange: vi.fn() }));
vi.mock("@/lib/data/session", () => ({
  requireOwnerSession: vi.fn().mockResolvedValue({ user: { id: 1, role: "owner", organizationId: 1 } }),
}));
vi.mock("@/lib/data/settings", () => ({
  updateCompanySettings: vi.fn(),
  updateWeeklyHoursTarget: vi.fn(),
  updateBonusRatePerHour: vi.fn(),
  updatePassword: vi.fn(),
  updateOwnProfile: vi.fn(),
}));
vi.mock("@/lib/data/external-contacts", () => ({ createExternalContact: vi.fn(), deleteExternalContact: vi.fn() }));
vi.mock("@/lib/data/roles", () => ({ createRole: vi.fn(), updateRole: vi.fn(), deleteRole: vi.fn() }));

import { revalidatePath } from "next/cache";
import { createRoleAction, updateRoleAction, deleteRoleAction } from "./actions";
import { createRole, updateRole, deleteRole } from "@/lib/data/roles";

beforeEach(() => {
  vi.mocked(createRole).mockReset();
  vi.mocked(updateRole).mockReset();
  vi.mocked(deleteRole).mockReset();
  vi.mocked(revalidatePath).mockClear();
});

describe("createRoleAction", () => {
  it("calls createRole with the owner session and the given input, and revalidates the page", async () => {
    vi.mocked(createRole).mockResolvedValue({ id: 5, organizationId: 1, name: "Projektleder", createdAt: new Date() });

    const result = await createRoleAction({ name: "Projektleder", grants: [{ key: "economy.view" }] });

    expect(createRole).toHaveBeenCalledWith(
      expect.objectContaining({ user: expect.objectContaining({ role: "owner" }) }),
      { name: "Projektleder", grants: [{ key: "economy.view" }] }
    );
    expect(result.error).toBeUndefined();
    expect(revalidatePath).toHaveBeenCalledWith("/indstillinger");
  });

  it("returns the thrown error's message", async () => {
    vi.mocked(createRole).mockRejectedValue(new Error("Role name already in use"));
    const result = await createRoleAction({ name: "X", grants: [] });
    expect(result.error).toBe("Role name already in use");
  });
});

describe("updateRoleAction", () => {
  it("calls updateRole with the role id and input, and revalidates the page", async () => {
    vi.mocked(updateRole).mockResolvedValue({ id: 5, organizationId: 1, name: "Projektleder", createdAt: new Date(), grants: [] });

    const result = await updateRoleAction(5, { grants: [{ key: "hours.approve", scope: "all" }] });

    expect(updateRole).toHaveBeenCalledWith(expect.anything(), 5, { grants: [{ key: "hours.approve", scope: "all" }] });
    expect(result.error).toBeUndefined();
    expect(revalidatePath).toHaveBeenCalledWith("/indstillinger");
  });
});

describe("deleteRoleAction", () => {
  it("calls deleteRole with the role id and revalidates both settings and the employee list", async () => {
    vi.mocked(deleteRole).mockResolvedValue(undefined);

    const result = await deleteRoleAction(5);

    expect(deleteRole).toHaveBeenCalledWith(expect.anything(), 5);
    expect(result).toEqual({});
    expect(revalidatePath).toHaveBeenCalledWith("/indstillinger");
    expect(revalidatePath).toHaveBeenCalledWith("/medarbejdere");
  });
});
