'use client';
import React, { useEffect, useLayoutEffect, useRef, useState } from 'react';
import { HIGHLIGHT_COLORS } from '../../libs/reader/highlight-manager';
import { MARKER_INK, MARKER_SIZE, type MarkerPrefs } from '../../../shared/line-marker';
import { MARK_HEX, OPACITY_RANGE, WORD_THICKNESS } from '../../../shared/pdf-markup';
import type { TranslationKey } from '../../translations';
import { colorKeys } from './ReaderMarkupBar';

/** What the next highlight is made with: drawn on a page without text, or laid on its words. */
export interface DockInk { drawn: boolean; prefs: MarkerPrefs; onPrefs: (prefs: MarkerPrefs) => void }

/** KEY-830: everything about the highlighter's ink, opened only by the colour button of the dock: colour, opacity, thickness. */
export function ToolDockInk({ color, onColor, ink, onClose, t }: { color: string; onColor: (color: string) => void; ink: DockInk | null; onClose: () => void; t: (key: TranslationKey, params?: Record<string, string | number>) => string }) {
  const box = useRef<HTMLDivElement>(null);
  const [place, setPlace] = useState<{ before: boolean; top: number } | null>(null);
  const close = useRef(onClose);
  useEffect(() => { close.current = onClose; });
  useLayoutEffect(() => {
    const panel = box.current, dock = panel?.parentElement, area = dock?.offsetParent;
    if (!panel || !dock || !area) return;
    const settle = () => {
      const at = dock.getBoundingClientRect(), room = area.getBoundingClientRect(), rtl = getComputedStyle(dock).direction === 'rtl', button = dock.querySelector('[data-dock-color]')?.getBoundingClientRect() ?? at;
      // Beside the toolbar, on the side with room, at the height of the colour button.
      const after = rtl ? at.left - room.left : room.right - at.right, ahead = rtl ? room.right - at.right : at.left - room.left;
      const top = Math.max(room.top + 56, Math.min(button.bottom - panel.offsetHeight + 24, room.bottom - panel.offsetHeight - 8)) - at.top;
      setPlace({ before: after < 226 && ahead > after, top });
    };
    settle();
    window.addEventListener('resize', settle);
    return () => window.removeEventListener('resize', settle);
  }, [ink?.drawn, Boolean(ink)]);
  useEffect(() => {
    const press = (event: PointerEvent) => { if (event.target instanceof Element && !event.target.closest('[data-dock-color-panel], [data-dock-color]')) close.current(); };
    const key = (event: KeyboardEvent) => { if (event.key === 'Escape') { event.stopPropagation(); close.current(); } };
    window.addEventListener('pointerdown', press, true); window.addEventListener('keydown', key, true);
    return () => { window.removeEventListener('pointerdown', press, true); window.removeEventListener('keydown', key, true); };
  }, []);

  const prefs = ink?.prefs, drawn = Boolean(ink?.drawn);
  const hex = (id: string) => drawn ? MARKER_INK[id] ?? MARKER_INK.amber : MARK_HEX[id as keyof typeof MARK_HEX] ?? MARK_HEX.amber;
  const slider = 'mb-1.5 mt-1 block w-full cursor-pointer accent-primary';
  return <div ref={box} role="dialog" aria-label={t('readerDockColor')} data-dock-color-panel="" style={{ top: place?.top ?? 0, visibility: place ? 'visible' : 'hidden' }}
    className={`absolute rounded-xl border border-border bg-surface px-3.5 pb-2.5 pt-3 text-sm text-main shadow-xl w-52 ${place?.before ? 'end-full me-3' : 'start-full ms-3'}`}>
    <div className="flex justify-between">{HIGHLIGHT_COLORS.map((entry, index) => { const name = t('markupColorButton', { color: t(colorKeys[entry.id]), key: index + 1 }); return <button key={entry.id} type="button" data-markup-color={entry.id} aria-pressed={color === entry.id} aria-label={name} title={name} onClick={() => onColor(entry.id)}
      className="grid size-8 cursor-pointer place-items-center rounded-full focus-visible:outline-2 focus-visible:outline-focus">
      <span className={`size-5 rounded-full ${color === entry.id ? 'ring-2 ring-main ring-offset-2 ring-offset-surface' : ''}`} style={{ backgroundColor: hex(entry.id) }} /></button>; })}</div>
    {ink && prefs && <>
      <div className="grid h-12 place-items-center" aria-hidden="true"><span className="w-36 rounded-[3px]" style={{ height: drawn ? prefs.fit ? 26 : prefs.size : 20 * prefs.wordThickness / 100, backgroundColor: hex(color), opacity: drawn ? prefs.opacity : prefs.wordOpacity }} /></div>
      <label className="block leading-relaxed text-muted">{t('markOpacity')}
        <input type="range" data-ink-opacity min={OPACITY_RANGE.least} max={OPACITY_RANGE.most} step={OPACITY_RANGE.step} value={drawn ? prefs.opacity : prefs.wordOpacity} className={slider}
          onChange={event => ink.onPrefs({ ...prefs, [drawn ? 'opacity' : 'wordOpacity']: Number(event.target.value) })} /></label>
      <label className="block leading-relaxed text-muted">{t('markerThickness')}
        <input type="range" data-ink-thickness min={drawn ? MARKER_SIZE.least : WORD_THICKNESS.least} max={drawn ? MARKER_SIZE.most : WORD_THICKNESS.most} step={drawn ? 1 : WORD_THICKNESS.step} value={drawn ? prefs.size : prefs.wordThickness} className={slider}
          onChange={event => ink.onPrefs(drawn ? { ...prefs, size: Number(event.target.value), fit: false } : { ...prefs, wordThickness: Number(event.target.value) })} /></label>
      {drawn && <label className="flex cursor-pointer items-center gap-2 leading-relaxed"><input type="checkbox" data-marker-fit-choice checked={prefs.fit} onChange={event => ink.onPrefs({ ...prefs, fit: event.target.checked })} className="size-4 accent-primary" />{t('markerFit')}</label>}
    </>}
  </div>;
}
