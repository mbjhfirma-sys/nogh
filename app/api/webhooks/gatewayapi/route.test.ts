import { createHmac, randomInt, randomUUID } from "node:crypto";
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

const URL = "http://localhost/api/webhooks/gatewayapi";

function post(payload: unknown, headers: Record<string, string> = {}) {
  return POST(new Request(URL, { method: "POST", headers, body: JSON.stringify(payload) }));
}

async function createSentRow() {
  const owner = await createTestUser({ role: "owner" });
  cleanupUsers.push(owner.id);
  const customer = await createTestCustomer({ organizationId: owner.organizationId });
  cleanupCustomers.push(customer.id);
  const messageId = `gw-${randomUUID()}`;
  const row = await createCommunication(owner.id, owner.organizationId, customer.id, messageId);
  return { row, messageId };
}

async function statusOf(id: number) {
  const [row] = await db.select().from(customerCommunications).where(eq(customerCommunications.id, id));
  return row.status;
}

function signJwt(claims: unknown, secret: string) {
  const encode = (value: unknown) => Buffer.from(JSON.stringify(value)).toString("base64url");
  const signed = `${encode({ typ: "JWT", alg: "HS256" })}.${encode(claims)}`;
  return `${signed}.${createHmac("sha256", secret).update(signed).digest("base64url")}`;
}

