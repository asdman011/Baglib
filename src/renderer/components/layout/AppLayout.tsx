'use client';

import { PanelResizer } from './PanelResizer';
import { CompanionNotePane, CompanionToggle, isCompanionShortcut, useCompanionPane } from '../notes/CompanionNotePane';
import { COMPANION_OPEN } from '../../utils/companion-context';
import React from 'react';
import { Titlebar } from './Titlebar';
import { TopChrome, useTopChrome } from './TopChrome';
import { ActionOverlays } from '../actions/ActionOverlays';
import { AssistantProvider } from '../context/AssistantContext';
import { MANUSCRIPT_OPEN_EVENT } from '../../../shared/manuscript-transfer';
import { StudyRhythmLayer } from '../dashboard/StudyRhythm';
import { NotificationCenter } from './NotificationCenter';
import { SupportSheet } from './SupportSheet';
import { HomeDashboardView } from '../dashboard/HomeDashboardView';
import { QuotaWarningBanner } from './QuotaWarningBanner';
import { GlobalSearchActionBridge } from '../search/GlobalSearchActionBridge';
import {
  useTabs,
  useTabView,
  useThemeLanguage,
  useWorkspaceOverlayActions,
  useWorkspaceShellFlags,
  type WorkspaceViewMode,
} from '../context/WorkspaceContext';
import { currentLocation, findTab } from '../../../shared/workspace-tabs';
import { WorkspaceTabPanels, WorkspaceTabRow, useWorkspaceTabShortcuts } from './WorkspaceTabs';
import { useAthan } from '../../hooks/useAthan';
import { QURAN_OPEN_EVENT } from '../../utils/quran-navigation';
import { LECTURE_OPEN_EVENT } from '../../utils/lecture-navigation';
import { PATHWAY_OPEN_EVENT } from '../../utils/pathway-navigation';
import { LIBRARY_SERIES_OPEN } from '../../libs/library-series';
import { STUDY_NOTE_OPEN } from '../../utils/study-navigation';
import { FEED_OPEN_URL_EVENT } from '../../../shared/feed';
import { TourHost } from '../tours/TourHost';
import { useAppCloseBridge } from '../../utils/close-guard';
import { StudyDeepLinkBridge } from '../notes/StudyDeepLinkBridge';
import { BoardMigrationBanner } from '../notes/BoardMigrationBanner';
import { NewListDialogHost } from '../lists/PersonalListControls';
import { StartupSplash } from '../StartupSplash';
import { AddonsProvider, useAddons } from '../features/useAddons';
import { AddonRequiredCard } from '../features/AddonRequiredCard';
import { openSettingsWindow } from '../../utils/settings-navigation';
import { addonForView, isAddonEnabled } from '../../../shared/addons';
import {
  DeferredAppLockHost,
  DeferredBookRevisionHost,
  DeferredCommandPalette,
  DeferredDictionaryHost,
  DeferredExplainBackHost,
  DeferredGlobalAssistant,
  DeferredKnowledgeCardLayer,
  DeferredMemoriseHost,
  DeferredQuickNoteFrameHost,
  DeferredQuickNoteModal,
  DeferredSearchHubModal,
  DeferredSendToManuscriptDialog,
} from './DeferredOverlays';
import { ATHAN_STOP_EVENT } from '../../../shared/quiet-times';
import { ReadinessAlert } from './ReadinessAlert';
import { installRendererCrashLog } from '../../utils/renderer-crash-log';
const QuietLockGate = React.lazy(() => import('../security/QuietLockGate').then(m => ({ default: m.QuietLockGate })));

