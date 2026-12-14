'use client';
import React, { createContext, useContext, useEffect, useState } from 'react';
import type { PdfViewDocument } from '../../libs/reader/pdf-view-document';
import type { PagePicture } from '../../../shared/reader-picture';
import type { ModestyResult } from '../../../shared/modesty';
import type { PageCovers } from '../../../shared/material-save';

/**
 * BagLib's modesty filter on PDF pages (KEY-636, KEY-638). A page is locked until its pictures are known: each picture
 * is covered, then checked once. Clear pictures are uncovered, women keep only their own patch, nudity and pictures
 * that cannot be checked stay covered. The page being read is checked first, then the pages next to it, and after half
 * a minute the rest of the document in the background, gently. What was found is remembered, so a document opened
 * again is covered at once. Alt+click shows one covered picture or woman; Alt+click again covers it again.
 */

type Mode = 'pending' | 'clear' | 'faces' | 'blur' | 'shown';
export type PictureCheck = { picture: PagePicture; mode: Mode; result?: ModestyResult; before?: Mode; shownBoxes?: Set<number> };
type PageState = { items: PictureCheck[] | null; listeners: Set<() => void>; stage: 'idle' | 'queued' | 'running' | 'done' | 'failed'; attempts?: number };
type Record_ = { pictures: PagePicture[]; results: ModestyResult[] };
type DocState = { pages: Map<number, PageState>; memory?: Promise<Record<string, Record_>>; background?: ReturnType<typeof setTimeout> };
type Status = { active: boolean; facesOnly: boolean; blurPx: number; settingsKey: string };

/** Pictures smaller than this share of the page (in percent²) or these pixels are decorations, not photographs. */
const LEAST_AREA = 0.6;
const LEAST_PIXELS = 48;
/** The whole document is checked once the reader has stayed this long. */
const BACKGROUND_AFTER_MS = 30_000;
/** Pause between pictures checked in the background, so BagLib stays responsive. */
const BACKGROUND_GAP_MS = 250;
const NOW = 0, NEXT = 1, NEAR = 2, THUMB = 3, EXPORT = 4, LATER = 5;

const docs = new WeakMap<PdfViewDocument, DocState>();
const NO_PICTURES: PictureCheck[] = [];
let known: Status | null = null;
let statusAsked: Promise<Status> | null = null;
const filterStatus = () => statusAsked ??= (window.electronAPI?.modesty?.status?.() ?? Promise.reject(Error('no-api')))
  .then(s => ({
    active: s.active, facesOnly: s.settings.facesOnly, blurPx: s.settings.blurAmount,
    settingsKey: JSON.stringify([s.settings.blurFemale, s.settings.blurMale, s.settings.nudity, s.settings.strictness, s.settings.model]),
  }), () => ({ active: false, facesOnly: true, blurPx: 30, settingsKey: '' }))
  .then(s => (known = s));

/** Forget the filter's settings, so pages opened later follow a change made in Settings. */
export function forgetModestyStatus(): void { statusAsked = null; known = null; }

function docState(doc: PdfViewDocument): DocState {
  let state = docs.get(doc);
  if (!state) { state = { pages: new Map() }; docs.set(doc, state); }
  return state;
}

function pageState(doc: PdfViewDocument, page: number): PageState {
  const pages = docState(doc).pages;
  let state = pages.get(page);
  if (!state) { state = { items: null, listeners: new Set(), stage: 'idle' }; pages.set(page, state); }
  return state;
}

const notify = (state: PageState) => state.listeners.forEach(listener => listener());
const modeOf = (result: ModestyResult, facesOnly: boolean): Mode =>
  result.verdict === 'clear' ? 'clear' : result.verdict === 'face' && facesOnly && result.boxes.length && result.width ? 'faces' : 'blur';
const pause = (ms: number) => new Promise(resolve => setTimeout(resolve, ms));

// One worker for all documents: the most urgent page first; one picture at a time.
const waiting = new Map<string, { doc: PdfViewDocument; page: number; priority: number }>();
let working = false;
const ids = new WeakMap<PdfViewDocument, number>();
let nextId = 1;
const jobKey = (doc: PdfViewDocument, page: number) => `${ids.get(doc) ?? (ids.set(doc, nextId++), ids.get(doc))}:${page}`;

