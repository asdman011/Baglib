/** KEY-821: the note box opens beside the words, not on them. */
export interface Area { left: number; top: number; right: number; bottom: number }
export interface BesidePlace { x: number; y: number; /** Over the words: when the box grows it grows upwards, so that they stay in sight. */ up?: boolean }

const GAP = 12, EDGE = 8;
const clamp = (value: number, low: number, high: number) => Math.max(low, Math.min(value, Math.max(low, high)));

/**
 * In the free margin beside the page when there is room, at the height of the words; else under the words, else over
 * them, else beside them. Only in a window too small for any of these may it lie on the words.
 */
export function beside(words: Area, page: Area | null, size: { width: number; height: number }, view: { width: number; height: number }, rtl = false): BesidePlace {
  const { width, height } = size;
  const y = clamp(words.top - 8, EDGE, view.height - height - EDGE);
  const right = (area: Area) => area.right + GAP + width <= view.width - EDGE ? { x: area.right + GAP, y } : null;
  const left = (area: Area) => area.left - GAP - width >= EDGE ? { x: area.left - GAP - width, y } : null;
  const sides = (area: Area) => rtl ? left(area) ?? right(area) : right(area) ?? left(area);
  const margin = page && sides(page);
  if (margin) return margin;
  const x = clamp(rtl ? words.right - width : words.left, EDGE, view.width - width - EDGE);
  if (words.bottom + GAP + height <= view.height - EDGE) return { x, y: words.bottom + GAP };
  if (words.top - GAP - height >= EDGE) return { x, y: words.top - GAP - height, up: true };
  return sides(words) ?? { x, y: clamp(words.bottom + GAP, EDGE, view.height - height - EDGE) };
}

/** The area around all of these, or null for none. */
export function around(areas: readonly Area[]): Area | null {
  if (!areas.length) return null;
  // Read one by one: a browser's own rectangle cannot be copied with a spread.
  return { left: Math.min(...areas.map(area => area.left)), top: Math.min(...areas.map(area => area.top)), right: Math.max(...areas.map(area => area.right)), bottom: Math.max(...areas.map(area => area.bottom)) };
}
