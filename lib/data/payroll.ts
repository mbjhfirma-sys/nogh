import { and, desc, eq, gte, inArray, isNotNull, lt, lte, sql } from "drizzle-orm";
import { db } from "@/db";
import { organizations, timeEntries, users, userCostRates, payrollExports, payrollExportEntries } from "@/db/schema";
import type { AppSession } from "./session";
import { copenhagenDateTimeToUTC } from "@/lib/time";
import { addDays, getMondayOf } from "@/lib/calendar-week";
import { computeNormalOvertimeSplit } from "@/lib/payroll-split";
import { isValidPeriod } from "@/lib/payroll-period";

function requireOwner(session: AppSession) {
  if (session.user.role !== "owner") {
    throw new Error("Not authorized");
  }
}

/**
 * Loads every userCostRates row at-or-before periodStart for the given
 * users in one query and returns a Map of the winner per user - the row
 * with the latest effectiveFrom that is <= periodStart, never the most
 * recently *inserted* row - same shape as lib/data/cost-rates.ts's
 * getCurrentUserCostRate, but resolved as of the period's start date, not
 * "now". Every user in the report shares the same periodStart, so (unlike
 * lib/data/invoices.ts's costRateResolverForUsers, which resolves a
 * different date per entry) one lte-filtered query already returns only
 * eligible rows - picking the best per user just needs an ORDER BY plus
 * "first row kept per userId" in JS.
 */
async function costRatesForUsersAt(userIds: number[], dateString: string): Promise<Map<number, { hourlyCostRate: number; overheadPercent: number }>> {
  const rows = userIds.length > 0
    ? await db
        .select({ userId: userCostRates.userId, hourlyCostRate: userCostRates.hourlyCostRate, overheadPercent: userCostRates.overheadPercent })
        .from(userCostRates)
        .where(and(inArray(userCostRates.userId, userIds), lte(userCostRates.effectiveFrom, dateString)))
        .orderBy(desc(userCostRates.effectiveFrom), desc(userCostRates.id))
    : [];
  const byUser = new Map<number, { hourlyCostRate: number; overheadPercent: number }>();
  for (const row of rows) {
    if (!byUser.has(row.userId)) {
      byUser.set(row.userId, { hourlyCostRate: row.hourlyCostRate, overheadPercent: row.overheadPercent });
    }
  }
  return byUser;
}

/**
 * Shared by getPayrollReport and markPeriodAsPaid - both need the same
 * org/type/approval/date-range filtered set of time entries, and must stay
 * in lockstep: a markPeriodAsPaid call that priced a different set of
 * entries than getPayrollReport's alreadyPaid check looks at would silently
 * desync the two.
 */
async function getApprovedWorkEntriesInRange(organizationId: number, periodStart: string, periodEnd: string) {
  const start = copenhagenDateTimeToUTC(periodStart, "00:00");
  const end = copenhagenDateTimeToUTC(addDays(periodEnd, 1), "00:00");

  return db
    .select({
      entryId: timeEntries.id,
      userId: timeEntries.userId,
      userName: users.name,
      startedAt: timeEntries.startedAt,
      endedAt: timeEntries.endedAt,
    })
    .from(timeEntries)
    .innerJoin(users, eq(timeEntries.userId, users.id))
    .where(
      and(
        eq(timeEntries.organizationId, organizationId),
        eq(timeEntries.type, "work"),
        eq(timeEntries.approvalStatus, "approved"),
        isNotNull(timeEntries.endedAt),
        gte(timeEntries.startedAt, start),
        lt(timeEntries.startedAt, end)
      )
    );
}

export type PayrollReportRow = {
  userId: number;
  name: string;
  weeks: { weekStart: string; normalMinutes: number; overtimeMinutes: number }[];
  totalNormalMinutes: number;
  totalOvertimeMinutes: number;
  // null (always all three together) when no userCostRates row exists at
  // periodStart - distinct from a genuine zero rate, which must never be
  // silently reported as if it were a real cost.
  hourlyCostRate: number | null;
  overheadPercent: number | null;
  totalCost: number | null;
  alreadyPaid: boolean;
  // true when some but not all of this person's in-range entries already
  // have a payrollExportEntries row - alreadyPaid and partiallyPaid are
  // never both true.
  partiallyPaid: boolean;
};

/**
 * Starts from every approved, type:"work" time entry in the org that falls
 * in range - never from an iterated list of active users - so a carpenter
 * with no in-range entries is simply absent from the result with no
 * special-case code, whether archived or not, and an archived carpenter
 * with real in-range entries still appears correctly.
 */
