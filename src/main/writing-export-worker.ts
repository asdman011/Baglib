import {
  runWritingExportJob,
  type WritingExportJob,
  type WritingExportWorkerMessage,
} from './services/writing-export.service';

const send = (message: WritingExportWorkerMessage) => process.parentPort.postMessage(message);

/** One non-blocking writing export ZIP job, one utilityProcess. */
process.parentPort.once('message', event => {
  let lastSentAt = 0;
  let lastStage = '';
  void runWritingExportJob(event.data as WritingExportJob, undefined, progress => {
    const now = Date.now();
    const boundary = progress.stage !== lastStage || progress.done >= progress.total;
    if (!boundary && now - lastSentAt < 150) return;
    lastSentAt = now;
    lastStage = progress.stage;
    send({ progress });
  }).then(
    summary => send({ summary }),
    (error: NodeJS.ErrnoException) =>
      send({ error: error?.message || 'failed', code: error?.code }),
  );
});
