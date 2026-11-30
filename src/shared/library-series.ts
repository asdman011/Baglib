import type { BookItem } from './types/work';
import { getWorkTypeInfo } from './types/metadata';
import { relatedBookVolumes, volumeOrdinal } from './book-volumes';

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
}
export type LibraryEntry = { book: BookItem; series?: undefined } | { book?: BookItem; series: LibrarySeriesEntry };

/** Lists hold a series as a book with this kind of id, so no list needs a new kind of item. */
export const seriesListRef = (seriesId: string) => `book:series-${seriesId}`;
export function seriesOfTarget(target: string): string | null {
  return /^book:series-([0-9a-f-]{36})$/u.exec(target)?.[1] ?? null;
}

/**
 * A stored membership wins. Other media are put together by the series title in their details, and the volumes of a book by
 * its set, its author and their numbers.
 */
export function librarySeriesEntries(books: BookItem[], groups: LibrarySeries[], allBooks = books, searching = false, options: { empty?: boolean } = {}): LibraryEntry[] {
  if (searching) return books.map(book => ({ book }));
  const byId = new Map(allBooks.map(book => [book.id, book]));
  const membership = new Map<string, LibrarySeriesEntry>();
  const empty: LibraryEntry[] = [];
  for (const group of groups) {
    const items = group.workIds.map(id => byId.get(id)).filter((book): book is BookItem => !!book);
    const entry = { id: 'lecture-series-' + group.id, title: group.name, items, seriesId: group.id };
    if (!items.length) { if (options.empty) empty.push({ series: entry }); continue; }
    for (const book of items) membership.set(book.id, entry);
  }
  const metadataGroups = new Map<string, LibrarySeriesEntry>();
  for (const book of allBooks) {
    const type = getWorkTypeInfo(book.workTypeId || book.workType).key;
    if (membership.has(book.id) || !book.seriesTitle?.trim()) continue;
    if (type === 'book') {
      const volumes = relatedBookVolumes(book, allBooks).filter(item => !membership.has(item.id));
      if (volumes.length < 2) continue;
      const entry = { id: 'book-series-' + volumes[0].id, title: book.seriesTitle.trim(), items: volumes };
      for (const volume of volumes) membership.set(volume.id, entry);
      continue;
    }
    if (!['lecture', 'podcast', 'video'].includes(type)) continue;
    // Keep canonical names and distinct work types. No Arabic orthographic substitutions in identity keys.
    const key = type + ':' + book.seriesTitle.normalize('NFC').trim();
    const entry = metadataGroups.get(key) ?? { id: 'media-series-' + key, title: book.seriesTitle, items: [] };
    entry.items.push(book);
    metadataGroups.set(key, entry);
    membership.set(book.id, entry);
  }
  const collator = new Intl.Collator('ar', { numeric: true, sensitivity: 'base' });
  for (const group of metadataGroups.values()) group.items.sort((a, b) =>
    (volumeOrdinal(a.volumeNumber) ?? Infinity) - (volumeOrdinal(b.volumeNumber) ?? Infinity) || collator.compare(a.title, b.title) || a.id.localeCompare(b.id));
  const emitted = new Set<string>();
  return [...empty, ...books.flatMap((book): LibraryEntry[] => {
    const series = membership.get(book.id);
    if (!series) return [{ book }];
    if (emitted.has(series.id)) return [];
    emitted.add(series.id);
    return [{ book: series.items[0], series }];
  })];
}
