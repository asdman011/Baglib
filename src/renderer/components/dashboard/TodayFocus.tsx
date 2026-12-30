'use client';
// KEY-646 (Today cards), KEY-645 (hadith of today), KEY-671 (empty library prompt).
// A compact "bento" grid of small cards: the Quran stands tall at the start, the hadith and the next
// prayer share the first row, the books and the memorisation cards share the second. Each card has
// its own accent so it is recognisable at a glance; only the Quran card carries a solid button.
// Research: docs/features/research - Gemini 2026-12-14 v1 plan and Today screen.md (section B).

import React, { useCallback, useEffect, useMemo, useState } from 'react';
import {
  BookOpen,
  CheckCircle2,
  ChevronDown,
  ChevronUp,
  GraduationCap,
  Layers,
  Library,
  MoonStar,
  Plus,
  ScrollText,
} from 'lucide-react';
import { useWorkspace, useThemeLanguage } from '../context/WorkspaceContext';
import { useAddonEnabled } from '../features/useAddons';
import { BookCoverThumbnail } from '../library/BookCoverThumbnail';
import { openSunnahReference } from '../../utils/study-navigation';
import { openSettingsWindow } from '../../utils/settings-navigation';
import { requestRevisionIntent } from '../../libs/revision-intent';
import { isTeachingBook } from '../../../shared/first-book';
import { FirstStepsCard, useFirstSteps } from '../tours/FirstStepsCard';
import { openNewPathway } from '../../utils/pathway-navigation';
import { useTodayCourses } from './useTodayCourses';
import { CourseCard, useOpenCourse } from '../courses/CourseCard';
import type { TodayCourseRow } from '../../../shared/today-courses';
import { civilDate } from '../../../shared/study-planner';
import { readLastTodayCard, readTodayCard, writeTodayCard } from '../../utils/today-card-cache';
import { formatCountText } from '../../../shared/count-format';
import { PRAYER_LABELS, formatPrayerTime } from '../../../shared/athan-calculator';
import { placeName } from '../../utils/place-names';
import {
  TODAY_BOOK_ORDER_KEY,
  TODAY_COURSE_ORDER_KEY,
  TODAY_HADITH_SHARH_GROUPED_KEY,
  TODAY_HADITH_SHARH_KEY,
  loadSharhWithFallback,
  moveInOrder,
  orderTodayBooks,
  pickHadithOfDay,
  summarizeDue,
  type DueSummary,
  type ResolvedSharh,
} from '../../../shared/today-focus';
import type { BookItem } from '../../../shared/types/work';
import type { ReadingBookStat } from '../../../shared/types/reading-statistics';
import type { SunnahCollectionId, SunnahHadith } from '../../../shared/types/sunnah';
import type { PrayerName, PrayerStatusSnapshot } from '../../../shared/types/athan';
import type { TranslationKey } from '../../translations';

// ---------------------------------------------------------------------------
// Shared card chrome
// ---------------------------------------------------------------------------

type Tone = 'amber' | 'sky' | 'violet' | 'indigo' | 'emerald';

/** Static class strings per accent (kept literal so Tailwind sees them). */
const TONE: Record<Tone, { card: string; chip: string; bar: string; soft: string }> = {
  amber: {
    card: 'border-amber-500/20',
    chip: 'bg-amber-500/12 border-amber-500/25 text-amber-700 dark:text-amber-300',
    bar: 'bg-amber-500/70',
    soft: 'bg-amber-500/10 text-amber-800 dark:text-amber-200',
  },
  sky: {
    card: 'border-sky-500/20',
    chip: 'bg-sky-500/12 border-sky-500/25 text-sky-700 dark:text-sky-300',
    bar: 'bg-sky-500/70',
    soft: 'bg-sky-500/10 text-sky-800 dark:text-sky-200',
  },
  violet: {
    card: 'border-violet-500/20',
    chip: 'bg-violet-500/12 border-violet-500/25 text-violet-700 dark:text-violet-300',
    bar: 'bg-violet-500/70',
    soft: 'bg-violet-500/10 text-violet-800 dark:text-violet-200',
  },
  emerald: {
    card: 'border-emerald-500/20',
    chip: 'bg-emerald-500/12 border-emerald-500/25 text-emerald-700 dark:text-emerald-300',
    bar: 'bg-emerald-500/70',
    soft: 'bg-emerald-500/10 text-emerald-800 dark:text-emerald-200',
  },
  indigo: {
    card: 'border-indigo-500/20',
    chip: 'bg-indigo-500/12 border-indigo-500/25 text-indigo-700 dark:text-indigo-300',
    bar: 'bg-indigo-500/70',
    soft: 'bg-indigo-500/12 text-indigo-800 dark:text-indigo-200',
  },
};

const QUIET_BUTTON =
  'inline-flex items-center justify-center gap-1.5 rounded-xl border border-border bg-surface px-3 py-1.5 text-xs font-semibold text-text hover:bg-surface-raised transition-colors focus-visible:outline-2 focus-visible:outline-focus cursor-pointer';

