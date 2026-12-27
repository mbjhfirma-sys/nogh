import { randomBytes } from "node:crypto";
import { and, desc, eq, isNull } from "drizzle-orm";
import { db } from "@/db";
import { webhookDeliveries, webhookSubscriptions } from "@/db/schema";
import { deliverWebhook, encryptWebhookSecret } from "@/lib/webhook-delivery";
import type { AppSession } from "./session";

function requireOwner(session: AppSession) {
  if (session.user.role !== "owner") {
    throw new Error("Not authorized");
  }
}

// Never selects secretEncrypted back out - a subscription's secret is shown
// to the owner once, in createWebhookSubscription's own return value, same
// shown-once convention as Task 1's API key's raw key.
const webhookSubscriptionColumns = {
  id: webhookSubscriptions.id,
  organizationId: webhookSubscriptions.organizationId,
  url: webhookSubscriptions.url,
  eventTypes: webhookSubscriptions.eventTypes,
  createdAt: webhookSubscriptions.createdAt,
  disabledAt: webhookSubscriptions.disabledAt,
};

export type WebhookSubscription = {
  id: number;
  organizationId: number;
  url: string;
  eventTypes: string[];
  createdAt: Date;
  disabledAt: Date | null;
};

export type WebhookDelivery = typeof webhookDeliveries.$inferSelect;

export async function createWebhookSubscription(
  session: AppSession,
  data: { url: string; eventTypes: string[] }
): Promise<{ subscription: WebhookSubscription; secret: string }> {
  requireOwner(session);
  const secret = randomBytes(32).toString("base64url");
  const secretEncrypted = encryptWebhookSecret(secret);
  const [subscription] = await db
    .insert(webhookSubscriptions)
    .values({ organizationId: session.user.organizationId, url: data.url, secretEncrypted, eventTypes: data.eventTypes })
    .returning(webhookSubscriptionColumns);
  return { subscription, secret };
}

export async function listWebhookSubscriptions(session: AppSession): Promise<WebhookSubscription[]> {
  requireOwner(session);
  return db
    .select(webhookSubscriptionColumns)
    .from(webhookSubscriptions)
    .where(eq(webhookSubscriptions.organizationId, session.user.organizationId))
    .orderBy(desc(webhookSubscriptions.id));
}

export async function enableWebhookSubscription(session: AppSession, id: number): Promise<void> {
  requireOwner(session);
  await db
    .update(webhookSubscriptions)
    .set({ disabledAt: null })
    .where(and(eq(webhookSubscriptions.id, id), eq(webhookSubscriptions.organizationId, session.user.organizationId)));
}

export async function disableWebhookSubscription(session: AppSession, id: number): Promise<void> {
  requireOwner(session);
  await db
    .update(webhookSubscriptions)
    .set({ disabledAt: new Date() })
    .where(and(eq(webhookSubscriptions.id, id), eq(webhookSubscriptions.organizationId, session.user.organizationId)));
}

export async function listWebhookDeliveries(session: AppSession, subscriptionId: number): Promise<WebhookDelivery[]> {
  requireOwner(session);
  // webhookDeliveries carries no organizationId of its own (join-table
  // convention, see db/schema.ts) - confirm the subscription belongs to this
  // org before listing its deliveries, same as getProjectDetail gating every
  // project-scoped read.
  const [subscription] = await db
    .select({ id: webhookSubscriptions.id })
    .from(webhookSubscriptions)
    .where(and(eq(webhookSubscriptions.id, subscriptionId), eq(webhookSubscriptions.organizationId, session.user.organizationId)))
    .limit(1);
  if (!subscription) throw new Error("Webhook subscription not found");

  return db
    .select()
    .from(webhookDeliveries)
    .where(eq(webhookDeliveries.webhookSubscriptionId, subscriptionId))
    .orderBy(desc(webhookDeliveries.id));
}

/**
 * Fire-and-forget, mirroring lib/realtime.ts's notifyChange() shape exactly:
 * never throws, so every call site can call it bare (or `void`-prefixed)
 * without awaiting or wrapping it in try/catch. Looks up every enabled
 * subscription for this org subscribed to this eventType and attempts
 * delivery to each independently - one subscription's deliverWebhook
 * rejecting (a decryption failure, a fetch rejection, anything) never stops
 * delivery to the others, and never surfaces past this function.
 */
export async function emitWebhookEvent(organizationId: number, eventType: string, payload: unknown): Promise<void> {
  try {
    const subscriptions = await db
      .select()
      .from(webhookSubscriptions)
      .where(and(eq(webhookSubscriptions.organizationId, organizationId), isNull(webhookSubscriptions.disabledAt)));

    const matching = subscriptions.filter((subscription) => subscription.eventTypes.includes(eventType));

    await Promise.all(
      matching.map((subscription) =>
        deliverWebhook(subscription, eventType, payload).catch((err) => {
          console.error("emitWebhookEvent: deliverWebhook failed", subscription.id, err);
        })
      )
    );
  } catch (err) {
    console.error("emitWebhookEvent failed", err);
  }
}
