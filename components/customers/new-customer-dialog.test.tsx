import { describe, it, expect, vi } from "vitest";
import { render, screen, fireEvent } from "@testing-library/react";
import { NewCustomerDialog } from "./new-customer-dialog";
import { lookupCvrAction } from "@/app/(owner)/kunder/actions";

vi.mock("@/components/ui/toast", () => ({ useToast: () => ({ showToast: vi.fn() }) }));
vi.mock("@/app/(owner)/kunder/actions", () => ({ createCustomerAction: vi.fn(), lookupCvrAction: vi.fn() }));

describe("NewCustomerDialog", () => {
  it("drops a looked-up address when the CVR changes, and locks the CVR while a lookup is running", async () => {
    let resolveLookup!: (result: { data: { name: string; address: string } }) => void;
    vi.mocked(lookupCvrAction).mockReturnValue(new Promise((resolve) => (resolveLookup = resolve)));
    const { container } = render(<NewCustomerDialog />);
    fireEvent.click(screen.getByText("Ny kunde"));
    const cvr = () => container.querySelector<HTMLInputElement>('input[name="cvr"]')!;
    const hiddenAddress = () => container.querySelector('input[name="lookedUpAddress"]');

    fireEvent.change(cvr(), { target: { value: "12345678" } });
    fireEvent.click(screen.getByText("Slå op"));
    expect(cvr().readOnly).toBe(true);
    resolveLookup({ data: { name: "Test A/S", address: "Testvej 1" } });
    await screen.findByText("Adresse fundet: Testvej 1");
    expect(hiddenAddress()).toHaveValue("Testvej 1");
    expect(cvr().readOnly).toBe(false);

    fireEvent.change(cvr(), { target: { value: "12345679" } });
    expect(hiddenAddress()).toBeNull();
    expect(screen.queryByText("Adresse fundet: Testvej 1")).not.toBeInTheDocument();
  });
});
