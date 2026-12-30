'use client';

import React, { useCallback, useEffect, useLayoutEffect, useRef, useState } from 'react';
import { ChevronLeft, ChevronRight } from 'lucide-react';
import type { TranslationKey } from '../../translations';
import { PAGE_SPACE } from './quran-page-frame';
import { useCtrlWheelZoom } from '../../hooks/useCtrlWheelZoom';

const calm = () => typeof window !== 'undefined' && !!window.matchMedia?.('(prefers-reduced-motion: reduce)').matches;

/**
 * The pages side by side on one long strip, from right to left as in the Mushaf: turning a page is moving along it. Without
 * `floating` there is only the page being read, still and flat; the wheel, the keys and the buttons beside it turn it.
 */
export function QuranMushafStrip({ page, total, zoom, margin, ratio, floating, renderPage, onPage, onZoom, t }: {
  page: number; total: number; zoom: number; floating: boolean;
  /** Room to keep free at each side of the page. */
  margin: number;
  /** Height of a page for each pixel of its width. */
  ratio: number;
  renderPage: (number: number, width: number, idle: boolean) => React.ReactNode;
  onPage: (number: number) => void; onZoom: (step: 1 | -1) => void;
  t: (key: TranslationKey, params?: Record<string, string | number>) => string;
}) {
  const box = useRef<HTMLDivElement>(null);
  const [size, setSize] = useState({ width: 0, height: 0 });
  const [centre, setCentre] = useState(page);
  useCtrlWheelZoom(box, onZoom);
  useLayoutEffect(() => {
    const element = box.current;
    if (!element) return;
    const measure = () => setSize(before => before.width === element.clientWidth && before.height === element.clientHeight ? before : { width: element.clientWidth, height: element.clientHeight });
    measure();
    if (typeof ResizeObserver === 'undefined') return;
    const observer = new ResizeObserver(measure);
    observer.observe(element);
    return () => observer.disconnect();
  }, []);
  const width = Math.max(180, Math.floor(Math.min((size.height - PAGE_SPACE * 2) / ratio * zoom / 100, size.width - margin * 2)));
  const step = width + margin * 2;
  const pad = Math.max(0, (size.width - step) / 2);
  // Where a page stands on the strip; a page alone is always in the middle.
  const leftOf = useCallback((number: number) => floating ? -(number - 1) * step : 0, [floating, step]);

  // The keys turn pages at once after coming here from a button; a field being written in is left alone.
  const laid = size.width > 0;
  useEffect(() => {
    const active = document.activeElement;
    if (laid && (!active || active === document.body || active.closest('button,a'))) box.current?.focus({ preventScroll: true });
  }, [laid]);

  // Where the strip is heading, so a page asked for by a key or the slider is not undone by where the strip passes on the way.
  const goal = useRef<number | null>(null);
  const settling = useRef<ReturnType<typeof setTimeout> | null>(null);
  const at = useRef(page);
  const go = useCallback((number: number, smooth: boolean) => {
    const element = box.current;
    if (!element || !size.width) return;
    goal.current = number;
    element.scrollTo?.({ left: leftOf(number), behavior: smooth && !calm() ? 'smooth' : 'instant' });
  }, [size.width, leftOf]);
  // A new size keeps the page; a new page is moved to, and jumped to when it is far.
  const last = useRef({ step: 0, page: 0, floating });
  useLayoutEffect(() => {
    if (!size.width) return;
    const before = last.current;
    last.current = { step, page, floating };
    if (before.step !== step || before.floating !== floating) { at.current = page; setCentre(page); go(page, false); }
    else if (at.current !== page) {
      const near = Math.abs(at.current - page) <= 2;
      at.current = page; if (!near) setCentre(page);
      go(page, near);
    }
  }, [page, step, size.width, go, floating]);
  // A jump lands only once the page jumped to is on the strip: until then the browser snaps to the nearest page that is there.
  useLayoutEffect(() => {
    const element = box.current;
    if (element && size.width && centre === at.current && goal.current === centre && Math.abs(element.scrollLeft - leftOf(centre)) > step * 1.5) element.scrollTo?.({ left: leftOf(centre), behavior: 'instant' });
  }, [centre, size.width, step, leftOf]);
  const report = useRef(onPage);
  useEffect(() => { report.current = onPage; });
  const onScroll = () => {
    const element = box.current;
    if (!element || !floating) return;
    const now = Math.max(1, Math.min(total, Math.round(-element.scrollLeft / step) + 1));
    setCentre(now);
    if (settling.current) clearTimeout(settling.current);
    settling.current = setTimeout(() => {
      const wanted = goal.current;
      goal.current = null;
      if (wanted !== null && wanted !== now) { setCentre(wanted); element.scrollTo?.({ left: leftOf(wanted), behavior: 'instant' }); return; }
      if (now !== at.current) { at.current = now; report.current(now); }
    }, 120);
  };
  useEffect(() => () => { if (settling.current) clearTimeout(settling.current); }, []);

  // The wheel turns pages, one a notch, unless the page itself has more to scroll.
  const turn = useRef<(by: 1 | -1) => void>(() => {});
  useEffect(() => { turn.current = by => { const next = Math.max(1, Math.min(total, at.current + by)); if (next !== at.current) report.current(next); }; });
  useEffect(() => {
    const element = box.current;
    if (!element) return;
    let carry = 0, until = 0;
    const wheel = (event: WheelEvent) => {
      if (event.ctrlKey || event.metaKey) return;
      if (Math.abs(event.deltaX) > Math.abs(event.deltaY) || event.shiftKey) { goal.current = null; return; }
      const slot = (event.target as Element).closest<HTMLElement>('[data-quran-slot]');
      if (slot && slot.scrollHeight > slot.clientHeight + 2 && (event.deltaY > 0 ? slot.scrollTop + slot.clientHeight < slot.scrollHeight - 1 : slot.scrollTop > 0)) { carry = 0; until = Date.now() + 350; return; }
      event.preventDefault();
      if (Date.now() < until) return;
      carry += event.deltaMode ? Math.sign(event.deltaY) * 60 : event.deltaY;
      if (Math.abs(carry) < 60) return;
      turn.current(carry > 0 ? 1 : -1);
      carry = 0; until = Date.now() + 260;
    };
    element.addEventListener('wheel', wheel, { passive: false });
    return () => element.removeEventListener('wheel', wheel);
  }, []);

  const around = !floating ? [page] : size.width ? [centre - 2, centre - 1, centre, centre + 1, centre + 2].filter(number => number >= 1 && number <= total) : [page];
  // After a press of the mouse the arrow keys turn pages; a button used by keyboard keeps the focus.
  const turned = (event: React.MouseEvent, number: number) => { onPage(number); if (event.detail) box.current?.focus({ preventScroll: true }); };
  const turnButton = 'absolute top-1/2 z-10 -translate-y-1/2 cursor-pointer rounded-full border border-subtle bg-surface p-2 text-muted opacity-60 shadow-sm hover:text-main hover:opacity-100 focus-visible:opacity-100 focus-visible:outline-2 focus-visible:outline-focus disabled:cursor-default disabled:opacity-20';
  const strip = <div ref={box} dir="rtl" tabIndex={0} role="group" aria-label={t('quranModeArabic')} data-quran-strip={floating ? 'floating' : 'flat'} data-quran-centre={centre} onScroll={onScroll} onPointerDown={() => { goal.current = null; }}
    className={`h-full outline-none ${floating ? 'snap-x snap-mandatory overflow-x-auto' : 'overflow-x-hidden'} overflow-y-hidden overscroll-contain bg-white [scrollbar-width:none] dark:bg-zinc-950 [&::-webkit-scrollbar]:hidden`}>
    <div className="relative h-full" style={{ width: !floating ? '100%' : size.width ? step * total + pad * 2 : '100%' }}>
      {around.map(number => {
        const idle = number !== page;
        return <div key={number} data-quran-slot={number} className="absolute inset-y-0 snap-center overflow-y-auto overflow-x-clip [overflow-clip-margin:10rem] [scrollbar-width:none] [&::-webkit-scrollbar]:hidden" style={size.width ? { right: floating ? pad + (number - 1) * step : pad, width: step, paddingInline: margin } : { inset: 0 }}>
          <div inert={idle} className={`flex min-h-full flex-col justify-center ${floating ? 'transition-opacity duration-200' : ''} ${number === centre || !floating ? '' : 'opacity-35'}`}>{renderPage(number, width, idle)}</div>
          {idle && number !== centre && <button type="button" tabIndex={-1} data-quran-turn={number} title={t('quranGoToPage', { page: number })} aria-label={t('quranGoToPage', { page: number })} onClick={() => onPage(number)} className="absolute inset-0 cursor-pointer" />}
        </div>;
      })}
    </div>
  </div>;
  return <div className="relative h-full">{strip}<PageScroll strip={box} page={page} size={`${size.width}:${size.height}:${width}`} />{!floating && <>
    {/* A Mushaf's next page is on its left, in both languages. */}
    <button type="button" data-quran-turn-to="next" disabled={page >= total} title={t('quranNextPage')} aria-label={t('quranNextPage')} onClick={event => turned(event, page + 1)} className={`${turnButton} left-2`}><ChevronLeft className="size-5" /></button>
    <button type="button" data-quran-turn-to="previous" disabled={page <= 1} title={t('quranPreviousPage')} aria-label={t('quranPreviousPage')} onClick={event => turned(event, page - 1)} className={`${turnButton} right-2`}><ChevronRight className="size-5" /></button>
  </>}</div>;
}

