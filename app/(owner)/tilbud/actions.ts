"use server";

import { revalidatePath } from "next/cache";
import { requireOwnerSession } from "@/lib/data/session";
import {
  createQuote,
  updateQuoteDraft,
  createNewVersion,
  duplicateQuote,
  sendQuote,
  sendQuoteFollowUp,
  listQuoteVersions,
  type Quote,
  type CreateQuoteInput,
  type UpdateQuoteDraftInput,
} from "@/lib/data/quotes";
import { notifyChange } from "@/lib/realtime";
import { createQuoteSchema, updateQuoteDraftSchema } from "./validation";

export type QuoteActionResult = { data?: Quote; error?: string };

export async function createQuoteAction(input: CreateQuoteInput): Promise<QuoteActionResult> {
  const parsed = createQuoteSchema.safeParse(input);
  if (!parsed.success) {
    return { error: parsed.error.issues[0]?.message ?? "Ugyldige data" };
  }

  const session = await requireOwnerSession();
  try {
    const quote = await createQuote(session, parsed.data);
    revalidatePath("/tilbud");
    revalidatePath(`/tilbud/${quote.id}`);
    notifyChange();
    return { data: quote };
  } catch (err) {
    return { error: err instanceof Error ? err.message : "Kunne ikke oprette tilbud" };
  }
}

export async function updateQuoteDraftAction(
  quoteId: number,
  input: UpdateQuoteDraftInput
): Promise<QuoteActionResult> {
  const parsed = updateQuoteDraftSchema.safeParse(input);
  if (!parsed.success) {
    return { error: parsed.error.issues[0]?.message ?? "Ugyldige data" };
  }

  const session = await requireOwnerSession();
  try {
    const quote = await updateQuoteDraft(session, quoteId, parsed.data);
    revalidatePath("/tilbud");
    revalidatePath(`/tilbud/${quoteId}`);
    notifyChange();
    return { data: quote };
  } catch (err) {
    return { error: err instanceof Error ? err.message : "Kunne ikke opdatere tilbud" };
  }
}

export async function createNewVersionAction(quoteId: number): Promise<QuoteActionResult> {
  const session = await requireOwnerSession();
  try {
    const quote = await createNewVersion(session, quoteId);
    revalidatePath("/tilbud");
    revalidatePath(`/tilbud/${quoteId}`);
    revalidatePath(`/tilbud/${quote.id}`);
    notifyChange();
    return { data: quote };
  } catch (err) {
    return { error: err instanceof Error ? err.message : "Kunne ikke oprette ny version" };
  }
}

export async function duplicateQuoteAction(
  quoteId: number,
  targetCustomerId: number,
  targetCustomerAddressId?: number | null
): Promise<QuoteActionResult> {
  const session = await requireOwnerSession();
  try {
    const quote = await duplicateQuote(session, quoteId, targetCustomerId, targetCustomerAddressId);
    revalidatePath("/tilbud");
    revalidatePath(`/tilbud/${quote.id}`);
    notifyChange();
    return { data: quote };
  } catch (err) {
    return { error: err instanceof Error ? err.message : "Kunne ikke kopiere tilbud" };
  }
}

export async function sendQuoteAction(quoteId: number, template?: Quote["template"]): Promise<QuoteActionResult> {
  const session = await requireOwnerSession();
  try {
    const quote = template !== undefined ? await sendQuote(session, quoteId, template) : await sendQuote(session, quoteId);
    revalidatePath("/tilbud");
    revalidatePath(`/tilbud/${quoteId}`);
    notifyChange();
    return { data: quote };
  } catch (err) {
    return { error: err instanceof Error ? err.message : "Kunne ikke sende tilbud" };
  }
}

export async function sendQuoteFollowUpAction(quoteId: number): Promise<QuoteActionResult> {
  const session = await requireOwnerSession();
  try {
    const quote = await sendQuoteFollowUp(session, quoteId);
    revalidatePath("/tilbud");
    revalidatePath(`/tilbud/${quoteId}`);
    notifyChange();
    return { data: quote };
  } catch (err) {
    return { error: err instanceof Error ? err.message : "Kunne ikke sende påmindelse" };
  }
}

// A read, unlike every other wrapper above - no revalidatePath/notifyChange.
export async function listQuoteVersionsAction(
  quoteNumber: string
): Promise<{ data?: Quote[]; error?: string }> {
  const session = await requireOwnerSession();
  try {
    const versions = await listQuoteVersions(session, quoteNumber);
    return { data: versions };
  } catch (err) {
    return { error: err instanceof Error ? err.message : "Kunne ikke hente versioner" };
  }
}
