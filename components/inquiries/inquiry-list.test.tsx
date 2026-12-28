import { describe, it, expect, vi, beforeEach } from "vitest";
import { render, screen, fireEvent, waitFor } from "@testing-library/react";
import { InquiryList } from "./inquiry-list";
import {
  updateInquiryStatusAction,
  convertInquiryToQuoteAction,
  linkInquiryToCustomerAction,
} from "@/app/(owner)/henvendelser/actions";
import type { CustomerInquiry } from "@/lib/data/customer-inquiries";
import type { Customer } from "@/lib/data/customers";

const { showToast } = vi.hoisted(() => ({ showToast: vi.fn() }));
const { push } = vi.hoisted(() => ({ push: vi.fn() }));
vi.mock("@/components/ui/toast", () => ({ useToast: () => ({ showToast }) }));
vi.mock("next/navigation", () => ({ useRouter: () => ({ push, refresh: vi.fn() }) }));
vi.mock("@/app/(owner)/henvendelser/actions", () => ({
  createInquiryAction: vi.fn(),
  sendInquiryFollowUpAction: vi.fn(),
  updateInquiryStatusAction: vi.fn(),
  convertInquiryToQuoteAction: vi.fn(),
  linkInquiryToCustomerAction: vi.fn(),
}));

const testCustomer: Customer = { id: 9, organizationId: 1, type: "private", name: "Mette", cvr: null, email: null, phone: null, discountPercent: null, discountNote: null, paymentTermsDays: null, createdAt: new Date() };

function renderInquiry(status: CustomerInquiry["status"], overrides: Partial<CustomerInquiry> = {}) {
  const inquiry = {
    id: 5,
    subject: "Tilbud",
    status,
    customerId: null,
    contactName: "Jens",
    followUpAt: null,
    winProbabilityPercent: null,
    expectedValueDkk: null,
    priority: null,
    expectedCloseDate: null,
    convertedQuoteId: null,
    ...overrides,
  } as CustomerInquiry;
  render(<InquiryList inquiries={[inquiry]} overdueInquiryIds={[]} customers={[testCustomer]} />);
}

beforeEach(() => {
  showToast.mockReset();
  push.mockReset();
  vi.mocked(updateInquiryStatusAction).mockReset().mockResolvedValue({});
  vi.mocked(convertInquiryToQuoteAction).mockReset().mockResolvedValue({ quoteId: 42 });
  vi.mocked(linkInquiryToCustomerAction).mockReset().mockResolvedValue({});
});

describe("InquiryList status buttons", () => {
  it("Markér som lukket sets the status to closed", async () => {
    renderInquiry("contacted");
    fireEvent.click(screen.getByText("Markér som lukket"));
    await waitFor(() => expect(updateInquiryStatusAction).toHaveBeenCalledWith(5, "closed"));
  });

  it("shows a failure as an error toast", async () => {
    vi.mocked(updateInquiryStatusAction).mockResolvedValue({ error: "Fejl" });
    renderInquiry("new");
    fireEvent.click(screen.getByText("Markér som lukket"));
    await waitFor(() => expect(showToast).toHaveBeenCalledWith("Fejl", "error"));
  });

  it("offers no status buttons on an inquiry that is already closed", () => {
    renderInquiry("closed");
    expect(screen.queryByText("Markér som lukket")).not.toBeInTheDocument();
  });

  it("offers a Genåbn button on a closed inquiry, reopening it to contacted", async () => {
    renderInquiry("closed");
    fireEvent.click(screen.getByText("Genåbn"));
    await waitFor(() => expect(updateInquiryStatusAction).toHaveBeenCalledWith(5, "contacted"));
    await waitFor(() => expect(showToast).toHaveBeenCalledWith("Henvendelse genåbnet"));
  });

  it("offers a Genåbn button on a converted inquiry", () => {
    renderInquiry("converted", { customerId: 9 });
    expect(screen.getByText("Genåbn")).toBeInTheDocument();
  });

  it("offers no Genåbn button on a non-terminal-status inquiry", () => {
    renderInquiry("contacted");
    expect(screen.queryByText("Genåbn")).not.toBeInTheDocument();
  });

  it("shows the quoted status badge", () => {
    renderInquiry("quoted");
    // "Tilbud sendt" appears twice: once as the filter chip label (always rendered)
    // and once as the status badge on the inquiry card (only for a quoted inquiry).
    expect(screen.getAllByText("Tilbud sendt")).toHaveLength(2);
  });
});

describe("InquiryList conversion to a quote", () => {
  it("an inquiry with no linked customer shows a customer picker instead of a convert button", () => {
    renderInquiry("contacted", { customerId: null });
    expect(screen.queryByText("Konvertér til tilbud")).not.toBeInTheDocument();
    expect(screen.getByRole("combobox")).toBeInTheDocument();
  });

  it("linking a customer then converting calls both actions and navigates to the new quote", async () => {
    renderInquiry("contacted", { customerId: null });
    fireEvent.change(screen.getByRole("combobox"), { target: { value: "9" } });
    fireEvent.click(screen.getByText("Konvertér til tilbud"));

    await waitFor(() => expect(linkInquiryToCustomerAction).toHaveBeenCalledWith(5, 9));
    await waitFor(() => expect(convertInquiryToQuoteAction).toHaveBeenCalledWith(5));
    await waitFor(() => expect(push).toHaveBeenCalledWith("/tilbud/42"));
  });

  it("an already-linked inquiry converts directly, with no customer picker", async () => {
    renderInquiry("contacted", { customerId: 9 });
    expect(screen.queryByRole("combobox")).not.toBeInTheDocument();

    fireEvent.click(screen.getByText("Konvertér til tilbud"));
    await waitFor(() => expect(convertInquiryToQuoteAction).toHaveBeenCalledWith(5));
    expect(linkInquiryToCustomerAction).not.toHaveBeenCalled();
    await waitFor(() => expect(push).toHaveBeenCalledWith("/tilbud/42"));
  });

  it("shows a conversion failure as an error toast and does not navigate", async () => {
    vi.mocked(convertInquiryToQuoteAction).mockResolvedValue({ error: "Henvendelsen er allerede konverteret" });
    renderInquiry("contacted", { customerId: 9 });
    fireEvent.click(screen.getByText("Konvertér til tilbud"));
    await waitFor(() => expect(showToast).toHaveBeenCalledWith("Henvendelsen er allerede konverteret", "error"));
    expect(push).not.toHaveBeenCalled();
  });

  it("offers no conversion UI on an inquiry that is already converted or closed", () => {
    renderInquiry("converted", { customerId: 9 });
    expect(screen.queryByText("Konvertér til tilbud")).not.toBeInTheDocument();
  });

  it("shows a link to the resulting quote once converted", () => {
    renderInquiry("converted", { customerId: 9, convertedQuoteId: 42 });
    expect(screen.getByText("Se tilbud")).toHaveAttribute("href", "/tilbud/42");
  });

  it("shows no quote link before conversion", () => {
    renderInquiry("contacted", { customerId: 9 });
    expect(screen.queryByText("Se tilbud")).not.toBeInTheDocument();
  });
});
