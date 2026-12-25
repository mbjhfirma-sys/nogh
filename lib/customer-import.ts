import * as XLSX from "xlsx";
import { createCustomer } from "./data/customers";
import type { AppSession } from "./data/session";

export type ImportRowResult = { row: number; success: boolean; error?: string; customerName?: string };

const TYPE_BY_LABEL: Record<string, "private" | "business"> = {
  privat: "private",
  erhverv: "business",
};

function cellToString(value: unknown): string | undefined {
  if (value === undefined || value === null) return undefined;
  const s = String(value).trim();
  return s || undefined;
}

/**
 * Fixed column order (v1): Navn | Type | CVR | Email | Telefon | Rabat % | Note.
 * Row 1 is a header and is skipped; data starts at row 2. Parsed via
 * sheet_to_json({ header: 1 }) rather than header-name matching, since this
 * is a fixed-position format.
 */
export async function importCustomersFromExcel(session: AppSession, fileBuffer: ArrayBuffer): Promise<ImportRowResult[]> {
  // XLSX.read on a bare ArrayBuffer misreads it in this xlsx version (direct
  // indexing into an ArrayBuffer returns undefined, not a byte) - wrap it in
  // a Uint8Array view first, which every xlsx read path handles correctly.
  const workbook = XLSX.read(new Uint8Array(fileBuffer), { type: "array" });
  const sheet = workbook.Sheets[workbook.SheetNames[0]];
  const rows = XLSX.utils.sheet_to_json<unknown[]>(sheet, { header: 1 });

  const results: ImportRowResult[] = [];
  for (let i = 1; i < rows.length; i++) {
    const row = rows[i] ?? [];
    const rowNumber = i + 1;
    const [nameRaw, typeRaw, cvrRaw, emailRaw, phoneRaw, discountRaw, noteRaw] = row;

    const name = cellToString(nameRaw);
    if (!name) {
      results.push({ row: rowNumber, success: false, error: "Navn mangler" });
      continue;
    }

    const typeLabel = cellToString(typeRaw)?.toLowerCase();
    const type = typeLabel ? TYPE_BY_LABEL[typeLabel] : undefined;
    if (!type) {
      results.push({ row: rowNumber, success: false, error: "Type skal være 'privat' eller 'erhverv'" });
      continue;
    }

    let discountPercent: number | undefined;
    const discountCell = cellToString(discountRaw);
    if (discountCell !== undefined) {
      const parsed = Number(discountCell);
      if (Number.isNaN(parsed)) {
        results.push({ row: rowNumber, success: false, error: "Rabat % skal være et tal" });
        continue;
      }
      discountPercent = parsed;
    }

    const created = await createCustomer(session, {
      type,
      name,
      cvr: cellToString(cvrRaw),
      email: cellToString(emailRaw),
      phone: cellToString(phoneRaw),
      discountPercent,
      discountNote: cellToString(noteRaw),
    });
    results.push({ row: rowNumber, success: true, customerName: created.name });
  }

  return results;
}
