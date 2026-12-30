import React, { useState, useEffect, useRef, useMemo } from 'react';
import {
  Search,
  X,
  ChevronDown,
  ChevronUp,
  Loader2,
  BookOpen,
  SlidersHorizontal,
} from 'lucide-react';
import {
  searchBookProgressive,
  SearchableSection,
} from '../../libs/search/in-book-search';
import { showFoundWords } from '../../libs/reader/found-words';
import { formatReaderNumber } from './reader-chrome-state';
import type {
  InBookSearchMatch,
  InBookSearchProgress,
} from '../../../shared/types/full-text-search';

interface InBookSearchDrawerProps {
  embedded?: boolean;
  isOpen: boolean;
  onClose: () => void;
  sections: SearchableSection[];
  currentPage: number;
  onJumpToPage: (page: number, locationCfiOrPage?: string) => void;
  t: (key: import('../../translations').TranslationKey, vars?: Record<string, string | number>) => string;
  direction?: 'rtl' | 'ltr';
}

export const InBookSearchDrawer: React.FC<InBookSearchDrawerProps> = ({
  isOpen,
  embedded = false,
  onClose,
  sections,
  currentPage,
  onJumpToPage,
  t,
  direction = 'rtl',
}) => {
  const [query, setQuery] = useState('');
  const [isSearching, setIsSearching] = useState(false);
  const [matches, setMatches] = useState<InBookSearchMatch[]>([]);
  /** The chosen result; -1 until one was chosen, so that Enter begins with the first. */
  const [activeMatchIndex, setActiveMatchIndex] = useState(-1);
  const drawer = useRef<HTMLElement>(null);
  const [progress, setProgress] = useState<InBookSearchProgress | null>(null);

  // Options
  const [caseSensitive, setCaseSensitive] = useState(false);
  const [matchWholeWord, setMatchWholeWord] = useState(false);
  const [normalizeArabic, setNormalizeArabic] = useState(true);
  const [showOptions, setShowOptions] = useState(false);

  const abortControllerRef = useRef<AbortController | null>(null);
  const inputRef = useRef<HTMLInputElement>(null);

  // Focus input when drawer opens
  useEffect(() => {
    if (isOpen) {
      setTimeout(() => inputRef.current?.focus(), 100);
    } else {
      if (abortControllerRef.current) {
        abortControllerRef.current.abort();
      }
    }
  }, [isOpen]);

  const [previousBookQuery, setPreviousBookQuery] = useState<readonly unknown[] | null>(null);
  const inputsBookQuery = [isOpen, query, caseSensitive, matchWholeWord, normalizeArabic];
  if (previousBookQuery === null || inputsBookQuery.some((value, index) => !Object.is(value, previousBookQuery[index]))) {
    setPreviousBookQuery(inputsBookQuery);
    if (isOpen) { setActiveMatchIndex(-1); setIsSearching(Boolean(query.trim())); if (!query.trim()) { setMatches([]); setProgress(null); } }
  }
  // Execute search when query or options change
  useEffect(() => {
    if (!isOpen) return;

    if (abortControllerRef.current) {
      abortControllerRef.current.abort();
    }

    const trimmed = query.trim();
    if (!trimmed) {
      return;
    }

    const controller = new AbortController();
    abortControllerRef.current = controller;


    const timer = setTimeout(async () => {
      try {
        const found = await searchBookProgressive(sections, trimmed, {
          caseSensitive,
          matchWholeWord,
          normalizeArabic,
          signal: controller.signal,
          onProgress: (prog) => {
            if (controller.signal.aborted) return;
            setProgress(prog);
            setMatches(prog.matches);
          },
        });

        if (!controller.signal.aborted) {
          setMatches(found);
          setIsSearching(false);
        }
      } catch (err: unknown) {
        if ((!(err instanceof Error) || err.name !== 'AbortError')) {
          console.error('[baglib:search-drawer] Search error:', err);
        }
        if (!controller.signal.aborted) setIsSearching(false);
      }
    }, 200);

    return () => {
      clearTimeout(timer);
      controller.abort();
    };
  }, [query, caseSensitive, matchWholeWord, normalizeArabic, sections, isOpen]);

  // RDR-07: every place on the pages in view is coloured, the chosen one strongly, and the list follows.
  const chosen = matches[activeMatchIndex];
  const chosenPage = chosen?.pageNumber ?? currentPage;
  const nth = chosen ? matches.slice(0, activeMatchIndex).filter(match => match.pageNumber === chosen.pageNumber).length : -1;
  const wanted = isOpen && matches.length > 0 ? query.trim() : '';
  useEffect(() => {
    const content = wanted && drawer.current?.closest('[data-reader-page]')?.querySelector('[data-reader-content]');
    if (!content) return;
    return showFoundWords(content, { query: wanted, options: { caseSensitive, matchWholeWord, normalizeArabic }, page: chosenPage, nth });
  }, [wanted, caseSensitive, matchWholeWord, normalizeArabic, chosenPage, nth]);
  useEffect(() => { drawer.current?.querySelector('[data-search-match="chosen"]')?.scrollIntoView?.({ block: 'nearest' }); }, [activeMatchIndex]);

  // Jump to next match
  const handleNextMatch = () => {
    if (matches.length === 0) return;
    const nextIdx = (activeMatchIndex + 1) % matches.length;
    setActiveMatchIndex(nextIdx);
    const m = matches[nextIdx];
    onJumpToPage(m.pageNumber, m.locationCfiOrPage);
  };

  // Jump to previous match
  const handlePrevMatch = () => {
    if (matches.length === 0) return;
    const prevIdx = (Math.max(activeMatchIndex, 0) - 1 + matches.length) % matches.length;
    setActiveMatchIndex(prevIdx);
    const m = matches[prevIdx];
    onJumpToPage(m.pageNumber, m.locationCfiOrPage);
  };

  // Click on a match item
  const handleSelectMatch = (m: InBookSearchMatch, idx: number) => {
    setActiveMatchIndex(idx);
    onJumpToPage(m.pageNumber, m.locationCfiOrPage);
  };

  // Group consecutive matches by page so the page heading stands once above its results (RDR-23)
  const groupedMatches = useMemo(() => {
    const groups: Array<{
      key: string;
      pageNumber: number;
      chapterTitle?: string;
      items: Array<{ match: InBookSearchMatch; index: number }>;
    }> = [];
    matches.forEach((match, index) => {
      const last = groups[groups.length - 1];
      if (last && last.pageNumber === match.pageNumber && (last.chapterTitle ?? '') === (match.chapterTitle ?? '')) {
        last.items.push({ match, index });
      } else {
        groups.push({
          key: `${match.pageNumber}-${match.chapterTitle ?? ''}-${index}`,
          pageNumber: match.pageNumber,
          chapterTitle: match.chapterTitle,
          items: [{ match, index }],
        });
      }
    });
    return groups;
  }, [matches]);

  const docDir = typeof document !== 'undefined' ? document.documentElement.dir : '';
  const uiDir: 'rtl' | 'ltr' = docDir === 'rtl' || docDir === 'ltr' ? docDir : direction;
  const uiLang: 'ar' | 'en' = uiDir === 'rtl' ? 'ar' : 'en';
  const fmtNum = (n: number) => formatReaderNumber(n, uiLang);
  const hasNonDefaultOption = !normalizeArabic || matchWholeWord || caseSensitive;

  if (!isOpen) return null;

  return (
    <aside
      ref={drawer}
      data-reader-search-drawer
      dir={uiDir}
      className={embedded ? 'relative flex h-full min-h-0 w-full flex-col bg-surface' : 'absolute top-0 bottom-0 start-0 w-84 sm:w-96 bg-surface/95 backdrop-blur-md border-e border-subtle z-30 shadow-2xl flex flex-col animate-in duration-200'}
    >
      {/* Header only when standalone; embedded uses the single panel header (RDR-15) */}
      {!embedded && (
        <div className="p-3 border-b border-subtle flex items-center justify-between bg-canvas/40">
          <div className="flex items-center gap-2">
            <Search className="w-4 h-4 text-primary-text" aria-hidden="true" />
            <span className="font-bold text-xs text-main">{t('searchInBook')}</span>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="p-1 rounded-lg hover:bg-canvas text-muted hover:text-main transition-colors cursor-pointer"
            aria-label={t('close')}>
            <X className="w-4 h-4" aria-hidden="true" />
          </button>
        </div>
      )}

      {/* Search Input & Compact Controls (RDR-23) */}
      <div className="p-3 border-b border-subtle space-y-2 shrink-0">
        <div className="relative">
          <Search className="w-4 h-4 text-muted absolute start-3 top-1/2 -translate-y-1/2 pointer-events-none" aria-hidden="true" />
          <input
            ref={inputRef}
            type="text"
            dir="auto"
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            onKeyDown={(e) => {
              if (e.key === 'Enter') {
                if (e.shiftKey) handlePrevMatch();
                else handleNextMatch();
              } else if (e.key === 'Escape') {
                onClose();
              }
            }}
            placeholder={t('searchInBookPlaceholder')}
            className="w-full ps-9 pe-8 py-2 text-xs rounded-xl border border-border bg-canvas text-main outline-none transition-all placeholder:text-muted/60"
          />
          {query && (
            <button
              type="button"
              onClick={() => setQuery('')}
              className="absolute end-2.5 top-1/2 -translate-y-1/2 text-muted hover:text-main p-0.5 cursor-pointer"
              aria-label={t('searchClearQuery')}>
              <X className="w-3.5 h-3.5" aria-hidden="true" />
            </button>
          )}
        </div>

        {/* Count, navigation arrows and single options button on one row (RDR-23) */}
        <div className="flex items-center justify-between gap-2 text-xs">
          <span data-search-count className="min-w-0 truncate font-semibold tabular-nums text-text">
            {matches.length > 0
              ? (activeMatchIndex >= 0
                ? t('matchCounter', { current: fmtNum(activeMatchIndex + 1), total: fmtNum(matches.length) })
                : t('foundMatchesCount', { count: fmtNum(matches.length) }))
              : ''}
          </span>

          <div className="flex shrink-0 items-center gap-0.5">
            {matches.length > 0 && (
              <>
                <button
                  type="button"
                  onClick={handlePrevMatch}
                  title={t('prevMatch')}
                  aria-label={t('prevMatch')}
                  className="p-1.5 rounded-lg hover:bg-canvas text-text-muted hover:text-text transition-colors cursor-pointer"
                >
                  <ChevronUp className="w-4 h-4" aria-hidden="true" />
                </button>
                <button
                  type="button"
                  onClick={handleNextMatch}
                  title={t('nextMatch')}
                  aria-label={t('nextMatch')}
                  className="p-1.5 rounded-lg hover:bg-canvas text-text-muted hover:text-text transition-colors cursor-pointer"
                >
                  <ChevronDown className="w-4 h-4" aria-hidden="true" />
                </button>
              </>
            )}
            <button
              type="button"
              data-search-options-toggle
              aria-expanded={showOptions}
              aria-label={t('inBookSearchOptions')}
              title={t('inBookSearchOptions')}
              onClick={() => setShowOptions((prev) => !prev)}
              className={`relative p-1.5 rounded-lg transition-colors cursor-pointer ${
                showOptions || hasNonDefaultOption
                  ? 'bg-primary/15 text-primary-text'
                  : 'text-text-muted hover:bg-canvas hover:text-text'
              }`}
            >
              <SlidersHorizontal className="w-4 h-4" aria-hidden="true" />
              {hasNonDefaultOption && !showOptions && (
                <span aria-hidden="true" className="absolute top-1 end-1 size-1.5 rounded-full bg-primary" />
              )}
            </button>
          </div>
        </div>

        {/* Collapsible search options with everyday labels (RDR-23) */}
        {showOptions && (
          <div
            data-search-options-panel
            className="rounded-xl border border-border bg-canvas/70 p-2.5 space-y-2 text-xs text-text"
          >
            <label className="flex items-center gap-2 cursor-pointer select-none">
              <input
                type="checkbox"
                data-search-opt-normalize
                checked={normalizeArabic}
                onChange={(e) => setNormalizeArabic(e.target.checked)}
                className="accent-primary rounded"
              />
              <span className="leading-snug">{t('morphologyAware')}</span>
            </label>
            <label className="flex items-center gap-2 cursor-pointer select-none">
              <input
                type="checkbox"
                data-search-opt-whole-word
                checked={matchWholeWord}
                onChange={(e) => setMatchWholeWord(e.target.checked)}
                className="accent-primary rounded"
              />
              <span className="leading-snug">{t('matchWholeWord')}</span>
            </label>
            <label className="flex items-center gap-2 cursor-pointer select-none">
              <input
                type="checkbox"
                data-search-opt-case
                checked={caseSensitive}
                onChange={(e) => setCaseSensitive(e.target.checked)}
                className="accent-primary rounded"
              />
              <span className="leading-snug">{t('caseSensitive')}</span>
            </label>
          </div>
        )}

        {/* Scanning progress bar */}
        {isSearching && progress && (
          <div className="space-y-1 pt-1">
            <div className="flex justify-between text-[10px] text-muted">
              <span className="flex items-center gap-1" role="status">
                <Loader2 className="w-3 h-3 animate-spin text-primary-text" aria-hidden="true" />
                {t('scanningPageProgress', {
                  current: fmtNum(progress.currentSection),
                  total: fmtNum(progress.totalSections),
                })}
              </span>
              <span className="tabular-nums">{fmtNum(Math.round((progress.currentSection / (progress.totalSections || 1)) * 100))}%</span>
            </div>
            <div className="w-full h-1 bg-subtle/40 rounded-full overflow-hidden" role="progressbar" aria-label={t('searchPlaceholder')} aria-valuemin={0} aria-valuemax={100} aria-valuenow={Math.round((progress.currentSection / (progress.totalSections || 1)) * 100)}>
              <div
                className="h-full bg-primary transition-all duration-100"
                style={{
                  width: `${(progress.currentSection / (progress.totalSections || 1)) * 100}%`,
                }}
              />
            </div>
          </div>
        )}
      </div>

      {/* Results List grouped by page (RDR-23) */}
      <div className="flex-1 overflow-y-auto p-3 space-y-3">
        {!query.trim() ? (
          <div className="h-full flex flex-col items-center justify-center p-6 text-center text-muted">
            <Search className="w-8 h-8 stroke-1 text-muted/40 mb-2" aria-hidden="true" />
            <p className="text-xs font-bold text-main mb-1">{t('searchInBook')}</p>
            <p className="text-[11px] text-muted max-w-[200px] leading-relaxed">
              {t('searchInBookPlaceholder')}
            </p>
          </div>
        ) : matches.length === 0 && !isSearching ? (
          <div className="h-full flex flex-col items-center justify-center p-6 text-center text-muted">
            <BookOpen className="w-8 h-8 stroke-1 text-muted/40 mb-2" aria-hidden="true" />
            <p className="text-xs font-bold text-main mb-1">{t('noMatchesInBook')}</p>
            <p className="text-[11px] text-muted max-w-[220px] leading-relaxed">
              {t('noMatchesHint')}
            </p>
          </div>
        ) : (
          groupedMatches.map((group) => {
            const pageLabel = `${t('page')} ${fmtNum(group.pageNumber)}`;
            const rawChapter = group.chapterTitle?.trim();
            const isDistinctChapter = Boolean(
              rawChapter &&
              rawChapter.toLowerCase() !== `${t('page')} ${group.pageNumber}`.toLowerCase() &&
              rawChapter !== pageLabel &&
              rawChapter.toLowerCase() !== `page ${group.pageNumber}` &&
              rawChapter !== `صفحة ${group.pageNumber}`
            );
            const heading = isDistinctChapter ? `${pageLabel} · ${rawChapter}` : pageLabel;
            return (
              <section key={group.key} data-search-page-group={group.pageNumber} className="space-y-1.5">
                <h4 className="px-0.5 text-[11px] font-semibold text-text-muted truncate" title={heading}>
                  {heading}
                </h4>
                <div className="space-y-1.5">
                  {group.items.map(({ match: m, index: idx }) => {
                    const isActive = idx === activeMatchIndex;
                    return (
                      <div
                        key={m.id}
                        data-search-match={isActive ? 'chosen' : ''}
                        role="button"
                        tabIndex={0}
                        onKeyDown={event => { if (event.key === 'Enter' || event.key === ' ') { event.preventDefault(); handleSelectMatch(m, idx); } }}
                        onClick={() => handleSelectMatch(m, idx)}
                        className={`p-2.5 rounded-xl border text-xs cursor-pointer transition-colors ${
                          isActive
                            ? 'border-primary bg-here shadow-2xs'
                            : 'border-border bg-surface hover:bg-canvas'
                        }`}
                      >
                        <p
                          dir="auto"
                          className="text-xs text-text leading-relaxed line-clamp-3 select-none"
                          dangerouslySetInnerHTML={{
                            __html: m.fullSnippet.replace(
                              /<mark>/g,
                              '<mark class="bg-amber-400/35 text-text font-semibold px-0.5 rounded-xs">'
                            ),
                          }}
                        />
                      </div>
                    );
                  })}
                </div>
              </section>
            );
          })
        )}
      </div>
    </aside>
  );
};
