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

describe("POST /api/webhooks/resend", () => {
  it("marks the matching communication delivered and returns 200", async () => {
    const owner = await createTestUser({ role: "owner" });
    cleanupUsers.push(owner.id);
    const customer = await createTestCustomer({ organizationId: owner.organizationId });
    cleanupCustomers.push(customer.id);
    const [row] = await db
      .insert(customerCommunications)
      .values({
        organizationId: owner.organizationId,
        customerId: customer.id,
        channel: "email",
        body: "x",
        sentByUserId: owner.id,
        providerMessageId: "resend-abc",
        status: "sent",
      })
      .returning();

    const request = new Request("http://localhost/api/webhooks/resend", {
      method: "POST",
      body: JSON.stringify({ type: "email.delivered", data: { email_id: "resend-abc" } }),
    });
    const response = await POST(request);
    expect(response.status).toBe(200);

    const [updated] = await db.select().from(customerCommunications).where(eq(customerCommunications.id, row.id));
    expect(updated.status).toBe("delivered");
  });

  it("updates nothing and still returns 200 for an unknown message id", async () => {
    const request = new Request("http://localhost/api/webhooks/resend", {
      method: "POST",
      body: JSON.stringify({ type: "email.delivered", data: { email_id: "no-such-id" } }),
    });
    const response = await POST(request);
    expect(response.status).toBe(200);
  });

  it("marks the matching communication bounced and returns 200", async () => {
    const owner = await createTestUser({ role: "owner" });
    cleanupUsers.push(owner.id);
    const customer = await createTestCustomer({ organizationId: owner.organizationId });
    cleanupCustomers.push(customer.id);
    const [row] = await db
      .insert(customerCommunications)
      .values({
        organizationId: owner.organizationId,
        customerId: customer.id,
        channel: "email",
        body: "x",
        sentByUserId: owner.id,
        providerMessageId: "resend-bounced-1",
        status: "sent",
      })
      .returning();

    const request = new Request("http://localhost/api/webhooks/resend", {
      method: "POST",
      body: JSON.stringify({ type: "email.bounced", data: { email_id: "resend-bounced-1" } }),
    });
    const response = await POST(request);
    expect(response.status).toBe(200);

    const [updated] = await db.select().from(customerCommunications).where(eq(customerCommunications.id, row.id));
    expect(updated.status).toBe("bounced");
  });
});
