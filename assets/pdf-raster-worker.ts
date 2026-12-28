import * as pdfjs from 'pdfjs-dist';
import { openPdfByteSource, type PdfByteSource } from '../src/shared/pdf-byte-source';
import { pagePictures, type PictureSource } from '../src/shared/reader-picture';
import { extractForeignMarkupAnnotations, renderWithoutOwned, type RawPdfAnnotation } from '../src/shared/pdf-owned-annotations';

const scope = globalThis as unknown as { fonts: FontFaceSet; postMessage: (message: unknown, transfer?: Transferable[]) => void; onmessage: ((event: MessageEvent) => void) | null };
let documentTask: ReturnType<typeof pdfjs.getDocument> | undefined;
let documentReady: Promise<pdfjs.PDFDocumentProxy> | undefined;
let controller: AbortController | undefined;
let renderTask: pdfjs.RenderTask | undefined;
let activeId: number | undefined;
const cancelled = new Set<number>();
const pending = new Set<number>();
let canvas: OffscreenCanvas | undefined;
let queue = Promise.resolve();
let coreWorker: Worker | undefined;
let disposed = false;

class WorkerFilters {
  addFilter() { throw new Error('unsupported-worker-filter'); }
  addHCMFilter() { throw new Error('unsupported-worker-filter'); }
  addAlphaFilter() { throw new Error('unsupported-worker-filter'); }
  addLuminosityFilter() { throw new Error('unsupported-worker-filter'); }
  addHighlightHCMFilter() { throw new Error('unsupported-worker-filter'); }
  destroy() {}
}

class WorkerRange extends pdfjs.PDFDataRangeTransport {
  constructor(private source: PdfByteSource, private signal: AbortSignal, private fail: (error: unknown) => void) {
    super(source.length, source.initialData, false);
  }
  requestDataRange(begin: number, end: number): void {
    void this.source.read(begin, end).then(data => { if (!this.signal.aborted) this.onDataRange(begin, data); }).catch(error => { if (!this.signal.aborted) this.fail(error); });
  }
}

/** Loading the parser ahead of time is what lets a warm host open a book without paying worker startup. */
function warmCore(assets: string): Worker {
  if (!coreWorker) {
    coreWorker = new Worker(new URL('pdf.worker.min.mjs', assets), { type: 'module' });
    pdfjs.GlobalWorkerOptions.workerPort = coreWorker;
  }
  return coreWorker;
}

async function initialize(url: string, assets: string, password?: string): Promise<pdfjs.PDFDocumentProxy> {
  controller = new AbortController();
  warmCore(assets);
  const ownerDocument = { fonts: scope.fonts, createElement: (tag: string) => {
    if (tag !== 'canvas') throw new Error('unsupported-worker-dom');
    return new OffscreenCanvas(1, 1);
  } } as unknown as Document;
  let rejectRange!: (error: unknown) => void;
  const failure = new Promise<never>((_, reject) => { rejectRange = reject; });
  void failure.catch(() => undefined);
  const source = await openPdfByteSource(url, controller.signal);
  if (disposed) throw new Error('cancelled');
  const range = new WorkerRange(source, controller.signal, error => {
    rejectRange(error);
    scope.postMessage({ type: 'source-failed', error: String(error) });
  });
  const chunkSize = source.length >= 16 * 1024 * 1024 ? 524288 : 262144;
  documentTask = pdfjs.getDocument({
    range,
    length: source.length,
    url: new URL(url),
    ...(password !== undefined ? { password } : {}),
    ownerDocument,
    FilterFactory: WorkerFilters,
    useWorkerFetch: true,
    useSystemFonts: true,
    disableAutoFetch: true,
    disableStream: true,
    rangeChunkSize: chunkSize,
    cMapUrl: new URL('cmaps/', assets).href,
    cMapPacked: true,
    standardFontDataUrl: new URL('standard_fonts/', assets).href,
  });
  return Promise.race([documentTask.promise, failure]);
}

async function pageInfo(document: pdfjs.PDFDocumentProxy, number: number) {
  const viewport = (await document.getPage(number)).getViewport({ scale: 1 });
  return { width: viewport.width, height: viewport.height, rotation: viewport.rotation, rawDims: viewport.rawDims };
}

