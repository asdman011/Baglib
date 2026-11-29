import Database from 'better-sqlite3';
import fs from 'node:fs';
import { mkdir, readFile, rm } from 'node:fs/promises';
import path from 'node:path';
import type { Migration } from '../../database/migrator';
import { runMigrations } from '../../database/migrator';
import { COMPANION_FOLDERS, companionDirectory, fileSha256, type CompanionFolder } from '../../database/pending-database';
import { keepDeviceSettings, stripDeviceSettings } from './backup-settings';
import { extractZipEntry, readZipEntries, writeZip, type ZipSource } from './zip-file';

/** The backup file: one ZIP that the local snapshot restore can read too. */
export interface BackupManifest {
  format: 'baglib-backup'; version: 1; createdAt: string; appVersion: string; schema: number;
  /** SHA-256 of `baglib.db`. */
  checksum: string;
  files: { name: string; bytes: number; sha256: string }[];
  stats: { booksCount: number; annotationsCount: number; settingsCount: number; databaseSizeBytes: number };
  // Read by the local snapshot list when the file is put in its folder.
  id: string; fileName: string; timestamp: number; formattedDate: string; sizeBytes: number; description: string; baglibVersion: string;
}
const MAX_MANIFEST = 32 * 1024 * 1024;
const FOLDERS = Object.keys(COMPANION_FOLDERS) as CompanionFolder[];
const SEGMENT = /^[^<>:"/\\|?*\u0000-\u001f]{1,200}$/u;

export function schemaVersion(db: Database.Database): number {
  if (!db.prepare("SELECT 1 FROM sqlite_master WHERE name='_migrations'").get()) return 0;
  return (db.prepare('SELECT MAX(id) AS id FROM _migrations').get() as { id: number | null }).id ?? 0;
}
const count = (db: Database.Database, table: string): number => {
  try { return (db.prepare(`SELECT COUNT(*) AS n FROM "${table}"`).get() as { n: number }).n; } catch { return 0; }
};

/** What the user wrote: notes, highlights, quotes, bookmarks and questions; cards are counted elsewhere. */
export function countNotes(db: Database.Database): number {
  try { return (db.prepare("SELECT COUNT(*) AS n FROM knowledge WHERE deleted_at IS NULL AND knowledge_type <> 'card'").get() as { n: number }).n; } catch { return 0; }
}

/** A name from the archive is used as a path only when it is one of ours: a known folder and plain segments. */
export function companionEntry(name: string): { folder: CompanionFolder; parts: string[] } | null {
  const [folder, ...parts] = name.split('/');
  if (!FOLDERS.includes(folder as CompanionFolder) || !parts.length || parts.length > 6) return null;
  return parts.every(part => SEGMENT.test(part) && !/^\.+$/u.test(part) && !/[. ]$/u.test(part) && !/^(?:con|prn|aux|nul|com\d|lpt\d)(?:\.|$)/iu.test(part)) ? { folder: folder as CompanionFolder, parts } : null;
}
function companionSources(dataDir: string): ZipSource[] {
  const result: ZipSource[] = [];
  const walk = (directory: string, name: string) => {
    for (const entry of fs.readdirSync(directory, { withFileTypes: true })) {
      const next = `${name}/${entry.name}`, file = path.join(directory, entry.name);
      if (entry.name.startsWith('.') || entry.name.endsWith('.tmp')) continue;
      if (entry.isDirectory()) walk(file, next);
      else if (entry.isFile() && companionEntry(next)) result.push({ name: next, file, store: !/\.(?:json|txt|vtt|srt|svg)$/iu.test(entry.name) });
    }
  };
  for (const folder of FOLDERS) { const directory = companionDirectory(dataDir, folder); if (fs.existsSync(directory)) walk(directory, folder); }
  return result;
}

/** Writes a checked backup of the open library. The library itself is only read. */
export async function createBackupArchive(input: {
  db: Database.Database; dataDir: string; work: string; target: string; appVersion: string; description?: string; id?: string; now?: Date; signal?: AbortSignal; progress?: (done: number, total: number) => void;
}): Promise<BackupManifest> {
  const copy = path.join(input.work, 'copy.db');
  await input.db.backup(copy, { progress: () => { if (input.signal?.aborted) throw new Error('cancelled'); return 2000; } });
  const db = new Database(copy, { fileMustExist: true });
  let schema: number, stats: BackupManifest['stats'];
  try {
    db.pragma('journal_mode = DELETE');
    if (db.prepare("SELECT 1 FROM sqlite_master WHERE name='app_settings'").get()) stripDeviceSettings(db);
    db.exec('VACUUM');
    if (db.pragma('integrity_check', { simple: true }) !== 'ok') throw new Error('storage');
    schema = schemaVersion(db);
    stats = { booksCount: count(db, 'work'), annotationsCount: countNotes(db), settingsCount: count(db, 'app_settings'), databaseSizeBytes: 0 };
  } finally { db.close(); }
  stats.databaseSizeBytes = fs.statSync(copy).size;
  if (input.signal?.aborted) throw new Error('cancelled');
  const companions = companionSources(input.dataDir);
  const total = stats.databaseSizeBytes + companions.reduce((sum, source) => sum + fs.statSync(source.file!).size, 0);
  // The database first, then the manifest that describes everything: both need one pass over the data.
  const now = input.now ?? new Date();
  const files = [{ name: 'baglib.db', file: copy }, ...companions] as ZipSource[];
  const described = files.map(source => ({ name: source.name, bytes: fs.statSync(source.file!).size, sha256: fileSha256(source.file!) }));
  const manifest: BackupManifest = {
    format: 'baglib-backup', version: 1, createdAt: now.toISOString(), appVersion: input.appVersion, schema, checksum: described[0].sha256, files: described, stats,
    id: input.id ?? `drive-${now.getTime()}`, fileName: path.basename(input.target), timestamp: now.getTime(), formattedDate: now.toISOString(), sizeBytes: 0, description: input.description ?? 'Google Drive', baglibVersion: '1.0',
  };
  const written = await writeZip(input.target, [...files, { name: 'manifest.json', data: Buffer.from(JSON.stringify(manifest)) }], input.signal, done => input.progress?.(Math.min(done, total), total));
  // A file changed between the two reads: the backup would not match its own description.
  if (described.some((file, index) => written[index].sha256 !== file.sha256)) throw new Error('storage');
  await rm(copy, { force: true });
  return manifest;
}

/** Checks every part of a downloaded backup and prepares it in `staging`. The current library is only read. */
export async function stageBackupArchive(input: {
  file: string; staging: string; current: Database.Database; migrations: Migration[]; signal?: AbortSignal; progress?: (done: number, total: number) => void;
}): Promise<BackupManifest> {
  const entries = await readZipEntries(input.file);
  const find = (name: string) => entries.find(entry => entry.name === name);
  const manifestEntry = find('manifest.json');
  if (!find('baglib.db')) throw new Error('not-a-backup');
  if (!manifestEntry) return stageOldSnapshot(input, entries, null);
  if (manifestEntry.bytes > MAX_MANIFEST) throw new Error('not-a-backup');
  const manifestFile = path.join(input.staging, 'manifest.json');
  await extractZipEntry(input.file, manifestEntry, manifestFile, input.signal);
  let manifest: BackupManifest;
  try { manifest = JSON.parse(await readFile(manifestFile, 'utf8')) as BackupManifest; } catch { throw new Error('not-a-backup'); }
  await rm(manifestFile);
  if (manifest && typeof manifest === 'object' && manifest.format === undefined) return stageOldSnapshot(input, entries, manifest);
  if (manifest?.format !== 'baglib-backup' || manifest.version !== 1 || !Array.isArray(manifest.files) || typeof manifest.checksum !== 'string' || !Number.isSafeInteger(manifest.schema)) throw new Error('not-a-backup');
  const supported = Math.max(0, ...input.migrations.map(migration => migration.id));
  if (manifest.schema > supported) throw new Error('too-new');
  const described = new Map(manifest.files.map(file => [file?.name, file]));
  if (described.size !== manifest.files.length || described.size !== entries.length - 1) throw new Error('damaged');
  const total = entries.reduce((sum, entry) => sum + entry.bytes, 0);
  let done = 0;
  for (const entry of entries) {
    if (entry === manifestEntry) continue;
    const about = described.get(entry.name), companion = companionEntry(entry.name);
    if (!about || about.bytes !== entry.bytes || entry.name !== 'baglib.db' && !companion) throw new Error('damaged');
    const target = companion ? path.join(input.staging, 'files', companion.folder, ...companion.parts) : path.join(input.staging, 'baglib.db');
    await mkdir(path.dirname(target), { recursive: true });
    const sha256 = await extractZipEntry(input.file, entry, target, input.signal, bytes => { done += bytes; input.progress?.(done, total); });
    if (sha256 !== about.sha256 || !companion && sha256 !== manifest.checksum) throw new Error('damaged');
  }
  await rehearseDatabase(path.join(input.staging, 'baglib.db'), input.migrations, db => keepDeviceSettings(input.current, db));
  return manifest;
}

/** A local snapshot made before November 2026: the library, card images and no list of files. */
async function stageOldSnapshot(input: Parameters<typeof stageBackupArchive>[0], entries: Awaited<ReturnType<typeof readZipEntries>>, manifest: BackupManifest | null): Promise<BackupManifest> {
  const wanted = entries.filter(entry => entry.name === 'baglib.db' || companionEntry(entry.name)?.folder === 'card-media');
  const total = wanted.reduce((sum, entry) => sum + entry.bytes, 0);
  let done = 0, checksum = '';
  for (const entry of wanted) {
    const companion = companionEntry(entry.name);
    const target = companion ? path.join(input.staging, 'files', companion.folder, ...companion.parts) : path.join(input.staging, 'baglib.db');
    await mkdir(path.dirname(target), { recursive: true });
    const sha256 = await extractZipEntry(input.file, entry, target, input.signal, bytes => { done += bytes; input.progress?.(done, total); });
    if (!companion) checksum = sha256;
  }
  if (manifest?.checksum && manifest.checksum !== checksum) throw new Error('damaged');
  await rehearseDatabase(path.join(input.staging, 'baglib.db'), input.migrations, db => keepDeviceSettings(input.current, db));
  return { ...(manifest ?? {}), checksum, files: [] } as unknown as BackupManifest;
}

/** Opens a prepared library, brings it to this version and checks it: what the next start would do, done where a failure costs nothing. */
export async function rehearseDatabase(file: string, migrations: Migration[], adjust?: (db: Database.Database) => void): Promise<void> {
  const header = Buffer.alloc(16), descriptor = fs.openSync(file, 'r');
  try { fs.readSync(descriptor, header, 0, 16, 0); } finally { fs.closeSync(descriptor); }
  if (header.toString('latin1') !== 'SQLite format 3\0') throw new Error('not-a-backup');
  const db = new Database(file, { fileMustExist: true });
  try {
    db.pragma('trusted_schema = OFF');
    if (db.pragma('integrity_check', { simple: true }) !== 'ok') throw new Error('damaged');
    for (const table of ['_migrations', 'work', 'app_settings']) if (!db.prepare("SELECT 1 FROM sqlite_master WHERE type='table' AND name=?").get(table)) throw new Error('not-a-backup');
    if (schemaVersion(db) > Math.max(0, ...migrations.map(migration => migration.id))) throw new Error('too-new');
    db.pragma('foreign_keys = ON');
    runMigrations(db, migrations);
    adjust?.(db);
    if (db.pragma('integrity_check', { simple: true }) !== 'ok') throw new Error('damaged');
    db.pragma('wal_checkpoint(TRUNCATE)');
    db.pragma('journal_mode = DELETE');
  } catch (error) {
    if (['damaged', 'not-a-backup', 'too-new'].includes((error as Error).message)) throw error;
    throw new Error('damaged', { cause: error });
  } finally { db.close(); }
}
