import fs from 'node:fs';
import path from 'node:path';
import { createHash } from 'node:crypto';
import { shamelaPage, type ShamelaBook, type ShamelaCatalogue, type ShamelaDownloadResult, type ShamelaError, type ShamelaOnDisk, type ShamelaSource, type ShamelaStatus } from '../../../shared/shamela-books';
import { readDictionary, readTextPages } from './parquet-pages';
import { flatBook, shamelaEpub, type EpubBook, type ShamelaPageText } from './shamela-epub';
import { ShamelaLocal } from './shamela-local';

/** [bytes, rows, 1 when the page points into the dictionary] */
type PageSpan = [number, number, number];
/** [offset, dictionary bytes, pages] */
type Large = [number, number, PageSpan[]];
/** [offset, bytes] of a whole small column. */
type Small = [number, number];
/** [file, first row, rows, text, notes, page numbers, volumes, book ids], as scripts/shamela-catalogue/build.py writes it. */
type Group = [number, number, number, Large, Large, Small, Small, Small];
/** [id, title, printed title, section, author, first row or -1, rows, volumes] */
type BookRow = [number, string, string, number, number, number, number, number];
interface RawCatalogue { dataset: string; revision: string; sections: string[]; authors: [string, number][]; groups: Group[]; books: BookRow[] }

interface Span { file: number; start: number; length: number }
interface LargePlan { dictionary: Span | null; data: Span; skip: number; take: number }
interface GroupPlan { text: LargePlan; notes: LargePlan; small: [Span, Span, Span]; from: number; to: number }

const PIECE = 4 * 1024 * 1024;
const AT_ONCE = 4;
const RETRIES = 5;

class Failure extends Error { constructor(readonly code: ShamelaError) { super(code); } }

export interface ShamelaDeps {
  fetch: (url: string, init: { headers: Record<string, string>; signal: AbortSignal }) => Promise<Response>;
  wait: (ms: number, signal: AbortSignal) => Promise<void>;
  origin: string;
}

const pause = (ms: number, signal: AbortSignal) => new Promise<void>((resolve, reject) => {
  const timer = setTimeout(() => { signal.removeEventListener('abort', stop); resolve(); }, ms);
  const stop = () => { clearTimeout(timer); reject(new Failure('cancelled')); };
  if (signal.aborted) stop(); else signal.addEventListener('abort', stop, { once: true });
});

/**
 * Takes single books out of the public Shamela dataset on Hugging Face. The catalogue says which bytes of which file hold a
 * book, at one fixed version of the dataset, so only those are asked for; every row is checked to be the book's own.
 */
export class ShamelaBooksService {
  private raw: RawCatalogue | null = null;
  private running = new Map<number, AbortController>();
  private readonly deps: ShamelaDeps;

  constructor(private readonly file: string, deps: Partial<ShamelaDeps> = {}, private readonly local = new ShamelaLocal()) {
    this.deps = { fetch: (url, init) => fetch(url, init), wait: pause, origin: 'https://huggingface.co', ...deps };
  }

  private load(): RawCatalogue {
    return this.raw ??= JSON.parse(fs.readFileSync(this.file, 'utf8')) as RawCatalogue;
  }

  private shape(raw: RawCatalogue, row: BookRow): ShamelaBook {
    const [id, title, printed, section, author, start, pages, volumes] = row;
    const [name, death] = raw.authors[author] ?? ['', 0];
    return { id, title, ...(printed ? { printed } : {}), section, author: name, death, pages: start < 0 ? 0 : pages, volumes, bytes: start < 0 ? 0 : this.plan(raw, row).reduce((sum, part) => sum + this.spans(part).reduce((total, span) => total + span.length, 0), 0) };
  }

  catalogue(): ShamelaCatalogue {
    const raw = this.load();
    return { dataset: raw.dataset, revision: raw.revision, sections: raw.sections, books: raw.books.map(row => this.shape(raw, row)) };
  }

  onDisk(): ShamelaOnDisk { return { books: this.local.books(), program: this.local.program() !== null }; }

  program(): string | null { return this.local.program(); }

  fileUrl(number: number): string {
    const raw = this.load();
    return `${this.deps.origin}/datasets/${raw.dataset}/resolve/${raw.revision}/data/train-category-${String(number).padStart(3, '0')}.parquet`;
  }

  private plan(raw: RawCatalogue, row: BookRow): GroupPlan[] {
    const first = row[5], end = row[5] + row[6];
    const large = (file: number, column: Large, from: number, to: number): LargePlan => {
      let at = column[0] + column[1], rows = 0, start = -1, stop = 0, skip = 0, coded = false;
      for (const [bytes, count, dictionary] of column[2]) {
        if (rows < to && rows + count > from) {
          if (start < 0) { start = at; skip = from - rows; }
          stop = at + bytes;
          coded ||= dictionary === 1;
        }
        at += bytes; rows += count;
      }
      return { dictionary: coded ? { file, start: column[0], length: column[1] } : null, data: { file, start, length: stop - start }, skip, take: to - from };
    };
    const plans: GroupPlan[] = [];
    for (const [file, base, rows, text, notes, ...small] of raw.groups) {
      const from = Math.max(first, base) - base, to = Math.min(end, base + rows) - base;
      if (from >= to) continue;
      plans.push({ text: large(file, text, from, to), notes: large(file, notes, from, to), small: small.map(([start, length]) => ({ file, start, length })) as GroupPlan['small'], from, to });
    }
    return plans;
  }

