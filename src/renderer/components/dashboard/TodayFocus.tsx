'use client';
// KEY-646 (book stack + cards due), KEY-645 (hadith of today), KEY-671 (empty library prompt).
// Calm by design: the Quran card above stays the one standout element; everything here is quiet.
// Research: docs/features/research - Gemini 2026-12-14 v1 plan and Today screen.md (section B).

import React, { useCallback, useEffect, useMemo, useState } from 'react';
import { BookOpen, ChevronDown, ChevronUp, Layers, Library, Plus, ScrollText, CheckCircle2 } from 'lucide-react';
import { useWorkspace } from '../context/WorkspaceContext';
import { useAddonEnabled } from '../features/useAddons';
import { BookCoverThumbnail } from '../library/BookCoverThumbnail';
import { openSunnahReference } from '../../utils/study-navigation';
import { requestRevisionIntent } from '../../libs/revision-intent';
import { civilDate } from '../../../shared/study-planner';
import { formatCountText } from '../../../shared/count-format';
import {
  TODAY_BOOK_ORDER_KEY,
  TODAY_STACK_VISIBLE,
  moveInOrder,
  orderTodayBooks,
  pickHadithOfDay,
  summarizeDue,
  type DueSummary,
} from '../../../shared/today-focus';
import type { BookItem } from '../../../shared/types/work';
import type { ReadingBookStat } from '../../../shared/types/reading-statistics';
import type { SunnahCollectionId, SunnahHadith } from '../../../shared/types/sunnah';
import type { TranslationKey } from '../../translations';

const CARD = 'rounded-2xl border border-border bg-surface p-4 sm:p-5';
const QUIET_BUTTON =
  'inline-flex items-center gap-1.5 rounded-xl border border-border bg-surface px-3 py-1.5 text-xs font-semibold text-text hover:bg-surface-raised focus-visible:outline-2 focus-visible:outline-focus cursor-pointer';

const COLLECTION_LABEL: Partial<Record<SunnahCollectionId, TranslationKey>> = {
  Bukhari: 'sunnahBukhari',
  Muslim: 'sunnahMuslim',
};

/** Page number saved for a book, or 0 when unknown (EPUB positions have no page). */
export function resumePage(loc: string | undefined): number {
  if (!loc) return 0;
  const trimmed = loc.trim();
  if (/^\d+$/.test(trimmed)) return parseInt(trimmed, 10);
  try {
    const parsed = JSON.parse(trimmed) as { page?: unknown };
    return typeof parsed?.page === 'number' && parsed.page > 0 ? parsed.page : 0;
  } catch {
    return 0;
  }
}

// ---------------------------------------------------------------------------
// Hadith of today (KEY-645)
// ---------------------------------------------------------------------------

function HadithOfTodayCard() {
  const { t, lang, setViewMode } = useWorkspace();
  const [state, setState] = useState<{ collection: SunnahCollectionId; chapter: number; chapterTitle: string; hadith: SunnahHadith } | null>(null);

  useEffect(() => {
    let alive = true;
    const api = typeof window !== 'undefined' ? window.electronAPI?.sunnah : undefined;
    if (!api?.catalog) return;
    void (async () => {
      try {
        const catalog = await api.catalog();
        if (!catalog?.ok) return;
        const pick = pickHadithOfDay(catalog.data, civilDate(new Date()));
        if (!pick) return;
        const chapter = await api.chapter(pick.collection, pick.chapter);
        if (!alive || !chapter?.ok) return;
        const hadith = chapter.data.hadiths[pick.offset] ?? chapter.data.hadiths[0];
        if (!hadith) return;
        const chapterTitle = (lang === 'ar' ? chapter.data.title.ar : chapter.data.title.en) || chapter.data.title.ar || '';
        setState({ collection: pick.collection, chapter: pick.chapter, chapterTitle, hadith });
      } catch {
        // No Sunnah pack: the card simply stays hidden.
      }
    })();
    return () => {
      alive = false;
    };
  }, [lang]);

  if (!state) return null;
  const { hadith } = state;
  const arabic = hadith.text.ar?.matn || hadith.text.ar?.full || '';
  const english = hadith.text.en?.matn || hadith.text.en?.full || '';
  if (!arabic && !english) return null;
  const collectionKey = COLLECTION_LABEL[state.collection];
  const collectionName = collectionKey ? t(collectionKey) : state.collection;
  const grade = (lang === 'ar' ? hadith.grade?.ar : hadith.grade?.en) || '';
  const source = [collectionName, state.chapterTitle, t('todayHadithNumber', { number: hadith.number }), grade]
    .filter(Boolean)
    .join(' · ');

  return (
    <section data-today-hadith aria-label={t('todayHadithTitle')} className={`${CARD} space-y-3`}>
      <div className="flex items-center gap-2 text-xs font-semibold text-text-muted">
        <ScrollText aria-hidden="true" className="h-4 w-4 text-primary-text" />
        <h2>{t('todayHadithTitle')}</h2>
      </div>
      {arabic && (
        <p dir="rtl" lang="ar" className="font-reading text-lg leading-[2] text-text line-clamp-4 text-start">
          {arabic}
        </p>
      )}
      {lang === 'en' && english && (
        <p dir="ltr" lang="en" className="text-sm leading-relaxed text-text-muted line-clamp-3">
          {english}
        </p>
      )}
      <div className="flex flex-wrap items-center justify-between gap-2">
        <p data-today-hadith-source className="text-xs text-text-muted min-w-0">
          <bdi>{source}</bdi>
        </p>
        <button
          type="button"
          data-today-hadith-open
          className={QUIET_BUTTON}
          onClick={() => {
            openSunnahReference({ collection: state.collection, chapter: state.chapter, hadith: hadith.id });
            setViewMode('sunnah');
          }}
        >
          {t('todayHadithOpen')}
        </button>
      </div>
    </section>
  );
}

