import { describe, it, expect, afterEach, vi } from "vitest";
import { eq } from "drizzle-orm";
import { db } from "@/db";
import { organizations } from "@/db/schema";
import {
  createTestUser,
  createTestProject,
  deleteTestUser,
  deleteTestProject,
  deleteTestPurchaseOrder,
  deleteTestSupplierInvoice,
} from "@/db/test-helpers";
import { createSupplier, deleteSupplier } from "./suppliers";
import { createPurchaseOrder, advancePurchaseOrderStatus } from "./purchase-orders";
import {
  createSupplierInvoice,
  listSupplierInvoices,
  getSupplierInvoice,
  updateSupplierInvoiceFields,
  approveSupplierInvoice,
  rejectSupplierInvoice,
  processUploadedInvoice,
} from "./supplier-invoices";
import type { AppSession } from "./session";

const mockExtract = vi.fn();
vi.mock("@/lib/ai/invoice-extraction", () => ({
  extractInvoiceFromPdf: (...args: unknown[]) => mockExtract(...args),
}));

const cleanupUsers: number[] = [];
const cleanupProjects: number[] = [];
const cleanupInvoices: number[] = [];
const cleanupPurchaseOrders: number[] = [];
const cleanupSuppliers: { session: AppSession; id: number }[] = [];
const cleanupOrgs: number[] = [];

afterEach(async () => {
  await Promise.all(cleanupInvoices.splice(0).map(deleteTestSupplierInvoice));
  await Promise.all(cleanupPurchaseOrders.splice(0).map(deleteTestPurchaseOrder));
  for (const { session, id } of cleanupSuppliers.splice(0)) await deleteSupplier(session, id);
  await Promise.all(cleanupProjects.splice(0).map(deleteTestProject));
  for (const id of cleanupUsers.splice(0)) await deleteTestUser(id);
  for (const id of cleanupOrgs.splice(0)) await db.delete(organizations).where(eq(organizations.id, id));
  mockExtract.mockReset();
});

async function createOtherOrgOwner() {
  const [org] = await db.insert(organizations).values({ name: "Other Org (supplier-invoices.test)" }).returning();
  cleanupOrgs.push(org.id);
  const owner = await createTestUser({ role: "owner", organizationId: org.id });
  cleanupUsers.push(owner.id);
  return owner;
}

function ownerSession(user: { id: number; organizationId: number }): AppSession {
  return { user: { id: user.id, role: "owner", organizationId: user.organizationId } };
}
function carpenterSession(user: { id: number; organizationId: number }): AppSession {
  return { user: { id: user.id, role: "carpenter", organizationId: user.organizationId } };
}

async function setup() {
  const owner = await createTestUser({ role: "owner" });
  cleanupUsers.push(owner.id);
  return { owner };
}

describe("createSupplierInvoice", () => {
  it("creates a bare supplier invoice row pending extraction", async () => {
    const { owner } = await setup();
    const invoice = await createSupplierInvoice(ownerSession(owner), { blobUrl: "https://blob.example/a.pdf", filename: "faktura.pdf" });
    cleanupInvoices.push(invoice.id);

    expect(invoice.status).toBe("pending_review");
    expect(invoice.blobUrl).toBe("https://blob.example/a.pdf");
    expect(invoice.filename).toBe("faktura.pdf");
    expect(invoice.supplierId).toBeNull();
    expect(invoice.projectId).toBeNull();
    expect(invoice.purchaseOrderId).toBeNull();
    expect(invoice.invoiceNumber).toBeNull();
    expect(invoice.extractedTotal).toBeNull();
    expect(invoice.extractionFailed).toBe(false);
    expect(invoice.mismatchFlag).toBe(false);
  });

  it("rejects a non-owner session", async () => {
    const { owner } = await setup();
    await expect(createSupplierInvoice(carpenterSession(owner), { blobUrl: "x", filename: "y" })).rejects.toThrow("Not authorized");
  });
});

describe("listSupplierInvoices", () => {
  it("lists invoices filtered by status", async () => {
    const { owner } = await setup();
    const a = await createSupplierInvoice(ownerSession(owner), { blobUrl: "a", filename: "a.pdf" });
    cleanupInvoices.push(a.id);
    const b = await createSupplierInvoice(ownerSession(owner), { blobUrl: "b", filename: "b.pdf" });
    cleanupInvoices.push(b.id);
    await approveSupplierInvoice(ownerSession(owner), b.id);

    const pending = await listSupplierInvoices(ownerSession(owner), { status: "pending_review" });
    expect(pending.map((i) => i.id)).toEqual([a.id]);

    const approved = await listSupplierInvoices(ownerSession(owner), { status: "approved" });
    expect(approved.map((i) => i.id)).toEqual([b.id]);
  });

  it("rejects a non-owner session", async () => {
    const { owner } = await setup();
    await expect(listSupplierInvoices(carpenterSession(owner))).rejects.toThrow("Not authorized");
  });
});

