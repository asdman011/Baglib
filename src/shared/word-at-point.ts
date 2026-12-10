/**
 * KEY-595: the word that holds a character position, for Alt + click lookup while reading.
 * Arabic diacritics, tatweel and Quranic marks stay part of the word; an apostrophe or hyphen
 * stays inside a Latin word ("don't", "well-known"), never at its edge.
 */
const WORD_CHAR = /[\p{L}\p{M}\p{N}\u0640]/u;
const JOINER = /['’\-]/u;

export function wordAround(text: string, offset: number): { word: string; start: number; end: number } | null {
  if (!text) return null;
  let at = Math.max(0, Math.min(offset, text.length));
  // Clicking just after a word's last letter still means that word.
  if ((at >= text.length || !WORD_CHAR.test(text[at])) && at > 0 && WORD_CHAR.test(text[at - 1])) at -= 1;
  if (at >= text.length || !WORD_CHAR.test(text[at])) return null;
  let start = at;
  let end = at + 1;
  const inside = (i: number) => WORD_CHAR.test(text[i]) || (JOINER.test(text[i]) && i > 0 && i + 1 < text.length && /[A-Za-z]/u.test(text[i - 1]) && /[A-Za-z]/u.test(text[i + 1]));
  while (start > 0 && inside(start - 1)) start -= 1;
  while (end < text.length && inside(end)) end += 1;
  const word = text.slice(start, end);
  return word.length > 60 ? null : { word, start, end };
}

/** Arabic presentation forms (from some PDFs' text) as ordinary letters: «ﻭﺍحمل» → «واحمل». */
export function readableWord(word: string): string {
  return word.replace(/[\uFB50-\uFDFF\uFE70-\uFEFF]+/gu, part => part.normalize('NFKC'));
}

/**
 * Plain spellings to look up, best first: without diacritics, tatweel or Quranic marks, wasla alef as alef.
 * The Uthmani dagger alef is a long «ا» in «ٱلْإِيمَٰنِ» (→ الإيمان) but is not written in «هَٰذَا» (→ هذا),
 * so both spellings are offered.
 */
export function lookupForms(word: string): string[] {
  const base = readableWord(word).replace(/\u0671/gu, '\u0627').replace(/[\u0610-\u061A\u064B-\u065F\u06D6-\u06ED\u0640]/gu, '').normalize('NFC');
  const forms = base.includes('\u0670') ? [base.replace(/\u0670/gu, '\u0627'), base.replace(/\u0670/gu, '')] : [base];
  return [...new Set(forms.filter(Boolean))];
}
