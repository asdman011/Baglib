import { Worker } from 'node:worker_threads';
import { mkdir, open, readFile, rename, rm, stat, writeFile } from 'node:fs/promises';
import { createHash } from 'node:crypto';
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

// v2 (KEY-740): rows also carry each chapter's first and last id.
const CACHE_FILE = 'chapter-summaries.v2.json';
const rangesKnown = (rows: unknown[]): boolean => rows.every(row => row && typeof row === 'object' && 'first_id' in row && 'last_id' in row);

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
    if (saved.key === key && Array.isArray(saved.rows) && saved.rows.length && rangesKnown(saved.rows)) return saved.rows as ChapterSummaryRow[];
  } catch { /* none yet, or damaged: count again */ }
  const rows = (await shippedChapterSummaries(filename)) ?? await count(filename);
  if (rows?.length) {
    try {
      await mkdir(cacheDir, { recursive: true });
      const temp = `${file}.${process.pid}.tmp`;
      await writeFile(temp, JSON.stringify({ key, rows }), 'utf8');
      await rename(temp, file);
      await rm(path.join(cacheDir, 'chapter-summaries.v1.json'), { force: true }).catch(() => {});
    } catch (error) { console.warn('[baglib:sunnah] Chapter counts not kept:', error); }
  }
  return rows;
}

/** KEY-740: the chapter counts shipped next to a corpus by the installer build (`scripts/sunnah-chapters`). */
export const shippedChaptersFile = (corpus: string): string => corpus.replace(/\.sqlite$/i, '') + '.chapters.json';

/**
 * A fingerprint of a corpus file that survives copying and installing (unlike its time): its size and a hash of its
 * first MiB, which holds SQLite's header (change counter, schema cookie) and the start of its tables.
 */
export async function corpusStamp(filename: string): Promise<string> {
  const handle = await open(filename, 'r');
  try {
    const { size } = await handle.stat();
    const head = Buffer.alloc(Math.min(size, 1024 * 1024));
    await handle.read(head, 0, head.length, 0);
    return `${size}|${createHash('sha256').update(head).digest('hex')}`;
  } finally { await handle.close(); }
}

/**
 * KEY-740: the very first start after installing would read the whole newly installed 1.5 GB file to count chapters
 * (11–12 s measured). The installer ships the counts; they are used only when their stamp matches this exact file.
 */
export async function shippedChapterSummaries(filename: string): Promise<ChapterSummaryRow[] | undefined> {
  try {
    const shipped = JSON.parse(await readFile(shippedChaptersFile(filename), 'utf8')) as { version?: number; stamp?: string; rows?: unknown };
    if (shipped.version !== 2 || !Array.isArray(shipped.rows) || !shipped.rows.length || !rangesKnown(shipped.rows)) return undefined;
    return shipped.stamp === await corpusStamp(filename) ? shipped.rows as ChapterSummaryRow[] : undefined;
  } catch { return undefined; }
}
