'use client';

import { PanelResizer } from './PanelResizer';
import { CompanionNotePane, CompanionToggle, isCompanionShortcut, useCompanionPane } from '../notes/CompanionNotePane';
import { QuickNoteFrameHost } from '../notes/QuickNoteFrameHost';
import { COMPANION_OPEN } from '../../utils/companion-context';
import React from 'react';
import { Titlebar } from './Titlebar';
import { GlobalContextMenu } from '../actions/GlobalContextMenu';
import { ActionOverlays } from '../actions/ActionOverlays';
import { SendToManuscriptDialog } from '../research/SendToManuscriptDialog';
import { AssistantProvider } from '../ai/AssistantContext';
import { GlobalAssistant } from '../ai/GlobalAssistant';
import { ExplainBackHost } from '../ai/ExplainBackModal';
import { MemoriseHost } from '../knowledge/MemoriseModal';
import { MANUSCRIPT_OPEN_EVENT } from '../../../shared/manuscript-transfer';
import { CommandPalette } from './CommandPalette';
import { KnowledgeCardLayer } from '../knowledge/KnowledgeCardLayer';
import { StudyRhythmLayer } from '../dashboard/StudyRhythm';
import { StatusBar } from './StatusBar';
import { NavigationRail } from './NavigationRail';
import { TreeDrawer } from './TreeDrawer';
import { SupportSheet } from './SupportSheet';
import { HomeDashboardView, CompanionMiniWidget } from '../dashboard';
import { QuotaWarningBanner } from './QuotaWarningBanner';
import { SearchHubModal } from '../search/SearchHubModal';
import { useTabs, useWorkspace, type WorkspaceViewMode } from '../context/WorkspaceContext';
import { currentLocation, findTab } from '../../../shared/workspace-tabs';
import { WorkspaceTabPanels, WorkspaceTabRow, useWorkspaceTabShortcuts } from './WorkspaceTabs';
import { useAthan } from '../../hooks/useAthan';
import { QURAN_OPEN_EVENT } from '../../utils/quran-navigation';
import { LECTURE_OPEN_EVENT } from '../../utils/lecture-navigation';
import { STUDY_NOTE_OPEN } from '../../utils/study-navigation';
import { FirstRunGuide } from './FirstRunGuide';
import { SettingsDirectory } from './SettingsDirectory';
import { useAppCloseBridge } from '../../utils/close-guard';
import { StudyDeepLinkBridge } from '../notes/StudyDeepLinkBridge';
import { BoardMigrationBanner } from '../notes/BoardMigrationBanner';
import { NewListDialogHost } from '../lists/PersonalListControls';
import { DictionaryHost } from '../reader/DictionaryHost';
import { AppLockGate } from '../security/AppLockGate';
import { StartupSplash } from '../StartupSplash';
import { BookRevisionHost } from '../knowledge/BookRevisionHost';

// Lazy-loaded secondary views to dramatically accelerate initial application boot time (<1.5s cold compilation)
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
// Small widget windows: the companion overlay and (KEY-469) the planner's keep-on-top window.
const readWindowMode = () => ['companion', 'planner'].includes(new URLSearchParams(window.location.search).get('widget') ?? '');
const PlannerMiniWidget = React.lazy(() => import('../dashboard/PlannerMiniWidget').then(m => ({ default: m.PlannerMiniWidget })));
const serverWindowMode = () => null;

/** KEY-384: the assistant's state sits above every view, so its conversation survives tab changes. */
export const AppLayout: React.FC = () => <AssistantProvider><AppLayoutContent /><AppLockHost /></AssistantProvider>;

/** Over every window of BagLib, whatever it shows. */
function AppLockHost() {
  const { lang } = useWorkspace();
  return <AppLockGate lang={lang} />;
}

