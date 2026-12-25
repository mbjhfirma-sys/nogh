import { eq } from "drizzle-orm";
import { db } from "@/db";
import { customerCommunications } from "@/db/schema";

type ResendWebhookPayload = {
  type: string;
  data: { email_id: string };
};

function mapResendStatus(type: string): "delivered" | "bounced" | null {
  if (type === "email.delivered") return "delivered";
  if (type === "email.bounced") return "bounced";
  return null;
}

// Inbound provider webhook: no AppSession exists for this request at all, so
// matching is solely by providerMessageId (unique by construction) - never
// filtered by organizationId, unlike every lib/data function. Always resolves
// 200, including for an unrecognized event type or an id that matches no row,
// since Resend retries on non-2xx and there is never a 4xx/5xx worth sending
// for "nothing to do".
export async function POST(request: Request): Promise<Response> {
  const payload = (await request.json()) as ResendWebhookPayload;
  const status = mapResendStatus(payload.type);

  if (status) {
    await db
      .update(customerCommunications)
      .set({ status })
      .where(eq(customerCommunications.providerMessageId, payload.data.email_id));
  }

  return new Response(null, { status: 200 });
}
