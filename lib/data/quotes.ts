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

const DRAFT_HAS_NO_NEW_VERSION = "Et udkast redigeres direkte - det kan ikke få en ny version";

/**
 * Copies a quote's line items into another (already-reserved) quote id,
 * going through lineItemValues so position is renumbered 0..n-1 from the
 * copy's own order - the same shape createQuote/updateQuoteDraft build from
 * a request body, just sourced from existing rows instead.
 */
function copyLineItemValues(organizationId: number, newQuoteId: number, sourceItems: QuoteLineItem[]) {
  return lineItemValues(
    organizationId,
    newQuoteId,
    sourceItems.map((item) => ({
      description: item.description,
      category: item.category,
      quantity: item.quantity,
      unit: item.unit,
      costPricePerUnit: item.costPricePerUnit,
      sellPricePerUnit: item.sellPricePerUnit,
    }))
  );
}

/**
 * Inserts a brand-new quotes row (reserving its id via nextval so the row
 * and its line-item copies can go in one db.batch, same reasoning as
 * createQuote's own reservation - this driver's neon-http db has no
 * db.transaction) plus a copy of sourceItems, and returns the created row.
 */
async function insertQuoteWithCopiedLineItems(
  organizationId: number,
  values: Omit<typeof quotes.$inferInsert, "id">,
  sourceItems: QuoteLineItem[]
): Promise<Quote> {
  if (sourceItems.length === 0) {
    const [created] = await db.insert(quotes).values(values).returning();
    return created;
  }

  const reserved = await db.execute<{ nextval: string }>(sql`select nextval('quotes_id_seq') as nextval`);
  const id = Number(reserved.rows[0].nextval);

  const [[created]] = await db.batch([
    db.insert(quotes).values({ id, ...values }).returning(),
    db.insert(quoteLineItems).values(copyLineItemValues(organizationId, id, sourceItems)),
  ]);
  return created;
}

export async function createNewVersion(session: AppSession, quoteId: number): Promise<Quote> {
  requireOwner(session);
  const organizationId = session.user.organizationId;

  const [source] = await db
    .select()
    .from(quotes)
    .where(and(eq(quotes.id, quoteId), eq(quotes.organizationId, organizationId)))
    .limit(1);
  if (!source) throw new Error("Quote not found");
  if (source.status === "draft") throw new Error(DRAFT_HAS_NO_NEW_VERSION);

  const sourceItems = await db
    .select()
    .from(quoteLineItems)
    .where(and(eq(quoteLineItems.quoteId, quoteId), eq(quoteLineItems.organizationId, organizationId)))
    .orderBy(quoteLineItems.position);

  return insertQuoteWithCopiedLineItems(
    organizationId,
    {
      organizationId,
      customerId: source.customerId,
      customerAddressId: source.customerAddressId ?? undefined,
      quoteNumber: source.quoteNumber,
      version: source.version + 1,
      title: source.title,
      discountPercent: source.discountPercent ?? undefined,
    },
    sourceItems
  );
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

export async function listQuoteVersions(session: AppSession, quoteNumber: string): Promise<Quote[]> {
  requireOwner(session);
  return db
    .select()
    .from(quotes)
    .where(and(eq(quotes.quoteNumber, quoteNumber), eq(quotes.organizationId, session.user.organizationId)))
    .orderBy(quotes.version);
}

export async function listQuotes(session: AppSession): Promise<Quote[]> {
  requireOwner(session);
  return db
    .select()
    .from(quotes)
    .where(eq(quotes.organizationId, session.user.organizationId))
    .orderBy(desc(quotes.id));
}

export async function duplicateQuote(
  session: AppSession,
  quoteId: number,
  targetCustomerId: number,
  targetCustomerAddressId?: number | null
): Promise<Quote> {
  requireOwner(session);
  const organizationId = session.user.organizationId;

  const [source] = await db
    .select()
    .from(quotes)
    .where(and(eq(quotes.id, quoteId), eq(quotes.organizationId, organizationId)))
    .limit(1);
  if (!source) throw new Error("Quote not found");

  // Checked independently of the source quote's own customer/address -
  // the target may be a different customer entirely (see the brief: this
  // substitutes for templates, so it may re-quote the same customer or
  // hand the copy to a new one).
  await requireCustomerInOrganization(targetCustomerId, organizationId);
  if (targetCustomerAddressId != null) {
    const addressCustomerId = await requireCustomerAddressInOrganization(targetCustomerAddressId, organizationId);
    if (addressCustomerId !== targetCustomerId) throw new Error(ADDRESS_CUSTOMER_MISMATCH);
  }

  const sourceItems = await db
    .select()
    .from(quoteLineItems)
    .where(and(eq(quoteLineItems.quoteId, quoteId), eq(quoteLineItems.organizationId, organizationId)))
    .orderBy(quoteLineItems.position);

  const quoteNumber = await nextQuoteNumber(organizationId);

  return insertQuoteWithCopiedLineItems(
    organizationId,
    {
      organizationId,
      customerId: targetCustomerId,
      customerAddressId: targetCustomerAddressId ?? undefined,
      quoteNumber,
      title: source.title,
      discountPercent: source.discountPercent ?? undefined,
    },
    sourceItems
  );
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
