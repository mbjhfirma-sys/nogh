"use client";

import { useCallback, useEffect, useState } from "react";
import { Badge } from "@/components/ui/badge";
import { useToast } from "@/components/ui/toast";
import { discardQueueEntry, getQueueStatus, listQueueEntries, retryQueueEntry, type QueuedAction } from "@/lib/offline-queue";
import { offlineQueueHandlers } from "@/components/pwa/offline-sync";
import { formatRelativeCopenhagen } from "@/lib/time";

// A local IndexedDB read, not a network call - cheap enough to poll, but no
// need to go faster than this; the online/offline listeners below catch a
// connectivity change immediately rather than waiting for the next tick.
const POLL_INTERVAL_MS = 5000;

const TYPE_LABELS: Record<string, string> = {
  saveMyDayEntries: "Timeregistrering",
  addNote: "Note",
  uploadPhoto: "Foto",
};

function typeLabel(type: string): string {
  return TYPE_LABELS[type] ?? type;
}

/**
 * Carpenter-wide sync-status indicator, mounted once in
 * app/(carpenter)/layout.tsx. Three states: offline, a healthy pending queue
 * (first attempt not yet made), or a failing queue (the server has rejected
 * at least one replay, e.g. the carpenter's assignment to that project was
 * removed while they were offline) - these are visually and textually
 * distinct so a stuck entry doesn't look identical to a normal pending one
 * forever. Renders nothing once online with an empty queue.
 *
 * Any entry with `attempts > 0` gets manual retry/discard controls in a
 * panel toggled by clicking the badge - deliberately not gated behind a
 * "permanently failed after N attempts" threshold, since the server gives
 * no signal distinguishing a transient failure from one that will never
 * succeed (see the plan's Design decisions). The panel only opens for the
 * failing state; a pending-only badge stays a plain, non-interactive badge.
 */
export function SyncStatusBadge() {
  const { showToast } = useToast();
  const [isOnline, setIsOnline] = useState(true);
  const [status, setStatus] = useState({ pending: 0, failing: 0 });
  const [panelOpen, setPanelOpen] = useState(false);
  const [failingEntries, setFailingEntries] = useState<QueuedAction[]>([]);

  const refresh = useCallback(() => {
    getQueueStatus().then(setStatus);
  }, []);

  const refreshFailingEntries = useCallback(() => {
    listQueueEntries().then((entries) => setFailingEntries(entries.filter((e) => (e.attempts ?? 0) > 0)));
  }, []);

  useEffect(() => {
    function handleOnline() {
      setIsOnline(true);
      refresh();
    }

    function handleOffline() {
      setIsOnline(false);
    }

    setIsOnline(navigator.onLine);
    refresh();

    const interval = setInterval(refresh, POLL_INTERVAL_MS);
    window.addEventListener("online", handleOnline);
    window.addEventListener("offline", handleOffline);
    return () => {
      clearInterval(interval);
      window.removeEventListener("online", handleOnline);
      window.removeEventListener("offline", handleOffline);
    };
  }, [refresh]);

  useEffect(() => {
    if (panelOpen) refreshFailingEntries();
  }, [panelOpen, refreshFailingEntries]);

  async function handleRetry(id: string) {
    const result = await retryQueueEntry(id, offlineQueueHandlers);
    showToast(result.ok ? "Synkroniseret" : "Kunne ikke synkronisere - prøv igen senere", result.ok ? "success" : "error");
    refresh();
    refreshFailingEntries();
  }

  async function handleDiscard(id: string) {
    await discardQueueEntry(id);
    showToast("Slettet");
    refresh();
    refreshFailingEntries();
  }

  let label: string | null = null;
  let variant: "neutral" | "error" = "neutral";
  if (!isOnline) {
    label = "Offline";
  } else if (status.failing > 0) {
    label = `Synkroniseringsfejl (${status.failing})`;
    variant = "error";
  } else if (status.pending > 0) {
    label = `Afventer synkronisering (${status.pending})`;
  }

  if (!label) return null;

  const isInteractive = isOnline && status.failing > 0;

  return (
    <div role="status" className="fixed top-2 inset-x-0 lg:left-64 z-20 flex flex-col items-center gap-2 pointer-events-none">
      {isInteractive ? (
        <button type="button" onClick={() => setPanelOpen((open) => !open)} className="pointer-events-auto">
          <Badge variant={variant} className="shadow-md">
            {label}
          </Badge>
        </button>
      ) : (
        <Badge variant={variant} className="pointer-events-auto shadow-md">
          {label}
        </Badge>
      )}

      {isInteractive && panelOpen && (
        <div className="pointer-events-auto bg-surface-container-lowest border border-outline-variant rounded-xl shadow-lg p-3 w-[320px] max-w-[90vw] flex flex-col gap-2">
          <p className="font-label-md text-label-md text-on-surface-variant font-bold uppercase tracking-wider">
            Mislykkede synkroniseringer
          </p>
          {failingEntries.map((entry) => (
            <div key={entry.id} className="flex items-center justify-between gap-2 bg-surface-container-low rounded-lg px-3 py-2">
              <div className="min-w-0">
                <p className="font-body-md text-body-md text-on-surface font-semibold">{typeLabel(entry.type)}</p>
                <p className="font-label-md text-label-md text-on-surface-variant">
                  {formatRelativeCopenhagen(new Date(entry.queuedAt))} · {entry.attempts} forsøg
                </p>
              </div>
              <div className="flex items-center gap-2 shrink-0">
                <button
                  type="button"
                  onClick={() => handleRetry(entry.id)}
                  className="font-label-md text-label-md text-primary font-bold underline"
                >
                  Prøv igen
                </button>
                <button
                  type="button"
                  onClick={() => handleDiscard(entry.id)}
                  className="font-label-md text-label-md text-error font-bold underline"
                >
                  Slet
                </button>
              </div>
            </div>
          ))}
        </div>
      )}
    </div>
  );
}
