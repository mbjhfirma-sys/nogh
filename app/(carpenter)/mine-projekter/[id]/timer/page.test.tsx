// The carpenter Timer tab gates on two independent checks (hasPermission +
// getProjectDetail's existing assignment check) - both must pass, and
// neither substitutes for the other (see the plan's Review Focus). There is
// no existing app/(carpenter)/mine-projekter/[id]/* page test to follow, so
// per the plan's own fallback this exercises the page's data dependencies
// directly rather than the Server Component itself.
import { describe, it, expect, afterEach } from "vitest";
import { eq } from "drizzle-orm";
import { db } from "@/db";
import { organizations, projectAssignments } from "@/db/schema";
import { createTestUser, createTestProject, deleteTestUser, deleteTestProject } from "@/db/test-helpers";
import { getProjectDetail } from "@/lib/data/projects";
import { hasPermission } from "@/lib/data/permissions";
import type { AppSession } from "@/lib/data/session";

const cleanupUsers: number[] = [];
const cleanupProjects: number[] = [];
const cleanupOrgs: number[] = [];

afterEach(async () => {
  for (const id of cleanupProjects.splice(0)) {
    await db.delete(projectAssignments).where(eq(projectAssignments.projectId, id));
    await deleteTestProject(id);
  }
  for (const id of cleanupUsers.splice(0)) await deleteTestUser(id);
  for (const id of cleanupOrgs.splice(0)) await db.delete(organizations).where(eq(organizations.id, id));
});

async function createOrg(name: string) {
  const [org] = await db.insert(organizations).values({ name }).returning();
  cleanupOrgs.push(org.id);
  return org;
}

function carpenterSession(user: { id: number; organizationId: number }, permissionKeys: string[]): AppSession {
  return { user: { id: user.id, role: "carpenter", organizationId: user.organizationId, permissionKeys } };
}

describe("carpenter Timer tab access control", () => {
  it("a carpenter assigned to the project, with economy.view granted, passes both checks", async () => {
    const org = await createOrg("Timer Tab Test Org A");
    const carpenter = await createTestUser({ role: "carpenter", organizationId: org.id });
    const project = await createTestProject({ organizationId: org.id });
    cleanupUsers.push(carpenter.id);
    cleanupProjects.push(project.id);
    await db.insert(projectAssignments).values({ organizationId: org.id, projectId: project.id, userId: carpenter.id });

    const session = carpenterSession(carpenter, ["economy.view"]);
    expect(hasPermission(session, "economy.view")).toBe(true);
    await expect(getProjectDetail(session, project.id)).resolves.toBeDefined();
  });

  it("a carpenter assigned to the project WITHOUT economy.view fails the permission check", async () => {
    const org = await createOrg("Timer Tab Test Org B");
    const carpenter = await createTestUser({ role: "carpenter", organizationId: org.id });
    const project = await createTestProject({ organizationId: org.id });
    cleanupUsers.push(carpenter.id);
    cleanupProjects.push(project.id);
    await db.insert(projectAssignments).values({ organizationId: org.id, projectId: project.id, userId: carpenter.id });

    const session = carpenterSession(carpenter, []);
    expect(hasPermission(session, "economy.view")).toBe(false);
  });

  it("a carpenter WITH economy.view but NOT assigned to this project still fails getProjectDetail's existing assignment check", async () => {
    const org = await createOrg("Timer Tab Test Org C");
    const carpenter = await createTestUser({ role: "carpenter", organizationId: org.id });
    const project = await createTestProject({ organizationId: org.id });
    cleanupUsers.push(carpenter.id);
    cleanupProjects.push(project.id);
    // Deliberately no project_assignments row for this carpenter/project.

    const session = carpenterSession(carpenter, ["economy.view"]);
    expect(hasPermission(session, "economy.view")).toBe(true);
    await expect(getProjectDetail(session, project.id)).rejects.toThrow();
  });
});
