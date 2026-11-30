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
