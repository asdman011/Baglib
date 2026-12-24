'use client';

import React, { useEffect, useState } from 'react';
import { ZoomIn, ZoomOut } from 'lucide-react';
import type { TranslationKey } from '../../translations';
import { QURAN_ZOOM } from './quran-view-prefs';

/** Under the Mushaf: where the page is in the whole Quran, and its size. The slider runs from the right, as the Mushaf does. */
export function QuranPageBar({ page, total, zoom, onPage, onZoom, surahAt, juzAt, lang, t }: {
  page: number; total: number; zoom: number; onPage: (page: number) => void; onZoom: (step: 1 | -1) => void;
  surahAt: (page: number) => string; juzAt: (page: number) => number; lang: 'ar' | 'en';
  t: (key: TranslationKey, params?: Record<string, string | number>) => string;
}) {
  const [moving, setMoving] = useState<number | null>(null);
  const [typed, setTyped] = useState<string | null>(null);
  const number = new Intl.NumberFormat(lang, { useGrouping: false });
  const at = moving ?? page;
  // The Mushaf moves once the slider rests, so passing a hundred pages does not load them.
  useEffect(() => {
    if (moving === null) return;
    const timer = setTimeout(() => { if (moving !== page) onPage(moving); setMoving(null); }, 180);
    return () => clearTimeout(timer);
  }, [moving, page, onPage]);
  const go = () => { const wanted = Number(typed); if (typed && Number.isInteger(wanted) && wanted >= 1 && wanted <= total) onPage(wanted); setTyped(null); };
  const button = 'shrink-0 cursor-pointer rounded-lg p-1.5 text-muted hover:bg-canvas hover:text-main focus-visible:outline-2 focus-visible:outline-focus disabled:opacity-40';
  return <footer data-quran-page-bar className="flex shrink-0 items-center gap-3 border-t border-subtle bg-surface px-3 py-1.5 text-xs text-muted">
    <span data-quran-place className="min-w-24 truncate max-sm:hidden" aria-live="off">{surahAt(at)}{juzAt(at) > 0 && ` · ${t('quranJuz')} ${number.format(juzAt(at))}`}</span>
    <input type="range" dir="rtl" data-quran-slider min={1} max={total} step={1} value={at} aria-label={t('quranJumpToPage')} aria-valuetext={`${t('quranPage')} ${number.format(at)}, ${surahAt(at)}`} onChange={event => setMoving(Number(event.target.value))} className="min-w-0 flex-1 cursor-pointer accent-primary" />
    <label className="flex shrink-0 items-center gap-1.5">{t('quranPage')}
      <input data-quran-page-input inputMode="numeric" value={typed ?? String(at)} onFocus={event => { setTyped(String(page)); const field = event.currentTarget; requestAnimationFrame(() => field.select()); }} onChange={event => setTyped(event.target.value.replace(/\D/gu, '').slice(0, 4))} onBlur={go} onKeyDown={event => { if (event.key === 'Enter') { event.preventDefault(); go(); event.currentTarget.blur(); } }} className="w-12 rounded-lg border border-subtle bg-canvas py-1 text-center tabular-nums text-main" />
      <span className="tabular-nums">/ {number.format(total)}</span></label>
    <span className="flex shrink-0 items-center">
      <button type="button" data-quran-zoom="out" disabled={zoom <= QURAN_ZOOM.least} onClick={() => onZoom(-1)} title={t('quranZoomOut')} aria-label={t('quranZoomOut')} className={button}><ZoomOut className="size-4" /></button>
      <button type="button" data-quran-zoom="in" disabled={zoom >= QURAN_ZOOM.most} onClick={() => onZoom(1)} title={t('quranZoomIn')} aria-label={t('quranZoomIn')} className={button}><ZoomIn className="size-4" /></button>
    </span>
  </footer>;
}
