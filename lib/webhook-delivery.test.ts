import { describe, it, expect, vi, afterEach } from "vitest";
import { createHmac } from "node:crypto";
import { eq } from "drizzle-orm";
import { db } from "@/db";
import { webhookDeliveries, webhookSubscriptions } from "@/db/schema";
import { createTestUser, deleteTestUser, deleteTestWebhookSubscription } from "@/db/test-helpers";
import { deliverWebhook, encryptWebhookSecret, decryptWebhookSecret } from "./webhook-delivery";

const cleanupUsers: number[] = [];
const cleanupSubscriptions: number[] = [];

// The Neon HTTP driver (drizzle-orm/neon-http) issues every DB query via
// fetch() too, so stubbing global fetch wholesale would also break every
// db.insert/select/update deliverWebhook itself makes. Route anything bound
// for Neon's API through the real fetch, and only intercept calls to the
// webhook's own target URL - the thing actually under test here.
const realFetch = globalThis.fetch;
const fetchMock = vi.fn();
function fetchStub(url: Parameters<typeof fetch>[0], init?: Parameters<typeof fetch>[1]) {
  if (typeof url === "string" && url.includes("neon.tech")) {
    return realFetch(url, init);
  }
  return fetchMock(url, init);
}

afterEach(async () => {
  vi.unstubAllGlobals();
  vi.unstubAllEnvs();
  for (const id of cleanupSubscriptions.splice(0)) await deleteTestWebhookSubscription(id);
  for (const id of cleanupUsers.splice(0)) await deleteTestUser(id);
});

async function insertSubscription(organizationId: number, secret = "test-secret", url = "https://example.com/hooks") {
  const [subscription] = await db
    .insert(webhookSubscriptions)
    .values({ organizationId, url, secretEncrypted: encryptWebhookSecret(secret), eventTypes: ["quote.accepted"] })
    .returning();
  cleanupSubscriptions.push(subscription.id);
  return subscription;
}

function response(status: number) {
  return { ok: status >= 200 && status < 300, status };
}

describe("encryptWebhookSecret / decryptWebhookSecret", () => {
  it("round-trips a secret through encryption and decryption", () => {
    const encrypted = encryptWebhookSecret("my-signing-secret");
    expect(encrypted).not.toContain("my-signing-secret");
    expect(decryptWebhookSecret(encrypted)).toBe("my-signing-secret");
  });

  it("throws WEBHOOK_ENCRYPTION_NOT_CONFIGURED when WEBHOOK_SECRET_ENCRYPTION_KEY is unset", () => {
    vi.stubEnv("WEBHOOK_SECRET_ENCRYPTION_KEY", "");
    expect(() => encryptWebhookSecret("secret")).toThrow("WEBHOOK_ENCRYPTION_NOT_CONFIGURED");
    expect(() => decryptWebhookSecret("anything")).toThrow("WEBHOOK_ENCRYPTION_NOT_CONFIGURED");
  });
});

