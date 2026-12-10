import { Worker } from 'node:worker_threads';
import path from 'node:path';
import type { ChapterSummaryRow } from './research-corpus';

/**
 * KEY-602: counts a corpus's chapters in a worker thread, so opening the Sunnah screen does not hold the
 * main process for about half a second. Resolves `undefined` when the worker cannot run (for example
 * in unit tests, where the built worker file does not exist); the caller then counts in place.
 */
export function chapterSummariesOffThread(filename: string, timeoutMs = 30000): Promise<ChapterSummaryRow[] | undefined> {
  return new Promise(resolve => {
    let worker: Worker;
    try {
      worker = new Worker(path.join(__dirname, 'sunnah-search-worker.js'), { workerData: { filename, summariesOnly: true } });
    } catch {
      resolve(undefined);
      return;
    }
    let done = false;
    const finish = (rows: ChapterSummaryRow[] | undefined) => {
      if (done) return;
      done = true;
      clearTimeout(timer);
      void worker.terminate();
      resolve(rows);
    };
    const timer = setTimeout(() => finish(undefined), timeoutMs);
    worker.once('message', (message: { ok: boolean; data?: ChapterSummaryRow[] }) => finish(message.ok && Array.isArray(message.data) ? message.data : undefined));
    worker.once('error', () => finish(undefined));
    worker.once('exit', () => finish(undefined));
  });
}
