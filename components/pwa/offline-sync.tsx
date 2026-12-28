"use client";

import { useEffect } from "react";
import { saveMyDayEntriesAction } from "@/app/(carpenter)/hjem/actions";
import { addNoteAction } from "@/app/(carpenter)/mine-projekter/[id]/noter/actions";
import { uploadPhotoAction } from "@/app/(carpenter)/mine-projekter/[id]/kvalitetssikring/actions";
import { buildPhotoFormData, type QueuedUploadPhotoPayload } from "@/components/carpenter/offline-photo-gallery";
import { clearQueue, drainQueue } from "@/lib/offline-queue";
import { clearShellCache } from "@/lib/shell-cache";

// IndexedDB persists per-browser-origin across logout/login. On a shared
// device, a second carpenter logging in must never have the first
// carpenter's still-queued, not-yet-synced actions silently replay under
// their own session - see the user-switch check in OfflineSync below.
const LAST_USER_ID_KEY = "offline-queue-last-user-id";

// A queued action sits at `attempts: 0` ("pending", not "failing") until
// its first replay attempt. callOrQueue's online-fallback path (a live
// save that reported navigator.onLine=true but still threw, e.g. a flaky
// connection) can add one of these at any time, not just on a genuine
// online/offline transition or page load - without a periodic retry, it
// would otherwise sit there until the next real connectivity flip or
// reload, which could be never (final-review finding I4). A real network
// drain, unlike sync-status-badge.tsx's local IndexedDB-only status poll,
// so this interval is deliberately longer than that one's 5s.
export const DRAIN_POLL_INTERVAL_MS = 30000;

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
    const { projectId, body, idempotencyKey } = payload as { projectId: number; body: string; idempotencyKey?: string };
    await addNoteAction(projectId, body, idempotencyKey);
  },
  uploadPhoto: async (payload) => {
    const { projectId, file, note, tag, idempotencyKey } = payload as QueuedUploadPhotoPayload;
    await uploadPhotoAction(projectId, buildPhotoFormData({ files: [file], note, tag, idempotencyKey }));
  },
};

interface OfflineSyncProps {
  userId: string;
}

/**
 * Owns the single `window` `online` listener that drains the offline queue
 * the moment connectivity returns. Mounted once in the carpenter layout
 * (sibling to ServiceWorkerRegistration/InstallPrompt/LiveUpdates) rather
 * than per-page, so it's never missed just because the user is looking at a
 * different tab than the one that originally queued the action.
 */
export function OfflineSync({ userId }: OfflineSyncProps) {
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

    // Deliberately cheap: this does NOT track per-entry ownership, it just
    // refuses to carry any queue across a detected user switch. Must
    // complete before the mount-time drain below runs.
    async function clearQueueOnUserSwitchThenDrain() {
      const lastUserId = localStorage.getItem(LAST_USER_ID_KEY);
      if (lastUserId !== null && lastUserId !== userId) {
        // public/sw.js's shell cache (added for the offline-cold-start fix)
        // holds this browser's most recently rendered carpenter pages - on a
        // shared device, a second carpenter logging in must never have the
        // first carpenter's cached pages served to them offline, same
        // reasoning as clearing the IndexedDB queue just above. Awaited
        // directly via the Cache Storage API rather than posted to the
        // service worker's controller, which is null on an uncontrolled
        // page and would silently skip the clear forever.
        await Promise.all([clearQueue(), clearShellCache()]);
      }
      localStorage.setItem(LAST_USER_ID_KEY, userId);

      // Today, the queue only ever drains on an `online` *transition* event
      // or an SW message - if a carpenter closes the app offline and
      // reopens it later already online, no transition occurs (the browser
      // was already online when the page loaded), so nothing would drain it
      // until the next genuine online/offline flip, which could be never.
      if (navigator.onLine) drain();
    }
    clearQueueOnUserSwitchThenDrain();

    window.addEventListener("online", drain);
    // public/sw.js's "sync" listener (Background Sync API) can't reach this
    // page's IndexedDB-backed queue directly, so it posts this message to
    // ask for a drain instead - absent outside a browser that registered
    // the service worker, same graceful-degradation pattern as the other
    // components in components/pwa/.
    navigator.serviceWorker?.addEventListener("message", handleServiceWorkerMessage);
    const interval = setInterval(() => {
      if (navigator.onLine) drain();
    }, DRAIN_POLL_INTERVAL_MS);
    return () => {
      window.removeEventListener("online", drain);
      navigator.serviceWorker?.removeEventListener("message", handleServiceWorkerMessage);
      clearInterval(interval);
    };
  }, [userId]);

  return null;
}
