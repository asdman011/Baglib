'use client';

import React, { useId, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { AudioLines, BookOpen, Clapperboard, FileText, GraduationCap, Newspaper, Presentation, ScrollText, Layers, type LucideIcon } from 'lucide-react';
import { useThemeLanguage } from '../context/WorkspaceContext';
import { materialKinds, type MaterialKind } from '../../../shared/material-kinds';
import { formatLibraryNumber, materialCountLabel } from '../../utils/book-count';
import type { TranslationKey } from '../../translations';

const LOOK: Record<MaterialKind, { icon: LucideIcon; name: TranslationKey }> = {
  book: { icon: BookOpen, name: 'materialBooks' },
  periodical: { icon: Newspaper, name: 'materialMagazines' },
  article: { icon: FileText, name: 'materialArticles' },
  lecture: { icon: Presentation, name: 'materialLectures' },
  research_paper: { icon: ScrollText, name: 'materialPapers' },
  thesis: { icon: GraduationCap, name: 'materialTheses' },
  manuscript: { icon: ScrollText, name: 'materialManuscripts' },
  podcast: { icon: AudioLines, name: 'materialPodcasts' },
  video: { icon: Clapperboard, name: 'materialVideos' },
};

/** KEY-808 & LIB-15: how much is in the library (or "1 of 27" when narrowed). Resting on the number, or reaching it with Tab, shows how many there are of each kind. */
export function MaterialCount({ items, series = 0, total, className = '' }: { items: readonly { workType?: string; workTypeId?: string }[]; /** How many series and playlists hold them. */ series?: number; /** Total items before search/filter narrowing; when larger than items.length, displays "X of Y". */ total?: number; className?: string }) {
  const { t, lang, dir } = useThemeLanguage();
  const id = useId();
  const mark = useRef<HTMLButtonElement>(null);
  const [place, setPlace] = useState<{ top: number; start: number } | null>(null);
  const show = () => {
    const box = mark.current?.getBoundingClientRect();
    if (box) setPlace({ top: box.bottom + 6, start: Math.max(8, dir === 'rtl' ? window.innerWidth - box.right : box.left) });
  };
  const hide = () => setPlace(null);
  const narrowed = typeof total === 'number' && total > 0 && items.length < total;
  const label = narrowed
    ? t('statisticsFraction', { value: formatLibraryNumber(items.length, lang), total: formatLibraryNumber(total, lang) })
    : materialCountLabel(items.length, lang, t);
  // mouseover, not mouseenter: React misses mouseenter when what was under the mouse has just gone, like the closing menu.
  return <>
    <button ref={mark} type="button" data-material-count aria-describedby={place ? id : undefined} onMouseOver={show} onMouseLeave={hide} onFocus={show} onBlur={hide}
      onKeyDown={event => { if (event.key === 'Escape' && place) { event.stopPropagation(); hide(); } }}
      className={`shrink-0 cursor-default rounded-full border border-border bg-canvas py-0.5 font-sans text-[11px] tabular-nums text-text-muted focus-visible:outline-2 focus-visible:outline-focus ${className}`}>
      {label}
    </button>
    {place && createPortal(
      <div id={id} role="tooltip" dir={dir} data-material-kinds style={{ top: place.top, insetInlineStart: place.start }}
        className="pointer-events-none fixed z-[8950] min-w-52 rounded-xl border border-border bg-surface-raised p-2 text-start text-xs text-text shadow-xl">
        <ul>
          {materialKinds(items).map(({ kind, count }) => {
            const { icon: Icon, name } = LOOK[kind];
            return <li key={kind} data-material-kind={kind} className={`flex items-center gap-2.5 px-2 py-1.5 leading-relaxed ${count ? '' : 'text-text-muted'}`}>
              <Icon className="size-3.5 shrink-0 text-text-muted" aria-hidden="true" />
              <span className="flex-1">{t(name)}</span>
              <span className="font-bold tabular-nums">{formatLibraryNumber(count, lang)}</span>
            </li>;
          })}
          {series > 0 && <li data-material-series className="mt-1 flex items-center gap-2.5 border-t border-border px-2 pb-1.5 pt-2.5 leading-relaxed">
            <Layers className="size-3.5 shrink-0 text-text-muted" aria-hidden="true" />
            <span className="flex-1">{t('seriesWords')}</span>
            <span className="font-bold tabular-nums">{formatLibraryNumber(series, lang)}</span>
          </li>}
        </ul>
      </div>, document.body)}
  </>;
}
