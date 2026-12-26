"use server";

import { revalidatePath } from "next/cache";
import { requireOwnerSession } from "@/lib/data/session";
import {
  updateCompanySettings,
  updateWeeklyHoursTarget,
  updateBonusRatePerHour,
  updateBillingRates,
  updatePassword,
  updateOwnProfile,
  regeneratePublicFormKey,
} from "@/lib/data/settings";
import { createExternalContact, deleteExternalContact } from "@/lib/data/external-contacts";
import { createRole, updateRole, deleteRole, type RoleWithGrants } from "@/lib/data/roles";
import type { PermissionKey } from "@/lib/permissions";
import { notifyChange } from "@/lib/realtime";
import {
  parseCompanySettingsInput,
  parseChangePasswordInput,
  parseWorkHoursInput,
  parseBonusRateInput,
  parseBillingRatesInput,
  parseOwnProfileInput,
  parseExternalContactInput,
} from "./validation";

export type SettingsActionResult = { error?: string };

export async function updateCompanySettingsAction(formData: FormData): Promise<SettingsActionResult> {
  const parsed = parseCompanySettingsInput(formData);
  if (!parsed.success) {
    return { error: parsed.error.issues[0]?.message ?? "Ugyldige data" };
  }

  const session = await requireOwnerSession();
  await updateCompanySettings(session, parsed.data);
  revalidatePath("/indstillinger");
  notifyChange();
  return {};
}

export async function updateWorkHoursAction(formData: FormData): Promise<SettingsActionResult> {
  const parsed = parseWorkHoursInput(formData);
  if (!parsed.success) {
    return { error: parsed.error.issues[0]?.message ?? "Ugyldige data" };
  }

  const session = await requireOwnerSession();
  await updateWeeklyHoursTarget(session, parsed.data.weeklyHoursTarget);
  revalidatePath("/indstillinger");
  revalidatePath("/kalender");
  revalidatePath("/medarbejdere");
  notifyChange();
  return {};
}

export async function updateBonusRateAction(formData: FormData): Promise<SettingsActionResult> {
  const parsed = parseBonusRateInput(formData);
  if (!parsed.success) {
    return { error: parsed.error.issues[0]?.message ?? "Ugyldige data" };
  }

  const session = await requireOwnerSession();
  await updateBonusRatePerHour(session, parsed.data.bonusRatePerHour);
  revalidatePath("/indstillinger");
  // A company-wide rate, not per-project, so revalidate the whole dynamic
  // segment rather than one specific project id.
  revalidatePath("/projekter/[id]", "layout");
  revalidatePath("/mine-projekter/[id]", "layout");
  revalidatePath("/hjem");
  notifyChange();
  return {};
}

export async function updateBillingRatesAction(formData: FormData): Promise<SettingsActionResult> {
  const parsed = parseBillingRatesInput(formData);
  if (!parsed.success) {
    return { error: parsed.error.issues[0]?.message ?? "Ugyldige data" };
  }

  const session = await requireOwnerSession();
  await updateBillingRates(session, parsed.data);
  revalidatePath("/indstillinger");
  notifyChange();
  return {};
}

export async function updateOwnProfileAction(formData: FormData): Promise<SettingsActionResult> {
  const parsed = parseOwnProfileInput(formData);
  if (!parsed.success) {
    return { error: parsed.error.issues[0]?.message ?? "Ugyldige data" };
  }

  const session = await requireOwnerSession();
  try {
    await updateOwnProfile(session, parsed.data);
  } catch (err) {
    return { error: err instanceof Error ? err.message : "Kunne ikke opdatere profil" };
  }
  revalidatePath("/indstillinger");
  return {};
}

export async function updatePasswordAction(formData: FormData): Promise<SettingsActionResult> {
  const parsed = parseChangePasswordInput(formData);
  if (!parsed.success) {
    return { error: parsed.error.issues[0]?.message ?? "Ugyldige data" };
  }

  const session = await requireOwnerSession();
  try {
    await updatePassword(session, parsed.data.currentPassword, parsed.data.newPassword);
  } catch (err) {
    return { error: err instanceof Error ? err.message : "Kunne ikke skifte adgangskode" };
  }
  return {};
}

export async function createExternalContactAction(formData: FormData): Promise<SettingsActionResult> {
  const parsed = parseExternalContactInput(formData);
  if (!parsed.success) {
    return { error: parsed.error.issues[0]?.message ?? "Ugyldige data" };
  }

  const session = await requireOwnerSession();
  try {
    await createExternalContact(session, parsed.data);
  } catch (err) {
    return { error: err instanceof Error ? err.message : "Kunne ikke oprette kontakt" };
  }
  revalidatePath("/indstillinger");
  revalidatePath("/mine-kontakter");
  notifyChange();
  return {};
}

export async function deleteExternalContactAction(id: number): Promise<SettingsActionResult> {
  const session = await requireOwnerSession();
  try {
    await deleteExternalContact(session, id);
  } catch (err) {
    return { error: err instanceof Error ? err.message : "Kunne ikke slette kontakt" };
  }
  revalidatePath("/indstillinger");
  revalidatePath("/mine-kontakter");
  notifyChange();
  return {};
}

export type RoleGrantInput = { key: PermissionKey; scope?: "all" | "own" };
export type RoleActionResult = { error?: string; role?: RoleWithGrants };

export async function createRoleAction(input: { name: string; grants: RoleGrantInput[] }): Promise<RoleActionResult> {
  const session = await requireOwnerSession();
  try {
    const role = await createRole(session, input);
    revalidatePath("/indstillinger");
    return { role: { ...role, grants: input.grants.map((g) => ({ key: g.key, scope: g.scope ?? null })) } };
  } catch (err) {
    return { error: err instanceof Error ? err.message : "Kunne ikke oprette rolle" };
  }
}

export async function updateRoleAction(
  roleId: number,
  input: { name?: string; grants?: RoleGrantInput[] }
): Promise<RoleActionResult> {
  const session = await requireOwnerSession();
  try {
    const role = await updateRole(session, roleId, input);
    revalidatePath("/indstillinger");
    return { role };
  } catch (err) {
    return { error: err instanceof Error ? err.message : "Kunne ikke opdatere rolle" };
  }
}

export async function deleteRoleAction(roleId: number): Promise<SettingsActionResult> {
  const session = await requireOwnerSession();
  try {
    await deleteRole(session, roleId);
  } catch (err) {
    return { error: err instanceof Error ? err.message : "Kunne ikke slette rolle" };
  }
  revalidatePath("/indstillinger");
  revalidatePath("/medarbejdere");
  return {};
}

export type RegeneratePublicFormKeyResult = { key?: string; error?: string };

export async function regeneratePublicFormKeyAction(): Promise<RegeneratePublicFormKeyResult> {
  const session = await requireOwnerSession();
  try {
    const key = await regeneratePublicFormKey(session);
    revalidatePath("/indstillinger");
    return { key };
  } catch (err) {
    return { error: err instanceof Error ? err.message : "Kunne ikke generere ny nøgle" };
  }
}
