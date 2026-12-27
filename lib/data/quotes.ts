import { randomBytes } from "node:crypto";
import { and, desc, eq, exists, isNull, like, lt, max, ne, sql } from "drizzle-orm";
import { alias } from "drizzle-orm/pg-core";
import { db } from "@/db";
import {
  quotes,
  quoteLineItems,
  customers,
  customerAddresses,
  customerContacts,
  customerCommunications,
  organizations,
} from "@/db/schema";
import { sendEmail } from "@/lib/email";
import { renderQuotePdf, type QuotePdfData } from "@/lib/quote-pdf";
import { copenhagenDateString } from "@/lib/time";
import { createProject } from "./projects";
import { scheduleWebhookEvent } from "./webhooks";
import { toApiQuote } from "./public-api";
import type { AppSession } from "./session";

function requireOwner(session: AppSession) {
  if (session.user.role !== "owner") {
    throw new Error("Not authorized");
  }
}

// Base URL for the customer-facing link a sent quote's email includes. No
// NEXT_PUBLIC_*-style convention for this already exists elsewhere in the
// codebase (checked lib/data/customer-communications.ts and
// henvendelser/actions.ts, which build no links at all) - introduced here as
// a server-only var, deliberately with no NEXT_PUBLIC_ prefix since it is
// never read by client code (same split as this codebase's PUSHER_* vs
// NEXT_PUBLIC_PUSHER_* pair), with a localhost fallback so dev/tests work
// unconfigured.
const APP_URL = process.env.APP_URL ?? "http://localhost:3000";

export const QUOTE_FOLLOW_UP_DELAY_DAYS = 5;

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
    sectionName?: string | null;
    needsPricing?: boolean;
    catalogItemId?: number | null;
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
    sectionName: item.sectionName ?? undefined,
    needsPricing: item.needsPricing ?? false,
    catalogItemId: item.catalogItemId ?? null,
  }));
}

/**
 * 1 + the highest existing sequence this organization has used this year
 * (Copenhagen's year, not the server's), read fresh on every call (not
 * reserved/locked) - matches the brief exactly and accepts the same small
 * race window a concurrent create could hit as any other
 * sequence-by-query-then-insert in this codebase.
 */
