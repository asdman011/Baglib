'use client';
import React, { createContext, useCallback, useContext, useEffect, useRef, useState } from 'react';
import { isFullScreenWindow, readTabsPinned, topChromeLayout, writeTabsPinned, type TopChromeLayout } from '../../libs/layout/top-chrome';
import { setWindowFullScreen } from '../../libs/reader/window-full-screen';
import { useThemeLanguage } from './../context/WorkspaceContext';

interface TopChromeState {
  layout: TopChromeLayout;
  tabsPinned: boolean;
  toggleTabsPinned: () => void;
  fullScreen: boolean;
  toggleFullScreen: () => void;
}

const TopChromeContext = createContext<TopChromeState | null>(null);
/** The titlebar and the tabs bar read their buttons' state here; null outside the app shell (tests, detached windows). */
export const useTopChromeOptional = () => useContext(TopChromeContext);

/** KEY-751: the layout of the two top bars for this view, and the reader's choices about them. */
export function useTopChrome(view: string): TopChromeState {
  const [tabsPinned, setTabsPinned] = useState(false);
  const [fullScreen, setFullScreen] = useState(false);
  useEffect(() => { setTabsPinned(readTabsPinned(window.localStorage)); }, []);
  useEffect(() => {
    const check = () => setFullScreen(isFullScreenWindow(window, document));
    check();
    window.addEventListener('resize', check);
    document.addEventListener('fullscreenchange', check);
    return () => { window.removeEventListener('resize', check); document.removeEventListener('fullscreenchange', check); };
  }, []);
  const toggleTabsPinned = useCallback(() => setTabsPinned(current => { writeTabsPinned(window.localStorage, !current); return !current; }), []);
  const toggleFullScreen = useCallback(() => { void setWindowFullScreen(!document.fullscreenElement); }, []);
  return { layout: topChromeLayout({ view, tabsPinned, fullScreen }), tabsPinned, toggleTabsPinned, fullScreen, toggleFullScreen };
}

/**
 * Holds the titlebar and the tabs bar. A bar in 'hover' mode takes no room: it slides out (the tabs bar from under
 * the titlebar, both from the top edge in full screen) when the pointer touches the top edge of the window or rests
 * on the titlebar a moment, or when the keyboard moves into the bars, and slides back a moment after the pointer
 * leaves. Passing over the titlebar on the way to its search box does not drop the tabs over the page.
 */
