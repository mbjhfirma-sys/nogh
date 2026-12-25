import { Resend } from "resend";

const apiKey = process.env.RESEND_API_KEY;
const from = process.env.RESEND_FROM_EMAIL;

// Only construct the client when both required env vars are present, matching
// the guard in lib/realtime.ts - without them there is nothing to send with.
const resend = apiKey && from ? new Resend(apiKey) : null;

/** Sends one HTML email via Resend. Returns the provider message id on success,
 *  or null when Resend is not configured or the send fails. Never throws - a
 *  failed email must not break the action that triggered it. */
export async function sendEmail(
  to: string,
  subject: string,
  html: string,
): Promise<{ providerMessageId: string } | null> {
  if (!resend || !from) {
    console.warn("sendEmail: RESEND_API_KEY / RESEND_FROM_EMAIL not set - email disabled");
    return null;
  }
  try {
    const result = await resend.emails.send({ from, to, subject, html });
    if (result.error) {
      console.error("Resend send failed", result.error);
      return null;
    }
    return { providerMessageId: result.data!.id };
  } catch (err) {
    console.error("Resend send failed", err);
    return null;
  }
}
