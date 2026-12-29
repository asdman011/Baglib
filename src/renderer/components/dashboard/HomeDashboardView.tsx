'use client';
import { FeedbackSkeleton } from '../ui/FeedbackSkeleton';

import React, { useState, useEffect, useMemo, useCallback } from 'react';
import {
  LayoutDashboard,
  PanelTop,
  ExternalLink,
  SlidersHorizontal,
  Moon,
  CalendarDays,
  Heart,
  Plus,
  MoreHorizontal,
  Settings,
} from 'lucide-react';
import { useWorkspace } from '../context/WorkspaceContext';
import { openSettingsWindow } from '../../utils/settings-navigation';
import { addonsApi, useAddons } from '../features/useAddons';
import { FEED_OPEN_SCOPE_EVENT, queuePendingFeedScope } from '../../utils/feed-navigation';
import type { FeedItem } from '../../../shared/feed';
import { useAthan } from '../../hooks/useAthan';
import { ActiveReadsModule } from './ActiveReadsModule';
import { DashboardEssentialStats } from './DashboardEssentialStats';

import { TodayStudyPanel } from './TodayStudyPanel';
import { TodayFocus } from './TodayFocus';
import { StudyProgressPanel } from './StudyProgressPanel';
import { StudyRhythmSettings } from './StudyRhythm';
import { QuickNoteScratchpad } from './QuickNoteScratchpad';
import { DashboardCalendarModule } from './DashboardCalendarModule';
import { DashboardCustomizeModal } from './DashboardCustomizeModal';
import { DashboardSnoozeModal } from './DashboardSnoozeModal';
import { Modal } from '../ui/Modal';
import { openAddMaterial } from '../add-material/open';
import { calculateHijriDate } from '../../../shared/athan-calculator';
import {
  DEFAULT_DASHBOARD_MODULES,
  loadDashboardLayout,
  saveDashboardLayout,
  type DashboardModuleId,
  type DashboardModuleItem,
} from './dashboard-layout-config';

const LazyCoursesLeftModule = React.lazy(() =>
  import('../courses/CoursesLeft').then((m) => ({ default: m.CoursesLeftModule }))
);
const LazyReadingStatisticsModal = React.lazy(() =>
  import('../statistics/ReadingStatisticsModal').then((m) => ({ default: m.ReadingStatisticsModal }))
);
const LazyDashboardQuranCard = React.lazy(() =>
  import('./DashboardQuranCard').then((m) => ({ default: m.DashboardQuranCard }))
);
const LazyAthanDashboardModule = React.lazy(() =>
  import('./AthanDashboardModule').then((m) => ({ default: m.AthanDashboardModule }))
);
const LazyKhatmahDashboardModule = React.lazy(() =>
  import('./KhatmahDashboardModule').then((m) => ({ default: m.KhatmahDashboardModule }))
);
const LazyCompanionMiniWidget = React.lazy(() =>
  import('./KhatmahDashboardModule').then((m) => ({ default: m.CompanionMiniWidget }))
);
const LazyReadingAnalyticsModule = React.lazy(() =>
  import('./ReadingAnalyticsModule').then((m) => ({ default: m.ReadingAnalyticsModule }))
);
const LazyStudyInsightsModule = React.lazy(() =>
  import('./StudyInsightsModule').then((m) => ({ default: m.StudyInsightsModule }))
);

const headerGregorianFormatters = new Map<string, Intl.DateTimeFormat | null>();
const headerHijriFormatters = new Map<string, Intl.DateTimeFormat | null>();

function formatHeaderGregorian(date: Date, lang: string): string {
  const key = lang === 'ar' ? 'ar' : 'en';
  let fmt = headerGregorianFormatters.get(key);
  if (fmt === undefined) {
    try {
      fmt = new Intl.DateTimeFormat(key === 'ar' ? 'ar-EG' : 'en-US', {
        weekday: 'long',
        year: 'numeric',
        month: 'long',
        day: 'numeric',
      });
    } catch {
      fmt = null;
    }
    headerGregorianFormatters.set(key, fmt);
  }
  try {
    return fmt ? fmt.format(date) : date.toLocaleDateString();
  } catch {
    return date.toLocaleDateString();
  }
}

