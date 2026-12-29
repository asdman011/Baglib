import React, { useEffect, useState } from 'react';
import type { ReadingBookStat, ReadingStreakStats } from '../../../shared/types/reading-statistics';
import { rangeStartSeconds, type StatisticsRange } from '../../../shared/statistics-workspace';
import { selectPluralCategory } from '../../../shared/count-format';
import type { TranslationKey } from '../../translations';
import { useThemeLanguage } from '../context/WorkspaceContext';
import { formatLibraryNumber, pageCountLabel } from '../../utils/book-count';
import { formatDurationMinutes } from './StatisticsCharts';

const FIRST = 10;

/** "12 days", "١٢ يومًا", "٣ أيام". */
export function daysText(count: number, lang: 'ar' | 'en', t: (key: TranslationKey, params?: Record<string, string | number>) => string): string {
  const form = { one: 'settingWirdDaysOne', two: 'settingWirdDaysTwo', few: 'settingWirdDaysFew' } as const;
  const key = form[selectPluralCategory(count, lang) as keyof typeof form] ?? 'settingWirdDaysMany';
  return t(key, { days: count.toLocaleString(lang === 'ar' ? 'ar-EG-u-nu-arab' : 'en-US') });
}

/** STA-02: the books that took your time, most time first. It took the place of a second window with its own figures. */
export function BooksReadList({ range, today, streak }: { range: StatisticsRange; today: string; streak: ReadingStreakStats | null }) {
  const { t, lang } = useThemeLanguage();
  const [loaded, setLoaded] = useState<{ range: StatisticsRange; books: ReadingBookStat[] } | null>(null);
  const [failed, setFailed] = useState(false);
  const [all, setAll] = useState(false);
  useEffect(() => {
    let alive = true;
    const api = window.electronAPI?.statistics;
    void Promise.resolve(api?.getAllBookStats ? api.getAllBookStats(rangeStartSeconds(range, today)) : [])
      .then((rows: ReadingBookStat[]) => {
        if (!alive) return;
        setFailed(false);
        setLoaded({ range, books: rows.filter(row => row.totalReadTime > 0).sort((a, b) => b.totalReadTime - a.totalReadTime) });
      }, () => { if (alive) setFailed(true); });
    return () => { alive = false; };
  }, [range, today]);
  const number = (value: number) => value.toLocaleString(lang === 'ar' ? 'ar-EG-u-nu-arab' : 'en-US', { maximumFractionDigits: 0 });
  const books = loaded?.range === range ? loaded.books : [];
  const shown = all ? books : books.slice(0, FIRST);
  const longest = Math.max(1, ...books.map(book => book.totalReadTime));

  return (
    <div data-statistics-books className="space-y-3">
      {streak && streak.longestStreakDays > 0 && (
        <p className="flex flex-wrap gap-x-5 gap-y-1 text-sm">
          <span>{t('statsLongestStreak')} · <strong>{daysText(streak.longestStreakDays, lang, t)}</strong></span>
          {streak.averagePagesPerHour > 0 && <span>{t('statsReadingVelocity')} · <strong>{number(streak.averagePagesPerHour)}</strong> {t('statsPagesPerHour')}</span>}
        </p>
      )}
      <h3 className="text-sm font-bold">{t('statisticsBooksByTime')}</h3>
      {failed && <p role="alert" className="text-sm text-text-muted">{t('statisticsLoadError')}</p>}
      {!failed && loaded?.range === range && books.length === 0 && <p className="text-sm leading-relaxed text-text-muted">{t('statisticsBooksNone')}</p>}
      {shown.length > 0 && (
        <ul className="divide-y divide-border">
          {shown.map(book => {
            const read = Math.min(book.totalReadPages, book.pages > 0 ? book.pages : book.totalReadPages);
            return (
              <li key={book.bookId} data-statistics-book={book.bookId} className="grid grid-cols-[minmax(0,1fr)_minmax(9rem,auto)] items-center gap-x-4 gap-y-1.5 py-3">
                <span className="min-w-0 truncate text-sm font-semibold leading-loose" title={book.title}><bdi>{book.title}</bdi></span>
                <span className="text-sm font-semibold tabular-nums">{formatDurationMinutes(Math.round(book.totalReadTime / 60), lang, t)}</span>
                <span aria-hidden="true" className="h-1.5 overflow-hidden rounded-full bg-border"><span className="block h-full rounded-full bg-primary" style={{ width: `${Math.max(2, (book.totalReadTime / longest) * 100)}%` }} /></span>
                <span className="text-xs text-text-muted">
                  {book.pages > 0
                    ? read >= book.pages ? t('statisticsBookToTheEnd') : t('statisticsFraction', { value: formatLibraryNumber(read, lang), total: pageCountLabel(String(book.pages), lang, t) })
                    : pageCountLabel(String(read), lang, t)}
                </span>
              </li>
            );
          })}
        </ul>
      )}
      {books.length > FIRST && (
        <button type="button" data-statistics-books-all aria-expanded={all} onClick={() => setAll(value => !value)} className="cursor-pointer rounded-lg px-2 py-1 text-sm font-semibold text-primary-text hover:underline focus-visible:outline-2 focus-visible:outline-focus">
          {all ? t('statisticsBooksFewer') : t('statisticsBooksAll', { count: number(books.length) })}
        </button>
      )}
    </div>
  );
}
