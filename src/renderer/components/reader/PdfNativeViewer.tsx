'use client';
import { errorMessage } from '../../../shared/errors';
import { PdfMarkupLayer, usePdfMarkupContext } from './PdfMarkupLayer';
import { OcrTextOverlay } from './OcrTextOverlay';
import type { OcrPageResult, OcrWord } from '../../../shared/types/ocr';
import { MARK_HEX, WORD_OPACITY, textStyleOf, thickRects, wordInk } from '../../../shared/pdf-markup';
import { embeddedIdOfLocation, type PdfEmbeddedMark } from '../../../shared/pdf-owned-annotations';
import { locationColor } from '../../../shared/reader-comments';
import type { PdfViewPreview } from '../../../shared/types/pdf-editor';


import React, { useEffect, useLayoutEffect, useRef, useState, useCallback, useMemo } from 'react';
import { sentenceBeside } from '../../utils/sentence-beside';
import { pdfPassage } from '../../utils/pdf-passage';
import * as pdfjsLib from 'pdfjs-dist';
import { Loader2, AlertCircle } from 'lucide-react';
import { BookFileMissingScreen, BookLoadErrorScreen, extractLocalPathFromAssetUrl, isMissingPdfError } from './BookFileMissingScreen';
import { PdfPasswordPrompt } from './PdfPasswordPrompt';
import {
  clearPdfPassword,
  createPdfPasswordHolderId,
  getPdfPassword,
  getPdfPasswordError,
  releasePdfPassword,
  retainPdfPassword,
  setPdfPassword,
} from '../../../shared/pdf-password';
import type { ReaderTheme, TOCItem } from '../../libs/reader/types';
import type { KnowledgeItemDTO } from '../../../shared/types/knowledge';
import { getPdfThemeFilter } from '../../libs/reader/typography';
import { readerAssetUrl } from '../../../shared/utils/reader-asset-url';
import { inReadingOrder } from '../../../shared/utils/pdf-page-text';
import { nearbyPdfPages } from '../../../shared/pdf-visible-pages';
import { PdfBitmapCache } from '../../../shared/pdf-bitmap-cache';
import { waitForReaderIdle } from '../../../shared/reader-idle';
import { PdfCanvasPool } from '../../../shared/pdf-canvas-pool';
import { idlePdfTextStream } from '../../../shared/pdf-text-stream';
import { attachTextLayerSelection, mergeNormalizedRects, selectionBlocks } from '../../libs/reader/pdf-text-selection';
import { useThemeLanguage } from '../context/WorkspaceContext';
import { PdfPictureLayer, type PictureMenu } from './PdfPictureLayer';
import { PdfModestyLayer } from './PdfModestyLayer';
import { PdfPageDetail } from './PdfPageDetail';
import { PdfCommentIcons } from './PdfCommentIcons';
import { fitScale, pageRasterScale } from '../../libs/reader/pdf-zoom';
import { usePdfViewSource } from '../../hooks/usePdfViewSource';
import { useAddonEnabled } from '../features/useAddons';
import { waitForPdfPreview } from '../../libs/reader/pdf-preview-work';
import { PdfViewDocument, type PdfOutlineEntry } from '../../libs/reader/pdf-view-document';

const pageBitmapCaches = new WeakMap<PdfViewDocument, PdfBitmapCache<ImageBitmap>>();
const pageCanvasPools = new WeakMap<PdfViewDocument, PdfCanvasPool<HTMLCanvasElement>>();
const EMPTY_HIGHLIGHTS: KnowledgeItemDTO[] = [];

function canvasPool(doc: PdfViewDocument): PdfCanvasPool<HTMLCanvasElement> {
  let pool = pageCanvasPools.get(doc);
  if (!pool) { pool = new PdfCanvasPool(() => document.createElement('canvas')); pageCanvasPools.set(doc, pool); }
  return pool;
}

/** Closes a document and frees what was drawn from it. Closing it twice is harmless. */
function closeDocument(doc: PdfViewDocument | null): void {
  if (!doc) return;
  pageBitmapCaches.get(doc)?.dispose();
  pageBitmapCaches.delete(doc);
  pageCanvasPools.get(doc)?.dispose();
  pageCanvasPools.delete(doc);
  void doc.destroy();
}

function bitmapCache(doc: PdfViewDocument): PdfBitmapCache<ImageBitmap> {
  let cache = pageBitmapCaches.get(doc);
  if (!cache) { cache = new PdfBitmapCache<ImageBitmap>(14, 72 * 1024 * 1024); pageBitmapCaches.set(doc, cache); }
  return cache;
}

/** KEY-650: page sizes already read, so a page turned to is fitted in the render that shows it. */
const pageSizeMaps = new WeakMap<PdfViewDocument, Map<number, { width: number; height: number }>>();
function pageSizes(doc: PdfViewDocument): Map<number, { width: number; height: number }> {
  let sizes = pageSizeMaps.get(doc);
  if (!sizes) { sizes = new Map(); pageSizeMaps.set(doc, sizes); }
  return sizes;
}
function rememberPageSize(doc: PdfViewDocument, page: number, info: { width: number; height: number }): void {
  const sizes = pageSizes(doc), known = sizes.get(page);
  if (!known || known.width !== info.width || known.height !== info.height) sizes.set(page, { width: info.width, height: info.height });
}
/** The name a drawn page is kept under; the prepared next page uses the same one, so it is found. */
function pageBitmapKey(page: number, drawScale: number, dpr: number, hiddenIds = ''): string {
  return `${page}@${drawScale}@${dpr}@${hiddenIds}`;
}

/** Encodes a painted page into the small image shown instantly the next time this book opens here. */
async function encodePreview(bitmap: ImageBitmap, width: number, height: number, pages: number): Promise<PdfViewPreview | null> {
  if (typeof OffscreenCanvas === 'undefined') return null;
  const ratio = Math.min(1, 900 / bitmap.width);
  const canvas = new OffscreenCanvas(Math.round(bitmap.width * ratio), Math.round(bitmap.height * ratio));
  canvas.getContext('2d')?.drawImage(bitmap, 0, 0, canvas.width, canvas.height);
  const blob = await canvas.convertToBlob({ type: 'image/webp', quality: 0.72 });
  return new Promise(resolve => {
    const reader = new FileReader();
    reader.onload = () => resolve({ image: String(reader.result), width, height, pages });
    reader.onerror = () => resolve(null);
    reader.readAsDataURL(blob);
  });
}

export interface NormalizedRect {
  x: number;      // 0 to 100 percentage
  y: number;      // 0 to 100 percentage
  width: number;  // 0 to 100 percentage
  height: number; // 0 to 100 percentage
}

export interface PdfSelectionInfo {
  pageNumber: number;
  text: string;
  /** The sentence on both sides of the words. */
  around?: { before: string; after: string };
  rects: NormalizedRect[];
  boundingRect: {
    top: number;
    bottom: number;
    left: number;
    right: number;
  };
}

interface PdfNativeViewerProps {
  fileUrl: string;
  useViewCache?: boolean;
  currentPage: number;
  totalPages: number;
  onPageChange: (page: number) => void;
  onTotalPagesLoaded?: (total: number) => void;
  onOutlineLoaded?: (outline: TOCItem[]) => void;
  onPdfDocLoaded?: (doc: PdfViewDocument) => void;
  viewMode?: 'single' | 'two-column' | 'scrolled';
  theme?: ReaderTheme;
  tintPages?: boolean;
  fitMode?: 'page' | 'width';
  zoom?: number; // scale multiplier e.g. 1.0, 1.25
  autoCropMargins?: boolean;
  direction?: 'rtl' | 'ltr';
  highlights?: KnowledgeItemDTO[];
  cardMarkIds?: ReadonlySet<string>;
  activeSelectionInfo?: PdfSelectionInfo | null;
  /** KEY-508: the menu of a picture; without it pictures are not selectable. */
  onPictureMenu?: PictureMenu;
  onSelectionChange?: (selection: PdfSelectionInfo | null) => void;
  onHighlightClick?: (highlight: KnowledgeItemDTO, e: React.MouseEvent) => void;
  contentContainerRef?: React.RefObject<HTMLDivElement | null>;
  ocrPages?: Map<number, OcrPageResult>;
  ocrShowDebug?: boolean;
  activeOcrWordIndex?: number | null;
  onOcrWordClick?: (pageNumber: number, word: OcrWord, index: number) => void;
  bookTitle?: string;
  workId?: string;
  onFileMissing?: () => void;
  onRelinked?: (newFilePath: string) => void | Promise<void>;
  onRemoveFromLibrary?: () => void | Promise<void>;
  onBackToLibrary?: () => void;
  /** Shared holder ID for the in-memory PDF password store (KEY-898). */
  passwordHolderId?: string;
  onPasswordRequired?: () => void;
  onPasswordUnlocked?: () => void;
}

// Semantic colors mapping
export const HIGHLIGHT_COLOR_HEX: Record<string, string> = {
  ...MARK_HEX,
  yellow: MARK_HEX.amber,
  green: MARK_HEX.emerald,
  red: MARK_HEX.rose,
  blue: MARK_HEX.sky,
  purple: MARK_HEX.violet,
};

// KEY-335: line merging and the endOfContent cover live in libs/reader/pdf-text-selection.
export { mergeNormalizedRects };

/**
 * Parses highlight location JSON storing { page: number, rects: NormalizedRect[] }
 */
export function parseHighlightLocation(locStr: string): { page: number; rects: NormalizedRect[] } {
  try {
    if (locStr.startsWith('{')) {
      const parsed = JSON.parse(locStr);
      if (parsed.shape && Number.isInteger(parsed.page) && parsed.page > 0) {
        return { page: parsed.page, rects: [] };
      }
      if (parsed.rects && Array.isArray(parsed.rects)) {
        return {
          page: Number(parsed.page) || 1,
          rects: parsed.rects.filter((r: { width: number; height: number }) => r && r.width >= 0.5 && r.height >= 0.5),
        };
      }
    }
  } catch {
    // Fallback
  }
  const pageNum = parseInt(locStr, 10) || 1;
  return { page: pageNum, rects: [] };
}

/** Extracts text inside normalized percentage rectangles from the rendered PDF text layer. */
export function extractTextInRects(container: HTMLElement | null, textLayer: HTMLElement | null, rects: readonly NormalizedRect[]): string {
  if (!container || !textLayer || !rects.length) return '';
  const pageBox = container.getBoundingClientRect();
  if (!pageBox.width || !pageBox.height) return '';
  const parts: string[] = [];
  for (const span of textLayer.querySelectorAll('span')) {
    if (span.classList.contains('endOfContent')) continue;
    const rawText = span.textContent;
    if (!rawText || !rawText.trim()) continue;
    const sb = span.getBoundingClientRect();
    if (!sb.width || !sb.height) continue;
    const sx1 = ((sb.left - pageBox.left) / pageBox.width) * 100;
    const sy1 = ((sb.top - pageBox.top) / pageBox.height) * 100;
    const sx2 = ((sb.right - pageBox.left) / pageBox.width) * 100;
    const sy2 = ((sb.bottom - pageBox.top) / pageBox.height) * 100;
    const spanArea = (sx2 - sx1) * (sy2 - sy1);
    if (spanArea <= 0) continue;
    const cx = (sx1 + sx2) / 2;
    const cy = (sy1 + sy2) / 2;
    const overlaps = rects.some(r => {
      if (cx >= r.x && cx <= r.x + r.width && cy >= r.y && cy <= r.y + r.height) return true;
      const iw = Math.max(0, Math.min(sx2, r.x + r.width) - Math.max(sx1, r.x));
      const ih = Math.max(0, Math.min(sy2, r.y + r.height) - Math.max(sy1, r.y));
      return iw * ih >= spanArea * 0.35;
    });
    if (overlaps) parts.push(rawText.trim());
  }
  return parts.join(' ').replace(/\s+/g, ' ').trim();
}

