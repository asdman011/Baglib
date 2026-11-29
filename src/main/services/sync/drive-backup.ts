import { mkdir, mkdtemp, rm, stat } from 'node:fs/promises';
import { createReadStream } from 'node:fs';
import { createHash } from 'node:crypto';
import path from 'node:path';
import type Database from 'better-sqlite3';
import type { Migration } from '../../database/migrator';
import { cancelPendingDatabase, createStagingFolder, lastDatabaseSwap, pendingDatabase, publishPendingDatabase } from '../../database/pending-database';
import { BAGLIB_GOOGLE_CLIENT_ID, DRIVE_BACKUP_ERRORS, DRIVE_FILE_SCOPE, type DriveBackupError, type DriveBackupItem, type DriveBackupList, type DriveBackupProgress, type DriveBackupStatus } from '../../../shared/drive-backup';
import { nativeCloudLogin } from '../pdf-editor/cloud-oauth';
import type { CloudVault } from '../pdf-editor/cloud-vault';
import { createBackupArchive, stageBackupArchive } from './backup-archive';
import { DriveClient, DriveError, driveFailure, type DriveFile } from './drive-client';
import { MAX_ZIP_BYTES } from './zip-file';

const slot = 'google-backup' as const;
export interface DriveBackupEnvironment {
  vault: CloudVault;
  client: DriveClient;
  database(): Database.Database;
  /** The folder that holds `baglib.db`. */
  dataDir(): string;
  tempDir(): string;
  migrations: Migration[];
  appVersion: string;
  openBrowser(url: string): Promise<void>;
}

/** Any error as one of the codes the panel explains; details stay in the main process. */
export function backupFailure(error: unknown): DriveBackupError {
  if (error instanceof DriveError) return error.code;
  const message = (error as Error)?.message as DriveBackupError;
  if (DRIVE_BACKUP_ERRORS.includes(message)) return message;
  const code = String((error as NodeJS.ErrnoException)?.code || '');
  return /^(?:E[A-Z]+|SQLITE_\w+)$/u.test(code) ? 'storage' : driveFailure(error).code;
}

export class GoogleDriveBackup {
  private login: AbortController | null = null;
  private task: { kind: 'backup' | 'restore'; controller: AbortController } | null = null;
  constructor(private env: DriveBackupEnvironment) {}

  private account() { const account = this.env.vault.read(slot); return { ...account, config: { ...account.config, clientId: BAGLIB_GOOGLE_CLIENT_ID } }; }
  status(): DriveBackupStatus {
    const secureStorage = this.env.vault.available();
    let connected = false, hasSecret = false, readable = secureStorage;
    try { const account = this.env.vault.read(slot); connected = !!account.tokens; hasSecret = !!account.config.clientSecret; } catch { readable = false; }
    return { connected, hasSecret, secureStorage: readable, signingIn: !!this.login, busy: this.task?.kind ?? null, pending: pendingDatabase(this.env.dataDir()), lastSwap: lastDatabaseSwap(this.env.dataDir()) };
  }
  /** The user's own client secret, typed by them. An empty text removes it. */
  setSecret(value: unknown): DriveBackupStatus {
    if (typeof value !== 'string' || value.length > 256 || !/^[\x21-\x7e]*$/u.test(value.trim())) throw new Error('invalid-request');
    const { config, tokens } = this.account(), secret = value.trim();
    this.env.vault.write(slot, { config: { clientId: config.clientId, ...(secret ? { clientSecret: secret } : {}) }, tokens });
    return this.status();
  }
  async connect(language: unknown): Promise<DriveBackupStatus> {
    if (language !== 'ar' && language !== 'en') throw new Error('invalid-request');
    if (!this.env.vault.available()) throw new Error('secure-storage-unavailable');
    if (this.login) throw new Error('busy');
    const controller = new AbortController();
    this.login = controller;
    try {
      this.env.vault.write(slot, this.account());
      const code = await nativeCloudLogin('google', BAGLIB_GOOGLE_CLIENT_ID, 'common', language, this.env.openBrowser, controller.signal, DRIVE_FILE_SCOPE);
      await this.env.client.exchange(slot, code, controller.signal, DRIVE_FILE_SCOPE);
    } catch (error) {
      const failure = driveFailure(error, controller.signal);
      // During sign-in a refused code is a failed sign-in, not an old one.
      throw failure.code === 'sign-in-expired' ? new DriveError('sign-in-failed') : failure;
    } finally { this.login = null; }
    return this.status();
  }
  cancel(): void { this.login?.abort(); this.task?.controller.abort(); }
  async disconnect(): Promise<DriveBackupStatus> {
    this.cancel();
    const tokens = this.env.vault.read(slot).tokens;
    this.env.vault.clearTokens(slot);
    const token = tokens?.refresh || tokens?.access;
    if (token) await this.env.client.revoke(token).catch(() => {});
    return this.status();
  }

