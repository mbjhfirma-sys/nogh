import { NextResponse } from "next/server";
import { requireOwnerSession } from "@/lib/data/session";
import { getPayrollReport } from "@/lib/data/payroll";
import { buildPayrollCsv } from "@/lib/payroll-csv";

export async function GET(_request: Request, { params }: { params: Promise<{ periodStart: string; periodEnd: string }> }) {
  const { periodStart, periodEnd } = await params;

  const session = await requireOwnerSession();
  const rows = await getPayrollReport(session, periodStart, periodEnd);
  const csv = buildPayrollCsv(rows);

  return new NextResponse(csv, {
    headers: {
      "Content-Type": "text/csv; charset=utf-8",
      "Content-Disposition": `attachment; filename="loneksport-${periodStart}-${periodEnd}.csv"`,
    },
  });
}
