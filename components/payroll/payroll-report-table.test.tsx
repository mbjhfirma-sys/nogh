import { describe, it, expect, vi, afterEach } from "vitest";
import { render, screen, fireEvent, waitFor } from "@testing-library/react";
import { ToastProvider } from "@/components/ui/toast";
import { PayrollReportTable } from "./payroll-report-table";
import type { PayrollReportRow } from "@/lib/data/payroll";

const markPeriodAsPaidAction = vi.fn().mockResolvedValue(undefined);
vi.mock("@/app/(owner)/loeneksport/actions", () => ({
  markPeriodAsPaidAction: (...args: unknown[]) => markPeriodAsPaidAction(...args),
}));

afterEach(() => {
  markPeriodAsPaidAction.mockClear();
});

const paidRow: PayrollReportRow = {
  userId: 1,
  name: "Mads Jensen",
  weeks: [],
  totalNormalMinutes: 2220,
  totalOvertimeMinutes: 60,
  hourlyCostRate: 250,
  overheadPercent: 20,
  totalCost: 9500,
  alreadyPaid: true,
  partiallyPaid: false,
};

const unpaidRow: PayrollReportRow = {
  userId: 2,
  name: "Peter Hansen",
  weeks: [],
  totalNormalMinutes: 2220,
  totalOvertimeMinutes: 0,
  hourlyCostRate: 250,
  overheadPercent: 20,
  totalCost: 9250,
  alreadyPaid: false,
  partiallyPaid: false,
};

const partiallyPaidRow: PayrollReportRow = {
  userId: 3,
  name: "Lars Olsen",
  weeks: [],
  totalNormalMinutes: 2220,
  totalOvertimeMinutes: 0,
  hourlyCostRate: 250,
  overheadPercent: 20,
  totalCost: 9250,
  alreadyPaid: false,
  partiallyPaid: true,
};

const missingRateRow: PayrollReportRow = {
  userId: 4,
  name: "Bo Uden Takst",
  weeks: [],
  totalNormalMinutes: 2220,
  totalOvertimeMinutes: 0,
  hourlyCostRate: null,
  overheadPercent: null,
  totalCost: null,
  alreadyPaid: false,
  partiallyPaid: false,
};

function renderTable(rows: PayrollReportRow[]) {
  return render(
    <ToastProvider>
      <PayrollReportTable rows={rows} periodStart="2026-12-15" periodEnd="2026-12-21" />
    </ToastProvider>
  );
}

describe("PayrollReportTable", () => {
  it("renders the Udbetalt badge for an alreadyPaid row and a neutral badge for an unpaid one", () => {
    renderTable([paidRow, unpaidRow]);

    expect(screen.getByText("Mads Jensen")).toBeInTheDocument();
    expect(screen.getByText("Peter Hansen")).toBeInTheDocument();
    expect(screen.getByText("Udbetalt")).toBeInTheDocument();
    expect(screen.getByText("Ikke udbetalt")).toBeInTheDocument();
  });

  it("formats minutes as comma-decimal hours (2 decimal places) and cost as da-DK kroner", () => {
    renderTable([paidRow]);

    // 2220 min = 37,00 t normal, 60 min = 1,00 t overtime, 9500 -> "9.500 kr."
    expect(screen.getByText("37,00")).toBeInTheDocument();
    expect(screen.getByText("1,00")).toBeInTheDocument();
    expect(screen.getByText("9.500 kr.")).toBeInTheDocument();
  });

  it("shows the empty-state message when there are no rows", () => {
    renderTable([]);
    expect(screen.getByText("Ingen godkendte registreringer i den valgte periode.")).toBeInTheDocument();
  });

  it("disables the Markér som udbetalt trigger button when the report has zero rows", () => {
    renderTable([]);
    expect(screen.getByRole("button", { name: "Markér som udbetalt" })).toBeDisabled();
  });

  it("shows Timepris mangler instead of a cost/rate figure when hourlyCostRate/totalCost are null", () => {
    renderTable([missingRateRow]);
    expect(screen.getByText("Timepris mangler")).toBeInTheDocument();
    expect(screen.queryByText("0 kr.")).not.toBeInTheDocument();
  });

  it("renders a distinct Delvist udbetalt badge for a partiallyPaid row, separate from Udbetalt/Ikke udbetalt", () => {
    renderTable([paidRow, unpaidRow, partiallyPaidRow]);

    expect(screen.getByText("Udbetalt")).toBeInTheDocument();
    expect(screen.getByText("Ikke udbetalt")).toBeInTheDocument();
    expect(screen.getByText("Delvist udbetalt")).toBeInTheDocument();
  });

  it("includes the non-blocking overlap note when a shown row is already paid, and omits it when none are", () => {
    renderTable([paidRow, unpaidRow]);
    fireEvent.click(screen.getByRole("button", { name: "Markér som udbetalt" }));

    expect(screen.getByText(/1 af 2 viste medarbejdere er allerede markeret som udbetalt/)).toBeInTheDocument();
  });

  it("also triggers the non-blocking overlap note when a shown row is only partiallyPaid (not alreadyPaid)", () => {
    renderTable([unpaidRow, partiallyPaidRow]);
    fireEvent.click(screen.getByRole("button", { name: "Markér som udbetalt" }));

    expect(screen.getByText(/1 af 2 viste medarbejdere er allerede markeret som udbetalt/)).toBeInTheDocument();
  });

  it("omits the overlap note, and never disables confirm, when no shown row is already paid", () => {
    renderTable([unpaidRow]);
    fireEvent.click(screen.getByRole("button", { name: "Markér som udbetalt" }));

    expect(screen.queryByText(/allerede markeret som udbetalt/)).not.toBeInTheDocument();
    const confirmButtons = screen.getAllByRole("button", { name: "Markér som udbetalt" });
    expect(confirmButtons[confirmButtons.length - 1]).not.toBeDisabled();
  });

  it("calls markPeriodAsPaidAction with the period on confirm", async () => {
    renderTable([unpaidRow]);
    fireEvent.click(screen.getByRole("button", { name: "Markér som udbetalt" }));
    const confirmButtons = screen.getAllByRole("button", { name: "Markér som udbetalt" });
    fireEvent.click(confirmButtons[confirmButtons.length - 1]);

    await waitFor(() => expect(markPeriodAsPaidAction).toHaveBeenCalledWith("2026-12-15", "2026-12-21"));
  });

  it("links the CSV download to Task 3's route for the given period", () => {
    renderTable([unpaidRow]);
    expect(screen.getByRole("link", { name: "Download CSV" })).toHaveAttribute(
      "href",
      "/loeneksport/2026-12-15/2026-12-21/csv"
    );
  });
});
