import { and, desc, eq } from "drizzle-orm";
import { db } from "@/db";
import { customers, customerNotes, users } from "@/db/schema";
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
 * any note row is written.
 */
async function requireCustomerInOrganization(customerId: number, organizationId: number): Promise<void> {
  const [customer] = await db
    .select({ id: customers.id })
    .from(customers)
    .where(and(eq(customers.id, customerId), eq(customers.organizationId, organizationId)))
    .limit(1);
  if (!customer) throw new Error("Customer not found");
}

export async function listCustomerNotes(session: AppSession, customerId: number) {
  requireOwner(session);
  await requireCustomerInOrganization(customerId, session.user.organizationId);
  return db
    .select({
      id: customerNotes.id,
      body: customerNotes.body,
      createdAt: customerNotes.createdAt,
      userId: customerNotes.userId,
      userName: users.name,
    })
    .from(customerNotes)
    .innerJoin(users, eq(customerNotes.userId, users.id))
    .where(
      and(eq(customerNotes.customerId, customerId), eq(customerNotes.organizationId, session.user.organizationId))
    )
    .orderBy(desc(customerNotes.createdAt));
}

export async function createCustomerNote(session: AppSession, customerId: number, body: string) {
  requireOwner(session);
  await requireCustomerInOrganization(customerId, session.user.organizationId);
  const [note] = await db
    .insert(customerNotes)
    .values({ organizationId: session.user.organizationId, customerId, userId: session.user.id, body })
    .returning();
  return note;
}
