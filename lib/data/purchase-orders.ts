import { and, asc, desc, eq, inArray } from "drizzle-orm";
import { db } from "@/db";
import { purchaseOrders, purchaseOrderLineItems, suppliers, projects } from "@/db/schema";
import type { AppSession } from "./session";
import { listProjectMaterialRequests } from "./materials";
import { findBestPricesAcrossSuppliers } from "./catalog";

function requireOwner(session: AppSession) {
  if (session.user.role !== "owner") {
    throw new Error("Not authorized");
  }
}

const STATUS_ORDER = ["draft", "sent", "confirmed", "received"] as const;
type PurchaseOrderStatus = (typeof STATUS_ORDER)[number];

const STATUS_TIMESTAMP_COLUMN = {
  sent: "sentAt",
  confirmed: "confirmedAt",
  received: "receivedAt",
} as const;

async function requireSupplierInOrg(session: AppSession, supplierId: number) {
  const [supplier] = await db
    .select({ id: suppliers.id })
    .from(suppliers)
    .where(and(eq(suppliers.id, supplierId), eq(suppliers.organizationId, session.user.organizationId)))
    .limit(1);
  if (!supplier) throw new Error("Not authorized");
}

async function requireProjectInOrg(session: AppSession, projectId: number) {
  const [project] = await db
    .select({ id: projects.id })
    .from(projects)
    .where(and(eq(projects.id, projectId), eq(projects.organizationId, session.user.organizationId)))
    .limit(1);
  if (!project) throw new Error("Not authorized");
}

export async function createPurchaseOrder(
  session: AppSession,
  data: {
    supplierId: number;
    projectId?: number;
    lineItems: {
      catalogItemId?: number;
      materialRequestId?: number;
      description: string;
      quantity: number;
      unitPrice: number;
    }[];
  }
) {
  requireOwner(session);
  await requireSupplierInOrg(session, data.supplierId);
  if (data.projectId !== undefined) await requireProjectInOrg(session, data.projectId);

  const [po] = await db
    .insert(purchaseOrders)
    .values({
      organizationId: session.user.organizationId,
      projectId: data.projectId ?? null,
      supplierId: data.supplierId,
      status: "draft",
    })
    .returning();

  if (data.lineItems.length > 0) {
    await db.insert(purchaseOrderLineItems).values(
      data.lineItems.map((item) => ({
        organizationId: session.user.organizationId,
        purchaseOrderId: po.id,
        catalogItemId: item.catalogItemId ?? null,
        materialRequestId: item.materialRequestId ?? null,
        description: item.description,
        quantity: item.quantity,
        unitPrice: item.unitPrice,
        lineTotal: item.quantity * item.unitPrice,
      }))
    );
  }

  return po;
}

export async function listPurchaseOrders(session: AppSession, filter?: { projectId?: number }) {
  requireOwner(session);
  const conditions = [eq(purchaseOrders.organizationId, session.user.organizationId)];
  if (filter?.projectId !== undefined) conditions.push(eq(purchaseOrders.projectId, filter.projectId));

  return db
    .select()
    .from(purchaseOrders)
    .where(and(...conditions))
    .orderBy(desc(purchaseOrders.createdAt));
}

export async function getPurchaseOrder(session: AppSession, id: number) {
  requireOwner(session);

  const [po] = await db
    .select()
    .from(purchaseOrders)
    .where(and(eq(purchaseOrders.id, id), eq(purchaseOrders.organizationId, session.user.organizationId)))
    .limit(1);
  if (!po) throw new Error("Not authorized");

  const lineItems = await db
    .select()
    .from(purchaseOrderLineItems)
    .where(eq(purchaseOrderLineItems.purchaseOrderId, id))
    .orderBy(asc(purchaseOrderLineItems.id));

  return { ...po, lineItems };
}

