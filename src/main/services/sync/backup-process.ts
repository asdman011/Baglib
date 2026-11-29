import { utilityProcess } from 'electron';
import { rmSync } from 'node:fs';
import path from 'node:path';
import type { BackupManifest } from './backup-archive';
import { runBackupJob, type BackupJob, type BackupMessage } from './backup-jobs';

/**
 * Copying, vacuuming and checking a library takes seconds, so it runs in its own process and the window stays
 * usable. Nothing is put in place there, so cancelling simply ends it. Without Electron (tests) it runs here.
 */
export function runBackup(job: BackupJob, signal?: AbortSignal, progress?: (done: number, total: number) => void): Promise<BackupManifest> {
  if (typeof utilityProcess?.fork !== 'function') return runBackupJob(job, signal, progress);
  return new Promise((resolve, reject) => {
    if (signal?.aborted) { reject(new Error('cancelled')); return; }
    const child = utilityProcess.fork(path.join(__dirname, 'backup-worker.js'), [], { serviceName: 'Baglib backup', stdio: 'ignore', execArgv: ['--max-old-space-size=2048'] });
    let answer: BackupMessage | null = null;
    const cancel = () => { child.kill(); };
    signal?.addEventListener('abort', cancel, { once: true });
    child.once('spawn', () => child.postMessage(job));
    child.on('message', (message: BackupMessage) => {
      if ('progress' in message) { progress?.(...message.progress); return; }
      answer = message;
      child.kill();
    });
    child.once('exit', () => {
      signal?.removeEventListener('abort', cancel);
      if (answer && 'manifest' in answer) { resolve(answer.manifest); return; }
      if (job.kind === 'create') rmSync(job.target, { force: true });
      if (signal?.aborted) reject(new Error('cancelled'));
      else reject(Object.assign(new Error(answer && 'error' in answer ? answer.error : 'storage'), answer && 'code' in answer ? { code: answer.code } : {}));
    });
  });
}
