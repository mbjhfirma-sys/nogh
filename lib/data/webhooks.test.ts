import { describe, it, expect, vi, afterEach } from "vitest";
import { eq } from "drizzle-orm";
import { createTestUser, deleteTestUser, deleteTestWebhookSubscription } from "@/db/test-helpers";
import { organizations } from "@/db/schema";
import { db } from "@/db";
import {
  createWebhookSubscription,
  listWebhookSubscriptions,
  enableWebhookSubscription,
  disableWebhookSubscription,
  listWebhookDeliveries,
  emitWebhookEvent,
} from "./webhooks";
import type { AppSession } from "./session";

const cleanupUsers: number[] = [];
const cleanupSubscriptions: number[] = [];
const cleanupOrgs: number[] = [];

// Same reasoning as lib/webhook-delivery.test.ts: the Neon HTTP driver
// issues every DB query via fetch() too, so emitWebhookEvent's own DB
// lookups (and listWebhookDeliveries's below) must bypass this mock.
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
  for (const id of cleanupSubscriptions.splice(0)) await deleteTestWebhookSubscription(id);
  for (const id of cleanupUsers.splice(0)) await deleteTestUser(id);
  // Orgs last: users above still reference their organization_id row until
  // their own deletes have committed.
  for (const id of cleanupOrgs.splice(0)) await db.delete(organizations).where(eq(organizations.id, id));
});

function ownerSession(user: { id: number; organizationId: number }): AppSession {
  return { user: { id: user.id, role: "owner", organizationId: user.organizationId } };
}
function carpenterSession(user: { id: number; organizationId: number }): AppSession {
  return { user: { id: user.id, role: "carpenter", organizationId: user.organizationId } };
}

function okResponse() {
  return { ok: true, status: 200 };
}

