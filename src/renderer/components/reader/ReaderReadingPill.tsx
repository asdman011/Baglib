'use client';
import React, { useEffect } from 'react';
import { ArrowLeft, ChevronLeft, ChevronRight, Maximize2, Minus, Plus, Wrench, X } from 'lucide-react';
import { IconButton } from '../ui/Button';
import type { TranslationKey } from '../../translations';

export interface ReaderReadingPillProps {
  dir: 'rtl' | 'ltr';
  page: number; total: number; onPage: (page: number) => void;
  zoom: number; onZoom?: (zoom: number) => void;
  onLibrary: () => void;
  onTools?: () => void;
  onFullView?: () => void;
  onExit: () => void;
  t: (key: TranslationKey, vars?: Record<string, string | number>) => string;
}

/**
 * KEY-749, layout C: reading mode. The top bar and the tool dock step aside; one small bar at the foot of the page
 * keeps the page, the zoom, the tools and Full view in reach. Esc, or the ✕, brings the everyday bar back.
 */
export function ReaderReadingPill({ dir, page, total, onPage, zoom, onZoom, onLibrary, onTools, onFullView, onExit, t }: ReaderReadingPillProps) {
  useEffect(() => {
    const leave = (event: KeyboardEvent) => {
      if (event.key !== 'Escape' || event.defaultPrevented) return;
      const target = event.target;
      if (target instanceof HTMLElement && target.closest('input, textarea, select, [contenteditable="true"], [role="dialog"], [role="menu"]')) return;
      if (document.fullscreenElement) return;
      onExit();
    };
    window.addEventListener('keydown', leave);
    return () => window.removeEventListener('keydown', leave);
  }, [onExit]);
  const safeTotal = Math.max(1, total);
  const go = (next: number) => onPage(Math.min(safeTotal, Math.max(1, next)));
  // Back and forward follow the reading direction: in Arabic the next page is to the left.
  const Previous = dir === 'rtl' ? ChevronRight : ChevronLeft;
  const Next = dir === 'rtl' ? ChevronLeft : ChevronRight;
  const divider = <span className="mx-0.5 h-5 w-px shrink-0 bg-border" aria-hidden="true" />;
  return (
    <div role="toolbar" aria-label={t('readerReadingMode')} data-reader-reading-pill dir={dir} onClick={event => event.stopPropagation()}
      className="absolute bottom-5 start-1/2 z-40 flex max-w-[calc(100%-2rem)] -translate-x-1/2 rtl:translate-x-1/2 items-center gap-1 rounded-full border border-border bg-surface/95 px-2 py-1.5 text-text shadow-xl backdrop-blur-sm">
      <button type="button" data-pill-library onClick={onLibrary} className="flex shrink-0 items-center gap-1 rounded-full px-2.5 py-1 text-xs font-medium hover:bg-canvas">
        <ArrowLeft size={14} className="rtl:rotate-180" aria-hidden="true" />{t('navLibrary')}
      </button>
      {divider}
      <IconButton size="sm" label={t('pdfNavPrevious')} disabled={page <= 1} onClick={() => go(page - 1)}><Previous size={16} /></IconButton>
      <input type="range" data-pill-page min={1} max={safeTotal} value={Math.min(page, safeTotal)} onChange={event => go(Number(event.target.value))}
        aria-label={t('readerPillPage', { page, total: safeTotal })} title={t('readerPillPage', { page, total: safeTotal })}
        dir={dir} className="hidden w-40 accent-[var(--color-primary,#2f6b4f)] sm:block" />
      <span className="min-w-14 shrink-0 text-center text-xs tabular-nums" aria-hidden="true" dir="ltr">{page} / {safeTotal}</span>
      <IconButton size="sm" label={t('pdfNavNext')} disabled={page >= safeTotal} onClick={() => go(page + 1)}><Next size={16} /></IconButton>
      {onZoom && <>
        {divider}
        <IconButton size="sm" label={t('quranZoomOut')} onClick={() => onZoom(zoom - 10)}><Minus size={15} /></IconButton>
        <span className="min-w-10 shrink-0 text-center text-xs tabular-nums" aria-label={t('readerZoom')} dir="ltr">{Math.round(zoom)}%</span>
        <IconButton size="sm" label={t('quranZoomIn')} onClick={() => onZoom(zoom + 10)}><Plus size={15} /></IconButton>
      </>}
      {divider}
      {onTools && <button type="button" data-pill-tools onClick={onTools} className="flex shrink-0 items-center gap-1 rounded-full px-2.5 py-1 text-xs font-medium hover:bg-canvas">
        <Wrench size={14} aria-hidden="true" />{t('readerBarMenu')}
      </button>}
      {onFullView && <IconButton size="sm" label={`${t('zenModePurePage')} (F11)`} data-pill-full-view aria-keyshortcuts="F11" onClick={onFullView}><Maximize2 size={15} /></IconButton>}
      <IconButton size="sm" label={t('readerReadingModeExit')} data-pill-exit onClick={onExit}><X size={15} /></IconButton>
    </div>
  );
}
