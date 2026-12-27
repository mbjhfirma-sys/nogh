"use client";

import { useEffect, useState } from "react";
import { Badge } from "@/components/ui/badge";
import { getQueueStatus } from "@/lib/offline-queue";

// A local IndexedDB read, not a network call - cheap enough to poll, but no
// need to go faster than this; the online/offline listeners below catch a
// connectivity change immediately rather than waiting for the next tick.
const POLL_INTERVAL_MS = 5000;

/**
 * Carpenter-wide sync-status indicator, mounted once in
 * app/(carpenter)/layout.tsx. Three states: offline, a healthy pending queue
 * (first attempt not yet made), or a permanently-failing queue (the server
 * has rejected at least one replay, e.g. the carpenter's assignment to that
 * project was removed while they were offline) - these are visually and
 * textually distinct so a stuck entry doesn't look identical to a normal
 * pending one forever. Renders nothing once online with an empty queue.
 */
export function SyncStatusBadge() {
  const [isOnline, setIsOnline] = useState(true);
  const [status, setStatus] = useState({ pending: 0, failing: 0 });

  useEffect(() => {
    function refresh() {
      getQueueStatus().then(setStatus);
    }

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
  }, []);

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

  return (
    <div
      role="status"
      className="fixed top-2 inset-x-0 lg:left-64 z-20 flex justify-center pointer-events-none"
    >
      <Badge variant={variant} className="pointer-events-auto shadow-md">
        {label}
      </Badge>
    </div>
  );
}
