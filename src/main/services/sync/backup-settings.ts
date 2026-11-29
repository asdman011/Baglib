import type Database from 'better-sqlite3';

/**
 * Sign-ins, passwords and keys never leave this device in a Drive backup, and a restore keeps the
 * ones this device already has (KEY-64).
 */
const DEVICE_KEYS = [/^private\./u, /^app_lock:/u, /^courses\.coursera\.account\./u];
const SECRET_FIELD = /(?:api.?key|access.?key(?:.?id)?|private.?key|token|password|passphrase|secret|userkey|credentials?|authorization|cookie)$/iu;

export const isDeviceSetting = (key: string): boolean => DEVICE_KEYS.some(pattern => pattern.test(key)) || SECRET_FIELD.test(key);

/** The same value with every secret text emptied; `found` says whether there was one. */
export function withoutSecrets(value: unknown): { value: unknown; found: boolean } {
  let found = false;
  const walk = (item: unknown): unknown => {
    if (Array.isArray(item)) return item.map(walk);
    if (!item || typeof item !== 'object') return item;
    return Object.fromEntries(Object.entries(item).map(([name, child]) => {
      if (typeof child === 'string' && SECRET_FIELD.test(name)) { if (child) found = true; return [name, '']; }
      return [name, walk(child)];
    }));
  };
  return { value: walk(value), found };
}
const parsed = (text: string): unknown => { try { return JSON.parse(text); } catch { return null; } };
type Row = { key: string; value: string; updated_at: string | null };
const rows = (db: Database.Database): Row[] => db.prepare('SELECT key, value, updated_at FROM app_settings').all() as Row[];

/** Removes secrets from a copy of the library. The caller vacuums the copy so no deleted text stays in it. */
export function stripDeviceSettings(copy: Database.Database): void {
  copy.transaction(() => {
    const remove = copy.prepare('DELETE FROM app_settings WHERE key = ?'), update = copy.prepare('UPDATE app_settings SET value = ? WHERE key = ?');
    for (const row of rows(copy)) {
      if (isDeviceSetting(row.key)) { remove.run(row.key); continue; }
      const clean = withoutSecrets(parsed(row.value));
      if (clean.found) update.run(JSON.stringify(clean.value), row.key);
    }
  })();
}

/** Puts this device's own sign-ins, lock and keys into a library about to be restored. */
export function keepDeviceSettings(current: Database.Database, restored: Database.Database): void {
  restored.transaction(() => {
    const remove = restored.prepare('DELETE FROM app_settings WHERE key = ?');
    const put = restored.prepare('INSERT OR REPLACE INTO app_settings (key, value, updated_at) VALUES (?, ?, ?)');
    for (const row of rows(restored)) if (isDeviceSetting(row.key)) remove.run(row.key);
    for (const row of rows(current)) if (isDeviceSetting(row.key) || withoutSecrets(parsed(row.value)).found) put.run(row.key, row.value, row.updated_at);
  })();
}
