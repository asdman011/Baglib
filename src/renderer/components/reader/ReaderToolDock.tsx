'use client';
import React, { Suspense, useCallback, useEffect, useLayoutEffect, useRef, useState } from 'react';
import { Check, GripHorizontal, Keyboard, Lock, LockOpen, MoreHorizontal } from 'lucide-react';
import { AnchoredPopup } from '../ui/Layer';
import { IconButton } from '../ui/Button';
import { Menu } from '../ui/Menu';
import { matchesShortcut } from '../actions/shortcuts';
import { HIGHLIGHT_COLORS } from '../../libs/reader/highlight-manager';
import { besidePage, clampDockPosition, DEFAULT_DOCK_PREFS, DOCK_MARGIN, dropDock, parseDockPrefs, TOOL_DOCK_STORAGE_KEY, type DockPage, type DockPosition, type ToolDockPrefs } from '../../libs/reader/tool-dock';
import type { MarkupTool } from '../../../shared/pdf-markup';
import type { TranslationKey } from '../../translations';
import { colorKeys, MARKUP_TOOLS } from './ReaderMarkupBar';
import { MarkerDrawer } from './MarkerDrawer';
import type { MarkerPrefs } from '../../../shared/line-marker';

type T = (key: TranslationKey, params?: Record<string, string | number>) => string;
/** Below the reader's top bar: the dock is never dragged over it. */
const TOP_INSET = 52;
// Opened only on demand, so the dialog is not part of the code every start loads.
const ToolDockCustomize = React.lazy(() => import('./ToolDockCustomize').then(module => ({ default: module.ToolDockCustomize })));

/** The dock's saved settings, kept on this computer for every book. */
export function useToolDockPrefs(): [ToolDockPrefs, (next: ToolDockPrefs) => void] {
  const [prefs, setPrefs] = useState<ToolDockPrefs>(() => {
    try { return parseDockPrefs(localStorage.getItem(TOOL_DOCK_STORAGE_KEY)); } catch { return { ...DEFAULT_DOCK_PREFS }; }
  });
  const save = useCallback((next: ToolDockPrefs) => {
    setPrefs(next);
    try { localStorage.setItem(TOOL_DOCK_STORAGE_KEY, JSON.stringify(next)); } catch { /* storage full or blocked: keep it for this session */ }
  }, []);
  return [prefs, save];
}

export interface ReaderToolDockProps {
  prefs: ToolDockPrefs; onPrefs: (next: ToolDockPrefs) => void;
  tool: MarkupTool; onTool: (tool: MarkupTool) => void;
  color: string; onColor: (color: string) => void;
  locked: boolean; onToggleLock: () => void;
  onShowShortcuts: () => void;
  allowedTools?: readonly MarkupTool[];
  /** The drawn highlighter (KEY-822), while it is in the hand on a page without text. */
  marker?: { prefs: MarkerPrefs; onPrefs: (prefs: MarkerPrefs) => void } | null;
  dir: 'rtl' | 'ltr';
  t: T;
}

/**
 * KEY-749: the floating tool dock, as in Acrobat but fixing what its users dislike: it stands at the window's edge
 * (KEY-828), can be dragged anywhere in the reading area, sticks to an edge or to the page, comes back with Reset position, can fade or be hidden,
 * and every tool can be added, removed or reordered.
 */
