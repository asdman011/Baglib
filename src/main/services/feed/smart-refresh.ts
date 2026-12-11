/**
 * Smart background refresh for the Feed (KEY-619). The Feed refreshes about once an hour in the background, but
 * only at a good moment: when the user is away or only reading. It waits while heavy work runs (OCR, transcription)
 * or the computer is busy, and on battery it refreshes rarely. A refresh the user asks for always runs at once.
 */
export const FEED_SMART_REFRESH_INTERVAL_MS = 60 * 60 * 1000;
export const FEED_SMART_CHECK_MS = 2 * 60 * 1000;
export const FEED_BUSY_CPU_PERCENT = 60;
export const FEED_BATTERY_INTERVAL_MS = 3 * 60 * 60 * 1000;
/** Away from the keyboard this long counts as idle (the best moment). */
export const FEED_USER_IDLE_SEC = 120;

export interface FeedRefreshConditions {
  heavyWork: readonly string[];
  cpuBusyPercent: number | null;
  systemIdleSeconds: number | null;
  onBattery: boolean;
  /** Since the last finished refresh; null when none ran in this session. */
  sinceLastRefreshMs: number | null;
  refreshing: boolean;
}

export type FeedRefreshDecision =
  | { run: true; reason: 'idle' | 'light-activity' }
  | { run: false; reason: 'not-due' | 'refreshing' | 'heavy-work' | 'busy-computer' | 'battery' };

export function decideFeedRefresh(c: FeedRefreshConditions, intervalMs = FEED_SMART_REFRESH_INTERVAL_MS): FeedRefreshDecision {
  if (c.refreshing) return { run: false, reason: 'refreshing' };
  if (c.sinceLastRefreshMs !== null && c.sinceLastRefreshMs < intervalMs) return { run: false, reason: 'not-due' };
  if (c.heavyWork.length > 0) return { run: false, reason: 'heavy-work' };
  if (c.cpuBusyPercent !== null && c.cpuBusyPercent >= FEED_BUSY_CPU_PERCENT) return { run: false, reason: 'busy-computer' };
  if (c.onBattery && c.sinceLastRefreshMs !== null && c.sinceLastRefreshMs < FEED_BATTERY_INTERVAL_MS) return { run: false, reason: 'battery' };
  return { run: true, reason: (c.systemIdleSeconds ?? 0) >= FEED_USER_IDLE_SEC ? 'idle' : 'light-activity' };
}
