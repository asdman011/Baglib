'use client';

import React, { useEffect, useRef, useState } from 'react';
import { ArrowLeft, ArrowRight, BookA, Search } from 'lucide-react';
import { useWorkspace } from '../context/WorkspaceContext';
import { AnchoredPopup } from '../ui/Layer';
import { NAV_ITEMS } from './nav-model';
import { OPEN_DICTIONARY_EVENT } from '../../../shared/dictionary-features';

/** The order of the launcher. Each app has its own colour, the same in both themes. */
const APPS: { id: string; color: string }[] = [
  { id: 'quran', color: 'bg-emerald-600' },
  { id: 'sunnah', color: 'bg-teal-600' },
  { id: 'bayan', color: 'bg-rose-600' },
  { id: 'dictionary', color: 'bg-amber-600' },
  { id: 'library', color: 'bg-sky-600' },
  { id: 'lectures', color: 'bg-red-600' },
  { id: 'notes', color: 'bg-violet-600' },
  { id: 'notes-cards', color: 'bg-fuchsia-600' },
  { id: 'planner', color: 'bg-indigo-600' },
  { id: 'coursera', color: 'bg-blue-600' },
];
const OPEN_DELAY = 120, CLOSE_DELAY = 280;

/** KEY-522: the apps in one nine-dot button, shown by hovering or pressing. A press keeps it open until pressed again. */
export function AppLauncher({ onSearchQuran, onSearchSunnah }: { onSearchQuran: () => void; onSearchSunnah: () => void }) {
  const { t, dir, viewMode, setViewMode } = useWorkspace();
  const [open, setOpen] = useState(false);
  const [kept, setKept] = useState(false);
  const [pressed, setPressed] = useState(0);
  const button = useRef<HTMLButtonElement>(null);
  const panel = useRef<HTMLDivElement>(null);
  const timer = useRef<ReturnType<typeof setTimeout> | undefined>(undefined);
  const wait = (run: () => void, delay: number) => { clearTimeout(timer.current); timer.current = setTimeout(run, delay); };
  useEffect(() => () => clearTimeout(timer.current), []);
  const close = (focus = false) => {
    clearTimeout(timer.current);
    if (focus || panel.current?.contains(document.activeElement)) button.current?.focus();
    setOpen(false); setKept(false);
  };
  const enter = (event: React.PointerEvent) => { if (event.pointerType === 'touch') return; wait(() => setOpen(true), OPEN_DELAY); };
  const leave = (event: React.PointerEvent) => {
    if (event.pointerType === 'touch' || kept) { clearTimeout(timer.current); return; }
    wait(() => { if (!panel.current?.contains(document.activeElement)) setOpen(false); }, CLOSE_DELAY);
  };
  const press = (event: React.MouseEvent) => {
    clearTimeout(timer.current);
    setPressed(value => value + 1);
    if (open && kept) { close(); return; }
    setOpen(true); setKept(true);
    // From the keyboard, go on into the apps.
    if (event.detail === 0) requestAnimationFrame(() => panel.current?.querySelector<HTMLElement>('[data-app]')?.focus());
  };
  const go = (run: () => void) => { close(); run(); };
  const openApp = (id: string) => go(() => {
    if (id === 'dictionary') { window.dispatchEvent(new CustomEvent(OPEN_DICTIONARY_EVENT)); return; }
    const item = NAV_ITEMS[id];
    if (item?.viewMode) setViewMode(item.viewMode);
    if (id === 'notes-cards') window.dispatchEvent(new CustomEvent('baglib:open-cards'));
  });
  const arrows = (event: React.KeyboardEvent) => {
    const steps: Record<string, number> = { ArrowDown: 2, ArrowUp: -2, ArrowRight: dir === 'rtl' ? -1 : 1, ArrowLeft: dir === 'rtl' ? 1 : -1 };
    const apps = [...(panel.current?.querySelectorAll<HTMLElement>('[data-app]') ?? [])];
    const at = apps.indexOf(document.activeElement as HTMLElement);
    if (!steps[event.key] || at < 0) return;
    event.preventDefault();
    apps[Math.max(0, Math.min(apps.length - 1, at + steps[event.key]))].focus();
  };
  const Arrow = dir === 'rtl' ? ArrowLeft : ArrowRight;
  return (
    <>
      <button ref={button} type="button" data-app-launcher data-open={open || undefined} aria-label={t('appLauncher')} title={open ? undefined : t('appLauncher')}
        aria-haspopup="dialog" aria-expanded={open} onPointerEnter={enter} onPointerLeave={leave} onClick={press}
        className={`app-launcher shrink-0 cursor-pointer rounded-lg p-1.5 transition-colors focus-visible:outline-2 focus-visible:outline-focus ${open ? 'bg-primary/15 text-primary-text' : 'text-muted hover:bg-canvas hover:text-main'}`}>
        {/* A new key on each press plays the dots again. */}
        <svg key={pressed} data-played={pressed > 0 || undefined} viewBox="0 0 24 24" className="pointer-events-none size-5" fill="currentColor" aria-hidden="true">
          {[0, 1, 2, 3, 4, 5, 6, 7, 8].map(dot => {
            const column = dot % 3, row = Math.floor(dot / 3);
            return <circle key={dot} cx={4 + column * 8} cy={4 + row * 8} r="2.1" style={{ '--dot-x': column - 1, '--dot-y': row - 1, '--dot-wait': `${(column + row) * 45}ms` } as React.CSSProperties} />;
          })}
        </svg>
      </button>
      {open && (
        <AnchoredPopup anchor={button} align="start" onClose={() => close()} dir={dir} data-app-launcher-panel role="dialog" aria-label={t('appLauncher')}
          onPointerEnter={event => { if (event.pointerType !== 'touch') clearTimeout(timer.current); }} onPointerLeave={leave} onKeyDown={arrows}
          className="app-launcher-panel w-[23rem] max-w-[calc(100vw-1rem)] rounded-2xl border border-subtle bg-surface-raised p-4 text-main shadow-2xl">
          <div ref={panel}>
            <div className="mb-3 flex items-center justify-between gap-3">
              <h2 className="text-base font-bold leading-relaxed">{t('appLauncher')}</h2>
              <button type="button" data-app-home onClick={() => go(() => setViewMode('dashboard'))} className="flex cursor-pointer items-center gap-2 rounded-lg px-2 py-1 text-sm text-primary-text hover:bg-canvas focus-visible:outline-2 focus-visible:outline-focus">
                {t('navDashboard')}<Arrow className="size-4" aria-hidden="true" />
              </button>
            </div>
            <ul className="grid grid-cols-2 gap-1">
              {APPS.map(({ id, color }) => {
                const item = NAV_ITEMS[id];
                const Icon = item?.icon ?? BookA;
                const label = item ? t(item.labelKey) : t('dictionaryOpen');
                const current = Boolean(item?.viewMode && item.actionType === 'view' && item.viewMode === viewMode);
                const search = id === 'quran' ? onSearchQuran : id === 'sunnah' ? onSearchSunnah : null;
                return (
                  <li key={id} className={`group flex items-center rounded-xl transition-colors focus-within:bg-canvas hover:bg-canvas ${current ? 'bg-primary/10' : ''}`}>
                    <button type="button" data-app={id} data-titlebar-dictionary={id === 'dictionary' || undefined} aria-current={current ? 'page' : undefined} title={label} onClick={() => openApp(id)}
                      className="flex min-w-0 flex-1 cursor-pointer items-center gap-3 rounded-xl p-2 text-start text-sm leading-relaxed focus-visible:outline-2 focus-visible:outline-focus">
                      <span className={`grid size-8 shrink-0 place-items-center rounded-lg text-white shadow-sm transition-transform group-hover:scale-110 motion-reduce:transform-none ${color}`}><Icon className="size-4.5" aria-hidden="true" /></span>
                      <span className="line-clamp-2">{label}</span>
                    </button>
                    {search && (
                      <button type="button" data-app-search={id} onClick={() => go(search)} aria-label={t(id === 'quran' ? 'quranGlobalSearch' : 'sunnahSearchAll')} title={t(id === 'quran' ? 'quranGlobalSearch' : 'sunnahSearchAll')}
                        className="me-1 shrink-0 cursor-pointer rounded-lg p-1.5 text-muted hover:bg-surface hover:text-main focus-visible:outline-2 focus-visible:outline-focus"><Search className="size-4" aria-hidden="true" /></button>
                    )}
                  </li>
                );
              })}
            </ul>
          </div>
        </AnchoredPopup>
      )}
    </>
  );
}
