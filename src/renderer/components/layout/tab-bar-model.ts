/**
 * KEY-419 (WS-3): the tab bar's pure rules. Keyboard shortcuts, the tab next to the focused one, where a
 * dragged tab lands, and each tab's label and icon. No React, so it is unit-tested directly.
 */
import type { LucideIcon } from 'lucide-react';
import { FileQuestion } from 'lucide-react';
import { NAV_ITEMS } from './nav-model';
import type { TranslationKey } from '../../translations';
import { parseBookTarget } from '../../../shared/study-notes';
import { currentLocation, type TabLocation, type TabsState, type WorkspaceTab, type WorkspaceView } from '../../../shared/workspace-tabs';

export type TabCommand =
  | { type: 'new' }
  | { type: 'close' }
  | { type: 'reopen' }
  | { type: 'next' }
  | { type: 'previous' }
  | { type: 'index'; index: number }
  | { type: 'last' };

interface KeyLike { key: string; code?: string; ctrlKey: boolean; metaKey?: boolean; shiftKey: boolean; altKey: boolean }

/**
 * Ctrl+T new, Ctrl+W (or Ctrl+F4) close, Ctrl+Shift+T reopen, Ctrl+Tab / Ctrl+PageDown next,
 * Ctrl+Shift+Tab / Ctrl+PageUp previous, Ctrl+1…8 a tab, Ctrl+9 the last tab. Cmd works like Ctrl.
 * Keys are read from `code` when present so Arabic keyboard layouts work the same.
 */
export function tabShortcut(event: KeyLike): TabCommand | null {
  const ctrl = event.ctrlKey || !!event.metaKey;
  if (!ctrl || event.altKey) return null;
  const code = event.code ?? '';
  const key = event.key.toLowerCase();
  if (code === 'Tab' || key === 'tab') return event.shiftKey ? { type: 'previous' } : { type: 'next' };
  if (code === 'PageDown' || key === 'pagedown') return event.shiftKey ? null : { type: 'next' };
  if (code === 'PageUp' || key === 'pageup') return event.shiftKey ? null : { type: 'previous' };
  if (code === 'KeyT' || (!code && key === 't')) return event.shiftKey ? { type: 'reopen' } : { type: 'new' };
  if (event.shiftKey) return null;
  if (code === 'KeyW' || code === 'F4' || (!code && (key === 'w' || key === 'f4'))) return { type: 'close' };
  const digit = /^Digit([1-9])$/u.exec(code)?.[1] ?? (!code && /^[1-9]$/u.test(key) ? key : undefined);
  if (digit) return digit === '9' ? { type: 'last' } : { type: 'index', index: Number(digit) - 1 };
  return null;
}

/** The tab a shortcut moves to (wrapping around), or null when it stays put. */
export function shortcutTarget(state: TabsState, command: TabCommand): string | null {
  const { tabs } = state;
  if (tabs.length === 0) return null;
  const at = Math.max(0, tabs.findIndex(tab => tab.id === state.activeId));
  switch (command.type) {
    case 'next': return tabs.length > 1 ? tabs[(at + 1) % tabs.length].id : null;
    case 'previous': return tabs.length > 1 ? tabs[(at - 1 + tabs.length) % tabs.length].id : null;
    case 'index': return tabs[command.index]?.id ?? null;
    case 'last': return tabs[tabs.length - 1].id;
    default: return null;
  }
}

/** A tab's box along the bar, in screen pixels. */
export interface TabSpan { id: string; start: number; width: number }

/**
 * Where a dragged tab lands: the index among the other tabs, from the pointer's x and the boxes of the tabs
 * as laid out. In RTL the bar runs right to left, so the first tab is the rightmost.
 */
export function dropIndex(pointerX: number, spans: TabSpan[], draggedId: string, dir: 'rtl' | 'ltr'): number {
  const others = spans.filter(span => span.id !== draggedId);
  let index = 0;
  for (const span of others) {
    const middle = span.start + span.width / 2;
    if (dir === 'ltr' ? pointerX > middle : pointerX < middle) index += 1;
  }
  return index;
}

/** A pointer that moved less than this is a click, not a drag. */
export const DRAG_THRESHOLD_PX = 5;

/** The navigation item that names a view, for its label and icon. */
function navItemFor(view: WorkspaceView) {
  return Object.values(NAV_ITEMS).find(item => item.viewMode === view);
}

export function tabIcon(view: WorkspaceView): LucideIcon {
  return navItemFor(view)?.icon ?? FileQuestion;
}

/** A place's own title (a book, surah, hadith, note…), or the name of its view. */
export function locationLabel(location: Pick<TabLocation, 'view' | 'title'>, t: (key: TranslationKey) => string): string {
  const title = location.title.trim();
  if (title) return title;
  const key = navItemFor(location.view)?.labelKey;
  return key ? t(key) : t('workspaceTabUntitled');
}

/**
 * The tab's own title, or the name of its view. KEY-752: a reader tab shows its book's current title from the
 * Library when `bookTitle` knows it, so the title follows details read after the tab opened, and renames.
 */
