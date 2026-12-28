import { randomBytes } from "node:crypto";
import { and, asc, desc, eq, inArray, isNotNull, like, ne, sql } from "drizzle-orm";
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
  customers,
  customerContacts,
  customerCommunications,
} from "@/db/schema";
import type { AppSession } from "./session";
import { sendEmail } from "@/lib/email";
import { sendSms } from "@/lib/sms";
import { renderInvoicePdf, type InvoicePdfData } from "@/lib/invoice-pdf";
import { copenhagenDateString } from "@/lib/time";
import { addDays } from "@/lib/calendar-week";
import { scheduleWebhookEvent } from "./webhooks";
import { toApiInvoice } from "./public-api";

// Base URL for the customer-facing link a sent invoice's email includes.
// Same server-only, no-NEXT_PUBLIC_-prefix convention as lib/data/quotes.ts's
// own APP_URL, duplicated here per Global Constraints rather than imported.
const APP_URL = process.env.APP_URL ?? "http://localhost:3000";

function requireOwner(session: AppSession) {
  if (session.user.role !== "owner") {
    throw new Error("Not authorized");
  }
}

/** Same shape as lib/data/customer-communications.ts's own normalizeDanishPhone
 * (duplicated locally, not imported, per Global Constraints): GatewayAPI needs
 * a full MSISDN. */
function normalizeDanishPhone(to: string): string {
  const digits = to.replace(/\D/g, "");
  return digits.length === 8 ? `45${digits}` : digits;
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

  scheduleWebhookEvent(session.user.organizationId, "invoice.paid", toApiInvoice(updated));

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
  const values = {
    organizationId,
    customerId: quote.customerId,
    projectId: quote.projectId,
    quoteId: quote.id,
    invoiceNumber,
    status: "draft" as const,
  };

  if (sourceItems.length === 0) {
    const [created] = await db.insert(invoices).values(values).returning();
    return created;
  }

  // The line items need the invoice's id, so they can't be pre-built
  // independently for db.batch - reserve the id up front instead, so both
  // inserts can still be sent together as one atomic batch (this driver's
  // neon-http db has no db.transaction support; db.batch is its actual
  // atomic mechanism - same pattern as lib/data/quotes.ts's own createQuote).
  // Without this, a failure on the second insert would otherwise leave an
  // orphaned, line-item-less invoice row from the first insert already
  // committed.
  const reserved = await db.execute<{ nextval: string }>(sql`select nextval('invoices_id_seq') as nextval`);
  const id = Number(reserved.rows[0].nextval);

  const [[created]] = await db.batch([
    db.insert(invoices).values({ id, ...values }).returning(),
    db.insert(invoiceLineItems).values(
      sourceItems.map((item) => ({
        organizationId,
        invoiceId: id,
        position: item.position,
        description: item.description,
        quantity: item.quantity,
        costPricePerUnit: item.costPricePerUnit,
        sellPricePerUnit: item.sellPricePerUnit,
      }))
    ),
  ]);
  return created;
}

/** Loads every cost-rate row on record for the given users in one query and
 * returns a resolver that picks, per call, the row whose effectiveFrom is
 * the latest at-or-before a given date - never "today's" rate (unlike
 * settings.ts's getBillingRates, this must stay historically accurate for a
 * project invoiced long after the work was logged), and never the most
 * recently *inserted* row - same effectiveFrom-ordering discipline as
 * lib/data/cost-rates.ts's getCurrentUserCostRate, duplicated here since
 * that function is hardcoded to "today". Batches what used to be one query
 * per billable time entry (lib/data/payroll.ts's getPayrollReport has the
 * same shape batched the same way, for its own per-user loop). userCostRates
 * has no organizationId column - userId alone already scopes it, since a
 * user belongs to exactly one organization. */
