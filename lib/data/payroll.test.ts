import { describe, it, expect, afterEach } from "vitest";
import { eq } from "drizzle-orm";
import { db } from "@/db";
import { organizations, users, timeEntries, userCostRates, payrollExports, payrollExportEntries } from "@/db/schema";
import { createTestUser, createTestProject, deleteTestUser, deleteTestProject, deleteTestPayrollExport } from "@/db/test-helpers";
import { getPayrollReport, markPeriodAsPaid } from "./payroll";
import { setUserCostRate } from "./cost-rates";
import type { AppSession } from "./session";

function ownerSession(user: { id: number; organizationId: number }): AppSession {
  return { user: { id: user.id, role: "owner", organizationId: user.organizationId } };
}
function carpenterSession(user: { id: number; organizationId: number }): AppSession {
  return { user: { id: user.id, role: "carpenter", organizationId: user.organizationId } };
}

describe("getPayrollReport", () => {
  const cleanupEntries: number[] = [];
  const cleanupExports: number[] = [];
  const cleanupUsers: number[] = [];
  const cleanupProjects: number[] = [];
  const cleanupOrgs: number[] = [];

  afterEach(async () => {
    for (const id of cleanupEntries.splice(0)) await db.delete(timeEntries).where(eq(timeEntries.id, id));
    for (const id of cleanupExports.splice(0)) await deleteTestPayrollExport(id);
    for (const id of cleanupProjects.splice(0)) await deleteTestProject(id);
    for (const id of cleanupUsers.splice(0)) {
      await db.delete(userCostRates).where(eq(userCostRates.userId, id));
      await deleteTestUser(id);
    }
    for (const id of cleanupOrgs.splice(0)) await db.delete(organizations).where(eq(organizations.id, id));
  });

  // A dedicated org per test: getPayrollReport scans every approved work
  // entry across the whole organization in the requested range, so sharing
  // the default org with concurrently-running test files would let their
  // own fixtures silently inflate/deflate this report's hour sums.
  async function createOrg(name: string, weeklyHoursTarget = 37) {
    const [org] = await db.insert(organizations).values({ name, weeklyHoursTarget }).returning();
    cleanupOrgs.push(org.id);
    return org;
  }

  async function insertEntry(opts: {
    organizationId: number;
    userId: number;
    projectId: number;
    type?: "work" | "break";
    approvalStatus?: "pending" | "approved";
    startedAt: Date;
    endedAt: Date;
  }) {
    const [entry] = await db
      .insert(timeEntries)
      .values({
        organizationId: opts.organizationId,
        userId: opts.userId,
        projectId: opts.projectId,
        type: opts.type ?? "work",
        approvalStatus: opts.approvalStatus ?? "approved",
        startedAt: opts.startedAt,
        endedAt: opts.endedAt,
      })
      .returning();
    cleanupEntries.push(entry.id);
    return entry;
  }

  it("rejects a carpenter session", async () => {
    const carpenter = await createTestUser({ role: "carpenter" });
    cleanupUsers.push(carpenter.id);
    await expect(getPayrollReport(carpenterSession(carpenter), "2026-12-07", "2026-12-13")).rejects.toThrow("Not authorized");
  });

  it("excludes a pending (not yet approved) entry from the report", async () => {
    const org = await createOrg("Payroll Test Org - pending");
    const owner = await createTestUser({ role: "owner", organizationId: org.id });
    cleanupUsers.push(owner.id);
    const carpenter = await createTestUser({ role: "carpenter", organizationId: org.id });
    cleanupUsers.push(carpenter.id);
    const project = await createTestProject({ organizationId: org.id });
    cleanupProjects.push(project.id);

    await insertEntry({
      organizationId: org.id,
      userId: carpenter.id,
      projectId: project.id,
      approvalStatus: "pending",
      startedAt: new Date("2026-12-07T07:00:00Z"),
      endedAt: new Date("2026-12-07T15:00:00Z"),
    });

    const report = await getPayrollReport(ownerSession(owner), "2026-12-07", "2026-12-13");
    expect(report.find((r) => r.userId === carpenter.id)).toBeUndefined();
  });

  it("excludes a break-type entry from the hours sum", async () => {
    const org = await createOrg("Payroll Test Org - break");
    const owner = await createTestUser({ role: "owner", organizationId: org.id });
    cleanupUsers.push(owner.id);
    const carpenter = await createTestUser({ role: "carpenter", organizationId: org.id });
    cleanupUsers.push(carpenter.id);
    const project = await createTestProject({ organizationId: org.id });
    cleanupProjects.push(project.id);

    await insertEntry({
      organizationId: org.id,
      userId: carpenter.id,
      projectId: project.id,
      startedAt: new Date("2026-12-07T07:00:00Z"),
      endedAt: new Date("2026-12-07T11:00:00Z"),
    }); // 4h work
    await insertEntry({
      organizationId: org.id,
      userId: carpenter.id,
      projectId: project.id,
      type: "break",
      startedAt: new Date("2026-12-07T11:00:00Z"),
      endedAt: new Date("2026-12-07T11:30:00Z"),
    }); // 30min break - must not count

    const report = await getPayrollReport(ownerSession(owner), "2026-12-07", "2026-12-13");
    const row = report.find((r) => r.userId === carpenter.id);
    expect(row?.totalNormalMinutes).toBe(240);
    expect(row?.totalOvertimeMinutes).toBe(0);
  });

  it("computes totalCost from the person's effective-dated cost rate at the period's start date", async () => {
    const org = await createOrg("Payroll Test Org - cost");
    const owner = await createTestUser({ role: "owner", organizationId: org.id });
    cleanupUsers.push(owner.id);
    const carpenter = await createTestUser({ role: "carpenter", organizationId: org.id });
    cleanupUsers.push(carpenter.id);
    const project = await createTestProject({ organizationId: org.id });
    cleanupProjects.push(project.id);

    await setUserCostRate(ownerSession(owner), carpenter.id, { hourlyCostRate: 200, overheadPercent: 20, effectiveFrom: "2026-01-01" });
    // A later-dated rate that only takes effect AFTER the period's start
    // date - must not be picked, proving the lookup uses periodStart, not
    // "today" or the entry's own date.
    await setUserCostRate(ownerSession(owner), carpenter.id, { hourlyCostRate: 300, overheadPercent: 50, effectiveFrom: "2026-12-10" });

    await insertEntry({
      organizationId: org.id,
      userId: carpenter.id,
      projectId: project.id,
      startedAt: new Date("2026-12-07T07:00:00Z"), // Monday 2026-12-07
      endedAt: new Date("2026-12-07T15:00:00Z"),
    }); // 8h work

    const report = await getPayrollReport(ownerSession(owner), "2026-12-07", "2026-12-07");
    const row = report.find((r) => r.userId === carpenter.id)!;
    expect(row.hourlyCostRate).toBe(200);
    expect(row.overheadPercent).toBe(20);
    expect(row.totalCost).toBeCloseTo(8 * 200 * 1.2, 5);
  });

  it("resolves each carpenter's own cost rate independently - including one with no rate at all - when batching lookups across multiple carpenters", async () => {
    const org = await createOrg("Payroll Test Org - multi-carpenter cost");
    const owner = await createTestUser({ role: "owner", organizationId: org.id });
    cleanupUsers.push(owner.id);
    const carpenterA = await createTestUser({ role: "carpenter", organizationId: org.id });
    cleanupUsers.push(carpenterA.id);
    const carpenterB = await createTestUser({ role: "carpenter", organizationId: org.id });
    cleanupUsers.push(carpenterB.id);
    const carpenterC = await createTestUser({ role: "carpenter", organizationId: org.id });
    cleanupUsers.push(carpenterC.id);
    const project = await createTestProject({ organizationId: org.id });
    cleanupProjects.push(project.id);

    await setUserCostRate(ownerSession(owner), carpenterA.id, { hourlyCostRate: 200, overheadPercent: 0, effectiveFrom: "2026-01-01" });
    await setUserCostRate(ownerSession(owner), carpenterB.id, { hourlyCostRate: 300, overheadPercent: 10, effectiveFrom: "2026-01-01" });
    // carpenterC deliberately gets no setUserCostRate call.

    await insertEntry({
      organizationId: org.id,
      userId: carpenterA.id,
      projectId: project.id,
      startedAt: new Date("2026-12-07T07:00:00Z"),
      endedAt: new Date("2026-12-07T15:00:00Z"),
    }); // 8h
    await insertEntry({
      organizationId: org.id,
      userId: carpenterB.id,
      projectId: project.id,
      startedAt: new Date("2026-12-07T07:00:00Z"),
      endedAt: new Date("2026-12-07T11:00:00Z"),
    }); // 4h
    await insertEntry({
      organizationId: org.id,
      userId: carpenterC.id,
      projectId: project.id,
      startedAt: new Date("2026-12-07T07:00:00Z"),
      endedAt: new Date("2026-12-07T13:00:00Z"),
    }); // 6h

    const report = await getPayrollReport(ownerSession(owner), "2026-12-07", "2026-12-07");
    const rowA = report.find((r) => r.userId === carpenterA.id)!;
    const rowB = report.find((r) => r.userId === carpenterB.id)!;
    const rowC = report.find((r) => r.userId === carpenterC.id)!;
    expect(rowA.hourlyCostRate).toBe(200);
    expect(rowA.totalCost).toBeCloseTo(8 * 200, 5);
    expect(rowB.hourlyCostRate).toBe(300);
    expect(rowB.totalCost).toBeCloseTo(4 * 300 * 1.1, 5);
    expect(rowC.hourlyCostRate).toBeNull();
    expect(rowC.totalCost).toBeNull();
  });

  it("reports a two-week range's heavy week as overtime even though the light week offsets the average", async () => {
    const org = await createOrg("Payroll Test Org - two-week");
    const owner = await createTestUser({ role: "owner", organizationId: org.id });
    cleanupUsers.push(owner.id);
    const carpenter = await createTestUser({ role: "carpenter", organizationId: org.id });
    cleanupUsers.push(carpenter.id);
    const project = await createTestProject({ organizationId: org.id });
    cleanupProjects.push(project.id);

    // Week 1 (Mon 2026-12-07): 50h, heavy. Week 2 (Mon 2026-12-14): 20h,
    // light. Averaged across both that's 35h/week - under the 37h target -
    // but each week must be judged on its own.
    const monday1Start = new Date("2026-12-07T07:00:00Z");
    await insertEntry({
      organizationId: org.id,
      userId: carpenter.id,
      projectId: project.id,
      startedAt: monday1Start,
      endedAt: new Date(monday1Start.getTime() + 50 * 3600000),
    });
    const monday2Start = new Date("2026-12-14T07:00:00Z");
    await insertEntry({
      organizationId: org.id,
      userId: carpenter.id,
      projectId: project.id,
      startedAt: monday2Start,
      endedAt: new Date(monday2Start.getTime() + 20 * 3600000),
    });

    const report = await getPayrollReport(ownerSession(owner), "2026-12-07", "2026-12-20");
    const row = report.find((r) => r.userId === carpenter.id)!;
    const week1 = row.weeks.find((w) => w.weekStart === "2026-12-07")!;
    const week2 = row.weeks.find((w) => w.weekStart === "2026-12-14")!;
    expect(week1.overtimeMinutes).toBe(13 * 60);
    expect(week2.overtimeMinutes).toBe(0);
    expect(row.totalOvertimeMinutes).toBe(13 * 60);
  });

  it("judges a trailing partial week (e.g. a 3-day stub at the range's end) against the full weeklyHoursTarget, never a pro-rated fraction of it", async () => {
    const org = await createOrg("Payroll Test Org - partial week");
    const owner = await createTestUser({ role: "owner", organizationId: org.id });
    cleanupUsers.push(owner.id);
    const carpenter = await createTestUser({ role: "carpenter", organizationId: org.id });
    cleanupUsers.push(carpenter.id);
    const project = await createTestProject({ organizationId: org.id });
    cleanupProjects.push(project.id);

    // Range starts Thursday 2026-12-10 - only a 3-day stub of the Mon
    // 2026-12-07 week falls inside the requested range. 40h logged in that
    // stub must still be judged against the FULL 37h target.
    const start = new Date("2026-12-10T07:00:00Z");
    await insertEntry({
      organizationId: org.id,
      userId: carpenter.id,
      projectId: project.id,
      startedAt: start,
      endedAt: new Date(start.getTime() + 40 * 3600000),
    });

    const report = await getPayrollReport(ownerSession(owner), "2026-12-10", "2026-12-13");
    const row = report.find((r) => r.userId === carpenter.id)!;
    expect(row.weeks).toHaveLength(1);
    expect(row.weeks[0].weekStart).toBe("2026-12-07");
    expect(row.weeks[0].normalMinutes).toBe(37 * 60);
    expect(row.weeks[0].overtimeMinutes).toBe(3 * 60);
  });

  it("marks alreadyPaid true only when every in-range entry has a payrollExportEntries row", async () => {
    const org = await createOrg("Payroll Test Org - paid");
    const owner = await createTestUser({ role: "owner", organizationId: org.id });
    cleanupUsers.push(owner.id);
    const carpenter = await createTestUser({ role: "carpenter", organizationId: org.id });
    cleanupUsers.push(carpenter.id);
    const project = await createTestProject({ organizationId: org.id });
    cleanupProjects.push(project.id);

    const entry1 = await insertEntry({
      organizationId: org.id,
      userId: carpenter.id,
      projectId: project.id,
      startedAt: new Date("2026-12-07T07:00:00Z"),
      endedAt: new Date("2026-12-07T11:00:00Z"),
    });
    const entry2 = await insertEntry({
      organizationId: org.id,
      userId: carpenter.id,
      projectId: project.id,
      startedAt: new Date("2026-12-08T07:00:00Z"),
      endedAt: new Date("2026-12-08T11:00:00Z"),
    });

    const [exportRow] = await db
      .insert(payrollExports)
      .values({ organizationId: org.id, periodStart: "2026-12-07", periodEnd: "2026-12-13", exportedBy: owner.id })
      .returning();
    cleanupExports.push(exportRow.id);
    await db.insert(payrollExportEntries).values({ payrollExportId: exportRow.id, timeEntryId: entry1.id });

    const reportBefore = await getPayrollReport(ownerSession(owner), "2026-12-07", "2026-12-13");
    expect(reportBefore.find((r) => r.userId === carpenter.id)?.alreadyPaid).toBe(false);

    await db.insert(payrollExportEntries).values({ payrollExportId: exportRow.id, timeEntryId: entry2.id });

    const reportAfter = await getPayrollReport(ownerSession(owner), "2026-12-07", "2026-12-13");
    expect(reportAfter.find((r) => r.userId === carpenter.id)?.alreadyPaid).toBe(true);
  });

  it("includes an archived carpenter's row when they have approved entries inside the requested range", async () => {
    const org = await createOrg("Payroll Test Org - archived with entries");
    const owner = await createTestUser({ role: "owner", organizationId: org.id });
    cleanupUsers.push(owner.id);
    const carpenter = await createTestUser({ role: "carpenter", organizationId: org.id });
    cleanupUsers.push(carpenter.id);
    const project = await createTestProject({ organizationId: org.id });
    cleanupProjects.push(project.id);

    await insertEntry({
      organizationId: org.id,
      userId: carpenter.id,
      projectId: project.id,
      startedAt: new Date("2026-12-07T07:00:00Z"),
      endedAt: new Date("2026-12-07T15:00:00Z"),
    });
    await db.update(users).set({ archivedAt: new Date() }).where(eq(users.id, carpenter.id));

    const report = await getPayrollReport(ownerSession(owner), "2026-12-07", "2026-12-13");
    const row = report.find((r) => r.userId === carpenter.id);
    expect(row).toBeDefined();
    expect(row?.totalNormalMinutes).toBe(480);
  });

  it("reports hourlyCostRate/overheadPercent/totalCost as null (not zero) when no userCostRates row exists for the carpenter", async () => {
    const org = await createOrg("Payroll Test Org - no rate configured");
    const owner = await createTestUser({ role: "owner", organizationId: org.id });
    cleanupUsers.push(owner.id);
    const carpenter = await createTestUser({ role: "carpenter", organizationId: org.id });
    cleanupUsers.push(carpenter.id);
    const project = await createTestProject({ organizationId: org.id });
    cleanupProjects.push(project.id);

    // Deliberately no setUserCostRate call for this carpenter.
    await insertEntry({
      organizationId: org.id,
      userId: carpenter.id,
      projectId: project.id,
      startedAt: new Date("2026-12-07T07:00:00Z"),
      endedAt: new Date("2026-12-07T15:00:00Z"),
    });

    const report = await getPayrollReport(ownerSession(owner), "2026-12-07", "2026-12-13");
    const row = report.find((r) => r.userId === carpenter.id)!;
    expect(row.totalNormalMinutes).toBe(480);
    expect(row.hourlyCostRate).toBeNull();
    expect(row.overheadPercent).toBeNull();
    expect(row.totalCost).toBeNull();
  });

  it("marks partiallyPaid true (and alreadyPaid false) when only some of a carpenter's in-range entries are paid", async () => {
    const org = await createOrg("Payroll Test Org - partially paid");
    const owner = await createTestUser({ role: "owner", organizationId: org.id });
    cleanupUsers.push(owner.id);
    const carpenter = await createTestUser({ role: "carpenter", organizationId: org.id });
    cleanupUsers.push(carpenter.id);
    const project = await createTestProject({ organizationId: org.id });
    cleanupProjects.push(project.id);

    const entry1 = await insertEntry({
      organizationId: org.id,
      userId: carpenter.id,
      projectId: project.id,
      startedAt: new Date("2026-12-07T07:00:00Z"),
      endedAt: new Date("2026-12-07T11:00:00Z"),
    });
    await insertEntry({
      organizationId: org.id,
      userId: carpenter.id,
      projectId: project.id,
      startedAt: new Date("2026-12-08T07:00:00Z"),
      endedAt: new Date("2026-12-08T11:00:00Z"),
    });

    const [exportRow] = await db
      .insert(payrollExports)
      .values({ organizationId: org.id, periodStart: "2026-12-07", periodEnd: "2026-12-13", exportedBy: owner.id })
      .returning();
    cleanupExports.push(exportRow.id);
    await db.insert(payrollExportEntries).values({ payrollExportId: exportRow.id, timeEntryId: entry1.id });

    const report = await getPayrollReport(ownerSession(owner), "2026-12-07", "2026-12-13");
    const row = report.find((r) => r.userId === carpenter.id)!;
    expect(row.alreadyPaid).toBe(false);
    expect(row.partiallyPaid).toBe(true);
  });

  it("marks partiallyPaid false (and alreadyPaid false) when none of a carpenter's in-range entries are paid", async () => {
    const org = await createOrg("Payroll Test Org - none paid");
    const owner = await createTestUser({ role: "owner", organizationId: org.id });
    cleanupUsers.push(owner.id);
    const carpenter = await createTestUser({ role: "carpenter", organizationId: org.id });
    cleanupUsers.push(carpenter.id);
    const project = await createTestProject({ organizationId: org.id });
    cleanupProjects.push(project.id);

    await insertEntry({
      organizationId: org.id,
      userId: carpenter.id,
      projectId: project.id,
      startedAt: new Date("2026-12-07T07:00:00Z"),
      endedAt: new Date("2026-12-07T11:00:00Z"),
    });

    const report = await getPayrollReport(ownerSession(owner), "2026-12-07", "2026-12-13");
    const row = report.find((r) => r.userId === carpenter.id)!;
    expect(row.alreadyPaid).toBe(false);
    expect(row.partiallyPaid).toBe(false);
  });

  it("marks partiallyPaid false when alreadyPaid is true (all entries paid)", async () => {
    const org = await createOrg("Payroll Test Org - all paid, no regression");
    const owner = await createTestUser({ role: "owner", organizationId: org.id });
    cleanupUsers.push(owner.id);
    const carpenter = await createTestUser({ role: "carpenter", organizationId: org.id });
    cleanupUsers.push(carpenter.id);
    const project = await createTestProject({ organizationId: org.id });
    cleanupProjects.push(project.id);

    const entry1 = await insertEntry({
      organizationId: org.id,
      userId: carpenter.id,
      projectId: project.id,
      startedAt: new Date("2026-12-07T07:00:00Z"),
      endedAt: new Date("2026-12-07T11:00:00Z"),
    });

    const [exportRow] = await db
      .insert(payrollExports)
      .values({ organizationId: org.id, periodStart: "2026-12-07", periodEnd: "2026-12-13", exportedBy: owner.id })
      .returning();
    cleanupExports.push(exportRow.id);
    await db.insert(payrollExportEntries).values({ payrollExportId: exportRow.id, timeEntryId: entry1.id });

    const report = await getPayrollReport(ownerSession(owner), "2026-12-07", "2026-12-13");
    const row = report.find((r) => r.userId === carpenter.id)!;
    expect(row.alreadyPaid).toBe(true);
    expect(row.partiallyPaid).toBe(false);
  });

  it("omits a carpenter entirely (archived or not) when they have no approved entries inside the requested range, rather than showing a zero-hour row", async () => {
    const org = await createOrg("Payroll Test Org - no entries");
    const owner = await createTestUser({ role: "owner", organizationId: org.id });
    cleanupUsers.push(owner.id);
    const activeCarpenter = await createTestUser({ role: "carpenter", organizationId: org.id });
    cleanupUsers.push(activeCarpenter.id);
    const archivedCarpenter = await createTestUser({ role: "carpenter", organizationId: org.id });
    cleanupUsers.push(archivedCarpenter.id);
    await db.update(users).set({ archivedAt: new Date() }).where(eq(users.id, archivedCarpenter.id));

    const report = await getPayrollReport(ownerSession(owner), "2026-12-07", "2026-12-13");
    expect(report.find((r) => r.userId === activeCarpenter.id)).toBeUndefined();
    expect(report.find((r) => r.userId === archivedCarpenter.id)).toBeUndefined();
  });
});

