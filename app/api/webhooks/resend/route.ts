import { Resend } from "resend";
import { eq } from "drizzle-orm";
import { db } from "@/db";
import { customerCommunications } from "@/db/schema";

function mapResendStatus(type: string): "delivered" | "bounced" | null {
  if (type === "email.delivered") return "delivered";
  if (type === "email.bounced") return "bounced";
  return null;
}

/** Throws unless `body` carries a valid, recent signature made with `secret`. */
function verifySignature(request: Request, body: string, secret: string): void {
  // Verification is local and never uses the API key; the SDK's constructor
  // just refuses to run without one.
  new Resend(process.env.RESEND_API_KEY || "unused").webhooks.verify({
    payload: body,
    headers: {
      id: request.headers.get("svix-id") ?? "",
      timestamp: request.headers.get("svix-timestamp") ?? "",
      signature: request.headers.get("svix-signature") ?? "",
    },
    webhookSecret: secret,
  });
}

// Inbound provider webhook: no AppSession exists for this request at all, so
// matching is solely by providerMessageId (unique in the database) - never
// filtered by organizationId, unlike every lib/data function. Resolves 200 for
// anything there is nothing to do about - an unrecognized event type, an id that
// matches no row, an unparseable body - since Resend retries on non-2xx.
//
// When RESEND_WEBHOOK_SECRET is set, an unsigned or wrongly signed request gets
// a 401. Without it, requests are accepted unverified.
export async function POST(request: Request): Promise<Response> {
  const body = await request.text();

  const secret = process.env.RESEND_WEBHOOK_SECRET;
  if (secret) {
    try {
      verifySignature(request, body, secret);
    } catch {
      return new Response(null, { status: 401 });
    }
  }

  let payload: { type?: unknown; data?: { email_id?: unknown } | null } | null;
  try {
    payload = JSON.parse(body);
  } catch {
    return new Response(null, { status: 200 });
  }

  const type = payload?.type;
  const emailId = payload?.data?.email_id;
  const status = typeof type === "string" ? mapResendStatus(type) : null;

  if (status && typeof emailId === "string") {
    await db
      .update(customerCommunications)
      .set({ status })
      .where(eq(customerCommunications.providerMessageId, emailId));
  }

  return new Response(null, { status: 200 });
}
