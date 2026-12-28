import * as pdfjsLib from 'pdfjs-dist';
import { openPdfByteSource, type PdfByteSource } from '../../../shared/pdf-byte-source';
import { PdfRasterClient, type PdfPageInfo } from '../../../shared/pdf-raster-client';
import { pagePictures, type PagePicture } from '../../../shared/reader-picture';
import { extractForeignMarkupAnnotations, renderWithoutOwned, type PdfEmbeddedMark, type RawPdfAnnotation } from '../../../shared/pdf-owned-annotations';
import { isDocxViewPdfUrl, normalizeDocxPdfTextContent } from '../../../shared/utils/pdf-page-text';
import { PdfPasswordError } from '../../../shared/pdf-password';

export interface PdfOutlineEntry { title: string; page: number; items: PdfOutlineEntry[] }
type TextContent = Awaited<ReturnType<pdfjsLib.PDFPageProxy['getTextContent']>>;

let pdfWorkerInstance: Worker | null = null;
let pdfWorkerInitPromise: Promise<Worker | null> | null = null;
let spareHost: Worker | null = null;

const assetsUrl = () => new URL('./vendor/pdfjs/', window.location.href);
const rasterSupported = () => typeof Worker !== 'undefined' && typeof OffscreenCanvas !== 'undefined';
const localScheme = (url: string) => /^(baglib-asset|local-pdf):/iu.test(url);

function createHost(): Worker {
  const assets = assetsUrl();
  const host = new Worker(new URL('pdf.raster.worker.mjs', assets), { type: 'module' });
  host.postMessage({ type: 'warm', assets: assets.href });
  return host;
}

/** Keeps one started host ready, so opening a book costs a message rather than worker and parser startup. */
export function warmPdfRasterHost(): void {
  if (typeof window === 'undefined' || spareHost || !rasterSupported()) return;
  try { spareHost = createHost(); } catch { spareHost = null; }
}

function takeHost(): Worker {
  const host = spareHost ?? createHost();
  spareHost = null;
  const replace = () => warmPdfRasterHost();
  if (typeof requestIdleCallback === 'function') requestIdleCallback(replace, { timeout: 2000 });
  else setTimeout(replace, 1000);
  return host;
}

/**
 * Instantiates a Blob-backed PDF.js core worker for documents that cannot use the raster host.
 * This eliminates dynamic import() CORS and origin failures in both dev and packaged Electron.
 */
export async function ensurePdfWorker(): Promise<Worker | null> {
  if (typeof window === 'undefined') return null;
  if (pdfjsLib.GlobalWorkerOptions.workerPort) return pdfjsLib.GlobalWorkerOptions.workerPort as Worker;
  if (pdfWorkerInstance) {
    pdfjsLib.GlobalWorkerOptions.workerPort = pdfWorkerInstance;
    return pdfWorkerInstance;
  }
  if (pdfWorkerInitPromise) return pdfWorkerInitPromise;
  pdfWorkerInitPromise = (async () => {
    try {
      const bundleUrl = '/vendor/pdfjs/pdf.worker.bundle.js';
      const mjsUrl = '/vendor/pdfjs/pdf.worker.min.mjs';
      // First preference: classic IIFE bundle which never fails with module syntax errors
      const testBundle = await fetch(bundleUrl, { method: 'HEAD' }).catch(() => null);
      const chosenUrl = testBundle?.ok ? bundleUrl : mjsUrl;
      const response = await fetch(chosenUrl);
      if (!response.ok) throw new Error(`Failed to fetch PDF worker from ${chosenUrl}: ${response.status} ${response.statusText}`);
      const blob = new Blob([await response.text()], { type: 'text/javascript' });
      const blobUrl = URL.createObjectURL(blob);
      const worker = chosenUrl.endsWith('.mjs') ? new Worker(blobUrl, { type: 'module' }) : new Worker(blobUrl);
      pdfjsLib.GlobalWorkerOptions.workerPort = worker;
      pdfWorkerInstance = worker;
      return worker;
    } catch (err) {
      console.warn('[PdfViewDocument] Blob worker initialization fallback:', err);
      // Classic IIFE workerSrc executes safely in a classic worker context without import/export errors
      pdfjsLib.GlobalWorkerOptions.workerSrc = '/vendor/pdfjs/pdf.worker.bundle.js';
      return null;
    }
  })();
  return pdfWorkerInitPromise;
}

class LocalPdfRangeTransport extends pdfjsLib.PDFDataRangeTransport {
  constructor(private source: PdfByteSource, private signal: AbortSignal, private cancel: () => void, private fail: (error: unknown) => void) {
    super(source.length, source.initialData, false);
  }
  requestDataRange(begin: number, end: number): void {
    void this.source.read(begin, end).then(data => {
      if (!this.signal.aborted) this.onDataRange(begin, data);
    }).catch(error => { if (!this.signal.aborted) this.fail(error); });
  }
  abort(): void { this.cancel(); }
}

