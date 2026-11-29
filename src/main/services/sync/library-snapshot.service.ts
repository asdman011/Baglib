import { app } from 'electron';
/**
 * Baglib — local library snapshots (KEY-147, KEY-497)
 *
 * A snapshot is the same file as a cloud backup: a checked copy of the library and what the user made beside it,
 * without sign-ins and keys. It is made and checked in its own process, so the window stays usable.
 * Restoring never swaps the open database, which many services hold: the checked library is left ready and takes
 * its place at the next start; the library it replaces is kept (pending-database.ts).
 */

import fs from 'fs';
import path from 'path';
import crypto from 'crypto';
import { rm, mkdtemp, readFile } from 'node:fs/promises';
import { getDatabasePath } from '../../database/connection';
import { createStagingFolder, publishPendingDatabase } from '../../database/pending-database';
import { runBackup } from './backup-process';
import { extractZipEntry, readZipEntries } from './zip-file';
import type {
  LibrarySnapshotMetadata,
  SyncOperationResult,
} from '../../../shared/types/cloud-sync';

const MAX_SNAPSHOTS_RETENTION = 30;

export class LibrarySnapshotService {
  private customSnapshotsDir?: string;

  constructor(customSnapshotsDir?: string) {
    this.customSnapshotsDir = customSnapshotsDir;
  }

  public getSnapshotsDirectory(): string {
    if (this.customSnapshotsDir) {
      if (!fs.existsSync(this.customSnapshotsDir)) {
        fs.mkdirSync(this.customSnapshotsDir, { recursive: true });
      }
      return this.customSnapshotsDir;
    }

    let baseDir = '';
    try {


      if (app && typeof app.getPath === 'function') {
        baseDir = app.getPath('userData');
      }
    } catch {
      baseDir = path.dirname(getDatabasePath());
    }

    if (!baseDir) {
      baseDir = path.join(process.cwd(), '.baglib-data');
    }

    const snapshotsDir = path.join(baseDir, 'snapshots');
    if (!fs.existsSync(snapshotsDir)) {
      fs.mkdirSync(snapshotsDir, { recursive: true });
    }
    return snapshotsDir;
  }

  private running = false;
  private async once<T>(action: () => Promise<SyncOperationResult<T>>): Promise<SyncOperationResult<T>> {
    if (this.running) return { success: false, error: 'busy' };
    this.running = true;
    try { return await action(); } catch (error) {
      console.error('[Snapshot]', error);
      const message = (error as Error)?.message;
      return { success: false, error: ['not-a-backup', 'damaged', 'too-new', 'too-large', 'cancelled'].includes(message) ? message : 'storage' };
    } finally { this.running = false; }
  }

  /** Makes a snapshot of the library as it is now. `error` is a code the window explains. */
  public createSnapshot(description?: string): Promise<SyncOperationResult<LibrarySnapshotMetadata>> {
    return this.once(async () => {
      const database = getDatabasePath();
      const timestamp = Date.now();
      const id = `snapshot-${timestamp}-${crypto.randomBytes(3).toString('hex')}`;
      const directory = this.getSnapshotsDirectory();
      const work = await mkdtemp(path.join(directory, '.making-'));
      try {
        const made = path.join(work, 'snapshot.zip');
        const manifest = await runBackup({ kind: 'create', database, dataDir: path.dirname(database), work, target: made, appVersion: app?.getVersion?.() ?? '0.1.0', description: description?.slice(0, 500) || 'Point-in-time library backup', id });
        let fileName = `Baglib-Backup-${timestamp}.zip`;
        for (let n = 2; fs.existsSync(path.join(directory, fileName)); n++) fileName = `Baglib-Backup-${timestamp}-${n}.zip`;
        fs.renameSync(made, path.join(directory, fileName));
        await this.pruneOldSnapshots();
        const data: LibrarySnapshotMetadata = { id, fileName, timestamp, formattedDate: manifest.formattedDate, sizeBytes: fs.statSync(path.join(directory, fileName)).size, description: manifest.description, stats: manifest.stats, appVersion: manifest.appVersion, baglibVersion: manifest.baglibVersion, checksum: manifest.checksum };
        return { success: true, data };
      } finally { await rm(work, { recursive: true, force: true, maxRetries: 3 }).catch(() => {}); }
    });
  }