function Card({
  tone,
  className = '',
  children,
  ...rest
}: { tone: Tone; className?: string; children: React.ReactNode } & React.HTMLAttributes<HTMLElement>) {
  const { dir } = useThemeLanguage();
  return (
    <section
      dir={dir}
      {...rest}
      className={`@container flex h-full min-w-0 flex-col gap-3 rounded-2xl border bg-surface p-4 shadow-xs ${TONE[tone].card} ${className}`}
    >
      {children}
    </section>
  );
}

function CardHeader({
  tone,
  icon: Icon,
  title,
  meta,
  wrapMeta = false,
  action,
}: {
  tone: Tone;
  icon: React.ComponentType<{ className?: string; 'aria-hidden'?: boolean | 'true' }>;
  title: string;
  meta?: React.ReactNode;
  wrapMeta?: boolean;
  action?: React.ReactNode;
}) {
  return (
    <header className="flex items-center justify-between gap-2 min-w-0">
      <div className="flex items-center gap-2.5 min-w-0">
        <span className={`flex size-8 shrink-0 items-center justify-center rounded-xl border ${TONE[tone].chip}`}>
          <Icon aria-hidden="true" className="size-4" />
        </span>
        <div className="min-w-0">
          <h2 className="truncate text-sm font-bold text-text">{title}</h2>
          {meta && <div className={`${wrapMeta ? '' : 'truncate'} text-[11px] text-text-muted`}>{meta}</div>}
        </div>
      </div>
      {action}
    </header>
  );
}

const COLLECTION_LABEL: Partial<Record<SunnahCollectionId, TranslationKey>> = {
  Bukhari: 'sunnahBukhari',
  Muslim: 'sunnahMuslim',
};

const ARABIC_DIGITS = '٠١٢٣٤٥٦٧٨٩';
const localDigits = (value: string, lang: string) =>
  lang === 'ar' ? value.replace(/\d/g, d => ARABIC_DIGITS[Number(d)]) : value;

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

interface HadithOfToday {
  collection: SunnahCollectionId;
  chapter: number;
  chapterTitle: string;
  hadith: SunnahHadith;
  /** Arabic explanation (sharh) when the library has one for this hadith. */
  sharh: ResolvedSharh | null;
}

// KEY-740: today's hadith is remembered for the day, so the next start shows it at once without opening the Sunnah corpus.
const HADITH_CARD = 'hadith';
const hadithCardKey = (day: string, lang: string, showSharh: boolean, grouped: boolean) =>
  `${day}|${lang}|${showSharh ? 1 : 0}|${grouped ? 1 : 0}`;

function cachedHadithFor(lang: string): HadithOfToday | null {
  const last = readLastTodayCard<HadithOfToday>(HADITH_CARD);
  return last && last.key.startsWith(`${civilDate(new Date())}|${lang}|`) ? last.value : null;
}

function useHadithOfToday(lang: string): HadithOfToday | null {
  // Today is drawn only in the window (not in the prebuilt page), so the remembered hadith can be read on first render.
  const [state, setState] = useState<HadithOfToday | null>(() => (typeof window === 'undefined' ? null : cachedHadithFor(lang)));
  const [sharhVersion, setSharhVersion] = useState(0);

  useEffect(() => {
    const bumpIfSharh = (key: unknown) => {
      if (key === TODAY_HADITH_SHARH_KEY || key === TODAY_HADITH_SHARH_GROUPED_KEY) {
        setSharhVersion(v => v + 1);
      }
    };
    const onWindowEvent = (ev: Event) => {
      const detail = (ev as CustomEvent<{ key?: string }>).detail;
      bumpIfSharh(detail?.key);
    };
    window.addEventListener('baglib:settings-changed', onWindowEvent);
    const offIpc = window.electronAPI?.settings?.onChanged?.(payload => bumpIfSharh(payload?.key));
    return () => {
      window.removeEventListener('baglib:settings-changed', onWindowEvent);
      offIpc?.();
    };
  }, []);

  useEffect(() => {
    let alive = true;
    const api = typeof window !== 'undefined' ? window.electronAPI?.sunnah : undefined;
    if (!api?.catalog) return;
    void (async () => {
      try {
        const settingsApi = window.electronAPI?.settings;
        const [savedShowSharh, savedGrouped] = await Promise.all([
          settingsApi?.get ? settingsApi.get(TODAY_HADITH_SHARH_KEY, true).catch(() => true) : Promise.resolve(true),
          settingsApi?.get ? settingsApi.get(TODAY_HADITH_SHARH_GROUPED_KEY, false).catch(() => false) : Promise.resolve(false),
        ]);
        if (!alive) return;
        const cacheKey = hadithCardKey(civilDate(new Date()), lang, savedShowSharh !== false, savedGrouped === true);
        const cached = readTodayCard<HadithOfToday>(HADITH_CARD, cacheKey);
        if (cached) {
          setState(cached);
          return;
        }
        const catalog = await api.catalog();
        if (!alive || !catalog?.ok) return;
        const day = civilDate(new Date());
        const pick = pickHadithOfDay(catalog.data, day);
        if (!pick) return;
        const chapter = await api.chapter(pick.collection, pick.chapter);
        if (!alive || !chapter?.ok) return;
        const hadithIndex = chapter.data.hadiths[pick.offset] ? pick.offset : 0;
        const hadith = chapter.data.hadiths[hadithIndex];
        if (!hadith) return;
        const chapterTitle = (lang === 'ar' ? chapter.data.title.ar : chapter.data.title.en) || chapter.data.title.ar || '';
        const showSharh = savedShowSharh !== false;
        const fallbackGrouped = savedGrouped === true;
        // Arabic readers get the sharh under the hadith; English readers get the translation instead.
        const sharh =
          lang === 'ar'
            ? await loadSharhWithFallback(
                chapter.data.hadiths,
                hadithIndex,
                { showSharh, fallbackGrouped },
                api
              )
            : null;
        if (!alive) return;
        const value: HadithOfToday = { collection: pick.collection, chapter: pick.chapter, chapterTitle, hadith, sharh };
        writeTodayCard(HADITH_CARD, hadithCardKey(day, lang, showSharh, fallbackGrouped), value);
        setState(value);
      } catch {
        // No Sunnah pack: the card simply stays hidden.
      }
    })();
    return () => {
      alive = false;
    };
  }, [lang, sharhVersion]);
  return state;
}

