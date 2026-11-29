import { runBackupJob, type BackupJob, type BackupMessage } from './services/sync/backup-jobs';

const send = (message: BackupMessage) => process.parentPort.postMessage(message);

/** One backup or one restore check, one process. */
process.parentPort.once('message', event => {
  let shown = 0;
  void runBackupJob(event.data as BackupJob, undefined, (done, total) => {
    if (done < total && Date.now() - shown < 150) return;
    shown = Date.now();
    send({ progress: [done, total] });
  }).then(manifest => send({ manifest }), (error: NodeJS.ErrnoException) => send({ error: error?.message || 'storage', code: error?.code }));
});
