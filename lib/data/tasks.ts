import { and, asc, eq, inArray, sql } from "drizzle-orm";
import { db } from "@/db";
import { tasks } from "@/db/schema";
import type { AppSession } from "./session";
import { getProjectDetail } from "./projects";

function requireOwner(session: AppSession) {
  if (session.user.role !== "owner") {
    throw new Error("Not authorized");
  }
}

export async function listTasks(session: AppSession, projectId: number) {
  await getProjectDetail(session, projectId);
  return db
    .select()
    .from(tasks)
    .where(and(eq(tasks.projectId, projectId), eq(tasks.organizationId, session.user.organizationId)))
    .orderBy(asc(tasks.position));
}

export async function createTask(session: AppSession, projectId: number, title: string) {
  requireOwner(session);
  await getProjectDetail(session, projectId);
  const existing = await db
    .select()
    .from(tasks)
    .where(and(eq(tasks.projectId, projectId), eq(tasks.organizationId, session.user.organizationId)));
  const position = existing.length;
  const [task] = await db
    .insert(tasks)
    .values({ projectId, title, position, organizationId: session.user.organizationId })
    .returning();
  return task;
}

export async function updateTaskStatus(
  session: AppSession,
  taskId: number,
  status: "not_started" | "in_progress" | "completed"
) {
  const [existing] = await db
    .select()
    .from(tasks)
    .where(and(eq(tasks.id, taskId), eq(tasks.organizationId, session.user.organizationId)))
    .limit(1);
  if (!existing) throw new Error("Task not found");
  await getProjectDetail(session, existing.projectId);
  const [task] = await db
    .update(tasks)
    .set({ status })
    .where(and(eq(tasks.id, taskId), eq(tasks.organizationId, session.user.organizationId)))
    .returning();
  return task;
}

export async function reorderTasks(session: AppSession, projectId: number, orderedIds: number[]) {
  requireOwner(session);
  await getProjectDetail(session, projectId);
  if (orderedIds.length > 0) {
    // One UPDATE with a CASE expression instead of one UPDATE per id. The
    // WHERE clause is deliberately organizationId-only, not projectId-scoped
    // (same as the old per-id query) - a foreign-org id in orderedIds must
    // match zero rows and be silently skipped, not throw, since getProjectDetail
    // above already rejects a foreign projectId before this point.
    const positionCase = sql.join(
      orderedIds.map((id, index) => sql`when ${id} then ${index}`),
      sql` `
    );
    await db
      .update(tasks)
      .set({ position: sql`case ${tasks.id} ${positionCase} else ${tasks.position} end` })
      .where(and(inArray(tasks.id, orderedIds), eq(tasks.organizationId, session.user.organizationId)));
  }
  return db
    .select()
    .from(tasks)
    .where(and(eq(tasks.projectId, projectId), eq(tasks.organizationId, session.user.organizationId)))
    .orderBy(asc(tasks.position));
}