/**
 * Individual PDF Page Stack Component (Canvas + Highlight Layer + TextLayer)
 */
interface PdfPageItemProps {
  pdfDoc: PdfViewDocument;
  pageNumber: number;
  scale: number;
  theme: ReaderTheme;
  autoCropMargins: boolean;
  pageHighlights: KnowledgeItemDTO[];
  cardMarkIds?: ReadonlySet<string>;
  activeSelectionRects?: NormalizedRect[];
  onHighlightClick?: (highlight: KnowledgeItemDTO, e: React.MouseEvent) => void;
  onPageMeasured?: (pageNum: number, width: number, height: number) => void;
  onPagePainted?: (doc: PdfViewDocument, page: number) => void;
  /** The page's own size when it is known already. */
  naturalSize?: { width: number; height: number };
  onPictureMenu?: PictureMenu;
  direction?: 'rtl' | 'ltr';
  ocrPageResult?: OcrPageResult | null;
  ocrShowDebug?: boolean;
  activeOcrWordIndex?: number | null;
  onOcrWordClick?: (pageNumber: number, word: OcrWord, index: number) => void;
}

const PdfPageItem = React.memo(function PdfPageItem({
  pdfDoc,
  pageNumber,
  scale,
  theme,
  autoCropMargins,
  pageHighlights,
  cardMarkIds,
  activeSelectionRects,
  onHighlightClick,
  onPageMeasured,
  onPagePainted,
  naturalSize,
  onPictureMenu,
  direction = 'ltr',
  ocrPageResult = null,
  ocrShowDebug = false,
  activeOcrWordIndex = null,
  onOcrWordClick,
}: PdfPageItemProps) {
  const containerRef = useRef<HTMLDivElement>(null);
  const canvasHostRef = useRef<HTMLDivElement>(null);
  const textLayerRef = useRef<HTMLDivElement>(null);
  // KEY-650: the spinner shows only when a page is slow to draw; a page that is ready at once is never covered.
  const [isRendering, setIsRendering] = useState(false);
  // The page's own size; what is shown follows the scale at once, so zooming never waits for the drawing.
  const [natural, setNatural] = useState<{ width: number; height: number }>(naturalSize ?? { width: 0, height: 0 });
  const dimensions = { width: Math.round(natural.width * scale), height: Math.round(natural.height * scale) };
  const deep = natural.width > 0 && pageRasterScale(natural.width, natural.height, scale, typeof window !== 'undefined' ? window.devicePixelRatio || 1 : 1) < scale * 0.98;

  const isDarkTheme = ['dark', 'night', 'midnight', 'dusk'].includes(theme);

  // KEY-513: what is drawn stays, stretched to the new size, until the page is drawn again: zooming never shows an empty page.
  // KEY-786: this also holds when the file itself is refreshed (marks are saved into it) while its page is open.
  const shown = useRef<{ pool: PdfCanvasPool<HTMLCanvasElement>; canvas: HTMLCanvasElement } | null>(null);
  const [painted, setPainted] = useState<{ doc: PdfViewDocument; page: number } | null>(null);
  const [renderFailed, setRenderFailed] = useState(false);
  const [retryTick, setRetryTick] = useState(0);
  const [embeddedState, setEmbeddedState] = useState<{ page: number; items: PdfEmbeddedMark[] } | null>(null);
  const [editingFreeText, setEditingFreeText] = useState<{ mark: PdfEmbeddedMark; draft: string; saving: boolean } | null>(null);
  const markupContext = usePdfMarkupContext();
  const { t } = useThemeLanguage();

  useEffect(() => {
    let cancelled = false;
    const timer = setTimeout(() => {
      void pdfDoc.annotations(pageNumber).then(items => {
        if (!cancelled) setEmbeddedState({ page: pageNumber, items });
      });
    }, 60);
    return () => { cancelled = true; clearTimeout(timer); };
  }, [pdfDoc, pageNumber]);

  const visibleEmbeddedMarks = useMemo(() => {
    const raw = embeddedState && embeddedState.page === pageNumber ? embeddedState.items : [];
    if (!raw.length) return [];
    const importedIds = new Set(pageHighlights.map(h => embeddedIdOfLocation(h.location)).filter((id): id is string => Boolean(id)));
    return importedIds.size ? raw.filter(m => !importedIds.has(m.pdfAnnotationId)) : raw;
  }, [embeddedState, pageNumber, pageHighlights]);

  const hiddenPdfAnnotationIds = useMemo(() => {
    const ids: string[] = [];
    for (const h of pageHighlights) {
      if (!h.location.startsWith('{')) continue;
      try {
        const parsed = JSON.parse(h.location) as { replacesPdfAnnotationId?: unknown };
        if (typeof parsed.replacesPdfAnnotationId === 'string' && parsed.replacesPdfAnnotationId) {
          ids.push(parsed.replacesPdfAnnotationId);
        }
      } catch { /* ignore */ }
    }
    return ids.sort();
  }, [pageHighlights]);
  const hiddenIdsKey = hiddenPdfAnnotationIds.join(',');
  // KEY-650: both run before the browser paints, so a page whose picture is ready is drawn in the frame that shows it
  // (no blank frame between two pages). The first clears the last page before the second decides how to draw.
  useLayoutEffect(() => () => {
    const last = shown.current;
    shown.current = null;
    if (last) { last.canvas.remove(); last.pool.release(last.canvas); }
  }, [pageNumber]);

  useLayoutEffect(() => {
    let isCancelled = false;
    const renderingAbort = new AbortController();
    const pool = canvasPool(pdfDoc);
    const canvas = pool.acquire();
    delete canvas.dataset.pdfPaintedAt;
    canvas.dataset.pdfRenderScale = String(scale);
    for (const key of ['pdfPageRequestedAt', 'pdfPageReadyAt', 'pdfRasterStartedAt', 'pdfRasterFinishedAt', 'pdfPreviewPaintedAt']) delete canvas.dataset[key];
    canvas.className = 'pdf-canvas block absolute inset-0 w-full h-full pointer-events-none';
    // A canvas goes on the page only once it holds this page: a reused one still shows the page it drew last (KEY-650).
    // A later drawing takes the place of the last when it is ready.
    const replacing = shown.current !== null;
    let slowTimer: ReturnType<typeof setTimeout> | undefined;
    const show = () => {
      clearTimeout(slowTimer);
      if (shown.current?.canvas === canvas) return;
      const last = shown.current;
      shown.current = { pool, canvas };
      if (canvas.parentElement !== canvasHostRef.current) canvasHostRef.current?.appendChild(canvas);
      if (last) { last.canvas.remove(); last.pool.release(last.canvas); }
    };

    const renderPage = async () => {
      try {
        if (!replacing) slowTimer = setTimeout(() => { if (!isCancelled && shown.current?.canvas !== canvas) setIsRendering(true); }, 250);
        canvas.dataset.pdfPageRequestedAt = String(performance.now());
        const info = await pdfDoc.pageInfo(pageNumber);
        if (isCancelled) return;
        canvas.dataset.pdfPageReadyAt = String(performance.now());

        const dpr = typeof window !== 'undefined' ? window.devicePixelRatio || 1 : 1;
        // Paging fast can unmount the page while its size is still being read.
        const page = containerRef.current;
        if (!page) return;
        page.dataset.pdfWidth = String(info.width);
        page.dataset.pdfHeight = String(info.height);

        setNatural(previous => previous.width === info.width && previous.height === info.height ? previous : { width: info.width, height: info.height });
        const drawScale = pageRasterScale(info.width, info.height, scale, dpr);
        onPageMeasured?.(pageNumber, info.width, info.height);

        // 1. Layer 1: Render Canvas (HiDPI)
        const pixelWidth = Math.floor(info.width * drawScale * dpr), pixelHeight = Math.floor(info.height * drawScale * dpr);
        const cache = bitmapCache(pdfDoc);
        const cacheKey = pageBitmapKey(pageNumber, drawScale, dpr, hiddenIdsKey);
        const cached = cache.get(cacheKey);
        // Several notches of the wheel are drawn once.
        if (replacing && !cached) { await new Promise(resolve => setTimeout(resolve, 60)); if (isCancelled) return; }
        if (canvas.width !== pixelWidth) canvas.width = pixelWidth;
        if (canvas.height !== pixelHeight) canvas.height = pixelHeight;

        const ctx = canvas.getContext('2d');
        if (ctx) {
          ctx.setTransform(1, 0, 0, 1, 0, 0);
          ctx.imageSmoothingQuality = 'high';

          const preview = cached || (replacing ? undefined : cache.preview(`${pageNumber}@`));
          const drawStarted = performance.now();
          if (preview) {
            ctx.drawImage(preview, 0, 0, pixelWidth, pixelHeight);
            canvas.dataset.pdfPreviewPaintedAt = String(performance.now());
            show();
            setIsRendering(false);
          }
          canvas.dataset.pdfPaintSource = cached ? 'cache' : 'raster';
          if (cached) canvas.dataset.pdfCacheDrawMs = String(performance.now() - drawStarted);
          else delete canvas.dataset.pdfCacheDrawMs;
          if (!cached) {
            canvas.dataset.pdfRasterStartedAt = String(performance.now());
            let bitmap = await pdfDoc.render(pageNumber, drawScale, dpr, renderingAbort.signal, undefined, hiddenPdfAnnotationIds).catch(() => null);
            if (!bitmap && !isCancelled) {
              await new Promise((resolve) => setTimeout(resolve, 150));
              if (isCancelled) return;
              bitmap = await pdfDoc.render(pageNumber, drawScale, dpr, renderingAbort.signal, undefined, hiddenPdfAnnotationIds);
            }
            if (isCancelled) { bitmap?.close(); return; }
            if (!bitmap) {
              clearTimeout(slowTimer);
              setRenderFailed(true);
              setIsRendering(false);
              return;
            }
            ctx.drawImage(bitmap, 0, 0, pixelWidth, pixelHeight);
            cache.set(cacheKey, bitmap);
            canvas.dataset.pdfPaintSource = pdfDoc.usesRasterHost ? 'worker' : 'raster';
            canvas.dataset.pdfRasterFinishedAt = String(performance.now());
          }
        }

        if (isCancelled) return;

        show();
        canvas.dataset.pdfPaintedAt = String(performance.now());
        onPagePainted?.(pdfDoc, pageNumber);
        setPainted(previous => previous?.doc === pdfDoc && previous.page === pageNumber ? previous : { doc: pdfDoc, page: pageNumber });
        setRenderFailed(false);
        setIsRendering(false);
      } catch (err: unknown) {
        if (isCancelled) return;
        console.error(`[PdfNativeViewer] Error rendering page ${pageNumber}:`, err);
        clearTimeout(slowTimer);
        setRenderFailed(true);
        setIsRendering(false);
      }
    };

    renderPage();

    return () => {
      isCancelled = true;
      clearTimeout(slowTimer);
      renderingAbort.abort();
      if (shown.current?.canvas === canvas) return;
      canvas.remove();
      pool.release(canvas);
    };
  }, [pdfDoc, pageNumber, scale, retryTick, hiddenIdsKey, onPageMeasured, onPagePainted]);

  // The words are laid once; they follow the scale by `--scale-factor`, so a selection outlives zooming.
  const textScale = useRef(scale);
  useEffect(() => { textScale.current = scale; }, [scale]);
  // KEY-786: words laid from the same file before it was refreshed stay, and with them what is being selected.
  const laidWords = useRef<{ words: string; detach: () => void } | null>(null);
  useEffect(() => () => { laidWords.current?.detach(); laidWords.current = null; }, [pageNumber]);
  // KEY-822: a page is without words only once its text was read and none was found. KEY-827: it stays so while the file
  // is refreshed (a drawn line is saved into it), else the highlighter would drop from the hand and a press turn the page.
  const [wordlessPage, setWordlessPage] = useState<number | null>(null);
  const wordless = wordlessPage === pageNumber && !ocrPageResult;
  const tellWords = useRef(markupContext?.onPageWords); tellWords.current = markupContext?.onPageWords;
  useEffect(() => { tellWords.current?.(pageNumber, !wordless); }, [pageNumber, wordless]);
  const hasPaint = painted?.doc === pdfDoc && painted.page === pageNumber;
  useEffect(() => {
    const textLayerDiv = textLayerRef.current;
    if (!hasPaint || !textLayerDiv) return;
    let isCancelled = false;
    let textTimer: ReturnType<typeof setTimeout> | undefined;
    let textLayer: pdfjsLib.TextLayer | undefined;
    let textGeneration = 0;
    let textReady = false;
    const calibrateSpanWidths = (
      divs: readonly HTMLElement[],
      items: readonly { str?: string; width?: number; transform?: readonly number[] }[],
      activeScale: number,
    ) => {
      let divIdx = 0;
      const updates: Array<{ div: HTMLElement; nextTransform: string }> = [];
      for (const item of items) {
        if (item.str === undefined) continue;
        const div = divs[divIdx++];
        if (!div || !item.str || !item.width || item.width <= 0) continue;
        const tr = div.style.transform || '';
        if (tr.includes('rotate(')) continue;
        const measured = div.getBoundingClientRect().width;
        if (!(measured > 0)) continue;
        const scaleMatch = /scaleX\(([^)]+)\)/.exec(tr);
        const prevScaleX = scaleMatch ? Number.parseFloat(scaleMatch[1]) : 1;
        if (!(prevScaleX > 0)) continue;
        const expected = item.width * activeScale;
        if (Math.abs(measured - expected) / expected <= 0.02) continue;
        const naturalWidth = measured / prevScaleX;
        if (!(naturalWidth > 0)) continue;
        const nextScaleX = expected / naturalWidth;
        const rest = tr.replace(/scaleX\([^)]+\)\s*/g, '').trim();
        const nextTransform = rest ? `scaleX(${nextScaleX.toFixed(6)}) ${rest}` : `scaleX(${nextScaleX.toFixed(6)})`;
        updates.push({ div, nextTransform });
      }
      for (const u of updates) {
        u.div.style.transform = u.nextTransform;
      }
    };
    const hydrateText = async () => {
      const generation = textGeneration;
      try {
        const info = await pdfDoc.pageInfo(pageNumber);
        const textContent = inReadingOrder(await pdfDoc.textContent(pageNumber));
        if (isCancelled || generation !== textGeneration || textReady) return;
        const letters = textContent.items.reduce((sum, item) => sum + ('str' in item ? item.str.replace(/\s+/gu, '').length : 0), 0);
        setWordlessPage(letters < 8 ? pageNumber : null);
        const words = JSON.stringify(textContent.items.map(item => 'str' in item ? [item.str, item.transform, item.width] : null));
        if (laidWords.current?.words === words) { textReady = true; return; }
        laidWords.current?.detach();
        laidWords.current = null;
        textLayerDiv.replaceChildren();
        const activeScale = textScale.current;
        const viewport = {
          scale: activeScale,
          rotation: info.rotation,
          rawDims: info.rawDims,
          width: info.width * activeScale,
          height: info.height * activeScale,
        } as unknown as pdfjsLib.PageViewport;
        textLayer = new pdfjsLib.TextLayer({ textContentSource: idlePdfTextStream(textContent as Parameters<typeof idlePdfTextStream>[0]) as ReadableStream, container: textLayerDiv, viewport });
        await textLayer.render();
        if (!isCancelled && generation === textGeneration) {
          textReady = true;
          calibrateSpanWidths(
            textLayer.textDivs,
            textContent.items as readonly { str?: string; width?: number; transform?: readonly number[] }[],
            activeScale,
          );
          laidWords.current = { words, detach: attachTextLayerSelection(textLayerDiv) };
        }
      } catch (error) {
        if (!isCancelled && generation === textGeneration) console.warn('[PdfNativeViewer] Text layer hydration failed:', error);
      }
    };
    const scheduleText = () => {
      if (textReady || isCancelled) return;
      textGeneration++;
      textLayer?.cancel();
      clearTimeout(textTimer);
      textTimer = setTimeout(() => { void hydrateText(); }, 150);
    };
    const handleScroll = (event: Event) => {
      if (event.target instanceof Element && event.target.contains(containerRef.current)) scheduleText();
    };
    document.addEventListener('scroll', handleScroll, true);
    scheduleText();
    return () => {
      isCancelled = true;
      textGeneration++;
      clearTimeout(textTimer);
      textLayer?.cancel();
      document.removeEventListener('scroll', handleScroll, true);
      if (!laidWords.current) textLayerDiv.replaceChildren();
    };
  }, [hasPaint, pdfDoc, pageNumber]);

  const toEmbeddedKnowledgeItem = (mark: PdfEmbeddedMark): KnowledgeItemDTO => ({
    id: mark.id,
    workId: '',
    type: mark.kind === 'markup' ? 'highlight' : 'note',
    knowledgeType: mark.kind === 'markup' ? 'highlight' : 'note',
    color: mark.color,
    quotedText: mark.kind === 'markup' ? extractTextInRects(containerRef.current, textLayerRef.current, mark.rects) : undefined,
    noteContent: mark.noteContent ?? '',
    location: JSON.stringify({
      page: mark.page,
      rects: mark.rects,
      ...(mark.kind === 'freetext' || mark.kind === 'pin' ? { box: mark.rects[0] } : {}),
      style: mark.style,
      kind: mark.kind,
      color: mark.color,
      embedded: true,
      pdfAnnotationId: mark.pdfAnnotationId,
      ...(mark.author ? { author: mark.author } : {}),
      ...(mark.colorHex ? { colorHex: mark.colorHex } : {}),
      ...(mark.replies?.length ? { replies: mark.replies } : {}),
    }),
    createdAt: mark.modificationDate ?? '',
    updatedAt: mark.modificationDate ?? '',
  });

  const embeddedMarkAtCoords = (x: number, y: number): PdfEmbeddedMark | null => {
    const matches = visibleEmbeddedMarks.filter(m =>
      m.rects.some(r => x >= r.x && x <= r.x + r.width && y >= r.y && y <= r.y + r.height),
    );
    if (!matches.length) return null;
    const priority = (kind: PdfEmbeddedMark['kind']) => (kind === 'pin' ? 0 : kind === 'freetext' ? 1 : 2);
    const area = (m: PdfEmbeddedMark) => m.rects.reduce((sum, r) => sum + r.width * r.height, 0);
    matches.sort((a, b) => priority(a.kind) - priority(b.kind) || area(a) - area(b));
    return matches[0];
  };

  /** The mark under the pointer: the words of the page lie over the marks, so it is asked for by place. */
  const markAt = (event: React.MouseEvent): { baglib: KnowledgeItemDTO | null; embedded: PdfEmbeddedMark | null } => {
    const box = containerRef.current?.getBoundingClientRect();
    if (!box?.width || !box.height) return { baglib: null, embedded: null };
    const x = (event.clientX - box.left) / box.width * 100, y = (event.clientY - box.top) / box.height * 100;
    for (let index = pageHighlights.length - 1; index >= 0; index--) {
      if (parseHighlightLocation(pageHighlights[index].location).rects.some(r => x >= r.x && x <= r.x + r.width && y >= r.y && y <= r.y + r.height)) {
        return { baglib: pageHighlights[index], embedded: null };
      }
    }
    return { baglib: null, embedded: embeddedMarkAtCoords(x, y) };
  };

  // Compute theme filter for PDF canvas
  const canvasFilter = useMemo(() => {
    return getPdfThemeFilter(theme);
  }, [theme]);

  return (
    <div
      ref={containerRef}
      data-page-number={pageNumber}
      dir="ltr"
      onMouseMove={event => {
        if (event.buttons) return;
        const hit = onHighlightClick && (pageHighlights.length || visibleEmbeddedMarks.length) ? markAt(event) : null;
        event.currentTarget.toggleAttribute('data-over-mark', Boolean(hit && (hit.baglib || hit.embedded)));
      }}
      onClick={event => {
        if (event.detail > 1 || (event.target as Element).closest('button, a, input, textarea, [data-pdf-draw-surface]:not([data-pdf-draw-surface="marker"])') || window.getSelection()?.toString().trim()) return;
        const hit = markAt(event);
        if (!hit.baglib && hit.embedded?.kind === 'freetext' && markupContext?.onAdoptFreeText) {
          event.stopPropagation();
          setEditingFreeText({ mark: hit.embedded, draft: hit.embedded.noteContent ?? '', saving: false });
          return;
        }
        if (!onHighlightClick) return;
        const target = hit.baglib ?? (hit.embedded ? toEmbeddedKnowledgeItem(hit.embedded) : null);
        if (target) { event.stopPropagation(); onHighlightClick(target, event); }
      }}
      onContextMenu={event => {
        if (!onHighlightClick || !visibleEmbeddedMarks.length || (event.target as Element).closest('button, a, input, textarea, [data-pdf-draw-surface]') || window.getSelection()?.toString().trim()) return;
        const hit = markAt(event);
        if (!hit.baglib && hit.embedded) {
          event.preventDefault();
          event.stopPropagation();
          onHighlightClick(toEmbeddedKnowledgeItem(hit.embedded), event);
        }
      }}
      className="pdf-page-container relative bg-white shadow-lg ring-1 ring-black/5 select-text rounded-[3px] overflow-hidden shrink-0"
      style={{
        direction: 'ltr',
        unicodeBidi: 'normal',
        textAlign: 'left',
        position: 'relative',
        contain: 'layout style paint',
        display: 'block',
        width: dimensions.width ? `${dimensions.width}px` : 'auto',
        height: dimensions.height ? `${dimensions.height}px` : 'auto',
        minHeight: dimensions.height ? `${dimensions.height}px` : '400px',
        transform: autoCropMargins ? 'scale(1.15) translateY(-0.5%)' : 'none',
        transformOrigin: 'top center',
      }}
    >
      {/* Layer 1: Visual Canvas */}
      <div
        ref={canvasHostRef}
        className="canvasWrapper absolute inset-0 w-full h-full pointer-events-none overflow-hidden"
        dir="ltr"
        style={{ direction: 'ltr', unicodeBidi: 'normal', filter: canvasFilter }}
      />

      {deep && <PdfPageDetail pdfDoc={pdfDoc} pageNumber={pageNumber} scale={scale} width={dimensions.width} height={dimensions.height} filter={canvasFilter} />}

      {/* Layer 2: Persistent Highlight Overlay & Active Transient Selection */}
      <div
        className="pdf-highlight-layer absolute inset-0 pointer-events-none z-10 overflow-hidden"
        dir="ltr"
        style={{
          direction: 'ltr',
          textAlign: 'left',
          overflow: 'hidden',
          pointerEvents: 'none',
          mixBlendMode: isDarkTheme ? 'screen' : 'multiply',
        }}
      >
        {/* KEY-335: the selection as merged blocks, filled imperatively (see the viewer's live-selection effect). KEY-508: the
            browser's own blue is never shown on a page, so nothing changes when the button is released. */}
        <div className="pdf-live-selection absolute inset-0 pointer-events-none" aria-hidden="true" />
        {/* What was selected, for when the browser's selection is gone but its menu is still open */}
        {/* KEY-335 follow-up: the blocks are opaque inside one translucent group, so where two lines meet the colour
            stays the same (no darker seam) and the whole selection reads as one block, as in Acrobat. */}
        {activeSelectionRects && <div className="pdf-active-selection-group absolute inset-0 pointer-events-none" style={{ opacity: 0.35 }}>
          {activeSelectionRects
            .filter((r) => r.width >= 0.5 && r.height >= 0.5 && !(r.x <= 0.2 && r.width < 2))
            .map((r, idx) => (
              <div
                key={`active-selection-${idx}`}
                className="pdf-active-selection-rect absolute pointer-events-none"
                style={{
                  left: `${r.x}%`,
                  top: `${r.y}%`,
                  width: `${r.width}%`,
                  height: `${r.height}%`,
                  backgroundColor: 'rgb(59, 130, 246)',
                  outline: 'none',
                  border: 'none',
                }}
              />
            ))}
        </div>}

        {visibleEmbeddedMarks.map((mark) => (
          <React.Fragment key={mark.id}>
            {mark.rects.map((r, idx) => (
              <div
                key={`emb-${idx}`}
                data-pdf-embedded-mark={mark.kind === 'freetext' ? 'freetext' : mark.kind === 'pin' ? 'pin' : mark.style}
                data-mark-id={mark.id}
                tabIndex={0}
                className={`pdf-highlight-rect absolute rounded-xs cursor-pointer pointer-events-auto transition-shadow ${mark.kind === 'freetext' ? 'hover:ring-1 hover:ring-amber-500/70' : 'hover:ring-1 hover:ring-sky-500/60'}`}
                onClick={(e) => {
                  e.stopPropagation();
                  if (mark.kind === 'freetext' && markupContext?.onAdoptFreeText) {
                    setEditingFreeText({ mark, draft: mark.noteContent ?? '', saving: false });
                    return;
                  }
                  onHighlightClick?.(toEmbeddedKnowledgeItem(mark), e);
                }}
                style={{
                  left: `${r.x}%`,
                  top: `${r.y}%`,
                  width: `${r.width}%`,
                  height: `${r.height}%`,
                  backgroundColor: 'transparent',
                }}
              />
            ))}
          </React.Fragment>
        ))}

        {pageHighlights.map((highlight) => {
          const style = textStyleOf(highlight.location), ink = style === 'highlight' ? wordInk(highlight.location) : {};
          const rects = thickRects(parseHighlightLocation(highlight.location).rects, ink.thickness);
          const colorHex = HIGHLIGHT_COLOR_HEX[locationColor(highlight.location) || highlight.color || 'amber'] || '#FACC15';
          // Underline and strike-out (Wave 9.1) draw a line under or through the words instead of a fill.

          return (
            <React.Fragment key={highlight.id}>
              {rects.map((r, idx) => (
                <div
                  key={idx}
                  data-pdf-text-mark={style}
                  data-mark-id={highlight.id}
                  tabIndex={0}
                  className="pdf-highlight-rect absolute rounded-xs cursor-pointer pointer-events-auto transition-opacity hover:opacity-80"
                  onClick={(e) => {
                    e.stopPropagation();
                    onHighlightClick?.(highlight, e);
                  }}
                  style={style === 'highlight' ? {
                    left: `${r.x}%`,
                    top: `${r.y}%`,
                    width: `${r.width}%`,
                    height: `${r.height}%`,
                    backgroundColor: colorHex,
                    opacity: isDarkTheme ? Math.min(1, (ink.opacity ?? WORD_OPACITY) / WORD_OPACITY * 0.6) : ink.opacity ?? WORD_OPACITY,
                    outline: 'none',
                    border: 'none',
                  } : {
                    left: `${r.x}%`,
                    top: `${style === 'underline' ? r.y + r.height * 0.88 : r.y + r.height * 0.48}%`,
                    width: `${r.width}%`,
                    height: `${Math.max(0.18, r.height * 0.1)}%`,
                    minHeight: '2px',
                    backgroundColor: colorHex,
                    opacity: 0.95,
                    outline: 'none',
                    border: 'none',
                  }}
                />
              ))}
              {cardMarkIds?.has(highlight.id) && rects.length > 0 && (
                <button
                  type="button"
                  data-highlight-card-mark={highlight.id}
                  title={t('highlightHasCard')}
                  aria-label={t('highlightHasCard')}
                  onClick={(e) => {
                    e.stopPropagation();
                    onHighlightClick?.(highlight, e);
                  }}
                  style={{
                    left: `${Math.min(97, rects[0].x + rects[0].width)}%`,
                    top: `${Math.max(0, rects[0].y - 0.8)}%`,
                  }}
                  className="pointer-events-auto absolute z-10 flex size-4 -translate-x-1/2 -translate-y-1/2 items-center justify-center rounded-full border border-white/80 bg-primary text-[9px] font-bold text-white shadow-sm cursor-pointer"
                >
                  <svg width="9" height="9" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.5" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
                    <polygon points="12 2 2 7 12 12 22 7 12 2" />
                    <polyline points="2 17 12 22 22 17" />
                    <polyline points="2 12 12 17 22 12" />
                  </svg>
                </button>
              )}
            </React.Fragment>
          );
        })}
      </div>

      {/* Layer 3: Interactive Text Selection Layer */}
      <div
        ref={textLayerRef}
        dir="ltr"
        className={`textLayer absolute inset-0 select-text z-20 overflow-hidden ${ocrPageResult ? 'pointer-events-none' : 'cursor-text'}`}
        style={{
          direction: 'ltr',
          unicodeBidi: 'normal',
          textAlign: 'left',
          position: 'absolute',
          left: 0,
          top: 0,
          right: 0,
          bottom: 0,
          overflow: 'hidden',
          opacity: 1,
          lineHeight: 1,
          contain: 'layout style paint',
          pointerEvents: ocrPageResult ? 'none' : undefined,
          ...({ '--scale-factor': scale, '--total-scale-factor': scale } as React.CSSProperties),
        }}
      />

      {/* Layer 3b: OCR Selectable Text Layer (when page has OCR results) */}
      {ocrPageResult && (
        <OcrTextOverlay
          pageResult={ocrPageResult}
          pageWidth={dimensions.width || undefined}
          pageHeight={dimensions.height || undefined}
          defaultDirection={direction}
          showVisualDebug={ocrShowDebug}
          activeWordIndex={activeOcrWordIndex}
          onWordClick={onOcrWordClick ? (word, idx) => onOcrWordClick(pageNumber, word, idx) : undefined}
        />
      )}

      <PdfModestyLayer pdfDoc={pdfDoc} pageNumber={pageNumber} container={containerRef} />
      {onPictureMenu && <PdfPictureLayer pdfDoc={pdfDoc} pageNumber={pageNumber} container={containerRef} onMenu={onPictureMenu} />}

      <PdfCommentIcons
        items={pageHighlights}
        embeddedMarks={visibleEmbeddedMarks}
        onOpen={onHighlightClick}
        onOpenEmbedded={(mark, e) => onHighlightClick?.(toEmbeddedKnowledgeItem(mark), e)}
      />

      {/* Layer 4: study shapes, text boxes and comment pins, and the drawing surface for shape tools */}
      <PdfMarkupLayer pageNumber={pageNumber} items={pageHighlights} wordless={wordless} dark={isDarkTheme} />

      {editingFreeText && editingFreeText.mark.rects[0] && (
        <textarea
          data-inline-freetext-editor={editingFreeText.mark.pdfAnnotationId}
          autoFocus
          dir="auto"
          maxLength={4000}
          disabled={editingFreeText.saving}
          value={editingFreeText.draft}
          placeholder={t('markTextPlaceholder')}
          onChange={e => setEditingFreeText(cur => (cur ? { ...cur, draft: e.target.value } : null))}
          onClick={e => e.stopPropagation()}
          onPointerDown={e => e.stopPropagation()}
          onMouseDown={e => e.stopPropagation()}
          onKeyDown={e => {
            e.stopPropagation();
            if ((e.ctrlKey || e.metaKey) && e.key === 'Enter') {
              e.preventDefault();
              e.currentTarget.blur();
            } else if (e.key === 'Escape') {
              e.preventDefault();
              setEditingFreeText(null);
            }
          }}
          onBlur={() => {
            const current = editingFreeText;
            if (!current || current.saving) return;
            const orig = current.mark.noteContent ?? '';
            if (current.draft === orig || !markupContext?.onAdoptFreeText) {
              setEditingFreeText(null);
              return;
            }
            setEditingFreeText(cur => (cur ? { ...cur, saving: true } : null));
            void markupContext.onAdoptFreeText(current.mark, current.draft).finally(() => setEditingFreeText(null));
          }}
          className="absolute z-[35] resize-none overflow-auto whitespace-pre-wrap break-words rounded-sm border-2 border-rose-500 bg-white/95 px-1.5 py-1 text-xs leading-snug text-neutral-900 shadow-sm outline-none ring-2 ring-amber-500/70"
          style={{
            left: `${editingFreeText.mark.rects[0].x}%`,
            top: `${editingFreeText.mark.rects[0].y}%`,
            width: `${editingFreeText.mark.rects[0].width}%`,
            minHeight: `${editingFreeText.mark.rects[0].height}%`,
          }}
        />
      )}

      {/* Loading Overlay */}
      {isRendering && (
        <div data-pdf-page-loading className="absolute inset-0 bg-surface/40 flex items-center justify-center z-30 pointer-events-none transition-opacity">
          <Loader2 className="w-6 h-6 animate-spin text-pale-sky-500 opacity-60" />
        </div>
      )}

      {/* Per-page render failure recovery */}
      {renderFailed && !isRendering && (
        <div data-pdf-page-render-error className="absolute inset-0 flex flex-col items-center justify-center gap-2 bg-surface/90 p-4 text-center z-30">
          <AlertCircle className="w-6 h-6 text-rose-500" />
          <p className="text-xs font-semibold text-main">{t('readerPageRenderFailed')}</p>
          <button
            type="button"
            onClick={() => { setRenderFailed(false); setRetryTick((n) => n + 1); }}
            className="rounded-lg border border-border bg-canvas px-3 py-1.5 text-xs font-semibold text-main hover:bg-surface cursor-pointer"
          >
            {t('readerRetryPage')}
          </button>
        </div>
      )}
    </div>
  );
});

