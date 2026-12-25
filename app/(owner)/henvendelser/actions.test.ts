import { describe, it, expect, vi, beforeEach } from "vitest";

// This codebase has no established precedent for unit-testing actions.ts
// files (verified manually elsewhere) - but RESEND_API_KEY/GATEWAYAPI_API_TOKEN
// are genuinely unconfigured in this environment, and a real DB-backed manual
// check can't isolate "did status advance on throw" from "did everything fail
// because the DB is unreachable right now". Mocking every external dependency
// keeps this deterministic and environment-independent, which a manual check
// can't be right now.
vi.mock("next/cache", () => ({ revalidatePath: vi.fn() }));
vi.mock("@/lib/realtime", () => ({ notifyChange: vi.fn() }));
vi.mock("@/lib/data/session", () => ({
  requireOwnerSession: vi.fn().mockResolvedValue({ user: { id: 1, role: "owner", organizationId: 1 } }),
}));
vi.mock("@/lib/data/customer-inquiries", () => ({
  listInquiries: vi.fn(),
  createInquiry: vi.fn(),
  updateInquiryStatus: vi.fn(),
}));
vi.mock("@/lib/data/customers", () => ({
  getCustomerDetail: vi.fn(),
}));
vi.mock("@/lib/data/customer-communications", () => ({
  sendEmailToCustomer: vi.fn(),
  sendSmsToCustomer: vi.fn(),
}));
vi.mock("@/lib/email", () => ({ sendEmail: vi.fn() }));
vi.mock("@/lib/sms", () => ({ sendSms: vi.fn() }));

import { sendInquiryFollowUpAction, updateInquiryStatusAction } from "./actions";
import { listInquiries, updateInquiryStatus } from "@/lib/data/customer-inquiries";
import { getCustomerDetail } from "@/lib/data/customers";
import { sendEmailToCustomer, sendSmsToCustomer } from "@/lib/data/customer-communications";
import { sendEmail } from "@/lib/email";
import { sendSms } from "@/lib/sms";
import type { CustomerInquiry } from "@/lib/data/customer-inquiries";
import type { CustomerDetail } from "@/lib/data/customers";

const baseInquiry: CustomerInquiry = {
  id: 1,
  organizationId: 1,
  customerId: null,
  contactName: "Jens",
  contactEmail: "jens@example.dk",
  contactPhone: "20304050",
  subject: "Tilbud",
  description: null,
  status: "new",
  followUpAt: null,
  createdAt: new Date(),
};

const baseCustomer: CustomerDetail = {
  id: 7,
  organizationId: 1,
  type: "private",
  name: "Mette",
  cvr: null,
  email: "mette@example.dk",
  phone: null,
  discountPercent: null,
  discountNote: null,
  createdAt: new Date(),
  contacts: [],
  addresses: [],
  projects: [],
};

beforeEach(() => {
  vi.mocked(listInquiries).mockReset().mockResolvedValue([{ ...baseInquiry }]);
  vi.mocked(updateInquiryStatus).mockReset().mockResolvedValue({ ...baseInquiry, status: "contacted" });
  vi.mocked(sendEmailToCustomer).mockReset();
  vi.mocked(sendSmsToCustomer).mockReset();
  vi.mocked(sendEmail).mockReset();
  vi.mocked(sendSms).mockReset();
  vi.mocked(getCustomerDetail).mockReset();
});

