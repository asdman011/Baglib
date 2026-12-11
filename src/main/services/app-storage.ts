import fs from 'node:fs';
import { lstat, mkdir, readdir, copyFile, statfs, rm, access, writeFile, rename } from 'node:fs/promises';
import path from 'node:path';
import { STORAGE_CATEGORIES, classifyStoragePath, type MoveCheckResult, type StorageCategory } from '../../shared/app-storage';

/** KEY-623: measuring BagLib's data folder, and moving it to another drive. */

export interface StorageTotals { totalBytes: number; categories: Record<StorageCategory, number> }

/** Sizes of every file under `root`, grouped. Async and best effort: unreadable entries are skipped. */
export async function measureDataFolder(root: string, yieldEvery = 500): Promise<StorageTotals> {
  const categories = Object.fromEntries(STORAGE_CATEGORIES.map(c => [c, 0])) as Record<StorageCategory, number>;
  let totalBytes = 0, seen = 0;
  const walk = async (dir: string, rel: string): Promise<void> => {
    let entries: fs.Dirent[];
    try { entries = await readdir(dir, { withFileTypes: true }); } catch { return; }
    for (const entry of entries) {
      const full = path.join(dir, entry.name), relative = rel ? `${rel}/${entry.name}` : entry.name;
      if (entry.isSymbolicLink()) continue;
      if (entry.isDirectory()) { await walk(full, relative); continue; }
      try {
        const size = (await lstat(full)).size;
        categories[classifyStoragePath(relative)] += size;
        totalBytes += size;
      } catch { /* gone or locked */ }
      if (++seen % yieldEvery === 0) await new Promise(r => setImmediate(r));
    }
  };
  await walk(root, '');
  return { totalBytes, categories };
}

export async function freeSpace(dir: string): Promise<number | null> {
  try { const s = await statfs(dir); return Number(s.bavail) * Number(s.bsize); } catch { return null; }
}

// ---------------------------------------------------------------------------------------------
// Data location. Electron keeps data in %APPDATA%/baglib; a small file next to that folder says
// when the user moved it elsewhere. It is read before anything opens the data folder.
// ---------------------------------------------------------------------------------------------

export interface DataLocation {
  /** The folder in use when it is not the standard one. */
  path?: string;
  /** A move the user asked for; done at the next start, before the database opens. */
  pending?: { to: string };
  /** The old folder, removed once BagLib has started from the new one. */
  previous?: string;
  /** The last move that failed, shown once on the Storage page. */
  error?: string;
}

export const locationFileFor = (standardFolder: string) => `${standardFolder}.location.json`;

export function readDataLocation(file: string): DataLocation {
  try {
    const raw = JSON.parse(fs.readFileSync(file, 'utf8')) as Record<string, unknown>;
    const str = (v: unknown) => typeof v === 'string' && path.isAbsolute(v) ? v : undefined;
    const pendingTo = raw.pending && typeof raw.pending === 'object' ? str((raw.pending as Record<string, unknown>).to) : undefined;
    return { path: str(raw.path), previous: str(raw.previous), pending: pendingTo ? { to: pendingTo } : undefined, error: typeof raw.error === 'string' ? raw.error.slice(0, 300) : undefined };
  } catch { return {}; }
}

export function writeDataLocation(file: string, location: DataLocation): void {
  const clean: DataLocation = {};
  if (location.path) clean.path = location.path;
  if (location.pending) clean.pending = location.pending;
  if (location.previous) clean.previous = location.previous;
  if (location.error) clean.error = location.error;
  const temporary = `${file}.tmp`;
  fs.writeFileSync(temporary, JSON.stringify(clean, null, 2));
  fs.renameSync(temporary, file);
}

const same = (a: string, b: string) => path.resolve(a).toLowerCase() === path.resolve(b).toLowerCase();
const inside = (child: string, parent: string) => {
  const rel = path.relative(path.resolve(parent).toLowerCase(), path.resolve(child).toLowerCase());
  return !!rel && !rel.startsWith('..') && !path.isAbsolute(rel);
};

export type MoveCheck = MoveCheckResult;

/**
 * Where the data would go if the user picked `chosen`: the folder itself when it is empty or is the
 * standard folder, otherwise a "BagLib" folder inside it.
 */
