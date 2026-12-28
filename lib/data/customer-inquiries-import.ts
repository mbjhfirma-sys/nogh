import * as XLSX from "xlsx";
import { db } from "@/db";
import { customerInquiries } from "@/db/schema";
import type { AppSession } from "./session";

/** Duplicated locally rather than imported from lib/data/customer-inquiries.ts's
 * own (unexported) requireOwner, per Global Constraints - run once per bulk
 * import instead of once per row. Unlike lib/data/catalog-import.ts's own
 * bulkImportCatalogItems, there's no per-row org-scoped id to check here:
 * ParsedInquiryRow never carries a customerId. */
function requireOwner(session: AppSession) {
  if (session.user.role !== "owner") {
    throw new Error("Not authorized");
  }
}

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
  requireOwner(session);

  const failures: { row: number; reason: string }[] = [];
  const toInsert: (typeof customerInquiries.$inferInsert)[] = [];

  for (let i = 0; i < rows.length; i++) {
    const rowNumber = i + 1;
    if (!rows[i].subject) {
      failures.push({ row: rowNumber, reason: "Emne er påkrævet" });
      continue;
    }
    toInsert.push({
      organizationId: session.user.organizationId,
      contactName: rows[i].contactName,
      contactEmail: rows[i].contactEmail,
      contactPhone: rows[i].contactPhone,
      subject: rows[i].subject,
      description: rows[i].description,
    });
  }

  // Chunked: same reasoning (and 6-bound-params-per-row shape) as
  // lib/data/catalog-import.ts's own bulkImportCatalogItems - a single
  // multi-row INSERT here hits Postgres's 65,535-bound-parameter-per-
  // statement limit at 10,923 rows when every optional column is filled in.
  const CHUNK_SIZE = 1000;
  for (let start = 0; start < toInsert.length; start += CHUNK_SIZE) {
    await db.insert(customerInquiries).values(toInsert.slice(start, start + CHUNK_SIZE));
  }

  return { created: toInsert.length, failures };
}
