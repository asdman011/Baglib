/**
 * KEY-838: which words of a passage a note is about. They stand at the end of the passage's address: `#w3` is its third word,
 * `#w3-5` its third to its fifth, `#t3-5` the same in its translation (the English of a hadith). A word is what stands
 * between two spaces. Over several ayahs, `quran:hafs:1:2-3#w2-4`, the first number is a word of the first ayah and the
 * second a word of the last.
 */
import { normalizeArabicText } from './utils/text-normalizer';

export interface WordSpan { from: number; to: number; translated?: boolean }

const WORDS = /#([wt])([1-9]\d{0,3})(?:-([1-9]\d{0,3}))?$/u;

/** The words named at the end of an address, or null when it is about the whole passage. */
export function wordsOfTarget(target: string): WordSpan | null {
  const match = WORDS.exec(target);
  return match ? { from: +match[2], to: match[3] ? +match[3] : +match[2], ...(match[1] === 't' ? { translated: true } : {}) } : null;
}
/** The address of the passage itself, without its words. */
export const passageTarget = (target: string): string => target.replace(WORDS, '');
/** The end of an address for these words; nothing without any. */
export const wordsAddress = (span: WordSpan | null | undefined): string => span ? `#${span.translated ? 't' : 'w'}${span.from}${span.to === span.from ? '' : `-${span.to}`}` : '';

/** A passage with the words a note is about; `marked` is empty when it is about the whole passage, which is then in `before`. */
export interface MarkedPassage { before: string; marked: string; after: string }

const tokens = (text: string) => [...text.matchAll(/\S+/gu)].map(match => ({ text: match[0], at: match.index, end: match.index + match[0].length }));
/** A word as it is compared; the number between two ayahs is no word. */
const plain = (word: string) => normalizeArabicText(word.replace(/\p{M}|ـ/gu, ''), { normalizeTaaMarbuta: false }).replace(/[^\p{L}\p{N}]+/gu, '').replace(/^\p{N}+$/u, '').toLowerCase();

/** The passage parted at these words. */
export function markWords(passage: string, span: Pick<WordSpan, 'from' | 'to'> | null): MarkedPassage {
  const words = span ? tokens(passage) : [], first = span && words[span.from - 1], last = span && words[Math.min(span.to, words.length) - 1];
  // All of the words are the passage itself.
  if (!first || !last || last.at < first.at || first === words[0] && last === words[words.length - 1]) return { before: passage, marked: '', after: '' };
  return { before: passage.slice(0, first.at), marked: passage.slice(first.at, last.end), after: passage.slice(last.end) };
}

/** Where these words stand in the passage, whatever their vowels and signs; null when they are not in it or are all of it. */
export function findWords(passage: string, said: string): WordSpan | null {
  const all = tokens(passage).map((word, index) => ({ index: index + 1, word: plain(word.text) })).filter(item => item.word);
  const wanted = tokens(said).map(word => plain(word.text)).filter(Boolean);
  if (!wanted.length || wanted.length >= all.length) return null;
  for (let at = 0; at + wanted.length <= all.length; at++) if (wanted.every((word, index) => all[at + index].word === word)) return { from: all[at].index, to: all[at + wanted.length - 1].index };
  return null;
}

/** Do two texts say the same words, whatever their vowels and signs? */
export const sameWords = (a: string, b: string): boolean => {
  const words = (text: string) => tokens(text).map(word => plain(word.text)).filter(Boolean).join(' ');
  return words(a) === words(b);
};

/** Which words of the text stand from one place in it to another; a word that is touched in part is one of them. */
export function wordsBetween(text: string, start: number, end: number): { from: number; to: number } | null {
  const touched = tokens(text).map((word, index) => ({ ...word, index: index + 1 })).filter(word => word.end > start && word.at < end);
  return touched.length ? { from: touched[0].index, to: touched[touched.length - 1].index } : null;
}

/**
 * The passage made shorter around the words a note is about, so that they are seen in a few lines: the beginning is cut
 * before the end, for what comes after them tells more. Without marked words only the end is cut.
 */
export function aroundWords(passage: MarkedPassage, most: number): MarkedPassage {
  const cutEnd = (text: string, room: number) => text.length <= room ? text : `${text.slice(0, room).replace(/\s+\S*$/u, '').trimEnd()} …`;
  if (!passage.marked) return { ...passage, before: cutEnd(passage.before, most) };
  const marked = passage.marked.length > most ? cutEnd(passage.marked, most) : passage.marked, room = Math.max(0, most - marked.length);
  if (passage.before.length + passage.after.length <= room) return { ...passage, marked };
  const ahead = Math.min(passage.before.length, Math.max(Math.floor(room / 3), room - passage.after.length));
  const before = passage.before.length <= ahead ? passage.before : `… ${passage.before.slice(passage.before.length - ahead).replace(/^\S*\s+/u, '')}`;
  return { before, marked, after: marked === passage.marked ? cutEnd(passage.after, Math.max(0, room - ahead)) : '' };
}
export const wholePassage = (passage: MarkedPassage): string => passage.before + passage.marked + passage.after;

/** The sentence on both sides of chosen words in a book, at most `most` letters of each: kept with the comment on them. */
export function sentenceAround(before: string, after: string, most = 160): { before: string; after: string } {
  const tidy = (text: string) => text.replace(/\s+/gu, ' ');
  let ahead = tidy(before), behind = tidy(after);
  const start = [...ahead.matchAll(/[.!?؟。]["»”')\]]*\s+/gu)].at(-1);
  if (start) ahead = ahead.slice(start.index + start[0].length);
  if (ahead.length > most) ahead = `… ${ahead.slice(-most).replace(/^\S*\s+/u, '')}`;
  const end = /[.!?؟。]["»”')\]]*(?=\s|$)/u.exec(behind);
  if (end) behind = behind.slice(0, end.index + end[0].length);
  if (behind.length > most) behind = `${behind.slice(0, most).replace(/\s+\S*$/u, '')} …`;
  return { before: ahead.trimStart(), after: behind.trimEnd() };
}
