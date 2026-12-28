import { describe, it, expect, afterEach } from "vitest";
import { eq } from "drizzle-orm";
import { db } from "@/db";
import { organizations, scheduleEntries } from "@/db/schema";
import { createTestUser, createTestProject, deleteTestUser, deleteTestProject, deleteAllAssignmentsForProject } from "@/db/test-helpers";
import {
  getWeekSchedule,
  getMyWeekSchedule,
  createScheduleEntry,
  moveScheduleEntry,
  deleteScheduleEntry,
  getRecentScheduleActivity,
  copyPreviousWeekSchedule,
} from "./schedule";
import { getProjectAssignees, removeProjectAssignment } from "./projects";
import type { AppSession } from "./session";

const cleanupUsers: number[] = [];
const cleanupProjects: number[] = [];

afterEach(async () => {
  // createScheduleEntry/moveScheduleEntry now also create a project_assignments
  // row (see ensureProjectAssignment) - clear those first or the project/user
  // delete below fails on the foreign key.
  const projectIds = cleanupProjects.splice(0);
  await Promise.all(projectIds.map(deleteAllAssignmentsForProject));
  await Promise.all(projectIds.map(deleteTestProject));
  await Promise.all(cleanupUsers.splice(0).map(deleteTestUser));
});

function ownerSession(user: { id: number; organizationId: number }): AppSession {
  return { user: { id: user.id, role: "owner", organizationId: user.organizationId } };
}
function carpenterSession(user: { id: number; organizationId: number }): AppSession {
  return { user: { id: user.id, role: "carpenter", organizationId: user.organizationId } };
}

describe("schedule data layer", () => {
  it("creates, lists within week range, moves, and deletes a schedule entry", async () => {
    const owner = await createTestUser({ role: "owner" });
    cleanupUsers.push(owner.id);
    const carpenter = await createTestUser({ role: "carpenter" });
    cleanupUsers.push(carpenter.id);
    const project = await createTestProject();
    cleanupProjects.push(project.id);

    const entry = await createScheduleEntry(ownerSession(owner), {
      projectId: project.id,
      userId: carpenter.id,
      date: "2026-09-07",
      startTime: "07:00",
      endTime: "15:00",
    });

    const week = await getWeekSchedule(ownerSession(owner), "2026-09-07");
    expect(week.some((e) => e.id === entry.id && e.projectName === project.name)).toBe(true);

    const outsideWeek = await getWeekSchedule(ownerSession(owner), "2026-09-14");
    expect(outsideWeek.some((e) => e.id === entry.id)).toBe(false);

    const moved = await moveScheduleEntry(ownerSession(owner), entry.id, { date: "2026-09-08" });
    expect(moved.date).toBe("2026-09-08");

    await deleteScheduleEntry(ownerSession(owner), entry.id);
    const afterDelete = await getWeekSchedule(ownerSession(owner), "2026-09-07");
    expect(afterDelete.some((e) => e.id === entry.id)).toBe(false);
  });

  it("scheduling a carpenter grants them project access - the only assignment path in this app", async () => {
    // Many sequential round-trips (create x3, schedule x2, move, assignee reads) -
    // give it headroom beyond vitest's default 5s.
    const owner = await createTestUser({ role: "owner" });
    cleanupUsers.push(owner.id);
    const carpenter = await createTestUser({ role: "carpenter" });
    cleanupUsers.push(carpenter.id);
    const project = await createTestProject();
    cleanupProjects.push(project.id);

    // Not assigned yet - getProjectAssignees (owner-only) confirms an empty team.
    expect(await getProjectAssignees(ownerSession(owner), project.id)).toHaveLength(0);

    const entry = await createScheduleEntry(ownerSession(owner), {
      projectId: project.id,
      userId: carpenter.id,
      date: "2026-09-07",
      startTime: "07:00",
      endTime: "15:00",
    });

    const assignees = await getProjectAssignees(ownerSession(owner), project.id);
    expect(assignees.map((a) => a.id)).toContain(carpenter.id);

    // Idempotent: scheduling the same pair again doesn't duplicate the assignment row.
    const secondEntry = await createScheduleEntry(ownerSession(owner), {
      projectId: project.id,
      userId: carpenter.id,
      date: "2026-09-08",
      startTime: "07:00",
      endTime: "15:00",
    });
    const assigneesAfterSecondSchedule = await getProjectAssignees(ownerSession(owner), project.id);
    expect(assigneesAfterSecondSchedule.filter((a) => a.id === carpenter.id)).toHaveLength(1);

    // Moving the entry to a different carpenter assigns that one too.
    const other = await createTestUser({ role: "carpenter" });
    cleanupUsers.push(other.id);
    await moveScheduleEntry(ownerSession(owner), entry.id, { userId: other.id });
    const assigneesAfterMove = await getProjectAssignees(ownerSession(owner), project.id);
    expect(assigneesAfterMove.map((a) => a.id)).toContain(other.id);

    await deleteScheduleEntry(ownerSession(owner), entry.id);
    await deleteScheduleEntry(ownerSession(owner), secondEntry.id);
  }, 15000);

  it("getMyWeekSchedule returns only the caller's own entries within the week", async () => {
    const owner = await createTestUser({ role: "owner" });
    cleanupUsers.push(owner.id);
    const carpenter = await createTestUser({ role: "carpenter" });
    cleanupUsers.push(carpenter.id);
    const otherCarpenter = await createTestUser({ role: "carpenter" });
    cleanupUsers.push(otherCarpenter.id);
    const project = await createTestProject();
    cleanupProjects.push(project.id);

    const mine = await createScheduleEntry(ownerSession(owner), {
      projectId: project.id,
      userId: carpenter.id,
      date: "2026-09-07",
      startTime: "07:00",
      endTime: "15:00",
    });
    const theirs = await createScheduleEntry(ownerSession(owner), {
      projectId: project.id,
      userId: otherCarpenter.id,
      date: "2026-09-07",
      startTime: "07:00",
      endTime: "15:00",
    });

    const week = await getMyWeekSchedule(carpenterSession(carpenter), "2026-09-07");
    expect(week.some((e) => e.id === mine.id)).toBe(true);
    expect(week.some((e) => e.id === theirs.id)).toBe(false);

    await deleteScheduleEntry(ownerSession(owner), mine.id);
    await deleteScheduleEntry(ownerSession(owner), theirs.id);
  });

  it("rejects a carpenter session on every function", async () => {
    const carpenter = await createTestUser({ role: "carpenter" });
    cleanupUsers.push(carpenter.id);
    const project = await createTestProject();
    cleanupProjects.push(project.id);

    await expect(getWeekSchedule(carpenterSession(carpenter), "2026-09-07")).rejects.toThrow("Not authorized");
    await expect(
      createScheduleEntry(carpenterSession(carpenter), {
        projectId: project.id,
        userId: carpenter.id,
        date: "2026-09-07",
        startTime: "07:00",
        endTime: "15:00",
      })
    ).rejects.toThrow("Not authorized");
  });
});

