import { and, asc, eq } from "drizzle-orm";
import { db } from "@/db";
import { suppliers, supplierCatalogItems, purchaseOrders } from "@/db/schema";
import type { AppSession } from "./session";

function requireOwner(session: AppSession) {
  if (session.user.role !== "owner") {
    throw new Error("Not authorized");
  }
}

export async function listSuppliers(session: AppSession) {
  requireOwner(session);
  return db
    .select()
    .from(suppliers)
    .where(eq(suppliers.organizationId, session.user.organizationId))
    .orderBy(asc(suppliers.name));
}

export async function createSupplier(
  session: AppSession,
  data: { name: string; contactEmail?: string; contactPhone?: string; discountPercent?: number; notes?: string }
) {
  requireOwner(session);
  const name = data.name.trim();
  if (!name) throw new Error("Navn er påkrævet");

  const [created] = await db
    .insert(suppliers)
    .values({
      organizationId: session.user.organizationId,
      name,
      contactEmail: data.contactEmail?.trim() || null,
      contactPhone: data.contactPhone?.trim() || null,
      discountPercent: data.discountPercent ?? 0,
      notes: data.notes?.trim() || null,
    })
    .returning();
  return created;
}

export async function updateSupplier(
  session: AppSession,
  id: number,
  data: Partial<{ name: string; contactEmail: string; contactPhone: string; discountPercent: number; notes: string }>
) {
  requireOwner(session);

  const updates: Partial<typeof suppliers.$inferInsert> = {};
  if (data.name !== undefined) {
    const name = data.name.trim();
    if (!name) throw new Error("Navn er påkrævet");
    updates.name = name;
  }
  if (data.contactEmail !== undefined) updates.contactEmail = data.contactEmail.trim() || null;
  if (data.contactPhone !== undefined) updates.contactPhone = data.contactPhone.trim() || null;
  if (data.discountPercent !== undefined) updates.discountPercent = data.discountPercent;
  if (data.notes !== undefined) updates.notes = data.notes.trim() || null;

  const [updated] = await db
    .update(suppliers)
    .set(updates)
    .where(and(eq(suppliers.id, id), eq(suppliers.organizationId, session.user.organizationId)))
    .returning();
  return updated;
}

export async function deleteSupplier(session: AppSession, id: number) {
  requireOwner(session);

  const [existingOrder] = await db
    .select({ id: purchaseOrders.id })
    .from(purchaseOrders)
    .where(and(eq(purchaseOrders.supplierId, id), eq(purchaseOrders.organizationId, session.user.organizationId)))
    .limit(1);
  if (existingOrder) throw new Error("Kan ikke slette en leverandør med indkøbsordrer");

  await db
    .delete(supplierCatalogItems)
    .where(and(eq(supplierCatalogItems.supplierId, id), eq(supplierCatalogItems.organizationId, session.user.organizationId)));
  await db.delete(suppliers).where(and(eq(suppliers.id, id), eq(suppliers.organizationId, session.user.organizationId)));
}