export function ReaderToolDock({ prefs, onPrefs, tool, onTool, color, onColor, locked, onToggleLock, onShowShortcuts, allowedTools, marker, dir, t }: ReaderToolDockProps) {
  const dockRef = useRef<HTMLDivElement>(null);
  const colorRef = useRef<HTMLButtonElement>(null);
  const [colorOpen, setColorOpen] = useState(false);
  const [customizing, setCustomizing] = useState(false);
  // The drawer opens with the highlighter; the colour button folds it. In a narrow window, where it lies on the page,
  // choosing a colour or drawing folds it too.
  const inking = Boolean(marker);
  const [drawerOpen, setDrawerOpen] = useState(true);
  useEffect(() => { if (inking) setDrawerOpen(true); }, [inking]);
  useEffect(() => {
    if (!inking) return;
    const fold = (event: PointerEvent) => { if (window.innerWidth < 900 && event.target instanceof Element && event.target.closest('[data-pdf-draw-surface]')) setDrawerOpen(false); };
    window.addEventListener('pointerdown', fold, true);
    return () => window.removeEventListener('pointerdown', fold, true);
  }, [inking]);
  const [dragging, setDragging] = useState<DockPosition | null>(null);
  const position = dragging ?? prefs.position;
  const usable = (allowedTools ? prefs.tools.filter(entry => allowedTools.includes(entry)) : prefs.tools);
  const shown = MARKUP_TOOLS.filter(entry => usable.includes(entry.id)).sort((a, b) => usable.indexOf(a.id) - usable.indexOf(b.id));

  const measure = useCallback(() => {
    const dock = dockRef.current; const area = dock?.offsetParent as HTMLElement | null;
    if (!dock || !area) return null;
    return { size: { width: dock.offsetWidth, height: dock.offsetHeight }, area: { width: area.clientWidth, height: Math.max(0, area.clientHeight - TOP_INSET) }, dockRect: dock.getBoundingClientRect(), areaRect: area.getBoundingClientRect() };
  }, []);
  /** The sides of the page in view, from the start edge. */
  const pageInView = useCallback((): DockPage | null => {
    const area = dockRef.current?.offsetParent as HTMLElement | null; if (!area) return null;
    const box = area.getBoundingClientRect();
    const pages = [...area.querySelectorAll<HTMLElement>('[data-page-number]')].map(entry => entry.getBoundingClientRect())
      .filter(rect => rect.width > 80 && rect.bottom > box.top && rect.top < box.bottom);
    if (!pages.length) return null;
    const left = Math.min(...pages.map(rect => rect.left)), right = Math.max(...pages.map(rect => rect.right));
    return dir === 'rtl' ? { start: box.right - right, end: box.right - left } : { start: left - box.left, end: right - box.left };
  }, [dir]);
  const fit = useCallback((next: DockPosition, drop: boolean): DockPosition | null => {
    const box = measure(); if (!box) return null;
    const at = { x: next.x, y: next.y - TOP_INSET };
    const placed = drop ? dropDock(at, box.size, box.area, pageInView()) : clampDockPosition(at, box.size, box.area);
    return { ...placed, y: placed.y + TOP_INSET };
  }, [measure, pageInView]);

  // A smaller window, or a dock that grew, must not leave it out of reach.
  useLayoutEffect(() => {
    if (!prefs.position) return;
    const refit = () => { const next = fit(prefs.position!, false); if (next && (next.x !== prefs.position!.x || next.y !== prefs.position!.y)) onPrefs({ ...prefs, position: { ...next, beside: prefs.position!.beside } }); };
    refit();
    window.addEventListener('resize', refit);
    return () => window.removeEventListener('resize', refit);
  }, [fit, onPrefs, prefs]);

  const startDrag = (event: React.PointerEvent<HTMLButtonElement>) => {
    if (event.button !== 0) return;
    const box = measure(); if (!box) return;
    event.preventDefault();
    const handle = event.currentTarget;
    try { handle.setPointerCapture(event.pointerId); } catch { /* the window listeners below still follow the pointer */ }
    const sign = dir === 'rtl' ? -1 : 1;
    const startX = dir === 'rtl' ? box.areaRect.right - box.dockRect.right : box.dockRect.left - box.areaRect.left;
    const startY = box.dockRect.top - box.areaRect.top;
    const originX = event.clientX; const originY = event.clientY;
    let last: DockPosition = { x: startX, y: startY };
    const move = (moveEvent: PointerEvent) => {
      const next = fit({ x: startX + sign * (moveEvent.clientX - originX), y: startY + (moveEvent.clientY - originY) }, false);
      if (next) { last = next; setDragging(next); }
    };
    const end = () => {
      window.removeEventListener('pointermove', move); window.removeEventListener('pointerup', end); window.removeEventListener('pointercancel', end);
      setDragging(null);
      onPrefs({ ...prefs, position: fit(last, true) ?? last });
    };
    window.addEventListener('pointermove', move); window.addEventListener('pointerup', end); window.addEventListener('pointercancel', end);
  };

  // Alt+M reaches the tools from the keyboard; a hidden dock comes back first.
  const prefsRef = useRef(prefs); prefsRef.current = prefs;
  useEffect(() => {
    const reveal = (event: KeyboardEvent) => {
      if (!matchesShortcut(event, 'reader-toolbar', 'reader')) return;
      const target = event.target;
      if (target instanceof HTMLElement && target.closest('input, textarea, select, [contenteditable="true"], [role="dialog"]')) return;
      event.preventDefault();
      if (prefsRef.current.hidden) onPrefs({ ...prefsRef.current, hidden: false });
      requestAnimationFrame(() => dockRef.current?.querySelector<HTMLButtonElement>('[data-dock-tool]')?.focus());
    };
    window.addEventListener('keydown', reveal);
    return () => window.removeEventListener('keydown', reveal);
  }, [onPrefs]);

  // KEY-828: until the reader moves it, the dock stands at the window's start edge, so the room beside the page is free
  // for comments. Left beside the page, it follows the page's edge: pages move with zoom and scrolling, so check now
  // and then. Where the page leaves no room there, it waits at the window's edge on that side.
  const beside = prefs.hidden ? undefined : prefs.position?.beside;
  const [besideX, setBesideX] = useState<number | null>(null);
  useEffect(() => {
    if (!beside) { setBesideX(null); return; }
    const locate = () => {
      const box = measure(), page = pageInView(); if (!box || !page) return;
      const next = besidePage(beside, box.size.width, box.area.width, page) ?? (beside === 'start' ? DOCK_MARGIN : box.area.width - box.size.width - DOCK_MARGIN);
      setBesideX(current => current !== null && Math.abs(current - next) < 3 ? current : next);
    };
    locate();
    const timer = window.setInterval(locate, 800);
    window.addEventListener('resize', locate);
    return () => { window.clearInterval(timer); window.removeEventListener('resize', locate); };
  }, [beside, measure, pageInView]);

  // KEY-768: while the Menu panel is open on the start side, the dock moves out to sit just beside the panel's
  // edge (as Adobe Acrobat does) instead of being covered, and returns when the panel closes. A dock the reader
  // moved keeps its place unless the panel would cover it. The panel's edge is checked often so the move is prompt.
  const [menuEdge, setMenuEdge] = useState(0);
  useEffect(() => {
    if (prefs.hidden) return;
    const measure = () => {
      const area = dockRef.current?.offsetParent as HTMLElement | null;
      const panel = area?.querySelector<HTMLElement>('[data-reader-chrome="tools"][data-tools-side="start"]');
      let edge = 0;
      if (area && panel) {
        const box = area.getBoundingClientRect(); const rect = panel.getBoundingClientRect();
        if (rect.width > 0) edge = Math.round(dir === 'rtl' ? box.right - rect.left : rect.right - box.left) + 12;
      }
      setMenuEdge(current => (Math.abs(current - edge) < 2 ? current : edge));
    };
    measure();
    const timer = window.setInterval(measure, 200);
    return () => window.clearInterval(timer);
  }, [dir, prefs.hidden]);

  if (prefs.hidden) return null;
  const reduceMotion = typeof window !== 'undefined' && window.matchMedia?.('(prefers-reduced-motion: reduce)').matches;
  const slide: React.CSSProperties = dragging || reduceMotion ? {} : { transition: 'inset-inline-start 180ms ease-out, opacity 300ms' };
  const place: React.CSSProperties = position
    ? { insetInlineStart: dragging ? position.x : Math.max((position.beside && besideX) ?? position.x, menuEdge), top: position.y, ...slide }
    : { insetInlineStart: Math.max(DOCK_MARGIN, menuEdge), top: '50%', transform: 'translateY(-50%)', ...slide };
  const swatch = HIGHLIGHT_COLORS.find(entry => entry.id === color)?.hex;
  return (
    <>
      <div ref={dockRef} role="toolbar" aria-orientation="vertical" aria-keyshortcuts="Alt+M" aria-label={t('markupBarLabel')} data-reader-tool-dock data-dock-placed={beside ? 'page' : prefs.position ? 'moved' : 'default'}
        onClick={event => event.stopPropagation()}
        className={`absolute z-40 flex w-11 flex-col items-center gap-0.5 rounded-2xl border border-border bg-surface/95 p-1 shadow-lg backdrop-blur-sm ${prefs.fade && !dragging ? 'opacity-30 hover:opacity-100 focus-within:opacity-100 transition-opacity duration-300 motion-reduce:transition-none' : ''} ${dragging ? 'cursor-grabbing' : ''}`}
        style={place}>
        <button type="button" data-dock-grip aria-label={t('readerDockMove')} title={t('readerDockMove')} onPointerDown={startDrag}
          className="flex h-4 w-full cursor-grab touch-none items-center justify-center rounded text-text-muted hover:bg-canvas">
          <GripHorizontal size={14} aria-hidden="true" />
        </button>
        {shown.map(entry => {
          const Icon = entry.icon;
          return <IconButton key={entry.id} size="sm" label={t(entry.label)} data-dock-tool={entry.id} aria-pressed={tool === entry.id} onClick={() => onTool(entry.id)}
            className={tool === entry.id ? 'bg-primary/15 text-primary-text' : 'text-text hover:bg-canvas'}>
            <Icon size={16} aria-hidden="true" className={entry.id === 'arrow' ? 'rtl:-scale-x-100' : undefined} />
          </IconButton>;
        })}
        <span className="my-0.5 h-px w-6 bg-border" aria-hidden="true" />
        <button ref={colorRef} type="button" data-dock-color aria-haspopup="dialog" aria-expanded={marker ? drawerOpen : colorOpen} aria-label={t('readerDockColor')} title={t('readerDockColor')} onClick={() => marker ? setDrawerOpen(value => !value) : setColorOpen(value => !value)}
          className="flex size-8 items-center justify-center rounded-md hover:bg-canvas">
          <span className="size-4 rounded-full border border-black/15" style={{ backgroundColor: swatch }} aria-hidden="true" />
        </button>
        <IconButton size="sm" label={t(locked ? 'markupLockOn' : 'markupLockOff')} data-dock-lock aria-pressed={locked} onClick={onToggleLock}
          className={locked ? 'bg-emerald-600 text-white hover:bg-emerald-700' : 'text-text hover:bg-canvas'}>
          {locked ? <Lock size={15} aria-hidden="true" /> : <LockOpen size={15} aria-hidden="true" />}
        </IconButton>
        <Menu portal align="start" trigger={props => <IconButton {...props} size="sm" label={t('readerDockOptions')} data-dock-options className="text-text hover:bg-canvas"><MoreHorizontal size={16} /></IconButton>}
          items={[
            { id: 'dock-customize', label: t('readerDockCustomize'), onClick: () => setCustomizing(true) },
            { id: 'dock-reset-position', label: t('readerDockResetPosition'), disabled: !prefs.position, onClick: () => onPrefs({ ...prefs, position: null }) },
            { id: 'dock-fade', label: <span className="flex items-center justify-between gap-3">{t('readerDockFade')}{prefs.fade && <Check size={14} aria-hidden="true" />}</span>, onClick: () => onPrefs({ ...prefs, fade: !prefs.fade }) },
            { id: 'dock-shortcuts', label: t('readerShortcutsTitle'), icon: <Keyboard size={14} />, separator: true, onClick: onShowShortcuts },
            { id: 'dock-hide', label: t('readerDockHide'), separator: true, onClick: () => onPrefs({ ...prefs, hidden: true }) },
          ]} />
        {marker && drawerOpen && !dragging && <MarkerDrawer color={color} onColor={id => { onColor(id); if (window.innerWidth < 900) setDrawerOpen(false); }} prefs={marker.prefs} onPrefs={marker.onPrefs} t={t} />}
      </div>
      {colorOpen && <AnchoredPopup anchor={colorRef} align="start" onClose={() => setColorOpen(false)} role="dialog" aria-label={t('readerDockColor')} data-dock-color-panel=""
        className="flex items-center gap-2 rounded-xl border border-border bg-surface p-2 shadow-lg">
        {HIGHLIGHT_COLORS.map((entry, index) => <button key={entry.id} type="button" data-markup-color={entry.id} aria-pressed={color === entry.id}
          aria-label={t('markupColorButton', { color: t(colorKeys[entry.id]), key: index + 1 })} title={t('markupColorButton', { color: t(colorKeys[entry.id]), key: index + 1 })}
          onClick={() => { onColor(entry.id); setColorOpen(false); }}
          className={`size-6 rounded-full border border-black/10 ${color === entry.id ? 'ring-2 ring-emerald-500 ring-offset-1 ring-offset-surface' : ''}`} style={{ backgroundColor: entry.hex }} />)}
      </AnchoredPopup>}
      {customizing && <Suspense fallback={null}><ToolDockCustomize tools={prefs.tools} allowedTools={allowedTools} onChange={tools => onPrefs({ ...prefs, tools })} onClose={() => setCustomizing(false)} t={t} /></Suspense>}
    </>
  );
}