describe("webhooks data layer", () => {
  it("creates a subscription, returning the secret only in the creation response", async () => {
    const owner = await createTestUser({ role: "owner" });
    cleanupUsers.push(owner.id);

    const { subscription, secret } = await createWebhookSubscription(ownerSession(owner), {
      url: "https://example.com/hooks/simpledesk",
      eventTypes: ["quote.accepted", "project.created"],
    });
    cleanupSubscriptions.push(subscription.id);

    expect(secret).toMatch(/^[A-Za-z0-9_-]+$/);
    expect(subscription.url).toBe("https://example.com/hooks/simpledesk");
    expect(subscription.eventTypes).toEqual(["quote.accepted", "project.created"]);
    expect(subscription.organizationId).toBe(owner.organizationId);
    expect(subscription.disabledAt).toBeNull();
    expect(subscription).not.toHaveProperty("secretEncrypted");
    expect(subscription).not.toHaveProperty("secret");
  });

  describe("createWebhookSubscription URL/event-type validation (I5, SSRF)", () => {
    it("rejects a plain http:// URL", async () => {
      const owner = await createTestUser({ role: "owner" });
      cleanupUsers.push(owner.id);
      await expect(
        createWebhookSubscription(ownerSession(owner), { url: "http://example.com/hooks", eventTypes: ["quote.accepted"] })
      ).rejects.toThrow("https");
    });

    it("rejects http://localhost/...", async () => {
      const owner = await createTestUser({ role: "owner" });
      cleanupUsers.push(owner.id);
      await expect(
        createWebhookSubscription(ownerSession(owner), { url: "http://localhost:3000/hooks", eventTypes: ["quote.accepted"] })
      ).rejects.toThrow();
    });

    it("rejects https://192.168.1.1/... (a private IP literal, even over https)", async () => {
      const owner = await createTestUser({ role: "owner" });
      cleanupUsers.push(owner.id);
      await expect(
        createWebhookSubscription(ownerSession(owner), { url: "https://192.168.1.1/hooks", eventTypes: ["quote.accepted"] })
      ).rejects.toThrow();
    });

    it("rejects an unparseable URL", async () => {
      const owner = await createTestUser({ role: "owner" });
      cleanupUsers.push(owner.id);
      await expect(
        createWebhookSubscription(ownerSession(owner), { url: "not-a-url", eventTypes: ["quote.accepted"] })
      ).rejects.toThrow();
    });

    it("rejects an unknown event type", async () => {
      const owner = await createTestUser({ role: "owner" });
      cleanupUsers.push(owner.id);
      await expect(
        createWebhookSubscription(ownerSession(owner), { url: "https://example.com/hooks", eventTypes: ["invoice.overdue"] })
      ).rejects.toThrow("hændelsestype");
    });

    it("rejects an empty eventTypes list", async () => {
      const owner = await createTestUser({ role: "owner" });
      cleanupUsers.push(owner.id);
      await expect(
        createWebhookSubscription(ownerSession(owner), { url: "https://example.com/hooks", eventTypes: [] })
      ).rejects.toThrow();
    });

    it("rejects https://[::ffff:169.254.169.254]/... (an IPv4-mapped IPv6 literal for the cloud-metadata endpoint)", async () => {
      const owner = await createTestUser({ role: "owner" });
      cleanupUsers.push(owner.id);
      await expect(
        createWebhookSubscription(ownerSession(owner), {
          url: "https://[::ffff:169.254.169.254]/hooks",
          eventTypes: ["quote.accepted"],
        })
      ).rejects.toThrow();
    });

    it("accepts a legitimate public IPv6 literal", async () => {
      const owner = await createTestUser({ role: "owner" });
      cleanupUsers.push(owner.id);
      const { subscription } = await createWebhookSubscription(ownerSession(owner), {
        url: "https://[2001:4860:4860::8888]/hooks",
        eventTypes: ["quote.accepted"],
      });
      cleanupSubscriptions.push(subscription.id);
      expect(subscription.url).toBe("https://[2001:4860:4860::8888]/hooks");
    });

    it("accepts a valid https URL with a known event type", async () => {
      const owner = await createTestUser({ role: "owner" });
      cleanupUsers.push(owner.id);
      const { subscription } = await createWebhookSubscription(ownerSession(owner), {
        url: "https://example.com/hooks/valid",
        eventTypes: ["project.created"],
      });
      cleanupSubscriptions.push(subscription.id);
      expect(subscription.url).toBe("https://example.com/hooks/valid");
    });

    it("accepts invoice.paid as a known event type", async () => {
      const owner = await createTestUser({ role: "owner" });
      cleanupUsers.push(owner.id);
      const { subscription } = await createWebhookSubscription(ownerSession(owner), {
        url: "https://example.com/hooks/invoice-paid",
        eventTypes: ["invoice.paid"],
      });
      cleanupSubscriptions.push(subscription.id);
      expect(subscription.eventTypes).toEqual(["invoice.paid"]);
    });
  });

  it("throws WEBHOOK_ENCRYPTION_NOT_CONFIGURED when WEBHOOK_SECRET_ENCRYPTION_KEY is unset", async () => {
    const owner = await createTestUser({ role: "owner" });
    cleanupUsers.push(owner.id);

    vi.stubEnv("WEBHOOK_SECRET_ENCRYPTION_KEY", "");
    await expect(
      createWebhookSubscription(ownerSession(owner), { url: "https://example.com/hooks", eventTypes: ["quote.accepted"] })
    ).rejects.toThrow("WEBHOOK_ENCRYPTION_NOT_CONFIGURED");
    vi.unstubAllEnvs();
  });

  it("lists subscriptions without ever exposing the encrypted secret", async () => {
    const owner = await createTestUser({ role: "owner" });
    cleanupUsers.push(owner.id);
    const { subscription } = await createWebhookSubscription(ownerSession(owner), {
      url: "https://example.com/hooks",
      eventTypes: ["quote.accepted"],
    });
    cleanupSubscriptions.push(subscription.id);

    // Asserted by finding this test's own subscription rather than assuming
    // the list has exactly one entry - the default org is shared with any
    // other test file running concurrently against the same real dev DB
    // (see CLAUDE.md), so other subscriptions may legitimately be present.
    const subs = await listWebhookSubscriptions(ownerSession(owner));
    const found = subs.find((s) => s.id === subscription.id);
    expect(found).toBeDefined();
    expect(found).not.toHaveProperty("secretEncrypted");
    expect(JSON.stringify(subs)).not.toContain("secretEncrypted");
  });

  it("disables then re-enables a subscription", async () => {
    const owner = await createTestUser({ role: "owner" });
    cleanupUsers.push(owner.id);
    const { subscription } = await createWebhookSubscription(ownerSession(owner), {
      url: "https://example.com/hooks",
      eventTypes: ["quote.accepted"],
    });
    cleanupSubscriptions.push(subscription.id);

    await disableWebhookSubscription(ownerSession(owner), subscription.id);
    const afterDisable = await listWebhookSubscriptions(ownerSession(owner));
    expect(afterDisable.find((s) => s.id === subscription.id)?.disabledAt).not.toBeNull();

    await enableWebhookSubscription(ownerSession(owner), subscription.id);
    const afterEnable = await listWebhookSubscriptions(ownerSession(owner));
    expect(afterEnable.find((s) => s.id === subscription.id)?.disabledAt).toBeNull();
  });

  it("rejects a non-owner session for create/list/enable/disable/listDeliveries", async () => {
    const carpenter = await createTestUser({ role: "carpenter" });
    cleanupUsers.push(carpenter.id);

    await expect(
      createWebhookSubscription(carpenterSession(carpenter), { url: "https://example.com", eventTypes: ["quote.accepted"] })
    ).rejects.toThrow("Not authorized");
    await expect(listWebhookSubscriptions(carpenterSession(carpenter))).rejects.toThrow("Not authorized");
    await expect(enableWebhookSubscription(carpenterSession(carpenter), 1)).rejects.toThrow("Not authorized");
    await expect(disableWebhookSubscription(carpenterSession(carpenter), 1)).rejects.toThrow("Not authorized");
    await expect(listWebhookDeliveries(carpenterSession(carpenter), 1)).rejects.toThrow("Not authorized");
  });

  describe("emitWebhookEvent", () => {
    afterEach(() => {
      fetchMock.mockReset();
    });

    // emitWebhookEvent is now wired for real into createProject/
    // acceptQuoteByToken (Ruling 2), so a subscription on the shared
    // default org (see db/test-helpers.ts) subscribed to "project.created"
    // or "quote.accepted" can receive genuine deliveries triggered by any
    // other, unrelated test file creating a project or accepting a quote
    // concurrently against that same org. Every test here that asserts on
    // delivery counts/content needs its own isolated organization instead.
    async function isolatedOwner(): Promise<{ id: number; organizationId: number }> {
      const [org] = await db.insert(organizations).values({ name: "Webhook event test org" }).returning();
      cleanupOrgs.push(org.id);
      const owner = await createTestUser({ role: "owner", organizationId: org.id });
      cleanupUsers.push(owner.id);
      return owner;
    }

    it("only delivers to subscriptions subscribed to that eventType", async () => {
      const owner = await isolatedOwner();
      const { subscription: subscribed } = await createWebhookSubscription(ownerSession(owner), {
        url: "https://example.com/subscribed",
        eventTypes: ["quote.accepted"],
      });
      cleanupSubscriptions.push(subscribed.id);
      const { subscription: notSubscribed } = await createWebhookSubscription(ownerSession(owner), {
        url: "https://example.com/not-subscribed",
        eventTypes: ["project.created"],
      });
      cleanupSubscriptions.push(notSubscribed.id);

      fetchMock.mockResolvedValue(okResponse());
      vi.stubGlobal("fetch", fetchStub);

      await emitWebhookEvent(owner.organizationId, "quote.accepted", { id: 1 });

      const subscribedDeliveries = await listWebhookDeliveries(ownerSession(owner), subscribed.id);
      expect(subscribedDeliveries).toHaveLength(1);
      expect(subscribedDeliveries[0].status).toBe("delivered");

      const notSubscribedDeliveries = await listWebhookDeliveries(ownerSession(owner), notSubscribed.id);
      expect(notSubscribedDeliveries).toHaveLength(0);
    });

    it("never delivers to a disabled subscription even if its eventTypes match", async () => {
      const owner = await isolatedOwner();
      const { subscription } = await createWebhookSubscription(ownerSession(owner), {
        url: "https://example.com/hooks",
        eventTypes: ["quote.accepted"],
      });
      cleanupSubscriptions.push(subscription.id);
      await disableWebhookSubscription(ownerSession(owner), subscription.id);

      fetchMock.mockResolvedValue(okResponse());
      vi.stubGlobal("fetch", fetchStub);

      await emitWebhookEvent(owner.organizationId, "quote.accepted", { id: 1 });

      expect(fetchMock).not.toHaveBeenCalled();
      const deliveries = await listWebhookDeliveries(ownerSession(owner), subscription.id);
      expect(deliveries).toHaveLength(0);
    });

    it("never throws even when deliverWebhook's fetch rejects", async () => {
      const owner = await isolatedOwner();
      const { subscription } = await createWebhookSubscription(ownerSession(owner), {
        url: "https://example.com/hooks",
        eventTypes: ["quote.accepted"],
      });
      cleanupSubscriptions.push(subscription.id);

      fetchMock.mockRejectedValue(new Error("network down"));
      vi.stubGlobal("fetch", fetchStub);

      await expect(emitWebhookEvent(owner.organizationId, "quote.accepted", { id: 1 })).resolves.toBeUndefined();

      const deliveries = await listWebhookDeliveries(ownerSession(owner), subscription.id);
      expect(deliveries[0].status).toBe("failed");
    });

    it("never throws even when the subscription's secret can't be decrypted (missing encryption key)", async () => {
      const owner = await isolatedOwner();
      const { subscription } = await createWebhookSubscription(ownerSession(owner), {
        url: "https://example.com/hooks",
        eventTypes: ["quote.accepted"],
      });
      cleanupSubscriptions.push(subscription.id);

      vi.stubEnv("WEBHOOK_SECRET_ENCRYPTION_KEY", "");
      await expect(emitWebhookEvent(owner.organizationId, "quote.accepted", { id: 1 })).resolves.toBeUndefined();
      vi.unstubAllEnvs();
    });
  });
});