describe("sendInquiryFollowUpAction - no customer linked yet (Review Focus #2)", () => {
  it("does NOT advance status, and surfaces the Danish not-configured message verbatim, when sendEmail reports a failure", async () => {
    vi.mocked(sendEmail).mockResolvedValue({ ok: false, error: "E-mail-afsendelse er ikke konfigureret endnu" });

    const result = await sendInquiryFollowUpAction(1, "email", "Hej, opfølgning...");

    expect(result.error).toBe("E-mail-afsendelse er ikke konfigureret endnu");
    expect(updateInquiryStatus).not.toHaveBeenCalled();
    expect(sendEmailToCustomer).not.toHaveBeenCalled();
  });

  it("does NOT advance status when sendSms reports a failure", async () => {
    vi.mocked(sendSms).mockResolvedValue({ ok: false, error: "SMS-afsendelse er ikke konfigureret endnu" });

    const result = await sendInquiryFollowUpAction(1, "sms", "Hej, opfølgning...");

    expect(result.error).toBe("SMS-afsendelse er ikke konfigureret endnu");
    expect(updateInquiryStatus).not.toHaveBeenCalled();
    expect(sendSmsToCustomer).not.toHaveBeenCalled();
  });

  it("sends directly against the inquiry's own contactEmail, writes no customer_communications row, and DOES advance status on success", async () => {
    vi.mocked(sendEmail).mockResolvedValue({ ok: true, providerMessageId: "abc123" });

    const result = await sendInquiryFollowUpAction(1, "email", "Hej, opfølgning...");

    expect(result.error).toBeUndefined();
    expect(sendEmail).toHaveBeenCalledWith("jens@example.dk", "Tilbud", "Hej, opfølgning...");
    expect(sendEmailToCustomer).not.toHaveBeenCalled();
    expect(updateInquiryStatus).toHaveBeenCalledWith(expect.anything(), 1, "contacted", { followUpAt: null });
  });
});

describe("sendInquiryFollowUpAction - linked to a customer", () => {
  it("routes through sendEmailToCustomer (falling back to the customer's own email), and advances status on success", async () => {
    vi.mocked(listInquiries).mockResolvedValue([{ ...baseInquiry, customerId: 7, contactEmail: null, contactPhone: null }]);
    vi.mocked(getCustomerDetail).mockResolvedValue({ ...baseCustomer });
    vi.mocked(sendEmailToCustomer).mockResolvedValue({
      id: 99,
      customerId: 7,
      channel: "email",
      subject: "Tilbud",
      body: "Hej",
      sentByUserId: 1,
      providerMessageId: "x",
      status: "sent",
      createdAt: new Date(),
    });

    const result = await sendInquiryFollowUpAction(1, "email", "Hej");

    expect(result.error).toBeUndefined();
    expect(sendEmailToCustomer).toHaveBeenCalledWith(expect.anything(), 7, {
      to: "mette@example.dk",
      subject: "Tilbud",
      body: "Hej",
    });
    expect(sendEmail).not.toHaveBeenCalled();
    expect(updateInquiryStatus).toHaveBeenCalledWith(expect.anything(), 1, "contacted", { followUpAt: null });
  });

  it("does NOT advance status when sendEmailToCustomer throws (not configured)", async () => {
    vi.mocked(listInquiries).mockResolvedValue([{ ...baseInquiry, customerId: 7, contactEmail: null, contactPhone: null }]);
    vi.mocked(getCustomerDetail).mockResolvedValue({ ...baseCustomer });
    vi.mocked(sendEmailToCustomer).mockRejectedValue(new Error("E-mail-afsendelse er ikke konfigureret endnu"));

    const result = await sendInquiryFollowUpAction(1, "email", "Hej");

    expect(result.error).toBe("E-mail-afsendelse er ikke konfigureret endnu");
    expect(updateInquiryStatus).not.toHaveBeenCalled();
  });
});

describe("updateInquiryStatusAction", () => {
  it.each(["converted", "closed"] as const)("sets the status to %s", async (status) => {
    const result = await updateInquiryStatusAction(1, status);
    expect(result.error).toBeUndefined();
    expect(updateInquiryStatus).toHaveBeenCalledWith(expect.anything(), 1, status);
  });

  it("rejects an unknown status without touching the inquiry", async () => {
    const result = await updateInquiryStatusAction(1, "deleted" as never);
    expect(result.error).toBe("Ugyldig status");
    expect(updateInquiryStatus).not.toHaveBeenCalled();
  });

  it("returns the error when the update fails", async () => {
    vi.mocked(updateInquiryStatus).mockRejectedValue(new Error("Inquiry not found"));
    expect((await updateInquiryStatusAction(1, "closed")).error).toBe("Inquiry not found");
  });
});
