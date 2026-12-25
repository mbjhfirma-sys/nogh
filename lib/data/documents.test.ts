import { describe, it, expect, afterEach } from "vitest";
import { eq } from "drizzle-orm";
import { createTestUser, createTestProject, deleteTestUser, deleteTestProject, deleteAllDocumentsForProject } from "@/db/test-helpers";
import { organizations } from "@/db/schema";
import { db } from "@/db";
import { listProjectDocuments, createProjectDocument } from "./documents";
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
    await Promise.all(projectIds.map(deleteAllDocumentsForProject));
    await Promise.all(projectIds.map(deleteTestProject));
    await Promise.all(cleanupUsers.splice(0).map(deleteTestUser));
    await Promise.all(cleanupOrgs.splice(0).map((id) => db.delete(organizations).where(eq(organizations.id, id))));
  });

  it("still serves the caller's own project while refusing another organization's", async () => {
    const ownerA = await createTestUser({ role: "owner" });
    cleanupUsers.push(ownerA.id);
    const projectA = await createTestProject({ organizationId: ownerA.organizationId, name: "Org A Project" });
    cleanupProjects.push(projectA.id);

    const [orgB] = await db.insert(organizations).values({ name: "Org B (documents.test)" }).returning();
    cleanupOrgs.push(orgB.id);
    const projectB = await createTestProject({ organizationId: orgB.id, name: "Org B Project" });
    cleanupProjects.push(projectB.id);

    const document = await createProjectDocument(sessionFor(ownerA), projectA.id, {
      blobUrl: "https://blob.test/a.pdf",
      filename: "a.pdf",
    });
    const docs = await listProjectDocuments(sessionFor(ownerA), projectA.id);
    expect(docs.map((d) => d.id)).toEqual([document.id]);

    await expect(listProjectDocuments(sessionFor(ownerA), projectB.id)).rejects.toThrow("Project not found");
    await expect(
      createProjectDocument(sessionFor(ownerA), projectB.id, { blobUrl: "https://blob.test/b.pdf", filename: "b.pdf" })
    ).rejects.toThrow("Project not found");
  });
});
