import { desc, eq } from "drizzle-orm";
import { db } from "@/db";
import { projects, customers, quotes } from "@/db/schema";

// Every function here is deliberately `(organizationId: number)`, never
// `(session: AppSession)` - see the design doc's Authentication section. A
// resolved public API key (lib/api-auth.ts's requireApiKey) never becomes an
// AppSession, so there is no `requireOwner`/role check to run here: scoping
// every query by organizationId alone *is* the authorization.

export type ApiProject = typeof projects.$inferSelect;

/** Matches listProjects(session) in lib/data/projects.ts's own shape - the full projects row, scoped by organizationId instead of a session. */
export async function listProjectsForApi(organizationId: number): Promise<ApiProject[]> {
  return db.select().from(projects).where(eq(projects.organizationId, organizationId));
}

export type ApiCustomer = {
  id: number;
  organizationId: number;
  type: "private" | "business";
  name: string;
  cvr: string | null;
  email: string | null;
  phone: string | null;
  discountPercent: number | null;
  discountNote: string | null;
  createdAt: Date;
};

/** Matches listCustomers(session) in lib/data/customers.ts's own Customer shape and ordering. */
export async function listCustomersForApi(organizationId: number): Promise<ApiCustomer[]> {
  return db.select().from(customers).where(eq(customers.organizationId, organizationId)).orderBy(desc(customers.id));
}

export type ApiQuote = {
  id: number;
  organizationId: number;
  customerId: number;
  customerAddressId: number | null;
  quoteNumber: string;
  version: number;
  title: string;
  status: "draft" | "sent" | "accepted" | "rejected";
  discountPercent: number | null;
  sentAt: Date | null;
  respondedAt: Date | null;
  respondedByName: string | null;
  rejectionReason: string | null;
  followUpAt: Date | null;
  projectId: number | null;
  viewCount: number;
  lastViewedAt: Date | null;
  template: "standard" | "minimal" | "detailed";
  createdAt: Date;
  updatedAt: Date;
};

/**
 * Shapes a full quotes row down to the ApiQuote shape - the same shaping
 * listQuotesForApi's own explicit column list below performs at the query
 * level, available here for a caller (lib/data/quotes.ts's
 * acceptQuoteByToken, building a quote.accepted webhook payload) that
 * already has a full row in hand and isn't itself querying this table.
 * Never pass a raw quotes row to a webhook payload instead of this - it
 * still carries accessToken, a live unauthenticated bearer credential for
 * the customer accept/reject link.
 */
export function toApiQuote(row: typeof quotes.$inferSelect): ApiQuote {
  return {
    id: row.id,
    organizationId: row.organizationId,
    customerId: row.customerId,
    customerAddressId: row.customerAddressId,
    quoteNumber: row.quoteNumber,
    version: row.version,
    title: row.title,
    status: row.status,
    discountPercent: row.discountPercent,
    sentAt: row.sentAt,
    respondedAt: row.respondedAt,
    respondedByName: row.respondedByName,
    rejectionReason: row.rejectionReason,
    followUpAt: row.followUpAt,
    projectId: row.projectId,
    viewCount: row.viewCount,
    lastViewedAt: row.lastViewedAt,
    template: row.template,
    createdAt: row.createdAt,
    updatedAt: row.updatedAt,
  };
}

/**
 * Every column of listQuotes(session)'s own quotes row (lib/data/quotes.ts)
 * except accessToken and respondedByIp. accessToken is a bearer credential
 * for the anonymous customer-facing accept/reject link (set by sendQuote) -
 * app/(owner)/tilbud/[id]/pdf/route.ts already scrubs it before handing a
 * quote to a non-owner-session channel, and the public API is exactly such a
 * channel. respondedByIp is the end customer's IP, logged for audit, not
 * business data about the owner's own quote.
 */
export async function listQuotesForApi(organizationId: number): Promise<ApiQuote[]> {
  return db
    .select({
      id: quotes.id,
      organizationId: quotes.organizationId,
      customerId: quotes.customerId,
      customerAddressId: quotes.customerAddressId,
      quoteNumber: quotes.quoteNumber,
      version: quotes.version,
      title: quotes.title,
      status: quotes.status,
      discountPercent: quotes.discountPercent,
      sentAt: quotes.sentAt,
      respondedAt: quotes.respondedAt,
      respondedByName: quotes.respondedByName,
      rejectionReason: quotes.rejectionReason,
      followUpAt: quotes.followUpAt,
      projectId: quotes.projectId,
      viewCount: quotes.viewCount,
      lastViewedAt: quotes.lastViewedAt,
      template: quotes.template,
      createdAt: quotes.createdAt,
      updatedAt: quotes.updatedAt,
    })
    .from(quotes)
    .where(eq(quotes.organizationId, organizationId))
    .orderBy(desc(quotes.id));
}
