export const WIDTHS_KEY = 'baglib.panel-widths.v1';

export interface PanelSpec {
  id: string;
  selector: string;
  /** The edge that moves: `end` for a panel at the start side, `start` for one at the end side. */
  edge: 'start' | 'end';
  min: number;
  max: number;
  /** Over the page rather than beside it. */
  floats?: boolean;
  /** The width is a column of the parent's grid, set by this property. */
  variable?: string;
  /** A property of the page that follows the width of the panel when it is over the page. */
  shared?: string;
  /** Alone in an element of its own width. */
  wrapped?: boolean;
  /** The inline width the panel has of its own. */
  own?: string;
}

/** The app's side panels. The reader's side panel and the split views have a divider of their own. */
export const PANELS: PanelSpec[] = [
  { id: 'notes-tree', selector: '[data-notes-tree-pane]', edge: 'end', min: 160, max: 560 },
  { id: 'notes-list', selector: '[data-notes-list-pane]', edge: 'end', min: 200, max: 720 },
  { id: 'note-details', selector: '[data-note-details-pane]', edge: 'start', min: 220, max: 720, wrapped: true },
  { id: 'companion', selector: '[data-companion-pane]', edge: 'start', min: 260, max: 1000, shared: '--companion-width', own: 'min(380px, 45vw)' },
  { id: 'note-side', selector: '[data-note-side-panel]', edge: 'start', min: 260, max: 900, floats: true },
  { id: 'assistant', selector: '[data-assistant-panel="compact"]', edge: 'start', min: 300, max: 900, floats: true },
  { id: 'assistant-wide', selector: '[data-assistant-panel="expanded"]', edge: 'start', min: 360, max: 1100, floats: true },
  { id: 'assistant-sources', selector: '[data-assistant-sources]', edge: 'end', min: 200, max: 560, variable: '--assistant-sources' },
  { id: 'planner-lists', selector: '[data-planner-start]', edge: 'end', min: 180, max: 480 },
  { id: 'planner-details', selector: '[data-planner-details-pane]', edge: 'start', min: 260, max: 720 },
  { id: 'library-filters', selector: '[data-library-filters-pane]', edge: 'end', min: 200, max: 520 },
  { id: 'lists', selector: '[data-lists-pane]', edge: 'end', min: 200, max: 560 },
  { id: 'coursera-left', selector: '[data-coursera-left-panel]', edge: 'start', min: 220, max: 720 },
  { id: 'pathway-list', selector: '[data-pathway-list]', edge: 'end', min: 180, max: 480, variable: '--pathway-list' },
  { id: 'pathway-end', selector: '[data-pathway-end]', edge: 'start', min: 180, max: 560, variable: '--pathway-end' },
  { id: 'lecture-tools', selector: '[data-lecture-study-tools]', edge: 'start', min: 220, max: 640, variable: '--lecture-tools' },
  { id: 'lecture-list', selector: '[data-lecture-series-list]', edge: 'end', min: 200, max: 560, variable: '--lecture-list' },
  { id: 'islamic-study', selector: '[data-islamic-reader-panel]', edge: 'start', min: 280, max: 1100, floats: true },
  { id: 'quran-topics', selector: '[data-quran-topic-drawer]', edge: 'start', min: 280, max: 900, floats: true },
  { id: 'quran-similar', selector: '[data-quran-similar-drawer]', edge: 'start', min: 280, max: 900, floats: true },
  { id: 'reader-annotations', selector: '[data-reader-annotations]', edge: 'start', min: 260, max: 800, floats: true },
  { id: 'reader-search', selector: '[data-reader-search-drawer]', edge: 'end', min: 260, max: 800, floats: true },
  { id: 'reader-contents', selector: '[data-reader-toc-drawer]', edge: 'end', min: 240, max: 800, floats: true },
  { id: 'reader-knowledge', selector: '[data-reader-knowledge-drawer]', edge: 'start', min: 260, max: 800, floats: true },
  { id: 'reader-notes', selector: '[data-reader-notes-panel="vertical"]', edge: 'start', min: 260, max: 900 },
  { id: 'reader-pages', selector: '[data-reader-pages-drawer]', edge: 'end', min: 200, max: 640, floats: true },
  { id: 'pdf-library', selector: '[data-reader-chrome="library"]', edge: 'end', min: 180, max: 560 },
  { id: 'pdf-tools', selector: '[data-reader-chrome="tools"]', edge: 'start', min: 240, max: 720 },
  { id: 'pdf-versions', selector: '[data-pdf-versions-drawer]', edge: 'start', min: 260, max: 800, floats: true },
  { id: 'pdf-accessibility', selector: '[data-pdf-accessibility-drawer]', edge: 'start', min: 280, max: 900, floats: true },
  { id: 'ocr-inspector', selector: '[data-ocr-inspector]', edge: 'start', min: 300, max: 1000, floats: true },
  { id: 'research-sidebar', selector: '.research-sidebar', edge: 'end', min: 200, max: 560 },
  { id: 'research-info', selector: '.research-info-drawer', edge: 'start', min: 280, max: 800, floats: true },
  { id: 'sheet-start', selector: '[data-sheet-side="start"]', edge: 'end', min: 260, max: 1000, floats: true },
  { id: 'sheet-end', selector: '[data-sheet-side="end"]', edge: 'start', min: 260, max: 1000, floats: true },
  { id: 'feed-sidebar', selector: '[data-feed-sidebar-pane]', edge: 'end', min: 180, max: 480 },
  { id: 'feed-stream', selector: '[data-feed-stream-pane]', edge: 'end', min: 240, max: 640 },
];

export function clampPanelWidth(spec: Pick<PanelSpec, 'min' | 'max' | 'floats'>, width: number, viewport: number): number {
  const most = Math.max(120, Math.min(spec.max, Math.round(viewport * (spec.floats ? 0.95 : 0.6))));
  return Math.round(Math.min(most, Math.max(Math.min(spec.min, most), width)));
}

/** Where on the screen the edge that moves is. */
export function panelEdgeX(spec: Pick<PanelSpec, 'edge'>, box: { left: number; right: number }, rtl: boolean): { x: number; side: 'left' | 'right' } {
  const side = (spec.edge === 'end') !== rtl ? 'right' : 'left';
  return { x: side === 'right' ? box.right : box.left, side };
}

/** A panel that fills its place (a narrow window, or a panel kept inside another) has no edge to move. */
export function isFreeEdge(box: { width: number }, parent: { width: number } | undefined, viewport: number): boolean {
  if (box.width >= viewport - 8) return false;
  return !parent || parent.width === 0 || box.width < parent.width - 8;
}

export function readPanelWidths(saved: string | null): Record<string, number> {
  try {
    const value = JSON.parse(saved ?? '{}') as Record<string, unknown>;
    return Object.fromEntries(Object.entries(value).filter((entry): entry is [string, number] => typeof entry[1] === 'number' && Number.isFinite(entry[1]) && entry[1] > 0));
  } catch { return {}; }
}