function want(doc: PdfViewDocument, page: number, priority: number): void {
  if (page < 1 || (doc.numPages && page > doc.numPages)) return;
  const state = pageState(doc, page);
  if (state.stage === 'done' || state.stage === 'running' || state.stage === 'failed') return;
  const key = jobKey(doc, page);
  const queued = waiting.get(key);
  if (queued) queued.priority = Math.min(queued.priority, priority);
  else waiting.set(key, { doc, page, priority });
  state.stage = 'queued';
  void work();
}

async function work(): Promise<void> {
  if (working) return;
  working = true;
  try {
    for (;;) {
      let best: { key: string; job: { doc: PdfViewDocument; page: number; priority: number } } | null = null;
      for (const [key, job] of waiting) if (!best || job.priority < best.job.priority) best = { key, job };
      if (!best) break;
      waiting.delete(best.key);
      await checkPage(best.job.doc, best.job.page, best.job.priority).catch(() => undefined);
    }
  } finally { working = false; }
}

async function checkPage(doc: PdfViewDocument, page: number, priority: number): Promise<void> {
  const state = pageState(doc, page);
  const status = await filterStatus();
  if (!status.active) { state.stage = 'done'; state.items = []; notify(state); return; }
  state.stage = 'running';
  const holder = docState(doc);
  holder.memory ??= window.electronAPI.modesty.pdfRecall(doc.address, status.settingsKey).catch(() => ({}));
  const remembered = (await holder.memory)[String(page)];
  if (remembered) {
    state.items = remembered.pictures.map((picture, i) => ({ picture, result: remembered.results[i], mode: modeOf(remembered.results[i], status.facesOnly) }));
    state.stage = 'done';
    notify(state);
    return;
  }
  let found: PagePicture[];
  try { found = await doc.pictures(page); } catch {
    if (doc.signal.aborted) { state.stage = 'idle'; notify(state); return; }
    // KEY-650: the page stayed covered for good after one failed read of its pictures. Try again a few times first.
    state.attempts = (state.attempts ?? 0) + 1;
    state.stage = state.attempts < 3 ? 'idle' : 'failed';
    notify(state);
    if (state.stage === 'idle') setTimeout(() => { if (!doc.signal.aborted && state.listeners.size) want(doc, page, priority); }, 1500 * state.attempts);
    return;
  }
  const items: PictureCheck[] = found
    .filter(p => p.width * p.height >= LEAST_AREA * 100 && (!p.pixelWidth || p.pixelWidth >= LEAST_PIXELS) && (!p.pixelHeight || p.pixelHeight >= LEAST_PIXELS))
    .map(picture => ({ picture, mode: 'pending' }));
  state.items = items;
  notify(state);
  let complete = true;
  for (const item of items) {
    if (priority >= LATER) await pause(BACKGROUND_GAP_MS);
    let result: ModestyResult;
    try {
      const blob = await doc.picture(page, item.picture.index);
      result = await window.electronAPI.modesty.checkBytes(new Uint8Array(await blob.arrayBuffer()));
    } catch { result = { verdict: 'error', width: 0, height: 0, boxes: [] }; }
    if (result.verdict === 'error') complete = false;
    item.result = result;
    const decided = modeOf(result, status.facesOnly);
    // A picture the reader chose to see stays shown; covering it again uses what was found.
    if (item.mode === 'shown') item.before = decided; else item.mode = decided;
    notify(state);
  }
  state.stage = 'done';
  if (complete) void window.electronAPI.modesty.pdfRemember(doc.address, status.settingsKey, page, { pictures: items.map(i => i.picture), results: items.map(i => i.result!) }).catch(() => undefined);
}

/** The reader is on this page: it first, then the next pages; after half a minute, the whole document. */
function reading(doc: PdfViewDocument, page: number): void {
  lastDoc = doc;
  want(doc, page, NOW);
  want(doc, page + 1, NEXT);
  want(doc, page + 2, NEAR);
  want(doc, page - 1, NEAR);
  const holder = docState(doc);
  if (holder.background) clearTimeout(holder.background);
  holder.background = setTimeout(() => {
    const total = doc.numPages;
    for (let p = page + 3; p <= total; p++) want(doc, p, LATER);
    for (let p = 1; p < page - 1; p++) want(doc, p, LATER + 1);
  }, BACKGROUND_AFTER_MS);
}

