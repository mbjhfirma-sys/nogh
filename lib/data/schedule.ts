import { and, eq, gte, lte, desc } from "drizzle-orm";
import { alias } from "drizzle-orm/pg-core";
import { db } from "@/db";
import { scheduleEntries, scheduleActivity, projects, users } from "@/db/schema";
import { ensureProjectAssignment } from "./projects";
import type { AppSession } from "./session";

function addDays(dateStr: string, days: number): string {
  const d = new Date(dateStr + "T00:00:00Z");
  d.setUTCDate(d.getUTCDate() + days);
  return d.toISOString().slice(0, 10);
}

function requireOwner(session: AppSession) {
  if (session.user.role !== "owner") {
    throw new Error("Not authorized");
  }
}

/**
 * Validated up front, before any write - mirrors createTimeEntry's pattern
 * in time-entries.ts. ensureProjectAssignment also checks both ids, but it
 * only runs after createScheduleEntry/moveScheduleEntry's own insert/update
 * has already committed, which would leave a schedule_entries row pointing
 * at a foreign organization's project or user if this ran first.
 */
async function requireSameOrgProjectAndUser(organizationId: number, projectId: number, userId: number): Promise<void> {
  const [project] = await db.select({ organizationId: projects.organizationId }).from(projects).where(eq(projects.id, projectId)).limit(1);
  if (!project || project.organizationId !== organizationId) {
    throw new Error("Not authorized");
  }
  const [user] = await db.select({ organizationId: users.organizationId }).from(users).where(eq(users.id, userId)).limit(1);
  if (!user || user.organizationId !== organizationId) {
    throw new Error("Not authorized");
  }
}

export async function getWeekSchedule(session: AppSession, weekStart: string) {
  requireOwner(session);
  const weekEnd = addDays(weekStart, 6);

  return db
    .select({
      id: scheduleEntries.id,
      projectId: scheduleEntries.projectId,
      projectName: projects.name,
      userId: scheduleEntries.userId,
      userName: users.name,
      date: scheduleEntries.date,
      startTime: scheduleEntries.startTime,
      endTime: scheduleEntries.endTime,
    })
    .from(scheduleEntries)
    .innerJoin(projects, eq(scheduleEntries.projectId, projects.id))
    .innerJoin(users, eq(scheduleEntries.userId, users.id))
    .where(
      and(
        eq(scheduleEntries.organizationId, session.user.organizationId),
        gte(scheduleEntries.date, weekStart),
        lte(scheduleEntries.date, weekEnd)
      )
    );
}

export async function getMyWeekSchedule(session: AppSession, weekStart: string) {
  const weekEnd = addDays(weekStart, 6);

  return db
    .select({
      id: scheduleEntries.id,
      projectId: scheduleEntries.projectId,
      projectName: projects.name,
      date: scheduleEntries.date,
      startTime: scheduleEntries.startTime,
      endTime: scheduleEntries.endTime,
    })
    .from(scheduleEntries)
    .innerJoin(projects, eq(scheduleEntries.projectId, projects.id))
    .where(
      and(
        eq(scheduleEntries.organizationId, session.user.organizationId),
        eq(scheduleEntries.userId, session.user.id),
        gte(scheduleEntries.date, weekStart),
        lte(scheduleEntries.date, weekEnd)
      )
    );
}

function logActivity(
  session: AppSession,
  action: "created" | "moved" | "deleted",
  entry: { projectId: number; userId: number; date: string; startTime: string; endTime: string }
) {
  return db.insert(scheduleActivity).values({
    organizationId: session.user.organizationId,
    action,
    actorUserId: session.user.id,
    targetUserId: entry.userId,
    projectId: entry.projectId,
    date: entry.date,
    startTime: entry.startTime,
    endTime: entry.endTime,
  });
}

export async function createScheduleEntry(
  session: AppSession,
  data: { projectId: number; userId: number; date: string; startTime: string; endTime: string }
) {
  requireOwner(session);
  await requireSameOrgProjectAndUser(session.user.organizationId, data.projectId, data.userId);
  const [entry] = await db
    .insert(scheduleEntries)
    .values({ ...data, organizationId: session.user.organizationId })
    .returning();
  await ensureProjectAssignment(session, entry.projectId, entry.userId);
  await logActivity(session, "created", entry);
  return entry;
}

