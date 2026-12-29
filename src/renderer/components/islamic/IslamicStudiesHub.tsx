'use client';
import React, { useEffect, useState } from 'react';
import { BookMarked, BookOpenText, Feather, Search, Settings2, Target } from 'lucide-react';
import { useWorkspace } from '../context/WorkspaceContext';
import { CONTINUE_KEY, CONTINUE_KINDS, loadQuranContinueReading, continueReading, type ContinueKind, type ContinueReading } from './continue-reading';
import { navigateStudyReference, reportMissingLink } from '../../utils/study-navigation';
import { StudySourcesSearch } from '../search/StudySourcesSearch';
import { useKhatmah } from '../quran/useKhatmah';
import { khatmahStats, localDate, pageRanges } from '../../../shared/khatmah';
import { openQuranPage } from '../../utils/quran-navigation';
import type { KhatmahPlan } from '../../../shared/types/khatmah';
import { Button } from '../ui/Button';
import { BAR_ICON } from '../ui/ScreenBar';
import { WirdSettingsModal } from '../quran/QuranWird';

const entries = [
  { kind:'quran', view:'quran', label:'navQuran', Icon:BookMarked },
  { kind:'sunnah', view:'sunnah', label:'navSunnah', Icon:BookOpenText },
  { kind:'poetry', view:'bayan', label:'navBayan', Icon:Feather },
] as const;

const ARABIC_DIGITS = '٠١٢٣٤٥٦٧٨٩';
function formatDigits(value: string, lang: string): string {
  if (lang !== 'ar') return value;
  return value.replace(/\d/g, (digit) => ARABIC_DIGITS[Number(digit)]);
}
function formatNumber(value: number, lang: string, maximumFractionDigits = 0): string {
  return value.toLocaleString(lang, {
    numberingSystem: lang === 'ar' ? 'arab' : 'latn',
    maximumFractionDigits,
  });
}