export async function checkMoveTarget(current: string, standard: string, chosen: string, neededBytes: number): Promise<MoveCheck> {
  let target = path.resolve(chosen);
  if (!same(target, standard)) {
    let empty = true;
    try { empty = (await readdir(target)).length === 0; } catch { empty = true; }
    if (!empty) target = path.join(target, 'BagLib');
  }
  if (same(target, current)) return { ok: false, reason: 'same' };
  if (inside(target, current) || inside(current, target)) return { ok: false, reason: 'inside' };
  try { if ((await readdir(target)).length) return { ok: false, reason: 'not-empty' }; } catch { /* does not exist yet */ }
  let probeDir = target;
  while (!fs.existsSync(probeDir) && path.dirname(probeDir) !== probeDir) probeDir = path.dirname(probeDir);
  try {
    const probe = path.join(probeDir, `.baglib-write-test-${process.pid}`);
    await writeFile(probe, ''); await rm(probe, { force: true });
  } catch { return { ok: false, reason: 'not-writable' }; }
  const free = await freeSpace(probeDir);
  // Moving within the same drive still needs room for the copy, because the old folder is removed afterwards.
  if (free !== null && free < neededBytes * 1.05 + 200 * 1024 * 1024) return { ok: false, reason: 'no-space' };
  return { ok: true, target };
}

/** Chromium's caches and run-time files: rebuilt on their own, never copied. */
const SKIP = new Set(['cache', 'code cache', 'gpucache', 'dawngraphitecache', 'dawnwebgpucache', 'grshadercache', 'graphitedawncache', 'shadercache', 'gpupersistentcache', 'crashpad', 'devtoolsactiveport', 'lockfile', 'singletonlock', 'singletoncookie', 'singletonsocket']);
/** Chromium's own profile state at the top of the data folder. */
const CHROMIUM_ROOT = /^(local state|preferences|network|local storage|session storage|indexeddb|service worker|webstorage|file system|blob_storage|shared_proto_db|shared dictionary|sharedstorage.*|dips.*|videodecodestats|local extension settings|extension state|trust tokens.*|declarative_performance_observer.*|segmentation_platform|origin bound certs|cookies.*|transportsecurity|.*\.ldb|lock)$/iu;

/** A file Chromium may hold open: a copy that fails is logged and skipped instead of stopping the move. */
export function isLenientPath(relative: string): boolean {
  const parts = relative.split(/[\\/]+/u).filter(Boolean);
  if (!parts.length) return false;
  if (parts[parts.length - 1].toUpperCase() === 'LOCK') return true;
  if (parts[0].toLowerCase() === 'partitions') return parts.length > 2;
  return CHROMIUM_ROOT.test(parts[0]);
}

export interface CopyProgress { copiedBytes: number; totalBytes: number }
export interface CopyResult { copiedBytes: number; files: number; skipped: string[] }

/** Copies the data folder for a move. Throws on the first failure of a BagLib file; nothing is removed here. */
export async function copyDataFolder(from: string, to: string, onProgress?: (p: CopyProgress) => void): Promise<CopyResult> {
  const list: { rel: string; size: number }[] = [];
  const collect = async (rel: string): Promise<void> => {
    for (const entry of await readdir(path.join(from, rel), { withFileTypes: true })) {
      if (SKIP.has(entry.name.toLowerCase()) || entry.isSymbolicLink()) continue;
      const child = rel ? path.join(rel, entry.name) : entry.name;
      if (entry.isDirectory()) await collect(child);
      else { try { list.push({ rel: child, size: (await lstat(path.join(from, child))).size }); } catch (error) { if (!isLenientPath(child)) throw error; } }
    }
  };
  await collect('');
  const totalBytes = list.reduce((sum, f) => sum + f.size, 0);
  const result: CopyResult = { copiedBytes: 0, files: 0, skipped: [] };
  await mkdir(to, { recursive: true });
  for (const file of list) {
    const target = path.join(to, file.rel);
    try {
      await mkdir(path.dirname(target), { recursive: true });
      await copyFile(path.join(from, file.rel), target);
      result.copiedBytes += file.size; result.files += 1;
    } catch (error) {
      if (!isLenientPath(file.rel)) throw error;
      result.skipped.push(file.rel);
    }
    onProgress?.({ copiedBytes: result.copiedBytes, totalBytes });
  }
  return result;
}

/**
 * Removes the old folder after a move. Returns what is left to remove later (null when done), so a
 * failed removal is retried at the next start instead of being forgotten.
 */
export async function removeOldDataFolder(folder: string, current: string): Promise<string | null> {
  if (same(folder, current) || inside(current, folder)) return null;
  try { await access(folder); } catch { return null; }
  // Rename first, so a half-removed folder is never mistaken for live data.
  let doomed = folder;
  if (!/\.removing-\d+$/u.test(folder)) {
    doomed = `${folder}.removing-${Date.now()}`;
    try { await rename(folder, doomed); } catch { return folder; }
  }
  try { await rm(doomed, { recursive: true, force: true, maxRetries: 3 }); return null; } catch { return doomed; }
}
