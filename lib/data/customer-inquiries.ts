import { and, desc, eq, lt, notInArray } from "drizzle-orm";
import { db } from "@/db";
import { customers, customerInquiries } from "@/db/schema";
import type { AppSession } from "./session";
import { createCustomerNote } from "./customer-notes";
import { createQuote } from "./quotes";

function requireOwner(session: AppSession) {
  if (session.user.role !== "owner") {
    throw new Error("Not authorized");
  }
}

/**
 * Same shape as customers.ts's own requireCustomerInOrganization (duplicated
 * locally, not imported): a caller-supplied customerId with no join to check
 * it otherwise. Only called when data.customerId is given - an inquiry can
 * predate a known customer.
 */
async function requireCustomerInOrganization(customerId: number, organizationId: number): Promise<void> {
  const [customer] = await db
    .select({ id: customers.id })
    .from(customers)
    .where(and(eq(customers.id, customerId), eq(customers.organizationId, organizationId)))
    .limit(1);
  if (!customer) throw new Error("Customer not found");
}

export type CustomerInquiry = {
  id: number;
  organizationId: number;
  customerId: number | null;
  contactName: string | null;
  contactEmail: string | null;
  contactPhone: string | null;
  subject: string;
  description: string | null;
  status: "new" | "contacted" | "quoted" | "converted" | "closed";
  followUpAt: Date | null;
  winProbabilityPercent: number | null;
  expectedValueDkk: number | null;
  priority: "low" | "medium" | "high" | null;
  expectedCloseDate: string | null;
  convertedQuoteId: number | null;
  createdAt: Date;
};

export async function listInquiries(session: AppSession): Promise<CustomerInquiry[]> {
  requireOwner(session);
  return db
    .select()
    .from(customerInquiries)
    .where(eq(customerInquiries.organizationId, session.user.organizationId))
    .orderBy(desc(customerInquiries.id));
}

export async function createInquiry(
  session: AppSession,
  data: {
    customerId?: number;
    contactName?: string;
    contactEmail?: string;
    contactPhone?: string;
    subject: string;
    description?: string;
    followUpAt?: Date;
    winProbabilityPercent?: number;
    expectedValueDkk?: number;
    priority?: "low" | "medium" | "high";
    expectedCloseDate?: string;
  }
): Promise<CustomerInquiry> {
  requireOwner(session);
  if (data.customerId !== undefined) {
    await requireCustomerInOrganization(data.customerId, session.user.organizationId);
  }

  const [created] = await db
    .insert(customerInquiries)
    .values({
      organizationId: session.user.organizationId,
      customerId: data.customerId,
      contactName: data.contactName,
      contactEmail: data.contactEmail,
      contactPhone: data.contactPhone,
      subject: data.subject,
      description: data.description,
      followUpAt: data.followUpAt,
      winProbabilityPercent: data.winProbabilityPercent,
      expectedValueDkk: data.expectedValueDkk,
      priority: data.priority,
      expectedCloseDate: data.expectedCloseDate,
    })
    .returning();
  return created;
}

/** followUpAt: null clears it, a date reschedules it, and leaving it out keeps it as it is. */
export async function updateInquiryStatus(
  session: AppSession,
  inquiryId: number,
  status: "new" | "contacted" | "quoted" | "converted" | "closed",
  data: { followUpAt?: Date | null } = {}
): Promise<CustomerInquiry> {
  requireOwner(session);
  const [updated] = await db
    .update(customerInquiries)
    .set({ status, followUpAt: data.followUpAt })
    .where(and(eq(customerInquiries.id, inquiryId), eq(customerInquiries.organizationId, session.user.organizationId)))
    .returning();
  if (!updated) throw new Error("Inquiry not found");
  return updated;
}

/**
 * Updates only the pipeline fields (never status) - a separate function
 * from updateInquiryStatus, matching this codebase's existing convention
 * of one function per concern (e.g. createCustomer vs createCustomerContact
 * in lib/data/customers.ts). A field left out of data keeps its current
 * value; pass null explicitly to clear one.
 */
export async function updateInquiryDetails(
  session: AppSession,
  inquiryId: number,
  data: {
    winProbabilityPercent?: number | null;
    expectedValueDkk?: number | null;
    priority?: "low" | "medium" | "high" | null;
    expectedCloseDate?: string | null;
  }
): Promise<CustomerInquiry> {
  requireOwner(session);
  const [updated] = await db
    .update(customerInquiries)
    .set(data)
    .where(and(eq(customerInquiries.id, inquiryId), eq(customerInquiries.organizationId, session.user.organizationId)))
    .returning();
  if (!updated) throw new Error("Inquiry not found");
  return updated;
}

export async function getOverdueFollowUps(session: AppSession): Promise<CustomerInquiry[]> {
  requireOwner(session);
  return db
    .select()
    .from(customerInquiries)
    .where(
      and(
        eq(customerInquiries.organizationId, session.user.organizationId),
        lt(customerInquiries.followUpAt, new Date()),
        notInArray(customerInquiries.status, ["closed", "converted"])
      )
    );
}

/** Attaches an existing customer to an inquiry that predates one - the gap that
 * blocked conversion below, since createInquiry only ever sets customerId once,
 * at creation. */
export async function linkInquiryToCustomer(
  session: AppSession,
  inquiryId: number,
  customerId: number
): Promise<CustomerInquiry> {
  requireOwner(session);
  await requireCustomerInOrganization(customerId, session.user.organizationId);
  const [updated] = await db
    .update(customerInquiries)
    .set({ customerId })
    .where(and(eq(customerInquiries.id, inquiryId), eq(customerInquiries.organizationId, session.user.organizationId)))
    .returning();
  if (!updated) throw new Error("Inquiry not found");
  return updated;
}

export const INQUIRY_NO_CUSTOMER = "Henvendelsen skal kobles til en kunde først";
export const INQUIRY_ALREADY_CONVERTED = "Henvendelsen er allerede konverteret";

/**
 * Turns an inquiry into a real draft quote: the "Markér som konverteret"
 * button used to just flip status with nothing created or carried over.
 * Requires an already-linked customer (see linkInquiryToCustomer) rather
 * than guessing one into existence - customers.type has no safe default to
 * infer from a bare contact name/email/phone.
 */
export async function convertInquiryToQuote(session: AppSession, inquiryId: number): Promise<{ quoteId: number }> {
  requireOwner(session);
  const organizationId = session.user.organizationId;

  const [inquiry] = await db
    .select()
    .from(customerInquiries)
    .where(and(eq(customerInquiries.id, inquiryId), eq(customerInquiries.organizationId, organizationId)))
    .limit(1);
  if (!inquiry) throw new Error("Inquiry not found");
  if (inquiry.status === "converted") throw new Error(INQUIRY_ALREADY_CONVERTED);
  if (inquiry.customerId === null) throw new Error(INQUIRY_NO_CUSTOMER);

  if (inquiry.description) {
    await createCustomerNote(session, inquiry.customerId, inquiry.description);
  }

  const quote = await createQuote(session, {
    customerId: inquiry.customerId,
    title: inquiry.subject,
    lineItems: [],
  });

  await db
    .update(customerInquiries)
    .set({ status: "converted", convertedQuoteId: quote.id })
    .where(eq(customerInquiries.id, inquiryId));

  return { quoteId: quote.id };
}
