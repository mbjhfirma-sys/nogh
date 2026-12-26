import * as XLSX from "xlsx";
import { createCatalogItem } from "./catalog";
import type { AppSession } from "./session";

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
  let created = 0;
  const failures: { row: number; reason: string }[] = [];

  for (let i = 0; i < rows.length; i++) {
    const rowNumber = i + 1;
    try {
      if (!rows[i].name) throw new Error("Navn er påkrævet");
      if (rows[i].unitPrice === null) throw new Error("Pris er påkrævet og skal være et tal");
      await createCatalogItem(session, {
        supplierId,
        name: rows[i].name,
        sku: rows[i].sku,
        unit: rows[i].unit,
        unitPrice: rows[i].unitPrice as number,
      });
      created++;
    } catch (err) {
      failures.push({ row: rowNumber, reason: err instanceof Error ? err.message : "Kunne ikke oprette katalogvare" });
    }
  }

  return { created, failures };
}
