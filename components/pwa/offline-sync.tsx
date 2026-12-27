"use client";

import { useEffect } from "react";
import { saveMyDayEntriesAction } from "@/app/(carpenter)/hjem/actions";
import { addNoteAction } from "@/app/(carpenter)/mine-projekter/[id]/noter/actions";
import { uploadPhotoAction } from "@/app/(carpenter)/mine-projekter/[id]/kvalitetssikring/actions";
import { buildPhotoFormData, type QueuedUploadPhotoPayload } from "@/components/carpenter/offline-photo-gallery";
import { drainQueue } from "@/lib/offline-queue";

/**
 * The one shared handler map for every queued action type across the app.
 * A single `online` listener (below) drains all of it, so a queued action
 * never depends on the carpenter happening to revisit the specific page
 * that knows how to replay it.
 */
export const offlineQueueHandlers: Record<string, (payload: unknown) => Promise<void>> = {
  saveMyDayEntries: async (payload) => {
    const { items, date } = payload as { items: Parameters<typeof saveMyDayEntriesAction>[0]; date?: string };
    await saveMyDayEntriesAction(items, date);
  },
  addNote: async (payload) => {
    const { projectId, body } = payload as { projectId: number; body: string };
    await addNoteAction(projectId, body);
  },
  uploadPhoto: async (payload) => {
    const uploadPayload = payload as QueuedUploadPhotoPayload;
    await uploadPhotoAction(uploadPayload.projectId, buildPhotoFormData(uploadPayload));
  },
};

/**
 * Owns the single `window` `online` listener that drains the offline queue
 * the moment connectivity returns. Mounted once in the carpenter layout
 * (sibling to ServiceWorkerRegistration/InstallPrompt/LiveUpdates) rather
 * than per-page, so it's never missed just because the user is looking at a
 * different tab than the one that originally queued the action.
 */
export function OfflineSync() {
  useEffect(() => {
    function drain() {
      drainQueue(offlineQueueHandlers).then(({ failed }) => {
        for (const { id, error } of failed) {
          console.error(`Offline queue entry ${id} failed to sync`, error);
        }
      });
    }

    function handleServiceWorkerMessage(event: MessageEvent) {
      if (event.data?.type === "offline-queue-sync") drain();
    }

    window.addEventListener("online", drain);
    // public/sw.js's "sync" listener (Background Sync API) can't reach this
    // page's IndexedDB-backed queue directly, so it posts this message to
    // ask for a drain instead - absent outside a browser that registered
    // the service worker, same graceful-degradation pattern as the other
    // components in components/pwa/.
    navigator.serviceWorker?.addEventListener("message", handleServiceWorkerMessage);
    return () => {
      window.removeEventListener("online", drain);
      navigator.serviceWorker?.removeEventListener("message", handleServiceWorkerMessage);
    };
  }, []);

  return null;
}
