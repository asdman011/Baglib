'use client';
import React, { useEffect, useRef, useState } from 'react';
import { MessageSquarePlus, Trash2 } from 'lucide-react';
import type { KnowledgeItemDTO } from '../../../shared/types/knowledge';
import { LINE_THICKNESS, MARKER_INK, rethick } from '../../../shared/line-marker';
import { MARK_HEX, OPACITY_RANGE, WORD_OPACITY, WORD_THICKNESS, parseShapeMark, textStyleOf, wordInk } from '../../../shared/pdf-markup';
import { patchLocation } from '../../../shared/reader-comments';
import type { TranslationKey } from '../../translations';
import { colorKeys } from './ReaderMarkupBar';

const HEIGHT = 40, WIDTH = 124, PANEL = 208;

/** Under the marked words (above them at the foot of the window), measured once so it stays still while the mark changes. */
function placeOf(id: string, at: { x: number; y: number }) {
  const boxes = [...document.querySelectorAll(`.pdf-highlight-rect[data-mark-id="${CSS.escape(id)}"], g[data-pdf-mark][data-mark-id="${CSS.escape(id)}"]`)].map(element => element.getBoundingClientRect()).filter(box => box.width > 0 && box.height > 0);
  const box = boxes.length ? { left: Math.min(...boxes.map(b => b.left)), right: Math.max(...boxes.map(b => b.right)), top: Math.min(...boxes.map(b => b.top)), bottom: Math.max(...boxes.map(b => b.bottom)) } : { left: at.x, right: at.x, top: at.y - 6, bottom: at.y + 6 };
  // A mark taller than the window: beside the press.
  const under = box.bottom + 8 + HEIGHT <= window.innerHeight ? box.bottom + 8 : box.top - 8 - HEIGHT >= 0 ? box.top - 8 - HEIGHT : at.y + 14;
  const within = (left: number, width: number) => Math.max(8, Math.min(left, window.innerWidth - width - 8));
  const middle = (Math.max(box.left, 0) + Math.min(box.right, window.innerWidth)) / 2;
  return { left: within(middle - WIDTH / 2, WIDTH), top: Math.max(8, Math.min(under, window.innerHeight - HEIGHT - 8)), panel: within(middle - PANEL / 2, PANEL) };
}

/**
 * KEY-827: what a press on a highlight opens: a comment, its colour (with strength and thickness), and delete. Colour,
 * strength and thickness are seen on the page at once and kept a moment later.
 */
