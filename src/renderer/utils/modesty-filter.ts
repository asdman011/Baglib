/**
 * BagLib modesty filter in BagLib's own pages (KEY-624). Pictures start blurred; each is checked once by the
 * modesty engine. Clear pictures show, women's faces stay covered (only the faces, or the whole picture), nudity
 * keeps the whole picture blurred. A picture that cannot be checked stays blurred.
 */
import type { ModestyResult } from '../../shared/modesty';

const results = new Map<string, Promise<ModestyResult>>();
const failed = (error: string): ModestyResult => ({ verdict: 'error', width: 0, height: 0, boxes: [], error });

export function checkPicture(url: string): Promise<ModestyResult> {
  const api = typeof window !== 'undefined' ? window.electronAPI?.modesty : undefined;
  if (!api || !url) return Promise.resolve(failed('unavailable'));
  let found = results.get(url);
  if (!found) {
    found = api.checkUrl(url).catch(() => failed('ipc'));
    results.set(url, found);
    if (results.size > 2000) results.delete(results.keys().next().value as string);
    void found.then(r => { if (r.verdict === 'error') results.delete(url); });
  }
  return found;
}

/** Whether a verdict lets the picture show (fully, or with only its faces covered). */
export const pictureMode = (r: ModestyResult, facesOnly: boolean): 'clear' | 'faces' | 'blur' =>
  r.verdict === 'clear' ? 'clear' : r.verdict === 'face' && facesOnly && r.boxes.length && r.width && r.height ? 'faces' : 'blur';

/** Cover the given face boxes of a picture with blurred patches that follow its size. */
export function coverFaces(img: HTMLImageElement, r: ModestyResult, blurPx: number): void {
  let wrap = img.parentElement;
  if (!wrap?.hasAttribute('data-modesty-wrap')) {
    wrap = document.createElement('span');
    wrap.setAttribute('data-modesty-wrap', '');
    wrap.style.cssText = 'position:relative;display:inline-block;max-width:100%;line-height:0;vertical-align:top';
    img.replaceWith(wrap);
    wrap.appendChild(img);
  }
  wrap.querySelectorAll(':scope > [data-modesty-box]').forEach(el => el.remove());
  for (const b of r.boxes) {
    const patch = document.createElement('span');
    patch.setAttribute('data-modesty-box', '');
    patch.style.cssText = [
      'position:absolute', 'pointer-events:none', 'border-radius:22%',
      // Face boxes are measured on the picture itself, so they use its physical left edge in both directions.
      `left:${(b.x / r.width) * 100}%`, `top:${(b.y / r.height) * 100}%`,
      `width:${(b.w / r.width) * 100}%`, `height:${(b.h / r.height) * 100}%`,
      `backdrop-filter:blur(${blurPx}px)`, 'background:rgba(128,128,128,.25)',
    ].join(';');
    patch.dataset.blur = `blur(${blurPx}px)`;
    wrap.appendChild(patch);
  }
}

/** Remove the face patches of a picture the reader chose to show. */
/** Show one covered woman the reader clicked, or cover her again (KEY-638). Returns false when no patch is there. */
export function togglePatchAt(media: HTMLElement, x: number, y: number): boolean {
  const wrap = media.parentElement;
  if (!wrap?.hasAttribute('data-modesty-wrap')) return false;
  const patch = [...wrap.querySelectorAll<HTMLElement>(':scope > [data-modesty-box]')].find(p => {
    const r = p.getBoundingClientRect();
    return x >= r.left && x <= r.right && y >= r.top && y <= r.bottom;
  });
  if (!patch) return false;
  const shown = patch.toggleAttribute('data-shown');
  patch.style.backdropFilter = shown ? 'none' : patch.dataset.blur || '';
  patch.style.background = shown ? 'transparent' : 'rgba(128,128,128,.25)';
  patch.style.outline = shown ? '1px dashed rgba(128,128,128,.7)' : '';
  return true;
}

export function uncoverPicture(media: HTMLElement): void {
  const wrap = media.parentElement;
  if (wrap?.hasAttribute('data-modesty-wrap')) wrap.querySelectorAll(':scope > [data-modesty-box]').forEach(el => el.remove());
}

/** Check every picture inside a reader article and apply the result. Returns a cancel function. */
export function filterArticlePictures(root: HTMLElement, facesOnly: boolean, blurPx: number): () => void {
  let alive = true;
  for (const img of root.querySelectorAll<HTMLImageElement>('img')) {
    const url = img.currentSrc || img.src;
    if (img.dataset.modestyFor === url && img.dataset.modesty && img.dataset.modesty !== 'pending') continue;
    img.dataset.modesty = 'pending';
    img.dataset.modestyFor = url;
    if (!url) continue;
    void checkPicture(url).then(r => {
      if (!alive || img.dataset.modestyFor !== url) return;
      const mode = pictureMode(r, facesOnly);
      if (mode === 'faces' && img.dataset.revealed !== 'true') coverFaces(img, r, blurPx);
      img.dataset.modesty = mode;
      if (mode === 'clear') img.removeAttribute('title');
    });
  }
  return () => { alive = false; };
}
