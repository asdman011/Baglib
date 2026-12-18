// KEY-740: Today's hadith and Quran cards remember what they last showed, so the next start can paint them at once
// instead of waiting for the Sunnah and Quran readers. The data lives in this window's local storage only; the
// cards still read the real data (the hadith when its inputs change, the Quran card once the start has settled).

const PREFIX = 'baglib.todayCard.v1.';

interface CacheEntry<T> {
  key: string;
  value: T;
}

/** The cached value for `name`, or null when there is none or it was saved for different inputs. */
export function readTodayCard<T>(name: string, key: string): T | null {
  try {
    const raw = window.localStorage?.getItem(PREFIX + name);
    if (!raw) return null;
    const entry = JSON.parse(raw) as CacheEntry<T>;
    return entry && entry.key === key && entry.value != null ? entry.value : null;
  } catch {
    return null;
  }
}

/** The last value saved for `name`, whatever its inputs were (for show-then-refresh cards). */
export function readLastTodayCard<T>(name: string): { key: string; value: T } | null {
  try {
    const raw = window.localStorage?.getItem(PREFIX + name);
    if (!raw) return null;
    const entry = JSON.parse(raw) as CacheEntry<T>;
    return entry && typeof entry.key === 'string' && entry.value != null ? entry : null;
  } catch {
    return null;
  }
}

export function writeTodayCard<T>(name: string, key: string, value: T): void {
  try {
    window.localStorage?.setItem(PREFIX + name, JSON.stringify({ key, value } satisfies CacheEntry<T>));
  } catch {
    // Storage full or unavailable: the card simply loads normally next time.
  }
}

export function clearTodayCard(name: string): void {
  try { window.localStorage?.removeItem(PREFIX + name); } catch { /* nothing to clear */ }
}

/** Run `task` once the page is idle, or after `timeoutMs` at the latest. Returns a cancel function. */
export function whenIdle(task: () => void, timeoutMs = 4000): () => void {
  const w = window as Window & {
    requestIdleCallback?: (cb: () => void, opts?: { timeout: number }) => number;
    cancelIdleCallback?: (id: number) => void;
  };
  if (typeof w.requestIdleCallback === 'function') {
    const id = w.requestIdleCallback(task, { timeout: timeoutMs });
    return () => w.cancelIdleCallback?.(id);
  }
  const id = window.setTimeout(task, Math.min(timeoutMs, 1500));
  return () => window.clearTimeout(id);
}
