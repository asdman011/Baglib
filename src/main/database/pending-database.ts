/**
 * Replacing the whole library (KEY-64): a restored backup, a library put back, or a reset.
 *
 * Many services hold the open database for the life of the app, so it is never swapped under them.
 * The new database is checked and left ready in `pending-database/`; the swap happens at the next
 * start, before anything opens the database. The library it replaces is moved to `kept-databases/`
 * and never deleted.
 */
import fs from 'node:fs';
import path from 'node:path';
import { createHash, randomUUID } from 'node:crypto';
import type { DatabaseSwapResult, KeptDatabase, PendingDatabase } from '../../shared/drive-backup';

interface PendingRecord extends PendingDatabase { version: 1; sha256?: string }
export interface DatabaseSwap { kind: PendingDatabase['kind']; commit(): void; rollback(): void }

/** What BagLib wrote for the user beside the database: folder name → parent. Books, media and downloads are not here. */
export const COMPANION_FOLDERS = {
  'card-media': 'data', 'manuscript-assets': 'data',
  boards: 'user', 'note-voice': 'user', covers: 'user', 'lecture-shots': 'user', 'lecture-transcripts': 'user',
} as const;
export type CompanionFolder = keyof typeof COMPANION_FOLDERS;
export function companionDirectory(dataDir: string, folder: CompanionFolder): string {
  return path.join(COMPANION_FOLDERS[folder] === 'data' ? dataDir : path.dirname(dataDir), folder);
}

const pendingDir = (dataDir: string) => path.join(dataDir, 'pending-database');
const keptDir = (dataDir: string) => path.join(dataDir, 'kept-databases');
const resultFile = (dataDir: string) => path.join(dataDir, 'last-database-swap.json');
const SUFFIXES = ['-wal', '-shm', ''] as const;
const KEPT_NAME = /^baglib-(\d{4}-\d{2}-\d{2}T\d{2}-\d{2}-\d{2}-\d{3}Z)-(restore|reset)\.db$/u;

export function fileSha256(file: string): string {
  const hash = createHash('sha256'), descriptor = fs.openSync(file, 'r'), buffer = Buffer.alloc(1024 * 1024);
  try { let bytes: number; while ((bytes = fs.readSync(descriptor, buffer, 0, buffer.length, null)) > 0) hash.update(buffer.subarray(0, bytes)); }
  finally { fs.closeSync(descriptor); }
  return hash.digest('hex');
}
function readPending(dataDir: string): PendingRecord | null {
  try {
    const value = JSON.parse(fs.readFileSync(path.join(pendingDir(dataDir), 'pending.json'), 'utf8')) as PendingRecord;
    return value.version === 1 && (value.kind === 'restore' || value.kind === 'reset') && !Number.isNaN(Date.parse(value.createdAt)) ? value : null;
  } catch { return null; }
}
export function pendingDatabase(dataDir: string): PendingDatabase | null {
  const value = readPending(dataDir);
  return value && { kind: value.kind, createdAt: value.createdAt, label: String(value.label || '') };
}
export function cancelPendingDatabase(dataDir: string): void { fs.rmSync(pendingDir(dataDir), { recursive: true, force: true }); }

/** A private folder to prepare in; `publishPendingDatabase` makes it the pending one in a single rename. */
export function createStagingFolder(dataDir: string): string {
  // Leftovers of a preparation that was cut off.
  for (const name of fs.existsSync(dataDir) ? fs.readdirSync(dataDir) : []) {
    if (/^pending-database\.[0-9a-f-]{36}$/u.test(name) && Date.now() - fs.statSync(path.join(dataDir, name)).mtimeMs > 24 * 3600_000) fs.rmSync(path.join(dataDir, name), { recursive: true, force: true });
  }
  const folder = path.join(dataDir, `pending-database.${randomUUID()}`);
  fs.mkdirSync(folder, { recursive: true });
  return folder;
}
export function publishPendingDatabase(dataDir: string, staging: string, kind: PendingDatabase['kind'], label: string): PendingDatabase {
  const database = path.join(staging, 'baglib.db');
  if (kind === 'restore' && !fs.existsSync(database)) throw new Error('storage');
  const record: PendingRecord = { version: 1, kind, createdAt: new Date().toISOString(), label: label.slice(0, 200), ...(kind === 'restore' ? { sha256: fileSha256(database) } : {}) };
  fs.writeFileSync(path.join(staging, 'pending.json'), JSON.stringify(record), { flag: 'wx' });
  cancelPendingDatabase(dataDir);
  fs.renameSync(staging, pendingDir(dataDir));
  return { kind, createdAt: record.createdAt, label: record.label };
}

