import { Worker } from 'node:worker_threads';
import path from 'node:path';
import type { ChapterSummaryRow } from './research-corpus';
import type { NarratorConnection } from '../../../shared/narrator-path';
import type { HadithPairs, RenderingQuery } from '../../../shared/renderings';
import type { PhraseQuery, PhraseResult } from '../../../shared/phrase-search';
import type { SunnahChapter, SunnahCollectionId, SunnahResearchQuery, SunnahSearchHit } from '../../../shared/types/sunnah';
export class SunnahSearchProcess {
  private worker?: Worker;
  private sequence = 0;
  private timeout?: ReturnType<typeof setTimeout>;
  private idle?: ReturnType<typeof setTimeout>;
  private pending = new Map<number, { resolve: (value: unknown) => void; reject: (error: Error) => void }>();
  /** KEY-740: `summaries` are the corpus's chapter counts, so the worker doesn't count them again (8–10 s cold). */
  constructor(private filename: string, private summaries?: ChapterSummaryRow[]) {}
  search(query: SunnahResearchQuery): Promise<SunnahSearchHit[]> { return this.ask({ query }) as Promise<SunnahSearchHit[]>; }
  phrase(phrase: PhraseQuery): Promise<PhraseResult> { return this.ask({ phrase }) as Promise<PhraseResult>; }
  pairs(pairs: RenderingQuery): Promise<HadithPairs> { return this.ask({ pairs }) as Promise<HadithPairs>; }
  narrators(text: string): Promise<{ id: string; name: string; detail?: string }[]> { return this.ask({ narrators: text }) as Promise<{ id: string; name: string; detail?: string }[]>; }
  /** KEY-595: narrator names for the people search, off the main process. */
  people(text: string, limit: number): Promise<{ id: string; name: string; detail?: string }[]> { return this.ask({ people: { text, limit } }) as Promise<{ id: string; name: string; detail?: string }[]>; }
  /** KEY-602: a whole chapter for the Sunnah screen, off the main process. */
  chapter(collection: SunnahCollectionId, number: number): Promise<SunnahChapter> { return this.ask({ chapter: [collection, number] }) as Promise<SunnahChapter>; }
  connect(from: string, to: string): Promise<NarratorConnection> { return this.ask({ connect: [from, to] }) as Promise<NarratorConnection>; }
  private ask(request: { query?: SunnahResearchQuery; phrase?: PhraseQuery; pairs?: RenderingQuery; narrators?: string; people?: { text: string; limit: number }; chapter?: [SunnahCollectionId, number]; connect?: [string, string] }): Promise<unknown> {
    if (this.pending.size) return Promise.reject(new Error('busy'));
    clearTimeout(this.idle);
    if (!this.worker) {
      const worker = new Worker(path.join(__dirname, 'sunnah-search-worker.js'), { workerData: { filename: this.filename, summaries: this.summaries } });
      this.worker = worker;
      worker.on('message', message => {
        const job = this.pending.get(message.id); if (!job) return;
        this.pending.delete(message.id); clearTimeout(this.timeout);
        this.idle = setTimeout(() => this.close(), 300000);
        if (message.ok) job.resolve(message.data); else job.reject(new Error('read-failed'));
      });
      const fail = () => { if (this.worker === worker) this.close(); };
      worker.once('error', fail); worker.once('exit', fail);
    }
    return new Promise((resolve, reject) => {
      this.timeout = setTimeout(() => this.close(), 30000);
      const id = ++this.sequence; this.pending.set(id, { resolve, reject });
      this.worker!.postMessage({ id, ...request });
    });
  }
  cancel(): void { if (this.pending.size) this.close(); }
  close(): void {
    clearTimeout(this.timeout); clearTimeout(this.idle);
    const worker = this.worker; this.worker = undefined;
    for (const job of this.pending.values()) job.reject(new Error('cancelled'));
    this.pending.clear(); if (worker) void worker.terminate();
  }
}
