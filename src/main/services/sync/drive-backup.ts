import { mkdir, mkdtemp, rm, stat } from 'node:fs/promises';
import { createReadStream } from 'node:fs';
import { createHash } from 'node:crypto';
import path from 'node:path';
import type Database from 'better-sqlite3';
import type { Migration } from '../../database/migrator';
import { cancelPendingDatabase, createStagingFolder, lastDatabaseSwap, pendingDatabase, publishPendingDatabase } from '../../database/pending-database';
import { BACKUP_APP_IDS, BACKUP_PROVIDERS, BACKUP_REDIRECTS, BACKUP_SCOPES, DRIVE_BACKUP_ERRORS, type BackupProvider, type DriveBackupError, type DriveBackupItem, type DriveBackupList, type DriveBackupProgress, type DriveBackupStatus } from '../../../shared/drive-backup';
import { nativeCloudLogin } from '../pdf-editor/cloud-oauth';
import { CloudSession } from '../pdf-editor/cloud-session';
import type { CloudAccount, CloudVault } from '../pdf-editor/cloud-vault';
import { createBackupArchive, stageBackupArchive } from './backup-archive';
import { backupName, backupSlot, type BackupRemote, type RemoteBackup } from './backup-remote';
import { DriveClient, DriveError, driveFailure } from './drive-client';
import { DropboxRemote } from './dropbox-remote';
import { nextcloudLogin, NextcloudRemote, nextcloudServer } from './nextcloud-remote';
import { OneDriveRemote } from './onedrive-remote';
import { MAX_ZIP_BYTES } from './zip-file';

export interface DriveBackupEnvironment {
  vault: CloudVault;
  /** All network requests; tests put stand-ins here. */
  request?: typeof fetch;
  pause?: (ms: number) => Promise<void>;
  database(): Database.Database;
  /** The folder that holds `baglib.db`. */
  dataDir(): string;
  tempDir(): string;
  migrations: Migration[];
  appVersion: string;
  /** The heavy parts, in their own process in the app; here in tests. */
  createArchive?: typeof createBackupArchive;
  stageArchive?: typeof stageBackupArchive;
  openBrowser(url: string, serverHost?: string): Promise<void>;
  /** The advanced-user option is on: registration details may be changed. */
  advanced(): boolean;
}

export function backupProvider(value: unknown): BackupProvider {
  if (!BACKUP_PROVIDERS.includes(value as BackupProvider)) throw new Error('invalid-request');
  return value as BackupProvider;
}
/** Any error as one of the codes the panel explains; details stay in the main process. */
export function backupFailure(error: unknown): DriveBackupError {
  if (error instanceof DriveError) return error.code;
  const message = (error as Error)?.message as DriveBackupError;
  if (DRIVE_BACKUP_ERRORS.includes(message)) return message;
  const code = String((error as NodeJS.ErrnoException)?.code || '');
  return /^(?:E[A-Z]+|SQLITE_\w+)$/u.test(code) ? 'storage' : driveFailure(error).code;
}

/** Backups in the user's own cloud storage: one library, several possible places. */
export class CloudBackup {
  private logins = new Map<BackupProvider, { controller: AbortController; url: string; host?: string }>();
  private task: { provider: BackupProvider; kind: 'backup' | 'restore'; controller: AbortController } | null = null;
  private session: CloudSession;
  private remotes: Record<BackupProvider, BackupRemote>;
  constructor(private env: DriveBackupEnvironment) {
    const { vault, request, pause } = env;
    this.session = new CloudSession(vault, request);
    this.remotes = { google: new DriveClient(vault, request, pause), microsoft: new OneDriveRemote(vault, request, pause), dropbox: new DropboxRemote(vault, request, pause), nextcloud: new NextcloudRemote(vault, request, pause) };
  }

