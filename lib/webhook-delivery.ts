import { createCipheriv, createDecipheriv, createHmac, randomBytes } from "node:crypto";
import { desc, eq } from "drizzle-orm";
import { db } from "@/db";
import { webhookDeliveries, webhookSubscriptions } from "@/db/schema";

const ALGORITHM = "aes-256-gcm";
// Fixed, not configurable - see the design doc's "no configurable backoff
// policy in this phase" note. Attempts are made back-to-back with no
// artificial delay between them.
const MAX_ATTEMPTS = 3;
const AUTO_DISABLE_WINDOW = 5;

const ENCRYPTION_NOT_CONFIGURED = "WEBHOOK_ENCRYPTION_NOT_CONFIGURED";

function getEncryptionKey(): Buffer {
  const key = process.env.WEBHOOK_SECRET_ENCRYPTION_KEY;
  if (!key) throw new Error(ENCRYPTION_NOT_CONFIGURED);
  return Buffer.from(key, "hex");
}

/** AES-256-GCM, keyed by WEBHOOK_SECRET_ENCRYPTION_KEY. Stores iv/authTag/ciphertext
 *  (all hex) colon-joined so decryptWebhookSecret can reverse it without a second column. */
export function encryptWebhookSecret(secret: string): string {
  const key = getEncryptionKey();
  const iv = randomBytes(12);
  const cipher = createCipheriv(ALGORITHM, key, iv);
  const encrypted = Buffer.concat([cipher.update(secret, "utf8"), cipher.final()]);
  const authTag = cipher.getAuthTag();
  return [iv.toString("hex"), authTag.toString("hex"), encrypted.toString("hex")].join(":");
}

export function decryptWebhookSecret(encrypted: string): string {
  const key = getEncryptionKey();
  const [ivHex, authTagHex, dataHex] = encrypted.split(":");
  const decipher = createDecipheriv(ALGORITHM, key, Buffer.from(ivHex, "hex"));
  decipher.setAuthTag(Buffer.from(authTagHex, "hex"));
  const decrypted = Buffer.concat([decipher.update(Buffer.from(dataHex, "hex")), decipher.final()]);
  return decrypted.toString("utf8");
}

// The full DB row, including secretEncrypted - deliverWebhook needs it to
// sign the delivery, unlike lib/data/webhooks.ts's own exported
// WebhookSubscription type (which never carries the encrypted secret back
// out to a caller).
type WebhookSubscriptionRow = typeof webhookSubscriptions.$inferSelect;

/** Disables the subscription once its last AUTO_DISABLE_WINDOW deliveries
 *  (most recent first) are all "failed" - a dead endpoint shouldn't silently
 *  accumulate failed attempts forever. A mix of failed/delivered, or fewer
 *  than AUTO_DISABLE_WINDOW deliveries so far, never disables. */
async function maybeAutoDisable(subscriptionId: number): Promise<void> {
  const recent = await db
    .select({ status: webhookDeliveries.status })
    .from(webhookDeliveries)
    .where(eq(webhookDeliveries.webhookSubscriptionId, subscriptionId))
    .orderBy(desc(webhookDeliveries.id))
    .limit(AUTO_DISABLE_WINDOW);

  if (recent.length === AUTO_DISABLE_WINDOW && recent.every((d) => d.status === "failed")) {
    await db.update(webhookSubscriptions).set({ disabledAt: new Date() }).where(eq(webhookSubscriptions.id, subscriptionId));
  }
}

/**
 * Creates a webhookDeliveries row and attempts delivery: signs the JSON
 * body with HMAC-SHA256 of the decrypted secret, POSTs it with an
 * X-Simpledesk-Signature header, and retries up to MAX_ATTEMPTS total
 * attempts on a non-2xx response or a network error (fetch rejecting) alike
 * - both count as a failed attempt the same way. Marks the delivery
 * "delivered" on the first 2xx, or "failed" once attempts are exhausted,
 * then checks whether this failure should auto-disable the subscription.
 *
 * Decrypting the secret happens before the delivery row is inserted, so a
 * missing WEBHOOK_SECRET_ENCRYPTION_KEY throws immediately and never leaves
 * a row stuck "pending" - callers (emitWebhookEvent) are responsible for
 * catching that themselves, same as a fetch rejection.
 */
export async function deliverWebhook(subscription: WebhookSubscriptionRow, eventType: string, payload: unknown): Promise<void> {
  const secret = decryptWebhookSecret(subscription.secretEncrypted);
  const body = JSON.stringify(payload);
  const signature = createHmac("sha256", secret).update(body).digest("hex");

  const [delivery] = await db
    .insert(webhookDeliveries)
    .values({ webhookSubscriptionId: subscription.id, eventType, payload: payload as object })
    .returning();

  let delivered = false;
  let attempts = 0;
  for (; attempts < MAX_ATTEMPTS && !delivered; attempts++) {
    try {
      const res = await fetch(subscription.url, {
        method: "POST",
        headers: { "Content-Type": "application/json", "X-Simpledesk-Signature": signature },
        body,
      });
      delivered = res.ok;
      if (!delivered) console.error("Webhook delivery got a non-2xx response", subscription.url, res.status);
    } catch (err) {
      console.error("Webhook delivery request failed", subscription.url, err);
    }
  }

  await db
    .update(webhookDeliveries)
    .set({ status: delivered ? "delivered" : "failed", attempts, lastAttemptAt: new Date() })
    .where(eq(webhookDeliveries.id, delivery.id));

  if (!delivered) {
    await maybeAutoDisable(subscription.id);
  }
}
