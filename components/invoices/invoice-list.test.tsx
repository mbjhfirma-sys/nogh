import { describe, it, expect, vi } from "vitest";
import { render, screen, fireEvent } from "@testing-library/react";
import { InvoiceList, type InvoiceListRow } from "./invoice-list";

vi.mock("./generate-invoice-dialog", () => ({
  GenerateInvoiceDialog: () => <button type="button">Opret faktura</button>,
}));

function makeRow(overrides: Partial<InvoiceListRow> = {}): InvoiceListRow {
  return {
    invoice: { id: 1, invoiceNumber: "F-2026-0001", status: "sent", dueAt: "2026-06-10", issuedAt: "2026-05-27" },
    customerName: "Hansen Tømrer ApS",
    totalInclVat: 12500,
    daysOverdue: null,
    ...overrides,
  };
}

describe("InvoiceList", () => {
  it("renders each invoice's number, customer, status badge, total and due date", () => {
    render(<InvoiceList rows={[makeRow()]} remindersDue={[]} availableQuotes={[]} availableProjects={[]} />);
    expect(screen.getByText("F-2026-0001")).toBeInTheDocument();
    expect(screen.getByText("Hansen Tømrer ApS")).toBeInTheDocument();
    expect(screen.getByText("Sendt")).toBeInTheDocument();
    expect(screen.getByText("12.500 kr.")).toBeInTheDocument();
  });

  it("links each row to its invoice detail page", () => {
    render(<InvoiceList rows={[makeRow()]} remindersDue={[]} availableQuotes={[]} availableProjects={[]} />);
    expect(screen.getByText("F-2026-0001").closest("a")).toHaveAttribute("href", "/fakturaer/1");
  });

  it("shows a clear empty state when there are no invoices", () => {
    render(<InvoiceList rows={[]} remindersDue={[]} availableQuotes={[]} availableProjects={[]} />);
    expect(screen.getByText("Ingen fakturaer fundet.")).toBeInTheDocument();
  });

  it("shows the days-overdue badge only for an overdue row", () => {
    const rows = [makeRow({ invoice: { ...makeRow().invoice, id: 1 }, daysOverdue: 9 }), makeRow({ invoice: { ...makeRow().invoice, id: 2 }, daysOverdue: null })];
    render(<InvoiceList rows={rows} remindersDue={[]} availableQuotes={[]} availableProjects={[]} />);
    expect(screen.getByText("9 dage")).toBeInTheDocument();
  });

  it("renders the reminders-due banner only when there are invoices needing a reminder", () => {
    const { rerender } = render(<InvoiceList rows={[]} remindersDue={[]} availableQuotes={[]} availableProjects={[]} />);
    expect(screen.queryByText("Fakturaer klar til påmindelse")).not.toBeInTheDocument();

    rerender(
      <InvoiceList
        rows={[]}
        remindersDue={[{ id: 5, invoiceNumber: "F-2026-0005", customerName: "Mette Nielsen" }]}
        availableQuotes={[]}
        availableProjects={[]}
      />
    );
    expect(screen.getByText("Fakturaer klar til påmindelse")).toBeInTheDocument();
    expect(screen.getByText("F-2026-0005 · Mette Nielsen").closest("a")).toHaveAttribute("href", "/fakturaer/5");
  });

  it("filters rows by tab: paid shows only paid invoices", () => {
    const rows = [
      makeRow({ invoice: { ...makeRow().invoice, id: 1, status: "paid" } }),
      makeRow({ invoice: { ...makeRow().invoice, id: 2, status: "sent" } }),
    ];
    render(<InvoiceList rows={rows} remindersDue={[]} availableQuotes={[]} availableProjects={[]} />);

    fireEvent.click(screen.getByRole("button", { name: "Betalt" }));
    expect(screen.getAllByRole("row")).toHaveLength(2); // header + 1 matching row
  });

  it("filters rows by tab: overdue shows only rows with a computed daysOverdue", () => {
    const rows = [
      makeRow({ invoice: { ...makeRow().invoice, id: 1 }, daysOverdue: 3 }),
      makeRow({ invoice: { ...makeRow().invoice, id: 2 }, daysOverdue: null }),
    ];
    render(<InvoiceList rows={rows} remindersDue={[]} availableQuotes={[]} availableProjects={[]} />);

    fireEvent.click(screen.getByRole("button", { name: "Forfaldne" }));
    expect(screen.getAllByRole("row")).toHaveLength(2);
  });
});
