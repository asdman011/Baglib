import { isRtlLine, rtlReadingOrder, type PlacedText } from './rtl-line-order';

export interface PdfTextItem { str: string; transform: number[]; width?: number; height?: number }
interface Piece extends PlacedText { y: number; size: number }

const ONLY_MARKS = /^\s*\p{M}+\s*$/u;
const PRESENTATION = /[ﭐ-﷿ﹰ-ﻼ]+/gu;

const JOINED = /[ؠ-يٮ-ۓݐ-ݿࢠ-ࣉﭐ-﷿ﹰ-ﻼ]/u;

const NAME_AFTER_ALEF = /[\u0627\u0671\ufb50\ufb51\ufe8d\ufe8e]\p{M}*\ufdf2/u;

/**
 * Letters named by the shape they are drawn in, as the letters they are. `page` is all the text the words are taken from:
 * where a book draws «ا» and then the sign of the name, its sign has no «ا» of its own, and alone it is «لله» (KEY-885).
 */
export const plainLetters = (text: string, page: string = text): string => (NAME_AFTER_ALEF.test(page) ? text.replace(/(?<![\u0627\u0671\ufb50\ufb51\ufe8d\ufe8e]\p{M}*)\ufdf2/gu, 'لله') : text)
  // The sign of the name «الله» holds its first letter, which many books draw once more before it.
  .replace(/[\u0627\ufe8d](?=\ufdf2)/gu, '')
  // The same when the sign was already taken apart into its letters: «باالله».
  .replace(/(?<=(?<![\p{L}\p{M}])[وف]?[بكت]?)\u0627(?=\u0627\u0644\u0644\u0647(?!\p{L}))/gu, '')
  .replace(PRESENTATION, shapes => shapes.normalize('NFKC'))
  // A sign that means nothing, which some Arabic fonts give for the last letter of «لدى».
  .replace(/(?<=[\u0621-\u064a]\p{M}*)\uffef/gu, 'ى');

/**
 * Whether a piece stands in a line: on the height of one of its letters, or touching one of them and drawn only a little
 * lower or higher. Many Arabic fonts draw the last letter of a word («القارئ», «السطور») so (KEY-884). A raised number of
 * a footnote stands much higher, and what does not touch the line may belong to another.
 */
function standsIn(line: readonly Piece[], piece: Piece): boolean {
  for (let at = line.length - 1; at >= 0; at--) {
    const other = line[at], apart = Math.abs(other.y - piece.y), size = Math.min(other.size, piece.size);
    if (ONLY_MARKS.test(other.str)) continue;
    if (apart <= 0.01) return true;
    if (apart <= size * 0.1 && Math.max(other.x, piece.x) - Math.min(other.x + other.width, piece.x + piece.width) <= size * 0.08) return true;
  }
  return slopesOn(line, piece);
}

/**
 * Whether a piece goes on where the line was left. In Nastaliq and other sloping fonts each letter of a word stands lower
 * than the one before, and the next word begins high again (KEY-908). Such a piece follows the last one without a gap, in
 * the same size, and is not far from the height of some letter of the line.
 */
function slopesOn(line: readonly Piece[], piece: Piece): boolean {
  let last = line.length - 1;
  while (last >= 0 && ONLY_MARKS.test(line[last].str)) last--;
  const before = line[last];
  if (!before || Math.abs(before.size - piece.size) > piece.size * 0.02) return false;
  const letters = (text: string) => JOINED.test(text) || !text.trim();
  if (!letters(piece.str) || !letters(before.str) || !line.some(other => JOINED.test(other.str)) && !JOINED.test(piece.str)) return false;
  // It follows on either side: the reader puts the letters of a line in reading order, right to left.
  const gap = Math.min(Math.abs(piece.x - before.x - before.width), Math.abs(before.x - piece.x - piece.width));
  return gap <= piece.size * 0.35 && line.some(other => Math.abs(other.y - piece.y) <= piece.size * 0.5);
}

/** The lines of a page, each with its pieces in the order they are drawn. */
function drawnLines<T extends Piece>(pieces: Iterable<T>): T[][] {
  const lines: T[][] = [];
  for (const piece of pieces) {
    const mark = ONLY_MARKS.test(piece.str), line = lines.at(-1), begunByMark = !!line && ONLY_MARKS.test(line[0].str);
    if (line && (mark || begunByMark ? Math.abs(line[0].y - piece.y) <= piece.size * 0.45 : standsIn(line, piece))) {
      // A line that began with a mark lies where its first letters lie.
      if (begunByMark && !mark) line.unshift(piece); else line.push(piece);
      continue;
    }
    // A mark may be drawn before or after its line, or between two others of the same line.
    const earlier = mark ? lines.slice(-4).reverse().find(other => Math.abs(other[0].y - piece.y) <= piece.size * 0.45) : lines.slice(-3).reverse().find(other => other !== line && standsIn(other, piece));
    if (earlier) earlier.push(piece); else lines.push([piece]);
  }
  return lines;
}

