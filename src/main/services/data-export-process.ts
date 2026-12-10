import { utilityProcess } from 'electron';
import { randomUUID } from 'node:crypto';
import { readdirSync, rmSync } from 'node:fs';
import path from 'node:path';
import type { DataExportProgress, DataExportSummary } from '../../shared/data-export';
import {
  runDataExportJob,
  type DataExportJob,
  type DataExportWorkerMessage,
} from './data-export.service';
import { InsufficientSpaceError } from './data-export-sinks';

/**
 * Runs a full "Export my data" job inside an Electron `utilityProcess` so hashing, copying,
 * and streaming ZIP compression never block the main or renderer process.
 * Falls back to in-process execution in Node unit tests where `utilityProcess` is absent.
 */
export function runDataExport(
  job: DataExportJob,
  signal?: AbortSignal,
  progress?: (progress: DataExportProgress) => void,
): Promise<DataExportSummary> {
  const runId = job.runId || randomUUID();
  const jobWithId: DataExportJob = { ...job, runId };

  if (typeof utilityProcess?.fork !== 'function') {
    return runDataExportJob(jobWithId, signal, progress);
  }

  return new Promise((resolve, reject) => {
    if (signal?.aborted) {
      reject(new Error('cancelled'));
      return;
    }

    const dir = path.dirname(jobWithId.targetPath);
    const tempPrefix = `.baglib-export-${runId}`;

    const child = utilityProcess.fork(path.join(__dirname, 'data-export-worker.js'), [], {
      serviceName: 'Baglib data export',
      stdio: 'ignore',
      execArgv: ['--max-old-space-size=1024'],
    });

    let answer: DataExportWorkerMessage | null = null;
    const cancel = () => {
      child.kill();
    };
    signal?.addEventListener('abort', cancel, { once: true });

    child.once('spawn', () => child.postMessage(jobWithId));
    child.on('message', (message: DataExportWorkerMessage) => {
      if ('progress' in message) {
        progress?.(message.progress);
        return;
      }
      answer = message;
      child.kill();
    });

    child.once('exit', () => {
      signal?.removeEventListener('abort', cancel);
      if (answer && 'summary' in answer) {
        resolve(answer.summary);
        return;
      }

      // Clean up any temp files/folders created by the killed worker for this run.
      try {
        for (const name of readdirSync(dir)) {
          if (name.startsWith(tempPrefix)) {
            rmSync(path.join(dir, name), { recursive: true, force: true });
          }
        }
      } catch {
        // Ignore cleanup failures.
      }

      if (signal?.aborted) {
        reject(new Error('cancelled'));
        return;
      }
      if (
        answer &&
        'code' in answer &&
        answer.code === 'insufficient-space' &&
        typeof answer.requiredBytes === 'number' &&
        typeof answer.availableBytes === 'number'
      ) {
        reject(new InsufficientSpaceError(answer.requiredBytes, answer.availableBytes));
        return;
      }
      reject(
        Object.assign(
          new Error(answer && 'error' in answer ? answer.error : 'failed'),
          answer && 'code' in answer ? { code: answer.code } : {},
        ),
      );
    });
  });
}
