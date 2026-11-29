import Database from 'better-sqlite3';
import { rm } from 'node:fs/promises';
import { migrations } from '../../database/migrations';
import { createBackupArchive, stageBackupArchive, type BackupManifest } from './backup-archive';

/** The heavy parts of a backup and a restore, with their own connection to the library. */
export type BackupJob =
  | { kind: 'create'; database: string; dataDir: string; work: string; target: string; appVersion: string; description?: string; id?: string }
  | { kind: 'stage'; database: string; file: string; staging: string };
export type BackupMessage = { progress: [number, number] } | { manifest: BackupManifest } | { error: string; code?: string };

export async function runBackupJob(job: BackupJob, signal?: AbortSignal, progress?: (done: number, total: number) => void): Promise<BackupManifest> {
  const db = new Database(job.database, { readonly: true, fileMustExist: true });
  try {
    db.pragma('busy_timeout = 15000');
    if (job.kind === 'create') return await createBackupArchive({ db, dataDir: job.dataDir, work: job.work, target: job.target, appVersion: job.appVersion, description: job.description, id: job.id, signal, progress });
    return await stageBackupArchive({ file: job.file, staging: job.staging, current: db, migrations, signal, progress });
  } catch (error) {
    if (job.kind === 'create') await rm(job.target, { force: true }).catch(() => {});
    throw error;
  } finally { db.close(); }
}
