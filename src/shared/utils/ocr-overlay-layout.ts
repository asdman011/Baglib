import type { OcrPageResult, OcrWord } from '../types/ocr';

const RTL_CHAR_RE = /[\u0590-\u05FF\u0600-\u06FF\u0750-\u077F\u08A0-\u08FF\uFB50-\uFDFF\uFE70-\uFEFF]/;
const LATIN_CHAR_RE = /[A-Za-z]/;

export function isRtlOcrText(text: string): boolean {
  return RTL_CHAR_RE.test(text);
}

export interface OcrPositionedWord {
  word: OcrWord;
  originalIndex: number;
  lineIndex: number;
  isRtl: boolean;
  leftPct: number;
  topPct: number;
  widthPct: number;
  heightPct: number;
  boxWidthPx: number;
  boxHeightPx: number;
  fontSizePx: number;
  scaleX: number;
}

export interface OcrOverlayLayoutOptions {
  displayWidth?: number;
  displayHeight?: number;
  defaultDirection?: 'rtl' | 'ltr';
  measureTextWidth?: (text: string, fontSizePx: number) => number;
}

interface RawWordEntry {
  word: OcrWord;
  originalIndex: number;
  lineHint?: number;
  lineY?: number;
}

function clamp(val: number, min: number, max: number): number {
  return Math.max(min, Math.min(max, val));
}

function sortLineWords(words: RawWordEntry[], defaultDirection: 'rtl' | 'ltr'): { entries: RawWordEntry[]; isRtl: boolean } {
  const joined = words.map(w => w.word.text).join(' ');
  const hasRtl = isRtlOcrText(joined);
  const hasLatin = LATIN_CHAR_RE.test(joined);
  const isRtl = hasRtl || (!hasLatin && defaultDirection === 'rtl');

  const sorted = words.slice().sort((a, b) => {
    if (isRtl) {
      // Right-to-left reading order: higher right/x edge comes first in DOM
      return (b.word.bbox.x + b.word.bbox.width) - (a.word.bbox.x + a.word.bbox.width) || b.word.bbox.x - a.word.bbox.x;
    }
    return a.word.bbox.x - b.word.bbox.x;
  });

  return { entries: sorted, isRtl };
}

/**
 * Computes positioned, reading-ordered word spans for an OCR'd PDF page.
 * - Lines are ordered top-to-bottom.
 * - Within each line, RTL (Arabic/Hebrew) words are ordered right-to-left and LTR words left-to-right,
 *   so browser drag-selection (`window.getSelection()`) follows natural reading order.
 * - Font size and horizontal `scaleX` are matched to each word's bounding box in rendered CSS pixels.
 */
