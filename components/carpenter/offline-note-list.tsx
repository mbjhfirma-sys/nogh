"use client";

import { addNoteAction } from "@/app/(carpenter)/mine-projekter/[id]/noter/actions";
import { callOrQueue } from "@/lib/offline-queue";
import { NoteList } from "@/components/projects/note-list";

interface Note {
  id: number;
  body: string;
  userName: string;
  createdAt: Date;
}

/**
 * Carpenter-only wrapper around the shared NoteList (also used by the owner
 * side, which has no offline queue) - routes a note's submission through
 * callOrQueue so it's queued instead of lost when added offline.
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
    // Decided up front, same as components/carpenter/tally-card.tsx's
    // wasOffline capture: this is the only way to tell which path actually
    // ran, and thus what to return - callOrQueue itself resolves the same
    // way (void) regardless of which branch it took.
    if (navigator.onLine) {
      return addNoteAction(projectId, body);
    }
    await callOrQueue("addNote", { projectId, body }, (p) => addNoteAction(p.projectId, p.body).then(() => undefined));
    // Nothing reached the server yet, so there's no real note to return -
    // this is a client-only, this-session-only optimistic row (negative id
    // so it can never collide with a real server-assigned one) purely so
    // NoteList has something to prepend immediately.
    return { id: -Date.now(), body, userName, createdAt: new Date() };
  }

  return <NoteList projectId={projectId} initialNotes={initialNotes} onAdd={handleAdd} />;
}
