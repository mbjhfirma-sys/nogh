import { and, eq, inArray, sql } from "drizzle-orm";
import { db } from "@/db";
import { supplierCatalogItems, suppliers } from "@/db/schema";
import type { AppSession } from "./session";

function requireOwner(session: AppSession) {
  if (session.user.role !== "owner") {
    throw new Error("Not authorized");
  }
}

async function requireSupplierInOrg(session: AppSession, supplierId: number) {
  const [supplier] = await db
    .select({ id: suppliers.id })
    .from(suppliers)
    .where(and(eq(suppliers.id, supplierId), eq(suppliers.organizationId, session.user.organizationId)))
    .limit(1);
  if (!supplier) throw new Error("Not authorized");
}

export async function listCatalogItemsForSupplier(session: AppSession, supplierId: number) {
  requireOwner(session);
  await requireSupplierInOrg(session, supplierId);
  return db.select().from(supplierCatalogItems).where(eq(supplierCatalogItems.supplierId, supplierId));
}

export async function createCatalogItem(
  session: AppSession,
  data: { supplierId: number; name: string; sku?: string; unit?: string; unitPrice: number }
) {
  requireOwner(session);
  await requireSupplierInOrg(session, data.supplierId);

  const name = data.name.trim();
  if (!name) throw new Error("Navn er påkrævet");

  const [created] = await db
    .insert(supplierCatalogItems)
    .values({
      organizationId: session.user.organizationId,
      supplierId: data.supplierId,
      name,
      sku: data.sku?.trim() || null,
      unit: data.unit?.trim() || null,
      unitPrice: data.unitPrice,
    })
    .returning();
  return created;
}

export async function deleteCatalogItem(session: AppSession, id: number) {
  requireOwner(session);
  await db
    .delete(supplierCatalogItems)
    .where(and(eq(supplierCatalogItems.id, id), eq(supplierCatalogItems.organizationId, session.user.organizationId)));
}

export function effectivePrice(unitPrice: number, discountPercent: number): number {
  return unitPrice * (1 - discountPercent / 100);
}

export type SupplierPriceMatch = {
  supplierId: number;
  supplierName: string;
  catalogItemId: number;
  itemName: string;
  rawPrice: number;
  effectivePrice: number;
};

export async function findBestPriceAcrossSuppliers(session: AppSession, searchName: string): Promise<SupplierPriceMatch[]> {
  requireOwner(session);
  const normalized = searchName.trim().toLowerCase();

  const rows = await db
    .select({
      supplierId: suppliers.id,
      supplierName: suppliers.name,
      discountPercent: suppliers.discountPercent,
      catalogItemId: supplierCatalogItems.id,
      itemName: supplierCatalogItems.name,
      rawPrice: supplierCatalogItems.unitPrice,
    })
    .from(supplierCatalogItems)
    .innerJoin(suppliers, eq(supplierCatalogItems.supplierId, suppliers.id))
    .where(
      and(
        eq(suppliers.organizationId, session.user.organizationId),
        sql`lower(trim(${supplierCatalogItems.name})) = ${normalized}`
      )
    );

  return rows
    .map((row) => ({
      supplierId: row.supplierId,
      supplierName: row.supplierName,
      catalogItemId: row.catalogItemId,
      itemName: row.itemName,
      rawPrice: row.rawPrice,
      effectivePrice: effectivePrice(row.rawPrice, row.discountPercent),
    }))
    .sort((a, b) => a.effectivePrice - b.effectivePrice);
}

/**
 * Batched sibling of findBestPriceAcrossSuppliers, for a caller (currently
 * only autoDraftPurchaseOrders) that needs the best-price match for many
 * search names at once: one query matching every normalized name in the
 * list, instead of one query per name. Keyed by the original (non-
 * normalized) search names passed in, each resolving to the same
 * effectivePrice-ascending match list the single-name version would have
 * returned for that name; a name with no match gets an empty array, not a
 * missing key. findBestPriceAcrossSuppliers itself is left untouched - it's
 * also called directly from app/(owner)/materialer/actions.ts and
 * app/(owner)/tilbud/catalog-search-actions.ts for a single live search box
 * keystroke, where batching has nothing to batch.
 */
export async function findBestPricesAcrossSuppliers(session: AppSession, searchNames: string[]): Promise<Map<string, SupplierPriceMatch[]>> {
  requireOwner(session);
  const normalizedByOriginal = new Map(searchNames.map((name) => [name, name.trim().toLowerCase()]));
  const uniqueNormalized = [...new Set(normalizedByOriginal.values())];

  const rows =
    uniqueNormalized.length > 0
      ? await db
          .select({
            supplierId: suppliers.id,
            supplierName: suppliers.name,
            discountPercent: suppliers.discountPercent,
            catalogItemId: supplierCatalogItems.id,
            itemName: supplierCatalogItems.name,
            rawPrice: supplierCatalogItems.unitPrice,
            normalizedName: sql<string>`lower(trim(${supplierCatalogItems.name}))`,
          })
          .from(supplierCatalogItems)
          .innerJoin(suppliers, eq(supplierCatalogItems.supplierId, suppliers.id))
          .where(
            and(
              eq(suppliers.organizationId, session.user.organizationId),
              inArray(sql`lower(trim(${supplierCatalogItems.name}))`, uniqueNormalized)
            )
          )
      : [];

  const matchesByNormalized = new Map<string, SupplierPriceMatch[]>();
  for (const row of rows) {
    const list = matchesByNormalized.get(row.normalizedName) ?? [];
    list.push({
      supplierId: row.supplierId,
      supplierName: row.supplierName,
      catalogItemId: row.catalogItemId,
      itemName: row.itemName,
      rawPrice: row.rawPrice,
      effectivePrice: effectivePrice(row.rawPrice, row.discountPercent),
    });
    matchesByNormalized.set(row.normalizedName, list);
  }
  for (const list of matchesByNormalized.values()) {
    list.sort((a, b) => a.effectivePrice - b.effectivePrice);
  }

  const result = new Map<string, SupplierPriceMatch[]>();
  for (const [original, normalized] of normalizedByOriginal) {
    result.set(original, matchesByNormalized.get(normalized) ?? []);
  }
  return result;
}