interface PdfScrolledPageProps extends PdfPageItemProps {
  active: boolean;
  placeholderWidth: number;
  placeholderHeight: number;
}

const PdfScrolledPage = React.memo(function PdfScrolledPage({ active, placeholderWidth, placeholderHeight, ...props }: PdfScrolledPageProps) {
  return <div data-page-number={props.pageNumber} className="pdf-page-holder w-full flex justify-center">
    {active ? <PdfPageItem {...props} /> : <div
      data-page-number={props.pageNumber}
      dir="ltr"
      className="pdf-page-container relative bg-white/5 border border-subtle/30 rounded-xs flex items-center justify-center text-muted text-xs font-mono select-none shrink-0"
      style={{ direction: 'ltr', unicodeBidi: 'normal', width: `${placeholderWidth}px`, height: `${placeholderHeight}px` }}
    />}
  </div>;
});

/**
 * Extracts a local filesystem path from a baglib-asset, local-pdf, or file URL.
 */
export function extractDiskPathFromUrl(urlStr: string): string | null {
  try {
    let clean = urlStr.split('?')[0].split('#')[0];
    clean = clean.replace(/^(?:baglib-asset|local-pdf|file):\/\/?/i, '');
    clean = decodeURIComponent(clean);
    clean = clean.replace(/^\/+/, '');
    if (/^[a-zA-Z]:[\\/]/.test(clean)) {
      return clean;
    }
    if (/^[a-zA-Z][\\/]/.test(clean)) {
      return `${clean[0]}:${clean.slice(1)}`;
    }
    if (clean.startsWith('/') || clean.startsWith('\\')) {
      return clean;
    }
    return clean || null;
  } catch {
    return null;
  }
}

