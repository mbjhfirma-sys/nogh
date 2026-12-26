import { and, asc, desc, eq, inArray, like, ne } from "drizzle-orm";
import { db } from "@/db";
import { invoices, invoiceLineItems, quotes, quoteLineItems } from "@/db/schema";
import type { AppSession } from "./session";
import { copenhagenDateString } from "@/lib/time";

function requireOwner(session: AppSession) {
  if (session.user.role !== "owner") {
    throw new Error("Not authorized");
  }
}

export type Invoice = typeof invoices.$inferSelect;
export type InvoiceLineItem = typeof invoiceLineItems.$inferSelect;

/** Reads the current max sequence for this org+year, then returns the next
 * F-YYYY-NNNN number - same read-then-insert shape, and same small accepted
 * race window, as quotes.ts's nextQuoteNumber. Not exported: Tasks 2/3 call
 * it internally from this same file. */
async function nextInvoiceNumber(organizationId: number): Promise<string> {
  const prefix = `F-${copenhagenDateString(new Date()).slice(0, 4)}-`;
  const existing = await db
    .select({ invoiceNumber: invoices.invoiceNumber })
    .from(invoices)
    .where(and(eq(invoices.organizationId, organizationId), like(invoices.invoiceNumber, `${prefix}%`)));

  let maxSeq = 0;
  for (const row of existing) {
    const n = parseInt(row.invoiceNumber.slice(prefix.length), 10);
    if (!Number.isNaN(n) && n > maxSeq) maxSeq = n;
  }
  return `${prefix}${String(maxSeq + 1).padStart(4, "0")}`;
}

export async function listInvoices(session: AppSession, filter?: { status?: Invoice["status"] }) {
  requireOwner(session);
  const conditions = [eq(invoices.organizationId, session.user.organizationId)];
  if (filter?.status !== undefined) conditions.push(eq(invoices.status, filter.status));

  return db
    .select()
    .from(invoices)
    .where(and(...conditions))
    .orderBy(desc(invoices.createdAt));
}

export async function getInvoice(session: AppSession, id: number) {
  requireOwner(session);

  const [invoice] = await db
    .select()
    .from(invoices)
    .where(and(eq(invoices.id, id), eq(invoices.organizationId, session.user.organizationId)))
    .limit(1);
  if (!invoice) throw new Error("Not authorized");

  const lineItems = await db
    .select()
    .from(invoiceLineItems)
    .where(eq(invoiceLineItems.invoiceId, id))
    .orderBy(asc(invoiceLineItems.position));

  return { ...invoice, lineItems };
}

async function requireInvoiceInOrg(session: AppSession, id: number): Promise<Invoice> {
  const [invoice] = await db
    .select()
    .from(invoices)
    .where(and(eq(invoices.id, id), eq(invoices.organizationId, session.user.organizationId)))
    .limit(1);
  if (!invoice) throw new Error("Not authorized");
  return invoice;
}

/** Only reachable from sent/overdue - an invoice must have actually gone
 * out before it can be paid, and can never be re-marked paid or paid from
 * void. */
export async function markInvoicePaid(session: AppSession, id: number) {
  requireOwner(session);
  await requireInvoiceInOrg(session, id);

  const [updated] = await db
    .update(invoices)
    .set({ status: "paid", paidAt: new Date() })
    .where(
      and(
        eq(invoices.id, id),
        eq(invoices.organizationId, session.user.organizationId),
        inArray(invoices.status, ["sent", "overdue"])
      )
    )
    .returning();
  if (!updated) throw new Error("Kan kun markere en faktura som betalt, når den er sendt eller forfalden");
  return updated;
}

/** From any status except void itself - voiding is the correction path for
 * a mistake on an already-sent invoice (a new invoice gets a new number,
 * per the design doc's anti-goals), never a delete. */
export async function voidInvoice(session: AppSession, id: number) {
  requireOwner(session);
  await requireInvoiceInOrg(session, id);

  const [updated] = await db
    .update(invoices)
    .set({ status: "void" })
    .where(and(eq(invoices.id, id), eq(invoices.organizationId, session.user.organizationId), ne(invoices.status, "void")))
    .returning();
  if (!updated) throw new Error("Fakturaen er allerede annulleret");
  return updated;
}

/**
 * Copies an accepted quote's line items 1:1 (its costPricePerUnit/
 * sellPricePerUnit already has the markup decided at quoting time baked
 * in) into a new draft invoice. sourceHoursEntryId/sourceMaterialId are
 * both left null - a quote's line items were never tied to a specific
 * hours entry or material request, unlike generateInvoiceFromProject's
 * lines.
 */
export async function generateInvoiceFromQuote(session: AppSession, quoteId: number): Promise<Invoice> {
  requireOwner(session);
  const organizationId = session.user.organizationId;

  const [quote] = await db
    .select()
    .from(quotes)
    .where(and(eq(quotes.id, quoteId), eq(quotes.organizationId, organizationId)))
    .limit(1);
  if (!quote) throw new Error("Not authorized");
  if (quote.status !== "accepted") throw new Error("Kan kun oprette faktura fra et accepteret tilbud");

  const sourceItems = await db
    .select()
    .from(quoteLineItems)
    .where(eq(quoteLineItems.quoteId, quoteId))
    .orderBy(asc(quoteLineItems.position));

  const invoiceNumber = await nextInvoiceNumber(organizationId);
  const [invoice] = await db
    .insert(invoices)
    .values({
      organizationId,
      customerId: quote.customerId,
      projectId: quote.projectId,
      quoteId: quote.id,
      invoiceNumber,
      status: "draft",
    })
    .returning();

  if (sourceItems.length > 0) {
    await db.insert(invoiceLineItems).values(
      sourceItems.map((item) => ({
        organizationId,
        invoiceId: invoice.id,
        position: item.position,
        description: item.description,
        quantity: item.quantity,
        costPricePerUnit: item.costPricePerUnit,
        sellPricePerUnit: item.sellPricePerUnit,
      }))
    );
  }

  return invoice;
}
