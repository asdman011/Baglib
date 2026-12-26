import { OPACITY_RANGE, WORD_OPACITY, WORD_THICKNESS, type Box, type Point, type ShapeMark } from './pdf-markup';

/**
 * KEY-822: the drawn highlighter, for pages without text. A stroke is always a straight band. On print it is fitted to
 * the line of print it touches (its height and its slight tilt); where no line is found (drawings, tables, very dark
 * scans) it stays a plain level band of the chosen thickness.
 */
export interface MarkerPrefs {
  /** Thickness on screen, in pixels. */ size: number; fit: boolean; opacity: number;
  /** KEY-830: the same for highlights on words; thickness in percent of the words' height. */
  wordOpacity: number; wordThickness: number;
}
export const MARKER_SIZE = { least: 6, most: 44, step: 2 };
export const DEFAULT_MARKER: MarkerPrefs = { size: 26, fit: true, opacity: 1, wordOpacity: WORD_OPACITY, wordThickness: 100 };
export const MARKER_STORAGE_KEY = 'baglib.reader.marker.v1';
/** The marker's inks: laid over the scan as real ink is, so they are lighter than the colours of marks on words. */
export const MARKER_INK: Record<string, string> = { amber: '#f7d55a', emerald: '#7fd3a9', rose: '#f3a3b5', sky: '#8cc8f0', violet: '#bfa2f2' };

export const markerSize = (size: number) => Math.round(Math.max(MARKER_SIZE.least, Math.min(MARKER_SIZE.most, size)));
export function parseMarkerPrefs(raw: string | null | undefined): MarkerPrefs {
  try {
    const value = JSON.parse(raw || '{}') as Partial<MarkerPrefs>;
    const within = (at: unknown, range: { least: number; most: number }, usual: number) => typeof at === 'number' && at >= range.least && at <= range.most ? at : usual;
    return {
      size: typeof value.size === 'number' && Number.isFinite(value.size) ? markerSize(value.size) : DEFAULT_MARKER.size, fit: value.fit !== false,
      opacity: within(value.opacity, OPACITY_RANGE, 1), wordOpacity: within(value.wordOpacity, OPACITY_RANGE, WORD_OPACITY), wordThickness: within(value.wordThickness, WORD_THICKNESS, 100),
    };
  } catch { return { ...DEFAULT_MARKER }; }
}

/** Part of a page as shades of grey (0 black, 255 white); `top` is where it begins on a page of `pageHeight` such rows. */
export interface GreyStrip { data: Uint8Array | Uint8ClampedArray; width: number; height: number; top: number; pageHeight: number }
/** A line of print, in the strip's pixels: its middle at `x0`, where the stroke began, how much it falls per pixel, and its height. */
export interface PrintLine { middle: number; tilt: number; height: number }

/** The line of print nearest to a stroke from `x0` to `x1` at row `y` of the page, or null when there is none to be sure of. */
export function findPrintLine(strip: GreyStrip, x0: number, x1: number, y: number): PrintLine | null {
  const { data, width, height, top, pageHeight } = strip;
  // A short stroke looks further along the line, so that its tilt can be seen.
  const least = width * .25, grow = Math.max(0, least - Math.abs(x1 - x0)) / 2;
  const from = Math.max(0, Math.round(Math.min(x0, x1) - grow)), to = Math.min(width - 1, Math.round(Math.max(x0, x1) + grow));
  if (to - from < 20) return null;
  const reach = Math.round(pageHeight * .03), row = Math.round(y - top);
  const shades = new Uint32Array(256);
  let seen = 0;
  for (let at = Math.max(0, row - reach); at <= Math.min(height - 1, row + reach); at += 2) for (let x = from; x <= to; x += 3) { shades[data[at * width + x]]++; seen++; }
  if (!seen) return null;
  let paper = 255;
  for (let left = seen * .2; paper > 0; paper--) { left -= shades[paper]; if (left <= 0) break; }
  if (paper < 90) return null;
  const ink = paper * .6, step = Math.max(1, Math.floor((to - from) / 260)), columns = Math.floor((to - from) / step) + 1;
  let best: { sharp: number; tilt: number; rows: Float64Array } | null = null;
  for (let turn = -12; turn <= 12; turn++) {
    const tilt = turn / 500, rows = new Float64Array(reach * 2 + 1);
    for (let index = 0; index < rows.length; index++) {
      let dark = 0;
      for (let x = from; x <= to; x += step) { const at = Math.round(row + index - reach + tilt * (x - x0)); if (at >= 0 && at < height && data[at * width + x] < ink) dark++; }
      rows[index] = dark / columns;
    }
    const mean = rows.reduce((sum, value) => sum + value, 0) / rows.length, sharp = rows.reduce((sum, value) => sum + (value - mean) ** 2, 0);
    // Between equals, the straighter one.
    if (!best || sharp > best.sharp * (1 + 1e-9) || sharp === best.sharp && Math.abs(tilt) < Math.abs(best.tilt)) best = { sharp, tilt, rows };
  }
  const rows = best!.rows.map((value, index, all) => (value * 2 + (all[index - 1] ?? value) + (all[index + 1] ?? value)) / 4);
  let peak = 0;
  for (let index = 1; index < rows.length; index++) if (rows[index] - Math.abs(index - reach) * .004 > rows[peak] - Math.abs(peak - reach) * .004) peak = index;
  if (rows[peak] < .03 || rows[peak] > .85) return null;
  const thin = Math.max(.012, rows[peak] * .07);
  /** Where the print ends on one side: blank paper, or the thin place between two close lines. Null when neither comes. */
  const edge = (direction: -1 | 1): number | null => {
    let low = peak;
    for (let index = peak + direction; index >= 0 && index < rows.length; index += direction) {
      if (rows[index] <= thin) return index - direction;
      if (rows[index] < rows[low]) low = index;
      else if (rows[low] < rows[peak] * .3 && rows[index] > rows[peak] * .6) return low;
    }
    return null;
  };
  const above = edge(-1), below = edge(1);
  if (above === null || below === null) return null;
  const tall = Math.max(pageHeight * .012, below - above + pageHeight * .004);
  if (tall > pageHeight * .055) return null;
  return { middle: row + top + (above + below) / 2 - reach, tilt: best!.tilt, height: tall };
}

