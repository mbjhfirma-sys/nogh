import { and, eq, lt, notInArray } from "drizzle-orm";
import { db } from "@/db";
import { customers, customerInquiries } from "@/db/schema";
import type { AppSession } from "./session";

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
  status: "new" | "contacted" | "converted" | "closed";
  followUpAt: Date | null;
  createdAt: Date;
};

export async function listInquiries(session: AppSession): Promise<CustomerInquiry[]> {
  requireOwner(session);
  return db.select().from(customerInquiries).where(eq(customerInquiries.organizationId, session.user.organizationId));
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
    })
    .returning();
  return created;
}

export async function updateInquiryStatus(
  session: AppSession,
  inquiryId: number,
  status: "new" | "contacted" | "converted" | "closed"
): Promise<CustomerInquiry> {
  requireOwner(session);
  const [updated] = await db
    .update(customerInquiries)
    .set({ status })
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
