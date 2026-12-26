"use server";

import { put } from "@vercel/blob";
import { revalidatePath } from "next/cache";
import { requireOwnerSession } from "@/lib/data/session";
import { createProjectPhoto, updatePhotoTag, type ProjectPhoto } from "@/lib/data/photos";
import {
  createQaChecklist,
  addChecklistItem,
  sendQaChecklist,
  type QaChecklist,
  type QaChecklistItem,
} from "@/lib/data/qa-checklists";
import { draftQaChecklistItems } from "@/lib/ai/qa-checklist-draft";
import { isLikelyImageFile } from "@/lib/is-likely-image-file";
import { compressImage } from "@/lib/compress-image";
import { notifyChange } from "@/lib/realtime";

/** Parses the upload form's combined "task:<id>" / "extra:<id>" tag select into the two separate ids createProjectPhoto expects. */
function parseTag(tag: string | null): { taskId?: number; extraWorkCaseId?: number } {
  if (!tag) return {};
  const [kind, idStr] = tag.split(":");
  const id = Number(idStr);
  if (Number.isNaN(id)) return {};
  return kind === "task" ? { taskId: id } : kind === "extra" ? { extraWorkCaseId: id } : {};
}

export async function uploadPhotoAction(projectId: number, formData: FormData) {
  const session = await requireOwnerSession();
  const files = formData.getAll("file").filter((f): f is File => f instanceof File && f.size > 0);
  const note = formData.get("note") as string | null;
  const { taskId, extraWorkCaseId } = parseTag(formData.get("tag") as string | null);

  if (files.length === 0) {
    throw new Error("Vælg et billede");
  }
  for (const file of files) {
    if (!isLikelyImageFile(file)) {
      throw new Error("Kun billedfiler kan uploades her - brug Dokumenter til andre filtyper");
    }
  }

  // Sequential, not Promise.all: each upload already does its own CPU-bound
  // compression work, so running several at once just contends for the same
  // resources instead of actually finishing sooner.
  for (const [i, file] of files.entries()) {
    const { buffer, contentType } = await compressImage(file);
    const ext = contentType === "image/jpeg" ? "jpg" : (file.name.split(".").pop() ?? "bin");
    const baseName = file.name.replace(/\.[^./]+$/, "");
    // Index suffix: several same-named files in one batch would otherwise
    // collide if compression is fast enough to share a Date.now() millisecond.
    const blob = await put(`projects/${projectId}/photos/${Date.now()}-${i}-${baseName}.${ext}`, buffer, {
      access: "public",
      contentType,
    });
    await createProjectPhoto(session, projectId, { blobUrl: blob.url, note: note || undefined, taskId, extraWorkCaseId });
  }

  revalidatePath(`/projekter/${projectId}/kvalitetssikring`);
  notifyChange();
}

export type CreateQaChecklistResult = { data?: QaChecklist; error?: string };

export async function createQaChecklistAction(projectId: number): Promise<CreateQaChecklistResult> {
  const session = await requireOwnerSession();
  try {
    const checklist = await createQaChecklist(session, projectId);
    revalidatePath(`/projekter/${projectId}/kvalitetssikring`);
    notifyChange();
    return { data: checklist };
  } catch (err) {
    return { error: err instanceof Error ? err.message : "Kunne ikke oprette tjekliste" };
  }
}

export type AddChecklistItemResult = { data?: QaChecklistItem; error?: string };

export async function addChecklistItemAction(
  projectId: number,
  checklistId: number,
  description: string
): Promise<AddChecklistItemResult> {
  const session = await requireOwnerSession();
  try {
    const item = await addChecklistItem(session, checklistId, description);
    revalidatePath(`/projekter/${projectId}/kvalitetssikring`);
    notifyChange();
    return { data: item };
  } catch (err) {
    return { error: err instanceof Error ? err.message : "Kunne ikke tilføje punkt" };
  }
}

export type SendQaChecklistResult = { data?: QaChecklist; error?: string };

export async function sendQaChecklistAction(projectId: number, checklistId: number): Promise<SendQaChecklistResult> {
  const session = await requireOwnerSession();
  try {
    const checklist = await sendQaChecklist(session, checklistId);
    revalidatePath(`/projekter/${projectId}/kvalitetssikring`);
    notifyChange();
    return { data: checklist };
  } catch (err) {
    return { error: err instanceof Error ? err.message : "Kunne ikke sende rapport" };
  }
}

export type DraftQaChecklistItemsResult = { data?: { description: string }[]; noQuote?: true; error?: string };

export async function draftQaChecklistItemsAction(projectId: number): Promise<DraftQaChecklistItemsResult> {
  const session = await requireOwnerSession();
  try {
    const result = await draftQaChecklistItems(session.user.organizationId, projectId);
    if ("noQuote" in result) return { noQuote: true };
    return { data: result };
  } catch (err) {
    return { error: err instanceof Error ? err.message : "AI-generering af tjekliste mislykkedes" };
  }
}

export type UpdatePhotoTagResult = { data?: ProjectPhoto; error?: string };

export async function updatePhotoTagAction(
  projectId: number,
  photoId: number,
  data: { qaStatus?: "ok" | "deviation" | "not_relevant" | null; checklistItemId?: number | null; pairedPhotoId?: number | null }
): Promise<UpdatePhotoTagResult> {
  const session = await requireOwnerSession();
  try {
    const photo = await updatePhotoTag(session, photoId, data);
    revalidatePath(`/projekter/${projectId}/kvalitetssikring`);
    notifyChange();
    return { data: photo };
  } catch (err) {
    return { error: err instanceof Error ? err.message : "Kunne ikke opdatere billede" };
  }
}
