"use server";

import { requireSession } from "@/lib/data/session";
import {
  getProjectHoursTree,
  getProjectHoursDetail,
  type HoursFilter,
  type HoursTreeNode,
  type TimeEntryDetailRow,
} from "@/lib/data/projects";

export type ProjectHoursTreeResult = { tree: HoursTreeNode | null; error?: string };

/**
 * Read-only - no mutation occurs, so there is nothing to revalidatePath/
 * notifyChange. Uses requireSession, not requireOwnerSession: this action
 * backs the shared HoursTreeView component, which the carpenter Timer tab
 * (app/(carpenter)/mine-projekter/[id]/timer/page.tsx) also renders - both
 * underlying data functions already delegate their real authorization to
 * getProjectDetail (owner-or-assigned-carpenter), so restricting the action
 * itself to owners would incorrectly 401 a carpenter's own filter changes.
 */
export async function getProjectHoursTreeAction(projectId: number, filters: HoursFilter): Promise<ProjectHoursTreeResult> {
  const session = await requireSession();
  try {
    const tree = await getProjectHoursTree(session, projectId, filters);
    return { tree };
  } catch (err) {
    return { tree: null, error: err instanceof Error ? err.message : "Kunne ikke hente timer" };
  }
}

export type ProjectHoursDetailResult = { entries: TimeEntryDetailRow[]; error?: string };

export async function getProjectHoursDetailAction(projectId: number, filters: HoursFilter): Promise<ProjectHoursDetailResult> {
  const session = await requireSession();
  try {
    const entries = await getProjectHoursDetail(session, projectId, filters);
    return { entries };
  } catch (err) {
    return { entries: [], error: err instanceof Error ? err.message : "Kunne ikke hente detaljer" };
  }
}
