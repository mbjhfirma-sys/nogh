import { describe, it, expect } from "vitest";
import { eq } from "drizzle-orm";
import { db } from "./index";
import { quotes, quoteLineItems, organizations } from "./schema";
import { createTestCustomer, createTestUser, deleteTestCustomer, deleteTestUser } from "./test-helpers";

describe("quotes schema", () => {
  it("creates a quote scoped to a customer with no address", async () => {
    const owner = await createTestUser({ role: "owner" });
    const customer = await createTestCustomer({ organizationId: owner.organizationId });
    try {
      const [quote] = await db
        .insert(quotes)
        .values({
          organizationId: owner.organizationId,
          customerId: customer.id,
          title: "Nyt tag",
          quoteNumber: "Q-0001",
        })
        .returning();
      expect(quote.customerAddressId).toBeNull();
      expect(quote.status).toBe("draft");
      expect(quote.version).toBe(1);
      await db.delete(quotes).where(eq(quotes.id, quote.id));
    } finally {
      await deleteTestCustomer(customer.id);
      await deleteTestUser(owner.id);
    }
  });

  it("allows several draft quotes with a null accessToken", async () => {
    const owner = await createTestUser({ role: "owner" });
    const customer = await createTestCustomer({ organizationId: owner.organizationId });
    try {
      const [a, b] = await db
        .insert(quotes)
        .values([
          { organizationId: owner.organizationId, customerId: customer.id, title: "Tilbud A", quoteNumber: "Q-0002" },
          { organizationId: owner.organizationId, customerId: customer.id, title: "Tilbud B", quoteNumber: "Q-0003" },
        ])
        .returning();
      expect(a.accessToken).toBeNull();
      expect(b.accessToken).toBeNull();
      await db.delete(quotes).where(eq(quotes.customerId, customer.id));
    } finally {
      await deleteTestCustomer(customer.id);
      await deleteTestUser(owner.id);
    }
  });

  it("refuses a quote_line_items row whose quoteId doesn't exist", async () => {
    const [org] = await db.select().from(organizations).limit(1);
    await expect(
      db.insert(quoteLineItems).values({
        organizationId: org.id,
        quoteId: 999999999,
        position: 0,
        description: "Ghost",
        costPricePerUnit: 10,
        sellPricePerUnit: 20,
      })
    ).rejects.toThrow();
  });

  it("refuses deleting a quote's organization while quote rows reference it", async () => {
    const owner = await createTestUser({ role: "owner" });
    const customer = await createTestCustomer({ organizationId: owner.organizationId });
    const [quote] = await db
      .insert(quotes)
      .values({
        organizationId: owner.organizationId,
        customerId: customer.id,
        title: "Tilbud C",
        quoteNumber: "Q-0004",
      })
      .returning();
    try {
      await expect(db.delete(organizations).where(eq(organizations.id, owner.organizationId))).rejects.toThrow();
    } finally {
      await db.delete(quoteLineItems).where(eq(quoteLineItems.quoteId, quote.id));
      await db.delete(quotes).where(eq(quotes.id, quote.id));
      await deleteTestCustomer(customer.id);
      await deleteTestUser(owner.id);
    }
  });
});
