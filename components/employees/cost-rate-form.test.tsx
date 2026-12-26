import { describe, it, expect, vi, beforeEach } from "vitest";
import { render, screen, cleanup, fireEvent, waitFor } from "@testing-library/react";
import { CostRateForm } from "./cost-rate-form";

vi.mock("@/app/(owner)/medarbejdere/actions", () => ({ setCostRateAction: vi.fn() }));
vi.mock("@/components/ui/toast", () => ({ useToast: () => ({ showToast: vi.fn() }) }));
vi.mock("next/navigation", () => ({ useRouter: () => ({ refresh: vi.fn() }) }));

import { setCostRateAction } from "@/app/(owner)/medarbejdere/actions";

describe("CostRateForm", () => {
  beforeEach(() => {
    cleanup();
    vi.mocked(setCostRateAction).mockReset().mockResolvedValue(undefined);
  });

  it("shows the current rate read-only when one exists", () => {
    render(<CostRateForm employeeId={7} currentRate={{ hourlyCostRate: 220, overheadPercent: 32, effectiveFrom: "2026-01-01" }} />);
    expect(screen.getByText(/220/)).toBeInTheDocument();
    expect(screen.getByText(/32/)).toBeInTheDocument();
  });

  it("shows a placeholder when no rate has been set yet", () => {
    render(<CostRateForm employeeId={7} currentRate={null} />);
    expect(screen.getByText("Ingen timepris sat endnu.")).toBeInTheDocument();
  });

  it("calls setCostRateAction with the entered values on submit", async () => {
    render(<CostRateForm employeeId={7} currentRate={null} />);

    fireEvent.change(screen.getByLabelText("Timepris (kr)"), { target: { value: "220" } });
    fireEvent.change(screen.getByLabelText("Overhead (%)"), { target: { value: "32" } });
    fireEvent.change(screen.getByLabelText("Gældende fra"), { target: { value: "2026-02-01" } });
    fireEvent.click(screen.getByRole("button", { name: "Gem" }));

    await waitFor(() =>
      expect(setCostRateAction).toHaveBeenCalledWith(7, { hourlyCostRate: 220, overheadPercent: 32, effectiveFrom: "2026-02-01" })
    );
  });
});
