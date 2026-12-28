import { volumeOrdinal } from './book-volumes';
import type { BookItem } from './types/work';
import { isOnlineLecture } from './online-lectures';

/** The parts of one work, read from their titles ("… المجلد الثاني", "… Volume II", "… (Ep 3)"). KEY-529. */

/** For matching only: the title itself is kept as it is. */
export function foldTitle(value: string): string {
  return value.normalize('NFC')
    .replace(/[ؐ-ًؚ-ٰٟۖ-ۭـ]/gu, '').replace(/[أإآٱ]/gu, 'ا').replace(/ى/gu, 'ي')
    .toLowerCase().replace(/[^\p{L}\p{M}\p{N}]+/gu, ' ').trim();
}

const ONES = ['اول', 'ثاني', 'ثالث', 'رابع', 'خامس', 'سادس', 'سابع', 'ثامن', 'تاسع'];
const TENS: readonly (readonly [string, number])[] = [['عشرون', 20], ['عشرين', 20], ['ثلاثون', 30], ['ثلاثين', 30], ['اربعون', 40], ['اربعين', 40], ['خمسون', 50], ['خمسين', 50], ['ستون', 60], ['ستين', 60], ['سبعون', 70], ['سبعين', 70], ['ثمانون', 80], ['ثمانين', 80], ['تسعون', 90], ['تسعين', 90]];
const ENGLISH = ['one', 'two', 'three', 'four', 'five', 'six', 'seven', 'eight', 'nine', 'ten', 'eleven', 'twelve'];
const ENGLISH_ORDINAL = ['first', 'second', 'third', 'fourth', 'fifth', 'sixth', 'seventh', 'eighth', 'ninth', 'tenth', 'eleventh', 'twelfth'];
interface Found { value: number; used: number }

function arabicOrdinal(words: readonly string[]): Found | null {
  const bare = (word: string | undefined) => word?.replace(/^ال/u, '').replace(/ة$/u, '');
  const first = bare(words[0]), second = bare(words[1]);
  if (!first) return null;
  const tens = (word: string | undefined) => TENS.find(([name]) => name === word || word === 'و' + name || word === 'وال' + name)?.[1];
  const eleventh = first === 'حادي' || first === 'واحد';
  const unit = eleventh || first === 'اولي' ? 1 : ONES.indexOf(first) + 1;
  if (unit) {
    if (second === 'عشر') return { value: 10 + unit, used: 2 };
    const ten = tens(second);
    if (ten) return { value: ten + unit, used: 2 };
    return eleventh ? null : { value: unit, used: 1 };
  }
  if (first === 'عاشر') return { value: 10, used: 1 };
  const ten = tens(first);
  return ten ? { value: ten, used: 1 } : null;
}

function roman(word: string): number | null {
  if (!/^(?=[ivxl])l?x{0,3}(?:ix|iv|v?i{0,3})$/u.test(word)) return null;
  const values: Record<string, number> = { i: 1, v: 5, x: 10, l: 50 };
  let total = 0;
  for (let i = 0; i < word.length; i++) total += values[word[i]] < (values[word[i + 1]] ?? 0) ? -values[word[i]] : values[word[i]];
  return total;
}

function numberOf(words: readonly string[]): Found | null {
  const word = words[0];
  if (!word) return null;
  const digits = volumeOrdinal(word.replace(/(?:st|nd|rd|th)$/u, ''));
  if (digits !== undefined) return digits > 0 && digits <= 500 ? { value: digits, used: 1 } : null;
  const english = ENGLISH.indexOf(word) + 1 || ENGLISH_ORDINAL.indexOf(word) + 1;
  if (english) return { value: english, used: 1 };
  const numeral = roman(word);
  return numeral ? { value: numeral, used: 1 } : arabicOrdinal(words);
}

const MARK = new Set(['مجلد', 'المجلد', 'جزء', 'الجزء', 'ج', 'مج', 'قسم', 'القسم', 'حلقة', 'الحلقة', 'درس', 'الدرس', 'محاضرة', 'المحاضرة', 'سفر', 'السفر',
  'volume', 'vol', 'part', 'pt', 'book', 'tome', 'episode', 'ep', 'lecture', 'lesson', 'session']);
/** "Vol.2" and "ج2" are written together as often as not. */
const JOINED = /(^|\s)(مجلد|جزء|ج|مج|volume|vol|part|pt|episode|ep)([\d٠-٩۰-۹]+)(?=\s|$)/gu;

export interface TitlePart { base: string; number: number }
/** The title without its part, folded for matching, and the part's number. Null when the title names no part. */
export function titlePart(title: string): TitlePart | null {
  const words = foldTitle(title.replace(/\.(?:pdf|epub|mp3|mp4|docx?)$/iu, '')).replace(JOINED, '$1$2 $3').split(' ').filter(Boolean);
  for (let i = words.length - 1; i >= 0; i--) {
    if (!MARK.has(words[i])) continue;
    const after = numberOf(words.slice(i + 1));
    if (after) {
      const base = [...words.slice(0, i), ...words.slice(i + 1 + after.used)].join(' ');
      return base ? { base, number: after.value } : null;
    }
    // "2nd volume", "the second part".
    const before = i > 0 && /^[a-z]/u.test(words[i]) ? numberOf([words[i - 1]]) : null;
    if (before) {
      const base = [...words.slice(0, i - 1), ...words.slice(i + 1)].join(' ').replace(/ the$/u, '');
      return base ? { base, number: before.value } : null;
    }
  }
  return null;
}