  /** BagLib's own application ID, unless an advanced user entered another one. */
  private account(provider: BackupProvider): CloudAccount {
    const account = this.env.vault.read(backupSlot(provider));
    return provider === 'nextcloud' ? account : { ...account, config: { ...account.config, clientId: account.config.clientId || BACKUP_APP_IDS[provider] } };
  }
  status(provider: BackupProvider): DriveBackupStatus {
    let account: CloudAccount | null = null;
    const available = this.env.vault.available();
    if (available) try { account = this.account(provider); } catch { /* reported as unavailable storage */ }
    return {
      provider, connected: !!account?.tokens, hasSecret: !!account?.config.clientSecret, secureStorage: !!account,
      configured: provider === 'nextcloud' || !!account?.config.clientId, appId: provider === 'nextcloud' ? '' : account?.config.clientId ?? '', server: account?.config.server ?? '',
      signingIn: this.logins.has(provider), busy: this.task?.kind ?? null, pending: pendingDatabase(this.env.dataDir()), lastSwap: lastDatabaseSwap(this.env.dataDir()),
    };
  }
  /** The user's own client secret, typed by them after Google asked for it. An empty text removes it. */
  setSecret(provider: BackupProvider, value: unknown): DriveBackupStatus {
    if (provider !== 'google' || typeof value !== 'string' || value.length > 256 || !/^[\x21-\x7e]*$/u.test(value.trim())) throw new Error('invalid-request');
    const { config, tokens } = this.account(provider), secret = value.trim();
    this.env.vault.write(backupSlot(provider), { config: { clientId: config.clientId, ...(secret ? { clientSecret: secret } : {}) }, tokens });
    return this.status(provider);
  }
  /** The application ID of a registration (public). A different one ends the present sign-in. */
  setAppId(provider: BackupProvider, value: unknown): DriveBackupStatus {
    if (!this.env.advanced() || provider === 'nextcloud' || typeof value !== 'string' || !/^[A-Za-z0-9._-]{0,256}$/u.test(value.trim())) throw new Error('invalid-request');
    const previous = this.account(provider), clientId = value.trim();
    if (clientId !== previous.config.clientId) this.env.vault.write(backupSlot(provider), { config: { clientId } });
    return this.status(provider);
  }
  async connect(provider: BackupProvider, language: unknown, server?: unknown): Promise<DriveBackupStatus> {
    if (language !== 'ar' && language !== 'en') throw new Error('invalid-request');
    if (!this.env.vault.available()) throw new Error('secure-storage-unavailable');
    if (this.logins.has(provider)) throw new Error('busy');
    const account = this.account(provider), slot = backupSlot(provider);
    const address = provider === 'nextcloud' ? nextcloudServer(server) : '';
    if (provider !== 'nextcloud' && !account.config.clientId) throw new Error('not-configured');
    const login = { controller: new AbortController(), url: '', host: undefined as string | undefined }, { signal } = login.controller;
    this.logins.set(provider, login);
    const open = (url: string, host?: string) => { login.url = url; login.host = host; return this.env.openBrowser(url, host); };
    try {
      if (provider === 'nextcloud') {
        const granted = await nextcloudLogin(address, open, signal, this.env.request, this.env.pause);
        if (signal.aborted) throw new DriveError('cancelled');
        const signedIn = { config: { clientId: granted.loginName, loginName: granted.loginName, server: granted.server }, tokens: { access: granted.appPassword, expires: Number.MAX_SAFE_INTEGER } };
        this.env.vault.write(slot, signedIn);
        try { signedIn.config.clientId = await (this.remotes.nextcloud as NextcloudRemote).userId(signal); }
        catch (error) { await this.remotes.nextcloud.revoke().catch(() => {}); this.env.vault.write(slot, account); throw error; }
        this.env.vault.write(slot, signedIn);
      } else {
        this.env.vault.write(slot, account);
        const code = await nativeCloudLogin(provider, account.config.clientId, 'common', language, open, signal, { scope: BACKUP_SCOPES[provider].ask, redirect: BACKUP_REDIRECTS[provider] });
        await this.session.exchange(slot, code, signal, BACKUP_SCOPES[provider].need);
      }
    } catch (error) {
      const failure = driveFailure(error, signal);
      // During sign-in a refused code is a failed sign-in, not an old one; only Google gives desktop apps a secret.
      throw failure.code === 'sign-in-expired' ? new DriveError('sign-in-failed') : failure.code === 'client-secret' && provider !== 'google' ? new DriveError('registration') : failure;
    } finally { this.logins.delete(provider); }
    return this.status(provider);
  }
  /** Shows the sign-in page again, when the user closed the window. */
  async reopen(provider: BackupProvider): Promise<void> {
    const login = this.logins.get(provider);
    if (!login?.url) throw new Error('invalid-request');
    await this.env.openBrowser(login.url, login.host);
  }
  cancel(provider?: BackupProvider): void {
    for (const [name, login] of this.logins) if (!provider || name === provider) login.controller.abort();
    if (!provider || this.task?.provider === provider) this.task?.controller.abort();
  }
  async disconnect(provider: BackupProvider): Promise<DriveBackupStatus> {
    this.cancel(provider);
    if (this.env.vault.read(backupSlot(provider)).tokens) await this.remotes[provider].revoke().catch(() => {});
    this.env.vault.clearTokens(backupSlot(provider));
    return this.status(provider);
  }