  /** The snapshots on this computer, newest first. Only each one's description is read, not the whole file. */
  public async listSnapshots(): Promise<LibrarySnapshotMetadata[]> {
    const directory = this.getSnapshotsDirectory();
    const results: LibrarySnapshotMetadata[] = [];
    for (const fileName of fs.readdirSync(directory).filter(name => name.endsWith('.zip'))) {
      const file = path.join(directory, fileName);
      try {
        const info = fs.statSync(file);
        const manifest = await this.readManifest(file);
        const timestamp = Number(manifest?.timestamp) || info.mtimeMs;
        results.push({
          id: String(manifest?.id ?? fileName.replace(/\.zip$/u, '')), fileName, timestamp, formattedDate: new Date(timestamp).toISOString(), sizeBytes: info.size,
          description: String(manifest?.description ?? ''), stats: manifest?.stats ?? { booksCount: 0, annotationsCount: 0, settingsCount: 0, databaseSizeBytes: 0 },
          appVersion: String(manifest?.appVersion ?? ''), baglibVersion: String(manifest?.baglibVersion ?? ''), checksum: manifest?.checksum,
        });
      } catch (error) { console.warn(`[Snapshot] Could not read ${fileName}:`, error); }
    }
    return results.sort((a, b) => b.timestamp - a.timestamp);
  }
  private async readManifest(file: string): Promise<Partial<LibrarySnapshotMetadata> | null> {
    const entry = (await readZipEntries(file)).find(item => item.name === 'manifest.json');
    if (!entry || entry.bytes > 32 * 1024 * 1024) return null;
    const folder = await mkdtemp(path.join(this.getSnapshotsDirectory(), '.reading-'));
    try {
      const target = path.join(folder, 'manifest.json');
      await extractZipEntry(file, entry, target);
      return JSON.parse(await readFile(target, 'utf8')) as Partial<LibrarySnapshotMetadata>;
    } finally { await rm(folder, { recursive: true, force: true, maxRetries: 3 }).catch(() => {}); }
  }

  /** Checks a snapshot and leaves it ready for the next start. The library in use is only read. */
  public restoreSnapshot(snapshotFileNameOrPath: string): Promise<SyncOperationResult<{ restored: boolean }>> {
    return this.once(async () => {
      const file = path.isAbsolute(snapshotFileNameOrPath) ? snapshotFileNameOrPath : path.join(this.getSnapshotsDirectory(), path.basename(snapshotFileNameOrPath));
      if (!fs.existsSync(file)) return { success: false, error: 'not-found' };
      const database = getDatabasePath(), dataDir = path.dirname(database);
      const staging = createStagingFolder(dataDir);
      try {
        const manifest = await runBackup({ kind: 'stage', database, file, staging });
        publishPendingDatabase(dataDir, staging, 'restore', manifest.createdAt ?? manifest.formattedDate ?? path.basename(file));
      } finally { await rm(staging, { recursive: true, force: true, maxRetries: 3 }).catch(() => {}); }
      return { success: true, data: { restored: false } };
    });
  }

  /**
   * Deletes a snapshot archive.
   */
  public deleteSnapshot(snapshotFileNameOrId: string): boolean {
    const dir = this.getSnapshotsDirectory();
    const fileName = snapshotFileNameOrId.endsWith('.zip') ? snapshotFileNameOrId : `${snapshotFileNameOrId}.zip`;
    if (path.basename(fileName) !== fileName) return false;
    const targetPath = path.join(dir, fileName);

    if (fs.existsSync(targetPath)) {
      fs.unlinkSync(targetPath);
      return true;
    }
    return false;
  }

  /**
   * Exports a snapshot file to an external directory.
   */
  public exportSnapshot(snapshotFileName: string, destinationDir: string): string {
    const sourcePath = path.join(this.getSnapshotsDirectory(), snapshotFileName);
    if (!fs.existsSync(sourcePath)) {
      throw new Error(`Snapshot not found: ${snapshotFileName}`);
    }

    if (!fs.existsSync(destinationDir)) {
      fs.mkdirSync(destinationDir, { recursive: true });
    }

    const targetPath = path.join(destinationDir, snapshotFileName);
    fs.copyFileSync(sourcePath, targetPath);
    return targetPath;
  }

  /**
   * Prunes older snapshots to keep storage bounded.
   */
  private async pruneOldSnapshots(): Promise<void> {
    try {
      const snapshots = await this.listSnapshots();
      if (snapshots.length > MAX_SNAPSHOTS_RETENTION) {
        const toDelete = snapshots.slice(MAX_SNAPSHOTS_RETENTION);
        for (const snap of toDelete) {
          this.deleteSnapshot(snap.fileName);
        }
      }
    } catch (e) {
      console.warn('[Snapshot] Pruning error:', e);
    }
  }
}

export const librarySnapshotService = new LibrarySnapshotService();
