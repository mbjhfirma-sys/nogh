"use server";

import { revalidatePath } from "next/cache";
import { requireOwnerSession } from "@/lib/data/session";
import { createApiKey, revokeApiKey, type ApiKey } from "@/lib/data/api-keys";
import {
  createWebhookSubscription,
  enableWebhookSubscription,
  disableWebhookSubscription,
  listWebhookDeliveries,
  type WebhookSubscription,
  type WebhookDelivery,
} from "@/lib/data/webhooks";
import { ENCRYPTION_NOT_CONFIGURED } from "@/lib/webhook-delivery";

// Same "not configured" disclosure style as lib/email.ts/lib/sms.ts's own
// NOT_CONFIGURED results (see CLAUDE.md) - createWebhookSubscription throws
// the raw ENCRYPTION_NOT_CONFIGURED constant rather than returning a typed
// result, so it's mapped to Danish copy here instead, at the one place that
// would otherwise show the owner that literal English string.
const WEBHOOK_NOT_CONFIGURED_MESSAGE = "Webhooks er ikke konfigureret endnu. Kontakt en administrator.";

export type CreateApiKeyResult = { apiKey?: ApiKey; rawKey?: string; error?: string };

export async function createApiKeyAction(name: string): Promise<CreateApiKeyResult> {
  const session = await requireOwnerSession();
  try {
    const { apiKey, rawKey } = await createApiKey(session, name);
    revalidatePath("/indstillinger");
    return { apiKey, rawKey };
  } catch (err) {
    return { error: err instanceof Error ? err.message : "Kunne ikke oprette nøgle" };
  }
}

export type IntegrationerActionResult = { error?: string };

export async function revokeApiKeyAction(id: number): Promise<IntegrationerActionResult> {
  const session = await requireOwnerSession();
  try {
    await revokeApiKey(session, id);
    revalidatePath("/indstillinger");
    return {};
  } catch (err) {
    return { error: err instanceof Error ? err.message : "Kunne ikke tilbagekalde nøgle" };
  }
}

export type CreateWebhookSubscriptionResult = { subscription?: WebhookSubscription; secret?: string; error?: string };

export async function createWebhookSubscriptionAction(
  url: string,
  eventTypes: string[]
): Promise<CreateWebhookSubscriptionResult> {
  const session = await requireOwnerSession();
  try {
    const { subscription, secret } = await createWebhookSubscription(session, { url, eventTypes });
    revalidatePath("/indstillinger");
    return { subscription, secret };
  } catch (err) {
    if (err instanceof Error && err.message === ENCRYPTION_NOT_CONFIGURED) {
      return { error: WEBHOOK_NOT_CONFIGURED_MESSAGE };
    }
    return { error: err instanceof Error ? err.message : "Kunne ikke oprette webhook" };
  }
}

export async function toggleWebhookSubscriptionAction(id: number, enabled: boolean): Promise<IntegrationerActionResult> {
  const session = await requireOwnerSession();
  try {
    if (enabled) {
      await enableWebhookSubscription(session, id);
    } else {
      await disableWebhookSubscription(session, id);
    }
    revalidatePath("/indstillinger");
    return {};
  } catch (err) {
    return { error: err instanceof Error ? err.message : "Kunne ikke opdatere webhook" };
  }
}

export type ListWebhookDeliveriesResult = { deliveries?: WebhookDelivery[]; error?: string };

// Not eagerly fetched for every subscription up front - triggered on demand by
// the "Vis leverancer" drill-down per subscription (see WebhookSubscriptionsPanel),
// so no revalidatePath here: this is a read, not a mutation.
export async function listWebhookDeliveriesAction(subscriptionId: number): Promise<ListWebhookDeliveriesResult> {
  const session = await requireOwnerSession();
  try {
    const deliveries = await listWebhookDeliveries(session, subscriptionId);
    return { deliveries };
  } catch (err) {
    return { error: err instanceof Error ? err.message : "Kunne ikke hente leveringshistorik" };
  }
}
