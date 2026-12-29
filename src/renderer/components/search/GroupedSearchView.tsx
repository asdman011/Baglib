'use client';

/**
 * BagLib — Grouped Global Search View (KEY-581)
 *
 * Shared between the top-bar search modal (`CommandPalette`) and the standalone
 * keep-on-top search window (`SearchMiniWidget`, `?widget=search`).
 *
 * Guarantees:
 * - Parallel per-source search; each group appears as soon as it answers.
 * - Stale-query cancellation on every keystroke with short debounce.
 * - Empty groups and failed sources render nothing (no header, no "no results" line).
 * - Top 4 results per group with count + "Show all in this source".
 * - Highlighted snippets preserving Arabic diacritics, exact-before-folded ranking.
 * - Per-result actions (Go to source, Copy text, Copy with citation, Insert into open note, Show all).
 * - Full keyboard navigation (ArrowUp/Down, Enter, Ctrl+C, Esc) and screen-reader labels.
 * - Logical CSS properties, RTL/LTR, unclipped Arabic diacritics, usable at 360px wide.
 * - Reserved footer slot (`data-global-search-footer-slot`) for KEY-582.
 */

import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  ArrowLeft,
  ArrowRight,
  BookA,
  BookMarked,
  BookOpen,
  BookOpenText,
  Check,
  Clapperboard,
  Copy,
  ExternalLink,
  Feather,
  FilePlus2,
  FileText,
  Library,
  Loader2,
  MoreHorizontal,
  Quote,
  Rss,
  ScrollText,
  Search,
  Settings,
  Terminal,
  Users,
  X,
  type LucideIcon,
} from 'lucide-react';
import {
  formatCopyWithCitation,
  GLOBAL_SEARCH_PAGE_SIZE,
  GLOBAL_SEARCH_PREVIEW_LIMIT,
  rerankExactBeforeFolded,
  highlightInlineText,
  highlightSnippetParts,
  runGlobalGroupedSearch,
  type GlobalSearchGroup,
  type GlobalSearchMainAction,
  type GlobalSearchProviders,
  type GlobalSearchResult,
  type GlobalSearchSourceId,
} from '../../../shared/global-search';
import type { KnowledgeItemDTO } from '../../../shared/types/knowledge';
import type { BookTextStatusSummary } from '../../../shared/book-text-status';
import { isSearchScopeEnabledByAddons } from '../../../shared/addons';
import { formatCountText } from '../../../shared/count-format';
import type { TranslationKey } from '../../translations';
import { useWorkspace } from '../context/WorkspaceContext';
import { useAddons } from '../features/useAddons';
import { useStudyNotes } from '../../hooks/useStudyNotes';
import { createGlobalSearchProviders } from '../../utils/global-search-providers';
import { formatLocalizedNumber } from '../library/library-filter-model';
import { cleanSearchResultBody, formatSearchResultTitle } from './search-display';
import { UnsearchedBooksNotice } from './UnsearchedBooksNotice';

export const SOURCE_META: Record<GlobalSearchSourceId, { labelKey: TranslationKey; icon: LucideIcon }> = {
  library: { labelKey: 'globalSearchGroupLibrary', icon: Library },
  insideBooks: { labelKey: 'globalSearchGroupInsideBooks', icon: BookOpen },
  quran: { labelKey: 'globalSearchGroupQuran', icon: BookMarked },
  sunnah: { labelKey: 'globalSearchGroupSunnah', icon: BookOpenText },
  poetry: { labelKey: 'globalSearchGroupPoetry', icon: Feather },
  dictionary: { labelKey: 'globalSearchGroupDictionary', icon: BookA },
  notes: { labelKey: 'globalSearchGroupNotes', icon: FileText },
  lectures: { labelKey: 'globalSearchGroupLectures', icon: Clapperboard },
  people: { labelKey: 'globalSearchGroupPeople', icon: Users },
  feed: { labelKey: 'globalSearchGroupFeed', icon: Rss },
  settings: { labelKey: 'globalSearchGroupSettings', icon: Settings },
  commands: { labelKey: 'globalSearchGroupCommands', icon: Terminal },
};

const DEBOUNCE_MS = 120;
// No padding, border or change of weight: any of them breaks the joining of Arabic letters across the mark,
// so a hit inside a word («عبد[الله]») would split the word apart (KEY-595).
const MARK_CLASS = 'rounded-sm bg-amber-400/35 text-amber-950 dark:text-amber-100 [box-decoration-break:clone]';

interface FocusState {
  source: GlobalSearchSourceId;
  query: string;
  items: GlobalSearchResult[];
  total?: number;
  hasMore: boolean;
  loading: boolean;
}

export interface GroupedSearchViewProps {
  query: string;
  onQueryChange: (next: string) => void;
  mode: 'modal' | 'window';
  inputRef?: React.RefObject<HTMLInputElement | null>;
  onExecuteAction: (action: GlobalSearchMainAction) => void;
  onClose: () => void;
  onOpenWindow?: () => void;
  hasOpenNote: boolean;
  emptyContent?: React.ReactNode;
  /** Reserved footer slot for KEY-582 ("N books were not searched because they have no text"). */
  footerSlot?: React.ReactNode;
  /** Optional online-book search action shown in the empty state when nothing matched (SEA-09). */
  onSearchOnline?: () => void;
  providersOverride?: GlobalSearchProviders;
}