describe("POST /api/webhooks/gatewayapi", () => {
  it("marks the matching communication delivered and returns 200", async () => {
    const messageId = `gw-${randomUUID()}`;
    const owner = await createTestUser({ role: "owner" });
    cleanupUsers.push(owner.id);
    const customer = await createTestCustomer({ organizationId: owner.organizationId });
    cleanupCustomers.push(customer.id);
    const row = await createCommunication(owner.id, owner.organizationId, customer.id, messageId);

    const request = new Request("http://localhost/api/webhooks/gatewayapi", {
      method: "POST",
      body: JSON.stringify({ id: messageId, status: "DELIVERED" }),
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
    const messageId = randomInt(1_000_000_000, 100_000_000_000);
    const owner = await createTestUser({ role: "owner" });
    cleanupUsers.push(owner.id);
    const customer = await createTestCustomer({ organizationId: owner.organizationId });
    cleanupCustomers.push(customer.id);
    const row = await createCommunication(owner.id, owner.organizationId, customer.id, String(messageId));

    const request = new Request("http://localhost/api/webhooks/gatewayapi", {
      method: "POST",
      // GatewayAPI's own id field is documented loosely as string | number;
      // use a real JSON number here to prove the handler coerces it to match
      // the text providerMessageId column rather than only accepting strings.
      body: JSON.stringify([{ id: messageId, status: "DELIVERED" }]),
    });
    const response = await POST(request);
    expect(response.status).toBe(200);

    const [updated] = await db.select().from(customerCommunications).where(eq(customerCommunications.id, row.id));
    expect(updated.status).toBe("delivered");
  });

  it("maps a lowercase status the same as the documented uppercase form", async () => {
    const messageId = `gw-${randomUUID()}`;
    const owner = await createTestUser({ role: "owner" });
    cleanupUsers.push(owner.id);
    const customer = await createTestCustomer({ organizationId: owner.organizationId });
    cleanupCustomers.push(customer.id);
    const row = await createCommunication(owner.id, owner.organizationId, customer.id, messageId);

    const request = new Request("http://localhost/api/webhooks/gatewayapi", {
      method: "POST",
      body: JSON.stringify({ id: messageId, status: "delivered" }),
    });
    const response = await POST(request);
    expect(response.status).toBe(200);

    const [updated] = await db.select().from(customerCommunications).where(eq(customerCommunications.id, row.id));
    expect(updated.status).toBe("delivered");
  });

  it.each(["UNDELIVERABLE", "EXPIRED", "REJECTED", "SKIPPED"])("maps the final status %s to failed", async (status) => {
    const id = `gw-${randomUUID()}`;
    const owner = await createTestUser({ role: "owner" });
    cleanupUsers.push(owner.id);
    const customer = await createTestCustomer({ organizationId: owner.organizationId });
    cleanupCustomers.push(customer.id);
    const row = await createCommunication(owner.id, owner.organizationId, customer.id, id);

    const request = new Request("http://localhost/api/webhooks/gatewayapi", {
      method: "POST",
      body: JSON.stringify({ id, status }),
    });
    const response = await POST(request);
    expect(response.status).toBe(200);

    const [updated] = await db.select().from(customerCommunications).where(eq(customerCommunications.id, row.id));
    expect(updated.status).toBe("failed");
  });

  it.each(["ENROUTE", "BUFFERED", "ACCEPTED", "UNKNOWN"])("leaves the row at sent for %s", async (status) => {
    const { row, messageId } = await createSentRow();
    const response = await post({ id: messageId, status });
    expect(response.status).toBe(200);
    expect(await statusOf(row.id)).toBe("sent");
  });

  it.each(["", "not json", "null", "42", '"text"', "[]"])("returns 200 for the unusable body %j", async (body) => {
    const response = await POST(new Request(URL, { method: "POST", body }));
    expect(response.status).toBe(200);
  });

  it("skips malformed entries in an array and still processes the rest", async () => {
    const { row, messageId } = await createSentRow();
    const response = await post([
      null,
      { id: messageId },
      { id: messageId, status: 7 },
      { status: "UNDELIVERABLE" },
      { id: messageId, status: "DELIVERED" },
    ]);
    expect(response.status).toBe(200);
    expect(await statusOf(row.id)).toBe("delivered");
  });

  describe("with GATEWAYAPI_WEBHOOK_SECRET configured", () => {
    const report = (id: string) => ({ id, status: "DELIVERED" });

    it("applies the report carried by a validly signed token", async () => {
      vi.stubEnv("GATEWAYAPI_WEBHOOK_SECRET", "s3cret");
      const { row, messageId } = await createSentRow();
      const response = await post(report(messageId), { "X-Gwapi-Signature": signJwt(report(messageId), "s3cret") });
      expect(response.status).toBe(200);
      expect(await statusOf(row.id)).toBe("delivered");
    });

    it("rejects a missing, malformed or wrongly signed token and changes nothing", async () => {
      vi.stubEnv("GATEWAYAPI_WEBHOOK_SECRET", "s3cret");
      const { row, messageId } = await createSentRow();
      const attempts = [undefined, "garbage", "a.b.c", signJwt(report(messageId), "wrong")];
      for (const token of attempts) {
        const response = await post(report(messageId), token ? { "X-Gwapi-Signature": token } : {});
        expect(response.status).toBe(401);
      }
      expect(await statusOf(row.id)).toBe("sent");
    });

    it("trusts the signed claims, not an unsigned body replayed next to a valid token", async () => {
      vi.stubEnv("GATEWAYAPI_WEBHOOK_SECRET", "s3cret");
      const { row, messageId } = await createSentRow();
      const token = signJwt({ id: "some-other-id", status: "DELIVERED" }, "s3cret");
      const response = await post(report(messageId), { "X-Gwapi-Signature": token });
      expect(response.status).toBe(200);
      expect(await statusOf(row.id)).toBe("sent");
    });

    it("verifies the sample token from GatewayAPI's own documentation", async () => {
      vi.stubEnv("GATEWAYAPI_WEBHOOK_SECRET", "secret");
      const token =
        "eyJ0eXAiOiJKV1QiLCJhbGciOiJIUzI1NiJ9.eyJpZCI6MjM4MTcwMywibXNpc2RuIjo0NTQyNjA5MDQ1LCJ0aW1lIjoxNTIyNzY0MDYyLCJzdGF0dXMiOiJERUxJVkVSRUQiLCJlcnJvciI6bnVsbCwiY29kZSI6bnVsbCwidXNlcnJlZiI6bnVsbCwiY2FsbGJhY2tfdXJsIjoiaHR0cDovL2JiYWY3MTQyLm5ncm9rLmlvIiwiYXBpIjo0fQ.KdfDH65bnQtgxEkFnpAQodOciAJedZFB13r9wEo8t3Y";
      const response = await post({}, { "X-Gwapi-Signature": token });
      expect(response.status).toBe(200);
    });
  });
});
