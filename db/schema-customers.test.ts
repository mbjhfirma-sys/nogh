import { randomUUID } from "node:crypto";
import { describe, it, expect, afterEach } from "vitest";
import { eq } from "drizzle-orm";
import { db } from "./index";
import { customers, customerCommunications, customerContacts, organizations } from "./schema";
import { createTestCustomer, createTestUser, deleteTestCustomer, deleteTestUser } from "./test-helpers";

describe("customers schema", () => {
  const cleanupCustomerIds: number[] = [];

  afterEach(async () => {
    while (cleanupCustomerIds.length) {
      await db.delete(customers).where(eq(customers.id, cleanupCustomerIds.pop()!));
    }
  });

  it("creates a customer scoped to an organization", async () => {
    const [org] = await db.select().from(organizations).limit(1);
    const [customer] = await db
      .insert(customers)
      .values({ organizationId: org.id, type: "business", name: "Test A/S" })
      .returning();
    cleanupCustomerIds.push(customer.id);
    expect(customer.type).toBe("business");
    expect(customer.discountPercent).toBeNull();
  });

  it("refuses a customer_contacts row whose customerId doesn't exist", async () => {
    const [org] = await db.select().from(organizations).limit(1);
    await expect(
      db.insert(customerContacts).values({ organizationId: org.id, customerId: 999999999, name: "Ghost" })
    ).rejects.toThrow();
  });

  it("refuses a second communication with the same providerMessageId, but allows several with none", async () => {
    const owner = await createTestUser({ role: "owner" });
    const customer = await createTestCustomer({ organizationId: owner.organizationId });
    const values = {
      organizationId: owner.organizationId,
      customerId: customer.id,
      channel: "email" as const,
      body: "x",
      sentByUserId: owner.id,
    };
    try {
      const providerMessageId = `unique-${randomUUID()}`;
      await db.insert(customerCommunications).values({ ...values, providerMessageId });
      await expect(db.insert(customerCommunications).values({ ...values, providerMessageId })).rejects.toThrow();
      await db.insert(customerCommunications).values([values, values]);
    } finally {
      await db.delete(customerCommunications).where(eq(customerCommunications.customerId, customer.id));
      await deleteTestCustomer(customer.id);
      await deleteTestUser(owner.id);
    }
  });
});
