'use client';
import { Layer } from '../ui/Layer';
import { SearchIndexBar } from './SearchIndexBar';
import { useToast } from '../ui/Toast';
import { Modal } from '../ui/Modal';
import { Button, Skeleton } from '../ui';


import React, { useState, useEffect, useRef, useCallback, useMemo } from 'react';
import { createPortal } from 'react-dom';
import {
  Search,
  X,
  SlidersHorizontal,
  BookmarkCheck,
  Globe,
  Archive,
  BookOpen,
  Feather, Unlock,
  Loader2,
  AlertCircle,
  Download,
  Filter,
  FileText,
} from 'lucide-react';
import {
  UnifiedSearchResult,
  SearchProviderId,
  SearchScope,
  SearchProviderInfo,
  SearchProgressUpdate,
} from '../../../shared/types/search';
import type { BookItem } from '../../../shared/types/work';
import type { CategoryNode } from '../../../shared/types/category';
import type { LibraryFtsResult } from '../../../shared/types/full-text-search';
import type { TranslationKey } from '../../translations';
import { useWorkspace } from '../context/WorkspaceContext';
import { SearchResultCard } from './SearchResultCard';
import { PhraseSearch } from './PhraseSearch';
import { StudySourcesSearch } from './StudySourcesSearch';
import { ContextMenu } from '../ui/ContextMenu';
import { useOpenStudyLink } from '../../utils/use-study-link';
import { GLOBAL_SEARCH_HUB_OPEN_EVENT } from './GlobalSearchActionBridge';

const LazyBookDetailModal = React.lazy(() =>
  import('../library/BookDetailModal').then((m) => ({ default: m.BookDetailModal }))
);

const PROVIDER_LABEL_KEYS: Record<SearchProviderId, TranslationKey> = {
  local: 'providerLocal',
  openlibrary: 'providerOpenLibrary',
  googlebooks: 'providerGoogleBooks',
  internetarchive: 'providerInternetArchive',
  gutenberg: 'providerGutenberg',
  unpaywall: 'providerUnpaywall',
};

export interface SearchProviderOutcome {
  askedCount: number;
  answeredCount: number;
  failedIds: SearchProviderId[];
  allFailed: boolean;
  someFailed: boolean;
  showNoResults: boolean;
}

/**
 * Summarizes per-provider search results (KEY-937):
 * - `allFailed`: every asked source failed (or the request failed outright) -> show offline/unreachable message + Try again.
 * - `someFailed`: some sources failed while at least one answered -> show one-line notice naming failed sources.
 * - `showNoResults`: only true when at least one asked source actually answered.
 */
export function summarizeProviderStatuses(
  providerStatuses: Readonly<Record<string, { status: string; count: number }>>,
  requestFailed = false
): SearchProviderOutcome {
  const entries = Object.entries(providerStatuses);
  const failedIds = entries
    .filter(([, info]) => info.status === 'failed')
    .map(([id]) => id as SearchProviderId);
  const answeredCount = entries.filter(([, info]) => info.status === 'completed').length;
  const allFailed = requestFailed || (entries.length > 0 && answeredCount === 0 && failedIds.length > 0);
  const someFailed = !allFailed && failedIds.length > 0;
  const showNoResults = !allFailed && answeredCount > 0;
  return {
    askedCount: entries.length,
    answeredCount,
    failedIds,
    allFailed,
    someFailed,
    showNoResults,
  };
}

function flattenCategories(nodes: CategoryNode[]): { id: string; nameAr: string; nameEn: string }[] {
  const flat: { id: string; nameAr: string; nameEn: string }[] = [];
  const walk = (list: CategoryNode[]) => {
    for (const node of list) {
      flat.push({ id: node.id, nameAr: node.nameAr, nameEn: node.nameEn });
      if (node.children?.length) walk(node.children);
    }
  };
  walk(nodes);
  return flat;
}

