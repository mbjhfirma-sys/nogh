import { requireOwnerSession } from "@/lib/data/session";
import { listProjectPhotos } from "@/lib/data/photos";
import { listTasks } from "@/lib/data/tasks";
import { listExtraWorkCasesForProject } from "@/lib/data/extra-work";
import { listChecklistsForProject, getChecklistDetail } from "@/lib/data/qa-checklists";
import { PhotoGallery } from "@/components/projects/photo-gallery";
import { ChecklistPanel } from "@/components/qa/checklist-panel";
import {
  uploadPhotoAction,
  createQaChecklistAction,
  addChecklistItemAction,
  sendQaChecklistAction,
  draftQaChecklistItemsAction,
  updatePhotoTagAction,
} from "./actions";

export default async function ProjectPhotosPage({
  params,
  searchParams,
}: {
  params: Promise<{ id: string }>;
  searchParams: Promise<{ taskId?: string; extraWorkCaseId?: string }>;
}) {
  const { id } = await params;
  const projectId = Number(id);
  const { taskId, extraWorkCaseId } = await searchParams;
  const session = await requireOwnerSession();

  const [photos, tasks, extraWorkCases, checklists] = await Promise.all([
    listProjectPhotos(session, projectId),
    listTasks(session, projectId),
    listExtraWorkCasesForProject(session, projectId),
    listChecklistsForProject(session, projectId),
  ]);

  // listChecklistsForProject orders desc by version, so [0] is the most
  // recent one - the only one the owner ever acts on from this page.
  const activeChecklist = checklists[0] ?? null;
  const checklistDetails = await Promise.all(checklists.map((c) => getChecklistDetail(session, c.id)));
  const allChecklistItems = checklistDetails.flatMap((c) => c.items);
  const activeItems = activeChecklist ? (checklistDetails.find((c) => c.id === activeChecklist.id)?.items ?? []) : [];
  // Only a draft's items can newly be assigned to a photo - a sent/signed
  // checklist's items stay visible (via allChecklistItems above, for
  // description lookups) but read-only.
  const editableChecklistItemIds = activeChecklist?.status === "draft" ? activeItems.map((i) => i.id) : [];

  const photoCountByItemId = new Map<number, number>();
  for (const photo of photos) {
    if (photo.checklistItemId != null) {
      photoCountByItemId.set(photo.checklistItemId, (photoCountByItemId.get(photo.checklistItemId) ?? 0) + 1);
    }
  }
  const checklistPanelItems = activeItems.map((item) => ({
    id: item.id,
    description: item.description,
    taggedPhotoCount: photoCountByItemId.get(item.id) ?? 0,
  }));

  const defaultTag = taskId ? `task:${taskId}` : extraWorkCaseId ? `extra:${extraWorkCaseId}` : undefined;

  return (
    <div className="space-y-6">
      <ChecklistPanel
        projectId={projectId}
        checklist={activeChecklist}
        items={checklistPanelItems}
        onCreateChecklist={createQaChecklistAction}
        onAddItem={addChecklistItemAction}
        onSendChecklist={sendQaChecklistAction}
        onDraftItems={draftQaChecklistItemsAction}
      />
      <PhotoGallery
        projectId={projectId}
        photos={photos}
        tasks={tasks}
        extraWorkCases={extraWorkCases}
        defaultTag={defaultTag}
        onUpload={uploadPhotoAction}
        checklistItems={allChecklistItems}
        editableChecklistItemIds={editableChecklistItemIds}
        onUpdatePhotoTag={updatePhotoTagAction}
      />
    </div>
  );
}
