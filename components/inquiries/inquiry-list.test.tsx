import { describe, it, expect, vi, beforeEach } from "vitest";
import { render, screen, fireEvent, waitFor } from "@testing-library/react";
import { InquiryList } from "./inquiry-list";
import { updateInquiryStatusAction } from "@/app/(owner)/henvendelser/actions";
import type { CustomerInquiry } from "@/lib/data/customer-inquiries";

const { showToast } = vi.hoisted(() => ({ showToast: vi.fn() }));
vi.mock("@/components/ui/toast", () => ({ useToast: () => ({ showToast }) }));
vi.mock("@/app/(owner)/henvendelser/actions", () => ({
  createInquiryAction: vi.fn(),
  sendInquiryFollowUpAction: vi.fn(),
  updateInquiryStatusAction: vi.fn(),
}));

function renderInquiry(status: CustomerInquiry["status"]) {
  const inquiry = { id: 5, subject: "Tilbud", status, customerId: null, contactName: "Jens", followUpAt: null } as CustomerInquiry;
  render(<InquiryList inquiries={[inquiry]} overdueInquiryIds={[]} customers={[]} />);
}

beforeEach(() => {
  showToast.mockReset();
  vi.mocked(updateInquiryStatusAction).mockReset().mockResolvedValue({});
});

describe("InquiryList status buttons", () => {
  it.each([
    ["Markér som konverteret", "converted"],
    ["Markér som lukket", "closed"],
  ])("%s sets the status to %s", async (label, status) => {
    renderInquiry("contacted");
    fireEvent.click(screen.getByText(label));
    await waitFor(() => expect(updateInquiryStatusAction).toHaveBeenCalledWith(5, status));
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
});
