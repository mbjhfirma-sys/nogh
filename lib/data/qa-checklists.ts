import { and, desc, eq, inArray } from "drizzle-orm";
import { db } from "@/db";
import { qaChecklists, qaChecklistItems } from "@/db/schema";
import type { AppSession } from "./session";
import { getProjectDetail } from "./projects";

function requireOwner(session: AppSession) {
  if (session.user.role !== "owner") {
    throw new Error("Not authorized");
  }
}

export const QA_CHECKLIST_NOT_DRAFT = "Kun kladder kan redigeres";

export type QaChecklist = typeof qaChecklists.$inferSelect;
export type QaChecklistItem = typeof qaChecklistItems.$inferSelect;

async function requireDraftChecklist(checklistId: number, organizationId: number): Promise<QaChecklist> {
  const [checklist] = await db
    .select()
    .from(qaChecklists)
    .where(and(eq(qaChecklists.id, checklistId), eq(qaChecklists.organizationId, organizationId)))
    .limit(1);
  if (!checklist) throw new Error("Checklist not found");
  if (checklist.status !== "draft") throw new Error(QA_CHECKLIST_NOT_DRAFT);
  return checklist;
}

export async function createQaChecklist(session: AppSession, projectId: number): Promise<QaChecklist> {
  requireOwner(session);
  await getProjectDetail(session, projectId);
  const organizationId = session.user.organizationId;

  // A signed checklist is terminal and never blocks a later new one - only
  // a still-open draft or sent checklist does.
  const [existing] = await db
    .select({ id: qaChecklists.id })
    .from(qaChecklists)
    .where(
      and(
        eq(qaChecklists.projectId, projectId),
        eq(qaChecklists.organizationId, organizationId),
        inArray(qaChecklists.status, ["draft", "sent"])
      )
    )
    .limit(1);
  if (existing) throw new Error("Der findes allerede en åben kvalitetssikringsrapport for dette projekt");

  const [checklist] = await db.insert(qaChecklists).values({ organizationId, projectId }).returning();
  return checklist;
}

export async function addChecklistItem(session: AppSession, checklistId: number, description: string): Promise<QaChecklistItem> {
  requireOwner(session);
  const organizationId = session.user.organizationId;
  await requireDraftChecklist(checklistId, organizationId);

  const existing = await db
    .select({ id: qaChecklistItems.id })
    .from(qaChecklistItems)
    .where(and(eq(qaChecklistItems.checklistId, checklistId), eq(qaChecklistItems.organizationId, organizationId)));

  const [item] = await db
    .insert(qaChecklistItems)
    .values({ organizationId, checklistId, description, position: existing.length })
    .returning();
  return item;
}

const DRAFT_HAS_NO_NEW_VERSION = "En kladde har ikke brug for en ny version";

export async function createNewChecklistVersion(session: AppSession, checklistId: number): Promise<QaChecklist> {
  requireOwner(session);
  const organizationId = session.user.organizationId;

  const [source] = await db
    .select()
    .from(qaChecklists)
    .where(and(eq(qaChecklists.id, checklistId), eq(qaChecklists.organizationId, organizationId)))
    .limit(1);
  if (!source) throw new Error("Checklist not found");
  if (source.status === "draft") throw new Error(DRAFT_HAS_NO_NEW_VERSION);

  const sourceItems = await db
    .select()
    .from(qaChecklistItems)
    .where(and(eq(qaChecklistItems.checklistId, checklistId), eq(qaChecklistItems.organizationId, organizationId)))
    .orderBy(qaChecklistItems.position);

  const [created] = await db
    .insert(qaChecklists)
    .values({ organizationId, projectId: source.projectId, version: source.version + 1 })
    .returning();

  // Unlinked from any photo tagging - a fresh set of item rows, with no
  // projectPhotos row pointing at them yet, since checklistItemId tags a
  // specific item row, not a checklist as a whole.
  if (sourceItems.length > 0) {
    await db.insert(qaChecklistItems).values(
      sourceItems.map((item) => ({
        organizationId,
        checklistId: created.id,
        description: item.description,
        position: item.position,
      }))
    );
  }

  return created;
}

export async function getChecklistDetail(
  session: AppSession,
  checklistId: number
): Promise<QaChecklist & { items: QaChecklistItem[] }> {
  requireOwner(session);
  const organizationId = session.user.organizationId;

  const [checklist] = await db
    .select()
    .from(qaChecklists)
    .where(and(eq(qaChecklists.id, checklistId), eq(qaChecklists.organizationId, organizationId)))
    .limit(1);
  if (!checklist) throw new Error("Checklist not found");

  const items = await db
    .select()
    .from(qaChecklistItems)
    .where(and(eq(qaChecklistItems.checklistId, checklistId), eq(qaChecklistItems.organizationId, organizationId)))
    .orderBy(qaChecklistItems.position);

  return { ...checklist, items };
}

export async function listChecklistsForProject(session: AppSession, projectId: number): Promise<QaChecklist[]> {
  requireOwner(session);
  return db
    .select()
    .from(qaChecklists)
    .where(and(eq(qaChecklists.projectId, projectId), eq(qaChecklists.organizationId, session.user.organizationId)))
    .orderBy(desc(qaChecklists.version));
}
