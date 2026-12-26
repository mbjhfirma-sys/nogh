import { describe, it, expect, afterEach } from "vitest";
import { eq } from "drizzle-orm";
import {
  createTestUser,
  createTestProject,
  deleteTestUser,
  deleteTestProject,
  deleteAllQaChecklistsForProject,
  deleteAllPhotosForProject,
} from "@/db/test-helpers";
import { qaChecklists } from "@/db/schema";
import { db } from "@/db";
import {
  createQaChecklist,
  addChecklistItem,
  getChecklistDetail,
  listChecklistsForProject,
  createNewChecklistVersion,
  sendQaChecklist,
  getQaChecklistByToken,
  signQaChecklistByToken,
  getStaleQaProjectIds,
  QA_CHECKLIST_NOT_DRAFT,
  QA_STALE_THRESHOLD_DAYS,
} from "./qa-checklists";
import { createProjectPhoto, updatePhotoTag } from "./photos";
import type { AppSession } from "./session";

const cleanupUsers: number[] = [];
const cleanupProjects: number[] = [];

afterEach(async () => {
  const projectIds = cleanupProjects.splice(0);
  await Promise.all(projectIds.map(deleteAllQaChecklistsForProject));
  await Promise.all(projectIds.map(deleteAllPhotosForProject));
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

describe("sendQaChecklist", () => {
  it("refuses to send with an unphotographed item, naming it", async () => {
    const owner = await createTestUser({ role: "owner" });
    cleanupUsers.push(owner.id);
    const project = await createTestProject();
    cleanupProjects.push(project.id);

    const checklist = await createQaChecklist(sessionFor(owner), project.id);
    await addChecklistItem(sessionFor(owner), checklist.id, "Tjek fundament");
    await expect(sendQaChecklist(sessionFor(owner), checklist.id)).rejects.toThrow(/Tjek fundament/);
  });

  it("succeeds once every item has at least one tagged photo", async () => {
    const owner = await createTestUser({ role: "owner" });
    cleanupUsers.push(owner.id);
    const project = await createTestProject();
    cleanupProjects.push(project.id);

    const checklist = await createQaChecklist(sessionFor(owner), project.id);
    const item = await addChecklistItem(sessionFor(owner), checklist.id, "Tjek fundament");
    const photo = await createProjectPhoto(sessionFor(owner), project.id, { blobUrl: "https://example/a.jpg" });
    await updatePhotoTag(sessionFor(owner), photo.id, { qaStatus: "ok", checklistItemId: item.id });

    const sent = await sendQaChecklist(sessionFor(owner), checklist.id);
    expect(sent.status).toBe("sent");
    expect(sent.accessToken).not.toBeNull();
  });

  it("is owner-only", async () => {
    const owner = await createTestUser({ role: "owner" });
    cleanupUsers.push(owner.id);
    const carpenter = await createTestUser({ role: "carpenter" });
    cleanupUsers.push(carpenter.id);
    const project = await createTestProject();
    cleanupProjects.push(project.id);
    const checklist = await createQaChecklist(sessionFor(owner), project.id);

    await expect(sendQaChecklist(sessionFor(carpenter), checklist.id)).rejects.toThrow("Not authorized");
  });
});

describe("getQaChecklistByToken / signQaChecklistByToken", () => {
  it("getQaChecklistByToken returns null for an unknown token", async () => {
    expect(await getQaChecklistByToken("not-a-real-token")).toBeNull();
  });

  it("getQaChecklistByToken returns the checklist with items and their tagged photos", async () => {
    const owner = await createTestUser({ role: "owner" });
    cleanupUsers.push(owner.id);
    const project = await createTestProject();
    cleanupProjects.push(project.id);

    const checklist = await createQaChecklist(sessionFor(owner), project.id);
    const item = await addChecklistItem(sessionFor(owner), checklist.id, "Tjek fundament");
    const photo = await createProjectPhoto(sessionFor(owner), project.id, { blobUrl: "https://example/a.jpg" });
    await updatePhotoTag(sessionFor(owner), photo.id, { qaStatus: "ok", checklistItemId: item.id });
    const sent = await sendQaChecklist(sessionFor(owner), checklist.id);

    const byToken = await getQaChecklistByToken(sent.accessToken!);
    expect(byToken?.projectName).toBe(project.name);
    expect(byToken?.items).toHaveLength(1);
    expect(byToken?.items[0].photos.map((p) => p.id)).toEqual([photo.id]);
  });

  it("signQaChecklistByToken is exactly-once", async () => {
    const owner = await createTestUser({ role: "owner" });
    cleanupUsers.push(owner.id);
    const project = await createTestProject();
    cleanupProjects.push(project.id);

    const checklist = await createQaChecklist(sessionFor(owner), project.id);
    const item = await addChecklistItem(sessionFor(owner), checklist.id, "Tjek fundament");
    const photo = await createProjectPhoto(sessionFor(owner), project.id, { blobUrl: "https://example/a.jpg" });
    await updatePhotoTag(sessionFor(owner), photo.id, { qaStatus: "ok", checklistItemId: item.id });
    const sent = await sendQaChecklist(sessionFor(owner), checklist.id);

    await signQaChecklistByToken(sent.accessToken!, "Kunde Navn", "1.2.3.4");
    await expect(signQaChecklistByToken(sent.accessToken!, "Kunde Navn", "1.2.3.4")).rejects.toThrow();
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

describe("getStaleQaProjectIds", () => {
  it("flags an active project with no QA checklist at all", async () => {
    const owner = await createTestUser({ role: "owner" });
    cleanupUsers.push(owner.id);
    const project = await createTestProject({ organizationId: owner.organizationId, status: "active" });
    cleanupProjects.push(project.id);

    const stale = await getStaleQaProjectIds(sessionFor(owner));
    expect(stale).toContain(project.id);
  });

  it("flags an active project whose sent checklist is overdue and unsigned", async () => {
    const owner = await createTestUser({ role: "owner" });
    cleanupUsers.push(owner.id);
    const project = await createTestProject({ organizationId: owner.organizationId, status: "active" });
    cleanupProjects.push(project.id);

    const checklist = await createQaChecklist(sessionFor(owner), project.id);
    const overdueSentAt = new Date(Date.now() - (QA_STALE_THRESHOLD_DAYS + 1) * 24 * 60 * 60 * 1000);
    await db
      .update(qaChecklists)
      .set({ status: "sent", accessToken: "tok-stale", sentAt: overdueSentAt })
      .where(eq(qaChecklists.id, checklist.id));

    const stale = await getStaleQaProjectIds(sessionFor(owner));
    expect(stale).toContain(project.id);
  });

  it("never flags a planned or completed project", async () => {
    const owner = await createTestUser({ role: "owner" });
    cleanupUsers.push(owner.id);
    const planned = await createTestProject({ organizationId: owner.organizationId, status: "planned" });
    cleanupProjects.push(planned.id);
    const completed = await createTestProject({ organizationId: owner.organizationId, status: "completed" });
    cleanupProjects.push(completed.id);

    const stale = await getStaleQaProjectIds(sessionFor(owner));
    expect(stale).not.toContain(planned.id);
    expect(stale).not.toContain(completed.id);
  });

  it("does not flag a project whose checklist is already signed", async () => {
    const owner = await createTestUser({ role: "owner" });
    cleanupUsers.push(owner.id);
    const project = await createTestProject({ organizationId: owner.organizationId, status: "active" });
    cleanupProjects.push(project.id);

    const checklist = await createQaChecklist(sessionFor(owner), project.id);
    const overdueSentAt = new Date(Date.now() - (QA_STALE_THRESHOLD_DAYS + 1) * 24 * 60 * 60 * 1000);
    await db
      .update(qaChecklists)
      .set({ status: "signed", accessToken: "tok-signed", sentAt: overdueSentAt, signedAt: new Date() })
      .where(eq(qaChecklists.id, checklist.id));

    const stale = await getStaleQaProjectIds(sessionFor(owner));
    expect(stale).not.toContain(project.id);
  });

  it("is owner-only", async () => {
    const owner = await createTestUser({ role: "owner" });
    cleanupUsers.push(owner.id);
    const carpenter = await createTestUser({ role: "carpenter", organizationId: owner.organizationId });
    cleanupUsers.push(carpenter.id);

    await expect(getStaleQaProjectIds(sessionFor(carpenter))).rejects.toThrow("Not authorized");
  });
});
