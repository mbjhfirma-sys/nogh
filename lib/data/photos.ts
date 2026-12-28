import { and, desc, eq, gte, lt } from "drizzle-orm";
import { db } from "@/db";
import { projectPhotos, users, tasks, extraWorkCases, qaChecklists, qaChecklistItems } from "@/db/schema";
import type { AppSession } from "./session";
import { getProjectDetail } from "./projects";
import { listExtraWorkCasesForProject } from "./extra-work";
import { copenhagenDateTimeToUTC } from "@/lib/time";
import { addDays } from "@/lib/calendar-week";
import { QA_CHECKLIST_NOT_DRAFT } from "./qa-checklists";

export type ProjectPhoto = typeof projectPhotos.$inferSelect;

export type PhotoFilter = {
  taskId?: number;
  extraWorkCaseId?: number;
  uploaderId?: number;
  from?: string; // Copenhagen date string, inclusive
  to?: string; // Copenhagen date string, inclusive
};

export async function listProjectPhotos(session: AppSession, projectId: number, filters: PhotoFilter = {}) {
  await getProjectDetail(session, projectId);

  const conditions = [eq(projectPhotos.projectId, projectId), eq(projectPhotos.organizationId, session.user.organizationId)];
  if (filters.taskId != null) conditions.push(eq(projectPhotos.taskId, filters.taskId));
  if (filters.extraWorkCaseId != null) conditions.push(eq(projectPhotos.extraWorkCaseId, filters.extraWorkCaseId));
  if (filters.uploaderId != null) conditions.push(eq(projectPhotos.userId, filters.uploaderId));
  if (filters.from) conditions.push(gte(projectPhotos.createdAt, copenhagenDateTimeToUTC(filters.from, "00:00")));
  if (filters.to) conditions.push(lt(projectPhotos.createdAt, copenhagenDateTimeToUTC(addDays(filters.to, 1), "00:00")));

  return db
    .select({
      id: projectPhotos.id,
      blobUrl: projectPhotos.blobUrl,
      note: projectPhotos.note,
      createdAt: projectPhotos.createdAt,
      userId: projectPhotos.userId,
      userName: users.name,
      taskId: projectPhotos.taskId,
      taskTitle: tasks.title,
      extraWorkCaseId: projectPhotos.extraWorkCaseId,
      extraWorkCaseTitle: extraWorkCases.title,
      qaStatus: projectPhotos.qaStatus,
      checklistItemId: projectPhotos.checklistItemId,
      pairedPhotoId: projectPhotos.pairedPhotoId,
    })
    .from(projectPhotos)
    .innerJoin(users, eq(projectPhotos.userId, users.id))
    .leftJoin(tasks, eq(projectPhotos.taskId, tasks.id))
    .leftJoin(extraWorkCases, eq(projectPhotos.extraWorkCaseId, extraWorkCases.id))
    .where(and(...conditions))
    .orderBy(desc(projectPhotos.createdAt));
}

export async function createProjectPhoto(
  session: AppSession,
  projectId: number,
  data: { blobUrl: string; note?: string; taskId?: number; extraWorkCaseId?: number },
  idempotencyKey?: string
) {
  await getProjectDetail(session, projectId);

  if (data.taskId != null && data.extraWorkCaseId != null) {
    throw new Error("Et billede kan kun tagges til én opgave eller ekstraopgave, ikke begge");
  }

  // taskId is scoped to exactly this project node - tasks have no tree-wide
  // precedent anywhere else in the app (unlike extraWorkCaseId below).
  if (data.taskId != null) {
    const [task] = await db
      .select({ id: tasks.id })
      .from(tasks)
      .where(
        and(
          eq(tasks.id, data.taskId),
          eq(tasks.projectId, projectId),
          eq(tasks.organizationId, session.user.organizationId)
        )
      )
      .limit(1);
    if (!task) throw new Error("Opgave findes ikke på dette projekt");
  }

  // extraWorkCaseId is scoped tree-wide (project/Etape/Blok), matching how
  // extra-work cases themselves are already resolved - reuse that existing
  // scoping rather than re-deriving the tree walk here.
  if (data.extraWorkCaseId != null) {
    const cases = await listExtraWorkCasesForProject(session, projectId);
    if (!cases.some((c) => c.id === data.extraWorkCaseId)) {
      throw new Error("Ekstraopgave findes ikke på dette projekt");
    }
  }

  const [inserted] = await db
    .insert(projectPhotos)
    .values({
      organizationId: session.user.organizationId,
      projectId,
      userId: session.user.id,
      blobUrl: data.blobUrl,
      note: data.note,
      taskId: data.taskId,
      extraWorkCaseId: data.extraWorkCaseId,
      idempotencyKey,
    })
    .onConflictDoNothing({ target: projectPhotos.idempotencyKey })
    .returning();
  if (inserted) return inserted;
  // A conflict only happens when idempotencyKey was set and already
  // matched an existing row (a retry replaying a queued upload whose
  // success response was lost - final-review finding I3) - return that
  // original row instead of silently returning nothing.
  const [existing] = await db
    .select()
    .from(projectPhotos)
    .where(and(eq(projectPhotos.idempotencyKey, idempotencyKey!), eq(projectPhotos.organizationId, session.user.organizationId)));
  return existing;
}

