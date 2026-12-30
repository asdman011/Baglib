import React, { useEffect, useMemo, useState } from 'react';
import { BookOpen, Brain, ChartNoAxesCombined, Gauge, GraduationCap, Layers, Moon, RotateCcw, SlidersHorizontal } from 'lucide-react';
import { useWorkspace } from '../context/WorkspaceContext';
import { ScreenSettingsMenu } from '../layout/ScreenSettingsMenu';
import { useAddonEnabled } from '../features/useAddons';
import { Button } from '../ui/Button';
import { formatDurationMinutes, SeriesChart, ProgressRing } from './StatisticsCharts';
import { MemorisePlansPanel } from '../knowledge/MemorisePlansPanel';
import { PacePanel } from './PacePanel';
import { useStatisticsSnapshot } from './useStatisticsSnapshot';
import {
  buildTimeline,
  DEFAULT_STATISTICS_PREFERENCES,
  examCountdown,
  parseStatisticsPreferences,
  reviewForecast,
  sectionsForCategory,
  STATISTICS_SECTION_IDS,
  trueRetentionTotals,
  type StatisticsCategoryFilter,
  type StatisticsPreferences,
  type StatisticsRange,
  type StatisticsSectionId,
  type TrueRetentionDay,
} from '../../../shared/statistics-workspace';
import { civilDate, parseCivilDate } from '../../../shared/study-planner';
import type { Pathway } from '../../../shared/pathways';
import { nextPathwayDate, type CurriculumExamConfig } from '../../../shared/curriculum-exam';
import type { KhatmahPlan } from '../../../shared/types/khatmah';
import type { ReadingBookStat } from '../../../shared/types/reading-statistics';
import type { QuranWirdConfig } from '../../../shared/quran-wird';
import type { TranslationKey } from '../../translations';
import { BooksReadList, daysText } from './BooksReadList';
import { takeStatisticsAtBooks } from './open-statistics';
import { findLastReadBook, hasRecordedStatisticsActivity, savedResumePage } from './statistics-empty';

type StudyPath = Pathway & { exam: CurriculumExamConfig | null };
const RANGE_KEYS: Record<StatisticsRange, TranslationKey> = {
  week: 'statisticsWeek', month: 'statisticsMonth', year: 'statisticsYear', all: 'statisticsAll',
};
const SECTION_LABEL_KEYS: Record<StatisticsSectionId, TranslationKey> = {
  reading: 'statisticsReading',
  knowledge: 'statisticsKnowledge',
  books: 'statisticsBooks',
  pace: 'paceTitle',
  memorise: 'memorisePlanTitle',
  study: 'statisticsStudy',
  quran: 'statisticsQuran',
};
const CATEGORY_KEYS: Record<StatisticsCategoryFilter, TranslationKey> = {
  all: 'statisticsCategoryAll',
  'reading-books': 'statisticsCategoryReadingBooks',
  knowledge: 'statisticsKnowledge',
  'pace-plans': 'statisticsCategoryPacePlans',
  'study-quran': 'statisticsCategoryStudyQuran',
};
const PREFS_STORAGE_KEY = 'baglib.statistics.prefs.v1';

function loadStatisticsPrefs(): StatisticsPreferences {
  try {
    const raw = window.localStorage.getItem(PREFS_STORAGE_KEY);
    return raw ? parseStatisticsPreferences(JSON.parse(raw)) : parseStatisticsPreferences(null);
  } catch {
    return parseStatisticsPreferences(null);
  }
}