  private item(file: DriveFile): DriveBackupItem {
    const number = (name: string) => { const value = Number(file.properties[name]); return Number.isSafeInteger(value) && value >= 0 ? value : 0; };
    const schema = number('schema');
    return { id: file.id, name: file.name, bytes: file.bytes, createdAt: file.createdAt, books: number('books'), notes: number('notes'), schema, appVersion: (file.properties.app || '').slice(0, 30), tooNew: schema > Math.max(0, ...this.env.migrations.map(migration => migration.id)) };
  }
  private async guarded<T>(action: () => Promise<T>): Promise<T> {
    try { return await action(); }
    catch (error) {
      const code = backupFailure(error);
      // An ended sign-in cannot renew itself: forget it, so the panel offers signing in again.
      if (code === 'sign-in-expired') { try { this.env.vault.clearTokens(slot); } catch { /* the error itself is reported */ } }
      throw error;
    }
  }
  list(): Promise<DriveBackupList> {
    return this.guarded(async () => {
      const account = await this.env.client.account();
      return { account, items: (await this.env.client.backups()).map(file => this.item(file)) };
    });
  }
  private async run<T>(kind: 'backup' | 'restore', action: (work: string, signal: AbortSignal) => Promise<T>): Promise<T> {
    if (this.task) throw new Error('busy');
    if (!this.env.vault.read(slot).tokens) throw new Error('not-connected');
    const controller = new AbortController();
    this.task = { kind, controller };
    let work = '';
    try {
      await mkdir(this.env.tempDir(), { recursive: true });
      work = await mkdtemp(path.join(this.env.tempDir(), 'baglib-drive-'));
      return await this.guarded(() => action(work, controller.signal));
    } catch (error) { throw controller.signal.aborted ? new DriveError('cancelled') : error; }
    finally {
      if (work) await rm(work, { recursive: true, force: true, maxRetries: 3 }).catch(() => {});
      this.task = null;
    }
  }
  backup(progress: (value: DriveBackupProgress) => void): Promise<DriveBackupItem> {
    return this.run('backup', async (work, signal) => {
      const account = await this.env.client.account(signal);
      progress({ stage: 'preparing', done: 0, total: 0 });
      const now = new Date(), name = `BagLib ${now.toISOString().slice(0, 16).replace('T', ' ').replace(':', '-')}.zip`, target = path.join(work, name);
      const manifest = await createBackupArchive({ db: this.env.database(), dataDir: this.env.dataDir(), work, target, appVersion: this.env.appVersion, now, signal, progress: (done, total) => progress({ stage: 'preparing', done, total }) });
      const { size } = await stat(target);
      if (account.limitBytes !== null && account.limitBytes - account.usedBytes < size) throw new DriveError('drive-full');
      const folder = await this.env.client.folder(signal);
      progress({ stage: 'uploading', done: 0, total: size });
      const file = await this.env.client.upload(target, {
        name, folder, properties: { baglib: 'backup', v: '1', sha256: await hashFile(target), schema: String(manifest.schema), books: String(manifest.stats.booksCount), notes: String(manifest.stats.annotationsCount), app: this.env.appVersion },
      }, signal, (done, total) => progress({ stage: 'uploading', done, total }));
      return this.item(file);
    });
  }
  /** Downloads, checks everything and leaves the library ready for the next start. Nothing is replaced here. */
  restore(id: unknown, progress: (value: DriveBackupProgress) => void): Promise<DriveBackupStatus> {
    if (typeof id !== 'string') throw new Error('invalid-request');
    return this.run('restore', async (work, signal) => {
      const target = path.join(work, 'backup.zip');
      progress({ stage: 'downloading', done: 0, total: 0 });
      const file = await this.env.client.download(id, target, MAX_ZIP_BYTES, signal, (done, total) => progress({ stage: 'downloading', done, total }));
      if (await hashFile(target) !== file.properties.sha256) throw new DriveError('damaged');
      progress({ stage: 'checking', done: 0, total: 0 });
      const dataDir = this.env.dataDir(), staging = createStagingFolder(dataDir);
      try {
        await stageBackupArchive({ file: target, staging, current: this.env.database(), migrations: this.env.migrations, signal, progress: (done, total) => progress({ stage: 'checking', done, total }) });
        if (signal.aborted) throw new DriveError('cancelled');
        publishPendingDatabase(dataDir, staging, 'restore', file.name);
      } finally { await rm(staging, { recursive: true, force: true, maxRetries: 3 }).catch(() => {}); }
      return { ...this.status(), busy: null };
    });
  }
  cancelPending(): DriveBackupStatus { cancelPendingDatabase(this.env.dataDir()); return this.status(); }
}

async function hashFile(file: string): Promise<string> {
  const hash = createHash('sha256');
  for await (const chunk of createReadStream(file, { highWaterMark: 1024 * 1024 })) hash.update(chunk as Buffer);
  return hash.digest('hex');
}
