"use client";

import type { ComponentProps } from "react";
import { uploadPhotoAction } from "@/app/(carpenter)/mine-projekter/[id]/kvalitetssikring/actions";
import { callOrQueue } from "@/lib/offline-queue";
import { PhotoGallery } from "@/components/projects/photo-gallery";

export interface QueuedUploadPhotoPayload {
  projectId: number;
  files: File[];
  note: string | null;
  tag: string | null;
}

/**
 * Shared by this file's live/queued upload path and offline-sync.tsx's
 * "uploadPhoto" drain handler - the one place that knows how to turn the
 * queue's payload shape back into the FormData uploadPhotoAction expects.
 * The payload stores the raw File/Blob objects themselves (IndexedDB clones
 * them natively, no base64) rather than a live FormData instance, which
 * isn't structured-clone-able and so can't be put into IndexedDB at all.
 */
export function buildPhotoFormData({ files, note, tag }: QueuedUploadPhotoPayload): FormData {
  const formData = new FormData();
  for (const file of files) formData.append("file", file);
  if (note) formData.append("note", note);
  if (tag) formData.append("tag", tag);
  return formData;
}

type GalleryProps = ComponentProps<typeof PhotoGallery>;

/**
 * Carpenter-only wrapper around the shared PhotoGallery (also used by the
 * owner side, which has no offline queue) - routes an upload through
 * callOrQueue so it's queued instead of lost when submitted offline.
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
    await callOrQueue(
      "uploadPhoto",
      { projectId, files, note, tag },
      (payload) => uploadPhotoAction(payload.projectId, buildPhotoFormData(payload))
    );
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