function HadithCard({ data, className }: { data: HadithOfToday; className: string }) {
  const { t, lang, setViewMode } = useWorkspace();
  const { hadith } = data;
  const arabic = hadith.text.ar?.matn || hadith.text.ar?.full || '';
  const english = hadith.text.en?.matn || hadith.text.en?.full || '';
  const collectionKey = COLLECTION_LABEL[data.collection];
  const collectionName = collectionKey ? t(collectionKey) : data.collection;
  const grade = (lang === 'ar' ? hadith.grade?.ar : hadith.grade?.en) || '';
  const source = [collectionName, data.chapterTitle, t('todayHadithNumber', { number: localDigits(String(hadith.number), lang) }), grade]
    .filter(Boolean)
    .join(' · ');

  return (
    <Card tone="amber" data-today-hadith aria-label={t('todayHadithTitle')} className={className}>
      <CardHeader tone="amber" icon={ScrollText} title={t('todayHadithTitle')} meta={<bdi data-today-hadith-source>{source}</bdi>} />
      {arabic && (
        <p dir="rtl" lang="ar" className="font-reading text-[17px] leading-[2] text-text line-clamp-3 text-start">
          {arabic}
        </p>
      )}
      {lang === 'ar' && data.sharh && (
        <div data-today-hadith-sharh data-today-hadith-sharh-shared={data.sharh.sharedFromNumber || undefined} className="rounded-xl bg-amber-500/[0.06] px-3 py-2">
          <p className="text-[11px] font-semibold text-amber-800 dark:text-amber-200">
            {data.sharh.sharedFromNumber
              ? t('todayHadithSharhShared', { number: localDigits(String(data.sharh.sharedFromNumber), lang) })
              : t('todayHadithSharh')}
            {data.sharh.title && <span className="font-normal text-text-muted"> · <bdi>{data.sharh.title}</bdi></span>}
          </p>
          <p dir="rtl" lang="ar" className="text-[13px] leading-[1.9] text-text-muted line-clamp-3 text-start">
            {data.sharh.text}
          </p>
        </div>
      )}
      {lang === 'en' && english && (
        <p dir="ltr" lang="en" className="text-[13px] leading-relaxed text-text-muted line-clamp-2">
          {english}
        </p>
      )}
      <div className="mt-auto flex justify-end">
        <button
          type="button"
          data-today-hadith-open
          className={QUIET_BUTTON}
          onClick={() => {
            openSunnahReference({ collection: data.collection, chapter: data.chapter, hadith: hadith.id });
            setViewMode('sunnah');
          }}
        >
          {t('todayHadithOpen')}
        </button>
      </div>
    </Card>
  );
}

// ---------------------------------------------------------------------------
// Next prayer
// ---------------------------------------------------------------------------

const FIVE_PRAYERS: PrayerName[] = ['fajr', 'dhuhr', 'asr', 'maghrib', 'isha'];

/** "1 hr, 5 min" / "١ س و٥ د" through Intl units, so plural forms are right in both languages. */
export function formatRemaining(seconds: number, lang: string): string {
  const total = Math.max(1, Math.ceil(seconds / 60));
  const hours = Math.floor(total / 60);
  const minutes = total % 60;
  const locale = lang === 'ar' ? 'ar-EG-u-nu-arab' : 'en-US';
  const unit = (value: number, u: 'hour' | 'minute') =>
    new Intl.NumberFormat(locale, { style: 'unit', unit: u, unitDisplay: 'short' }).format(value);
  if (hours === 0) return unit(minutes, 'minute');
  if (minutes === 0) return unit(hours, 'hour');
  return `${unit(hours, 'hour')} ${unit(minutes, 'minute')}`;
}