export function TopChrome({ state, titlebar, tabs }: { state: TopChromeState; titlebar: React.ReactNode; tabs: React.ReactNode }) {
  const { layout } = state;
  const [revealed, setRevealed] = useState(false);
  const hideTimer = useRef<number | undefined>(undefined);
  const dwellTimer = useRef<number | undefined>(undefined);
  const lastNavKey = useRef(0);
  const show = () => { window.clearTimeout(hideTimer.current); window.clearTimeout(dwellTimer.current); setRevealed(true); };
  const showSoon = () => { window.clearTimeout(hideTimer.current); window.clearTimeout(dwellTimer.current); dwellTimer.current = window.setTimeout(() => setRevealed(true), TITLEBAR_DWELL_MS); };
  const hideSoon = () => { window.clearTimeout(dwellTimer.current); window.clearTimeout(hideTimer.current); hideTimer.current = window.setTimeout(() => setRevealed(false), 300); };
  useEffect(() => {
    const key = (event: KeyboardEvent) => { if (event.key === 'Tab' || event.key === 'F6') lastNavKey.current = Date.now(); };
    window.addEventListener('keydown', key, true);
    return () => { window.removeEventListener('keydown', key, true); window.clearTimeout(hideTimer.current); window.clearTimeout(dwellTimer.current); };
  }, []);
  const titlebarHidden = layout.titlebar === 'hover' && !revealed;
  const tabsHidden = layout.tabs === 'hover' && !revealed;
  return (
    <TopChromeContext.Provider value={state}>
      <div data-top-chrome data-titlebar-mode={layout.titlebar} data-tabs-mode={layout.tabs} data-top-revealed={revealed ? '' : undefined}
        className="relative z-[62] shrink-0 transition-[height] duration-200 ease-out" style={{ height: `${layout.reservedRem}rem` }}
        onMouseLeave={hideSoon}
        // Only keyboard moves (Tab, F6) bring the bars out; a tab focused by code or a shortcut leaves them where they are.
        onFocusCapture={() => { if (Date.now() - lastNavKey.current < 1000) show(); }}
        onBlurCapture={event => { if (!event.currentTarget.contains(event.relatedTarget as Node | null)) hideSoon(); }}>
        {/* The holder lets the pointer through; only the bars themselves catch it, so a hidden tabs bar never blocks the page under it. */}
        <div className="pointer-events-none absolute inset-x-0 top-0 flex flex-col transition-transform duration-200 ease-out" style={{ transform: titlebarHidden ? 'translateY(-100%)' : undefined }}>
          <div className="pointer-events-auto relative z-[2] flex flex-col" onMouseEnter={showSoon}
            // A press here is for what was pressed, such as a pinned place, and not for the tabs: they stay away, or go, so the bar of the screen just opened is free.
            onPointerDownCapture={() => { window.clearTimeout(dwellTimer.current); if (layout.titlebar !== 'hover') setRevealed(false); }}>{titlebar}</div>
          <div data-tabs-slot className={`relative z-[1] transition-[transform,opacity] duration-200 ease-out ${layout.tabs === 'hover' ? 'bg-surface shadow-md' : ''}`} onMouseEnter={show}
            style={tabsHidden ? { transform: 'translateY(-100%)', opacity: 0, pointerEvents: 'none' } : { pointerEvents: 'auto' }}>
            {tabs}
          </div>
        </div>
        <FullScreenHint hidden={titlebarHidden} />
        {/* The top edge of the window brings the hidden bars out at once. */}
        {(layout.titlebar === 'hover' || layout.tabs === 'hover') && <div aria-hidden="true" data-top-chrome-edge onMouseEnter={show} className="absolute inset-x-0 top-0 z-[3] h-1.5" />}
      </div>
    </TopChromeContext.Provider>
  );
}

const FULL_SCREEN_HINT_KEY = 'baglib.layout.fullScreenHint.v1', FULL_SCREEN_HINTS = 3, FULL_SCREEN_HINT_MS = 5000;
/** TOP-10: the bar is gone in full screen; one line says where it is, a few seconds, the first three times. */
function FullScreenHint({ hidden }: { hidden: boolean }) {
  const { t, dir } = useThemeLanguage();
  const [shown, setShown] = useState(false);
  useEffect(() => {
    if (!hidden) { setShown(false); return; }
    let seen = 0;
    try { seen = Number(window.localStorage.getItem(FULL_SCREEN_HINT_KEY)) || 0; } catch { /* it is shown again next time */ }
    if (seen >= FULL_SCREEN_HINTS) return;
    try { window.localStorage.setItem(FULL_SCREEN_HINT_KEY, String(seen + 1)); } catch { /* the same */ }
    setShown(true);
    const timer = window.setTimeout(() => setShown(false), FULL_SCREEN_HINT_MS);
    return () => window.clearTimeout(timer);
  }, [hidden]);
  // The region is always there, so that a screen reader hears the line when it comes.
  return <div role="status" dir={dir} className="pointer-events-none fixed inset-x-0 top-4 z-[70] flex justify-center px-4">
    {shown && <span data-full-screen-hint className="rounded-xl bg-surface-raised px-4 py-2.5 text-sm font-medium leading-relaxed text-main shadow-xl ring-1 ring-border">{t('topBarHiddenHint')}</span>}
  </div>;
}

/** How long the pointer rests on the titlebar before the hidden tabs bar comes out. */
const TITLEBAR_DWELL_MS = 350;
