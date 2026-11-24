import React, { useEffect, useRef, useState } from 'react';
import { createRoot } from 'react-dom/client';
import { PdfNativeViewer } from '../../src/renderer/components/reader/PdfNativeViewer';
import { PdfPageThumbnail } from '../../src/renderer/components/reader/PdfPageThumbnail';
import { PdfViewDocument } from '../../src/renderer/libs/reader/pdf-view-document';
import { PdfBitmapCache } from '../../src/shared/pdf-bitmap-cache';
import { useWorkspace } from './workspace';

const cacheState = {
  active: new Map<object, { pages: number; bytes: number }>(),
  maxPages: 25,
  maxBytes: 128 * 1024 * 1024,
  peakPages: 0,
  peakBytes: 0,
  currentPages: 0,
  currentBytes: 0,
  disposedCount: 0,
};

function syncCacheTotals() {
  let pages = 0;
  let bytes = 0;
  for (const entry of cacheState.active.values()) {
    pages += entry.pages;
    bytes += entry.bytes;
  }
  cacheState.currentPages = pages;
  cacheState.currentBytes = bytes;
  if (pages > cacheState.peakPages) cacheState.peakPages = pages;
  if (bytes > cacheState.peakBytes) cacheState.peakBytes = bytes;
}

const originalCacheSet = PdfBitmapCache.prototype.set;
PdfBitmapCache.prototype.set = function (key, bitmap) {
  originalCacheSet.call(this, key, bitmap);
  const internal = this as unknown as { entries?: Map<string, unknown>; bytes?: number; maxPages?: number; maxBytes?: number };
  if (typeof internal.maxPages === 'number') cacheState.maxPages = internal.maxPages;
  if (typeof internal.maxBytes === 'number') cacheState.maxBytes = internal.maxBytes;
  cacheState.active.set(this, { pages: internal.entries?.size ?? 0, bytes: internal.bytes ?? 0 });
  syncCacheTotals();
};

const originalCacheDispose = PdfBitmapCache.prototype.dispose;
PdfBitmapCache.prototype.dispose = function () {
  originalCacheDispose.call(this);
  cacheState.active.delete(this);
  cacheState.disposedCount++;
  syncCacheTotals();
};

const stats = {
  renders: 0,
  rendersAfterClose: 0,
  dispatches: 0,
  dispatchesAfterDispose: 0,
  destroyed: 0,
  documents: 0,
  errors: [] as string[],
};

const originalRender = PdfViewDocument.prototype.render;
PdfViewDocument.prototype.render = function (...args) {
  stats.renders++;
  if (this.signal.aborted) stats.rendersAfterClose++;
  return originalRender.apply(this, args);
};

const originalDestroy = PdfViewDocument.prototype.destroy;
PdfViewDocument.prototype.destroy = function () {
  if (!this.signal.aborted) stats.destroyed++;
  return originalDestroy.call(this);
};

const post = Worker.prototype.postMessage;
const disposed = new WeakSet<Worker>();
Worker.prototype.postMessage = function (message, ...args) {
  if (message && typeof message === 'object' && 'type' in message) {
    const type = (message as { type?: string }).type;
    if (type === 'render') {
      stats.dispatches++;
      if (disposed.has(this)) stats.dispatchesAfterDispose++;
    }
    if (type === 'dispose') disposed.add(this);
  }
  return Reflect.apply(post, this, [message, ...args]);
};

window.addEventListener('error', event => stats.errors.push(event.message));
window.addEventListener('unhandledrejection', event => stats.errors.push(String(event.reason)));

function StressFixture() {
  const { t, dir } = useWorkspace();
  const [url, setUrl] = useState<string | null>(null);
  const [doc, setDoc] = useState<PdfViewDocument | null>(null);
  const [page, setPage] = useState(1);
  const [viewMode, setViewMode] = useState<'single' | 'scrolled'>('scrolled');
  const [zoom, setZoom] = useState(1.0);
  const [showThumbnails, setShowThumbnails] = useState(false);
  const contentRef = useRef<HTMLDivElement | null>(null);

  useEffect(() => {
    Object.assign(window, {
      stress: {
        stats,
        cache: () => ({
          currentPages: cacheState.currentPages,
          currentBytes: cacheState.currentBytes,
          peakPages: cacheState.peakPages,
          peakBytes: cacheState.peakBytes,
          maxPages: cacheState.maxPages,
          maxBytes: cacheState.maxBytes,
          disposedCount: cacheState.disposedCount,
        }),
        open: (next: string, opts?: { viewMode?: 'single' | 'scrolled'; page?: number; zoom?: number; thumbnails?: boolean }) => {
          setDoc(null);
          setViewMode(opts?.viewMode ?? 'scrolled');
          setPage(opts?.page ?? 1);
          setZoom(opts?.zoom ?? 1.0);
          setShowThumbnails(opts?.thumbnails ?? false);
          setUrl(next);
        },
        close: () => {
          setDoc(null);
          setUrl(null);
          setShowThumbnails(false);
          setPage(1);
          setZoom(1.0);
        },
        setPage: (next: number) => setPage(next),
        setZoom: (next: number) => setZoom(next),
        setViewMode: (next: 'single' | 'scrolled') => setViewMode(next),
        setThumbnails: (next: boolean) => setShowThumbnails(next),
        doc: () => doc,
        currentPage: () => page,
        scrollContainer: () => contentRef.current,
        jsHeapUsed: () => (performance as unknown as { memory?: { usedJSHeapSize: number } }).memory?.usedJSHeapSize ?? null,
      },
    });
  }, [doc, page]);

  const loaded = React.useCallback((next: PdfViewDocument) => {
    stats.documents++;
    setDoc(next);
  }, []);

  return (
    <div dir={dir} style={{ display: 'flex', height: '100vh', background: '#202025', color: 'white' }}>
      {showThumbnails && (
        <aside data-thumbnails style={{ width: 180, overflowY: 'scroll', flexShrink: 0, height: '100%' }}>
          {doc && Array.from({ length: doc.numPages }, (_, index) => (
            <div key={index} style={{ height: 180, paddingBlock: 8, paddingInline: 12 }}>
              <PdfPageThumbnail
                document={doc}
                page={index + 1}
                alt={`${t('page')} ${index + 1}`}
                fallback={<span>{index + 1}</span>}
              />
            </div>
          ))}
        </aside>
      )}
      <main style={{ flex: 1, minWidth: 0, height: '100%', display: 'flex', flexDirection: 'column' }}>
        {url && (
          <PdfNativeViewer
            fileUrl={url}
            useViewCache={false}
            currentPage={page}
            totalPages={doc?.numPages ?? 0}
            onPageChange={setPage}
            onPdfDocLoaded={loaded}
            viewMode={viewMode}
            zoom={zoom}
            direction={dir as 'rtl' | 'ltr'}
            contentContainerRef={contentRef}
          />
        )}
      </main>
    </div>
  );
}

createRoot(document.getElementById('root')!).render(<StressFixture />);
