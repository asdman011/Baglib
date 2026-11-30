import type { LibrarySortField, SortDirection } from './types/library-views';

/**
 * Saved shelves of the library (KEY-517): a name over a set of filters and an order. A shelf holds no books: what is in
 * it is asked anew each time, so a book appears in it as soon as it fits. Kept in one setting; no database change.
 */
export const LIBRARY_SHELVES_SETTING = 'library.shelves.v1';
export const MAX_SHELVES = 60;

export interface ShelfFilters {
  searchQuery?: string;
  selectedTopics?: string[];
  selectedAuthors?: string[];
  selectedReadingStatus?: string;
  selectedBookType?: string;
  selectedFormat?: string;
  selectedStorageFilter?: 'ALL' | 'HEALTHY' | 'ATTENTION' | 'DUPLICATES';
  selectedLocation?: string;
  lendingStatus?: 'ALL' | 'AVAILABLE' | 'LENT' | 'OVERDUE';
  activeLibraryCategory?: string;
  selectedTag?: string;
}
export interface LibraryShelf { id: string; name: string; filters: ShelfFilters; sort: { field: LibrarySortField; direction: SortDirection } | null }

const TEXT = ['searchQuery', 'selectedReadingStatus', 'selectedBookType', 'selectedFormat', 'selectedStorageFilter', 'selectedLocation', 'lendingStatus', 'activeLibraryCategory', 'selectedTag'] as const;
const LISTS = ['selectedTopics', 'selectedAuthors'] as const;
const SORTS: readonly string[] = ['newest', 'title', 'author', 'year', 'progress', 'location', 'category', 'status', 'format'];

/** Only what narrows the library is kept: "ALL", empty texts and empty lists say nothing. */
export function cleanShelfFilters(value: unknown): ShelfFilters {
  const raw = (value && typeof value === 'object' ? value : {}) as Record<string, unknown>;
  const filters: Record<string, unknown> = {};
  for (const key of TEXT) {
    const text = raw[key];
    if (typeof text === 'string' && text.trim() && text !== 'ALL') filters[key] = text.trim().slice(0, 300);
  }
  for (const key of LISTS) {
    const list = raw[key];
    const kept = Array.isArray(list) ? [...new Set(list.filter((item): item is string => typeof item === 'string' && item.trim().length > 0))].slice(0, 100) : [];
    if (kept.length) filters[key] = kept;
  }
  return filters as ShelfFilters;
}

/** The filters as the library's own state: whatever the shelf does not name is open. */
export function shelfState(filters: ShelfFilters): Required<ShelfFilters> {
  return {
    searchQuery: '', selectedTopics: [], selectedAuthors: [], selectedReadingStatus: 'ALL', selectedBookType: 'ALL', selectedFormat: 'ALL',
    selectedStorageFilter: 'ALL', selectedLocation: 'ALL', lendingStatus: 'ALL', activeLibraryCategory: 'ALL', selectedTag: 'ALL', ...filters,
  };
}

const key = (filters: ShelfFilters): string => {
  const clean = cleanShelfFilters(filters) as Record<string, unknown>;
  return JSON.stringify(Object.keys(clean).sort().map(name => [name, Array.isArray(clean[name]) ? [...clean[name] as string[]].sort() : clean[name]]));
};
export const sameFilters = (a: ShelfFilters, b: ShelfFilters): boolean => key(a) === key(b);
export const hasFilters = (filters: ShelfFilters): boolean => Object.keys(cleanShelfFilters(filters)).length > 0;

export function readShelves(value: unknown): LibraryShelf[] {
  if (!Array.isArray(value)) return [];
  const seen = new Set<string>();
  const shelves: LibraryShelf[] = [];
  for (const raw of value as Partial<LibraryShelf>[]) {
    if (!raw || typeof raw !== 'object' || typeof raw.id !== 'string' || !/^[\w-]{1,80}$/u.test(raw.id) || seen.has(raw.id)) continue;
    const name = typeof raw.name === 'string' ? raw.name.replace(/\s+/gu, ' ').trim().slice(0, 80) : '';
    const filters = cleanShelfFilters(raw.filters);
    if (!name || !hasFilters(filters)) continue;
    seen.add(raw.id);
    const sort = raw.sort && SORTS.includes(raw.sort.field) && (raw.sort.direction === 'asc' || raw.sort.direction === 'desc') ? { field: raw.sort.field, direction: raw.sort.direction } : null;
    shelves.push({ id: raw.id, name, filters, sort });
    if (shelves.length === MAX_SHELVES) break;
  }
  return shelves;
}

export function saveShelf(shelves: readonly LibraryShelf[], shelf: LibraryShelf): LibraryShelf[] {
  const at = shelves.findIndex(item => item.id === shelf.id);
  return readShelves(at < 0 ? [...shelves, shelf] : shelves.map(item => item.id === shelf.id ? shelf : item));
}
export function moveShelf(shelves: readonly LibraryShelf[], id: string, by: -1 | 1): LibraryShelf[] {
  const next = [...shelves], at = next.findIndex(item => item.id === id), to = at + by;
  if (at < 0 || to < 0 || to >= next.length) return next;
  [next[at], next[to]] = [next[to], next[at]];
  return next;
}