export async function getPayrollReport(session: AppSession, periodStart: string, periodEnd: string): Promise<PayrollReportRow[]> {
  requireOwner(session);

  const [org] = await db
    .select({ weeklyHoursTarget: organizations.weeklyHoursTarget })
    .from(organizations)
    .where(eq(organizations.id, session.user.organizationId))
    .limit(1);
  if (!org) throw new Error("Organization not found");
  const weeklyTargetMinutes = org.weeklyHoursTarget * 60;

  const rows = await getApprovedWorkEntriesInRange(session.user.organizationId, periodStart, periodEnd);

  if (rows.length === 0) return [];

  const paidRows = await db
    .select({ timeEntryId: payrollExportEntries.timeEntryId })
    .from(payrollExportEntries)
    .where(
      inArray(
        payrollExportEntries.timeEntryId,
        rows.map((r) => r.entryId)
      )
    );
  const paidEntryIds = new Set(paidRows.map((p) => p.timeEntryId));

  const byUser = new Map<number, { name: string; weekMinutes: Map<string, number>; entryIds: number[] }>();
  for (const row of rows) {
    let user = byUser.get(row.userId);
    if (!user) {
      user = { name: row.userName, weekMinutes: new Map(), entryIds: [] };
      byUser.set(row.userId, user);
    }
    const weekStart = getMondayOf(row.startedAt);
    const minutes = (row.endedAt!.getTime() - row.startedAt.getTime()) / 60000;
    user.weekMinutes.set(weekStart, (user.weekMinutes.get(weekStart) ?? 0) + minutes);
    user.entryIds.push(row.entryId);
  }

  const rates = await costRatesForUsersAt([...byUser.keys()], periodStart);

  const result: PayrollReportRow[] = [];
  for (const [userId, user] of byUser) {
    const weeks = computeNormalOvertimeSplit(user.weekMinutes, weeklyTargetMinutes);
    const totalNormalMinutes = weeks.reduce((sum, w) => sum + w.normalMinutes, 0);
    const totalOvertimeMinutes = weeks.reduce((sum, w) => sum + w.overtimeMinutes, 0);
    const rate = rates.get(userId) ?? null;
    const totalHours = (totalNormalMinutes + totalOvertimeMinutes) / 60;
    const totalCost = rate ? totalHours * rate.hourlyCostRate * (1 + rate.overheadPercent / 100) : null;
    const paidCount = user.entryIds.filter((id) => paidEntryIds.has(id)).length;
    const alreadyPaid = paidCount === user.entryIds.length;
    const partiallyPaid = !alreadyPaid && paidCount > 0;

    result.push({
      userId,
      name: user.name,
      weeks,
      totalNormalMinutes,
      totalOvertimeMinutes,
      hourlyCostRate: rate?.hourlyCostRate ?? null,
      overheadPercent: rate?.overheadPercent ?? null,
      totalCost,
      alreadyPaid,
      partiallyPaid,
    });
  }
  result.sort((a, b) => a.name.localeCompare(b.name, "da"));
  return result;
}

/**
 * Records one payrollExports row plus, in the same db.batch, one
 * payrollExportEntries row per currently-in-range approved work entry - the
 * same atomicity convention lib/data/quotes.ts's createQuote and
 * insertQuoteWithCopiedLineItems use for their own multi-row inserts, since
 * this driver's neon-http db has no db.transaction support. The entries row
 * needs the export row's own id, so that id is reserved up front via
 * nextval rather than read back from a separate insert, letting both inserts
 * still go out together as one atomic batch.
 *
 * A zero-entry call (nothing currently in range) still creates the export
 * row - there's nothing in the plan's spec that says to special-case it, and
 * recording "this period was marked paid, 0 entries" is simpler and no less
 * correct than silently no-op'ing. db.batch doesn't tolerate a second insert
 * with an empty values array, so that case is a plain single insert instead.
 */
export async function markPeriodAsPaid(session: AppSession, periodStart: string, periodEnd: string): Promise<void> {
  requireOwner(session);
  if (!isValidPeriod(periodStart, periodEnd)) {
    throw new Error("Ugyldig periode");
  }

  const rows = await getApprovedWorkEntriesInRange(session.user.organizationId, periodStart, periodEnd);

  const exportValues = {
    organizationId: session.user.organizationId,
    periodStart,
    periodEnd,
    exportedBy: session.user.id,
  };

  if (rows.length === 0) {
    await db.insert(payrollExports).values(exportValues);
    return;
  }

  const reserved = await db.execute<{ nextval: string }>(sql`select nextval('payroll_exports_id_seq') as nextval`);
  const id = Number(reserved.rows[0].nextval);

  await db.batch([
    db.insert(payrollExports).values({ id, ...exportValues }),
    db.insert(payrollExportEntries).values(rows.map((row) => ({ payrollExportId: id, timeEntryId: row.entryId }))),
  ]);
}
