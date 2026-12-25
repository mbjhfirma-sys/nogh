import { describe, it, expect, afterEach } from "vitest";
import { eq, inArray } from "drizzle-orm";
import { db } from "@/db";
import { customerCommunications } from "@/db/schema";
import { createTestUser, deleteTestUser, createTestCustomer, deleteTestCustomer } from "@/db/test-helpers";
import { POST } from "./route";

const cleanupUsers: number[] = [];
const cleanupCustomers: number[] = [];

afterEach(async () => {
  const customerIds = cleanupCustomers.splice(0);
  // deleteTestCustomer doesn't clean up customer_communications rows (same gap
  // customer-communications.test.ts already documents) - remove rows created
  // under this test's own customers first.
  if (customerIds.length > 0) {
    await db.delete(customerCommunications).where(inArray(customerCommunications.customerId, customerIds));
  }
  for (const id of customerIds) await deleteTestCustomer(id);
  for (const id of cleanupUsers.splice(0)) await deleteTestUser(id);
});

async function createCommunication(ownerId: number, organizationId: number, customerId: number, providerMessageId: string) {
  const [row] = await db
    .insert(customerCommunications)
    .values({
      organizationId,
      customerId,
      channel: "sms",
      body: "x",
      sentByUserId: ownerId,
      providerMessageId,
      status: "sent",
    })
    .returning();
  return row;
}

describe("POST /api/webhooks/gatewayapi", () => {
  it("marks the matching communication delivered and returns 200", async () => {
    const owner = await createTestUser({ role: "owner" });
    cleanupUsers.push(owner.id);
    const customer = await createTestCustomer({ organizationId: owner.organizationId });
    cleanupCustomers.push(customer.id);
    const row = await createCommunication(owner.id, owner.organizationId, customer.id, "gw-abc");

    const request = new Request("http://localhost/api/webhooks/gatewayapi", {
      method: "POST",
      body: JSON.stringify({ id: "gw-abc", status: "DELIVERED" }),
    });
    const response = await POST(request);
    expect(response.status).toBe(200);

    const [updated] = await db.select().from(customerCommunications).where(eq(customerCommunications.id, row.id));
    expect(updated.status).toBe("delivered");
  });

  it("updates nothing and still returns 200 for an unknown message id", async () => {
    const request = new Request("http://localhost/api/webhooks/gatewayapi", {
      method: "POST",
      body: JSON.stringify({ id: "no-such-id", status: "DELIVERED" }),
    });
    const response = await POST(request);
    expect(response.status).toBe(200);
  });

  it("accepts an array payload and marks the matching communication delivered, including a numeric id", async () => {
    const owner = await createTestUser({ role: "owner" });
    cleanupUsers.push(owner.id);
    const customer = await createTestCustomer({ organizationId: owner.organizationId });
    cleanupCustomers.push(customer.id);
    const row = await createCommunication(owner.id, owner.organizationId, customer.id, "555666");

    const request = new Request("http://localhost/api/webhooks/gatewayapi", {
      method: "POST",
      // GatewayAPI's own id field is documented loosely as string | number;
      // use a real JSON number here to prove the handler coerces it to match
      // the text providerMessageId column rather than only accepting strings.
      body: JSON.stringify([{ id: 555666, status: "DELIVERED" }]),
    });
    const response = await POST(request);
    expect(response.status).toBe(200);

    const [updated] = await db.select().from(customerCommunications).where(eq(customerCommunications.id, row.id));
    expect(updated.status).toBe("delivered");
  });

  it("maps a lowercase status the same as the documented uppercase form", async () => {
    const owner = await createTestUser({ role: "owner" });
    cleanupUsers.push(owner.id);
    const customer = await createTestCustomer({ organizationId: owner.organizationId });
    cleanupCustomers.push(customer.id);
    const row = await createCommunication(owner.id, owner.organizationId, customer.id, "gw-lowercase-1");

    const request = new Request("http://localhost/api/webhooks/gatewayapi", {
      method: "POST",
      body: JSON.stringify({ id: "gw-lowercase-1", status: "delivered" }),
    });
    const response = await POST(request);
    expect(response.status).toBe(200);

    const [updated] = await db.select().from(customerCommunications).where(eq(customerCommunications.id, row.id));
    expect(updated.status).toBe("delivered");
  });

  it("maps an UNDELIVERED status to failed", async () => {
    const owner = await createTestUser({ role: "owner" });
    cleanupUsers.push(owner.id);
    const customer = await createTestCustomer({ organizationId: owner.organizationId });
    cleanupCustomers.push(customer.id);
    const row = await createCommunication(owner.id, owner.organizationId, customer.id, "gw-undelivered-1");

    const request = new Request("http://localhost/api/webhooks/gatewayapi", {
      method: "POST",
      body: JSON.stringify({ id: "gw-undelivered-1", status: "UNDELIVERED" }),
    });
    const response = await POST(request);
    expect(response.status).toBe(200);

    const [updated] = await db.select().from(customerCommunications).where(eq(customerCommunications.id, row.id));
    expect(updated.status).toBe("failed");
  });
});
