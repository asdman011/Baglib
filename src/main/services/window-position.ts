/**
 * KEY-464: where to reopen a small floating window. A saved position is kept only if the window still fits on one of
 * the current work areas (screens can be unplugged or rearranged); otherwise it is pulled inside the nearest one.
 */
export interface Rect { x: number; y: number; width: number; height: number }

export function placeOnScreen(saved: { x: number; y: number } | null | undefined, size: { width: number; height: number }, workAreas: Rect[]): { x: number; y: number } | null {
  if (!saved || !Number.isFinite(saved.x) || !Number.isFinite(saved.y) || !workAreas.length) return null;
  const centre = { x: saved.x + size.width / 2, y: saved.y + size.height / 2 };
  const distance = (area: Rect) => {
    const dx = Math.max(area.x - centre.x, 0, centre.x - (area.x + area.width));
    const dy = Math.max(area.y - centre.y, 0, centre.y - (area.y + area.height));
    return dx * dx + dy * dy;
  };
  const area = [...workAreas].sort((a, b) => distance(a) - distance(b))[0]!;
  const clamp = (value: number, min: number, max: number) => Math.round(Math.min(Math.max(value, min), Math.max(min, max)));
  return {
    x: clamp(saved.x, area.x, area.x + area.width - size.width),
    y: clamp(saved.y, area.y, area.y + area.height - size.height),
  };
}