/** What a new highlight on words keeps of the chosen ink; nothing when it is the usual one. */
export const wordInkOf = (prefs: MarkerPrefs) => ({ ...(prefs.wordOpacity !== WORD_OPACITY ? { opacity: prefs.wordOpacity } : {}), ...(prefs.wordThickness !== 100 ? { thickness: prefs.wordThickness } : {}) });

/** What a stroke needs to know of the page it is on. */
export interface MarkerPage { number: number; /** Size on screen, in pixels. */ width: number; height: number }
export const MIN_STROKE = 6;
/** Degrees off level at which a stroke is let go of the line of print, and under which it is held again. */
export const FREE_ANGLE = { from: 15, back: 11 };
/** KEY-830: whether the hand has clearly left the level. The first pixels say nothing of the direction. */
export function strokeIsFree(page: MarkerPage, start: Point, end: Point, was = false): boolean {
  const across = Math.abs(end.x - start.x) / 100 * page.width, down = Math.abs(end.y - start.y) / 100 * page.height;
  return Math.hypot(across, down) >= 24 && Math.atan2(down, across) * 180 / Math.PI >= (was ? FREE_ANGLE.back : FREE_ANGLE.from);
}

/** The mark a stroke makes. Points are percentages of the page. Null when it is too short to be meant. */
export function markerFromStroke(page: MarkerPage, start: Point, end: Point, color: string, prefs: MarkerPrefs, free: boolean, strip: GreyStrip | null): ShapeMark | null {
  const inside = (value: number) => Math.max(0, Math.min(100, value)), two = (value: number) => Math.round(value * 100) / 100;
  let from = { x: inside(start.x), y: inside(start.y) }, to = { x: inside(end.x), y: free ? inside(end.y) : inside(start.y) };
  if (Math.hypot((to.x - from.x) / 100 * page.width, (to.y - from.y) / 100 * page.height) < MIN_STROKE) return null;
  let thickness = prefs.size / page.width * 100;
  if (prefs.fit && strip) {
    // A free line keeps its own way, and is as tall as the print where it began.
    const line = findPrintLine(strip, from.x / 100 * strip.width, (free ? from.x : to.x) / 100 * strip.width, from.y / 100 * strip.pageHeight);
    if (line && free) thickness = line.height / strip.width * 100;
    else if (line) {
      to = { x: to.x, y: (line.middle + line.tilt * (to.x - from.x) / 100 * strip.width) / strip.pageHeight * 100 };
      from = { x: from.x, y: line.middle / strip.pageHeight * 100 };
      thickness = line.height / strip.width * 100;
    }
  }
  if (!free && from.x > to.x) [from, to] = [to, from];
  const mark = { page: page.number, shape: 'marker' as const, color: MARKER_INK[color] ? color : 'amber', from: { x: two(from.x), y: two(inside(from.y)) }, to: { x: two(to.x), y: two(inside(to.y)) }, thickness: two(thickness), ratio: Math.round(page.height / page.width * 10000) / 10000 };
  return { ...mark, box: markerBox(mark), ...(prefs.opacity < 1 ? { opacity: prefs.opacity } : {}) };
}

type Band = { from: Point; to: Point; /** Percent of the page's width. */ thickness: number; /** The page's height for a width of one. */ ratio: number };
/** The four corners of a drawn line, in percentages of the page. */
export function markerCorners({ from, to, thickness, ratio }: Band): Point[] {
  const across = to.x - from.x, down = (to.y - from.y) * ratio, length = Math.hypot(across, down) || 1;
  const sideX = -down / length * thickness / 2, sideY = across / length * thickness / 2 / ratio;
  return [{ x: from.x + sideX, y: from.y + sideY }, { x: to.x + sideX, y: to.y + sideY }, { x: to.x - sideX, y: to.y - sideY }, { x: from.x - sideX, y: from.y - sideY }];
}
/** Thickness a drawn line can be given afterwards, in percent of the page's width. */
export const LINE_THICKNESS = { least: .4, most: 8, step: .1 };
/** What changes in a drawn line's place when it is made thicker or thinner. */
export function rethick(mark: ShapeMark, thickness: number): { thickness: number; box: Box } | null {
  return mark.from && mark.to && mark.ratio ? { thickness, box: markerBox({ from: mark.from, to: mark.to, thickness, ratio: mark.ratio }) } : null;
}
function markerBox(band: Band): Box {
  const corners = markerCorners(band), two = (value: number) => Math.round(Math.max(0, Math.min(100, value)) * 100) / 100;
  const x = two(Math.min(...corners.map(corner => corner.x))), y = two(Math.min(...corners.map(corner => corner.y)));
  return { x, y, width: two(Math.max(...corners.map(corner => corner.x)) - x), height: two(Math.max(...corners.map(corner => corner.y)) - y) };
}
