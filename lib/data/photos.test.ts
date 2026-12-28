import { describe, it, expect, afterEach } from "vitest";
import { eq } from "drizzle-orm";
import {
  createTestUser,
  createTestProject,
  deleteTestUser,
  deleteTestProject,
  deleteAllPhotosForProject,
  deleteAllTasksForProject,
  deleteAllAssignmentsForProject,
  deleteAllQaChecklistsForProject,
} from "@/db/test-helpers";
import { projectPhotos, projectAssignments, extraWorkCases, organizations, qaChecklists } from "@/db/schema";
import { db } from "@/db";
import { listProjectPhotos, createProjectPhoto, updatePhotoTag } from "./photos";
import { createProject } from "./projects";
import { createTask } from "./tasks";
import { createExtraWorkCase } from "./extra-work";
import { createQaChecklist, addChecklistItem, QA_CHECKLIST_NOT_DRAFT } from "./qa-checklists";
import type { AppSession } from "./session";

const cleanupUsers: number[] = [];
const cleanupProjects: number[] = [];

afterEach(async () => {
  const projectIds = cleanupProjects.splice(0);
  await Promise.all(projectIds.map(deleteAllQaChecklistsForProject));
  await Promise.all(projectIds.map(deleteAllPhotosForProject));
  await Promise.all(projectIds.map(deleteAllTasksForProject));
  await Promise.all(projectIds.map(deleteAllAssignmentsForProject));
  await Promise.all(projectIds.map(deleteTestProject));
  await Promise.all(cleanupUsers.splice(0).map(deleteTestUser));
});

function sessionFor(user: { id: number; role: "owner" | "carpenter"; organizationId: number }): AppSession {
  return { user: { id: user.id, role: user.role, organizationId: user.organizationId } };
}

