'use client';

/**
 * BagLib — Unsearched Books Footer Notice (KEY-582)
 *
 * Rendered inside `[data-global-search-footer-slot]` when a grouped search query
 * ran over "Inside books" and at least one digital book has no searchable text
 * (`needs_ocr`, `corrupt_text`, `not_indexed`, `encrypted`, or `unreadable`).
 *
 * - Quiet one-line notice with proper Arabic/English grammatical plurals (`formatCountText`).
 * - Expandable "Show them" list with title, localized status in words, and per-status actions:
 *   - `needs_ocr`: **Run OCR** (opens existing reader OCR flow)
 *   - `corrupt_text`: explains the text layer is broken and OCR can replace it + **Run OCR**
 *   - `not_indexed`: **Index now** (queues via existing `BookIndexer` or opens non-PDF book)
 * - Never offers OCR for `searchable` books (`canRunOcrForTextStatus`).
 * - Logical CSS properties, RTL/LTR, wraps cleanly down to 360px wide.
 */

import React, { useCallback, useEffect, useState } from 'react';
import { AlertCircle, ChevronDown, ChevronUp, Loader2, RefreshCw, ScanText } from 'lucide-react';
import {
  canRunOcrForTextStatus,
  type BookTextStatus,
  type BookTextStatusSummary,
  type UnsearchedBookItem,
} from '../../../shared/book-text-status';
import { formatCountText } from '../../../shared/count-format';
import type { TranslationKey } from '../../translations';
import { useThemeLanguage } from '../context/WorkspaceContext';

export function textStatusLabelKey(status: BookTextStatus): TranslationKey {
  switch (status) {
    case 'searchable':
      return 'bookTextStatusSearchable';
    case 'partial':
      return 'bookTextStatusPartial';
    case 'needs_ocr':
      return 'bookTextStatusNeedsOcr';
    case 'corrupt_text':
      return 'bookTextStatusCorruptText';
    case 'encrypted':
      return 'bookTextStatusEncrypted';
    case 'unreadable':
      return 'bookTextStatusUnreadable';
    case 'not_indexed':
      return 'bookTextStatusNotIndexed';
  }
}

export interface UnsearchedBooksNoticeProps {
  /** Only show when the current query ran over "Inside books". */
  active: boolean;
  /** Compact mode when hosted inside the 360px standalone search window. */
  compact?: boolean;
  /** Called when the user clicks "Run OCR" on a `needs_ocr` or `corrupt_text` book. */
  onRunOcr: (book: UnsearchedBookItem) => void;
  /** Called when the user clicks "Index now" on a non-PDF book that must open to index. */
  onOpenBook?: (book: UnsearchedBookItem) => void;
  /** Optional summary override for deterministic unit tests. */
  summaryOverride?: BookTextStatusSummary | null;
  /** Optional controlled expanded state so the empty-search card can open this list (SEA-09). */
  expanded?: boolean;
  onExpandedChange?: (expanded: boolean) => void;
  /** Optional callback reporting the current unsearched-books summary (SEA-09). */
  onSummaryChange?: (summary: BookTextStatusSummary | null) => void;
  /** The screen says the number itself: only the opened list is shown here. */
  saidAbove?: boolean;
}

