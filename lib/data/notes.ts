import { and, desc, eq } from "drizzle-orm";
import { db } from "@/db";
import { projectNotes, users } from "@/db/schema";
import type { AppSession } from "./session";
import { getProjectDetail } from "./projects";

export async function listProjectNotes(session: AppSession, projectId: number) {
  await getProjectDetail(session, projectId);
  return db
    .select({
      id: projectNotes.id,
      body: projectNotes.body,
      createdAt: projectNotes.createdAt,
      userId: projectNotes.userId,
      userName: users.name,
    })
    .from(projectNotes)
    .innerJoin(users, eq(projectNotes.userId, users.id))
    .where(and(eq(projectNotes.projectId, projectId), eq(projectNotes.organizationId, session.user.organizationId)))
    .orderBy(desc(projectNotes.createdAt));
}

export async function createProjectNote(session: AppSession, projectId: number, body: string, idempotencyKey?: string) {
  await getProjectDetail(session, projectId);
  const [inserted] = await db
    .insert(projectNotes)
    .values({ organizationId: session.user.organizationId, projectId, userId: session.user.id, body, idempotencyKey })
    .onConflictDoNothing({ target: projectNotes.idempotencyKey })
    .returning();
  if (inserted) return inserted;

  // onConflictDoNothing only fires on a real conflict, which only happens
  // for a non-null idempotencyKey that already exists - a replayed queue
  // entry from an earlier attempt whose insert actually succeeded server-side
  // even though the client never saw that response. Return that original
  // row instead of silently reporting success with no note to show for it.
  const [existing] = await db
    .select()
    .from(projectNotes)
    .where(and(eq(projectNotes.idempotencyKey, idempotencyKey!), eq(projectNotes.organizationId, session.user.organizationId)));
  return existing;
}
