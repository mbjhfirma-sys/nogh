import { describe, it, expect, afterEach } from "vitest";
import { eq } from "drizzle-orm";
import { createTestUser, createTestProject, deleteTestUser, deleteTestProject, deleteAllNotesForProject } from "@/db/test-helpers";
import { organizations } from "@/db/schema";
import { db } from "@/db";
import { listProjectNotes, createProjectNote } from "./notes";
import type { AppSession } from "./session";

function sessionFor(user: { id: number; role: "owner" | "carpenter"; organizationId: number }): AppSession {
  return { user: { id: user.id, role: user.role, organizationId: user.organizationId } };
}

describe("organization boundary", () => {
  const cleanupUsers: number[] = [];
  const cleanupProjects: number[] = [];
  const cleanupOrgs: number[] = [];

  afterEach(async () => {
    const projectIds = cleanupProjects.splice(0);
    await Promise.all(projectIds.map(deleteAllNotesForProject));
    await Promise.all(projectIds.map(deleteTestProject));
    await Promise.all(cleanupUsers.splice(0).map(deleteTestUser));
    await Promise.all(cleanupOrgs.splice(0).map((id) => db.delete(organizations).where(eq(organizations.id, id))));
  });

  it("still serves the caller's own project while refusing another organization's", async () => {
    const ownerA = await createTestUser({ role: "owner" });
    cleanupUsers.push(ownerA.id);
    const projectA = await createTestProject({ organizationId: ownerA.organizationId, name: "Org A Project" });
    cleanupProjects.push(projectA.id);

    const [orgB] = await db.insert(organizations).values({ name: "Org B (notes.test)" }).returning();
    cleanupOrgs.push(orgB.id);
    const projectB = await createTestProject({ organizationId: orgB.id, name: "Org B Project" });
    cleanupProjects.push(projectB.id);

    const note = await createProjectNote(sessionFor(ownerA), projectA.id, "En note");
    const notes = await listProjectNotes(sessionFor(ownerA), projectA.id);
    expect(notes.map((n) => n.id)).toEqual([note.id]);

    await expect(listProjectNotes(sessionFor(ownerA), projectB.id)).rejects.toThrow("Project not found");
    await expect(createProjectNote(sessionFor(ownerA), projectB.id, "Sneaky note")).rejects.toThrow("Project not found");
  });
});