// Checking the item's owning checklist status, not the photo's own - a photo
// carries only checklistItemId, never a direct checklistId. Also requires
// the checklist to belong to the photo's own project: scoping by
// organizationId alone would let a photo on one project be tagged to a
// sibling project's checklist item, which would silently and confusingly
// count toward that other project's missing-photo check.
async function requireDraftChecklistForItem(checklistItemId: number, organizationId: number, projectId: number): Promise<void> {
  const [row] = await db
    .select({ status: qaChecklists.status })
    .from(qaChecklistItems)
    .innerJoin(qaChecklists, eq(qaChecklistItems.checklistId, qaChecklists.id))
    .where(
      and(
        eq(qaChecklistItems.id, checklistItemId),
        eq(qaChecklistItems.organizationId, organizationId),
        eq(qaChecklists.projectId, projectId)
      )
    )
    .limit(1);
  if (!row) throw new Error("QA-punkt findes ikke på dette projekt");
  if (row.status !== "draft") throw new Error(QA_CHECKLIST_NOT_DRAFT);
}

// pairedPhotoId has no status to lock, only a project boundary to enforce -
// same reasoning as requireDraftChecklistForItem above, for the same reason
// (a picker is expected to only ever offer same-project photos, but the
// data layer doesn't trust that blindly).
async function requirePhotoOnProject(photoId: number, organizationId: number, projectId: number): Promise<void> {
  const [row] = await db
    .select({ id: projectPhotos.id })
    .from(projectPhotos)
    .where(and(eq(projectPhotos.id, photoId), eq(projectPhotos.organizationId, organizationId), eq(projectPhotos.projectId, projectId)))
    .limit(1);
  if (!row) throw new Error("Billede findes ikke på dette projekt");
}

export async function updatePhotoTag(
  session: AppSession,
  photoId: number,
  data: { qaStatus?: "ok" | "deviation" | "not_relevant" | null; checklistItemId?: number | null; pairedPhotoId?: number | null }
): Promise<ProjectPhoto> {
  const organizationId = session.user.organizationId;

  const [existing] = await db
    .select()
    .from(projectPhotos)
    .where(and(eq(projectPhotos.id, photoId), eq(projectPhotos.organizationId, organizationId)))
    .limit(1);
  if (!existing) throw new Error("Photo not found");
  await getProjectDetail(session, existing.projectId);

  // Whichever checklist item ends up attached after this write - the new
  // one being set, or the photo's existing one when only qaStatus/
  // pairedPhotoId are changing - must belong to a still-draft checklist on
  // this same project.
  const targetChecklistItemId = data.checklistItemId !== undefined ? data.checklistItemId : existing.checklistItemId;
  if (targetChecklistItemId != null) {
    await requireDraftChecklistForItem(targetChecklistItemId, organizationId, existing.projectId);
  }
  if (data.pairedPhotoId != null) {
    await requirePhotoOnProject(data.pairedPhotoId, organizationId, existing.projectId);
  }

  const [updated] = await db
    .update(projectPhotos)
    .set({
      qaStatus: data.qaStatus,
      checklistItemId: data.checklistItemId,
      pairedPhotoId: data.pairedPhotoId,
    })
    .where(eq(projectPhotos.id, photoId))
    .returning();
  return updated;
}