describe("markPeriodAsPaid", () => {
  const cleanupEntries: number[] = [];
  const cleanupExports: number[] = [];
  const cleanupUsers: number[] = [];
  const cleanupProjects: number[] = [];
  const cleanupOrgs: number[] = [];

  afterEach(async () => {
    for (const id of cleanupEntries.splice(0)) await db.delete(timeEntries).where(eq(timeEntries.id, id));
    for (const id of cleanupExports.splice(0)) await deleteTestPayrollExport(id);
    for (const id of cleanupProjects.splice(0)) await deleteTestProject(id);
    for (const id of cleanupUsers.splice(0)) {
      await db.delete(userCostRates).where(eq(userCostRates.userId, id));
      await deleteTestUser(id);
    }
    for (const id of cleanupOrgs.splice(0)) await db.delete(organizations).where(eq(organizations.id, id));
  });

  // Same reasoning as getPayrollReport's own dedicated-org-per-test comment
  // above: a shared org would let concurrently-running test files inflate
  // the set of in-range approved entries this function exports.
  async function createOrg(name: string, weeklyHoursTarget = 37) {
    const [org] = await db.insert(organizations).values({ name, weeklyHoursTarget }).returning();
    cleanupOrgs.push(org.id);
    return org;
  }

  async function insertEntry(opts: {
    organizationId: number;
    userId: number;
    projectId: number;
    type?: "work" | "break";
    approvalStatus?: "pending" | "approved";
    startedAt: Date;
    endedAt: Date;
  }) {
    const [entry] = await db
      .insert(timeEntries)
      .values({
        organizationId: opts.organizationId,
        userId: opts.userId,
        projectId: opts.projectId,
        type: opts.type ?? "work",
        approvalStatus: opts.approvalStatus ?? "approved",
        startedAt: opts.startedAt,
        endedAt: opts.endedAt,
      })
      .returning();
    cleanupEntries.push(entry.id);
    return entry;
  }

  it("creates a payrollExports row and one payrollExportEntries row per in-range approved entry", async () => {
    const org = await createOrg("Payroll Test Org - mark paid");
    const owner = await createTestUser({ role: "owner", organizationId: org.id });
    cleanupUsers.push(owner.id);
    const carpenter = await createTestUser({ role: "carpenter", organizationId: org.id });
    cleanupUsers.push(carpenter.id);
    const project = await createTestProject({ organizationId: org.id });
    cleanupProjects.push(project.id);

    const entry1 = await insertEntry({
      organizationId: org.id,
      userId: carpenter.id,
      projectId: project.id,
      startedAt: new Date("2026-12-07T07:00:00Z"),
      endedAt: new Date("2026-12-07T11:00:00Z"),
    });
    const entry2 = await insertEntry({
      organizationId: org.id,
      userId: carpenter.id,
      projectId: project.id,
      startedAt: new Date("2026-12-08T07:00:00Z"),
      endedAt: new Date("2026-12-08T11:00:00Z"),
    });
    // Pending (not yet approved) - must not get a payrollExportEntries row.
    const pendingEntry = await insertEntry({
      organizationId: org.id,
      userId: carpenter.id,
      projectId: project.id,
      approvalStatus: "pending",
      startedAt: new Date("2026-12-09T07:00:00Z"),
      endedAt: new Date("2026-12-09T11:00:00Z"),
    });

    await markPeriodAsPaid(ownerSession(owner), "2026-12-07", "2026-12-13");

    const [exportRow] = await db.select().from(payrollExports).where(eq(payrollExports.organizationId, org.id));
    expect(exportRow).toBeDefined();
    cleanupExports.push(exportRow.id);
    expect(exportRow.periodStart).toBe("2026-12-07");
    expect(exportRow.periodEnd).toBe("2026-12-13");
    expect(exportRow.exportedBy).toBe(owner.id);

    const entryRows = await db
      .select()
      .from(payrollExportEntries)
      .where(eq(payrollExportEntries.payrollExportId, exportRow.id));
    const timeEntryIds = entryRows.map((r) => r.timeEntryId).sort((a, b) => a - b);
    expect(timeEntryIds).toEqual([entry1.id, entry2.id].sort((a, b) => a - b));
    expect(timeEntryIds).not.toContain(pendingEntry.id);
  });

  it("a later getPayrollReport call for the same range reports alreadyPaid true", async () => {
    const org = await createOrg("Payroll Test Org - mark paid then report");
    const owner = await createTestUser({ role: "owner", organizationId: org.id });
    cleanupUsers.push(owner.id);
    const carpenter = await createTestUser({ role: "carpenter", organizationId: org.id });
    cleanupUsers.push(carpenter.id);
    const project = await createTestProject({ organizationId: org.id });
    cleanupProjects.push(project.id);

    await insertEntry({
      organizationId: org.id,
      userId: carpenter.id,
      projectId: project.id,
      startedAt: new Date("2026-12-07T07:00:00Z"),
      endedAt: new Date("2026-12-07T15:00:00Z"),
    });

    await markPeriodAsPaid(ownerSession(owner), "2026-12-07", "2026-12-13");

    const [exportRow] = await db.select().from(payrollExports).where(eq(payrollExports.organizationId, org.id));
    cleanupExports.push(exportRow.id);

    const report = await getPayrollReport(ownerSession(owner), "2026-12-07", "2026-12-13");
    const row = report.find((r) => r.userId === carpenter.id);
    expect(row?.alreadyPaid).toBe(true);
  });

  it("does not affect or delete the underlying timeEntries rows", async () => {
    const org = await createOrg("Payroll Test Org - mark paid preserves entries");
    const owner = await createTestUser({ role: "owner", organizationId: org.id });
    cleanupUsers.push(owner.id);
    const carpenter = await createTestUser({ role: "carpenter", organizationId: org.id });
    cleanupUsers.push(carpenter.id);
    const project = await createTestProject({ organizationId: org.id });
    cleanupProjects.push(project.id);

    const entry = await insertEntry({
      organizationId: org.id,
      userId: carpenter.id,
      projectId: project.id,
      startedAt: new Date("2026-12-07T07:00:00Z"),
      endedAt: new Date("2026-12-07T15:00:00Z"),
    });

    await markPeriodAsPaid(ownerSession(owner), "2026-12-07", "2026-12-13");

    const [exportRow] = await db.select().from(payrollExports).where(eq(payrollExports.organizationId, org.id));
    cleanupExports.push(exportRow.id);

    const [stillThere] = await db.select().from(timeEntries).where(eq(timeEntries.id, entry.id));
    expect(stillThere).toBeDefined();
    expect(stillThere.approvalStatus).toBe("approved");
    expect(stillThere.startedAt).toEqual(entry.startedAt);
    expect(stillThere.endedAt).toEqual(entry.endedAt);
  });

  it("rejects a non-owner session", async () => {
    const carpenter = await createTestUser({ role: "carpenter" });
    cleanupUsers.push(carpenter.id);
    await expect(markPeriodAsPaid(carpenterSession(carpenter), "2026-12-07", "2026-12-13")).rejects.toThrow("Not authorized");
  });

  it("rejects a reversed periodStart > periodEnd instead of writing a nonsensical payrollExports row", async () => {
    const org = await createOrg("Payroll Test Org - reversed period");
    const owner = await createTestUser({ role: "owner", organizationId: org.id });
    cleanupUsers.push(owner.id);

    await expect(markPeriodAsPaid(ownerSession(owner), "2026-12-13", "2026-12-07")).rejects.toThrow();

    const exportRows = await db.select().from(payrollExports).where(eq(payrollExports.organizationId, org.id));
    expect(exportRows).toHaveLength(0);
  });
});