function PrayerCard({ snapshot, className }: { snapshot: PrayerStatusSnapshot; className: string }) {
  const { t, lang } = useThemeLanguage();
  const effectiveLang = lang === 'ar' ? 'ar' : 'en';
  const timeFormat = snapshot.settings.localization.timeFormat ?? '12h';
  const show = (value?: string) => localDigits(formatPrayerTime(value, timeFormat, effectiveLang), effectiveLang);
  const next = snapshot.nextPrayer;
  const nextName = PRAYER_LABELS[next.name][effectiveLang];
  const active = snapshot.activeWindow;

  return (
    <Card tone="indigo" data-today-prayer aria-label={t('todayPrayerTitle')} className={className}>
      <CardHeader
        tone="indigo"
        icon={MoonStar}
        title={t('todayPrayerTitle')}
        wrapMeta
        meta={
          <span className="inline-flex max-w-full flex-wrap items-center gap-x-1 gap-y-0.5">
            <span className="truncate">{snapshot.mosqueName || placeName(snapshot.locationLabel, lang)}</span>
            <span aria-hidden="true" className="hidden shrink-0 @min-[17rem]:inline">·</span>
            <button
              type="button"
              data-today-prayer-change-city
              onClick={() => openSettingsWindow({ section: 'prayer', panel: 'prayer' })}
              className="shrink-0 font-semibold text-primary-text hover:underline cursor-pointer focus-visible:outline-2 focus-visible:outline-focus rounded-xs"
            >
              {t('todayPrayerChangeCity')}
            </button>
          </span>
        }
      />
      <div className="flex items-end justify-between gap-3">
        <div className="min-w-0">
          <p data-today-prayer-name className="text-2xl font-bold leading-tight text-text">{nextName}</p>
          <p className="text-xs text-text-muted">
            {active
              ? t('todayPrayerNow', { prayer: PRAYER_LABELS[active.prayer][effectiveLang] })
              : next.isTomorrow
                ? t('todayPrayerTomorrow')
                : ' '}
          </p>
        </div>
        <div className="text-end">
          <p className="text-lg font-semibold tabular-nums text-text">{show(next.time)}</p>
          <p data-today-prayer-countdown className={`inline-block rounded-md px-1.5 py-0.5 text-[11px] font-semibold tabular-nums ${TONE.indigo.soft}`}>
            {t('todayPrayerIn', { time: formatRemaining(next.remainingSeconds, lang) })}
          </p>
        </div>
      </div>
      <ol data-today-prayer-list className="mt-auto flex flex-col gap-0.5 @min-[17rem]:grid @min-[17rem]:grid-cols-5 @min-[17rem]:gap-1 @min-[17rem]:text-center">
        {FIVE_PRAYERS.map(name => {
          const isNext = name === next.name && !next.isTomorrow;
          return (
            <li
              key={name}
              data-today-prayer-slot={name}
              aria-current={isNext ? 'time' : undefined}
              className={`flex items-center justify-between gap-2 rounded-lg px-2 py-1 @min-[17rem]:block @min-[17rem]:px-0.5 @min-[17rem]:py-1 ${isNext ? TONE.indigo.soft : 'text-text-muted'}`}
            >
              <span className="text-xs font-medium leading-tight @min-[17rem]:block @min-[17rem]:text-[10px] @min-[17rem]:font-normal">{PRAYER_LABELS[name][effectiveLang]}</span>
              <span className="shrink-0 text-xs font-semibold tabular-nums leading-tight @min-[17rem]:block @min-[17rem]:text-[11px]">
                {show(snapshot.times[name]).replace(/\s?(AM|PM|\u0635|\u0645)$/u, '')}
              </span>
            </li>
          );
        })}
      </ol>
    </Card>
  );
}

// ---------------------------------------------------------------------------
// Books for today (KEY-646) and the empty-library prompt (KEY-671)
// ---------------------------------------------------------------------------

function EmptyLibraryCard({ onAddBooks, className }: { onAddBooks: () => void; className: string }) {
  const { t, dir } = useThemeLanguage();
  return (
    <section
      dir={dir}
      data-today-empty-library
      aria-label={t('todayEmptyLibraryTitle')}
      className={`flex flex-col items-center justify-center gap-3 rounded-2xl border-2 border-dashed border-sky-500/30 bg-sky-500/[0.03] p-6 text-center ${className}`}
    >
      <span className={`flex size-11 items-center justify-center rounded-2xl border ${TONE.sky.chip}`}>
        <Library aria-hidden="true" className="size-5" />
      </span>
      <h2 className="text-base font-bold text-text">{t('todayEmptyLibraryTitle')}</h2>
      <p className="max-w-md text-sm leading-relaxed text-text-muted">{t('todayEmptyLibraryBody')}</p>
      <button
        type="button"
        data-today-add-first-book
        onClick={onAddBooks}
        className="inline-flex items-center gap-1.5 rounded-xl bg-primary px-4 py-2 text-sm font-semibold text-primary-contrast hover:bg-primary/90 transition-colors focus-visible:outline-2 focus-visible:outline-focus cursor-pointer"
      >
        <Plus aria-hidden="true" className="size-4" />
        {t('todayEmptyLibraryAction')}
      </button>
    </section>
  );
}

/** The one standout control on the books card's main view (KEY-720). */
const BOOK_CONTINUE_FIRST =
  'inline-flex items-center justify-center gap-1.5 rounded-xl border border-sky-500/40 bg-sky-500/15 px-3 py-1.5 text-xs font-semibold text-sky-800 dark:text-sky-200 hover:bg-sky-500/25 transition-colors cursor-pointer';

