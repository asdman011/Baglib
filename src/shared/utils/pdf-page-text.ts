import { isRtlLine, rtlReadingOrder, type PlacedText } from './rtl-line-order';

export interface PdfTextItem { str: string; transform: number[]; width?: number; height?: number }
interface Piece extends PlacedText { y: number; size: number }

const ONLY_MARKS = /^\s*\p{M}+\s*$/u;
const PRESENTATION = /[ﭐ-﷿ﹰ-ﻼ]+/gu;

/** Letters named by the shape they are drawn in, as the letters they are. */
export const plainLetters = (text: string): string => text
  // The sign of the name «الله» holds its first letter, which many books draw once more before it.
  .replace(/[\u0627\ufe8d](?=\ufdf2)/gu, '')
  .replace(PRESENTATION, shapes => shapes.normalize('NFKC'))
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
  const rtl = isRtlLine(line.map(piece => piece.str).join(''));
  return readLine(line, rtl).map(({ piece, apart }) => (apart ? ' ' : '') + piece.str).join('');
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

const PLAIN_RUN = /(?<![\u0621-\u064a])(?:[\u0621-\u064a]{2}|[\u0621-\u064a]{3})(?![\u0621-\u064a])/gu;
/**
 * In a line whose letters are named by their shape, two or three plain letters together are one drawn sign («سم»), which
 * pdf.js takes apart and then turns round with the rest of the line («مس»). They are put back.
 */
export function ligaturesInOrder(text: string, line: string): string {
  const shaped = line.match(/[\ufb50-\ufdff\ufe70-\ufefc]/gu)?.length ?? 0, plain = line.match(/[\u0621-\u064a]/gu)?.length ?? 0;
  return shaped > plain ? text.replace(PLAIN_RUN, run => [...run].reverse().join('')) : text;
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

  const lines: RichPiece[][] = [];
  for (const rawItem of content.items) {
    const item = rawItem as PdfTextContentItem | null | undefined;
    if (!item || typeof item.str !== 'string' || !item.str || !Array.isArray(item.transform) || item.transform.length < 6) {
      continue;
    }
    const mark = ONLY_MARKS.test(item.str);
    const piece: RichPiece = {
      str: mark ? item.str.trim() : item.str,
      x: item.transform[4],
      y: item.transform[5],
      width: item.width ?? 0,
      size: Math.hypot(item.transform[2], item.transform[3]) || item.height || 10,
      item,
    };
    const line = lines.at(-1);
    if (line && Math.abs(line[0].y - piece.y) <= (mark || ONLY_MARKS.test(line[0].str) ? piece.size * 0.45 : 0.01)) {
      if (ONLY_MARKS.test(line[0].str) && !mark) line.unshift(piece);
      else line.push(piece);
      continue;
    }
    const earlier = mark
      ? lines.slice(-4).reverse().find(other => Math.abs(other[0].y - piece.y) <= piece.size * 0.45)
      : lines.slice(-3).reverse().find(other => other !== line && Math.abs(other[0].y - piece.y) <= 0.01);
    if (earlier) earlier.push(piece);
    else lines.push([piece]);
  }

  const out: PdfTextContentItem[] = [];

  for (const rawLine of lines) {
    const drawn = rawLine.map(p => p.str).join('');
    if (!isRtlLine(drawn)) {
      for (const piece of rawLine) {
        const normalized = plainLetters(piece.item.str ?? '');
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
      const normalized = plainLetters(piece.str);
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