// ---------------------------------------------------------------------------
// Books for today (KEY-646) and the empty-library prompt (KEY-671)
// ---------------------------------------------------------------------------

function EmptyLibraryCard({ onAddBooks }: { onAddBooks: () => void }) {
  const { t } = useWorkspace();
  return (
    <section
      data-today-empty-library
      aria-label={t('todayEmptyLibraryTitle')}
      className="@min-[52rem]:col-span-2 rounded-2xl border-2 border-dashed border-border bg-surface/60 p-6 text-center space-y-3"
    >
      <Library aria-hidden="true" className="mx-auto h-8 w-8 text-primary-text" />
      <h2 className="text-base font-semibold text-text">{t('todayEmptyLibraryTitle')}</h2>
      <p className="mx-auto max-w-md text-sm leading-relaxed text-text-muted">{t('todayEmptyLibraryBody')}</p>
      <button
        type="button"
        data-today-add-first-book
        onClick={onAddBooks}
        className="inline-flex items-center gap-1.5 rounded-xl bg-primary px-4 py-2 text-sm font-semibold text-primary-contrast hover:opacity-90 focus-visible:outline-2 focus-visible:outline-focus cursor-pointer"
      >
        <Plus aria-hidden="true" className="h-4 w-4" />
        {t('todayEmptyLibraryAction')}
      </button>
    </section>
  );
}

