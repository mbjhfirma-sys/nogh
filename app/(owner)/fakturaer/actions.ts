"use server";

import { revalidatePath } from "next/cache";
import { requireOwnerSession } from "@/lib/data/session";
import {
  generateInvoiceFromQuote,
  generateInvoiceFromProject,
  sendInvoice,
  markInvoicePaid,
  voidInvoice,
  sendInvoiceReminder,
  type Invoice,
} from "@/lib/data/invoices";
import { notifyChange } from "@/lib/realtime";

export type InvoiceActionResult = { data?: Invoice; error?: string };
export type GenerateFromProjectActionResult = {
  data?: { invoice: Invoice; skippedMaterials: string[] };
  error?: string;
};

export async function generateInvoiceFromQuoteAction(quoteId: number): Promise<InvoiceActionResult> {
  const session = await requireOwnerSession();
  try {
    const invoice = await generateInvoiceFromQuote(session, quoteId);
    revalidatePath("/fakturaer");
    revalidatePath(`/fakturaer/${invoice.id}`);
    notifyChange();
    return { data: invoice };
  } catch (err) {
    return { error: err instanceof Error ? err.message : "Kunne ikke oprette faktura" };
  }
}

export async function generateInvoiceFromProjectAction(projectId: number): Promise<GenerateFromProjectActionResult> {
  const session = await requireOwnerSession();
  try {
    const result = await generateInvoiceFromProject(session, projectId);
    revalidatePath("/fakturaer");
    revalidatePath(`/fakturaer/${result.invoice.id}`);
    notifyChange();
    return { data: result };
  } catch (err) {
    return { error: err instanceof Error ? err.message : "Kunne ikke oprette faktura" };
  }
}

export async function sendInvoiceAction(id: number): Promise<InvoiceActionResult> {
  const session = await requireOwnerSession();
  try {
    const invoice = await sendInvoice(session, id);
    revalidatePath("/fakturaer");
    revalidatePath(`/fakturaer/${id}`);
    notifyChange();
    return { data: invoice };
  } catch (err) {
    return { error: err instanceof Error ? err.message : "Kunne ikke sende faktura" };
  }
}

export async function markInvoicePaidAction(id: number): Promise<InvoiceActionResult> {
  const session = await requireOwnerSession();
  try {
    const invoice = await markInvoicePaid(session, id);
    revalidatePath("/fakturaer");
    revalidatePath(`/fakturaer/${id}`);
    notifyChange();
    return { data: invoice };
  } catch (err) {
    return { error: err instanceof Error ? err.message : "Kunne ikke markere faktura som betalt" };
  }
}

export async function voidInvoiceAction(id: number): Promise<InvoiceActionResult> {
  const session = await requireOwnerSession();
  try {
    const invoice = await voidInvoice(session, id);
    revalidatePath("/fakturaer");
    revalidatePath(`/fakturaer/${id}`);
    notifyChange();
    return { data: invoice };
  } catch (err) {
    return { error: err instanceof Error ? err.message : "Kunne ikke annullere faktura" };
  }
}

export async function sendInvoiceReminderAction(id: number): Promise<InvoiceActionResult> {
  const session = await requireOwnerSession();
  try {
    const invoice = await sendInvoiceReminder(session, id);
    revalidatePath("/fakturaer");
    revalidatePath(`/fakturaer/${id}`);
    notifyChange();
    return { data: invoice };
  } catch (err) {
    return { error: err instanceof Error ? err.message : "Kunne ikke sende påmindelse" };
  }
}
