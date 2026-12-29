'use client';

import React, { useEffect, useRef, useState } from 'react';
import {
  Bookmark,
  CheckCheck,
  FileText,
  Film,
  RefreshCw,
  Search,
  Star,
} from 'lucide-react';
import {
  SCHOLARLY_DISCIPLINES,
  type FeedItem,
  type FeedItemSubject,
  type FeedMediaType,
  type FeedSubjectFilter,
  type ScholarlyInterestTag,
} from '../../../shared/feed';
import { useThemeLanguage } from '../context/WorkspaceContext';
import { ScreenSettingsMenu } from '../layout/ScreenSettingsMenu';
import { Button } from '../ui/Button';
import type { TranslationKey } from '../../translations';
import { formatLibraryNumber } from '../../utils/book-count';
import { checkPicture } from '../../utils/modesty-filter';
import type { FeedSelectionScope } from './FeedSidebar';
import { FeedSubjectPopover } from './FeedSubjectPopover';
import {
  classifyFeedEmptyState,
  formatFeedFullDateTime,
  formatFeedItemTime,
  type FeedSyncBannerState,
} from './feed-ui-helpers';

const DISCIPLINE_TITLE_KEY = Object.fromEntries(
  SCHOLARLY_DISCIPLINES.map((d) => [d.tag, d.titleKey]),
) as unknown as Record<ScholarlyInterestTag, TranslationKey>;

interface FeedStreamProps {
  items: FeedItem[];
  selectedItemId: string | null;
  selection: FeedSelectionScope;
  activeSourceCount: number;
  hasAnyItemsInScope: boolean;
  searchQuery: string;
  mediaFilter: FeedMediaType | 'all';
  subjectFilter: FeedSubjectFilter;
  subjectCounts: Partial<Record<ScholarlyInterestTag, number>>;
  unsortedUnread: number;
  unreadOnly: boolean;
  syncing: boolean;
  syncBanner: FeedSyncBannerState | null;
  onSearchChange: (q: string) => void;
  onMediaFilterChange: (media: FeedMediaType | 'all') => void;
  onSubjectFilterChange: (subject: FeedSubjectFilter) => void;
  onUnreadOnlyChange: (val: boolean) => void;
  onClearFilters: () => void;
  onShowEverything: () => void;
  onOpenSubscribe: () => void;
  onSelectItem: (item: FeedItem) => void;
  onToggleFavorite: (item: FeedItem) => void;
  onToggleSavedLater: (item: FeedItem) => void;
  onUpdateItemSubjects: (itemId: string, subjects: ScholarlyInterestTag[]) => void;
  onRefreshAll: () => void;
  onRetrySync?: (scope: 'all' | 'pillar' | 'source', value?: string) => void;
  onMarkAllRead: () => void;
}