async function openRendererDocument(url: string, signal: AbortController, onSourceFailed: () => void, password?: string): Promise<{ task: ReturnType<typeof pdfjsLib.getDocument>; document: pdfjsLib.PDFDocumentProxy }> {
  const [, byteSource] = await Promise.all([
    ensurePdfWorker(),
    localScheme(url) ? openPdfByteSource(url, signal.signal).catch(() => undefined) : Promise.resolve(undefined),
  ]);
  if (signal.signal.aborted) throw new Error('cancelled');

  const openWithParams = async (useRangeTransport: boolean): Promise<{ task: ReturnType<typeof pdfjsLib.getDocument>; document: pdfjsLib.PDFDocumentProxy }> => {
    let rejectRange: ((error: unknown) => void) | undefined;
    let opened = false;
    const rangeFailure = new Promise<never>((_, reject) => { rejectRange = reject; });
    void rangeFailure.catch(() => undefined);
    const range = useRangeTransport && byteSource ? new LocalPdfRangeTransport(byteSource, signal.signal, () => signal.abort(), error => {
      rejectRange?.(error);
      if (opened) onSourceFailed();
    }) : undefined;
    const chunkSize = byteSource && byteSource.length >= 16 * 1024 * 1024 ? 524288 : 262144;
    const task = pdfjsLib.getDocument({
      url,
      ...(password !== undefined ? { password } : {}),
      ...(range ? { range, length: byteSource!.length } : {}),
      rangeChunkSize: chunkSize,
      disableAutoFetch: true,
      disableStream: Boolean(range),
      useSystemFonts: true,
      cMapUrl: '/vendor/pdfjs/cmaps/',
      cMapPacked: true,
      standardFontDataUrl: '/vendor/pdfjs/standard_fonts/',
    });
    let destruction: Promise<void> | undefined;
    const destroy = () => destruction ||= task.destroy();
    const cancel = () => { rejectRange?.(new Error('cancelled')); void destroy().catch(() => undefined); };
    signal.signal.addEventListener('abort', cancel, { once: true });
    if (signal.signal.aborted) cancel();
    try {
      const document = await Promise.race([task.promise, rangeFailure]);
      opened = true;
      return { task, document };
    } catch (error) {
      await destroy().catch(() => undefined);
      throw error;
    } finally { signal.signal.removeEventListener('abort', cancel); }
  };

  try {
    return await openWithParams(Boolean(byteSource));
  } catch (error) {
    const errName = error instanceof Error ? error.name : '';
    if (signal.signal.aborted || errName === 'PasswordException' || !byteSource) {
      throw error;
    }
    // High-quality or non-linearized PDFs can occasionally reject strict range reads; retry direct streaming without reducing quality.
    console.warn('[PdfViewDocument] Range transport open failed, retrying direct stream:', error);
    return openWithParams(false);
  }
}

function plainPageInfo(page: pdfjsLib.PDFPageProxy): PdfPageInfo {
  const viewport = page.getViewport({ scale: 1 });
  return { width: viewport.width, height: viewport.height, rotation: viewport.rotation, rawDims: viewport.rawDims as PdfPageInfo['rawDims'] };
}

/**
 * The one parser pipeline behind an open book. It normally lives in the raster host, where parsing and
 * painting never touch the renderer thread. A renderer-side PDF.js document opens only when the host is
 * unavailable, or lazily for a page whose content the host cannot draw, and it dies with this object.
 */
export class PdfViewDocument {
  private fallback?: ReturnType<typeof openRendererDocument>;
  private controller = new AbortController();
  private pages = new Map<number, Promise<PdfPageInfo>>();
  private pageAnnotations = new Map<number, Promise<PdfEmbeddedMark[]>>();
  private destroyed = false;
  private password?: string;
  /** True when a password was supplied to open this document (never persist preview images for it). */
  readonly requiredPassword: boolean;

  private constructor(private url: string, readonly numPages: number, private client: PdfRasterClient | null, private onSourceFailed: () => void, firstPage?: PdfPageInfo, password?: string) {
    if (firstPage) this.pages.set(1, Promise.resolve(firstPage));
    this.password = password;
    this.requiredPassword = Boolean(password);
  }

  /** Where the document comes from (KEY-638: the modesty filter remembers its pages by it). */
  get address(): string { return this.url; }

  /** Aborted synchronously when this document closes; children share its lifetime. */
  get signal(): AbortSignal { return this.controller.signal; }

  get usesRasterHost(): boolean { return Boolean(this.client?.ready); }

