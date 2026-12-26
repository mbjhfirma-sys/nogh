import { notFound } from "next/navigation";
import { requireSession } from "@/lib/data/session";
import { hasPermission } from "@/lib/data/permissions";
import { getProjectHoursTree, getProjectAssignees } from "@/lib/data/projects";
import { listExtraWorkCasesForProject } from "@/lib/data/extra-work";
import { HoursTreeView } from "@/components/projects/hours-tree-view";

export default async function CarpenterProjectHoursPage({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  const projectId = Number(id);
  if (Number.isNaN(projectId)) notFound();

  const session = await requireSession();
  // Independent of the assignment check below - a grant never substitutes
  // for being assigned to this specific project (Review Focus).
  if (!hasPermission(session, "economy.view")) notFound();

  let hoursTree;
  let assignees;
  let extraWorkCases;
  try {
    // getProjectDetail (via getProjectHoursTree/getProjectAssignees/
    // listExtraWorkCasesForProject, all unchanged) is the existing
    // owner-or-assigned-carpenter gate - same try/catch pattern as this
    // route's parent layout.
    [hoursTree, assignees, extraWorkCases] = await Promise.all([
      getProjectHoursTree(session, projectId),
      getProjectAssignees(session, projectId),
      listExtraWorkCasesForProject(session, projectId),
    ]);
  } catch {
    notFound();
  }

  return (
    <div className="space-y-gutter">
      <HoursTreeView projectId={projectId} initialTree={hoursTree} carpenters={assignees} extraWorkCases={extraWorkCases} />
    </div>
  );
}
