import { and, eq, gte, inArray, lte, desc } from "drizzle-orm";
import { alias } from "drizzle-orm/pg-core";
import { db } from "@/db";
import { scheduleEntries, scheduleActivity, projects, users, projectAssignments } from "@/db/schema";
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

/**
 * Batched equivalent of calling createScheduleEntry once per candidate: that
 * loop did requireSameOrgProjectAndUser (2 queries) + insert +
 * ensureProjectAssignment (1-2 queries) + logActivity (1 insert) per entry -
 * up to 6 round trips per shift in last week's schedule. Every org/user
 * check below runs once across every distinct id touched, before any write
 * (stricter than the old per-item version, which could partially create
 * entries before throwing on a later one - no caller depends on that partial
 * state, and failing atomically is strictly safer).
 */
export async function copyPreviousWeekSchedule(session: AppSession, weekStart: string) {
  requireOwner(session);
  const organizationId = session.user.organizationId;
  const previousWeekStart = addDays(weekStart, -7);
  const previousEntries = await getWeekSchedule(session, previousWeekStart);
  const existingThisWeek = await getWeekSchedule(session, weekStart);

  const existingKey = (e: { projectId: number; userId: number; date: string; startTime: string; endTime: string }) =>
    `${e.projectId}|${e.userId}|${e.date}|${e.startTime}|${e.endTime}`;
  const existingKeys = new Set(existingThisWeek.map(existingKey));

  const candidates = previousEntries
    .map((entry) => ({
      projectId: entry.projectId,
      userId: entry.userId,
      date: addDays(entry.date, 7),
      startTime: entry.startTime,
      endTime: entry.endTime,
    }))
    .filter((candidate) => !existingKeys.has(existingKey(candidate)));

  if (candidates.length === 0) return { created: [] };

  const projectIds = [...new Set(candidates.map((c) => c.projectId))];
  const userIds = [...new Set(candidates.map((c) => c.userId))];
  const [validProjects, validUsers] = await Promise.all([
    db.select({ id: projects.id }).from(projects).where(and(inArray(projects.id, projectIds), eq(projects.organizationId, organizationId))),
    db.select({ id: users.id }).from(users).where(and(inArray(users.id, userIds), eq(users.organizationId, organizationId))),
  ]);
  const validProjectIds = new Set(validProjects.map((p) => p.id));
  const validUserIds = new Set(validUsers.map((u) => u.id));
  for (const candidate of candidates) {
    if (!validProjectIds.has(candidate.projectId) || !validUserIds.has(candidate.userId)) {
      throw new Error("Not authorized");
    }
  }

  const created = await db
    .insert(scheduleEntries)
    .values(candidates.map((c) => ({ ...c, organizationId })))
    .returning();

  // Batched ensureProjectAssignment: a row already existing for a (project,
  // user) pair - active OR soft-removed - is left exactly as-is; only a pair
  // with no row at all gets one inserted. Never resurrects a removal, same
  // invariant ensureProjectAssignment's own doc comment states.
  const pairs = [...new Set(created.map((e) => `${e.projectId}:${e.userId}`))].map((key) => {
    const [projectId, userId] = key.split(":").map(Number);
    return { projectId, userId };
  });
  const touchedProjectIds = [...new Set(pairs.map((p) => p.projectId))];
  const existingAssignments = await db
    .select({ projectId: projectAssignments.projectId, userId: projectAssignments.userId })
    .from(projectAssignments)
    .where(and(inArray(projectAssignments.projectId, touchedProjectIds), eq(projectAssignments.organizationId, organizationId)));
  const existingPairKeys = new Set(existingAssignments.map((a) => `${a.projectId}:${a.userId}`));
  const newAssignments = pairs.filter((p) => !existingPairKeys.has(`${p.projectId}:${p.userId}`));
  if (newAssignments.length > 0) {
    await db.insert(projectAssignments).values(newAssignments.map((p) => ({ ...p, organizationId })));
  }

  await db.insert(scheduleActivity).values(
    created.map((entry) => ({
      organizationId,
      action: "created" as const,
      actorUserId: session.user.id,
      targetUserId: entry.userId,
      projectId: entry.projectId,
      date: entry.date,
      startTime: entry.startTime,
      endTime: entry.endTime,
    }))
  );

  return { created };
}
