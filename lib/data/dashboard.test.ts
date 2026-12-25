import { describe, it, expect, afterEach } from "vitest";
import { eq } from "drizzle-orm";
import { getRecentActivity, getActiveProjectsWithProgress, getActiveProjectsBonusOverview } from "./dashboard";
import { createExtraWorkCase } from "./extra-work";
import { updateProjectTarget } from "./projects";
import { createTestUser, createTestProject, deleteTestUser, deleteTestProject } from "@/db/test-helpers";
import { db } from "@/db";
import { timeEntries, extraWorkCases, organizations } from "@/db/schema";
import type { AppSession } from "./session";

function ownerSession(user: { id: number; organizationId: number }): AppSession {
  return { user: { id: user.id, role: "owner", organizationId: user.organizationId } };
}

function carpenterSession(user: { id: number; organizationId: number }): AppSession {
  return { user: { id: user.id, role: "carpenter", organizationId: user.organizationId } };
}

/** Unlike ownerSession/carpenterSession above, includes organizationId - required
 * by the newer, org-scoped lib/data functions this file's later tests exercise. */
function sessionFor(user: { id: number; role: "owner" | "carpenter"; organizationId: number }): AppSession {
  return { user: { id: user.id, role: user.role, organizationId: user.organizationId } };
}

describe("getRecentActivity", () => {
  const cleanupUsers: number[] = [];
  const cleanupProjects: number[] = [];

  afterEach(async () => {
    for (const id of cleanupProjects.splice(0)) await deleteTestProject(id);
    for (const id of cleanupUsers.splice(0)) await deleteTestUser(id);
  });

  it("rejects a carpenter session", async () => {
    const carpenter = await createTestUser({ role: "carpenter" });
    cleanupUsers.push(carpenter.id);
    await expect(getRecentActivity(carpenterSession(carpenter))).rejects.toThrow("Not authorized");
  });

  it("describes an ordinary logged entry as hours logged on the project, not a check-in", async () => {
    const owner = await createTestUser({ role: "owner" });
    cleanupUsers.push(owner.id);
    const carpenter = await createTestUser({ role: "carpenter" });
    cleanupUsers.push(carpenter.id);
    const project = await createTestProject();
    cleanupProjects.push(project.id);

    const [entry] = await db
      .insert(timeEntries)
      .values({
        organizationId: project.organizationId,
        userId: carpenter.id,
        projectId: project.id,
        type: "work",
        startedAt: new Date(),
        endedAt: new Date(),
      })
      .returning();

    try {
      const activity = await getRecentActivity(ownerSession(owner));
      const item = activity.find((a) => a.message.includes(carpenter.name));
      expect(item?.message).toBe(`${carpenter.name} loggede timer på ${project.name}`);
      expect(item?.message).not.toContain("tjekkede ind");
    } finally {
      await db.delete(timeEntries).where(eq(timeEntries.id, entry.id));
    }
  });

  it("labels an extra-work entry by its case title, not the underlying project, so it isn't mistaken for ordinary project work", async () => {
    const owner = await createTestUser({ role: "owner" });
    cleanupUsers.push(owner.id);
    const carpenter = await createTestUser({ role: "carpenter" });
    cleanupUsers.push(carpenter.id);
    const project = await createTestProject();
    cleanupProjects.push(project.id);
    const workCase = await createExtraWorkCase(ownerSession(owner), { projectId: project.id, title: "Opretning af tagflade" });

    try {
      await db.insert(timeEntries).values({
        organizationId: project.organizationId,
        userId: carpenter.id,
        projectId: project.id,
        extraWorkCaseId: workCase.id,
        type: "work",
        startedAt: new Date(),
        endedAt: new Date(),
        bonusEligible: false,
      });

      const activity = await getRecentActivity(ownerSession(owner));
      const item = activity.find((a) => a.message.includes(carpenter.name));
      expect(item?.message).toBe(`${carpenter.name} loggede ekstra arbejde: Opretning af tagflade (${project.name})`);
    } finally {
      await db.delete(timeEntries).where(eq(timeEntries.userId, carpenter.id));
      await db.delete(extraWorkCases).where(eq(extraWorkCases.id, workCase.id));
    }
  });
});

