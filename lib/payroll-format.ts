/**
 * da-DK convention: comma decimal separator, no thousands grouping - shared
 * between the CSV export (lib/payroll-csv.ts) and PayrollReportTable so both
 * render the same numbers the same way.
 */
export function formatDecimalDaDK(value: number, decimals = 2): string {
  return value.toFixed(decimals).replace(".", ",");
}

/**
 * 2 decimal places (not 1) so that normalHours/overtimeHours * hourlyCostRate
 * reconciles with the displayed totalCost for any real-world shift length -
 * minutes are always whole, so hours is always a multiple of 1/60, and 2
 * decimals captures that without rounding error beyond a trivial fraction of
 * a minute.
 */
export function formatHoursDaDK(minutes: number): string {
  return formatDecimalDaDK(minutes / 60, 2);
}