// Lazy-loaded secondary views to dramatically accelerate initial application boot time (<1.5s cold compilation)
const SettingsDirectory = React.lazy(() => import('./SettingsDirectory').then(module => ({ default: module.SettingsDirectory })));
const CompanionMiniWidget = React.lazy(() => import('../dashboard/KhatmahDashboardModule').then(module => ({ default: module.CompanionMiniWidget })));
const ResearchEditorView = React.lazy(() => import('../research/ResearchEditorView').then(module => ({ default: module.ResearchEditorView })));
const ResearchEditorUnavailable = React.lazy(() => import('../research/ResearchEditorUnavailable').then(module => ({ default: module.ResearchEditorUnavailable })));
const StatisticsWorkspace = React.lazy(() => import('../statistics/StatisticsWorkspace').then(module => ({ default: module.StatisticsWorkspace })));
const LibraryGridView = React.lazy(() =>
  import('../library/LibraryGridView').then((m) => ({ default: m.LibraryGridView }))
);
const FullPageBookReader = React.lazy(() =>
  import('../reader/FullPageBookReader').then((m) => ({ default: m.FullPageBookReader }))
);
const SunnahView = React.lazy(() =>
  import('../sunnah/SunnahView').then((m) => ({ default: m.SunnahView }))
);
const IslamicStudiesHub = React.lazy(() => import('../islamic/IslamicStudiesHub').then(module => ({ default: module.IslamicStudiesHub })));
const BayanView = React.lazy(() => import('../poetry/BayanView').then(module => ({ default: module.BayanView })));
const CourseraView = React.lazy(() => import('../courses/CourseraView').then(module => ({ default: module.CourseraView })));
const FeedView = React.lazy(() => import('../feed/FeedView').then(module => ({ default: module.FeedView })));
const KnowledgeCardsView = React.lazy(() => import('../knowledge/KnowledgeCardsView').then(module => ({ default: module.KnowledgeCardsView })));
const LecturesView = React.lazy(() => import('../lectures/LecturesView').then(module => ({ default: module.LecturesView })));
const PathwaysView = React.lazy(() => import('../dashboard/PathwaysView').then(module => ({ default: module.PathwaysView })));
const StudyPlannerView = React.lazy(() => import('../dashboard/StudyPlannerView').then(module => ({ default: module.StudyPlannerView })));
const QuranView = React.lazy(() =>
  import('../quran/QuranView').then((m) => ({ default: m.QuranView }))
);
const NotesOverviewView = React.lazy(() =>
  import('../notes/NotesOverviewView').then((m) => ({ default: m.NotesOverviewView }))
);
const CategoriesOverviewView = React.lazy(() =>
  import('../categories/CategoriesOverviewView').then((m) => ({ default: m.CategoriesOverviewView }))
);

const subscribeWindowMode = () => () => {};
// Small/dedicated widget windows: companion overlay, planner (KEY-469), search (KEY-581), and Settings (KEY-679).
const readWindowMode = () => ['companion', 'planner', 'search', 'settings'].includes(new URLSearchParams(window.location.search).get('widget') ?? '');
const PlannerMiniWidget = React.lazy(() => import('../dashboard/PlannerMiniWidget').then(m => ({ default: m.PlannerMiniWidget })));
const SearchMiniWidget = React.lazy(() => import('../search/SearchMiniWidget').then(m => ({ default: m.SearchMiniWidget })));
const serverWindowMode = () => null;

const AthanStateContext = React.createContext<ReturnType<typeof useAthan> | null>(null);

const AthanStateProvider: React.FC<{ enabled: boolean; children: React.ReactNode }> = ({ enabled, children }) => {
  const athanState = useAthan(enabled);
  const stopAthan = athanState.stopAudio;
  React.useEffect(() => {
    window.addEventListener(ATHAN_STOP_EVENT, stopAthan);
    return () => window.removeEventListener(ATHAN_STOP_EVENT, stopAthan);
  }, [stopAthan]);
  return (
    <AthanStateContext.Provider value={athanState}>
      {children}
    </AthanStateContext.Provider>
  );
};

const DashboardWithAthan: React.FC = () => {
  const athanState = React.useContext(AthanStateContext)!;
  return <HomeDashboardView athanState={athanState} />;
};

const StudyPlannerWithAthan: React.FC = () => {
  const athanState = React.useContext(AthanStateContext)!;
  return <StudyPlannerView adjustment={athanState.snapshot?.settings.hijriAdjustmentDays || 0} />;
};

const SettingsDirectoryWithAthan: React.FC = () => {
  const athanState = React.useContext(AthanStateContext)!;
  return <SettingsDirectory athan={athanState} standalone />;
};

const CompanionMiniWidgetWithAthan: React.FC<{ readingStreakDays: number }> = ({ readingStreakDays }) => {
  const athanState = React.useContext(AthanStateContext)!;
  return (
    <CompanionMiniWidget
      prayerSnapshot={athanState.snapshot}
      readingStreakDays={readingStreakDays}
      isFramelessWindow
      onClose={() => {
        void athanState.toggleMiniWidget();
      }}
    />
  );
};

