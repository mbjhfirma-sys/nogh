import { randomBytes } from "node:crypto";
import { and, eq } from "drizzle-orm";
import { db } from "@/db";
import { organizations, users } from "@/db/schema";
import { hashPassword, verifyPassword } from "@/lib/password";
import { normalizeUsername, isValidUsername, normalizeEmail } from "@/lib/username";
import type { AppSession } from "./session";

function requireOwner(session: AppSession) {
  if (session.user.role !== "owner") {
    throw new Error("Not authorized");
  }
}

export async function getCompanySettings(session: AppSession) {
  requireOwner(session);
  const [settings] = await db.select().from(organizations).where(eq(organizations.id, session.user.organizationId)).limit(1);
  return settings ?? null;
}

export async function updateCompanySettings(
  session: AppSession,
  data: { name: string; cvr?: string; address?: string; logoUrl?: string; weeklyHoursTarget?: number }
) {
  requireOwner(session);
  const [updated] = await db
    .update(organizations)
    .set(data)
    .where(eq(organizations.id, session.user.organizationId))
    .returning();
  return updated;
}

/**
 * The weekly-hours target used for capacity/overtime views in Kalender and
 * Medarbejdere, and for a carpenter's own progress-toward-target on Hjem.
 * No requireOwner: it's a shared, non-sensitive company constant, not
 * per-user data - a carpenter can read it, same as their own profile
 * (getOwnProfile below). Only changing it (updateWeeklyHoursTarget) stays
 * owner-only.
 */
export async function getWeeklyHoursTarget(session: AppSession): Promise<number> {
  const [settings] = await db
    .select({ weeklyHoursTarget: organizations.weeklyHoursTarget })
    .from(organizations)
    .where(eq(organizations.id, session.user.organizationId))
    .limit(1);
  // 37 = the real work week (Mon-Thu 07:00-15:00 + Fri 07:00-12:00), not a round-number guess.
  return settings?.weeklyHoursTarget ?? 37;
}

export async function updateWeeklyHoursTarget(session: AppSession, weeklyHoursTarget: number) {
  requireOwner(session);
  const [updated] = await db
    .update(organizations)
    .set({ weeklyHoursTarget })
    .where(eq(organizations.id, session.user.organizationId))
    .returning();
  return updated;
}

/**
 * Kroner paid per potential-bonus hour on the time-target feature (see
 * lib/time-balance.ts computeBonusAmount). Same shape as getWeeklyHoursTarget:
 * a shared, non-sensitive company constant a carpenter can read (they need
 * it to see their own potential bonus in kroner), owner-only to change.
 */
export async function getBonusRatePerHour(session: AppSession): Promise<number> {
  const [settings] = await db
    .select({ bonusRatePerHour: organizations.bonusRatePerHour })
    .from(organizations)
    .where(eq(organizations.id, session.user.organizationId))
    .limit(1);
  return settings?.bonusRatePerHour ?? 25;
}

export async function updateBonusRatePerHour(session: AppSession, bonusRatePerHour: number) {
  requireOwner(session);
  const [updated] = await db
    .update(organizations)
    .set({ bonusRatePerHour })
    .where(eq(organizations.id, session.user.organizationId))
    .returning();
  return updated;
}

/**
 * The organization's display name and logo, read by every post-login
 * surface (owner sidebar, carpenter sidebar, welcome dialog). No
 * requireOwner: same reasoning as getWeeklyHoursTarget above - shared,
 * non-sensitive data every role in the organization sees on screen.
 */
export async function getOrganizationBranding(
  session: AppSession
): Promise<{ name: string; logoUrl: string | null }> {
  const [org] = await db
    .select({ name: organizations.name, logoUrl: organizations.logoUrl })
    .from(organizations)
    .where(eq(organizations.id, session.user.organizationId))
    .limit(1);
  return org ?? { name: "Simpledesk", logoUrl: null };
}

/**
 * Customer-facing billing rates for lib/data/invoices.ts's
 * generateInvoiceFromProject - both null until the owner sets them here.
 * Unlike getWeeklyHoursTarget/getBonusRatePerHour, owner-only on the read
 * side too: a customer's billing rate isn't shared, non-sensitive company
 * data a carpenter needs to see.
 */
export async function getBillingRates(
  session: AppSession
): Promise<{ defaultHourlyBillingRate: number | null; defaultMaterialMarkupPercent: number | null }> {
  requireOwner(session);
  const [settings] = await db
    .select({ defaultHourlyBillingRate: organizations.defaultHourlyBillingRate, defaultMaterialMarkupPercent: organizations.defaultMaterialMarkupPercent })
    .from(organizations)
    .where(eq(organizations.id, session.user.organizationId))
    .limit(1);
  return settings ?? { defaultHourlyBillingRate: null, defaultMaterialMarkupPercent: null };
}