let lastDoc: PdfViewDocument | null = null;
export type CoverScan = { done: number; total: number; covers: PageCovers[]; finished: boolean; active: boolean };

/** What a page hides: the woman's box when only people are covered, otherwise the whole picture. */
function pageCovers(items: PictureCheck[]): PageCovers['boxes'] {
  return items.flatMap(({ picture: p, result: r }) => {
    if (!r || r.verdict === 'clear') return [];
    if (r.verdict === 'face' && known?.facesOnly && r.boxes.length && r.width && r.height)
      return r.boxes.map(b => ({ x: p.x + b.x / r.width * p.width, y: p.y + b.y / r.height * p.height, width: b.w / r.width * p.width, height: b.h / r.height * p.height }));
    return [{ x: p.x, y: p.y, width: p.width, height: p.height }];
  });
}

/**
 * KEY-639: check every page of the PDF open in the reader (remembered pages are instant) and report what must be
 * covered in a shared copy. Calls back as pages finish; resolves when all are done or the signal stops it.
 */
export async function scanDocumentCovers(onProgress: (scan: CoverScan) => void, signal: AbortSignal, expectedPages?: number): Promise<CoverScan> {
  // The PDF last read must be the one being exported (another open PDF would have another length).
  const doc = lastDoc && (!expectedPages || lastDoc.numPages === expectedPages) ? lastDoc : null;
  const status = await filterStatus();
  const empty = { done: 0, total: 0, covers: [], finished: true, active: status.active };
  if (!doc || !status.active || doc.signal.aborted) return empty;
  const total = doc.numPages;
  for (let p = 1; p <= total; p++) want(doc, p, EXPORT);
  for (;;) {
    const pages = docState(doc).pages;
    let done = 0;
    const covers: PageCovers[] = [];
    for (let p = 1; p <= total; p++) {
      const state = pages.get(p);
      if (state?.stage !== 'done' && state?.stage !== 'failed') continue;
      done++;
      const boxes = state.items ? pageCovers(state.items) : [];
      if (boxes.length) covers.push({ page: p, boxes });
    }
    const scan = { done, total, covers, finished: done >= total, active: true };
    onProgress(scan);
    if (scan.finished || signal.aborted || doc.signal.aborted) return scan;
    await pause(400);
  }
}

/**
 * Whether the filter runs for the book being read (KEY-654): the reader provides it, off by default for Arabic
 * books. Off, its pages are neither checked nor covered, and nothing is checked in the background.
 */
export const ModestyBookContext = createContext(true);

/** The pictures of a page and what the filter decided about them (null until the page is known). */
export function usePageModesty(doc: PdfViewDocument | null, page: number, thumbnail = false): PictureCheck[] | null {
  const [, setTick] = useState(0);
  const on = useContext(ModestyBookContext);
  useEffect(() => {
    if (!doc || !on) return;
    const state = pageState(doc, page);
    const listener = () => setTick(t => t + 1);
    state.listeners.add(listener);
    // A check that finished between this page's render and now was not heard: read it again once (KEY-650). Without
    // this the page kept its full cover until anything else (a click) drew it again.
    listener();
    if (thumbnail) want(doc, page, THUMB); else reading(doc, page);
    return () => { state.listeners.delete(listener); };
  }, [doc, page, thumbnail, on]);
  if (!on) return NO_PICTURES;
  return doc ? docs.get(doc)?.pages.get(page)?.items ?? null : null;
}

/** A cover; with no blur it is a shown woman's faint outline, so Alt+click there covers her again. */
const patch = (left: number, top: number, width: number, height: number, blurPx: number, round: boolean): React.CSSProperties => ({
  position: 'absolute', left: `${left}%`, top: `${top}%`, width: `${width}%`, height: `${height}%`, pointerEvents: 'none',
  borderRadius: round ? '22%' : 4,
  ...(blurPx ? { backdropFilter: `blur(${blurPx}px)`, WebkitBackdropFilter: `blur(${blurPx}px)`, background: 'rgba(128,128,128,.35)' } : { outline: '1px dashed rgba(128,128,128,.7)' }),
});