export async function advancePurchaseOrderStatus(session: AppSession, id: number, toStatus: "sent" | "confirmed" | "received") {
  requireOwner(session);

  const [po] = await db
    .select()
    .from(purchaseOrders)
    .where(and(eq(purchaseOrders.id, id), eq(purchaseOrders.organizationId, session.user.organizationId)))
    .limit(1);
  if (!po) throw new Error("Not authorized");

  const currentIndex = STATUS_ORDER.indexOf(po.status as PurchaseOrderStatus);
  const targetIndex = STATUS_ORDER.indexOf(toStatus);
  if (targetIndex !== currentIndex + 1) {
    throw new Error("Kan ikke springe status over");
  }

  const timestampColumn = STATUS_TIMESTAMP_COLUMN[toStatus];
  const [updated] = await db
    .update(purchaseOrders)
    .set({ status: toStatus, [timestampColumn]: new Date() })
    .where(eq(purchaseOrders.id, id))
    .returning();
  return updated;
}

/**
 * For every "approved" material request on the project, looks up the best
 * price across suppliers by the request's free-text item name and groups
 * matches into one draft PO per supplier. A request's quantity field is
 * free text (e.g. "10 stk"), not reliably parseable as a number, so it is
 * folded into the line description instead of the line's own `quantity`
 * column (which stays 1, with unitPrice set to the matched effective
 * price). Requests with no matching catalog item anywhere are reported
 * back in `unmatched` rather than silently dropped.
 */
export async function autoDraftPurchaseOrders(session: AppSession, projectId: number) {
  requireOwner(session);
  await requireProjectInOrg(session, projectId);

  const requests = await listProjectMaterialRequests(session, projectId);
  const approved = requests.filter((r) => r.status === "approved");

  const alreadyDrafted =
    approved.length > 0
      ? new Set(
          (
            await db
              .select({ materialRequestId: purchaseOrderLineItems.materialRequestId })
              .from(purchaseOrderLineItems)
              .where(
                and(
                  eq(purchaseOrderLineItems.organizationId, session.user.organizationId),
                  inArray(
                    purchaseOrderLineItems.materialRequestId,
                    approved.map((r) => r.id)
                  )
                )
              )
          ).map((row) => row.materialRequestId)
        )
      : new Set<number | null>();

  const toPrice = approved.filter((r) => !alreadyDrafted.has(r.id));
  const matchesByItem = await findBestPricesAcrossSuppliers(
    session,
    [...new Set(toPrice.map((r) => r.item))]
  );

  const bySupplier = new Map<
    number,
    { description: string; quantity: number; unitPrice: number; catalogItemId: number; materialRequestId: number }[]
  >();
  const unmatched: { requestId: number; item: string }[] = [];

  for (const request of toPrice) {
    const best = (matchesByItem.get(request.item) ?? [])[0];
    if (!best) {
      unmatched.push({ requestId: request.id, item: request.item });
      continue;
    }

    const lines = bySupplier.get(best.supplierId) ?? [];
    lines.push({
      description: `${request.item} (${request.quantity})`,
      quantity: 1,
      unitPrice: best.effectivePrice,
      catalogItemId: best.catalogItemId,
      materialRequestId: request.id,
    });
    bySupplier.set(best.supplierId, lines);
  }

  const ordersCreated = [];
  for (const [supplierId, lineItems] of bySupplier) {
    const po = await createPurchaseOrder(session, { supplierId, projectId, lineItems });
    ordersCreated.push(po);
  }

  return { ordersCreated, unmatched };
}

export async function deletePurchaseOrder(session: AppSession, id: number) {
  requireOwner(session);

  const [po] = await db
    .select()
    .from(purchaseOrders)
    .where(and(eq(purchaseOrders.id, id), eq(purchaseOrders.organizationId, session.user.organizationId)))
    .limit(1);
  if (!po) throw new Error("Not authorized");
  if (po.status !== "draft") throw new Error("Kan kun slette en indkøbsordre, der stadig er et udkast");

  await db.delete(purchaseOrderLineItems).where(eq(purchaseOrderLineItems.purchaseOrderId, id));
  await db.delete(purchaseOrders).where(eq(purchaseOrders.id, id));
}
