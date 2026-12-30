'use client';

import React, { useEffect, useRef, useState, useSyncExternalStore } from 'react';
import { createPortal } from 'react-dom';
import { BookA, BookOpen, Pin, Search } from 'lucide-react';
import { useWorkspace } from '../context/WorkspaceContext';
import { useStudyNotes } from '../../hooks/useStudyNotes';
import { NAV_ITEMS, navItemAvailable } from './nav-model';
import type { TranslationKey } from '../../translations';
import { NewObjectMenu } from './NewObjectMenu';
import { NotificationBadge, NotificationBell, useUnreadNotificationCount } from './NotificationCenter';
import { useAddons } from '../features/useAddons';
import { matchesShortcut, shortcutHint } from '../actions/shortcuts';
import { MOST_PINS, togglePin } from '../../../shared/nav-pins';
import { canPin, useNavPins } from './nav-pins-store';
import { useOpenPlace } from './use-open-place';

/** Each app has its own colour, the same in both themes. */
const COLORS: Record<string, string> = {
  dashboard: 'bg-slate-600', planner: 'bg-indigo-600', statistics: 'bg-cyan-700',
  library: 'bg-sky-600', categories: 'bg-sky-800', lectures: 'bg-red-600',
  islamic: 'bg-green-800', quran: 'bg-emerald-600', sunnah: 'bg-teal-600', bayan: 'bg-rose-600', dictionary: 'bg-amber-600',
  notes: 'bg-violet-600', 'notes-boards': 'bg-pink-700', 'notes-cards': 'bg-fuchsia-600',
  pathways: 'bg-orange-700',
  settings: 'bg-zinc-600', support: 'bg-zinc-600',
};
/** TOP-06: four places per row, one row per group, with group names distinct from place names. */
export const LAUNCHER_GROUPS: readonly { id: string; labelKey: TranslationKey; itemIds: readonly string[] }[] = [
  { id: 'home', labelKey: 'navHomeGroup', itemIds: ['dashboard', 'planner', 'pathways', 'statistics'] },
  { id: 'library', labelKey: 'navLibraryGroup', itemIds: ['library', 'lectures', 'feed', 'categories'] },
  { id: 'islamic', labelKey: 'navIslamicGroup', itemIds: ['quran', 'sunnah', 'bayan', 'dictionary'] },
  { id: 'notes', labelKey: 'navNotesGroup', itemIds: ['notes', 'notes-boards', 'notes-cards', 'islamic'] },
];
const GROUPS = LAUNCHER_GROUPS;
export const OPEN_APP_LAUNCHER_EVENT = 'baglib:open-app-launcher';
const OPEN_DELAY = 120, CLOSE_DELAY = 280;
const never = () => () => {};

/**
 * KEY-522: the app's navigation (it replaced the sidebar): nine dots, shown by hovering, pressing or Ctrl+B. A press keeps
 * it open until pressed again. The panel stays in the page while closed, so what it lists is always there to be opened.
 */