/** Where the page is, when it is larger than the window: a thin line at the edge of the screen, not a bar beside each page. It can be dragged. */
function PageScroll({ strip, page, size }: { strip: React.RefObject<HTMLDivElement | null>; page: number; size: string }) {
  const [bar, setBar] = useState<{ top: number; height: number } | null>(null);
  const slotOf = useCallback(() => strip.current?.querySelector<HTMLElement>(`[data-quran-slot="${page}"]`) ?? null, [strip, page]);
  useEffect(() => {
    const slot = slotOf();
    if (!slot) return;
    const measure = () => setBar(slot.scrollHeight > slot.clientHeight + 2 ? { top: slot.scrollTop / slot.scrollHeight * 100, height: slot.clientHeight / slot.scrollHeight * 100 } : null);
    const timer = setTimeout(measure, 0);
    slot.addEventListener('scroll', measure, { passive: true });
    const observer = typeof ResizeObserver === 'undefined' ? null : new ResizeObserver(measure);
    if (slot.firstElementChild) observer?.observe(slot.firstElementChild);
    return () => { clearTimeout(timer); slot.removeEventListener('scroll', measure); observer?.disconnect(); };
  }, [slotOf, size]);
  if (!bar) return null;
  const drag = (event: React.PointerEvent<HTMLDivElement>) => {
    const slot = slotOf(), handle = event.currentTarget;
    if (!slot || event.button !== 0) return;
    event.preventDefault(); handle.setPointerCapture(event.pointerId);
    const from = event.clientY, was = slot.scrollTop, scale = slot.scrollHeight / Math.max(1, handle.parentElement!.clientHeight);
    const move = (next: PointerEvent) => { slot.scrollTop = was + (next.clientY - from) * scale; };
    const end = () => { handle.removeEventListener('pointermove', move); handle.removeEventListener('pointerup', end); handle.removeEventListener('pointercancel', end); };
    handle.addEventListener('pointermove', move); handle.addEventListener('pointerup', end); handle.addEventListener('pointercancel', end);
  };
  return <div aria-hidden="true" data-quran-page-scroll className="pointer-events-none absolute inset-y-2 end-0 z-10 w-3">
    <div onPointerDown={drag} style={{ top: `${bar.top}%`, height: `${bar.height}%` }} className="group/scroll pointer-events-auto absolute inset-x-0 flex cursor-pointer touch-none justify-center"><span className="h-full w-1 rounded-full bg-text/15 transition-[width,background-color] group-hover/scroll:w-1.5 group-hover/scroll:bg-text/35 group-active/scroll:bg-text/45" /></div>
  </div>;
}
