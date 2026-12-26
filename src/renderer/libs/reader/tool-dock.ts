import type { MarkupTool } from '../../../shared/pdf-markup';

/**
 * KEY-749: the reader's floating tool dock. It keeps which tools it shows, where it was left, and whether it
 * fades or is hidden. A position is measured from the reading direction's start edge, so a dock left beside the
 * page in English stays beside it, mirrored, in Arabic.
 */
export type DockSide = 'start' | 'end';
export interface DockPosition {
  x: number; y: number;
  /** KEY-828: left right beside the page, on this side of it; the dock then follows the page's edge as it zooms. */
  beside?: DockSide;
}
/** Where the page's two sides are, from the reading direction's start edge. */
export interface DockPage { start: number; end: number }
export interface ToolDockPrefs { tools: MarkupTool[]; position: DockPosition | null; fade: boolean; hidden: boolean }
export interface DockSize { width: number; height: number }

export const ALL_DOCK_TOOLS: readonly MarkupTool[] = ['select', 'highlight', 'underline', 'strike', 'comment', 'rect', 'oval', 'arrow', 'text', 'area', 'stamp', 'measure'];
export const DEFAULT_DOCK_TOOLS: readonly MarkupTool[] = ['select', 'highlight', 'underline', 'strike', 'comment', 'text', 'rect', 'area'];
export const DEFAULT_DOCK_PREFS: ToolDockPrefs = { tools: [...DEFAULT_DOCK_TOOLS], position: null, fade: false, hidden: false };
export const TOOL_DOCK_STORAGE_KEY = 'baglib.reader.toolDock.v1';
/** How far from an edge the dock sits, and how close to an edge a drop must be to snap to it. */
export const DOCK_MARGIN = 12;
export const DOCK_SNAP = 48;
/** The assistant's round button stands in the end corner at the foot; a dock left at that edge stays above it. */
export const ASSISTANT_ROOM = 108;
/** Between the dock and a page it sticks to; a drop this close to that place sticks. */
export const DOCK_PAGE_GAP = 16;

/** Reads saved settings, dropping anything unknown or broken, so a bad value never hides the tools for good. */
export function parseDockPrefs(raw: string | null | undefined): ToolDockPrefs {
  if (!raw) return { ...DEFAULT_DOCK_PREFS, tools: [...DEFAULT_DOCK_TOOLS] };
  try {
    const value = JSON.parse(raw) as Partial<Record<keyof ToolDockPrefs, unknown>>;
    const tools = Array.isArray(value.tools)
      ? value.tools.filter((tool, index, list): tool is MarkupTool => typeof tool === 'string' && ALL_DOCK_TOOLS.includes(tool as MarkupTool) && list.indexOf(tool) === index)
      : [...DEFAULT_DOCK_TOOLS];
    const position = value.position && typeof value.position === 'object'
      && Number.isFinite((value.position as DockPosition).x) && Number.isFinite((value.position as DockPosition).y)
      ? { x: (value.position as DockPosition).x, y: (value.position as DockPosition).y, ...(['start', 'end'].includes((value.position as DockPosition).beside as string) ? { beside: (value.position as DockPosition).beside } : {}) } : null;
    return { tools, position, fade: value.fade === true, hidden: value.hidden === true };
  } catch {
    return { ...DEFAULT_DOCK_PREFS, tools: [...DEFAULT_DOCK_TOOLS] };
  }
}

/** Keeps the whole dock inside the reading area, so it can never be dragged out of reach. */
export function clampDockPosition(position: DockPosition, size: DockSize, area: DockSize): DockPosition {
  const maxX = Math.max(0, area.width - size.width);
  const maxY = Math.max(0, area.height - size.height);
  return { x: Math.round(Math.min(Math.max(0, position.x), maxX)), y: Math.round(Math.min(Math.max(0, position.y), maxY)) };
}

/** A drop near the start or end edge settles at the edge's margin; anywhere else it stays where it was left. */
export function snapDockPosition(position: DockPosition, size: DockSize, area: DockSize): DockPosition {
  const clamped = clampDockPosition(position, size, area);
  const endX = Math.max(0, area.width - size.width - DOCK_MARGIN);
  if (clamped.x <= DOCK_SNAP) return { ...clamped, x: Math.min(DOCK_MARGIN, endX) };
  if (area.width - size.width - clamped.x <= DOCK_SNAP) return { x: endX, y: Math.max(0, Math.min(clamped.y, area.height - size.height - ASSISTANT_ROOM)) };
  return clamped;
}

/** The dock's place right beside the page, or null when the page leaves no room for it on that side. */
export function besidePage(side: DockSide, width: number, area: number, page: DockPage): number | null {
  const x = Math.round(side === 'start' ? page.start - width - DOCK_PAGE_GAP : page.end + DOCK_PAGE_GAP);
  return x >= DOCK_MARGIN && x + width + DOCK_MARGIN <= area ? x : null;
}

/** A drop near the window's edge settles there; one near the page's edge, outside it, sticks to the page; any other stays, also over the page. */
export function dropDock(position: DockPosition, size: DockSize, area: DockSize, page: DockPage | null): DockPosition {
  const snapped = snapDockPosition(position, size, area);
  if (!page || snapped.x !== clampDockPosition(position, size, area).x) return snapped;
  for (const beside of ['start', 'end'] as const) {
    const x = besidePage(beside, size.width, area.width, page);
    if (x !== null && Math.abs(snapped.x - x) <= DOCK_PAGE_GAP) return { ...snapped, x, beside };
  }
  return snapped;
}

/** Moves one tool to a new place in the dock, or adds it there when it is not in it yet. */
export function placeDockTool(tools: readonly MarkupTool[], tool: MarkupTool, index: number): MarkupTool[] {
  const rest = tools.filter(entry => entry !== tool);
  const at = Math.min(Math.max(0, index), rest.length);
  return [...rest.slice(0, at), tool, ...rest.slice(at)];
}