async function nextQuoteNumber(organizationId: number): Promise<string> {
  const prefix = `${copenhagenDateString(new Date()).slice(0, 4)}-`;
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
      sectionName: item.sectionName,
      needsPricing: item.needsPricing,
      catalogItemId: item.catalogItemId,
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

/**
 * WHERE matching every version of this quote still out for an answer - the
 * quote itself included. Limited to its own customer because quoteNumber
 * alone isn't proof of the same quote: nextQuoteNumber's race can give two
 * customers the same one.
 */
function openVersionsOf(quote: Quote) {
  return and(
    eq(quotes.quoteNumber, quote.quoteNumber),
    eq(quotes.organizationId, quote.organizationId),
    eq(quotes.customerId, quote.customerId),
    eq(quotes.status, "sent")
  );
}

/**
 * Creates the next version of a quote and, in the same db.batch, revokes the
 * customer link of every version still out for an answer: a "sent" row with a
 * null accessToken means "superseded". That covers the source and also any
 * newer sent version when branching from an older one - otherwise the customer
 * could accept two versions of the same quote and create two projects.
 * sendQuote revokes again when a version goes out, for siblings that were
 * still drafts here.
 *
 * "sent" is checked in the update's own WHERE rather than on the row read
 * above it, so a version the customer answers in the meantime keeps its token.
 * Answered versions need no revoking (accept/reject already require "sent"),
 * and keeping their token lets the old link still show the recorded answer.
 */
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

  // Not source.version + 1: the source may be an older version with a newer
  // one already branched from it.
  const [{ maxVersion }] = await db
    .select({ maxVersion: max(quotes.version) })
    .from(quotes)
    .where(and(eq(quotes.quoteNumber, source.quoteNumber), eq(quotes.organizationId, organizationId)));

  const reserved = await db.execute<{ nextval: string }>(sql`select nextval('quotes_id_seq') as nextval`);
  const id = Number(reserved.rows[0].nextval);

  const insertStatement = db
    .insert(quotes)
    .values({
      id,
      organizationId,
      customerId: source.customerId,
      customerAddressId: source.customerAddressId ?? undefined,
      quoteNumber: source.quoteNumber,
      version: (maxVersion ?? source.version) + 1,
      title: source.title,
      discountPercent: source.discountPercent ?? undefined,
    })
    .returning();
  const revokeStatement = db
    .update(quotes)
    .set({ accessToken: null, followUpAt: null, updatedAt: new Date() })
    .where(openVersionsOf(source));

  const [[created]] =
    sourceItems.length > 0
      ? await db.batch([
          insertStatement,
          revokeStatement,
          db.insert(quoteLineItems).values(copyLineItemValues(organizationId, id, sourceItems)),
        ])
      : await db.batch([insertStatement, revokeStatement]);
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

const QUOTE_NOT_DRAFT = "Kun kladder kan redigeres";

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
  if (existing.status !== "draft") throw new Error(QUOTE_NOT_DRAFT);

  const customerId = data.customerId ?? existing.customerId;
  if (data.customerId != null) {
    await requireCustomerInOrganization(data.customerId, organizationId);
  }
  if (data.customerAddressId != null) {
    const addressCustomerId = await requireCustomerAddressInOrganization(data.customerAddressId, organizationId);
    if (addressCustomerId !== customerId) throw new Error(ADDRESS_CUSTOMER_MISMATCH);
  }

  // The status check above can be stale by now, so this update is itself the
  // guard and must succeed before any line item is touched. A send landing
  // between it and the batch below is still possible - accepted as the same
  // kind of small race window nextQuoteNumber accepts.
  const [updated] = await db
    .update(quotes)
    .set({
      customerId,
      customerAddressId: data.customerAddressId ?? null,
      title: data.title,
      discountPercent: data.discountPercent ?? null,
      updatedAt: new Date(),
    })
    .where(and(eq(quotes.id, quoteId), eq(quotes.organizationId, organizationId), eq(quotes.status, "draft")))
    .returning();
  if (!updated) throw new Error(QUOTE_NOT_DRAFT);

  const deleteStatement = db
    .delete(quoteLineItems)
    .where(and(eq(quoteLineItems.quoteId, quoteId), eq(quoteLineItems.organizationId, organizationId)));
  const items = lineItemValues(organizationId, quoteId, data.lineItems);
  if (items.length > 0) {
    await db.batch([deleteStatement, db.insert(quoteLineItems).values(items)]);
  } else {
    await deleteStatement;
  }

  return updated;
}

const QUOTE_NO_LINE_ITEMS = "Et tilbud uden linjer kan ikke sendes";
const QUOTE_CUSTOMER_NO_EMAIL = "Kunden har ingen e-mailadresse";
const QUOTE_ALREADY_RESPONDED = "Tilbuddet er allerede besvaret og kan ikke sendes igen";
const QUOTE_SUPERSEDED = "Tilbuddet er overhalet af en nyere version og kan ikke sendes";
const QUOTE_CHANGED_WHILE_SENDING = "Tilbuddet blev ændret, mens det blev sendt - prøv igen";
const QUOTE_FOLLOW_UP_NOT_SENT = "Kun afsendte tilbud kan få en påmindelse";

/**
 * WHERE for the write that follows a send's PDF/email work: matches only if
 * the quote is still in the state it was read in before that work started.
 * accessToken is pinned alongside status because a quote superseded by a new
 * version meanwhile stays "sent" and only loses its token.
 */
function unchangedSinceRead(quote: Quote) {
  return and(
    eq(quotes.id, quote.id),
    eq(quotes.organizationId, quote.organizationId),
    eq(quotes.status, quote.status),
    quote.accessToken === null ? isNull(quotes.accessToken) : eq(quotes.accessToken, quote.accessToken)
  );
}

/**
 * The email address a sent quote goes to: the customer's primary contact
 * (customer_contacts.isPrimary), falling back to the customer's own email -
 * same fallback shape henvendelser/actions.ts already uses for its own
 * contactEmail-or-customer.email resolution, just against the primary
 * contact flag instead of an inquiry's free-text contact fields.
 */
async function resolveQuoteRecipientEmail(
  customerId: number,
  customerEmail: string | null,
  organizationId: number
): Promise<string | null> {
  const [primaryContact] = await db
    .select({ email: customerContacts.email })
    .from(customerContacts)
    .where(
      and(
        eq(customerContacts.customerId, customerId),
        eq(customerContacts.organizationId, organizationId),
        eq(customerContacts.isPrimary, true)
      )
    )
    .limit(1);
  return primaryContact?.email ?? customerEmail;
}

