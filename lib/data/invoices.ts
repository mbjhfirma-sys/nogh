import { and, asc, desc, eq, inArray, isNotNull, like, lte, ne } from "drizzle-orm";
import { db } from "@/db";
import {
  invoices,
  invoiceLineItems,
  quotes,
  quoteLineItems,
  projects,
  timeEntries,
  materialRequests,
  purchaseOrderLineItems,
  supplierCatalogItems,
  userCostRates,
  organizations,
} from "@/db/schema";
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

/** The entry owner's cost rate effective at the entry's own date - never
 * "today's" rate (unlike settings.ts's getBillingRates, this must stay
 * historically accurate for a project invoiced long after the work was
 * logged), and never the most recently *inserted* row - same
 * effectiveFrom-ordering discipline as lib/data/cost-rates.ts's
 * getCurrentUserCostRate, duplicated here since that function is hardcoded
 * to "today". */
async function costRateForUserAt(userId: number, dateString: string): Promise<number> {
  const [row] = await db
    .select({ hourlyCostRate: userCostRates.hourlyCostRate })
    .from(userCostRates)
    .where(and(eq(userCostRates.userId, userId), lte(userCostRates.effectiveFrom, dateString)))
    .orderBy(desc(userCostRates.effectiveFrom), desc(userCostRates.id))
    .limit(1);
  return row?.hourlyCostRate ?? 0;
}

/**
 * Pulls every work time entry and every fulfilled material request for a
 * project that no earlier invoice has already billed (the "since last
 * invoice" window - see sourceHoursEntryId/sourceMaterialId), prices hours
 * at the org's defaultHourlyBillingRate (cost = the carpenter's own
 * historical rate, or 0 if none is on record - that's for the owner's
 * margin visibility only, never a reason to block billing the customer)
 * and materials at their known purchase cost plus defaultMaterialMarkupPercent
 * (via a linked purchaseOrderLineItems row first, else the request's
 * linked catalog item), skipping - never zero-pricing - a material with no
 * cost on record at all and reporting it back in skippedMaterials.
 */
export async function generateInvoiceFromProject(
  session: AppSession,
  projectId: number
): Promise<{ invoice: Invoice; skippedMaterials: string[] }> {
  requireOwner(session);
  const organizationId = session.user.organizationId;

  const [org] = await db.select().from(organizations).where(eq(organizations.id, organizationId)).limit(1);
  if (org?.defaultHourlyBillingRate == null || org?.defaultMaterialMarkupPercent == null) {
    throw new Error("Udfyld timepris og materialeavance under Indstillinger, før en faktura kan oprettes fra et projekt");
  }

  const [project] = await db
    .select()
    .from(projects)
    .where(and(eq(projects.id, projectId), eq(projects.organizationId, organizationId)))
    .limit(1);
  if (!project) throw new Error("Not authorized");
  if (project.customerId == null) throw new Error("Projektet har ingen kunde tilknyttet");

  const alreadyBilledHours = new Set(
    (
      await db
        .select({ id: invoiceLineItems.sourceHoursEntryId })
        .from(invoiceLineItems)
        .where(and(eq(invoiceLineItems.organizationId, organizationId), isNotNull(invoiceLineItems.sourceHoursEntryId)))
    ).map((r) => r.id)
  );
  const alreadyBilledMaterials = new Set(
    (
      await db
        .select({ id: invoiceLineItems.sourceMaterialId })
        .from(invoiceLineItems)
        .where(and(eq(invoiceLineItems.organizationId, organizationId), isNotNull(invoiceLineItems.sourceMaterialId)))
    ).map((r) => r.id)
  );

  const entries = await db
    .select()
    .from(timeEntries)
    .where(and(eq(timeEntries.projectId, projectId), eq(timeEntries.type, "work")));
  const billableEntries = entries.filter((e) => e.endedAt != null && !alreadyBilledHours.has(e.id));

  const requests = await db
    .select()
    .from(materialRequests)
    .where(and(eq(materialRequests.projectId, projectId), eq(materialRequests.status, "fulfilled")));
  const billableRequests = requests.filter((r) => !alreadyBilledMaterials.has(r.id));

  type NewLine = { description: string; quantity: number; costPricePerUnit: number; sellPricePerUnit: number; sourceHoursEntryId: number | null; sourceMaterialId: number | null };
  const lines: NewLine[] = [];

  for (const entry of billableEntries) {
    const hours = (entry.endedAt!.getTime() - entry.startedAt.getTime()) / 3600000;
    const dateString = copenhagenDateString(entry.startedAt);
    const cost = await costRateForUserAt(entry.userId, dateString);
    lines.push({
      description: `Timer - ${entry.activity ?? "Arbejde"} - ${dateString}`,
      quantity: hours,
      costPricePerUnit: cost,
      sellPricePerUnit: org.defaultHourlyBillingRate,
      sourceHoursEntryId: entry.id,
      sourceMaterialId: null,
    });
  }

  const skippedMaterials: string[] = [];
  for (const request of billableRequests) {
    let cost: number | null = null;

    const [poLine] = await db
      .select({ unitPrice: purchaseOrderLineItems.unitPrice })
      .from(purchaseOrderLineItems)
      .where(eq(purchaseOrderLineItems.materialRequestId, request.id))
      .limit(1);
    if (poLine) {
      cost = poLine.unitPrice;
    } else if (request.catalogItemId != null) {
      const [catalogItem] = await db
        .select({ unitPrice: supplierCatalogItems.unitPrice })
        .from(supplierCatalogItems)
        .where(eq(supplierCatalogItems.id, request.catalogItemId))
        .limit(1);
      if (catalogItem) cost = catalogItem.unitPrice;
    }

    if (cost == null) {
      skippedMaterials.push(request.item);
      continue;
    }

    lines.push({
      description: `${request.item} (${request.quantity})`,
      quantity: 1,
      costPricePerUnit: cost,
      sellPricePerUnit: cost * (1 + org.defaultMaterialMarkupPercent / 100),
      sourceHoursEntryId: null,
      sourceMaterialId: request.id,
    });
  }

  const invoiceNumber = await nextInvoiceNumber(organizationId);
  const [invoice] = await db
    .insert(invoices)
    .values({
      organizationId,
      customerId: project.customerId,
      projectId: project.id,
      quoteId: null,
      invoiceNumber,
      status: "draft",
    })
    .returning();

  if (lines.length > 0) {
    await db.insert(invoiceLineItems).values(
      lines.map((line, index) => ({
        organizationId,
        invoiceId: invoice.id,
        position: index + 1,
        ...line,
      }))
    );
  }

  return { invoice, skippedMaterials };
}
