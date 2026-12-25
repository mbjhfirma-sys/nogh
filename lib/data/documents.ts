import { and, desc, eq } from "drizzle-orm";
import { db } from "@/db";
import { projectDocuments, users } from "@/db/schema";
import type { AppSession } from "./session";
import { getProjectDetail } from "./projects";

export async function listProjectDocuments(session: AppSession, projectId: number) {
  await getProjectDetail(session, projectId);
  return db
    .select({
      id: projectDocuments.id,
      blobUrl: projectDocuments.blobUrl,
      filename: projectDocuments.filename,
      createdAt: projectDocuments.createdAt,
      uploadedBy: projectDocuments.uploadedBy,
      userName: users.name,
    })
    .from(projectDocuments)
    .innerJoin(users, eq(projectDocuments.uploadedBy, users.id))
    .where(and(eq(projectDocuments.projectId, projectId), eq(projectDocuments.organizationId, session.user.organizationId)))
    .orderBy(desc(projectDocuments.createdAt));
}

export async function createProjectDocument(
  session: AppSession,
  projectId: number,
  data: { blobUrl: string; filename: string }
) {
  await getProjectDetail(session, projectId);
  const [document] = await db
    .insert(projectDocuments)
    .values({
      organizationId: session.user.organizationId,
      projectId,
      uploadedBy: session.user.id,
      blobUrl: data.blobUrl,
      filename: data.filename,
    })
    .returning();
  return document;
}
