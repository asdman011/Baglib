'use client';

import React, { useEffect, useLayoutEffect, useRef, useState } from 'react';
import { Bookmark, GripHorizontal, Highlighter, ListTree, StickyNote } from 'lucide-react';
import type { TranslationKey } from '../../translations';

export type MarksTab = 'places' | 'notes' | 'highlights' | 'lists';
export const MARKS_TABS: readonly [MarksTab, TranslationKey, typeof Bookmark][] = [['places', 'quranBarPlaces', Bookmark], ['notes', 'quranBarNotes', StickyNote], ['highlights', 'quranBarHighlights', Highlighter], ['lists', 'quranBarLists', ListTree]];
/** The room the bar keeps for itself at its side of the text, so nothing is ever under it. */
export const BAR_ROOM = 62;

/**
 * KEY-817: the bar of marks. It has a strip of its own beside the text, and moves up and down in it or to the other side: by its
 * handle, which the arrow keys move too. It remembers where it was left.
 */
export function QuranMarksBar({ tab, onTab, side, at, onMove, dir, t }: { tab: MarksTab | null; onTab: (tab: MarksTab | null) => void; side: 'left' | 'right'; /** From 0, the top, to 1. */ at: number; onMove: (side: 'left' | 'right', at: number) => void; dir: 'rtl' | 'ltr'; t: (key: TranslationKey) => string }) {
  const lane = useRef<HTMLDivElement>(null), bar = useRef<HTMLDivElement>(null);
  const [room, setRoom] = useState(0);
  const [drag, setDrag] = useState<{ x: number; y: number } | null>(null);
  useLayoutEffect(() => {
    const element = lane.current;
    if (!element) return;
    // The round button of the assistant stands in a lower corner; the bar ends above it.
    const measure = () => setRoom(Math.max(0, element.clientHeight - (bar.current?.offsetHeight ?? 0) - 24 - (element.clientHeight > 420 ? 84 : 0)));
    measure();
    if (typeof ResizeObserver === 'undefined') return;
    const observer = new ResizeObserver(measure);
    observer.observe(element);
    return () => observer.disconnect();
  }, []);
  const start = (event: React.PointerEvent<HTMLButtonElement>) => {
    if (event.button !== 0 || !bar.current || !lane.current) return;
    event.preventDefault(); event.currentTarget.focus({ preventScroll: true });
    const box = bar.current.getBoundingClientRect(), holder = lane.current.parentElement!.getBoundingClientRect(), hold = { x: event.clientX - box.left, y: event.clientY - box.top };
    let moved = false, last = { x: box.left, y: box.top };
    const move = (next: PointerEvent) => {
      if (!moved && Math.hypot(next.clientX - event.clientX, next.clientY - event.clientY) < 4) return;
      moved = true;
      last = { x: Math.max(holder.left, Math.min(next.clientX - hold.x, holder.right - box.width)), y: Math.max(holder.top, Math.min(next.clientY - hold.y, holder.bottom - box.height)) };
      setDrag(last);
    };
    const end = () => {
      window.removeEventListener('pointermove', move); window.removeEventListener('pointerup', end); window.removeEventListener('pointercancel', end);
      setDrag(null);
      if (moved) onMove(last.x + box.width / 2 < holder.left + holder.width / 2 ? 'left' : 'right', room ? Math.max(0, Math.min(1, (last.y - holder.top - 12) / room)) : 0);
    };
    window.addEventListener('pointermove', move); window.addEventListener('pointerup', end); window.addEventListener('pointercancel', end);
  };
  const keys = (event: React.KeyboardEvent) => {
    const step = { ArrowUp: -.08, ArrowDown: .08 }[event.key];
    if (step !== undefined) onMove(side, Math.max(0, Math.min(1, at + step))); else if (event.key === 'ArrowLeft') onMove('left', at); else if (event.key === 'ArrowRight') onMove('right', at); else return;
    event.preventDefault(); event.stopPropagation();
  };
  return <div ref={lane} data-quran-marks-lane={side} className="relative h-full shrink-0" style={{ width: BAR_ROOM }}>
    <div ref={bar} role="toolbar" aria-orientation="vertical" aria-label={t('quranBar')} dir={dir} data-quran-marks-bar style={drag ? { position: 'fixed', left: drag.x, top: drag.y } : { left: 8, top: 12 + at * room }}
      className={`absolute z-20 flex w-[46px] flex-col items-center gap-1 rounded-[23px] border border-subtle bg-surface/95 px-1 pb-1.5 pt-0.5 text-muted shadow-md ${drag ? 'z-[60] shadow-2xl' : 'motion-safe:transition-[top] motion-safe:duration-200'}`}>
      <button type="button" data-quran-bar-handle onPointerDown={start} onKeyDown={keys} title={t('quranBarMove')} aria-label={t('quranBarMove')} aria-description={t('quranBarMoveKeys')} className="flex h-5 w-full cursor-grab touch-none items-center justify-center rounded-full opacity-50 hover:opacity-100 focus-visible:opacity-100 focus-visible:outline-2 focus-visible:outline-focus active:cursor-grabbing"><GripHorizontal className="size-4" aria-hidden="true" /></button>
      {MARKS_TABS.map(([id, label, Icon]) => <button key={id} type="button" data-quran-bar-tab={id} aria-pressed={tab === id} aria-expanded={tab === id} title={t(label)} aria-label={t(label)} onClick={() => onTab(tab === id ? null : id)} className="inline-flex size-9 cursor-pointer items-center justify-center rounded-full hover:bg-canvas hover:text-main focus-visible:outline-2 focus-visible:outline-focus aria-pressed:bg-primary/12 aria-pressed:text-primary-text"><Icon className="size-[18px]" aria-hidden="true" /></button>)}
    </div>
  </div>;
}

/** Whether something is narrower than a width; where it is, the list lies over the text as a drawer. */
export function useNarrow(element: React.RefObject<HTMLElement | null>, width: number): boolean {
  const [narrow, setNarrow] = useState(false);
  useEffect(() => {
    const measure = () => { if (element.current) setNarrow(element.current.clientWidth < width); };
    const timer = setTimeout(measure, 0);
    if (!element.current || typeof ResizeObserver === 'undefined') return () => clearTimeout(timer);
    const observer = new ResizeObserver(measure);
    observer.observe(element.current);
    return () => { clearTimeout(timer); observer.disconnect(); };
  }, [element, width]);
  return narrow;
}