function formatHeaderHijri(date: Date, lang: string): string {
  const key = lang === 'ar' ? 'ar' : 'en';
  let fmt = headerHijriFormatters.get(key);
  if (fmt === undefined) {
    try {
      const locale = key === 'ar' ? 'ar-SA-u-ca-islamic-umalqura' : 'en-US-u-ca-islamic-umalqura';
      fmt = new Intl.DateTimeFormat(locale, {
        day: 'numeric',
        month: 'long',
        year: 'numeric',
      });
    } catch {
      fmt = null;
    }
    headerHijriFormatters.set(key, fmt);
  }
  if (fmt) {
    try {
      return fmt.format(date);
    } catch {}
  }
  const info = calculateHijriDate(date);
  return key === 'ar' ? info.formattedAr : info.formattedEn;
}

export function homeGreetingKey(
  now: Date,
  fajrTime?: string | null,
): 'dashGreetingNight' | 'dashGreetingMorning' | 'dashGreetingAfternoon' | 'dashGreetingEvening' {
  const minutes = now.getHours() * 60 + now.getMinutes();
  let fajrMinutes = 4 * 60;
  const match = typeof fajrTime === 'string' ? /^(\d{1,2}):(\d{2})$/.exec(fajrTime.trim()) : null;
  if (match) {
    const h = Number(match[1]);
    const m = Number(match[2]);
    if (h >= 0 && h <= 11 && m >= 0 && m <= 59) fajrMinutes = h * 60 + m;
  }
  if (minutes >= 22 * 60 || minutes < fajrMinutes) return 'dashGreetingNight';
  if (minutes < 12 * 60) return 'dashGreetingMorning';
  if (minutes < 17 * 60) return 'dashGreetingAfternoon';
  return 'dashGreetingEvening';
}

type AthanState = ReturnType<typeof useAthan>;

/**
 * Off by design (KEY-646, 14 Dec 2026): Today is only the Quran, hadith, prayer, books and cards for now.
 * The hidden numbers and modules keep their code; tests switch them back on to keep them covered.
 */
const SHOW_SECONDARY_SECTIONS_DEFAULT = false;

export const HomeDashboardView: React.FC<{ athanState?: AthanState; showSecondarySections?: boolean }> = ({
  athanState,
  showSecondarySections = SHOW_SECONDARY_SECTIONS_DEFAULT,
}) =>
  athanState ? (
    <DashboardContent athanState={athanState} showSecondarySections={showSecondarySections} />
  ) : (
    <StandaloneDashboard showSecondarySections={showSecondarySections} />
  );

function StandaloneDashboard({ showSecondarySections }: { showSecondarySections: boolean }) {
  const athanState = useAthan();
  return <DashboardContent athanState={athanState} showSecondarySections={showSecondarySections} />;
}