/**
 * The address text for a quote's linked customerAddressId, or null if the
 * quote has none - shared by sendQuote (for the PDF/email), getQuoteByToken
 * (for the public view) and acceptQuoteByToken (to name the new project's
 * own address).
 */
async function resolveCustomerAddressText(customerAddressId: number | null, organizationId: number): Promise<string | null> {
  if (customerAddressId == null) return null;
  const [address] = await db
    .select({ address: customerAddresses.address })
    .from(customerAddresses)
    .where(and(eq(customerAddresses.id, customerAddressId), eq(customerAddresses.organizationId, organizationId)))
    .limit(1);
  return address?.address ?? null;
}

/** The name a quote is sent under - every customer-facing surface shows this, never the platform's own. */
async function resolveOrganizationName(organizationId: number): Promise<string> {
  const [organization] = await db
    .select({ name: organizations.name })
    .from(organizations)
    .where(eq(organizations.id, organizationId))
    .limit(1);
  return organization.name;
}

/** Everything renderQuotePdf needs for the owner's own PDF view, for a quote in any status. */
export async function getQuotePdfData(session: AppSession, quoteId: number): Promise<QuotePdfData> {
  const quote = await getQuoteDetail(session, quoteId);
  const [customer] = await db
    .select({ name: customers.name })
    .from(customers)
    .where(and(eq(customers.id, quote.customerId), eq(customers.organizationId, quote.organizationId)))
    .limit(1);
  const customerAddress = await resolveCustomerAddressText(quote.customerAddressId, quote.organizationId);
  const organizationName = await resolveOrganizationName(quote.organizationId);

  return { quote, organizationName, customerName: customer.name, customerAddress, lineItems: quote.lineItems };
}

/**
 * Generates a fresh accessToken and sends the quote's PDF to the customer -
 * callable again on an already-"sent" quote (a re-send), which regenerates
 * the token and overwrites the old one (accessToken is unique, so the old
 * value stops matching any row the moment this update commits - Review
 * Focus item 1 in the Task 6 brief).
 *
 * The token/status/sentAt/followUpAt update and the customer_communications
 * log row both happen only after sendEmail reports success, in one
 * db.batch (this driver's neon-http db has no db.transaction) - a failed
 * send leaves the quote's prior status/token untouched and writes no log
 * row, per the brief. If the quote changed while the email was on its way,
 * the update matches nothing and this throws, but the log row stays: that
 * email did reach the customer.
 *
 * The same batch revokes any other version still out for an answer, so only
 * the one just sent can be accepted: createNewVersion can't cover this alone,
 * since two drafts may be branched before either is sent.
 */
