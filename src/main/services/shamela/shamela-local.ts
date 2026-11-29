import fs from 'node:fs';
import path from 'node:path';
import { luceneDocuments, type LuceneDocument } from '../dictionary/lucene-stored-fields';
import { bookFile, findShamela, withCopy } from '../dictionary/shamela-import';
import type { ShamelaBook } from '../../../shared/shamela-books';
import type { EpubBook, EpubEntry, EpubPage } from './shamela-epub';
import { renderPage } from './shamela-markup';

interface PageRow { id: number; part: string | null; page: number | null }
interface TitleRow { id: number; page: number; parent: number }
/** A page whose text belongs to another book (an introduction printed with its commentary). */
interface AliasRow { this_id: number; book_id: number; page_id: number }
export interface LocalBook { pages: PageRow[]; titles: TitleRow[]; aliases: AliasRow[]; shorts: Record<string, string> }

type Documents = (directory: string, keep: ReadonlySet<string>) => Iterable<LuceneDocument>;
const breathe = () => new Promise<void>(resolve => setImmediate(resolve));

/** The contents as Shamela nests them, in its order. A parent that is missing or would close a circle is passed over. */
export function contentsTree(titles: readonly TitleRow[], names: ReadonlyMap<number, string>, anchors: ReadonlyMap<number, string>): EpubEntry[] {
  const nodes = new Map(titles.map(title => [title.id, { title, entry: { text: names.get(title.id)?.replace(/<[^>]*>/gu, '').replace(/\s+/gu, ' ').trim() ?? '', page: anchors.get(title.id) ?? String(title.page), ...(anchors.has(title.id) ? { anchor: `toc-${title.id}` } : {}), inner: [] } as EpubEntry }]));
  const roots: EpubEntry[] = [];
  for (const { title, entry } of [...nodes.values()].sort((first, second) => first.title.id - second.title.id)) {
    if (!entry.text) continue;
    let up = title.parent ? nodes.get(title.parent) : undefined;
    for (let at = up, steps = 0; at; at = at.title.parent ? nodes.get(at.title.parent) : undefined) if (at.title.id === title.id || ++steps > 50) { up = undefined; break; }
    (up?.entry.text ? up.entry.inner : roots).push(entry);
  }
  return roots;
}

/** The books of the user's own Shamela, read exactly as it keeps them. Nothing is written there and nothing is fetched. */
export class ShamelaLocal {
  constructor(private readonly find: () => string | null = findShamela, private readonly documents: Documents = luceneDocuments) {}

  folder(): string | null { try { return this.find(); } catch { return null; } }

  program(): string | null {
    const database = this.folder();
    const file = database ? path.join(path.dirname(database), 'shamela.exe') : '';
    return file && fs.existsSync(file) ? file : null;
  }

  /** The numbers of the books whose text is on this computer. */
  books(): number[] {
    const database = this.folder();
    if (!database) return [];
    try {
      const rows = withCopy(path.join(database, 'master.db'), db => db.prepare('SELECT book_id AS id FROM book WHERE major_ondisk > 0').all() as { id: number }[]);
      return rows.map(row => row.id).filter(id => fs.existsSync(bookFile(database, id)));
    } catch (error) { console.error('[shamela] the Shamela library could not be read:', error); return []; }
  }

  private rows(database: string, id: number): LocalBook {
    const meta = withCopy(path.join(database, 'master.db'), db => (db.prepare('SELECT meta_data AS meta FROM book WHERE book_id = ?').get(id) as { meta: string | null } | undefined)?.meta);
    let shorts: Record<string, string> = {};
    try { const value = JSON.parse(meta || '{}').shorts; if (value && typeof value === 'object') shorts = value; } catch { /* a book without note groups */ }
    return withCopy(bookFile(database, id), db => ({
      pages: db.prepare('SELECT id, part, page FROM page ORDER BY id').all() as PageRow[],
      titles: db.prepare('SELECT id, page, parent FROM title').all() as TitleRow[],
      aliases: db.prepare("SELECT 1 FROM sqlite_master WHERE type = 'table' AND name = 'alias'").get() ? db.prepare('SELECT this_id, book_id, page_id FROM alias').all() as AliasRow[] : [],
      shorts,
    }));
  }

  private async texts(directory: string, wanted: ReadonlyMap<string, unknown>, fields: string[], signal: AbortSignal): Promise<Map<string, LuceneDocument>> {
    const found = new Map<string, LuceneDocument>();
    let seen = 0;
    for (const document of this.documents(directory, new Set(['id', ...fields]))) {
      if (++seen % 1500 === 0) { await breathe(); signal.throwIfAborted(); }
      const key = String(document.id ?? '');
      if (wanted.has(key)) found.set(key, document);
    }
    return found;
  }

  async read(book: ShamelaBook, section: string, signal: AbortSignal): Promise<EpubBook> {
    const database = this.folder();
    if (!database) throw new Error('not-found');
    const { pages: rows, titles, aliases, shorts } = this.rows(database, book.id);
    const elsewhere = new Map(aliases.map(alias => [alias.this_id, `${alias.book_id}-${alias.page_id}`]));
    const keys = new Map(rows.map(row => [elsewhere.get(row.id) ?? `${book.id}-${row.id}`, row]));
    const store = path.join(database, 'store');
    const texts = await this.texts(path.join(store, 'page'), keys, ['body', 'foot'], signal);
    const names = await this.texts(path.join(store, 'title'), new Map(titles.map(title => [`${book.id}-${title.id}`, title])), ['body'], signal);
    const cards = await this.texts(path.join(store, 'book'), new Map([[String(book.id), true]]), ['body_store'], signal);
    // A page that is listed but whose text is missing means a half-finished download.
    if (!rows.length || rows.some(row => !texts.has(elsewhere.get(row.id) ?? `${book.id}-${row.id}`))) throw new Error('incomplete');
    const anchors = new Map<number, string>();
    const own = new Set(titles.map(title => title.id));
    const pages: EpubPage[] = rows.map(row => {
      const key = elsewhere.get(row.id) ?? `${book.id}-${row.id}`;
      const text = texts.get(key)!;
      const rendered = renderPage(String(text.body ?? ''), String(text.foot ?? ''), shorts);
      if (key.startsWith(`${book.id}-`)) for (const anchor of rendered.anchors) if (own.has(anchor) && !anchors.has(anchor)) anchors.set(anchor, String(row.id));
      // Headings of another book's pages would share numbers with this one's.
      const html = key.startsWith(`${book.id}-`) ? rendered.html : rendered.html.replace(/ id="toc-\d+"/gu, '');
      return { id: String(row.id), volume: row.part, page: row.page === null ? null : String(row.page), html, anchors: rendered.anchors };
    });
    const card = String(cards.get(String(book.id))?.body_store ?? '').split(/\r\n?|\n/u).map(line => line.trim()).filter(Boolean).map(line => /^_{3,}$/u.test(line) ? '—' : line);
    return { book, section, card, pages, contents: contentsTree(titles, new Map([...names].map(([key, document]) => [Number(key.slice(String(book.id).length + 1)), String(document.body ?? '')])), anchors) };
  }
}