/**
 * Normalizes any PDF file URL or local path to a string that pdfjsLib.getDocument's
 * getUrlProp can safely parse without throwing "Invalid PDF url data".
 */
export function normalizePdfUrl(rawUrl: unknown): string | null {
  if (!rawUrl) return null;
  if (rawUrl instanceof URL) return rawUrl.href;
  if (typeof rawUrl !== 'string') return null;
  let trimmed = rawUrl.trim();
  if (!trimmed) return null;

  // Auto-repair any incoming %3A drive letter in baglib-asset or local-pdf URLs
  // e.g. baglib-asset:///F%3A/... -> baglib-asset:///F:/...
  trimmed = trimmed.replace(/^((?:baglib-asset|local-pdf):\/\/\/??)([a-zA-Z])%3A(\/.*)?$/i, '$1$2:$3');

  // Blob and Data URIs
  if (trimmed.startsWith('blob:') || trimmed.startsWith('data:')) {
    return trimmed;
  }

  // Recognized URL schemes supported directly in the browser/Electron
  if (/^(https?|baglib-asset|local-pdf):\/\//i.test(trimmed)) {
    return trimmed;
  }

  // Handle file:// protocol (extract path and convert to readerAssetUrl)
  if (trimmed.startsWith('file://')) {
    const withoutScheme = trimmed.replace(/^file:\/\/\/?/i, '');
    let decoded = withoutScheme;
    try {
      decoded = decodeURIComponent(withoutScheme);
    } catch {}
    return readerAssetUrl(decoded);
  }

  // Handle Windows paths: e.g. D:\... or C:/... or \\server\share\...
  if (/^[a-zA-Z]:[\\/]/i.test(trimmed) || trimmed.startsWith('\\\\')) {
    return readerAssetUrl(trimmed);
  }

  // Handle absolute POSIX paths: /var/...
  if (trimmed.startsWith('/')) {
    return readerAssetUrl(trimmed);
  }

  // Fallback: try new URL relative to window.location
  try {
    if (typeof window !== 'undefined' && window.location?.href) {
      return new URL(trimmed, window.location.href).href;
    }
  } catch {
    /* fallback to readerAssetUrl */
  }

  return readerAssetUrl(trimmed);
}

