import { DrizzleQueryError } from "drizzle-orm";
import * as XLSX from "xlsx";
import { createCustomerSchema } from "@/app/(owner)/kunder/validation";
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

const DISCOUNT_COLUMN = 5;

/**
 * Reads the Rabat % cell as a whole percentage (10 = 10%), NaN if it isn't a
 * number. A percent-formatted Excel cell showing "10%" holds the raw fraction
 * 0.1, and only its number format tells it apart from a genuine 0.1% - hence the
 * cell itself rather than just its value. Text cells may use a Danish decimal
 * comma and a trailing "%".
 */
function parseDiscount(cell: XLSX.CellObject | undefined, text: string): number {
  if (cell?.t === "n" && typeof cell.v === "number") {
    // A quoted or escaped % is literal text in the format and doesn't scale the value.
    const isPercentFormat = String(cell.z ?? "").replace(/"[^"]*"|\\./g, "").includes("%");
    // Rounded because e.g. 0.07 * 100 is 7.000000000000001.
    return isPercentFormat ? Number((cell.v * 100).toFixed(6)) : cell.v;
  }
  const digits = text.replace(/\s*%$/, "").replace(",", ".");
  return digits ? Number(digits) : NaN;
}

/**
 * Fixed column order (v1): Navn | Type | CVR | Email | Telefon | Rabat % | Note.
 * Row 1 is a header and is skipped; data starts at row 2. Parsed via
 * sheet_to_json({ header: 1 }) rather than header-name matching, since this
 * is a fixed-position format.
 *
 * Every row gets its own result: one that can't be saved is reported as failed
 * and never hides that the rows around it were imported.
 */
export async function importCustomersFromExcel(session: AppSession, fileBuffer: ArrayBuffer): Promise<ImportRowResult[]> {
  // Checked up front: createCustomer checks it too, but in the loop below that
  // would surface as one failed row per customer rather than a rejected import.
  if (session.user.role !== "owner") throw new Error("Not authorized");

  // XLSX.read on a bare ArrayBuffer misreads it in this xlsx version (direct
  // indexing into an ArrayBuffer returns undefined, not a byte) - wrap it in
  // a Uint8Array view first, which every xlsx read path handles correctly.
  const workbook = XLSX.read(new Uint8Array(fileBuffer), { type: "array", cellNF: true });
  const sheet = workbook.Sheets[workbook.SheetNames[0]];
  const rows = XLSX.utils.sheet_to_json<unknown[]>(sheet, { header: 1 });

  // sheet_to_json's rows and columns are relative to the sheet's used range,
  // which doesn't necessarily start at A1.
  const origin = sheet["!ref"] ? XLSX.utils.decode_range(sheet["!ref"]).s : { r: 0, c: 0 };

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
      const cellAddress = XLSX.utils.encode_cell({ r: origin.r + i, c: origin.c + DISCOUNT_COLUMN });
      const parsed = parseDiscount(sheet[cellAddress], discountCell);
      if (Number.isNaN(parsed)) {
        results.push({ row: rowNumber, success: false, error: "Rabat % skal være et tal" });
        continue;
      }
      if (parsed < 0 || parsed > 100) {
        results.push({ row: rowNumber, success: false, error: "Rabat skal være mellem 0 og 100" });
        continue;
      }
      discountPercent = parsed;
    }

    // Same CVR/email rules the create-customer form enforces, so an imported
    // row can't later fail to save when it's edited by hand.
    const cvrCheck = createCustomerSchema.shape.cvr.safeParse(cellToString(cvrRaw));
    if (!cvrCheck.success) {
      results.push({ row: rowNumber, success: false, error: cvrCheck.error.issues[0].message });
      continue;
    }
    const emailCheck = createCustomerSchema.shape.email.safeParse(cellToString(emailRaw));
    if (!emailCheck.success) {
      results.push({ row: rowNumber, success: false, error: emailCheck.error.issues[0].message });
      continue;
    }

    try {
      const created = await createCustomer(session, {
        type,
        name,
        cvr: cvrCheck.data,
        email: emailCheck.data,
        phone: cellToString(phoneRaw),
        discountPercent,
        discountNote: cellToString(noteRaw),
      });
      results.push({ row: rowNumber, success: true, customerName: created.name });
    } catch (err) {
      console.error(`Customer import: row ${rowNumber} failed`, err);
      // A DrizzleQueryError's message is the raw SQL and its parameters.
      const error = err instanceof Error && !(err instanceof DrizzleQueryError) ? err.message : "Kunden kunne ikke gemmes";
      results.push({ row: rowNumber, success: false, error });
    }
  }

  return results;
}
