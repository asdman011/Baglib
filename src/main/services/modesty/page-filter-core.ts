/**
 * BagLib modesty filter inside web pages (KEY-635, KEY-638). The same code runs two ways: as a preload in the top
 * frame of the integrated browser and Coursera (isolated world, through IPC), and put by BagLib into embedded frames
 * (YouTube in the Feed reader, videos inside web pages), which preloads do not reach.
 * - Pictures are blurred before they paint and checked once: clear pictures show, women are covered by blurred
 *   patches that follow the picture (or the whole picture stays blurred), nudity stays blurred.
 * - Videos are blurred until their frames are checked; while a video plays a frame is checked about every 1.5 s and
 *   the patches move with it. A video whose frames this page may not read stays blurred.
 * Alt+click shows one covered woman or one blurred picture or video; Alt+click again covers it again.
 */

export type Transport = {
  status(): Promise<{ active: boolean; facesOnly: boolean; blurPx: number } | null>;
  check(request: { url?: string; bytes?: Uint8Array; video?: boolean }): Promise<Result>;
  /** Blur before the setting is known (the integrated browser); embedded frames are only filtered once it is. */
  preBlur: boolean;
};

type Box = { x: number; y: number; w: number; h: number };
type Result = { verdict: 'clear' | 'face' | 'nsfw' | 'error'; width: number; height: number; boxes: Box[] };
type Status = { active: boolean; facesOnly: boolean; blurPx: number };
type Entry = { src: string; patches: HTMLElement[]; result?: Result; busy?: boolean; unreadable?: boolean; before?: string; lastCovered?: number };

const ATTR = 'data-baglib-modesty';
const MIN_SIDE = 48;
const VIDEO_EVERY_MS = 1500;
const FRAME_SIDE = 640;
const entries = new Map<HTMLImageElement | HTMLVideoElement, Entry>();
let status: Status | null = null;
let layer: HTMLElement | null = null;
let transport: Transport;

const css = (blurPx: number) => `
img:not([${ATTR}=clear]):not([${ATTR}=faces]):not([${ATTR}=shown]),
video:not([${ATTR}=clear]):not([${ATTR}=faces]):not([${ATTR}=shown]),
video:fullscreen[${ATTR}=faces] { filter: blur(${blurPx}px) !important; }
[data-baglib-modesty-layer] { position: fixed; inset: 0 auto auto 0; width: 0; height: 0; z-index: 2147483646; pointer-events: none; }
[data-baglib-modesty-patch] { position: fixed; pointer-events: none; border-radius: 22%; backdrop-filter: blur(${blurPx}px); -webkit-backdrop-filter: blur(${blurPx}px); background: rgba(128,128,128,.25); }
[data-baglib-modesty-patch][data-shown] { backdrop-filter: none; -webkit-backdrop-filter: none; background: transparent; outline: 1px dashed rgba(128,128,128,.7); }`;

function injectStyle(blurPx: number): void {
  const style = document.createElement('style');
  style.setAttribute('data-baglib-modesty-style', '');
  style.textContent = css(blurPx);
  const attach = () => {
    const target = document.head || document.documentElement;
    if (!target) return false;
    target.appendChild(style);
    return true;
  };
  if (!attach()) {
    const wait = new MutationObserver(() => { if (attach()) wait.disconnect(); });
    wait.observe(document, { childList: true, subtree: true });
  }
}

/** The layer holding the patches: inside the full-screen element when there is one, so patches stay visible. */
function ensureLayer(): HTMLElement {
  const full = document.fullscreenElement;
  const host = full && !(full instanceof HTMLVideoElement) ? full : document.body || document.documentElement;
  if (!layer) { layer = document.createElement('div'); layer.setAttribute('data-baglib-modesty-layer', ''); }
  if (layer.parentElement !== host) host.appendChild(layer);
  return layer;
}

/** Where the picture's pixels are drawn inside the element (videos keep their shape inside their box). */
function contentRect(el: HTMLImageElement | HTMLVideoElement, r: Result) {
  const rect = el.getBoundingClientRect();
  const fit = el instanceof HTMLVideoElement ? getComputedStyle(el).objectFit || 'contain' : getComputedStyle(el).objectFit;
  if (fit !== 'contain' && fit !== 'scale-down') return { left: rect.left, top: rect.top, sx: rect.width / r.width, sy: rect.height / r.height, rect };
  const scale = Math.min(rect.width / r.width, rect.height / r.height);
  return { left: rect.left + (rect.width - r.width * scale) / 2, top: rect.top + (rect.height - r.height * scale) / 2, sx: scale, sy: scale, rect };
}