function BooksCard({ className }: { className: string }) {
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

  const byId = new Map(books.map(book => [book.id, book] as const));
  // KEY-720: the book to read now takes the card; the others are behind "show more".
  const visible = orderedIds;
  const hidden = orderedIds.length - 1;
  const numberFormat = (n: number) => n.toLocaleString(lang === 'ar' ? 'ar-EG-u-nu-arab' : 'en-US');

  const open = (book: BookItem) => {
    const page = resumePage(book.lastReadLocation);
    openBookForReading(book);
    if (page > 1) setReadingPage(page);
  };

  const progressOf = (book: BookItem) => {
    const page = resumePage(book.lastReadLocation);
    const total = book.pagesCount || stats[book.id]?.pages || 0;
    const percent = Math.min(100, Math.max(0, Math.round(book.readingProgress || (page && total ? (page / total) * 100 : 0))));
    return { page, percent, where: page > 0 ? t('todayBookPage', { page: numberFormat(page) }) : `${numberFormat(percent)}%` };
  };

  /** The book to read now: it takes most of the card (KEY-720 main view). */
  const renderSpotlight = (book: BookItem) => {
    const { percent, where } = progressOf(book);
    return (
      <div data-today-book={book.id} data-today-book-spotlight className="flex min-h-0 flex-1 gap-4 rounded-xl bg-sky-500/[0.06] p-3">
        <div className="aspect-[2/3] w-24 shrink-0 self-start overflow-hidden rounded-md border border-border bg-surface shadow-xs @min-[30rem]:w-28">
          <BookCoverThumbnail url={book.coverImage} title={book.title} className="h-full w-full object-cover" />
        </div>
        <div className="flex min-w-0 flex-1 flex-col gap-1.5">
          <p className="line-clamp-2 text-start text-base font-bold leading-snug text-text" title={book.title}><bdi>{book.title}</bdi></p>
          {book.author && <p className="truncate text-start text-xs text-text-muted"><bdi>{book.author}</bdi></p>}
          <div className="mt-auto space-y-2">
            <div className="flex items-center gap-2 text-[11px] text-text-muted">
              <span className="shrink-0">{where}</span>
              <span role="progressbar" aria-valuenow={percent} aria-valuemin={0} aria-valuemax={100} aria-label={t('todayBookProgress')} className="h-1.5 flex-1 overflow-hidden rounded-full bg-border/60">
                <span className={`block h-full rounded-full ${TONE.sky.bar}`} style={{ width: `${percent}%` }} />
              </span>
            </div>
            <button type="button" data-today-book-open={book.id} className={BOOK_CONTINUE_FIRST} onClick={() => open(book)}>
              {t(percent > 0 ? 'todayBookResume' : 'todayBookStart')}
            </button>
          </div>
        </div>
      </div>
    );
  };

  return (
    <Card tone="sky" data-today-books aria-label={t('todayBooksTitle')} className={className}>
      <CardHeader
        tone="sky"
        icon={BookOpen}
        title={t('todayBooksTitle')}
        action={
          <button type="button" className="text-xs font-semibold text-sky-700 dark:text-sky-300 hover:underline cursor-pointer" onClick={() => setViewMode('library')}>
            {t('todayBooksLibrary')}
          </button>
        }
      />

      {orderedIds.length === 0 ? (
        <p data-today-books-none className="text-sm leading-relaxed text-text-muted">
          {t('todayBooksNoneReading')}
        </p>
      ) : !expanded && byId.get(orderedIds[0]) ? (
        renderSpotlight(byId.get(orderedIds[0])!)
      ) : (
        <ol data-today-books-list className="-mx-1 min-h-0 flex-1 space-y-1.5 overflow-y-auto px-1">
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
                className={`group flex items-center gap-3 rounded-xl transition-colors ${
                  first ? 'bg-sky-500/[0.06] p-2.5' : 'px-2.5 py-1.5 hover:bg-canvas/60'
                }`}
              >
                {first ? (
                  <div className="h-16 w-11 shrink-0 overflow-hidden rounded-md border border-border bg-surface shadow-xs">
                    <BookCoverThumbnail url={book.coverImage} title={book.title} thumb="small" className="h-full w-full object-cover" />
                  </div>
                ) : (
                  <span className="w-11 shrink-0 text-center text-xs font-semibold tabular-nums text-text-muted">{numberFormat(index + 1)}</span>
                )}
                <div className="min-w-0 flex-1 space-y-1">
                  <p className={`truncate text-start text-text ${first ? 'text-sm font-bold' : 'text-[13px]'}`} title={book.title}>
                    <bdi>{book.title}</bdi>
                  </p>
                  {first && book.author && (
                    <p className="truncate text-start text-xs text-text-muted">
                      <bdi>{book.author}</bdi>
                    </p>
                  )}
                  <div className="flex items-center gap-2 text-[11px] text-text-muted">
                    <span className="shrink-0">{where}</span>
                    <span
                      role="progressbar"
                      aria-valuenow={percent}
                      aria-valuemin={0}
                      aria-valuemax={100}
                      aria-label={t('todayBookProgress')}
                      className="h-1 flex-1 overflow-hidden rounded-full bg-border/60"
                    >
                      <span className={`block h-full rounded-full ${TONE.sky.bar}`} style={{ width: `${percent}%` }} />
                    </span>
                  </div>
                </div>
                <div className="flex shrink-0 items-center gap-1.5">
                  <div className="flex flex-col opacity-50 transition-opacity group-hover:opacity-100 focus-within:opacity-100">
                    <button
                      type="button"
                      data-today-book-up={id}
                      aria-label={t('todayBookMoveUp')}
                      disabled={index === 0}
                      onClick={() => reorder(id, -1)}
                      className="rounded p-0.5 text-text-muted hover:text-text disabled:opacity-30 cursor-pointer"
                    >
                      <ChevronUp aria-hidden="true" className="size-3.5" />
                    </button>
                    <button
                      type="button"
                      data-today-book-down={id}
                      aria-label={t('todayBookMoveDown')}
                      disabled={index === orderedIds.length - 1}
                      onClick={() => reorder(id, 1)}
                      className="rounded p-0.5 text-text-muted hover:text-text disabled:opacity-30 cursor-pointer"
                    >
                      <ChevronDown aria-hidden="true" className="size-3.5" />
                    </button>
                  </div>
                  <button type="button" data-today-book-open={id} className={QUIET_BUTTON} onClick={() => open(book)}>
                    {t(progressOf(book).percent > 0 ? 'todayBookResume' : 'todayBookStart')}
                  </button>
                </div>
              </li>
            );
          })}
        </ol>
      )}

      {orderedIds.length > 1 && (
        <button
          type="button"
          data-today-books-more
          aria-expanded={expanded}
          className="self-start text-xs font-semibold text-sky-700 dark:text-sky-300 hover:underline cursor-pointer"
          onClick={() => setExpanded(value => !value)}
        >
          {expanded ? t('todayBooksShowLess') : t('todayBooksShowMore', { count: numberFormat(hidden) })}
        </button>
      )}
    </Card>
  );
}

