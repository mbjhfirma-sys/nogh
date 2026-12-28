"use client";

import { addNoteAction } from "@/app/(carpenter)/mine-projekter/[id]/noter/actions";
import { queueAction } from "@/lib/offline-queue";
import { generateId } from "@/lib/uuid";
import { NoteList } from "@/components/projects/note-list";

interface Note {
  id: number;
  body: string;
  userName: string;
  createdAt: Date;
}

/**
 * Carpenter-only wrapper around the shared NoteList (also used by the owner
 * side, which has no offline queue) - queues a note's submission instead of
 * losing it when added offline, or when added while reportedly online but
 * the live save still fails (navigator.onLine is an unreliable signal on
 * flaky job-site networks - NoteList itself has no catch around its own
 * onAdd call, so an uncaught failure here would otherwise throw inside its
 * startTransition with no toast, no queueing, and the typed text already
 * cleared).
 */
export function OfflineNoteList({
  projectId,
  initialNotes,
  userName,
}: {
  projectId: number;
  initialNotes: Note[];
  userName: string;
}) {
  async function handleAdd(projectId: number, body: string): Promise<Note> {
    // Generated once per submission, reused for both a live attempt and its
    // queued fallback below, so a retry of the queued entry can never create
    // a second note for this one attempt even if the live call's insert
    // actually succeeded server-side before the client saw it fail.
    const idempotencyKey = generateId();

    if (navigator.onLine) {
      try {
        return await addNoteAction(projectId, body, idempotencyKey);
      } catch {
        // Falls through to the same queued fallback as being offline from
        // the start - never rethrows up into NoteList's uncaught transition.
      }
    }

    await queueAction("addNote", { projectId, body, idempotencyKey });
    // Nothing reached the server yet, so there's no real note to return -
    // this is a client-only, this-session-only optimistic row (negative id
    // so it can never collide with a real server-assigned one) purely so
    // NoteList has something to prepend immediately.
    return { id: -Date.now(), body, userName, createdAt: new Date() };
  }

  return <NoteList projectId={projectId} initialNotes={initialNotes} onAdd={handleAdd} />;
}
