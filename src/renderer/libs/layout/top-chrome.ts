/**
 * KEY-751: how the two bars at the top of the window (the titlebar with search, apps and settings, and the tabs bar)
 * share the space. The tabs bar is hidden by default and slides out from under the titlebar when the pointer comes
 * up to it; the reader can keep it shown. In window full screen both bars hide and come down together from the top
 * edge. The dashboard always shows both.
 */
export type TopBarMode = 'fixed' | 'hover';
export interface TopChromeLayout { titlebar: TopBarMode; tabs: TopBarMode; /** Room the bars take from the page, in rem. */ reservedRem: number }

export const TITLEBAR_REM = 3;
export const TABS_BAR_REM = 2.5;
export const TABS_PINNED_KEY = 'baglib.layout.tabsPinned.v1';

export function topChromeLayout({ view, tabsPinned, fullScreen }: { view: string; tabsPinned: boolean; fullScreen: boolean }): TopChromeLayout {
  if (view === 'dashboard') return { titlebar: 'fixed', tabs: 'fixed', reservedRem: TITLEBAR_REM + TABS_BAR_REM };
  if (fullScreen) return { titlebar: 'hover', tabs: 'hover', reservedRem: 0 };
  return tabsPinned
    ? { titlebar: 'fixed', tabs: 'fixed', reservedRem: TITLEBAR_REM + TABS_BAR_REM }
    : { titlebar: 'fixed', tabs: 'hover', reservedRem: TITLEBAR_REM };
}

/** Hidden unless the reader chose to keep it shown. */
export function readTabsPinned(storage: Pick<Storage, 'getItem'> | null | undefined): boolean {
  try { return storage?.getItem(TABS_PINNED_KEY) === '1'; } catch { return false; }
}

export function writeTabsPinned(storage: Pick<Storage, 'setItem'> | null | undefined, pinned: boolean): void {
  try { storage?.setItem(TABS_PINNED_KEY, pinned ? '1' : '0'); } catch { /* the choice lasts for this session */ }
}

/** The window fills the screen: our own full screen (Full view, the titlebar button) or the system's (F11 in the window frame). */
export function isFullScreenWindow(win: Pick<Window, 'innerWidth' | 'innerHeight'> & { screen: Pick<Screen, 'width' | 'height'> }, doc: Pick<Document, 'fullscreenElement'>): boolean {
  return !!doc.fullscreenElement || (win.innerWidth >= win.screen.width && win.innerHeight >= win.screen.height);
}
