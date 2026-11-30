/** Zoom of the reader (KEY-508). Percent, where 100 is the fitted page. */
export const MIN_ZOOM = 10;
export const MAX_ZOOM = 6400;
export const ZOOM_STEPS = [10, 25, 33, 50, 67, 75, 90, 100, 110, 125, 150, 175, 200, 250, 300, 400, 500, 600, 800, 1000, 1200, 1600, 2000, 2400, 3200, 4800, 6400] as const;
/** How much the page itself may be enlarged over its printed size. */
export const MAX_SCALE = 96;
export const MIN_SCALE = 0.1;
/** Pixels of one whole-page drawing; past it the visible part is drawn over the page (`PdfPageDetail`). */
export const MAX_PAGE_PIXELS = 12_000_000;

export const clampZoom = (zoom: number, min = MIN_ZOOM, max = MAX_ZOOM): number => Math.min(max, Math.max(min, Math.round(zoom)));

/** The next step up or down from any zoom. */
export function zoomStep(zoom: number, direction: 1 | -1, min = MIN_ZOOM, max = MAX_ZOOM): number {
  const next = direction > 0 ? ZOOM_STEPS.find(step => step > zoom + 0.5) ?? max : [...ZOOM_STEPS].reverse().find(step => step < zoom - 0.5) ?? min;
  return clampZoom(next, min, max);
}
/** One notch of the wheel: a share of the zoom, so each notch looks the same at any size. */
export const zoomNotch = (zoom: number, direction: 1 | -1, min = MIN_ZOOM, max = MAX_ZOOM): number => {
  const next = clampZoom(zoom * (direction > 0 ? 1.15 : 1 / 1.15), min, max);
  return next === Math.round(zoom) ? clampZoom(zoom + direction, min, max) : next;
};

/** The scale a page is drawn at as a whole. */
export function pageRasterScale(width: number, height: number, scale: number, dpr: number): number {
  const pixels = width * height * (scale * dpr) ** 2;
  return pixels <= MAX_PAGE_PIXELS ? scale : scale * Math.sqrt(MAX_PAGE_PIXELS / pixels);
}

export interface PageRegion { x: number; y: number; width: number; height: number }

/** The part of a page to draw sharply: what is seen and a margin around it, within a pixel limit. Null when none is seen. */
export function detailRegion(visible: PageRegion, page: { width: number; height: number }, dpr: number, maxPixels = 24_000_000): PageRegion | null {
  const left = Math.max(0, visible.x), top = Math.max(0, visible.y);
  const right = Math.min(page.width, visible.x + visible.width), bottom = Math.min(page.height, visible.y + visible.height);
  if (right - left < 1 || bottom - top < 1) return null;
  for (const margin of [0.4, 0.15, 0]) {
    const x = Math.floor(Math.max(0, left - visible.width * margin)), y = Math.floor(Math.max(0, top - visible.height * margin));
    const region = { x, y, width: Math.ceil(Math.min(page.width, right + visible.width * margin)) - x, height: Math.ceil(Math.min(page.height, bottom + visible.height * margin)) - y };
    if (region.width * region.height * dpr * dpr <= maxPixels) return region;
  }
  const x = Math.floor(left), y = Math.floor(top);
  return { x, y, width: Math.max(1, Math.min(Math.ceil(right) - x, Math.floor(Math.sqrt(maxPixels) / dpr))), height: Math.max(1, Math.min(Math.ceil(bottom) - y, Math.floor(Math.sqrt(maxPixels) / dpr))) };
}

/** Whether everything of the page that can be seen is inside a drawn region. */
export function regionCovers(region: PageRegion, visible: PageRegion, page: { width: number; height: number }): boolean {
  const left = Math.max(0, visible.x), top = Math.max(0, visible.y);
  const right = Math.min(page.width, visible.x + visible.width), bottom = Math.min(page.height, visible.y + visible.height);
  return left >= region.x - 1 && top >= region.y - 1 && right <= region.x + region.width + 1 && bottom <= region.y + region.height + 1;
}

export type PdfFit = 'page' | 'width';
export interface FitInput { viewMode: 'single' | 'two-column' | 'scrolled'; fit: PdfFit; zoom: number; page: { width: number; height: number }; view: { width: number; height: number } }
/** The scale that fits the real page into the view, times the zoom. */
export function fitScale({ viewMode, fit, zoom, page, view }: FitInput): number {
  const columns = viewMode === 'two-column' ? 2 : 1;
  const byWidth = Math.max(120, view.width - 32 - (columns - 1) * 24) / columns / page.width;
  const byHeight = Math.max(120, view.height - 32) / page.height;
  // Reading continuously, a page is as wide as it can be without lines becoming too long to follow.
  const base = viewMode === 'scrolled' ? Math.min(byWidth, fit === 'page' ? Math.max(byHeight, 900 / page.width) : byWidth) : fit === 'width' ? byWidth : Math.min(byWidth, byHeight);
  return Math.min(MAX_SCALE, Math.max(MIN_SCALE, base * zoom));
}