export async function moveScheduleEntry(
  session: AppSession,
  entryId: number,
  changes: Partial<{ projectId: number; userId: number; date: string; startTime: string; endTime: string }>
) {
  requireOwner(session);
  const [current] = await db
    .select({ projectId: scheduleEntries.projectId, userId: scheduleEntries.userId })
    .from(scheduleEntries)
    .where(and(eq(scheduleEntries.id, entryId), eq(scheduleEntries.organizationId, session.user.organizationId)))
    .limit(1);
  if (!current) throw new Error("Schedule entry not found");
  await requireSameOrgProjectAndUser(
    session.user.organizationId,
    changes.projectId ?? current.projectId,
    changes.userId ?? current.userId
  );

  const [entry] = await db
    .update(scheduleEntries)
    .set(changes)
    .where(and(eq(scheduleEntries.id, entryId), eq(scheduleEntries.organizationId, session.user.organizationId)))
    .returning();
  if (!entry) throw new Error("Schedule entry not found");
  await ensureProjectAssignment(session, entry.projectId, entry.userId);
  await logActivity(session, "moved", entry);
  return entry;
}

export async function deleteScheduleEntry(session: AppSession, entryId: number) {
  requireOwner(session);
  const orgFilter = and(eq(scheduleEntries.id, entryId), eq(scheduleEntries.organizationId, session.user.organizationId));
  const [entry] = await db.select().from(scheduleEntries).where(orgFilter).limit(1);
  await db.delete(scheduleEntries).where(orgFilter);
  if (entry) {
    await logActivity(session, "deleted", entry);
  }
}

const actorUsers = alias(users, "actor_users");
const targetUsers = alias(users, "target_users");

export async function getRecentScheduleActivity(session: AppSession, limit = 6) {
  requireOwner(session);
  return db
    .select({
      id: scheduleActivity.id,
      action: scheduleActivity.action,
      actorName: actorUsers.name,
      targetName: targetUsers.name,
      projectName: projects.name,
      date: scheduleActivity.date,
      startTime: scheduleActivity.startTime,
      createdAt: scheduleActivity.createdAt,
    })
    .from(scheduleActivity)
    .innerJoin(actorUsers, eq(scheduleActivity.actorUserId, actorUsers.id))
    .innerJoin(targetUsers, eq(scheduleActivity.targetUserId, targetUsers.id))
    .innerJoin(projects, eq(scheduleActivity.projectId, projects.id))
    .where(eq(scheduleActivity.organizationId, session.user.organizationId))
    .orderBy(desc(scheduleActivity.createdAt))
    .limit(limit);
}

/** Self-scoped: a carpenter's own recent schedule changes, for the notification bell. */
export async function getMyRecentScheduleActivity(session: AppSession, limit = 6) {
  return db
    .select({
      id: scheduleActivity.id,
      action: scheduleActivity.action,
      actorName: actorUsers.name,
      projectName: projects.name,
      date: scheduleActivity.date,
      createdAt: scheduleActivity.createdAt,
    })
    .from(scheduleActivity)
    .innerJoin(actorUsers, eq(scheduleActivity.actorUserId, actorUsers.id))
    .innerJoin(projects, eq(scheduleActivity.projectId, projects.id))
    .where(and(eq(scheduleActivity.organizationId, session.user.organizationId), eq(scheduleActivity.targetUserId, session.user.id)))
    .orderBy(desc(scheduleActivity.createdAt))
    .limit(limit);
}

export async function copyPreviousWeekSchedule(session: AppSession, weekStart: string) {
  requireOwner(session);
  const previousWeekStart = addDays(weekStart, -7);
  const previousEntries = await getWeekSchedule(session, previousWeekStart);
  const existingThisWeek = await getWeekSchedule(session, weekStart);

  const existingKey = (e: { projectId: number; userId: number; date: string; startTime: string; endTime: string }) =>
    `${e.projectId}|${e.userId}|${e.date}|${e.startTime}|${e.endTime}`;
  const existingKeys = new Set(existingThisWeek.map(existingKey));

  const created = [];
  for (const entry of previousEntries) {
    const date = addDays(entry.date, 7);
    const candidate = { projectId: entry.projectId, userId: entry.userId, date, startTime: entry.startTime, endTime: entry.endTime };
    if (existingKeys.has(existingKey(candidate))) continue;
    created.push(await createScheduleEntry(session, candidate));
  }
  return { created };
}