async function costRateResolverForUsers(userIds: number[]): Promise<(userId: number, dateString: string) => number> {
  const rows = userIds.length > 0
    ? await db
        .select({ userId: userCostRates.userId, hourlyCostRate: userCostRates.hourlyCostRate, effectiveFrom: userCostRates.effectiveFrom, id: userCostRates.id })
        .from(userCostRates)
        .where(inArray(userCostRates.userId, userIds))
    : [];
  const byUser = new Map<number, typeof rows>();
  for (const row of rows) {
    const list = byUser.get(row.userId);
    if (list) list.push(row);
    else byUser.set(row.userId, [row]);
  }
  return (userId: number, dateString: string): number => {
    const eligible = (byUser.get(userId) ?? []).filter((r) => r.effectiveFrom <= dateString);
    if (eligible.length === 0) return 0;
    eligible.sort((a, b) => (a.effectiveFrom !== b.effectiveFrom ? (a.effectiveFrom < b.effectiveFrom ? 1 : -1) : b.id - a.id));
    return eligible[0].hourlyCostRate;
  };
}

/** projectId itself plus its descendants (Etaper, and their Bloker) - the
 * project tree is capped at two hops down. Duplicated locally rather than
 * importing lib/data/projects.ts's own tree-walk helpers, per this file's
 * Global Constraints. Real work is almost always logged at the leaf level,
 * so without this rollup, invoicing a top-level Project or an Etape would
 * silently miss hours/materials logged against its children. */