export function PdfModestyLayer({ pdfDoc, pageNumber, container }: { pdfDoc: PdfViewDocument; pageNumber: number; container: React.RefObject<HTMLDivElement | null> }) {
  const on = useContext(ModestyBookContext);
  const items = usePageModesty(pdfDoc, pageNumber);
  const [blurPx, setBlurPx] = useState(24);
  useEffect(() => {
    if (!on) return;
    void filterStatus().then(s => {
      setBlurPx(Math.max(12, Math.round(s.blurPx * 0.8)));
      if (s.active) void window.electronAPI?.modesty?.warm?.().catch(() => undefined);
    });
  }, [on]);
  const [, setShown] = useState(0);
  useEffect(() => {
    const page = container.current;
    if (!page || !items?.length) return;
    const reveal = (event: MouseEvent) => {
      if (!event.altKey) return;
      const box = page.getBoundingClientRect();
      if (event.clientX < box.left || event.clientX > box.right || event.clientY < box.top || event.clientY > box.bottom) return;
      const x = (event.clientX - box.left) / box.width * 100, y = (event.clientY - box.top) / box.height * 100;
      const stop = () => { event.preventDefault(); event.stopPropagation(); setShown(n => n + 1); };
      // One covered woman is shown, or covered again, on her own.
      for (const item of items) {
        const r = item.result, p = item.picture;
        if (item.mode !== 'faces' || !r?.width || !r.height) continue;
        const index = r.boxes.findIndex(b => {
          const left = p.x + b.x / r.width * p.width, top = p.y + b.y / r.height * p.height;
          return x >= left && x <= left + b.w / r.width * p.width && y >= top && y <= top + b.h / r.height * p.height;
        });
        if (index < 0) continue;
        item.shownBoxes ??= new Set();
        if (!item.shownBoxes.delete(index)) item.shownBoxes.add(index);
        stop();
        return;
      }
      const hit = items.find(i => (i.mode === 'blur' || i.mode === 'pending' || i.mode === 'shown') && x >= i.picture.x && x <= i.picture.x + i.picture.width && y >= i.picture.y && y <= i.picture.y + i.picture.height);
      if (!hit) return;
      if (hit.mode === 'shown') hit.mode = hit.before && hit.before !== 'shown' ? hit.before : 'blur';
      else { hit.before = hit.mode; hit.mode = 'shown'; }
      stop();
    };
    // Listened for on the window, before the reader's own tools can take the click.
    window.addEventListener('click', reveal, true);
    return () => window.removeEventListener('click', reveal, true);
  }, [container, items]);
  // Locked until its pictures are known: nothing on a page shows before it has been looked at.
  if (items === null) return known?.active ? <div data-pdf-modesty-layer="locked" className="absolute inset-0 pointer-events-none" style={{ zIndex: 5, ...patch(0, 0, 100, 100, blurPx, false) }} aria-hidden="true" /> : null;
  if (!items.length) return null;
  return (
    <div data-pdf-modesty-layer={items.map(i => i.mode).join(',')} className="absolute inset-0 pointer-events-none" style={{ zIndex: 5 }} aria-hidden="true">
      {items.map(({ picture: p, mode, result, shownBoxes }) => {
        if (mode === 'clear') return null;
        if (mode === 'shown') return <div key={p.index} data-pdf-modesty="shown" style={patch(p.x, p.y, p.width, p.height, 0, false)} />;
        if (mode === 'faces' && result) {
          return result.boxes.map((b, i) => (
            <div key={`${p.index}-${i}`} data-pdf-modesty={shownBoxes?.has(i) ? 'face-shown' : 'faces'}
              style={patch(p.x + b.x / result.width * p.width, p.y + b.y / result.height * p.height, b.w / result.width * p.width, b.h / result.height * p.height, shownBoxes?.has(i) ? 0 : blurPx, true)} />
          ));
        }
        return <div key={p.index} data-pdf-modesty={mode} data-pdf-modesty-verdict={result?.error ? `${result.verdict}:${result.error}` : result?.verdict} style={patch(p.x, p.y, p.width, p.height, blurPx, false)} />;
      })}
    </div>
  );
}