export async function updateBillingRates(
  session: AppSession,
  data: { defaultHourlyBillingRate: number; defaultMaterialMarkupPercent: number }
) {
  requireOwner(session);
  const [updated] = await db
    .update(organizations)
    .set(data)
    .where(eq(organizations.id, session.user.organizationId))
    .returning();
  return updated;
}

export async function getOwnProfile(session: AppSession) {
  const [user] = await db
    .select({ id: users.id, name: users.name, username: users.username, email: users.email, phone: users.phone })
    .from(users)
    .where(and(eq(users.id, session.user.id), eq(users.organizationId, session.user.organizationId)))
    .limit(1);
  if (!user) throw new Error("User not found");
  return user;
}

export async function updateOwnProfile(
  session: AppSession,
  data: { name: string; email: string; phone?: string; username?: string }
) {
  const email = normalizeEmail(data.email);
  const [existingEmail] = await db.select({ id: users.id }).from(users).where(eq(users.email, email)).limit(1);
  if (existingEmail && existingEmail.id !== session.user.id) {
    throw new Error("E-mailadressen er allerede i brug");
  }

  let username: string | undefined;
  if (data.username !== undefined) {
    username = normalizeUsername(data.username);
    if (!isValidUsername(username)) {
      throw new Error("Ugyldigt brugernavn (mindst 3 tegn, kun små bogstaver, tal og understreg)");
    }
    const [existingUsername] = await db
      .select({ id: users.id })
      .from(users)
      .where(and(eq(users.username, username), eq(users.organizationId, session.user.organizationId)))
      .limit(1);
    if (existingUsername && existingUsername.id !== session.user.id) {
      throw new Error("Brugernavnet er allerede i brug");
    }
  }

  const [updated] = await db
    .update(users)
    .set({ name: data.name, email, phone: data.phone, ...(username !== undefined ? { username } : {}) })
    .where(and(eq(users.id, session.user.id), eq(users.organizationId, session.user.organizationId)))
    .returning({ id: users.id, name: users.name, username: users.username, email: users.email, phone: users.phone });
  return updated;
}

/**
 * Any authenticated user - owner or carpenter - changes their OWN password.
 * Identity comes from session.user.id (server-derived), never a caller-
 * supplied id, so this can never be used to change someone else's password.
 */

/** Any authenticated user sets their own contact phone number, shown on the Kontakter page. */
export async function updateMyPhone(session: AppSession, phone: string) {
  const [updated] = await db
    .update(users)
    .set({ phone: phone.trim() || null })
    .where(and(eq(users.id, session.user.id), eq(users.organizationId, session.user.organizationId)))
    .returning({ id: users.id, phone: users.phone });
  return updated;
}

/**
 * Opaque token for the embeddable public contact-form endpoint (Phase C) -
 * null until the owner first opens the embed-code panel. Same
 * requireOwner/shape as getWeeklyHoursTarget's sibling functions above,
 * except there is no non-owner read path: unlike those, this token is
 * effectively a credential (anyone holding it can submit inquiries), so it
 * is never exposed to a carpenter session.
 */
export async function getPublicFormKey(session: AppSession): Promise<string | null> {
  requireOwner(session);
  const [settings] = await db
    .select({ publicFormKey: organizations.publicFormKey })
    .from(organizations)
    .where(eq(organizations.id, session.user.organizationId))
    .limit(1);
  return settings?.publicFormKey ?? null;
}

export async function regeneratePublicFormKey(session: AppSession): Promise<string> {
  requireOwner(session);
  const publicFormKey = randomBytes(32).toString("base64url");
  await db
    .update(organizations)
    .set({ publicFormKey })
    .where(eq(organizations.id, session.user.organizationId));
  return publicFormKey;
}

export async function updatePassword(
  session: AppSession,
  currentPassword: string,
  newPassword: string
) {
  const [user] = await db
    .select()
    .from(users)
    .where(and(eq(users.id, session.user.id), eq(users.organizationId, session.user.organizationId)))
    .limit(1);
  if (!user) throw new Error("User not found");

  const valid = await verifyPassword(currentPassword, user.passwordHash);
  if (!valid) throw new Error("Forkert nuværende adgangskode");

  const passwordHash = await hashPassword(newPassword);
  await db.update(users).set({ passwordHash }).where(eq(users.id, user.id));
}
