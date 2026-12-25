export const DEFAULT_NOTE_ROW_HEIGHT = 112;
export const DEFAULT_NOTE_ROW_GAP = 0;
export const DEFAULT_NOTES_VIEWPORT_HEIGHT = 640;
export const DEFAULT_NOTES_OVERSCAN = 5;

export interface WindowRange {
  startIndex: number;
  endIndex: number;
  topSpacerPx: number;
  bottomSpacerPx: number;
  totalHeightPx: number;
}

/**
 * Computes the visible slice and spacer padding for a variable-height virtualized notes list.
 * When `viewportHeight` is 0 (e.g., before layout measurement or in JSDOM), falls back to
 * `DEFAULT_NOTES_VIEWPORT_HEIGHT` so initial rows still render while large lists stay windowed.
 */
export function computeWindowRange(
  ids: readonly string[],
  heights: ReadonlyMap<string, number>,
  scrollTop: number,
  viewportHeight: number,
  overscan = DEFAULT_NOTES_OVERSCAN,
  defaultRowHeight = DEFAULT_NOTE_ROW_HEIGHT,
  gap = DEFAULT_NOTE_ROW_GAP,
): WindowRange {
  const count = ids.length;
  if (count === 0) {
    return { startIndex: 0, endIndex: 0, topSpacerPx: 0, bottomSpacerPx: 0, totalHeightPx: 0 };
  }

  const effectiveViewport = viewportHeight > 0 ? viewportHeight : DEFAULT_NOTES_VIEWPORT_HEIGHT;
  const clampedScrollTop = Math.max(0, scrollTop);
  const viewBottom = clampedScrollTop + effectiveViewport;

  const offsets = new Float64Array(count + 1);
  let y = 0;
  for (let i = 0; i < count; i += 1) {
    offsets[i] = y;
    const h = heights.get(ids[i]) ?? defaultRowHeight;
    y += h + (i < count - 1 ? gap : 0);
  }
  offsets[count] = y;
  const totalHeightPx = y;

  // Binary search for the first row whose bottom edge is below scrollTop.
  let lo = 0;
  let hi = count - 1;
  while (lo < hi) {
    const mid = (lo + hi) >>> 1;
    const rowEnd = offsets[mid] + (heights.get(ids[mid]) ?? defaultRowHeight);
    if (rowEnd <= clampedScrollTop) lo = mid + 1;
    else hi = mid;
  }
  const firstVisible = lo;

  let lastVisible = firstVisible;
  while (lastVisible + 1 < count && offsets[lastVisible + 1] < viewBottom) {
    lastVisible += 1;
  }

  const startIndex = Math.max(0, firstVisible - overscan);
  const endIndex = Math.min(count, lastVisible + 1 + overscan);
  const topSpacerPx = offsets[startIndex];
  const bottomSpacerPx = Math.max(0, totalHeightPx - offsets[endIndex]);

  return { startIndex, endIndex, topSpacerPx, bottomSpacerPx, totalHeightPx };
}

/**
 * Returns the vertical top offset and height of a specific row index so keyboard navigation
 * or programmatic selection can scroll it into view even when currently outside the rendered window.
 */
export function computeOffsetForIndex(
  ids: readonly string[],
  heights: ReadonlyMap<string, number>,
  index: number,
  defaultRowHeight = DEFAULT_NOTE_ROW_HEIGHT,
  gap = DEFAULT_NOTE_ROW_GAP,
): { top: number; height: number } {
  if (index < 0 || index >= ids.length) return { top: 0, height: 0 };
  let top = 0;
  for (let i = 0; i < index; i += 1) {
    top += (heights.get(ids[i]) ?? defaultRowHeight) + gap;
  }
  return { top, height: heights.get(ids[index]) ?? defaultRowHeight };
}
