import { requireOwnerSession } from "@/lib/data/session";
import { getProjectsOverview } from "@/lib/data/projects";
import { listCustomers } from "@/lib/data/customers";
import { getStaleQaProjectIds } from "@/lib/data/qa-checklists";
import { getMondayOf } from "@/lib/calendar-week";
import { ProjectsListClient } from "@/components/projects/projects-list-client";

export default async function ProjectsPage() {
  const session = await requireOwnerSession();
  const weekStart = getMondayOf(new Date());
  const [projects, customers, staleProjectIds] = await Promise.all([
    getProjectsOverview(session, weekStart),
    listCustomers(session),
    getStaleQaProjectIds(session),
  ]);
  return <ProjectsListClient projects={projects} customers={customers} staleProjectIds={staleProjectIds} />;
}
