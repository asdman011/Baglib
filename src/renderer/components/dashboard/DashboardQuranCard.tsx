'use client';

import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { BookOpen, ArrowUpRight } from 'lucide-react';
import { useWorkspace } from '../context/WorkspaceContext';
import { addonsApi, useAddons } from '../features/useAddons';
import { FeedbackSkeleton } from '../ui/FeedbackSkeleton';
import { QuranMushafView } from '../quran/QuranMushafView';
import { resolveJuzForPage } from './KhatmahDashboardModule';
import { getQuranReaderCatalog } from '../../utils/quran-catalog';
import { clearTodayCard, readTodayCard, whenIdle, writeTodayCard } from '../../utils/today-card-cache';
import { openQuranPage } from '../../utils/quran-navigation';
import {
  loadQuranContinueReading,
  quranContinueKey,
  quranPageHint,
} from '../islamic/continue-reading';
import { parseQuranTarget } from '../../../shared/study-notes';
import {
  HAFS_SURAH_AYAH_COUNTS,
  QURAN_WIRD_CHANGED_EVENT,
  QURAN_WIRD_SETTINGS_KEY,
  SURAH_NAMES_AR,
  SURAH_NAMES_EN,
  validateQuranWirdConfig,
  type QuranWirdConfig,
  type QuranWirdProfile,
} from '../../../shared/quran-wird';
import {
  resolveDashboardQuranPage,
  selectDashboardMushafSource,
  type DashboardQuranPageSource,
} from '../../../shared/dashboard-quran';
import type { QuranMushafPage } from '../../../shared/types/quran';
import type { TranslationKey } from '../../translations';

const DASHBOARD_SURAHS = SURAH_NAMES_AR.map((arabic, index) => ({
  number: index + 1,
  count: HAFS_SURAH_AYAH_COUNTS[index] ?? 1,
  arabic,
  name: SURAH_NAMES_EN[index] ?? arabic,
}));

const NOOP = () => {};

// KEY-740: the card remembers the page it last showed. A new start paints that page at once and checks for a newer one
// once the page is idle, so the Quran reader isn't started while Today is still drawing.
const QURAN_CARD = 'quran';
const QURAN_CARD_SLOT = 'last';
function cachedQuranCard(): LoadedCardState | null {
  const value = readTodayCard<LoadedCardState>(QURAN_CARD, QURAN_CARD_SLOT);
  return value && typeof value.pageNumber === 'number' && typeof value.layout === 'string' ? value : null;
}

interface LoadedCardState {
  pageNumber: number;
  pageSource: DashboardQuranPageSource;
  mushafPage: QuranMushafPage | null;
  script: string;
  layout: string;
  khatmahId?: string;
  juzEndPages?: number[];
  noLayoutInstalled: boolean;
}

function sourceBadgeKey(source: DashboardQuranPageSource): TranslationKey {
  if (source === 'khatmah' || source === 'wird') return 'dashQuranCardFromPlan';
  if (source === 'last-read') return 'dashQuranCardFromLastRead';
  return 'dashQuranCardFromStart';
}

