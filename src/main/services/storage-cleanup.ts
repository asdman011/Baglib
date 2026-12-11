/**
 * Baglib — automatic cleanup of leftovers (KEY-622).
 *
 * - Update backups: a copy of the library is saved before every database update (`migration-backups`) and none was
 *   ever removed (12 copies, about 1 GB, on one real profile). The newest `keep` stay; older ones go, as do the
 *   temporary files of a copy that was interrupted.
 * - Poetry imports: an import builds its database in `partitions/.poetry-*` and only removes it when it succeeds, so a
 *   failed or cancelled import left hundreds of MB behind. Entries untouched for a day are removed; a running import
 *   keeps writing, so it is never old enough.
 * Everything is async and best effort: a file that cannot be removed now is left for the next start.
 */
import fs from 'node:fs/promises';
import path from 'node:path';

export interface CleanupResult { removed: string[]; bytes: number }

const BACKUP = /^before-migration-(\d+)-[0-9a-f-]+\.db$/u;
const BACKUP_SIDECAR = /^(before-migration-\d+-[0-9a-f-]+\.db)-(?:shm|wal|journal)$/u;
const BACKUP_TEMP = /^before-migration-\d+-[0-9a-f-]+\.db\.tmp(?:-shm|-wal|-journal)?$/u;
const DAY_MS = 24 * 60 * 60 * 1000;
const HOUR_MS = 60 * 60 * 1000;

async function sizeAndNewest(target: string): Promise<{ bytes: number; newest: number }> {
  const info = await fs.lstat(target);
  if (!info.isDirectory()) return { bytes: info.size, newest: info.mtimeMs };
  let bytes = 0, newest = info.mtimeMs;
  for (const entry of await fs.readdir(target)) {
    const inner = await sizeAndNewest(path.join(target, entry));
    bytes += inner.bytes;
    newest = Math.max(newest, inner.newest);
  }
  return { bytes, newest };
}

async function remove(target: string, result: CleanupResult): Promise<void> {
  try {
    const { bytes } = await sizeAndNewest(target);
    await fs.rm(target, { recursive: true, force: true });
    result.removed.push(target);
    result.bytes += bytes;
  } catch {
    // In use or already gone: try again next start.
  }
}

/** Keeps the `keep` newest update backups and removes older ones and leftover temporary copies. */
export async function pruneMigrationBackups(directory: string, keep = 2, now = Date.now()): Promise<CleanupResult> {
  const result: CleanupResult = { removed: [], bytes: 0 };
  let names: string[];
  try { names = await fs.readdir(directory); } catch { return result; }
  const backups = names.map(name => ({ name, at: Number(BACKUP.exec(name)?.[1]) })).filter(b => Number.isFinite(b.at) && b.at > 0).sort((a, b) => b.at - a.at);
  for (const old of backups.slice(Math.max(0, keep))) await remove(path.join(directory, old.name), result);
  // SQLite side files of a backup that was opened once; they go with their backup.
  const kept = new Set(backups.slice(0, Math.max(0, keep)).map(b => b.name));
  for (const name of names) {
    const base = BACKUP_SIDECAR.exec(name)?.[1];
    if (base && !kept.has(base)) await remove(path.join(directory, name), result);
  }
  for (const name of names.filter(n => BACKUP_TEMP.test(n))) {
    const file = path.join(directory, name);
    const info = await fs.lstat(file).catch(() => null);
    if (info?.isFile() && now - info.mtimeMs > HOUR_MS) await remove(file, result);
  }
  return result;
}

/** Removes poetry import staging (`.poetry-*`) that nothing has written to for a day. */
export async function removeStalePoetryStaging(partitions: string, now = Date.now()): Promise<CleanupResult> {
  const result: CleanupResult = { removed: [], bytes: 0 };
  let names: string[];
  try { names = await fs.readdir(partitions); } catch { return result; }
  for (const name of names.filter(n => n.startsWith('.poetry-'))) {
    const target = path.join(partitions, name);
    const age = await sizeAndNewest(target).then(s => now - s.newest, () => 0);
    if (age > DAY_MS) await remove(target, result);
  }
  return result;
}

/** Both cleanups for a BagLib profile; returns what was freed. */
export async function cleanUpLeftovers(userData: string, databaseDirectory: string): Promise<CleanupResult> {
  const backups = await pruneMigrationBackups(path.join(databaseDirectory, 'migration-backups'));
  const poetry = await removeStalePoetryStaging(path.join(userData, 'partitions'));
  return { removed: [...backups.removed, ...poetry.removed], bytes: backups.bytes + poetry.bytes };
}
