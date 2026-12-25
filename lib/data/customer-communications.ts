import { and, desc, eq } from "drizzle-orm";
import { db } from "@/db";
import { customers, customerCommunications } from "@/db/schema";
import { sendEmail } from "@/lib/email";
import { sendSms } from "@/lib/sms";
import type { AppSession } from "./session";

function requireOwner(session: AppSession) {
  if (session.user.role !== "owner") {
    throw new Error("Not authorized");
  }
}

/**
 * Same shape as customers.ts's own requireCustomerInOrganization (duplicated
 * locally, not imported): a caller-supplied customerId with no join to check
 * it otherwise. Checked up front so a foreign customerId is rejected before
 * any provider is ever called or any row is written.
 */
async function requireCustomerInOrganization(customerId: number, organizationId: number): Promise<void> {
  const [customer] = await db
    .select({ id: customers.id })
    .from(customers)
    .where(and(eq(customers.id, customerId), eq(customers.organizationId, organizationId)))
    .limit(1);
  if (!customer) throw new Error("Customer not found");
}

/** Strips everything but digits, then prepends "45" for a bare 8-digit Danish
 *  domestic number with no country code - GatewayAPI needs a full MSISDN. */
function normalizeDanishPhone(to: string): string {
  const digits = to.replace(/\D/g, "");
  return digits.length === 8 ? `45${digits}` : digits;
}

export type CustomerCommunication = {
  id: number;
  customerId: number;
  channel: "email" | "sms" | "manual";
  subject: string | null;
  body: string;
  sentByUserId: number;
  providerMessageId: string | null;
  status: "sent" | "delivered" | "bounced" | "failed" | "logged";
  createdAt: Date;
};

export async function listCommunicationsForCustomer(
  session: AppSession,
  customerId: number
): Promise<CustomerCommunication[]> {
  requireOwner(session);
  await requireCustomerInOrganization(customerId, session.user.organizationId);
  return db
    .select()
    .from(customerCommunications)
    .where(
      and(
        eq(customerCommunications.customerId, customerId),
        eq(customerCommunications.organizationId, session.user.organizationId)
      )
    )
    .orderBy(desc(customerCommunications.createdAt));
}

export async function logManualCommunication(
  session: AppSession,
  customerId: number,
  data: { subject?: string; body: string }
): Promise<CustomerCommunication> {
  requireOwner(session);
  await requireCustomerInOrganization(customerId, session.user.organizationId);

  const [created] = await db
    .insert(customerCommunications)
    .values({
      organizationId: session.user.organizationId,
      customerId,
      channel: "manual",
      subject: data.subject,
      body: data.body,
      status: "logged",
      providerMessageId: null,
      sentByUserId: session.user.id,
    })
    .returning();
  return created;
}

export async function sendEmailToCustomer(
  session: AppSession,
  customerId: number,
  data: { to: string; subject: string; body: string }
): Promise<CustomerCommunication> {
  requireOwner(session);
  await requireCustomerInOrganization(customerId, session.user.organizationId);

  const result = await sendEmail(data.to, data.subject, data.body);
  if (!result) {
    throw new Error("E-mail-afsendelse er ikke konfigureret endnu");
  }

  const [created] = await db
    .insert(customerCommunications)
    .values({
      organizationId: session.user.organizationId,
      customerId,
      channel: "email",
      subject: data.subject,
      body: data.body,
      status: "sent",
      providerMessageId: result.providerMessageId,
      sentByUserId: session.user.id,
    })
    .returning();
  return created;
}

export async function sendSmsToCustomer(
  session: AppSession,
  customerId: number,
  data: { to: string; body: string }
): Promise<CustomerCommunication> {
  requireOwner(session);
  await requireCustomerInOrganization(customerId, session.user.organizationId);

  const result = await sendSms(normalizeDanishPhone(data.to), data.body);
  if (!result) {
    throw new Error("SMS-afsendelse er ikke konfigureret endnu");
  }

  const [created] = await db
    .insert(customerCommunications)
    .values({
      organizationId: session.user.organizationId,
      customerId,
      channel: "sms",
      subject: null,
      body: data.body,
      status: "sent",
      providerMessageId: result.providerMessageId,
      sentByUserId: session.user.id,
    })
    .returning();
  return created;
}
