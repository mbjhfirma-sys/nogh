import { randomBytes } from "node:crypto";
import { and, desc, eq, inArray } from "drizzle-orm";
import { db } from "@/db";
import { qaChecklists, qaChecklistItems, projectPhotos, projects, organizations } from "@/db/schema";
import type { AppSession } from "./session";
import { getProjectDetail } from "./projects";
import type { ProjectPhoto } from "./photos";

function requireOwner(session: AppSession) {
  if (session.user.role !== "owner") {
    throw new Error("Not authorized");
  }
}

/** The name a QA report is shown under - mirrors lib/data/quotes.ts's own resolveOrganizationName, duplicated per its own file-local convention. */
async function resolveOrganizationName(organizationId: number): Promise<string> {
  const [organization] = await db.select({ name: organizations.name }).from(organizations).where(eq(organizations.id, organizationId)).limit(1);
  return organization.name;
}

export const QA_CHECKLIST_NOT_DRAFT = "Kun kladder kan redigeres";

/** Written for the customer to read - the public sign action shows this one message as-is. */
export const QA_CHECKLIST_RESPONSE_INVALID = "Rapporten kan ikke findes, eller er allerede underskrevet";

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

export async function sendQaChecklist(session: AppSession, checklistId: number): Promise<QaChecklist> {
  requireOwner(session);
  const organizationId = session.user.organizationId;
  await requireDraftChecklist(checklistId, organizationId);

  const items = await db
    .select()
    .from(qaChecklistItems)
    .where(and(eq(qaChecklistItems.checklistId, checklistId), eq(qaChecklistItems.organizationId, organizationId)))
    .orderBy(qaChecklistItems.position);

  if (items.length > 0) {
    const taggedPhotos = await db
      .select({ checklistItemId: projectPhotos.checklistItemId })
      .from(projectPhotos)
      .where(
        and(
          eq(projectPhotos.organizationId, organizationId),
          inArray(
            projectPhotos.checklistItemId,
            items.map((item) => item.id)
          )
        )
      );
    const taggedItemIds = new Set(taggedPhotos.map((p) => p.checklistItemId));
    const missing = items.filter((item) => !taggedItemIds.has(item.id));
    if (missing.length > 0) {
      throw new Error(`Følgende punkter mangler billeder: ${missing.map((item) => item.description).join(", ")}`);
    }
  }

  const accessToken = randomBytes(32).toString("base64url");
  const [sent] = await db
    .update(qaChecklists)
    .set({ status: "sent", accessToken, sentAt: new Date() })
    .where(eq(qaChecklists.id, checklistId))
    .returning();
  return sent;
}

/**
 * Public, token-only lookup for the customer-facing e-signature page
 * (Task 3) - deliberately takes no AppSession, mirroring getQuoteByToken's
 * own doc comment in lib/data/quotes.ts: the opaque accessToken is the sole
 * authorization boundary. Resolves (read-only) for an already-signed
 * checklist too, so a re-clicked link shows "already signed" rather than a
 * dead link.
 */
export async function getQaChecklistByToken(
  token: string
): Promise<
  | (QaChecklist & {
      items: (QaChecklistItem & { photos: ProjectPhoto[] })[];
      projectName: string;
      organizationName: string;
    })
  | null
> {
  const [checklist] = await db.select().from(qaChecklists).where(eq(qaChecklists.accessToken, token)).limit(1);
  if (!checklist) return null;

  const items = await db
    .select()
    .from(qaChecklistItems)
    .where(and(eq(qaChecklistItems.checklistId, checklist.id), eq(qaChecklistItems.organizationId, checklist.organizationId)))
    .orderBy(qaChecklistItems.position);

  const photos =
    items.length > 0
      ? await db
          .select()
          .from(projectPhotos)
          .where(
            and(
              eq(projectPhotos.organizationId, checklist.organizationId),
              inArray(
                projectPhotos.checklistItemId,
                items.map((item) => item.id)
              )
            )
          )
      : [];

  const itemsWithPhotos = items.map((item) => ({
    ...item,
    photos: photos.filter((photo) => photo.checklistItemId === item.id),
  }));

  const [project] = await db.select({ name: projects.name }).from(projects).where(eq(projects.id, checklist.projectId)).limit(1);
  const organizationName = await resolveOrganizationName(checklist.organizationId);

  return { ...checklist, items: itemsWithPhotos, projectName: project?.name ?? "", organizationName };
}

/**
 * Same guarded-update, exactly-once pattern as acceptQuoteByToken in
 * lib/data/quotes.ts (`WHERE accessToken = ? AND status = 'sent'`), minus
 * the createProject step - signing never creates anything.
 */
export async function signQaChecklistByToken(token: string, signedByName: string, signedByIp: string): Promise<QaChecklist> {
  const [signed] = await db
    .update(qaChecklists)
    .set({ status: "signed", signedAt: new Date(), signedByName, signedByIp })
    .where(and(eq(qaChecklists.accessToken, token), eq(qaChecklists.status, "sent")))
    .returning();
  if (!signed) throw new Error(QA_CHECKLIST_RESPONSE_INVALID);
  return signed;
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
