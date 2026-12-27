import type { PayrollReportRow } from "@/lib/data/payroll";
import { formatDecimalDaDK, formatHoursDaDK } from "@/lib/payroll-format";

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

/**
 * CSV/formula-injection mitigation: a field value starting with =, +, - or
 * @ can be interpreted as a formula by Excel/Sheets on open. Only name needs
 * this - it's the one field here that can contain arbitrary owner-entered
 * text; every other field is a number or a fixed Ja/Delvist/Nej string that
 * can't start with one of these characters.
 */
function neutralizeFormulaPrefix(value: string): string {
  return /^[=+\-@]/.test(value) ? `'${value}` : value;
}

function formatNullableDecimal(value: number | null): string {
  return value == null ? "" : formatDecimalDaDK(value);
}

export function buildPayrollCsv(rows: PayrollReportRow[]): string {
  const lines = rows.map((row) => {
    const normalHours = formatHoursDaDK(row.totalNormalMinutes);
    const overtimeHours = formatHoursDaDK(row.totalOvertimeMinutes);
    const paid = row.alreadyPaid ? "Ja" : row.partiallyPaid ? "Delvist" : "Nej";
    const fields = [
      neutralizeFormulaPrefix(row.name),
      normalHours,
      overtimeHours,
      formatNullableDecimal(row.hourlyCostRate),
      formatNullableDecimal(row.overheadPercent),
      formatNullableDecimal(row.totalCost),
      paid,
    ];
    return fields.map(escapeCsvField).join(";");
  });

  return [HEADER, ...lines].join("\n");
}
