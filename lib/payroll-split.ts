export type PayrollWeekSplit = { weekStart: string; normalMinutes: number; overtimeMinutes: number };

/**
 * Splits each week's total minutes into normal/overtime against the
 * weekly target independently - never summed or averaged across weeks
 * first, so a light week can't offset a heavy week into a false "no
 * overtime" result (same clamped-at-zero shape as lib/time-balance.ts's
 * computeTimeBalance, reimplemented for a person-across-projects sum
 * rather than a project-scoped one).
 */
export function computeNormalOvertimeSplit(
  totalMinutesByWeek: Map<string, number>,
  weeklyTargetMinutes: number
): PayrollWeekSplit[] {
  return [...totalMinutesByWeek.entries()]
    .sort(([a], [b]) => a.localeCompare(b))
    .map(([weekStart, total]) => ({
      weekStart,
      normalMinutes: Math.min(total, weeklyTargetMinutes),
      overtimeMinutes: Math.max(total - weeklyTargetMinutes, 0),
    }));
}
