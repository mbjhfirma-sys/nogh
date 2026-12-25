import { and, desc, eq, like, sql } from "drizzle-orm";
import { db } from "@/db";
import { quotes, quoteLineItems, customers, customerAddresses } from "@/db/schema";
import type { AppSession } from "./session";

function requireOwner(session: AppSession) {
  if (session.user.role !== "owner") {
    throw new Error("Not authorized");
  }
}

const ADDRESS_CUSTOMER_MISMATCH = "Adressen tilhører ikke den valgte kunde";

/**
 * Same risk as projects.ts's own requireCustomerInOrganization: a
 * caller-supplied customerId with no join to check it otherwise. Duplicated
 * here rather than imported - same file-local convention projects.ts and
 * customers.ts each already follow for this exact check.
 */
async function requireCustomerInOrganization(customerId: number, organizationId: number): Promise<void> {
  const [customer] = await db
    .select({ id: customers.id })
    .from(customers)
    .where(and(eq(customers.id, customerId), eq(customers.organizationId, organizationId)))
    .limit(1);
  if (!customer) throw new Error("Not authorized");
}

/**
 * Same risk as requireCustomerInOrganization, for the customerAddressId
 * createQuote/updateQuoteDraft also take as-is. Returns the customer the
 * address belongs to, so the caller can check it against the quote's own.
 */
async function requireCustomerAddressInOrganization(addressId: number, organizationId: number): Promise<number> {
  const [address] = await db
    .select({ customerId: customerAddresses.customerId })
    .from(customerAddresses)
    .where(and(eq(customerAddresses.id, addressId), eq(customerAddresses.organizationId, organizationId)))
    .limit(1);
  if (!address) throw new Error("Not authorized");
  return address.customerId;
}

export type Quote = typeof quotes.$inferSelect;
export type QuoteLineItem = typeof quoteLineItems.$inferSelect;

export type CreateQuoteInput = {
  customerId: number;
  customerAddressId?: number | null;
  title: string;
  discountPercent?: number | null;
  lineItems: {
    description: string;
    category?: string | null;
    quantity: number;
    unit?: string | null;
    costPricePerUnit: number;
    sellPricePerUnit: number;
  }[];
};

// customerId becomes optional (keep the quote's current customer); every
// other field is a full replacement of the quote's own, same as create -
// omitting customerAddressId/discountPercent clears them, and lineItems is
// always a full replace of the stored set.
export type UpdateQuoteDraftInput = Omit<CreateQuoteInput, "customerId"> & { customerId?: number };

function lineItemValues(organizationId: number, quoteId: number, lineItems: CreateQuoteInput["lineItems"]) {
  return lineItems.map((item, index) => ({
    organizationId,
    quoteId,
    position: index,
    description: item.description,
    category: item.category ?? undefined,
    quantity: item.quantity,
    unit: item.unit ?? undefined,
    costPricePerUnit: item.costPricePerUnit,
    sellPricePerUnit: item.sellPricePerUnit,
  }));
}

/**
 * 1 + the highest existing sequence this organization has used this year,
 * read fresh on every call (not reserved/locked) - matches the brief exactly
 * and accepts the same small race window a concurrent create could hit as
 * any other sequence-by-query-then-insert in this codebase.
 */
async function nextQuoteNumber(organizationId: number): Promise<string> {
  const prefix = `${new Date().getFullYear()}-`;
  const existing = await db
    .select({ quoteNumber: quotes.quoteNumber })
    .from(quotes)
    .where(and(eq(quotes.organizationId, organizationId), like(quotes.quoteNumber, `${prefix}%`)));

  let maxSeq = 0;
  for (const row of existing) {
    const n = parseInt(row.quoteNumber.slice(prefix.length), 10);
    if (!Number.isNaN(n) && n > maxSeq) maxSeq = n;
  }
  return `${prefix}${String(maxSeq + 1).padStart(4, "0")}`;
}

