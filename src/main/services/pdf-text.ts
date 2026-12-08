import { utilityProcess } from 'electron';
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
let turn: Promise<unknown> = Promise.resolve();

/**
 * The text of a PDF, read in a process of its own: a file that breaks the reader ends that process, not BagLib.
 * Background work waits for its turn; a book the user opened does not.
 */
export function extractPdfText(filename: string, options: { background?: boolean; signal?: AbortSignal } = {}): Promise<PdfText | null> {
  if (!options.background) return run(filename, options.signal);
  const next = turn.then(() => run(filename, options.signal));
  turn = next.catch(() => undefined);
  return next;
}

function run(filename: string, signal?: AbortSignal): Promise<PdfText | null> {
  return new Promise((resolve, reject) => {
    if (signal?.aborted) { reject(new Error('cancelled')); return; }
    const child = utilityProcess.fork(path.join(__dirname, 'pdf-text-worker.js'), [], { serviceName: 'Baglib PDF text', stdio: 'ignore', execArgv: ['--max-old-space-size=2048'] });
    let answer: { result?: PdfText | null; error?: string } | null = null;
    const end = () => { child.kill(); };
    const timer = setTimeout(end, TIMEOUT_MS);
    signal?.addEventListener('abort', end, { once: true });
    child.once('spawn', () => child.postMessage({ filename }));
    child.once('message', (message: { result?: PdfText | null; error?: string }) => { answer = message; end(); });
    child.once('exit', () => {
      clearTimeout(timer);
      signal?.removeEventListener('abort', end);
      if (answer && !answer.error) resolve(answer.result ?? null);
      else reject(new Error(answer?.error ?? (signal?.aborted ? 'cancelled' : 'The PDF reader stopped.')));
    });
  });
}