export const SearchHubModal: React.FC<{ initialSearch?: { query: string; scope: SearchScope } | null }> = ({ initialSearch = null }) => {
  const {
    isSearchHubOpen,
    setSearchHubOpen,
    refreshBooks,
    addBook,
    updateBook,
    deleteBook,
    categoryTree,
    setViewMode,
    books,
    openBookForReading,
    setReadingPage,
    dir,
    lang,
    t,
  } = useWorkspace();
  const { linkHandlers, linkMenuItems } = useOpenStudyLink();
  const allCategories = useMemo(() => flattenCategories(categoryTree || []), [categoryTree]);
  const [detailBook, setDetailBook] = useState<BookItem | null>(null);
  const [detailBookIsNew, setDetailBookIsNew] = useState(false);

  const [query, setQuery] = useState(initialSearch?.query ?? '');
  const [scope, setScope] = useState<SearchScope>(initialSearch?.scope ?? 'all');
  const pendingHubSearchRef = useRef<{ query: string; scope: SearchScope } | null>(initialSearch);
  useEffect(() => {
    const search = (event: Event) => {
      setQuery((event as CustomEvent<string>).detail);
      setScope('local');
      setSearchHubOpen(true);
    };
    const openWith = (event: Event) => {
      const detail = (event as CustomEvent<{ query?: string; scope?: SearchScope }>).detail;
      const nextQuery = detail?.query ?? '';
      const nextScope = detail?.scope ?? 'all';
      pendingHubSearchRef.current = { query: nextQuery, scope: nextScope };
      setQuery(nextQuery);
      setScope(nextScope);
      setSearchHubOpen(true);
    };
    window.addEventListener('baglib:search-selection', search);
    window.addEventListener(GLOBAL_SEARCH_HUB_OPEN_EVENT, openWith);
    return () => {
      window.removeEventListener('baglib:search-selection', search);
      window.removeEventListener(GLOBAL_SEARCH_HUB_OPEN_EVENT, openWith);
    };
  }, [setSearchHubOpen]);
  const [ftsResults, setFtsResults] = useState<LibraryFtsResult[]>([]);
  const [selectedProviders, setSelectedProviders] = useState<SearchProviderId[]>([
    'local',
    'openlibrary',
    'googlebooks',
    'internetarchive',
    'gutenberg',
    'unpaywall',
  ]);
  const [providersInfo, setProvidersInfo] = useState<SearchProviderInfo[]>([]);

  const [isSearching, setIsSearching] = useState(false);
  const [previousOpen, setPreviousOpen] = useState(isSearchHubOpen);
  if (previousOpen !== isSearchHubOpen) {
    setPreviousOpen(isSearchHubOpen);
    if (!isSearchHubOpen) setIsSearching(false);
  }
  const [results, setResults] = useState<UnifiedSearchResult[]>([]);
  const [searchTimeMs, setSearchTimeMs] = useState<number | null>(null);
  const [providerStatuses, setProviderStatuses] = useState<
    Record<string, { status: string; count: number }>
  >({});
  const [requestFailed, setRequestFailed] = useState(false);

  // Result filter (all, only in-library, only downloadable)
  const [filterMode, setFilterMode] = useState<'all' | 'in_library' | 'downloadable'>('all');
  const { showToast: notify } = useToast();

  const activeSearchIdRef = useRef<string | null>(null);
  const debounceTimerRef = useRef<NodeJS.Timeout | null>(null);
  const inputRef = useRef<HTMLInputElement>(null);
  const searchSequenceRef = useRef(0);
  const invalidateSearch = useCallback(() => {
    if (debounceTimerRef.current) clearTimeout(debounceTimerRef.current);
    debounceTimerRef.current = null;
    const previous = activeSearchIdRef.current;
    activeSearchIdRef.current = null;
    if (previous && window.electronAPI?.search?.cancel) {
      void Promise.resolve(window.electronAPI.search.cancel(previous)).catch(console.warn);
    }
  }, []);

  useEffect(() => {
    if (!isSearchHubOpen) invalidateSearch();
    return invalidateSearch;
  }, [isSearchHubOpen, invalidateSearch]);

  const showToast = (message: string) => notify({ message });

  // Load available providers info on mount
  useEffect(() => {
    if (typeof window !== 'undefined' && window.electronAPI?.search?.getProviders) {
      window.electronAPI.search.getProviders().then((list) => {
        if (Array.isArray(list)) {
          setProvidersInfo(list);
        }
      });
    }
  }, []);

  // Listen for streaming progress updates
  useEffect(() => {
    if (typeof window === 'undefined' || !window.electronAPI?.search?.onProgress) return;

    const cleanup = window.electronAPI.search.onProgress((update: SearchProgressUpdate) => {
      if (update.searchId !== activeSearchIdRef.current) return;

      setProviderStatuses((prev) => ({
        ...prev,
        [update.providerId]: {
          status: update.status,
          count: update.resultCount,
        },
      }));

      // If provider completed with partial results, merge them progressively
      if (update.results && update.results.length > 0) {
        setResults((prev) => {
          const map = new Map<string, UnifiedSearchResult>();
          for (const item of prev) map.set(item.id, item);
          for (const item of update.results!) map.set(item.id, item);
          return Array.from(map.values());
        });
      }
    });

    return () => {
      if (cleanup) cleanup();
    };
  }, []);

  const dialogRef = React.useRef<HTMLDivElement>(null);

  // Execute search function
  const executeSearch = useCallback(
    async (searchTerm: string, targetScope: SearchScope, providers: SearchProviderId[]) => {
      const trimmed = searchTerm.trim();
      invalidateSearch();
      if (!trimmed || targetScope === 'sources' || targetScope === 'phrase') {
        setResults([]);
        setFtsResults([]);
        setIsSearching(false);
        setSearchTimeMs(null);
        setProviderStatuses({});
        setRequestFailed(false);
        return;
      }

      const searchId = `search-${Date.now()}-${++searchSequenceRef.current}`;
      activeSearchIdRef.current = searchId;

      setIsSearching(true);
      setProviderStatuses({});
      setRequestFailed(false);
      const startTime = Date.now();

      // SQLite FTS5 Full-Text Search Branch (KEY-140)
      if (targetScope === 'fulltext') {
        const windowAPI = typeof window !== 'undefined' ? (window).electronAPI : null;
        if (windowAPI?.searchLibraryFullText) {
          try {
            const ftsRes = await windowAPI.searchLibraryFullText(trimmed);
            if (activeSearchIdRef.current === searchId) {
              // Spoken notes are kept in the index too, without a book of their own.
              setFtsResults((ftsRes || []).filter((row: LibraryFtsResult) => row.bookTitle));
              setSearchTimeMs(Date.now() - startTime);
            }
          } catch (e) {
            console.error('[baglib:search-hub] FTS search error:', e);
            if (activeSearchIdRef.current === searchId) notify({ message: t('feedbackActionFailed'), type: 'danger' });
          } finally {
            if (activeSearchIdRef.current === searchId) {
              setIsSearching(false);
            }
          }
        } else {
          setIsSearching(false);
        }
        return;
      }

      try {
        if (typeof window !== 'undefined' && window.electronAPI?.search?.query) {
          const res = await window.electronAPI.search.query(
            {
              query: trimmed,
              scope: targetScope,
              providers: providers.length > 0 ? providers : undefined,
              limit: 40,
            },
            { searchId, timeoutMs: 9000 }
          );

          if (activeSearchIdRef.current === searchId && res) {
            setResults(res.results || []);
            if (res.providerStatuses) {
              setProviderStatuses(res.providerStatuses);
            }
            if ((res as { error?: string }).error) {
              setRequestFailed(true);
            }
            setSearchTimeMs(Date.now() - startTime);
          }
        }
      } catch (err) {
        console.error('[baglib:search-hub] Search query error:', err);
        if (activeSearchIdRef.current === searchId) {
          setRequestFailed(true);
        }
      } finally {
        if (activeSearchIdRef.current === searchId) {
          setIsSearching(false);
        }
      }
    },
    [invalidateSearch, notify, t]
  );

  // Debounced auto-search on typing
  const handleQueryChange = (val: string) => {
    invalidateSearch();
    setQuery(val);
    setResults([]);
    setFtsResults([]);
    setProviderStatuses({});
    setRequestFailed(false);
    setSearchTimeMs(null);
    setIsSearching(false);
    if (!val.trim()) return;

    debounceTimerRef.current = setTimeout(() => {
      executeSearch(val, scope, selectedProviders);
    }, 450);
  };

  const handleScopeChange = (newScope: SearchScope) => {
    setScope(newScope);
    executeSearch(query, newScope, selectedProviders);
  };

  useEffect(() => {
    if (!isSearchHubOpen || !pendingHubSearchRef.current) return;
    const req = pendingHubSearchRef.current;
    pendingHubSearchRef.current = null;
    void executeSearch(req.query, req.scope, selectedProviders);
  }, [isSearchHubOpen, executeSearch, selectedProviders]);

  const toggleProvider = (id: SearchProviderId) => {
    let next: SearchProviderId[];
    if (selectedProviders.includes(id)) {
      if (selectedProviders.length === 1) return; // Keep at least one
      next = selectedProviders.filter((p) => p !== id);
    } else {
      next = [...selectedProviders, id];
    }
    setSelectedProviders(next);
    executeSearch(query, scope, next);
  };

  // Import book handler
  const handleImportResult = async (result: UnifiedSearchResult, download: boolean): Promise<boolean> => {
    if (typeof window === 'undefined' || !window.electronAPI?.search?.importResult) {
      return false;
    }

    try {
      const res = await window.electronAPI.search.importResult({
        result,
        downloadDigitalCopy: download,
      });

      if (res.success) {
        if (res.workId) {
          setResults((prev) =>
            prev.map((item) =>
              item.id === result.id ? { ...item, inLibrary: true, localWorkId: res.workId } : item
            )
          );
        }
        if (res.alreadyInLibrary) {
          showToast(t('alreadyInLibraryToast'));
        } else {
          showToast(t('importSuccessToast'));
          await refreshBooks();
        }
        return true;
      } else {
        notify({ message: t('feedbackActionFailed'), type: 'danger' });
        return false;
      }
    } catch (err: unknown) {
      console.error('[baglib:search-hub] importResult error:', err);
      notify({ message: t('feedbackActionFailed'), type: 'danger' });
      return false;
    }
  };

  const handleViewLocal = async (workId: string) => {
    setSearchHubOpen(false);
    setViewMode('library');
    let target = books.find((b) => b.id === workId) ?? null;
    if (!target && typeof window !== 'undefined' && window.electronAPI?.getAllBooks) {
      try {
        const fresh = await window.electronAPI.getAllBooks();
        target = Array.isArray(fresh) ? fresh.find((b) => b.id === workId) ?? null : null;
      } catch {
        target = null;
      }
    }
    if (target) {
      setDetailBookIsNew(false);
      setDetailBook(target);
    }
  };

  // Filtered results
  const displayedResults = results.filter((item) => {
    if (filterMode === 'in_library') return item.inLibrary;
    if (filterMode === 'downloadable') return Boolean(item.downloadUrl);
    return true;
  });

  const outcome = useMemo(
    () => summarizeProviderStatuses(providerStatuses, requestFailed),
    [providerStatuses, requestFailed]
  );
  const failedSourceNames = useMemo(
    () =>
      outcome.failedIds
        .map((id) => t(PROVIDER_LABEL_KEYS[id]))
        .join(lang === 'ar' ? '، ' : ', '),
    [outcome.failedIds, lang, t]
  );

  const handleOpenFtsResult = (r: LibraryFtsResult) => {
    const book = books.find((b) => b.id === r.bookId);
    if (book) {
      setSearchHubOpen(false);
      openBookForReading(book);
      setReadingPage(r.pageNumber);
    }
  };

  if (!isSearchHubOpen && !detailBook) return null;

  const bookDetailSheet = detailBook ? (
    <React.Suspense fallback={null}>
      <LazyBookDetailModal
        book={detailBook}
        isOpen={true}
        isNew={detailBookIsNew}
        allCategories={allCategories}
        onClose={() => {
          setDetailBook(null);
          setDetailBookIsNew(false);
        }}
        onSave={(updatedBook) => {
          if (detailBookIsNew) {
            addBook(updatedBook);
          } else {
            updateBook(updatedBook);
          }
          setDetailBook(updatedBook);
          setDetailBookIsNew(false);
          showToast(t('feedbackSaved'));
        }}
        onDelete={async (id) => {
          try {
            await deleteBook(id);
            setDetailBook(null);
            setDetailBookIsNew(false);
            showToast(t('bookMovedToTrash'));
          } catch {
            notify({ message: t('feedbackActionFailed'), type: 'danger' });
          }
        }}
        onOpenVolume={(volume, create) => {
          setDetailBook(volume);
          setDetailBookIsNew(create);
        }}
      />
    </React.Suspense>
  ) : null;

  if (!isSearchHubOpen) return bookDetailSheet;

  // Over the whole window: inside the page the tab strip would cover the title and the close button.
  return (
    <>
      {createPortal(
        <Layer><div
      className="fixed inset-0 z-[100] bg-black/65 backdrop-blur-md flex items-center justify-center p-3 sm:p-6 transition-all"
      dir={dir}
    >
      <Modal open={isSearchHubOpen} onClose={() => setSearchHubOpen(false)} asChild focusRef={dialogRef} initialFocus={inputRef} label={t('searchHubTitle')}><div ref={dialogRef} data-search-hub role="dialog" aria-modal="true" aria-label={t('searchHubTitle')} tabIndex={-1} className="w-full max-w-5xl h-[90dvh] max-h-[calc(100dvh-1.5rem)] bg-surface border border-subtle rounded-3xl shadow-2xl flex flex-col overflow-hidden relative transition-all">
        {/* Subtle Background Pattern */}
        <div className="absolute inset-0 bg-arabesque-pattern pointer-events-none opacity-20 z-0" />

        {/* 1. Header Zone: Title & Close */}
        <div className="p-4 sm:p-5 border-b border-subtle flex items-center justify-between bg-canvas/60 relative z-10 shrink-0">
          <div className="flex items-center gap-3">
            <div className="w-9 h-9 rounded-xl bg-pale-sky-500/10 border border-pale-sky-500/30 flex items-center justify-center text-pale-sky-500">
              <Globe className="w-5 h-5" />
            </div>
            <div>
              <h2 className="text-base font-bold text-main font-display">
                {t('searchHubTitle')}
              </h2>
              <p className="text-xs text-muted font-sans hidden sm:block">
                {t('searchHubSubtitle')}
              </p>
            </div>
          </div>

          <button
            onClick={() => setSearchHubOpen(false)}
            className="p-2 rounded-xl bg-surface hover:bg-canvas border border-subtle text-muted hover:text-main transition-colors cursor-pointer"
            title={t('close')}
            aria-label={t('close')}
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        {/* 2. Control Zone: Search Input, Scopes, and Provider Pills */}
        <div className="max-h-[45%] overflow-y-auto overscroll-contain p-3 sm:p-4 border-b border-subtle bg-surface/80 space-y-3 relative z-10 shrink-0">
          {/* Main Search Input */}
          <div className="relative flex items-center">
            <Search className="w-4 h-4 text-pale-sky-500 absolute start-4 pointer-events-none" />
            <input
              ref={inputRef}
              type="text"
              value={query}
              onChange={(e) => handleQueryChange(e.target.value)}
              onKeyDown={(e) => {
                if (e.key === 'Enter') {
                  if (debounceTimerRef.current) clearTimeout(debounceTimerRef.current);
                  executeSearch(query, scope, selectedProviders);
                }
              }}
              placeholder={t('searchPlaceholder')}
              aria-label={t('searchPlaceholder')}
              className="w-full bg-canvas border border-subtle focus:border-pale-sky-500/60 rounded-2xl py-3 px-11 text-sm text-main placeholder:text-muted outline-none transition-all shadow-inner font-sans"
            />
            {query && (
              <button
                onClick={() => {
                  handleQueryChange('');
                  inputRef.current?.focus();
                }}
                aria-label={t('searchClearQuery')}
                className="absolute end-4 p-1 rounded-lg hover:bg-surface text-muted hover:text-main transition-colors"
              >
                <X className="w-3.5 h-3.5" />
              </button>
            )}
          </div>

          {/* Scope Selectors & Provider Toggles */}
          <div className="flex flex-wrap items-center justify-between gap-3 text-xs">
            {/* Scope Tabs */}
            <div className="flex items-center gap-1 p-1 bg-canvas rounded-xl border border-subtle">
              <button
                onClick={() => handleScopeChange('all')}
                className={`px-3 py-1.5 rounded-lg font-bold transition-all cursor-pointer ${
                  scope === 'all'
                    ? 'bg-primary text-primary-contrast shadow-xs'
                    : 'text-muted hover:text-main'
                }`}
              >
                {t('searchScopeAll')}
              </button>
              <button
                onClick={() => handleScopeChange('local')}
                className={`px-3 py-1.5 rounded-lg font-bold transition-all cursor-pointer ${
                  scope === 'local'
                    ? 'bg-primary text-primary-contrast shadow-xs'
                    : 'text-muted hover:text-main'
                }`}
              >
                {t('searchScopeLocal')}
              </button>
              <button
                onClick={() => handleScopeChange('online')}
                className={`px-3 py-1.5 rounded-lg font-bold transition-all cursor-pointer ${
                  scope === 'online'
                    ? 'bg-primary text-primary-contrast shadow-xs'
                    : 'text-muted hover:text-main'
                }`}
              >
                {t('searchScopeOnline')}
              </button>
              <button
                onClick={() => handleScopeChange('sources')}
                className={`px-3 py-1.5 rounded-lg font-bold transition-all cursor-pointer ${
                  scope === 'sources'
                    ? 'bg-primary text-primary-contrast shadow-xs'
                    : 'text-muted hover:text-main'
                }`}
              >
                {t('searchScopeSources')}
              </button>
              <button
                data-search-scope="phrase" onClick={() => handleScopeChange('phrase')}
                className={`px-3 py-1.5 rounded-lg font-bold transition-all cursor-pointer ${
                  scope === 'phrase'
                    ? 'bg-primary text-primary-contrast shadow-xs'
                    : 'text-muted hover:text-main'
                }`}
              >
                {t('phraseTitle')}
              </button>
              <button
                data-search-scope="fulltext" onClick={() => handleScopeChange('fulltext')}
                className={`px-3 py-1.5 rounded-lg font-bold transition-all cursor-pointer flex items-center gap-1.5 ${
                  scope === 'fulltext'
                    ? 'bg-primary text-primary-contrast shadow-xs'
                    : 'text-muted hover:text-main'
                }`}
              >
                <FileText className="w-3.5 h-3.5" />
                <span>{t('libraryFtsTitle')}</span>
              </button>
            </div>

            {/* Provider Filter Badges */}
            {scope !== 'fulltext' && scope !== 'sources' && scope !== 'phrase' && (
              <div className="flex items-center gap-1.5 flex-wrap">
              <span className="text-[11px] text-muted font-bold px-1 hidden md:inline">
                {t('providersHeader')}:
              </span>

              {/* Local Provider */}
              {scope !== 'online' && (
                <button
                  onClick={() => toggleProvider('local')}
                  className={`px-2.5 py-1 rounded-xl text-[11px] font-bold border transition-all flex items-center gap-1.5 cursor-pointer ${
                    selectedProviders.includes('local')
                      ? 'bg-emerald-500/10 text-emerald-600 dark:text-emerald-400 border-emerald-500/40 shadow-xs'
                      : 'bg-canvas text-muted/60 border-subtle opacity-60'
                  }`}
                >
                  <BookmarkCheck className="w-3 h-3" />
                  <span>{t('providerLocal')}</span>
                  {providerStatuses['local']?.status === 'running' && (
                    <Loader2 className="w-2.5 h-2.5 animate-spin" />
                  )}
                </button>
              )}

              {/* Online Providers */}
              {scope !== 'local' && (
                <>
                  <button
                    onClick={() => toggleProvider('openlibrary')}
                    className={`px-2.5 py-1 rounded-xl text-[11px] font-bold border transition-all flex items-center gap-1.5 cursor-pointer ${
                      selectedProviders.includes('openlibrary')
                        ? 'bg-sky-500/10 text-sky-600 dark:text-sky-400 border-sky-500/40 shadow-xs'
                        : 'bg-canvas text-muted/60 border-subtle opacity-60'
                    }`}
                  >
                    <Globe className="w-3 h-3" />
                    <span>Open Library</span>
                    {providerStatuses['openlibrary']?.status === 'running' && (
                      <Loader2 className="w-2.5 h-2.5 animate-spin" />
                    )}
                  </button>

                  <button
                    onClick={() => toggleProvider('googlebooks')}
                    className={`px-2.5 py-1 rounded-xl text-[11px] font-bold border transition-all flex items-center gap-1.5 cursor-pointer ${
                      selectedProviders.includes('googlebooks')
                        ? 'bg-indigo-500/10 text-indigo-600 dark:text-indigo-400 border-indigo-500/40 shadow-xs'
                        : 'bg-canvas text-muted/60 border-subtle opacity-60'
                    }`}
                  >
                    <BookOpen className="w-3 h-3" />
                    <span>Google Books</span>
                    {providerStatuses['googlebooks']?.status === 'running' && (
                      <Loader2 className="w-2.5 h-2.5 animate-spin" />
                    )}
                  </button>

                  <button
                    onClick={() => toggleProvider('internetarchive')}
                    className={`px-2.5 py-1 rounded-xl text-[11px] font-bold border transition-all flex items-center gap-1.5 cursor-pointer ${
                      selectedProviders.includes('internetarchive')
                        ? 'bg-amber-500/10 text-amber-600 dark:text-amber-400 border-amber-500/40 shadow-xs'
                        : 'bg-canvas text-muted/60 border-subtle opacity-60'
                    }`}
                  >
                    <Archive className="w-3 h-3" />
                    <span>Internet Archive</span>
                    {providerStatuses['internetarchive']?.status === 'running' && (
                      <Loader2 className="w-2.5 h-2.5 animate-spin" />
                    )}
                  </button>

                  <button
                    onClick={() => toggleProvider('gutenberg')}
                    className={`px-2.5 py-1 rounded-xl text-[11px] font-bold border transition-all flex items-center gap-1.5 cursor-pointer ${
                      selectedProviders.includes('gutenberg')
                        ? 'bg-purple-500/10 text-purple-600 dark:text-purple-400 border-purple-500/40 shadow-xs'
                        : 'bg-canvas text-muted/60 border-subtle opacity-60'
                    }`}
                  >
                    <Feather className="w-3 h-3" />
                    <span>Gutenberg</span>
                    {providerStatuses['gutenberg']?.status === 'running' && (
                      <Loader2 className="w-2.5 h-2.5 animate-spin" />
                    )}
                  </button>

                  <button
                    data-search-provider-toggle="unpaywall"
                    onClick={() => toggleProvider('unpaywall')}
                    className={`px-2.5 py-1 rounded-xl text-[11px] font-bold border transition-all flex items-center gap-1.5 cursor-pointer ${
                      selectedProviders.includes('unpaywall')
                        ? 'bg-emerald-500/10 text-emerald-600 dark:text-emerald-400 border-emerald-500/40 shadow-xs'
                        : 'bg-canvas text-muted/60 border-subtle opacity-60'
                    }`}
                  >
                    <Unlock className="w-3 h-3" />
                    <span>Unpaywall</span>
                    {providerStatuses['unpaywall']?.status === 'running' && (
                      <Loader2 className="w-2.5 h-2.5 animate-spin" />
                    )}
                    {providerStatuses['unpaywall']?.status === 'failed' && (
                      <span data-search-provider-failed="unpaywall" title={t('searchUnpaywallBusy')} className="text-red-600 dark:text-red-300">
                        {t('searchProviderUnavailable')}
                      </span>
                    )}
                  </button>
                </>
              )}
            </div>
            )}
          </div>
        </div>

        {/* 3. Status Bar & Result Filters */}
        <div className="px-5 py-2.5 bg-canvas/50 border-b border-subtle flex items-center justify-between text-xs text-muted relative z-10 shrink-0">
          <div className="flex items-center gap-2">
            {isSearching ? (
              <div className="flex items-center gap-2 text-pale-sky-500 font-medium" role="status">
                <Loader2 className="w-3.5 h-3.5 animate-spin" />
                <span>{t('searchingProviders', { active: selectedProviders.length })}</span>
              </div>
            ) : searchTimeMs !== null ? (
              <span>
                {t('searchCompletedIn', {
                  count: scope === 'fulltext' ? ftsResults.length : results.length,
                  time: (searchTimeMs / 1000).toFixed(2),
                })}
              </span>
            ) : (
              <span>{t('searchHubSubtitle')}</span>
            )}
          </div>

          {/* Quick Result Filter Tabs */}
          {results.length > 0 && (
            <div className="flex items-center gap-1 text-[11px]">
              <button
                onClick={() => setFilterMode('all')}
                className={`px-2 py-0.5 rounded-md font-medium transition-all ${
                  filterMode === 'all'
                    ? 'bg-surface text-main shadow-xs font-bold'
                    : 'text-muted hover:text-main'
                }`}
              >
                {t('searchScopeAll')} ({results.length})
              </button>
              <button
                onClick={() => setFilterMode('in_library')}
                className={`px-2 py-0.5 rounded-md font-medium transition-all flex items-center gap-1 ${
                  filterMode === 'in_library'
                    ? 'bg-emerald-500/10 text-emerald-600 dark:text-emerald-400 font-bold'
                    : 'text-muted hover:text-main'
                }`}
              >
                <BookmarkCheck className="w-3 h-3" />
                <span>{t('inLibraryBadge')} ({results.filter((r) => r.inLibrary).length})</span>
              </button>
              <button
                onClick={() => setFilterMode('downloadable')}
                className={`px-2 py-0.5 rounded-md font-medium transition-all flex items-center gap-1 ${
                  filterMode === 'downloadable'
                    ? 'bg-pale-sky-500/10 text-pale-sky-600 dark:text-pale-sky-400 font-bold'
                    : 'text-muted hover:text-main'
                }`}
              >
                <Download className="w-3 h-3" />
                <span>{t('directDownload')} ({results.filter((r) => Boolean(r.downloadUrl)).length})</span>
              </button>
            </div>
          )}
        </div>

        {/* 4. Results List Zone */}
        <div className="flex-1 min-h-0 overflow-y-auto overscroll-contain p-4 sm:p-5 relative z-10">
          {scope === 'phrase' ? (
            <PhraseSearch query={query} onQuery={value => { setQuery(value); executeSearch(value, 'phrase', selectedProviders); }} onLeave={() => setSearchHubOpen(false)} />
          ) : scope === 'sources' ? (
            <StudySourcesSearch query={query} onLeave={() => setSearchHubOpen(false)} />
          ) : scope === 'fulltext' ? (
            <><SearchIndexBar />{ftsResults.length > 0 ? (
              <div className="space-y-3">
                {ftsResults.map((r, idx) => { const target = `book:${r.bookId}#p=${r.pageNumber}`; const onBeforeOpen = () => setSearchHubOpen(false); return (
                  <ContextMenu
                    key={`${r.bookId}-${r.pageNumber}-${idx}`}
                    tabIndex={-1} items={linkMenuItems(target, { title: r.bookTitle, onBeforeOpen })} {...linkHandlers(target, { title: r.bookTitle, onBeforeOpen })}
                    className="p-4 rounded-2xl border border-subtle bg-canvas/40 hover:bg-canvas hover:border-pale-sky-500/50 transition-all cursor-pointer shadow-xs hover:shadow-md space-y-2 group"
                  >
                    <div className="flex items-center justify-between">
                      <div className="flex items-center gap-2">
                        <BookOpen className="w-4 h-4 text-pale-sky-500 shrink-0" />
                        <h4 className="font-bold text-xs text-main font-display group-hover:text-pale-sky-600 dark:group-hover:text-pale-sky-400 transition-colors">
                          {r.bookTitle}
                        </h4>
                        {r.bookAuthor && (
                          <span className="text-[11px] text-muted hidden sm:inline">
                            • {r.bookAuthor}
                          </span>
                        )}
                      </div>
                      <div className="flex items-center gap-1.5">
                        {r.chapterTitle && !/^(?:Page|Cue) \d+$/u.test(r.chapterTitle) && (
                          <span className="px-2 py-0.5 rounded-lg bg-surface border border-subtle text-[10px] text-muted truncate max-w-[150px]">
                            {r.chapterTitle}
                          </span>
                        )}
                        <span className="px-2 py-0.5 rounded-lg bg-pale-sky-500/10 border border-pale-sky-500/30 text-pale-sky-600 dark:text-pale-sky-400 text-[10px] font-mono font-bold">
                          {t('page')} {r.pageNumber}
                        </span>
                      </div>
                    </div>
                    <p dir="auto" data-fts-snippet className="text-xs text-muted leading-relaxed select-none">
                      {(r.parts ?? [{ text: r.snippet, hit: false }]).map((part, at) => part.hit
                        ? <mark key={at} className="bg-amber-400/30 text-amber-900 dark:text-amber-200 font-bold px-0.5 rounded">{part.text}</mark>
                        : <React.Fragment key={at}>{part.text}</React.Fragment>)}
                    </p>
                  </ContextMenu>
                ); })}
              </div>
            ) : isSearching ? (
              <div className="h-full flex flex-col items-center justify-center p-12 text-center text-muted space-y-3">
                <Skeleton className="h-20 w-full" /><Skeleton className="h-20 w-full" />
                <p className="text-sm font-medium">{t('searchingInBook')}</p>
              </div>
            ) : query.trim() ? (
              <div className="h-full flex flex-col items-center justify-center p-12 text-center text-muted space-y-3">
                <AlertCircle className="w-10 h-10 text-muted/60" />
                <h3 className="text-base font-bold text-main font-display">{t('noSearchResults')}</h3>
                <Button onClick={() => { handleQueryChange(''); inputRef.current?.focus(); }}>{t('searchClearQuery')}</Button>
              </div>
            ) : (
              <div className="h-full flex flex-col items-center justify-center p-12 text-center text-muted space-y-3">
                <FileText className="w-12 h-12 text-pale-sky-500/40" />
                <h3 className="text-base font-bold text-main font-display">{t('libraryFtsTitle')}</h3>
                <p className="text-xs text-muted max-w-md">{t('libraryFtsDesc')}</p>
              </div>
            )}</>
          ) : (
            <>
              {!isSearching && query.trim() && outcome.someFailed && (
                <div
                  role="status"
                  data-search-partial-failure
                  className="mb-4 flex flex-wrap items-center justify-between gap-2 rounded-xl border border-warning/30 bg-warning/10 px-3 py-2 text-xs text-main"
                >
                  <span className="flex items-center gap-2 min-w-0">
                    <AlertCircle className="size-4 shrink-0 text-warning" aria-hidden="true" />
                    <span className="truncate">{t('searchSomeSourcesFailed', { sources: failedSourceNames })}</span>
                  </span>
                  <Button
                    variant="secondary"
                    size="sm"
                    data-search-retry-partial
                    onClick={() => void executeSearch(query, scope, selectedProviders)}
                  >
                    {t('searchRetry')}
                  </Button>
                </div>
              )}
              {displayedResults.length > 0 ? (
                <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
                  {displayedResults.map((item) => (
                    <SearchResultCard
                      key={item.id}
                      result={item}
                      onImport={handleImportResult}
                      onViewLocal={(workId) => { void handleViewLocal(workId); }}
                    />
                  ))}
                </div>
              ) : isSearching ? (
                <div className="h-full flex flex-col items-center justify-center p-12 text-center text-muted space-y-3">
                  <Skeleton className="h-20 w-full" /><Skeleton className="h-20 w-full" />
                  <p className="text-sm font-medium">{t('searchingProviders', { active: selectedProviders.length })}</p>
                </div>
              ) : query.trim() && outcome.allFailed ? (
                <div
                  role="alert"
                  data-search-all-failed
                  className="h-full flex flex-col items-center justify-center p-12 text-center text-muted space-y-3"
                >
                  <AlertCircle className="w-10 h-10 text-warning" aria-hidden="true" />
                  <h3 className="text-base font-bold text-main font-display">{t('searchSourcesUnreachable')}</h3>
                  <Button
                    variant="primary"
                    data-search-retry-all
                    onClick={() => void executeSearch(query, scope, selectedProviders)}
                  >
                    {t('searchRetry')}
                  </Button>
                </div>
              ) : query.trim() && outcome.showNoResults ? (
                <div className="h-full flex flex-col items-center justify-center p-12 text-center text-muted space-y-3">
                  <AlertCircle className="w-10 h-10 text-muted/60" aria-hidden="true" />
                  <h3 className="text-base font-bold text-main font-display">{t('noSearchResults')}</h3>
                  <Button onClick={() => { handleQueryChange(''); inputRef.current?.focus(); }}>{t('searchClearQuery')}</Button>
                </div>
              ) : (
                <div className="h-full flex flex-col items-center justify-center p-12 text-center text-muted space-y-3">
                  <BookOpen className="w-12 h-12 text-pale-sky-500/40" />
                  <h3 className="text-base font-bold text-main font-display">{t('searchHubTitle')}</h3>
                  <p className="text-xs text-muted max-w-md">{t('searchHubSubtitle')}</p>
                </div>
              )}
            </>
          )}
        </div>


      </div></Modal>
    </div></Layer>,
        document.body,
      )}
      {bookDetailSheet}
    </>
  );
};