export async function createQuote(session: AppSession, data: CreateQuoteInput): Promise<Quote> {
  requireOwner(session);
  const organizationId = session.user.organizationId;

  await requireCustomerInOrganization(data.customerId, organizationId);
  if (data.customerAddressId != null) {
    const addressCustomerId = await requireCustomerAddressInOrganization(data.customerAddressId, organizationId);
    if (addressCustomerId !== data.customerId) throw new Error(ADDRESS_CUSTOMER_MISMATCH);
  }

  const quoteNumber = await nextQuoteNumber(organizationId);
  const values = {
    organizationId,
    customerId: data.customerId,
    customerAddressId: data.customerAddressId ?? undefined,
    quoteNumber,
    title: data.title,
    discountPercent: data.discountPercent ?? undefined,
  };

  if (data.lineItems.length === 0) {
    const [created] = await db.insert(quotes).values(values).returning();
    return created;
  }

  // The line items need the quote's id, so they can't be pre-built
  // independently for db.batch - reserve the id up front instead, so both
  // inserts can still be sent together as one atomic batch (this driver's
  // neon-http db has no db.transaction support; db.batch is its actual
  // atomic mechanism - same pattern extra-work.ts's createExtraWorkCase
  // already uses for its own tag rows). Without this, a failure on the
  // second insert would otherwise leave an orphaned, line-item-less quote
  // row from the first insert already committed.
  const reserved = await db.execute<{ nextval: string }>(sql`select nextval('quotes_id_seq') as nextval`);
  const id = Number(reserved.rows[0].nextval);

  const [[created]] = await db.batch([
    db.insert(quotes).values({ id, ...values }).returning(),
    db.insert(quoteLineItems).values(lineItemValues(organizationId, id, data.lineItems)),
  ]);
  return created;
}

export async function getQuoteDetail(
  session: AppSession,
  quoteId: number
): Promise<Quote & { lineItems: QuoteLineItem[] }> {
  requireOwner(session);
  const organizationId = session.user.organizationId;

  const [quote] = await db
    .select()
    .from(quotes)
    .where(and(eq(quotes.id, quoteId), eq(quotes.organizationId, organizationId)))
    .limit(1);
  if (!quote) throw new Error("Quote not found");

  const items = await db
    .select()
    .from(quoteLineItems)
    .where(and(eq(quoteLineItems.quoteId, quoteId), eq(quoteLineItems.organizationId, organizationId)))
    .orderBy(quoteLineItems.position);

  return { ...quote, lineItems: items };
}

export async function listQuotes(session: AppSession): Promise<Quote[]> {
  requireOwner(session);
  return db
    .select()
    .from(quotes)
    .where(eq(quotes.organizationId, session.user.organizationId))
    .orderBy(desc(quotes.id));
}

export async function updateQuoteDraft(
  session: AppSession,
  quoteId: number,
  data: UpdateQuoteDraftInput
): Promise<Quote> {
  requireOwner(session);
  const organizationId = session.user.organizationId;

  const [existing] = await db
    .select()
    .from(quotes)
    .where(and(eq(quotes.id, quoteId), eq(quotes.organizationId, organizationId)))
    .limit(1);
  if (!existing) throw new Error("Quote not found");
  if (existing.status !== "draft") throw new Error("Kun kladder kan redigeres");

  const customerId = data.customerId ?? existing.customerId;
  if (data.customerId != null) {
    await requireCustomerInOrganization(data.customerId, organizationId);
  }
  if (data.customerAddressId != null) {
    const addressCustomerId = await requireCustomerAddressInOrganization(data.customerAddressId, organizationId);
    if (addressCustomerId !== customerId) throw new Error(ADDRESS_CUSTOMER_MISMATCH);
  }

  const updateStatement = db
    .update(quotes)
    .set({
      customerId,
      customerAddressId: data.customerAddressId ?? null,
      title: data.title,
      discountPercent: data.discountPercent ?? null,
      updatedAt: new Date(),
    })
    .where(and(eq(quotes.id, quoteId), eq(quotes.organizationId, organizationId)))
    .returning();
  const deleteStatement = db
    .delete(quoteLineItems)
    .where(and(eq(quoteLineItems.quoteId, quoteId), eq(quoteLineItems.organizationId, organizationId)));

  const items = lineItemValues(organizationId, quoteId, data.lineItems);
  const [updatedRows] =
    items.length > 0
      ? await db.batch([updateStatement, deleteStatement, db.insert(quoteLineItems).values(items)])
      : await db.batch([updateStatement, deleteStatement]);

  return updatedRows[0];
}