function TodayBookStack({ onAddBooks }: { onAddBooks: () => void }) {
  const { t, lang, books, openBookForReading, setReadingPage, setViewMode } = useWorkspace();
  const statisticsEnabled = useAddonEnabled('statistics');
  const [stats, setStats] = useState<Record<string, ReadingBookStat>>({});
  const [savedOrder, setSavedOrder] = useState<string[]>([]);
  const [expanded, setExpanded] = useState(false);

  useEffect(() => {
    let alive = true;
    const api = typeof window !== 'undefined' ? window.electronAPI : undefined;
    void api?.settings?.get?.(TODAY_BOOK_ORDER_KEY, [])
      .then(value => {
        if (alive && Array.isArray(value)) setSavedOrder(value.filter((id): id is string => typeof id === 'string'));
      })
      .catch(() => {});
    if (statisticsEnabled && api?.statistics?.getAllBookStats) {
      void api.statistics
        .getAllBookStats()
        .then(rows => {
          if (!alive || !Array.isArray(rows)) return;
          const map: Record<string, ReadingBookStat> = {};
          for (const row of rows) if (row?.bookId) map[row.bookId] = row;
          setStats(map);
        })
        .catch(() => {});
    }
    return () => {
      alive = false;
    };
  }, [statisticsEnabled]);

  const orderedIds = useMemo(
    () =>
      orderTodayBooks(
        books.map(book => {
          const stat = stats[book.id];
          const progress = book.readingProgress || 0;
          return {
            id: book.id,
            active:
              book.readingStatus === 'reading' ||
              (progress > 0 && progress < 100) ||
              Boolean(book.lastReadLocation) ||
              Boolean(stat && stat.lastOpen > 0),
            lastOpenMs: stat?.lastOpen ? stat.lastOpen * 1000 : 0,
          };
        }),
        savedOrder,
      ),
    [books, stats, savedOrder],
  );

  const reorder = useCallback(
    (id: string, delta: -1 | 1) => {
      const next = moveInOrder(orderedIds, id, delta);
      setSavedOrder(next);
      void window.electronAPI?.settings?.set?.(TODAY_BOOK_ORDER_KEY, next);
    },
    [orderedIds],
  );

  // A fresh install holds a few sample paper books with no file; only books that can be opened count here.
  if (!books.some(book => Boolean(book.filePath))) return <EmptyLibraryCard onAddBooks={onAddBooks} />;

  const byId = new Map(books.map(book => [book.id, book] as const));
  const visible = expanded ? orderedIds : orderedIds.slice(0, TODAY_STACK_VISIBLE);
  const hidden = orderedIds.length - visible.length;

  const open = (book: BookItem) => {
    const page = resumePage(book.lastReadLocation);
    openBookForReading(book);
    if (page > 1) setReadingPage(page);
  };

  const numberFormat = (n: number) => n.toLocaleString(lang === 'ar' ? 'ar-EG-u-nu-arab' : 'en-US');

  return (
    <section data-today-books aria-label={t('todayBooksTitle')} className={`${CARD} space-y-3`}>
      <div className="flex items-center justify-between gap-2">
        <h2 className="flex items-center gap-2 text-xs font-semibold text-text-muted">
          <BookOpen aria-hidden="true" className="h-4 w-4 text-primary-text" />
          {t('todayBooksTitle')}
        </h2>
        <button type="button" className="text-xs text-primary-text hover:underline cursor-pointer" onClick={() => setViewMode('library')}>
          {t('todayBooksLibrary')}
        </button>
      </div>

      {orderedIds.length === 0 ? (
        <p data-today-books-none className="text-sm leading-relaxed text-text-muted">
          {t('todayBooksNoneReading')}
        </p>
      ) : (
        <ol className="space-y-2">
          {visible.map((id, index) => {
            const book = byId.get(id);
            if (!book) return null;
            const page = resumePage(book.lastReadLocation);
            const total = book.pagesCount || stats[id]?.pages || 0;
            const percent = Math.min(100, Math.max(0, Math.round(book.readingProgress || (page && total ? (page / total) * 100 : 0))));
            const first = index === 0;
            const where = page > 0 ? t('todayBookPage', { page: numberFormat(page) }) : `${numberFormat(percent)}%`;
            return (
              <li
                key={id}
                data-today-book={id}
                className={`group flex items-center gap-3 rounded-xl ${first ? 'border border-border bg-canvas/50 p-3' : 'px-3 py-2 hover:bg-canvas/50'}`}
              >
                {first && (
                  <div className="h-20 w-14 shrink-0 overflow-hidden rounded-lg border border-border bg-surface">
                    <BookCoverThumbnail url={book.coverImage} title={book.title} className="h-full w-full object-cover" />
                  </div>
                )}
                <div className="min-w-0 flex-1 space-y-1">
                  <p dir="auto" className={`truncate text-text ${first ? 'text-sm font-semibold' : 'text-sm'}`} title={book.title}>
                    {book.title}
                  </p>
                  {first && book.author && (
                    <p dir="auto" className="truncate text-xs text-text-muted">
                      {book.author}
                    </p>
                  )}
                  <div className="flex items-center gap-2 text-xs text-text-muted">
                    <span>{where}</span>
                    {first && (
                      <span
                        role="progressbar"
                        aria-valuenow={percent}
                        aria-valuemin={0}
                        aria-valuemax={100}
                        aria-label={t('todayBookProgress')}
                        className="h-1 flex-1 overflow-hidden rounded-full bg-border/60"
                      >
                        <span className="block h-full rounded-full bg-primary/70" style={{ width: `${percent}%` }} />
                      </span>
                    )}
                  </div>
                </div>
                <div className="flex shrink-0 items-center gap-1">
                  <div className="flex flex-col opacity-60 group-hover:opacity-100 focus-within:opacity-100">
                    <button
                      type="button"
                      data-today-book-up={id}
                      aria-label={t('todayBookMoveUp')}
                      disabled={index === 0}
                      onClick={() => reorder(id, -1)}
                      className="rounded p-0.5 text-text-muted hover:text-text disabled:opacity-30 cursor-pointer"
                    >
                      <ChevronUp aria-hidden="true" className="h-3.5 w-3.5" />
                    </button>
                    <button
                      type="button"
                      data-today-book-down={id}
                      aria-label={t('todayBookMoveDown')}
                      disabled={index === orderedIds.length - 1}
                      onClick={() => reorder(id, 1)}
                      className="rounded p-0.5 text-text-muted hover:text-text disabled:opacity-30 cursor-pointer"
                    >
                      <ChevronDown aria-hidden="true" className="h-3.5 w-3.5" />
                    </button>
                  </div>
                  <button type="button" data-today-book-open={id} className={QUIET_BUTTON} onClick={() => open(book)}>
                    {t('todayBookResume')}
                  </button>
                </div>
              </li>
            );
          })}
        </ol>
      )}

      {(hidden > 0 || expanded) && orderedIds.length > TODAY_STACK_VISIBLE && (
        <button
          type="button"
          data-today-books-more
          className="text-xs text-primary-text hover:underline cursor-pointer"
          onClick={() => setExpanded(value => !value)}
        >
          {expanded ? t('todayBooksShowLess') : t('todayBooksShowMore', { count: numberFormat(hidden) })}
        </button>
      )}
    </section>
  );
}