describe("getSupplierInvoice", () => {
  it("rejects a non-owner session", async () => {
    const { owner } = await setup();
    const invoice = await createSupplierInvoice(ownerSession(owner), { blobUrl: "a", filename: "a.pdf" });
    cleanupInvoices.push(invoice.id);
    await expect(getSupplierInvoice(carpenterSession(owner), invoice.id)).rejects.toThrow("Not authorized");
  });
});

describe("updateSupplierInvoiceFields", () => {
  it("updates manual fields and recomputes extractedTotal from the given line items", async () => {
    const { owner } = await setup();
    const invoice = await createSupplierInvoice(ownerSession(owner), { blobUrl: "a", filename: "a.pdf" });
    cleanupInvoices.push(invoice.id);

    const updated = await updateSupplierInvoiceFields(ownerSession(owner), invoice.id, {
      invoiceNumber: "F-123",
      invoiceDate: "2026-12-01",
      lineItems: [
        { description: "Skruer", quantity: 10, unitPrice: 5 },
        { description: "Søm", quantity: 4, unitPrice: 2.5 },
      ],
    });

    expect(updated.invoiceNumber).toBe("F-123");
    expect(updated.invoiceDate).toBe("2026-12-01");
    expect(updated.extractedTotal).toBe(60);

    const detail = await getSupplierInvoice(ownerSession(owner), invoice.id);
    expect(detail.lineItems).toHaveLength(2);
    expect(detail.lineItems.map((li) => li.lineTotal).sort()).toEqual([10, 50]);
  });

  it("rejects linking a supplier from another organization", async () => {
    const { owner } = await setup();
    const otherOwner = await createOtherOrgOwner();
    const otherSupplier = await createSupplier(ownerSession(otherOwner), { name: "Fremmed Leverandør" });
    cleanupSuppliers.push({ session: ownerSession(otherOwner), id: otherSupplier.id });

    const invoice = await createSupplierInvoice(ownerSession(owner), { blobUrl: "a", filename: "a.pdf" });
    cleanupInvoices.push(invoice.id);

    await expect(updateSupplierInvoiceFields(ownerSession(owner), invoice.id, { supplierId: otherSupplier.id })).rejects.toThrow(
      "Not authorized"
    );
  });

  it("rejects linking a project from another organization", async () => {
    const { owner } = await setup();
    const otherOwner = await createOtherOrgOwner();
    const otherProject = await createTestProject({ organizationId: otherOwner.organizationId });
    cleanupProjects.push(otherProject.id);

    const invoice = await createSupplierInvoice(ownerSession(owner), { blobUrl: "a", filename: "a.pdf" });
    cleanupInvoices.push(invoice.id);

    await expect(updateSupplierInvoiceFields(ownerSession(owner), invoice.id, { projectId: otherProject.id })).rejects.toThrow(
      "Not authorized"
    );
  });

  it("rejects linking a purchase order from another organization", async () => {
    const { owner } = await setup();
    const otherOwner = await createOtherOrgOwner();
    const otherSupplier = await createSupplier(ownerSession(otherOwner), { name: "Fremmed Leverandør 2" });
    cleanupSuppliers.push({ session: ownerSession(otherOwner), id: otherSupplier.id });
    const otherPo = await createPurchaseOrder(ownerSession(otherOwner), { supplierId: otherSupplier.id, lineItems: [] });
    cleanupPurchaseOrders.push(otherPo.id);

    const invoice = await createSupplierInvoice(ownerSession(owner), { blobUrl: "a", filename: "a.pdf" });
    cleanupInvoices.push(invoice.id);

    await expect(updateSupplierInvoiceFields(ownerSession(owner), invoice.id, { purchaseOrderId: otherPo.id })).rejects.toThrow(
      "Not authorized"
    );
  });

  it("rejects a non-owner session", async () => {
    const { owner } = await setup();
    const invoice = await createSupplierInvoice(ownerSession(owner), { blobUrl: "a", filename: "a.pdf" });
    cleanupInvoices.push(invoice.id);
    await expect(updateSupplierInvoiceFields(carpenterSession(owner), invoice.id, { invoiceNumber: "x" })).rejects.toThrow(
      "Not authorized"
    );
  });
});

