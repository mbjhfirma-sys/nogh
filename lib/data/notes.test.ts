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

describe("idempotencyKey (offline-queue note replay)", () => {
  const cleanupUsers: number[] = [];
  const cleanupProjects: number[] = [];

  afterEach(async () => {
    const projectIds = cleanupProjects.splice(0);
    await Promise.all(projectIds.map(deleteAllNotesForProject));
    await Promise.all(projectIds.map(deleteTestProject));
    await Promise.all(cleanupUsers.splice(0).map(deleteTestUser));
  });

  async function setup() {
    const owner = await createTestUser({ role: "owner" });
    cleanupUsers.push(owner.id);
    const project = await createTestProject({ organizationId: owner.organizationId, name: "Idempotency test project" });
    cleanupProjects.push(project.id);
    return { owner, project };
  }

  it("a fresh idempotencyKey inserts a new note as usual", async () => {
    const { owner, project } = await setup();

    const note = await createProjectNote(sessionFor(owner), project.id, "Første note", "key-1");

    const notes = await listProjectNotes(sessionFor(owner), project.id);
    expect(notes.map((n) => n.id)).toEqual([note.id]);
    expect(notes[0].body).toBe("Første note");
  });

  it("replaying the same idempotencyKey returns the original note instead of creating a second one", async () => {
    const { owner, project } = await setup();

    const first = await createProjectNote(sessionFor(owner), project.id, "Husk skruer", "key-replay");
    const replayed = await createProjectNote(sessionFor(owner), project.id, "Husk skruer", "key-replay");

    expect(replayed.id).toBe(first.id);
    const notes = await listProjectNotes(sessionFor(owner), project.id);
    expect(notes.length).toBe(1);
  });

  it("omitting idempotencyKey still inserts normally (existing behavior unaffected)", async () => {
    const { owner, project } = await setup();

    await createProjectNote(sessionFor(owner), project.id, "Note uden nøgle");
    await createProjectNote(sessionFor(owner), project.id, "Endnu en note uden nøgle");

    const notes = await listProjectNotes(sessionFor(owner), project.id);
    expect(notes.length).toBe(2);
  });

  it("two different idempotencyKeys on the same project both insert, independently", async () => {
    const { owner, project } = await setup();

    await createProjectNote(sessionFor(owner), project.id, "Note A", "key-a");
    await createProjectNote(sessionFor(owner), project.id, "Note B", "key-b");

    const notes = await listProjectNotes(sessionFor(owner), project.id);
    expect(notes.length).toBe(2);
  });
});
