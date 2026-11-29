import { isRtlLine, rtlReadingOrder, type PlacedText } from './rtl-line-order';

export interface PdfTextItem { str: string; transform: number[]; width?: number; height?: number }
interface Piece extends PlacedText { y: number; size: number }

const ONLY_MARKS = /^\s*\p{M}+\s*$/u;
const PRESENTATION = /[ﭐ-﷿ﹰ-ﻼ]+/gu;

/** Letters named by the shape they are drawn in, as the letters they are. */
export const plainLetters = (text: string): string => text.replace(PRESENTATION, shapes => shapes.normalize('NFKC'))
  // A sign that means nothing, which some Arabic fonts give for the last letter of «لدى».
  .replace(/(?<=[\u0621-\u064a]\p{M}*)\uffef/gu, 'ى');

/**
 * The text of one page from its drawn pieces, line by line. Words drawn twice on the same place (a way to look bold)
 * are taken once, vowel marks drawn a little above or below stay with their line, and words set apart by a gap only
 * get their space.
 */
export function pdfPageText(items: readonly PdfTextItem[]): string {
  const lines: Piece[][] = [];
  for (const item of items) {
    if (!item.str) continue;
    const mark = ONLY_MARKS.test(item.str);
    const piece: Piece = { str: mark ? item.str.trim() : item.str, x: item.transform[4], y: item.transform[5], width: item.width ?? 0, size: Math.hypot(item.transform[2], item.transform[3]) || item.height || 10 };
    const line = lines.at(-1);
    if (line && Math.abs(line[0].y - piece.y) <= (mark || ONLY_MARKS.test(line[0].str) ? piece.size * 0.45 : 0.01)) {
      // A line that began with a mark lies where its first letters lie.
      if (ONLY_MARKS.test(line[0].str) && !mark) line.unshift(piece); else line.push(piece);
      continue;
    }
    // A mark may be drawn before or after its line, or between two others of the same line.
    const earlier = mark ? lines.slice(-4).reverse().find(other => Math.abs(other[0].y - piece.y) <= piece.size * 0.45) : lines.slice(-3).reverse().find(other => other !== line && Math.abs(other[0].y - piece.y) <= 0.01);
    if (earlier) earlier.push(piece); else lines.push([piece]);
  }
  return lines.map(line => lineText(once(line))).join('\n');
}

/** Pieces that are drawn again on the same place. */
function once(line: Piece[]): Piece[] {
  const kept: Piece[] = [];
  for (const piece of line) {
    const again = piece.str.trim() !== '' && !ONLY_MARKS.test(piece.str) && kept.some(other => other.str === piece.str && Math.abs(other.x - piece.x) <= Math.max(0.6, piece.size * 0.06) && Math.abs(other.width - piece.width) < 0.6);
    const blank = piece.str.trim() === '' && kept.some(other => other.str === piece.str && Math.abs(other.x - piece.x) < 0.05 && piece.width > 0);
    if (!again && !blank) kept.push(piece);
  }
  return kept;
}

function lineText(line: Piece[]): string {
  const drawn = line.map(piece => piece.str).join('');
  const rtl = isRtlLine(drawn);
  const ordered = rtl && line.length > 1 ? rtlReadingOrder(line) : line;
  let text = '';
  let before: Piece | null = null;
  for (const piece of ordered) {
    if (before && !ONLY_MARKS.test(piece.str) && !/\s$/u.test(text) && !/^\s/u.test(piece.str)) {
      const gap = Math.max(before.x, piece.x) - Math.min(before.x + before.width, piece.x + piece.width);
      if (gap > Math.min(before.size, piece.size) * (rtl ? 0.17 : 0.25)) text += ' ';
    }
    text += piece.str;
    if (!ONLY_MARKS.test(piece.str) && piece.str) before = piece;
  }
  return text;
}

/**
 * Whether Arabic text was read with its letters backwards: «ال» at the end of words as «لا» far more often than at
 * their start. Counted over a whole book, where it cannot be mistaken.
 */
export function isArabicBackwards(pages: readonly string[]): boolean {
  let right = 0, wrong = 0;
  for (const page of pages) {
    const text = plainLetters(page);
    right += text.match(/(?<!\p{L})[وفبك]?ال\p{L}{2}/gu)?.length ?? 0;
    wrong += text.match(/\p{L}{2}لا[وفبك]?(?![\p{L}\p{M}])/gu)?.length ?? 0;
    if (right + wrong > 4000) break;
  }
  return wrong > 20 && wrong > right * 3;
}

/** Whether a page's text can be read at all: some fonts name their letters by numbers that mean nothing. */
export function isReadableText(text: string): boolean {
  const letters = text.match(/\p{L}/gu)?.length ?? 0;
  const strange = text.match(/[\u0000-\u0008\u000e-\u001f-�]/gu)?.length ?? 0;
  return letters > 0 && strange < letters * 0.5;
}
