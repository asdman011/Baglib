import { suggestionKey } from './dictionary-features';

/** A word through the ages of the installed poems, and the words that rhyme with it (KEY-534). Earliest here is earliest in these poems only. */
export interface WordVerse { target: string; text: string; from: number; to: number; poet: string; title: string }
export interface WordInPoetry { eras: { era: string; poems: number }[]; undated: number; earliest: { era: string; verses: WordVerse[] } | null }

/** The eras as the poems name them, oldest first; names of one time share a rank. */
const ERAS: readonly (readonly string[])[] = [['قبل الإسلام', 'العصر الجاهلي'], ['المخضرمين', 'المخضرمون'], ['العصر الإسلامي', 'صدر الإسلام'], ['العصر الأموي'], ['عصر بين الدولتين'], ['العصر العباسي'], ['المغرب والأندلس', 'العصر الأندلسي'], ['العصر الفاطمي'], ['العصر الأيوبي'], ['العصر المملوكي'], ['العصر العثماني'], ['العصر الحديث']];
export function eraRank(era: string): number {
  const at = ERAS.findIndex(names => names.includes(era.trim()));
  return at < 0 ? ERAS.length : at;
}
export const knownEra = (era: string | null | undefined): era is string => !!era && eraRank(era) < ERAS.length;

const letters = (word: string): string => suggestionKey(word).replace(/[^\p{L}]/gu, '');
/** Long vowels stand, any other letter is a place: قتيل and جميل are one shape, كتاب is another. */
export function wordShape(word: string): string {
  return [...letters(word)].map(letter => 'اويآ'.includes(letter) ? letter : '-').join('');
}
/** What the dictionary is asked for: words as long as this one with its last two letters. */
export function rhymePattern(word: string): string | null {
  const bare = [...letters(word).replace(/^ال(?=.{3})/u, '')];
  if (bare.length < 3 || bare.length > 12 || !/^\p{Script=Arabic}+$/u.test(bare.join(''))) return null;
  return '?'.repeat(bare.length - 2) + bare.slice(-2).join('');
}
export interface Rhymes { same: string[]; other: string[] }
/** Rhymes of one measure first. The word itself is left out, and words of more than one part. */
export function groupRhymes(word: string, found: readonly string[]): Rhymes {
  const own = letters(word).replace(/^ال(?=.{3})/u, ''), shape = wordShape(own);
  const seen = new Set([own]);
  const result: Rhymes = { same: [], other: [] };
  for (const item of found) {
    const key = letters(item);
    if (/\s/u.test(item.trim()) || seen.has(key)) continue;
    seen.add(key);
    (wordShape(item) === shape ? result.same : result.other).push(item);
  }
  return result;
}