  private item(file: RemoteBackup): DriveBackupItem {
    const { facts } = file;
    return { id: file.id, name: file.name, bytes: file.bytes, createdAt: file.createdAt, books: facts.books, notes: facts.notes, schema: facts.schema, appVersion: facts.app, tooNew: facts.schema > Math.max(0, ...this.env.migrations.map(migration => migration.id)) };
  }
  private async guarded<T>(provider: BackupProvider, action: () => Promise<T>): Promise<T> {
    try { return await action(); }
    catch (error) {
      // An ended sign-in cannot renew itself: forget it, so the panel offers signing in again.
      if (backupFailure(error) === 'sign-in-expired') { try { this.env.vault.clearTokens(backupSlot(provider)); } catch { /* the error itself is reported */ } }
      throw error;
    }
  }
  list(provider: BackupProvider): Promise<DriveBackupList> {
    return this.guarded(provider, async () => {
      const account = await this.remotes[provider].account();
      return { account, items: (await this.remotes[provider].list()).map(file => this.item(file)) };
    });
  }
  private async run<T>(provider: BackupProvider, kind: 'backup' | 'restore', action: (work: string, signal: AbortSignal) => Promise<T>): Promise<T> {
    if (this.task) throw new Error('busy');
    if (!this.env.vault.read(backupSlot(provider)).tokens) throw new Error('not-connected');
    const controller = new AbortController();
    this.task = { provider, kind, controller };
    let work = '';
    try {
      await mkdir(this.env.tempDir(), { recursive: true });
      work = await mkdtemp(path.join(this.env.tempDir(), 'baglib-drive-'));
      return await this.guarded(provider, () => action(work, controller.signal));
    } catch (error) { throw controller.signal.aborted ? new DriveError('cancelled') : error; }
    finally {
      if (work) await rm(work, { recursive: true, force: true, maxRetries: 3 }).catch(() => {});
      this.task = null;
    }
  }
  backup(provider: BackupProvider, progress: (value: DriveBackupProgress) => void): Promise<DriveBackupItem> {
    return this.run(provider, 'backup', async (work, signal) => {
      const account = await this.remotes[provider].account(signal);
      progress({ stage: 'preparing', done: 0, total: 0 });
      const now = new Date(), target = path.join(work, 'backup.zip');
      const manifest = await (this.env.createArchive ?? createBackupArchive)({ db: this.env.database(), dataDir: this.env.dataDir(), work, target, appVersion: this.env.appVersion, now, signal, progress: (done, total) => progress({ stage: 'preparing', done, total }) });
      if (signal.aborted) throw new DriveError('cancelled');
      const { size } = await stat(target);
      if (account.limitBytes !== null && account.limitBytes - account.usedBytes < size) throw new DriveError('drive-full');
      progress({ stage: 'uploading', done: 0, total: size });
      const facts = { sha256: await hashFile(target), schema: manifest.schema, books: manifest.stats.booksCount, notes: manifest.stats.annotationsCount, app: this.env.appVersion };
      return this.item(await this.remotes[provider].upload(target, backupName(now, facts), facts, signal, (done, total) => progress({ stage: 'uploading', done, total })));
    });
  }
  /** Downloads, checks everything and leaves the library ready for the next start. Nothing is replaced here. */
  restore(provider: BackupProvider, id: unknown, progress: (value: DriveBackupProgress) => void): Promise<DriveBackupStatus> {
    if (typeof id !== 'string' || id.length > 500) throw new Error('invalid-request');
    return this.run(provider, 'restore', async (work, signal) => {
      const target = path.join(work, 'backup.zip');
      progress({ stage: 'downloading', done: 0, total: 0 });
      const file = await this.remotes[provider].download(id, target, MAX_ZIP_BYTES, signal, (done, total) => progress({ stage: 'downloading', done, total }));
      if (file.facts.sha256.length < 16 || !(await hashFile(target)).startsWith(file.facts.sha256)) throw new DriveError('damaged');
      progress({ stage: 'checking', done: 0, total: 0 });
      const dataDir = this.env.dataDir(), staging = createStagingFolder(dataDir);
      try {
        await (this.env.stageArchive ?? stageBackupArchive)({ file: target, staging, current: this.env.database(), migrations: this.env.migrations, signal, progress: (done, total) => progress({ stage: 'checking', done, total }) });
        if (signal.aborted) throw new DriveError('cancelled');
        publishPendingDatabase(dataDir, staging, 'restore', file.createdAt);
      } finally { await rm(staging, { recursive: true, force: true, maxRetries: 3 }).catch(() => {}); }
      return { ...this.status(provider), busy: null };
    });
  }
  cancelPending(provider: BackupProvider): DriveBackupStatus { cancelPendingDatabase(this.env.dataDir()); return this.status(provider); }
}

async function hashFile(file: string): Promise<string> {
  const hash = createHash('sha256');
  for await (const chunk of createReadStream(file, { highWaterMark: 1024 * 1024 })) hash.update(chunk as Buffer);
  return hash.digest('hex');
}