export async function sendQuote(
  session: AppSession,
  quoteId: number,
  template?: Quote["template"]
): Promise<Quote> {
  requireOwner(session);
  const organizationId = session.user.organizationId;

  const [quote] = await db
    .select()
    .from(quotes)
    .where(and(eq(quotes.id, quoteId), eq(quotes.organizationId, organizationId)))
    .limit(1);
  if (!quote) throw new Error("Quote not found");
  // Without this, re-sending a quote the customer already answered through
  // the public accept/reject flow would flip status back to "sent" and
  // overwrite accessToken while respondedAt/respondedByName/respondedByIp/
  // rejectionReason stayed stale.
  if (quote.status === "accepted" || quote.status === "rejected") throw new Error(QUOTE_ALREADY_RESPONDED);
  // Re-sending would hand a superseded quote a fresh, working token again.
  if (quote.status === "sent" && quote.accessToken === null) throw new Error(QUOTE_SUPERSEDED);

  const lineItems = await db
    .select()
    .from(quoteLineItems)
    .where(and(eq(quoteLineItems.quoteId, quoteId), eq(quoteLineItems.organizationId, organizationId)))
    .orderBy(quoteLineItems.position);
  if (lineItems.length === 0) throw new Error(QUOTE_NO_LINE_ITEMS);

  const [customer] = await db
    .select({ name: customers.name, email: customers.email })
    .from(customers)
    .where(and(eq(customers.id, quote.customerId), eq(customers.organizationId, organizationId)))
    .limit(1);
  const to = await resolveQuoteRecipientEmail(quote.customerId, customer.email, organizationId);
  if (!to) throw new Error(QUOTE_CUSTOMER_NO_EMAIL);

  const customerAddress = await resolveCustomerAddressText(quote.customerAddressId, organizationId);
  const organizationName = await resolveOrganizationName(organizationId);

  const pdf = await renderQuotePdf({
    quote,
    organizationName,
    customerName: customer.name,
    customerAddress,
    lineItems,
  });

  const accessToken = randomBytes(32).toString("base64url");
  // /tilbud-svar/[token], not /tilbud/[token]: the latter would collide at
  // the Next.js routing level with the owner's quote-detail route
  // (app/(owner)/tilbud/[id]/page.tsx) - two routes at the same URL
  // position with different dynamic segment names (id vs token) error at
  // build time. See middleware.ts's public-path carve-out for the same path.
  const link = `${APP_URL}/tilbud-svar/${accessToken}`;
  const subject = `Tilbud ${quote.quoteNumber}: ${quote.title}`;
  const body =
    `Hej,\n\n` +
    `Vedhæftet finder du tilbud ${quote.quoteNumber} (version ${quote.version}): ${quote.title}.\n\n` +
    `Du kan også se og besvare tilbuddet her: ${link}\n\n` +
    `Med venlig hilsen\n${organizationName}`;

  const result = await sendEmail(to, subject, body, [
    { filename: `Tilbud-${quote.quoteNumber}.pdf`, content: pdf, contentType: "application/pdf" },
  ]);
  if (!result.ok) throw new Error(result.error);

  const now = new Date();
  const followUpAt = new Date(now.getTime() + QUOTE_FOLLOW_UP_DELAY_DAYS * 24 * 60 * 60 * 1000);

  const justSent = alias(quotes, "just_sent");
  const [updatedRows] = await db.batch([
    db
      .update(quotes)
      .set({
        status: "sent",
        accessToken,
        sentAt: now,
        followUpAt,
        updatedAt: now,
        ...(template !== undefined ? { template } : {}),
      })
      .where(unchangedSinceRead(quote))
      .returning(),
    // The new token is only stored if the update above matched, so a send that
    // lost its race doesn't take a sibling's still-valid link down with it.
    db
      .update(quotes)
      .set({ accessToken: null, followUpAt: null, updatedAt: now })
      .where(
        and(
          openVersionsOf(quote),
          ne(quotes.id, quoteId),
          exists(
            db
              .select({ id: justSent.id })
              .from(justSent)
              .where(and(eq(justSent.id, quoteId), eq(justSent.accessToken, accessToken)))
          )
        )
      ),
    db.insert(customerCommunications).values({
      organizationId,
      customerId: quote.customerId,
      channel: "email",
      subject,
      body,
      status: "sent",
      providerMessageId: result.providerMessageId,
      sentByUserId: session.user.id,
    }),
  ]);
  if (updatedRows.length === 0) throw new Error(QUOTE_CHANGED_WHILE_SENDING);

  return updatedRows[0];
}

/**
 * Sent quotes overdue for a follow-up reminder: same org-scoped,
 * status/followUpAt-in-the-past shape as customer-inquiries.ts's own
 * getOverdueFollowUps, adapted to quotes' own status enum ("sent" rather
 * than "not closed/converted" - accepted/rejected quotes need no reminder).
 * A null followUpAt (draft quotes, or any quote never sent) never matches
 * lt(), so it's excluded without a separate check.
 */
export async function getOverdueQuoteFollowUps(session: AppSession): Promise<Quote[]> {
  requireOwner(session);
  const organizationId = session.user.organizationId;
  return db
    .select()
    .from(quotes)
    .where(and(eq(quotes.organizationId, organizationId), eq(quotes.status, "sent"), lt(quotes.followUpAt, new Date())));
}

/**
 * Sends a short reminder email for an already-"sent" quote - not a re-send:
 * it reuses the quote's existing accessToken (the original link is still
 * valid) rather than generating a new one, and never calls sendQuote.
 * Same shape as sendQuote's own update+log, batched together for the same
 * reason (this driver's neon-http db has no db.transaction; db.batch is
 * its atomic mechanism) - a failed send leaves followUpAt untouched and
 * writes no log row.
 */
