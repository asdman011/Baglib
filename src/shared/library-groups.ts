import type { BookItem, ReadingStatus } from './types/work';
import type { LibrarySortField, SortDirection } from './types/library-views';
import { getWorkTypeInfo } from './types/metadata';
import { languageName } from './language-names';

/** The library under headings (KEY-530): sorting by something that many books share puts them in a list for each. */
export const GROUPED_SORTS: readonly LibrarySortField[] = ['author', 'category', 'tags', 'status', 'workType', 'format', 'language', 'publisher', 'year', 'location'];
export const SORT_FIELDS: readonly LibrarySortField[] = ['newest', 'opened', 'title', 'author', 'category', 'tags', 'status', 'progress', 'workType', 'format', 'language', 'publisher', 'year', 'location', 'pages'];
export const isGrouped = (field: LibrarySortField): boolean => GROUPED_SORTS.includes(field);
export const defaultDirection = (field: LibrarySortField): SortDirection => ['newest', 'opened', 'progress', 'year', 'pages'].includes(field) ? 'desc' : 'asc';

export interface BookGroup { key: string; label: string; books: BookItem[] }
/** Holds the books that say nothing. Its heading is the caller's, and it always comes last. */
export const NO_GROUP = '';

const STATUS: readonly string[] = ['reading', 'unread', 'paused', 'completed', 'abandoned'] satisfies ReadingStatus[];
const NO_AUTHOR = new Set(['', 'غير معروف', 'مؤلف غير معروف', 'unknown author', 'unknown']);
const clean = (value: unknown) => String(value ?? '').normalize('NFC').replace(/\s+/gu, ' ').trim();

type Categories = readonly { id: string; nameAr: string; nameEn: string }[];
function headings(book: BookItem, field: LibrarySortField, lang: 'ar' | 'en', categories: Categories): [key: string, label: string][] {
  const one = (value: string): [string, string][] => value ? [[value.toLowerCase(), value]] : [];
  const named = (category: Categories[number]) => clean(lang === 'ar' ? category.nameAr : category.nameEn) || clean(category.nameAr) || clean(category.nameEn);
  switch (field) {
    case 'author': { const name = clean(book.author); return NO_AUTHOR.has(name.toLowerCase()) ? [] : one(name); }
    case 'category': {
      const names = [book.primaryCategory ? named(book.primaryCategory) : '', ...(book.categories ?? []).map(id => {
        const category = categories.find(item => item.id === id || item.nameAr === id || item.nameEn === id);
        return category ? named(category) : clean(id);
      })].filter(Boolean);
      return [...new Map(names.map(name => [name.toLowerCase(), name]))];
    }
    case 'tags': return [...new Map((book.tags ?? []).map(tag => clean(tag).replace(/^#/u, '')).filter(tag => tag && tag !== 'جديد' && tag !== 'new').map(tag => [tag.toLowerCase(), tag]))];
    case 'status': return [[book.readingStatus || 'unread', book.readingStatus || 'unread']];
    case 'workType': { const type = getWorkTypeInfo(book.workTypeId || book.workType); return [[type.key, lang === 'ar' ? type.nameAr : type.nameEn]]; }
    case 'format': return book.digitalFormat ? one(clean(book.digitalFormat).toUpperCase()) : book.bookType === 'physical' ? [['paper', '']] : [];
    case 'language': return one(languageName(book.language));
    case 'publisher': return one(clean(book.publisher));
    case 'year': return one(/\d{3,4}/u.exec(clean(book.publicationYear))?.[0] ?? '');
    case 'location': return one([book.room, book.bookcase, book.shelf].map(clean).filter(Boolean).join(' › '));
    default: return [];
  }
}

/** A book under several tags or topics is in the list of each. */
export function groupBooks(books: readonly BookItem[], field: LibrarySortField, direction: SortDirection, lang: 'ar' | 'en', categories: Categories = []): BookGroup[] {
  const groups = new Map<string, BookGroup>();
  for (const book of books) {
    const found = headings(book, field, lang, categories);
    for (const [key, label] of found.length ? found : [[NO_GROUP, ''] as [string, string]]) {
      const group = groups.get(key) ?? { key, label, books: [] };
      group.books.push(book);
      groups.set(key, group);
    }
  }
  const collator = new Intl.Collator(lang, { numeric: true, sensitivity: 'base' });
  const sign = direction === 'asc' ? 1 : -1;
  for (const group of groups.values()) group.books.sort((a, b) => collator.compare(a.title, b.title) || a.id.localeCompare(b.id));
  return [...groups.values()].sort((a, b) => {
    if ((a.key === NO_GROUP) !== (b.key === NO_GROUP)) return a.key === NO_GROUP ? 1 : -1;
    return sign * (field === 'status' ? STATUS.indexOf(a.key) - STATUS.indexOf(b.key) : collator.compare(a.label, b.label));
  });
}

export interface GroupPage<T> { key: string; label: string; total: number; open: boolean; entries: T[] }
/** One page of the lists. A closed list takes no place: only its heading is shown, where it stands. */
export function pageGroups<T>(groups: readonly { key: string; label: string; entries: readonly T[] }[], closed: ReadonlySet<string>, page: number, size: number): { pages: number; groups: GroupPage<T>[] } {
  const count = groups.reduce((sum, group) => sum + (closed.has(group.key) ? 0 : group.entries.length), 0);
  const pages = Math.max(1, Math.ceil(count / size));
  const start = (Math.min(page, pages) - 1) * size, end = start + size;
  const shown: GroupPage<T>[] = [];
  let at = 0;
  for (const group of groups) {
    const base = { key: group.key, label: group.label, total: group.entries.length };
    if (closed.has(group.key)) {
      if (Math.min(pages - 1, Math.floor(at / size)) * size === start) shown.push({ ...base, open: false, entries: [] });
      continue;
    }
    const entries = group.entries.slice(Math.max(0, start - at), Math.max(0, end - at));
    if (entries.length) shown.push({ ...base, open: true, entries });
    at += group.entries.length;
  }
  return { pages, groups: shown };
}
