'use client';

import React, { useEffect, useState } from 'react';
import {
  Bookmark,
  CheckCheck,
  FileText,
  Film,
  RefreshCw,
  Search,
  Star,
} from 'lucide-react';
import type { FeedItem, FeedMediaType } from '../../../shared/feed';
import { useWorkspace } from '../context/WorkspaceContext';
import { checkPicture } from '../../utils/modesty-filter';

interface FeedStreamProps {
  items: FeedItem[];
  selectedItemId: string | null;
  searchQuery: string;
  mediaFilter: FeedMediaType | 'all';
  unreadOnly: boolean;
  syncing: boolean;
  syncBanner: string | null;
  onSearchChange: (q: string) => void;
  onMediaFilterChange: (media: FeedMediaType | 'all') => void;
  onUnreadOnlyChange: (val: boolean) => void;
  onSelectItem: (item: FeedItem) => void;
  onToggleFavorite: (item: FeedItem) => void;
  onToggleSavedLater: (item: FeedItem) => void;
  onRefreshAll: () => void;
  onMarkAllRead: () => void;
}

export const FeedStream: React.FC<FeedStreamProps> = ({
  items,
  selectedItemId,
  searchQuery,
  mediaFilter,
  unreadOnly,
  syncing,
  syncBanner,
  onSearchChange,
  onMediaFilterChange,
  onUnreadOnlyChange,
  onSelectItem,
  onToggleFavorite,
  onToggleSavedLater,
  onRefreshAll,
  onMarkAllRead,
}) => {
  // List pictures follow the Clean Reader picture blur (KEY-613); they are small, so they stay blurred.
  // KEY-624: with BagLib's modesty filter ready, each picture is checked and only those showing a woman (or nudity)
  // stay blurred.
  const [blurThumbs, setBlurThumbs] = useState<false | 'all' | 'smart'>(false);
  useEffect(() => {
    let alive = true;
    void window.electronAPI?.feed?.getReaderBlur?.().then((state) => {
      if (alive) setBlurThumbs(state.smart ? 'smart' : state.active ? 'all' : false);
    }, () => {});
    return () => {
      alive = false;
    };
  }, []);
  const { t, lang } = useWorkspace();

  // One formatter for the whole list: building one per row on every render made long lists slow to scroll and update.
  const dateFormat = React.useMemo(
    () => new Intl.DateTimeFormat(lang === 'ar' ? 'ar-EG' : 'en-US', { month: 'short', day: 'numeric' }),
    [lang],
  );
  const formatDate = (iso: string | null) => {
    if (!iso) return '';
    try {
      return dateFormat.format(new Date(iso));
    } catch {
      return iso.slice(0, 10);
    }
  };

  const mediaChips: { key: FeedMediaType | 'all'; label: string }[] = [
    { key: 'all', label: t('feedFilterAllTypes') },
    { key: 'article', label: t('feedFilterArticles') },
    { key: 'video', label: t('feedFilterVideos') },
    { key: 'pdf_paper', label: t('feedFilterPapers') },
  ];

  return (
    <section
      data-feed-stream-pane
      className="w-80 xl:w-96 shrink-0 border-ie border-border hover:border-primary/40 bg-canvas/40 flex flex-col min-h-0 transition-colors"
    >
      <div className="p-3 border-b border-border space-y-2.5 bg-surface/50">
        <div className="flex items-center gap-1.5">
          <div className="relative flex-1 min-w-0">
            <Search className="w-3.5 h-3.5 text-text-muted absolute top-1/2 -translate-y-1/2 start-2.5 pointer-events-none" />
            <input
              type="search"
              value={searchQuery}
              onChange={(e) => onSearchChange(e.target.value)}
              placeholder={t('feedSearchPlaceholder')}
              className="w-full rounded-xl border border-border bg-canvas ps-8 pe-2.5 py-1.5 text-xs text-text focus:outline-none focus:border-primary"
            />
          </div>

          <button
            type="button"
            disabled={syncing}
            onClick={onRefreshAll}
            title={t('feedRefreshAll')}
            aria-label={t('feedRefreshAll')}
            className="inline-flex items-center gap-1 rounded-xl border border-border bg-surface px-2.5 py-1.5 text-xs font-bold text-text hover:bg-surface-raised disabled:opacity-50 cursor-pointer"
          >
            <RefreshCw className={`w-3.5 h-3.5 ${syncing ? 'animate-spin' : ''}`} />
          </button>

          <button
            type="button"
            onClick={onMarkAllRead}
            title={t('feedMarkAllRead')}
            aria-label={t('feedMarkAllRead')}
            className="rounded-xl border border-border bg-surface p-1.5 text-text-muted hover:text-text hover:bg-surface-raised cursor-pointer"
          >
            <CheckCheck className="w-3.5 h-3.5" />
          </button>
        </div>

        <div className="flex flex-wrap items-center justify-between gap-1.5">
          <div className="flex flex-wrap items-center gap-1">
            {mediaChips.map((chip) => (
              <button
                key={chip.key}
                type="button"
                onClick={() => onMediaFilterChange(chip.key)}
                className={`rounded-lg px-2 py-0.5 text-[11px] font-semibold transition-colors cursor-pointer ${
                  mediaFilter === chip.key
                    ? 'bg-primary text-white'
                    : 'bg-surface border border-border text-text-muted hover:text-text'
                }`}
              >
                {chip.label}
              </button>
            ))}
          </div>

          <label className="inline-flex items-center gap-1 text-[11px] text-text-muted cursor-pointer">
            <input
              type="checkbox"
              checked={unreadOnly}
              onChange={(e) => onUnreadOnlyChange(e.target.checked)}
              className="accent-primary"
            />
            <span>{t('feedFilterUnreadOnly')}</span>
          </label>
        </div>

        {syncBanner && (
          <div className="rounded-lg bg-primary/10 px-2.5 py-1 text-[11px] font-medium text-primary-text text-start">
            {syncBanner}
          </div>
        )}
      </div>

      <div className="flex-1 overflow-y-auto divide-y divide-border">
        {items.length === 0 ? (
          <div className="p-6 text-center text-xs text-text-muted leading-relaxed">
            {t('feedNoItems')}
          </div>
        ) : (
          items.map((item) => {
            const selected = item.id === selectedItemId;
            return (
              <div
                key={item.id}
                onClick={() => onSelectItem(item)}
                // Rows outside the visible part of the list are not laid out or painted until scrolled to.
                style={{ contentVisibility: 'auto', containIntrinsicSize: 'auto 112px' }}
                className={`p-3 cursor-pointer transition-colors space-y-1.5 ${
                  selected
                    ? 'bg-primary/10 border-is-2 border-primary'
                    : item.isRead
                      ? 'bg-transparent hover:bg-surface/60 opacity-80'
                      : 'bg-surface/70 hover:bg-surface'
                }`}
              >
                <div className="flex items-start justify-between gap-2">
                  <div className="flex items-center gap-1.5 text-[11px] text-text-muted min-w-0">
                    {!item.isRead && (
                      <span className="w-2 h-2 rounded-full bg-primary shrink-0" />
                    )}
                    {item.mediaType === 'video' && <Film className="w-3 h-3 text-red-500 shrink-0" />}
                    {item.mediaType === 'pdf_paper' && <FileText className="w-3 h-3 text-emerald-600 shrink-0" />}
                    <span className="truncate font-semibold">{item.sourceTitle || ''}</span>
                  </div>
                  <span className="text-[11px] text-text-muted shrink-0">
                    {formatDate(item.publishedAt || item.fetchedAt)}
                  </span>
                </div>

                <div className="flex items-start gap-2.5">
                  <div className="flex-1 min-w-0 space-y-1 text-start">
                    <h3
                      dir="auto"
                      className={`text-sm leading-snug line-clamp-2 ${
                        item.isRead ? 'font-medium text-text' : 'font-bold text-text'
                      }`}
                    >
                      {item.title}
                    </h3>
                    {item.summary && (
                      <p dir="auto" className="text-xs text-text-muted line-clamp-2 leading-relaxed">
                        {item.summary}
                      </p>
                    )}
                  </div>

                  {item.thumbnailUrl && (blurThumbs === 'smart'
                    ? <CheckedThumb url={item.thumbnailUrl} />
                    : (
                      <img
                        src={item.thumbnailUrl}
                        alt=""
                        loading="lazy"
                        decoding="async"
                        data-feed-thumb-blur={blurThumbs ? 'on' : undefined}
                        className={`w-14 h-12 rounded-lg object-cover border border-border shrink-0${blurThumbs ? ' blur-md' : ''}`}
                      />
                    ))}
                </div>

                <div className="flex items-center justify-between gap-2 pt-0.5">
                  <span className="text-[11px] text-text-muted truncate" dir="auto">
                    {item.author || ''}
                  </span>
                  <div
                    className="flex items-center gap-1"
                    onClick={(e) => e.stopPropagation()}
                  >
                    <button
                      type="button"
                      onClick={() => onToggleSavedLater(item)}
                      title={t('feedSaveLater')}
                      aria-label={t('feedSaveLater')}
                      className={`rounded p-1 cursor-pointer ${
                        item.isSavedLater ? 'text-primary-text' : 'text-text-muted hover:text-text'
                      }`}
                    >
                      <Bookmark className="w-3.5 h-3.5" fill={item.isSavedLater ? 'currentColor' : 'none'} />
                    </button>
                    <button
                      type="button"
                      onClick={() => onToggleFavorite(item)}
                      title={t('feedFavorite')}
                      aria-label={t('feedFavorite')}
                      className={`rounded p-1 cursor-pointer ${
                        item.isFavorite ? 'text-amber-500' : 'text-text-muted hover:text-text'
                      }`}
                    >
                      <Star className="w-3.5 h-3.5" fill={item.isFavorite ? 'currentColor' : 'none'} />
                    </button>
                  </div>
                </div>
              </div>
            );
          })
        )}
      </div>
    </section>
  );
};

/** A list picture checked by the modesty filter (KEY-624): blurred until checked, then shown unless it shows a woman. */
const CheckedThumb: React.FC<{ url: string }> = ({ url }) => {
  const [checked, setChecked] = useState<{ url: string; mode: 'clear' | 'blur' } | null>(null);
  useEffect(() => {
    let alive = true;
    void checkPicture(url).then((r) => { if (alive) setChecked({ url, mode: r.verdict === 'clear' ? 'clear' : 'blur' }); });
    return () => { alive = false; };
  }, [url]);
  const mode = checked?.url === url ? checked.mode : 'pending';
  return (
    // eslint-disable-next-line @next/next/no-img-element -- remote feed pictures, as in the rest of this list
    <img
      src={url}
      alt=""
      loading="lazy"
      decoding="async"
      data-feed-thumb-blur={mode === 'clear' ? undefined : 'on'}
      data-modesty={mode}
      className={`w-14 h-12 rounded-lg object-cover border border-border shrink-0${mode === 'clear' ? '' : ' blur-md'}`}
    />
  );
};
