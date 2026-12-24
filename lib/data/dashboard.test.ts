import { describe, it, expect, afterEach } from "vitest";
import { eq } from "drizzle-orm";
import { getRecentActivity, getActiveProjectsWithProgress } from "./dashboard";
import { createExtraWorkCase } from "./extra-work";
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
