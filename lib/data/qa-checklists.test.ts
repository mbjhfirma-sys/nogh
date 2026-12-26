import { describe, it, expect, afterEach } from "vitest";
import { eq } from "drizzle-orm";
import { createTestUser, createTestProject, deleteTestUser, deleteTestProject, deleteAllQaChecklistsForProject } from "@/db/test-helpers";
import { qaChecklists } from "@/db/schema";
import { db } from "@/db";
import {
  createQaChecklist,
  addChecklistItem,
  getChecklistDetail,
  listChecklistsForProject,
  createNewChecklistVersion,
  QA_CHECKLIST_NOT_DRAFT,
} from "./qa-checklists";
import type { AppSession } from "./session";

const cleanupUsers: number[] = [];
const cleanupProjects: number[] = [];

afterEach(async () => {
  const projectIds = cleanupProjects.splice(0);
  await Promise.all(projectIds.map(deleteAllQaChecklistsForProject));
  await Promise.all(projectIds.map(deleteTestProject));
  await Promise.all(cleanupUsers.splice(0).map(deleteTestUser));
});

function sessionFor(user: { id: number; role: "owner" | "carpenter"; organizationId: number }): AppSession {
  return { user: { id: user.id, role: user.role, organizationId: user.organizationId } };
}

describe("createQaChecklist", () => {
  it("is owner-only", async () => {
    const owner = await createTestUser({ role: "owner" });
    cleanupUsers.push(owner.id);
    const carpenter = await createTestUser({ role: "carpenter" });
    cleanupUsers.push(carpenter.id);
    const project = await createTestProject();
    cleanupProjects.push(project.id);

    await expect(createQaChecklist(sessionFor(carpenter), project.id)).rejects.toThrow("Not authorized");
  });

  it("creates an empty draft, version 1", async () => {
    const owner = await createTestUser({ role: "owner" });
    cleanupUsers.push(owner.id);
    const project = await createTestProject();
    cleanupProjects.push(project.id);

    const checklist = await createQaChecklist(sessionFor(owner), project.id);
    expect(checklist.version).toBe(1);
    expect(checklist.status).toBe("draft");
  });

  it("throws when a draft or sent checklist already exists for the project", async () => {
    const owner = await createTestUser({ role: "owner" });
    cleanupUsers.push(owner.id);
    const project = await createTestProject();
    cleanupProjects.push(project.id);

    await createQaChecklist(sessionFor(owner), project.id);
    await expect(createQaChecklist(sessionFor(owner), project.id)).rejects.toThrow();
  });

  it("does not block a new checklist once the existing one is signed", async () => {
    const owner = await createTestUser({ role: "owner" });
    cleanupUsers.push(owner.id);
    const project = await createTestProject();
    cleanupProjects.push(project.id);

    const first = await createQaChecklist(sessionFor(owner), project.id);
    await db.update(qaChecklists).set({ status: "signed" }).where(eq(qaChecklists.id, first.id));

    const second = await createQaChecklist(sessionFor(owner), project.id);
    expect(second.id).not.toBe(first.id);
  });
});

describe("addChecklistItem", () => {
  it("throws QA_CHECKLIST_NOT_DRAFT once the checklist is no longer a draft", async () => {
    const owner = await createTestUser({ role: "owner" });
    cleanupUsers.push(owner.id);
    const project = await createTestProject();
    cleanupProjects.push(project.id);

    const checklist = await createQaChecklist(sessionFor(owner), project.id);
    await db.update(qaChecklists).set({ status: "sent" }).where(eq(qaChecklists.id, checklist.id));

    await expect(addChecklistItem(sessionFor(owner), checklist.id, "Tjek fundament")).rejects.toThrow(QA_CHECKLIST_NOT_DRAFT);
  });

  it("appends items in position order", async () => {
    const owner = await createTestUser({ role: "owner" });
    cleanupUsers.push(owner.id);
    const project = await createTestProject();
    cleanupProjects.push(project.id);

    const checklist = await createQaChecklist(sessionFor(owner), project.id);
    const first = await addChecklistItem(sessionFor(owner), checklist.id, "Tjek fundament");
    const second = await addChecklistItem(sessionFor(owner), checklist.id, "Tjek tag");

    expect(first.position).toBe(0);
    expect(second.position).toBe(1);
  });

  it("is owner-only", async () => {
    const owner = await createTestUser({ role: "owner" });
    cleanupUsers.push(owner.id);
    const carpenter = await createTestUser({ role: "carpenter" });
    cleanupUsers.push(carpenter.id);
    const project = await createTestProject();
    cleanupProjects.push(project.id);
    const checklist = await createQaChecklist(sessionFor(owner), project.id);

    await expect(addChecklistItem(sessionFor(carpenter), checklist.id, "Tjek fundament")).rejects.toThrow("Not authorized");
  });
});