describe("approveSupplierInvoice", () => {
  it("approves a pending invoice with no matched project or purchase order, setting reviewedBy/reviewedAt", async () => {
    const { owner } = await setup();
    const invoice = await createSupplierInvoice(ownerSession(owner), { blobUrl: "a", filename: "a.pdf" });
    cleanupInvoices.push(invoice.id);

    const approved = await approveSupplierInvoice(ownerSession(owner), invoice.id);
    expect(approved.status).toBe("approved");
    expect(approved.reviewedBy).toBe(owner.id);
    expect(approved.reviewedAt).not.toBeNull();
    expect(approved.projectId).toBeNull();
    expect(approved.purchaseOrderId).toBeNull();
  });

  it("rejects approving an already-approved invoice", async () => {
    const { owner } = await setup();
    const invoice = await createSupplierInvoice(ownerSession(owner), { blobUrl: "a", filename: "a.pdf" });
    cleanupInvoices.push(invoice.id);
    await approveSupplierInvoice(ownerSession(owner), invoice.id);

    await expect(approveSupplierInvoice(ownerSession(owner), invoice.id)).rejects.toThrow();
  });

  it("rejects a non-owner session", async () => {
    const { owner } = await setup();
    const invoice = await createSupplierInvoice(ownerSession(owner), { blobUrl: "a", filename: "a.pdf" });
    cleanupInvoices.push(invoice.id);
    await expect(approveSupplierInvoice(carpenterSession(owner), invoice.id)).rejects.toThrow("Not authorized");
  });
});

describe("rejectSupplierInvoice", () => {
  it("rejects a pending invoice without deleting its row or blobUrl", async () => {
    const { owner } = await setup();
    const invoice = await createSupplierInvoice(ownerSession(owner), { blobUrl: "https://blob.example/keep.pdf", filename: "a.pdf" });
    cleanupInvoices.push(invoice.id);

    const rejected = await rejectSupplierInvoice(ownerSession(owner), invoice.id);
    expect(rejected.status).toBe("rejected");
    expect(rejected.blobUrl).toBe("https://blob.example/keep.pdf");

    const list = await listSupplierInvoices(ownerSession(owner), { status: "rejected" });
    expect(list.map((i) => i.id)).toContain(invoice.id);
    expect(list.find((i) => i.id === invoice.id)?.blobUrl).toBe("https://blob.example/keep.pdf");
  });

  it("rejects a non-owner session", async () => {
    const { owner } = await setup();
    const invoice = await createSupplierInvoice(ownerSession(owner), { blobUrl: "a", filename: "a.pdf" });
    cleanupInvoices.push(invoice.id);
    await expect(rejectSupplierInvoice(carpenterSession(owner), invoice.id)).rejects.toThrow("Not authorized");
  });
});

type ExtractionResult = {
  supplierName: string | null;
  invoiceNumber: string | null;
  invoiceDate: string | null;
  total: number | null;
  lineItems: { description: string; quantity: number; unitPrice: number }[];
  extractionFailed: boolean;
};

function extraction(overrides: Partial<ExtractionResult> = {}): ExtractionResult {
  return {
    supplierName: null,
    invoiceNumber: null,
    invoiceDate: null,
    total: null,
    lineItems: [],
    extractionFailed: false,
    ...overrides,
  };
}

// A unique-per-call name, not a fixed literal - this org's suppliers table
// accumulates fixture rows across many test files/runs (no uniqueness
// constraint on name), and findSupplierByExactName's exact-match lookup
// would otherwise resolve to an unrelated same-named leftover row rather
// than the one this test just created. Same precedent as the
// materials-catalog fork's "Spunset 95mm" fixture-collision fix.
function uniqueSupplierName(base: string): string {
  return `${base} ${Math.random().toString(36).slice(2, 10)}`;
}

