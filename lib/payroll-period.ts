import { addDays, addWeeks, getMondayOf } from "@/lib/calendar-week";

const DATE_STRING_RE = /^\d{4}-\d{2}-\d{2}$/;

/**
 * True for a well-formed "YYYY-MM-DD" calendar date - rejects "" (an owner
 * clearing a DateRangePicker input submits an empty string, not a missing
 * param) and a nonsense date like "2026-02-30" that a bare `new Date(...)`
 * would otherwise silently roll over into March.
 */
export function isValidDateString(value: string): boolean {
  if (!DATE_STRING_RE.test(value)) return false;
  const d = new Date(`${value}T00:00:00Z`);
  return !Number.isNaN(d.getTime()) && d.toISOString().slice(0, 10) === value;
}

/** True when both dates are well-formed and periodStart <= periodEnd. */
export function isValidPeriod(periodStart: string, periodEnd: string): boolean {
  return isValidDateString(periodStart) && isValidDateString(periodEnd) && periodStart <= periodEnd;
}

/** The most recently completed Mon-Sun week, Copenhagen time. */
export function defaultPayrollPeriod(): { periodStart: string; periodEnd: string } {
  const periodStart = addWeeks(getMondayOf(new Date()), -1);
  return { periodStart, periodEnd: addDays(periodStart, 6) };
}

/**
 * Falls back to the default last-full-week range when from/to is missing,
 * malformed, empty, or reversed, instead of passing a bad value through to
 * getPayrollReport (which throws on an unparseable date). A cleared
 * DateRangePicker input submits "?from=&to=..." - an empty string, not an
 * absent param - so a plain `from ?? default` doesn't catch it.
 */
export function resolvePayrollPeriod(from: string | undefined, to: string | undefined): { periodStart: string; periodEnd: string } {
  if (from && to && isValidPeriod(from, to)) {
    return { periodStart: from, periodEnd: to };
  }
  return defaultPayrollPeriod();
}