/**
 * The text of one page from its drawn pieces, line by line. Words drawn twice on the same place (a way to look bold)
 * are taken once, vowel marks drawn a little above or below stay with their line, and words set apart by a gap only
 * get their space.
 */
export function pdfPageText(items: readonly PdfTextItem[]): string {
  const pieces = items.filter(item => item.str).map((item): Piece => ({ str: ONLY_MARKS.test(item.str) ? item.str.trim() : item.str, x: item.transform[4], y: item.transform[5], width: item.width ?? 0, size: Math.hypot(item.transform[2], item.transform[3]) || item.height || 10 }));
  return drawnLines(pieces).map(line => lineText(once(line))).join('\n');
}

/** The words of a page as they are read, from what the page reader gives for it. */
export function pageContentText(content: { items: readonly unknown[] } | null | undefined): string {
  return plainLetters(pdfPageText((content?.items ?? []).filter((item): item is PdfTextItem => typeof (item as PdfTextItem | null)?.str === 'string' && Array.isArray((item as PdfTextItem).transform))));
}

/**
 * The text of a page for Compare two editions (KEY-897): a page with a right-to-left line is read as the library reads it,
 * its Arabic words in reading order; any other page keeps the text it had, so two English books compare as before.
 */
export const editionPageText = (raw: string, content: { items: readonly unknown[] } | null | undefined): string =>
  raw.split('\n').some(isRtlLine) ? pageContentText(content) : raw;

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

const LIGATURE_END = /(?:ffi|ffl|ff|fi|fl|[\ufb00-\ufb04])$/;
const HYPHEN_END = /[A-Za-z]-$/;
const INSIDE_SPLIT_CANDIDATE = /(?:(?:ffi|ffl|ff|fi|fl|[\ufb00-\ufb04]) +[a-z]|[A-Za-z]- +[A-Za-z])/;

/** Typical ASCII space-run length per word gap in a justified run (pdf.js 1.10 emits 2+ spaces for wide Tw). */
function spaceRunUnit(beforeStr: string, pieceStr: string): number {
  const from = (s: string): number[] => [...s.trim().matchAll(/\S( +)\S/g)].map(m => m[1].length);
  const counts = from(pieceStr);
  const sample = counts.length > 0 ? counts : from(beforeStr);
  if (sample.length === 0) return 1;
  sample.sort((a, b) => a - b);
  return sample[Math.floor(sample.length / 2)];
}

/**
 * Joins a left-to-right line while removing dummy spaces that PDF typesetters place after a Latin ligature
 * (ff, fi, fl, ffi, ffl) or a word-attached hyphen by backing up the text cursor (KEY-920):
 * - pdf-parse (old pdf.js 1.10): negative x-overlap with leading spaces that only fill the overlap;
 * - modern pdfjs-dist: tiny-width space-only item between visually touching pieces.
 */
function ltrLineText(line: Piece[]): string {
  const out: string[] = [];
  let text = '';
  let before: Piece | null = null;
  for (let i = 0; i < line.length; i++) {
    const piece = line[i];
    const str = piece.str;

    if (before && str.trim() === '' && piece.width < Math.min(before.size, piece.size) * 0.01) {
      const next = line[i + 1];
      if (next && next.str.trim() !== '' && !ONLY_MARKS.test(next.str)) {
        const minSize = Math.min(before.size, next.size);
        const visualGap = next.x - (before.x + before.width);
        const isLig = LIGATURE_END.test(before.str) && /^[a-z]/.test(next.str);
        const isHyph = HYPHEN_END.test(before.str) && /^[A-Za-z]/.test(next.str);
        if ((isLig || isHyph) && visualGap < minSize * 0.08 && visualGap > -minSize * 0.5) continue;
      }
    }

    let emitted = str;
    let apart = false;
    if (before && !ONLY_MARKS.test(str)) {
      const minSize = Math.min(before.size, piece.size);
      const gap = piece.x - (before.x + before.width);
      const leadMatch = /^( +)(\S)/.exec(str);
      if (leadMatch && piece.x >= before.x && gap < -minSize * 0.15 && gap >= -minSize * 1.2) {
        const isLig = LIGATURE_END.test(before.str) && /^[a-z]/.test(leadMatch[2]);
        const isHyph = HYPHEN_END.test(before.str) && /^[A-Za-z]/.test(leadMatch[2]);
        if (isLig || isHyph) {
          const leadSpaces = leadMatch[1].length;
          // Rounded down: in a stretched line one space is wider than usual, and a space too many is still judged by rejoinSplitWords.
          const overlapSpaces = Math.max(1, Math.floor(-gap / (minSize * 0.25) + 0.1));
          const absorbed = overlapSpaces * spaceRunUnit(before.str, str);
          emitted = leadSpaces <= absorbed ? str.slice(leadSpaces) : str.slice(absorbed);
        }
      }
      if (!/\s$/u.test(text) && !/^\s/u.test(emitted)) {
        const absGap = Math.max(before.x, piece.x) - Math.min(before.x + before.width, piece.x + piece.width);
        apart = absGap > minSize * 0.25;
      }
    }

    text += (apart ? ' ' : '') + emitted;
    out.push((apart ? ' ' : '') + emitted);
    if (!ONLY_MARKS.test(str) && str) before = piece;
  }
  return out.join('');
}

