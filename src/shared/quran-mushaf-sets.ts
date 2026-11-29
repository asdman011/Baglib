/**
 * KEY-488: Mushaf layouts with the one script and the one font each is drawn with.
 *
 * A pairing is here only when QUL's own pages say so (the "Related resources" of the layout, script and font pages, or
 * the layout's description, all read on 2026-11-29). Before a set is offered, the reader also checks the installed files:
 * see `setProblem` in mushaf-set-check.ts. Nothing is matched by name alone.
 */
export interface QuranMushafSet {
  id: string;
  layout: string;
  script: string;
  font: string;
  pages: number;
  lines: number;
  /** One font file per page, whose letters are whole words, or one ordinary text font. */
  kind: 'page-glyphs' | 'text';
  /** QUL's page preview is drawn with a different cut of the same typeface, which QUL does not offer for download. */
  previewDiffers?: boolean;
}

export const QURAN_MUSHAF_SETS: readonly QuranMushafSet[] = [
  { id: 'v4', layout: 'mushaf-layout/19', script: 'quran-script/47', font: 'font/240', pages: 604, lines: 15, kind: 'page-glyphs' },
  { id: 'v1', layout: 'mushaf-layout/15', script: 'quran-script/57', font: 'font/238', pages: 604, lines: 15, kind: 'page-glyphs' },
  { id: 'v2', layout: 'mushaf-layout/10', script: 'quran-script/61', font: 'font/249', pages: 604, lines: 15, kind: 'page-glyphs' },
  { id: 'indopak-15', layout: 'mushaf-layout/12', script: 'quran-script/59', font: 'font/242', pages: 610, lines: 15, kind: 'text' },
  { id: 'indopak-13-taj', layout: 'mushaf-layout/313', script: 'quran-script/59', font: 'font/242', pages: 847, lines: 13, kind: 'text' },
  { id: 'indopak-13', layout: 'mushaf-layout/236', script: 'quran-script/59', font: 'font/242', pages: 849, lines: 13, kind: 'text', previewDiffers: true },
  { id: 'digital-khatt', layout: 'mushaf-layout/21', script: 'quran-script/48', font: 'font/247', pages: 604, lines: 15, kind: 'text', previewDiffers: true },
];

/** Layouts that were checked and are deliberately not matched. */
export const QURAN_UNMATCHED_LAYOUTS: Readonly<Record<string, 'incomplete' | 'unstated'>> = {
  // Its file has no surah headings or basmalas after the first page, and repeats five words on page 304.
  'mushaf-layout/8': 'incomplete',
  // Its file has one basmala instead of 112, and its preview uses another script and font than its related list.
  'mushaf-layout/571': 'incomplete',
  // QUL's page does not say which script and font it belongs to.
  'mushaf-layout/11': 'unstated',
  'mushaf-layout/570': 'unstated',
};

export const mushafSetOfLayout = (id: string): QuranMushafSet | undefined => QURAN_MUSHAF_SETS.find(set => set.layout === id);

/** The other parts a resource needs before it can be read: a layout needs its script and font; these need each other. */
export function mushafSetCompanions(id: string): string[] {
  const layout = mushafSetOfLayout(id);
  if (layout) return [layout.script, layout.font];
  const found = new Set<string>();
  for (const set of QURAN_MUSHAF_SETS) { if (set.script === id) found.add(set.font); if (set.font === id) found.add(set.script); }
  return [...found];
}

export const isMushafSetPart = (id: string): boolean => QURAN_MUSHAF_SETS.some(set => set.layout === id || set.script === id || set.font === id);
