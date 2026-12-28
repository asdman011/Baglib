import type { BookItem } from './types/work';
import { getWorkTypeInfo } from './types/metadata';
import { volumeOrdinal } from './book-volumes';

export interface LibrarySeries { id: string; name: string; createdAt: string; workIds: string[] }
export interface LibrarySeriesAPI {
  list(): Promise<LibrarySeries[]>;
  create(name: string, workIds?: string[], id?: string): Promise<LibrarySeries>;
  rename(id: string, name: string): Promise<void>;
  remove(id: string): Promise<void>;
  add(id: string, workIds: string[]): Promise<void>;
  take(id: string, workId: string): Promise<void>;
  reorder(id: string, workIds: string[]): Promise<void>;
}

export interface LibrarySeriesEntry {
  id: string;
  title: string;
  items: BookItem[];
  /** The stored series. Without it, the series is only what the books' own details say. */
  seriesId?: string;
  /** While searching: the items that were found, when it is not all of them. */
  found?: string[];
}
export type LibraryEntry = { book: BookItem; series?: undefined } | { book?: BookItem; series: LibrarySeriesEntry };

/** Lists hold a series as a book with this kind of id, so no list needs a new kind of item. */
export const seriesListRef = (seriesId: string) => `book:series-${seriesId}`;
export function seriesOfTarget(target: string): string | null {
  return /^book:series-([0-9a-f-]{36})$/u.exec(target)?.[1] ?? null;
}

const named = (value: string | undefined) => (value ?? '').normalize('NFC').trim().replace(/\s+/g, ' ').toLocaleLowerCase();
const kindOf = (book: BookItem) => getWorkTypeInfo(book.workTypeId || book.workType).key;

/**
 * The books of one series title. Two sets of the same name, such as two editions by different people, show themselves by a
 * volume number that comes twice: then each author has a set of their own.
 */
function bookSets(books: BookItem[]): BookItem[][] {
  const seen = new Map<number, string>();
  const clash = books.some(book => {
    const number = volumeOrdinal(book.volumeNumber), author = named(book.author);
    if (number === undefined) return false;
    const other = seen.get(number); seen.set(number, author);
    return other !== undefined && other !== author;
  });
  if (!clash) return [books];
  const byAuthor = new Map<string, BookItem[]>();
  for (const book of books) byAuthor.set(named(book.author), [...(byAuthor.get(named(book.author)) ?? []), book]);
  return [...byAuthor.values()];
}

/** The series every work stands in. A stored membership wins; the others are put together by the series title in their details. */
export function seriesOfWorks(groups: LibrarySeries[], allBooks: BookItem[]): { of: Map<string, LibrarySeriesEntry>; empty: LibrarySeriesEntry[] } {
  const byId = new Map(allBooks.map(book => [book.id, book]));
  const of = new Map<string, LibrarySeriesEntry>(), empty: LibrarySeriesEntry[] = [];
  for (const group of groups) {
    const items = group.workIds.map(id => byId.get(id)).filter((book): book is BookItem => !!book);
    const entry = { id: 'lecture-series-' + group.id, title: group.name, items, seriesId: group.id };
    if (!items.length) empty.push(entry);
    for (const book of items) of.set(book.id, entry);
  }
  const titled = new Map<string, BookItem[]>();
  for (const book of allBooks) {
    if (of.has(book.id) || !named(book.seriesTitle)) continue;
    // Keep canonical names and distinct work types. No Arabic orthographic substitutions in identity keys.
    const key = kindOf(book) + ':' + named(book.seriesTitle);
    titled.set(key, [...(titled.get(key) ?? []), book]);
  }
  const collator = new Intl.Collator('ar', { numeric: true, sensitivity: 'base' });
  for (const [key, books] of titled) for (const [index, items] of (key.startsWith('book:') ? bookSets(books) : [books]).entries()) {
    // One item alone is no series; its details still say which one it belongs to.
    if (items.length < 2) continue;
    items.sort((a, b) => (volumeOrdinal(a.volumeNumber) ?? Infinity) - (volumeOrdinal(b.volumeNumber) ?? Infinity) || collator.compare(a.title, b.title) || a.id.localeCompare(b.id));
    const entry = { id: 'titled-series-' + key + (index ? '|' + named(items[0].author) : ''), title: items[0].seriesTitle!.trim(), items };
    for (const book of items) of.set(book.id, entry);
  }
  return { of, empty };
}

/**
 * The works as the library shows them: a series stands once, where the first of its works stands. While searching, a series
 * is shown when all of it or more than one of its works was found, and `found` says which; one work alone is shown itself.
 */
export function librarySeriesEntries(books: BookItem[], groups: LibrarySeries[], allBooks = books, searching = false, options: { empty?: boolean | ((title: string) => boolean) } = {}): LibraryEntry[] {
  const { of, empty } = seriesOfWorks(groups, allBooks);
  const found = new Map<string, string[]>();
  if (searching) for (const book of books) { const id = of.get(book.id)?.id; if (id) found.set(id, [...(found.get(id) ?? []), book.id]); }
  const shown = options.empty === true ? empty : typeof options.empty === 'function' ? empty.filter(entry => (options.empty as (title: string) => boolean)(entry.title)) : [];
  const emitted = new Set<string>();
  return [...shown.map(series => ({ series })), ...books.flatMap((book): LibraryEntry[] => {
    const series = of.get(book.id);
    if (!series) return [{ book }];
    const hits = found.get(series.id);
    if (hits && hits.length === 1 && series.items.length > 1) return [{ book }];
    if (emitted.has(series.id)) return [];
    emitted.add(series.id);
    return [{ book: series.items[0], series: hits && hits.length < series.items.length ? { ...series, found: hits } : series }];
  })];
}
