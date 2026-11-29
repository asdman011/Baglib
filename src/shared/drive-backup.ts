/** KEY-64: the user's own cloud storage as a place for BagLib backups. Shared by the main process, the preload bridge and the panel. */

/** Public identifier of BagLib's desktop OAuth client (not a secret). The client secret, if Google asks for one, is typed by the user and kept encrypted. */
export const BAGLIB_GOOGLE_CLIENT_ID = '345122669045-t21g4h7t0eti10p130cmgr1rt737sf3c.apps.googleusercontent.com';
/** BagLib can see and change only the files it made itself. */
export const DRIVE_FILE_SCOPE = 'https://www.googleapis.com/auth/drive.file';
export const BACKUP_PROVIDERS = ['google', 'microsoft', 'dropbox', 'nextcloud'] as const;
export type BackupProvider = typeof BACKUP_PROVIDERS[number];
type OAuthBackup = Exclude<BackupProvider, 'nextcloud'>;
/**
 * Public application IDs of BagLib's registrations. An empty one means sign-in is not set up yet:
 * the registration has to be made by BagLib's owner (see docs/features/feature - Google Drive Backup.md).
 */
export const BACKUP_APP_IDS: Record<OAuthBackup, string> = { google: BAGLIB_GOOGLE_CLIENT_ID, microsoft: '', dropbox: '' };
/** The narrowest permission of each provider: BagLib's own files or its own folder. `need` must be granted. */
export const BACKUP_SCOPES: Record<OAuthBackup, { ask: string; need: string }> = {
  google: { ask: DRIVE_FILE_SCOPE, need: DRIVE_FILE_SCOPE },
  microsoft: { ask: 'offline_access https://graph.microsoft.com/Files.ReadWrite.AppFolder', need: 'Files.ReadWrite.AppFolder' },
  dropbox: { ask: 'account_info.read files.metadata.read files.content.read files.content.write', need: 'files.content.write' },
};
/** Google and Microsoft accept any port; Dropbox compares the whole address, so its port is fixed. */
export const BACKUP_REDIRECTS: Record<OAuthBackup, { host: '127.0.0.1' | 'localhost'; port: number }> = {
  google: { host: '127.0.0.1', port: 0 }, microsoft: { host: 'localhost', port: 0 }, dropbox: { host: 'localhost', port: 43820 },
};
export const DRIVE_FOLDER_NAME = 'BagLib Backups';

export const DRIVE_BACKUP_ERRORS = [
  'invalid-request', 'busy', 'cancelled', 'offline', 'not-connected', 'sign-in-expired', 'sign-in-failed', 'sign-in-timeout', 'client-secret', 'not-configured', 'registration', 'bad-server',
  'secure-storage-unavailable', 'permission-denied', 'api-disabled', 'rate-limited', 'drive-full', 'not-found', 'network', 'damaged', 'not-a-backup', 'too-new', 'too-large', 'storage',
] as const;
export type DriveBackupError = typeof DRIVE_BACKUP_ERRORS[number];
export type DriveBackupResult<T> = { ok: true; data: T } | { ok: false; error: DriveBackupError };

export interface DriveBackupStatus {
  provider: BackupProvider;
  /** False when there is no application ID yet, so signing in is not possible. */
  configured: boolean;
  appId: string;
  /** The Nextcloud server signed in to. */
  server: string;
  connected: boolean;
  secureStorage: boolean;
  signingIn: boolean;
  /** True when the user has stored a client secret; the value itself never leaves the main process. */
  hasSecret: boolean;
  busy: 'backup' | 'restore' | null;
  /** A verified backup waits for the next start. */
  pending: PendingDatabase | null;
  lastSwap: DatabaseSwapResult | null;
}
export interface DriveAccount { email: string; usedBytes: number; limitBytes: number | null }
export interface DriveBackupItem { id: string; name: string; bytes: number; createdAt: string; books: number; notes: number; schema: number; appVersion: string; tooNew: boolean }
export interface DriveBackupList { account: DriveAccount; items: DriveBackupItem[] }
export type DriveBackupStage = 'preparing' | 'uploading' | 'downloading' | 'checking';
export interface DriveBackupProgress { stage: DriveBackupStage; done: number; total: number }

export interface PendingDatabase { kind: 'restore' | 'reset'; createdAt: string; label: string }
export interface DatabaseSwapResult { kind: 'restore' | 'reset'; ok: boolean; at: string }
export interface KeptDatabase { name: string; bytes: number; at: string; reason: 'restore' | 'reset' }

export interface DriveBackupAPI {
  status(provider: BackupProvider): Promise<DriveBackupResult<DriveBackupStatus>>;
  setSecret(provider: BackupProvider, secret: string): Promise<DriveBackupResult<DriveBackupStatus>>;
  setAppId(provider: BackupProvider, id: string): Promise<DriveBackupResult<DriveBackupStatus>>;
  /** `server`: the Nextcloud address. */
  connect(provider: BackupProvider, language: 'ar' | 'en', server?: string): Promise<DriveBackupResult<DriveBackupStatus>>;
  /** Shows the sign-in page again while waiting. */
  reopen(provider: BackupProvider): Promise<DriveBackupResult<null>>;
  cancel(provider: BackupProvider): Promise<DriveBackupResult<null>>;
  disconnect(provider: BackupProvider): Promise<DriveBackupResult<DriveBackupStatus>>;
  list(provider: BackupProvider): Promise<DriveBackupResult<DriveBackupList>>;
  backup(provider: BackupProvider): Promise<DriveBackupResult<DriveBackupItem>>;
  restore(provider: BackupProvider, id: string): Promise<DriveBackupResult<DriveBackupStatus>>;
  cancelPending(provider: BackupProvider): Promise<DriveBackupResult<DriveBackupStatus>>;
  restart(provider: BackupProvider): Promise<DriveBackupResult<null>>;
  onProgress(callback: (progress: DriveBackupProgress) => void): () => void;
}
