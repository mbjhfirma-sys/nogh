import { describe, it, expect, vi, beforeEach } from "vitest";
import { render, screen, cleanup, fireEvent, waitFor } from "@testing-library/react";
import { ToastProvider } from "@/components/ui/toast";
import { PERMISSION_KEYS } from "@/lib/permissions";

vi.mock("@/app/(owner)/indstillinger/actions", () => ({
  createRoleAction: vi.fn(),
  updateRoleAction: vi.fn(),
  deleteRoleAction: vi.fn(),
}));
vi.mock("next/navigation", () => ({ useRouter: () => ({ refresh: vi.fn() }) }));

import { RolesPanel } from "./roles-panel";
import { createRoleAction } from "@/app/(owner)/indstillinger/actions";

function renderPanel(roles: Parameters<typeof RolesPanel>[0]["roles"] = []) {
  return render(
    <ToastProvider>
      <RolesPanel roles={roles} />
    </ToastProvider>
  );
}

describe("RolesPanel", () => {
  beforeEach(() => {
    cleanup();
    vi.mocked(createRoleAction).mockReset();
  });

  it("renders a checkbox for every PERMISSION_KEYS entry in the create-role form", () => {
    renderPanel();
    for (const entry of PERMISSION_KEYS) {
      expect(screen.getByRole("checkbox", { name: entry.label })).toBeInTheDocument();
    }
  });

  it("calls createRoleAction with the entered name and checked grants on submit", async () => {
    vi.mocked(createRoleAction).mockResolvedValue({
      role: { id: 1, organizationId: 1, name: "Ny rolle", createdAt: new Date(), grants: [{ key: "economy.view", scope: null }] },
    });
    renderPanel();

    fireEvent.change(screen.getByPlaceholderText("Navn på ny rolle"), { target: { value: "Ny rolle" } });
    fireEvent.click(screen.getByRole("checkbox", { name: "Se økonomi" }));
    fireEvent.click(screen.getByRole("button", { name: "Opret rolle" }));

    await waitFor(() =>
      expect(createRoleAction).toHaveBeenCalledWith({ name: "Ny rolle", grants: [{ key: "economy.view" }] })
    );
  });

  it("lists an existing role's name and offers a delete button for it", () => {
    renderPanel([{ id: 9, name: "Bogholder", grants: [] }]);
    expect(screen.getByText("Bogholder")).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "Slet Bogholder" })).toBeInTheDocument();
  });
});