describe("copyPreviousWeekSchedule", () => {
  const cleanupUsers: number[] = [];
  const cleanupProjects: number[] = [];
  const cleanupEntryIds: number[] = [];

  afterEach(async () => {
    for (const id of cleanupEntryIds.splice(0)) await db.delete(scheduleEntries).where(eq(scheduleEntries.id, id));
    const projectIds = cleanupProjects.splice(0);
    const userIds = cleanupUsers.splice(0);
    await Promise.all(projectIds.map(deleteAllAssignmentsForProject));
    await Promise.all(projectIds.map(deleteTestProject));
    await Promise.all(userIds.map(deleteTestUser));
  });

  it("copies last week's entries into the target week, skips ones already there, and grants project access like createScheduleEntry does", async () => {
    const owner = await createTestUser({ role: "owner" });
    cleanupUsers.push(owner.id);
    const carpenterA = await createTestUser({ role: "carpenter" });
    cleanupUsers.push(carpenterA.id);
    const carpenterB = await createTestUser({ role: "carpenter" });
    cleanupUsers.push(carpenterB.id);
    const project = await createTestProject();
    cleanupProjects.push(project.id);

    const prevEntry1 = await createScheduleEntry(ownerSession(owner), {
      projectId: project.id,
      userId: carpenterA.id,
      date: "2026-10-05",
      startTime: "07:00",
      endTime: "15:00",
    });
    cleanupEntryIds.push(prevEntry1.id);
    const prevEntry2 = await createScheduleEntry(ownerSession(owner), {
      projectId: project.id,
      userId: carpenterB.id,
      date: "2026-10-06",
      startTime: "07:00",
      endTime: "15:00",
    });
    cleanupEntryIds.push(prevEntry2.id);

    // Remove carpenterB's project access up front - copying (via
    // createScheduleEntry's own ensureProjectAssignment) must never silently
    // resurrect it, same invariant project-assignments.test.ts's "scheduling
    // a removed carpenter" case already covers for createScheduleEntry itself.
    await removeProjectAssignment(ownerSession(owner), project.id, carpenterB.id);

    // Already present in the target week, identical to what copying would
    // produce for carpenterA - must not be duplicated.
    const alreadyThere = await createScheduleEntry(ownerSession(owner), {
      projectId: project.id,
      userId: carpenterA.id,
      date: "2026-10-12",
      startTime: "07:00",
      endTime: "15:00",
    });
    cleanupEntryIds.push(alreadyThere.id);

    const { created } = await copyPreviousWeekSchedule(ownerSession(owner), "2026-10-12");
    cleanupEntryIds.push(...created.map((e) => e.id));

    // Only carpenterB's entry was actually new - carpenterA's was already there.
    expect(created).toHaveLength(1);
    expect(created[0].userId).toBe(carpenterB.id);
    expect(created[0].date).toBe("2026-10-13");

    const targetWeek = await getWeekSchedule(ownerSession(owner), "2026-10-12");
    expect(targetWeek.filter((e) => e.userId === carpenterA.id && e.date === "2026-10-12")).toHaveLength(1);
    expect(targetWeek.some((e) => e.userId === carpenterB.id && e.date === "2026-10-13")).toBe(true);

    // getProjectAssignees excludes soft-removed rows - the copy must leave
    // carpenterB's removal exactly as-is, never resurrect it.
    const assignees = await getProjectAssignees(ownerSession(owner), project.id);
    expect(assignees.some((a) => a.id === carpenterB.id)).toBe(false);
  });

  it("returns an empty created list and creates nothing when there's nothing to copy", async () => {
    const owner = await createTestUser({ role: "owner" });
    cleanupUsers.push(owner.id);

    const { created } = await copyPreviousWeekSchedule(ownerSession(owner), "2026-11-02");
    expect(created).toEqual([]);
  });
});

