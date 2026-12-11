'use client';
import React, { useEffect, useState } from 'react';
import type { PdfViewDocument } from '../../libs/reader/pdf-view-document';
import type { PagePicture } from '../../../shared/reader-picture';
import type { ModestyResult } from '../../../shared/modesty';

/**
 * BagLib's modesty filter on PDF pages (KEY-636). Each picture a page draws is covered the moment the page shows, then
 * checked once: clear pictures are uncovered, women keep only their own patch, nudity and pictures that cannot be
 * checked stay covered. Pages of only text are never covered. Alt+click shows a covered picture.
 */

export type PictureCheck = { picture: PagePicture; mode: 'pending' | 'clear' | 'faces' | 'blur' | 'shown'; result?: ModestyResult };
type PageState = { items: PictureCheck[]; listeners: Set<() => void>; started: boolean };

/** Pictures smaller than this share of the page (in percent²) or these pixels are decorations, not photographs. */
const LEAST_AREA = 0.6;
const LEAST_PIXELS = 48;
/** A picture covering more than this share of the page (percent²) is taken for a scanned page. */
const SCAN_AREA = 6000;
const pages = new WeakMap<PdfViewDocument, Map<number, PageState>>();
let statusAsked: Promise<{ active: boolean; facesOnly: boolean; blurPx: number }> | null = null;
const filterStatus = () => statusAsked ??= (window.electronAPI?.modesty?.status?.() ?? Promise.reject(Error('no-api')))
  .then(s => ({ active: s.active, facesOnly: s.settings.facesOnly, blurPx: s.settings.blurAmount }), () => ({ active: false, facesOnly: true, blurPx: 30 }));

/** Forget the filter's settings, so pages opened later follow a change made in Settings. */
export function forgetModestyStatus(): void { statusAsked = null; }

let queue: Promise<unknown> = Promise.resolve();
function pageState(doc: PdfViewDocument, page: number): PageState {
  let byPage = pages.get(doc);
  if (!byPage) { byPage = new Map(); pages.set(doc, byPage); }
  let state = byPage.get(page);
  if (!state) { state = { items: [], listeners: new Set(), started: false }; byPage.set(page, state); }
  return state;
}

async function checkPage(doc: PdfViewDocument, page: number, state: PageState): Promise<void> {
  const { active, facesOnly } = await filterStatus();
  if (!active) return;
  const found = await doc.pictures(page).catch(() => [] as PagePicture[]);
  const notify = () => state.listeners.forEach(listener => listener());
  state.items = found
    .filter(p => p.width * p.height >= LEAST_AREA * 100 && (!p.pixelWidth || p.pixelWidth >= LEAST_PIXELS) && (!p.pixelHeight || p.pixelHeight >= LEAST_PIXELS))
    .map(picture => ({ picture, mode: 'pending' }));
  notify();
  for (const item of state.items) {
    // One picture at a time across all pages, so a long document does not flood the checker.
    await (queue = queue.then(async () => {
      let result: ModestyResult;
      try {
        const blob = await doc.picture(page, item.picture.index);
        result = await window.electronAPI.modesty.checkBytes(new Uint8Array(await blob.arrayBuffer()));
      } catch { result = { verdict: 'error', width: 0, height: 0, boxes: [] }; }
      if (item.mode === 'shown') return;
      item.result = result;
      item.mode = result.verdict === 'clear' ? 'clear' : result.verdict === 'face' && facesOnly && result.boxes.length && result.width ? 'faces' : 'blur';
      notify();
    }).catch(() => undefined));
  }
}

/** The pictures of a page and what the filter decided about them (null until the page is known). */
export function usePageModesty(doc: PdfViewDocument | null, page: number): PictureCheck[] | null {
  const [, setTick] = useState(0);
  useEffect(() => {
    if (!doc) return;
    const state = pageState(doc, page);
    const listener = () => setTick(t => t + 1);
    state.listeners.add(listener);
    if (!state.started) { state.started = true; void checkPage(doc, page, state); }
    return () => { state.listeners.delete(listener); };
  }, [doc, page]);
  return doc ? pages.get(doc)?.get(page)?.items ?? null : null;
}

const patch = (left: number, top: number, width: number, height: number, blurPx: number, round: boolean): React.CSSProperties => ({
  position: 'absolute', left: `${left}%`, top: `${top}%`, width: `${width}%`, height: `${height}%`, pointerEvents: 'none',
  borderRadius: round ? '22%' : 4, backdropFilter: `blur(${blurPx}px)`, WebkitBackdropFilter: `blur(${blurPx}px)`, background: 'rgba(128,128,128,.35)',
});

export function PdfModestyLayer({ pdfDoc, pageNumber, container }: { pdfDoc: PdfViewDocument; pageNumber: number; container: React.RefObject<HTMLDivElement | null> }) {
  const items = usePageModesty(pdfDoc, pageNumber);
  const [blurPx, setBlurPx] = useState(24);
  useEffect(() => { void filterStatus().then(s => setBlurPx(Math.max(12, Math.round(s.blurPx * 0.8)))); }, []);
  const [, setShown] = useState(0);
  useEffect(() => {
    const page = container.current;
    if (!page || !items?.length) return;
    const reveal = (event: MouseEvent) => {
      if (!event.altKey) return;
      const box = page.getBoundingClientRect();
      if (event.clientX < box.left || event.clientX > box.right || event.clientY < box.top || event.clientY > box.bottom) return;
      const x = (event.clientX - box.left) / box.width * 100, y = (event.clientY - box.top) / box.height * 100;
      const hit = items.find(i => i.mode !== 'clear' && i.mode !== 'shown' && x >= i.picture.x && x <= i.picture.x + i.picture.width && y >= i.picture.y && y <= i.picture.y + i.picture.height);
      if (!hit) return;
      event.preventDefault(); event.stopPropagation();
      hit.mode = 'shown';
      setShown(n => n + 1);
    };
    // Listened for on the window, before the reader's own tools can take the click.
    window.addEventListener('click', reveal, true);
    return () => window.removeEventListener('click', reveal, true);
  }, [container, items]);
  if (!items?.length) return null;
  return (
    <div data-pdf-modesty-layer={items.map(i => i.mode).join(',')} className="absolute inset-0 pointer-events-none" style={{ zIndex: 5 }} aria-hidden="true">
      {items.map(({ picture: p, mode, result }) => {
        if (mode === 'clear' || mode === 'shown') return null;
        // A scanned page is one big picture: it is not covered while it is checked, so books of scans do not flash.
        if (mode === 'pending' && p.width * p.height > SCAN_AREA) return null;
        if (mode === 'faces' && result) {
          return result.boxes.map((b, i) => (
            <div key={`${p.index}-${i}`} data-pdf-modesty="faces"
              style={patch(p.x + b.x / result.width * p.width, p.y + b.y / result.height * p.height, b.w / result.width * p.width, b.h / result.height * p.height, blurPx, true)} />
          ));
        }
        return <div key={p.index} data-pdf-modesty={mode} data-pdf-modesty-verdict={result?.error ? `${result.verdict}:${result.error}` : result?.verdict} style={patch(p.x, p.y, p.width, p.height, blurPx, false)} />;
      })}
    </div>
  );
}