describe("deliverWebhook", () => {
  afterEach(() => {
    fetchMock.mockReset();
  });

  it("delivers successfully on the first attempt, marking the delivery delivered", async () => {
    const owner = await createTestUser({ role: "owner" });
    cleanupUsers.push(owner.id);
    const subscription = await insertSubscription(owner.organizationId, "sign-secret");

    fetchMock.mockResolvedValueOnce(response(200));
    vi.stubGlobal("fetch", fetchStub);

    await deliverWebhook(subscription, "quote.accepted", { id: 42 });

    expect(fetchMock).toHaveBeenCalledTimes(1);
    const [url, init] = fetchMock.mock.calls[0];
    expect(url).toBe(subscription.url);
    expect(init.method).toBe("POST");
    expect(init.body).toBe(JSON.stringify({ id: 42 }));
    const expectedSignature = createHmac("sha256", "sign-secret").update(JSON.stringify({ id: 42 })).digest("hex");
    expect(init.headers["X-Simpledesk-Signature"]).toBe(expectedSignature);

    const deliveries = await db.select().from(webhookDeliveries).where(eq(webhookDeliveries.webhookSubscriptionId, subscription.id));
    expect(deliveries).toHaveLength(1);
    expect(deliveries[0].status).toBe("delivered");
    expect(deliveries[0].attempts).toBe(1);
    expect(deliveries[0].eventType).toBe("quote.accepted");
    expect(deliveries[0].payload).toEqual({ id: 42 });
  });

  it("retries up to 3 total attempts on a non-2xx response, then marks failed", async () => {
    const owner = await createTestUser({ role: "owner" });
    cleanupUsers.push(owner.id);
    const subscription = await insertSubscription(owner.organizationId);

    fetchMock.mockResolvedValue(response(500));
    vi.stubGlobal("fetch", fetchStub);

    await deliverWebhook(subscription, "quote.accepted", { id: 1 });

    expect(fetchMock).toHaveBeenCalledTimes(3);
    const deliveries = await db.select().from(webhookDeliveries).where(eq(webhookDeliveries.webhookSubscriptionId, subscription.id));
    expect(deliveries[0].status).toBe("failed");
    expect(deliveries[0].attempts).toBe(3);
  });

  it("counts a network error (fetch rejecting) as a failed attempt too, not just a non-2xx response", async () => {
    const owner = await createTestUser({ role: "owner" });
    cleanupUsers.push(owner.id);
    const subscription = await insertSubscription(owner.organizationId);

    fetchMock.mockRejectedValue(new Error("ECONNREFUSED"));
    vi.stubGlobal("fetch", fetchStub);

    await deliverWebhook(subscription, "quote.accepted", { id: 1 });

    expect(fetchMock).toHaveBeenCalledTimes(3);
    const deliveries = await db.select().from(webhookDeliveries).where(eq(webhookDeliveries.webhookSubscriptionId, subscription.id));
    expect(deliveries[0].status).toBe("failed");
    expect(deliveries[0].attempts).toBe(3);
  });

  it("succeeds on a later attempt after an earlier non-2xx response", async () => {
    const owner = await createTestUser({ role: "owner" });
    cleanupUsers.push(owner.id);
    const subscription = await insertSubscription(owner.organizationId);

    fetchMock.mockResolvedValueOnce(response(503)).mockResolvedValueOnce(response(200));
    vi.stubGlobal("fetch", fetchStub);

    await deliverWebhook(subscription, "quote.accepted", { id: 1 });

    expect(fetchMock).toHaveBeenCalledTimes(2);
    const deliveries = await db.select().from(webhookDeliveries).where(eq(webhookDeliveries.webhookSubscriptionId, subscription.id));
    expect(deliveries[0].status).toBe("delivered");
    expect(deliveries[0].attempts).toBe(2);
  });

  it("auto-disables a subscription whose last 5 deliveries are all failed", async () => {
    const owner = await createTestUser({ role: "owner" });
    cleanupUsers.push(owner.id);
    const subscription = await insertSubscription(owner.organizationId);

    for (let i = 0; i < 4; i++) {
      await db.insert(webhookDeliveries).values({
        webhookSubscriptionId: subscription.id,
        eventType: "quote.accepted",
        payload: { seed: i },
        status: "failed",
        attempts: 3,
      });
    }

    fetchMock.mockResolvedValue(response(500));
    vi.stubGlobal("fetch", fetchStub);

    await deliverWebhook(subscription, "quote.accepted", { id: 5 });

    const [updated] = await db.select().from(webhookSubscriptions).where(eq(webhookSubscriptions.id, subscription.id));
    expect(updated.disabledAt).not.toBeNull();
  });

  it("does not disable a subscription with a mix of failed and delivered in its last 5", async () => {
    const owner = await createTestUser({ role: "owner" });
    cleanupUsers.push(owner.id);
    const subscription = await insertSubscription(owner.organizationId);

    await db.insert(webhookDeliveries).values({
      webhookSubscriptionId: subscription.id,
      eventType: "quote.accepted",
      payload: { seed: 0 },
      status: "delivered",
      attempts: 1,
    });
    for (let i = 1; i < 4; i++) {
      await db.insert(webhookDeliveries).values({
        webhookSubscriptionId: subscription.id,
        eventType: "quote.accepted",
        payload: { seed: i },
        status: "failed",
        attempts: 3,
      });
    }

    fetchMock.mockResolvedValue(response(500));
    vi.stubGlobal("fetch", fetchStub);

    await deliverWebhook(subscription, "quote.accepted", { id: 5 });

    const [updated] = await db.select().from(webhookSubscriptions).where(eq(webhookSubscriptions.id, subscription.id));
    expect(updated.disabledAt).toBeNull();
  });

  it("does not disable a subscription with fewer than 5 deliveries so far, even if all failed", async () => {
    const owner = await createTestUser({ role: "owner" });
    cleanupUsers.push(owner.id);
    const subscription = await insertSubscription(owner.organizationId);

    for (let i = 0; i < 2; i++) {
      await db.insert(webhookDeliveries).values({
        webhookSubscriptionId: subscription.id,
        eventType: "quote.accepted",
        payload: { seed: i },
        status: "failed",
        attempts: 3,
      });
    }

    fetchMock.mockResolvedValue(response(500));
    vi.stubGlobal("fetch", fetchStub);

    await deliverWebhook(subscription, "quote.accepted", { id: 3 });

    const [updated] = await db.select().from(webhookSubscriptions).where(eq(webhookSubscriptions.id, subscription.id));
    expect(updated.disabledAt).toBeNull();
  });
});
