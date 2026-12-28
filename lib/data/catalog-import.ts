import * as XLSX from "xlsx";
import { and, eq } from "drizzle-orm";
import { db } from "@/db";
import { supplierCatalogItems, suppliers } from "@/db/schema";
import type { AppSession } from "./session";

/** Duplicated locally rather than imported from lib/data/catalog.ts's own
 * (unexported) requireOwner/requireSupplierInOrg, per Global Constraints -
 * run once per bulk import instead of once per row (createCatalogItem ran
 * both checks on every loop iteration, even though supplierId never
 * changes across the whole import). */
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

export type ParsedCatalogRow = {
  name: string;
  sku?: string;
  unit?: string;
  unitPrice: number | null;
};

/**
 * Fixed header set: name,sku,unit,unitPrice. A blank/non-numeric unitPrice
 * cell is returned as null (not 0) so the caller (bulkImportCatalogItems)
 * reports it as a per-row failure instead of importing a phantom free item.
 */
export function parseCatalogCsv(csvText: string): ParsedCatalogRow[] {
  const workbook = XLSX.read(csvText, { type: "string" });
  const sheet = workbook.Sheets[workbook.SheetNames[0]];
  const rows = XLSX.utils.sheet_to_json<Record<string, unknown>>(sheet, { defval: "" });

  return rows.map((row) => {
    const priceText = String(row.unitPrice ?? "").trim();
    const parsedPrice = Number(priceText);
    return {
      name: String(row.name ?? "").trim(),
      sku: String(row.sku ?? "").trim() || undefined,
      unit: String(row.unit ?? "").trim() || undefined,
      unitPrice: priceText === "" || Number.isNaN(parsedPrice) ? null : parsedPrice,
    };
  });
}

export async function bulkImportCatalogItems(
  session: AppSession,
  supplierId: number,
  rows: ParsedCatalogRow[]
): Promise<{ created: number; failures: { row: number; reason: string }[] }> {
  requireOwner(session);
  await requireSupplierInOrg(session, supplierId);

  const failures: { row: number; reason: string }[] = [];
  const toInsert: (typeof supplierCatalogItems.$inferInsert)[] = [];

  for (let i = 0; i < rows.length; i++) {
    const rowNumber = i + 1;
    const name = rows[i].name.trim();
    if (!name) {
      failures.push({ row: rowNumber, reason: "Navn er påkrævet" });
      continue;
    }
    if (rows[i].unitPrice === null) {
      failures.push({ row: rowNumber, reason: "Pris er påkrævet og skal være et tal" });
      continue;
    }
    toInsert.push({
      organizationId: session.user.organizationId,
      supplierId,
      name,
      sku: rows[i].sku?.trim() || null,
      unit: rows[i].unit?.trim() || null,
      unitPrice: rows[i].unitPrice as number,
    });
  }

  // Chunked: a single multi-row INSERT for this row shape (6 bound params
  // per row) hits Postgres's 65,535-bound-parameter-per-statement limit at
  // 10,923 rows - a realistic count for a supplier's full price list CSV.
  // 1,000 rows/chunk (6,000 params) leaves a wide margin.
  const CHUNK_SIZE = 1000;
  for (let start = 0; start < toInsert.length; start += CHUNK_SIZE) {
    await db.insert(supplierCatalogItems).values(toInsert.slice(start, start + CHUNK_SIZE));
  }

  return { created: toInsert.length, failures };
}