export function tabLabel(tab: WorkspaceTab, t: (key: TranslationKey) => string, bookTitle?: (id: string) => string | undefined): string {
  const location = currentLocation(tab);
  if (bookTitle && location.view === 'reader' && location.target) {
    const id = parseBookTarget(location.target)?.id;
    const live = id ? bookTitle(id)?.trim() : undefined;
    if (live) return live;
  }
  return locationLabel(location, t);
}

// KEY-420 (WS-4): back and forward inside a tab.

export type HistoryCommand = 'back' | 'forward';

/**
 * Alt+Left / Alt+Right. The arrows follow what the user sees: in Arabic the back arrow points right, so
 * Alt+Right goes back. The BrowserBack / BrowserForward keys work in both languages.
 */
export function historyShortcut(event: KeyLike, dir: 'rtl' | 'ltr'): HistoryCommand | null {
  if (event.key === 'BrowserBack') return 'back';
  if (event.key === 'BrowserForward') return 'forward';
  if (!event.altKey || event.ctrlKey || event.metaKey || event.shiftKey) return null;
  const left = event.key === 'ArrowLeft' || event.code === 'ArrowLeft';
  const right = event.key === 'ArrowRight' || event.code === 'ArrowRight';
  if (!left && !right) return null;
  return (left === (dir === 'ltr')) ? 'back' : 'forward';
}

/** The mouse's back (button 3) and forward (button 4) buttons. */
export function mouseHistoryButton(button: number): HistoryCommand | null {
  if (button === 3) return 'back';
  if (button === 4) return 'forward';
  return null;
}

/** Pressing an arrow this long opens its history list, as a right-click does. */
export const HISTORY_HOLD_MS = 450;

/**
 * KEY-468: browser-style dragging. While a tab is dragged it follows the pointer and the tabs between its old place
 * and its landing place slide one slot to make room. Returns how many slots (in reading order) a tab moves:
 * -1 one slot towards the start, +1 one slot towards the end, 0 stays. `spanIds` is the bar's order when the drag began;
 * `target` is the landing index among the other tabs (as from `dropIndex`).
 */
export function dragSlotShift(spanIds: readonly string[], draggedId: string, target: number, id: string): -1 | 0 | 1 {
  const from = spanIds.indexOf(draggedId);
  const at = spanIds.indexOf(id);
  if (from < 0 || at < 0 || id === draggedId) return 0;
  const rest = at < from ? at : at - 1;
  if (target > from && rest >= from && rest < target) return -1;
  if (target < from && rest >= target && rest < from) return 1;
  return 0;
}

/** Pixels for a slot shift: reading order runs right-to-left in Arabic. */
export function slotShiftPx(slots: -1 | 0 | 1, slotWidth: number, dir: 'rtl' | 'ltr'): number {
  return slots * slotWidth * (dir === 'rtl' ? -1 : 1);
}

/**
 * KEY-468: dropping a tab on the middle of another tab groups them. The middle half of each other tab (as drawn now)
 * is its "group with" zone; nearer the edges the drag keeps reordering.
 */
export function mergeTargetAt(pointerX: number, rects: readonly TabSpan[], draggedId: string): string | null {
  for (const rect of rects) {
    if (rect.id === draggedId) continue;
    if (pointerX >= rect.start + rect.width * 0.25 && pointerX <= rect.start + rect.width * 0.75) return rect.id;
  }
  return null;
}

export interface QuickOpenPosition {
  left: number;
  top: number;
  maxHeight: number;
  maxWidth: number;
}

/**
 * KEY-716: keeps the quick-open (+ button) menu completely inside the app window
 * in both RTL and LTR. Prefers extending into the open side after the + button,
 * flips to the opposite edge if that would overflow, and clamps to the viewport.
 */
export function computeQuickOpenPosition(
  anchor: { left: number; right: number; bottom: number },
  menuWidth: number,
  viewport: { width: number; height: number },
  dir: 'rtl' | 'ltr',
  margin = 8,
): QuickOpenPosition {
  const maxWidth = Math.max(160, viewport.width - margin * 2);
  const width = Math.min(menuWidth > 0 ? menuWidth : 288, maxWidth);

  let left: number;
  if (dir === 'rtl') {
    // Prefer aligning menu's right edge with anchor's right edge (extending leftward);
    // flip to anchor's left edge if it would overflow the left window edge.
    const alignedRight = anchor.right - width;
    left = alignedRight >= margin ? alignedRight : anchor.left;
  } else {
    // Prefer aligning menu's left edge with anchor's left edge (extending rightward);
    // flip to anchor's right edge if it would overflow the right window edge.
    const alignedLeft = anchor.left;
    left = alignedLeft + width <= viewport.width - margin ? alignedLeft : anchor.right - width;
  }

  // Final viewport clamp so the menu can never clip past either horizontal edge.
  left = Math.max(margin, Math.min(left, viewport.width - margin - width));

  const top = Math.max(margin, anchor.bottom);
  const maxHeight = Math.max(120, viewport.height - top - margin);

  return { left, top, maxHeight, maxWidth };
}
