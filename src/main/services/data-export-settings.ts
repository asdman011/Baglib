import type Database from 'better-sqlite3';
import { isDeviceSetting, withoutSecrets } from './sync/backup-settings';

/**
 * KEY-600: Portable settings filter for "Export my data".
 *
 * Reuses `isDeviceSetting` and `withoutSecrets` from `backup-settings.ts`, and additionally
 * drops absolute local file paths, window/layout/panel geometry, recent-file/tab/history
 * lists, and local cache/index markers so the exported settings file is safe and portable.
 */

const NON_PORTABLE_SETTING_KEYS: readonly RegExp[] = [
  // Window positions, sizes, panel widths, layout geometry, and open tabs
  /\.position\.v\d+$/iu,
  /\.window\./iu,
  /^window[.:_-]/iu,
  /^baglib\.panel-widths\./iu,
  /^reader\.chrome\./iu,
  /^workspace\.tabs\./iu,
  /^workspace\.(?:recent|closed|usage)\./iu,
  /^dashboard\.layout\./iu,
  /^baglib\.statistics\.prefs\./iu,
  /^baglib\.notes\.folder$/iu,
  /^baglib:last-(?:manuscript|chapter)-id$/iu,
  /^baglib:pending-/iu,
  /^baglib-planner-timer-running$/iu,
  /^planner\.completedCollapsed\./iu,

  // Recent-file lists, lookup/notification histories, caches, and sync/index ledgers
  /(?:^|[.:_-])(?:recent|recents|recentfiles|recent_files|history|cache|seen|seen-at|checked)(?:\.v\d+)?$/iu,
  /^notifications\.(?:history|seen-at)\./iu,
  /^dictionary\.history\./iu,
  /^planner\.reminder-delivery\./iu,
  /^rss\.seen\./iu,
  /^athan\.mawaqit\.cache\./iu,
  /^sources\.feed\.checked\./iu,
  /^search\.(?:bookIndex|foldVersion)\b/iu,
  /^ocrPage:/iu,
  /^boards\.migration\./iu,
  /^dashboard\.scratchpad\.draft\./iu,
  /^islamic\.continue\./iu,

  // Settings whose primary purpose is storing local paths or machine-bound integrations
  /^save\.backupFolder\./iu,
  /^media\.lecture-subtitles\./iu,
  /^media\.lectures(?:-works)?\./iu,
  /^browser\.extensions\./iu,
  /^cloud_storage_config$/iu,
  /^courses\.coursera\.(?:v1|notes\.v1)$/iu,
];

const SECRET_PROP_NAME =
  /(?:api.?key|access.?key(?:.?id)?|private.?key|token|password|passphrase|secret|userkey|credentials?|authorization|cookie)$/iu;

const NON_PORTABLE_PROP_NAME =
  /(?:^|[_.-])(?:dir|folder|path|filepath|file_path|directory|libraryfolder|backupfolder|executable|binary|rootpath|localpath|recent|recents|recentfiles|recent_files|closedtabs|opentabs|lastopened|windowbounds|windowstate|windowsize|panelwidths|bounds|splitter|scrolltop|scrollleft)$/iu;

const WINDOWS_DRIVE_PATH = /^[A-Za-z]:[\\/]/u;
const WINDOWS_UNC_PATH = /^\\\\[^\\]+\\[^\\]+/u;
const FILE_URL_PATH = /^file:\/\//iu;
const UNIX_ABSOLUTE_PATH =
  /^\/(?:Users|home|var|tmp|opt|etc|Volumes|mnt|media|root|Library|Applications|System|private|usr|srv|run|proc)(?:\/|$)/u;
const HOME_TILDE_PATH = /^~[\\/]/u;

export function looksLikeAbsoluteFilePath(value: string): boolean {
  const trimmed = value.trim();
  if (!trimmed) return false;
  return (
    WINDOWS_DRIVE_PATH.test(trimmed) ||
    WINDOWS_UNC_PATH.test(trimmed) ||
    FILE_URL_PATH.test(trimmed) ||
    UNIX_ABSOLUTE_PATH.test(trimmed) ||
    HOME_TILDE_PATH.test(trimmed)
  );
}

export function isNonPortableSettingKey(key: string): boolean {
  if (isDeviceSetting(key)) return true;
  return NON_PORTABLE_SETTING_KEYS.some(pattern => pattern.test(key));
}

const DROPPED = Symbol('dropped');

function sanitizeValueRecursive(value: unknown): unknown | typeof DROPPED {
  if (value === null || typeof value === 'boolean' || typeof value === 'number') {
    return value;
  }
  if (typeof value === 'string') {
    return looksLikeAbsoluteFilePath(value) ? DROPPED : value;
  }
  if (Array.isArray(value)) {
    const kept: unknown[] = [];
    let droppedAny = false;
    for (const item of value) {
      const cleaned = sanitizeValueRecursive(item);
      if (cleaned === DROPPED) {
        droppedAny = true;
      } else {
        kept.push(cleaned);
      }
    }
    if (value.length > 0 && kept.length === 0 && droppedAny) {
      return DROPPED;
    }
    return kept;
  }
  if (typeof value === 'object') {
    const entries = Object.entries(value as Record<string, unknown>);
    const out: Record<string, unknown> = {};
    let droppedAny = false;
    for (const [prop, child] of entries) {
      if (SECRET_PROP_NAME.test(prop) || NON_PORTABLE_PROP_NAME.test(prop)) {
        droppedAny = true;
        continue;
      }
      const cleaned = sanitizeValueRecursive(child);
      if (cleaned === DROPPED) {
        droppedAny = true;
        continue;
      }
      out[prop] = cleaned;
    }
    if (entries.length > 0 && Object.keys(out).length === 0 && droppedAny) {
      return DROPPED;
    }
    return out;
  }
  return DROPPED;
}

export interface PortableSettingsSnapshot {
  settings: Record<string, unknown>;
  exportedCount: number;
  excludedCount: number;
}

/**
 * Filters a raw `app_settings` map down to portable user preferences only.
 */
export function filterPortableSettings(rawSettings: Record<string, unknown>): PortableSettingsSnapshot {
  const settings: Record<string, unknown> = {};
  let exportedCount = 0;
  let excludedCount = 0;

  for (const key of Object.keys(rawSettings).sort((a, b) => a.localeCompare(b))) {
    if (isNonPortableSettingKey(key)) {
      excludedCount += 1;
      continue;
    }
    const { value: secretFree } = withoutSecrets(rawSettings[key]);
    const sanitized = sanitizeValueRecursive(secretFree);
    if (sanitized === DROPPED) {
      excludedCount += 1;
      continue;
    }
    settings[key] = sanitized;
    exportedCount += 1;
  }

  return { settings, exportedCount, excludedCount };
}

/**
 * Reads `app_settings` from a SQLite database (read-only) and returns portable preferences.
 */
export function readPortableSettings(db: Database.Database): PortableSettingsSnapshot {
  const raw: Record<string, unknown> = {};
  try {
    const rows = db.prepare('SELECT key, value FROM app_settings').all() as {
      key: string;
      value: string;
    }[];
    for (const row of rows) {
      try {
        raw[row.key] = JSON.parse(row.value);
      } catch {
        raw[row.key] = row.value;
      }
    }
  } catch {
    // Minimal test DB without app_settings table.
  }
  return filterPortableSettings(raw);
}
