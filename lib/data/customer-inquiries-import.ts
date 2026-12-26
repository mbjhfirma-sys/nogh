import * as XLSX from "xlsx";
import { createInquiry } from "./customer-inquiries";
import type { AppSession } from "./session";

export type ParsedInquiryRow = {
  subject: string;
  contactName?: string;
  contactEmail?: string;
  contactPhone?: string;
  description?: string;
};

/**
 * Reads a CSV by header name (not fixed position, unlike importCustomersFromExcel) -
 * the fixed header set is subject,contactName,contactEmail,contactPhone,description.
 * A missing/blank subject is returned as "" rather than rejected here, so the caller
 * (bulkImportInquiries) can report it as a per-row failure instead of this function
 * silently dropping the row.
 */
export function parseInquiryCsv(csvText: string): ParsedInquiryRow[] {
  const workbook = XLSX.read(csvText, { type: "string" });
  const sheet = workbook.Sheets[workbook.SheetNames[0]];
  const rows = XLSX.utils.sheet_to_json<Record<string, unknown>>(sheet, { defval: "" });

  return rows.map((row) => ({
    subject: String(row.subject ?? "").trim(),
    contactName: String(row.contactName ?? "").trim() || undefined,
    contactEmail: String(row.contactEmail ?? "").trim() || undefined,
    contactPhone: String(row.contactPhone ?? "").trim() || undefined,
    description: String(row.description ?? "").trim() || undefined,
  }));
}

export async function bulkImportInquiries(
  session: AppSession,
  rows: ParsedInquiryRow[]
): Promise<{ created: number; failures: { row: number; reason: string }[] }> {
  let created = 0;
  const failures: { row: number; reason: string }[] = [];

  for (let i = 0; i < rows.length; i++) {
    const rowNumber = i + 1;
    try {
      if (!rows[i].subject) throw new Error("Emne er påkrævet");
      await createInquiry(session, rows[i]);
      created++;
    } catch (err) {
      failures.push({ row: rowNumber, reason: err instanceof Error ? err.message : "Kunne ikke oprette henvendelse" });
    }
  }

  return { created, failures };
}
