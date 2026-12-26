"use server";

import { requireOwnerSession } from "@/lib/data/session";
import { draftQuoteLineItems, QuoteDraftError, type DraftedLineItem } from "@/lib/ai/quote-draft";

export type DraftQuoteLineItemsResult = { ok: true; lineItems: DraftedLineItem[] } | { ok: false; error: string };

export async function draftQuoteLineItemsAction(jobDescription: string): Promise<DraftQuoteLineItemsResult> {
  const session = await requireOwnerSession();
  try {
    const lineItems = await draftQuoteLineItems(session.user.organizationId, jobDescription);
    return { ok: true, lineItems };
  } catch (err) {
    const error = err instanceof QuoteDraftError ? err.message : "Tilbuddet kunne ikke genereres automatisk";
    return { ok: false, error };
  }
}
