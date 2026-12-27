import { requireSession } from "@/lib/data/session";
import { listProjectNotes } from "@/lib/data/notes";
import { OfflineNoteList } from "@/components/carpenter/offline-note-list";

export default async function CarpenterProjectNotesPage({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  const projectId = Number(id);
  const session = await requireSession();
  const notes = await listProjectNotes(session, projectId);

  return <OfflineNoteList projectId={projectId} initialNotes={notes} userName={session.user.name ?? ""} />;
}
