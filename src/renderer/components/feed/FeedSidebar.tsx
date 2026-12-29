'use client';

import React, { useState } from 'react';
import {
  AlertTriangle,
  Bookmark,
  ChevronDown,
  ChevronLeft,
  ChevronRight,
  FolderOpen,
  Heart,
  Inbox,
  Layers,
  ListChecks,
  MoreHorizontal,
  Pencil,
  Plus,
  Puzzle,
  RefreshCw,
  ShieldOff,
  Sliders,
  Sparkles,
  Star,
  Trash2,
} from 'lucide-react';
import type {
  FeedCountsSnapshot,
  FeedDomainPillar,
  FeedList,
  FeedQueryFilter,
  FeedSource,
} from '../../../shared/feed';
import { useThemeLanguage } from '../context/WorkspaceContext';
import { Menu, type MenuItemProps } from '../ui/Menu';
import { formatLibraryNumber } from '../../utils/book-count';
import { describeFeedSourceProblem } from './feed-ui-helpers';

export interface FeedSelectionScope {
  smartView?: FeedQueryFilter['smartView'];
  pillar?: FeedDomainPillar;
  sourceId?: string;
  listId?: string;
}

interface FeedSidebarProps {
  sources: FeedSource[];
  lists: FeedList[];
  counts: FeedCountsSnapshot;
  selection: FeedSelectionScope;
  syncing: boolean;
  onSelect: (next: FeedSelectionScope) => void;
  onRefreshScope: (scope: 'all' | 'pillar' | 'source', value?: string) => void;
  onOpenSubscribe: () => void;
  onOpenRules: () => void;
  onOpenHealth?: () => void;
  onCreateList: (name: string) => Promise<void>;
  onDeleteList: (list: FeedList) => void;
  onRemoveSource: (source: FeedSource) => void;
  onEditSource?: (source: FeedSource) => void;
  onToggleBypassExtensions?: (source: FeedSource) => Promise<void>;
}

