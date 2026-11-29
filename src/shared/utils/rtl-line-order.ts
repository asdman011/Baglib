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

const BRACKET_GROUPS = ['()[]{}', '«»'] as const;

/**
 * Some PDFs name a bracket by the shape that is drawn, which in right-to-left text is the other one: «)نص(» for «(نص)».
 * The whole document decides, by brackets whose side is certain: round a number, or at the edge of a line. Few or
 * mixed signs change nothing.
 */
export function unmirrorBrackets(pages: readonly string[]): string[] {
  let result = [...pages];
  for (const group of BRACKET_GROUPS) {
    const open = [...group].filter((_, at) => at % 2 === 0).map(escaped).join('');
    const close = [...group].filter((_, at) => at % 2 === 1).map(escaped).join('');
    const signs = (first: string, last: string) => [
      new RegExp(`[${first}]\\s?[0-9٠-٩۰-۹]{1,4}\\s?[${last}]`, 'gu'),
      new RegExp(`^\\s*[${first}](?=\\S)`, 'gu'),
      new RegExp(`\\S[${last}]\\s*[.،,؛:]?\\s*$`, 'gu'),
    ];
    const right = signs(open, close), wrong = signs(close, open);
    let proper = 0, mirrored = 0;
    const count = (line: string, patterns: RegExp[]) => patterns.reduce((sum, pattern) => sum + (line.match(pattern)?.length ?? 0), 0);
    for (const page of result) for (const line of page.split('\n')) {
      if (!isRtlLine(line)) continue;
      proper += count(line, right);
      mirrored += count(line, wrong);
    }
    if (mirrored < 5 || mirrored < proper * 4) continue;
    const swap = (line: string) => line.replace(new RegExp(`[${open}${close}]`, 'gu'), sign => group[group.indexOf(sign) ^ 1]);
    result = result.map(page => page.split('\n').map(line => isRtlLine(line) || !LETTER.test(line) ? swap(line) : line).join('\n'));
  }
  return result;
}
const escaped = (sign: string) => '()[]{}'.includes(sign) ? `\\${sign}` : sign;
const LETTER = /\p{L}/u;

/** The text of one line of PDF text items. */
export function pdfLineText(pieces: PlacedText[]): string {
  const drawn = pieces.map(piece => piece.str).join('');
  if (pieces.length < 2 || !isRtlLine(drawn)) return drawn;
  return rtlReadingOrder(pieces).map(piece => piece.str).join('');
}