// ---------------------------------------------------------------------------
// Cards due today (KEY-646)
// ---------------------------------------------------------------------------

function TodayCardsDue() {
  const { t, lang, setViewMode } = useWorkspace();
  const [summary, setSummary] = useState<DueSummary | null>(null);

  useEffect(() => {
    let alive = true;
    const api = typeof window !== 'undefined' ? window.electronAPI?.knowledgeCards : undefined;
    if (!api?.reviewQueue) return;
    void api
      .reviewQueue(null)
      .then(queue => {
        if (alive) setSummary(summarizeDue(queue));
      })
      .catch(() => {});
    return () => {
      alive = false;
    };
  }, []);

  // Day one: no cards exist yet, so there is nothing to show (no empty "0" box).
  if (!summary || summary.noCardsYet) return null;
  const n = (value: number) => value.toLocaleString(lang === 'ar' ? 'ar-EG-u-nu-arab' : 'en-US');

  return (
    <section data-today-cards aria-label={t('todayCardsTitle')} className={`${CARD} space-y-3`}>
      <h2 className="flex items-center gap-2 text-xs font-semibold text-text-muted">
        <Layers aria-hidden="true" className="h-4 w-4 text-primary-text" />
        {t('todayCardsTitle')}
      </h2>
      {summary.total > 0 ? (
        <>
          <p data-today-cards-summary className="text-sm text-text">
            {formatCountText(summary.total, lang === 'ar' ? 'ar' : 'en', {
              ar: { zero: t('todayCardsReadyZero'), one: t('todayCardsReadyOne'), two: t('todayCardsReadyTwo'), few: t('todayCardsReadyFew'), many: t('todayCardsReadyMany'), other: t('todayCardsReadyOther') },
              en: { zero: t('todayCardsReadyZero'), one: t('todayCardsReadyOne'), other: t('todayCardsReadyOther') },
            }, { localizeDigits: true }).replace('{minutes}', n(summary.minutes))}
          </p>
          {summary.newCount > 0 && (
            <p className="text-xs text-text-muted">
              {t('todayCardsSplit', { review: n(summary.reviewCount), fresh: n(summary.newCount) })}
            </p>
          )}
          <button
            type="button"
            data-today-cards-start
            className={QUIET_BUTTON}
            onClick={() => {
              requestRevisionIntent({ kind: 'review', deckId: null });
              setViewMode('cards');
            }}
          >
            {t('todayCardsStart')}
          </button>
        </>
      ) : (
        <p data-today-cards-caught-up className="flex items-center gap-2 text-sm text-text-muted">
          <CheckCircle2 aria-hidden="true" className="h-4 w-4 text-primary-text" />
          {t('todayCardsCaughtUp')}
        </p>
      )}
    </section>
  );
}

// ---------------------------------------------------------------------------

/** The calm Today area under the Quran card: hadith, then books and cards side by side. */
export function TodayFocus({ onAddBooks }: { onAddBooks: () => void }) {
  return (
    <div data-today-focus className="@container space-y-4">
      <HadithOfTodayCard />
      <div className="grid grid-cols-1 gap-4 @min-[52rem]:grid-cols-[minmax(0,2fr)_minmax(0,1fr)] items-start">
        <TodayBookStack onAddBooks={onAddBooks} />
        <TodayCardsDue />
      </div>
    </div>
  );
}