  static async open(url: string, signal: AbortSignal, onSourceFailed: () => void, options?: { password?: string }): Promise<PdfViewDocument> {
    if (signal.aborted) throw new Error('cancelled');
    const password = options?.password;
    if (rasterSupported() && localScheme(url)) {
      const assets = assetsUrl();
      const client = new PdfRasterClient(takeHost(), url, assets.href, { timeoutMs: 45000, renderTimeoutMs: 90000, onSourceFailed, ...(password !== undefined ? { password } : {}) });
      const abort = () => client.dispose();
      signal.addEventListener('abort', abort, { once: true });
      const ready = await client.whenReady;
      signal.removeEventListener('abort', abort);
      if (signal.aborted) throw new Error('cancelled');
      if (ready) return new PdfViewDocument(url, ready.pages, client, onSourceFailed, ready.firstPage, password);
      if (client.passwordError !== null) {
        throw new PdfPasswordError(client.passwordError === 2 ? 'incorrect' : 'needed');
      }
    }
    const created = new PdfViewDocument(url, 0, null, onSourceFailed, undefined, password);
    const abort = () => { void created.destroy(); };
    signal.addEventListener('abort', abort, { once: true });
    try {
      const { document } = await created.rendererDocument();
      if (signal.aborted) { await created.destroy(); throw new Error('cancelled'); }
      return Object.assign(created, { numPages: document.numPages });
    } finally { signal.removeEventListener('abort', abort); }
  }

  private rendererDocument(): ReturnType<typeof openRendererDocument> {
    if (this.destroyed) return Promise.reject(new Error('cancelled'));
    this.fallback ||= openRendererDocument(this.url, this.controller, this.onSourceFailed, this.password);
    return this.fallback;
  }

  pageInfo(page: number): Promise<PdfPageInfo> {
    if (this.destroyed) return Promise.reject(new Error('cancelled'));
    let info = this.pages.get(page);
    if (!info) {
      info = this.client?.ready ? this.client.call<PdfPageInfo>('page-info', page) : this.rendererDocument().then(async ({ document }) => plainPageInfo(await document.getPage(page)));
      info.catch(() => this.pages.delete(page));
      this.pages.set(page, info);
    }
    return info;
  }

  /** A page, or only a region of it (in pixels of the page at this scale). */
  async render(page: number, scale: number, dpr: number, signal: AbortSignal, region?: { x: number; y: number; width: number; height: number }, hiddenIds?: readonly string[]): Promise<ImageBitmap | null> {
    if (this.destroyed || signal.aborted) return null;
    const bitmap = this.client?.ready ? await this.client.render(page, scale, dpr, signal, region, hiddenIds) : null;
    if (signal.aborted || this.destroyed) { bitmap?.close(); return null; }
    if (bitmap) return bitmap;
    const { document } = await this.rendererDocument();
    if (signal.aborted || this.destroyed) return null;
    const pdfPage = await document.getPage(page);
    const viewport = pdfPage.getViewport({ scale, offsetX: -(region?.x ?? 0), offsetY: -(region?.y ?? 0) });
    const rawW = region?.width ?? viewport.width;
    const rawH = region?.height ?? viewport.height;
    const maxFallbackPixels = 24 * 1024 * 1024;
    let effectiveDpr = dpr;
    if (rawW * rawH * effectiveDpr * effectiveDpr > maxFallbackPixels) {
      effectiveDpr = Math.max(0.25, Math.sqrt(maxFallbackPixels / Math.max(1, rawW * rawH)));
    }
    const targetW = Math.max(1, Math.floor(rawW * effectiveDpr));
    const targetH = Math.max(1, Math.floor(rawH * effectiveDpr));
    const annotations = await renderWithoutOwned(document, pdfPage, hiddenIds?.length ? new Set(hiddenIds) : undefined);
    if (signal.aborted || this.destroyed) return null;

    const renderToSurface = async (useHtmlCanvas: boolean): Promise<ImageBitmap | null> => {
      const surface = useHtmlCanvas && typeof window !== 'undefined' && typeof window.document !== 'undefined'
        ? Object.assign(window.document.createElement('canvas'), { width: targetW, height: targetH })
        : new OffscreenCanvas(targetW, targetH);
      const context = surface.getContext('2d') as CanvasRenderingContext2D | OffscreenCanvasRenderingContext2D | null;
      if (!context) throw new Error('engine-failed');
      context.setTransform(effectiveDpr, 0, 0, effectiveDpr, 0, 0);
      const task = pdfPage.render({ canvasContext: context as CanvasRenderingContext2D, viewport, ...annotations });
      const cancel = () => task.cancel();
      signal.addEventListener('abort', cancel, { once: true });
      this.signal.addEventListener('abort', cancel, { once: true });
      try {
        await task.promise;
        if (signal.aborted || this.destroyed) return null;
        if (surface instanceof OffscreenCanvas) return surface.transferToImageBitmap();
        return await createImageBitmap(surface);
      } finally {
        signal.removeEventListener('abort', cancel);
        this.signal.removeEventListener('abort', cancel);
      }
    };

    try {
      return await renderToSurface(false);
    } catch (error) {
      if ((error as Error).name === 'RenderingCancelledException') return null;
      if (signal.aborted || this.destroyed) return null;
      // Fallback to a regular HTML canvas if OffscreenCanvas fails (e.g. complex blend modes or GPU context issues)
      try {
        return await renderToSurface(true);
      } catch (fallbackError) {
        if ((fallbackError as Error).name === 'RenderingCancelledException') return null;
        throw fallbackError;
      }
    }
  }