function TrueRetentionCard({
  days,
  range,
  today,
  locale,
  number,
  t,
}: {
  days: TrueRetentionDay[];
  range: StatisticsRange;
  today: string;
  locale: string;
  number: (value: number) => string;
  t: (key: TranslationKey) => string;
}) {
  const totals = trueRetentionTotals(days, range, today);
  return (
    <div data-true-retention className="rounded-2xl border border-border bg-canvas/50 p-4 space-y-3">
      <h3 className="text-sm font-bold">{t('statisticsTrueRetention')}</h3>
      {totals.all.total === 0 ? <p data-true-retention-empty className="text-xs text-text-muted">{t('statisticsTrueRetentionEmpty')}</p> : (
        <table className="w-full text-xs">
          <thead><tr className="text-text-muted">
            {(['statisticsTrueRetentionCards', 'statisticsTrueRetentionRemembered', 'statisticsTrueRetentionForgotten', 'statisticsTrueRetentionRate'] as const).map(key => <th key={key} scope="col" className="py-1 text-start font-semibold">{t(key)}</th>)}
          </tr></thead>
          <tbody>{([['young', 'statisticsTrueRetentionYoung'], ['mature', 'statisticsTrueRetentionMature'], ['all', 'statisticsTrueRetentionAll']] as const).map(([key, label]) => (
            <tr key={key} data-true-retention-row={key} className="border-t border-border">
              <th scope="row" className="py-1.5 text-start font-normal">{t(label)}</th>
              <td className="tabular-nums">{number(totals[key].retained)}</td>
              <td className="tabular-nums">{number(totals[key].total - totals[key].retained)}</td>
              <td className="font-bold tabular-nums">{totals[key].total ? (totals[key].retained / totals[key].total).toLocaleString(locale, { style: 'percent', maximumFractionDigits: 1 }) : '—'}</td>
            </tr>
          ))}</tbody>
        </table>
      )}
      <p className="text-xs text-text-muted leading-relaxed">{t('statisticsTrueRetentionHint')}</p>
    </div>
  );
}

function StatisticsSection({ id, title, icon: Icon, children }: {
  id: string; title: string; icon: typeof BookOpen; children: React.ReactNode;
}) {
  return <section data-statistics-section={id} aria-labelledby={`statistics-${id}`} className="rounded-3xl border border-border bg-surface p-4 sm:p-6 space-y-4 min-w-0">
    <h2 id={`statistics-${id}`} className="flex items-center gap-3 text-base sm:text-lg font-bold leading-relaxed"><span className="p-2 rounded-xl bg-primary/10 text-primary-text"><Icon aria-hidden="true" className="w-5 h-5" /></span>{title}</h2>
    {children}
  </section>;
}

