import type { PayrollReportRow } from "@/lib/data/payroll";

const HEADER = "Navn;Normaltimer;Overtimer;Timeløn;Overhead %;Samlet pris;Udbetalt";

/**
 * employees/validation.ts puts no character restriction on a carpenter's
 * name, so it can legally contain a semicolon or a newline - quote per
 * RFC 4180 (wrap in double quotes, double any embedded double quote)
 * whenever a field contains the delimiter, a quote, or a line break, so
 * such a value can never be mistaken for an extra column or row.
 */
function escapeCsvField(value: string): string {
  if (/[;"\n\r]/.test(value)) {
    return `"${value.replace(/"/g, '""')}"`;
  }
  return value;
}

export function buildPayrollCsv(rows: PayrollReportRow[]): string {
  const lines = rows.map((row) => {
    const normalHours = (row.totalNormalMinutes / 60).toFixed(1);
    const overtimeHours = (row.totalOvertimeMinutes / 60).toFixed(1);
    const paid = row.alreadyPaid ? "Ja" : "Nej";
    const fields = [row.name, normalHours, overtimeHours, String(row.hourlyCostRate), String(row.overheadPercent), row.totalCost.toFixed(2), paid];
    return fields.map(escapeCsvField).join(";");
  });

  return [HEADER, ...lines].join("\n");
}
