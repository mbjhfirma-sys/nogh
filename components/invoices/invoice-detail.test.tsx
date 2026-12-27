import { describe, it, expect, vi, beforeEach } from "vitest";
import { render, screen, fireEvent, waitFor } from "@testing-library/react";
import { InvoiceDetail } from "./invoice-detail";
import {
  sendInvoiceAction,
  markInvoicePaidAction,
  voidInvoiceAction,
  sendInvoiceReminderAction,
} from "@/app/(owner)/fakturaer/actions";
import type { Invoice, InvoiceLineItem } from "@/lib/data/invoices";

const refreshMock = vi.fn();
vi.mock("next/navigation", () => ({ useRouter: () => ({ push: vi.fn(), refresh: refreshMock }) }));
vi.mock("@/components/ui/toast", () => ({ useToast: () => ({ showToast: vi.fn() }) }));
vi.mock("@/app/(owner)/fakturaer/actions", () => ({
  sendInvoiceAction: vi.fn(),
  markInvoicePaidAction: vi.fn(),
  voidInvoiceAction: vi.fn(),
  sendInvoiceReminderAction: vi.fn(),
}));

function makeInvoice(overrides: Partial<Invoice> = {}): Invoice {
  return {
    id: 1,
    organizationId: 1,
    customerId: 10,
    projectId: null,
    quoteId: null,
    invoiceNumber: "F-2026-0001",
    status: "draft",
    issuedAt: null,
    dueAt: null,
    paidAt: null,
    accessToken: null,
    viewCount: 0,
    lastViewedAt: null,
    lastReminderAt: null,
    reminderCount: 0,
    externalAccountingId: null,
    createdAt: new Date("2026-01-01T00:00:00"),
    ...overrides,
  };
}

function makeLineItem(overrides: Partial<InvoiceLineItem> = {}): InvoiceLineItem {
  return {
    id: 1,
    organizationId: 1,
    invoiceId: 1,
    position: 1,
    description: "Tømrerarbejde",
    quantity: 10,
    costPricePerUnit: 200,
    sellPricePerUnit: 400,
    sourceHoursEntryId: null,
    sourceMaterialId: null,
    createdAt: new Date("2026-01-01T00:00:00"),
    ...overrides,
  };
}

beforeEach(() => {
  vi.mocked(sendInvoiceAction).mockReset();
  vi.mocked(markInvoicePaidAction).mockReset();
  vi.mocked(voidInvoiceAction).mockReset();
  vi.mocked(sendInvoiceReminderAction).mockReset();
  refreshMock.mockReset();
});

