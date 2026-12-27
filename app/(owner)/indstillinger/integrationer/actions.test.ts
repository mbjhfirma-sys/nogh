import { describe, it, expect, vi, beforeEach } from "vitest";

vi.mock("next/cache", () => ({ revalidatePath: vi.fn() }));
vi.mock("@/lib/data/session", () => ({
  requireOwnerSession: vi.fn().mockResolvedValue({ user: { id: 1, role: "owner", organizationId: 1 } }),
}));
vi.mock("@/lib/data/api-keys", () => ({
  createApiKey: vi.fn(),
  revokeApiKey: vi.fn(),
}));
vi.mock("@/lib/data/webhooks", () => ({
  createWebhookSubscription: vi.fn(),
  enableWebhookSubscription: vi.fn(),
  disableWebhookSubscription: vi.fn(),
  listWebhookDeliveries: vi.fn(),
}));

import { revalidatePath } from "next/cache";
import { createApiKey, revokeApiKey } from "@/lib/data/api-keys";
import {
  createWebhookSubscription,
  enableWebhookSubscription,
  disableWebhookSubscription,
  listWebhookDeliveries,
} from "@/lib/data/webhooks";
import {
  createApiKeyAction,
  revokeApiKeyAction,
  createWebhookSubscriptionAction,
  toggleWebhookSubscriptionAction,
  listWebhookDeliveriesAction,
} from "./actions";

beforeEach(() => {
  vi.mocked(createApiKey).mockReset();
  vi.mocked(revokeApiKey).mockReset();
  vi.mocked(createWebhookSubscription).mockReset();
  vi.mocked(enableWebhookSubscription).mockReset();
  vi.mocked(disableWebhookSubscription).mockReset();
  vi.mocked(listWebhookDeliveries).mockReset();
  vi.mocked(revalidatePath).mockClear();
});

describe("createApiKeyAction", () => {
  it("creates the key under the owner session and revalidates Indstillinger", async () => {
    const apiKey = {
      id: 1,
      organizationId: 1,
      name: "Zapier",
      keyPrefix: "ab12cd34",
      createdAt: new Date(),
      revokedAt: null,
    };
    vi.mocked(createApiKey).mockResolvedValue({ apiKey, rawKey: "raw-secret-key" });

    const result = await createApiKeyAction("Zapier");

    expect(createApiKey).toHaveBeenCalledWith(expect.objectContaining({ user: expect.objectContaining({ role: "owner" }) }), "Zapier");
    expect(result).toEqual({ apiKey, rawKey: "raw-secret-key" });
    expect(revalidatePath).toHaveBeenCalledWith("/indstillinger");
  });

  it("returns a failed creation's error without revalidating", async () => {
    vi.mocked(createApiKey).mockRejectedValue(new Error("Not authorized"));

    expect((await createApiKeyAction("Zapier")).error).toBe("Not authorized");
    expect(revalidatePath).not.toHaveBeenCalled();
  });
});

describe("revokeApiKeyAction", () => {
  it("revokes the key and revalidates Indstillinger", async () => {
    vi.mocked(revokeApiKey).mockResolvedValue(undefined);

    expect(await revokeApiKeyAction(7)).toEqual({});
    expect(revokeApiKey).toHaveBeenCalledWith(expect.objectContaining({ user: expect.objectContaining({ role: "owner" }) }), 7);
    expect(revalidatePath).toHaveBeenCalledWith("/indstillinger");
  });

  it("returns a failed revoke's error", async () => {
    vi.mocked(revokeApiKey).mockRejectedValue(new Error("Not authorized"));

    expect((await revokeApiKeyAction(7)).error).toBe("Not authorized");
  });
});

describe("createWebhookSubscriptionAction", () => {
  it("creates the subscription and revalidates Indstillinger", async () => {
    const subscription = {
      id: 2,
      organizationId: 1,
      url: "https://example.com/hook",
      eventTypes: ["quote.accepted"],
      createdAt: new Date(),
      disabledAt: null,
    };
    vi.mocked(createWebhookSubscription).mockResolvedValue({ subscription, secret: "whsec_raw" });

    const result = await createWebhookSubscriptionAction("https://example.com/hook", ["quote.accepted"]);

    expect(createWebhookSubscription).toHaveBeenCalledWith(expect.objectContaining({ user: expect.objectContaining({ role: "owner" }) }), {
      url: "https://example.com/hook",
      eventTypes: ["quote.accepted"],
    });
    expect(result).toEqual({ subscription, secret: "whsec_raw" });
    expect(revalidatePath).toHaveBeenCalledWith("/indstillinger");
  });

  it("returns a failed creation's error without revalidating", async () => {
    vi.mocked(createWebhookSubscription).mockRejectedValue(new Error("Not authorized"));

    expect((await createWebhookSubscriptionAction("https://example.com", [])).error).toBe("Not authorized");
    expect(revalidatePath).not.toHaveBeenCalled();
  });
});

describe("toggleWebhookSubscriptionAction", () => {
  it("enables the subscription when enabled is true", async () => {
    vi.mocked(enableWebhookSubscription).mockResolvedValue(undefined);

    expect(await toggleWebhookSubscriptionAction(3, true)).toEqual({});
    expect(enableWebhookSubscription).toHaveBeenCalledWith(expect.objectContaining({ user: expect.objectContaining({ role: "owner" }) }), 3);
    expect(disableWebhookSubscription).not.toHaveBeenCalled();
    expect(revalidatePath).toHaveBeenCalledWith("/indstillinger");
  });

  it("disables the subscription when enabled is false", async () => {
    vi.mocked(disableWebhookSubscription).mockResolvedValue(undefined);

    expect(await toggleWebhookSubscriptionAction(3, false)).toEqual({});
    expect(disableWebhookSubscription).toHaveBeenCalledWith(expect.objectContaining({ user: expect.objectContaining({ role: "owner" }) }), 3);
    expect(enableWebhookSubscription).not.toHaveBeenCalled();
  });

  it("returns a failed toggle's error", async () => {
    vi.mocked(enableWebhookSubscription).mockRejectedValue(new Error("Not authorized"));

    expect((await toggleWebhookSubscriptionAction(3, true)).error).toBe("Not authorized");
  });
});

describe("listWebhookDeliveriesAction", () => {
  it("lists deliveries for the subscription under the owner session", async () => {
    const deliveries = [
      {
        id: 1,
        webhookSubscriptionId: 2,
        eventType: "quote.accepted",
        payload: {},
        status: "delivered" as const,
        attempts: 1,
        lastAttemptAt: new Date(),
        createdAt: new Date(),
      },
    ];
    vi.mocked(listWebhookDeliveries).mockResolvedValue(deliveries);

    expect(await listWebhookDeliveriesAction(2)).toEqual({ deliveries });
    expect(listWebhookDeliveries).toHaveBeenCalledWith(expect.objectContaining({ user: expect.objectContaining({ role: "owner" }) }), 2);
  });

  it("returns a failed lookup's error", async () => {
    vi.mocked(listWebhookDeliveries).mockRejectedValue(new Error("Webhook subscription not found"));

    expect((await listWebhookDeliveriesAction(2)).error).toBe("Webhook subscription not found");
  });
});