  /** The pictures a page draws and where they are (KEY-508). */
  async pictures(page: number): Promise<PagePicture[]> {
    if (this.destroyed) throw new Error('cancelled');
    if (this.client?.ready) return this.client.call<PagePicture[]>('pictures', page);
    const { document } = await this.rendererDocument();
    const proxy = await document.getPage(page);
    const operators = await proxy.getOperatorList();
    return pagePictures(operators.fnArray, operators.argsArray, pdfjsLib.OPS, proxy.getViewport({ scale: 1 })).pictures;
  }

  /** A picture at its own size; one that is not kept as a picture is taken from the drawn page. */
  async picture(page: number, index: number): Promise<Blob> {
    if (this.client?.ready) {
      const own = await this.client.call<{ bytes: ArrayBuffer; type: string } | null>('picture', page, index).catch(() => null);
      if (own) return new Blob([own.bytes], { type: own.type });
    }
    const found = (await this.pictures(page))[index];
    if (!found) throw new Error('no-picture');
    const info = await this.pageInfo(page);
    const shown = { width: info.width * found.width / 100, height: info.height * found.height / 100 };
    const scale = Math.min(12, Math.max(2, (found.pixelWidth || shown.width * 3) / shown.width), Math.sqrt(24_000_000 / (shown.width * shown.height)));
    const region = { x: info.width * found.x / 100 * scale, y: info.height * found.y / 100 * scale, width: Math.max(1, Math.floor(shown.width * scale)), height: Math.max(1, Math.floor(shown.height * scale)) };
    const bitmap = await this.render(page, scale, 1, this.signal, region);
    if (!bitmap) throw new Error('no-picture');
    const canvas = new OffscreenCanvas(bitmap.width, bitmap.height);
    canvas.getContext('2d')!.drawImage(bitmap, 0, 0);
    bitmap.close();
    return canvas.convertToBlob({ type: 'image/png' });
  }

  async annotations(page: number): Promise<PdfEmbeddedMark[]> {
    if (this.destroyed) return [];
    let cached = this.pageAnnotations.get(page);
    if (!cached) {
      cached = (this.client?.ready
        ? this.client.call<PdfEmbeddedMark[]>('annotations', page)
        : this.rendererDocument().then(async ({ document }) => {
            const pdfPage = await document.getPage(page);
            const raw = await pdfPage.getAnnotations({ intent: 'display' }) as RawPdfAnnotation[];
            return extractForeignMarkupAnnotations(page, raw, pdfPage.getViewport({ scale: 1 }));
          })
      ).catch(() => []);
      this.pageAnnotations.set(page, cached);
    }
    return cached;
  }

  async textContent(page: number): Promise<TextContent> {
    if (this.destroyed) throw new Error('cancelled');
    const raw = this.client?.ready
      ? await this.client.call<TextContent>('text', page)
      : await (await (await this.rendererDocument()).document.getPage(page)).getTextContent();
    return isDocxViewPdfUrl(this.url) ? normalizeDocxPdfTextContent(raw) : raw;
  }

  async outline(): Promise<PdfOutlineEntry[]> {
    if (this.destroyed) throw new Error('cancelled');
    if (this.client?.ready) return this.client.call<PdfOutlineEntry[]>('outline');
    const { document } = await this.rendererDocument();
    const convert = async (items: Awaited<ReturnType<typeof document.getOutline>> | null): Promise<PdfOutlineEntry[]> => Promise.all((items ?? []).map(async item => {
      let page = 1;
      try {
        const destination = typeof item.dest === 'string' ? await document.getDestination(item.dest) : item.dest;
        if (Array.isArray(destination) && destination[0]) page = await document.getPageIndex(destination[0]) + 1;
      } catch { /* an unresolved destination keeps its entry on page one */ }
      return { title: (item.title || '').trim(), page, items: await convert(item.items) };
    }));
    return convert(await document.getOutline());
  }

  async destroy(): Promise<void> {
    if (this.destroyed) return;
    this.destroyed = true;
    this.password = undefined;
    this.controller.abort();
    this.client?.dispose();
    this.pages.clear();
    this.pageAnnotations.clear();
    const fallback = this.fallback;
    if (fallback) await fallback.then(({ task }) => task.destroy()).catch(() => undefined);
  }
}