const AthanShellOverlays: React.FC<{ athanEnabled: boolean }> = ({ athanEnabled }) => {
  const { t } = useThemeLanguage();
  const athanState = React.useContext(AthanStateContext)!;
  return (
    <>
      {athanEnabled && (athanState.isPlayingAudio || athanState.audioFailed) && (
        <div role="status" className="absolute bottom-4 end-4 z-[90] rounded-xl border border-subtle bg-surface p-3 text-sm shadow-lg max-w-sm">
          {athanState.audioFailed && <p>{t('athanPlaybackFailed')}</p>}
          <button type="button" className="underline p-2" onClick={athanState.stopAudio}>{t('athanStopAudio')}</button>
          {athanState.audioFailed && <button type="button" className="underline p-2" onClick={athanState.retryAudio}>{t('athanRetryAudio')}</button>}
        </div>
      )}
      <StudyRhythmLayer snapshot={athanState.snapshot} />
    </>
  );
};

/** KEY-384: the assistant's state sits above every view, so its conversation survives tab changes. */
export const AppLayout: React.FC = () => {
  React.useEffect(() => installRendererCrashLog(), []);
  return (
    <AddonsProvider>
      <AssistantProvider>
        <AppLayoutAthanHost />
        <DeferredAppLockHost />
        {/* KEY-606: the prayer-time / quiet-time lock, in every BagLib window. */}
        <React.Suspense fallback={null}><QuietLockGate /></React.Suspense>
      </AssistantProvider>
    </AddonsProvider>
  );
};

const AppLayoutAthanHost: React.FC = () => {
  const { loaded: addonsLoaded, isEnabled: isAddonOn } = useAddons();
  const isCompanionWindow = React.useSyncExternalStore(subscribeWindowMode, readWindowMode, serverWindowMode);
  const widgetMode = isCompanionWindow && typeof window !== 'undefined' ? new URLSearchParams(window.location.search).get('widget') : null;
  const isSettingsWindow = widgetMode === 'settings';
  const athanEnabled = (isCompanionWindow === false || isSettingsWindow) && addonsLoaded && isAddonOn('athan');
  return (
    <AthanStateProvider enabled={athanEnabled}>
      <AppLayoutContent />
    </AthanStateProvider>
  );
};