function place(el: HTMLImageElement | HTMLVideoElement): void {
  const entry = entries.get(el);
  const r = entry?.result;
  if (!entry || !r || !entry.patches.length || !r.width || !r.height) return;
  const { left, top, sx, sy, rect } = contentRect(el, r);
  const hidden = !el.isConnected || rect.width < 2 || rect.height < 2 || el.getAttribute(ATTR) !== 'faces';
  entry.patches.forEach((patch, i) => {
    const b = r.boxes[i];
    patch.style.display = hidden || !b ? 'none' : '';
    if (!b) return;
    patch.style.left = `${left + b.x * sx}px`;
    patch.style.top = `${top + b.y * sy}px`;
    patch.style.width = `${b.w * sx}px`;
    patch.style.height = `${b.h * sy}px`;
  });
}

let scheduled = false;
function placeAll(): void {
  if (scheduled) return;
  scheduled = true;
  requestAnimationFrame(() => {
    scheduled = false;
    for (const el of entries.keys()) {
      if (!el.isConnected) { entries.get(el)?.patches.forEach(p => p.remove()); entries.delete(el); continue; }
      place(el);
    }
  });
}

/** Show a result on an element: patches over women, whole blur for the rest, nothing when clear. */
function apply(el: HTMLImageElement | HTMLVideoElement, entry: Entry, result: Result): void {
  entry.result = result;
  if (el.getAttribute(ATTR) === 'shown') return;
  const faces = result.verdict === 'face' && status?.facesOnly && result.boxes.length && result.width && result.height;
  if (faces) {
    const parent = ensureLayer();
    while (entry.patches.length < result.boxes.length) {
      const patch = document.createElement('div');
      patch.setAttribute('data-baglib-modesty-patch', '');
      parent.appendChild(patch);
      entry.patches.push(patch);
    }
    el.setAttribute(ATTR, 'faces');
    place(el);
    return;
  }
  entry.patches.forEach(p => { p.style.display = 'none'; });
  el.setAttribute(ATTR, result.verdict === 'clear' ? 'clear' : 'blur');
}

/** Read a picture or the current video frame here (only works for pixels this page may read). */
async function frameBytes(el: HTMLImageElement | HTMLVideoElement): Promise<Uint8Array | null> {
  const w = el instanceof HTMLVideoElement ? el.videoWidth : el.naturalWidth;
  const h = el instanceof HTMLVideoElement ? el.videoHeight : el.naturalHeight;
  if (!w || !h) return null;
  const scale = Math.min(1, FRAME_SIDE / Math.max(w, h));
  const canvas = document.createElement('canvas');
  canvas.width = Math.round(w * scale); canvas.height = Math.round(h * scale);
  canvas.getContext('2d')!.drawImage(el, 0, 0, canvas.width, canvas.height);
  const blob = await new Promise<Blob | null>(resolve => canvas.toBlob(resolve, 'image/jpeg', 0.85)); // throws when the pixels are not readable
  return blob ? new Uint8Array(await blob.arrayBuffer()) : null;
}

const ask = (request: { url?: string; bytes?: Uint8Array; video?: boolean }): Promise<Result> =>
  transport.check(request).catch((): Result => ({ verdict: 'error', width: 0, height: 0, boxes: [] }));

/** Scale a result measured on a smaller copy back to the element's own size. */
const rescale = (r: Result, w: number, h: number): Result => !r.width || !r.height ? r : {
  ...r, width: w, height: h, boxes: r.boxes.map(b => ({ x: b.x * w / r.width, y: b.y * h / r.height, w: b.w * w / r.width, h: b.h * h / r.height })),
};

async function checkPicture(img: HTMLImageElement): Promise<void> {
  if (!status?.active) return;
  const src = img.currentSrc || img.src;
  const known = entries.get(img);
  if (known?.src === src) return;
  known?.patches.forEach(p => p.remove());
  entries.set(img, { src, patches: [] });
  if (!src) return;
  if ((img.naturalWidth && img.naturalWidth < MIN_SIDE) || (img.naturalHeight && img.naturalHeight < MIN_SIDE)) { img.setAttribute(ATTR, 'clear'); return; }
  img.setAttribute(ATTR, 'pending');
  let result: Result;
  if (src.startsWith('blob:')) {
    const bytes = await frameBytes(img).catch(() => null);
    result = bytes ? rescale(await ask({ bytes }), img.naturalWidth, img.naturalHeight) : { verdict: 'error', width: 0, height: 0, boxes: [] };
  } else result = await ask({ url: src });
  const entry = entries.get(img);
  if (entry && entry.src === src) apply(img, entry, result);
}

