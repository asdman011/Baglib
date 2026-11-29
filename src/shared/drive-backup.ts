/** KEY-64: Google Drive as a place for BagLib backups. Shared by the main process, the preload bridge and the panel. */

/** Public identifier of BagLib's desktop OAuth client (not a secret). The client secret, if Google asks for one, is typed by the user and kept encrypted. */
export const BAGLIB_GOOGLE_CLIENT_ID = '345122669045-t21g4h7t0eti10p130cmgr1rt737sf3c.apps.googleusercontent.com';
/** BagLib can see and change only the files it made itself. */
export const DRIVE_FILE_SCOPE = 'https://www.googleapis.com/auth/drive.file';
export const DRIVE_FOLDER_NAME = 'BagLib Backups';

export const DRIVE_BACKUP_ERRORS = [
  'invalid-request', 'busy', 'cancelled', 'offline', 'not-connected', 'sign-in-expired', 'sign-in-failed', 'sign-in-timeout', 'client-secret',
  'secure-storage-unavailable', 'permission-denied', 'api-disabled', 'rate-limited', 'drive-full', 'not-found', 'network', 'damaged', 'not-a-backup', 'too-new', 'too-large', 'storage',
] as const;
export type DriveBackupError = typeof DRIVE_BACKUP_ERRORS[number];
export type DriveBackupResult<T> = { ok: true; data: T } | { ok: false; error: DriveBackupError };

export interface DriveBackupStatus {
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
  status(): Promise<DriveBackupResult<DriveBackupStatus>>;
  setSecret(secret: string): Promise<DriveBackupResult<DriveBackupStatus>>;
  connect(language: 'ar' | 'en'): Promise<DriveBackupResult<DriveBackupStatus>>;
  cancel(): Promise<DriveBackupResult<null>>;
  disconnect(): Promise<DriveBackupResult<DriveBackupStatus>>;
  list(): Promise<DriveBackupResult<DriveBackupList>>;
  backup(): Promise<DriveBackupResult<DriveBackupItem>>;
  restore(id: string): Promise<DriveBackupResult<DriveBackupStatus>>;
  cancelPending(): Promise<DriveBackupResult<DriveBackupStatus>>;
  restart(): Promise<DriveBackupResult<null>>;
  onProgress(callback: (progress: DriveBackupProgress) => void): () => void;
}
