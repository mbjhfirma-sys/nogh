import { describe, it, expect, vi, beforeEach } from "vitest";

vi.mock("next/cache", () => ({ revalidatePath: vi.fn() }));
vi.mock("@/lib/realtime", () => ({ notifyChange: vi.fn() }));
vi.mock("@/lib/data/session", () => ({
  requireOwnerSession: vi.fn().mockResolvedValue({ user: { id: 1, role: "owner", organizationId: 1 } }),
}));
vi.mock("@/lib/data/invoices", () => ({
  generateInvoiceFromQuote: vi.fn(),
  generateInvoiceFromProject: vi.fn(),
  sendInvoice: vi.fn(),
  markInvoicePaid: vi.fn(),
  voidInvoice: vi.fn(),
  sendInvoiceReminder: vi.fn(),
}));

import {
  generateInvoiceFromQuote,
  generateInvoiceFromProject,
  sendInvoice,
  markInvoicePaid,
  voidInvoice,
  sendInvoiceReminder,
} from "@/lib/data/invoices";
import { notifyChange } from "@/lib/realtime";
import {
  generateInvoiceFromQuoteAction,
  generateInvoiceFromProjectAction,
  sendInvoiceAction,
  markInvoicePaidAction,
  voidInvoiceAction,
  sendInvoiceReminderAction,
} from "./actions";

describe("generateInvoiceFromQuoteAction", () => {
  beforeEach(() => {
    vi.mocked(generateInvoiceFromQuote).mockReset();
    vi.mocked(notifyChange).mockClear();
  });

  it("calls generateInvoiceFromQuote with the quote id and returns the created invoice as data", async () => {
    const invoice = { id: 10, invoiceNumber: "F-2026-0001" } as never;
    vi.mocked(generateInvoiceFromQuote).mockResolvedValueOnce(invoice);
    const result = await generateInvoiceFromQuoteAction(5);
    expect(generateInvoiceFromQuote).toHaveBeenCalledWith(expect.anything(), 5);
    expect(result.data).toEqual(invoice);
    expect(notifyChange).toHaveBeenCalledTimes(1);
  });

  it("returns the thrown message as an error instead of throwing, without notifying", async () => {
    vi.mocked(generateInvoiceFromQuote).mockRejectedValueOnce(
      new Error("Kan kun oprette faktura fra et accepteret tilbud")
    );
    const result = await generateInvoiceFromQuoteAction(5);
    expect(result.error).toBe("Kan kun oprette faktura fra et accepteret tilbud");
    expect(notifyChange).not.toHaveBeenCalled();
  });
});

describe("generateInvoiceFromProjectAction", () => {
  beforeEach(() => {
    vi.mocked(generateInvoiceFromProject).mockReset();
    vi.mocked(notifyChange).mockClear();
  });

  it("calls generateInvoiceFromProject with the project id and returns the invoice + skippedMaterials as data", async () => {
    const generated = { invoice: { id: 11, invoiceNumber: "F-2026-0002" }, skippedMaterials: ["Skruer"] } as never;
    vi.mocked(generateInvoiceFromProject).mockResolvedValueOnce(generated);
    const result = await generateInvoiceFromProjectAction(7);
    expect(generateInvoiceFromProject).toHaveBeenCalledWith(expect.anything(), 7);
    expect(result.data).toEqual(generated);
    expect(notifyChange).toHaveBeenCalledTimes(1);
  });

  it("returns the thrown message as an error instead of throwing, without notifying", async () => {
    vi.mocked(generateInvoiceFromProject).mockRejectedValueOnce(
      new Error("Udfyld timepris og materialeavance under Indstillinger, før en faktura kan oprettes fra et projekt")
    );
    const result = await generateInvoiceFromProjectAction(7);
    expect(result.error).toBe(
      "Udfyld timepris og materialeavance under Indstillinger, før en faktura kan oprettes fra et projekt"
    );
    expect(notifyChange).not.toHaveBeenCalled();
  });
});

