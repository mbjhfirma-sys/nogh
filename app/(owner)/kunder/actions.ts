"use server";

import { revalidatePath } from "next/cache";
import { requireOwnerSession } from "@/lib/data/session";
import { createCustomer, createCustomerAddress } from "@/lib/data/customers";
import { lookupCvr, type CvrLookupResult } from "@/lib/cvr-lookup";
import { notifyChange } from "@/lib/realtime";
import { parseCreateCustomerInput } from "./validation";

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