const AppLayoutContent: React.FC = () => {
  const { dir, t, theme, lang, localeReady } = useThemeLanguage();
  const { researchEditorAvailable } = useWorkspaceShellFlags();
  const { setIsSupportSheetOpen } = useWorkspaceOverlayActions();
  const { viewMode, setViewMode } = useTabView();
  const { enabledMap, loaded: addonsLoaded, isEnabled: isAddonOn } = useAddons();
  const { state: tabsState, navigate: navigateTab } = useTabs();
  const activeTabId = tabsState.activeId ?? tabsState.tabs[0]?.id ?? 'tab-1';
  const activeTabIdRef = React.useRef(activeTabId);
  const tabsStateRef = React.useRef(tabsState);
  React.useEffect(() => {
    activeTabIdRef.current = activeTabId;
    tabsStateRef.current = tabsState;
  }, [activeTabId, tabsState]);
  // KEY-512: a lecture playing in a Coursera tab ends when the tab is closed; a tab in the background plays on.
  const courseraTab = React.useRef<string | null>(null);
  React.useEffect(() => {
    const showing = tabsState.tabs.find(tab => currentLocation(tab).view === 'coursera');
    if (showing) courseraTab.current = showing.id;
    else if (courseraTab.current && !tabsState.tabs.some(tab => tab.id === courseraTab.current)) {
      courseraTab.current = null;
      if (addonsLoaded && isAddonOn('courses')) {
        void window.electronAPI?.courses?.viewClose?.();
      }
    }
    const showingFeed = tabsState.tabs.find(tab => currentLocation(tab).view === 'feed');
    if (!showingFeed && addonsLoaded && isAddonOn('feed')) {
      void window.electronAPI?.feed?.browserClose?.().catch(() => {});
    }
  }, [tabsState.tabs, addonsLoaded, isAddonOn]);
  useAppCloseBridge();
  // KEY-419/420: browser tab shortcuts and back/forward for the focused tab.
  useWorkspaceTabShortcuts();
  // The companion note pane (decision S10) sits beside these views and keeps its note while you move between them.
  const companion = useCompanionPane();
  const companionViews: string[] = ['reader', 'quran', 'sunnah', 'bayan', 'lectures', 'coursera'];
  // A view can ask for the companion note pane, e.g. Coursera's "clip to note" (KEY-461).
  const openCompanion = companion.open ? null : companion.toggle;
  React.useEffect(() => {
    if (!openCompanion) return;
    window.addEventListener(COMPANION_OPEN, openCompanion);
    return () => window.removeEventListener(COMPANION_OPEN, openCompanion);
  }, [openCompanion]);
  React.useEffect(() => {
    const key = (event: KeyboardEvent) => {
      if (event.defaultPrevented) return;
      if (isCompanionShortcut(event) && companionViews.includes(viewMode)) { event.preventDefault(); companion.toggle(); }
    };
    window.addEventListener('keydown', key);
    return () => window.removeEventListener('keydown', key);
  });
  const [showSplash, setShowSplash] = React.useState<boolean>(true);
  const handleSplashComplete = React.useCallback(() => setShowSplash(false), []);
  const isCompanionWindow = React.useSyncExternalStore(subscribeWindowMode, readWindowMode, serverWindowMode);
  const widgetMode = isCompanionWindow && typeof window !== 'undefined' ? new URLSearchParams(window.location.search).get('widget') : null;
  const isSettingsWindow = widgetMode === 'settings';
  React.useEffect(() => {
    if (isCompanionWindow !== false || showSplash) return;
    let cancelled = false;
    const warm = () => {
      if (cancelled) return;
      void import('../../libs/reader/pdf-view-document').then(module => {
        if (!cancelled) module.warmPdfRasterHost();
      }).catch(() => undefined);
    };
    if (typeof window.requestIdleCallback === 'function') {
      const idle = window.requestIdleCallback(warm, { timeout: 3000 });
      return () => { cancelled = true; window.cancelIdleCallback(idle); };
    }
    const timer = setTimeout(warm, 1500);
    return () => { cancelled = true; clearTimeout(timer); };
  }, [isCompanionWindow, showSplash]);
  // KEY-419: each tab renders the screen for its own view inside its own TabScope.
  const renderView = React.useCallback((view: WorkspaceViewMode) => {
    const requiredAddon = addonForView(view);
    if (requiredAddon && !isAddonEnabled(enabledMap, requiredAddon.id)) {
      return <AddonRequiredCard addonId={requiredAddon.id} />;
    }
    return (
      <React.Suspense fallback={<div className="flex-1 bg-canvas" />}>
        {view === 'dashboard' && <DashboardWithAthan />}
        {view === 'statistics' && <StatisticsWorkspace />}
        {view === 'planner' && <StudyPlannerWithAthan />}
        {view === 'pathways' && <PathwaysView />}
        {view === 'lectures' && <LecturesView />}
        {view === 'coursera' && <CourseraView />}
        {view === 'islamic' && <IslamicStudiesHub />}
        {view === 'quran' && <QuranView />}
        {view === 'sunnah' && <SunnahView />}
        {view === 'bayan' && <BayanView />}
        {view === 'library' && <LibraryGridView />}
        {view === 'feed' && <FeedView />}
        {view === 'categories' && <CategoriesOverviewView />}
        {view === 'reader' && <FullPageBookReader />}
        {view === 'notes-editor' && (researchEditorAvailable ? <ResearchEditorView /> : <ResearchEditorUnavailable />)}
        {view === 'notes' && <NotesOverviewView />}
        {view === 'cards' && <KnowledgeCardsView />}
        {view === 'settings' && <DashboardWithAthan />}
      </React.Suspense>
    );
  }, [researchEditorAvailable, enabledMap]);
  const [widgetStreak, setWidgetStreak] = React.useState(0);
  React.useEffect(() => {
    if (!isCompanionWindow || !addonsLoaded || !isAddonOn('statistics')) return;
    let alive = true;
    void window.electronAPI?.statistics?.getStreakStats().then(stats => { if (alive) setWidgetStreak(stats.currentStreakDays || 0); }).catch(() => {});
    return () => { alive = false; };
  }, [isCompanionWindow, addonsLoaded, isAddonOn]);

  React.useEffect(() => {
    const handleWindowDragOver = (e: DragEvent) => {
      e.preventDefault();
    };
    const handleWindowDrop = (e: DragEvent) => {
      e.preventDefault();
    };
    const openForTab = (view: Parameters<typeof setViewMode>[0], event?: Event) => {
      const targetTabId = (event as CustomEvent<{ tabId?: string }> | undefined)?.detail?.tabId;
      if (targetTabId) {
        const targetTab = findTab(tabsStateRef.current, targetTabId);
        if (targetTab && currentLocation(targetTab).view === view) return;
        if (targetTabId !== activeTabIdRef.current) {
          navigateTab(targetTabId, { view, title: '' });
          return;
        }
      }
      setViewMode(view);
    };
    const handleQuranOpen = (event: Event) => openForTab('quran', event);
    const handleNoteOpen = (event: Event) => openForTab('notes', event);
    const handleSunnahOpen = (event: Event) => openForTab('sunnah', event);
    const handlePoetryOpen = (event: Event) => openForTab('bayan', event);
    const handleManuscriptOpen = (event: Event) => openForTab('notes-editor', event);
    window.addEventListener(MANUSCRIPT_OPEN_EVENT, handleManuscriptOpen);

    window.addEventListener('dragover', handleWindowDragOver);
    window.addEventListener('drop', handleWindowDrop);
    window.addEventListener(QURAN_OPEN_EVENT, handleQuranOpen);
    window.addEventListener(STUDY_NOTE_OPEN, handleNoteOpen);
    window.addEventListener('baglib:sunnah-open', handleSunnahOpen);
    const handleLectureOpen = (event: Event) => openForTab('lectures', event);
    window.addEventListener(LECTURE_OPEN_EVENT, handleLectureOpen);
    const handlePathwayOpen = (event: Event) => openForTab('pathways', event);
    window.addEventListener(PATHWAY_OPEN_EVENT, handlePathwayOpen);
    const handleSeriesOpen = (event: Event) => openForTab('library', event);
    window.addEventListener(LIBRARY_SERIES_OPEN, handleSeriesOpen);
    const handleFeedUrlOpen = (event: Event) => openForTab('feed', event);
    window.addEventListener(FEED_OPEN_URL_EVENT, handleFeedUrlOpen);
    const handleOpenSettingsPanel = (event: Event) => {
      const panel = (event as CustomEvent<string>).detail;
      openSettingsWindow(typeof panel === 'string' && panel ? { panel } : undefined);
    };
    window.addEventListener('baglib:open-settings-panel', handleOpenSettingsPanel);
    const handleOpenSupport = () => setIsSupportSheetOpen(true);
    window.addEventListener('baglib:open-support', handleOpenSupport);
    window.addEventListener('baglib:poetry-open', handlePoetryOpen);
    const offSettingsAction = isCompanionWindow === false
      ? window.electronAPI?.settingsWindow?.onAction?.(action => {
          if (action.type === 'replay-tour') window.dispatchEvent(new Event('baglib:replay-tour'));
          else if (action.type === 'first-run') window.dispatchEvent(new Event('baglib:first-run'));
          else if (action.type === 'open-support') setIsSupportSheetOpen(true);
          else if (action.type === 'open-view') setViewMode(action.view as WorkspaceViewMode);
        })
      : undefined;
    return () => {
      window.removeEventListener('dragover', handleWindowDragOver);
      window.removeEventListener('drop', handleWindowDrop);
      window.removeEventListener(QURAN_OPEN_EVENT, handleQuranOpen);
      window.removeEventListener(STUDY_NOTE_OPEN, handleNoteOpen);
      window.removeEventListener('baglib:sunnah-open', handleSunnahOpen);
      window.removeEventListener(MANUSCRIPT_OPEN_EVENT, handleManuscriptOpen);
      window.removeEventListener(LECTURE_OPEN_EVENT, handleLectureOpen);
      window.removeEventListener(PATHWAY_OPEN_EVENT, handlePathwayOpen);
      window.removeEventListener(LIBRARY_SERIES_OPEN, handleSeriesOpen);
      window.removeEventListener(FEED_OPEN_URL_EVENT, handleFeedUrlOpen);
      window.removeEventListener('baglib:open-settings-panel', handleOpenSettingsPanel);
      window.removeEventListener('baglib:open-support', handleOpenSupport);
      window.removeEventListener('baglib:poetry-open', handlePoetryOpen);
      offSettingsAction?.();
    };
  }, [setViewMode, navigateTab, isCompanionWindow, setIsSupportSheetOpen]);

  // KEY-751: the titlebar and the tabs bar; the tabs bar is hidden until the pointer comes up to it.
  const topChrome = useTopChrome(viewMode);

  if (isCompanionWindow === null || !localeReady) return <div className="h-screen w-screen bg-canvas" suppressHydrationWarning />;
  if (isSettingsWindow) {
    return (
      <div className="h-screen w-screen overflow-hidden bg-canvas text-main flex flex-col font-sans" dir={dir} suppressHydrationWarning>
        <React.Suspense fallback={<div className="h-screen w-screen bg-canvas" />}>
          <SettingsDirectoryWithAthan />
        </React.Suspense>
      </div>
    );
  }
  if (isCompanionWindow && widgetMode === 'planner') {
    return <React.Suspense fallback={<div className="h-screen w-screen bg-canvas" />}><PlannerMiniWidget /></React.Suspense>;
  }
  if (isCompanionWindow && widgetMode === 'search') {
    return <React.Suspense fallback={<div className="h-screen w-screen bg-canvas" />}><SearchMiniWidget /></React.Suspense>;
  }
  if (isCompanionWindow) {
    return (
      <div className="h-screen w-screen overflow-hidden bg-canvas text-main p-2 flex flex-col justify-center select-none font-sans" dir={dir} suppressHydrationWarning>
        <React.Suspense fallback={<div className="h-screen w-screen bg-canvas" />}>
          <CompanionMiniWidgetWithAthan readingStreakDays={widgetStreak} />
        </React.Suspense>
      </div>
    );
  }

  return (
    <div
      data-app-shell
      className="flex flex-col h-screen w-screen overflow-hidden bg-canvas text-main select-none font-sans relative"
      dir={dir}
      // KEY-419/420/473/751: the full-page reader starts below the bars that keep their place: the titlebar (3rem) and,
      // when the reader keeps it shown, the tab row (2.5rem, with the back/forward arrows). A hidden tabs bar slides over it.
      style={{ '--workspace-reader-top': `${topChrome.layout.reservedRem}rem` } as React.CSSProperties}
      suppressHydrationWarning
    >
      <StudyDeepLinkBridge />
      <GlobalSearchActionBridge />
      <BoardMigrationBanner />
      <NewListDialogHost />
      <DeferredDictionaryHost />
      {/* Scholar-Grade Startup Splash Orchestrator */}
      {showSplash && (
        <StartupSplash
          onComplete={handleSplashComplete}
          initialTheme={theme}
          initialLang={lang}
        />
      )}

      {/* Subtle Arabesque Pattern Texture Overlay */}
      <div className="absolute inset-0 bg-arabesque-pattern pointer-events-none z-0" />

      {/* Zone 1: Titlebar, then the workspace tab bar (KEY-419), held together so the tabs bar can hide (KEY-751) */}
      <TopChrome state={topChrome} titlebar={<Titlebar />} tabs={<WorkspaceTabRow />} />

      {/* Main Body: the navigation is the launcher in the titlebar (KEY-522) */}
      <div className="flex-1 flex min-h-0 relative overflow-hidden">
        {/* Dynamic App Views */}
        <main aria-label={t('shortcutGlobalScope')} data-workspace-motion={viewMode === 'reader' || viewMode === 'quran' ? 'reading' : 'browse'} className="flex-1 flex flex-col min-w-0 overflow-hidden relative">
          {/* Quota-Saver & Search Limit Banner */}
          <QuotaWarningBanner />

          <WorkspaceTabPanels render={renderView} />
          {companionViews.includes(viewMode) && <CompanionToggle open={companion.open} onToggle={companion.toggle} />}
        </main>
        {companionViews.includes(viewMode) && companion.open && <CompanionNotePane onClose={companion.close} overlay={viewMode === 'reader'} />}
      </div>

      <ReadinessAlert />
      {/* KEY-599: notification pop-ups and the center sheet; the bell is in the launcher panel. */}
      <NotificationCenter />
      {researchEditorAvailable && isAddonOn('researchEditor') && <DeferredQuickNoteFrameHost />}
      <AthanShellOverlays athanEnabled={isAddonOn('athan')} />

      {/* Global Search Command Palette (Cmd + K) */}
      <DeferredCommandPalette />
      <DeferredQuickNoteModal />
      <PanelResizer />
      <ActionOverlays />
      <DeferredSendToManuscriptDialog />
      {isAddonOn('ai') && <DeferredGlobalAssistant />}
      <DeferredExplainBackHost /><DeferredMemoriseHost />
      <DeferredBookRevisionHost />
      <DeferredKnowledgeCardLayer />

      {/* Global Book Discovery & Search Hub (Story 11) */}
      <DeferredSearchHubModal />

      {/* System & Support Sheet */}
      <SupportSheet />
      <TourHost ready={!showSplash} />
    </div>
  );
};
