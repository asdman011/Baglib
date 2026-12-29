'use client';

import React, { useState } from 'react';
import { Layers, ListVideo, MoreHorizontal } from 'lucide-react';
import type { LibrarySeriesEntry } from '../../../shared/library-series';
import { useThemeLanguage } from '../context/WorkspaceContext';
import { ContextMenu } from '../ui/ContextMenu';
import { Menu, type MenuItemProps } from '../ui/Menu';
import { formatLocalizedNumber } from './library-filter-model';
import { LibraryBookCover } from './LibraryBookCover';
import { countedItems } from '../add-material/words';

interface LibrarySeriesCardProps {
  series: LibrarySeriesEntry;
  onOpen: () => void;
  /** Volumes known to be missing. */
  missing?: number;
  /** It came from a playlist. */
  playlist?: boolean;
  /** How many of its items are finished. */
  finished?: number;
  menu: () => MenuItemProps[];
  /** Star and add-to-list. */
  listControls?: React.ReactNode;
  row?: boolean;
}

export function LibrarySeriesCard({ series, onOpen, missing = 0, playlist = false, finished = 0, menu, listControls, row = false }: LibrarySeriesCardProps) {
  const { t, lang } = useThemeLanguage();
  const [items, setItems] = useState<MenuItemProps[]>([]);
  const number = (value: number) => formatLocalizedNumber(value, lang);
  const Mark = playlist ? ListVideo : Layers, what = countedItems(t, lang, series.items);
  return (
    <ContextMenu
      as="article"
      onOpenMenu={menu}
      tabIndex={row ? -1 : 0}
      data-library-series={series.id}
      data-library-book-card={!row || undefined}
      aria-label={series.title}
      onClick={onOpen}
      onKeyDown={event => { if (event.key === 'Enter' && event.target === event.currentTarget) { event.preventDefault(); onOpen(); } }}
      className={'cursor-pointer rounded-xl border border-border bg-surface p-3 text-start leading-relaxed outline-none hover:border-primary focus-visible:ring-2 focus-visible:ring-focus ' + (row ? 'flex w-full items-center gap-3' : 'flex flex-col gap-2')}
    >
      <div className={row ? 'w-10 shrink-0' : 'w-full'}>
        {series.items.length ? <LibraryBookCover url={series.items[0].coverImage} title={series.title} />
          : <div data-series-empty className="flex aspect-[2/3] w-full flex-col items-center justify-center gap-2 rounded-xl border border-dashed border-border bg-canvas/50 text-text-muted"><Layers className="size-6" aria-hidden="true" />{!row && <span className="px-2 text-center text-xs">{t('seriesEmpty')}</span>}</div>}
      </div>
      <div className="min-w-0 flex-1">
        <h3 className="font-sans text-sm font-semibold leading-relaxed text-text"><bdi>{series.title}</bdi></h3>
        <p className="flex flex-wrap items-center gap-x-2 text-xs leading-relaxed text-text-muted">
          <span data-series-count className="inline-flex items-center gap-1"><Mark className="size-3" aria-hidden="true" />{t(playlist ? 'seriesPlaylist' : 'seriesWord')} · {what}</span>
          {series.found && <span data-series-found className="font-semibold text-primary-text">{t('seriesFoundCount', { count: number(series.found.length), total: number(series.items.length) })}</span>}
          {finished > 0 && <span data-series-finished>{t('seriesFinishedCount', { count: number(finished) })}</span>}
          {missing > 0 && <span data-series-missing-count className="text-warning">{t('seriesMissingCount', { count: number(missing) })}</span>}
        </p>
        <div className="mt-1 flex flex-wrap items-center gap-1" onClick={event => event.stopPropagation()}>
          {listControls}
          <Menu portal align="end" items={items} trigger={properties => <button {...properties} type="button" data-series-menu title={t('ribbonMoreActions')} aria-label={t('ribbonMoreActions')} onClick={() => { setItems(menu()); properties.onClick(); }} className="rounded-lg p-1.5 text-muted hover:bg-canvas hover:text-main"><MoreHorizontal className="size-4" /></button>} />
        </div>
      </div>
    </ContextMenu>
  );
}
