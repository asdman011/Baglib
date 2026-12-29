'use client';
import React, { useEffect, useState } from 'react';
import { BookOpen } from 'lucide-react';
import { useThemeLanguage, useWorkspaceOverlays } from '../context/WorkspaceContext';
import { Sheet, Button } from '../ui';
import packageMetadata from '../../../../package.json';
import { shortcutHint } from '../actions/shortcuts';
import { useAddons } from '../features/useAddons';
import { TOURS, TOUR_NAMES } from '../tours/tour-model';
import { startTour, useOnboarding } from '../tours/tour-store';
import type { TourId } from '../../../shared/onboarding';
import type { TranslationKey } from '../../translations';
import { NAV_ITEMS, navItemAvailable } from './nav-model';

/** The guides in the order of the screens, each with the place in the menu it belongs to. */
const GUIDES: readonly [TourId, string?][] = [['firstBook'], ['library', 'library'], ['quran', 'quran'], ['sunnah', 'sunnah'], ['notes', 'notes'], ['cards', 'notes-cards'], ['planner', 'planner'], ['pathways', 'pathways'], ['feed', 'feed'], ['bayan', 'bayan']];

function GuideList() {
  const { t, lang } = useThemeLanguage();
  const { enabledMap } = useAddons();
  const done = useOnboarding()?.tours?.done;
  return <section data-support-guides className="space-y-1">
    <h3 className="font-semibold">{t('guidesTitle')}</h3>
    <p className="text-muted">{t('guidesHint')}</p>
    <ul className="divide-y divide-border border-t border-border">
      {GUIDES.filter(([, place]) => !place || navItemAvailable(place, true, enabledMap)).map(([tour, place]) => {
        const Icon = (place && NAV_ITEMS[place]?.icon) || BookOpen, steps = TOURS[tour].length;
        return <li key={tour} className="flex items-center gap-3 py-2 leading-normal">
          <Icon className="size-5 shrink-0 text-primary-text" aria-hidden="true" />
          <span className="min-w-0 flex-1"><span className="block font-semibold">{t(TOUR_NAMES[tour])}</span>
            <span className="block text-[13px] text-muted">{tour === 'firstBook' ? t('guideFirstBook') : t(`guideSteps_${new Intl.PluralRules(lang).select(steps)}` as TranslationKey, { count: steps.toLocaleString(lang === 'ar' ? 'ar-EG' : 'en') })}</span></span>
          {done?.[tour] && <span className="rounded-full bg-primary/10 px-3 py-1 text-[13px] text-primary-text">{t('guideDone')}</span>}
          <Button size="sm" variant="secondary" data-support-guide={tour} aria-label={`${t(done?.[tour] ? 'guideAgain' : 'tourOfferYes')}: ${t(TOUR_NAMES[tour])}`} onClick={() => startTour(tour)}>{t(done?.[tour] ? 'guideAgain' : 'tourOfferYes')}</Button>
        </li>;
      })}
    </ul>
  </section>;
}

export function SupportSheet() {
  const { t } = useThemeLanguage();
  const { isSupportSheetOpen, setIsSupportSheetOpen } = useWorkspaceOverlays();
  const [info, setInfo] = useState<Awaited<ReturnType<typeof window.electronAPI.getSystemInfo>> | null>(null);
  const [failed, setFailed] = useState(false);
  useEffect(() => {
    if (!isSupportSheetOpen || !window.electronAPI?.getSystemInfo) return;
    let alive = true;
    void window.electronAPI.getSystemInfo().then(value => { if (alive) { setInfo(value); setFailed(false); } }, () => { if (alive) setFailed(true); });
    return () => { alive = false; };
  }, [isSupportSheetOpen]);
  return <Sheet open={!!isSupportSheetOpen} onClose={() => setIsSupportSheetOpen(false)} side="end" title={t('settingAbout')}>
    <div data-about-support className="space-y-6 text-start text-sm leading-loose text-main">
      <h2 className="font-display text-xl">{t('brand')}</h2>
      <dl className="space-y-4">
        <div><dt className="text-muted">{t('supportVersion')}</dt><dd dir="auto">{info?.version || `v${packageMetadata.version}-alpha`}</dd></div>
        <div><dt className="text-muted">{t('supportDataLocation')}</dt><dd dir="auto" className="break-all select-text">{info?.dataLocation || t('loading')}</dd></div>
        <div><dt className="text-muted">{t('supportEnvironment')}</dt><dd>Electron / Chromium</dd></div>
      </dl>
      <div className="flex flex-wrap gap-2">
        <Button variant="secondary" data-support-logs onClick={() => { void window.electronAPI.openLogsFolder().then(error => setFailed(!!error), () => setFailed(true)); }}>{t('supportLogs')}</Button>
        <Button variant="secondary" data-support-shortcuts onClick={() => { setIsSupportSheetOpen(false); window.dispatchEvent(new Event('baglib:shortcut-help')); }}>{t('shortcutSheet')} <kbd dir="ltr">{shortcutHint('help')}</kbd></Button>
      </div>
      <GuideList />
      <section className="space-y-3"><h3 className="font-semibold">{t('supportReport')}</h3><p className="text-muted">{t('supportReportHint')}</p><Button variant="secondary" data-support-report onClick={() => { void window.electronAPI.openExternal('https://github.com/asdman011/Baglib/issues/new').then(opened => setFailed(!opened), () => setFailed(true)); }}>{t('supportReport')}</Button></section>
      {failed && <p role="alert">{t('studyActionFailed')}</p>}
    </div>
  </Sheet>;
}
