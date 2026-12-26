"use server";

import { put } from "@vercel/blob";
import { revalidatePath } from "next/cache";
import { requireOwnerSession } from "@/lib/data/session";
import {
  processUploadedInvoice,
  updateSupplierInvoiceFields,
  approveSupplierInvoice,
  rejectSupplierInvoice,
  getSupplierInvoice,
} from "@/lib/data/supplier-invoices";
import { notifyChange } from "@/lib/realtime";

export type InvoiceActionResult = { error?: string };

export type GetSupplierInvoiceResult = { invoice?: Awaited<ReturnType<typeof getSupplierInvoice>>; error?: string };

export async function getSupplierInvoiceAction(id: number): Promise<GetSupplierInvoiceResult> {
  const session = await requireOwnerSession();
  try {
    const invoice = await getSupplierInvoice(session, id);
    return { invoice };
  } catch (err) {
    return { error: err instanceof Error ? err.message : "Kunne ikke hente fakturaen" };
  }
}

export async function uploadSupplierInvoiceAction(formData: FormData): Promise<InvoiceActionResult> {
  const file = formData.get("file");
  if (!(file instanceof File) || file.size === 0) {
    return { error: "Vælg en PDF-fil" };
  }

  const session = await requireOwnerSession();
  try {
    const blob = await put(`supplier-invoices/${Date.now()}-${file.name}`, file, { access: "public" });
    const pdfBase64 = Buffer.from(await file.arrayBuffer()).toString("base64");
    await processUploadedInvoice(session, { blobUrl: blob.url, filename: file.name, pdfBase64 });
  } catch (err) {
    return { error: err instanceof Error ? err.message : "Kunne ikke behandle fakturaen" };
  }
  revalidatePath("/materialer");
  notifyChange();
  return {};
}

export async function updateSupplierInvoiceFieldsAction(
  id: number,
  data: Parameters<typeof updateSupplierInvoiceFields>[2]
): Promise<InvoiceActionResult> {
  const session = await requireOwnerSession();
  try {
    await updateSupplierInvoiceFields(session, id, data);
  } catch (err) {
    return { error: err instanceof Error ? err.message : "Kunne ikke opdatere fakturaen" };
  }
  revalidatePath("/materialer");
  notifyChange();
  return {};
}

export async function approveSupplierInvoiceAction(id: number): Promise<InvoiceActionResult> {
  const session = await requireOwnerSession();
  try {
    await approveSupplierInvoice(session, id);
  } catch (err) {
    return { error: err instanceof Error ? err.message : "Kunne ikke godkende fakturaen" };
  }
  revalidatePath("/materialer");
  notifyChange();
  return {};
}

export async function rejectSupplierInvoiceAction(id: number): Promise<InvoiceActionResult> {
  const session = await requireOwnerSession();
  try {
    await rejectSupplierInvoice(session, id);
  } catch (err) {
    return { error: err instanceof Error ? err.message : "Kunne ikke afvise fakturaen" };
  }
  revalidatePath("/materialer");
  notifyChange();
  return {};
}

export type BatchApproveSupplierInvoicesResult = { approved: number; failures: { id: number; reason: string }[] };

/** Collects per-id failures rather than aborting the batch on the first error - same shape as bulkImportCatalogItems. */
export async function batchApproveSupplierInvoicesAction(ids: number[]): Promise<BatchApproveSupplierInvoicesResult> {
  const session = await requireOwnerSession();
  let approved = 0;
  const failures: { id: number; reason: string }[] = [];

  for (const id of ids) {
    try {
      await approveSupplierInvoice(session, id);
      approved++;
    } catch (err) {
      failures.push({ id, reason: err instanceof Error ? err.message : "Ukendt fejl" });
    }
  }

  revalidatePath("/materialer");
  notifyChange();
  return { approved, failures };
}
