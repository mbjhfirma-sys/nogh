import { eq } from "drizzle-orm";
import { db } from "@/db";
import { organizations, customerInquiries } from "@/db/schema";
import { isRateLimited, registerSubmission } from "@/lib/public-inquiry-rate-limit";

// The widget (public/inquiry-widget.js) runs on the carpentry firm's own
// website - a different origin than this app - so without these headers the
// browser blocks the fetch before this route's own anti-enumeration
// behavior even matters. "*" is safe here: the endpoint takes no cookies and
// is keyed solely by the opaque formKey in the URL, not by browser credentials.
const CORS_HEADERS = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Methods": "POST, OPTIONS",
  "Access-Control-Allow-Headers": "Content-Type",
};

export async function OPTIONS(): Promise<Response> {
  return new Response(null, { status: 204, headers: CORS_HEADERS });
}

const OK_RESPONSE = Response.json({ ok: true }, { status: 200, headers: CORS_HEADERS });

/**
 * Public, session-less embeddable contact-form endpoint. No AppSession exists
 * for this request, so writes go directly against customerInquiries scoped to
 * the organizationId resolved from the formKey - mirroring createInquiry's own
 * field list rather than calling it (createInquiry requires an AppSession this
 * route doesn't have).
 *
 * Anti-enumeration: every branch that doesn't end in a real write - an unknown
 * formKey, a tripped honeypot, a rate-limited IP - still returns the identical
 * {ok:true} body at 200, so a caller probing for valid keys or testing the
 * honeypot/rate-limit can't distinguish any of them from a real success.
 */
export async function POST(
  request: Request,
  { params }: { params: Promise<{ formKey: string }> }
): Promise<Response> {
  const { formKey } = await params;
  const ip = request.headers.get("x-forwarded-for") ?? "unknown";

  if (isRateLimited(ip)) {
    return OK_RESPONSE.clone();
  }
  registerSubmission(ip);

  let body: unknown;
  try {
    body = await request.json();
  } catch {
    return OK_RESPONSE.clone();
  }
  if (typeof body !== "object" || body === null) return OK_RESPONSE.clone();

  const { subject, contactName, contactEmail, contactPhone, description, website } = body as Record<string, unknown>;

  // Honeypot: a real visitor never fills this hidden field in; a bot's
  // autofill does. Registered against the rate limit above like any other
  // submission, so probing it doesn't dodge the throttle.
  if (typeof website === "string" && website.trim() !== "") {
    return OK_RESPONSE.clone();
  }

  if (typeof subject !== "string" || subject.trim() === "") {
    return OK_RESPONSE.clone();
  }

  const [org] = await db
    .select({ id: organizations.id })
    .from(organizations)
    .where(eq(organizations.publicFormKey, formKey))
    .limit(1);
  if (!org) return OK_RESPONSE.clone();

  await db.insert(customerInquiries).values({
    organizationId: org.id,
    subject: subject.trim(),
    contactName: typeof contactName === "string" ? contactName : undefined,
    contactEmail: typeof contactEmail === "string" ? contactEmail : undefined,
    contactPhone: typeof contactPhone === "string" ? contactPhone : undefined,
    description: typeof description === "string" ? description : undefined,
  });

  return OK_RESPONSE.clone();
}
