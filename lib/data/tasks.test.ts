import { describe, it, expect, afterEach } from "vitest";
import { eq } from "drizzle-orm";
import {
  createTestUser,
  createTestProject,
  deleteTestUser,
  deleteTestProject,
  deleteAllTasksForProject,
  deleteAllAssignmentsForProject,
} from "@/db/test-helpers";
import { projectAssignments, tasks, organizations } from "@/db/schema";
import { db } from "@/db";
import { listTasks, createTask, updateTaskStatus, reorderTasks } from "./tasks";
import type { AppSession } from "./session";

const cleanupUsers: number[] = [];
const cleanupProjects: number[] = [];
const cleanupOrgs: number[] = [];

afterEach(async () => {
  for (const id of cleanupProjects.splice(0)) {
    await deleteAllTasksForProject(id);
    await deleteAllAssignmentsForProject(id);
    await deleteTestProject(id);
  }
  for (const id of cleanupUsers.splice(0)) await deleteTestUser(id);
  // Orgs last: users/projects above still reference their organization_id
  // row until their own deletes above have committed.
  for (const id of cleanupOrgs.splice(0)) await db.delete(organizations).where(eq(organizations.id, id));
});

function ownerSession(user: { id: number; organizationId: number }): AppSession {
  return { user: { id: user.id, role: "owner", organizationId: user.organizationId } };
}
function carpenterSession(user: { id: number; organizationId: number }): AppSession {
  return { user: { id: user.id, role: "carpenter", organizationId: user.organizationId } };
}

describe("tasks data layer", () => {
  it("creates tasks with sequential positions, updates status, and reorders", async () => {
    const owner = await createTestUser({ role: "owner" });
    cleanupUsers.push(owner.id);
    const project = await createTestProject();
    cleanupProjects.push(project.id);

    const first = await createTask(ownerSession(owner), project.id, "Demonter tag");
    const second = await createTask(ownerSession(owner), project.id, "Monter undertag");
    expect(first.position).toBe(0);
    expect(second.position).toBe(1);

    const updated = await updateTaskStatus(ownerSession(owner), first.id, "completed");
    expect(updated.status).toBe("completed");

    const reordered = await reorderTasks(ownerSession(owner), project.id, [second.id, first.id]);
    expect(reordered.map((t) => t.id)).toEqual([second.id, first.id]);
    // Extended timeout: every mutation now scopes itself via getProjectDetail, which
    // adds DB round trips to an already round-trip-heavy test against remote Neon.
  }, 20000);

  it("rejects a carpenter not assigned to the project from listing tasks", async () => {
    const owner = await createTestUser({ role: "owner" });
    cleanupUsers.push(owner.id);
    const carpenter = await createTestUser({ role: "carpenter" });
    cleanupUsers.push(carpenter.id);
    const project = await createTestProject();
    cleanupProjects.push(project.id);
    await createTask(ownerSession(owner), project.id, "Demonter tag");

    await expect(listTasks(carpenterSession(carpenter), project.id)).rejects.toThrow("Not authorized");
  });

  it("allows an assigned carpenter to complete a task", async () => {
    const owner = await createTestUser({ role: "owner" });
    cleanupUsers.push(owner.id);
    const carpenter = await createTestUser({ role: "carpenter" });
    cleanupUsers.push(carpenter.id);
    const project = await createTestProject();
    cleanupProjects.push(project.id);
    await db.insert(projectAssignments).values({ projectId: project.id, userId: carpenter.id, organizationId: project.organizationId });
    const task = await createTask(ownerSession(owner), project.id, "Demonter tag");

    const updated = await updateTaskStatus(carpenterSession(carpenter), task.id, "completed");
    expect(updated.status).toBe("completed");
  });

  it("rejects an unassigned carpenter from completing a task", async () => {
    const owner = await createTestUser({ role: "owner" });
    cleanupUsers.push(owner.id);
    const carpenter = await createTestUser({ role: "carpenter" });
    cleanupUsers.push(carpenter.id);
    const project = await createTestProject();
    cleanupProjects.push(project.id);
    const task = await createTask(ownerSession(owner), project.id, "Demonter tag");

    await expect(updateTaskStatus(carpenterSession(carpenter), task.id, "completed")).rejects.toThrow(
      "Not authorized"
    );
  });
});

describe("organization boundary", () => {
  it("sets organizationId on created tasks", async () => {
    const owner = await createTestUser({ role: "owner" });
    cleanupUsers.push(owner.id);
    const project = await createTestProject();
    cleanupProjects.push(project.id);

    const task = await createTask(ownerSession(owner), project.id, "Demonter tag");
    expect(task.organizationId).toBe(owner.organizationId);
  });

  it("never lets reorderTasks move another organization's task, even smuggled into orderedIds", async () => {
    const owner = await createTestUser({ role: "owner" });
    cleanupUsers.push(owner.id);
    const project = await createTestProject();
    cleanupProjects.push(project.id);
    const ownTask = await createTask(ownerSession(owner), project.id, "Egen opgave");

    const [orgB] = await db.insert(organizations).values({ name: "Org B (tasks.test)" }).returning();
    cleanupOrgs.push(orgB.id);
    const ownerB = await createTestUser({ role: "owner", organizationId: orgB.id });
    cleanupUsers.push(ownerB.id);
    const projectB = await createTestProject({ organizationId: orgB.id, name: "Org B Project" });
    cleanupProjects.push(projectB.id);
    const taskB = await createTask(ownerSession(ownerB), projectB.id, "Org B opgave");

    await reorderTasks(ownerSession(owner), project.id, [taskB.id, ownTask.id]);

    const [untouched] = await db.select().from(tasks).where(eq(tasks.id, taskB.id));
    expect(untouched.position).toBe(0);
  });
});