async function descendantProjectIds(projectId: number, organizationId: number): Promise<number[]> {
  const children = await db
    .select({ id: projects.id })
    .from(projects)
    .where(and(eq(projects.parentProjectId, projectId), eq(projects.organizationId, organizationId)));
  const childIds = children.map((c) => c.id);
  if (childIds.length === 0) return [projectId];

  const grandchildren = await db
    .select({ id: projects.id })
    .from(projects)
    .where(and(inArray(projects.parentProjectId, childIds), eq(projects.organizationId, organizationId)));

  return [projectId, ...childIds, ...grandchildren.map((g) => g.id)];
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

  const projectIds = await descendantProjectIds(projectId, organizationId);

  const entries = await db
    .select()
    .from(timeEntries)
    .where(and(inArray(timeEntries.projectId, projectIds), eq(timeEntries.type, "work")));
  const billableEntries = entries.filter((e) => e.endedAt != null && !alreadyBilledHours.has(e.id));

  const requests = await db
    .select()
    .from(materialRequests)
    .where(and(inArray(materialRequests.projectId, projectIds), eq(materialRequests.status, "fulfilled")));
  const billableRequests = requests.filter((r) => !alreadyBilledMaterials.has(r.id));

  type NewLine = { description: string; quantity: number; costPricePerUnit: number; sellPricePerUnit: number; sourceHoursEntryId: number | null; sourceMaterialId: number | null };
  const lines: NewLine[] = [];

  const costRateAt = await costRateResolverForUsers([...new Set(billableEntries.map((e) => e.userId))]);
  for (const entry of billableEntries) {
    const hours = (entry.endedAt!.getTime() - entry.startedAt.getTime()) / 3600000;
    const dateString = copenhagenDateString(entry.startedAt);
    lines.push({
      description: `Timer - ${entry.activity ?? "Arbejde"} - ${dateString}`,
      quantity: hours,
      costPricePerUnit: costRateAt(entry.userId, dateString),
      sellPricePerUnit: org.defaultHourlyBillingRate,
      sourceHoursEntryId: entry.id,
      sourceMaterialId: null,
    });
  }

  // Batches what used to be up to two queries per billable material request
  // (a PO-line lookup, then - only if that missed - a catalog-item lookup)
  // into one query per kind for the whole request list. A PO line still
  // wins over the request's own catalogItemId when both are on record, same
  // precedence as before.
  const skippedMaterials: string[] = [];
  const requestIds = billableRequests.map((r) => r.id);
  const poLineRows = requestIds.length > 0
    ? await db
        .select({ materialRequestId: purchaseOrderLineItems.materialRequestId, unitPrice: purchaseOrderLineItems.unitPrice })
        .from(purchaseOrderLineItems)
        .where(and(inArray(purchaseOrderLineItems.materialRequestId, requestIds), eq(purchaseOrderLineItems.organizationId, organizationId)))
    : [];
  const costByRequestId = new Map<number, number>();
  for (const row of poLineRows) {
    if (row.materialRequestId != null && !costByRequestId.has(row.materialRequestId)) {
      costByRequestId.set(row.materialRequestId, row.unitPrice);
    }
  }

  const neededCatalogItemIds = [
    ...new Set(
      billableRequests
        .filter((r) => !costByRequestId.has(r.id) && r.catalogItemId != null)
        .map((r) => r.catalogItemId!)
    ),
  ];
  const catalogItemRows = neededCatalogItemIds.length > 0
    ? await db
        .select({ id: supplierCatalogItems.id, unitPrice: supplierCatalogItems.unitPrice })
        .from(supplierCatalogItems)
        .where(and(inArray(supplierCatalogItems.id, neededCatalogItemIds), eq(supplierCatalogItems.organizationId, organizationId)))
    : [];
  const costByCatalogItemId = new Map(catalogItemRows.map((r) => [r.id, r.unitPrice]));

  for (const request of billableRequests) {
    const cost = costByRequestId.get(request.id) ?? (request.catalogItemId != null ? costByCatalogItemId.get(request.catalogItemId) : undefined);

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
  const values = {
    organizationId,
    customerId: project.customerId,
    projectId: project.id,
    quoteId: null,
    invoiceNumber,
    status: "draft" as const,
  };

  if (lines.length === 0) {
    const [created] = await db.insert(invoices).values(values).returning();
    return { invoice: created, skippedMaterials };
  }

  // Same reserve-the-id-then-db.batch shape as generateInvoiceFromQuote
  // above (see its comment) - without it, a failure on the line-items
  // insert would leave an orphaned, line-item-less invoice row committed.
  const reserved = await db.execute<{ nextval: string }>(sql`select nextval('invoices_id_seq') as nextval`);
  const id = Number(reserved.rows[0].nextval);

  const [[created]] = await db.batch([
    db.insert(invoices).values({ id, ...values }).returning(),
    db.insert(invoiceLineItems).values(
      lines.map((line, index) => ({
        organizationId,
        invoiceId: id,
        position: index + 1,
        ...line,
      }))
    ),
  ]);

  return { invoice: created, skippedMaterials };
}

/** Duplicated locally per Global Constraints, matching
 * lib/data/qa-checklists.ts's own duplicate of quotes.ts's
 * resolveOrganizationName rather than importing it. */
async function resolveOrganizationName(organizationId: number): Promise<string> {
  const [organization] = await db.select({ name: organizations.name }).from(organizations).where(eq(organizations.id, organizationId)).limit(1);
  return organization?.name ?? "Simpledesk";
}

/** The email address a sent invoice goes to: the customer's primary
 * contact, falling back to the customer's own email - duplicated locally,
 * same shape as lib/data/quotes.ts's own resolveQuoteRecipientEmail, per
 * Global Constraints. */
async function resolveInvoiceRecipientEmail(customerId: number, customerEmail: string | null, organizationId: number): Promise<string | null> {
  const [primaryContact] = await db
    .select({ email: customerContacts.email })
    .from(customerContacts)
    .where(and(eq(customerContacts.customerId, customerId), eq(customerContacts.organizationId, organizationId), eq(customerContacts.isPrimary, true)))
    .limit(1);
  return primaryContact?.email ?? customerEmail;
}

/** The primary contact's email and phone together, for sendInvoiceReminder:
 * it needs both (the email recipient, as resolveInvoiceRecipientEmail above
 * does for sendInvoice; the phone for the additional SMS channel), and
 * fetching them in one query here - rather than a second, separate
 * resolveInvoiceRecipientPhone call after the email has already sent and the
 * invoice's status update has already committed - keeps every DB read this
 * function depends on before that point of no return, so a transient DB
 * fault can only ever abort the reminder before anything has been sent or
 * written, never after. */
async function resolveInvoicePrimaryContact(customerId: number, organizationId: number): Promise<{ email: string | null; phone: string | null } | null> {
  const [primaryContact] = await db
    .select({ email: customerContacts.email, phone: customerContacts.phone })
    .from(customerContacts)
    .where(and(eq(customerContacts.customerId, customerId), eq(customerContacts.organizationId, organizationId), eq(customerContacts.isPrimary, true)))
    .limit(1);
  return primaryContact ?? null;
}

function unchangedSinceRead(invoice: Invoice) {
  return and(eq(invoices.id, invoice.id), eq(invoices.organizationId, invoice.organizationId), eq(invoices.status, invoice.status));
}

/** Everything renderInvoicePdf needs, for an invoice in any status. */
export async function getInvoicePdfData(session: AppSession, id: number): Promise<InvoicePdfData> {
  requireOwner(session);
  const detail = await getInvoice(session, id);
  const [customer] = await db
    .select({ name: customers.name })
    .from(customers)
    .where(and(eq(customers.id, detail.customerId), eq(customers.organizationId, session.user.organizationId)))
    .limit(1);
  const organizationName = await resolveOrganizationName(session.user.organizationId);
  return { invoice: detail, organizationName, customerName: customer?.name ?? "", lineItems: detail.lineItems };
}

/**
 * Only from draft: sets issuedAt/dueAt (netto 14 dage), mints a fresh
 * accessToken, renders the PDF, emails it to the customer, and logs a
 * customerCommunications row - all mirroring lib/data/quotes.ts's own
 * sendQuote shape, including its optimistic-concurrency unchangedSinceRead
 * pattern (this driver's neon-http db has no db.transaction; db.batch is
 * its atomic mechanism).
 */
export async function sendInvoice(session: AppSession, id: number): Promise<Invoice> {
  requireOwner(session);
  const organizationId = session.user.organizationId;

  const invoice = await requireInvoiceInOrg(session, id);
  if (invoice.status !== "draft") throw new Error("Kan kun sende en faktura, der er et udkast");

  const lineItems = await db
    .select()
    .from(invoiceLineItems)
    .where(eq(invoiceLineItems.invoiceId, id))
    .orderBy(asc(invoiceLineItems.position));
  if (lineItems.length === 0) throw new Error("Fakturaen har ingen linjer");

  const [customer] = await db
    .select({ name: customers.name, email: customers.email, paymentTermsDays: customers.paymentTermsDays })
    .from(customers)
    .where(and(eq(customers.id, invoice.customerId), eq(customers.organizationId, organizationId)))
    .limit(1);
  const to = await resolveInvoiceRecipientEmail(invoice.customerId, customer?.email ?? null, organizationId);
  if (!to) throw new Error("Kunden har ingen e-mailadresse");

  const organizationName = await resolveOrganizationName(organizationId);
  const issuedAt = copenhagenDateString(new Date());
  // Calendar-day addition on the already-resolved date string, not raw
  // millisecond arithmetic on an instant - the latter is off by a day
  // whenever the 14-day window crosses a DST transition (see CLAUDE.md's
  // Timezone Convention: this is the same UTC-vs-Copenhagen-local bug class
  // that has already produced three real bugs in this repo). 14 is the
  // platform default, used when the customer has no paymentTermsDays set.
  const dueAt = addDays(issuedAt, customer?.paymentTermsDays ?? 14);

  const pdf = await renderInvoicePdf({
    invoice: { invoiceNumber: invoice.invoiceNumber, issuedAt, dueAt },
    organizationName,
    customerName: customer?.name ?? "",
    lineItems,
  });

  const accessToken = randomBytes(32).toString("base64url");
  const link = `${APP_URL}/faktura-svar/${accessToken}`;
  const subject = `Faktura ${invoice.invoiceNumber}`;
  const body =
    `Hej,\n\n` +
    `Vedhæftet finder du faktura ${invoice.invoiceNumber}.\n\n` +
    `Du kan også se fakturaen her: ${link}\n\n` +
    `Med venlig hilsen\n${organizationName}`;

  const result = await sendEmail(to, subject, body, [{ filename: `Faktura-${invoice.invoiceNumber}.pdf`, content: pdf, contentType: "application/pdf" }]);
  if (!result.ok) throw new Error(result.error);

  const [updatedRows] = await db.batch([
    db
      .update(invoices)
      .set({ status: "sent", issuedAt, dueAt, accessToken })
      .where(unchangedSinceRead(invoice))
      .returning(),
    db.insert(customerCommunications).values({
      organizationId,
      customerId: invoice.customerId,
      channel: "email",
      subject,
      body,
      status: "sent",
      providerMessageId: result.providerMessageId,
      sentByUserId: session.user.id,
    }),
  ]);
  if (updatedRows.length === 0) throw new Error("Fakturaen blev ændret, mens den blev sendt");
  return updatedRows[0];
}

/** Genuinely public: no AppSession at all - the opaque token in the URL is
 * the sole authorization boundary, mirroring lib/data/quotes.ts's own
 * getQuoteByToken exactly. */
export async function getInvoiceByToken(
  token: string
): Promise<(Invoice & { lineItems: InvoiceLineItem[]; organizationName: string; customerName: string }) | null> {
  const [invoice] = await db.select().from(invoices).where(eq(invoices.accessToken, token)).limit(1);
  if (!invoice) return null;

  const lineItems = await db
    .select()
    .from(invoiceLineItems)
    .where(eq(invoiceLineItems.invoiceId, invoice.id))
    .orderBy(asc(invoiceLineItems.position));
  const [customer] = await db
    .select({ name: customers.name })
    .from(customers)
    .where(and(eq(customers.id, invoice.customerId), eq(customers.organizationId, invoice.organizationId)))
    .limit(1);
  const organizationName = await resolveOrganizationName(invoice.organizationId);

  return { ...invoice, lineItems, organizationName, customerName: customer?.name ?? "" };
}

/** Best-effort, never throws on an unknown token - mirrors
 * lib/data/quotes.ts's own recordQuoteView exactly. */
export async function recordInvoiceView(token: string): Promise<void> {
  await db
    .update(invoices)
    .set({ viewCount: sql`${invoices.viewCount} + 1`, lastViewedAt: new Date() })
    .where(eq(invoices.accessToken, token));
}

/**
 * Fixed, non-configurable escalation thresholds (YAGNI, per the plan's own
 * stated stance): a first reminder once an invoice is at least 7 days past
 * dueAt with no prior reminder, a firmer second one once it's at least 21
 * days past dueAt and the first reminder is itself at least 14 days old -
 * so at most two reminders ever. dueAt is a plain "YYYY-MM-DD" date-string
 * column (see db/schema.ts); "N days before today" is computed by adding N
 * calendar days to the date string and comparing strings (ISO date strings
 * sort correctly as plain strings), not by subtracting milliseconds between
 * Date instants - the latter is the exact UTC-vs-Copenhagen-local bug class
 * CLAUDE.md's Timezone Convention section warns about (see sendInvoice's own
 * dueAt computation above). lastReminderAt is a timestamp rather than a date
 * string, so it's first reduced to its own Copenhagen calendar date via
 * copenhagenDateString before the same string-based day math is applied to
 * it, for the same DST-safety reason.
 */
export async function getInvoicesNeedingReminder(session: AppSession): Promise<Invoice[]> {
  requireOwner(session);
  const organizationId = session.user.organizationId;
  const today = copenhagenDateString(new Date());

  const candidates = await db
    .select()
    .from(invoices)
    .where(
      and(
        eq(invoices.organizationId, organizationId),
        inArray(invoices.status, ["sent", "overdue"]),
        isNotNull(invoices.dueAt)
      )
    );

  return candidates.filter((invoice) => {
    const dueAt = invoice.dueAt!;
    if (dueAt >= today) return false;

    if (invoice.lastReminderAt === null) {
      return addDays(dueAt, 7) <= today;
    }

    const lastReminderDate = copenhagenDateString(invoice.lastReminderAt);
    const reminderIsOldEnough = addDays(lastReminderDate, 14) <= today;
    return reminderIsOldEnough && addDays(dueAt, 21) <= today;
  });
}

/**
 * Emails a reminder for an already-sent/overdue invoice - not a re-send: it
 * reuses the invoice's existing accessToken (the original link is still
 * valid) rather than minting a new one or calling sendInvoice again. Same
 * shape as lib/data/quotes.ts's own sendQuoteFollowUp, with
 * lastReminderAt/reminderCount escalation in place of followUpAt, and the
 * same db.batch optimistic-concurrency pattern as sendInvoice above (this
 * driver's neon-http db has no db.transaction; db.batch is its atomic
 * mechanism) - a failed send leaves the invoice row untouched and writes no
 * log row.
 */
export async function sendInvoiceReminder(session: AppSession, id: number): Promise<Invoice> {
  requireOwner(session);
  const organizationId = session.user.organizationId;

  const invoice = await requireInvoiceInOrg(session, id);
  if (invoice.status !== "sent" && invoice.status !== "overdue") {
    throw new Error("Kan kun sende en påmindelse for en faktura, der er sendt eller forfalden");
  }
  // This was previously safe-by-construction: only the cron route could ever
  // reach this function, and getInvoicesNeedingReminder already date-gates
  // its candidates (at least 7 days past dueAt). Task 6 added a manual
  // "Send påmindelse" button reachable the moment an invoice is sent, before
  // dueAt has passed - without this check, the email below would claim the
  // invoice "forfaldt {dueAt}" (fell due) for a date still in the future, and
  // status would flip to "overdue" prematurely. String comparison on the
  // already-resolved "YYYY-MM-DD" dueAt, same convention as this file's own
  // getInvoicesNeedingReminder threshold logic above.
  if (invoice.dueAt === null || invoice.dueAt >= copenhagenDateString(new Date())) {
    throw new Error("Kan kun sende en påmindelse, når fakturaens forfaldsdato er overskredet");
  }
  if (invoice.accessToken === null) throw new Error("Fakturaen har intet gyldigt link");

  const [customer] = await db
    .select({ name: customers.name, email: customers.email, phone: customers.phone })
    .from(customers)
    .where(and(eq(customers.id, invoice.customerId), eq(customers.organizationId, organizationId)))
    .limit(1);
  const primaryContact = await resolveInvoicePrimaryContact(invoice.customerId, organizationId);
  const to = primaryContact?.email ?? customer?.email ?? null;
  if (!to) throw new Error("Kunden har ingen e-mailadresse");
  const phone = primaryContact?.phone ?? customer?.phone ?? null;

  const organizationName = await resolveOrganizationName(organizationId);

  // Same corrected public path as sendInvoice's own link above.
  const link = `${APP_URL}/faktura-svar/${invoice.accessToken}`;
  const subject = `Påmindelse: Faktura ${invoice.invoiceNumber}`;
  const body =
    `Hej,\n\n` +
    `Vi har endnu ikke modtaget betaling for faktura ${invoice.invoiceNumber}, som forfaldt ${invoice.dueAt}.\n\n` +
    `Du kan se fakturaen her: ${link}\n\n` +
    `Med venlig hilsen\n${organizationName}`;

  const result = await sendEmail(to, subject, body);
  if (!result.ok) throw new Error(result.error);

  const now = new Date();
  const [updatedRows] = await db.batch([
    db
      .update(invoices)
      .set({ status: "overdue", lastReminderAt: now, reminderCount: sql`${invoices.reminderCount} + 1` })
      .where(unchangedSinceRead(invoice))
      .returning(),
    db.insert(customerCommunications).values({
      organizationId,
      customerId: invoice.customerId,
      channel: "email",
      subject,
      body,
      status: "sent",
      providerMessageId: result.providerMessageId,
      sentByUserId: session.user.id,
    }),
  ]);
  if (updatedRows.length === 0) throw new Error("Fakturaen blev ændret, mens påmindelsen blev sendt");

  // SMS is additive, never a replacement for the email reminder above (per
  // the integrations-public-api design doc): no phone on file behaves
  // exactly as before, and a provider failure here must never fail a
  // reminder whose email already sent successfully and whose status update
  // already committed above - phone was already resolved before either of
  // those happened, so the only things that can still fail here are the SMS
  // send itself and its own log write, both inside this try.
  if (phone) {
    try {
      const smsResult = await sendSms(normalizeDanishPhone(phone), body);
      if (smsResult.ok) {
        await db.insert(customerCommunications).values({
          organizationId,
          customerId: invoice.customerId,
          channel: "sms",
          subject: null,
          body,
          status: "sent",
          providerMessageId: smsResult.providerMessageId,
          sentByUserId: session.user.id,
        });
      }
    } catch (err) {
      console.error("sendInvoiceReminder: SMS reminder failed", err);
    }
  }

  return updatedRows[0];
}
