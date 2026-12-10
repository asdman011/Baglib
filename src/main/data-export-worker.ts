import {
  runDataExportJob,
  type DataExportJob,
  type DataExportWorkerMessage,
} from './services/data-export.service';
import { InsufficientSpaceError } from './services/data-export-sinks';

const send = (message: DataExportWorkerMessage) => process.parentPort.postMessage(message);

/** One non-blocking data-export job, one Electron utilityProcess. */
process.parentPort.once('message', event => {
  let lastSentAt = 0;
  let lastStage = '';

  void runDataExportJob(event.data as DataExportJob, undefined, progress => {
    const now = Date.now();
    const boundary =
      progress.stage !== lastStage ||
      (progress.bytesTotal > 0 && progress.bytesDone >= progress.bytesTotal);
    if (!boundary && now - lastSentAt < 100) return;
    lastSentAt = now;
    lastStage = progress.stage;
    send({ progress });
  }).then(
    summary => send({ summary }),
    (error: unknown) => {
      if (error instanceof InsufficientSpaceError) {
        send({
          error: error.message,
          code: error.code,
          requiredBytes: error.requiredBytes,
          availableBytes: error.availableBytes,
        });
        return;
      }
      const err = error as NodeJS.ErrnoException;
      send({ error: err?.message || 'failed', code: err?.code });
    },
  );
});