function lineText(line: Piece[]): string {
  const rtl = isRtlLine(line.map(piece => piece.str).join(''));
  if (!rtl) return ltrLineText(line);
  return readLine(line, true).map(({ piece, apart }) => (apart ? ' ' : '') + piece.str).join('');
}

/**
 * Whether raw pdf-parse items on a page may contain a zero-advance backspaced space after a Latin ligature or
 * word-attached hyphen (inside a single piece, or at a negative-overlap piece boundary with leftover space) (KEY-920).
 */
export function hasSplitWordCandidate(items: readonly PdfTextItem[], pageText: string): boolean {
  if (!INSIDE_SPLIT_CANDIDATE.test(pageText)) return false;
  for (let i = 0; i < items.length; i++) {
    const item = items[i];
    if (INSIDE_SPLIT_CANDIDATE.test(item.str)) return true;
    const prev = items[i - 1];
    if (prev && Math.abs(prev.transform[5] - item.transform[5]) < 1) {
      const size = Math.min(
        Math.hypot(prev.transform[2], prev.transform[3]) || prev.height || 10,
        Math.hypot(item.transform[2], item.transform[3]) || item.height || 10,
      );
      const gap = item.transform[4] - (prev.transform[4] + (prev.width ?? 0));
      if (gap < -size * 0.15 && gap >= -size * 1.2 && (LIGATURE_END.test(prev.str) || HYPHEN_END.test(prev.str)) && /^ +\S/.test(item.str)) {
        return true;
      }
    }
  }
  return false;
}

const escapeRegExp = (value: string): string => value.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
const hasWholeLatinWord = (text: string, word: string): boolean =>
  new RegExp(`(?<![A-Za-z])${escapeRegExp(word)}(?![A-Za-z])`).test(text);

/**
 * Rejoins words split inside a single pdf-parse piece after a Latin ligature or same-line hyphen when the
 * position-aware reader (`positionText`) confirms there is no visual gap between the parts (KEY-920).
 */
export function rejoinSplitWords(pageText: string, positionText: string): string {
  let out = pageText.replace(/([A-Za-z]*(?:ffi|ffl|ff|fi|fl))( +)([a-z][A-Za-z]*)/g, (full, left: string, _sp: string, right: string) => {
    const joined = left + right;
    return hasWholeLatinWord(positionText, joined) ? joined : full;
  });
  let prev: string;
  do {
    prev = out;
    out = out.replace(/([A-Za-z]+(?:-[A-Za-z]+)*-)( +)([A-Za-z]+)/g, (full, left: string, _sp: string, right: string) => {
      const joined = left + right;
      return hasWholeLatinWord(positionText, joined) ? joined : full;
    });
  } while (out !== prev);
  return out;
}