describe("processUploadedInvoice", () => {
  it("matches a PO by explicit reference number found in the extracted text", async () => {
    const { owner } = await setup();
    const supplier = await createSupplier(ownerSession(owner), { name: uniqueSupplierName("Stark Trælast") });
    cleanupSuppliers.push({ session: ownerSession(owner), id: supplier.id });
    const po = await createPurchaseOrder(ownerSession(owner), { supplierId: supplier.id, lineItems: [] });
    cleanupPurchaseOrders.push(po.id);

    mockExtract.mockResolvedValue(extraction({ invoiceNumber: `Jeres ordre #${po.id}`, total: 100 }));

    const invoice = await processUploadedInvoice(ownerSession(owner), { blobUrl: "a", filename: "a.pdf", pdfBase64: "x" });
    cleanupInvoices.push(invoice.id);

    expect(invoice.purchaseOrderId).toBe(po.id);
    expect(invoice.supplierId).toBe(supplier.id);
  });

  it("falls back to matching the supplier's single open purchase order", async () => {
    const { owner } = await setup();
    const name = uniqueSupplierName("Stark Trælast");
    const supplier = await createSupplier(ownerSession(owner), { name });
    cleanupSuppliers.push({ session: ownerSession(owner), id: supplier.id });
    const project = await createTestProject({ organizationId: owner.organizationId });
    cleanupProjects.push(project.id);
    const po = await createPurchaseOrder(ownerSession(owner), { supplierId: supplier.id, projectId: project.id, lineItems: [] });
    cleanupPurchaseOrders.push(po.id);
    await advancePurchaseOrderStatus(ownerSession(owner), po.id, "sent");

    mockExtract.mockResolvedValue(extraction({ supplierName: name, total: 100 }));

    const invoice = await processUploadedInvoice(ownerSession(owner), { blobUrl: "a", filename: "a.pdf", pdfBase64: "x" });
    cleanupInvoices.push(invoice.id);

    expect(invoice.purchaseOrderId).toBe(po.id);
    expect(invoice.supplierId).toBe(supplier.id);
    expect(invoice.projectId).toBe(project.id);
  });

  it("leaves supplierId/projectId/purchaseOrderId null when no match is found", async () => {
    const { owner } = await setup();
    mockExtract.mockResolvedValue(extraction({ supplierName: uniqueSupplierName("Ukendt Leverandør ApS"), total: 100 }));

    const invoice = await processUploadedInvoice(ownerSession(owner), { blobUrl: "a", filename: "a.pdf", pdfBase64: "x" });
    cleanupInvoices.push(invoice.id);

    expect(invoice.supplierId).toBeNull();
    expect(invoice.projectId).toBeNull();
    expect(invoice.purchaseOrderId).toBeNull();
  });

  it("flags a mismatch when the extracted total differs from the matched PO's total by more than 10kr/1%", async () => {
    const { owner } = await setup();
    const name = uniqueSupplierName("Stark Trælast");
    const supplier = await createSupplier(ownerSession(owner), { name });
    cleanupSuppliers.push({ session: ownerSession(owner), id: supplier.id });
    const po = await createPurchaseOrder(ownerSession(owner), {
      supplierId: supplier.id,
      lineItems: [{ description: "Træ", quantity: 10, unitPrice: 100 }],
    });
    cleanupPurchaseOrders.push(po.id);
    await advancePurchaseOrderStatus(ownerSession(owner), po.id, "sent");

    // PO total is 1000. 1015 differs by 15, which exceeds max(10, 10) = 10.
    mockExtract.mockResolvedValue(extraction({ supplierName: name, total: 1015 }));

    const invoice = await processUploadedInvoice(ownerSession(owner), { blobUrl: "a", filename: "a.pdf", pdfBase64: "x" });
    cleanupInvoices.push(invoice.id);

    expect(invoice.mismatchFlag).toBe(true);
  });

  it("does not flag a mismatch when the extracted total exactly matches the matched PO's total", async () => {
    const { owner } = await setup();
    const name = uniqueSupplierName("Stark Trælast");
    const supplier = await createSupplier(ownerSession(owner), { name });
    cleanupSuppliers.push({ session: ownerSession(owner), id: supplier.id });
    const po = await createPurchaseOrder(ownerSession(owner), {
      supplierId: supplier.id,
      lineItems: [{ description: "Træ", quantity: 10, unitPrice: 100 }],
    });
    cleanupPurchaseOrders.push(po.id);
    await advancePurchaseOrderStatus(ownerSession(owner), po.id, "sent");

    mockExtract.mockResolvedValue(extraction({ supplierName: name, total: 1000 }));

    const invoice = await processUploadedInvoice(ownerSession(owner), { blobUrl: "a", filename: "a.pdf", pdfBase64: "x" });
    cleanupInvoices.push(invoice.id);

    expect(invoice.mismatchFlag).toBe(false);
  });

  it("does not flag a mismatch when the difference is exactly at the tolerance boundary", async () => {
    const { owner } = await setup();
    const name = uniqueSupplierName("Stark Trælast");
    const supplier = await createSupplier(ownerSession(owner), { name });
    cleanupSuppliers.push({ session: ownerSession(owner), id: supplier.id });
    const po = await createPurchaseOrder(ownerSession(owner), {
      supplierId: supplier.id,
      lineItems: [{ description: "Træ", quantity: 10, unitPrice: 100 }],
    });
    cleanupPurchaseOrders.push(po.id);
    await advancePurchaseOrderStatus(ownerSession(owner), po.id, "sent");

    // PO total is 1000; a difference of exactly 10 (the boundary) must not flag - the rule is a strict ">".
    mockExtract.mockResolvedValue(extraction({ supplierName: name, total: 1010 }));

    const invoice = await processUploadedInvoice(ownerSession(owner), { blobUrl: "a", filename: "a.pdf", pdfBase64: "x" });
    cleanupInvoices.push(invoice.id);

    expect(invoice.mismatchFlag).toBe(false);
  });

  it("flags a duplicate when the same supplier + invoice number already exists", async () => {
    const { owner } = await setup();
    const name = uniqueSupplierName("Stark Trælast");
    const supplier = await createSupplier(ownerSession(owner), { name });
    cleanupSuppliers.push({ session: ownerSession(owner), id: supplier.id });

    mockExtract.mockResolvedValue(extraction({ supplierName: name, invoiceNumber: "F-100", total: 50 }));
    const first = await processUploadedInvoice(ownerSession(owner), { blobUrl: "a", filename: "a.pdf", pdfBase64: "x" });
    cleanupInvoices.push(first.id);
    expect(first.duplicateOfId).toBeNull();

    const second = await processUploadedInvoice(ownerSession(owner), { blobUrl: "b", filename: "b.pdf", pdfBase64: "y" });
    cleanupInvoices.push(second.id);

    expect(second.duplicateOfId).toBe(first.id);
  });

  it("flags a duplicate against an already-approved existing invoice, not only a pending one", async () => {
    const { owner } = await setup();
    const name = uniqueSupplierName("Stark Trælast");
    const supplier = await createSupplier(ownerSession(owner), { name });
    cleanupSuppliers.push({ session: ownerSession(owner), id: supplier.id });

    mockExtract.mockResolvedValue(extraction({ supplierName: name, invoiceNumber: "F-100", total: 50 }));
    const first = await processUploadedInvoice(ownerSession(owner), { blobUrl: "a", filename: "a.pdf", pdfBase64: "x" });
    cleanupInvoices.push(first.id);
    await approveSupplierInvoice(ownerSession(owner), first.id);

    const second = await processUploadedInvoice(ownerSession(owner), { blobUrl: "b", filename: "b.pdf", pdfBase64: "y" });
    cleanupInvoices.push(second.id);

    expect(second.duplicateOfId).toBe(first.id);
  });

  it("does not flag a duplicate against a rejected existing invoice - a resubmission is a legitimate re-entry", async () => {
    const { owner } = await setup();
    const name = uniqueSupplierName("Stark Trælast");
    const supplier = await createSupplier(ownerSession(owner), { name });
    cleanupSuppliers.push({ session: ownerSession(owner), id: supplier.id });

    mockExtract.mockResolvedValue(extraction({ supplierName: name, invoiceNumber: "F-100", total: 50 }));
    const first = await processUploadedInvoice(ownerSession(owner), { blobUrl: "a", filename: "a.pdf", pdfBase64: "x" });
    cleanupInvoices.push(first.id);
    await rejectSupplierInvoice(ownerSession(owner), first.id);

    const second = await processUploadedInvoice(ownerSession(owner), { blobUrl: "b", filename: "b.pdf", pdfBase64: "y" });
    cleanupInvoices.push(second.id);

    expect(second.duplicateOfId).toBeNull();
  });

  it("does not flag a duplicate when the invoice numbers differ", async () => {
    const { owner } = await setup();
    const name = uniqueSupplierName("Stark Trælast");
    const supplier = await createSupplier(ownerSession(owner), { name });
    cleanupSuppliers.push({ session: ownerSession(owner), id: supplier.id });

    mockExtract.mockResolvedValue(extraction({ supplierName: name, invoiceNumber: "F-100", total: 50 }));
    const first = await processUploadedInvoice(ownerSession(owner), { blobUrl: "a", filename: "a.pdf", pdfBase64: "x" });
    cleanupInvoices.push(first.id);

    mockExtract.mockResolvedValue(extraction({ supplierName: name, invoiceNumber: "F-101", total: 50 }));
    const second = await processUploadedInvoice(ownerSession(owner), { blobUrl: "b", filename: "b.pdf", pdfBase64: "y" });
    cleanupInvoices.push(second.id);

    expect(second.duplicateOfId).toBeNull();
  });

  it("does not flag a duplicate for the same invoice number under a different supplier", async () => {
    const { owner } = await setup();
    const nameA = uniqueSupplierName("Stark Trælast");
    const nameB = uniqueSupplierName("Bygma");
    const supplierA = await createSupplier(ownerSession(owner), { name: nameA });
    cleanupSuppliers.push({ session: ownerSession(owner), id: supplierA.id });
    const supplierB = await createSupplier(ownerSession(owner), { name: nameB });
    cleanupSuppliers.push({ session: ownerSession(owner), id: supplierB.id });

    mockExtract.mockResolvedValue(extraction({ supplierName: nameA, invoiceNumber: "F-100", total: 50 }));
    const first = await processUploadedInvoice(ownerSession(owner), { blobUrl: "a", filename: "a.pdf", pdfBase64: "x" });
    cleanupInvoices.push(first.id);

    mockExtract.mockResolvedValue(extraction({ supplierName: nameB, invoiceNumber: "F-100", total: 50 }));
    const second = await processUploadedInvoice(ownerSession(owner), { blobUrl: "b", filename: "b.pdf", pdfBase64: "y" });
    cleanupInvoices.push(second.id);

    expect(second.duplicateOfId).toBeNull();
  });

  it("does not flag a duplicate when the invoice number could not be extracted", async () => {
    const { owner } = await setup();
    const name = uniqueSupplierName("Stark Trælast");
    const supplier = await createSupplier(ownerSession(owner), { name });
    cleanupSuppliers.push({ session: ownerSession(owner), id: supplier.id });

    mockExtract.mockResolvedValue(extraction({ supplierName: name, invoiceNumber: null, total: 50 }));
    const first = await processUploadedInvoice(ownerSession(owner), { blobUrl: "a", filename: "a.pdf", pdfBase64: "x" });
    cleanupInvoices.push(first.id);

    const second = await processUploadedInvoice(ownerSession(owner), { blobUrl: "b", filename: "b.pdf", pdfBase64: "y" });
    cleanupInvoices.push(second.id);

    expect(second.duplicateOfId).toBeNull();
  });

  it("creates a reviewable row with extractionFailed true when extraction fails, without throwing", async () => {
    const { owner } = await setup();
    mockExtract.mockResolvedValue(extraction({ extractionFailed: true }));

    const invoice = await processUploadedInvoice(ownerSession(owner), { blobUrl: "a", filename: "a.pdf", pdfBase64: "x" });
    cleanupInvoices.push(invoice.id);

    expect(invoice.extractionFailed).toBe(true);
    expect(invoice.status).toBe("pending_review");
    expect(invoice.supplierId).toBeNull();
    expect(invoice.invoiceNumber).toBeNull();
    expect(invoice.extractedTotal).toBeNull();
  });

  it("stores extracted line items on the invoice", async () => {
    const { owner } = await setup();
    mockExtract.mockResolvedValue(
      extraction({
        total: 60,
        lineItems: [
          { description: "Skruer", quantity: 10, unitPrice: 5 },
          { description: "Søm", quantity: 4, unitPrice: 2.5 },
        ],
      })
    );

    const invoice = await processUploadedInvoice(ownerSession(owner), { blobUrl: "a", filename: "a.pdf", pdfBase64: "x" });
    cleanupInvoices.push(invoice.id);

    const detail = await getSupplierInvoice(ownerSession(owner), invoice.id);
    expect(detail.lineItems).toHaveLength(2);
    expect(detail.lineItems.map((li) => li.lineTotal).sort()).toEqual([10, 50]);
  });

  it("rejects a non-owner session", async () => {
    const { owner } = await setup();
    mockExtract.mockResolvedValue(extraction());
    await expect(
      processUploadedInvoice(carpenterSession(owner), { blobUrl: "a", filename: "a.pdf", pdfBase64: "x" })
    ).rejects.toThrow("Not authorized");
    expect(mockExtract).not.toHaveBeenCalled();
  });
});