export const UnsearchedBooksNotice: React.FC<UnsearchedBooksNoticeProps> = ({
  active,
  compact = false,
  onRunOcr,
  onOpenBook,
  summaryOverride,
  expanded: controlledExpanded,
  onExpandedChange,
  onSummaryChange,
  saidAbove = false,
}) => {
  const { lang, dir, t } = useThemeLanguage();
  const [summary, setSummary] = useState<BookTextStatusSummary | null>(summaryOverride ?? null);
  const [localExpanded, setLocalExpanded] = useState(false);
  const expanded = controlledExpanded ?? localExpanded;
  const setExpanded = (updater: boolean | ((prev: boolean) => boolean)) => {
    const next = typeof updater === 'function' ? updater(expanded) : updater;
    if (onExpandedChange) onExpandedChange(next);
    else setLocalExpanded(next);
  };
  const [indexingIds, setIndexingIds] = useState<Set<string>>(() => new Set());

  const fetchSummary = useCallback(() => {
    if (summaryOverride !== undefined) return;
    const api = typeof window !== 'undefined' ? window.electronAPI?.searchIndex : undefined;
    if (!api?.unsearchedSummary) return;
    void api
      .unsearchedSummary()
      .then(next => {
        if (next) setSummary(next);
      })
      .catch(() => {});
  }, [summaryOverride]);

  useEffect(() => {
    if (summaryOverride !== undefined || !active) return;
    fetchSummary();
    const api = typeof window !== 'undefined' ? window.electronAPI?.searchIndex : undefined;
    if (!api?.onChanged) return;
    return api.onChanged(() => {
      fetchSummary();
    });
  }, [active, fetchSummary, summaryOverride]);

  const effectiveSummary = summaryOverride !== undefined ? summaryOverride : summary;

  useEffect(() => {
    onSummaryChange?.(active ? effectiveSummary : null);
  }, [active, effectiveSummary, onSummaryChange]);

  if (!active || !effectiveSummary || effectiveSummary.unsearchedCount <= 0 || (saidAbove && !expanded)) {
    return null;
  }

  const noticeLine = formatCountText(effectiveSummary.unsearchedCount, lang, {
    ar: {
      zero: t('bookTextUnsearchedNoticeZero'),
      one: t('bookTextUnsearchedNoticeOne'),
      two: t('bookTextUnsearchedNoticeTwo'),
      few: t('bookTextUnsearchedNoticeFew'),
      many: t('bookTextUnsearchedNoticeMany'),
      other: t('bookTextUnsearchedNoticeOther'),
    },
    en: {
      zero: t('bookTextUnsearchedNoticeZero'),
      one: t('bookTextUnsearchedNoticeOne'),
      other: t('bookTextUnsearchedNoticeOther'),
    },
  });

  const notIndexedPdfCount = effectiveSummary.unsearchedBooks.filter(
    book => book.status === 'not_indexed' && (book.format ?? '').toUpperCase() === 'PDF'
  ).length;

  const handleIndexNow = (book: UnsearchedBookItem) => {
    const isPdf = (book.format ?? '').toUpperCase() === 'PDF';
    if (isPdf && typeof window !== 'undefined' && window.electronAPI?.searchIndex?.request) {
      setIndexingIds(prev => new Set([...prev, book.workId]));
      void window.electronAPI.searchIndex.request(book.workId).catch(() => {
        setIndexingIds(prev => {
          const next = new Set(prev);
          next.delete(book.workId);
          return next;
        });
      });
      return;
    }
    onOpenBook?.(book);
  };

  const handleCheckAll = () => {
    if (typeof window !== 'undefined' && window.electronAPI?.searchIndex?.setAll) {
      void window.electronAPI.searchIndex.setAll(true).catch(() => {});
    }
  };

  return (
    <div
      dir={dir}
      data-unsearched-books-notice
      data-unsearched-count={effectiveSummary.unsearchedCount}
      className="space-y-1.5"
    >
      <div className="flex flex-wrap items-center justify-between gap-x-2 gap-y-1 text-[11px] leading-relaxed text-muted">
        <span className="inline-flex items-center gap-1.5 min-w-0 flex-1">
          <AlertCircle size={13} aria-hidden="true" className="shrink-0 text-amber-600 dark:text-amber-400" />
          <span data-unsearched-books-message className="min-w-0 break-words leading-relaxed">
            {noticeLine}
          </span>
        </span>
        <button
          type="button"
          data-unsearched-books-toggle
          aria-expanded={expanded}
          onClick={() => setExpanded(prev => !prev)}
          className="inline-flex items-center gap-1 font-semibold text-primary-text hover:underline shrink-0 rounded px-1 py-0.5 focus-visible:outline-2 focus-visible:outline-focus"
        >
          <span>{t(expanded ? 'bookTextHideUnsearched' : 'bookTextShowUnsearched')}</span>
          {expanded ? <ChevronUp size={12} aria-hidden="true" /> : <ChevronDown size={12} aria-hidden="true" />}
        </button>
      </div>

      {expanded && (
        <div
          data-unsearched-books-panel
          className={`rounded-xl border border-subtle bg-surface/95 shadow-sm overflow-hidden ${compact ? 'p-1.5' : 'p-2'}`}
        >
          {notIndexedPdfCount > 1 && (
            <div className="flex items-center justify-end pb-1.5 mb-1.5 border-b border-subtle">
              <button
                type="button"
                data-unsearched-check-all
                onClick={handleCheckAll}
                className="inline-flex items-center gap-1 rounded-lg border border-subtle bg-canvas px-2 py-1 text-[11px] font-medium text-main hover:bg-surface focus-visible:outline-2 focus-visible:outline-focus"
              >
                <RefreshCw size={11} aria-hidden="true" className={effectiveSummary.running ? 'animate-spin' : ''} />
                <span>{t('bookTextCheckAll')}</span>
              </button>
            </div>
          )}

          <ul
            data-unsearched-books-list
            className="max-h-48 overflow-y-auto overscroll-contain divide-y divide-subtle/60"
          >
            {effectiveSummary.unsearchedBooks.map(book => {
              const showOcrAction =
                (book.status === 'needs_ocr' || book.status === 'corrupt_text') &&
                canRunOcrForTextStatus(book.status);
              const showIndexAction = book.status === 'not_indexed';
              const isIndexing = showIndexAction && indexingIds.has(book.workId);

              return (
                <li
                  key={book.workId}
                  data-unsearched-book-row={book.workId}
                  data-text-status={book.status}
                  className="py-2 first:pt-1 last:pb-1 flex flex-col gap-1 min-w-0"
                >
                  <div className="flex flex-wrap items-start justify-between gap-2 min-w-0">
                    <div className="min-w-0 flex-1 space-y-0.5">
                      <p
                        data-unsearched-book-title
                        className="text-start text-xs font-semibold text-main leading-relaxed break-words"
                      >
                        <bdi>{book.title}</bdi>
                      </p>
                      <p
                        data-unsearched-book-status
                        className="text-[11px] text-muted leading-relaxed break-words"
                      >
                        {t(textStatusLabelKey(book.status))}
                      </p>
                    </div>

                    {showOcrAction && (
                      <button
                        type="button"
                        data-unsearched-action="ocr"
                        data-unsearched-work-id={book.workId}
                        onClick={() => onRunOcr(book)}
                        className="inline-flex items-center gap-1 rounded-lg border border-subtle bg-canvas px-2 py-1 text-[11px] font-semibold text-primary-text hover:bg-primary/10 shrink-0 focus-visible:outline-2 focus-visible:outline-focus"
                      >
                        <ScanText size={12} aria-hidden="true" />
                        <span>{t('bookTextRunOcr')}</span>
                      </button>
                    )}

                    {showIndexAction && (
                      <button
                        type="button"
                        data-unsearched-action="index"
                        data-unsearched-work-id={book.workId}
                        disabled={isIndexing}
                        onClick={() => handleIndexNow(book)}
                        className="inline-flex items-center gap-1 rounded-lg border border-subtle bg-canvas px-2 py-1 text-[11px] font-semibold text-primary-text hover:bg-primary/10 disabled:opacity-60 shrink-0 focus-visible:outline-2 focus-visible:outline-focus"
                      >
                        {isIndexing ? (
                          <Loader2 size={12} aria-hidden="true" className="animate-spin" />
                        ) : (
                          <RefreshCw size={12} aria-hidden="true" />
                        )}
                        <span>{t(isIndexing ? 'bookTextIndexingNow' : 'bookTextIndexNow')}</span>
                      </button>
                    )}
                  </div>

                  {book.status === 'corrupt_text' && (
                    <p
                      data-unsearched-corrupt-note
                      className="text-[11px] text-amber-700 dark:text-amber-300 leading-relaxed break-words"
                    >
                      {t('bookTextCorruptExplain')}
                    </p>
                  )}
                </li>
              );
            })}
          </ul>
        </div>
      )}
    </div>
  );
};
