import { createHmac, randomUUID } from "node:crypto";
import { describe, it, expect, vi, afterEach } from "vitest";
import { eq, inArray } from "drizzle-orm";
import { db } from "@/db";
import { customerCommunications } from "@/db/schema";
import { createTestUser, deleteTestUser, createTestCustomer, deleteTestCustomer } from "@/db/test-helpers";
import { POST } from "./route";

const cleanupUsers: number[] = [];
const cleanupCustomers: number[] = [];

afterEach(async () => {
  vi.unstubAllEnvs();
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
    const messageId = `resend-${randomUUID()}`;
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
        providerMessageId: messageId,
        status: "sent",
      })
      .returning();

    const request = new Request("http://localhost/api/webhooks/resend", {
      method: "POST",
      body: JSON.stringify({ type: "email.delivered", data: { email_id: messageId } }),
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
    const messageId = `resend-${randomUUID()}`;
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
        providerMessageId: messageId,
        status: "sent",
      })
      .returning();

    const request = new Request("http://localhost/api/webhooks/resend", {
      method: "POST",
      body: JSON.stringify({ type: "email.bounced", data: { email_id: messageId } }),
    });
    const response = await POST(request);
    expect(response.status).toBe(200);

    const [updated] = await db.select().from(customerCommunications).where(eq(customerCommunications.id, row.id));
    expect(updated.status).toBe("bounced");
  });

  it.each(["", "not json", "null", "42", "[]", "{}", '{"type":"email.delivered"}', '{"type":"email.delivered","data":{}}'])(
    "returns 200 for the unusable body %j",
    async (body) => {
      const response = await POST(new Request("http://localhost/api/webhooks/resend", { method: "POST", body }));
      expect(response.status).toBe(200);
    }
  );

  it("with RESEND_WEBHOOK_SECRET configured, accepts a signed event and rejects unsigned or tampered ones", async () => {
    const key = Buffer.from("webhook-test-key");
    vi.stubEnv("RESEND_WEBHOOK_SECRET", `whsec_${key.toString("base64")}`);
    const owner = await createTestUser({ role: "owner" });
    cleanupUsers.push(owner.id);
    const customer = await createTestCustomer({ organizationId: owner.organizationId });
    cleanupCustomers.push(customer.id);
    const messageId = `resend-${randomUUID()}`;
    const [row] = await db
      .insert(customerCommunications)
      .values({
        organizationId: owner.organizationId,
        customerId: customer.id,
        channel: "email",
        body: "x",
        sentByUserId: owner.id,
        providerMessageId: messageId,
        status: "sent",
      })
      .returning();
    const statusNow = async () =>
      (await db.select().from(customerCommunications).where(eq(customerCommunications.id, row.id)))[0].status;

    const body = JSON.stringify({ type: "email.delivered", data: { email_id: messageId } });
    const timestamp = String(Math.floor(Date.now() / 1000));
    const signature = createHmac("sha256", key).update(`msg_1.${timestamp}.${body}`).digest("base64");
    const headers = { "svix-id": "msg_1", "svix-timestamp": timestamp, "svix-signature": `v1,${signature}` };
    const send = (requestBody: string, requestHeaders: Record<string, string>) =>
      POST(new Request("http://localhost/api/webhooks/resend", { method: "POST", headers: requestHeaders, body: requestBody }));

    expect((await send(body, {})).status).toBe(401);
    expect((await send(body.replace("delivered", "bounced"), headers)).status).toBe(401);
    expect(await statusNow()).toBe("sent");

    expect((await send(body, headers)).status).toBe(200);
    expect(await statusNow()).toBe("delivered");
  });
});