export async function sendQuoteFollowUp(session: AppSession, quoteId: number): Promise<Quote> {
  requireOwner(session);
  const organizationId = session.user.organizationId;

  const [quote] = await db
    .select()
    .from(quotes)
    .where(and(eq(quotes.id, quoteId), eq(quotes.organizationId, organizationId)))
    .limit(1);
  if (!quote) throw new Error("Quote not found");
  if (quote.status !== "sent") throw new Error(QUOTE_FOLLOW_UP_NOT_SENT);
  if (quote.accessToken === null) throw new Error(QUOTE_SUPERSEDED);

  const [customer] = await db
    .select({ name: customers.name, email: customers.email })
    .from(customers)
    .where(and(eq(customers.id, quote.customerId), eq(customers.organizationId, organizationId)))
    .limit(1);
  const to = await resolveQuoteRecipientEmail(quote.customerId, customer.email, organizationId);
  if (!to) throw new Error(QUOTE_CUSTOMER_NO_EMAIL);

  const organizationName = await resolveOrganizationName(organizationId);

  // Same corrected public path as sendQuote's own link above.
  const link = `${APP_URL}/tilbud-svar/${quote.accessToken}`;
  const subject = `Påmindelse: Tilbud ${quote.quoteNumber}`;
  const body =
    `Hej,\n\n` +
    `Vi har endnu ikke hørt fra dig vedrørende tilbud ${quote.quoteNumber} (version ${quote.version}): ${quote.title}.\n\n` +
    `Du kan se og besvare tilbuddet her: ${link}\n\n` +
    `Med venlig hilsen\n${organizationName}`;

  const result = await sendEmail(to, subject, body);
  if (!result.ok) throw new Error(result.error);

  const now = new Date();
  const followUpAt = new Date(now.getTime() + QUOTE_FOLLOW_UP_DELAY_DAYS * 24 * 60 * 60 * 1000);

  const [updatedRows] = await db.batch([
    db
      .update(quotes)
      .set({ followUpAt, updatedAt: now })
      .where(unchangedSinceRead(quote))
      .returning(),
    db.insert(customerCommunications).values({
      organizationId,
      customerId: quote.customerId,
      channel: "email",
      subject,
      body,
      status: "sent",
      providerMessageId: result.providerMessageId,
      sentByUserId: session.user.id,
    }),
  ]);
  if (updatedRows.length === 0) throw new Error(QUOTE_CHANGED_WHILE_SENDING);

  return updatedRows[0];
}

/** Written for the customer to read - the public actions show this one message as-is. */
export const QUOTE_RESPONSE_INVALID = "Tilbuddet kan ikke findes, eller er allerede besvaret";

/**
 * Public, token-only lookup for the customer-facing accept/reject page
 * (Task 13) - deliberately takes no AppSession at all, since there is no
 * session on this path; the opaque accessToken is the sole authorization
 * boundary. Returns null for an unknown token, and - because sendQuote
 * overwrites accessToken on every re-send (see its own doc comment above) -
 * also for a token a later re-send has superseded, since that old value no
 * longer matches any row at all.
 *
 * Deliberately resolves (read-only) for a token whose quote has already
 * been accepted or rejected, rather than returning null for that case:
 * a customer who re-clicks an old email link should see "you already
 * accepted/rejected this on [date]", not a dead link indistinguishable
 * from a typo'd or never-sent one. Task 13's public page must branch on
 * the returned `status` to show that confirmation state instead of the
 * accept/reject form.
 */
export async function getQuoteByToken(
  token: string
): Promise<
  | (Quote & {
      lineItems: QuoteLineItem[];
      organizationName: string;
      customerName: string;
      customerAddress: string | null;
    })
  | null
> {
  const [quote] = await db.select().from(quotes).where(eq(quotes.accessToken, token)).limit(1);
  if (!quote) return null;

  const lineItems = await db
    .select()
    .from(quoteLineItems)
    .where(and(eq(quoteLineItems.quoteId, quote.id), eq(quoteLineItems.organizationId, quote.organizationId)))
    .orderBy(quoteLineItems.position);

  const [customer] = await db
    .select({ name: customers.name })
    .from(customers)
    .where(and(eq(customers.id, quote.customerId), eq(customers.organizationId, quote.organizationId)))
    .limit(1);

  const customerAddress = await resolveCustomerAddressText(quote.customerAddressId, quote.organizationId);
  const organizationName = await resolveOrganizationName(quote.organizationId);

  return { ...quote, lineItems, organizationName, customerName: customer.name, customerAddress };
}

/**
 * Tracked send: called once per render of the public token-based page
 * (app/tilbud-svar/[token]/page.tsx), after it has already resolved a real
 * quote via getQuoteByToken - never on the owner's own quote-detail view,
 * which goes through getQuoteDetail instead and never calls this. Takes no
 * AppSession, matching getQuoteByToken's own session-less signature: the
 * token is the only thing this needs. An unknown/superseded token matches
 * zero rows and this resolves normally rather than throwing, so a customer
 * re-opening a dead link never surfaces an error from this side-effect.
 */