export function IslamicStudiesHub() {
  const { t, lang, dir, setViewMode, books, openBookForReading } = useWorkspace();
  const [positions, setPositions] = useState<Partial<Record<ContinueKind, ContinueReading | null>>>({});
  const [query, setQuery] = useState('');
  const [failed, setFailed] = useState(false);
  const [wirdSettings, setWirdSettings] = useState(false);
  const khatmah = useKhatmah();
  useEffect(() => {
    let alive = true;
    const load = async () => {
      try {
        const saved = await Promise.all(CONTINUE_KINDS.map(async kind => [kind, kind === 'quran' ? await loadQuranContinueReading() : continueReading(await window.electronAPI.settings.get(CONTINUE_KEY + '.' + kind),kind)] as const));
        if (alive) { setPositions(Object.fromEntries(saved)); setFailed(false); }
      } catch { if (alive) setFailed(true); }
    };
    void load();
    window.addEventListener('baglib:continue-reading',load);
    return () => { alive = false; window.removeEventListener('baglib:continue-reading',load); };
  }, []);
  const open = (target: string) => { void navigateStudyReference(target, books, openBookForReading, () => {}).catch(error => { if (!reportMissingLink(error)) setFailed(true); }); };
  const today = localDate();
  const daily = khatmah.plans.find(plan => plan.daily), others = khatmah.plans.filter(plan => plan !== daily);
  /** One reading plan: its pages for today, how far it is, and one button. */
  const card = (plan: KhatmahPlan, wird = false) => {
    const stats = khatmahStats(plan, today), whole = stats.completed === 604, left = stats.todayPages.length > 0;
    const next = left ? stats.todayPages[0] : Math.min(604, (stats.todayShare.at(-1) ?? 0) + 1);
    return <article key={plan.id} data-islamic-wird={wird ? 'set' : 'other'} className="rounded-2xl border border-subtle bg-surface p-5">
      <div className="flex items-start gap-3"><h2 dir="auto" className="min-w-0 flex-1 font-semibold leading-loose">{wird ? t('wirdTitle') : plan.title}</h2>
        {wird && <button type="button" data-islamic-wird-change onClick={() => setWirdSettings(true)} aria-label={t('wirdChange')} title={t('wirdChange')} className={BAR_ICON}><Settings2 className="size-[18px]" aria-hidden="true" /></button>}</div>
      <p className="mt-1 text-sm leading-loose tabular-nums">{whole ? t('khatmahCompleted') : plan.paused ? t('khatmahPaused') : left ? t('islamicWirdToday', { pages: formatDigits(`\u2066${pageRanges(stats.todayPages)}\u2069`, lang) }) : t('khatmahTodayDone')}</p>
      <div role="progressbar" aria-label={t('khatmahProgress')} aria-valuemin={0} aria-valuemax={604} aria-valuenow={stats.completed} className="my-3 h-2 w-full overflow-hidden rounded-full bg-border"><div className="h-full rounded-full bg-primary transition-all" style={{ width: `${Math.min(100, Math.max(0, stats.percent))}%` }} /></div>
      <div className="flex flex-wrap items-center justify-between gap-3"><p className="text-sm tabular-nums text-muted">{t('islamicWirdProgress', { pages: formatNumber(stats.completed, lang), all: formatNumber(604, lang) })}</p>
        {!whole && !plan.paused && <Button variant={left ? 'primary' : 'secondary'} data-islamic-wird-read onClick={() => openQuranPage({ script: plan.script, layout: plan.layout, page: next, khatmah: plan.id })}>{t(left ? 'islamicWirdRead' : 'wirdKeepReading')}</Button>}</div>
    </article>;
  };
  return <section data-islamic-hub dir={dir} className="min-h-0 flex-1 overflow-auto bg-canvas p-4 text-main sm:p-8">
    <div className="mx-auto max-w-5xl space-y-7">
      <header><h1 className="font-display text-2xl font-semibold leading-loose">{t('islamicHub')}</h1><p className="text-sm leading-loose text-muted">{t('islamicHubHint')}</p></header>
      <label className="flex items-center gap-3 rounded-2xl border border-subtle bg-surface px-4 py-3"><Search size={18} className="shrink-0 text-muted" /><input type="search" dir="auto" data-islamic-search value={query} maxLength={500} onChange={event => setQuery(event.target.value)} aria-label={t('islamicSearch')} placeholder={t('islamicSearch')} className="min-w-0 flex-1 bg-transparent text-sm leading-loose outline-none" /></label>
      {query.trim() && <StudySourcesSearch query={query} onLeave={() => setQuery('')} />}
      {(failed || khatmah.error) && <p role="alert">{t(khatmah.error || 'quranStorageError')}</p>}
      <section aria-label={t('islamicContinue')}><h2 className="mb-3 text-sm font-semibold text-muted">{t('islamicContinue')}</h2><div className="grid gap-4 sm:grid-cols-3">
        {entries.map(({kind,view,label,Icon}) => <article key={kind} data-islamic-entry={kind} className="min-w-0 rounded-2xl border border-subtle bg-surface p-5">
          <button type="button" onClick={() => setViewMode(view)} className="mb-4 flex w-full items-center gap-3 text-start font-semibold leading-loose"><Icon size={22} className="text-primary-text" />{t(label)}</button>
          {positions[kind] ? <button type="button" data-continue-reading={kind} onClick={() => open(positions[kind]!.target)} className="block w-full break-words text-start text-sm leading-loose text-primary-text hover:underline"><span className="block text-xs text-muted">{t('islamicContinue')}</span><bdi>{formatDigits(positions[kind]!.label, lang)}</bdi></button> : <p className="text-xs leading-loose text-muted">{t('islamicNoPosition')}</p>}
        </article>)}
      </div></section>
      {!khatmah.loading && !daily && <section data-islamic-wird="none" className="flex flex-wrap items-center gap-x-4 gap-y-3 rounded-2xl border border-subtle bg-surface p-5">
        <Target size={22} className="shrink-0 text-primary-text" aria-hidden="true" />
        <div className="min-w-0 flex-1 basis-56"><h2 className="font-semibold leading-loose">{t('wirdTitle')}</h2><p className="text-sm leading-loose text-muted">{t('islamicWirdHint')}</p></div>
        <Button data-islamic-wird-set onClick={() => setWirdSettings(true)}>{t('wirdSet')}</Button>
      </section>}
      {daily && card(daily, true)}
      {others.length > 0 && <section><h2 className="mb-3 text-sm font-semibold text-muted">{t('islamicOtherKhatmahs')}</h2><div className="grid gap-4 sm:grid-cols-2">{others.map(plan => card(plan))}</div></section>}
    </div>
    <WirdSettingsModal isOpen={wirdSettings} onClose={() => setWirdSettings(false)} />
  </section>;
}