function toGoAction(result: GlobalSearchResult): GlobalSearchMainAction {
  switch (result.source) {
    case 'settings':
      return {
        type: 'open-setting',
        action: String(result.actionPayload?.action || result.target.replace(/^setting:/u, '')),
      };
    case 'commands':
      return {
        type: 'run-command',
        commandId: String(result.actionPayload?.commandId || result.target.replace(/^command:/u, '')),
      };
    case 'dictionary':
      return {
        type: 'open-dictionary',
        word: String(result.actionPayload?.word || result.title),
      };
    case 'feed':
      return {
        type: 'open-feed',
        itemId: String(result.actionPayload?.itemId || result.target.replace(/^feed:/u, '')),
        url: typeof result.actionPayload?.url === 'string' ? result.actionPayload.url : undefined,
        title: result.title,
      };
    default:
      return { type: 'open-target', target: result.target, title: result.title };
  }
}

async function copyString(text: string): Promise<boolean> {
  if (!text) return false;
  try {
    if (typeof window !== 'undefined' && window.electronAPI?.searchWindow?.copyText) {
      return await window.electronAPI.searchWindow.copyText(text);
    }
  } catch {
    /* fallback below */
  }
  try {
    if (typeof navigator !== 'undefined' && navigator.clipboard?.writeText) {
      await navigator.clipboard.writeText(text);
      return true;
    }
  } catch {
    /* ignore */
  }
  return false;
}

