import { randomBytes } from "node:crypto";
import { after } from "next/server";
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

// See createProject's, acceptQuoteByToken's and markInvoicePaid's own
// emitWebhookEvent call sites. Kept in sync with
// components/settings/webhook-subscriptions-panel.tsx's own EVENT_TYPES.
const KNOWN_EVENT_TYPES = new Set(["quote.accepted", "project.created", "invoice.paid"]);

const WEBHOOK_URL_INVALID = "Webhook-URL er ugyldig";
const WEBHOOK_URL_SSRF = "Webhook-URL skal bruge https og må ikke pege på en intern adresse.";
const WEBHOOK_EVENT_TYPES_REQUIRED = "Vælg mindst én hændelsestype.";
const WEBHOOK_EVENT_TYPE_INVALID = "Ugyldig hændelsestype.";

// Matches an IPv4-mapped IPv6 literal and captures the embedded IPv4
// address in whichever form it comes in: dotted (`::ffff:a.b.c.d`) or the
// WHATWG URL host serializer's own canonical hex-group form
// (`::ffff:xxxx:yyyy` - it does not preserve dotted notation), either
// compressed or the zero-padded full form. Without this, an embedded
// 169.254.169.254 (the cloud-metadata-endpoint SSRF target) slips past both
// the plain-IPv4 and the colon-based checks below, since its first
// colon-group is empty.
const IPV4_MAPPED_IPV6_DOTTED = /^(?:[0:]*:)?ffff:(\d{1,3}\.\d{1,3}\.\d{1,3}\.\d{1,3})$/i;
const IPV4_MAPPED_IPV6_HEX = /^(?:[0:]*:)?ffff:([0-9a-f]{1,4}):([0-9a-f]{1,4})$/i;

/**
 * A reasonable, non-exhaustive check for a hostname that is itself a
 * loopback/private/link-local literal - DNS rebinding (a hostname that
 * *resolves* to one of these at request time) is a known, accepted gap,
 * not solved here. `new URL(...)`'s own `.hostname` getter keeps the
 * brackets around an IPv6 literal (verified against this runtime's URL
 * parser, despite what's commonly assumed) - stripped here, up front, so
 * every check below runs against the bare address either way.
 */
function isPrivateOrLocalHostname(hostname: string): boolean {
  const lower = hostname.toLowerCase().replace(/^\[(.*)\]$/, "$1");
  if (lower === "localhost" || lower === "::1") return true;

  const ipv4 = lower.match(/^(\d{1,3})\.(\d{1,3})\.\d{1,3}\.\d{1,3}$/);
  if (ipv4) {
    const a = Number(ipv4[1]);
    const b = Number(ipv4[2]);
    if (a === 127) return true; // 127.0.0.0/8 loopback
    if (a === 10) return true; // 10.0.0.0/8
    if (a === 172 && b >= 16 && b <= 31) return true; // 172.16.0.0/12
    if (a === 192 && b === 168) return true; // 192.168.0.0/16
    if (a === 169 && b === 254) return true; // 169.254.0.0/16 link-local
    return false;
  }

  if (lower.includes(":")) {
    const mappedDotted = lower.match(IPV4_MAPPED_IPV6_DOTTED);
    if (mappedDotted) return isPrivateOrLocalHostname(mappedDotted[1]);

    const mappedHex = lower.match(IPV4_MAPPED_IPV6_HEX);
    if (mappedHex) {
      const hi = parseInt(mappedHex[1], 16);
      const lo = parseInt(mappedHex[2], 16);
      return isPrivateOrLocalHostname(`${(hi >> 8) & 0xff}.${hi & 0xff}.${(lo >> 8) & 0xff}.${lo & 0xff}`);
    }

    const firstGroup = lower.split(":")[0];
    if (/^f[cd]/.test(firstGroup)) return true; // fc00::/7 unique local
    if (/^fe[89ab]/.test(firstGroup)) return true; // fe80::/10 link-local
  }
  return false;
}

/**
 * Rejects anything that isn't https, and anything whose host is a
 * loopback/private/link-local literal - without this, self-serve signup
 * (anyone can become the "owner" of their own new organization, see
 * app/(marketing)/opret-konto/actions.ts) lets any caller register a
 * webhook URL pointing at internal infrastructure and use the
 * delivered/failed outcome (and its timing) as an SSRF probe signal.
 */
function validateWebhookUrl(rawUrl: string): void {
  let url: URL;
  try {
    url = new URL(rawUrl);
  } catch {
    throw new Error(WEBHOOK_URL_INVALID);
  }
  if (url.protocol !== "https:" || isPrivateOrLocalHostname(url.hostname)) {
    throw new Error(WEBHOOK_URL_SSRF);
  }
}

function validateWebhookEventTypes(eventTypes: string[]): void {
  if (eventTypes.length === 0) throw new Error(WEBHOOK_EVENT_TYPES_REQUIRED);
  for (const eventType of eventTypes) {
    if (!KNOWN_EVENT_TYPES.has(eventType)) throw new Error(WEBHOOK_EVENT_TYPE_INVALID);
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
  validateWebhookUrl(data.url);
  validateWebhookEventTypes(data.eventTypes);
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

/**
 * Schedules emitWebhookEvent via next/server's after(), which keeps a
 * serverless function alive until the callback finishes even though the
 * HTTP response has already been sent - a bare `void emitWebhookEvent(...)`
 * is not guaranteed to run to completion on Vercel, since the function can
 * be frozen/killed the moment its response is flushed. Call sites
 * (createProject, acceptQuoteByToken, markInvoicePaid) call this instead of
 * emitWebhookEvent directly.
 *
 * Confirmed empirically: after() throws synchronously - "`after` was called
 * outside a request scope" - when there is no incoming request/route/action
 * around the call, which is exactly the case for every lib/data test that
 * calls createProject/acceptQuoteByToken/markInvoicePaid directly. Caught
 * here and falls back to the prior bare fire-and-forget call, so no call
 * site can ever fail because of this scheduling itself.
 */
export function scheduleWebhookEvent(organizationId: number, eventType: string, payload: unknown): void {
  try {
    after(() => emitWebhookEvent(organizationId, eventType, payload));
  } catch {
    void emitWebhookEvent(organizationId, eventType, payload);
  }
}