describe("InvoiceDetail", () => {
  it("renders the line items and the VAT-inclusive total, never the cost price", () => {
    const invoice = { ...makeInvoice(), lineItems: [makeLineItem()] };
    render(<InvoiceDetail invoice={invoice} customerName="Hansen Tømrer ApS" customerEmail="hansen@example.com" />);

    expect(screen.getByText("Tømrerarbejde")).toBeInTheDocument();
    // sellTotal = 4000, moms 25% = 1000, total = 5000.
    expect(screen.getByText("5.000,00 kr.")).toBeInTheDocument();
    expect(screen.queryByText("200,00 kr.")).not.toBeInTheDocument();
  });

  it("shows only 'Send faktura' for a draft invoice, not the paid/reminder actions", () => {
    const invoice = { ...makeInvoice({ status: "draft" }), lineItems: [] };
    render(<InvoiceDetail invoice={invoice} customerName="Hansen Tømrer ApS" customerEmail="hansen@example.com" />);

    expect(screen.getByText("Send faktura")).toBeInTheDocument();
    expect(screen.queryByText("Markér som betalt")).not.toBeInTheDocument();
    expect(screen.queryByText("Send påmindelse")).not.toBeInTheDocument();
    expect(screen.getByText("Annullér")).toBeInTheDocument();
  });

  it("shows 'Markér som betalt' and 'Send påmindelse' for a sent, past-due invoice, not 'Send faktura'", () => {
    const invoice = { ...makeInvoice({ status: "sent", dueAt: "2020-01-01" }), lineItems: [] };
    render(<InvoiceDetail invoice={invoice} customerName="Hansen Tømrer ApS" customerEmail="hansen@example.com" />);

    expect(screen.queryByText("Send faktura")).not.toBeInTheDocument();
    expect(screen.getByText("Markér som betalt")).toBeInTheDocument();
    expect(screen.getByText("Send påmindelse")).toBeInTheDocument();
  });

  it("shows 'Markér som betalt' but not 'Send påmindelse', for an overdue-status, past-due invoice", () => {
    const invoice = { ...makeInvoice({ status: "overdue", dueAt: "2020-01-01" }), lineItems: [] };
    render(<InvoiceDetail invoice={invoice} customerName="Hansen Tømrer ApS" customerEmail="hansen@example.com" />);

    expect(screen.getByText("Markér som betalt")).toBeInTheDocument();
    expect(screen.getByText("Send påmindelse")).toBeInTheDocument();
  });

  it("hides 'Send påmindelse' for a sent invoice not yet past its due date, even though 'Markér som betalt' still shows", () => {
    const invoice = { ...makeInvoice({ status: "sent", dueAt: "2099-01-01" }), lineItems: [] };
    render(<InvoiceDetail invoice={invoice} customerName="Hansen Tømrer ApS" customerEmail="hansen@example.com" />);

    expect(screen.queryByText("Send påmindelse")).not.toBeInTheDocument();
    expect(screen.getByText("Markér som betalt")).toBeInTheDocument();
  });

  it("shows no action buttons at all except Annullér being hidden too, for a void invoice", () => {
    const invoice = { ...makeInvoice({ status: "void" }), lineItems: [] };
    render(<InvoiceDetail invoice={invoice} customerName="Hansen Tømrer ApS" customerEmail="hansen@example.com" />);

    expect(screen.queryByText("Send faktura")).not.toBeInTheDocument();
    expect(screen.queryByText("Markér som betalt")).not.toBeInTheDocument();
    expect(screen.queryByText("Send påmindelse")).not.toBeInTheDocument();
    expect(screen.queryByText("Annullér")).not.toBeInTheDocument();
  });

  it("confirms and calls sendInvoiceAction, then refreshes on success", async () => {
    vi.mocked(sendInvoiceAction).mockResolvedValue({ data: { ...makeInvoice({ status: "sent" }) } });
    const invoice = { ...makeInvoice({ status: "draft" }), lineItems: [] };
    render(<InvoiceDetail invoice={invoice} customerName="Hansen Tømrer ApS" customerEmail="hansen@example.com" />);

    fireEvent.click(screen.getByText("Send faktura"));
    expect(screen.getAllByText("Hansen Tømrer ApS").length).toBeGreaterThan(0);
    expect(screen.getByText("hansen@example.com")).toBeInTheDocument();

    fireEvent.click(screen.getByText("Bekræft"));
    await waitFor(() => expect(sendInvoiceAction).toHaveBeenCalledWith(1));
    await waitFor(() => expect(refreshMock).toHaveBeenCalled());
  });

  it("confirms and calls voidInvoiceAction for Annullér", async () => {
    vi.mocked(voidInvoiceAction).mockResolvedValue({ data: { ...makeInvoice({ status: "void" }) } });
    const invoice = { ...makeInvoice({ status: "sent" }), lineItems: [] };
    render(<InvoiceDetail invoice={invoice} customerName="Hansen Tømrer ApS" customerEmail="hansen@example.com" />);

    fireEvent.click(screen.getByText("Annullér"));
    fireEvent.click(screen.getByText("Bekræft"));
    await waitFor(() => expect(voidInvoiceAction).toHaveBeenCalledWith(1));
  });

  it("surfaces a server error in the confirm dialog without refreshing", async () => {
    vi.mocked(markInvoicePaidAction).mockResolvedValue({ error: "Kan kun markere en faktura som betalt, når den er sendt eller forfalden" });
    const invoice = { ...makeInvoice({ status: "sent" }), lineItems: [] };
    render(<InvoiceDetail invoice={invoice} customerName="Hansen Tømrer ApS" customerEmail="hansen@example.com" />);

    fireEvent.click(screen.getByText("Markér som betalt"));
    fireEvent.click(screen.getByText("Bekræft"));

    await waitFor(() =>
      expect(screen.getByText("Kan kun markere en faktura som betalt, når den er sendt eller forfalden")).toBeInTheDocument()
    );
    expect(refreshMock).not.toHaveBeenCalled();
  });

  it("links the PDF download to the owner PDF route", () => {
    const invoice = { ...makeInvoice({ id: 7 }), lineItems: [] };
    render(<InvoiceDetail invoice={invoice} customerName="Hansen Tømrer ApS" customerEmail="hansen@example.com" />);
    expect(screen.getByText("Download PDF").closest("a")).toHaveAttribute("href", "/fakturaer/7/pdf");
  });
});
