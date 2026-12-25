import { describe, it, expect, afterEach } from "vitest";
import { eq, inArray } from "drizzle-orm";
import {
  createTestUser,
  deleteTestUser,
  createTestCustomer,
  deleteTestCustomer,
} from "@/db/test-helpers";
import { customerNotes, organizations } from "@/db/schema";
import { db } from "@/db";
import { listCustomerNotes, createCustomerNote } from "./customer-notes";
import type { AppSession } from "./session";

const cleanupUsers: number[] = [];
const cleanupCustomers: number[] = [];
const cleanupOrgs: number[] = [];

afterEach(async () => {
  const customerIds = cleanupCustomers.splice(0);
  // customer_notes has no cleanup in deleteTestCustomer, so remove the notes
  // created under these customers first (scoped to this test's customers only).
  if (customerIds.length > 0) {
    await db.delete(customerNotes).where(inArray(customerNotes.customerId, customerIds));
  }
  for (const id of customerIds) await deleteTestCustomer(id);
  for (const id of cleanupUsers.splice(0)) await deleteTestUser(id);
  // Orgs last: users/customers above still reference their organization_id.
  for (const id of cleanupOrgs.splice(0)) await db.delete(organizations).where(eq(organizations.id, id));
});

function ownerSession(user: { id: number; organizationId: number }): AppSession {
  return { user: { id: user.id, role: "owner", organizationId: user.organizationId } };
}
function carpenterSession(user: { id: number; organizationId: number }): AppSession {
  return { user: { id: user.id, role: "carpenter", organizationId: user.organizationId } };
}

describe("customer-notes data layer", () => {
  it("creates a note and lists it back newest-first with the author's name", async () => {
    const owner = await createTestUser({ role: "owner", name: "Ejer Test" });
    cleanupUsers.push(owner.id);
    const customer = await createTestCustomer({ organizationId: owner.organizationId });
    cleanupCustomers.push(customer.id);
    const session = ownerSession(owner);

    const first = await createCustomerNote(session, customer.id, "Første note");
    const second = await createCustomerNote(session, customer.id, "Anden note");

    expect(first.customerId).toBe(customer.id);
    expect(first.userId).toBe(owner.id);
    expect(first.body).toBe("Første note");

    const notes = await listCustomerNotes(session, customer.id);
    expect(notes.map((n) => n.id)).toEqual([second.id, first.id]);
    expect(notes[0].userName).toBe("Ejer Test");
  });

  it("refuses a carpenter even for a customer in their own organization", async () => {
    const owner = await createTestUser({ role: "owner" });
    cleanupUsers.push(owner.id);
    const carpenter = await createTestUser({ role: "carpenter", organizationId: owner.organizationId });
    cleanupUsers.push(carpenter.id);
    const customer = await createTestCustomer({ organizationId: owner.organizationId });
    cleanupCustomers.push(customer.id);

    await expect(listCustomerNotes(carpenterSession(carpenter), customer.id)).rejects.toThrow("Not authorized");
    await expect(createCustomerNote(carpenterSession(carpenter), customer.id, "hej")).rejects.toThrow("Not authorized");
  });

  it("refuses to list or create a note under another organization's customer", async () => {
    const [orgB] = await db.insert(organizations).values({ name: "Org B (customer-notes.test)" }).returning();
    cleanupOrgs.push(orgB.id);

    const ownerA = await createTestUser({ role: "owner" });
    cleanupUsers.push(ownerA.id);
    const sessionA: AppSession = { user: { id: ownerA.id, role: "owner", organizationId: ownerA.organizationId } };

    const ownerB = await createTestUser({ role: "owner", organizationId: orgB.id });
    cleanupUsers.push(ownerB.id);
    const customerB = await createTestCustomer({ organizationId: orgB.id });
    cleanupCustomers.push(customerB.id);

    await expect(listCustomerNotes(sessionA, customerB.id)).rejects.toThrow("Customer not found");
    await expect(createCustomerNote(sessionA, customerB.id, "hej")).rejects.toThrow("Customer not found");
  });
});