describe("organization boundary", () => {
  const cleanupUsers: number[] = [];
  const cleanupProjects: number[] = [];
  const cleanupOrgs: number[] = [];

  afterEach(async () => {
    for (const id of cleanupProjects.splice(0)) await deleteTestProject(id);
    for (const id of cleanupUsers.splice(0)) await deleteTestUser(id);
    for (const id of cleanupOrgs.splice(0)) await db.delete(organizations).where(eq(organizations.id, id));
  });

  it("never surfaces another organization's project or activity on the dashboard", async () => {
    const ownerA = await createTestUser({ role: "owner" });
    cleanupUsers.push(ownerA.id);

    const [orgB] = await db.insert(organizations).values({ name: "Org B (dashboard.test)" }).returning();
    cleanupOrgs.push(orgB.id);
    const carpenterB = await createTestUser({ role: "carpenter", organizationId: orgB.id });
    cleanupUsers.push(carpenterB.id);
    const projectB = await createTestProject({ organizationId: orgB.id, name: "Org B Project", status: "active" });
    cleanupProjects.push(projectB.id);

    const [entry] = await db
      .insert(timeEntries)
      .values({
        organizationId: orgB.id,
        userId: carpenterB.id,
        projectId: projectB.id,
        type: "work",
        startedAt: new Date(),
        endedAt: new Date(),
      })
      .returning();

    try {
      const progress = await getActiveProjectsWithProgress(ownerSession(ownerA));
      expect(progress.find((p) => p.id === projectB.id)).toBeUndefined();

      const activity = await getRecentActivity(ownerSession(ownerA));
      expect(activity.find((a) => a.message.includes(carpenterB.name))).toBeUndefined();
    } finally {
      await db.delete(timeEntries).where(eq(timeEntries.id, entry.id));
    }
  });
});

describe("getActiveProjectsBonusOverview", () => {
  const cleanupUsers: number[] = [];
  const cleanupProjects: number[] = [];
  const cleanupOrgs: number[] = [];

  afterEach(async () => {
    for (const id of cleanupProjects.splice(0)) await deleteTestProject(id);
    for (const id of cleanupUsers.splice(0)) await deleteTestUser(id);
    for (const id of cleanupOrgs.splice(0)) await db.delete(organizations).where(eq(organizations.id, id));
  });

  it("rejects a carpenter session", async () => {
    const carpenter = await createTestUser({ role: "carpenter" });
    cleanupUsers.push(carpenter.id);
    await expect(getActiveProjectsBonusOverview(sessionFor(carpenter))).rejects.toThrow("Not authorized");
  });

  it("includes only active top-level projects with a target set, split into on-track vs over-target by logged production minutes", async () => {
    // A dedicated org: getActiveProjectsBonusOverview scans every active,
    // top-level, targeted project in the caller's org and then looks each
    // one up again by id. On the shared default org, another concurrently
    // running test's own active+targeted fixture can be created and deleted
    // by its own cleanup in the gap between those two queries, surfacing
    // here as "Project not found" for a project this test never created.
    const [org] = await db.insert(organizations).values({ name: "Org (dashboard bonus-overview.test)" }).returning();
    cleanupOrgs.push(org.id);
    const owner = await createTestUser({ role: "owner", organizationId: org.id });
    cleanupUsers.push(owner.id);
    const carpenter = await createTestUser({ role: "carpenter", organizationId: org.id });
    cleanupUsers.push(carpenter.id);

    const onTrack = await createTestProject({ name: "Bonus Test On-Track", organizationId: org.id });
    cleanupProjects.push(onTrack.id);
    const overTarget = await createTestProject({ name: "Bonus Test Over", organizationId: org.id });
    cleanupProjects.push(overTarget.id);
    const untracked = await createTestProject({ name: "Bonus Test Untracked", organizationId: org.id });
    cleanupProjects.push(untracked.id);
    const notActive = await createTestProject({ name: "Bonus Test Planned", status: "planned", organizationId: org.id });
    cleanupProjects.push(notActive.id);

    await updateProjectTarget(sessionFor(owner), onTrack.id, 600); // 10t target
    await updateProjectTarget(sessionFor(owner), overTarget.id, 60); // 1t target
    await updateProjectTarget(sessionFor(owner), notActive.id, 600);
    // untracked: no target set, on purpose

    const now = new Date();
    const twoHoursAgo = new Date(now.getTime() - 120 * 60_000);
    const entries = await db
      .insert(timeEntries)
      .values([
        {
          organizationId: onTrack.organizationId,
          userId: carpenter.id,
          projectId: onTrack.id,
          type: "work",
          bonusEligible: true,
          startedAt: twoHoursAgo,
          endedAt: now,
        }, // 2t logged against a 10t target -> on-track, 8t potential bonus left
        {
          organizationId: overTarget.organizationId,
          userId: carpenter.id,
          projectId: overTarget.id,
          type: "work",
          bonusEligible: true,
          startedAt: twoHoursAgo,
          endedAt: now,
        }, // 2t logged against a 1t target -> 1t over
      ])
      .returning();

    try {
      const overview = await getActiveProjectsBonusOverview(sessionFor(owner));

      const onTrackRow = overview.projects.find((p) => p.id === onTrack.id);
      expect(onTrackRow?.status).toBe("on-track");
      expect(onTrackRow?.potentialBonusMinutes).toBe(480);

      const overRow = overview.projects.find((p) => p.id === overTarget.id);
      expect(overRow?.status).toBe("over-target");
      expect(overRow?.overTargetMinutes).toBe(60);

      expect(overview.projects.some((p) => p.id === untracked.id)).toBe(false);
      expect(overview.projects.some((p) => p.id === notActive.id)).toBe(false);
    } finally {
      for (const entry of entries) await db.delete(timeEntries).where(eq(timeEntries.id, entry.id));
    }
  });
});