// ---------------------------------------------------------------------------
// Memorisation: cards due today (KEY-646)
// ---------------------------------------------------------------------------

function useDueSummary(): DueSummary | null {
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
  return summary;
}

function CardsCard({ summary, className }: { summary: DueSummary; className: string }) {
  const { t, lang, setViewMode } = useWorkspace();
  const n = (value: number) => value.toLocaleString(lang === 'ar' ? 'ar-EG-u-nu-arab' : 'en-US');
  return (
    <Card tone="violet" data-today-cards aria-label={t('todayCardsTitle')} className={className}>
      <CardHeader tone="violet" icon={Layers} title={t('todayCardsTitle')} />
      {summary.total > 0 ? (
        <>
          <div className="space-y-1">
            <p className="text-3xl font-bold leading-none tabular-nums text-text">{n(summary.total)}</p>
            <p data-today-cards-summary className="text-[13px] text-text-muted">
              {formatCountText(summary.total, lang === 'ar' ? 'ar' : 'en', {
                ar: { zero: t('todayCardsReadyZero'), one: t('todayCardsReadyOne'), two: t('todayCardsReadyTwo'), few: t('todayCardsReadyFew'), many: t('todayCardsReadyMany'), other: t('todayCardsReadyOther') },
                en: { zero: t('todayCardsReadyZero'), one: t('todayCardsReadyOne'), other: t('todayCardsReadyOther') },
              }, { localizeDigits: true }).replace('{minutes}', n(summary.minutes))}
            </p>
            {summary.newCount > 0 && (
              <p className="text-[11px] text-text-muted">
                {t('todayCardsSplit', { review: n(summary.reviewCount), fresh: n(summary.newCount) })}
              </p>
            )}
          </div>
          <button
            type="button"
            data-today-cards-start
            className={`mt-auto w-full ${QUIET_BUTTON}`}
            onClick={() => {
              requestRevisionIntent({ kind: 'review', deckId: null });
              setViewMode('cards');
            }}
          >
            {t('todayCardsStart')}
          </button>
        </>
      ) : (
        <p data-today-cards-caught-up className="my-auto flex items-center gap-2 text-sm text-text-muted">
          <CheckCircle2 aria-hidden="true" className="size-4 text-violet-600 dark:text-violet-300" />
          {t('todayCardsCaughtUp')}
        </p>
      )}
    </Card>
  );
}

// ---------------------------------------------------------------------------
// Courses in progress (KEY-695): online courses, lecture series and the user's own pathways
// ---------------------------------------------------------------------------

/**
 * HOM-08: the user's own saved order always wins; among the rest, started courses
 * (ordered by most recent activity) stand before courses not yet begun.
 */
