'use client';
import React, { useLayoutEffect, useRef, useState } from 'react';
import { HIGHLIGHT_COLORS } from '../../libs/reader/highlight-manager';
import { MARKER_INK, MARKER_SIZE, type MarkerPrefs } from '../../../shared/line-marker';
import type { TranslationKey } from '../../translations';
import { colorKeys } from './ReaderMarkupBar';

/** KEY-822: colour and thickness of the drawn highlighter together, beside the dock, on whichever side has the room. */
export function MarkerDrawer({ color, onColor, prefs, onPrefs, t }: { color: string; onColor: (color: string) => void; prefs: MarkerPrefs; onPrefs: (prefs: MarkerPrefs) => void; t: (key: TranslationKey, params?: Record<string, string | number>) => string }) {
  const box = useRef<HTMLDivElement>(null);
  const [before, setBefore] = useState(false);
  useLayoutEffect(() => {
    const dock = box.current?.parentElement, area = dock?.offsetParent;
    if (!dock || !area) return;
    const place = () => {
      const at = dock.getBoundingClientRect(), room = area.getBoundingClientRect(), rtl = getComputedStyle(dock).direction === 'rtl';
      const pages = [...area.querySelectorAll('[data-page-number]')].map(page => page.getBoundingClientRect()).filter(page => page.width > 80 && page.bottom > room.top && page.top < room.bottom);
      // Away from the page if there is room there, else on the side with room.
      const side = (left: boolean) => {
        const free = left ? at.left - room.left : room.right - at.right, from = left ? at.left - 220 : at.right + 12, to = from + 208;
        const covered = Math.max(0, ...pages.map(page => Math.min(to, page.right) - Math.max(from, page.left)));
        return (free < 226 ? 10_000 - free : 0) + covered;
      };
      setBefore(side(!rtl) < side(rtl));
    };
    place();
    const timer = window.setInterval(place, 400);
    return () => window.clearInterval(timer);
  }, []);
  const shown = prefs.fit ? 26 : prefs.size;
  return <div ref={box} role="group" aria-label={t('markerDrawer')} data-marker-drawer data-marker-fit={prefs.fit}
    className={`absolute top-5 w-52 rounded-xl border border-border bg-surface px-3.5 pb-2.5 pt-3 text-sm text-main shadow-xl ${before ? 'end-full me-3' : 'start-full ms-3'}`}>
    <div className="flex justify-between">{HIGHLIGHT_COLORS.map(entry => <button key={entry.id} type="button" data-marker-color={entry.id} aria-pressed={color === entry.id} aria-label={t(colorKeys[entry.id])} title={t(colorKeys[entry.id])} onClick={() => onColor(entry.id)}
      className="grid size-8 cursor-pointer place-items-center rounded-full focus-visible:outline-2 focus-visible:outline-focus">
      <span className={`size-5 rounded-full ${color === entry.id ? 'ring-2 ring-main ring-offset-2 ring-offset-surface' : ''}`} style={{ backgroundColor: MARKER_INK[entry.id] }} /></button>)}</div>
    <div className="grid h-12 place-items-center" aria-hidden="true"><span className="w-36 rounded-[3px]" style={{ height: shown, backgroundColor: MARKER_INK[color] ?? MARKER_INK.amber }} /></div>
    <label className="block leading-relaxed text-muted">{t('markerThickness')}
      <input type="range" data-marker-size min={MARKER_SIZE.least} max={MARKER_SIZE.most} step={1} value={prefs.size} onChange={event => onPrefs({ size: Number(event.target.value), fit: false })} className="mb-1.5 mt-1 block w-full accent-primary" /></label>
    <label className="flex cursor-pointer items-center gap-2 leading-relaxed"><input type="checkbox" data-marker-fit-choice checked={prefs.fit} onChange={event => onPrefs({ ...prefs, fit: event.target.checked })} className="size-4 accent-primary" />{t('markerFit')}</label>
  </div>;
}
