import fs from 'node:fs';
import type Database from 'better-sqlite3';
import type { SearchIndexStatus } from '../../../shared/types/full-text-search';
import { FTS_FOLD_VERSION } from '../../../shared/utils/fts-query';
import { splitExtractedPdfPages } from '../../../shared/utils/pdf-page-split';
import { ContentFtsRepository } from '../../database/repositories/content-fts.repository';
import { SqliteSettingsRepository } from '../../database/repositories/settings.repository';
import type { PdfText } from '../pdf-text';

/** Raise it when PDF text is read better: books read the older way are read again. */
export const PDF_TEXT_VERSION = 1;
const STATE_KEY = 'search.bookIndex.v1';
const FOLD_KEY = 'search.foldVersion';
const ALL_KEY = 'search.indexAll';

interface BookState { v: number; path: string; size: number; mtime: number; state: 'text' | 'none' | 'failed'; pages: number }
interface BookFile { id: string; path: string }
type Reader = (filename: string, signal: AbortSignal) => Promise<PdfText | null>;

const pause = (ms: number, signal: AbortSignal) => new Promise<void>(resolve => {
  if (signal.aborted) { resolve(); return; }
  const timer = setTimeout(done, ms);
  function done() { clearTimeout(timer); signal.removeEventListener('abort', done); resolve(); }
  signal.addEventListener('abort', done, { once: true });
});

/**
 * Keeps the text of PDF books searchable (KEY-504). A book that is opened, or already in the index, is read; the
 * rest of the library only when the user asks, because their text makes the library file larger.
 */
export class BookIndexer {
  private stop = new AbortController();
  private asked = new Set<string>();
  private working: Promise<void> | null = null;
  private current: string | null = null;
  private left = 0;

  constructor(private db: () => Database.Database, private read: Reader, private changed: () => void = () => {}, private gap = 1500) {}

  private settings() { return new SqliteSettingsRepository(this.db()); }
  private states(): Record<string, BookState> { return this.settings().get<Record<string, BookState>>(STATE_KEY, {}) ?? {}; }

  /** The file a book is read from. */
  private files(id?: string): BookFile[] {
    const rows = this.db().prepare(`
      SELECT w.id AS id, f.file_path AS path FROM work w
      JOIN edition e ON e.work_id = w.id JOIN source s ON s.edition_id = e.id JOIN file_source_detail f ON f.source_id = s.id
      WHERE w.deleted_at IS NULL AND f.file_path IS NOT NULL AND UPPER(f.file_format) = 'PDF' AND (? IS NULL OR w.id = ?)
    `).all(id ?? null, id ?? null) as BookFile[];
    const seen = new Set<string>();
    return rows.filter(row => !seen.has(row.id) && (seen.add(row.id), true));
  }

  private indexedIds(): Set<string> {
    return new Set((this.db().prepare('SELECT DISTINCT book_id AS id FROM book_content_fts').all() as { id: string }[]).map(row => row.id));
  }

  private stateOf(state: BookState | undefined, file: BookFile): 'done' | 'todo' | 'missing' {
    let info: fs.Stats;
    try { info = fs.statSync(file.path); } catch { return 'missing'; }
    return state && state.v === PDF_TEXT_VERSION && state.path === file.path && state.size === info.size && state.mtime === Math.round(info.mtimeMs) ? 'done' : 'todo';
  }

  private todo(): BookFile[] {
    const states = this.states(), indexed = this.indexedIds();
    const all = this.settings().get<boolean>(ALL_KEY, false) === true;
    return this.files().filter(file => (all || this.asked.has(file.id) || indexed.has(file.id)) && this.stateOf(states[file.id], file) === 'todo');
  }

  /** A book was opened, or its file changed. */
  request(id: string): void { this.asked.add(id); this.start(); }

  /** Every PDF book, now and later, or only the opened ones. */
  setAll(on: boolean): void { this.settings().set(ALL_KEY, on); if (on) this.start(); this.changed(); }

