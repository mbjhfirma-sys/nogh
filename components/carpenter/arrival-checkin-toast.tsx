"use client";

import { useEffect, useRef, useState } from "react";
import { useRouter } from "next/navigation";
import { useToast } from "@/components/ui/toast";
import { saveMyDayEntriesAction } from "@/app/(carpenter)/hjem/actions";
import { callOrQueue, getQueuedPayloadBySupersedeKey } from "@/lib/offline-queue";
import { findArrivalMatch, type CheckinCandidate } from "@/lib/geolocation-checkin";
import type { DayEntryInput } from "@/lib/data/time-entries";
import { copenhagenDateString } from "@/lib/time";

type SavedEntry = { projectId: number | null; extraWorkCaseId: number | null; name: string; hours: number };
type Match = { projectId: number; projectName: string };

interface ArrivalCheckinToastProps {
  candidates: CheckinCandidate[];
  savedEntries: SavedEntry[];
  date: string;
}

/**
 * Optional convenience, never a blocking requirement: watches position only
 * while this page is open (no background geolocation - see the design
 * doc's own non-goal) and stays entirely silent, with no toast and no
 * console error, if geolocation is unavailable or the carpenter denies
 * permission. `watchPosition` is only ever called once per mount - a
 * dismissed match is tracked locally so it doesn't reappear on the next
 * position update, rather than by tearing down and re-registering the watch.
 */
export function ArrivalCheckinToast({ candidates, savedEntries, date }: ArrivalCheckinToastProps) {
  const router = useRouter();
  const { showToast } = useToast();
  const [match, setMatch] = useState<Match | null>(null);
  const dismissedProjectIdRef = useRef<number | null>(null);

  useEffect(() => {
    if (candidates.length === 0) return;
    if (typeof navigator === "undefined" || !navigator.geolocation) return;

    const watchId = navigator.geolocation.watchPosition(
      (position) => {
        const found = findArrivalMatch({ lat: position.coords.latitude, lng: position.coords.longitude }, candidates);
        if (found && found.projectId === dismissedProjectIdRef.current) return;
        setMatch(found);
      },
      () => {
        // Unavailable or denied - no-op, see the comment above.
      },
      { enableHighAccuracy: true }
    );

    return () => navigator.geolocation.clearWatch(watchId);
    // eslint-disable-next-line react-hooks/exhaustive-deps -- intentionally mount-only, see comment above.
  }, []);

  if (!match) return null;

  function handleDismiss() {
    dismissedProjectIdRef.current = match!.projectId;
    setMatch(null);
  }

  async function handleAccept() {
    const current = match!;
    // `date` was baked into the server-rendered HTML at render time. A page
    // served from an overnight-stale offline cache (final-review finding
    // C1) still carries that old value, which would otherwise log this GPS
    // check-in under the wrong calendar day - decline rather than guess.
    if (date !== copenhagenDateString(new Date())) {
      showToast("Siden er forældet - genindlæs appen for at tjekke ind", "error");
      dismissedProjectIdRef.current = current.projectId;
      setMatch(null);
      return;
    }
    const supersedeKey = `saveMyDayEntries:${date}`;
    // Merge against the latest not-yet-synced state if one is queued, not the
    // stale server snapshot `savedEntries` was loaded with - otherwise an
    // earlier offline save (to a different project, still queued) would be
    // overwritten when it eventually replays, since saveMyDayEntries does a
    // whole-day replace.
    const queued = await getQueuedPayloadBySupersedeKey<{ items: DayEntryInput[]; date?: string }>(supersedeKey);
    const baseItems: DayEntryInput[] =
      queued?.items ??
      savedEntries.map((e) =>
        e.extraWorkCaseId != null ? { extraWorkCaseId: e.extraWorkCaseId, hours: e.hours } : { projectId: e.projectId!, hours: e.hours }
      );
    const alreadyToday = baseItems.some((item) => item.projectId === current.projectId);
    if (!alreadyToday) {
      const items: DayEntryInput[] = [...baseItems, { projectId: current.projectId, hours: 1 }];
      try {
        await callOrQueue("saveMyDayEntries", { items, date }, (p) => saveMyDayEntriesAction(p.items, p.date), { supersedeKey });
        router.refresh();
        showToast(`1 time registreret på ${current.projectName}`);
      } catch {
        showToast("Kunne ikke tilføje projektet automatisk - tilføj det manuelt i stedet", "error");
      }
    }
    dismissedProjectIdRef.current = current.projectId;
    setMatch(null);
  }

  return (
    <div className="fixed bottom-4 left-4 right-4 z-50 flex items-center gap-3 rounded-lg bg-surface-container-lowest px-4 py-3 shadow-lg sm:left-auto sm:right-4 sm:w-96">
      <p className="flex-1 font-body-md text-body-md text-on-surface">Jeg er ankommet til {match.projectName}</p>
      <button
        type="button"
        onClick={handleAccept}
        className="shrink-0 rounded-lg bg-primary px-3 py-1.5 font-title-sm text-title-sm text-on-primary"
      >
        Tilføj
      </button>
      <button type="button" onClick={handleDismiss} aria-label="Luk" className="shrink-0 text-on-surface-variant">
        <span className="material-symbols-outlined">close</span>
      </button>
    </div>
  );
}