export function StatisticsWorkspace() {
  const { t, lang, dir, books, openBookForReading, setReadingPage, setViewMode } = useWorkspace();
  const quranEnabled = useAddonEnabled('quran');
  const { snapshot, streak, error, retry } = useStatisticsSnapshot();
  const [openAtBooks] = useState(takeStatisticsAtBooks);
  const [range, setRange] = useState<StatisticsRange>(openAtBooks ? 'all' : 'month');
  const [prefs, setPrefs] = useState<StatisticsPreferences>(() => {
    const saved = loadStatisticsPrefs();
    return openAtBooks ? { ...saved, mode: 'advanced', sections: { ...saved.sections, reading: true, books: true } } : saved;
  });
  const [optionsOpen, setOptionsOpen] = useState(false);
  const [category, setCategory] = useState<StatisticsCategoryFilter>(() => (openAtBooks ? 'reading-books' : 'all'));
  const [paths, setPaths] = useState<StudyPath[]>([]);
  const [plans, setPlans] = useState<KhatmahPlan[]>([]);
  const [wird, setWird] = useState<QuranWirdConfig | null>(null);
  const [bookStats, setBookStats] = useState<ReadingBookStat[]>([]);
  const [detailsError, setDetailsError] = useState(false);
  const [revision, setRevision] = useState(0);
  const [detailsLoaded, setDetailsLoaded] = useState(false);
  const updatePrefs = (next: StatisticsPreferences) => {
    setPrefs(next);
    try {
      window.localStorage.setItem(PREFS_STORAGE_KEY, JSON.stringify(next));
    } catch {
      // ignore storage failures in restricted contexts
    }
  };
  useEffect(() => {
    let alive = true;
    const api = window.electronAPI;
    void Promise.allSettled([
      api.pathways?.list
        ? api.pathways.list().then(async rows => Promise.all(rows.map(async (path: Pathway) => ({ ...path, exam: path.kind === 'curriculum' ? await api.pathwayExam.getConfig(path.id) : null }))))
        : Promise.resolve([] as StudyPath[]),
      quranEnabled && api.quran?.khatmahList
        ? api.quran.khatmahList().then(result => { if (!result.ok) throw new Error(result.error); return result.data.plans; })
        : Promise.resolve([] as KhatmahPlan[]),
      api.studyWird?.getConfig ? api.studyWird.getConfig() : Promise.resolve(null),
      api.statistics?.getAllBookStats ? api.statistics.getAllBookStats().catch(() => [] as ReadingBookStat[]) : Promise.resolve([] as ReadingBookStat[]),
    ]).then(([pathResult, planResult, wirdResult, bookStatsResult]) => {
      if (!alive) return;
      setDetailsError([pathResult, planResult, wirdResult].some(result => result.status === 'rejected'));
      if (pathResult.status === 'fulfilled') setPaths(pathResult.value);
      if (planResult.status === 'fulfilled') setPlans(planResult.value);
      if (wirdResult.status === 'fulfilled') setWird(wirdResult.value);
      if (bookStatsResult.status === 'fulfilled' && Array.isArray(bookStatsResult.value)) setBookStats(bookStatsResult.value);
      setDetailsLoaded(true);
    });
    return () => { alive = false; };
  }, [revision, quranEnabled]);
  const today = civilDate(new Date());
  const locale = lang === 'ar' ? 'ar-EG-u-nu-arab' : 'en-US';
  const number = (value: number) => value.toLocaleString(locale, { maximumFractionDigits: 1 });
  const date = (value: string) => new Intl.DateTimeFormat(locale, { year: 'numeric', month: 'short', day: 'numeric' }).format(parseCivilDate(value));
  const reading = snapshot?.reading || [];
  const knowledge = snapshot?.knowledge || [];
  const reviews = snapshot?.reviews || [];
  const timeline = (points: { date: string; value: number }[]) => buildTimeline(points, range, today);
  const minutes = timeline(reading.map(day => ({ date: day.date, value: day.seconds / 60 })));
  const pages = timeline(reading.map(day => ({ date: day.date, value: day.pages })));
  const notes = timeline(knowledge.map(day => ({ date: day.date, value: day.notes })));
  const cards = timeline(knowledge.map(day => ({ date: day.date, value: day.cards })));
  const reviewTotal = timeline(reviews.map(day => ({ date: day.date, value: day.total }))).reduce((sum, day) => sum + day.value, 0);
  const retained = timeline(reviews.map(day => ({ date: day.date, value: day.retained }))).reduce((sum, day) => sum + day.value, 0);
  const pageCount = pages.reduce((sum, point) => sum + point.value, 0);
  const minuteCount = Math.round(minutes.reduce((sum, point) => sum + point.value, 0));
  const recallPct = reviewTotal > 0 ? Math.round((retained / reviewTotal) * 100) : null;
  const activeSections = sectionsForCategory(category, prefs.sections);
  const anyVisibleSection = STATISTICS_SECTION_IDS.some(id => prefs.sections[id]);
  const lastReadBook = useMemo(() => findLastReadBook(books, bookStats), [books, bookStats]);
  const hasRecordedActivity = snapshot
    ? hasRecordedStatisticsActivity(snapshot, {
        pathways: paths.length,
        khatmahPlans: plans.length,
        hasWird: Boolean(wird?.lastCompletedDate),
      })
    : true;
  const showCompletelyEmpty =
    prefs.mode === 'simple' && anyVisibleSection && Boolean(snapshot) && detailsLoaded && !error && !hasRecordedActivity;
  const handleEmptyPrimaryAction = () => {
    if (lastReadBook) {
      const page = savedResumePage(lastReadBook.lastReadLocation);
      openBookForReading(lastReadBook);
      if (page > 1) setReadingPage(page);
      return;
    }
    setViewMode('library');
  };
  const empty = <p className="text-sm text-text-muted leading-relaxed">{t('statisticsEmpty')}</p>;
  return <div data-statistics-workspace dir={dir} className="flex-1 min-h-0 overflow-y-auto bg-canvas/40 p-3 pb-24 sm:p-6 sm:pb-24 space-y-5 text-text">
    <header className="flex flex-wrap justify-between items-start gap-4">
      <div className="space-y-1">
        <h1 className="flex items-center gap-3 text-xl sm:text-2xl font-bold leading-relaxed"><ChartNoAxesCombined className="w-6 h-6 text-primary-text" aria-hidden="true" />{t('statisticsTitle')}</h1>
        <p className="text-sm text-text-muted leading-relaxed">{t('statisticsIntro')}</p>
      </div>
      <div className="flex flex-wrap items-center gap-2">
        <div role="group" aria-label={t('statisticsViewMode')} className="flex items-center gap-1 p-1 rounded-xl border border-border bg-surface">
          <button
            type="button"
            data-statistics-mode="simple"
            aria-pressed={prefs.mode === 'simple'}
            onClick={() => updatePrefs({ ...prefs, mode: 'simple' })}
            className={`rounded-lg px-3 py-2 text-xs font-semibold focus-visible:outline-2 focus-visible:outline-focus ${prefs.mode === 'simple' ? 'bg-primary/15 text-primary-text' : 'text-text-muted hover:bg-canvas'}`}
          >
            {t('statisticsModeSimple')}
          </button>
          <button
            type="button"
            data-statistics-mode="advanced"
            aria-pressed={prefs.mode === 'advanced'}
            onClick={() => updatePrefs({ ...prefs, mode: 'advanced' })}
            className={`rounded-lg px-3 py-2 text-xs font-semibold focus-visible:outline-2 focus-visible:outline-focus ${prefs.mode === 'advanced' ? 'bg-primary/15 text-primary-text' : 'text-text-muted hover:bg-canvas'}`}
          >
            {t('statisticsModeAdvanced')}
          </button>
        </div>
        <button
          type="button"
          data-statistics-options-toggle
          aria-expanded={optionsOpen}
          onClick={() => setOptionsOpen(value => !value)}
          className={`inline-flex items-center gap-1.5 rounded-xl border px-3 py-2 text-xs font-semibold focus-visible:outline-2 focus-visible:outline-focus ${optionsOpen ? 'border-primary/40 bg-primary/10 text-primary-text' : 'border-border bg-surface text-text-muted hover:bg-canvas'}`}
        >
          <SlidersHorizontal className="w-3.5 h-3.5" aria-hidden="true" />
          {t('statisticsOptionsBtn')}
        </button>
        <fieldset className="flex flex-wrap gap-1 p-1 rounded-xl border border-border bg-surface">
          <legend className="sr-only">{t('statisticsRange')}</legend>
          {(Object.keys(RANGE_KEYS) as StatisticsRange[]).map(value => <button type="button" key={value} data-statistics-range={value} aria-pressed={range === value} onClick={() => setRange(value)} className={`rounded-lg px-3 py-2 text-xs font-semibold focus-visible:outline-2 focus-visible:outline-focus ${range === value ? 'bg-primary/15 text-primary-text' : 'text-text-muted hover:bg-canvas'}`}>{t(RANGE_KEYS[value])}</button>)}
        </fieldset>
        <ScreenSettingsMenu screen="statistics" />
      </div>
    </header>
    {optionsOpen && (
      <section data-statistics-options-panel aria-label={t('statisticsOptionsTitle')} className="rounded-2xl border border-border bg-surface p-4 space-y-3">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <h2 className="text-sm font-bold">{t('statisticsOptionsTitle')}</h2>
          <button
            type="button"
            data-statistics-options-reset
            onClick={() => {
              setCategory('all');
              updatePrefs({ mode: DEFAULT_STATISTICS_PREFERENCES.mode, sections: { ...DEFAULT_STATISTICS_PREFERENCES.sections } });
            }}
            className="inline-flex items-center gap-1 rounded-lg border border-border px-2.5 py-1 text-xs text-text-muted hover:text-text hover:bg-canvas"
          >
            <RotateCcw className="w-3 h-3" aria-hidden="true" />
            {t('statisticsOptionsReset')}
          </button>
        </div>
        <div className="space-y-2">
          <p className="text-xs font-medium text-text-muted">{t('statisticsOptionsSections')}</p>
          <div className="flex flex-wrap gap-2">
            {STATISTICS_SECTION_IDS.map(id => {
              const active = prefs.sections[id];
              return (
                <button
                  key={id}
                  type="button"
                  data-statistics-option-section={id}
                  aria-pressed={active}
                  onClick={() => updatePrefs({ ...prefs, sections: { ...prefs.sections, [id]: !active } })}
                  className={`rounded-lg border px-3 py-1.5 text-xs font-medium transition-colors ${active ? 'border-primary/40 bg-primary/15 text-primary-text' : 'border-border bg-canvas/50 text-text-muted hover:text-text'}`}
                >
                  {t(SECTION_LABEL_KEYS[id])}
                </button>
              );
            })}
          </div>
        </div>
      </section>
    )}
    {(error || detailsError) && <div role="alert" className="rounded-xl border border-border p-3 text-sm">{t('statisticsLoadError')} <button className="underline" type="button" onClick={() => { retry(); setRevision(value => value + 1); }}>{t('statisticsRetry')}</button></div>}
    {!snapshot && !error && <p role="status">{t('plannerLoading')}</p>}
    {!anyVisibleSection && (
      <div className="rounded-2xl border border-border bg-surface p-5 text-sm text-text-muted">
        {t('statisticsNoSectionsSelected')}
      </div>
    )}
    {showCompletelyEmpty && (
      <div data-statistics-empty-state className="flex min-h-[22rem] flex-col items-center justify-center rounded-3xl border border-border bg-surface px-6 py-12 text-center">
        <div className="mb-4 flex size-12 items-center justify-center rounded-2xl bg-primary/10 text-primary-text">
          <ChartNoAxesCombined className="size-6" aria-hidden="true" />
        </div>
        <h2 className="font-display text-lg font-bold leading-relaxed text-text">{t('statisticsEmptyTitle')}</h2>
        <p className="mt-1.5 max-w-md text-sm leading-relaxed text-text-muted">{t('statisticsEmptyLead')}</p>
        <div className="mt-5">
          <Button
            type="button"
            variant="primary"
            data-statistics-empty-action={lastReadBook ? 'book' : 'library'}
            icon={<BookOpen className="size-4" aria-hidden="true" />}
            onClick={handleEmptyPrimaryAction}
          >
            {lastReadBook ? t('statisticsContinueReading') : t('statisticsOpenLibrary')}
          </Button>
        </div>
      </div>
    )}
    {prefs.mode === 'simple' && anyVisibleSection && !showCompletelyEmpty && (
      <div data-statistics-simple className="space-y-5">
        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3">
          {prefs.sections.reading && (
            <div className="rounded-2xl border border-border bg-surface p-4 space-y-1.5">
              <div className="flex items-center gap-2 text-xs font-semibold text-text-muted">
                <BookOpen className="w-4 h-4 text-primary-text" aria-hidden="true" />
                {t('statisticsReading')}
              </div>
              <div className="text-2xl font-bold tabular-nums">{number(pageCount)} <span className="text-xs font-normal text-text-muted">{t('statisticsPages')}</span></div>
              <p className="text-xs text-text-muted">{formatDurationMinutes(minuteCount, lang, t)} · {t('statisticsCurrentStreak')}: {daysText(streak?.currentStreakDays || 0, lang, t)}</p>
            </div>
          )}
          {prefs.sections.knowledge && (
            <div className="rounded-2xl border border-border bg-surface p-4 space-y-1.5">
              <div className="flex items-center gap-2 text-xs font-semibold text-text-muted">
                <Layers className="w-4 h-4 text-primary-text" aria-hidden="true" />
                {t('statisticsKnowledge')}
              </div>
              <div className="text-2xl font-bold tabular-nums">{recallPct !== null ? `${number(recallPct)}%` : '—'} <span className="text-xs font-normal text-text-muted">{t('statisticsRetention')}</span></div>
              <p className="text-xs text-text-muted">{t('statisticsReviewsCount')}: {number(reviewTotal)}</p>
            </div>
          )}
          {prefs.sections.books && snapshot && (
            <div className="rounded-2xl border border-border bg-surface p-4 space-y-1.5">
              <div className="flex items-center gap-2 text-xs font-semibold text-text-muted">
                <BookOpen className="w-4 h-4 text-primary-text" aria-hidden="true" />
                {t('statisticsBooks')}
              </div>
              <div className="text-2xl font-bold tabular-nums">{number(snapshot.completed)} <span className="text-xs font-normal text-text-muted">{t('statisticsCompleted')}</span></div>
              <p className="text-xs text-text-muted">{t('statisticsInProgress')}: {number(snapshot.inProgress)}</p>
            </div>
          )}
          {(prefs.sections.study || prefs.sections.quran) && (
            <div className="rounded-2xl border border-border bg-surface p-4 space-y-1.5">
              <div className="flex items-center gap-2 text-xs font-semibold text-text-muted">
                <GraduationCap className="w-4 h-4 text-primary-text" aria-hidden="true" />
                {t('statisticsStudy')}
              </div>
              <div className="text-2xl font-bold tabular-nums">{number(paths.length)} <span className="text-xs font-normal text-text-muted">{t('statisticsPathwaysCount')}</span></div>
              <p className="text-xs text-text-muted">{t('statisticsPlansCount')}: {number(plans.length)}</p>
            </div>
          )}
        </div>
        {snapshot && (prefs.sections.reading || prefs.sections.knowledge) && (
          <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
            {prefs.sections.reading && (
              <div className="rounded-3xl border border-border bg-surface p-4 sm:p-5 space-y-3 min-w-0">
                <h2 className="text-sm font-bold flex items-center gap-2"><BookOpen className="w-4 h-4 text-primary-text" aria-hidden="true" />{t('statisticsMinutes')}</h2>
                <SeriesChart title={t('statisticsMinutes')} points={minutes} unit={t('statisticsMinutesUnit')} valueKind="minutes" />
              </div>
            )}
            {prefs.sections.knowledge && (
              <div className="rounded-3xl border border-border bg-surface p-4 sm:p-5 space-y-4 min-w-0">
                <h2 className="text-sm font-bold flex items-center gap-2"><Layers className="w-4 h-4 text-primary-text" aria-hidden="true" />{t('statisticsTrueRetention')}</h2>
                {snapshot.trueRetention ? (
                  <TrueRetentionCard days={snapshot.trueRetention} range={range} today={today} locale={locale} number={number} t={t} />
                ) : (
                  <ProgressRing title={t('statisticsRetention')} value={retained} total={reviewTotal} detail={t('statisticsRetentionHint')} />
                )}
              </div>
            )}
          </div>
        )}
        <div data-statistics-more-bar className="rounded-2xl border border-border bg-surface ps-4 pe-20 xl:pe-4 py-3 flex flex-wrap items-center justify-between gap-3">
          <p className="text-xs text-text-muted">{t('statisticsSimpleMoreHint')}</p>
          <button
            type="button"
            data-statistics-open-advanced
            onClick={() => updatePrefs({ ...prefs, mode: 'advanced' })}
            className="rounded-xl bg-primary/15 px-3.5 py-2 text-xs font-semibold text-primary-text hover:bg-primary/25 transition-colors"
          >
            {t('statisticsSimpleOpenAdvanced')}
          </button>
        </div>
      </div>
    )}
    {prefs.mode === 'advanced' && anyVisibleSection && (
      <div data-statistics-advanced className="space-y-5">
        <div className="flex flex-wrap gap-1.5 p-1 rounded-xl border border-border bg-surface w-fit">
          {(Object.keys(CATEGORY_KEYS) as StatisticsCategoryFilter[]).map(cat => (
            <button
              key={cat}
              type="button"
              data-statistics-category={cat}
              aria-pressed={category === cat}
              onClick={() => setCategory(cat)}
              className={`rounded-lg px-3 py-1.5 text-xs font-semibold focus-visible:outline-2 focus-visible:outline-focus ${category === cat ? 'bg-primary/15 text-primary-text' : 'text-text-muted hover:bg-canvas'}`}
            >
              {t(CATEGORY_KEYS[cat])}
            </button>
          ))}
        </div>
        {detailsLoaded && activeSections.includes('pace') && <StatisticsSection id="pace" title={t('paceTitle')} icon={Gauge}><PacePanel pathways={paths} plans={plans} /></StatisticsSection>}
        {detailsLoaded && activeSections.includes('memorise') && <StatisticsSection id="memorise" title={t('memorisePlanTitle')} icon={Brain}><MemorisePlansPanel /></StatisticsSection>}
        {snapshot && <>
          {activeSections.includes('reading') && <StatisticsSection id="reading" title={t('statisticsReading')} icon={BookOpen}>
            <div className="flex flex-wrap gap-3 items-center text-sm">
              <span className="px-3 py-2 rounded-xl bg-primary/10 text-primary-text">{t('statisticsPages')} · <strong>{number(pageCount)}</strong></span>
              <span className="text-text-muted">{t('statisticsCurrentStreak')} · {daysText(streak?.currentStreakDays || 0, lang, t)} · {t('statisticsSnapshot')}</span>
            </div>
            <p className="text-xs text-text-muted">{t('statisticsReadingHint')}</p>
            <div className="grid md:grid-cols-2 gap-4">
              <SeriesChart title={t('statisticsMinutes')} points={minutes} unit={t('statisticsMinutesUnit')} valueKind="minutes" />
              <SeriesChart title={t('statisticsHeatmap')} points={pages} unit={t('statisticsPages')} kind="heatmap" />
            </div>
          </StatisticsSection>}
          {activeSections.includes('books') && <StatisticsSection id="books" title={t('statisticsBooks')} icon={BookOpen}>
            <p className="text-xs text-text-muted">{t('statisticsSnapshot')}</p>
            <div className="flex flex-wrap gap-3 text-sm"><span>{t('statisticsInProgress')} · <strong>{number(snapshot.inProgress)}</strong></span><span>{t('statisticsCompleted')} · <strong>{number(snapshot.completed)}</strong></span></div>
            <BooksReadList range={range} today={today} streak={streak} />
            <div className="grid gap-4">
              <SeriesChart kind="area" title={t('statisticsCompletions')} points={timeline(snapshot.completions)} unit={t('statisticsCompleted')} />
            </div>
            <p className="text-xs text-text-muted leading-relaxed">{t('statisticsHistoryHint')}</p>
          </StatisticsSection>}
          {activeSections.includes('knowledge') && <StatisticsSection id="knowledge" title={t('statisticsKnowledge')} icon={Layers}>
            <div className="grid md:grid-cols-2 gap-4">
              <SeriesChart title={t('statisticsNotes')} points={notes} unit={t('statisticsNotes')} />
              <SeriesChart title={t('statisticsCards')} points={cards} unit={t('statisticsCards')} />
              <ProgressRing title={t('statisticsRetention')} value={retained} total={reviewTotal} detail={t('statisticsRetentionHint')} />
              <SeriesChart title={t('statisticsForecast')} points={reviewForecast(snapshot.due, today)} unit={t('statisticsDue')} />
            </div>
            <p className="text-xs text-text-muted">{t('statisticsForecastHint')}</p>
            {snapshot.trueRetention && (
              <TrueRetentionCard days={snapshot.trueRetention} range={range} today={today} locale={locale} number={number} t={t} />
            )}
            {snapshot.aiRetention && (
              <div data-ai-retention-comparison className="rounded-2xl border border-border bg-canvas/50 p-4 space-y-3">
                <h3 className="text-sm font-bold">{t('statisticsAiRetentionTitle')}</h3>
                <div className="grid sm:grid-cols-2 gap-3 text-xs">
                  {([
                    ['ai', t('statisticsAiRetentionAiGroup'), snapshot.aiRetention.aiAssisted],
                    ['other', t('statisticsAiRetentionOtherGroup'), snapshot.aiRetention.other],
                  ] as const).map(([key, label, group]) => (
                    <div key={key} data-ai-retention-group={key} className="rounded-xl border border-border bg-surface p-3 space-y-1.5">
                      <div className="font-semibold text-sm">{label}</div>
                      <div className="flex justify-between gap-2 text-text-muted">
                        <span>{t('statisticsAiRetentionReviewedCards')}</span>
                        <strong className="tabular-nums text-text">{number(group.reviewedCards)} / {number(group.cards)}</strong>
                      </div>
                      <div className="flex justify-between gap-2 text-text-muted">
                        <span>{t('statisticsAiRetentionRecallRate')}</span>
                        <strong className="tabular-nums text-text">{group.recallRate !== null ? `${number(Math.round(group.recallRate * 100))}%` : '—'}</strong>
                      </div>
                      <div className="flex justify-between gap-2 text-text-muted">
                        <span>{t('statisticsAiRetentionStability')}</span>
                        <strong className="tabular-nums text-text">{group.avgStability !== null ? `${number(group.avgStability)} ${t('statisticsDaysUnit')}` : '—'}</strong>
                      </div>
                      <div className="flex justify-between gap-2 text-text-muted">
                        <span>{t('statisticsAiRetentionLapses')}</span>
                        <strong className="tabular-nums text-text">{group.avgLapses !== null ? number(group.avgLapses) : '—'}</strong>
                      </div>
                    </div>
                  ))}
                </div>
                <p data-ai-retention-sample-note className="text-xs text-text-muted leading-relaxed">
                  {t(
                    snapshot.aiRetention.aiAssisted.reviewedCards < snapshot.aiRetention.minimumRecommendedSample ||
                    snapshot.aiRetention.other.reviewedCards < snapshot.aiRetention.minimumRecommendedSample
                      ? 'statisticsAiRetentionSmallSample'
                      : 'statisticsAiRetentionSampleNote',
                    {
                      aiCards: snapshot.aiRetention.aiAssisted.reviewedCards,
                      otherCards: snapshot.aiRetention.other.reviewedCards,
                    },
                  )}
                </p>
              </div>
            )}
          </StatisticsSection>}
        </>}
        {activeSections.includes('study') && <StatisticsSection id="study" title={t('statisticsStudy')} icon={GraduationCap}>
          <p className="text-xs text-text-muted">{t('statisticsSnapshot')}</p>
          {!detailsLoaded && <p role="status">{t('plannerLoading')}</p>}
          {detailsLoaded && !paths.length && empty}
          <div className="grid md:grid-cols-2 gap-4">{paths.map(path => {
            // KEY-756: the next of the pathway's dates (an earlier exam before the final).
            const nextDate = path.exam ? nextPathwayDate(path.exam, today)?.date ?? null : null;
            const days = examCountdown(nextDate, today);
            const examLabel = days === null ? t('statisticsNoExam') : days < 0 ? t('statisticsExamPassed') : t('statisticsDaysRemaining', { count: number(days) });
            return <div key={path.id} className="space-y-2 min-w-0">
              <ProgressRing title={path.name} value={path.done} total={path.steps} detail={t('statisticsSteps')} />
              {path.kind === 'curriculum' && <p className="text-xs text-text-muted px-2 leading-relaxed">{t('statisticsExam')} · {examLabel}{nextDate && <> · <time>{date(nextDate)}</time></>}</p>}
            </div>;
          })}</div>
          <p className="text-xs text-text-muted">{t('statisticsPathwayHint')}</p>
        </StatisticsSection>}
        {activeSections.includes('quran') && <StatisticsSection id="quran" title={t('statisticsQuran')} icon={Moon}>
          <p className="text-xs text-text-muted">{t('statisticsSnapshot')}</p>
          {detailsLoaded && !plans.length && !wird?.lastCompletedDate && empty}
          <div className="grid md:grid-cols-2 gap-4">{plans.map(plan => <div key={plan.id} className="space-y-3 min-w-0">
            <ProgressRing title={plan.title || t('statisticsKhatmah')} value={new Set(plan.reads.map(read => read.page)).size} total={plan.binding.totalPages} detail={t('statisticsKhatmah')} />
            <SeriesChart title={t('statisticsPages')} points={timeline(plan.reads.map(read => ({ date: read.date, value: 1 })))} unit={t('statisticsPages')} />
          </div>)}
          {wird?.lastCompletedDate && <div className="space-y-3 min-w-0">
            <ProgressRing title={t('statisticsWird')} value={wird.lastCompletedDate === today ? 1 : 0} total={1} detail={t('statisticsWirdDone', { date: date(wird.lastCompletedDate) })} />
            <p className="text-sm px-2">{t('statisticsWirdPosition')} · {t('statisticsQuranPosition', { surah: number(wird.currentPosition.surah), ayah: number(wird.currentPosition.ayah) })}</p>
          </div>}
          </div>
          <p className="text-xs text-text-muted leading-relaxed">{t('statisticsQuranHint')}</p>
        </StatisticsSection>}
      </div>
    )}
  </div>;
}