export const DashboardQuranCard: React.FC = () => {
  const { lang, dir, t, setViewMode } = useWorkspace();
  const { loaded: addonsLoaded, isEnabled } = useAddons();
  const addonsReady = addonsLoaded || !addonsApi();
  const quranEnabled = addonsReady && isEnabled('quran');

  // The remembered page is read on first render (Today isn't in the prebuilt page, so nothing to hydrate).
  const [state, setState] = useState<LoadedCardState | null>(() => (typeof window === 'undefined' ? null : cachedQuranCard()));
  const startedFromCache = useRef(state !== null);
  const [loading, setLoading] = useState<boolean>(false);
  const [refreshTick, setRefreshTick] = useState<number>(0);
  const requestVersion = useRef(0);

  useEffect(() => {
    if (!quranEnabled) return;
    const triggerRefresh = () => setRefreshTick((v) => v + 1);
    const unsubQuran = window.electronAPI?.quran?.onChanged?.(triggerRefresh);
    window.addEventListener(QURAN_WIRD_CHANGED_EVENT, triggerRefresh);
    window.addEventListener('baglib:continue-reading', triggerRefresh);
    return () => {
      unsubQuran?.();
      window.removeEventListener(QURAN_WIRD_CHANGED_EVENT, triggerRefresh);
      window.removeEventListener('baglib:continue-reading', triggerRefresh);
    };
  }, [quranEnabled]);

  useEffect(() => {
    if (!quranEnabled) return;
    let alive = true;
    const version = ++requestVersion.current;

    const load = async () => {
      const api = typeof window !== 'undefined' ? window.electronAPI : undefined;
      const quranApi = api?.quran;
      if (!quranApi) return;

      if (alive && version === requestVersion.current) {
        setLoading(true);
      }

      try {
        const hasSettingsGet = typeof api?.settings?.get === 'function';
        const [catalogRes, khatmahRes, rawWird, savedContinue] = await Promise.all([
          getQuranReaderCatalog({ quranEnabled: true }).catch(() => null),
          quranApi.khatmahList?.().catch(() => null) ?? Promise.resolve(null),
          hasSettingsGet ? api.settings.get(QURAN_WIRD_SETTINGS_KEY).catch(() => null) : Promise.resolve(null),
          hasSettingsGet ? loadQuranContinueReading().catch(() => null) : Promise.resolve(null),
        ]);
        if (!alive || version !== requestVersion.current) return;

        const sources = catalogRes?.ok ? catalogRes.data.sources : [];
        const plans = khatmahRes?.ok ? khatmahRes.data.plans : [];
        const activeKhatmah = plans.find((p) => !p.paused) ?? null;

        let wirdConfig: QuranWirdConfig | null = null;
        if (rawWird && typeof rawWird === 'object') {
          wirdConfig = validateQuranWirdConfig(rawWird);
        }

        const savedTarget = savedContinue ? parseQuranTarget(savedContinue.target) : null;
        const preferredProfile: QuranWirdProfile =
          activeKhatmah?.binding?.profile === 'warsh'
            ? 'warsh'
            : wirdConfig?.profile === 'warsh'
              ? 'warsh'
              : savedTarget?.profile === 'warsh'
                ? 'warsh'
                : 'hafs';

        const mushafSource = selectDashboardMushafSource(sources, {
          script: activeKhatmah?.script,
          layout: activeKhatmah?.layout,
          profile: preferredProfile,
        });

        // Resolve last page read in the Quran reader (page hint first, then ayah lookup if needed).
        let lastReadPage: number | null = null;
        if (savedContinue && savedTarget && hasSettingsGet) {
          const hintRaw = await api.settings
            .get(quranContinueKey(savedTarget.profile) + '.page')
            .catch(() => null);
          if (!alive || version !== requestVersion.current) return;
          if (mushafSource) {
            const strictHint = quranPageHint(
              hintRaw,
              savedContinue.target,
              mushafSource.script,
              mushafSource.layout,
            );
            if (strictHint) {
              lastReadPage = strictHint.page;
            }
          }
          if (
            lastReadPage === null &&
            hintRaw &&
            typeof hintRaw === 'object' &&
            Number.isInteger((hintRaw as { page?: unknown }).page)
          ) {
            const rawPage = (hintRaw as { page: number }).page;
            if (rawPage >= 1 && rawPage <= 604) lastReadPage = rawPage;
          }
          if (lastReadPage === null && mushafSource && quranApi.mushafPageForAyah) {
            const ayahPageRes = await quranApi
              .mushafPageForAyah({
                pack: mushafSource.layout,
                surah: savedTarget.surah,
                ayah: savedTarget.from,
                script: mushafSource.script,
              })
              .catch(() => null);
            if (!alive || version !== requestVersion.current) return;
            if (ayahPageRes?.ok && ayahPageRes.data?.pageNumber >= 1) {
              lastReadPage = ayahPageRes.data.pageNumber;
            }
          }
        }

        const resolution = resolveDashboardQuranPage({
          khatmahPlan: activeKhatmah,
          wirdConfig,
          lastReadPage,
        });

        let targetPage = resolution.page;
        if (resolution.resolveAyah && mushafSource && quranApi.mushafPageForAyah) {
          const mapped = await quranApi
            .mushafPageForAyah({
              pack: mushafSource.layout,
              surah: resolution.resolveAyah.surah,
              ayah: resolution.resolveAyah.ayah,
              script: mushafSource.script,
            })
            .catch(() => null);
          if (!alive || version !== requestVersion.current) return;
          if (mapped?.ok && mapped.data?.pageNumber >= 1) {
            targetPage = mapped.data.pageNumber;
          }
        }

        if (!mushafSource || !quranApi.mushafPage) {
          const next: LoadedCardState = {
            pageNumber: targetPage,
            pageSource: resolution.source,
            mushafPage: null,
            script: '',
            layout: '',
            khatmahId: activeKhatmah?.id,
            juzEndPages: activeKhatmah?.binding?.juzEndPages,
            noLayoutInstalled: true,
          };
          clearTodayCard(QURAN_CARD);
          setState(next);
          return;
        }

        const pageRes = await quranApi
          .mushafPage({
            pack: mushafSource.layout,
            page: targetPage,
            script: mushafSource.script,
          })
          .catch(() => null);
        if (!alive || version !== requestVersion.current) return;

        const next: LoadedCardState = {
          pageNumber: targetPage,
          pageSource: resolution.source,
          mushafPage: pageRes?.ok ? pageRes.data : null,
          script: mushafSource.script,
          layout: mushafSource.layout,
          khatmahId: activeKhatmah?.id,
          juzEndPages: activeKhatmah?.binding?.juzEndPages,
          noLayoutInstalled: !(pageRes?.ok && pageRes.data),
        };
        if (next.mushafPage) writeTodayCard(QURAN_CARD, QURAN_CARD_SLOT, next);
        else clearTodayCard(QURAN_CARD);
        setState(next);
      } finally {
        if (alive && version === requestVersion.current) {
          setLoading(false);
        }
      }
    };

    // First load of this mount: show the remembered page now and refresh when idle. Later refreshes (a reading
    // change, a new plan) load straight away.
    const fromCache = refreshTick === 0 && startedFromCache.current;
    const cancel = fromCache ? whenIdle(() => void load()) : (() => {
      const timer = window.setTimeout(() => void load(), 0);
      return () => window.clearTimeout(timer);
    })();
    return () => {
      alive = false;
      cancel();
    };
  }, [quranEnabled, refreshTick]);

  const handleOpenReader = useCallback(() => {
    if (state?.script && state?.layout) {
      openQuranPage({
        script: state.script,
        layout: state.layout,
        page: state.pageNumber,
        ...(state.khatmahId ? { khatmah: state.khatmahId } : {}),
      });
    }
    setViewMode('quran');
  }, [state, setViewMode]);

  const pageNumber = state?.pageNumber ?? 1;
  const pageSource = state?.pageSource ?? 'default';
  const juzNumber = useMemo(
    () => resolveJuzForPage(pageNumber, state?.juzEndPages),
    [pageNumber, state?.juzEndPages],
  );

  const surahLabel = useMemo(() => {
    const mp = state?.mushafPage;
    if (!mp) return '';
    const list = lang === 'ar' ? SURAH_NAMES_AR : SURAH_NAMES_EN;
    const startName = list[mp.surahStart - 1] || '';
    const endName = list[mp.surahEnd - 1] || '';
    if (!startName) return '';
    return endName && endName !== startName ? `${startName} — ${endName}` : startName;
  }, [state?.mushafPage, lang]);

  const formatNum = useCallback(
    (n: number) => new Intl.NumberFormat(lang === 'ar' ? 'ar-EG' : 'en-US').format(n),
    [lang],
  );

  if (!quranEnabled) return null;

  const previewHint = t('dashQuranCardPreviewHint', { page: formatNum(pageNumber) });
  const hasQuranApi = typeof window !== 'undefined' && Boolean(window.electronAPI?.quran);
  const showLoading = (loading && !state?.mushafPage && !state?.noLayoutInstalled) || (!state && hasQuranApi);
  const fitMode = state?.mushafPage?.glyphLines ? 'text' : 'svg';

  return (
    <section
      dir={dir}
      data-dashboard-quran-card
      data-dashboard-quran-page={pageNumber}
      data-dashboard-quran-source={pageSource}
      aria-label={t('dashQuranCardTitle')}
      className="flex h-full w-full min-w-0 flex-col gap-3 rounded-2xl border border-emerald-600/25 bg-surface p-4 shadow-xs"
    >
      <header className="flex flex-wrap items-center justify-between gap-2.5 min-w-0">
        <div className="flex items-center gap-2.5 min-w-0">
          <div className="size-9 rounded-xl bg-emerald-500/12 border border-emerald-500/25 text-emerald-700 dark:text-emerald-300 flex items-center justify-center shrink-0">
            <BookOpen className="size-4" aria-hidden="true" />
          </div>
          <div className="min-w-0 text-start">
            <div className="flex flex-wrap items-center gap-2">
              <h2 className="text-sm font-bold text-text truncate">{t('dashQuranCardTitle')}</h2>
              <span
                data-dashboard-quran-badge
                className="inline-flex items-center rounded-md bg-emerald-500/10 border border-emerald-500/20 px-2 py-0.5 text-[11px] font-semibold text-emerald-700 dark:text-emerald-300"
              >
                {t(sourceBadgeKey(pageSource))}
              </span>
            </div>
            <p className="text-xs text-text-muted truncate mt-0.5">
              {surahLabel ? `${surahLabel} · ` : ''}
              {t('dashQuranCardPageMeta', {
                page: formatNum(pageNumber),
                juz: formatNum(juzNumber),
              })}
            </p>
          </div>
        </div>

        <button
          type="button"
          data-dashboard-quran-open
          onClick={handleOpenReader}
          className="inline-flex items-center gap-1.5 rounded-xl bg-primary hover:bg-primary/90 text-primary-contrast px-3 py-1.5 text-xs font-bold shadow-xs transition-colors cursor-pointer shrink-0"
        >
          <span>{t('dashQuranCardOpenReader')}</span>
          <ArrowUpRight className={`size-3.5 ${dir === 'rtl' ? '-scale-x-100' : ''}`} aria-hidden="true" />
        </button>
      </header>

      {showLoading ? (
        <div
          data-dashboard-quran-loading
          className="flex flex-1 min-h-[22rem] w-full items-center justify-center rounded-xl border border-border/60 bg-canvas/50 p-4"
        >
          <FeedbackSkeleton />
        </div>
      ) : state?.mushafPage ? (
        <div
          role="button"
          tabIndex={0}
          data-dashboard-quran-preview
          data-dashboard-quran-fit={fitMode}
          aria-label={previewHint}
          title={previewHint}
          onClick={handleOpenReader}
          onKeyDown={(e) => {
            if (e.key === 'Enter' || e.key === ' ') {
              e.preventDefault();
              handleOpenReader();
            }
          }}
          // HOM-10: fill the card cleanly without clipping or fading at 1024, 1440 and 1920 wide,
          // while keeping a stable flex-1 footprint so the rest of Home does not jump while loading.
          className="group relative mx-auto w-full flex-1 min-h-[22rem] rounded-xl border border-emerald-600/20 bg-white dark:bg-zinc-950 overflow-hidden cursor-pointer transition-colors hover:border-emerald-500/50 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-emerald-500"
        >
          {fitMode === 'svg' && (
            <style>{`
              [data-dashboard-quran-fit="svg"] [data-quran-mushaf-preview="true"],
              [data-dashboard-quran-fit="svg"] [data-quran-mushaf-preview="true"] > div,
              [data-dashboard-quran-fit="svg"] .mushaf-svg-surface,
              [data-dashboard-quran-fit="svg"] .mushaf-svg-surface > div {
                width: 100% !important;
                height: 100% !important;
                max-width: 100%;
                max-height: 100%;
                padding: 0 !important;
                display: flex;
                align-items: center;
                justify-content: center;
                container-type: normal !important;
              }
              [data-dashboard-quran-fit="svg"] .mushaf-svg-surface svg {
                width: 100% !important;
                height: 100% !important;
                max-width: 100%;
                max-height: 100%;
                display: block;
              }
            `}</style>
          )}
          <div className={fitMode === 'svg' ? 'absolute inset-0 flex items-center justify-center p-2' : 'p-2'}>
            <QuranMushafView
              preview
              page={state.mushafPage}
              surahs={DASHBOARD_SURAHS}
              t={t}
              lang={lang}
              dir={dir}
              selectedAyah={null}
              onSelectAyah={NOOP}
            />
          </div>
        </div>
      ) : (
        <div
          data-dashboard-quran-setup
          className="flex flex-1 min-h-[22rem] flex-col items-center justify-center rounded-xl border border-dashed border-emerald-600/25 bg-emerald-500/5 px-4 py-5 text-center space-y-2"
        >
          <p className="text-xs text-text-muted leading-relaxed">
            {t('dashQuranCardSetupPrompt')}
          </p>
        </div>
      )}
    </section>
  );
};
