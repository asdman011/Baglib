'use client';

import React, { useCallback, useEffect, useLayoutEffect, useRef, useState } from 'react';
import type { TranslationKey } from '../../translations';
import { useCtrlWheelZoom } from '../../hooks/useCtrlWheelZoom';

/** Height of a Mushaf page for each pixel of its width. */
const RATIO = 1.47;
const calm = () => typeof window !== 'undefined' && !!window.matchMedia?.('(prefers-reduced-motion: reduce)').matches;

/** The pages side by side on one long strip, from right to left as in the Mushaf: turning a page is moving along it. */
export function QuranMushafStrip({ page, total, zoom, margin, renderPage, onPage, onZoom, t }: {
  page: number; total: number; zoom: number;
  /** Room to keep free at each side of the page. */
  margin: number;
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
  const width = Math.max(180, Math.floor(Math.min((size.height - 32) / RATIO * zoom / 100, size.width - margin * 2)));
  const step = width + margin * 2;
  const pad = Math.max(0, (size.width - step) / 2);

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
    element.scrollTo?.({ left: -(number - 1) * step, behavior: smooth && !calm() ? 'smooth' : 'instant' });
  }, [size.width, step]);
  // A new size keeps the page; a new page is moved to, and jumped to when it is far.
  const last = useRef({ step: 0, page: 0 });
  useLayoutEffect(() => {
    if (!size.width) return;
    const before = last.current;
    last.current = { step, page };
    if (before.step !== step) { at.current = page; setCentre(page); go(page, false); }
    else if (at.current !== page) {
      const near = Math.abs(at.current - page) <= 2;
      at.current = page; if (!near) setCentre(page);
      go(page, near);
    }
  }, [page, step, size.width, go]);
  const report = useRef(onPage);
  useEffect(() => { report.current = onPage; });
  const onScroll = () => {
    const element = box.current;
    if (!element) return;
    const now = Math.max(1, Math.min(total, Math.round(-element.scrollLeft / step) + 1));
    setCentre(now);
    if (settling.current) clearTimeout(settling.current);
    settling.current = setTimeout(() => {
      const wanted = goal.current;
      goal.current = null;
      if (wanted !== null && wanted !== now) { element.scrollTo?.({ left: -(wanted - 1) * step, behavior: 'instant' }); return; }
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

  const around = size.width ? [centre - 2, centre - 1, centre, centre + 1, centre + 2].filter(number => number >= 1 && number <= total) : [page];
  return <div ref={box} dir="rtl" tabIndex={0} role="group" aria-label={t('quranModeArabic')} data-quran-strip data-quran-centre={centre} onScroll={onScroll} onPointerDown={() => { goal.current = null; }}
    className="h-full outline-none snap-x snap-mandatory overflow-x-auto overflow-y-hidden overscroll-contain bg-white [scrollbar-width:none] dark:bg-zinc-950 [&::-webkit-scrollbar]:hidden">
    <div className="relative h-full" style={{ width: size.width ? step * total + pad * 2 : '100%' }}>
      {around.map(number => {
        const idle = number !== page;
        return <div key={number} data-quran-slot={number} className="absolute inset-y-0 snap-center overflow-y-auto overflow-x-clip [overflow-clip-margin:10rem] [scrollbar-width:thin]" style={size.width ? { right: pad + (number - 1) * step, width: step, paddingInline: margin } : { inset: 0 }}>
          <div inert={idle} className={`flex min-h-full flex-col justify-center transition-opacity duration-200 ${number === centre ? '' : 'opacity-35'}`}>{renderPage(number, width, idle)}</div>
          {idle && number !== centre && <button type="button" tabIndex={-1} data-quran-turn={number} title={t('quranGoToPage', { page: number })} aria-label={t('quranGoToPage', { page: number })} onClick={() => onPage(number)} className="absolute inset-0 cursor-pointer" />}
        </div>;
      })}
    </div>
  </div>;
}
