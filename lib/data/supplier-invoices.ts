import { and, asc, desc, eq } from "drizzle-orm";
import { db } from "@/db";
import { supplierInvoices, supplierInvoiceLineItems, suppliers, projects, purchaseOrders } from "@/db/schema";
import type { AppSession } from "./session";

function requireOwner(session: AppSession) {
  if (session.user.role !== "owner") {
    throw new Error("Not authorized");
  }
}

export type SupplierInvoice = typeof supplierInvoices.$inferSelect;
export type SupplierInvoiceLineItem = typeof supplierInvoiceLineItems.$inferSelect;

async function requireSupplierInOrg(session: AppSession, supplierId: number) {
  const [supplier] = await db
    .select({ id: suppliers.id })
    .from(suppliers)
    .where(and(eq(suppliers.id, supplierId), eq(suppliers.organizationId, session.user.organizationId)))
    .limit(1);
  if (!supplier) throw new Error("Not authorized");
}

async function requireProjectInOrg(session: AppSession, projectId: number) {
  const [project] = await db
    .select({ id: projects.id })
    .from(projects)
    .where(and(eq(projects.id, projectId), eq(projects.organizationId, session.user.organizationId)))
    .limit(1);
  if (!project) throw new Error("Not authorized");
}

async function requirePurchaseOrderInOrg(session: AppSession, purchaseOrderId: number) {
  const [po] = await db
    .select({ id: purchaseOrders.id })
    .from(purchaseOrders)
    .where(and(eq(purchaseOrders.id, purchaseOrderId), eq(purchaseOrders.organizationId, session.user.organizationId)))
    .limit(1);
  if (!po) throw new Error("Not authorized");
}

async function requireInvoiceInOrg(session: AppSession, id: number): Promise<SupplierInvoice> {
  const [invoice] = await db
    .select()
    .from(supplierInvoices)
    .where(and(eq(supplierInvoices.id, id), eq(supplierInvoices.organizationId, session.user.organizationId)))
    .limit(1);
  if (!invoice) throw new Error("Not authorized");
  return invoice;
}

/**
 * Creates a bare row with every extracted field null, status
 * "pending_review" - extraction is a separate step (lib/ai/invoice-extraction.ts,
 * run by processUploadedInvoice), not this function's job.
 */
export async function createSupplierInvoice(session: AppSession, data: { blobUrl: string; filename: string }) {
  requireOwner(session);

  const [created] = await db
    .insert(supplierInvoices)
    .values({
      organizationId: session.user.organizationId,
      blobUrl: data.blobUrl,
      filename: data.filename,
      status: "pending_review",
    })
    .returning();
  return created;
}

export async function listSupplierInvoices(session: AppSession, filter?: { status?: "pending_review" | "approved" | "rejected" }) {
  requireOwner(session);

  const conditions = [eq(supplierInvoices.organizationId, session.user.organizationId)];
  if (filter?.status !== undefined) conditions.push(eq(supplierInvoices.status, filter.status));

  return db
    .select()
    .from(supplierInvoices)
    .where(and(...conditions))
    .orderBy(desc(supplierInvoices.createdAt));
}

export async function getSupplierInvoice(session: AppSession, id: number) {
  requireOwner(session);
  const invoice = await requireInvoiceInOrg(session, id);

  const lineItems = await db
    .select()
    .from(supplierInvoiceLineItems)
    .where(eq(supplierInvoiceLineItems.supplierInvoiceId, id))
    .orderBy(asc(supplierInvoiceLineItems.id));

  return { ...invoice, lineItems };
}

/**
 * The owner's manual corrections before approval. Replaces the full
 * line-item set when lineItems is given, recomputing extractedTotal as
 * their sum - never a partial merge, since a half-corrected total would be
 * worse than either the original extraction or a fully manual one.
 */
export async function updateSupplierInvoiceFields(
  session: AppSession,
  id: number,
  data: {
    supplierId?: number | null;
    projectId?: number | null;
    purchaseOrderId?: number | null;
    invoiceNumber?: string | null;
    invoiceDate?: string | null;
    lineItems?: { description: string; quantity: number; unitPrice: number }[];
  }
) {
  requireOwner(session);
  await requireInvoiceInOrg(session, id);

  if (data.supplierId !== undefined && data.supplierId !== null) await requireSupplierInOrg(session, data.supplierId);
  if (data.projectId !== undefined && data.projectId !== null) await requireProjectInOrg(session, data.projectId);
  if (data.purchaseOrderId !== undefined && data.purchaseOrderId !== null) await requirePurchaseOrderInOrg(session, data.purchaseOrderId);

  const updates: Partial<typeof supplierInvoices.$inferInsert> = {};
  if (data.supplierId !== undefined) updates.supplierId = data.supplierId;
  if (data.projectId !== undefined) updates.projectId = data.projectId;
  if (data.purchaseOrderId !== undefined) updates.purchaseOrderId = data.purchaseOrderId;
  if (data.invoiceNumber !== undefined) updates.invoiceNumber = data.invoiceNumber;
  if (data.invoiceDate !== undefined) updates.invoiceDate = data.invoiceDate;

  if (data.lineItems !== undefined) {
    await db.delete(supplierInvoiceLineItems).where(eq(supplierInvoiceLineItems.supplierInvoiceId, id));
    if (data.lineItems.length > 0) {
      await db.insert(supplierInvoiceLineItems).values(
        data.lineItems.map((item) => ({
          supplierInvoiceId: id,
          description: item.description,
          quantity: item.quantity,
          unitPrice: item.unitPrice,
          lineTotal: item.quantity * item.unitPrice,
        }))
      );
    }
    updates.extractedTotal = data.lineItems.reduce((sum, item) => sum + item.quantity * item.unitPrice, 0);
  }

  const [updated] = await db.update(supplierInvoices).set(updates).where(eq(supplierInvoices.id, id)).returning();
  return updated;
}

export async function approveSupplierInvoice(session: AppSession, id: number) {
  requireOwner(session);
  await requireInvoiceInOrg(session, id);

  const [updated] = await db
    .update(supplierInvoices)
    .set({ status: "approved", reviewedBy: session.user.id, reviewedAt: new Date() })
    .where(and(eq(supplierInvoices.id, id), eq(supplierInvoices.status, "pending_review")))
    .returning();
  if (!updated) throw new Error("Kan kun godkende en faktura, der afventer gennemgang");
  return updated;
}

/**
 * A status change only, never a delete - the uploaded PDF (blobUrl) and
 * every extracted/manual field stay on the row so the owner can re-review,
 * re-match, or re-upload later.
 */
export async function rejectSupplierInvoice(session: AppSession, id: number) {
  requireOwner(session);
  await requireInvoiceInOrg(session, id);

  const [updated] = await db
    .update(supplierInvoices)
    .set({ status: "rejected", reviewedBy: session.user.id, reviewedAt: new Date() })
    .where(and(eq(supplierInvoices.id, id), eq(supplierInvoices.status, "pending_review")))
    .returning();
  if (!updated) throw new Error("Kan kun afvise en faktura, der afventer gennemgang");
  return updated;
}
