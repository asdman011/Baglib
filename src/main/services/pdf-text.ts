import { utilityProcess } from 'electron';
import { realpath, stat } from 'node:fs/promises';
import path from 'node:path';

export interface PdfText {
  text: string;
  numpages: number;
  info: Record<string, unknown>;
  isScannedImagePdf: boolean;
  avgCharsPerPage: number;
  totalChars: number;
  /** Number of pages whose raw text was rejected as unreadable (PUA/control/replacement glyphs). */
  unreadablePageCount?: number;
  /** Total non-whitespace characters seen across pages before stripping unreadable pages. */
  rawTotalChars?: number;
}

const TIMEOUT_MS = 180_000;
const CACHE_LIMIT = 4;
let turn: Promise<unknown> = Promise.resolve();
const textCache = new Map<string, PdfText | null>();
const textInFlight = new Map<string, Promise<PdfText | null>>();

async function fileCacheKey(filename: string): Promise<string | null> {
  try {
    const canonical = await realpath(filename);
    const info = await stat(canonical);
    if (!info.isFile()) return null;
    return `${canonical}\0${info.size}:${info.mtimeMs}`;
  } catch {
    return null;
  }
}

/**
 * The text of a PDF, read in a process of its own: a file that breaks the reader ends that process, not BagLib.
 * Background work waits for its turn; a book the user opened does not.
 * KEY-684: in-flight deduplication and a small mtime+size LRU cache ensure `system:extract-pdf-text` and
 * `BookIndexer` never spawn duplicate utility processes to parse the same PDF back-to-back.
 */
export async function extractPdfText(filename: string, options: { background?: boolean; signal?: AbortSignal; password?: string } = {}): Promise<PdfText | null> {
  if (options.signal?.aborted) throw new Error('cancelled');
  const password = options.password;
  // Never share or cache extracted text across callers when a password is supplied.
  const key = password === undefined ? await fileCacheKey(filename) : null;
  if (options.signal?.aborted) throw new Error('cancelled');
  if (key) {
    if (textCache.has(key)) {
      const hit = textCache.get(key) ?? null;
      textCache.delete(key);
      textCache.set(key, hit);
      return hit;
    }
    const existing = textInFlight.get(key);
    if (existing) {
      if (!options.signal) return existing;
      return new Promise<PdfText | null>((resolve, reject) => {
        const onAbort = () => reject(new Error('cancelled'));
        options.signal!.addEventListener('abort', onAbort, { once: true });
        existing.then(
          val => { options.signal!.removeEventListener('abort', onAbort); resolve(val); },
          err => { options.signal!.removeEventListener('abort', onAbort); reject(err); },
        );
      });
    }
  }
  const start = () => {
    const work = run(filename, options.signal, password).then(result => {
      if (key) {
        textCache.set(key, result);
        if (textCache.size > CACHE_LIMIT) textCache.delete(textCache.keys().next().value as string);
      }
      return result;
    }).finally(() => {
      if (key && textInFlight.get(key) === work) textInFlight.delete(key);
    });
    if (key) textInFlight.set(key, work);
    return work;
  };
  if (!options.background) return start();
  const next = turn.then(start);
  turn = next.catch(() => undefined);
  return next;
}

function run(filename: string, signal?: AbortSignal, password?: string): Promise<PdfText | null> {
  return new Promise((resolve, reject) => {
    if (signal?.aborted) { reject(new Error('cancelled')); return; }
    const child = utilityProcess.fork(path.join(__dirname, 'pdf-text-worker.js'), [], { serviceName: 'Baglib PDF text', stdio: 'ignore', execArgv: ['--max-old-space-size=2048'] });
    let answer: { result?: PdfText | null; error?: string } | null = null;
    const end = () => { child.kill(); };
    const timer = setTimeout(end, TIMEOUT_MS);
    signal?.addEventListener('abort', end, { once: true });
    child.once('spawn', () => child.postMessage(password !== undefined ? { filename, password } : { filename }));
    child.once('message', (message: { result?: PdfText | null; error?: string }) => { answer = message; end(); });
    child.once('exit', () => {
      clearTimeout(timer);
      signal?.removeEventListener('abort', end);
      if (answer && !answer.error) resolve(answer.result ?? null);
      else reject(new Error(answer?.error ?? (signal?.aborted ? 'cancelled' : 'The PDF reader stopped.')));
    });
  });
}
