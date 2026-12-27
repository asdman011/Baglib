import type { Database } from 'better-sqlite3';
import { randomUUID } from 'node:crypto';
import { watch, type FSWatcher } from 'node:fs';
import { stat } from 'node:fs/promises';
import path from 'node:path';
import type { WatchedFolder } from '../../../shared/add-material';
import type { ImportFileDiscovery } from '../../../shared/types/digital-file';

type FoundFile = ImportFileDiscovery['files'][number];
interface Row { id: string; path: string; pathwayId: string | null }

const key = (value: string) => { const full = path.resolve(value); return process.platform === 'win32' ? full.toLowerCase() : full; };
/** A file still being copied into the folder is left until it stops growing. */
const QUIET_MS = 2500;

export interface WatchedFolderParts {
  discover: (paths: string[]) => Promise<ImportFileDiscovery>;
  /** Brings the files into the library; `seen` is told of each one that is dealt with. */
  bring: (files: FoundFile[], folder: Row, seen: (filePath: string) => void) => Promise<string[]>;
  brought: (folder: WatchedFolder, added: string[]) => void;
  quietMs?: number;
}

/** KEY-843: folders that keep the library up to date. The files stay where they are and nothing in the folder is ever changed. */
export class WatchedFolders {
  private watchers = new Map<string, FSWatcher>();
  private timers = new Map<string, NodeJS.Timeout>();
  private looking = new Map<string, Promise<unknown>>();
  constructor(private db: () => Database, private parts: WatchedFolderParts) {}

  static shown(row: { id: string; path: string }): WatchedFolder { return { id: row.id, path: row.path, name: path.basename(row.path) || row.path }; }

  private rows(): Row[] { return this.db().prepare('SELECT id, path, pathway_id AS pathwayId FROM watched_folder ORDER BY created_at').all() as Row[]; }
  list(): WatchedFolder[] { return this.rows().map(WatchedFolders.shown); }

  /** The folder, kept from now on. One that is kept already is not kept twice. */
  keep(folder: string, pathwayId: string | null = null): WatchedFolder & { fresh: boolean } {
    const here = this.db().prepare('SELECT id, path FROM watched_folder WHERE path_key=?').get(key(folder)) as { id: string; path: string } | undefined;
    if (here) return { ...WatchedFolders.shown(here), fresh: false };
    const row = { id: randomUUID(), path: path.resolve(folder) };
    this.db().prepare('INSERT INTO watched_folder(id,path,path_key,pathway_id,created_at) VALUES (?,?,?,?,?)').run(row.id, row.path, key(folder), pathwayId, new Date().toISOString());
    return { ...WatchedFolders.shown(row), fresh: true };
  }

  seen(id: string, filePath: string): void {
    // The folder may have been let go while its files were still coming in.
    this.db().prepare('INSERT OR IGNORE INTO watched_folder_file(folder_id,path_key) SELECT id, ? FROM watched_folder WHERE id=?').run(key(filePath), id);
  }
  unseen(id: string, files: FoundFile[]): FoundFile[] {
    const known = new Set((this.db().prepare('SELECT path_key AS k FROM watched_folder_file WHERE folder_id=?').all(id) as { k: string }[]).map(row => row.k));
    return files.filter(file => !known.has(key(file.path)));
  }

  letGo(id: string): void {
    this.watchers.get(id)?.close(); this.watchers.delete(id);
    clearTimeout(this.timers.get(id)); this.timers.delete(id);
    this.db().prepare('DELETE FROM watched_folder WHERE id=?').run(id);
  }

  /** Looks at every folder once, then waits for changes. A folder on a disk that is not connected is tried again the next time. */
  start(): void { for (const row of this.rows()) { this.watch(row.id); this.later(row.id); } }

  watch(id: string): void {
    if (this.watchers.has(id)) return;
    const row = this.rows().find(item => item.id === id);
    if (!row) return;
    try {
      const watcher = watch(row.path, { recursive: true, persistent: false }, () => this.later(id));
      watcher.on('error', () => { watcher.close(); this.watchers.delete(id); });
      this.watchers.set(id, watcher);
    } catch { /* not there now */ }
  }

  private later(id: string): void {
    clearTimeout(this.timers.get(id));
    const timer = setTimeout(() => { this.timers.delete(id); void this.look(id).catch(error => console.error('[watched-folders]', error)); }, this.parts.quietMs ?? QUIET_MS);
    timer.unref?.();
    this.timers.set(id, timer);
  }

  /** Brings what is new in the folder. */
  async look(id: string): Promise<string[]> {
    const before = this.looking.get(id) ?? Promise.resolve();
    const run = before.catch(() => {}).then(() => this.lookNow(id));
    this.looking.set(id, run);
    try { return await run; } finally { if (this.looking.get(id) === run) this.looking.delete(id); }
  }

  private async lookNow(id: string): Promise<string[]> {
    const row = this.rows().find(item => item.id === id);
    if (!row || !(await stat(row.path).catch(() => null))?.isDirectory()) return [];
    const fresh = this.unseen(id, (await this.parts.discover([row.path])).files);
    const whole: FoundFile[] = [];
    for (const file of fresh) {
      const now = await stat(file.path).catch(() => null);
      if (now && now.size === file.size && Date.now() - now.mtimeMs > (this.parts.quietMs ?? QUIET_MS) / 2) whole.push(file);
    }
    if (whole.length < fresh.length) this.later(id);
    if (!whole.length) return [];
    const added = await this.parts.bring(whole, row, filePath => this.seen(id, filePath));
    if (added.length) this.parts.brought(WatchedFolders.shown(row), added);
    return added;
  }

  close(): void {
    for (const watcher of this.watchers.values()) watcher.close();
    for (const timer of this.timers.values()) clearTimeout(timer);
    this.watchers.clear(); this.timers.clear();
  }
}