describe("idempotencyKey (offline-queue photo upload replay, final-review finding I3)", () => {
  const cleanupUsers: number[] = [];
  const cleanupProjects: number[] = [];

  afterEach(async () => {
    const projectIds = cleanupProjects.splice(0);
    await Promise.all(projectIds.map(deleteAllPhotosForProject));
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

  it("a fresh idempotencyKey inserts a new photo as usual", async () => {
    const { owner, project } = await setup();

    const photo = await createProjectPhoto(sessionFor(owner), project.id, { blobUrl: "https://blob.test/a.jpg" }, "photo-key-1");

    const photos = await listProjectPhotos(sessionFor(owner), project.id);
    expect(photos.map((p) => p.id)).toEqual([photo.id]);
  });

  it("replaying the same idempotencyKey returns the original photo instead of inserting a second one", async () => {
    const { owner, project } = await setup();

    const first = await createProjectPhoto(sessionFor(owner), project.id, { blobUrl: "https://blob.test/a.jpg" }, "photo-key-replay");
    const replayed = await createProjectPhoto(sessionFor(owner), project.id, { blobUrl: "https://blob.test/a.jpg" }, "photo-key-replay");

    expect(replayed.id).toBe(first.id);
    const photos = await listProjectPhotos(sessionFor(owner), project.id);
    expect(photos.length).toBe(1);
  });

  it("omitting idempotencyKey still inserts normally (existing behavior unaffected)", async () => {
    const { owner, project } = await setup();

    await createProjectPhoto(sessionFor(owner), project.id, { blobUrl: "https://blob.test/a.jpg" });
    await createProjectPhoto(sessionFor(owner), project.id, { blobUrl: "https://blob.test/b.jpg" });

    const photos = await listProjectPhotos(sessionFor(owner), project.id);
    expect(photos.length).toBe(2);
  });

  it("two different idempotencyKeys on the same project both insert, independently", async () => {
    const { owner, project } = await setup();

    await createProjectPhoto(sessionFor(owner), project.id, { blobUrl: "https://blob.test/a.jpg" }, "photo-key-a");
    await createProjectPhoto(sessionFor(owner), project.id, { blobUrl: "https://blob.test/b.jpg" }, "photo-key-b");

    const photos = await listProjectPhotos(sessionFor(owner), project.id);
    expect(photos.length).toBe(2);
  });
});

describe("createProjectPhoto", () => {
  it("tags a photo to a task on the same project", async () => {
    const owner = await createTestUser({ role: "owner" });
    cleanupUsers.push(owner.id);
    const project = await createTestProject();
    cleanupProjects.push(project.id);
    const task = await createTask(sessionFor(owner), project.id, "Montering af vinduer");

    const photo = await createProjectPhoto(sessionFor(owner), project.id, { blobUrl: "https://blob.test/a.jpg", taskId: task.id });
    expect(photo.taskId).toBe(task.id);
    expect(photo.extraWorkCaseId).toBeNull();
  });

  it("rejects a task that belongs to a different project", async () => {
    const owner = await createTestUser({ role: "owner" });
    cleanupUsers.push(owner.id);
    const projectA = await createTestProject({ name: "Project A" });
    cleanupProjects.push(projectA.id);
    const projectB = await createTestProject({ name: "Project B" });
    cleanupProjects.push(projectB.id);
    const taskOnB = await createTask(sessionFor(owner), projectB.id, "Opgave på B");

    await expect(
      createProjectPhoto(sessionFor(owner), projectA.id, { blobUrl: "https://blob.test/a.jpg", taskId: taskOnB.id })
    ).rejects.toThrow("Opgave findes ikke på dette projekt");
  });

  it("tags a photo to an extra-work case belonging to an ancestor Etape (tree-wide scoping)", async () => {
    const owner = await createTestUser({ role: "owner" });
    cleanupUsers.push(owner.id);
    const top = await createTestProject({ name: "Søndervænget" });
    cleanupProjects.push(top.id);
    const etape = await createProject(sessionFor(owner), { name: "Etape 1", parentProjectId: top.id });
    const blok = await createProject(sessionFor(owner), { name: "Blok 1", parentProjectId: etape.id });
    const workCase = await createExtraWorkCase(sessionFor(owner), { projectId: etape.id, title: "Flyt døråbning" });

    try {
      const photo = await createProjectPhoto(sessionFor(owner), blok.id, {
        blobUrl: "https://blob.test/a.jpg",
        extraWorkCaseId: workCase.id,
      });
      expect(photo.extraWorkCaseId).toBe(workCase.id);
    } finally {
      await db.delete(extraWorkCases).where(eq(extraWorkCases.id, workCase.id));
      await deleteAllPhotosForProject(blok.id);
      await deleteTestProject(blok.id);
      await deleteTestProject(etape.id);
    }
  });

  it("rejects an extra-work case that belongs to an unrelated project", async () => {
    const owner = await createTestUser({ role: "owner" });
    cleanupUsers.push(owner.id);
    const projectA = await createTestProject({ name: "Project A" });
    cleanupProjects.push(projectA.id);
    const projectB = await createTestProject({ name: "Project B" });
    cleanupProjects.push(projectB.id);
    const caseOnB = await createExtraWorkCase(sessionFor(owner), { projectId: projectB.id, title: "Ekstra på B" });

    try {
      await expect(
        createProjectPhoto(sessionFor(owner), projectA.id, { blobUrl: "https://blob.test/a.jpg", extraWorkCaseId: caseOnB.id })
      ).rejects.toThrow("Ekstraopgave findes ikke på dette projekt");
    } finally {
      await db.delete(extraWorkCases).where(eq(extraWorkCases.id, caseOnB.id));
    }
  });

  it("rejects setting both taskId and extraWorkCaseId, before any insert is attempted", async () => {
    const owner = await createTestUser({ role: "owner" });
    cleanupUsers.push(owner.id);
    const project = await createTestProject();
    cleanupProjects.push(project.id);
    const task = await createTask(sessionFor(owner), project.id, "En opgave");
    const workCase = await createExtraWorkCase(sessionFor(owner), { projectId: project.id, title: "Ekstra" });

    try {
      await expect(
        createProjectPhoto(sessionFor(owner), project.id, { blobUrl: "https://blob.test/a.jpg", taskId: task.id, extraWorkCaseId: workCase.id })
      ).rejects.toThrow("Et billede kan kun tagges til én opgave eller ekstraopgave, ikke begge");

      const photos = await listProjectPhotos(sessionFor(owner), project.id);
      expect(photos).toHaveLength(0);
    } finally {
      await db.delete(extraWorkCases).where(eq(extraWorkCases.id, workCase.id));
    }
  });

  it("is rejected at the database level by the single-tag CHECK constraint, even bypassing the app guard", async () => {
    const owner = await createTestUser({ role: "owner" });
    cleanupUsers.push(owner.id);
    const project = await createTestProject();
    cleanupProjects.push(project.id);
    const task = await createTask(sessionFor(owner), project.id, "En opgave");
    const workCase = await createExtraWorkCase(sessionFor(owner), { projectId: project.id, title: "Ekstra" });

    try {
      await expect(
        db.insert(projectPhotos).values({
          organizationId: project.organizationId,
          projectId: project.id,
          userId: owner.id,
          blobUrl: "https://blob.test/a.jpg",
          taskId: task.id,
          extraWorkCaseId: workCase.id,
        })
      ).rejects.toThrow();
    } finally {
      await db.delete(extraWorkCases).where(eq(extraWorkCases.id, workCase.id));
    }
  });
});

describe("listProjectPhotos filters", () => {
  it("filters by taskId, extraWorkCaseId, uploaderId, and date range", async () => {
    const owner = await createTestUser({ role: "owner" });
    cleanupUsers.push(owner.id);
    const carpenter = await createTestUser({ role: "carpenter" });
    cleanupUsers.push(carpenter.id);
    const project = await createTestProject();
    cleanupProjects.push(project.id);
    await db.insert(projectAssignments).values({ projectId: project.id, userId: carpenter.id, organizationId: project.organizationId });
    const task = await createTask(sessionFor(owner), project.id, "En opgave");
    const workCase = await createExtraWorkCase(sessionFor(owner), { projectId: project.id, title: "Ekstra" });

    const taggedToTask = await createProjectPhoto(sessionFor(owner), project.id, { blobUrl: "https://blob.test/task.jpg", taskId: task.id });
    const taggedToCase = await createProjectPhoto(sessionFor(owner), project.id, {
      blobUrl: "https://blob.test/case.jpg",
      extraWorkCaseId: workCase.id,
    });
    const byCarpenter = await createProjectPhoto(sessionFor(carpenter), project.id, { blobUrl: "https://blob.test/carpenter.jpg" });

    try {
      const byTask = await listProjectPhotos(sessionFor(owner), project.id, { taskId: task.id });
      expect(byTask.map((p) => p.id)).toEqual([taggedToTask.id]);

      const byCase = await listProjectPhotos(sessionFor(owner), project.id, { extraWorkCaseId: workCase.id });
      expect(byCase.map((p) => p.id)).toEqual([taggedToCase.id]);

      const byUploader = await listProjectPhotos(sessionFor(owner), project.id, { uploaderId: carpenter.id });
      expect(byUploader.map((p) => p.id)).toEqual([byCarpenter.id]);

      const outOfRange = await listProjectPhotos(sessionFor(owner), project.id, { from: "2020-01-01", to: "2020-01-02" });
      expect(outOfRange).toHaveLength(0);
    } finally {
      await db.delete(extraWorkCases).where(eq(extraWorkCases.id, workCase.id));
    }
  });
});

describe("updatePhotoTag", () => {
  it("lets an assigned carpenter tag their own photo's qaStatus", async () => {
    const owner = await createTestUser({ role: "owner" });
    cleanupUsers.push(owner.id);
    const carpenter = await createTestUser({ role: "carpenter" });
    cleanupUsers.push(carpenter.id);
    const project = await createTestProject();
    cleanupProjects.push(project.id);
    await db.insert(projectAssignments).values({ projectId: project.id, userId: carpenter.id, organizationId: project.organizationId });

    const checklist = await createQaChecklist(sessionFor(owner), project.id);
    const item = await addChecklistItem(sessionFor(owner), checklist.id, "Tjek fundament");
    const photo = await createProjectPhoto(sessionFor(carpenter), project.id, { blobUrl: "https://example/a.jpg" });

    const tagged = await updatePhotoTag(sessionFor(carpenter), photo.id, { qaStatus: "ok", checklistItemId: item.id });
    expect(tagged.qaStatus).toBe("ok");
    expect(tagged.checklistItemId).toBe(item.id);
  });

  it("throws QA_CHECKLIST_NOT_DRAFT when the target checklist item's checklist is locked", async () => {
    const owner = await createTestUser({ role: "owner" });
    cleanupUsers.push(owner.id);
    const carpenter = await createTestUser({ role: "carpenter" });
    cleanupUsers.push(carpenter.id);
    const project = await createTestProject();
    cleanupProjects.push(project.id);
    await db.insert(projectAssignments).values({ projectId: project.id, userId: carpenter.id, organizationId: project.organizationId });

    const checklist = await createQaChecklist(sessionFor(owner), project.id);
    const item = await addChecklistItem(sessionFor(owner), checklist.id, "Tjek fundament");
    await db.update(qaChecklists).set({ status: "sent" }).where(eq(qaChecklists.id, checklist.id));
    const photo = await createProjectPhoto(sessionFor(carpenter), project.id, { blobUrl: "https://example/a.jpg" });

    await expect(updatePhotoTag(sessionFor(carpenter), photo.id, { checklistItemId: item.id })).rejects.toThrow(QA_CHECKLIST_NOT_DRAFT);
  });

  it("rejects a checklistItemId belonging to a different project's checklist", async () => {
    const owner = await createTestUser({ role: "owner" });
    cleanupUsers.push(owner.id);
    const projectA = await createTestProject({ name: "Project A" });
    cleanupProjects.push(projectA.id);
    const projectB = await createTestProject({ name: "Project B" });
    cleanupProjects.push(projectB.id);

    const checklistB = await createQaChecklist(sessionFor(owner), projectB.id);
    const itemOnB = await addChecklistItem(sessionFor(owner), checklistB.id, "Tjek fundament på B");
    const photoOnA = await createProjectPhoto(sessionFor(owner), projectA.id, { blobUrl: "https://example/a.jpg" });

    await expect(updatePhotoTag(sessionFor(owner), photoOnA.id, { checklistItemId: itemOnB.id })).rejects.toThrow(
      "QA-punkt findes ikke på dette projekt"
    );
  });

  it("rejects a pairedPhotoId belonging to a different project", async () => {
    const owner = await createTestUser({ role: "owner" });
    cleanupUsers.push(owner.id);
    const projectA = await createTestProject({ name: "Project A" });
    cleanupProjects.push(projectA.id);
    const projectB = await createTestProject({ name: "Project B" });
    cleanupProjects.push(projectB.id);

    const photoOnA = await createProjectPhoto(sessionFor(owner), projectA.id, { blobUrl: "https://example/a.jpg" });
    const photoOnB = await createProjectPhoto(sessionFor(owner), projectB.id, { blobUrl: "https://example/b.jpg" });

    await expect(updatePhotoTag(sessionFor(owner), photoOnA.id, { pairedPhotoId: photoOnB.id })).rejects.toThrow(
      "Billede findes ikke på dette projekt"
    );
  });
});

describe("organization boundary", () => {
  const cleanupUsers: number[] = [];
  const cleanupProjects: number[] = [];
  const cleanupOrgs: number[] = [];

  afterEach(async () => {
    const projectIds = cleanupProjects.splice(0);
    await Promise.all(projectIds.map(deleteAllPhotosForProject));
    await Promise.all(projectIds.map(deleteTestProject));
    await Promise.all(cleanupUsers.splice(0).map(deleteTestUser));
    await Promise.all(cleanupOrgs.splice(0).map((id) => db.delete(organizations).where(eq(organizations.id, id))));
  });

  it("still serves the caller's own project while refusing another organization's", async () => {
    const owner = await createTestUser({ role: "owner" });
    cleanupUsers.push(owner.id);
    const projectA = await createTestProject({ organizationId: owner.organizationId, name: "Org A Project" });
    cleanupProjects.push(projectA.id);

    const [orgB] = await db.insert(organizations).values({ name: "Org B (photos.test)" }).returning();
    cleanupOrgs.push(orgB.id);
    const projectB = await createTestProject({ organizationId: orgB.id, name: "Org B Project" });
    cleanupProjects.push(projectB.id);

    const photo = await createProjectPhoto(sessionFor(owner), projectA.id, { blobUrl: "https://blob.test/a.jpg" });
    const photos = await listProjectPhotos(sessionFor(owner), projectA.id);
    expect(photos.map((p) => p.id)).toEqual([photo.id]);

    await expect(listProjectPhotos(sessionFor(owner), projectB.id)).rejects.toThrow("Project not found");
    await expect(
      createProjectPhoto(sessionFor(owner), projectB.id, { blobUrl: "https://blob.test/b.jpg" })
    ).rejects.toThrow("Project not found");
  });
});