/** The pieces of a line as they are read, and which of them stand apart from the piece before by a gap only. */
export function readLine<T extends PlacedText & { size: number }>(line: T[], rtl: boolean): { piece: T; apart: boolean }[] {
  const ordered = rtl && line.length > 1 ? rtlReadingOrder(line) : line;
  let text = '';
  let before: T | null = null;
  return ordered.map(piece => {
    let apart = false;
    if (before && !ONLY_MARKS.test(piece.str) && !/\s$/u.test(text) && !/^\s/u.test(piece.str)) {
      const gap = Math.max(before.x, piece.x) - Math.min(before.x + before.width, piece.x + piece.width);
      apart = gap > Math.min(before.size, piece.size) * (rtl ? 0.17 : 0.25);
    }
    text += (apart ? ' ' : '') + piece.str;
    if (!ONLY_MARKS.test(piece.str) && piece.str) before = piece;
    return { piece, apart };
  });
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

/** Whether a PDF was saved by Chrome, Edge or another Chromium browser, BagLib itself included. */
export const isSavedFromBrowser = (info: unknown): boolean => /\bSkia\/PDF\b/u.test(String((info as { Producer?: unknown } | null)?.Producer ?? ''));

/** Whether a page's text can be read at all: some fonts name their letters by numbers that mean nothing. */
export function isReadableText(text: string): boolean {
  const letters = text.match(/\p{L}/gu)?.length ?? 0;
  const strange = text.match(/[\u0000-\u0008\u000e-\u001f-�]/gu)?.length ?? 0;
  return letters > 0 && strange < letters * 0.5;
}

export interface PdfTextContentItem {
  str?: string;
  dir?: string;
  transform?: number[];
  width?: number;
  height?: number;
  fontName?: string;
  hasEOL?: boolean;
}

interface RichPiece extends Piece {
  item: PdfTextContentItem;
}

const LTR_RUN_RE = /[A-Za-z0-9À-ɏ٠-٩۰-۹]/u;
const ARABIC_RE = /[ؠ-يٮ-ۓݐ-ݿࢠ-ࣉﭐ-﷿ﹰ-ﻼ]/u;
const isLtrPiece = (str: string): boolean => LTR_RUN_RE.test(str) && !ARABIC_RE.test(str);

/** True only for view-only PDFs generated by BagLib's DOCX renderer (`userData/docx-view-cache`). */
export function isDocxViewPdfUrl(url: string | null | undefined): boolean {
  if (!url) return false;
  let decoded = url;
  try {
    decoded = decodeURIComponent(url);
  } catch {
    // keep raw url if malformed percent-encoding
  }
  return /[\\/]docx-view-cache[\\/]/i.test(decoded);
}

/**
 * The pieces of a page with those of each Arabic line in reading order, right to left; nothing else about them changes
 * (KEY-907). The browser selects what lies between two places in this order: with a line kept as it is drawn, left to right, a
 * choice that goes on to the next line took the wrong half of both.
 */
export function inReadingOrder<TContent extends { items: readonly unknown[] }>(content: TContent): TContent {
  const pieces = content.items.flatMap((raw): RichPiece[] => {
    const item = raw as PdfTextContentItem | null;
    if (typeof item?.str !== 'string' || !item.str || !item.transform) return [];
    return [{ str: ONLY_MARKS.test(item.str) ? item.str.trim() : item.str, x: item.transform[4], y: item.transform[5], width: item.width ?? 0, size: Math.hypot(item.transform[2], item.transform[3]) || item.height || 10, item }];
  });
  if (!pieces.some(piece => JOINED.test(piece.str))) return content;
  const lines = drawnLines(pieces).map(line => ({ line, rtl: isRtlLine(line.map(piece => piece.str).join('')) }));
  if (!lines.some(({ rtl }) => rtl)) return content;
  const items = lines.flatMap(({ line, rtl }) => (rtl ? rtlReadingOrder(line) : line).map(({ item }, at) => ({ ...item, hasEOL: at === line.length - 1 })));
  return { ...content, items } as TContent;
}

/**
 * Normalizes the pdf.js TextContent of a Chromium `printToPDF` DOCX view PDF (KEY-699):
 * - Converts Arabic presentation forms (U+FB50-U+FEFF) to plain Unicode letters via `plainLetters`.
 * - Reorders RTL lines from visual left-to-right glyph order into logical reading order via `rtlReadingOrder`.
 * - Merges contiguous same-direction glyph pieces into logical word spans with accurate bounding boxes so
 *   in-page search, selection/copy, word lookup, and read-aloud all work cleanly on Arabic DOCX files.
 * English / LTR lines keep their original items and geometry untouched.
 */
export function normalizeDocxPdfTextContent<
  TContent extends { items: readonly unknown[] },
>(content: TContent): TContent {
  if (!content?.items?.length) return content;

  const pieces: RichPiece[] = [];
  for (const rawItem of content.items) {
    const item = rawItem as PdfTextContentItem | null | undefined;
    if (!item || typeof item.str !== 'string' || !item.str || !Array.isArray(item.transform) || item.transform.length < 6) {
      continue;
    }
    pieces.push({
      str: ONLY_MARKS.test(item.str) ? item.str.trim() : item.str,
      x: item.transform[4],
      y: item.transform[5],
      width: item.width ?? 0,
      size: Math.hypot(item.transform[2], item.transform[3]) || item.height || 10,
      item,
    });
  }
  const lines = drawnLines(pieces);
  const page = lines.map(lineText).join('\n');

  const out: PdfTextContentItem[] = [];

  for (const rawLine of lines) {
    const drawn = rawLine.map(p => p.str).join('');
    if (!isRtlLine(drawn)) {
      for (const piece of rawLine) {
        const normalized = plainLetters(piece.item.str ?? '', page);
        out.push(normalized === piece.item.str ? piece.item : { ...piece.item, str: normalized });
      }
      continue;
    }

    const deduped = once(rawLine) as RichPiece[];
    const ordered = deduped.length > 1 ? rtlReadingOrder(deduped) : deduped;

    interface ActiveRun {
      str: string;
      minX: number;
      maxX: number;
      y: number;
      height: number;
      isLtr: boolean;
      template: PdfTextContentItem;
      lastBase: RichPiece;
    }

    let run: ActiveRun | null = null;
    const lineOut: PdfTextContentItem[] = [];

    const flushRun = () => {
      if (!run) return;
      const baseTransform = run.template.transform ?? [1, 0, 0, 1, run.minX, run.y];
      lineOut.push({
        ...run.template,
        str: run.str,
        dir: run.isLtr ? 'ltr' : 'rtl',
        transform: [baseTransform[0], baseTransform[1], baseTransform[2], baseTransform[3], run.minX, run.y],
        width: Math.max(0, run.maxX - run.minX),
        height: run.height,
        hasEOL: false,
      });
      run = null;
    };

    const emitSpace = (template: PdfTextContentItem, x: number, y: number, width: number) => {
      if (lineOut.length === 0) return;
      const prev = lineOut[lineOut.length - 1];
      if (prev.str === ' ') return;
      const baseTransform = template.transform ?? [1, 0, 0, 1, x, y];
      lineOut.push({
        ...template,
        str: ' ',
        dir: 'rtl',
        transform: [baseTransform[0], baseTransform[1], baseTransform[2], baseTransform[3], x, y],
        width: Math.max(0, width),
        height: 0,
        hasEOL: false,
      });
    };

    for (const piece of ordered) {
      const normalized = plainLetters(piece.str, page);
      if (!normalized) continue;

      if (normalized.trim() === '') {
        flushRun();
        emitSpace(piece.item, piece.x, piece.y, piece.width);
        continue;
      }

      if (ONLY_MARKS.test(normalized)) {
        if (run) {
          run.str += normalized;
        } else {
          run = {
            str: normalized,
            minX: piece.x,
            maxX: piece.x + piece.width,
            y: piece.y,
            height: piece.item.height ?? piece.size,
            isLtr: false,
            template: piece.item,
            lastBase: piece,
          };
        }
        continue;
      }

      const pieceIsLtr = isLtrPiece(normalized);
      if (run) {
        const prev = run.lastBase;
        const gap = Math.max(prev.x, piece.x) - Math.min(prev.x + prev.width, piece.x + piece.width);
        const dirChanged = run.isLtr !== pieceIsLtr;
        const hasWordGap = gap > Math.min(prev.size, piece.size) * 0.17;
        if (dirChanged || hasWordGap) {
          const spaceX = Math.min(prev.x + prev.width, piece.x + piece.width);
          const spaceY = run.y;
          const spaceTemplate = run.template;
          flushRun();
          if (hasWordGap) {
            emitSpace(spaceTemplate, spaceX, spaceY, Math.max(1, gap));
          }
        }
      }

      if (!run) {
        run = {
          str: normalized,
          minX: piece.x,
          maxX: piece.x + piece.width,
          y: piece.y,
          height: piece.item.height ?? piece.size,
          isLtr: pieceIsLtr,
          template: piece.item,
          lastBase: piece,
        };
      } else {
        run.str += normalized;
        run.minX = Math.min(run.minX, piece.x);
        run.maxX = Math.max(run.maxX, piece.x + piece.width);
        run.height = Math.max(run.height, piece.item.height ?? piece.size);
        run.lastBase = piece;
      }
    }

    flushRun();
    if (lineOut.length > 0) {
      lineOut[lineOut.length - 1] = { ...lineOut[lineOut.length - 1], hasEOL: true };
      out.push(...lineOut);
    }
  }

  return { ...content, items: out } as TContent;
}