const DashboardContent: React.FC<{ athanState: AthanState; showSecondarySections: boolean }> = ({
  athanState,
  showSecondarySections: SHOW_SECONDARY_SECTIONS,
}) => {
  const { lang, dir, t, refreshBooks, setViewMode } = useWorkspace();
  const { loaded: addonsLoaded, isEnabled } = useAddons();
  const addonsReady = addonsLoaded || !addonsApi();
  const feedAddonEnabled = addonsReady && isEnabled('feed');
  const statisticsAddonEnabled = addonsReady && isEnabled('statistics');
  const quranAddonEnabled = addonsReady && isEnabled('quran');
  const athanAddonEnabled = addonsReady && isEnabled('athan');

  const [showCompanionTile, setShowCompanionTile] = useState<boolean>(false);
  const [isStatsModalOpen, setIsStatsModalOpen] = useState<boolean>(false);
  const [isCustomizeModalOpen, setIsCustomizeModalOpen] = useState<boolean>(false);
  const [isSnoozeModalOpen, setIsSnoozeModalOpen] = useState<boolean>(false);
  const [isRhythmModalOpen, setIsRhythmModalOpen] = useState<boolean>(false);
  const [currentStreak, setCurrentStreak] = useState<number>(0);
  const [modules, setModules] = useState<DashboardModuleItem[]>(DEFAULT_DASHBOARD_MODULES);
  const [raqaiqPreview, setRaqaiqPreview] = useState<FeedItem | null>(null);

  // Load layout preferences from settings store under 'dashboard.layout.v1'
  useEffect(() => {
    let alive = true;
    void loadDashboardLayout().then((state) => {
      if (alive && state?.modules) {
        setModules(state.modules);
      }
    });
    return () => {
      alive = false;
    };
  }, []);

  const handleUpdateLayout = useCallback(
    (nextModules: DashboardModuleItem[]) => {
      setModules(nextModules);
      void saveDashboardLayout({ version: 1, modules: nextModules });
    },
    []
  );

  // KEY-740: the streak and the Raqaiq preview show only in the hidden secondary sections or the companion tile, so
  // they aren't asked for at start (the Raqaiq query also opened the Feed database).
  const wantsStreak = SHOW_SECONDARY_SECTIONS || showCompanionTile;
  useEffect(() => {
    let alive = true;
    const api = typeof window !== 'undefined' ? window.electronAPI : undefined;
    if (wantsStreak && statisticsAddonEnabled && api?.statistics?.getStreakStats) {
      api.statistics
        .getStreakStats()
        .then((stats) => {
          if (alive && stats) {
            setCurrentStreak(stats.currentStreakDays || 0);
          }
        })
        .catch(() => {});
    }
    if (SHOW_SECONDARY_SECTIONS && feedAddonEnabled && api?.feed?.listItems) {
      api.feed
        .listItems({ smartView: 'raqaiq', unreadOnly: true, limit: 1 })
        .then((rows) => {
          if (alive && rows.length > 0) {
            setRaqaiqPreview(rows[0]);
          }
        })
        .catch(() => {});
    }
    return () => {
      alive = false;
    };
  }, [feedAddonEnabled, statisticsAddonEnabled, wantsStreak, SHOW_SECONDARY_SECTIONS]);

  // Today dual date: Gregorian & Hijri
  const today = useMemo(() => new Date(), []);

  const gregorianDateStr = useMemo(() => formatHeaderGregorian(today, lang), [today, lang]);
  const hijriDateStr = useMemo(() => formatHeaderHijri(today, lang), [today, lang]);

  // Greeting based on time of day (HOM-14: between 10 PM and Fajr, "Peace be upon you")
  const fajrTime = athanAddonEnabled ? athanState.snapshot?.times?.fajr : undefined;
  const greetingText = useMemo(() => t(homeGreetingKey(today, fajrTime)), [today, fajrTime, t]);

  const scrollToStudyRhythm = () => {
    const el = document.getElementById('dashboard-study-rhythm-section');
    if (el) {
      el.querySelector('details')?.setAttribute('open', '');
      el.scrollIntoView({ behavior: 'smooth' });
    } else {
      // KEY-309: the study rhythm module is hidden by default, so "Configure" opens its settings in a dialog.
      setIsRhythmModalOpen(true);
    }
  };

  // The prayer clock starts only when its add-on is on, so Home waits for it only then (KEY-879).
  if (!addonsReady || (athanAddonEnabled && !athanState.ready)) {
    return (
      <div className="flex-1 bg-canvas p-4" role="status">
        <FeedbackSkeleton />
      </div>
    );
  }

  // Render individual module component by id
  const renderModule = (id: DashboardModuleId) => {
    switch (id) {
      case 'today':
        return (
          <div key="today" data-dashboard-item="today" className="@container col-span-full">
            <TodayStudyPanel />
          </div>
        );
      case 'calendar':
        return (
          <div key="calendar" data-dashboard-item="calendar" className="@container col-span-full xl:col-span-1">
            <DashboardCalendarModule />
          </div>
        );
      case 'readingGoals':
        return (
          <div key="readingGoals" data-dashboard-item="readingGoals" className="@container col-span-full xl:col-span-1">
            <React.Suspense fallback={<FeedbackSkeleton />}>
              <LazyReadingAnalyticsModule
                onStreakLoaded={setCurrentStreak}
                onOpenFullStatsModal={() => setIsStatsModalOpen(true)}
              />
            </React.Suspense>
          </div>
        );
      case 'activeReads':
        return (
          <div key="activeReads" data-dashboard-item="activeReads" className="@container col-span-full xl:col-span-1">
            <ActiveReadsModule onOpenImportWizard={() => openAddMaterial()} />
          </div>
        );
      case 'studyProgress':
        return (
          <div key="studyProgress" data-dashboard-item="studyProgress" className="@container col-span-full xl:col-span-1">
            <StudyProgressPanel />
          </div>
        );
      case 'studyInsights':
        return (
          <div key="studyInsights" data-dashboard-item="studyInsights" className="@container col-span-full xl:col-span-1">
            <React.Suspense fallback={<FeedbackSkeleton />}>
              <LazyStudyInsightsModule />
            </React.Suspense>
          </div>
        );
      case 'scratchpad':
        return (
          <div key="scratchpad" data-dashboard-item="scratchpad" className="@container col-span-full xl:col-span-1">
            <QuickNoteScratchpad />
          </div>
        );
      case 'athan':
        if (!athanAddonEnabled) return null;
        return (
          <div key="athan" data-dashboard-item="athan" className="@container col-span-full xl:col-span-1">
            <React.Suspense fallback={<FeedbackSkeleton />}>
              <LazyAthanDashboardModule
                snapshot={athanState.snapshot}
                activeAlert={athanState.activeAlert}
                syncing={athanState.syncing}
                statusMessage={athanState.statusMessage}
                onUpdateSettings={athanState.updateSettings}
                onDetectLocation={athanState.detectLocation}
                onSyncMawaqit={athanState.syncMawaqit}
                onTriggerTestAlert={athanState.triggerTestAlert}
                onDismissAlert={athanState.dismissAlert}
                onOpenSnooze={() => setIsSnoozeModalOpen(true)}
              />
            </React.Suspense>
          </div>
        );
      case 'khatmah':
        return (
          <div key="khatmah" data-dashboard-item="khatmah" className="@container col-span-full xl:col-span-1">
            <React.Suspense fallback={<FeedbackSkeleton />}>
              <LazyKhatmahDashboardModule onOpenQuranKhatmah={() => setViewMode('quran')} />
            </React.Suspense>
          </div>
        );
      case 'courses':
        return (
          <div key="courses" data-dashboard-item="courses" className="@container col-span-full xl:col-span-1">
            <React.Suspense fallback={<FeedbackSkeleton />}>
              <LazyCoursesLeftModule />
            </React.Suspense>
          </div>
        );
      case 'studyRhythm':
        return (
          <div
            key="studyRhythm"
            id="dashboard-study-rhythm-section"
            data-dashboard-item="studyRhythm"
            className="@container col-span-full"
          >
            <StudyRhythmSettings />
          </div>
        );
      default:
        return null;
    }
  };

  return (
    <div
      data-dashboard-view
      aria-label={t('dashboardTitle')}
      // KEY-871: the space at the end lets the last buttons scroll clear of the assistant's round button.
      className="flex-1 flex flex-col min-h-0 overflow-y-auto bg-canvas/40 p-3 pb-28 sm:p-5 sm:pb-28 space-y-4"
      dir={dir}
    >
      <span className="sr-only">{t('dashboardSubtitle')}</span>
      {/* Calm Home Header: Greeting, Dual Gregorian & Hijri Date, Controls */}
      <div className="flex flex-wrap items-center justify-between gap-3 border-b border-border pb-3">
        <div className="flex min-w-0 items-center gap-3.5">
          <div className="w-11 h-11 rounded-2xl bg-primary/10 border border-primary/20 flex items-center justify-center text-primary-text shrink-0 shadow-xs">
            <LayoutDashboard className="w-5 h-5" />
          </div>
          <div className="min-w-0">
            <div className="flex flex-wrap items-baseline gap-2">
              <h1
                className={`text-base sm:text-lg font-bold text-text leading-snug ${
                  lang === 'ar' ? 'font-sans' : 'font-display'
                }`}
              >
                {greetingText}
              </h1>
              <span className="text-xs text-text-muted hidden sm:inline">
                {t('dashGreetingGeneral')}
              </span>
            </div>

            {/* Dual Dates: Gregorian and Hijri */}
            <div className="flex flex-wrap items-center gap-1.5 text-xs text-text-muted mt-0.5">
              <CalendarDays className="w-3.5 h-3.5 text-text-muted shrink-0" />
              <span className="font-medium text-text">{gregorianDateStr}</span>
              <span className="text-text-muted/60">{t('dashDualDateSeparator')}</span>
              <span
                data-header-hijri-date
                className="font-medium text-primary-text bg-primary/10 px-2 py-0.5 rounded-md border border-primary/20"
              >
                {hijriDateStr}
              </span>
            </div>
          </div>
        </div>

        {/* KEY-646: one quiet action in the header; the other controls live under More. */}
        <div className="flex items-center gap-2">
          <button
            type="button"
            data-dashboard-add-book
            onClick={() => openAddMaterial()}
            className="px-3 py-1.5 rounded-xl text-xs font-semibold bg-surface hover:bg-surface-raised border border-border text-text transition-colors flex items-center gap-1.5 cursor-pointer"
          >
            <Plus aria-hidden="true" className="w-3.5 h-3.5 text-text-muted" />
            <span>{t('todayAddBook')}</span>
          </button>
          <details data-dashboard-more-menu className="relative">
            <summary
              aria-label={t('todayMoreActions')}
              title={t('todayMoreActions')}
              className="list-none [&::-webkit-details-marker]:hidden px-2 py-1.5 rounded-xl border border-border bg-surface hover:bg-surface-raised text-text-muted hover:text-text cursor-pointer flex items-center"
            >
              <MoreHorizontal aria-hidden="true" className="w-4 h-4" />
            </summary>
            <div
              className="absolute end-0 z-20 mt-2 w-64 rounded-2xl border border-border bg-surface p-2 shadow-lg flex flex-col gap-1.5 [&>button]:w-full [&>button]:justify-start"
              onClick={(event) => event.currentTarget.closest("details")?.removeAttribute("open")}
            >
          {/* Customize Layout Button: it arranges the hidden modules, so it hides with them. */}
          {SHOW_SECONDARY_SECTIONS && <button
            type="button"
            data-dashboard-customize-btn
            onClick={() => setIsCustomizeModalOpen(true)}
            className="px-3 py-1.5 rounded-xl text-xs font-bold bg-surface hover:bg-surface-raised border border-border text-text transition-all flex items-center gap-1.5 cursor-pointer shadow-xs"
          >
            <SlidersHorizontal className="w-3.5 h-3.5 text-text-muted" />
            <span>{t('dashCustomizeLayout')}</span>
          </button>}

          {/* Prayer Snooze Button (Links to KEY-239 Snooze); it belongs to the Prayer times add-on (KEY-879). */}
          {athanAddonEnabled && <button
            type="button"
            data-dashboard-snooze-btn
            onClick={() => setIsSnoozeModalOpen(true)}
            className="px-3 py-1.5 rounded-xl text-xs font-bold bg-surface hover:bg-surface-raised border border-border text-text transition-all flex items-center gap-1.5 cursor-pointer shadow-xs"
          >
            <Moon className="w-3.5 h-3.5 text-primary-text" />
            <span>{t('dashPrayerSnoozeBtn')}</span>
          </button>}

          <button
            type="button"
            onClick={() => setShowCompanionTile((prev) => !prev)}
            className={`px-3 py-1.5 rounded-xl text-xs font-bold border transition-all flex items-center gap-1.5 cursor-pointer ${
              showCompanionTile
                ? 'bg-primary/15 border-primary/40 text-primary-text'
                : 'bg-surface border-border text-text-muted hover:text-text'
            }`}
          >
            <PanelTop className="w-3.5 h-3.5" />
            <span>
              {showCompanionTile
                ? t('dashboardCompanionWidgetActive')
                : t('dashboardCompanionWidgetBtn')}
            </span>
          </button>

          {/* The desktop window is opened and closed by the Prayer times add-on, so it goes with it (KEY-879). */}
          {athanAddonEnabled && <button
            type="button"
            data-dashboard-popout-btn
            onClick={() => {
              void athanState.toggleMiniWidget();
            }}
            className="px-3 py-1.5 rounded-xl text-xs font-bold bg-surface hover:bg-surface-raised border border-border text-text-muted hover:text-text transition-all flex items-center gap-1.5 cursor-pointer"
          >
            <ExternalLink className="w-3.5 h-3.5" />
            <span>{t('dashboardPopoutMiniWindow')}</span>
          </button>}

          <div className="my-0.5 border-t border-border" />
          <button
            type="button"
            data-screen-settings-entry="today"
            onClick={() => openSettingsWindow({ section: 'today' })}
            className="px-3 py-1.5 rounded-xl text-xs font-bold bg-surface hover:bg-surface-raised border border-border text-text transition-all flex items-center gap-1.5 cursor-pointer"
          >
            <Settings className="w-3.5 h-3.5 text-text-muted" aria-hidden="true" />
            <span>{t('settingsForThisScreen')}</span>
          </button>
            </div>
          </details>
        </div>
      </div>

      {/* Optional Companion Summary Tile */}
      {showCompanionTile && (
        <React.Suspense fallback={null}>
          <LazyCompanionMiniWidget
            prayerSnapshot={athanAddonEnabled ? athanState.snapshot : null}
            readingStreakDays={currentStreak}
            onClose={() => setShowCompanionTile(false)}
            onPopoutDesktop={athanAddonEnabled ? () => {
              void athanState.toggleMiniWidget();
            } : undefined}
          />
        </React.Suspense>
      )}

      <TodayFocus
        onAddBooks={() => openAddMaterial()}
        quran={
          quranAddonEnabled ? (
            <React.Suspense fallback={null}>
              <LazyDashboardQuranCard />
            </React.Suspense>
          ) : null
        }
        prayer={athanAddonEnabled ? athanState.snapshot : null}
        scratchpad={<QuickNoteScratchpad fill />}
      />

      {/* KEY-646 (14 Dec 2026, Ammar): Today shows only its cards for now. The numbers, the Raqaiq
          preview and the optional modules stay in the code, hidden, until they have a clear use. */}
      {SHOW_SECONDARY_SECTIONS && (
      <div data-dashboard-secondary className="space-y-4 border-t border-border pt-4">
      <DashboardEssentialStats />

      {raqaiqPreview && (
        <div className="rounded-2xl border border-amber-500/25 bg-amber-500/5 px-4 py-3 flex flex-wrap items-center justify-between gap-3">
          <div className="flex items-center gap-3 min-w-0">
            <Heart className="w-4 h-4 text-amber-600 dark:text-amber-400 shrink-0" />
            <div className="min-w-0 text-start">
              <div className="text-[11px] font-bold text-amber-700 dark:text-amber-300">
                {t('feedRaqaiqDashboardTitle')}
              </div>
              <div className="text-xs font-semibold text-text truncate" dir="auto">
                {raqaiqPreview.title}
              </div>
            </div>
          </div>
          <button
            type="button"
            onClick={() => {
              const payload = {
                scope: { smartView: 'raqaiq' as const },
                item: raqaiqPreview,
              };
              queuePendingFeedScope(payload);
              setViewMode('feed');
              window.dispatchEvent(
                new CustomEvent(FEED_OPEN_SCOPE_EVENT, { detail: payload }),
              );
            }}
            className="rounded-xl border border-amber-500/30 bg-surface px-3 py-1.5 text-xs font-bold text-text hover:border-amber-500 transition-colors cursor-pointer shrink-0"
          >
            {t('feedRaqaiqDashboardAction')}
          </button>
        </div>
      )}

      {/* Reorderable & Customizable Module Grid (Stacks in 1 column at 480px) */}
      <div
        data-dashboard-modules-grid
        className="grid grid-cols-1 xl:grid-cols-2 gap-4 items-start"
      >
        {modules
          .filter((m) => m.visible)
          .map((m) => renderModule(m.id))}
      </div>
      </div>
      )}

      {/* Customize Modules Modal */}
      {isCustomizeModalOpen && (
        <DashboardCustomizeModal
          isOpen={isCustomizeModalOpen}
          onClose={() => setIsCustomizeModalOpen(false)}
          modules={modules}
          onChange={handleUpdateLayout}
        />
      )}

      {/* Prayer & Wird Snooze Modal (KEY-239 link) */}
      {isSnoozeModalOpen && (
        <DashboardSnoozeModal
          isOpen={isSnoozeModalOpen}
          onClose={() => setIsSnoozeModalOpen(false)}
          onOpenSettings={scrollToStudyRhythm}
        />
      )}
      {isRhythmModalOpen && (
        <Modal open onClose={() => setIsRhythmModalOpen(false)} title={t('rhythmSettings')} size="lg">
          <div data-dashboard-rhythm-modal><StudyRhythmSettings defaultOpen /></div>
        </Modal>
      )}

      {/* Full Reading Statistics Modal */}
      {isStatsModalOpen && (
        <React.Suspense fallback={null}>
          <LazyReadingStatisticsModal
            isOpen={isStatsModalOpen}
            onClose={() => setIsStatsModalOpen(false)}
            lang={lang}
          />
        </React.Suspense>
      )}
    </div>
  );
};