export function orderTodayCourses(
  rows: readonly TodayCourseRow[],
  savedOrder: readonly string[],
): TodayCourseRow[] {
  const byId = new Map(rows.map(row => [row.id, row] as const));
  const ordered: TodayCourseRow[] = [];
  const seen = new Set<string>();
  for (const id of savedOrder) {
    const row = byId.get(id);
    if (row && !seen.has(id)) {
      ordered.push(row);
      seen.add(id);
    }
  }
  const started = (row: TodayCourseRow) =>
    row.done > 0 || row.percent > 0 || row.resumeSeconds > 0;
  const rest = rows
    .filter(row => !seen.has(row.id))
    .sort((a, b) => {
      const startedDiff = Number(started(b)) - Number(started(a));
      if (startedDiff !== 0) return startedDiff;
      return b.lastActivityMs - a.lastActivityMs || a.name.localeCompare(b.name) || a.id.localeCompare(b.id);
    });
  return [...ordered, ...rest];
}

function CoursesCard({ className }: { className: string }) {
  const { t, lang, setViewMode } = useWorkspace();
  const { loaded, result, hasAnyCourse } = useTodayCourses();
  const [expanded, setExpanded] = useState(false);
  const [savedOrder, setSavedOrder] = useState<string[]>([]);
  useEffect(() => {
    let alive = true;
    void window.electronAPI?.settings?.get?.(TODAY_COURSE_ORDER_KEY, [])
      .then(value => { if (alive && Array.isArray(value)) setSavedOrder(value.filter((id): id is string => typeof id === 'string')); })
      .catch(() => {});
    return () => { alive = false; };
  }, []);
  const n = (value: number) => value.toLocaleString(lang === 'ar' ? 'ar-EG-u-nu-arab' : 'en-US');
  const open = useOpenCourse();

  if (!loaded) return null;

  // HOM-08: the user's own order always wins; among the rest, started and recently used stand first.
  const ordered = orderTodayCourses(result.active, savedOrder);
  const reorder = (id: string, delta: -1 | 1) => {
    const next = moveInOrder(ordered.map(row => row.id), id, delta);
    setSavedOrder(next);
    void window.electronAPI?.settings?.set?.(TODAY_COURSE_ORDER_KEY, next);
  };
  const moreCount = ordered.length - 1 + result.stale.length;

  const renderSpotlight = (row: TodayCourseRow) => <CourseCard row={row} main large className="min-h-0 flex-1 overflow-y-auto" onOpen={open} />;
  const renderRow = (row: TodayCourseRow, index: number, paused: boolean) => (
    <li key={row.id}>
      <CourseCard
        row={row}
        main={index === 0}
        muted={paused}
        onOpen={open}
        corner={paused ? undefined : (
          <div className="flex opacity-50 transition-opacity group-hover:opacity-100 focus-within:opacity-100">
            <button type="button" data-today-course-up={row.id} aria-label={t('todayCoursesMoveUp')} disabled={index === 0} onClick={() => reorder(row.id, -1)} className="rounded p-0.5 text-text-muted hover:text-text disabled:opacity-30 cursor-pointer">
              <ChevronUp aria-hidden="true" className="size-3.5" />
            </button>
            <button type="button" data-today-course-down={row.id} aria-label={t('todayCoursesMoveDown')} disabled={index === ordered.length - 1} onClick={() => reorder(row.id, 1)} className="rounded p-0.5 text-text-muted hover:text-text disabled:opacity-30 cursor-pointer">
              <ChevronDown aria-hidden="true" className="size-3.5" />
            </button>
          </div>
        )}
      />
    </li>
  );

  return (
    <Card tone="emerald" data-today-courses data-today-courses-view={expanded ? 'list' : 'focus'} aria-label={t('todayCoursesTitle')} className={className}>
      <CardHeader
        tone="emerald"
        icon={GraduationCap}
        title={t('todayCoursesTitle')}
        action={
          <button type="button" className="text-xs font-semibold text-emerald-700 dark:text-emerald-300 hover:underline cursor-pointer" onClick={() => setViewMode('pathways')}>
            {t('todayCoursesAll')}
          </button>
        }
      />
      {result.totalUnfinished === 0 ? (
        hasAnyCourse ? (
          <p data-today-courses-caught-up className="my-auto flex items-center gap-2 text-sm text-text-muted">
            <CheckCircle2 aria-hidden="true" className="size-4 text-emerald-600 dark:text-emerald-300" />
            {t('todayCoursesCaughtUp')}
          </p>
        ) : (
          <div data-today-courses-empty className="my-auto flex flex-wrap items-center justify-between gap-3">
            <p className="text-sm leading-relaxed text-text-muted">{t('todayCoursesEmpty')}</p>
            <button type="button" data-today-courses-add className={QUIET_BUTTON} onClick={() => openNewPathway()}>
              <Plus aria-hidden="true" className="size-3.5" />
              {t('todayCoursesAdd')}
            </button>
          </div>
        )
      ) : (
        <>
          {!expanded && ordered[0] ? renderSpotlight(ordered[0]) : (
            <div data-today-courses-list className="-mx-1 min-h-0 flex-1 space-y-1.5 overflow-y-auto px-1">
              {ordered.length > 0 && <ol className="space-y-2">{ordered.map((row, index) => renderRow(row, index, false))}</ol>}
              {result.stale.length > 0 && (
                <div data-today-courses-paused className="space-y-1">
                  <p className="px-2.5 text-[11px] font-semibold text-text-muted">{t('todayCoursesPaused')}</p>
                  <ol className="space-y-2">{result.stale.map((row, index) => renderRow(row, index, true))}</ol>
                </div>
              )}
            </div>
          )}
          {moreCount > 0 && (
            <button
              type="button"
              data-today-courses-more
              aria-expanded={expanded}
              className="self-start text-xs font-semibold text-emerald-700 dark:text-emerald-300 hover:underline cursor-pointer"
              onClick={() => setExpanded(value => !value)}
            >
              {expanded ? t('todayCoursesShowLess') : t('todayCoursesShowMore', { count: n(moreCount) })}
            </button>
          )}
        </>
      )}
    </Card>
  );
}

