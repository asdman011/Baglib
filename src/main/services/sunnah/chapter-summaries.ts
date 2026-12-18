import { Worker } from 'node:worker_threads';
import { mkdir, readFile, rename, stat, writeFile } from 'node:fs/promises';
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

const CACHE_FILE = 'chapter-summaries.v1.json';

/**
 * KEY-740: the chapter counts of a corpus file never change, but counting them reads the whole hadith table (about
 * 1.5 GB): 0.5 s warm and many seconds after a restart, on the first start of each day (Today needs a new hadith).
 * They are kept in the profile, keyed by the file's path, size and time, and counted again only when the file changes.
 */
export async function cachedChapterSummaries(filename: string, cacheDir: string, count = chapterSummariesOffThread): Promise<ChapterSummaryRow[] | undefined> {
  let key = '';
  try {
    const info = await stat(filename);
    key = `${path.resolve(filename)}|${info.size}|${Math.round(info.mtimeMs)}`;
  } catch { return count(filename); }
  const file = path.join(cacheDir, CACHE_FILE);
  try {
    const saved = JSON.parse(await readFile(file, 'utf8')) as { key?: string; rows?: unknown };
    if (saved.key === key && Array.isArray(saved.rows) && saved.rows.length) return saved.rows as ChapterSummaryRow[];
  } catch { /* none yet, or damaged: count again */ }
  const rows = await count(filename);
  if (rows?.length) {
    try {
      await mkdir(cacheDir, { recursive: true });
      const temp = `${file}.${process.pid}.tmp`;
      await writeFile(temp, JSON.stringify({ key, rows }), 'utf8');
      await rename(temp, file);
    } catch (error) { console.warn('[baglib:sunnah] Chapter counts not kept:', error); }
  }
  return rows;
}
