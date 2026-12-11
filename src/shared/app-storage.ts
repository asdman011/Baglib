/** Settings > Storage (KEY-623): how much space BagLib takes, an optional limit, and where its data lives. */

/** The user's limit in whole gigabytes; 0 or missing means no limit. */
export const STORAGE_LIMIT_SETTING = 'storage.limitGb.v1';
/** Warn once usage reaches this share of the limit, and again when it is passed. */
export const STORAGE_NEAR_SHARE = 0.9;
/** Chromium's HTTP cache per browser profile (Feed, Courses, the app itself). */
export const BROWSER_CACHE_CAP_BYTES = 200 * 1024 * 1024;
/** Above this, a profile's HTTP and code caches are cleared by the periodic check. */
export const BROWSER_CACHE_TRIM_BYTES = 300 * 1024 * 1024;
export const GB = 1024 ** 3;

/** "5.2 GB" / "5.2 غ.ب": a size with its unit, for any count of bytes. */
export function formatStorageSize(bytes: number, lang: string): string {
  const units = lang === 'ar' ? ['بايت', 'ك.ب', 'م.ب', 'غ.ب', 'ت.ب'] : ['B', 'KB', 'MB', 'GB', 'TB'];
  let value = Math.max(0, bytes), unit = 0;
  while (value >= 1024 && unit < units.length - 1) { value /= 1024; unit += 1; }
  const number = value.toLocaleString(lang === 'ar' ? 'ar' : 'en', { maximumFractionDigits: unit >= 3 ? 1 : 0 });
  return `${number} ${units[unit]}`;
}

export type StorageCategory = 'library' | 'backups' | 'quran' | 'references' | 'feed' | 'browserCache' | 'browserData' | 'other';
export const STORAGE_CATEGORIES: readonly StorageCategory[] = ['library', 'backups', 'quran', 'references', 'feed', 'browserData', 'browserCache', 'other'];

export interface AppStorageReport {
  /** Where BagLib keeps its data now. */
  location: string;
  /** True when the data was moved away from the standard place. */
  moved: boolean;
  totalBytes: number;
  categories: Record<StorageCategory, number>;
  /** Free space on the drive that holds the data; null when it can't be read. */
  freeBytes: number | null;
  limitGb: number;
  state: StorageLimitState;
  measuredAt: string;
}

export type MoveCheckResult = { ok: true; target: string } | { ok: false; reason: 'same' | 'inside' | 'not-writable' | 'no-space' | 'not-empty' };

export type StorageLimitState = 'none' | 'ok' | 'near' | 'over';

export function normalizeLimitGb(value: unknown): number {
  const n = typeof value === 'number' ? value : typeof value === 'string' ? Number(value) : 0;
  return Number.isFinite(n) && n > 0 ? Math.min(10_000, Math.round(n)) : 0;
}

export function limitState(totalBytes: number, limitGb: number): StorageLimitState {
  if (!limitGb) return 'none';
  const limit = limitGb * GB;
  return totalBytes >= limit ? 'over' : totalBytes >= limit * STORAGE_NEAR_SHARE ? 'near' : 'ok';
}

const CACHE_DIRS = new Set(['cache', 'code cache', 'gpucache', 'dawngraphitecache', 'dawnwebgpucache', 'grshadercache', 'graphitedawncache', 'shadercache', 'gpupersistentcache', 'cachestorage', 'scriptcache', 'docx-view-cache']);
const BACKUP_DIRS = new Set(['migration-backups', 'snapshots', 'emergency-copies']);
const REFERENCE_ROOTS = new Set(['sunnah', 'dictionaries', 'poetry-narrations', 'athan-recordings']);
const LIBRARY_ROOTS = new Set(['data', 'covers', 'managed_books', 'boards', 'note-voice', 'lecture-shots', 'lecture-transcripts', 'imports', 'save-staging', 'pdf-editor', 'pdf-processor']);

/** Which group a file belongs to, from its path inside the data folder (either slash). */
export function classifyStoragePath(relative: string): StorageCategory {
  const parts = relative.split(/[\\/]+/u).filter(Boolean).map(p => p.toLowerCase());
  if (!parts.length) return 'other';
  if (parts.slice(0, -1).some(p => CACHE_DIRS.has(p))) return 'browserCache';
  if (parts.slice(0, -1).some(p => BACKUP_DIRS.has(p))) return 'backups';
  const [root] = parts;
  if (root === 'quran') return 'quran';
  if (REFERENCE_ROOTS.has(root)) return 'references';
  if (LIBRARY_ROOTS.has(root)) return 'library';
  if (root === 'partitions') {
    if (parts.length === 2) {
      const file = parts[1];
      if (file.startsWith('bayan_poetry')) return 'references';
      if (file.startsWith('baglib_feed')) return 'feed';
      return file.startsWith('.poetry') ? 'references' : 'other';
    }
    if (parts[1].startsWith('.poetry')) return 'references';
    return 'browserData';
  }
  if (root === 'extensions' || root === 'extensions-compat' || root === 'logs' || root === 'features') return 'other';
  return 'browserData';
}