type RawOutline = Awaited<ReturnType<pdfjs.PDFDocumentProxy['getOutline']>>;
async function outline(document: pdfjs.PDFDocumentProxy, items: RawOutline | null): Promise<unknown[]> {
  const result: unknown[] = [];
  for (const item of items ?? []) {
    let page = 1;
    try {
      const destination = typeof item.dest === 'string' ? await document.getDestination(item.dest) : item.dest;
      if (Array.isArray(destination) && destination[0]) page = await document.getPageIndex(destination[0]) + 1;
    } catch { /* an unresolved destination keeps its entry on page one */ }
    result.push({ title: (item.title || '').trim(), page, items: await outline(document, item.items) });
  }
  return result;
}

const pictureSources = new Map<number, PictureSource[]>();
async function pictures(document: pdfjs.PDFDocumentProxy, number: number) {
  const page = await document.getPage(number);
  const operators = await page.getOperatorList();
  const found = pagePictures(operators.fnArray, operators.argsArray, pdfjs.OPS, page.getViewport({ scale: 1 }));
  if (pictureSources.size > 20) {
    const oldest = pictureSources.keys().next().value;
    if (oldest !== undefined) pictureSources.delete(oldest);
  }
  pictureSources.set(number, found.sources);
  return found.pictures;
}

/** A picture at its own size, or null when it can only be taken from the drawn page. */
async function picture(document: pdfjs.PDFDocumentProxy, number: number, index: number): Promise<{ bytes: ArrayBuffer; type: string } | null> {
  if (!pictureSources.has(number)) await pictures(document, number);
  const source = pictureSources.get(number)?.[index];
  if (!source || source.kind === 'mask') return null;
  const page = await document.getPage(number);
  let data = source.kind === 'inline' ? source.data : null;
  if (source.kind === 'object') {
    await page.getOperatorList();
    const store = (source.id.startsWith('g_') ? page.commonObjs : page.objs) as unknown as { get(id: string, callback: (value: unknown) => void): void };
    data = await Promise.race([new Promise(resolve => store.get(source.id, resolve)), new Promise(resolve => setTimeout(() => resolve(null), 8000))]);
  }
  const image = data as { width: number; height: number; bitmap?: ImageBitmap; data?: Uint8Array | Uint8ClampedArray; kind?: number } | null;
  if (!image?.width || !image.height || image.width * image.height > 120_000_000) return null;
  const target = new OffscreenCanvas(image.width, image.height);
  const context = target.getContext('2d');
  if (!context) return null;
  if (image.bitmap) context.drawImage(image.bitmap, 0, 0);
  else if (image.data) {
    const pixels = context.createImageData(image.width, image.height), out = pixels.data, from = image.data;
    if (image.kind === pdfjs.ImageKind.RGBA_32BPP) out.set(from.subarray(0, out.length));
    else if (image.kind === pdfjs.ImageKind.RGB_24BPP) for (let i = 0, j = 0; j < out.length; i += 3, j += 4) { out[j] = from[i]; out[j + 1] = from[i + 1]; out[j + 2] = from[i + 2]; out[j + 3] = 255; }
    else if (image.kind === pdfjs.ImageKind.GRAYSCALE_1BPP) {
      const row = (image.width + 7) >> 3;
      for (let y = 0; y < image.height; y++) for (let x = 0; x < image.width; x++) { const value = from[y * row + (x >> 3)] & (0x80 >> (x & 7)) ? 255 : 0, j = (y * image.width + x) * 4; out[j] = out[j + 1] = out[j + 2] = value; out[j + 3] = 255; }
    } else return null;
    context.putImageData(pixels, 0, 0);
  } else return null;
  const blob = await target.convertToBlob({ type: 'image/png' });
  return { bytes: await blob.arrayBuffer(), type: 'image/png' };
}

async function pageAnnotations(document: pdfjs.PDFDocumentProxy, number: number) {
  try {
    const page = await document.getPage(number);
    const raw = await page.getAnnotations({ intent: 'display' }) as RawPdfAnnotation[];
    return extractForeignMarkupAnnotations(number, raw, page.getViewport({ scale: 1 }));
  } catch {
    return [];
  }
}

async function call(document: pdfjs.PDFDocumentProxy, method: string, page: number, index = 0): Promise<unknown> {
  if (method === 'pictures') return pictures(document, page);
  if (method === 'picture') return picture(document, page, index);
  if (method === 'annotations') return pageAnnotations(document, page);
  if (method === 'page-info') return pageInfo(document, page);
  if (method === 'text') return (await document.getPage(page)).getTextContent();
  if (method === 'outline') return outline(document, await document.getOutline());
  throw new Error('invalid-request');
}

