/**
 * KEY-595: the word that holds a character position, for Alt + click lookup while reading.
 * Arabic diacritics, tatweel and Quranic marks stay part of the word; an apostrophe or hyphen
 * stays inside a Latin word ("don't", "well-known"), never at its edge.
 */
import { plainLetters } from './utils/pdf-page-text';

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

/** One text box of a PDF text layer, in viewport pixels. */
export interface TextPiece {
  text: string;
  left: number;
  right: number;
  top: number;
  bottom: number;
}

const ARABIC = /[\u0600-\u06FF\uFB50-\uFDFF\uFE70-\uFEFF]/u;
const PLAIN_RUN = /[\u0621-\u064A]+/gu;
const SHAPED = /[\uFB50-\uFDFF\uFE70-\uFEFF]/u;

/** The boxes on the line of `piece`: at its height, or beside one that is; the letters of a sloping font go down step by step. */
function lineOf(pieces: readonly TextPiece[], piece: TextPiece): TextPiece[] {
  const level = (a: TextPiece, b: TextPiece, least = 0.5) => Math.min(a.bottom, b.bottom) - Math.max(a.top, b.top) >= least * Math.min(a.bottom - a.top, b.bottom - b.top);
  const beside = (a: TextPiece, b: TextPiece) => Math.max(a.left, b.left) - Math.min(a.right, b.right) <= 0.35 * (a.bottom - a.top);
  const line = new Set(pieces.filter(other => level(piece, other)));
  // A set also gives the boxes that are added while it is gone through.
  for (const one of line) for (const other of pieces) if (!line.has(other) && beside(one, other) && level(one, other, 0.3)) line.add(other);
  return [...line];
}

/**
 * KEY-595: the word under the pointer in a PDF text layer. Such layers often cut one Arabic word into
 * boxes laid out right to left («شرور» = «ﺷ» + «ﺮﻭﺭ») and let boxes overlap. The word is rebuilt from touching
 * boxes on the same line in reading order. The letters of a box are in order (KEY-885), so the word as it stands
 * comes first (KEY-915). `words` holds a second spelling only for a word of plain letters: backwards, for the few
 * PDFs whose whole text is stored that way.
 */
export function wordFromPieces(pieces: readonly TextPiece[], hit: number, offset: number): { words: string[]; start: number; end: number } | null {
  const piece = pieces[hit];
  if (!piece) return null;
  const found = wordAround(piece.text, offset);
  if (!found) return null;
  const rtl = ARABIC.test(found.word);
  const height = piece.bottom - piece.top;
  const row = lineOf(pieces, piece)
    .sort((a, b) => (rtl ? b.left + b.right - (a.left + a.right) : a.left + a.right - (b.left + b.right)));
  const at = row.indexOf(piece);
  const slack = Math.max(2, 0.2 * height);
  // Neighbouring in reading order: for right-to-left text the next box sits to the left.
  const touches = (a: TextPiece, b: TextPiece) => (rtl ? a.left - b.right : b.left - a.right) <= slack && (rtl ? b.left < a.left : b.right > a.right);
  const before: string[] = [];
  const after: string[] = [];
  if (found.start === 0) {
    for (let i = at - 1, cur = piece; i >= 0; i--) {
      const prev = row[i];
      if (!touches(prev, cur)) break;
      const w = wordAround(prev.text, prev.text.length);
      if (!w || w.end !== prev.text.length) break;
      before.unshift(w.word);
      if (w.start > 0) break;
      cur = prev;
    }
  }
  if (found.end === piece.text.length) {
    for (let i = at + 1, cur = piece; i < row.length; i++) {
      const next = row[i];
      if (!touches(cur, next)) break;
      const w = wordAround(next.text, 0);
      if (!w || w.start !== 0) break;
      after.push(w.word);
      if (w.end < next.text.length) break;
      cur = next;
    }
  }
  const joined = [...before, found.word, ...after].join('');
  const words = [plainLetters(joined)];
  if (!SHAPED.test(joined) && /[\u0621-\u064A]{2}/u.test(joined)) words.push(joined.replace(PLAIN_RUN, run => [...run].reverse().join('')));
  return { words: [...new Set(words)], start: found.start, end: found.end };
}
