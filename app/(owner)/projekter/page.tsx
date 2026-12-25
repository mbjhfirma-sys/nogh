import { requireOwnerSession } from "@/lib/data/session";
import { getProjectsOverview } from "@/lib/data/projects";
import { listCustomers } from "@/lib/data/customers";
import { getMondayOf } from "@/lib/calendar-week";
import { ProjectsListClient } from "@/components/projects/projects-list-client";

export default async function ProjectsPage() {
  const session = await requireOwnerSession();
  const weekStart = getMondayOf(new Date());
  const [projects, customers] = await Promise.all([getProjectsOverview(session, weekStart), listCustomers(session)]);
  return <ProjectsListClient projects={projects} customers={customers} />;
}