export function AppLauncher({ onSearchQuran, onSearchSunnah }: { onSearchQuran?: () => void; onSearchSunnah?: () => void }) {
  const { t, dir, lang, viewMode, setViewMode, researchEditorAvailable, activeBook, books } = useWorkspace();
  const { enabledMap } = useAddons();
  const { notes } = useStudyNotes();
  const [open, setOpen] = useState(false);
  const [kept, setKept] = useState(false);
  const [pressed, setPressed] = useState(0);
  const button = useRef<HTMLButtonElement>(null);
  const panel = useRef<HTMLDivElement>(null);
  const timer = useRef<ReturnType<typeof setTimeout> | undefined>(undefined);
  const inPage = useSyncExternalStore(never, () => true, () => false);
  const wait = (run: () => void, delay: number) => { clearTimeout(timer.current); timer.current = setTimeout(run, delay); };
  useEffect(() => () => clearTimeout(timer.current), []);
  const close = () => {
    clearTimeout(timer.current);
    if (panel.current?.contains(document.activeElement)) button.current?.focus();
    setOpen(false); setKept(false);
  };
  const keep = (focus: boolean) => {
    clearTimeout(timer.current);
    setPressed(value => value + 1);
    setOpen(true); setKept(true);
    if (focus) requestAnimationFrame(() => (panel.current?.querySelector<HTMLElement>('[data-nav-item][aria-current=page]') ?? panel.current?.querySelector<HTMLElement>('[data-nav-item]'))?.focus());
  };
  const enter = (event: React.PointerEvent) => { if (event.pointerType === 'touch') return; wait(() => setOpen(true), OPEN_DELAY); };
  const leave = (event: React.PointerEvent) => {
    if (event.pointerType === 'touch' || kept) { clearTimeout(timer.current); return; }
    wait(() => { if (!panel.current?.contains(document.activeElement) && !document.querySelector('[data-baglib-menu]')) setOpen(false); }, CLOSE_DELAY);
  };
  // From the keyboard (no click count), go on into the apps.
  const press = (event: React.MouseEvent) => { if (open && kept) { close(); setPressed(value => value + 1); } else keep(event.detail === 0); };

  const latest = useRef({ open, kept, close, keep });
  useEffect(() => { latest.current = { open, kept, close, keep }; });
  useEffect(() => {
    const show = () => latest.current.keep(true);
    const keys = (event: KeyboardEvent) => {
      if (event.defaultPrevented || !matchesShortcut(event, 'navigation')) return;
      event.preventDefault();
      if (latest.current.open && latest.current.kept) latest.current.close(); else show();
    };
    window.addEventListener('keydown', keys);
    window.addEventListener(OPEN_APP_LAUNCHER_EVENT, show);
    return () => { window.removeEventListener('keydown', keys); window.removeEventListener(OPEN_APP_LAUNCHER_EVENT, show); };
  }, []);
  useEffect(() => {
    if (!open) return;
    const outside = (event: MouseEvent) => {
      const target = event.target as Element;
      if (!panel.current?.contains(target) && !button.current?.contains(target) && !target.closest?.('[data-baglib-menu],[role=menu]')) latest.current.close();
    };
    const escape = (event: KeyboardEvent) => {
      if (event.key !== 'Escape' || document.querySelector('[data-baglib-menu],[role=menu]')) return;
      event.preventDefault(); event.stopImmediatePropagation();
      button.current?.focus();
      latest.current.close();
    };
    document.addEventListener('mousedown', outside);
    document.addEventListener('keydown', escape, true);
    return () => { document.removeEventListener('mousedown', outside); document.removeEventListener('keydown', escape, true); };
  }, [open]);

  const go = (run: () => void) => { close(); run(); };
  const openPlace = useOpenPlace();
  const [pins, setPins] = useNavPins();
  const openItem = (id: string) => go(() => openPlace(id));
  const count = (id: string) => id === 'library' ? books.length : id === 'categories' ? new Set(books.flatMap(book => book.categories)).size : id === 'notes' ? notes.length : 0;

  /** The arrows go to the nearest app in their direction, whatever the number of columns. */
  const arrows = (event: React.KeyboardEvent) => {
    const step = { ArrowDown: [0, 1], ArrowUp: [0, -1], ArrowRight: [1, 0], ArrowLeft: [-1, 0] }[event.key];
    const from = (document.activeElement as HTMLElement | null)?.closest<HTMLElement>('[data-nav-item]');
    if (!step || !from || !panel.current?.contains(from)) return;
    event.preventDefault();
    const at = from.getBoundingClientRect();
    let best: HTMLElement | null = null, least = Infinity;
    for (const item of panel.current.querySelectorAll<HTMLElement>('[data-nav-item]')) {
      const box = item.getBoundingClientRect();
      const along = step[0] ? (box.left - at.left) * step[0] : (box.top - at.top) * step[1];
      const across = Math.abs(step[0] ? box.top - at.top : box.left - at.left);
      if (item === from || along < 8 || (step[0] && across > 12)) continue;
      const distance = along + across * 0.5;
      if (distance < least) { least = distance; best = item; }
    }
    best?.focus();
  };

  const tile = (id: string) => {
    const item = NAV_ITEMS[id];
    if (item && !navItemAvailable(id, researchEditorAvailable, enabledMap)) return null;
    const Icon = item?.icon ?? BookA;
    const label = item ? t(item.labelKey) : t('dictionaryOpen');
    const current = Boolean(item?.viewMode && item.actionType === 'view' && item.viewMode === viewMode);
    const search = id === 'quran' ? onSearchQuran : id === 'sunnah' ? onSearchSunnah : undefined;
    const searchLabel = t(id === 'quran' ? 'quranGlobalSearch' : 'sunnahSearchAll');
    const number = count(id);
    return (
      <li key={id} className={`group flex min-w-0 items-center rounded-xl transition-colors hover:bg-canvas ${current ? 'bg-primary/10 ring-1 ring-inset ring-primary-text/30' : ''}`}>
        <button type="button" data-nav-item={id} data-titlebar-dictionary={id === 'dictionary' || undefined} aria-label={label} aria-current={current ? 'page' : undefined} title={item?.tooltipKey ? t(item.tooltipKey) : label} onClick={() => openItem(id)}
          className="flex min-w-0 flex-1 cursor-pointer items-center gap-2.5 rounded-xl p-1.5 text-start text-xs font-semibold leading-relaxed focus-visible:outline-2 focus-visible:outline-focus">
          <span className={`grid size-8 shrink-0 place-items-center rounded-lg text-white shadow-sm transition-transform group-hover:scale-110 motion-reduce:transform-none ${COLORS[id] ?? 'bg-zinc-600'}`}><Icon className="size-4.5" aria-hidden="true" /></span>
          <span className="line-clamp-2 min-w-0 flex-1">{label}</span>
          {number > 0 && <span className="shrink-0 rounded-full bg-canvas px-1.5 text-[10px] text-muted tabular-nums">{number.toLocaleString(lang)}</span>}
        </button>
        {search && (
          <button type="button" data-app-search={id} onClick={() => go(search)} aria-label={searchLabel} title={searchLabel}
            className="me-1 shrink-0 cursor-pointer rounded-lg p-1.5 text-muted hover:bg-surface hover:text-main focus-visible:outline-2 focus-visible:outline-focus"><Search className="size-3.5" aria-hidden="true" /></button>
        )}
        {/* KEY-801: keeps this place at the top of the window. */}
        {canPin(id) && (() => {
          const pinned = pins.includes(id), full = !pinned && pins.length >= MOST_PINS;
          const action = full ? t('pinsFull') : `${t(pinned ? 'pinRemove' : 'pinAdd')}: ${label}`;
          return <button type="button" data-app-pin={id} aria-pressed={pinned} aria-disabled={full || undefined} aria-label={action} title={action} onClick={() => { if (!full) setPins(togglePin(pins, id)); }}
            className={`me-1 shrink-0 cursor-pointer rounded-lg p-1 hover:bg-surface hover:text-main focus-visible:opacity-100 focus-visible:outline-2 focus-visible:outline-focus ${pinned ? 'text-primary-text' : 'text-muted opacity-0 group-hover:opacity-100'}`}><Pin className={`size-3.5 ${pinned ? 'fill-current' : ''}`} aria-hidden="true" /></button>;
        })()}
      </li>
    );
  };

  const grid = 'grid grid-cols-2 gap-1 sm:grid-cols-4';
  const unread = useUnreadNotificationCount();
  const hint = `${t('appLauncher')} (${shortcutHint('navigation')})`;
  return (
    <>
      <button ref={button} type="button" data-app-launcher data-open={open || undefined} aria-label={unread ? `${t('appLauncher')} · ${t('notificationBellUnread', { count: unread })}` : t('appLauncher')} title={open ? undefined : hint}
        aria-haspopup="dialog" aria-expanded={open} aria-controls="app-launcher-panel" onPointerEnter={enter} onPointerLeave={leave} onClick={press}
        className={`app-launcher relative shrink-0 cursor-pointer rounded-lg p-1.5 transition-colors focus-visible:outline-2 focus-visible:outline-focus ${open ? 'bg-primary/15 text-primary-text' : 'text-muted hover:bg-canvas hover:text-main'}`}>
        {/* A new key on each press plays the dots again. */}
        <svg key={pressed} data-played={pressed > 0 || undefined} viewBox="0 0 24 24" className="pointer-events-none size-5" fill="currentColor" aria-hidden="true">
          {[0, 1, 2, 3, 4, 5, 6, 7, 8].map(dot => {
            const column = dot % 3, row = Math.floor(dot / 3);
            return <circle key={dot} cx={4 + column * 8} cy={4 + row * 8} r="2.1" style={{ '--dot-x': column - 1, '--dot-y': row - 1, '--dot-wait': `${(column + row) * 45}ms` } as React.CSSProperties} />;
          })}
        </svg>
        {/* KEY-599: unread notifications show on the launcher, since the bell is inside its panel. */}
        <NotificationBadge count={unread} className="absolute -top-1 -end-1" />
      </button>
      {inPage && createPortal(
        <div ref={panel} id="app-launcher-panel" dir={dir} data-app-launcher-panel={open ? 'open' : 'closed'} role="dialog" aria-label={t('appLauncher')} hidden={!open}
          onPointerEnter={event => { if (event.pointerType !== 'touch') clearTimeout(timer.current); }} onPointerLeave={leave} onKeyDown={arrows}
          className="app-launcher-panel fixed start-2 top-[3.25rem] z-[8900] max-h-[calc(100dvh-4rem)] w-[44rem] max-w-[calc(100vw-1rem)] overflow-y-auto overscroll-contain rounded-2xl border border-subtle bg-surface-raised p-3 font-sans text-main shadow-2xl select-none">
          <div className="mb-2 flex items-center justify-between gap-3">
            <button type="button" data-app-home onClick={() => openItem('dashboard')} title={t('navDashboard')} aria-label={t('navDashboard')} className="flex min-w-0 cursor-pointer items-center gap-2.5 rounded-lg p-1 text-start hover:bg-canvas focus-visible:outline-2 focus-visible:outline-focus">
              <span className="grid size-8 shrink-0 place-items-center rounded-lg border border-primary-text/30 bg-primary/10 text-primary-text"><BookOpen className="size-4" aria-hidden="true" /></span>
              <span className="min-w-0">
                <span className="block truncate font-display text-sm font-bold leading-snug">{t('brand')}</span>
                <span className="block truncate text-[10px] leading-snug text-muted">{t('brandSubtitle')}</span>
              </span>
            </button>
            <div className="flex shrink-0 items-center gap-1">
              {/* KEY-599: the notification bell lives in the side navigation. */}
              <NotificationBell onOpen={close} />
              <NewObjectMenu className="shrink-0" onActionComplete={close} />
            </div>
          </div>
          <nav id="workspace-navigation" aria-label={t('navGlobal')} className="space-y-1.5">
            {GROUPS.map(group => {
              const visibleItems = group.itemIds.filter(id => !NAV_ITEMS[id] || navItemAvailable(id, researchEditorAvailable, enabledMap));
              if (visibleItems.length === 0) return null;
              return (
                <section key={group.id} aria-label={t(group.labelKey)}>
                  <h2 className="px-1.5 pb-0.5 text-[11px] font-bold leading-relaxed text-muted">{t(group.labelKey)}</h2>
                  <ul className={grid}>{visibleItems.map(tile)}</ul>
                </section>
              );
            })}
          </nav>
          {activeBook && (
            <button type="button" data-app-resume onClick={() => go(() => setViewMode('reader'))} title={t('navResumeBook')} aria-label={`${t('navResumeBook')}: ${activeBook.title}`}
              className="mt-2 flex w-full cursor-pointer items-center gap-3 rounded-xl border border-subtle bg-canvas p-2 text-start text-xs hover:border-primary-text focus-visible:outline-2 focus-visible:outline-focus">
              <BookOpen className="size-4 shrink-0 text-primary-text" aria-hidden="true" />
              <span className="shrink-0 font-bold text-primary-text">{t('currentBook')}</span>
              <span className="min-w-0 flex-1 truncate leading-relaxed" dir="auto">{activeBook.title}</span>
            </button>
          )}
          <ul className={`${grid} sticky -bottom-3 -mb-3 mt-2 border-t border-subtle bg-surface-raised py-2`}>{['settings', 'support'].map(tile)}</ul>
        </div>, document.body)}
    </>
  );
}
