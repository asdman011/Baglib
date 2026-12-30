/**
 * KEY-970: the drawn pages of the Madinah Mushaf keep the wide margins of the printed one: the names stand far over the text and
 * the page number far under it. On a screen that room is worth more as larger letters, so the names and the number come close to
 * the text and only the paper around them is left out. The text itself is never touched. All 604 pages share one frame, measured
 * page by page: the text stands from 70 to 478, on the first two pages in the middle.
 */
const DRAWN = 'viewBox="0 0 382.68 547.09"';
/** What is kept of a drawn page, in the units of the drawing. */
const KEPT = { width: 293, height: 459 };
/** Height for each pixel of width. */
export const DRAWN_PAGE_RATIO = KEPT.height / KEPT.width;
/** The space over and under a page on the strip. */
export const PAGE_SPACE = 8;
/** Pages set in letters have no names and no number; fifteen lines make them this high. */
const LETTER_PAGE_RATIO = 1.49;

export const pageRatio = (page: { glyphLines?: unknown } | undefined): number => page?.glyphLines ? LETTER_PAGE_RATIO : DRAWN_PAGE_RATIO;

const move = (svg: string, id: string, x: number, y: number) => svg.replace(new RegExp(`<g\\b(?=[^>]*\\bid="${id}")(?![^>]*\\btransform=)`, 'u'), `<g transform="translate(${x} ${y})"`);

/** The same drawing in its closer frame; a drawing of another kind comes back as it is. */
export function closerPage(svg: string, page: number): string {
  if (!svg.includes(DRAWN) || !svg.includes('id="md-page-inner"')) return svg;
  // Right-hand and left-hand pages have their margins mirrored.
  const left = page <= 2 ? 45 : page % 2 ? 22 : 68.5, top = page <= 2 ? 45 : 41;
  let close = svg.replace(DRAWN, `viewBox="${left} ${top} ${KEPT.width} ${KEPT.height}"`);
  close = move(close, 'md-non-quranic-header-juz-name', -17, 31);
  close = move(close, 'md-non-quranic-header-surah-name', 18, 31);
  return move(close, 'md-non-quranic-page-number', 0, -28);
}
