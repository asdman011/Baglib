import { foldWord } from './phrase-search';

/** How translators rendered a word (KEY-533): a concordance of the Quran and the hadiths with their translations. It shows, and never decides. */
export interface RenderingExample { target: string; surah: number; ayah: number; text: string; from: number; to: number; translations: { title: string; text: string }[] }
export interface RenderingGroup { key: string; label: string; count: number; examples: RenderingExample[] }
export interface QuranRenderings { total: number; groups: RenderingGroup[]; more: boolean }
export interface HadithPair { target: string; collection: string; number: string; text: string; from: number; to: number; translation: string; tFrom: number; tTo: number }
export interface HadithPairs { total: number; pairs: HadithPair[]; partial: boolean }
export interface RenderingQuery { text: string; language: 'ar' | 'en' }

export const RENDERING_GROUPS = 40;
export const RENDERING_EXAMPLES = 3;

/** One word, in one language. */
export function renderingQuery(text: string): RenderingQuery | null {
  const word = text.trim().replace(/^[^\p{L}\p{M}]+|[^\p{L}\p{M}]+$/gu, '');
  if (!word || word.length > 40 || /[^\p{L}\p{M}'’ـ-]/u.test(word)) return null;
  const arabic = /\p{Script=Arabic}/u.test(word);
  return !arabic && !/^[\p{Script=Latin}'’-]{2,}$/u.test(word) ? null : { text: word, language: arabic ? 'ar' : 'en' };
}
export function validRenderingQuery(value: unknown): value is RenderingQuery {
  const query = value as Partial<RenderingQuery> | null;
  if (!query || typeof query !== 'object' || typeof query.text !== 'string') return false;
  const read = renderingQuery(query.text);
  return !!read && read.language === query.language;
}

/** An Arabic word as it stands in a text: alone, with the article, and with the small words written onto it. */
export function arabicForms(word: string): string[] {
  const folded = foldWord(word);
  const bare = folded.replace(/^ال(?=.{2})/u, '');
  // Small words would meet other words: "ل" with "و" before it is not a form of it.
  if (bare.length < 2) return [folded];
  const forms = ['', 'ال', 'وال', 'فال', 'بال', 'كال', 'لل', 'ولل', 'و', 'ف', 'ب', 'ل', 'ك'].map(before => before + bare);
  return [...new Set([folded, ...forms, bare + 'ا', 'و' + bare + 'ا'])];
}
/** The simple endings of an English word, so "patience" finds "patient" no more than the reader asked for, but "prayers" finds "prayer". */
export function englishForms(word: string): string[] {
  const base = word.toLowerCase().replace(/['’]s$/u, '');
  const single = base.endsWith('ies') && base.length > 4 ? base.slice(0, -3) + 'y' : /[^s]s$/u.test(base) && base.length > 3 ? base.slice(0, -1) : base;
  const plural = /[^aeiou]y$/u.test(single) ? single.slice(0, -1) + 'ies' : /(?:s|x|z|ch|sh)$/u.test(single) ? single + 'es' : single + 's';
  return [...new Set([base, single, plural])];
}

const SMALL = /^(?:(?:and|so|then|but|or|the|a|an|with|by|in|through|for|to|of|as|like|from|surely)\s+)+(?=\S)/iu;
/** The word-by-word meaning as a heading: what is in brackets and around it is left out, and the small words that stand for what Arabic writes onto a word. */
export function renderingLabel(meaning: string): string {
  return meaning.replace(/\([^)]*\)|\[[^\]]*\]/gu, ' ').replace(/[^\p{L}\p{M}\p{N}'’\- ]+/gu, ' ').replace(/\s+/gu, ' ').trim().replace(SMALL, '') || meaning.replace(/[()[\]]/gu, '').trim();
}
