import { eq } from "drizzle-orm";
import { db } from "@/db";
import { customerCommunications } from "@/db/schema";

type GatewayApiDeliveryReport = { id: string | number; status: string };

const FAILED_STATUSES = new Set(["FAILED", "UNDELIVERED", "EXPIRED", "REJECTED"]);

function mapGatewayApiStatus(status: string): "delivered" | "failed" | null {
  const normalized = status.toUpperCase();
  if (normalized === "DELIVERED") return "delivered";
  if (FAILED_STATUSES.has(normalized)) return "failed";
  return null;
}

// Inbound provider webhook: no AppSession exists for this request at all, so
// matching is solely by providerMessageId (unique by construction) - never
// filtered by organizationId, unlike every lib/data function. Always resolves
// 200, including for an unrecognized status or an id that matches no row,
// since GatewayAPI retries on non-2xx and there is never a 4xx/5xx worth
// sending for "nothing to do".
//
// GatewayAPI's own delivery-report payload shape wasn't confirmable from
// public docs (lowest-confidence part of this plan) - parsed defensively as
// either a single report or an array of them, and `id` as either a string or
// a JSON number (coerced to a string to match the text providerMessageId
// column).
export async function POST(request: Request): Promise<Response> {
  const payload = (await request.json()) as GatewayApiDeliveryReport | GatewayApiDeliveryReport[];
  const reports = Array.isArray(payload) ? payload : [payload];

  for (const report of reports) {
    const status = mapGatewayApiStatus(report.status);
    if (status) {
      await db
        .update(customerCommunications)
        .set({ status })
        .where(eq(customerCommunications.providerMessageId, String(report.id)));
    }
  }

  return new Response(null, { status: 200 });
}