export const FeedStream: React.FC<FeedStreamProps> = ({
  items,
  selectedItemId,
  selection,
  activeSourceCount,
  hasAnyItemsInScope,
  searchQuery,
  mediaFilter,
  subjectFilter,
  subjectCounts,
  unsortedUnread,
  unreadOnly,
  syncing,
  syncBanner,
  onSearchChange,
  onMediaFilterChange,
  onSubjectFilterChange,
  onUnreadOnlyChange,
  onClearFilters,
  onShowEverything,
  onOpenSubscribe,
  onSelectItem,
  onToggleFavorite,
  onToggleSavedLater,
  onUpdateItemSubjects,
  onRefreshAll,
  onRetrySync,
  onMarkAllRead,
}) => {
  const [popoverTarget, setPopoverTarget] = useState<{
    itemId: string;
    subject: FeedItemSubject | null;
  } | null>(null);
  const popoverAnchorRef = useRef<HTMLElement | null>(null);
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
  const { t, lang } = useThemeLanguage();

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

          <ScreenSettingsMenu screen="feed" />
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

        {/* KEY-662: Subject filter chips (All · subjects with unread counts · Unsorted) */}
        <div
          data-feed-subject-chips
          className="flex items-center gap-1 overflow-x-auto pb-0.5 no-scrollbar"
        >
          <button
            type="button"
            data-feed-subject-chip="all"
            aria-pressed={subjectFilter === 'all'}
            onClick={() => onSubjectFilterChange('all')}
            className={`shrink-0 inline-flex items-center gap-1 rounded-full px-2.5 py-0.5 text-[11px] font-semibold transition-colors cursor-pointer ${
              subjectFilter === 'all'
                ? 'bg-primary text-white'
                : 'bg-surface border border-border text-text-muted hover:text-text'
            }`}
          >
            <span>{t('feedSubjectAll')}</span>
          </button>

          {SCHOLARLY_DISCIPLINES.map((disc) => {
            const count = subjectCounts[disc.tag] ?? 0;
            if (count === 0 && subjectFilter !== disc.tag) return null;
            const active = subjectFilter === disc.tag;
            return (
              <button
                key={disc.tag}
                type="button"
                data-feed-subject-chip={disc.tag}
                aria-pressed={active}
                onClick={() => onSubjectFilterChange(disc.tag)}
                className={`shrink-0 inline-flex items-center gap-1 rounded-full px-2.5 py-0.5 text-[11px] font-semibold transition-colors cursor-pointer ${
                  active
                    ? 'bg-primary text-white'
                    : 'bg-surface border border-border text-text-muted hover:text-text'
                }`}
              >
                <span>{t(disc.titleKey as TranslationKey)}</span>
                {count > 0 && (
                  <span
                    className={`rounded-full px-1 text-[10px] leading-tight tabular-nums ${
                      active ? 'bg-white/20 text-white' : 'bg-canvas text-text-muted'
                    }`}
                  >
                    {formatLibraryNumber(count, lang)}
                  </span>
                )}
              </button>
            );
          })}

          <button
            type="button"
            data-feed-subject-chip="unsorted"
            aria-pressed={subjectFilter === 'unsorted'}
            onClick={() => onSubjectFilterChange('unsorted')}
            className={`shrink-0 inline-flex items-center gap-1 rounded-full px-2.5 py-0.5 text-[11px] font-semibold transition-colors cursor-pointer ${
              subjectFilter === 'unsorted'
                ? 'bg-primary text-white'
                : 'bg-surface border border-border text-text-muted hover:text-text'
            }`}
          >
            <span>{t('feedSubjectUnsorted')}</span>
            {unsortedUnread > 0 && (
              <span
                className={`rounded-full px-1 text-[10px] leading-tight tabular-nums ${
                  subjectFilter === 'unsorted' ? 'bg-white/20 text-white' : 'bg-canvas text-text-muted'
                }`}
              >
                {formatLibraryNumber(unsortedUnread, lang)}
              </span>
            )}
          </button>
        </div>

        {syncBanner && (
          <div
            role={syncBanner.tone === 'error' ? 'alert' : 'status'}
            data-feed-sync-banner={syncBanner.tone}
            className={`rounded-lg px-2.5 py-1.5 text-[11px] font-medium text-start flex items-center justify-between gap-2 ${
              syncBanner.tone === 'error'
                ? 'bg-danger/10 text-danger border border-danger/25'
                : syncBanner.tone === 'warning'
                  ? 'bg-warning/10 text-warning border border-warning/25'
                  : 'bg-primary/10 text-primary-text'
            }`}
          >
            <span className="min-w-0 leading-relaxed">{syncBanner.text}</span>
            {syncBanner.retry && onRetrySync && (
              <Button
                size="sm"
                variant="secondary"
                data-feed-sync-retry
                disabled={syncing}
                onClick={() => onRetrySync(syncBanner.retry!.scope, syncBanner.retry!.value)}
                className="shrink-0 h-6 px-2 text-[11px]"
              >
                {t('feedTryAgain')}
              </Button>
            )}
          </div>
        )}
      </div>

      <div className="flex-1 overflow-y-auto divide-y divide-border">
        {items.length === 0 ? (
          (() => {
            const emptyKind = classifyFeedEmptyState({
              searchQuery,
              mediaFilter,
              subjectFilter,
              unreadOnly,
              smartView: selection.smartView,
              listId: selection.listId,
              activeSourceCount,
              hasAnyItemsInScope,
            });
            let message = t('feedNoItems');
            let actionLabel: string | null = null;
            let onAction: (() => void) | null = null;
            if (emptyKind === 'search') {
              message = t('feedEmptySearch', { query: searchQuery.trim() });
              actionLabel = t('feedClearSearch');
              onAction = () => onSearchChange('');
            } else if (emptyKind === 'filters') {
              message = t('feedEmptyFilters');
              actionLabel = t('feedClearFilters');
              onAction = onClearFilters;
            } else if (emptyKind === 'all_read') {
              message = t('feedEmptyAllRead');
              actionLabel = t('feedShowEverything');
              onAction = onShowEverything;
            } else if (emptyKind === 'no_sources') {
              message = t('feedEmptyNoSources');
              actionLabel = t('feedAddSource');
              onAction = onOpenSubscribe;
            } else if (emptyKind === 'empty_favorites') {
              message = t('feedEmptyFavorites');
            } else if (emptyKind === 'empty_saved') {
              message = t('feedEmptySavedLater');
            } else if (emptyKind === 'empty_list') {
              message = t('feedEmptyList');
            } else {
              actionLabel = t('feedRefreshAll');
              onAction = onRefreshAll;
            }
            return (
              <div
                data-feed-empty-state={emptyKind}
                className="p-6 text-center space-y-3"
              >
                <p dir="auto" className="text-xs text-text-muted leading-relaxed">
                  {message}
                </p>
                {actionLabel && onAction && (
                  <Button
                    size="sm"
                    variant="secondary"
                    data-feed-empty-action={emptyKind}
                    disabled={emptyKind === 'empty' && syncing}
                    onClick={onAction}
                  >
                    {actionLabel}
                  </Button>
                )}
              </div>
            );
          })()
        ) : (
          items.map((item) => {
            const selected = item.id === selectedItemId;
            const popoverOpen = popoverTarget?.itemId === item.id;
            const itemSubjects = (item.subjects ?? []).slice(0, 2);
            return (
              <div
                key={item.id}
                data-feed-row={item.id}
                data-feed-row-read={item.isRead ? 'true' : 'false'}
                onClick={() => onSelectItem(item)}
                // Rows outside the visible part of the list are not laid out or painted until scrolled to.
                style={popoverOpen ? undefined : { contentVisibility: 'auto', containIntrinsicSize: 'auto 124px' }}
                className={`relative p-3 cursor-pointer transition-colors space-y-1.5 ${
                  selected
                    ? 'bg-primary/10 border-is-2 border-primary'
                    : item.isRead
                      ? 'bg-transparent hover:bg-surface/60'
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
                  <time
                    dateTime={item.publishedAt || item.fetchedAt || undefined}
                    title={formatFeedFullDateTime(item.publishedAt || item.fetchedAt, lang)}
                    data-feed-item-time
                    className="text-[11px] text-text-muted shrink-0 tabular-nums"
                  >
                    {formatFeedItemTime(item.publishedAt || item.fetchedAt, lang)}
                  </time>
                </div>

                <div className="flex items-start gap-2.5">
                  <div className="flex-1 min-w-0 space-y-1 text-start">
                    <h3
                      dir="auto"
                      className={`text-sm leading-snug line-clamp-2 ${
                        item.isRead ? 'font-medium text-text-muted' : 'font-bold text-text'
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
                  <div
                    className="relative flex flex-wrap items-center gap-1 min-w-0"
                    onClick={(e) => e.stopPropagation()}
                  >
                    {itemSubjects.length > 0 ? (
                      itemSubjects.map((sub) => {
                        const isSolid = sub.locked || sub.origin === 'user' || sub.origin === 'source' || sub.origin === 'feed_tag';
                        return (
                          <button
                            key={sub.subject}
                            type="button"
                            data-feed-subject-pill={sub.subject}
                            data-feed-subject-origin={sub.origin}
                            onClick={(e) => {
                              popoverAnchorRef.current = e.currentTarget;
                              setPopoverTarget((prev) =>
                                prev?.itemId === item.id && prev.subject?.subject === sub.subject
                                  ? null
                                  : { itemId: item.id, subject: sub },
                              );
                            }}
                            className={`rounded-full px-2 py-0.5 text-[10px] leading-tight transition-colors cursor-pointer ${
                              isSolid
                                ? 'bg-primary/15 text-primary-text border border-primary/30 font-semibold hover:bg-primary/20'
                                : 'bg-surface text-text-muted border border-border font-medium hover:text-text hover:border-primary/40'
                            }`}
                          >
                            {t(DISCIPLINE_TITLE_KEY[sub.subject])}
                          </button>
                        );
                      })
                    ) : (
                      <button
                        type="button"
                        data-feed-subject-pill="unsorted"
                        onClick={(e) => {
                          popoverAnchorRef.current = e.currentTarget;
                          setPopoverTarget((prev) =>
                            prev?.itemId === item.id && prev.subject === null
                              ? null
                              : { itemId: item.id, subject: null },
                          );
                        }}
                        className="rounded-full px-2 py-0.5 text-[10px] leading-tight bg-surface/60 text-text-muted border border-dashed border-border hover:text-text hover:border-primary/40 transition-colors cursor-pointer"
                      >
                        {t('feedSubjectUnsorted')}
                      </button>
                    )}
                  </div>

                  <div
                    className="flex items-center gap-1 shrink-0"
                    onClick={(e) => e.stopPropagation()}
                  >
                    <button
                      type="button"
                      data-feed-save-later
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

      {popoverTarget && (() => {
        const activeItem = items.find((it) => it.id === popoverTarget.itemId);
        if (!activeItem) return null;
        return (
          <FeedSubjectPopover
            key={`${activeItem.id}:${popoverTarget.subject?.subject ?? 'unsorted'}`}
            item={activeItem}
            anchorRef={popoverAnchorRef}
            activeSubject={popoverTarget.subject}
            onSaveSubjects={onUpdateItemSubjects}
            onClose={() => setPopoverTarget(null)}
          />
        );
      })()}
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