  private spans(plan: GroupPlan): Span[] {
    return [plan.text.dictionary, plan.text.data, plan.notes.dictionary, plan.notes.data, ...plan.small].filter((span): span is Span => span !== null);
  }

  /** The file and the bytes of it that hold a book's text, for the exported table. */
  textRange(id: number): { url: string; from: number; to: number } | null {
    const raw = this.load();
    const row = raw.books.find(book => book[0] === id);
    if (!row || row[5] < 0) return null;
    const plans = this.plan(raw, row);
    return { url: this.fileUrl(plans[0].text.data.file), from: plans[0].text.data.start, to: plans[0].text.data.start + plans[0].text.data.length - 1 };
  }

  /** The whole table, for a spreadsheet. */
  csv(): string {
    const raw = this.load();
    const cell = (value: string | number) => { const text = String(value); return /[",\n\r]/u.test(text) ? `"${text.replace(/"/gu, '""')}"` : text; };
    const rows: (string | number)[][] = [['Shamela number', 'Title', 'Printed title', 'Author', 'Author death (AH)', 'Section', 'Volumes', 'Pages', 'Shamela page', 'Book in the dataset viewer', 'Dataset file', 'First byte of the text', 'Last byte of the text']];
    for (const row of raw.books) {
      const [id, title, printed, section, author, start, pages, volumes] = row;
      const [name, death] = raw.authors[author] ?? ['', 0];
      const range = this.textRange(id);
      rows.push([id, title, printed, name, death || '', raw.sections[section] ?? '', start < 0 ? '' : volumes, start < 0 ? '' : pages, shamelaPage(id), start < 0 ? '' : `https://huggingface.co/datasets/${raw.dataset}/viewer/default/train?p=${Math.floor(start / 100)}`, range?.url ?? '', range?.from ?? '', range?.to ?? '']);
    }
    // The mark tells Excel the file is UTF-8.
    return '﻿' + rows.map(row => row.map(cell).join(',')).join('\r\n') + '\r\n';
  }

  cancel(id: number): boolean {
    const controller = this.running.get(id);
    controller?.abort();
    return Boolean(controller);
  }

  cancelAll(): void { for (const controller of this.running.values()) controller.abort(); }

  private async piece(span: Span, signal: AbortSignal, onBytes: (count: number) => void): Promise<Uint8Array> {
    let problem: ShamelaError = 'offline';
    for (let attempt = 0; attempt < RETRIES; attempt++) {
      if (signal.aborted) throw new Failure('cancelled');
      if (attempt) await this.deps.wait(1000 * 2 ** (attempt - 1), signal);
      let got = 0;
      try {
        const timeout = AbortSignal.any([signal, AbortSignal.timeout(90_000)]);
        const answer = await this.deps.fetch(this.fileUrl(span.file), { headers: { Range: `bytes=${span.start}-${span.start + span.length - 1}` }, signal: timeout });
        if (answer.status === 404 || answer.status === 401 || answer.status === 403) throw new Failure('changed');
        if (answer.status !== 206 || !answer.body) {
          // A whole file must never be read by mistake.
          await answer.body?.cancel().catch(() => {});
          problem = answer.status === 429 ? 'rate-limited' : answer.status === 200 ? 'changed' : 'offline';
          if (problem === 'changed') throw new Failure('changed');
          continue;
        }
        const data = new Uint8Array(span.length);
        const reader = answer.body.getReader();
        for (;;) {
          const { done, value } = await reader.read();
          if (done) break;
          if (got + value.length > data.length) { await reader.cancel().catch(() => {}); throw new Failure('changed'); }
          data.set(value, got);
          got += value.length;
          onBytes(value.length);
        }
        if (got === data.length) return data;
        problem = 'offline';
      } catch (error) {
        if (signal.aborted) throw new Failure('cancelled');
        if (error instanceof Failure) throw error;
        problem = 'offline';
      }
      onBytes(-got);
    }
    throw new Failure(problem);
  }

  private async rows(raw: RawCatalogue, row: BookRow, signal: AbortSignal, onBytes: (count: number) => void): Promise<ShamelaPageText[]> {
    const plans = this.plan(raw, row);
    const wanted = plans.flatMap(plan => this.spans(plan));
    const parts = new Map<Span, Uint8Array>(wanted.map(span => [span, new Uint8Array(span.length)]));
    const queue = wanted.flatMap(span => Array.from({ length: Math.ceil(span.length / PIECE) }, (_, index) => ({ span, at: index * PIECE, length: Math.min(PIECE, span.length - index * PIECE) })));
    const stop = new AbortController();
    const all = AbortSignal.any([signal, stop.signal]);
    let first: unknown = null;
    await Promise.all(Array.from({ length: Math.min(AT_ONCE, queue.length) }, async () => {
      for (let next = queue.shift(); next && !first; next = queue.shift()) {
        try { parts.get(next.span)!.set(await this.piece({ file: next.span.file, start: next.span.start + next.at, length: next.length }, all, onBytes), next.at); }
        catch (error) { first ??= error; stop.abort(); }
      }
    }));
    if (signal.aborted) throw new Failure('cancelled');
    if (first) throw first;
    const pages: ShamelaPageText[] = [];
    const value = (text: string | null | undefined) => text == null || text === 'None' || text === '' ? null : text;
    for (const plan of plans) {
      const large = ({ dictionary, data, skip, take }: LargePlan) => readTextPages(parts.get(data)!, dictionary ? readDictionary(parts.get(dictionary)!) : undefined).slice(skip, skip + take);
      const [numbers, volumes, ids] = plan.small.map(span => readTextPages(parts.get(span)!).slice(plan.from, plan.to));
      const text = large(plan.text), notes = large(plan.notes);
      const count = plan.to - plan.from;
      if ([numbers, volumes, ids, text, notes].some(list => list.length !== count) || ids.some(id => id !== String(row[0]))) throw new Failure('changed');
      for (let i = 0; i < count; i++) pages.push({ volume: value(volumes[i]), page: value(numbers[i]), text: value(text[i]) ?? '', notes: value(notes[i]) });
      await new Promise<void>(resolve => setImmediate(resolve));
    }
    return pages;
  }

  /** Every page of one book, as the dataset gives it. */
  async read(id: number, signal: AbortSignal, onBytes: (count: number) => void = () => {}): Promise<{ book: ShamelaBook; section: string; pages: ShamelaPageText[] }> {
    const raw = this.load();
    const row = raw.books.find(book => book[0] === id);
    if (!row || row[5] < 0) throw new Failure('not-found');
    const pages = await this.rows(raw, row, signal, onBytes);
    return { book: this.shape(raw, row), section: raw.sections[row[3]] ?? '', pages };
  }

  /** From the user's own Shamela when it holds the book, else from the dataset. */
  async download(id: number, directory: string, onStatus: (status: ShamelaStatus) => void = () => {}): Promise<ShamelaDownloadResult> {
    if (this.running.has(id)) return { success: false, error: 'busy' };
    const controller = new AbortController();
    this.running.set(id, controller);
    let temporary = '';
    try {
      const raw = this.load();
      const row = raw.books.find(book => book[0] === id);
      if (!row) throw new Failure('not-found');
      const source: ShamelaSource = this.local.books().includes(id) ? 'shamela' : 'dataset';
      if (source === 'dataset' && row[5] < 0) throw new Failure('not-found');
      const shape = this.shape(raw, row);
      const total = source === 'shamela' ? 0 : shape.bytes;
      let made: EpubBook;
      if (source === 'shamela') {
        onStatus({ id, phase: 'shamela', received: 0, total });
        try { made = await this.local.read(shape, raw.sections[row[3]] ?? '', controller.signal); }
        catch (error) {
          if (controller.signal.aborted) throw new Failure('cancelled');
          if (error instanceof Error && error.message === 'incomplete') throw new Failure('incomplete');
          throw error;
        }
      } else {
        let received = 0, shown = 0;
        onStatus({ id, phase: 'reading', received, total });
        const { book, section, pages } = await this.read(id, controller.signal, count => {
          received += count;
          if (Date.now() - shown > 150) { shown = Date.now(); onStatus({ id, phase: 'reading', received, total }); }
        });
        made = flatBook(book, section, pages);
      }
      const { book, pages } = made;
      onStatus({ id, phase: 'making', received: total, total });
      const { data, publisher } = shamelaEpub(made);
      if (controller.signal.aborted) throw new Failure('cancelled');
      try {
        fs.mkdirSync(directory, { recursive: true });
        const stem = book.title.replace(/[<>:"/\\|?*\x00-\x1f]/gu, '_').trim().slice(0, 100).replace(/[. ]+$/u, '') || `shamela-${id}`;
        let target = path.join(directory, `${stem}.epub`);
        for (let n = 2; fs.existsSync(target); n++) target = path.join(directory, `${stem} (${n}).epub`);
        temporary = `${target}.part`;
        fs.writeFileSync(temporary, data);
        fs.renameSync(temporary, target);
        temporary = '';
        return { success: true, source, filePath: target, byteSize: data.length, pages: pages.length, sha256: createHash('sha256').update(data).digest('hex'), publisher };
      } catch (error) {
        console.error('[shamela] could not save the book:', error);
        throw new Failure('disk');
      }
    } catch (error) {
      if (error instanceof Failure) return { success: false, error: error.code };
      console.error('[shamela] download failed:', error);
      return { success: false, error: 'unreadable' };
    } finally {
      this.running.delete(id);
      if (temporary) try { fs.rmSync(temporary, { force: true }); } catch { /* left behind */ }
    }
  }
}
