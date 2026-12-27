"use server";

import { revalidatePath } from "next/cache";
import { requireOwnerSession } from "@/lib/data/session";
import {
  createCustomer,
  createCustomerAddress,
  updateCustomer,
  updateCustomerAddress,
  updateCustomerContact,
  createCustomerContact,
  type CustomerContact,
  type CustomerAddress,
} from "@/lib/data/customers";
import { createCustomerNote } from "@/lib/data/customer-notes";
import {
  logManualCommunication,
  sendEmailToCustomer,
  sendSmsToCustomer,
  type CustomerCommunication,
} from "@/lib/data/customer-communications";
import { lookupCvr, type CvrLookupResult } from "@/lib/cvr-lookup";
import { importCustomersFromExcel, type ImportRowResult } from "@/lib/customer-import";
import { notifyChange } from "@/lib/realtime";
import { parseCreateCustomerInput, parseUpdateCustomerInput } from "./validation";

function optionalTrimmed(value: FormDataEntryValue | null): string | undefined {
  const s = typeof value === "string" ? value.trim() : "";
  return s || undefined;
}

function optionalNumber(value: FormDataEntryValue | null): number | undefined {
  const s = typeof value === "string" ? value.trim() : "";
  if (!s) return undefined;
  const n = Number(s);
  return Number.isFinite(n) ? n : undefined;
}

export type CreateCustomerResult = { error?: string };

export async function createCustomerAction(formData: FormData): Promise<CreateCustomerResult> {
  const parsed = parseCreateCustomerInput(formData);
  if (!parsed.success) {
    return { error: parsed.error.issues[0]?.message ?? "Ugyldige data" };
  }

  const lookedUpAddress = formData.get("lookedUpAddress");
  const address = typeof lookedUpAddress === "string" ? lookedUpAddress.trim() : "";

  const session = await requireOwnerSession();
  try {
    const customer = await createCustomer(session, parsed.data);
    if (address) {
      await createCustomerAddress(session, customer.id, { address });
    }
  } catch (err) {
    return { error: err instanceof Error ? err.message : "Kunne ikke oprette kunde" };
  }
  revalidatePath("/kunder");
  notifyChange();
  return {};
}

export type LookupCvrActionResult = { data?: CvrLookupResult; error?: string };

export async function lookupCvrAction(cvr: string): Promise<LookupCvrActionResult> {
  await requireOwnerSession();
  try {
    const data = await lookupCvr(cvr);
    return { data };
  } catch (err) {
    return { error: err instanceof Error ? err.message : "CVR-opslag fejlede" };
  }
}

export async function updateCustomerAction(customerId: number, formData: FormData): Promise<CreateCustomerResult> {
  const parsed = parseUpdateCustomerInput(formData);
  if (!parsed.success) {
    return { error: parsed.error.issues[0]?.message ?? "Ugyldige data" };
  }
  const session = await requireOwnerSession();
  try {
    await updateCustomer(session, customerId, parsed.data);
  } catch (err) {
    return { error: err instanceof Error ? err.message : "Kunne ikke opdatere kunde" };
  }
  revalidatePath(`/kunder/${customerId}`);
  notifyChange();
  return {};
}

export type ContactActionResult = { error?: string };

export async function createContactAction(customerId: number, formData: FormData): Promise<ContactActionResult> {
  const name = optionalTrimmed(formData.get("name"));
  if (!name) return { error: "Navn er påkrævet" };
  const session = await requireOwnerSession();
  try {
    await createCustomerContact(session, customerId, {
      name,
      title: optionalTrimmed(formData.get("title")),
      email: optionalTrimmed(formData.get("email")),
      phone: optionalTrimmed(formData.get("phone")),
      isPrimary: formData.get("isPrimary") === "on",
    });
  } catch (err) {
    return { error: err instanceof Error ? err.message : "Kunne ikke oprette kontakt" };
  }
  revalidatePath(`/kunder/${customerId}`);
  notifyChange();
  return {};
}

// The edit forms always submit every field, so a blank one means "clear this".
export async function updateContactAction(
  customerId: number,
  contactId: number,
  formData: FormData
): Promise<ContactActionResult> {
  const name = optionalTrimmed(formData.get("name"));
  if (!name) return { error: "Navn er påkrævet" };
  const session = await requireOwnerSession();
  try {
    await updateCustomerContact(session, contactId, {
      name,
      title: optionalTrimmed(formData.get("title")) ?? null,
      email: optionalTrimmed(formData.get("email")) ?? null,
      phone: optionalTrimmed(formData.get("phone")) ?? null,
      isPrimary: formData.get("isPrimary") === "on",
    });
  } catch (err) {
    return { error: err instanceof Error ? err.message : "Kunne ikke opdatere kontakt" };
  }
  revalidatePath(`/kunder/${customerId}`);
  notifyChange();
  return {};
}