export const GroupedSearchView: React.FC<GroupedSearchViewProps> = ({
  query,
  onQueryChange,
  mode,
  inputRef: externalInputRef,
  onExecuteAction,
  onClose,
  onOpenWindow,
  hasOpenNote,
  emptyContent,
  footerSlot,
  onSearchOnline,
  providersOverride,
}) => {
  const { books, lang, dir, t, researchEditorAvailable } = useWorkspace();
  const { enabledMap } = useAddons();
  const { notes } = useStudyNotes();
  const [highlights, setHighlights] = useState<KnowledgeItemDTO[]>([]);
  const [unsearchedSummary, setUnsearchedSummary] = useState<BookTextStatusSummary | null>(null);
  const [unsearchedExpanded, setUnsearchedExpanded] = useState(false);
  const [searchState, setSearchState] = useState<{
    query: string;
    groups: GlobalSearchGroup[];
    pending: GlobalSearchSourceId[];
  }>({ query: '', groups: [], pending: [] });
  const [expandedSources, setExpandedSources] = useState<Set<GlobalSearchSourceId>>(() => new Set());
  // "Show all" opens one source's whole result list here, in the same window (KEY-595).
  const [focus, setFocus] = useState<FocusState | null>(null);
  const focusSeqRef = useRef(0);
  const [activeIndex, setActiveIndex] = useState(0);
  const [openMenuId, setOpenMenuId] = useState<string | null>(null);
  const [feedback, setFeedback] = useState<string | null>(null);
  const internalInputRef = useRef<HTMLInputElement>(null);
  const inputRef = externalInputRef ?? internalInputRef;
  const sequenceRef = useRef(0);
  const activeRequestIdRef = useRef<string | null>(null);
  const rowRefs = useRef<Map<number, HTMLDivElement>>(new Map());
  const feedbackTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);

  // Load highlights once so "Notes and highlights" searches both notes and book highlights.
  useEffect(() => {
    if (providersOverride) return;
    let alive = true;
    void window.electronAPI?.knowledge
      ?.getAll?.()
      .then(items => {
        if (alive && Array.isArray(items)) {
          setHighlights(items.filter(item => item.knowledgeType === 'highlight' || item.knowledgeType === 'quote'));
        }
      })
      .catch(() => {});
    return () => {
      alive = false;
    };
  }, [providersOverride]);

  const providers = useMemo(
    () =>
      providersOverride ??
      createGlobalSearchProviders({
        lang,
        t,
        books,
        notes,
        highlights,
        researchEditorAvailable,
        enabledAddons: enabledMap,
      }),
    [providersOverride, lang, t, books, notes, highlights, researchEditorAvailable, enabledMap]
  );

  const showBriefFeedback = useCallback((message: string) => {
    setFeedback(message);
    if (feedbackTimerRef.current) clearTimeout(feedbackTimerRef.current);
    feedbackTimerRef.current = setTimeout(() => setFeedback(null), 1800);
  }, []);

  useEffect(() => {
    return () => {
      if (feedbackTimerRef.current) clearTimeout(feedbackTimerRef.current);
    };
  }, []);

  // Debounced parallel streaming search with strict stale-query cancellation
  useEffect(() => {
    const trimmed = query.trim();
    const prevId = activeRequestIdRef.current;
    if (prevId && typeof window !== 'undefined' && window.electronAPI?.cancelSlashSearch) {
      void window.electronAPI.cancelSlashSearch(prevId).catch(() => {});
    }

    const seq = ++sequenceRef.current;

    if (!trimmed) {
      activeRequestIdRef.current = null;
      return;
    }

    const requestId = `gsearch-${Date.now()}-${seq}`;
    activeRequestIdRef.current = requestId;
    const isStale = () => sequenceRef.current !== seq;

    const timer = setTimeout(() => {
      if (isStale()) return;
      void runGlobalGroupedSearch(trimmed, providers, {
        requestId,
        stale: isStale,
        onUpdate: (nextGroups, nextPending) => {
          if (isStale()) return;
          setSearchState({ query: trimmed, groups: nextGroups, pending: nextPending });
          setActiveIndex(prev => {
            const total = nextGroups.reduce(
              (sum, g) => sum + Math.min(g.items.length, GLOBAL_SEARCH_PREVIEW_LIMIT),
              0
            );
            return total === 0 ? 0 : Math.min(prev, total - 1);
          });
        },
        onSourceError: (source, error) => {
          console.warn(`[baglib:global-search] Source "${source}" failed:`, error);
        },
      });
    }, DEBOUNCE_MS);

    return () => {
      clearTimeout(timer);
      if (activeRequestIdRef.current === requestId) {
        activeRequestIdRef.current = null;
        if (typeof window !== 'undefined' && window.electronAPI?.cancelSlashSearch) {
          void window.electronAPI.cancelSlashSearch(requestId).catch(() => {});
        }
      }
    };
  }, [query, providers]);

  const trimmedQuery = query.trim();
  const isCurrentState = trimmedQuery.length > 0 && searchState.query === trimmedQuery;
  const groups = useMemo(() => (isCurrentState ? searchState.groups : []), [isCurrentState, searchState.groups]);
  const pendingSources = isCurrentState ? searchState.pending : [];
  const isSearching = trimmedQuery.length > 0 && (!isCurrentState || pendingSources.length > 0);

  // Close per-result action menu on outside pointerdown
  useEffect(() => {
    if (!openMenuId) return;
    const onPointerDown = (event: PointerEvent) => {
      const target = event.target as HTMLElement | null;
      if (target?.closest('[data-result-menu]')) return;
      setOpenMenuId(null);
    };
    window.addEventListener('pointerdown', onPointerDown);
    return () => window.removeEventListener('pointerdown', onPointerDown);
  }, [openMenuId]);

  const flatResults = useMemo(() => {
    const list: { group: GlobalSearchGroup; item: GlobalSearchResult; flatIndex: number }[] = [];
    let idx = 0;
    if (focus) {
      const group: GlobalSearchGroup = { source: focus.source, items: focus.items, totalCount: focus.total ?? focus.items.length };
      for (const item of focus.items) list.push({ group, item, flatIndex: idx++ });
      return list;
    }
    for (const group of groups) {
      const limit = expandedSources.has(group.source) ? group.items.length : GLOBAL_SEARCH_PREVIEW_LIMIT;
      const visible = group.items.slice(0, limit);
      for (const item of visible) {
        list.push({ group, item, flatIndex: idx++ });
      }
    }
    return list;
  }, [groups, expandedSources, focus]);

  // Keep active row scrolled into view during arrow navigation
  useEffect(() => {
    const el = rowRefs.current.get(activeIndex);
    if (el && typeof el.scrollIntoView === 'function') {
      el.scrollIntoView({ block: 'nearest' });
    }
  }, [activeIndex]);

  const handleGoToSource = useCallback(
    (result: GlobalSearchResult) => {
      setOpenMenuId(null);
      onExecuteAction(toGoAction(result));
      if (mode === 'modal') onClose();
    },
    [mode, onClose, onExecuteAction]
  );

  const handleCopyText = useCallback(
    async (result: GlobalSearchResult) => {
      setOpenMenuId(null);
      const text = cleanSearchResultBody(result, result.copyText || result.title);
      const ok = await copyString(text);
      if (ok) showBriefFeedback(t('globalSearchCopied'));
    },
    [showBriefFeedback, t]
  );

  const handleCopyWithCitation = useCallback(
    async (result: GlobalSearchResult) => {
      setOpenMenuId(null);
      const cleanedCopy = cleanSearchResultBody(result, result.copyText);
      const formatted = formatCopyWithCitation({ ...result, copyText: cleanedCopy }, lang);
      const ok = await copyString(formatted);
      if (ok) showBriefFeedback(t('globalSearchCopied'));
    },
    [lang, showBriefFeedback, t]
  );

  const handleInsertIntoNote = useCallback(
    (result: GlobalSearchResult) => {
      setOpenMenuId(null);
      const payload = result.insertText || formatCopyWithCitation(result, lang);
      if (!payload) return;
      onExecuteAction({ type: 'insert-note', text: payload });
      showBriefFeedback(t('globalSearchInsertedNote'));
    },
    [lang, onExecuteAction, showBriefFeedback, t]
  );

  const loadFocusPage = useCallback(
    async (source: GlobalSearchSourceId, text: string, offset: number) => {
      const fn = providers[source];
      if (!fn || !text) return;
      const seq = ++focusSeqRef.current;
      const requestId = `gsearch-all-${Date.now()}-${seq}`;
      const stale = () => focusSeqRef.current !== seq;
      setFocus(prev => (prev && prev.source === source ? { ...prev, loading: true } : prev));
      try {
        const output = await fn(text, { requestId, stale, limit: GLOBAL_SEARCH_PAGE_SIZE, offset });
        if (stale()) return;
        const raw = Array.isArray(output) ? output : output.items;
        const page = rerankExactBeforeFolded(raw, text);
        const hasMore = Array.isArray(output) ? false : Boolean(output.hasMore);
        const total = Array.isArray(output) ? undefined : output.totalCount;
        setFocus(prev => {
          if (!prev || prev.source !== source) return prev;
          const seen = new Set(offset > 0 ? prev.items.map(item => item.id) : []);
          const items = offset > 0 ? [...prev.items, ...page.filter(item => !seen.has(item.id))] : page;
          return { source, query: text, items, hasMore: hasMore && page.length > 0, total: offset === 0 && total && total > items.length ? total : prev.total && offset > 0 ? prev.total : undefined, loading: false };
        });
      } catch (error) {
        if (!stale()) {
          console.warn(`[baglib:global-search] Source "${source}" failed:`, error);
          setFocus(prev => (prev && prev.source === source ? { ...prev, loading: false, hasMore: false } : prev));
        }
      }
    },
    [providers]
  );

  const handleShowAll = useCallback(
    (source: GlobalSearchSourceId) => {
      setOpenMenuId(null);
      const text = query.trim();
      const first = groups.find(group => group.source === source)?.items ?? [];
      setFocus({ source, query: text, items: first, hasMore: true, loading: true });
      setActiveIndex(0);
      void loadFocusPage(source, text, 0);
      inputRef.current?.focus();
    },
    [groups, inputRef, loadFocusPage, query]
  );

  // The query changed while one source is open: search that source again.
  useEffect(() => {
    if (!focus) return;
    const text = query.trim();
    if (text && text === focus.query) return;
    const timer = setTimeout(() => {
      if (!text) {
        setFocus(null);
        return;
      }
      setFocus(prev => (prev ? { ...prev, query: text, items: [], hasMore: true, total: undefined, loading: true } : prev));
      void loadFocusPage(focus.source, text, 0);
    }, text ? DEBOUNCE_MS : 0);
    return () => clearTimeout(timer);
  }, [focus, loadFocusPage, query]);

  const closeFocus = useCallback(() => {
    focusSeqRef.current++;
    setFocus(null);
    setActiveIndex(0);
  }, []);

  const openSourcePage = useCallback(
    (source: GlobalSearchSourceId) => {
      onExecuteAction({ type: 'show-all', source, query: query.trim() });
      if (mode === 'modal') onClose();
    },
    [mode, onClose, onExecuteAction, query]
  );

  const handleKeyDown = (event: React.KeyboardEvent) => {
    if (event.key === 'Escape') {
      if (openMenuId) {
        event.preventDefault();
        event.stopPropagation();
        setOpenMenuId(null);
        return;
      }
      event.preventDefault();
      if (focus) {
        event.stopPropagation();
        closeFocus();
        return;
      }
      onClose();
      return;
    }

    if (!query.trim()) return;

    if (event.key === 'ArrowDown' || event.key === 'ArrowUp') {
      if (!flatResults.length) return;
      event.preventDefault();
      setActiveIndex(prev => {
        const delta = event.key === 'ArrowDown' ? 1 : -1;
        return (prev + delta + flatResults.length) % flatResults.length;
      });
      return;
    }

    if (event.key === 'Enter' && flatResults[activeIndex]) {
      event.preventDefault();
      handleGoToSource(flatResults[activeIndex].item);
      return;
    }

    if ((event.ctrlKey || event.metaKey) && (event.key.toLowerCase() === 'c' || event.code === 'KeyC')) {
      const target = event.target as HTMLInputElement | null;
      const hasInputSelection =
        target &&
        target.tagName === 'INPUT' &&
        typeof target.selectionStart === 'number' &&
        typeof target.selectionEnd === 'number' &&
        target.selectionStart !== target.selectionEnd;
      const hasWindowSelection = Boolean(
        typeof window !== 'undefined' &&
          typeof window.getSelection === 'function' &&
          window.getSelection()?.toString()
      );
      if (!hasInputSelection && !hasWindowSelection && flatResults[activeIndex]) {
        event.preventDefault();
        void handleCopyText(flatResults[activeIndex].item);
      }
    }
  };

  const isCompact = mode === 'window';

  // Map each result id to its flat index for rendering
  const flatIndexByKey = useMemo(() => {
    const map = new Map<string, number>();
    for (const entry of flatResults) {
      map.set(`${entry.group.source}:${entry.item.id}`, entry.flatIndex);
    }
    return map;
  }, [flatResults]);

  const renderResult = (item: GlobalSearchResult) => {
        const fIndex = flatIndexByKey.get(`${item.source}:${item.id}`) ?? -1;
      const GroupIcon = SOURCE_META[item.source].icon;
        const isSelected = fIndex === activeIndex;
        const isMenuOpen = openMenuId === item.id;
        const displayTitle = formatSearchResultTitle(item, lang);
        const displaySnippet = cleanSearchResultBody(item, item.snippet);
        const titleParts = highlightInlineText(displayTitle, trimmedQuery);
        const metaParts = item.meta ? highlightInlineText(item.meta, trimmedQuery) : [];
        const snippetParts = displaySnippet ? highlightSnippetParts(displaySnippet, trimmedQuery, 45) : [];
        const isArabicQuranSnippet = item.source === 'quran' && /[\u0600-\u06FF]/u.test(displaySnippet);
        const canInsert = hasOpenNote && item.source !== 'settings' && item.source !== 'commands';

        return (
          <div
            key={item.id}
            ref={el => {
              if (fIndex >= 0) {
                if (el) rowRefs.current.set(fIndex, el);
                else rowRefs.current.delete(fIndex);
              }
            }}
            role="option"
            aria-selected={isSelected}
            data-global-search-result={item.id}
            data-global-search-source={item.source}
            onMouseEnter={() => {
              if (fIndex >= 0) setActiveIndex(fIndex);
            }}
            className={`group/row relative rounded-xl border transition-colors ${
              isSelected
                ? 'bg-primary/10 border-primary/40 text-main'
                : 'bg-canvas/40 border-transparent hover:bg-canvas hover:border-subtle text-main'
            }`}
          >
            <div className="flex items-start gap-2 p-2.5 min-w-0">
              <button
                type="button"
                data-result-action="go"
                onClick={() => handleGoToSource(item)}
                className="flex-1 min-w-0 text-start focus-visible:outline-2 focus-visible:outline-focus rounded-lg"
              >
                <div className="flex items-baseline flex-wrap gap-x-2 gap-y-0.5 min-w-0">
                  <span
                    dir="auto"
                    data-global-search-title
                    className="font-semibold text-sm text-main leading-relaxed break-words"
                  >
                    {titleParts.map((part, idx) =>
                      part.hit ? (
                        <mark
                          key={idx}
                          className={MARK_CLASS}
                        >
                          {part.text}
                        </mark>
                      ) : (
                        <React.Fragment key={idx}>{part.text}</React.Fragment>
                      )
                    )}
                  </span>
                  {item.meta && (
                    <span
                      dir="auto"
                      data-global-search-meta
                      className="text-[11px] text-muted leading-relaxed truncate max-w-full"
                    >
                      {metaParts.map((part, idx) =>
                        part.hit ? (
                          <mark
                            key={idx}
                            className={MARK_CLASS}
                          >
                            {part.text}
                          </mark>
                        ) : (
                          <React.Fragment key={idx}>{part.text}</React.Fragment>
                        )
                      )}
                    </span>
                  )}
                </div>
                {snippetParts.length > 0 && (
                  <p
                    dir="auto"
                    data-global-search-snippet
                    className={`mt-0.5 leading-loose line-clamp-2 break-words ${
                      isArabicQuranSnippet ? 'font-reading text-sm text-main/90' : 'text-xs text-muted'
                    }`}
                  >
                    {snippetParts.map((part, idx) =>
                      part.hit ? (
                        <mark
                          key={idx}
                          className={MARK_CLASS}
                        >
                          {part.text}
                        </mark>
                      ) : (
                        <React.Fragment key={idx}>{part.text}</React.Fragment>
                      )
                    )}
                  </p>
                )}
              </button>

              {/* Tailored per-result actions: visible on hover/focus + menu for narrow widths */}
              <div className="flex items-center gap-0.5 shrink-0 pt-0.5">
                <div
                  className={`flex items-center gap-0.5 transition-opacity ${
                    isSelected || isMenuOpen
                      ? 'opacity-100'
                      : 'opacity-0 group-hover/row:opacity-100 group-focus-within/row:opacity-100'
                  }`}
                >
                  {!isCompact && (
                    <>
                      <button
                        type="button"
                        data-result-action="copy"
                        title={t('globalSearchActionCopy')}
                        aria-label={`${t('globalSearchActionCopy')}: ${item.title}`}
                        onClick={event => {
                          event.stopPropagation();
                          void handleCopyText(item);
                        }}
                        className="p-1.5 rounded-lg text-muted hover:text-main hover:bg-surface focus-visible:outline-2 focus-visible:outline-focus"
                      >
                        <Copy size={13} />
                      </button>
                      <button
                        type="button"
                        data-result-action="copy-citation"
                        title={t('globalSearchActionCopyCitation')}
                        aria-label={`${t('globalSearchActionCopyCitation')}: ${item.title}`}
                        onClick={event => {
                          event.stopPropagation();
                          void handleCopyWithCitation(item);
                        }}
                        className="p-1.5 rounded-lg text-muted hover:text-main hover:bg-surface focus-visible:outline-2 focus-visible:outline-focus"
                      >
                        <Quote size={13} />
                      </button>
                      {canInsert && (
                        <button
                          type="button"
                          data-result-action="insert-note"
                          title={t('globalSearchActionInsertNote')}
                          aria-label={`${t('globalSearchActionInsertNote')}: ${item.title}`}
                          onClick={event => {
                            event.stopPropagation();
                            handleInsertIntoNote(item);
                          }}
                          className="p-1.5 rounded-lg text-muted hover:text-main hover:bg-surface focus-visible:outline-2 focus-visible:outline-focus"
                        >
                          <FilePlus2 size={13} />
                        </button>
                      )}
                    </>
                  )}
                </div>

                <div className="relative" data-result-menu>
                  <button
                    type="button"
                    data-result-action="menu"
                    aria-haspopup="menu"
                    aria-expanded={isMenuOpen}
                    title={t('globalSearchActionMore')}
                    aria-label={`${t('globalSearchActionMore')}: ${item.title}`}
                    onClick={event => {
                      event.stopPropagation();
                      setOpenMenuId(prev => (prev === item.id ? null : item.id));
                    }}
                    className="p-1.5 rounded-lg text-muted hover:text-main hover:bg-surface focus-visible:outline-2 focus-visible:outline-focus"
                  >
                    <MoreHorizontal size={14} />
                  </button>

                  {isMenuOpen && (
                    <div
                      role="menu"
                      aria-label={t('globalSearchActionMore')}
                      className="absolute z-40 top-full mt-1 end-0 min-w-48 rounded-xl border border-subtle bg-surface p-1 shadow-xl text-xs"
                    >
                      <button
                        type="button"
                        role="menuitem"
                        data-result-menu-item="go"
                        onClick={() => handleGoToSource(item)}
                        className="w-full flex items-center gap-2 rounded-lg px-2.5 py-2 text-start text-main hover:bg-canvas"
                      >
                        <ArrowRight size={13} className="rtl:rotate-180 shrink-0 text-muted" />
                        <span>{t('globalSearchActionGo')}</span>
                      </button>
                      <button
                        type="button"
                        role="menuitem"
                        data-result-menu-item="copy"
                        onClick={() => void handleCopyText(item)}
                        className="w-full flex items-center gap-2 rounded-lg px-2.5 py-2 text-start text-main hover:bg-canvas"
                      >
                        <Copy size={13} className="shrink-0 text-muted" />
                        <span>{t('globalSearchActionCopy')}</span>
                      </button>
                      <button
                        type="button"
                        role="menuitem"
                        data-result-menu-item="copy-citation"
                        onClick={() => void handleCopyWithCitation(item)}
                        className="w-full flex items-center gap-2 rounded-lg px-2.5 py-2 text-start text-main hover:bg-canvas"
                      >
                        <Quote size={13} className="shrink-0 text-muted" />
                        <span>{t('globalSearchActionCopyCitation')}</span>
                      </button>
                      {canInsert && (
                        <button
                          type="button"
                          role="menuitem"
                          data-result-menu-item="insert-note"
                          onClick={() => handleInsertIntoNote(item)}
                          className="w-full flex items-center gap-2 rounded-lg px-2.5 py-2 text-start text-main hover:bg-canvas"
                        >
                          <FilePlus2 size={13} className="shrink-0 text-muted" />
                          <span>{t('globalSearchActionInsertNote')}</span>
                        </button>
                      )}
                      <div className="my-1 border-t border-subtle" />
                      <button
                        type="button"
                        role="menuitem"
                        data-result-menu-item="show-all"
                        onClick={() => handleShowAll(item.source)}
                        className="w-full flex items-center gap-2 rounded-lg px-2.5 py-2 text-start text-main hover:bg-canvas"
                      >
                        <GroupIcon size={13} className="shrink-0 text-muted" />
                        <span>{t('globalSearchShowAllSource')}</span>
                      </button>
                    </div>
                  )}
                </div>
              </div>
            </div>
          </div>
        );
  };

  return (
    <div
      dir={dir}
      data-global-search-view
      data-global-search-mode={mode}
      onKeyDown={handleKeyDown}
      className="flex flex-col min-h-0 flex-1 overflow-hidden"
    >
      {/* Search Input Row */}
      <div className={`focus-field-bar flex items-center gap-2 border-b border-subtle shrink-0 transition-colors ${isCompact ? 'px-2.5 py-2' : 'px-4 py-3'}`}>
        <Search size={17} aria-hidden="true" className="text-muted shrink-0" />
        <input
          ref={inputRef}
          type="text"
          role="searchbox"
          dir="auto"
          data-global-search-input
          value={query}
          aria-label={t('globalSearchTitle')}
          placeholder={t('globalSearchPlaceholder')}
          onChange={event => {
            onQueryChange(event.target.value);
            setActiveIndex(0);
            setOpenMenuId(null);
            setExpandedSources(new Set());
          }}
          className="flex-1 min-w-0 bg-transparent outline-none text-sm leading-loose text-main placeholder:text-muted font-sans"
        />
        {query && (
          <button
            type="button"
            data-global-search-clear
            aria-label={t('searchClearQuery')}
            title={t('searchClearQuery')}
            onClick={() => {
              onQueryChange('');
              inputRef.current?.focus();
            }}
            className="p-1 rounded-md text-muted hover:text-main hover:bg-canvas shrink-0 focus-visible:outline-2 focus-visible:outline-focus"
          >
            <X size={15} />
          </button>
        )}
        {mode === 'modal' && onOpenWindow && (
          <button
            type="button"
            data-global-search-popout
            aria-label={t('globalSearchWindowToggle')}
            title={t('globalSearchWindowToggle')}
            onClick={onOpenWindow}
            className="p-1.5 rounded-lg text-muted hover:text-main hover:bg-canvas shrink-0 focus-visible:outline-2 focus-visible:outline-focus"
          >
            <ExternalLink size={15} className="rtl:-scale-x-100" />
          </button>
        )}
        {mode === 'modal' && (
          <button
            type="button"
            aria-label={t('studyClose')}
            title={t('studyClose')}
            onClick={onClose}
            className="p-1 rounded-md text-muted hover:text-main hover:bg-canvas shrink-0 focus-visible:outline-2 focus-visible:outline-focus"
          >
            <X size={17} />
          </button>
        )}
      </div>

      {/* Live status bar (subtle "Searching..." or copy/insert confirmation) */}
      {(isSearching || feedback) && (
        <div
          role="status"
          aria-live="polite"
          data-global-search-status
          className="flex items-center justify-between gap-2 px-3 py-1.5 bg-canvas/60 border-b border-subtle text-xs text-muted shrink-0"
        >
          <span className="inline-flex items-center gap-1.5 min-w-0 truncate">
            {feedback ? (
              <>
                <Check size={13} aria-hidden="true" className="text-emerald-600 dark:text-emerald-400 shrink-0" />
                <span className="text-main font-medium truncate">{feedback}</span>
              </>
            ) : (
              <>
                <Loader2 size={13} aria-hidden="true" className="animate-spin text-primary-text shrink-0" />
                <span>{t('globalSearchSearching')}</span>
              </>
            )}
          </span>
        </div>
      )}

      {/* Results Body */}
      <div
        data-global-search-results
        className={`flex-1 min-h-0 overflow-y-auto overscroll-contain ${isCompact ? 'p-2 space-y-3' : 'p-3 space-y-4'}`}
      >
        {!trimmedQuery ? (
          emptyContent ?? null
        ) : focus ? (
          (() => {
            const meta = SOURCE_META[focus.source];
            const FocusIcon = meta.icon;
            const focusTitle = t(meta.labelKey);
            const count = focus.total ?? focus.items.length;
            return (
              <section role="region" aria-label={focusTitle} data-global-search-focus={focus.source} className="space-y-1">
                <header className="sticky top-0 z-10 -mx-1 flex items-center gap-2 rounded-xl bg-surface/95 px-1.5 py-1.5 backdrop-blur">
                  <button
                    type="button"
                    data-global-search-back
                    onClick={closeFocus}
                    className="inline-flex items-center gap-1 rounded-lg px-2 py-1 text-[11px] font-semibold text-primary-text hover:bg-canvas focus-visible:outline-2 focus-visible:outline-focus shrink-0"
                  >
                    <ArrowLeft size={13} aria-hidden="true" className="rtl:rotate-180" />
                    <span>{t('globalSearchBackToAll')}</span>
                  </button>
                  <div className="flex items-center gap-1.5 min-w-0 flex-1">
                    <FocusIcon size={14} aria-hidden="true" className="text-primary-text shrink-0" />
                    <h3 className="text-xs font-bold text-main truncate leading-relaxed">{focusTitle}</h3>
                    {focus.items.length > 0 && (
                      <span data-global-search-focus-count className="px-1.5 py-0.5 rounded-md bg-canvas border border-subtle text-[10px] font-mono text-muted shrink-0">
                        {focus.hasMore && !focus.total ? `${formatLocalizedNumber(count, lang)}+` : formatLocalizedNumber(count, lang)}
                      </span>
                    )}
                  </div>
                  {focus.source !== 'commands' && (
                    <button
                      type="button"
                      data-global-search-open-source={focus.source}
                      title={t('globalSearchOpenSourcePage')}
                      aria-label={`${t('globalSearchOpenSourcePage')} — ${focusTitle}`}
                      onClick={() => openSourcePage(focus.source)}
                      className="p-1.5 rounded-lg text-muted hover:text-main hover:bg-canvas shrink-0 focus-visible:outline-2 focus-visible:outline-focus"
                    >
                      <ExternalLink size={13} className="rtl:-scale-x-100" />
                    </button>
                  )}
                </header>
                <div role="listbox" aria-label={focusTitle} className="space-y-1">
                  {focus.items.map(item => renderResult(item))}
                </div>
                {focus.loading ? (
                  <p role="status" className="flex items-center justify-center gap-1.5 p-3 text-xs text-muted">
                    <Loader2 size={13} aria-hidden="true" className="animate-spin text-primary-text" />
                    <span>{t('globalSearchSearching')}</span>
                  </p>
                ) : focus.hasMore ? (
                  <button
                    type="button"
                    data-global-search-load-more
                    onClick={() => void loadFocusPage(focus.source, focus.query, focus.items.length)}
                    className="w-full rounded-xl border border-subtle bg-canvas/40 px-3 py-2 text-xs font-semibold text-primary-text hover:bg-canvas focus-visible:outline-2 focus-visible:outline-focus"
                  >
                    {t('globalSearchLoadMore')}
                  </button>
                ) : focus.items.length === 0 ? (
                  <p role="status" className="text-center p-6 text-muted text-sm leading-relaxed">
                    {t('globalSearchSourceEmpty', { source: focusTitle })}
                  </p>
                ) : null}
              </section>
            );
          })()
        ) : groups.length > 0 ? (
          groups.map(group => {
            const meta = SOURCE_META[group.source];
            const GroupIcon = meta.icon;
            const groupTitle = t(meta.labelKey);
            const isExpanded = expandedSources.has(group.source);
            const shownItems = isExpanded ? group.items : group.items.slice(0, GLOBAL_SEARCH_PREVIEW_LIMIT);
            const remaining = Math.max(0, group.totalCount - shownItems.length);
            const showCount = remaining > 0 || Boolean(group.hasMore);

            return (
              <section
                key={group.source}
                role="region"
                aria-label={groupTitle}
                data-global-search-group={group.source}
                className="space-y-1"
              >
                <header className="flex items-center justify-between gap-2 px-1.5 py-1">
                  <div className="flex items-center gap-1.5 min-w-0">
                    <GroupIcon size={14} aria-hidden="true" className="text-primary-text shrink-0" />
                    <h3 className="text-xs font-bold text-muted truncate leading-relaxed">{groupTitle}</h3>
                    {showCount && (
                      <span
                        data-global-search-group-count={group.source}
                        className="px-1.5 py-0.5 rounded-md bg-canvas border border-subtle text-[10px] font-mono text-muted shrink-0"
                      >
                        {group.hasMore ? `${formatLocalizedNumber(group.totalCount, lang)}+` : formatLocalizedNumber(group.totalCount, lang)}
                      </span>
                    )}
                  </div>
                  <button
                    type="button"
                    data-global-search-show-all={group.source}
                    aria-label={`${t('globalSearchShowAllSource')} — ${groupTitle}`}
                    onClick={() => handleShowAll(group.source)}
                    className="inline-flex items-center gap-1 text-[11px] font-semibold text-primary-text hover:underline shrink-0 px-1.5 py-0.5 rounded focus-visible:outline-2 focus-visible:outline-focus"
                  >
                    <span>
                      {remaining > 0
                        ? t('globalSearchMoreCount', { count: formatLocalizedNumber(group.totalCount, lang) })
                        : t('globalSearchShowAll')}
                    </span>
                    <ArrowRight size={12} aria-hidden="true" className="rtl:rotate-180" />
                  </button>
                </header>

                <div role="listbox" aria-label={groupTitle} className="space-y-1">
                  {shownItems.map(item => renderResult(item))}
                </div>
              </section>
            );
          })
        ) : !isSearching ? (
          (() => {
            const unsearchedCount = unsearchedSummary?.unsearchedCount ?? 0;
            const lookedInAll =
              isSearchScopeEnabledByAddons('quran', enabledMap) &&
              isSearchScopeEnabledByAddons('sunnah', enabledMap);
            const lookedInText = t(lookedInAll ? 'globalSearchLookedInAll' : 'globalSearchLookedInActive');
            const unsearchedNote =
              unsearchedCount > 0
                ? formatCountText(
                    unsearchedCount,
                    lang,
                    {
                      ar: {
                        zero: t('globalSearchEmptyUnsearchedOther'),
                        one: t('globalSearchEmptyUnsearchedOne'),
                        two: t('globalSearchEmptyUnsearchedTwo'),
                        few: t('globalSearchEmptyUnsearchedFew'),
                        many: t('globalSearchEmptyUnsearchedMany'),
                        other: t('globalSearchEmptyUnsearchedOther'),
                      },
                      en: {
                        one: t('globalSearchEmptyUnsearchedOne'),
                        other: t('globalSearchEmptyUnsearchedOther'),
                      },
                    },
                    { localizeDigits: true }
                  )
                : '';
            const showUnsearchedLabel =
              unsearchedCount > 0
                ? formatCountText(
                    unsearchedCount,
                    lang,
                    {
                      ar: {
                        zero: t('globalSearchShowUnsearchedOther'),
                        one: t('globalSearchShowUnsearchedOne'),
                        two: t('globalSearchShowUnsearchedTwo'),
                        few: t('globalSearchShowUnsearchedOther'),
                        many: t('globalSearchShowUnsearchedOther'),
                        other: t('globalSearchShowUnsearchedOther'),
                      },
                      en: {
                        one: t('globalSearchShowUnsearchedOne'),
                        other: t('globalSearchShowUnsearchedOther'),
                      },
                    },
                    { localizeDigits: true }
                  )
                : '';
            return (
              <div
                data-global-search-empty
                role="status"
                className="flex flex-col items-center justify-center gap-3 px-6 py-8 text-center"
              >
                <div className="flex size-11 items-center justify-center rounded-2xl bg-primary/10 text-primary-text">
                  <Search size={20} aria-hidden="true" />
                </div>
                <div className="space-y-1.5 max-w-md">
                  <h3 dir="auto" className="text-sm font-bold text-main leading-snug">
                    {t('globalSearchNothingFoundTitle', { query: trimmedQuery })}
                  </h3>
                  <p className="text-xs text-muted leading-relaxed">
                    {unsearchedNote ? `${lookedInText} ${unsearchedNote}` : lookedInText}
                  </p>
                </div>
                {(unsearchedCount > 0 || onSearchOnline) && (
                  <div className="flex flex-wrap items-center justify-center gap-3 pt-1">
                    {unsearchedCount > 0 && (
                      <button
                        type="button"
                        data-global-search-empty-show-unsearched
                        onClick={() => setUnsearchedExpanded(prev => !prev)}
                        className="rounded-xl border border-subtle bg-surface px-3.5 py-2 text-xs font-semibold text-main hover:bg-canvas focus-visible:outline-2 focus-visible:outline-focus"
                      >
                        {showUnsearchedLabel}
                      </button>
                    )}
                    {onSearchOnline && (
                      <button
                        type="button"
                        data-global-search-empty-online
                        onClick={onSearchOnline}
                        className="rounded-xl px-2 py-2 text-xs font-semibold text-primary-text hover:underline focus-visible:outline-2 focus-visible:outline-focus"
                      >
                        {t('globalSearchLookOnline')}
                      </button>
                    )}
                  </div>
                )}
              </div>
            );
          })()
        ) : null}
      </div>

      {/* KEY-582 footer slot ("N books were not searched") + optional caller footer + keyboard hint */}
      <footer
        data-global-search-footer
        className="shrink-0 border-t border-subtle bg-canvas/40 px-3 py-2 text-[11px] text-muted space-y-1.5"
      >
        <div data-global-search-footer-slot className="space-y-1.5">
          <UnsearchedBooksNotice
            active={isCurrentState && typeof providers.insideBooks === 'function'}
            compact={isCompact}
            expanded={unsearchedExpanded}
            onExpandedChange={setUnsearchedExpanded}
            onSummaryChange={setUnsearchedSummary}
            saidAbove={Boolean(trimmedQuery) && !isSearching && !focus && groups.length === 0}
            onRunOcr={book => {
              onExecuteAction({ type: 'open-book-ocr', workId: book.workId, title: book.title });
              if (mode === 'modal') onClose();
            }}
            onOpenBook={book => {
              onExecuteAction({ type: 'open-target', target: `book:${book.workId}`, title: book.title });
              if (mode === 'modal') onClose();
            }}
          />
          {!(trimmedQuery && !isSearching && !focus && groups.length === 0 && onSearchOnline) && footerSlot}
        </div>
        <p className="truncate leading-relaxed" dir="auto">
          {t('globalSearchKeyboardHint')}
        </p>
      </footer>
    </div>
  );
};
