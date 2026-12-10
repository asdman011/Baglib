import { Worker } from 'node:worker_threads';
import path from 'node:path';
import type { LibraryFtsQuery, LibraryFtsResult } from '../../../shared/types/full-text-search';

/**
 * KEY-595: full-text search of the library in a worker thread. One question at a time; a new question ends
 * the one still running (the worker is restarted), so typing fast never queues up old searches.
 */
export class LibrarySearchProcess {
  private worker?: Worker;
  private sequence = 0;
  private idle?: ReturnType<typeof setTimeout>;
  private pending = new Map<number, { resolve: (value: unknown) => void; reject: (error: Error) => void }>();
  constructor(private filename: () => string) {}
  search(query: string, options?: LibraryFtsQuery): Promise<LibraryFtsResult[]> { return this.ask({ query, options }) as Promise<LibraryFtsResult[]>; }
  count(query: string, options?: LibraryFtsQuery): Promise<number> { return this.ask({ query, options, count: true }) as Promise<number>; }
  private ask(request: { query: string; options?: LibraryFtsQuery; count?: boolean }): Promise<unknown> {
    if (this.pending.size) this.close();
    clearTimeout(this.idle);
    if (!this.worker) {
      const worker = new Worker(path.join(__dirname, 'library-search-worker.js'), { workerData: { filename: this.filename() } });
      this.worker = worker;
      worker.on('message', message => {
        const job = this.pending.get(message.id); if (!job) return;
        this.pending.delete(message.id);
        this.idle = setTimeout(() => this.close(), 120000);
        if (message.ok) job.resolve(message.data); else job.reject(new Error('read-failed'));
      });
      const fail = () => { if (this.worker === worker) this.close(); };
      worker.once('error', fail); worker.once('exit', fail);
    }
    return new Promise((resolve, reject) => {
      const id = ++this.sequence; this.pending.set(id, { resolve, reject });
      this.worker!.postMessage({ id, ...request });
    });
  }
  close(): void {
    clearTimeout(this.idle);
    const worker = this.worker; this.worker = undefined;
    for (const job of this.pending.values()) job.reject(new Error('cancelled'));
    this.pending.clear(); if (worker) void worker.terminate();
  }
}
