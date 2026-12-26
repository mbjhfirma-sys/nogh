import { describe, it, expect, vi, beforeEach } from "vitest";
import { render, screen, cleanup, fireEvent, waitFor } from "@testing-library/react";
import { RolePicker } from "./role-picker";

vi.mock("@/app/(owner)/medarbejdere/actions", () => ({ assignRoleAction: vi.fn() }));
vi.mock("@/components/ui/toast", () => ({ useToast: () => ({ showToast: vi.fn() }) }));
vi.mock("next/navigation", () => ({ useRouter: () => ({ refresh: vi.fn() }) }));

import { assignRoleAction } from "@/app/(owner)/medarbejdere/actions";

const roles = [
  { id: 1, name: "Projektleder" },
  { id: 2, name: "Bogholder" },
];

describe("RolePicker", () => {
  beforeEach(() => {
    cleanup();
    vi.mocked(assignRoleAction).mockReset().mockResolvedValue(undefined);
  });

  it("offers a baseline option mapping to null, plus every role", () => {
    render(<RolePicker employeeId={7} roles={roles} currentRoleId={null} />);
    const select = screen.getByRole("combobox") as HTMLSelectElement;
    const optionLabels = Array.from(select.options).map((o) => o.textContent);
    expect(optionLabels).toEqual(["Ingen (standard)", "Projektleder", "Bogholder"]);
    expect(select.value).toBe("");
  });

  it("calls assignRoleAction with the employee id and the selected role id on change", async () => {
    render(<RolePicker employeeId={7} roles={roles} currentRoleId={null} />);
    fireEvent.change(screen.getByRole("combobox"), { target: { value: "2" } });
    await waitFor(() => expect(assignRoleAction).toHaveBeenCalledWith(7, 2));
  });

  it("calls assignRoleAction with null when switching back to the baseline", async () => {
    render(<RolePicker employeeId={7} roles={roles} currentRoleId={1} />);
    fireEvent.change(screen.getByRole("combobox"), { target: { value: "" } });
    await waitFor(() => expect(assignRoleAction).toHaveBeenCalledWith(7, null));
  });
});