export async function createAddressAction(customerId: number, formData: FormData): Promise<ContactActionResult> {
  const address = optionalTrimmed(formData.get("address"));
  if (!address) return { error: "Adresse er påkrævet" };
  const session = await requireOwnerSession();
  try {
    await createCustomerAddress(session, customerId, {
      address,
      label: optionalTrimmed(formData.get("label")),
      isBilling: formData.get("isBilling") === "on",
      ean: optionalTrimmed(formData.get("ean")),
      latitude: optionalNumber(formData.get("latitude")),
      longitude: optionalNumber(formData.get("longitude")),
    });
  } catch (err) {
    return { error: err instanceof Error ? err.message : "Kunne ikke oprette adresse" };
  }
  revalidatePath(`/kunder/${customerId}`);
  notifyChange();
  return {};
}

export async function updateAddressAction(
  customerId: number,
  addressId: number,
  formData: FormData
): Promise<ContactActionResult> {
  const address = optionalTrimmed(formData.get("address"));
  if (!address) return { error: "Adresse er påkrævet" };
  const session = await requireOwnerSession();
  try {
    await updateCustomerAddress(session, addressId, {
      address,
      label: optionalTrimmed(formData.get("label")) ?? null,
      isBilling: formData.get("isBilling") === "on",
      ean: optionalTrimmed(formData.get("ean")) ?? null,
      latitude: optionalNumber(formData.get("latitude")) ?? null,
      longitude: optionalNumber(formData.get("longitude")) ?? null,
    });
  } catch (err) {
    return { error: err instanceof Error ? err.message : "Kunne ikke opdatere adresse" };
  }
  revalidatePath(`/kunder/${customerId}`);
  notifyChange();
  return {};
}

export async function addCustomerNoteAction(customerId: number, body: string) {
  const session = await requireOwnerSession();
  const note = await createCustomerNote(session, customerId, body);
  revalidatePath(`/kunder/${customerId}`);
  notifyChange();
  return { id: note.id, body: note.body, createdAt: note.createdAt, userName: session.user.name ?? "" };
}

export type LogCommunicationResult = { data?: CustomerCommunication; error?: string };

export async function logCommunicationAction(
  customerId: number,
  data: { subject?: string; body: string }
): Promise<LogCommunicationResult> {
  const body = data.body.trim();
  if (!body) return { error: "Besked er påkrævet" };
  const session = await requireOwnerSession();
  try {
    const created = await logManualCommunication(session, customerId, { subject: data.subject?.trim() || undefined, body });
    revalidatePath(`/kunder/${customerId}`);
    notifyChange();
    return { data: created };
  } catch (err) {
    return { error: err instanceof Error ? err.message : "Kunne ikke logge besked" };
  }
}

export type SendCommunicationResult = { data?: CustomerCommunication; error?: string };

export async function sendEmailCustomerAction(
  customerId: number,
  data: { to: string; subject: string; body: string }
): Promise<SendCommunicationResult> {
  const session = await requireOwnerSession();
  try {
    const created = await sendEmailToCustomer(session, customerId, data);
    revalidatePath(`/kunder/${customerId}`);
    notifyChange();
    return { data: created };
  } catch (err) {
    return { error: err instanceof Error ? err.message : "Kunne ikke sende e-mail" };
  }
}

export async function sendSmsCustomerAction(
  customerId: number,
  data: { to: string; body: string }
): Promise<SendCommunicationResult> {
  const session = await requireOwnerSession();
  try {
    const created = await sendSmsToCustomer(session, customerId, data);
    revalidatePath(`/kunder/${customerId}`);
    notifyChange();
    return { data: created };
  } catch (err) {
    return { error: err instanceof Error ? err.message : "Kunne ikke sende SMS" };
  }
}

export type ImportCustomersResult = { data?: ImportRowResult[]; error?: string };

export async function importCustomersAction(formData: FormData): Promise<ImportCustomersResult> {
  const file = formData.get("file");
  if (!(file instanceof File) || file.size === 0) {
    return { error: "Vælg en Excel-fil" };
  }

  const session = await requireOwnerSession();
  try {
    const buffer = await file.arrayBuffer();
    const data = await importCustomersFromExcel(session, buffer);
    revalidatePath("/kunder");
    notifyChange();
    return { data };
  } catch (err) {
    return { error: err instanceof Error ? err.message : "Kunne ikke læse Excel-filen" };
  }
}

export type { CustomerContact, CustomerAddress, CustomerCommunication };