// ---------------------------------------------------------------------------
// The grid
// ---------------------------------------------------------------------------

/** Column span at the widest layout (3 columns beside the Quran). Literal strings for Tailwind. */
/** KEY-720: the courses, books and scratchpad cards keep one fixed height and never grow. */
const TODAY_FIXED_HEIGHT = 'h-[22rem]! max-h-[22rem]';

const WIDE_SPAN: Record<1 | 2 | 3, string> = {
  1: '',
  2: '@min-[60rem]:col-span-2',
  3: '@min-[60rem]:col-span-3',
};

/**
 * The Today cards. `quran` is the fixed Quran card (null when the Quran add-on is off);
 * `prayer` is the live prayer snapshot (null when the Athan add-on is off).
 */
export function TodayFocus({
  onAddBooks,
  quran = null,
  prayer = null,
  scratchpad = null,
}: {
  onAddBooks: () => void;
  quran?: React.ReactNode;
  /** KEY-720: the scratchpad beside the courses card (null hides it). */
  scratchpad?: React.ReactNode;
  prayer?: PrayerStatusSnapshot | null;
}) {
  const { lang, dir, books } = useWorkspace();
  const hadith = useHadithOfToday(lang);
  const due = useDueSummary();

  const hasHadith = Boolean(hadith && (hadith.hadith.text.ar?.matn || hadith.hadith.text.ar?.full || hadith.hadith.text.en?.matn));
  const hasPrayer = Boolean(prayer);
  const hasCards = Boolean(due && !due.noCardsYet);
  // A fresh install holds a few sample paper books with no file; only books that can be opened count here.
  const hasLibrary = books.some(book => Boolean(book.filePath));
  const firstRow = hasHadith || hasPrayer;
  // KEY-798: a new user's first steps stand in the books' place until there are books, then in one line above.
  const steps = useFirstSteps(books);
  const ownBooks = books.some(book => book.filePath && !isTeachingBook(book.id));

  const hadithSpan = WIDE_SPAN[hasPrayer ? 2 : 3];
  const prayerSpan = WIDE_SPAN[hasHadith ? 1 : 3];
  const booksSpan = WIDE_SPAN[hasCards ? 2 : 3];

  return (
    <div data-today-focus className="@container">
      {steps && ownBooks && <FirstStepsCard steps={steps} slim className="mb-4" />}
      {/* The grid always runs right to left, so the Quran sits on the right in Arabic and in English
          (Ammar, 14 Dec 2026). Each card sets the interface direction back for its own content. */}
      <div
        data-today-grid
        dir="rtl"
        className={`grid grid-cols-1 gap-4 @min-[38rem]:grid-cols-2 ${quran ? '@min-[60rem]:grid-cols-4' : '@min-[60rem]:grid-cols-3'}`}
      >
        {quran && (
          <div data-today-quran-slot dir={dir} className={`order-2 @min-[38rem]:order-1 min-w-0 ${firstRow ? '@min-[38rem]:row-span-2' : '@min-[38rem]:col-span-2 @min-[60rem]:col-span-1'}`}>
            {quran}
          </div>
        )}
        {hasHadith && hadith && <HadithCard data={hadith} className={`${hadithSpan} order-3 @min-[60rem]:order-2`} />}
        {hasPrayer && prayer && <PrayerCard snapshot={prayer} className={`${prayerSpan} order-1 @min-[38rem]:order-2 @min-[60rem]:order-3`} />}
        {steps && !ownBooks ? (
          <FirstStepsCard steps={steps} className={`order-4 @min-[38rem]:col-span-2 ${booksSpan}`} />
        ) : hasLibrary ? (
          <BooksCard className={`order-4 @min-[38rem]:col-span-2 ${booksSpan} ${TODAY_FIXED_HEIGHT}`} />
        ) : (
          <EmptyLibraryCard onAddBooks={onAddBooks} className={`order-4 @min-[38rem]:col-span-2 ${booksSpan}`} />
        )}
        {hasCards && due && <CardsCard summary={due} className="order-5 @min-[38rem]:col-span-2 @min-[60rem]:col-span-1" />}
      </div>
      {/* KEY-720: courses take half the row at a fixed height; the scratchpad takes the other half. */}
      <div data-today-courses-row dir={dir} className="mt-4 grid grid-cols-1 gap-4 @min-[38rem]:grid-cols-2">
        <CoursesCard className={TODAY_FIXED_HEIGHT} />
        {scratchpad && <div data-today-scratchpad className={`min-w-0 ${TODAY_FIXED_HEIGHT}`}>{scratchpad}</div>}
      </div>
    </div>
  );
}
