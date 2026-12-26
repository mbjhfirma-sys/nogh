import { describe, it, expect, afterEach } from "vitest";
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
import { createPurchaseOrder } from "./purchase-orders";
import {
  createSupplierInvoice,
  listSupplierInvoices,
  getSupplierInvoice,
  updateSupplierInvoiceFields,
  approveSupplierInvoice,
  rejectSupplierInvoice,
} from "./supplier-invoices";
import type { AppSession } from "./session";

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