const PdfNativeViewerComponent: React.FC<PdfNativeViewerProps> = ({
  fileUrl,
  useViewCache = true,
  currentPage,
  totalPages,
  onPageChange,
  onTotalPagesLoaded,
  onOutlineLoaded,
  onPdfDocLoaded,
  viewMode = 'single',
  tintPages = false,
  zoom = 1.0,
  fitMode = 'page',
  autoCropMargins = false,
  direction = 'ltr',
  highlights = EMPTY_HIGHLIGHTS,
  cardMarkIds,
  activeSelectionInfo = null,
  onSelectionChange,
  onHighlightClick,
  onPictureMenu,
  contentContainerRef,
  ocrPages,
  ocrShowDebug = false,
  activeOcrWordIndex = null,
  onOcrWordClick,
  bookTitle,
  workId,
  onFileMissing,
  onRelinked,
  onRemoveFromLibrary,
  onBackToLibrary,
  passwordHolderId,
  onPasswordRequired,
  onPasswordUnlocked,
}) => {
  const { t, dir: workspaceDir } = useThemeLanguage();
  const pdfToolsEnabled = useAddonEnabled('pdfTools');
  const { url: viewingUrl, preview: instantPreview, rejectCachedSource, savePreview } = usePdfViewSource(fileUrl, extractDiskPathFromUrl(fileUrl), useViewCache && pdfToolsEnabled, currentPage);
  const [pdfDoc, setPdfDoc] = useState<PdfViewDocument | null>(null);
  const ownPasswordHolder = useRef<string | null>(null);
  const getPasswordHolderId = useCallback(() => {
    if (passwordHolderId) return passwordHolderId;
    if (!ownPasswordHolder.current) ownPasswordHolder.current = createPdfPasswordHolderId('pdf-viewer');
    return ownPasswordHolder.current;
  }, [passwordHolderId]);
  useEffect(() => () => {
    if (ownPasswordHolder.current) {
      releasePdfPassword(ownPasswordHolder.current);
      ownPasswordHolder.current = null;
    }
  }, []);
  const paintBarrier = useRef<{ document: PdfViewDocument; finish: () => void } | null>(null);
  const previewStored = useRef<PdfViewDocument | null>(null);
  const previewWork = useRef<AbortController | null>(null);
  useEffect(() => () => { previewWork.current?.abort(); previewWork.current = null; }, [fileUrl, viewingUrl]);
  const hasInstantPreview = useRef(false);
  useEffect(() => { hasInstantPreview.current = Boolean(instantPreview); }, [instantPreview]);
  const onPagePainted = useCallback((doc: PdfViewDocument, page: number) => {
    if (paintBarrier.current?.document === doc) paintBarrier.current.finish();
    // Never write a disk preview image for a password-protected PDF.
    if (doc.requiredPassword) return;
    if (previewStored.current === doc) return;
    previewStored.current = doc;
    if (hasInstantPreview.current) return;
    previewWork.current?.abort();
    const work = new AbortController();
    previewWork.current = work;
    void (async () => {
      if (!await waitForPdfPreview(work.signal, doc.signal)) return;
      const dpr = window.devicePixelRatio || 1;
      const bitmap = bitmapCache(doc).preview(`${page}@`);
      if (!bitmap || !dpr) return;
      const info = await doc.pageInfo(page);
      if (work.signal.aborted || doc.signal.aborted) return;
      const preview = await encodePreview(bitmap, info.width, info.height, doc.numPages);
      if (preview && !work.signal.aborted && !doc.signal.aborted) savePreview(page, preview);
    })().catch(() => undefined);
  }, [savePreview]);
  const [isLoadingDoc, setIsLoadingDoc] = useState(true);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [isFileMissing, setIsFileMissing] = useState(false);
  const [passwordPrompt, setPasswordPrompt] = useState<{ wrong: boolean; attempt: number; submitting: boolean } | null>(null);
  const candidatePasswordRef = useRef<{ source: string; password: string } | null>(null);
  const [reloadTick, setReloadTick] = useState(0);
  const handlePasswordSubmit = useCallback((typedPassword: string) => {
    candidatePasswordRef.current = { source: viewingUrl || fileUrl, password: typedPassword };
    setPasswordPrompt(prev => ({ wrong: prev?.wrong ?? false, attempt: prev?.attempt ?? 0, submitting: true }));
    setReloadTick(n => n + 1);
  }, [viewingUrl, fileUrl]);
  const scrollContainerRef = useRef<HTMLDivElement>(null);
  // 2. Fit to the real page. A page of another size is fitted when it is turned to; reading continuously, the first page
  // decides, so that the scale does not change while scrolling.
  // KEY-650: the scale is worked out while rendering. A page whose size is already known (the next page is prepared in
  // advance) is fitted in the same render it is turned to, so it is drawn once, at its own size, from the prepared picture.
  const [fitPage, setFitPage] = useState<{ width: number; height: number }>({ width: 595, height: 842 });
  const [viewSize, setViewSize] = useState<{ width: number; height: number } | null>(null);
  const fitPageNumber = viewMode === 'scrolled' ? 1 : currentPage;
  const fitSize = (pdfDoc ? pageSizes(pdfDoc).get(fitPageNumber) : undefined) ?? fitPage;
  useEffect(() => {
    if (!pdfDoc || fitPageNumber > pdfDoc.numPages || fitPageNumber < 1) return;
    let alive = true;
    void pdfDoc.pageInfo(fitPageNumber).then(info => {
      rememberPageSize(pdfDoc, fitPageNumber, info);
      if (alive) setFitPage(previous => Math.abs(previous.width - info.width) < 1 && Math.abs(previous.height - info.height) < 1 ? previous : { width: info.width, height: info.height });
    }, () => undefined);
    return () => { alive = false; };
  }, [pdfDoc, fitPageNumber]);

  // KEY-508: the point under the pointer (or the middle of the view) stays where it is while zooming.
  const zoomPoint = useRef<{ x: number; y: number; at: number } | null>(null);
  const anchor = useRef<{ page: string; fx: number; fy: number; x: number; y: number } | null>(null);
  const captureAnchor = useCallback((container: HTMLElement) => {
    const view = container.getBoundingClientRect();
    const recent = zoomPoint.current && performance.now() - zoomPoint.current.at < 600 ? zoomPoint.current : null;
    const x = recent?.x ?? view.left + view.width / 2, y = recent?.y ?? view.top + view.height / 2;
    let best: { element: HTMLElement; distance: number; box: DOMRect } | null = null;
    for (const element of container.querySelectorAll<HTMLElement>('.pdf-page-container')) {
      const box = element.getBoundingClientRect();
      if (!box.width || !box.height) continue;
      const distance = Math.max(box.left - x, 0, x - box.right) + Math.max(box.top - y, 0, y - box.bottom);
      if (!best || distance < best.distance) best = { element, distance, box };
    }
    anchor.current = best ? { page: best.element.dataset.pageNumber ?? '', fx: (x - best.box.left) / best.box.width, fy: (y - best.box.top) / best.box.height, x, y } : null;
  }, []);
  // The layout is still the old one while rendering: where the reader looks is taken before a new zoom or view changes the scale.
  const scaleInputs = useRef({ viewMode, fitMode, zoom });
  if (scaleInputs.current.viewMode !== viewMode || scaleInputs.current.fitMode !== fitMode || scaleInputs.current.zoom !== zoom) {
    scaleInputs.current = { viewMode, fitMode, zoom };
    if (scrollContainerRef.current) captureAnchor(scrollContainerRef.current);
  }
  const calculatedScale = useMemo(
    () => viewSize ? fitScale({ viewMode, fit: fitMode, zoom, page: fitSize, view: viewSize }) : 1.2,
    [viewMode, fitMode, zoom, fitSize, viewSize],
  );
  const updateScale = useCallback((container: HTMLElement | null) => {
    if (!container?.clientWidth) return;
    const width = container.clientWidth, height = container.offsetHeight || container.clientHeight;
    setViewSize(previous => previous && previous.width === width && previous.height === height ? previous : { width, height });
  }, []);
  // The reader keeps a reference to this element too.
  const attachScroller = useCallback((element: HTMLDivElement | null) => {
    scrollContainerRef.current = element;
    if (contentContainerRef) contentContainerRef.current = element;
  }, [contentContainerRef]);

  // Track page heights in scrolled mode
  const [pageDimensions, setPageDimensions] = useState<Map<number, { width: number; height: number }>>(() => new Map());
  const onPageMeasured = useCallback((page: number, width: number, height: number) => {
    setPageDimensions(previous => {
      const existing = previous.get(page);
      if (existing?.width === width && existing.height === height) return previous;
      return new Map(previous).set(page, { width, height });
    });
  }, []);

  // Visible pages tracking for smooth pre-rendering in Continuous Scroll mode
  const [visiblePages, setVisiblePages] = useState<Set<number>>(() => {
    const s = new Set<number>();
    for (let p = Math.max(1, currentPage - 2); p <= currentPage + 3; p++) {
      s.add(p);
    }
    return s;
  });


  const [previousPdfSource, setPreviousPdfSource] = useState<readonly unknown[] | null>(null);
  const inputsPdfSource = [fileUrl, viewingUrl];
  if (previousPdfSource === null || inputsPdfSource.some((value, index) => !Object.is(value, previousPdfSource[index]))) {
    setPreviousPdfSource(inputsPdfSource);
    // KEY-786: marks are saved into the open file a moment after they are made, which gives it a new address. The page
    // being read then stays, in its place, until the refreshed file is open; only another file shows the loading screen.
    const refreshed = previousPdfSource?.[0] === fileUrl && Boolean(viewingUrl) && Boolean(pdfDoc) && !isLoadingDoc && !loadError && !isFileMissing && !passwordPrompt;
    if (!refreshed) setIsLoadingDoc(true);
    setLoadError(null);
    setPasswordPrompt(null);
  }
  const openDoc = useRef<PdfViewDocument | null>(null);
  const pagesHidden = useRef(true);
  const refreshedInPlace = useRef(false);
  useEffect(() => { pagesHidden.current = isLoadingDoc; }, [isLoadingDoc]);
  // Another file, or the viewer closing, closes the document at once; a refreshed one is closed when the new one has taken its place.
  useEffect(() => () => { closeDocument(openDoc.current); openDoc.current = null; }, [fileUrl]);
  useEffect(() => () => { if (pdfDoc !== openDoc.current) closeDocument(pdfDoc); }, [pdfDoc]);
  // 1. Open the book's one parser pipeline, and always destroy it when the source changes or the viewer unmounts
  useEffect(() => {
    let isCancelled = false;
    let loadedDoc: PdfViewDocument | undefined;
    const backgroundWork = new AbortController();

    const applyOutline = async (doc: PdfViewDocument) => {
      const toToc = (items: PdfOutlineEntry[]): TOCItem[] => items.map(item => ({
        id: `pdf-toc-${item.page}-${Math.random().toString(36).slice(2, 7)}`,
        label: item.title,
        href: `#page=${item.page}`,
        index: item.page - 1,
        subitems: item.items.length ? toToc(item.items) : undefined,
      }));
      const outline = await doc.outline();
      if (outline.length) { onOutlineLoaded?.(toToc(outline)); return; }
      await waitForReaderIdle(document, backgroundWork.signal, 1500);
      // Smart scan of first 15 pages for headings when document outline is absent
      const smartHeadings: TOCItem[] = [];
      for (let pNum = 1; pNum <= Math.min(doc.numPages, 15); pNum++) {
        await waitForReaderIdle(document, backgroundWork.signal);
        if (isCancelled) return;
        try {
          const content = await doc.textContent(pNum);
          let maxFontSize = 0;
          let candidateTitle = '';
          for (const item of content.items) {
            if ('str' in item && item.str && item.str.trim().length > 2) {
              const fontSize = Math.hypot(item.transform?.[0] || 0, item.transform?.[1] || 0) || item.height || 0;
              const isHeadingKeyword = /^(Chapter|الفصل|الباب|المبحث|المطلب|Part|Section|المقدمة|الفهرس|المحتويات|تمهيد)\b/i.test(item.str.trim());
              if (isHeadingKeyword || (fontSize > 16 && fontSize > maxFontSize)) {
                maxFontSize = fontSize;
                candidateTitle = item.str.trim();
              }
            }
          }
          if (candidateTitle) smartHeadings.push({ id: `smart-heading-p${pNum}`, label: candidateTitle, href: `#page=${pNum}`, index: pNum - 1 });
        } catch {
          // Ignore page text scan error
        }
      }
      if (smartHeadings.length > 0) onOutlineLoaded?.(smartHeadings);
      else onOutlineLoaded?.(Array.from({ length: Math.min(doc.numPages, 30) }, (_, index) => ({
        id: `page-${index + 1}`, label: `${t('page')} ${index + 1}`, href: `#page=${index + 1}`, index,
      })));
    };

    const loadDoc = async () => {
      if (!viewingUrl) return;
      const targetUrl = normalizePdfUrl(viewingUrl);
      if (!targetUrl) {
        setIsLoadingDoc(false);
        return;
      }

      setIsFileMissing(false);
      setLoadError(null);

      // Pre-check local file existence in main process before pdf.js starts so missing files never log a parsing notice.
      const localPath = extractLocalPathFromAssetUrl(targetUrl);
      const fileExists = typeof window !== 'undefined' ? window.electronAPI?.fileExists : undefined;
      if (localPath && typeof fileExists === 'function') {
        try {
          const exists = await fileExists(localPath);
          if (isCancelled) return;
          if (!exists) {
            if (rejectCachedSource()) return;
            setIsFileMissing(true);
            setIsLoadingDoc(false);
            onFileMissing?.();
            return;
          }
        } catch {
          // If the pre-check itself fails unexpectedly, fall through to pdf.js.
        }
      }

      const sourceKey = viewingUrl || fileUrl;
      const pendingCandidate = candidatePasswordRef.current?.source === sourceKey ? candidatePasswordRef.current.password : null;
      const storedPassword = getPdfPassword(fileUrl) ?? getPdfPassword(viewingUrl);
      const activePassword = pendingCandidate ?? storedPassword;

      try {
        const doc = await PdfViewDocument.open(
          targetUrl,
          backgroundWork.signal,
          () => {
            // A cached derivative failed after opening: the source effect reopens the original at the same page.
            if (!isCancelled && !rejectCachedSource()) setLoadError(t('pdfDocumentLoadFailed'));
          },
          activePassword !== undefined ? { password: activePassword } : undefined,
        );
        loadedDoc = doc;
        if (isCancelled) { await doc.destroy(); return; }
        const holderId = getPasswordHolderId();
        if (pendingCandidate !== null) {
          candidatePasswordRef.current = null;
          setPdfPassword(fileUrl, pendingCandidate, holderId);
          if (targetUrl !== fileUrl) setPdfPassword(targetUrl, pendingCandidate, holderId);
        } else if (storedPassword !== undefined) {
          retainPdfPassword(fileUrl, holderId);
          if (targetUrl !== fileUrl) retainPdfPassword(targetUrl, holderId);
        }
        const firstPaint = onOutlineLoaded ? new Promise<void>(resolve => {
          const finish = () => { backgroundWork.signal.removeEventListener('abort', finish); resolve(); };
          backgroundWork.signal.addEventListener('abort', finish, { once: true });
          paintBarrier.current = { document: doc, finish };
        }) : undefined;
        refreshedInPlace.current = !pagesHidden.current;
        if (pagesHidden.current) setPageDimensions(new Map());
        openDoc.current = doc;
        setPdfDoc(doc);
        setPasswordPrompt(null);
        setIsLoadingDoc(false);
        onTotalPagesLoaded?.(doc.numPages);
        onPdfDocLoaded?.(doc);
        if (pendingCandidate !== null) onPasswordUnlocked?.();

        if (!onOutlineLoaded) return;
        await firstPaint;
        if (isCancelled) return;
        await waitForReaderIdle(document, backgroundWork.signal, 300);
        await applyOutline(doc).catch(tocErr => { if (!isCancelled) console.warn('[PdfNativeViewer] Outline extraction notice:', tocErr); });
      } catch (err: unknown) {
        if (!isCancelled) {
          const passwordError = getPdfPasswordError(err);
          if (passwordError) {
            const hadCandidate = pendingCandidate !== null;
            candidatePasswordRef.current = null;
            if (!hadCandidate && storedPassword !== undefined && passwordError === 'incorrect') {
              clearPdfPassword(fileUrl);
              if (targetUrl !== fileUrl) clearPdfPassword(targetUrl);
            }
            if (openDoc.current) {
              closeDocument(openDoc.current);
              openDoc.current = null;
            }
            setPdfDoc(null);
            setLoadError(null);
            setIsLoadingDoc(false);
            setPasswordPrompt(prev => ({
              wrong: passwordError === 'incorrect',
              attempt: (prev?.attempt ?? 0) + 1,
              submitting: false,
            }));
            onPasswordRequired?.();
            return;
          }
          if (rejectCachedSource()) return;
          if (isMissingPdfError(err)) {
            setIsFileMissing(true);
            setLoadError(null);
            setIsLoadingDoc(false);
            onFileMissing?.();
            return;
          }
          const isInvalidPdf =
            (err instanceof Error ? err.name : undefined) === 'InvalidPDFException' ||
            errorMessage(err)?.includes('Invalid PDF structure');
          if (isInvalidPdf) {
            console.warn('[PdfNativeViewer] PDF parsing notice:', errorMessage(err));
          } else {
            console.error('[PdfNativeViewer] Document load error:', err);
          }
          setLoadError(t('pdfDocumentLoadFailed'));
          setIsLoadingDoc(false);
        }
      }
    };

    loadDoc();

    return () => {
      isCancelled = true;
      backgroundWork.abort();
      if (paintBarrier.current?.document === loadedDoc) paintBarrier.current = null;
    };
  }, [fileUrl, viewingUrl, reloadTick, rejectCachedSource]);

  useEffect(() => {
    if (!pdfDoc || viewMode === 'scrolled' || typeof createImageBitmap !== 'function') return;
    const nextPage = currentPage + (viewMode === 'two-column' ? 2 : 1);
    if (nextPage > pdfDoc.numPages) return;
    const controller = new AbortController();
    const cache = bitmapCache(pdfDoc);
    const dpr = window.devicePixelRatio || 1;
    const preload = async () => {
      try {
        await waitForReaderIdle(document, controller.signal, 750);
        const info = await pdfDoc.pageInfo(nextPage);
        rememberPageSize(pdfDoc, nextPage, info);
        // KEY-650: drawn at the scale the next page will have once it is turned to (its own fit), under the name it is looked up by.
        const view = scrollContainerRef.current;
        const nextScale = view?.clientWidth
          ? fitScale({ viewMode, fit: fitMode, zoom, page: info, view: { width: view.clientWidth, height: view.offsetHeight || view.clientHeight } })
          : calculatedScale;
        const drawScale = pageRasterScale(info.width, info.height, nextScale, dpr);
        const key = pageBitmapKey(nextPage, drawScale, dpr);
        if (controller.signal.aborted || cache.get(key)) return;
        const bitmap = await pdfDoc.render(nextPage, drawScale, dpr, controller.signal);
        if (controller.signal.aborted) bitmap?.close();
        else if (bitmap) cache.set(key, bitmap);
      } catch (error) {
        if (!controller.signal.aborted) console.warn('[PdfNativeViewer] Idle page preload failed:', error);
      }
    };
    void preload();
    return () => controller.abort();
  }, [pdfDoc, currentPage, calculatedScale, viewMode, fitMode, zoom]);

  useLayoutEffect(() => {
    const container = scrollContainerRef.current, point = anchor.current;
    anchor.current = null;
    if (!container || !point) return;
    const element = [...container.querySelectorAll<HTMLElement>('.pdf-page-container')].find(page => page.dataset.pageNumber === point.page);
    const box = element?.getBoundingClientRect();
    if (!box) return;
    container.scrollLeft += box.left + point.fx * box.width - point.x;
    container.scrollTop += box.top + point.fy * box.height - point.y;
  }, [calculatedScale]);

  useEffect(() => {
    const container = scrollContainerRef.current;
    // The layout is still the old one here: where the reader looks is taken before the scale changes.
    if (container) captureAnchor(container);
    updateScale(container);
    if (!container || typeof ResizeObserver === 'undefined') return;
    let timer: ReturnType<typeof setTimeout> | undefined;
    // Settling first keeps a sliding sidebar from re-rasterizing the page on every animation frame.
    const observer = new ResizeObserver(() => {
      clearTimeout(timer);
      timer = setTimeout(() => { captureAnchor(container); updateScale(container); }, 120);
    });
    observer.observe(container);
    return () => { clearTimeout(timer); observer.disconnect(); };
  }, [updateScale, captureAnchor]);

  // KEY-508: in the one- and two-page views the wheel scrolls the page, and at its end turns to the next one.
  const turned = useRef<'top' | 'bottom' | null>(null);
  const latestTurn = useRef({ currentPage, onPageChange, numPages: 0 });
  useEffect(() => { latestTurn.current = { currentPage, onPageChange, numPages: pdfDoc?.numPages ?? 0 }; });
  useEffect(() => {
    const container = scrollContainerRef.current;
    if (!container) return;
    let carry = 0, lastWheel = 0, lastScroll = 0, lastTurn = 0;
    const wheel = (event: WheelEvent) => {
      if (event.ctrlKey || event.metaKey) { zoomPoint.current = { x: event.clientX, y: event.clientY, at: performance.now() }; return; }
      if (viewMode === 'scrolled' || event.shiftKey || Math.abs(event.deltaX) > Math.abs(event.deltaY)) return;
      const now = performance.now(), down = event.deltaY > 0;
      const room = down ? container.scrollTop + container.clientHeight < container.scrollHeight - 2 : container.scrollTop > 1;
      if (room) { carry = 0; lastScroll = now; return; }
      event.preventDefault();
      // A push that only brought the page to its end does not also turn it.
      if (now - lastScroll < 180) { lastScroll = now; return; }
      if (now - lastWheel > 300 || Math.sign(carry) !== Math.sign(event.deltaY)) carry = 0;
      lastWheel = now;
      carry += event.deltaMode ? Math.sign(event.deltaY) * 100 : event.deltaY;
      if (Math.abs(carry) < 60 || now - lastTurn < 260) return;
      const { currentPage: page, numPages: pages, onPageChange: change } = latestTurn.current;
      const step = viewMode === 'two-column' ? 2 : 1;
      const next = down ? Math.min(pages, page + step) : Math.max(1, page - step);
      carry = 0; lastTurn = now;
      if (next === page) return;
      turned.current = down ? 'top' : 'bottom';
      change(next);
    };
    container.addEventListener('wheel', wheel, { passive: false });
    return () => container.removeEventListener('wheel', wheel);
  }, [viewMode]);
  useLayoutEffect(() => {
    const container = scrollContainerRef.current;
    if (!container || viewMode === 'scrolled') return;
    const to = turned.current;
    turned.current = null;
    anchor.current = null;
    container.scrollTop = to === 'bottom' ? container.scrollHeight : 0;
  }, [currentPage, viewMode]);

  // Guard against initial IntersectionObserver callback resetting page on viewMode transition
  const isPositioningScrollRef = useRef(false);
  const lastReportedPageRef = useRef(currentPage);

  // When entering scrolled mode, scroll directly to currentPage and preserve position
  useEffect(() => {
    const keepPlace = refreshedInPlace.current;
    refreshedInPlace.current = false;
    if (viewMode === 'scrolled' && pdfDoc && !keepPlace) {
      isPositioningScrollRef.current = true;
      const targetPage = currentPage;
      lastReportedPageRef.current = targetPage;


      const applyScroll = () => {
        const container = scrollContainerRef.current;
        if (!container) return;
        const pageEl = container.querySelector(
          `.pdf-page-holder[data-page-number="${targetPage}"]`
        ) as HTMLElement | null;

        if (pageEl) {
          const containerRect = container.getBoundingClientRect();
          const pageRect = pageEl.getBoundingClientRect();
          container.scrollTop += (pageRect.top - containerRect.top);
          setTimeout(() => {
            isPositioningScrollRef.current = false;
          }, 300);
        } else {
          requestAnimationFrame(() => {
            const retryEl = container.querySelector(
              `.pdf-page-holder[data-page-number="${targetPage}"]`
            ) as HTMLElement | null;
            if (retryEl) {
              const cRect = container.getBoundingClientRect();
              const pRect = retryEl.getBoundingClientRect();
              container.scrollTop += (pRect.top - cRect.top);
            }
            setTimeout(() => {
              isPositioningScrollRef.current = false;
            }, 300);
          });
        }
      };

      requestAnimationFrame(applyScroll);
    }
  }, [viewMode, pdfDoc]);

  // When currentPage changes externally while in scrolled mode (TOC, scrubber, jump)
  useEffect(() => {
    if (viewMode === 'scrolled' && pdfDoc && !isPositioningScrollRef.current) {
      if (currentPage !== lastReportedPageRef.current) {
        lastReportedPageRef.current = currentPage;
        const container = scrollContainerRef.current;
        if (!container) return;
        const pageEl = container.querySelector(
          `.pdf-page-holder[data-page-number="${currentPage}"]`
        ) as HTMLElement | null;
        if (pageEl) {
          const containerRect = container.getBoundingClientRect();
          const pageRect = pageEl.getBoundingClientRect();
          container.scrollTop += (pageRect.top - containerRect.top);
        }
      }
    }
  }, [currentPage, viewMode, pdfDoc]);

  // Pre-rendering & Active Page IntersectionObserver for Continuous Scroll Mode
  useEffect(() => {
    if (viewMode !== 'scrolled' || !scrollContainerRef.current || !pdfDoc) return;

    const container = scrollContainerRef.current;
    const pageHolders = container.querySelectorAll('.pdf-page-holder');
    if (pageHolders.length === 0) return;
    const intersections = new Map<number, number>();

    const observer = new IntersectionObserver(
      (entries) => {
        if (isPositioningScrollRef.current) {
          return;
        }

        let maxRatio = 0;
        let mostVisiblePage = -1;

          for (const entry of entries) {
            const pageNum = parseInt(entry.target.getAttribute('data-page-number') || '0', 10);
            if (pageNum <= 0) continue;

            if (entry.isIntersecting) {
              intersections.set(pageNum, entry.intersectionRatio);
            } else intersections.delete(pageNum);
          }
        const next = nearbyPdfPages(intersections, pdfDoc.numPages);
        setVisiblePages(prev => prev.size === next.size && [...next].every(page => prev.has(page)) ? prev : next);
        for (const [page, ratio] of intersections) {
          if (ratio > maxRatio) { maxRatio = ratio; mostVisiblePage = page; }
        }

        if (
          !isPositioningScrollRef.current &&
          mostVisiblePage > 0 &&
          mostVisiblePage !== lastReportedPageRef.current
        ) {
          lastReportedPageRef.current = mostVisiblePage;
          React.startTransition(() => onPageChange(mostVisiblePage));
        }
      },
      {
        root: container,
        rootMargin: '75% 0px',
        threshold: [0, 0.25, 0.5, 0.75],
      }
    );

    pageHolders.forEach((el) => observer.observe(el));
    return () => observer.disconnect();
  }, [viewMode, pdfDoc, totalPages, calculatedScale, onPageChange]);

  // KEY-335, KEY-508: the selection is painted as merged per-line blocks for as long as there is one. The browser's own blue
  // is never shown on a page, so releasing the button changes nothing that can be seen.
  useEffect(() => {
    const root = scrollContainerRef.current;
    if (!root) return;
    let frame = 0;
    const paint = () => {
      frame = 0;
      const selection = window.getSelection();
      const range = selection && !selection.isCollapsed && selection.rangeCount > 0 && root.contains(selection.anchorNode) ? selection.getRangeAt(0) : null;
      const rects = range ? Array.from(range.getClientRects()) : [];
      root.querySelectorAll<HTMLElement>('.pdf-page-container').forEach(page => {
        const layer = page.querySelector<HTMLElement>('.pdf-live-selection');
        if (!layer) return;
        if (!rects.length) { if (layer.firstChild) layer.replaceChildren(); return; }
        const box = page.getBoundingClientRect();
        const inside = rects.filter(r => r.top + r.height / 2 >= box.top && r.top + r.height / 2 <= box.bottom);
        layer.replaceChildren(...selectionBlocks(inside, box).map(r => {
          const block = document.createElement('div');
          block.className = 'pdf-live-selection-rect';
          Object.assign(block.style, { left: r.x + '%', top: r.y + '%', width: r.width + '%', height: r.height + '%' });
          return block;
        }));
      });
    };
    const schedule = () => { if (!frame) frame = requestAnimationFrame(paint); };
    document.addEventListener('selectionchange', schedule);
    return () => { document.removeEventListener('selectionchange', schedule); if (frame) cancelAnimationFrame(frame); };
  }, []);

  // 3. Selection & MouseUp Text Rect Calculation
  const lastSelectionKeyRef = useRef<string>('');
  const handleMouseUp = useCallback(() => {
    if (!onSelectionChange) return;

    const selection = window.getSelection();
    if (!selection || selection.isCollapsed || selection.rangeCount === 0) {
      lastSelectionKeyRef.current = '';
      onSelectionChange(null);
      return;
    }

    const text = selection.toString().trim();
    if (!text) {
      onSelectionChange(null);
      return;
    }

    const range = selection.getRangeAt(0);
    const node = range.commonAncestorContainer;
    const pageEl = (node.nodeType === Node.ELEMENT_NODE ? (node as HTMLElement) : node.parentElement)?.closest(
      '.pdf-page-container'
    ) as HTMLElement | null;

    if (!pageEl) {
      onSelectionChange(null);
      return;
    }

    const pageNum = parseInt(pageEl.getAttribute('data-page-number') || '1', 10);
    const pageRect = pageEl.getBoundingClientRect();
    const rawClientRects = Array.from(range.getClientRects());

    // Filter out zero-width/zero-height boundary leaks, line-break artifacts, and full-container boxes
    const validClientRects = rawClientRects.filter((r) => {
      if (r.width < 3 || r.height < 3) return false;
      if (r.left <= pageRect.left || r.right <= pageRect.left + 2 || r.left >= pageRect.right - 2) return false;
      if (r.width >= pageRect.width * 0.98) return false;
      return true;
    });

    if (validClientRects.length === 0) {
      onSelectionChange(null);
      return;
    }

    const merged = selectionBlocks(validClientRects, pageRect);

    // Skip redundant parent updates (prevents re-render flicker on repeated mouseups)
    const selectionKey = `${pageNum}|${text}|${merged.length}`;
    if (selectionKey === lastSelectionKeyRef.current) return;
    lastSelectionKeyRef.current = selectionKey;

    const minTop = Math.min(...validClientRects.map((r) => r.top));
    const maxBottom = Math.max(...validClientRects.map((r) => r.bottom));
    const minLeft = Math.min(...validClientRects.map((r) => r.left));
    const maxRight = Math.max(...validClientRects.map((r) => r.right));

    const layer = pageEl.querySelector('.textLayer') ?? pageEl;
    const arabic = pdfPassage(range, layer);
    onSelectionChange({
      pageNumber: pageNum,
      text: arabic?.text ?? text,
      around: arabic ? { before: arabic.before, after: arabic.after } : sentenceBeside(range, layer),
      rects: merged,
      boundingRect: {
        top: minTop,
        bottom: maxBottom,
        left: minLeft,
        right: maxRight,
      },
    });
  }, [onSelectionChange]);

  // Filter highlights per page
  const pageHighlights = useMemo(() => {
    const grouped = new Map<number, KnowledgeItemDTO[]>();
    for (const highlight of highlights) {
      const { page } = parseHighlightLocation(highlight.location);
      const existing = grouped.get(page);
      if (existing) existing.push(highlight);
      else grouped.set(page, [highlight]);
    }
    return grouped;
  }, [highlights]);
  const getHighlightsForPage = useCallback((page: number) => pageHighlights.get(page) || EMPTY_HIGHLIGHTS, [pageHighlights]);

  const failed = !isLoadingDoc && !isFileMissing && !passwordPrompt && (Boolean(loadError) || !pdfDoc);
  const numPages = pdfDoc?.numPages ?? 0;

  return (
    <div
      ref={attachScroller}
      onMouseDown={(e) => {
        // A new drag always reports its selection, even when it repeats the last one (the popover may have been closed since).
        if (e.button === 0) lastSelectionKeyRef.current = '';
      }}
      onMouseUp={() => {
        // Defer to next frame so the browser finalizes the Selection before we measure it
        requestAnimationFrame(handleMouseUp);
      }}
      dir="ltr"
      className="pdf-native-viewer-container pdf-viewer-workspace w-full h-full overflow-auto p-4 select-text"
      style={{
        direction: 'ltr',
        unicodeBidi: 'isolate',
        textAlign: 'left',
        scrollbarWidth: 'thin',
        overscrollBehavior: 'contain',
        scrollbarGutter: 'stable',
      }}
    >
      {isLoadingDoc && !passwordPrompt && (instantPreview ? (
        <div className="pdf-viewer-viewport flex flex-col items-center justify-center min-w-full w-max min-h-full" dir="ltr">
          <img
            src={instantPreview.image}
            alt=""
            decoding="sync"
            data-pdf-instant-preview="true"
            className="pdf-page-container relative bg-white shadow-lg rounded-[3px]"
            style={{ width: `${Math.round(instantPreview.width * calculatedScale)}px`, height: `${Math.round(instantPreview.height * calculatedScale)}px` }}
          />
        </div>
      ) : (
        <div className="w-full h-full flex flex-col items-center justify-center text-muted gap-3 select-none" role="status">
          <Loader2 className="w-8 h-8 animate-spin text-pale-sky-500" />
          <span className="text-xs font-bold tracking-wide">{t('loadingNativePdf')}</span>
        </div>
      ))}

      {!isLoadingDoc && isFileMissing && (
        <BookFileMissingScreen
          bookTitle={bookTitle}
          workId={workId}
          formatHint="PDF"
          t={t}
          dir={workspaceDir}
          onRelinked={onRelinked}
          onRemoveFromLibrary={onRemoveFromLibrary}
          onBackToLibrary={onBackToLibrary}
        />
      )}

      {passwordPrompt && (
        <PdfPasswordPrompt
          t={t}
          dir={workspaceDir}
          bookTitle={bookTitle}
          wrong={passwordPrompt.wrong}
          attempt={passwordPrompt.attempt}
          submitting={passwordPrompt.submitting}
          onSubmit={handlePasswordSubmit}
          onBack={onBackToLibrary}
        />
      )}

      {failed && (
        <BookLoadErrorScreen
          t={t}
          dir={workspaceDir}
          onRetry={() => { setLoadError(null); setIsFileMissing(false); setIsLoadingDoc(true); setReloadTick((n) => n + 1); }}
        />
      )}

      {/* 1. Scrolled Continuous View Mode */}
      {!isLoadingDoc && !failed && !passwordPrompt && pdfDoc && viewMode === 'scrolled' && (
        <div
          className="pdf-viewer-viewport min-w-full w-max flex flex-col items-center gap-4"
          dir="ltr"
          style={{ direction: 'ltr', unicodeBidi: 'normal' }}
        >
          {Array.from({ length: numPages }, (_, i) => i + 1).map((pageNum) => {
            const shouldRender =
              visiblePages.has(pageNum) ||
              Math.abs(pageNum - currentPage) <= 2;

            return (
              <PdfScrolledPage
                key={pageNum}
                    active={shouldRender}
                    placeholderWidth={Math.round((pageDimensions.get(pageNum)?.width ?? 595) * calculatedScale)}
                    placeholderHeight={Math.round((pageDimensions.get(pageNum)?.height ?? 842) * calculatedScale)}
                    pdfDoc={pdfDoc}
                    pageNumber={pageNum}
                    scale={calculatedScale}
                    theme={tintPages ? 'dark' : 'paper'}
                    autoCropMargins={autoCropMargins}
                    onPageMeasured={onPageMeasured}
                    onPagePainted={onPagePainted}
                    naturalSize={pageDimensions.get(pageNum)}
                    pageHighlights={getHighlightsForPage(pageNum)}
                    cardMarkIds={cardMarkIds}
                    activeSelectionRects={
                      activeSelectionInfo && activeSelectionInfo.pageNumber === pageNum
                        ? activeSelectionInfo.rects
                        : undefined
                    }
                    onHighlightClick={onHighlightClick}
                    onPictureMenu={onPictureMenu}
                    direction={direction}
                    ocrPageResult={ocrPages?.get(pageNum) ?? null}
                    ocrShowDebug={ocrShowDebug}
                    activeOcrWordIndex={currentPage === pageNum ? activeOcrWordIndex : null}
                    onOcrWordClick={onOcrWordClick}
                  />
            );
          })}
        </div>
      )}

      {/* 2. Dual-Page Book Spread Mode */}
      {!isLoadingDoc && !failed && !passwordPrompt && pdfDoc && viewMode === 'two-column' && (
        <div
          className="pdf-viewer-viewport flex items-center justify-center gap-6 min-w-full w-max min-h-full"
          dir={direction}
          style={{ direction }}
        >
          {/* Column 1 (Right in RTL, Left in LTR) */}
          <PdfPageItem
            key={currentPage}
            pdfDoc={pdfDoc}
            pageNumber={currentPage}
            scale={calculatedScale}
            theme={tintPages ? 'dark' : 'paper'}
            autoCropMargins={autoCropMargins}
            onPagePainted={onPagePainted}
            naturalSize={fitSize}
            pageHighlights={getHighlightsForPage(currentPage)}
            cardMarkIds={cardMarkIds}
            activeSelectionRects={
              activeSelectionInfo && activeSelectionInfo.pageNumber === currentPage
                ? activeSelectionInfo.rects
                : undefined
            }
            onHighlightClick={onHighlightClick}
            onPictureMenu={onPictureMenu}
            direction={direction}
            ocrPageResult={ocrPages?.get(currentPage) ?? null}
            ocrShowDebug={ocrShowDebug}
            activeOcrWordIndex={activeOcrWordIndex}
            onOcrWordClick={onOcrWordClick}
          />

          {/* Column 2 (Left in RTL, Right in LTR) */}
          {currentPage + 1 <= numPages && (
            <PdfPageItem
              key={currentPage + 1}
              pdfDoc={pdfDoc}
              pageNumber={currentPage + 1}
              scale={calculatedScale}
              theme={tintPages ? 'dark' : 'paper'}
              autoCropMargins={autoCropMargins}
              onPagePainted={onPagePainted}
              pageHighlights={getHighlightsForPage(currentPage + 1)}
              cardMarkIds={cardMarkIds}
              activeSelectionRects={
                activeSelectionInfo && activeSelectionInfo.pageNumber === currentPage + 1
                  ? activeSelectionInfo.rects
                  : undefined
              }
              onHighlightClick={onHighlightClick}
              onPictureMenu={onPictureMenu}
              direction={direction}
              ocrPageResult={ocrPages?.get(currentPage + 1) ?? null}
              ocrShowDebug={ocrShowDebug}
              activeOcrWordIndex={null}
              onOcrWordClick={onOcrWordClick}
            />
          )}
        </div>
      )}

      {/* 3. Single Page Mode */}
      {!isLoadingDoc && !failed && !passwordPrompt && pdfDoc && viewMode === 'single' && (
        <div
          className="pdf-viewer-viewport flex flex-col items-center justify-center min-w-full w-max min-h-full"
          dir="ltr"
          style={{ direction: 'ltr', unicodeBidi: 'normal' }}
        >
          <PdfPageItem
            key={currentPage}
            pdfDoc={pdfDoc}
            pageNumber={currentPage}
            scale={calculatedScale}
            theme={tintPages ? 'dark' : 'paper'}
            autoCropMargins={autoCropMargins}
            onPagePainted={onPagePainted}
            naturalSize={fitSize}
            pageHighlights={getHighlightsForPage(currentPage)}
            cardMarkIds={cardMarkIds}
            activeSelectionRects={
              activeSelectionInfo && activeSelectionInfo.pageNumber === currentPage
                ? activeSelectionInfo.rects
                : undefined
            }
            onHighlightClick={onHighlightClick}
            onPictureMenu={onPictureMenu}
            direction={direction}
            ocrPageResult={ocrPages?.get(currentPage) ?? null}
            ocrShowDebug={ocrShowDebug}
            activeOcrWordIndex={activeOcrWordIndex}
            onOcrWordClick={onOcrWordClick}
          />
        </div>
      )}
    </div>
  );
};

export const PdfNativeViewer = React.memo(PdfNativeViewerComponent);
