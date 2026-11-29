// Many PDFs give an Arabic line as small pieces in the order they are drawn, left to right, so joining
// them gives the words of the line backwards. Each piece is itself in reading order.

export interface PlacedText { str: string; x: number; width: number }

const ARABIC_LETTERS = /[ؠ-يٮ-ۓݐ-ݿࢠ-ࣉﭐ-﷿ﹰ-ﻼ]/gu;
const LATIN_LETTERS = /[A-Za-zÀ-ɏ]/gu;
const NUMBER_OR_LATIN = /[A-Za-z0-9À-ɏ٠-٩۰-۹]/u;
const ONLY_MARKS = /^\p{M}+$/u;

/** A line is read right to left when it has more Arabic letters than Latin ones. */
export function isRtlLine(text: string): boolean {
  return (text.match(ARABIC_LETTERS)?.length ?? 0) > (text.match(LATIN_LETTERS)?.length ?? 0);
}

/** The pieces of one right-to-left line, in reading order. Numbers and Latin words keep their own direction. */
export function rtlReadingOrder<T extends PlacedText>(pieces: T[]): T[] {
  const marks = pieces.filter(piece => ONLY_MARKS.test(piece.str));
  const rest = pieces.filter(piece => !ONLY_MARKS.test(piece.str)).map((piece, at) => ({ piece, at }));
  // By the right edge; pieces at one place (a zero-width space, for instance) keep their order.
  rest.sort((a, b) => b.piece.x + b.piece.width - a.piece.x - a.piece.width || a.at - b.at);
  const ordered: T[] = [];
  for (let i = 0; i < rest.length;) {
    if (!leftToRight(rest[i].piece.str)) { ordered.push(rest[i++].piece); continue; }
    let end = i + 1;
    for (let next = end; next < rest.length && !ARABIC_LETTER.test(rest[next].piece.str); next++) if (leftToRight(rest[next].piece.str)) end = next + 1;
    for (let k = end - 1; k >= i; k--) ordered.push(rest[k].piece);
    i = end;
  }
  // A mark drawn on its own follows the piece it stands over.
  for (const mark of marks) {
    const centre = mark.x + mark.width / 2;
    const base = ordered.findIndex(piece => piece.str.trim() && piece.x <= centre && centre <= piece.x + piece.width);
    ordered.splice(base < 0 ? ordered.length : base + 1, 0, mark);
  }
  return ordered;
}

const ARABIC_LETTER = new RegExp(ARABIC_LETTERS.source, 'u');
function leftToRight(text: string): boolean {
  return NUMBER_OR_LATIN.test(text) && !ARABIC_LETTER.test(text);
}

/** The text of one line of PDF text items. */
export function pdfLineText(pieces: PlacedText[]): string {
  const drawn = pieces.map(piece => piece.str).join('');
  if (pieces.length < 2 || !isRtlLine(drawn)) return drawn;
  return rtlReadingOrder(pieces).map(piece => piece.str).join('');
}