export function HighlightBar({ item, at, color, onShow, onKeep, onComment, onDelete, failed, t }: {
  item: KnowledgeItemDTO; at: { x: number; y: number }; color: string;
  /** Draws the mark with a new place, without keeping it yet. */
  onShow: (item: KnowledgeItemDTO) => void;
  onKeep: (location: string, color?: string) => Promise<void>;
  onComment: () => void; onDelete: () => void; failed: boolean;
  t: (key: TranslationKey, params?: Record<string, string | number>) => string;
}) {
  const [place] = useState(() => placeOf(item.id, at));
  const [choosing, setChoosing] = useState(false);
  const waiting = useRef<{ timer: number; location: string } | null>(null), keep = useRef(onKeep);
  useEffect(() => { keep.current = onKeep; });
  const drop = () => { if (waiting.current) window.clearTimeout(waiting.current.timer); const last = waiting.current; waiting.current = null; return last; };
  useEffect(() => () => { const last = drop(); if (last) void keep.current(last.location); }, []);

  const line = parseShapeMark(item.location), drawn = line?.shape === 'marker' ? line : null, ink = wordInk(item.location);
  // Only a page of a PDF knows a strength of its own; in other books a highlight has a colour.
  const onPage = drawn !== null || textStyleOf(item.location) === 'highlight' && item.location.startsWith('{') && item.location.includes('"rects"');
  const opacity = drawn ? drawn.opacity ?? 1 : ink.opacity ?? WORD_OPACITY, thickness = drawn ? drawn.thickness! : ink.thickness ?? 100;
  const range = drawn ? { ...LINE_THICKNESS, most: Math.max(LINE_THICKNESS.most, thickness) } : WORD_THICKNESS;
  const change = (patch: Record<string, unknown> | null) => {
    if (!patch) return;
    const location = patchLocation(item.location, patch);
    drop();
    onShow({ ...item, location });
    waiting.current = { location, timer: window.setTimeout(() => { waiting.current = null; void keep.current(location); }, 350) };
  };
  const button = 'grid size-8 cursor-pointer place-items-center rounded-full hover:bg-white/15 focus-visible:outline-2 focus-visible:outline-white';
  const hex = (id: string) => drawn ? MARKER_INK[id] ?? MARKER_INK.amber : MARK_HEX[id as keyof typeof MARK_HEX] ?? MARK_HEX.amber;
  const above = place.top + HEIGHT + 6 + (onPage ? 168 : 52) > window.innerHeight;
  const slider = 'mt-1 block w-full cursor-pointer accent-white';
  return <div data-pdf-mark-popover={drawn ? 'marker' : textStyleOf(item.location)}>
    <div role="toolbar" aria-label={t('highlightBarLabel')} data-highlight-bar className="fixed z-[95] flex items-center justify-between rounded-full border border-white/15 bg-neutral-800 px-2 text-white shadow-xl" style={{ left: place.left, top: place.top, width: WIDTH, height: HEIGHT }}>
      <button type="button" data-mark-comment aria-label={t('commentAdd')} title={t('commentAdd')} onClick={onComment} className={button}><MessageSquarePlus size={17} aria-hidden="true" /></button>
      <button type="button" data-mark-colors aria-label={t('markColor')} title={t('markColor')} aria-expanded={choosing} onClick={() => setChoosing(value => !value)} className={button}><span className="size-4 rounded-full border border-white/40" style={{ backgroundColor: hex(color) }} /></button>
      <button type="button" data-mark-delete aria-label={t('delete')} title={t('delete')} onClick={() => { drop(); onDelete(); }} className={button}><Trash2 size={17} aria-hidden="true" /></button>
      {failed && <span role="alert" className="sr-only">{t('studyActionFailed')}</span>}
    </div>
    {choosing && <div role="group" aria-label={t('markColor')} data-mark-ink className="fixed z-[95] rounded-2xl border border-white/15 bg-neutral-800 px-3 py-2 text-sm text-white shadow-xl"
      style={{ left: place.panel, width: PANEL, ...(above ? { bottom: window.innerHeight - place.top + 6 } : { top: place.top + HEIGHT + 6 }) }}>
      <div className="flex justify-between">{Object.keys(MARK_HEX).map(id => <button key={id} type="button" data-mark-color={id} aria-pressed={color === id} aria-label={t(colorKeys[id])} title={t(colorKeys[id])} onClick={() => { drop(); void onKeep(item.location, id); }} className={button}>
        <span className={`size-5 rounded-full ${color === id ? 'ring-2 ring-white ring-offset-2 ring-offset-neutral-800' : ''}`} style={{ backgroundColor: hex(id) }} /></button>)}</div>
      {onPage && <>
        <label className="mt-2 block leading-relaxed">{t('markOpacity')}
          <input type="range" data-mark-opacity min={OPACITY_RANGE.least} max={OPACITY_RANGE.most} step={OPACITY_RANGE.step} value={opacity} onChange={event => change({ opacity: Number(event.target.value) })} className={slider} /></label>
        <label className="mt-1.5 block leading-relaxed">{t('markerThickness')}
          <input type="range" data-mark-thickness min={range.least} max={range.most} step={range.step} value={thickness} onChange={event => { const value = Number(event.target.value); change(drawn ? rethick(drawn, value) : { thickness: value }); }} className={slider} /></label>
      </>}
    </div>}
  </div>;
}