const AppLayoutContent: React.FC = () => {
  const {
    dir,
    researchEditorAvailable,
    viewMode,
    setViewMode,
    t,
    theme,
    lang,
    isNavPinned,
    isNavPeekOpen,
    openNavPeek,
    closeNavPeek,
    scheduleCloseNavPeek,
    cancelCloseNavPeek,
  } = useWorkspace();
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
      window.electronAPI?.courses?.viewClose?.();
    }
  }, [tabsState.tabs]);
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
  const athanState = useAthan(isCompanionWindow === false);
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
  const renderView = React.useCallback((view: WorkspaceViewMode) => (
    <React.Suspense fallback={<div className="flex-1 bg-canvas" />}>
      {view === 'dashboard' && <HomeDashboardView athanState={athanState} />}
      {view === 'statistics' && <StatisticsWorkspace />}
      {view === 'planner' && <StudyPlannerView adjustment={athanState.snapshot?.settings.hijriAdjustmentDays || 0} />}
      {view === 'pathways' && <PathwaysView />}
      {view === 'lectures' && <LecturesView />}
      {view === 'coursera' && <CourseraView />}
      {view === 'islamic' && <IslamicStudiesHub />}
      {view === 'quran' && <QuranView />}
      {view === 'sunnah' && <SunnahView />}
      {view === 'bayan' && <BayanView />}
      {view === 'library' && <LibraryGridView />}
      {view === 'categories' && <CategoriesOverviewView />}
      {view === 'reader' && <FullPageBookReader />}
      {view === 'notes-editor' && (researchEditorAvailable ? <ResearchEditorView /> : <ResearchEditorUnavailable />)}
      {view === 'notes' && <NotesOverviewView />}
      {view === 'settings' && <SettingsDirectory athan={athanState} />}
    </React.Suspense>
  ), [athanState, researchEditorAvailable]);
  const [widgetStreak, setWidgetStreak] = React.useState(0);
  React.useEffect(() => {
    if (!isCompanionWindow) return;
    let alive = true;
    void window.electronAPI?.statistics?.getStreakStats().then(stats => { if (alive) setWidgetStreak(stats.currentStreakDays || 0); }).catch(() => {});
    return () => { alive = false; };
  }, [isCompanionWindow]);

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
    window.addEventListener('baglib:poetry-open', handlePoetryOpen);
    return () => {
      window.removeEventListener('dragover', handleWindowDragOver);
      window.removeEventListener('drop', handleWindowDrop);
      window.removeEventListener(QURAN_OPEN_EVENT, handleQuranOpen);
      window.removeEventListener(STUDY_NOTE_OPEN, handleNoteOpen);
      window.removeEventListener('baglib:sunnah-open', handleSunnahOpen);
      window.removeEventListener(MANUSCRIPT_OPEN_EVENT, handleManuscriptOpen);
      window.removeEventListener(LECTURE_OPEN_EVENT, handleLectureOpen);
      window.removeEventListener('baglib:poetry-open', handlePoetryOpen);
    };
  }, [setViewMode, navigateTab]);

  if (isCompanionWindow === null) return <div className="h-screen w-screen bg-canvas" suppressHydrationWarning />;
  if (isCompanionWindow && new URLSearchParams(window.location.search).get('widget') === 'planner') {
    return <React.Suspense fallback={<div className="h-screen w-screen bg-canvas" />}><PlannerMiniWidget /></React.Suspense>;
  }
  if (isCompanionWindow) {
    return (
      <div className="h-screen w-screen overflow-hidden bg-canvas text-main p-2 flex flex-col justify-center select-none font-sans" dir={dir} suppressHydrationWarning>
        <CompanionMiniWidget
          prayerSnapshot={athanState.snapshot}
          readingStreakDays={widgetStreak}
          isFramelessWindow
          onClose={() => {
            void athanState.toggleMiniWidget();
          }}
        />
      </div>
    );
  }

  return (
    <div
      className="flex flex-col h-screen w-screen overflow-hidden bg-canvas text-main select-none font-sans relative"
      dir={dir}
      // KEY-419/420/473: the full-page reader starts below the titlebar (3rem) and the tab row (2.5rem, which now holds the
      // back/forward arrows too), so the tabs and the arrows stay visible while reading.
      style={{ '--workspace-reader-top': '5.5rem' } as React.CSSProperties}
      suppressHydrationWarning
    >
      <StudyDeepLinkBridge />
      <BoardMigrationBanner />
      <NewListDialogHost />
      <DictionaryHost />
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

      {/* Zone 1: Titlebar */}
      <Titlebar />
      {/* KEY-419: the workspace tab bar */}
      <WorkspaceTabRow />

      {/* Invisible Hover Strip along the Start Edge to trigger Navigation Peek overlay when unpinned (KEY-310) */}
      {!isNavPinned && (
        <div
          data-nav-peek-trigger-edge
          aria-hidden="true"
          className="fixed top-12 bottom-0 start-0 w-3 z-30 cursor-pointer pointer-events-auto"
          onMouseEnter={openNavPeek}
          onMouseOver={openNavPeek}
          onPointerEnter={openNavPeek}
          onMouseLeave={scheduleCloseNavPeek}
        />
      )}

      {/* Main Body Layout with Collapsible / Pin-or-Peek Navigation Sidebar */}
      <div className="flex-1 flex min-h-0 relative overflow-hidden">
        {/* Pinned Navigation Rail in normal flow */}
        {isNavPinned && <NavigationRail />}

        {/* Unpinned Peek Overlay (Above Content without layout shift) */}
        {!isNavPinned && isNavPeekOpen && (
          <>
            <div
              data-nav-peek-backdrop
              className="fixed inset-0 top-12 z-[90] bg-black/15 backdrop-blur-[0.5px]"
              onClick={closeNavPeek}
              aria-hidden="true"
            />
            <div
              data-nav-peek-overlay
              data-floating-overlay
              className="fixed top-12 bottom-0 start-0 z-[91] shadow-2xl flex flex-col"
              onMouseEnter={cancelCloseNavPeek}
              onMouseLeave={scheduleCloseNavPeek}
            >
              <NavigationRail isOverlay onCloseOverlay={closeNavPeek} />
            </div>
          </>
        )}

        {/* Dynamic App Views */}
        <main aria-label={t('shortcutGlobalScope')} data-workspace-motion={viewMode === 'reader' || viewMode === 'quran' ? 'reading' : 'browse'} className="flex-1 flex flex-col min-w-0 overflow-hidden relative">
          {/* Quota-Saver & Search Limit Banner */}
          <QuotaWarningBanner />

          <WorkspaceTabPanels render={renderView} />
          {companionViews.includes(viewMode) && <CompanionToggle open={companion.open} onToggle={companion.toggle} />}
        </main>
        {companionViews.includes(viewMode) && companion.open && <CompanionNotePane onClose={companion.close} overlay={viewMode === 'reader'} />}
      </div>

      {/* Bottom Status Bar */}
      {(athanState.isPlayingAudio || athanState.audioFailed) && <div role="status" className="absolute bottom-10 end-4 z-[90] rounded-xl border border-subtle bg-surface p-3 text-sm shadow-lg max-w-sm">
        {athanState.audioFailed && <p>{t('athanPlaybackFailed')}</p>}
        <button type="button" className="underline p-2" onClick={athanState.stopAudio}>{t('athanStopAudio')}</button>
        {athanState.audioFailed && <button type="button" className="underline p-2" onClick={athanState.retryAudio}>{t('athanRetryAudio')}</button>}
      </div>}
      <StatusBar />
      {researchEditorAvailable && <QuickNoteFrameHost />}
      <StudyRhythmLayer snapshot={athanState.snapshot} />

      {/* Global Search Command Palette (Cmd + K) */}
      <CommandPalette />
      <GlobalContextMenu />
      <PanelResizer />
      <ActionOverlays />
      <SendToManuscriptDialog />
      <GlobalAssistant />
      <ExplainBackHost /><MemoriseHost />
      <BookRevisionHost />
      <KnowledgeCardLayer />

      {/* Global Book Discovery & Search Hub (Story 11) */}
      <SearchHubModal />

      {/* Responsive Navigation Drawer (at 480px / narrow screens) */}
      <TreeDrawer />

      {/* System & Support Sheet */}
      <SupportSheet />
      <FirstRunGuide ready={!showSplash} />
    </div>
  );
};
