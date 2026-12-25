import { Resend } from "resend";

const apiKey = process.env.RESEND_API_KEY;
const from = process.env.RESEND_FROM_EMAIL;

// Only construct the client when both required env vars are present, matching
// the guard in lib/realtime.ts - without them there is nothing to send with.
const resend = apiKey && from ? new Resend(apiKey) : null;

/** `error` is a Danish message, ready to show the owner. */
export type SendResult = { ok: true; providerMessageId: string } | { ok: false; error: string };

export type EmailAttachment = { filename: string; content: Buffer; contentType?: string };

const NOT_CONFIGURED: SendResult = { ok: false, error: "E-mail-afsendelse er ikke konfigureret endnu" };
const SEND_FAILED: SendResult = { ok: false, error: "E-mailen kunne ikke sendes. Tjek adressen, og prøv igen." };

/** Sends one plain-text email via Resend - text, not HTML, because the body is
 *  whatever the owner typed: line breaks must survive and a "<" is just a "<".
 *  `attachments`, when given, are passed straight through to Resend (e.g. a
 *  generated PDF). Never throws; the result tells a missing configuration
 *  apart from a send the provider rejected. */
export async function sendEmail(
  to: string,
  subject: string,
  text: string,
  attachments?: EmailAttachment[],
): Promise<SendResult> {
  if (!resend || !from) {
    console.warn("sendEmail: RESEND_API_KEY / RESEND_FROM_EMAIL not set - email disabled");
    return NOT_CONFIGURED;
  }
  try {
    const result = await resend.emails.send({
      from,
      to,
      subject,
      text,
      ...(attachments && attachments.length > 0 ? { attachments } : {}),
    });
    if (result.error) {
      console.error("Resend send failed", result.error);
      return SEND_FAILED;
    }
    return { ok: true, providerMessageId: result.data!.id };
  } catch (err) {
    console.error("Resend send failed", err);
    return SEND_FAILED;
  }
}
