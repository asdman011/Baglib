'use client';

import React from 'react';
import {
  Search,
  Moon,
  Sun,
  Globe,
  Command,
  Eye,
  ChevronRight,
  Maximize2,
  Minimize2,
  PanelTopClose,
  PanelTopOpen,
} from 'lucide-react';
import { useTopChromeOptional } from './TopChrome';
import {
  useTabView,
  useThemeLanguage,
  useWorkspaceOverlayActions,
  useWorkspaceShellFlags,
} from '../context/WorkspaceContext';
import { useAddons } from '../features/useAddons';
import { openQuranAyah } from '../../utils/quran-navigation';

const LazySunnahSearch = React.lazy(() => import('../sunnah/SunnahSearch').then(m => ({ default: m.SunnahSearch })));
const LazyQuranSearchDialog = React.lazy(() => import('../quran/QuranSearchDialog').then(m => ({ default: m.QuranSearchDialog })));
import { AppLauncher } from './AppLauncher';
import { resolveBreadcrumbs } from './nav-model';
import { GLOBAL_SEARCH_QURAN_EVENT, GLOBAL_SEARCH_SUNNAH_EVENT } from '../search/GlobalSearchActionBridge';

export const Titlebar: React.FC = React.memo(() => {
  const { dir, theme, lang, toggleLanguage, toggleTheme, t } = useThemeLanguage();
  const { isZenMode, activeLibraryCategory } = useWorkspaceShellFlags();
  const { toggleZenMode, setCommandPaletteOpen } = useWorkspaceOverlayActions();
  const { viewMode, setViewMode, activeBook } = useTabView();
  const { isEnabled: isAddonOn } = useAddons();
  const topChrome = useTopChromeOptional();
  const [sunnahSearch, setSunnahSearch] = React.useState(false);
  const [quranSearch, setQuranSearch] = React.useState(false);
  const [quranQuery, setQuranQuery] = React.useState('');
  const [sunnahQuery, setSunnahQuery] = React.useState('');
  const sunnahDialog = React.useRef<HTMLDialogElement>(null);
  React.useEffect(() => {
    if (sunnahSearch) sunnahDialog.current?.showModal();
  }, [sunnahSearch]);
  React.useEffect(() => {
    const onOpenQuran = (event: Event) => {
      if (!isAddonOn('quran')) {
        setViewMode('quran');
        return;
      }
      const q = (event as CustomEvent<{ query?: string }>).detail?.query ?? '';
      setQuranQuery(q);
      setSunnahSearch(false);
      setQuranSearch(true);
    };
    const onOpenSunnah = (event: Event) => {
      if (!isAddonOn('sunnah')) {
        setViewMode('sunnah');
        return;
      }
      const q = (event as CustomEvent<{ query?: string }>).detail?.query ?? '';
      setSunnahQuery(q);
      setQuranSearch(false);
      setSunnahSearch(true);
    };
    window.addEventListener(GLOBAL_SEARCH_QURAN_EVENT, onOpenQuran);
    window.addEventListener(GLOBAL_SEARCH_SUNNAH_EVENT, onOpenSunnah);
    return () => {
      window.removeEventListener(GLOBAL_SEARCH_QURAN_EVENT, onOpenQuran);
      window.removeEventListener(GLOBAL_SEARCH_SUNNAH_EVENT, onOpenSunnah);
    };
  }, [isAddonOn, setViewMode]);

  const breadcrumbs = resolveBreadcrumbs(viewMode, {
    activeBookTitle: activeBook?.title,
    activeCategoryName: activeLibraryCategory !== 'ALL' ? activeLibraryCategory : undefined,
  });

  const parentText = breadcrumbs.parent.labelKey ? t(breadcrumbs.parent.labelKey) : '';
  const currentText = breadcrumbs.current.labelKey
    ? t(breadcrumbs.current.labelKey)
    : breadcrumbs.current.rawText || '';

  return (
    <header
      className="h-12 shrink-0 bg-surface/90 backdrop-blur-md border-b border-subtle flex items-center justify-between gap-1 sm:gap-2 px-2 sm:px-3 select-none z-30 transition-colors"
      dir={dir}
    >
      {/* Start Group: App Launcher & Workspace Breadcrumb */}
      <div className="flex items-center gap-1 sm:gap-2 min-w-0 shrink-0 max-w-[45%] sm:max-w-xs md:max-w-sm">
        <AppLauncher onSearchQuran={() => { setQuranQuery(''); setSunnahSearch(false); setQuranSearch(true); }} onSearchSunnah={() => { setSunnahQuery(''); setSunnahSearch(true); }} />
        {/* Breadcrumb Navigation */}
        <nav aria-label={t('titlebarBreadcrumbs')} className="flex items-center gap-1 text-xs min-w-0">
          {breadcrumbs.parent.viewMode ? (
            <button
              type="button"
              onClick={() => {
                if (breadcrumbs.parent.viewMode) setViewMode(breadcrumbs.parent.viewMode);
              }}
              className="font-medium text-muted hover:text-primary-text transition-colors truncate max-w-[80px] sm:max-w-[120px] focus-visible:outline-2 focus-visible:outline-focus rounded px-0.5"
            >
              {parentText}
            </button>
          ) : (
            <span className="font-medium text-muted truncate max-w-[80px] sm:max-w-[120px]">
              {parentText}
            </span>
          )}

          <ChevronRight className="w-3 h-3 text-muted/60 shrink-0 rtl:rotate-180" aria-hidden="true" />

          <span
            dir="auto"
            className="font-bold text-main truncate max-w-[90px] sm:max-w-[150px] md:max-w-[180px]"
            title={currentText}
          >
            {currentText}
          </span>
        </nav>
      </div>

      {/* Center Group: Global Search & Command Center (Cmd + K) */}
      <div className="flex-1 max-w-lg mx-1 sm:mx-3 flex items-center gap-1 sm:gap-2 min-w-0">
        <div className="flex-1 min-w-8 flex items-center justify-between px-2 sm:px-3 py-1.5 rounded-xl bg-canvas border border-subtle text-muted hover:border-focus/50 hover:text-main transition-all group shadow-inner text-xs cursor-pointer">
          <button
            type="button"
            aria-label={t('studyCommandSearch')}
            onClick={() => setCommandPaletteOpen(true)}
            className="flex flex-1 items-center gap-2 text-start min-w-0"
          >
            <Search className="w-3.5 h-3.5 text-muted group-hover:text-focus transition-colors shrink-0" />
            <span className="hidden md:inline font-sans truncate leading-relaxed">
              {t('searchPlaceholder')}
            </span>
          </button>
          <button
            type="button"
            onClick={(e) => {
              e.stopPropagation();
              setCommandPaletteOpen(true);
            }}
            title={t('studyCommandSearch')}
            aria-label={t('studyCommandSearch')}
            className="hidden sm:flex shrink-0 items-center gap-1 text-[10px] font-mono bg-surface hover:bg-canvas border border-subtle px-1.5 py-0.5 rounded text-muted hover:text-main transition-colors"
          >
            <Command className="w-3 h-3" />
            <span>K</span>
          </button>
        </div>
        {/* KEY-751: keeps the tabs bar shown, or lets it hide under this bar again. */}
        {topChrome && <button
          type="button"
          onClick={topChrome.toggleTabsPinned}
          title={t(topChrome.tabsPinned ? 'tabsBarHide' : 'tabsBarKeep')}
          aria-label={t(topChrome.tabsPinned ? 'tabsBarHide' : 'tabsBarKeep')}
          aria-pressed={topChrome.tabsPinned}
          data-titlebar-tabs-toggle
          className={`shrink-0 p-1.5 rounded-lg transition-colors ${topChrome.tabsPinned ? 'bg-primary/15 text-primary-text' : 'text-muted hover:text-main hover:bg-canvas'}`}
        >
          {topChrome.tabsPinned ? <PanelTopClose className="w-4 h-4" /> : <PanelTopOpen className="w-4 h-4" />}
        </button>}
      </div>

      {quranSearch && (
        <React.Suspense fallback={null}>
          <LazyQuranSearchDialog
            initialQuery={quranQuery}
            onClose={() => setQuranSearch(false)}
            onSetup={() => {
              setViewMode('quran');
              setQuranSearch(false);
            }}
            onOpen={(target) => {
              setViewMode('quran');
              openQuranAyah(target);
              setQuranSearch(false);
            }}
          />
        </React.Suspense>
      )}
      {sunnahSearch && (
        <dialog
          ref={sunnahDialog}
          onCancel={() => setSunnahSearch(false)}
          className="m-auto bg-transparent text-main p-4 w-full max-w-3xl backdrop:bg-black/50"
        >
          <section
            role="dialog"
            aria-modal="true"
            aria-label={t('sunnahSearchAll')}
            className="bg-surface rounded-xl border border-subtle w-full max-w-3xl max-h-[85vh] overflow-auto p-4"
          >
            <div className="flex gap-3 items-center">
              <input
                autoFocus
                type="search"
                className="flex-1 min-w-0 p-3 bg-canvas border border-subtle rounded-lg"
                value={sunnahQuery}
                onChange={(event) => setSunnahQuery(event.target.value)}
                placeholder={t('sunnahSearchAll')}
                aria-label={t('sunnahSearchAll')}
              />
              <button type="button" onClick={() => setSunnahSearch(false)}>{t('sunnahClose')}</button>
            </div>
            <React.Suspense fallback={null}>
              <LazySunnahSearch
                query={sunnahQuery}
                scope="all"
                t={t}
                onOpen={(target) => {
                  try {
                    const previous = JSON.parse(localStorage.getItem('baglib:sunnah:position:v1') || '{}');
                    localStorage.setItem(
                      'baglib:sunnah:position:v1',
                      JSON.stringify({ ...previous, ...target, mode: 'single' })
                    );
                  } catch {}
                  setViewMode('sunnah');
                  window.dispatchEvent(new CustomEvent('baglib:sunnah-open', { detail: target }));
                  setSunnahSearch(false);
                }}
              />
            </React.Suspense>
          </section>
        </dialog>
      )}

      {/* Far Side (End Group): Action Controls & Theme */}
      <div className="flex shrink-0 items-center gap-0.5 sm:gap-1.5">
        {/* Zen Mode Button */}
        <button
          type="button"
          onClick={toggleZenMode}
          title={t('toggleZenMode')}
          aria-label={t('toggleZenMode')}
          className={`p-1.5 rounded-lg transition-all ${
            isZenMode
              ? 'bg-primary text-primary-contrast shadow-md shadow-primary/20'
              : 'text-muted hover:text-main hover:bg-canvas'
          }`}
        >
          <Eye className="w-4 h-4" />
        </button>

        {/* KEY-751: full screen for the whole app, in a fixed place beside language and theme. */}
        {topChrome && <button
          type="button"
          onClick={topChrome.toggleFullScreen}
          title={t('fullscreenToggle')}
          aria-label={t('fullscreenToggle')}
          aria-pressed={topChrome.fullScreen}
          data-titlebar-full-screen
          className="p-1.5 rounded-lg text-muted hover:text-main hover:bg-canvas transition-colors"
        >
          {topChrome.fullScreen ? <Minimize2 className="w-4 h-4" /> : <Maximize2 className="w-4 h-4" />}
        </button>}

        {/* Language Switcher (AR / EN) */}
        <button
          type="button"
          onClick={toggleLanguage}
          title={t('toggleLanguage')}
          aria-label={t('toggleLanguage')}
          className="p-1.5 rounded-lg text-muted hover:text-main hover:bg-canvas transition-colors flex items-center gap-1 text-xs font-bold font-sans"
        >
          <Globe className="w-4 h-4" />
          <span className="uppercase text-[10px]">{lang === 'ar' ? 'EN' : 'AR'}</span>
        </button>

        {/* Theme Switcher */}
        <button
          type="button"
          onClick={toggleTheme}
          title={t('toggleTheme')}
          aria-label={t('toggleTheme')}
          className="p-1.5 rounded-lg text-muted hover:text-main hover:bg-canvas transition-colors"
        >
          {theme === 'dark' ? <Sun className="w-4 h-4 text-accent" /> : <Moon className="w-4 h-4 text-focus" />}
        </button>
      </div>
    </header>
  );
});
Titlebar.displayName = 'Titlebar';
