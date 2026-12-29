'use client';

import React, { useCallback, useEffect, useRef, useState } from 'react';
import { Loader2 } from 'lucide-react';
import {
  FEED_OPEN_URL_EVENT,
  isScholarlyInterestTag,
  isValidHttpUrl,
  type FeedBootstrapPayload,
  type FeedItem,
  type FeedList,
  type FeedMediaType,
  type FeedQueryFilter,
  type FeedSource,
  type FeedSourceRemovalSummary,
  type FeedSubjectFilter,
  type ScholarlyInterestTag,
} from '../../../shared/feed';

const FEED_SUBJECT_FILTER_KEY = 'baglib.feed.subjectFilter.v1';

function readStoredSubjectFilter(): FeedSubjectFilter {
  if (typeof window === 'undefined') return 'all';
  try {
    const raw = window.localStorage.getItem(FEED_SUBJECT_FILTER_KEY);
    if (raw === 'all' || raw === 'unsorted' || isScholarlyInterestTag(raw)) return raw;
  } catch {
    // Ignore storage failures
  }
  return 'all';
}
import {
  consumePendingFeedScope,
  consumePendingFeedUrl,
  FEED_OPEN_SCOPE_EVENT,
  type FeedScopeNavigationPayload,
} from '../../utils/feed-navigation';
export { FEED_OPEN_SCOPE_EVENT };
import { useScreenShortcuts } from '../actions/use-screen-shortcuts';
import { consumeSourceSearch, SOURCE_SEARCH_EVENT } from '../../utils/source-search-handoff';
import { GLOBAL_SEARCH_FEED_OPEN_ITEM_EVENT } from '../search/GlobalSearchActionBridge';
import { useThemeLanguage } from '../context/WorkspaceContext';
import { Button } from '../ui/Button';
import { Modal } from '../ui/Modal';
import { useToastOptional } from '../ui/Toast';
import { FeedOnboarding } from './FeedOnboarding';
import { RaqaiqWirdBanner } from './RaqaiqWirdBanner';
import { FeedSidebar, type FeedSelectionScope } from './FeedSidebar';
import { FeedStream } from './FeedStream';
import { FeedReaderPane } from './FeedReaderPane';
import { FeedSubscribeModal } from './FeedSubscribeModal';
import { FeedEditSourceModal } from './FeedEditSourceModal';
import { FeedHealthModal } from './FeedHealthModal';
import { FeedRulesModal } from './FeedRulesModal';
import {
  formatDeleteListBody,
  formatFeedSyncBanner,
  formatMarkedReadMessage,
  formatSourceRemovalKeptNotice,
  type FeedSyncBannerState,
} from './feed-ui-helpers';