export const FeedSidebar: React.FC<FeedSidebarProps> = ({
  sources,
  lists,
  counts,
  selection,
  syncing,
  onSelect,
  onRefreshScope,
  onOpenSubscribe,
  onOpenRules,
  onOpenHealth,
  onCreateList,
  onDeleteList,
  onRemoveSource,
  onEditSource,
  onToggleBypassExtensions,
}) => {
  const { t, lang, dir } = useThemeLanguage();
  const [openPillars, setOpenPillars] = useState<Record<FeedDomainPillar, boolean>>({
    akhirah: true,
    dunya: true,
    raqaiq: true,
  });
  const [newListName, setNewListName] = useState('');
  const problemCount = sources.filter((s) => s.healthStatus !== 'ok' && !s.isDismissed).length;

  const togglePillar = (pillar: FeedDomainPillar) => {
    setOpenPillars((prev) => ({ ...prev, [pillar]: !prev[pillar] }));
  };

  const renderChevron = (expanded: boolean) => {
    if (expanded) return <ChevronDown className="w-3.5 h-3.5 shrink-0 text-text-muted" />;
    return dir === 'rtl' ? (
      <ChevronLeft className="w-3.5 h-3.5 shrink-0 text-text-muted" />
    ) : (
      <ChevronRight className="w-3.5 h-3.5 shrink-0 text-text-muted" />
    );
  };

  const handleCreateList = async (e: React.FormEvent) => {
    e.preventDefault();
    const trimmed = newListName.trim();
    if (!trimmed) return;
    await onCreateList(trimmed);
    setNewListName('');
  };

  const pillars: { key: FeedDomainPillar; label: string }[] = [
    { key: 'akhirah', label: t('feedPillarAkhirah') },
    { key: 'dunya', label: t('feedPillarDunya') },
    { key: 'raqaiq', label: t('feedPillarRaqaiq') },
  ];

  const smartItems: {
    key: NonNullable<FeedQueryFilter['smartView']>;
    label: string;
    icon: React.ReactNode;
    badge?: number;
  }[] = [
    { key: 'all_unread', label: t('feedSmartAllUnread'), icon: <Inbox className="w-4 h-4 shrink-0" />, badge: counts.totalUnread },
    { key: 'all', label: t('feedSmartAll'), icon: <Layers className="w-4 h-4 shrink-0" /> },
    { key: 'raqaiq', label: t('feedSmartRaqaiq'), icon: <Sparkles className="w-4 h-4 shrink-0 text-amber-500" />, badge: counts.raqaiqUnread },
    { key: 'saved_later', label: t('feedSmartSavedLater'), icon: <Bookmark className="w-4 h-4 shrink-0" />, badge: counts.savedCount },
    { key: 'favorites', label: t('feedSmartFavorites'), icon: <Star className="w-4 h-4 shrink-0" />, badge: counts.favoritesCount },
  ];

  return (
    <aside
      data-feed-sidebar-pane
      className="w-64 shrink-0 border-ie border-border hover:border-primary/40 bg-surface/70 flex flex-col min-h-0 transition-colors"
    >
      <div className="p-3 border-b border-border flex items-center justify-between gap-2">
        <h1
          data-feed-sidebar-title
          title={t('feedSubtitle')}
          className="font-display text-lg font-semibold leading-tight text-text whitespace-nowrap shrink-0"
        >
          {t('navFeed')}
        </h1>
        <div className="flex items-center gap-1 shrink-0">
          {onOpenHealth && problemCount > 0 && (
            <button
              type="button"
              data-feed-health-open
              onClick={onOpenHealth}
              title={t('feedHealthOpenBtn', { count: formatLibraryNumber(problemCount, lang) })}
              aria-label={t('feedHealthOpenBtn', { count: formatLibraryNumber(problemCount, lang) })}
              className="inline-flex items-center gap-0.5 rounded-lg p-1.5 text-warning hover:bg-surface-raised cursor-pointer shrink-0 tabular-nums"
            >
              <AlertTriangle className="w-4 h-4 shrink-0" />
              <span className="text-[11px] font-bold">{formatLibraryNumber(problemCount, lang)}</span>
            </button>
          )}
          <button
            type="button"
            data-feed-rules-open
            onClick={onOpenRules}
            title={t('feedRulesBtn')}
            aria-label={t('feedRulesBtn')}
            className="rounded-lg p-1.5 text-text-muted hover:bg-surface-raised hover:text-text cursor-pointer shrink-0"
          >
            <Sliders className="w-4 h-4" />
          </button>
          <button
            type="button"
            data-screen-new
            onClick={onOpenSubscribe}
            data-feed-add-source
            title={t('feedAddSource')}
            aria-label={t('feedAddSource')}
            className="inline-flex size-8 items-center justify-center rounded-lg bg-primary text-primary-contrast hover:opacity-95 cursor-pointer shrink-0"
          >
            <Plus className="w-4 h-4" aria-hidden="true" />
          </button>
        </div>
      </div>

      <div className="flex-1 overflow-y-auto p-2.5 space-y-4">
        {/* Smart Views */}
        <div className="space-y-1">
          {smartItems.map((item) => {
            const active = selection.smartView === item.key && !selection.sourceId && !selection.listId && !selection.pillar;
            return (
              <button
                key={item.key}
                type="button"
                onClick={() => onSelect({ smartView: item.key })}
                className={`w-full flex items-center justify-between gap-2 rounded-xl px-2.5 py-1.5 text-xs font-semibold transition-colors cursor-pointer text-start ${
                  active ? 'bg-primary/15 text-primary-text' : 'text-text hover:bg-surface-raised'
                }`}
              >
                <span className="flex items-center gap-2 min-w-0 truncate">
                  {item.icon}
                  <span className="truncate">{item.label}</span>
                </span>
                {typeof item.badge === 'number' && item.badge > 0 && (
                  <span className="rounded-full bg-surface-raised px-2 py-0.5 text-[11px] font-bold text-text-muted shrink-0 tabular-nums">
                    {formatLibraryNumber(item.badge, lang)}
                  </span>
                )}
              </button>
            );
          })}
        </div>

        {/* Pillars & Sources Tree */}
        <div className="space-y-2">
          <div className="px-2 text-[11px] font-bold uppercase tracking-wider text-text-muted text-start">
            {t('feedSourcesSection')}
          </div>
          {pillars.map((pillar) => {
            const pillarSources = sources.filter((s) => s.domainPillar === pillar.key);
            if (pillarSources.length === 0 && pillar.key === 'raqaiq') return null;
            const unread = counts.byPillar[pillar.key] || 0;
            const expanded = openPillars[pillar.key];
            const activePillar = selection.pillar === pillar.key && !selection.sourceId;

            return (
              <div key={pillar.key} className="space-y-0.5">
                <div className="flex items-center gap-1">
                  <button
                    type="button"
                    aria-label={pillar.label}
                    onClick={() => togglePillar(pillar.key)}
                    className="rounded-md p-1 hover:bg-surface-raised cursor-pointer"
                  >
                    {renderChevron(expanded)}
                  </button>
                  <button
                    type="button"
                    onClick={() => onSelect({ pillar: pillar.key })}
                    className={`flex-1 flex items-center justify-between gap-2 rounded-lg px-2 py-1 text-xs font-bold truncate cursor-pointer text-start ${
                      activePillar ? 'bg-primary/15 text-primary-text' : 'text-text hover:bg-surface-raised'
                    }`}
                  >
                    <span className="truncate flex items-center gap-1.5">
                      {pillar.key === 'raqaiq' && <Heart className="w-3.5 h-3.5 text-amber-500 shrink-0" />}
                      <span className="truncate">{pillar.label}</span>
                    </span>
                    {unread > 0 && (
                      <span className="text-[11px] text-text-muted font-bold shrink-0 tabular-nums">{formatLibraryNumber(unread, lang)}</span>
                    )}
                  </button>
                  <button
                    type="button"
                    disabled={syncing}
                    title={t('feedRefreshPillar')}
                    aria-label={t('feedRefreshPillar')}
                    onClick={() => onRefreshScope('pillar', pillar.key)}
                    className="rounded-md p-1 text-text-muted hover:bg-surface-raised hover:text-text cursor-pointer disabled:opacity-40"
                  >
                    <RefreshCw className={`w-3 h-3 ${syncing ? 'animate-spin' : ''}`} />
                  </button>
                </div>

                {expanded && (
                  <div className="ps-5 space-y-0.5">
                    {pillarSources.map((src) => {
                      const srcUnread = counts.bySource[src.id] ?? src.unreadCount ?? 0;
                      const active = selection.sourceId === src.id;
                      const hasHealthIssue = src.healthStatus !== 'ok';
                      const healthLabel =
                        src.healthStatus === 'error'
                          ? t('feedHealthError')
                          : src.healthStatus === 'warning'
                            ? t('feedHealthWarning')
                            : src.title;
                      return (
                        <div
                          key={src.id}
                          className={`group flex items-center justify-between gap-1 rounded-lg px-2 py-1 text-xs ${
                            active ? 'bg-primary/15 text-primary-text font-semibold' : 'text-text-muted hover:bg-surface-raised hover:text-text'
                          }`}
                        >
                          <button
                            type="button"
                            onClick={() => onSelect({ sourceId: src.id })}
                            className="flex-1 flex items-center gap-1.5 min-w-0 text-start cursor-pointer"
                            title={hasHealthIssue ? describeFeedSourceProblem(src, t).reason : src.title}
                          >
                            {hasHealthIssue && (
                              <AlertTriangle
                                aria-label={healthLabel}
                                className={`w-3 h-3 shrink-0 ${
                                  src.healthStatus === 'error' ? 'text-danger' : 'text-warning'
                                }`}
                              />
                            )}
                            <span className="truncate">{src.title}</span>
                          </button>

                          <div className="flex items-center gap-1 shrink-0">
                            {srcUnread > 0 && (
                              <span className="text-[11px] font-bold tabular-nums">{formatLibraryNumber(srcUnread, lang)}</span>
                            )}
                            {src.bypassExtensions && (
                              <span
                                title={t('feedBypassExtensionsActive')}
                                aria-label={t('feedBypassExtensionsActive')}
                                className="text-amber-500 p-0.5"
                              >
                                <ShieldOff className="w-3 h-3" />
                              </span>
                            )}
                            <Menu
                              portal
                              align="end"
                              items={(() => {
                                const menuItems: MenuItemProps[] = [
                                  {
                                    id: 'refresh',
                                    label: t('feedRefreshSource'),
                                    icon: <RefreshCw className="w-3.5 h-3.5" />,
                                    disabled: syncing,
                                    onClick: () => onRefreshScope('source', src.id),
                                  },
                                ];
                                if (onEditSource) {
                                  menuItems.push({
                                    id: 'edit',
                                    label: t('feedEditSource'),
                                    icon: <Pencil className="w-3.5 h-3.5" />,
                                    onClick: () => onEditSource(src),
                                  });
                                }
                                if (onToggleBypassExtensions) {
                                  menuItems.push({
                                    id: 'extensions',
                                    label: src.bypassExtensions
                                      ? t('feedExtensionsMenuOff')
                                      : t('feedExtensionsMenuOn'),
                                    icon: src.bypassExtensions ? (
                                      <ShieldOff className="w-3.5 h-3.5 text-amber-500" />
                                    ) : (
                                      <Puzzle className="w-3.5 h-3.5" />
                                    ),
                                    onClick: () => void onToggleBypassExtensions(src),
                                  });
                                }
                                menuItems.push({
                                  id: 'remove',
                                  label: t('feedRemoveSourceMenu'),
                                  icon: <Trash2 className="w-3.5 h-3.5" />,
                                  danger: true,
                                  separator: true,
                                  onClick: () => onRemoveSource(src),
                                });
                                return menuItems;
                              })()}
                              trigger={(triggerProps) => (
                                <button
                                  ref={triggerProps.ref}
                                  type="button"
                                  data-feed-source-menu={src.id}
                                  aria-haspopup={triggerProps['aria-haspopup']}
                                  aria-expanded={triggerProps['aria-expanded']}
                                  title={t('feedSourceActionsMenu')}
                                  aria-label={t('feedSourceActionsMenu')}
                                  onClick={(e) => {
                                    e.stopPropagation();
                                    triggerProps.onClick();
                                  }}
                                  className={`rounded p-0.5 hover:bg-surface hover:text-text cursor-pointer transition-opacity ${
                                    triggerProps['aria-expanded']
                                      ? 'opacity-100 bg-surface text-text'
                                      : 'opacity-0 group-hover:opacity-100 focus:opacity-100'
                                  }`}
                                >
                                  <MoreHorizontal className="w-3.5 h-3.5" />
                                </button>
                              )}
                            />
                          </div>
                        </div>
                      );
                    })}
                  </div>
                )}
              </div>
            );
          })}
        </div>

        {/* Custom Lists */}
        <div className="space-y-1.5 pt-1 border-t border-border">
          <div className="px-2 flex items-center gap-1.5 text-[11px] font-bold uppercase tracking-wider text-text-muted">
            <ListChecks className="w-3.5 h-3.5" />
            <span>{t('feedListsSection')}</span>
          </div>

          <div className="space-y-0.5">
            {lists.map((list) => {
              const active = selection.listId === list.id;
              return (
                <div
                  key={list.id}
                  className={`group flex items-center justify-between gap-1 rounded-lg px-2.5 py-1 text-xs ${
                    active ? 'bg-primary/15 text-primary-text font-semibold' : 'text-text hover:bg-surface-raised'
                  }`}
                >
                  <button
                    type="button"
                    onClick={() => onSelect({ listId: list.id })}
                    className="flex-1 flex items-center gap-2 min-w-0 text-start cursor-pointer"
                  >
                    <FolderOpen className="w-3.5 h-3.5 shrink-0 text-text-muted" />
                    <span className="truncate">{list.name}</span>
                  </button>
                  <div className="flex items-center gap-1 shrink-0">
                    {typeof list.itemCount === 'number' && list.itemCount > 0 && (
                      <span className="text-[11px] text-text-muted tabular-nums">{formatLibraryNumber(list.itemCount, lang)}</span>
                    )}
                    <button
                      type="button"
                      data-feed-delete-list={list.id}
                      title={t('feedDeleteListAria', { name: list.name })}
                      aria-label={t('feedDeleteListAria', { name: list.name })}
                      onClick={() => onDeleteList(list)}
                      className="opacity-0 group-hover:opacity-100 focus:opacity-100 rounded p-0.5 text-text-muted hover:text-danger cursor-pointer"
                    >
                      <Trash2 className="w-3 h-3" />
                    </button>
                  </div>
                </div>
              );
            })}
          </div>

          <form onSubmit={(e) => void handleCreateList(e)} className="flex items-center gap-1 pt-1">
            <input
              type="text"
              value={newListName}
              onChange={(e) => setNewListName(e.target.value)}
              placeholder={t('feedNewListPlaceholder')}
              className="flex-1 min-w-0 rounded-lg border border-border bg-canvas px-2 py-1 text-xs text-text focus:outline-none focus:border-primary"
            />
            <button
              type="submit"
              className="rounded-lg border border-border bg-surface-raised px-2 py-1 text-xs font-bold text-text hover:border-primary cursor-pointer"
            >
              {t('feedCreateList')}
            </button>
          </form>
        </div>
      </div>
    </aside>
  );
};