export async function recordQuoteView(token: string): Promise<void> {
  await db
    .update(quotes)
    .set({ viewCount: sql`${quotes.viewCount} + 1`, lastViewedAt: new Date() })
    .where(eq(quotes.accessToken, token));
}

/**
 * Exactly-once acceptance, enforced at the SQL level rather than inside an
 * application-level transaction: this driver's neon-http db has no
 * db.transaction, and db.batch can't mix a plain update with a call into
 * another lib/data function (createProject), so the two can't be sent as
 * one atomic db.batch either. The guarded UPDATE below
 * (`WHERE accessToken = ? AND status = 'sent'`) is itself the atomicity
 * guarantee instead: Postgres re-checks that WHERE clause under the row
 * lock it takes for the UPDATE, so of any number of calls for the same
 * token - truly concurrent, or just a later retry - at most one can ever
 * see a row come back. Every other one finds the row's status has already
 * moved on, gets nothing back, and throws immediately without ever calling
 * createProject.
 *
 * If createProject, or the final write of the new project's id back onto
 * the quote, fails after this guarded update already committed, the quote
 * is left "accepted" with no project linked. That is an accepted gap, not
 * something this function tries to roll back: the worst case is an owner
 * noticing an accepted quote with no project and having to investigate by
 * hand, not a double-charge or lost acceptance, and an ad-hoc compensating
 * update here would need its own race-safety analysis to avoid undoing a
 * *different* concurrent caller's legitimate acceptance.
 */
export async function acceptQuoteByToken(
  token: string,
  respondedByName: string,
  respondedByIp: string
): Promise<{ quote: Quote; project: { id: number } }> {
  const now = new Date();
  const [accepted] = await db
    .update(quotes)
    .set({ status: "accepted", respondedAt: now, respondedByName, respondedByIp, updatedAt: now })
    .where(and(eq(quotes.accessToken, token), eq(quotes.status, "sent")))
    .returning();
  if (!accepted) throw new Error(QUOTE_RESPONSE_INVALID);

  const customerAddress = await resolveCustomerAddressText(accepted.customerAddressId, accepted.organizationId);

  // createProject (lib/data/projects.ts) only ever reads session.user.role
  // and session.user.organizationId - confirmed by reading the function in
  // full - never session.user.id. This synthetic session exists purely to
  // satisfy AppSession's shape on a path that has no real session to pass;
  // the placeholder id is never used by anything createProject calls.
  const systemSession: AppSession = { user: { id: 0, role: "owner", organizationId: accepted.organizationId } };
  const project = await createProject(systemSession, {
    name: accepted.title,
    address: customerAddress ?? "Adresse ikke oplyst",
    customerId: accepted.customerId,
    customerAddressId: accepted.customerAddressId ?? undefined,
  });

  const [withProject] = await db
    .update(quotes)
    .set({ projectId: project.id, updatedAt: new Date() })
    .where(eq(quotes.id, accepted.id))
    .returning();

  // toApiQuote, not the raw withProject row - withProject still carries
  // accessToken, a live unauthenticated bearer credential for this quote's
  // own customer-facing accept/reject link, which a webhook payload must
  // never leak (see lib/data/public-api.ts's ApiQuote/toApiQuote).
  scheduleWebhookEvent(withProject.organizationId, "quote.accepted", toApiQuote(withProject));

  return { quote: withProject, project: { id: project.id } };
}

/**
 * Same guarded-update, exactly-once pattern as acceptQuoteByToken, minus
 * the createProject step - a rejection never creates anything, so there is
 * no equivalent "committed with a missing follow-up write" gap to document
 * here.
 */
export async function rejectQuoteByToken(
  token: string,
  respondedByName: string,
  respondedByIp: string,
  rejectionReason?: string | null
): Promise<Quote> {
  const now = new Date();
  const [rejected] = await db
    .update(quotes)
    .set({
      status: "rejected",
      respondedAt: now,
      respondedByName,
      respondedByIp,
      rejectionReason: rejectionReason ?? null,
      updatedAt: now,
    })
    .where(and(eq(quotes.accessToken, token), eq(quotes.status, "sent")))
    .returning();
  if (!rejected) throw new Error(QUOTE_RESPONSE_INVALID);
  return rejected;
}