export const FeedView: React.FC = () => {
  const { t, lang, dir } = useThemeLanguage();
  const toast = useToastOptional();
  const feedApi = typeof window !== 'undefined' ? window.electronAPI?.feed : undefined;

  const [initialScopePayload] = useState<FeedScopeNavigationPayload | null>(() =>
    consumePendingFeedScope(),
  );
  const [bootstrap, setBootstrap] = useState<FeedBootstrapPayload | null>(null);
  const [loading, setLoading] = useState(true);
  const [items, setItems] = useState<FeedItem[]>([]);
  const [selectedItem, setSelectedItem] = useState<FeedItem | null>(
    () => initialScopePayload?.item ?? null,
  );
  const [standaloneBrowserUrl, setStandaloneBrowserUrl] = useState<string | null>(() =>
    initialScopePayload?.item ? null : consumePendingFeedUrl(),
  );

  const [selection, setSelection] = useState<FeedSelectionScope>(
    () => initialScopePayload?.scope ?? { smartView: 'all_unread' },
  );
  const [searchQuery, setSearchQuery] = useState(() => consumeSourceSearch('feed') ?? '');
  const [mediaFilter, setMediaFilter] = useState<FeedMediaType | 'all'>('all');
  const [subjectFilter, setSubjectFilterState] = useState<FeedSubjectFilter>(() => readStoredSubjectFilter());
  const [unreadOnly, setUnreadOnly] = useState(false);

  const setSubjectFilter = useCallback((next: FeedSubjectFilter) => {
    setSubjectFilterState(next);
    try {
      window.localStorage.setItem(FEED_SUBJECT_FILTER_KEY, next);
    } catch {
      // Ignore storage failures
    }
  }, []);

  useEffect(() => {
    const onSourceSearch = (event: Event) => {
      const detail = (event as CustomEvent<{ source?: string; query?: string }>).detail;
      if (detail?.source === 'feed' && typeof detail.query === 'string') {
        setSelection({ smartView: 'all' });
        setUnreadOnly(false);
        setSearchQuery(detail.query);
      }
    };
    const onOpenFeedItem = (event: Event) => {
      const detail = (event as CustomEvent<{ itemId?: string }>).detail;
      if (!detail?.itemId || !feedApi?.getItem) return;
      void feedApi
        .getItem(detail.itemId)
        .then(item => {
          if (item) {
            setStandaloneBrowserUrl(null);
            setSelectedItem(item);
          }
        })
        .catch(() => {});
    };
    window.addEventListener(SOURCE_SEARCH_EVENT, onSourceSearch);
    window.addEventListener(GLOBAL_SEARCH_FEED_OPEN_ITEM_EVENT, onOpenFeedItem);
    return () => {
      window.removeEventListener(SOURCE_SEARCH_EVENT, onSourceSearch);
      window.removeEventListener(GLOBAL_SEARCH_FEED_OPEN_ITEM_EVENT, onOpenFeedItem);
    };
  }, [feedApi]);

  const [syncing, setSyncing] = useState(false);
  const [syncBanner, setSyncBanner] = useState<FeedSyncBannerState | null>(null);
  const [subscribeOpen, setSubscribeOpen] = useState(false);
  const [editingSource, setEditingSource] = useState<FeedSource | null>(null);
  const [rulesOpen, setRulesOpen] = useState(false);
  const [healthOpen, setHealthOpen] = useState(false);
  const [pendingRemoveSource, setPendingRemoveSource] = useState<{
    source: FeedSource;
    summary: FeedSourceRemovalSummary;
  } | null>(null);
  const [pendingDeleteList, setPendingDeleteList] = useState<FeedList | null>(null);
  const [confirmBusy, setConfirmBusy] = useState(false);

  const refreshBootstrap = useCallback(async () => {
    if (!feedApi) return;
    const data = await feedApi.getBootstrap(lang);
    setBootstrap(data);
  }, [feedApi, lang]);

  const loadItems = useCallback(async () => {
    if (!feedApi) return;
    const filter: FeedQueryFilter = {
      smartView: selection.smartView,
      pillar: selection.pillar,
      sourceId: selection.sourceId,
      listId: selection.listId,
      mediaType: mediaFilter === 'all' ? undefined : mediaFilter,
      subject: subjectFilter === 'all' ? undefined : subjectFilter,
      unreadOnly: unreadOnly || selection.smartView === 'all_unread',
      search: searchQuery.trim() || undefined,
      limit: 120,
    };
    const rows = await feedApi.listItems(filter);
    setItems(rows);
    setSelectedItem((prev) => (prev ? rows.find((r) => r.id === prev.id) ?? prev : null));
  }, [feedApi, selection, mediaFilter, subjectFilter, unreadOnly, searchQuery]);

  // Initial load reads strictly from local baglib_feed.sqlite (zero network fetch at startup!)
  useEffect(() => {
    if (!feedApi) return;
    let alive = true;
    void feedApi
      .getBootstrap(lang)
      .then((data) => {
        if (alive) setBootstrap(data);
      })
      .catch(() => {})
      .finally(() => {
        if (alive) setLoading(false);
      });
    return () => {
      alive = false;
    };
  }, [feedApi, lang]);

  useEffect(() => {
    if (!bootstrap?.onboarding.completed || !feedApi) return;
    let alive = true;
    const filter: FeedQueryFilter = {
      smartView: selection.smartView,
      pillar: selection.pillar,
      sourceId: selection.sourceId,
      listId: selection.listId,
      mediaType: mediaFilter === 'all' ? undefined : mediaFilter,
      subject: subjectFilter === 'all' ? undefined : subjectFilter,
      unreadOnly: unreadOnly || selection.smartView === 'all_unread',
      search: searchQuery.trim() || undefined,
      limit: 120,
    };
    void feedApi
      .listItems(filter)
      .then((rows) => {
        if (!alive) return;
        setItems(rows);
        setSelectedItem((prev) => (prev ? rows.find((r) => r.id === prev.id) ?? prev : null));
      })
      .catch(() => {});
    return () => {
      alive = false;
    };
  }, [bootstrap?.onboarding.completed, feedApi, selection, mediaFilter, subjectFilter, unreadOnly, searchQuery]);

  const handleSelectItem = useCallback(
    async (item: FeedItem) => {
      setStandaloneBrowserUrl(null);
      setSelectedItem(item);
      if (!item.isRead && feedApi) {
        const updated = await feedApi.updateItemFlags({ itemId: item.id, patch: { isRead: true } });
        if (updated) {
          setItems((prev) => prev.map((it) => (it.id === item.id ? { ...it, isRead: true } : it)));
          setSelectedItem((prev) => (prev?.id === item.id ? { ...prev, isRead: true } : prev));
          void refreshBootstrap();
        }
      }
    },
    [feedApi, refreshBootstrap],
  );

  const initialScopeHandledRef = useRef(false);

  // Mark initial deep-linked item (e.g. Raqa'iq Wird card on Dashboard) as read on mount
  useEffect(() => {
    if (initialScopeHandledRef.current) return;
    const initialItem = initialScopePayload?.item;
    if (!initialItem || !bootstrap?.onboarding.completed || !feedApi) return;
    initialScopeHandledRef.current = true;
    if (!initialItem.isRead) {
      void feedApi
        .updateItemFlags({ itemId: initialItem.id, patch: { isRead: true } })
        .then((updated) => {
          if (!updated) return;
          setItems((prev) => prev.map((it) => (it.id === initialItem.id ? { ...it, isRead: true } : it)));
          setSelectedItem((prev) => (prev?.id === initialItem.id ? { ...prev, isRead: true } : prev));
          void refreshBootstrap();
        })
        .catch(() => {});
    }
  }, [initialScopePayload, bootstrap?.onboarding.completed, feedApi, refreshBootstrap]);

  // Listen for dashboard/internal navigation directly to a Feed smartView (e.g. 'raqaiq') or external HTTP URL
  useEffect(() => {
    const onScopeEvent = (ev: Event) => {
      consumePendingFeedScope();
      const detail = (ev as CustomEvent<FeedScopeNavigationPayload | FeedSelectionScope>).detail;
      if (!detail) return;
      if ('scope' in detail) {
        setSelection(detail.scope);
        if (detail.item) {
          void handleSelectItem(detail.item);
        }
      } else {
        setSelection(detail);
      }
    };
    const onUrlEvent = (ev: Event) => {
      const url = (ev as CustomEvent<{ url?: string }>).detail?.url;
      if (url && isValidHttpUrl(url)) {
        consumePendingFeedUrl();
        setSelectedItem(null);
        setStandaloneBrowserUrl(url);
      }
    };
    window.addEventListener(FEED_OPEN_SCOPE_EVENT, onScopeEvent);
    window.addEventListener(FEED_OPEN_URL_EVENT, onUrlEvent);
    return () => {
      window.removeEventListener(FEED_OPEN_SCOPE_EVENT, onScopeEvent);
      window.removeEventListener(FEED_OPEN_URL_EVENT, onUrlEvent);
    };
  }, [handleSelectItem]);

  const handleCompleteOnboarding = async (
    interests: ScholarlyInterestTag[],
    enableRaqaiqWird: boolean,
  ) => {
    if (!feedApi) return;
    const next = await feedApi.completeOnboarding({
      interests,
      enableRaqaiqWird,
      lang,
    });
    setBootstrap(next);
    // KEY-809: the first articles come at once. The person has just asked for them, and an empty list says nothing.
    void handleRefreshScope('all');
  };

  const handleEnableRaqaiq = async () => {
    if (!feedApi) return;
    await feedApi.updateOnboarding({ raqaiqPromptShown: true, raqaiqPromptDismissed: false });
    const next = await feedApi.toggleRaqaiq({ enabled: true, lang });
    setBootstrap(next);
    setSelection({ smartView: 'raqaiq' });
  };

  const handleDismissRaqaiq = async () => {
    if (!feedApi) return;
    await feedApi.updateOnboarding({ raqaiqPromptShown: true, raqaiqPromptDismissed: true });
    await refreshBootstrap();
  };

  const handleRefreshScope = async (scope: 'all' | 'pillar' | 'source', value?: string) => {
    if (!feedApi) return;
    setSyncing(true);
    setSyncBanner({ tone: 'info', text: t('feedRefreshing') });
    try {
      const res = await feedApi.refresh({ scope, value });
      setSyncBanner(formatFeedSyncBanner(res, { scope, value }, lang, t));
      await refreshBootstrap();
      await loadItems();
    } catch {
      setSyncBanner({
        tone: 'error',
        text: t('feedSyncErrorGeneric'),
        retry: { scope, value },
      });
    } finally {
      setSyncing(false);
    }
  };

  const handleToggleRead = async (item: FeedItem) => {
    if (!feedApi) return;
    const next = !item.isRead;
    await feedApi.updateItemFlags({ itemId: item.id, patch: { isRead: next } });
    await loadItems();
    await refreshBootstrap();
  };

  const handleToggleFavorite = async (item: FeedItem) => {
    if (!feedApi) return;
    await feedApi.updateItemFlags({ itemId: item.id, patch: { isFavorite: !item.isFavorite } });
    await loadItems();
    await refreshBootstrap();
  };

  const handleToggleSavedLater = async (item: FeedItem) => {
    if (!feedApi) return;
    await feedApi.updateItemFlags({ itemId: item.id, patch: { isSavedLater: !item.isSavedLater } });
    await loadItems();
    await refreshBootstrap();
  };

  const handleUpdateItemSubjects = async (itemId: string, subjects: ScholarlyInterestTag[]) => {
    if (!feedApi?.setItemSubjects) return;
    const updated = await feedApi.setItemSubjects({ itemId, subjects });
    if (updated) {
      setItems((prev) => prev.map((it) => (it.id === itemId ? updated : it)));
      setSelectedItem((prev) => (prev?.id === itemId ? updated : prev));
    }
    await loadItems();
    await refreshBootstrap();
  };

  const handleMarkAllRead = async () => {
    if (!feedApi) return;
    const scope = {
      sourceId: selection.sourceId,
      pillar: selection.pillar,
      listId: selection.listId,
      smartView: selection.smartView,
    };
    let markedIds: string[] = [];
    if (feedApi.markAllReadWithIds) {
      const res = await feedApi.markAllReadWithIds(scope);
      markedIds = res.itemIds ?? [];
    } else {
      await feedApi.markAllRead(scope);
    }
    await refreshBootstrap();
    await loadItems();
    if (markedIds.length > 0 && toast) {
      const undoIds = [...markedIds];
      toast.showToast({
        message: formatMarkedReadMessage(undoIds.length, lang, t),
        duration: 8000,
        action: {
          label: t('undo'),
          onClick: async () => {
            if (!feedApi.markItemsUnread) return;
            await feedApi.markItemsUnread(undoIds);
            setSelectedItem((prev) =>
              prev && undoIds.includes(prev.id) ? { ...prev, isRead: false } : prev,
            );
            await refreshBootstrap();
            await loadItems();
          },
        },
      });
    }
  };

  const handleRequestRemoveSource = async (source: FeedSource) => {
    if (!feedApi) return;
    const summary: FeedSourceRemovalSummary = feedApi.getSourceRemovalSummary
      ? await feedApi.getSourceRemovalSummary(source.id).catch(() => ({
          starredCount: 0,
          savedLaterCount: 0,
          listedCount: 0,
          totalKeptCount: 0,
          unkeptCount: 0,
        }))
      : { starredCount: 0, savedLaterCount: 0, listedCount: 0, totalKeptCount: 0, unkeptCount: 0 };
    setPendingRemoveSource({ source, summary });
  };

  const handleConfirmRemoveSource = async () => {
    if (!feedApi || !pendingRemoveSource || confirmBusy) return;
    const { source } = pendingRemoveSource;
    setConfirmBusy(true);
    try {
      await feedApi.removeSource(source.id);
      setPendingRemoveSource(null);
      if (selection.sourceId === source.id) {
        setSelection({ smartView: 'all_unread' });
      }
      setSelectedItem((prev) =>
        prev &&
        prev.sourceId === source.id &&
        !prev.isFavorite &&
        !prev.isSavedLater &&
        !(prev.listIds && prev.listIds.length > 0)
          ? null
          : prev,
      );
      await refreshBootstrap();
      await loadItems();
    } finally {
      setConfirmBusy(false);
    }
  };

  const handleConfirmDeleteList = async () => {
    if (!feedApi || !pendingDeleteList || confirmBusy) return;
    const list = pendingDeleteList;
    setConfirmBusy(true);
    try {
      await feedApi.deleteList(list.id);
      setPendingDeleteList(null);
      if (selection.listId === list.id) {
        setSelection({ smartView: 'all_unread' });
      }
      await refreshBootstrap();
      await loadItems();
    } finally {
      setConfirmBusy(false);
    }
  };

  // KEY-952: the keys of other feed readers (J, K, M, S, F, R).
  const chosen = items.find(item => item.id === selectedItem?.id) ?? selectedItem;
  const step = (offset: 1 | -1) => {
    const at = items.findIndex(item => item.id === selectedItem?.id);
    const next = items[at < 0 ? 0 : at + offset];
    if (!next) return;
    void handleSelectItem(next);
    requestAnimationFrame(() => document.querySelector(`[data-feed-row="${CSS.escape(next.id)}"]`)?.scrollIntoView({ block: 'nearest' }));
  };
  useScreenShortcuts('feed', bootstrap?.onboarding.completed ? {
    'feed-next': () => step(1),
    'feed-previous': () => step(-1),
    'feed-refresh': () => { if (!syncing) void handleRefreshScope('all'); },
    'feed-all-read': () => void handleMarkAllRead(),
    ...(chosen ? {
      'feed-read': () => void handleToggleRead(chosen),
      'feed-later': () => void handleToggleSavedLater(chosen),
      'feed-favorite': () => void handleToggleFavorite(chosen),
    } : {}),
  } : {});

  if (loading || !bootstrap) {
    return (
      <div dir={dir} className="flex-1 flex items-center justify-center bg-canvas/40">
        <Loader2 className="w-6 h-6 animate-spin text-primary-text" />
      </div>
    );
  }

  if (!bootstrap.onboarding.completed) {
    return <FeedOnboarding loading={loading} onComplete={handleCompleteOnboarding} />;
  }

  return (
    <div dir={dir} className="flex-1 flex flex-col min-h-0 bg-canvas/30">
      {bootstrap.showRaqaiqNudge && (
        <RaqaiqWirdBanner onEnable={handleEnableRaqaiq} onDismiss={handleDismissRaqaiq} />
      )}

      <div className="flex-1 flex min-h-0">
        <FeedSidebar
          sources={bootstrap.sources}
          lists={bootstrap.lists}
          counts={bootstrap.counts}
          selection={selection}
          syncing={syncing}
          onSelect={setSelection}
          onRefreshScope={(scope, val) => void handleRefreshScope(scope, val)}
          onOpenSubscribe={() => setSubscribeOpen(true)}
          onOpenRules={() => setRulesOpen(true)}
          onOpenHealth={() => setHealthOpen(true)}
          onCreateList={async (name) => {
            if (!feedApi) return;
            await feedApi.createList(name);
            await refreshBootstrap();
          }}
          onDeleteList={(list) => setPendingDeleteList(list)}
          onRemoveSource={(src) => void handleRequestRemoveSource(src)}
          onEditSource={(src) => setEditingSource(src)}
          onToggleBypassExtensions={async (source) => {
            if (!feedApi) return;
            await feedApi.updateSource({
              id: source.id,
              patch: { bypassExtensions: !source.bypassExtensions },
            });
            await refreshBootstrap();
          }}
        />

        <FeedStream
          items={items}
          selectedItemId={selectedItem?.id ?? null}
          selection={selection}
          activeSourceCount={bootstrap.sources.length}
          hasAnyItemsInScope={
            selection.smartView === 'favorites'
              ? bootstrap.counts.favoritesCount > 0
              : selection.smartView === 'saved_later'
                ? bootstrap.counts.savedCount > 0
                : selection.listId
                  ? (bootstrap.lists.find((l) => l.id === selection.listId)?.itemCount ?? 0) > 0
                  : (bootstrap.counts.totalItems ?? 0) > 0
          }
          searchQuery={searchQuery}
          mediaFilter={mediaFilter}
          subjectFilter={subjectFilter}
          subjectCounts={bootstrap.counts.bySubject ?? {}}
          unsortedUnread={bootstrap.counts.unsortedUnread ?? 0}
          unreadOnly={unreadOnly}
          syncing={syncing}
          syncBanner={syncBanner}
          onSearchChange={setSearchQuery}
          onMediaFilterChange={setMediaFilter}
          onSubjectFilterChange={setSubjectFilter}
          onUnreadOnlyChange={setUnreadOnly}
          onClearFilters={() => {
            setMediaFilter('all');
            setSubjectFilter('all');
          }}
          onShowEverything={() => {
            setUnreadOnly(false);
            if (selection.smartView === 'all_unread') {
              setSelection({ smartView: 'all' });
            }
          }}
          onOpenSubscribe={() => setSubscribeOpen(true)}
          onSelectItem={(item) => void handleSelectItem(item)}
          onToggleFavorite={(item) => void handleToggleFavorite(item)}
          onToggleSavedLater={(item) => void handleToggleSavedLater(item)}
          onUpdateItemSubjects={(itemId, subjects) => void handleUpdateItemSubjects(itemId, subjects)}
          onRefreshAll={() => void handleRefreshScope('all')}
          onRetrySync={(scope, value) => void handleRefreshScope(scope, value)}
          onMarkAllRead={() => void handleMarkAllRead()}
        />

        <FeedReaderPane
          key={selectedItem?.id || (standaloneBrowserUrl ? `url:${standaloneBrowserUrl}` : 'empty')}
          item={selectedItem}
          standaloneBrowserUrl={standaloneBrowserUrl}
          onCloseStandaloneBrowser={() => setStandaloneBrowserUrl(null)}
          lists={bootstrap.lists}
          onToggleRead={handleToggleRead}
          onToggleFavorite={handleToggleFavorite}
          onToggleSavedLater={handleToggleSavedLater}
          onSetItemList={async (itemId, listId, include) => {
            if (!feedApi) return;
            await feedApi.setItemList({ itemId, listId, include });
            await refreshBootstrap();
            await loadItems();
          }}
          onPageSaved={async () => {
            await refreshBootstrap();
            await loadItems();
          }}
        />
      </div>

      {subscribeOpen && (
        <FeedSubscribeModal
          open
          directory={bootstrap.directory}
          onClose={() => setSubscribeOpen(false)}
          onSourceAdded={(added) => setSelection({ sourceId: added.id })}
          onRefreshBootstrap={async () => {
            await refreshBootstrap();
            await loadItems();
          }}
        />
      )}

      {editingSource && (
        <FeedEditSourceModal
          source={editingSource}
          onClose={() => setEditingSource(null)}
          onSaved={async (updated, shouldRefresh) => {
            if (shouldRefresh && feedApi) {
              await feedApi.refresh({ scope: 'source', value: updated.id }).catch(() => {});
            }
            await refreshBootstrap();
            await loadItems();
          }}
        />
      )}

      <FeedHealthModal
        open={healthOpen}
        sources={bootstrap.sources}
        syncing={syncing}
        onClose={() => setHealthOpen(false)}
        onRetry={(sourceId) => void handleRefreshScope('source', sourceId)}
        onEdit={(src) => {
          setHealthOpen(false);
          setEditingSource(src);
        }}
      />
      <FeedRulesModal
        open={rulesOpen}
        rules={bootstrap.rules}
        lists={bootstrap.lists}
        onClose={() => setRulesOpen(false)}
        onSaveRule={async (rule) => {
          if (!feedApi) return;
          await feedApi.saveRule(rule);
          await refreshBootstrap();
          await loadItems();
        }}
        onDeleteRule={async (id) => {
          if (!feedApi) return;
          await feedApi.deleteRule(id);
          await refreshBootstrap();
        }}
      />

      <Modal
        open={pendingRemoveSource !== null}
        onClose={() => {
          if (!confirmBusy) setPendingRemoveSource(null);
        }}
        title={
          pendingRemoveSource
            ? t('feedRemoveSourceTitle', { name: pendingRemoveSource.source.title })
            : undefined
        }
        size="sm"
      >
        {pendingRemoveSource && (
          <div data-feed-remove-source-dialog className="space-y-4 text-start text-sm leading-relaxed">
            <p className="text-text">{t('feedRemoveSourceBody')}</p>
            <p data-feed-remove-source-kept className="text-text-muted">
              {formatSourceRemovalKeptNotice(pendingRemoveSource.summary, lang, t)}
            </p>
            <div className="flex flex-wrap justify-end gap-2 pt-1">
              <Button
                variant="secondary"
                size="sm"
                data-feed-remove-source-cancel
                disabled={confirmBusy}
                onClick={() => setPendingRemoveSource(null)}
              >
                {t('cancel')}
              </Button>
              <Button
                variant="danger"
                size="sm"
                data-feed-remove-source-confirm
                loading={confirmBusy}
                onClick={() => void handleConfirmRemoveSource()}
              >
                {t('feedRemoveSourceConfirm')}
              </Button>
            </div>
          </div>
        )}
      </Modal>

      <Modal
        open={pendingDeleteList !== null}
        onClose={() => {
          if (!confirmBusy) setPendingDeleteList(null);
        }}
        title={
          pendingDeleteList
            ? t('feedDeleteListTitle', { name: pendingDeleteList.name })
            : undefined
        }
        size="sm"
      >
        {pendingDeleteList && (
          <div data-feed-delete-list-dialog className="space-y-4 text-start text-sm leading-relaxed">
            <p className="text-text-muted">
              {formatDeleteListBody(pendingDeleteList.itemCount ?? 0, lang, t)}
            </p>
            <div className="flex flex-wrap justify-end gap-2 pt-1">
              <Button
                variant="secondary"
                size="sm"
                data-feed-delete-list-cancel
                disabled={confirmBusy}
                onClick={() => setPendingDeleteList(null)}
              >
                {t('cancel')}
              </Button>
              <Button
                variant="danger"
                size="sm"
                data-feed-delete-list-confirm
                loading={confirmBusy}
                onClick={() => void handleConfirmDeleteList()}
              >
                {t('feedDeleteListConfirm')}
              </Button>
            </div>
          </div>
        )}
      </Modal>
    </div>
  );
};