  status(): SearchIndexStatus {
    const states = this.states(), indexed = this.indexedIds(), files = this.files();
    const waiting = files.filter(file => !indexed.has(file.id) && states[file.id]?.state !== 'none' && this.stateOf(states[file.id], file) === 'todo');
    return {
      books: files.length,
      searchable: files.filter(file => indexed.has(file.id)).length,
      withoutText: files.filter(file => !indexed.has(file.id) && states[file.id]?.state === 'none').length,
      waiting: waiting.length,
      all: this.settings().get<boolean>(ALL_KEY, false) === true,
      running: this.working !== null,
      left: this.left,
      title: this.current ? (this.db().prepare('SELECT title FROM work WHERE id = ?').get(this.current) as { title?: string } | undefined)?.title ?? null : null,
    };
  }

  start(): void {
    if (this.working || this.stop.signal.aborted) return;
    this.working = this.run().catch(error => { if (!this.stop.signal.aborted) console.warn('[baglib:index]', error); })
      .finally(() => { this.working = null; this.current = null; this.left = 0; this.changed(); });
  }

  /** Finishes what is being written and begins nothing new. */
  async close(): Promise<void> { this.stop.abort(); await this.working; }
  /** For tests. */
  idle(): Promise<void> { return this.working ?? Promise.resolve(); }

  private async run(): Promise<void> {
    const { signal } = this.stop;
    await this.refold(signal);
    for (;;) {
      const list = this.todo();
      const next = list.find(file => this.asked.has(file.id)) ?? list[0];
      this.left = list.length;
      if (!next || signal.aborted) return;
      this.current = next.id;
      this.changed();
      await this.book(next, signal);
      this.asked.delete(next.id);
      if (!signal.aborted) await pause(this.gap, signal);
    }
  }

  private async book(file: BookFile, signal: AbortSignal): Promise<void> {
    let info: fs.Stats;
    try { info = fs.statSync(file.path); } catch { return; }
    let state: BookState['state'] = 'failed', pages: string[] = [];
    try {
      const text = await this.read(file.path, signal);
      if (text) { pages = splitExtractedPdfPages(text.text); state = pages.some(page => /\p{L}/u.test(page)) ? 'text' : 'none'; }
    } catch (error) { if (signal.aborted) return; console.warn('[baglib:index] A book could not be read:', (error as Error).message); }
    if (signal.aborted) return;
    if (state === 'text') {
      const repo = new ContentFtsRepository(this.db());
      const kept = this.ownText(file.id);
      const list = pages.flatMap((content, index) => /\p{L}/u.test(content) && !kept.has(index + 1) ? [{ pageNumber: index + 1, content }] : []);
      const rows = repo.pageRows(file.id);
      // Rows of no page of this file: pages of an older file, or pieces put there by mistake.
      repo.deleteRows([...rows].flatMap(([page, ids]) => page < 1 || page > pages.length ? ids : []));
      for (let at = 0; at < list.length && !signal.aborted; at += 15) {
        repo.putPages(file.id, list.slice(at, at + 15), rows);
        await pause(5, signal);
      }
      if (signal.aborted) return;
    }
    const states = this.states();
    states[file.id] = { v: PDF_TEXT_VERSION, path: file.path, size: info.size, mtime: Math.round(info.mtimeMs), state, pages: pages.length };
    this.settings().set(STATE_KEY, states);
  }

  /** Pages whose recognised text the user keeps, perhaps corrected: they are not written over. */
  private ownText(workId: string): Set<number> {
    const rows = this.db().prepare(`
      SELECT key FROM app_settings WHERE key LIKE 'ocrPage:%' AND (key LIKE 'ocrPage:book:' || ? || ':p%' OR EXISTS (
        SELECT 1 FROM source s JOIN edition e ON e.id = s.edition_id WHERE e.work_id = ? AND app_settings.key LIKE 'ocrPage:' || s.id || ':p%'))
    `).all(workId, workId) as { key: string }[];
    return new Set(rows.map(row => Number(/:p(\d+)$/u.exec(row.key)?.[1])).filter(Number.isInteger));
  }

  /** The searched copy of every page, written again when folding has changed. */
  private async refold(signal: AbortSignal): Promise<void> {
    if (this.settings().get<number>(FOLD_KEY, 1) === FTS_FOLD_VERSION) return;
    const repo = new ContentFtsRepository(this.db());
    let last = 0;
    for (;;) {
      if (signal.aborted) return;
      const next = repo.refoldAfter(last, 40);
      if (next === null) break;
      last = next;
      await pause(5, signal);
    }
    this.settings().set(FOLD_KEY, FTS_FOLD_VERSION);
  }
}