describe("organization boundary", () => {
  it("never lets an owner list, enable/disable, or list deliveries for another organization's subscription", async () => {
    const owner = await createTestUser({ role: "owner" });
    cleanupUsers.push(owner.id);

    const [orgB] = await db.insert(organizations).values({ name: "Org B (webhooks.test)" }).returning();
    cleanupOrgs.push(orgB.id);
    const ownerB = await createTestUser({ role: "owner", organizationId: orgB.id });
    cleanupUsers.push(ownerB.id);

    const { subscription: subB } = await createWebhookSubscription(ownerSession(ownerB), {
      url: "https://example.com/org-b",
      eventTypes: ["quote.accepted"],
    });
    cleanupSubscriptions.push(subB.id);

    const ownSubs = await listWebhookSubscriptions(ownerSession(owner));
    expect(ownSubs.find((s) => s.id === subB.id)).toBeUndefined();

    // Smuggling org B's subscription id through org A's session must not
    // disable it, nor reveal its deliveries.
    await disableWebhookSubscription(ownerSession(owner), subB.id);
    const [stillEnabled] = await listWebhookSubscriptions(ownerSession(ownerB));
    expect(stillEnabled.disabledAt).toBeNull();

    await expect(listWebhookDeliveries(ownerSession(owner), subB.id)).rejects.toThrow("Webhook subscription not found");
  });
});
