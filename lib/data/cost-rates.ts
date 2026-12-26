import { and, desc, eq, lte } from "drizzle-orm";
import { db } from "@/db";
import { userCostRates, users } from "@/db/schema";
import type { AppSession } from "./session";
import { copenhagenDateString } from "@/lib/time";

function requireOwner(session: AppSession) {
  if (session.user.role !== "owner") {
    throw new Error("Not authorized");
  }
}

async function requireUserInOrganization(userId: number, organizationId: number): Promise<void> {
  const [user] = await db
    .select({ id: users.id })
    .from(users)
    .where(and(eq(users.id, userId), eq(users.organizationId, organizationId)))
    .limit(1);
  if (!user) throw new Error("Not authorized");
}

export type UserCostRate = { hourlyCostRate: number; overheadPercent: number; effectiveFrom: string };

/** Always inserts a new row - never updates an existing one, per the
 * spec's append-only history (see db/schema.ts's userCostRates comment). */
export async function setUserCostRate(
  session: AppSession,
  userId: number,
  input: { hourlyCostRate: number; overheadPercent: number; effectiveFrom: string }
): Promise<void> {
  requireOwner(session);
  await requireUserInOrganization(userId, session.user.organizationId);
  await db.insert(userCostRates).values({
    userId,
    hourlyCostRate: input.hourlyCostRate,
    overheadPercent: input.overheadPercent,
    effectiveFrom: input.effectiveFrom,
  });
}

/**
 * The row with the latest effectiveFrom that is <= today - never the most
 * recently *inserted* row, so a correction entered out of chronological
 * order can't corrupt "the current rate" (Review Focus).
 */
export async function getCurrentUserCostRate(session: AppSession, userId: number): Promise<UserCostRate | null> {
  requireOwner(session);
  await requireUserInOrganization(userId, session.user.organizationId);

  const today = copenhagenDateString(new Date());
  const [row] = await db
    .select({ hourlyCostRate: userCostRates.hourlyCostRate, overheadPercent: userCostRates.overheadPercent, effectiveFrom: userCostRates.effectiveFrom })
    .from(userCostRates)
    .where(and(eq(userCostRates.userId, userId), lte(userCostRates.effectiveFrom, today)))
    .orderBy(desc(userCostRates.effectiveFrom), desc(userCostRates.id))
    .limit(1);
  return row ?? null;
}
