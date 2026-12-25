"use server";

import { headers } from "next/headers";
import { revalidatePath } from "next/cache";
import { acceptQuoteByToken, rejectQuoteByToken, type Quote } from "@/lib/data/quotes";

// No session on this path at all - the opaque token in the URL is the sole
// authorization boundary (see getQuoteByToken's own doc comment in
// lib/data/quotes.ts). The caller's IP is an audit-trail nicety only
// (respondedByIp), never a correctness requirement, so a missing header
// falls back to a plain string rather than throwing.
async function callerIp(): Promise<string> {
  const headerList = await headers();
  return headerList.get("x-forwarded-for") ?? "unknown";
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
    return { data: result };
  } catch (err) {
    return { error: err instanceof Error ? err.message : "Kunne ikke acceptere tilbuddet" };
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
    return { data: quote };
  } catch (err) {
    return { error: err instanceof Error ? err.message : "Kunne ikke afvise tilbuddet" };
  }
}
