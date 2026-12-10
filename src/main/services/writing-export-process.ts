import { utilityProcess } from 'electron';
import { readdirSync, rmSync } from 'node:fs';
import path from 'node:path';
import type { WritingExportProgress, WritingExportSummary } from '../../shared/writing-export';
import {
  runWritingExportJob,
  type WritingExportJob,
  type WritingExportWorkerMessage,
} from './writing-export.service';

/**
 * Runs the combined notes + research documents Markdown ZIP export inside an Electron
 * `utilityProcess` so building and compressing the archive never blocks the window.
 * Falls back to in-process execution in Node unit tests where `utilityProcess` is absent.
 */
export function runWritingExport(
  job: WritingExportJob,
  signal?: AbortSignal,
  progress?: (progress: WritingExportProgress) => void,
): Promise<WritingExportSummary> {
  if (typeof utilityProcess?.fork !== 'function') {
    return runWritingExportJob(job, signal, progress);
  }

  return new Promise((resolve, reject) => {
    if (signal?.aborted) {
      reject(new Error('cancelled'));
      return;
    }

    const dir = path.dirname(job.targetPath);
    const existingTemps = new Set<string>();
    try {
      for (const name of readdirSync(dir)) {
        if (name.startsWith('.baglib-writing-') && name.endsWith('.tmp')) {
          existingTemps.add(name);
        }
      }
    } catch {
      // Directory may not exist yet.
    }

    const child = utilityProcess.fork(path.join(__dirname, 'writing-export-worker.js'), [], {
      serviceName: 'Baglib writing export',
      stdio: 'ignore',
      execArgv: ['--max-old-space-size=1024'],
    });

    let answer: WritingExportWorkerMessage | null = null;
    const cancel = () => {
      child.kill();
    };
    signal?.addEventListener('abort', cancel, { once: true });

    child.once('spawn', () => child.postMessage(job));
    child.on('message', (message: WritingExportWorkerMessage) => {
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
      // Clean up any temp file created by the killed worker so no partial archive remains.
      try {
        for (const name of readdirSync(dir)) {
          if (
            name.startsWith('.baglib-writing-') &&
            name.endsWith('.tmp') &&
            !existingTemps.has(name)
          ) {
            rmSync(path.join(dir, name), { force: true });
          }
        }
      } catch {
        // Ignore cleanup failures.
      }
      if (signal?.aborted) {
        reject(new Error('cancelled'));
      } else {
        reject(
          Object.assign(
            new Error(answer && 'error' in answer ? answer.error : 'failed'),
            answer && 'code' in answer ? { code: answer.code } : {},
          ),
        );
      }
    });
  });
}