describe("createNewChecklistVersion", () => {
  it("throws when the source is still a draft", async () => {
    const owner = await createTestUser({ role: "owner" });
    cleanupUsers.push(owner.id);
    const project = await createTestProject();
    cleanupProjects.push(project.id);

    const checklist = await createQaChecklist(sessionFor(owner), project.id);
    await expect(createNewChecklistVersion(sessionFor(owner), checklist.id)).rejects.toThrow();
  });

  it("copies items into a fresh draft, version incremented", async () => {
    const owner = await createTestUser({ role: "owner" });
    cleanupUsers.push(owner.id);
    const project = await createTestProject();
    cleanupProjects.push(project.id);

    const checklist = await createQaChecklist(sessionFor(owner), project.id);
    await addChecklistItem(sessionFor(owner), checklist.id, "Tjek fundament");
    await db.update(qaChecklists).set({ status: "sent" }).where(eq(qaChecklists.id, checklist.id));

    const next = await createNewChecklistVersion(sessionFor(owner), checklist.id);
    expect(next.version).toBe(2);
    expect(next.status).toBe("draft");
    const detail = await getChecklistDetail(sessionFor(owner), next.id);
    expect(detail.items.map((i) => i.description)).toEqual(["Tjek fundament"]);
  });

  it("is owner-only", async () => {
    const owner = await createTestUser({ role: "owner" });
    cleanupUsers.push(owner.id);
    const carpenter = await createTestUser({ role: "carpenter" });
    cleanupUsers.push(carpenter.id);
    const project = await createTestProject();
    cleanupProjects.push(project.id);
    const checklist = await createQaChecklist(sessionFor(owner), project.id);
    await db.update(qaChecklists).set({ status: "sent" }).where(eq(qaChecklists.id, checklist.id));

    await expect(createNewChecklistVersion(sessionFor(carpenter), checklist.id)).rejects.toThrow("Not authorized");
  });
});

describe("getChecklistDetail", () => {
  it("returns the checklist with its items in position order", async () => {
    const owner = await createTestUser({ role: "owner" });
    cleanupUsers.push(owner.id);
    const project = await createTestProject();
    cleanupProjects.push(project.id);

    const checklist = await createQaChecklist(sessionFor(owner), project.id);
    await addChecklistItem(sessionFor(owner), checklist.id, "Tjek fundament");
    await addChecklistItem(sessionFor(owner), checklist.id, "Tjek tag");

    const detail = await getChecklistDetail(sessionFor(owner), checklist.id);
    expect(detail.items.map((i) => i.description)).toEqual(["Tjek fundament", "Tjek tag"]);
  });
});

describe("listChecklistsForProject", () => {
  it("lists every checklist version for the project", async () => {
    const owner = await createTestUser({ role: "owner" });
    cleanupUsers.push(owner.id);
    const project = await createTestProject();
    cleanupProjects.push(project.id);

    const checklist = await createQaChecklist(sessionFor(owner), project.id);
    await db.update(qaChecklists).set({ status: "signed" }).where(eq(qaChecklists.id, checklist.id));
    await createQaChecklist(sessionFor(owner), project.id);

    const all = await listChecklistsForProject(sessionFor(owner), project.id);
    expect(all).toHaveLength(2);
  });
});