export function layoutOcrOverlayWords(
  pageResult: OcrPageResult | null,
  options: OcrOverlayLayoutOptions = {},
): OcrPositionedWord[] {
  if (!pageResult) return [];

  const pageWidth = pageResult.width > 0 ? pageResult.width : 800;
  const pageHeight = pageResult.height > 0 ? pageResult.height : 1100;
  const displayWidth = options.displayWidth && options.displayWidth > 0 ? options.displayWidth : pageWidth;
  const displayHeight = options.displayHeight && options.displayHeight > 0 ? options.displayHeight : pageHeight;
  const defaultDirection = options.defaultDirection ?? 'rtl';

  const lineGroups: Array<{ y: number; words: RawWordEntry[] }> = [];

  if (pageResult.lines && pageResult.lines.length > 0) {
    let flatIndex = 0;
    const wordsIndexMap = new Map<OcrWord, number>();
    if (pageResult.words && pageResult.words.length > 0) {
      pageResult.words.forEach((w, idx) => wordsIndexMap.set(w, idx));
    }

    for (let li = 0; li < pageResult.lines.length; li++) {
      const line = pageResult.lines[li];
      const entries: RawWordEntry[] = [];
      if (line.words && line.words.length > 0) {
        for (const w of line.words) {
          if (!w.text || !w.text.trim()) {
            flatIndex++;
            continue;
          }
          const idx = wordsIndexMap.get(w) ?? flatIndex;
          flatIndex++;
          entries.push({ word: w, originalIndex: idx, lineHint: li, lineY: line.bbox?.y ?? w.bbox.y });
        }
      } else if (line.text && line.text.trim()) {
        entries.push({
          word: { text: line.text, bbox: line.bbox },
          originalIndex: flatIndex++,
          lineHint: li,
          lineY: line.bbox?.y ?? 0,
        });
      }
      if (entries.length > 0) {
        const minY = Math.min(...entries.map(e => e.word.bbox.y));
        lineGroups.push({ y: line.bbox?.y ?? minY, words: entries });
      }
    }
    lineGroups.sort((a, b) => a.y - b.y);
  } else if (pageResult.words && pageResult.words.length > 0) {
    const raw: RawWordEntry[] = [];
    pageResult.words.forEach((w, idx) => {
      if (w.text && w.text.trim()) raw.push({ word: w, originalIndex: idx });
    });
    if (raw.length === 0) return [];

    raw.sort((a, b) => a.word.bbox.y - b.word.bbox.y);
    let currentGroup: RawWordEntry[] = [raw[0]];
    let currentY = raw[0].word.bbox.y;
    let currentH = raw[0].word.bbox.height || 20;

    for (let i = 1; i < raw.length; i++) {
      const item = raw[i];
      const tolerance = Math.max(8, Math.min(currentH, item.word.bbox.height || currentH) * 0.55);
      if (Math.abs(item.word.bbox.y - currentY) <= tolerance) {
        currentGroup.push(item);
      } else {
        lineGroups.push({ y: currentY, words: currentGroup });
        currentGroup = [item];
        currentY = item.word.bbox.y;
        currentH = item.word.bbox.height || 20;
      }
    }
    if (currentGroup.length > 0) {
      lineGroups.push({ y: currentY, words: currentGroup });
    }
  } else {
    return [];
  }

  const positioned: OcrPositionedWord[] = [];
  for (let lineIdx = 0; lineIdx < lineGroups.length; lineIdx++) {
    const { entries, isRtl } = sortLineWords(lineGroups[lineIdx].words, defaultDirection);
    for (const entry of entries) {
      const { bbox, text } = entry.word;
      const leftPct = clamp((bbox.x / pageWidth) * 100, 0, 100);
      const topPct = clamp((bbox.y / pageHeight) * 100, 0, 100);
      const widthPct = clamp((bbox.width / pageWidth) * 100, 0, 100 - leftPct);
      const heightPct = clamp((bbox.height / pageHeight) * 100, 0, 100 - topPct);

      const boxWidthPx = Math.max(1, (widthPct / 100) * displayWidth);
      const boxHeightPx = Math.max(4, (heightPct / 100) * displayHeight);
      const fontSizePx = Math.max(4, boxHeightPx * 0.85);

      let scaleX = 1;
      if (options.measureTextWidth) {
        const measured = options.measureTextWidth(text, fontSizePx);
        if (measured > 0 && Number.isFinite(measured)) {
          scaleX = clamp(boxWidthPx / measured, 0.25, 4);
        }
      }

      positioned.push({
        word: entry.word,
        originalIndex: entry.originalIndex,
        lineIndex: lineIdx,
        isRtl,
        leftPct,
        topPct,
        widthPct,
        heightPct,
        boxWidthPx,
        boxHeightPx,
        fontSizePx,
        scaleX,
      });
    }
  }

  return positioned;
}

export function ocrPageScopeKey(sourceId?: string | null, bookId?: string | null): string | null {
  if (sourceId) return sourceId;
  if (bookId) return `book:${bookId}`;
  return null;
}

export function ocrPageStorageKey(scopeKey: string, pageNumber: number): string {
  return `ocrPage:${scopeKey}:p${pageNumber}`;
}

export function ocrPageIndexKey(scopeKey: string): string {
  return `ocrPageIndex:${scopeKey}`;
}

export async function savePersistedOcrPage(
  scopeKey: string,
  pageResult: OcrPageResult,
  getSetting: (key: string, defaultVal: unknown) => Promise<unknown>,
  setSetting: (key: string, val: unknown) => Promise<void>,
): Promise<void> {
  if (!scopeKey || !pageResult || pageResult.pageNumber < 1) return;
  await setSetting(ocrPageStorageKey(scopeKey, pageResult.pageNumber), pageResult);
  const existing = await getSetting(ocrPageIndexKey(scopeKey), []);
  const pages = Array.isArray(existing) ? existing.filter((n): n is number => typeof n === 'number' && n > 0) : [];
  if (!pages.includes(pageResult.pageNumber)) {
    pages.push(pageResult.pageNumber);
    pages.sort((a, b) => a - b);
    await setSetting(ocrPageIndexKey(scopeKey), pages);
  }
}

export async function loadPersistedOcrPages(
  scopeKey: string,
  getSetting: (key: string, defaultVal: unknown) => Promise<unknown>,
): Promise<Map<number, OcrPageResult>> {
  const map = new Map<number, OcrPageResult>();
  if (!scopeKey) return map;
  const rawIndex = await getSetting(ocrPageIndexKey(scopeKey), []);
  const pages = Array.isArray(rawIndex) ? rawIndex.filter((n): n is number => typeof n === 'number' && n > 0) : [];
  for (const pageNum of pages) {
    const saved = await getSetting(ocrPageStorageKey(scopeKey, pageNum), null);
    if (saved && typeof saved === 'object' && typeof (saved as OcrPageResult).text === 'string') {
      map.set(pageNum, saved as OcrPageResult);
    }
  }
  return map;
}
