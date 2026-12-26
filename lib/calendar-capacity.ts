export interface CapacityScheduleEntry {
  id: number;
  userId: number;
  date: string;
  startTime: string;
  endTime: string;
}

const DEFAULT_WEEKLY_TARGET_MINUTES = 40 * 60;

function toMinutes(time: string): number {
  const [h, m] = time.split(":").map(Number);
  return h * 60 + m;
}

/** Total scheduled minutes this week, grouped by carpenter id. */
export function computeWeeklyMinutesByCarpenter(entries: CapacityScheduleEntry[]): Map<number, number> {
  const byUser = new Map<number, number>();
  for (const entry of entries) {
    const minutes = toMinutes(entry.endTime) - toMinutes(entry.startTime);
    byUser.set(entry.userId, (byUser.get(entry.userId) ?? 0) + Math.max(0, minutes));
  }
  return byUser;
}

export interface CapacityRow {
  userId: number;
  totalMinutes: number;
  targetMinutes: number;
}

export function buildCapacityRows(
  entries: CapacityScheduleEntry[],
  carpenterIds: number[],
  targetMinutes: number = DEFAULT_WEEKLY_TARGET_MINUTES
): CapacityRow[] {
  const byUser = computeWeeklyMinutesByCarpenter(entries);
  return carpenterIds.map((userId) => ({
    userId,
    totalMinutes: byUser.get(userId) ?? 0,
    targetMinutes,
  }));
}

/**
 * Whether a candidate shift (not necessarily saved yet) overlaps an
 * existing entry for the same carpenter and day. Excludes any existing
 * entry sharing the candidate's own id, so checking a shift being edited
 * against the full entry list it's already a member of never conflicts
 * with its own prior state - pass id: 0 (or any id no real entry has) for
 * a brand-new, not-yet-created shift.
 */
export function hasOverlappingEntry(candidate: CapacityScheduleEntry, entries: CapacityScheduleEntry[]): boolean {
  return entries.some(
    (entry) =>
      entry.id !== candidate.id &&
      entry.userId === candidate.userId &&
      entry.date === candidate.date &&
      toMinutes(entry.startTime) < toMinutes(candidate.endTime) &&
      toMinutes(candidate.startTime) < toMinutes(entry.endTime)
  );
}

/** IDs of entries that overlap another entry for the same carpenter on the same day. */
export function findConflictingEntryIds(entries: CapacityScheduleEntry[]): Set<number> {
  const conflicts = new Set<number>();
  const byUserDate = new Map<string, CapacityScheduleEntry[]>();

  for (const entry of entries) {
    const key = `${entry.userId}|${entry.date}`;
    const group = byUserDate.get(key) ?? [];
    group.push(entry);
    byUserDate.set(key, group);
  }

  for (const group of byUserDate.values()) {
    for (let i = 0; i < group.length; i++) {
      for (let j = i + 1; j < group.length; j++) {
        const a = group[i];
        const b = group[j];
        const overlap = toMinutes(a.startTime) < toMinutes(b.endTime) && toMinutes(b.startTime) < toMinutes(a.endTime);
        if (overlap) {
          conflicts.add(a.id);
          conflicts.add(b.id);
        }
      }
    }
  }

  return conflicts;
}
