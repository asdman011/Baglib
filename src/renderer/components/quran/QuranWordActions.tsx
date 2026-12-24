'use client';

import React, { useCallback, useEffect, useLayoutEffect, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { Languages, MoreHorizontal } from 'lucide-react';
import type { TranslationKey } from '../../translations';
import { Menu, type MenuItemProps } from '../ui/Menu';
import type { AyahPick, Point } from './quran-ayah-menu';
import { floatingPosition } from './quran-reading-mode';

export interface HoveredWord { pick: AyahPick; element: Element }
/** How long the button waits: for a pointer that has left the word, and before another word on the way takes over. */
export const WORD_LEAVE = 650;
export const WORD_CHANGE = 260;

/**
 * The button beside the word under the pointer. It stays while the pointer travels to it: words crossed on the way do not
 * take it over unless the pointer rests on them, and leaving the text closes it only after a moment.
 */
export function useHoveredWord() {
  const [hovered, setHovered] = useState<HoveredWord | null>(null);
  const now = useRef<HoveredWord | null>(null);
  const timer = useRef<ReturnType<typeof setTimeout> | null>(null);
  const hold = useCallback(() => { if (timer.current) clearTimeout(timer.current); timer.current = null; }, []);
  const put = useCallback((word: HoveredWord | null) => { now.current = word; setHovered(word); }, []);
  const show = useCallback((word: HoveredWord) => {
    hold();
    if (now.current?.element === word.element) return;
    if (!now.current) { put(word); return; }
    timer.current = setTimeout(() => put(word), WORD_CHANGE);
  }, [hold, put]);
  const release = useCallback(() => { hold(); timer.current = setTimeout(() => put(null), WORD_LEAVE); }, [hold, put]);
  const clear = useCallback(() => { hold(); put(null); }, [hold, put]);
  useEffect(() => hold, [hold]);
  return { hovered, show, hold, release, clear };
}

export type WordMeaningChoice = 'off' | 'en' | 'ar';
export function QuranWordActions({ hovered, hold, release, clear, items, meaning, meaningOn, onMeaning, onOpenChange, t }: Pick<ReturnType<typeof useHoveredWord>, 'hovered' | 'hold' | 'release' | 'clear'> & {
  items: (pick: AyahPick, at: Point) => MenuItemProps[];
  /** What the word means, when meanings are shown and there is one. */
  meaning?: React.ReactNode; meaningOn: boolean; onMeaning: (on: boolean) => void;
  onOpenChange?: (open: boolean) => void; t: (key: TranslationKey) => string;
}) {
  const box = useRef<HTMLDivElement>(null);
  const [position, setPosition] = useState<{ left: number; top: number } | null>(null);
  const [menu, setMenu] = useState<{ word: HoveredWord; at: Point } | null>(null);
  const changed = useRef(onOpenChange);
  useEffect(() => { changed.current = onOpenChange; });
  const open = menu !== null;
  useEffect(() => { changed.current?.(open); }, [open]);
  useLayoutEffect(() => {
    if (!hovered || !box.current) return;
    // No gap between the word and the button, so the pointer never leaves both on its way.
    setPosition(floatingPosition(hovered.element.getBoundingClientRect(), box.current.getBoundingClientRect(), { width: window.innerWidth, height: window.innerHeight }, 0));
  }, [hovered, meaning, meaningOn]);
  useEffect(() => {
    if (!hovered) return;
    window.addEventListener('scroll', clear, true);
    window.addEventListener('resize', clear);
    return () => { window.removeEventListener('scroll', clear, true); window.removeEventListener('resize', clear); };
  }, [hovered, clear]);
  const host = typeof document === 'undefined' ? null : document.fullscreenElement ?? document.body;
  if (!host || (!hovered && !menu)) return null;
  const button = 'cursor-pointer px-2 py-1.5 hover:bg-canvas focus-visible:outline-2 focus-visible:outline-primary';
  return <>
    {hovered && createPortal(<div ref={box} data-quran-word-actions={`${hovered.pick.surah}:${hovered.pick.ayah}:${hovered.pick.word}`} onPointerEnter={hold} onPointerLeave={() => { if (!menu) release(); }}
      style={{ left: position?.left ?? 0, top: position?.top ?? 0, visibility: position ? undefined : 'hidden' }} className="fixed z-[130] py-1">
      <div className="flex max-w-[min(20rem,calc(100vw-16px))] items-stretch overflow-hidden rounded-lg border border-subtle bg-surface text-main shadow-lg">
        <button type="button" aria-haspopup="menu" aria-label={t('quranVerseActions')} title={t('quranVerseActions')} data-quran-word-menu className={button}
          onClick={event => { const r = event.currentTarget.getBoundingClientRect(); const rtl = document.documentElement.dir === 'rtl'; setMenu({ word: hovered, at: { x: rtl ? r.right : r.left, y: r.bottom + 4 } }); hold(); }}><MoreHorizontal className="size-4" /></button>
        <button type="button" aria-pressed={meaningOn} aria-label={t('quranShowMeaning')} title={t('quranShowMeaning')} data-quran-word-meaning-switch onClick={() => { hold(); onMeaning(!meaningOn); }} className={`${button} border-s border-subtle text-muted aria-pressed:text-primary-text`}><Languages className="size-4" /></button>
        {meaningOn && meaning && <span data-quran-word-meaning dir="auto" className="min-w-0 break-words border-s border-subtle px-2.5 py-1.5 text-start text-xs leading-relaxed">{meaning}</span>}
      </div>
    </div>, host)}
    {menu && <Menu portal anchor={menu.at} items={items(menu.word.pick, menu.at)} onClose={() => { setMenu(null); clear(); }} />}
  </>;
}
