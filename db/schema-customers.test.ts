import { describe, it, expect, afterEach } from "vitest";
import { eq } from "drizzle-orm";
import { db } from "./index";
import { customers, customerContacts, organizations } from "./schema";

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
});
