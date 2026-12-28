"use client";

import type { ComponentProps } from "react";
import { uploadPhotoAction } from "@/app/(carpenter)/mine-projekter/[id]/kvalitetssikring/actions";
import { queueAction } from "@/lib/offline-queue";
import { generateId } from "@/lib/uuid";
import { PhotoGallery } from "@/components/projects/photo-gallery";

export interface QueuedUploadPhotoPayload {
  projectId: number;
  file: File;
  note: string | null;
  tag: string | null;
  // Generated once when the entry is queued (see handleUpload below) and
  // reused on every retry of this same entry - lets a retry of an upload
  // whose success response was lost (final-review finding I3) return the
  // original photo instead of inserting a duplicate.
  idempotencyKey: string;
}

/**
 * Shared by this file's live upload path and offline-sync.tsx's
 * "uploadPhoto" drain handler - the one place that knows how to turn a
 * queued entry's single `file` (wrapped in a one-element array here) or a
 * live multi-file batch back into the FormData uploadPhotoAction expects.
 * A queued payload stores the raw File/Blob itself (IndexedDB clones it
 * natively, no base64) rather than a live FormData instance, which isn't
 * structured-clone-able and so can't be put into IndexedDB at all.
 */
export function buildPhotoFormData({
  files,
  note,
  tag,
  idempotencyKey,
}: {
  files: File[];
  note: string | null;
  tag: string | null;
  idempotencyKey?: string;
}): FormData {
  const formData = new FormData();
  for (const file of files) formData.append("file", file);
  if (note) formData.append("note", note);
  if (tag) formData.append("tag", tag);
  if (idempotencyKey) formData.append("idempotencyKey", idempotencyKey);
  return formData;
}

type GalleryProps = ComponentProps<typeof PhotoGallery>;

/**
 * Carpenter-only wrapper around the shared PhotoGallery (also used by the
 * owner side, which has no offline queue) - queues an upload (one entry per
 * file, see buildPhotoFormData above) instead of losing it when submitted
 * offline.
 */
export function OfflinePhotoGallery({
  projectId,
  photos,
  tasks,
  extraWorkCases,
  defaultTag,
}: Pick<GalleryProps, "projectId" | "photos" | "tasks" | "extraWorkCases" | "defaultTag">) {
  async function handleUpload(projectId: number, formData: FormData) {
    const files = formData.getAll("file").filter((f): f is File => f instanceof File);
    const note = formData.get("note") as string | null;
    const tag = formData.get("tag") as string | null;

    if (navigator.onLine) {
      await uploadPhotoAction(projectId, buildPhotoFormData({ files, note, tag }));
      return;
    }

    // One queue entry per file, not one for the whole batch: a per-entry
    // retry (manual, via components/pwa/sync-status-badge.tsx, or the
    // automatic reconnect drain) must only ever resubmit the single file an
    // entry holds, never a sibling that already succeeded and was removed
    // from the queue by an earlier attempt.
    for (const file of files) {
      await queueAction("uploadPhoto", { projectId, file, note, tag, idempotencyKey: generateId() });
    }
  }

  return (
    <PhotoGallery
      projectId={projectId}
      photos={photos}
      tasks={tasks}
      extraWorkCases={extraWorkCases}
      defaultTag={defaultTag}
      onUpload={handleUpload}
    />
  );
}
