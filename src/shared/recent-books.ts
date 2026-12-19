export interface RecentReadingActivity {
  workId: string;
  lastOpenedAt: number;
}

/** When each work was last opened, for sorting by it. */
export function lastOpened(activity: readonly RecentReadingActivity[]): Map<string, number> {
  const times = new Map<string, number>();
  for (const { workId, lastOpenedAt } of activity) {
    if (Number.isFinite(lastOpenedAt) && lastOpenedAt > 0) times.set(workId, Math.max(times.get(workId) ?? 0, lastOpenedAt));
  }
  return times;
}

/** The items opened most recently, newest first, leaving out the one in use (the reader's Open recent, KEY-749). */
export function recentlyOpened<T extends { id: string }>(items: readonly T[], openedAt: ReadonlyMap<string, number>, currentId: string | undefined, limit = 6): T[] {
  return items
    .filter(item => item.id !== currentId && (openedAt.get(item.id) ?? 0) > 0)
    .sort((a, b) => (openedAt.get(b.id) ?? 0) - (openedAt.get(a.id) ?? 0))
    .slice(0, limit);
}
