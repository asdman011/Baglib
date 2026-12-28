import { Worker } from 'node:worker_threads';

type Operation = 'search' | 'detail' | 'facets' | 'variants' | 'poets' | 'phrase' | 'word';
interface Question { id: number; operation: Operation; input: unknown; resolve: (value: unknown) => void; reject: (error: Error) => void }

/**
 * Asks the poetry library in a worker, one question after another. KEY-910: the limit counts from the moment a question is
 * worked on, not while it waits behind others, and one that takes too long ends alone: those behind it are asked again in a
 * new worker. The errors say what happened: `poetry-slow` (past the limit), `poetry-query-failed` (this question),
 * `poetry-busy` (too many waiting), `poetry-unavailable` (the library cannot be opened, or was closed).
 */
export class PoetryQueryProcess {
  private worker: Worker | null = null;
  private sequence = 0;
  private waiting: Question[] = [];
  private running: Question | null = null;
  private timer?: ReturnType<typeof setTimeout>;
  constructor(private entry: string, private filename: string, private limit = 30_000) {}
  query(operation: Operation, input?: unknown): Promise<unknown> {
    if (this.waiting.length + (this.running ? 1 : 0) >= 32) return Promise.reject(new Error('poetry-busy'));
    return new Promise((resolve, reject) => {
      this.waiting.push({ id: ++this.sequence, operation, input, resolve, reject });
      this.next();
    });
  }
  private next(): void {
    if (this.running) return;
    const question = this.waiting.shift();
    if (!question) return;
    this.running = question;
    this.timer = setTimeout(() => { this.stop(); this.finish(question, new Error('poetry-slow')); }, this.limit);
    try { (this.worker ??= this.open()).postMessage({ id: question.id, operation: question.operation, input: question.input }); }
    catch { this.finish(question, new Error('poetry-query-failed')); }
  }
  private finish(question: Question, error: Error | null, value?: unknown): void {
    if (this.running !== question) return;
    clearTimeout(this.timer); this.running = null;
    if (error) question.reject(error); else question.resolve(value);
    this.next();
  }
  private open(): Worker {
    const worker = new Worker(this.entry, { workerData: { filename: this.filename } });
    worker.on('message', result => {
      if (this.worker === worker && this.running?.id === result.id) this.finish(this.running!, result.ok ? null : new Error('poetry-query-failed'), result.data);
    });
    const fail = () => { if (this.worker === worker) this.close(); };
    worker.once('error', fail); worker.once('exit', fail);
    return worker;
  }
  private stop(): void {
    const worker = this.worker; this.worker = null;
    if (worker) void worker.terminate();
  }
  get idle(): boolean { return !this.running && !this.waiting.length; }
  close(): void {
    clearTimeout(this.timer);
    const left = [...(this.running ? [this.running] : []), ...this.waiting];
    this.running = null; this.waiting = [];
    this.stop();
    for (const question of left) question.reject(new Error('poetry-unavailable'));
  }
}
