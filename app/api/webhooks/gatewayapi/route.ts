import { createHmac, timingSafeEqual } from "node:crypto";
import { eq } from "drizzle-orm";
import { db } from "@/db";
import { customerCommunications } from "@/db/schema";

const FAILED_STATUSES = new Set(["FAILED", "UNDELIVERABLE", "EXPIRED", "REJECTED", "SKIPPED"]);

// GatewayAPI's documented states (https://gatewayapi.com/docs/states/). SKIPPED
// is final and means the network deliberately dropped the message, so it counts
// as failed. ACCEPTED is also final, but only says the operator took the message
// on the recipient's behalf - neither a confirmed delivery nor a failure - so it
// leaves the row at "sent", as do the intermediate ENROUTE/SCHEDULED/BUFFERED
// and UNKNOWN.
function mapGatewayApiStatus(status: string): "delivered" | "failed" | null {
  const normalized = status.toUpperCase();
  if (normalized === "DELIVERED") return "delivered";
  if (FAILED_STATUSES.has(normalized)) return "failed";
  return null;
}

/**
 * Verifies the HS256 JWT GatewayAPI sends in X-Gwapi-Signature when an
 * authentication token is set on the webhook, and returns its claims, or null
 * when the signature doesn't check out. The claims are themselves a copy of the
 * delivery report, and are the only part the signature covers.
 */
function verifySignedReport(token: string | null, secret: string): unknown {
  const [header, claims, signature, ...rest] = (token ?? "").split(".");
  if (!header || !claims || !signature || rest.length > 0) return null;

  const expected = createHmac("sha256", secret).update(`${header}.${claims}`).digest();
  const actual = Buffer.from(signature, "base64url");
  if (actual.length !== expected.length || !timingSafeEqual(actual, expected)) return null;

  try {
    return JSON.parse(Buffer.from(claims, "base64url").toString("utf8"));
  } catch {
    return null;
  }
}

// Inbound provider webhook: no AppSession exists for this request at all, so
// matching is solely by providerMessageId (unique in the database) - never
// filtered by organizationId, unlike every lib/data function. Resolves 200 for
// anything there is nothing to do about - an unrecognized status, an id that
// matches no row, an unparseable body - since GatewayAPI retries on non-2xx.
//
// When GATEWAYAPI_WEBHOOK_SECRET is set (to the webhook's authentication token),
// an unsigned or wrongly signed request gets a 401, and the report is read from
// the signed claims rather than the body, which the signature says nothing about.
// Without it, requests are accepted unverified.
//
// The body is parsed defensively as either a single report or an array of them,
// and `id` as either a string or a JSON number (coerced to a string to match the
// text providerMessageId column). A malformed entry is skipped on its own.
export async function POST(request: Request): Promise<Response> {
  const secret = process.env.GATEWAYAPI_WEBHOOK_SECRET;
  let payload: unknown;
  if (secret) {
    payload = verifySignedReport(request.headers.get("X-Gwapi-Signature"), secret);
    if (payload === null) return new Response(null, { status: 401 });
  } else {
    try {
      payload = await request.json();
    } catch {
      return new Response(null, { status: 200 });
    }
  }

  const reports: unknown[] = Array.isArray(payload) ? payload : [payload];
  for (const report of reports) {
    if (typeof report !== "object" || report === null) continue;
    const { id, status: rawStatus } = report as { id?: unknown; status?: unknown };
    if ((typeof id !== "string" && typeof id !== "number") || typeof rawStatus !== "string") continue;

    const status = mapGatewayApiStatus(rawStatus);
    if (status) {
      await db
        .update(customerCommunications)
        .set({ status })
        .where(eq(customerCommunications.providerMessageId, String(id)));
    }
  }

  return new Response(null, { status: 200 });
}
