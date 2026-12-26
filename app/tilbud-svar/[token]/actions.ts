"use server";

import { headers } from "next/headers";
import { revalidatePath } from "next/cache";
import { acceptQuoteByToken, rejectQuoteByToken, QUOTE_RESPONSE_INVALID, type Quote } from "@/lib/data/quotes";
import { notifyChange } from "@/lib/realtime";

// No session on this path at all - the opaque token in the URL is the sole
// authorization boundary (see getQuoteByToken's own doc comment in
// lib/data/quotes.ts). The caller's IP is an audit-trail nicety only
// (respondedByIp), never a correctness requirement, so a missing header
// falls back to a plain string rather than throwing.
async function callerIp(): Promise<string> {
  const headerList = await headers();
  return headerList.get("x-forwarded-for") ?? "unknown";
}

// The caller is anonymous, so only the one message written for them is passed
// on; anything else (a database error, say) is logged and replaced.
function publicErrorMessage(err: unknown): string {
  if (err instanceof Error && err.message === QUOTE_RESPONSE_INVALID) return err.message;
  console.error("Public quote response failed", err);
  return "Noget gik galt. Prøv igen, eller kontakt virksomheden bag tilbuddet.";
}

export type AcceptQuoteActionResult = {
  data?: { quote: Quote; project: { id: number } };
  error?: string;
};

export async function acceptQuoteAction(token: string, name: string): Promise<AcceptQuoteActionResult> {
  try {
    const ip = await callerIp();
    const result = await acceptQuoteByToken(token, name, ip);
    revalidatePath(`/tilbud-svar/${token}`);
    notifyChange();
    return { data: result };
  } catch (err) {
    return { error: publicErrorMessage(err) };
  }
}

export type RejectQuoteActionResult = { data?: Quote; error?: string };

export async function rejectQuoteAction(
  token: string,
  name: string,
  reason?: string
): Promise<RejectQuoteActionResult> {
  try {
    const ip = await callerIp();
    const quote = await rejectQuoteByToken(token, name, ip, reason);
    revalidatePath(`/tilbud-svar/${token}`);
    notifyChange();
    return { data: quote };
  } catch (err) {
    return { error: publicErrorMessage(err) };
  }
}