async function sampleVideo(video: HTMLVideoElement): Promise<void> {
  const entry = entries.get(video) ?? { src: '', patches: [] };
  entries.set(video, entry);
  if (!status?.active || entry.busy || entry.unreadable || video.readyState < 2 || !video.videoWidth) return;
  const rect = video.getBoundingClientRect();
  if (rect.width < MIN_SIDE || rect.height < MIN_SIDE || rect.bottom < 0 || rect.top > innerHeight) return;
  if (entry.result && video.paused && entry.src === `${video.currentSrc}@${video.currentTime}`) return;
  entry.busy = true;
  try {
    const bytes = await frameBytes(video);
    if (!bytes) return;
    entry.src = `${video.currentSrc}@${video.currentTime}`;
    const result = rescale(await ask({ bytes, video: true }), video.videoWidth, video.videoHeight);
    // One frame where she is missed does not uncover her: covers stay for 3 s after she was last seen.
    if (result.verdict === 'clear' && Date.now() - (entry.lastCovered ?? 0) < 3000) return;
    if (result.verdict !== 'clear' && result.verdict !== 'error') entry.lastCovered = Date.now();
    apply(video, entry, result);
  } catch {
    // The page may not read this video's frames (another site's video without permission): keep it blurred.
    entry.unreadable = true;
    video.setAttribute(ATTR, 'blur');
  } finally { entry.busy = false; }
}

function watch(el: Element): void {
  if (el instanceof HTMLImageElement) {
    if (el.complete && (el.naturalWidth || !el.currentSrc)) void checkPicture(el);
    el.addEventListener('load', () => void checkPicture(el));
  } else if (el instanceof HTMLVideoElement && !entries.has(el)) {
    entries.set(el, { src: '', patches: [] });
    for (const type of ['loadeddata', 'seeked', 'play']) el.addEventListener(type, () => void sampleVideo(el));
  }
}

function scan(root: ParentNode): void {
  if (root instanceof HTMLImageElement || root instanceof HTMLVideoElement) { watch(root); return; }
  root.querySelectorAll?.('img, video').forEach(watch);
}

export async function startPageFilter(using: Transport): Promise<void> {
  if (location.protocol !== 'http:' && location.protocol !== 'https:') return;
  if (document.documentElement?.hasAttribute('data-baglib-modesty-on')) return;
  document.documentElement?.setAttribute('data-baglib-modesty-on', '');
  transport = using;
  // Blur at once with BagLib's default; the real setting arrives a moment later.
  if (using.preBlur) injectStyle(30);
  try { status = await using.status(); } catch { status = null; }
  if (!using.preBlur && status?.active) injectStyle(status.blurPx);
  const style = document.querySelector('style[data-baglib-modesty-style]');
  if (!status?.active) { style?.remove(); return; }
  if (style) style.textContent = css(status.blurPx);
  const begin = () => {
    scan(document);
    new MutationObserver(records => {
      for (const record of records) {
        if (record.type === 'attributes' && record.target instanceof HTMLImageElement) { void checkPicture(record.target); continue; }
        record.addedNodes.forEach(node => { if (node.nodeType === 1) scan(node as ParentNode); });
      }
      placeAll();
    }).observe(document.documentElement, { childList: true, subtree: true, attributes: true, attributeFilter: ['src', 'srcset'] });
    document.addEventListener('scroll', placeAll, { capture: true, passive: true });
    window.addEventListener('resize', placeAll, { passive: true });
    document.addEventListener('fullscreenchange', () => { ensureLayer(); placeAll(); });
    setInterval(placeAll, 700);
    setInterval(() => { for (const el of entries.keys()) if (el instanceof HTMLVideoElement && !el.paused) void sampleVideo(el); }, VIDEO_EVERY_MS);
    // Alt+click shows one covered woman, or one blurred picture or video; Alt+click on it again covers it again.
    document.addEventListener('click', event => {
      if (!event.altKey) return;
      const stop = () => { event.preventDefault(); event.stopPropagation(); };
      const inside = (r: DOMRect) => event.clientX >= r.left && event.clientX <= r.right && event.clientY >= r.top && event.clientY <= r.bottom;
      for (const [el, entry] of entries) {
        if (el instanceof HTMLVideoElement || el.getAttribute(ATTR) !== 'faces') continue;
        const patch = entry.patches.find(p => p.style.display !== 'none' && inside(p.getBoundingClientRect()));
        if (patch) { stop(); patch.toggleAttribute('data-shown'); return; }
      }
      const el = (event.target as Element | null)?.closest?.('img, video') as HTMLImageElement | HTMLVideoElement | null;
      const entry = el && entries.get(el);
      if (!el || !entry) return;
      const mode = el.getAttribute(ATTR);
      if (mode === 'shown') { stop(); el.setAttribute(ATTR, entry.before || 'blur'); place(el); return; }
      if (mode !== 'blur' && mode !== 'pending') return;
      stop();
      entry.before = mode;
      el.setAttribute(ATTR, 'shown');
      place(el);
    }, true);
  };
  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', begin, { once: true }); else begin();
}

