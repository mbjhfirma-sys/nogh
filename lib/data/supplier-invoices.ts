import { and, asc, desc, eq, inArray, ne } from "drizzle-orm";
import { db } from "@/db";
import { supplierInvoices, supplierInvoiceLineItems, suppliers, projects, purchaseOrders, purchaseOrderLineItems } from "@/db/schema";
import { extractInvoiceFromPdf, type ExtractedInvoice } from "@/lib/ai/invoice-extraction";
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
          organizationId: session.user.organizationId,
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

function normalizeSupplierName(name: string): string {
  return name.trim().toLowerCase();
}

/**
 * Matching step 1: a plain "#<id>"-style purchase-order reference the owner
 * wrote on their own PO (or the model found verbatim in the supplier's
 * invoice text). The extraction schema has no dedicated "reference" field,
 * so every extracted string the model returned (supplier name, invoice
 * number, each line item's description) is scanned - any of them is a
 * plausible place for the model to have carried such a reference through.
 */
async function findPoReferenceInExtraction(session: AppSession, extraction: ExtractedInvoice): Promise<number | null> {
  const candidates = [extraction.supplierName, extraction.invoiceNumber, ...extraction.lineItems.map((li) => li.description)].filter(
    (s): s is string => !!s
  );
  const text = candidates.join(" ");
  const referencedIds = [...text.matchAll(/#(\d+)/g)].map((m) => Number(m[1]));
  if (referencedIds.length === 0) return null;

  const matches = await db
    .select({ id: purchaseOrders.id })
    .from(purchaseOrders)
    .where(and(eq(purchaseOrders.organizationId, session.user.organizationId), inArray(purchaseOrders.id, referencedIds)));
  return matches[0]?.id ?? null;
}

/** Matching step 2: exact normalized-name match, same convention as Phase F's findBestPriceAcrossSuppliers. */
async function findSupplierByExactName(session: AppSession, name: string | null) {
  if (!name) return null;
  const normalized = normalizeSupplierName(name);
  const rows = await db.select().from(suppliers).where(eq(suppliers.organizationId, session.user.organizationId));
  return rows.find((s) => normalizeSupplierName(s.name) === normalized) ?? null;
}

async function findSingleOpenPurchaseOrder(session: AppSession, supplierId: number) {
  const rows = await db
    .select()
    .from(purchaseOrders)
    .where(
      and(
        eq(purchaseOrders.organizationId, session.user.organizationId),
        eq(purchaseOrders.supplierId, supplierId),
        inArray(purchaseOrders.status, ["sent", "confirmed"])
      )
    );
  return rows.length === 1 ? rows[0] : null;
}

async function getPurchaseOrderTotal(poId: number): Promise<number> {
  const lines = await db
    .select({ lineTotal: purchaseOrderLineItems.lineTotal })
    .from(purchaseOrderLineItems)
    .where(eq(purchaseOrderLineItems.purchaseOrderId, poId));
  return lines.reduce((sum, l) => sum + l.lineTotal, 0);
}

/**
 * The single entry point the upload UI calls: creates the bare row,
 * extracts, matches, reconciles, dedupes, and persists every field onto the
 * row in one update - never a thrown error for a PDF the model can't read,
 * since extractInvoiceFromPdf itself never throws on a parse failure.
 */
export async function processUploadedInvoice(
  session: AppSession,
  data: { blobUrl: string; filename: string; pdfBase64: string }
): Promise<SupplierInvoice> {
  requireOwner(session);

  const invoice = await createSupplierInvoice(session, { blobUrl: data.blobUrl, filename: data.filename });
  const extraction = await extractInvoiceFromPdf(data.pdfBase64);

  if (extraction.extractionFailed) {
    const [updated] = await db
      .update(supplierInvoices)
      .set({ extractionFailed: true })
      .where(eq(supplierInvoices.id, invoice.id))
      .returning();
    return updated;
  }

  let purchaseOrderId = await findPoReferenceInExtraction(session, extraction);
  let supplierId: number | null = null;
  let projectId: number | null = null;

  if (purchaseOrderId !== null) {
    const [po] = await db.select().from(purchaseOrders).where(eq(purchaseOrders.id, purchaseOrderId)).limit(1);
    supplierId = po.supplierId;
    projectId = po.projectId;
  } else {
    const supplier = await findSupplierByExactName(session, extraction.supplierName);
    if (supplier) {
      supplierId = supplier.id;
      const po = await findSingleOpenPurchaseOrder(session, supplier.id);
      if (po) {
        purchaseOrderId = po.id;
        projectId = po.projectId;
      }
    }
  }

  let mismatchFlag = false;
  if (purchaseOrderId !== null && extraction.total !== null) {
    const poTotal = await getPurchaseOrderTotal(purchaseOrderId);
    mismatchFlag = Math.abs(extraction.total - poTotal) > Math.max(10, poTotal * 0.01);
  }

  // Duplicate detection only runs when both this invoice and an existing one
  // have a non-null invoiceNumber for the same resolved supplierId - there's
  // no reliable key to match on otherwise. A rejected invoice is excluded:
  // rejecting it means it wasn't a valid record, so a resubmission with the
  // same number is a legitimate re-entry, not a duplicate.
  let duplicateOfId: number | null = null;
  if (supplierId !== null && extraction.invoiceNumber !== null) {
    const [existing] = await db
      .select({ id: supplierInvoices.id })
      .from(supplierInvoices)
      .where(
        and(
          eq(supplierInvoices.organizationId, session.user.organizationId),
          eq(supplierInvoices.supplierId, supplierId),
          eq(supplierInvoices.invoiceNumber, extraction.invoiceNumber),
          inArray(supplierInvoices.status, ["pending_review", "approved"]),
          ne(supplierInvoices.id, invoice.id)
        )
      )
      .limit(1);
    if (existing) duplicateOfId = existing.id;
  }

  if (extraction.lineItems.length > 0) {
    await db.insert(supplierInvoiceLineItems).values(
      extraction.lineItems.map((item) => ({
        organizationId: session.user.organizationId,
        supplierInvoiceId: invoice.id,
        description: item.description,
        quantity: item.quantity,
        unitPrice: item.unitPrice,
        lineTotal: item.quantity * item.unitPrice,
      }))
    );
  }

  const [updated] = await db
    .update(supplierInvoices)
    .set({
      supplierId,
      projectId,
      purchaseOrderId,
      invoiceNumber: extraction.invoiceNumber,
      invoiceDate: extraction.invoiceDate,
      extractedTotal: extraction.total,
      mismatchFlag,
      duplicateOfId,
    })
    .where(eq(supplierInvoices.id, invoice.id))
    .returning();
  return updated;
}
