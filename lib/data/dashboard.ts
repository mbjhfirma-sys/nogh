import { and, desc, eq, isNotNull, isNull, sql } from "drizzle-orm";
import { db } from "@/db";
import { timeEntries, projectPhotos, projectNotes, projects, tasks, users, extraWorkCases } from "@/db/schema";
import { formatCopenhagenTime, formatCopenhagenDayLabel } from "@/lib/time";
import { computeTimeBalance } from "@/lib/time-balance";
import { getProjectTimeTargetSplit } from "./projects";
import type { AppSession } from "./session";

function requireOwner(session: AppSession) {
  if (session.user.role !== "owner") {
    throw new Error("Not authorized");
  }
}

export type ActivityItem = {
  id: string;
  message: string;
  timeLabel: string;
  at: Date;
};

/**
 * Merges the three real, timestamped events this app already records
 * (logged hours, photo uploads, note additions) into one recency-ordered
 * feed. Task completion isn't included: `tasks` has no timestamp column.
 */
export async function getRecentActivity(session: AppSession, limit = 6): Promise<ActivityItem[]> {
  requireOwner(session);

  const [loggedHours, photos, notes] = await Promise.all([
    db
      .select({
        userName: users.name,
        projectName: projects.name,
        extraWorkCaseTitle: extraWorkCases.title,
        at: timeEntries.startedAt,
      })
      .from(timeEntries)
      .innerJoin(users, eq(timeEntries.userId, users.id))
      .innerJoin(projects, eq(timeEntries.projectId, projects.id))
      .leftJoin(extraWorkCases, eq(timeEntries.extraWorkCaseId, extraWorkCases.id))
      .where(and(eq(timeEntries.type, "work"), eq(projects.organizationId, session.user.organizationId)))
      .orderBy(desc(timeEntries.startedAt))
      .limit(limit),
    db
      .select({
        userName: users.name,
        projectName: projects.name,
        at: projectPhotos.createdAt,
      })
      .from(projectPhotos)
      .innerJoin(users, eq(projectPhotos.userId, users.id))
      .innerJoin(projects, eq(projectPhotos.projectId, projects.id))
      .where(eq(projects.organizationId, session.user.organizationId))
      .orderBy(desc(projectPhotos.createdAt))
      .limit(limit),
    db
      .select({
        userName: users.name,
        projectName: projects.name,
        at: projectNotes.createdAt,
      })
      .from(projectNotes)
      .innerJoin(users, eq(projectNotes.userId, users.id))
      .innerJoin(projects, eq(projectNotes.projectId, projects.id))
      .where(eq(projects.organizationId, session.user.organizationId))
      .orderBy(desc(projectNotes.createdAt))
      .limit(limit),
  ]);

  const merged = [
    ...loggedHours.map((e) => ({
      ...e,
      message:
        e.extraWorkCaseTitle != null
          ? `${e.userName} loggede ekstra arbejde: ${e.extraWorkCaseTitle} (${e.projectName})`
          : `${e.userName} loggede timer på ${e.projectName}`,
    })),
    ...photos.map((e) => ({ ...e, message: `${e.userName} tilføjede et billede til ${e.projectName}` })),
    ...notes.map((e) => ({ ...e, message: `${e.userName} tilføjede en note til ${e.projectName}` })),
  ].sort((a, b) => b.at.getTime() - a.at.getTime());

  const today = formatCopenhagenDayLabel(new Date());
  return merged.slice(0, limit).map((e, i) => ({
    id: `activity-${i}`,
    message: e.message,
    timeLabel: formatCopenhagenDayLabel(e.at) === today ? formatCopenhagenTime(e.at) : formatCopenhagenDayLabel(e.at),
    at: e.at,
  }));
}

export type ActiveProjectProgress = {
  id: number;
  name: string;
  address: string;
  taskCount: number;
  completedTaskCount: number;
  progressPct: number;
};

/**
 * Progress is the real completed/total task ratio from `tasks.status` — not
 * a fabricated percentage. Projects with no tasks yet show 0%.
 */
export async function getActiveProjectsWithProgress(session: AppSession): Promise<ActiveProjectProgress[]> {
  requireOwner(session);

  const rows = await db
    .select({
      id: projects.id,
      name: projects.name,
      address: projects.address,
      taskCount: sql<number>`count(${tasks.id})`.mapWith(Number),
      completedTaskCount: sql<number>`count(${tasks.id}) filter (where ${tasks.status} = 'completed')`.mapWith(Number),
    })
    .from(projects)
    .leftJoin(tasks, eq(tasks.projectId, projects.id))
    .where(and(eq(projects.status, "active"), eq(projects.organizationId, session.user.organizationId)))
    .groupBy(projects.id, projects.name, projects.address);

  return rows.map((r) => ({
    ...r,
    progressPct: r.taskCount > 0 ? Math.round((r.completedTaskCount / r.taskCount) * 100) : 0,
  }));
}

export type ProjectBonusStatus = "on-track" | "over-target";

export type ActiveProjectBonusSummary = {
  id: number;
  name: string;
  targetMinutes: number;
  usedMinutes: number;
  percentUsed: number;
  potentialBonusMinutes: number;
  overTargetMinutes: number;
  status: ProjectBonusStatus;
};

export type ActiveProjectsBonusOverview = {
  projects: ActiveProjectBonusSummary[];
};

/**
 * Bonus/time-target standing across every active, top-level project that has
 * a target set (projects.targetMinutes) - the dashboard's bonus overview card.
 * Scoped to top-level projects only (parentProjectId null): getProjectTimeTargetSplit
 * already rolls each one's own hours up with its Etape/Blok descendants', so
 * including those descendants here too, if they separately carry their own
 * target, would double-count the same logged minutes in both rows.
 *
 * Hours only, no kroner conversion - lib/data/settings.ts's bonus-rate functions
 * reference a `companySettings` table that no longer exists in db/schema.ts (a
 * pre-existing gap from the organizations migration, unrelated to this function),
 * so computeBonusAmount's kr figure isn't reachable today without that fix landing
 * first. TimeTargetCard already treats kr as secondary to the hours figure, so
 * omitting it here doesn't lose the primary signal.
 *
 * One getProjectTimeTargetSplit call per active top-level project - no single
 * aggregate query exists for this - which is fine at this app's dashboard
 * scale (a small firm's handful of active jobs).
 */
export async function getActiveProjectsBonusOverview(session: AppSession): Promise<ActiveProjectsBonusOverview> {
  requireOwner(session);

  const active = await db
    .select({ id: projects.id, name: projects.name })
    .from(projects)
    .where(
      and(
        eq(projects.status, "active"),
        eq(projects.organizationId, session.user.organizationId),
        isNull(projects.parentProjectId)
      )
    );

  const summaries = await Promise.all(
    active.map(async (p): Promise<ActiveProjectBonusSummary | null> => {
      const split = await getProjectTimeTargetSplit(session, p.id);
      if (split.targetMinutes == null) return null;

      const balance = computeTimeBalance(split.targetMinutes, split.productionMinutes, split.extraMinutes);
      return {
        id: p.id,
        name: p.name,
        targetMinutes: split.targetMinutes,
        usedMinutes: split.productionMinutes,
        percentUsed: balance.percentUsed,
        potentialBonusMinutes: balance.potentialBonusMinutes,
        overTargetMinutes: balance.hoursOverTargetMinutes,
        status: balance.timeBalanceMinutes < 0 ? "over-target" : "on-track",
      };
    })
  );

  return {
    projects: summaries.filter((s): s is ActiveProjectBonusSummary => s !== null),
  };
}