scope.onmessage = event => {
  const message = event.data;
  if (disposed) return;
  if (message.type === 'warm') {
    warmCore(message.assets);
  } else if (message.type === 'init') {
    documentReady = initialize(message.url, message.assets, typeof message.password === 'string' ? message.password : undefined);
    void documentReady.then(async document => scope.postMessage({ type: 'ready', pages: document.numPages, firstPage: await pageInfo(document, 1) }))
      .catch(error => {
        const err = error as { name?: string; code?: number } | null;
        if (err?.name === 'PasswordException') {
          scope.postMessage({ type: 'password-error', code: err.code === 2 ? 2 : 1 });
          return;
        }
        scope.postMessage({ type: 'error', error: String(error) });
      });
  } else if (message.type === 'call') {
    void Promise.resolve(documentReady).then(document => {
      if (!document) throw new Error('invalid-request');
      return call(document, message.method, message.page, message.index);
    }).then(value => scope.postMessage({ type: 'result', id: message.id, value }), error => scope.postMessage({ type: 'call-error', id: message.id, error: String(error) }));
  } else if (message.type === 'cancel') {
    if (!pending.has(message.id)) return;
    cancelled.add(message.id);
    if (activeId === message.id) renderTask?.cancel();
  } else if (message.type === 'render') {
    pending.add(message.id);
    queue = queue.then(async () => {
      try {
        if (disposed || !documentReady || cancelled.has(message.id)) return;
        activeId = message.id;
        const document = await documentReady;
        const page = await document.getPage(message.page);
        if (disposed || cancelled.has(message.id)) return;
        const region = message.region as { x: number; y: number; width: number; height: number } | undefined;
        const viewport = page.getViewport({ scale: message.scale, offsetX: -(region?.x ?? 0), offsetY: -(region?.y ?? 0) });
        const rawW = region?.width ?? viewport.width;
        const rawH = region?.height ?? viewport.height;
        const maxPixels = 32 * 1024 * 1024;
        let effectiveDpr = message.dpr;
        if (rawW * rawH * effectiveDpr * effectiveDpr > maxPixels) {
          effectiveDpr = Math.max(0.25, Math.sqrt(maxPixels / Math.max(1, rawW * rawH)));
        }
        const width = Math.max(1, Math.floor(rawW * effectiveDpr));
        const height = Math.max(1, Math.floor(rawH * effectiveDpr));
        canvas ||= new OffscreenCanvas(width, height);
        if (canvas.width !== width) canvas.width = width;
        if (canvas.height !== height) canvas.height = height;
        const context = canvas.getContext('2d');
        if (!context) throw new Error('unsupported-worker-canvas');
        context.setTransform(effectiveDpr, 0, 0, effectiveDpr, 0, 0);
        const hiddenIds = Array.isArray(message.hiddenIds) && message.hiddenIds.length
          ? new Set<string>(message.hiddenIds.map((v: unknown) => String(v)))
          : undefined;
        const annotations = await renderWithoutOwned(document, page, hiddenIds);
        if (disposed || cancelled.has(message.id)) return;
        renderTask = page.render({ canvasContext: context as unknown as CanvasRenderingContext2D, viewport, ...annotations });
        await renderTask.promise;
        if (disposed || cancelled.has(message.id)) return;
        const bitmap = canvas.transferToImageBitmap();
        scope.postMessage({ type: 'bitmap', id: message.id, bitmap }, [bitmap]);
      } catch (error) {
        if (!disposed && !cancelled.has(message.id)) scope.postMessage({ type: 'error', id: message.id, error: String(error) });
      } finally {
        cancelled.delete(message.id);
        pending.delete(message.id);
        renderTask = undefined;
        activeId = undefined;
      }
    });
  } else if (message.type === 'dispose') {
    disposed = true;
    controller?.abort();
    renderTask?.cancel();
    void (async () => {
      let timer: ReturnType<typeof setTimeout> | undefined;
      try {
        await Promise.race([
          documentTask?.destroy(),
          new Promise<void>(resolve => { timer = setTimeout(resolve, 200); }),
        ]);
      } catch { /* A failed parser still needs its owned worker terminated. */ }
      finally {
        clearTimeout(timer);
        coreWorker?.terminate();
        if (canvas) { canvas.width = 0; canvas.height = 0; }
      }
    })();
  }
};