describe("sendInvoiceAction", () => {
  beforeEach(() => {
    vi.mocked(sendInvoice).mockReset();
    vi.mocked(notifyChange).mockClear();
  });

  it("calls sendInvoice with the invoice id and returns it as data", async () => {
    const invoice = { id: 1, status: "sent" } as never;
    vi.mocked(sendInvoice).mockResolvedValueOnce(invoice);
    const result = await sendInvoiceAction(1);
    expect(sendInvoice).toHaveBeenCalledWith(expect.anything(), 1);
    expect(result.data).toEqual(invoice);
    expect(notifyChange).toHaveBeenCalledTimes(1);
  });

  it("returns the thrown message as an error instead of throwing, without notifying", async () => {
    vi.mocked(sendInvoice).mockRejectedValueOnce(new Error("Kunden har ingen e-mailadresse"));
    const result = await sendInvoiceAction(1);
    expect(result.error).toBe("Kunden har ingen e-mailadresse");
    expect(notifyChange).not.toHaveBeenCalled();
  });
});

describe("markInvoicePaidAction", () => {
  beforeEach(() => {
    vi.mocked(markInvoicePaid).mockReset();
    vi.mocked(notifyChange).mockClear();
  });

  it("calls markInvoicePaid with the invoice id and returns it as data", async () => {
    const invoice = { id: 1, status: "paid" } as never;
    vi.mocked(markInvoicePaid).mockResolvedValueOnce(invoice);
    const result = await markInvoicePaidAction(1);
    expect(markInvoicePaid).toHaveBeenCalledWith(expect.anything(), 1);
    expect(result.data).toEqual(invoice);
    expect(notifyChange).toHaveBeenCalledTimes(1);
  });

  it("returns the thrown message as an error instead of throwing, without notifying", async () => {
    vi.mocked(markInvoicePaid).mockRejectedValueOnce(
      new Error("Kan kun markere en faktura som betalt, når den er sendt eller forfalden")
    );
    const result = await markInvoicePaidAction(1);
    expect(result.error).toBe("Kan kun markere en faktura som betalt, når den er sendt eller forfalden");
    expect(notifyChange).not.toHaveBeenCalled();
  });
});

describe("voidInvoiceAction", () => {
  beforeEach(() => {
    vi.mocked(voidInvoice).mockReset();
    vi.mocked(notifyChange).mockClear();
  });

  it("calls voidInvoice with the invoice id and returns it as data", async () => {
    const invoice = { id: 1, status: "void" } as never;
    vi.mocked(voidInvoice).mockResolvedValueOnce(invoice);
    const result = await voidInvoiceAction(1);
    expect(voidInvoice).toHaveBeenCalledWith(expect.anything(), 1);
    expect(result.data).toEqual(invoice);
    expect(notifyChange).toHaveBeenCalledTimes(1);
  });

  it("returns the thrown message as an error instead of throwing, without notifying", async () => {
    vi.mocked(voidInvoice).mockRejectedValueOnce(new Error("Fakturaen er allerede annulleret"));
    const result = await voidInvoiceAction(1);
    expect(result.error).toBe("Fakturaen er allerede annulleret");
    expect(notifyChange).not.toHaveBeenCalled();
  });
});

describe("sendInvoiceReminderAction", () => {
  beforeEach(() => {
    vi.mocked(sendInvoiceReminder).mockReset();
    vi.mocked(notifyChange).mockClear();
  });

  it("calls sendInvoiceReminder with the invoice id and returns it as data", async () => {
    const invoice = { id: 1, status: "overdue", reminderCount: 1 } as never;
    vi.mocked(sendInvoiceReminder).mockResolvedValueOnce(invoice);
    const result = await sendInvoiceReminderAction(1);
    expect(sendInvoiceReminder).toHaveBeenCalledWith(expect.anything(), 1);
    expect(result.data).toEqual(invoice);
    expect(notifyChange).toHaveBeenCalledTimes(1);
  });

  it("returns the thrown message as an error instead of throwing, without notifying", async () => {
    vi.mocked(sendInvoiceReminder).mockRejectedValueOnce(
      new Error("Kan kun sende en påmindelse for en faktura, der er sendt eller forfalden")
    );
    const result = await sendInvoiceReminderAction(1);
    expect(result.error).toBe("Kan kun sende en påmindelse for en faktura, der er sendt eller forfalden");
    expect(notifyChange).not.toHaveBeenCalled();
  });
});