/** The part's number: what its details say first, then its title. */
export function partNumber(book: Pick<BookItem, 'title' | 'volumeNumber'>): number | undefined {
  return volumeOrdinal(book.volumeNumber) || titlePart(book.title)?.number;
}

/** A readable name for the whole work, from the title of one part: what stands before the part's word. */
export function seriesName(title: string): string {
  if (!titlePart(title)) return title.trim();
  const words = title.replace(/_/gu, ' ').split(/\s+/u).filter(Boolean);
  for (let i = 1; i < words.length; i++) {
    const first = foldTitle(words[i]).replace(JOINED, '$1$2 $3').split(' ')[0];
    if (MARK.has(first) && titlePart('x ' + words.slice(i).join(' '))?.base) {
      const name = words.slice(0, i).join(' ').replace(/[\s\-–—:,،([]+$/u, '');
      if (name) return name;
    }
  }
  return title.trim();
}

const kind = (book: BookItem) => book.workTypeId || (book.workType ? 'wt-' + String(book.workType).replace(/_/gu, '-') : 'wt-book');

/** By part number, then by title as people read it. */
export function byPart(a: BookItem, b: BookItem): number {
  const first = partNumber(a) ?? Infinity, second = partNumber(b) ?? Infinity;
  return (first === second ? 0 : first - second) || new Intl.Collator('ar', { numeric: true, sensitivity: 'base' }).compare(a.title, b.title) || a.id.localeCompare(b.id);
}

/** Other books that look like parts of the same work, in order. The part that is `book` itself is not offered again. */
export function otherParts(book: BookItem, books: readonly BookItem[]): BookItem[] {
  const own = titlePart(book.title);
  const base = own?.base ?? foldTitle(book.title);
  if (base.length < 4) return [];
  return books.filter(other => {
    if (other.id === book.id || other.deletedAt || kind(other) !== kind(book)) return false;
    const part = titlePart(other.title);
    return part ? part.base === base && part.number !== own?.number : !!own && foldTitle(other.title) === base;
  }).sort(byPart);
}

export interface PartsGroup { name: string; items: BookItem[] }
/** Works whose parts are in the library but in no series yet. */
export function suggestedSeries(books: readonly BookItem[], taken: ReadonlySet<string>): PartsGroup[] {
  const groups = new Map<string, BookItem[]>();
  for (const book of books) {
    if (book.deletedAt || taken.has(book.id)) continue;
    const part = titlePart(book.title);
    if (!part || part.base.length < 4) continue;
    const key = kind(book) + '|' + part.base;
    groups.set(key, [...(groups.get(key) ?? []), book]);
  }
  return [...groups.values()].filter(items => new Set(items.map(partNumber)).size > 1).map(items => {
    const sorted = [...items].sort(byPart);
    return { name: seriesName(sorted[0].title), items: sorted };
  });
}

/**
 * The volumes of a book that are not there: every number from 1 to the last one known, from their details or their titles.
 * Volumes without a number stand for the first ones that are not there. Only books have gaps that mean something.
 */
export function missingParts(items: readonly BookItem[]): number[] {
  if (items.some(item => kind(item) !== 'wt-book')) return [];
  const numbers = new Set(items.map(partNumber).filter((value): value is number => value !== undefined));
  if (!numbers.size) return [];
  const last = Math.min(500, Math.max(...numbers, ...items.map(item => item.totalVolumes ?? 0)));
  const loose = items.filter(item => partNumber(item) === undefined).length;
  return Array.from({ length: last }, (_, i) => i + 1).filter(number => !numbers.has(number)).slice(loose);
}

/** Videos of one channel that were added one by one (KEY-927): from this many on they are offered as a series. */
const CHANNEL_SERIES = 3;
export function sameChannel(book: BookItem, books: readonly BookItem[], taken: ReadonlySet<string>): BookItem[] {
  const channel = isOnlineLecture(book) && foldTitle(book.author ?? '');
  if (!channel) return [];
  return books.filter(other => other.id !== book.id && !other.deletedAt && !taken.has(other.id) && isOnlineLecture(other) && foldTitle(other.author ?? '') === channel);
}
export function channelSeries(books: readonly BookItem[], taken: ReadonlySet<string>): PartsGroup[] {
  const channels = new Map<string, BookItem[]>();
  for (const book of books) {
    if (book.deletedAt || taken.has(book.id) || !isOnlineLecture(book)) continue;
    const channel = foldTitle(book.author ?? '');
    if (channel) channels.set(channel, [...(channels.get(channel) ?? []), book]);
  }
  return [...channels.values()].filter(items => items.length >= CHANNEL_SERIES).map(items => ({ name: items[0].author.trim(), items: [...items].sort(byPart) }));
}
