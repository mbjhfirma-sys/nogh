import type { PayrollReportRow } from "@/lib/data/payroll";

const HEADER = "Navn;Normaltimer;Overtimer;Timeløn;Overhead %;Samlet pris;Udbetalt";

/**
 * Semicolon-delimited, unquoted. No field here can contain a semicolon -
 * carpenter names are plain text with no punctuation precedent elsewhere in
 * this codebase - so quoting would add complexity without a real case to
 * handle.
 */
export function buildPayrollCsv(rows: PayrollReportRow[]): string {
  const lines = rows.map((row) => {
    const normalHours = (row.totalNormalMinutes / 60).toFixed(1);
    const overtimeHours = (row.totalOvertimeMinutes / 60).toFixed(1);
    const paid = row.alreadyPaid ? "Ja" : "Nej";
    return [row.name, normalHours, overtimeHours, row.hourlyCostRate, row.overheadPercent, row.totalCost.toFixed(2), paid].join(";");
  });

  return [HEADER, ...lines].join("\n");
}