export function lastDatabaseSwap(dataDir: string): DatabaseSwapResult | null {
  try {
    const value = JSON.parse(fs.readFileSync(resultFile(dataDir), 'utf8')) as DatabaseSwapResult;
    return (value.kind === 'restore' || value.kind === 'reset') && typeof value.ok === 'boolean' ? { kind: value.kind, ok: value.ok, at: String(value.at) } : null;
  } catch { return null; }
}
export function keptDatabases(dataDir: string): KeptDatabase[] {
  if (!fs.existsSync(keptDir(dataDir))) return [];
  return fs.readdirSync(keptDir(dataDir)).flatMap(name => {
    const match = KEPT_NAME.exec(name);
    if (!match) return [];
    const bytes = SUFFIXES.reduce((sum, suffix) => { const file = path.join(keptDir(dataDir), name + suffix); return sum + (fs.existsSync(file) ? fs.statSync(file).size : 0); }, 0);
    return [{ name, bytes, at: match[1].replace(/T(\d\d)-(\d\d)-(\d\d)-(\d{3})Z/u, 'T$1:$2:$3.$4Z'), reason: match[2] as KeptDatabase['reason'] }];
  }).sort((a, b) => b.at.localeCompare(a.at));
}
export function keptDatabasePath(dataDir: string, name: unknown): string {
  const file = typeof name === 'string' && KEPT_NAME.test(name) ? path.join(keptDir(dataDir), name) : '';
  if (!file || !fs.existsSync(file)) throw new Error('not-found');
  return file;
}

function copyMissing(from: string, to: string): void {
  for (const entry of fs.readdirSync(from, { withFileTypes: true })) {
    const source = path.join(from, entry.name), target = path.join(to, entry.name);
    if (entry.isDirectory()) copyMissing(source, target);
    else if (entry.isFile() && !fs.existsSync(target)) { fs.mkdirSync(to, { recursive: true }); fs.copyFileSync(source, target, fs.constants.COPYFILE_EXCL); }
  }
}

/** Call once at startup, with the database closed. Never throws: on any problem the current library stays. */
export function beginPendingDatabase(databasePath: string): DatabaseSwap | null {
  const dataDir = path.dirname(databasePath);
  const pending = readPending(dataDir);
  if (!pending) return null;
  const staged = path.join(pendingDir(dataDir), 'baglib.db');
  const kept = path.join(keptDir(dataDir), `baglib-${pending.createdAt.replace(/[:.]/gu, '-')}-${pending.kind}.db`);
  const report = (ok: boolean) => { try { fs.writeFileSync(resultFile(dataDir), JSON.stringify({ kind: pending.kind, ok, at: new Date().toISOString() })); } catch { /* the swap itself matters more */ } };
  const putBack = () => {
    // Only when the old library was really moved away is the new one cleared; otherwise it is still in place.
    if (fs.existsSync(kept)) for (const suffix of SUFFIXES) fs.rmSync(databasePath + suffix, { force: true });
    for (const suffix of SUFFIXES) if (fs.existsSync(kept + suffix) && !fs.existsSync(databasePath + suffix)) fs.renameSync(kept + suffix, databasePath + suffix);
  };
  const rollback = () => { try { putBack(); } finally { cancelPendingDatabase(dataDir); report(false); } };
  try {
    // A missing staged file with the old library already kept means an earlier start was cut off after the swap.
    const alreadySwapped = pending.kind === 'restore' && !fs.existsSync(staged) && fs.existsSync(kept);
    if (pending.kind === 'restore' && !alreadySwapped && fileSha256(staged) !== pending.sha256) throw new Error('damaged');
    if (!alreadySwapped) {
      fs.mkdirSync(keptDir(dataDir), { recursive: true });
      for (const suffix of SUFFIXES) if (fs.existsSync(databasePath + suffix) && !fs.existsSync(kept + suffix)) fs.renameSync(databasePath + suffix, kept + suffix);
      if (pending.kind === 'restore') fs.renameSync(staged, databasePath);
    }
    for (const folder of Object.keys(COMPANION_FOLDERS) as CompanionFolder[]) {
      const source = path.join(pendingDir(dataDir), 'files', folder);
      if (fs.existsSync(source)) copyMissing(source, companionDirectory(dataDir, folder));
    }
    return { kind: pending.kind, commit: () => { cancelPendingDatabase(dataDir); report(true); }, rollback };
  } catch (error) {
    console.error('[baglib/db] The prepared library could not be used; keeping the current one:', error);
    // Something else holds a file (a closing BagLib, a virus scanner): the prepared library waits for the next start.
    const busy = ['EBUSY', 'EPERM', 'EACCES'].includes((error as NodeJS.ErrnoException).code || '') && (pending.kind === 'reset' || fs.existsSync(staged));
    try { if (busy) putBack(); else rollback(); } catch (failure) { console.error('[baglib/db] Putting the current library back failed:', failure); }
    return null;
  }
}