describe("organization isolation", () => {
  const cleanupUsers: number[] = [];
  const cleanupProjects: number[] = [];
  const cleanupOrgs: number[] = [];
  const cleanupEntryIds: number[] = [];

  afterEach(async () => {
    for (const id of cleanupEntryIds.splice(0)) await db.delete(scheduleEntries).where(eq(scheduleEntries.id, id));
    const projectIds = cleanupProjects.splice(0);
    const userIds = cleanupUsers.splice(0);
    const orgIds = cleanupOrgs.splice(0);
    await Promise.all(projectIds.map(deleteAllAssignmentsForProject));
    await Promise.all(projectIds.map(deleteTestProject));
    await Promise.all(userIds.map(deleteTestUser));
    // Orgs last: users/projects above still reference their organization_id
    // row until their own deletes above have committed.
    await Promise.all(orgIds.map((id) => db.delete(organizations).where(eq(organizations.id, id))));
  });

  async function createOrgBFixtures() {
    const [orgB] = await db.insert(organizations).values({ name: "Org B (schedule.test)" }).returning();
    cleanupOrgs.push(orgB.id);
    const ownerB = await createTestUser({ role: "owner", organizationId: orgB.id });
    cleanupUsers.push(ownerB.id);
    const carpenterB = await createTestUser({ role: "carpenter", name: "Org B Carpenter", organizationId: orgB.id });
    cleanupUsers.push(carpenterB.id);
    const projectB = await createTestProject({ organizationId: orgB.id, name: "Org B Project" });
    cleanupProjects.push(projectB.id);
    const entryB = await createScheduleEntry(ownerSession(ownerB), {
      projectId: projectB.id,
      userId: carpenterB.id,
      date: "2026-09-07",
      startTime: "07:00",
      endTime: "15:00",
    });
    cleanupEntryIds.push(entryB.id);
    return { orgB, ownerB, carpenterB, projectB, entryB };
  }

  it("owner-wide reads never surface another organization's schedule entries or activity", async () => {
    const owner = await createTestUser({ role: "owner" });
    cleanupUsers.push(owner.id);
    const session = ownerSession(owner);

    const { carpenterB, entryB } = await createOrgBFixtures();

    const week = await getWeekSchedule(session, entryB.date);
    expect(week.some((e) => e.id === entryB.id)).toBe(false);

    const activity = await getRecentScheduleActivity(session, 50);
    expect(activity.some((a) => a.targetName === carpenterB.name)).toBe(false);
  });

  it("moveScheduleEntry and deleteScheduleEntry never act on another organization's schedule entry", async () => {
    const owner = await createTestUser({ role: "owner" });
    cleanupUsers.push(owner.id);
    const session = ownerSession(owner);

    const { ownerB, entryB } = await createOrgBFixtures();

    await expect(moveScheduleEntry(session, entryB.id, { date: "2026-09-09" })).rejects.toThrow("Schedule entry not found");

    await deleteScheduleEntry(session, entryB.id);
    const stillThereForB = await getWeekSchedule(ownerSession(ownerB), entryB.date);
    expect(stillThereForB.some((e) => e.id === entryB.id)).toBe(true);
  });

  it("createScheduleEntry rejects another organization's project or carpenter, and never creates the row", async () => {
    const owner = await createTestUser({ role: "owner" });
    cleanupUsers.push(owner.id);
    const carpenter = await createTestUser({ role: "carpenter" });
    cleanupUsers.push(carpenter.id);
    const project = await createTestProject();
    cleanupProjects.push(project.id);
    const session = ownerSession(owner);

    const { projectB, carpenterB } = await createOrgBFixtures();

    await expect(
      createScheduleEntry(session, { projectId: projectB.id, userId: carpenter.id, date: "2026-09-10", startTime: "07:00", endTime: "15:00" })
    ).rejects.toThrow("Not authorized");
    await expect(
      createScheduleEntry(session, { projectId: project.id, userId: carpenterB.id, date: "2026-09-10", startTime: "07:00", endTime: "15:00" })
    ).rejects.toThrow("Not authorized");

    const leakedByProject = await db.select().from(scheduleEntries).where(eq(scheduleEntries.projectId, projectB.id));
    expect(leakedByProject.some((e) => e.organizationId === session.user.organizationId)).toBe(false);
    const leakedByUser = await db.select().from(scheduleEntries).where(eq(scheduleEntries.userId, carpenterB.id));
    expect(leakedByUser.some((e) => e.organizationId === session.user.organizationId)).toBe(false);
  });

  it("moveScheduleEntry rejects moving an entry to reference another organization's project or carpenter", async () => {
    const owner = await createTestUser({ role: "owner" });
    cleanupUsers.push(owner.id);
    const carpenter = await createTestUser({ role: "carpenter" });
    cleanupUsers.push(carpenter.id);
    const project = await createTestProject();
    cleanupProjects.push(project.id);
    const session = ownerSession(owner);

    const entry = await createScheduleEntry(session, {
      projectId: project.id,
      userId: carpenter.id,
      date: "2026-09-11",
      startTime: "07:00",
      endTime: "15:00",
    });
    cleanupEntryIds.push(entry.id);

    const { projectB, carpenterB } = await createOrgBFixtures();

    await expect(moveScheduleEntry(session, entry.id, { projectId: projectB.id })).rejects.toThrow("Not authorized");
    await expect(moveScheduleEntry(session, entry.id, { userId: carpenterB.id })).rejects.toThrow("Not authorized");

    const [unchanged] = await db.select().from(scheduleEntries).where(eq(scheduleEntries.id, entry.id));
    expect(unchanged.projectId).toBe(project.id);
    expect(unchanged.userId).toBe(carpenter.id);
  });

  it("copyPreviousWeekSchedule rejects a previous-week entry whose project belongs to another organization, and creates nothing", async () => {
    const owner = await createTestUser({ role: "owner" });
    cleanupUsers.push(owner.id);
    const carpenter = await createTestUser({ role: "carpenter" });
    cleanupUsers.push(carpenter.id);

    const { projectB } = await createOrgBFixtures();

    // Simulates corrupted data - a schedule_entries row stamped with the
    // caller's own organizationId but pointing at a different organization's
    // project - bypassing createScheduleEntry's own validation on purpose,
    // to exercise copyPreviousWeekSchedule's own batched check directly.
    const [corrupted] = await db
      .insert(scheduleEntries)
      .values({
        organizationId: owner.organizationId,
        projectId: projectB.id,
        userId: carpenter.id,
        date: "2026-10-05",
        startTime: "07:00",
        endTime: "15:00",
      })
      .returning();
    cleanupEntryIds.push(corrupted.id);

    await expect(copyPreviousWeekSchedule(ownerSession(owner), "2026-10-12")).rejects.toThrow("Not authorized");

    const nextWeek = await getWeekSchedule(ownerSession(owner), "2026-10-12");
    expect(nextWeek).toHaveLength(0);
  });
});
