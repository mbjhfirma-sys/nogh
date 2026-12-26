import { describe, it, expect, vi, beforeEach } from "vitest";

vi.mock("next/cache", () => ({ revalidatePath: vi.fn() }));
vi.mock("@/lib/realtime", () => ({ notifyChange: vi.fn() }));
vi.mock("@/lib/data/session", () => ({
  requireOwnerSession: vi.fn().mockResolvedValue({ user: { id: 1, role: "owner", organizationId: 1 } }),
}));
vi.mock("@vercel/blob", () => ({
  put: vi.fn().mockResolvedValue({ url: "https://blob.example/invoice.pdf" }),
}));
vi.mock("@/lib/data/supplier-invoices", () => ({
  processUploadedInvoice: vi.fn(),
  updateSupplierInvoiceFields: vi.fn(),
  approveSupplierInvoice: vi.fn(),
  rejectSupplierInvoice: vi.fn(),
  getSupplierInvoice: vi.fn(),
}));

import { put } from "@vercel/blob";
import {
  uploadSupplierInvoiceAction,
  updateSupplierInvoiceFieldsAction,
  approveSupplierInvoiceAction,
  rejectSupplierInvoiceAction,
  batchApproveSupplierInvoicesAction,
  getSupplierInvoiceAction,
} from "./invoice-actions";
import {
  processUploadedInvoice,
  updateSupplierInvoiceFields,
  approveSupplierInvoice,
  rejectSupplierInvoice,
  getSupplierInvoice,
} from "@/lib/data/supplier-invoices";

beforeEach(() => {
  vi.clearAllMocks();
  vi.mocked(put).mockResolvedValue({ url: "https://blob.example/invoice.pdf" } as Awaited<ReturnType<typeof put>>);
});

function fileFormData(name = "faktura.pdf") {
  const fd = new FormData();
  fd.set("file", new File([new Uint8Array([1, 2, 3])], name, { type: "application/pdf" }));
  return fd;
}

describe("uploadSupplierInvoiceAction", () => {
  it("rejects when no file is given", async () => {
    const result = await uploadSupplierInvoiceAction(new FormData());
    expect(result.error).toBe("Vælg en PDF-fil");
    expect(processUploadedInvoice).not.toHaveBeenCalled();
  });

  it("uploads to blob storage and calls processUploadedInvoice with the blobUrl and a base64 copy", async () => {
    vi.mocked(processUploadedInvoice).mockResolvedValue({ id: 1 } as Awaited<ReturnType<typeof processUploadedInvoice>>);

    const result = await uploadSupplierInvoiceAction(fileFormData());

    expect(result.error).toBeUndefined();
    expect(put).toHaveBeenCalledTimes(1);
    expect(processUploadedInvoice).toHaveBeenCalledTimes(1);
    const call = vi.mocked(processUploadedInvoice).mock.calls[0][1];
    expect(call.blobUrl).toBe("https://blob.example/invoice.pdf");
    expect(call.filename).toBe("faktura.pdf");
    expect(typeof call.pdfBase64).toBe("string");
    expect(call.pdfBase64.length).toBeGreaterThan(0);
  });

  it("reports an error if processing fails, without throwing", async () => {
    vi.mocked(processUploadedInvoice).mockRejectedValue(new Error("Kunne ikke behandle"));
    const result = await uploadSupplierInvoiceAction(fileFormData());
    expect(result.error).toBe("Kunne ikke behandle");
  });
});

describe("updateSupplierInvoiceFieldsAction", () => {
  it("calls updateSupplierInvoiceFields and reports success", async () => {
    vi.mocked(updateSupplierInvoiceFields).mockResolvedValue({ id: 1 } as Awaited<ReturnType<typeof updateSupplierInvoiceFields>>);
    const result = await updateSupplierInvoiceFieldsAction(1, { invoiceNumber: "F-1" });
    expect(result.error).toBeUndefined();
    expect(updateSupplierInvoiceFields).toHaveBeenCalledWith(expect.anything(), 1, { invoiceNumber: "F-1" });
  });

  it("reports the thrown error message", async () => {
    vi.mocked(updateSupplierInvoiceFields).mockRejectedValue(new Error("Not authorized"));
    const result = await updateSupplierInvoiceFieldsAction(1, {});
    expect(result.error).toBe("Not authorized");
  });
});

describe("approveSupplierInvoiceAction", () => {
  it("calls approveSupplierInvoice and reports success", async () => {
    vi.mocked(approveSupplierInvoice).mockResolvedValue({ id: 1 } as Awaited<ReturnType<typeof approveSupplierInvoice>>);
    const result = await approveSupplierInvoiceAction(1);
    expect(result.error).toBeUndefined();
  });

  it("reports the thrown error message", async () => {
    vi.mocked(approveSupplierInvoice).mockRejectedValue(new Error("Kan kun godkende en faktura, der afventer gennemgang"));
    const result = await approveSupplierInvoiceAction(1);
    expect(result.error).toBe("Kan kun godkende en faktura, der afventer gennemgang");
  });
});

describe("rejectSupplierInvoiceAction", () => {
  it("calls rejectSupplierInvoice and reports success", async () => {
    vi.mocked(rejectSupplierInvoice).mockResolvedValue({ id: 1 } as Awaited<ReturnType<typeof rejectSupplierInvoice>>);
    const result = await rejectSupplierInvoiceAction(1);
    expect(result.error).toBeUndefined();
  });
});

describe("getSupplierInvoiceAction", () => {
  it("returns the invoice with its line items", async () => {
    vi.mocked(getSupplierInvoice).mockResolvedValue({ id: 1, lineItems: [] } as unknown as Awaited<ReturnType<typeof getSupplierInvoice>>);
    const result = await getSupplierInvoiceAction(1);
    expect(result.invoice?.id).toBe(1);
  });

  it("reports the thrown error message", async () => {
    vi.mocked(getSupplierInvoice).mockRejectedValue(new Error("Not authorized"));
    const result = await getSupplierInvoiceAction(1);
    expect(result.error).toBe("Not authorized");
  });
});

describe("batchApproveSupplierInvoicesAction", () => {
  it("approves each id, collecting per-id failures rather than aborting the batch on the first error", async () => {
    vi.mocked(approveSupplierInvoice).mockImplementation(async (_session, id) => {
      if (id === 2) throw new Error("Kan kun godkende en faktura, der afventer gennemgang");
      return { id } as Awaited<ReturnType<typeof approveSupplierInvoice>>;
    });

    const result = await batchApproveSupplierInvoicesAction([1, 2, 3]);

    expect(result.approved).toBe(2);
    expect(result.failures).toEqual([{ id: 2, reason: "Kan kun godkende en faktura, der afventer gennemgang" }]);
    expect(approveSupplierInvoice).toHaveBeenCalledTimes(3);
  });
});
