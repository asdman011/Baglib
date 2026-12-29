'use client';

import React, { useEffect, useRef, useState } from 'react';
import { Check, CheckCircle2, Target } from 'lucide-react';
import type { KhatmahPlan, WirdSettings } from '../../../shared/types/khatmah';
import type { TranslationKey } from '../../translations';
import { WIRD_RING_EVENT, khatmahReadingDwell, khatmahStats, pageRanges } from '../../../shared/khatmah';
import { useThemeLanguage } from '../context/WorkspaceContext';
import { featureEnabled } from '../../../shared/feature-flags';
import { useAddonEnabled } from '../features/useAddons';
import { Modal } from '../ui/Modal';
import { useKhatmah } from './useKhatmah';

// The revision cycle (muraja'a) keeps its own window, while memorisation is hidden (KEY-775).
const Revision = React.lazy(() => import('../dashboard/QuranWirdSettingsModal').then(module => ({ default: module.QuranWirdSettingsModal })));
type Khatmah = ReturnType<typeof useKhatmah>;
type Source = { script: string; layout: string };
const GOALS: readonly [number, TranslationKey][] = [[7, 'wirdManzil'], [14, 'wirdFortnight'], [30, 'wirdJuz'], [60, 'wirdHizb']];

/** Marks the page read once it has been in view, with the window in use, for twenty seconds. */
export function useWirdReading(khatmah: Khatmah, plan: KhatmahPlan | undefined, source: Source | null, page: number, visible: boolean) {
  const { mutate, today } = khatmah;
  const id = plan && plan.automatic && !plan.paused && today >= plan.startDate && source?.script === plan.script && source.layout === plan.layout && !plan.reads.some(read => read.page === page) ? plan.id : undefined;
  const script = source?.script, layout = source?.layout;
  useEffect(() => {
    if (!visible || !id || !script || !layout) return;
    const dwell = khatmahReadingDwell(() => { void mutate({ action: 'mark', id, script, layout, pages: [page], read: true }); });
    const update = () => dwell.update(!document.hidden && document.hasFocus());
    update();
    document.addEventListener('visibilitychange', update); window.addEventListener('focus', update); window.addEventListener('blur', update);
    return () => { dwell.dispose(); document.removeEventListener('visibilitychange', update); window.removeEventListener('focus', update); window.removeEventListener('blur', update); };
  }, [visible, id, script, layout, page, mutate]);
}

/** Choosing the wird: how long, from where, and when to be reminded. */
export function WirdSetup({ khatmah, source, page, onDone }: { khatmah: Khatmah; source: Source | null; /** The page being read, to begin from. */ page?: number; onDone: () => void }) {
  const { t, lang } = useThemeLanguage();
  const prayers = useAddonEnabled('athan');
  const plan = khatmah.plans.find(item => item.daily);
  const [goal, setGoal] = useState(plan?.goal ?? 30);
  const [own, setOwn] = useState(plan ? !GOALS.some(([days]) => days === plan.goal) : false);
  const [start, setStart] = useState<'stay' | 'first' | 'here'>(plan ? 'stay' : 'first');
  const [split, setSplit] = useState(plan?.prayers ?? false);
  const [remind, setRemind] = useState<'off' | 'fajr' | 'each' | 'time'>(!plan ? prayers ? 'fajr' : 'time' : !plan.reminder.enabled ? 'off' : plan.reminder.each ? 'each' : plan.reminder.prayer ? 'fajr' : 'time');
  const [time, setTime] = useState(plan?.reminder.time ?? '06:00');
  const number = (value: number) => new Intl.NumberFormat(lang).format(value);
  const from = start === 'here' && page ? page : 1;
  const left = start === 'stay' && plan ? 604 - khatmahStats(plan, khatmah.today).completed : 605 - from;
  const valid = Number.isInteger(goal) && goal >= 1 && goal <= 3660;
  const daily = valid ? Math.max(1, Math.ceil(left / goal)) : 0;
  const settings: WirdSettings = { goal, startPage: start === 'stay' ? null : from, prayers: split, reminder: { enabled: remind !== 'off', time, language: lang, ...(remind === 'fajr' ? { prayer: 'fajr' as const } : {}), ...(remind === 'each' ? { each: true } : {}) } };
  const chip = (on: boolean) => `cursor-pointer rounded-full border px-3 py-1.5 text-sm leading-relaxed focus-visible:outline-2 focus-visible:outline-focus ${on ? 'border-transparent bg-primary/12 font-bold text-primary-text' : 'border-subtle hover:bg-canvas'}`;
  const choice = (name: string, on: boolean, pick: () => void, label: React.ReactNode) => <button key={name} type="button" role="radio" aria-checked={on} data-wird-choice={name} onClick={pick} className={chip(on)}>{label}</button>;
  return <form data-wird-setup className="space-y-4 text-start" onSubmit={event => { event.preventDefault(); if (!valid || !source) return; void khatmah.mutate({ action: 'daily', settings, script: source.script, layout: source.layout, title: t('wirdTitle') }).then(done => { if (done) onDone(); }); }}>
    <div><h3 className="mb-2 text-sm text-muted" id="wird-goal">{t('wirdFinishIn')}</h3>
      <div role="radiogroup" aria-labelledby="wird-goal" className="flex flex-wrap gap-2">
        {GOALS.map(([days]) => choice(String(days), !own && goal === days, () => { setOwn(false); setGoal(days); }, t(days < 11 ? 'wirdDaysFew' : 'wirdDaysMany', { days: number(days) })))}
        {choice('own', own, () => setOwn(true), t('wirdOwn'))}
        {own && <label className="flex items-center gap-2 text-sm"><input data-wird-days type="number" min={1} max={3660} value={goal || ''} onChange={event => setGoal(Math.floor(Number(event.target.value)))} className="w-20 rounded-lg border border-subtle bg-canvas px-2 py-1.5" />{t('wirdDaysUnit')}</label>}
      </div></div>
    <p data-wird-summary className="rounded-xl bg-canvas px-3 py-2 text-sm leading-loose">{valid ? <>{!own && from === 1 && start !== 'stay' ? `${t(GOALS.find(([days]) => days === goal)?.[1] ?? 'wirdFortnight')} · ` : ''}{t('wirdPagesDay', { pages: number(daily) })}{split && <span className="block text-muted">{t('wirdPagesPrayer', { pages: number(Math.ceil(daily / 5)) })}</span>}</> : t('khatmahInvalid')}</p>
    <div><h3 className="mb-2 text-sm text-muted" id="wird-start">{t('wirdStart')}</h3>
      <div role="radiogroup" aria-labelledby="wird-start" className="flex flex-wrap gap-2">
        {plan && choice('stay', start === 'stay', () => setStart('stay'), t('wirdStartStay'))}
        {choice('first', start === 'first', () => setStart('first'), t('wirdStartFirst'))}
        {!!page && page > 1 && choice('here', start === 'here', () => setStart('here'), t('wirdStartHere', { page: number(page) }))}
      </div>
      {plan && start !== 'stay' && <p className="mt-2 text-xs leading-relaxed text-muted">{t('wirdStartsAgain')}</p>}</div>
    <label className="flex cursor-pointer items-center gap-2 text-sm"><input data-wird-prayers type="checkbox" checked={split} onChange={event => { setSplit(event.target.checked); if (!event.target.checked && remind === 'each') setRemind('fajr'); }} className="size-4 accent-primary" />{t('wirdSplit')}</label>
    <div><h3 className="mb-2 text-sm text-muted" id="wird-remind">{t('wirdRemind')}</h3>
      <div role="radiogroup" aria-labelledby="wird-remind" className="flex flex-wrap items-center gap-2">
        {prayers && choice('fajr', remind === 'fajr', () => setRemind('fajr'), t('wirdAfterFajr'))}
        {prayers && split && choice('each', remind === 'each', () => setRemind('each'), t('wirdAfterEach'))}
        {choice('time', remind === 'time', () => setRemind('time'), t('wirdAtTime'))}
        {remind === 'time' && <input data-wird-time type="time" required value={time} aria-label={t('khatmahReminderTime')} onChange={event => setTime(event.target.value)} className="rounded-lg border border-subtle bg-canvas px-2 py-1.5 text-sm" />}
        {choice('off', remind === 'off', () => setRemind('off'), t('wirdNoReminder'))}
      </div>
      {remind !== 'off' && <p className="mt-2 text-xs leading-relaxed text-muted">{t('wirdReminderNotice')}</p>}</div>
    {khatmah.error && <p role="alert" className="text-sm text-danger">{t(khatmah.error)}</p>}
    <div className="flex gap-2"><button type="submit" data-wird-save disabled={!valid || !source || khatmah.busy} className="cursor-pointer rounded-xl bg-primary px-4 py-2 text-sm font-semibold text-primary-contrast disabled:opacity-50">{t(plan ? 'save' : 'wirdBegin')}</button><button type="button" onClick={onDone} className="cursor-pointer rounded-xl px-4 py-2 text-sm text-muted hover:bg-canvas">{t('cancel')}</button></div>
  </form>;
}

/** The wird in the Quran bar: how far today is, the question whether it is finished, and its settings. */
export function QuranWirdButton({ khatmah, source, page, onOpenPage }: { khatmah: Khatmah; source: Source | null; page: number; onOpenPage: (plan: KhatmahPlan, page: number) => void }) {
  const { t, lang } = useThemeLanguage();
  const [open, setOpen] = useState<'ask' | 'setup' | null>(null);
  const root = useRef<HTMLDivElement>(null);
  const trigger = useRef<HTMLButtonElement>(null);
  // What "Yes" marked, so it can be taken back.
  const [marked, setMarked] = useState<{ day: string; pages: number[] } | null>(null);
  // QRN-12: with the Quran on screen, a reminder is a ring on this button instead of a message over the page.
  const [ringing, setRinging] = useState(false);
  useEffect(() => {
    let timer: ReturnType<typeof setTimeout>;
    const ring = () => { setRinging(true); clearTimeout(timer); timer = setTimeout(() => setRinging(false), 8000); };
    window.addEventListener(WIRD_RING_EVENT, ring);
    return () => { window.removeEventListener(WIRD_RING_EVENT, ring); clearTimeout(timer); };
  }, []);
  useEffect(() => {
    if (!open) return;
    const away = (event: PointerEvent) => { if (!root.current?.contains(event.target as Node)) setOpen(null); };
    const key = (event: KeyboardEvent) => { if (event.key === 'Escape') { event.stopPropagation(); setOpen(null); trigger.current?.focus(); } };
    document.addEventListener('pointerdown', away); document.addEventListener('keydown', key, true);
    return () => { document.removeEventListener('pointerdown', away); document.removeEventListener('keydown', key, true); };
  }, [open]);
  if (khatmah.loading) return null;
  const plan = khatmah.plans.find(item => item.daily);
  const stats = plan && khatmahStats(plan, khatmah.today);
  const number = (value: number) => new Intl.NumberFormat(lang).format(value);
  const total = stats?.todayShare.length ?? 0, left = stats?.todayPages.length ?? 0;
  const whole = stats?.completed === 604, done = !!plan && !plan.paused && (whole || left === 0);
  const label = !plan ? t('wirdSet') : whole ? t('khatmahCompleted') : done ? t('wirdFinished') : `${t('wirdToday')} · ${t('wirdOf', { done: number(total - left), total: number(total) })}`;
  const mark = (pages: number[], read: boolean) => khatmah.mutate({ action: 'mark', id: plan!.id, script: plan!.script, layout: plan!.layout, pages, read });
  const button = 'cursor-pointer rounded-xl px-3 py-2 text-sm font-semibold focus-visible:outline-2 focus-visible:outline-focus disabled:opacity-50';
  return <div ref={root} className="relative shrink-0">
    <button ref={trigger} type="button" data-quran-wird={!plan ? 'none' : done ? 'done' : 'open'} aria-haspopup="dialog" aria-expanded={open !== null} title={label} data-ringing={ringing || undefined} onClick={() => setOpen(shown => shown ? null : plan ? 'ask' : 'setup')}
      className={`relative inline-flex cursor-pointer items-center gap-1.5 overflow-hidden whitespace-nowrap rounded-full border px-3 py-1.5 text-xs font-semibold leading-relaxed focus-visible:outline-2 focus-visible:outline-focus ${ringing ? 'ring-2 ring-primary ring-offset-2 ring-offset-canvas motion-safe:animate-pulse' : ''} ${done ? 'border-transparent bg-emerald-600 text-white' : plan ? 'border-emerald-600/30 text-emerald-800 hover:bg-emerald-500/10 dark:text-emerald-200' : 'border-subtle text-muted hover:bg-canvas hover:text-main'}`}>
      {plan && !done && total > 0 && <span aria-hidden="true" className="absolute inset-y-0 start-0 -z-0 bg-emerald-500/15 transition-[width] duration-500" style={{ width: `${(total - left) / total * 100}%` }} />}
      <span className="relative flex items-center gap-1.5">{done ? <CheckCircle2 className="size-4" aria-hidden="true" /> : <Target className="size-4" aria-hidden="true" />}<span className="max-sm:sr-only">{label}</span></span>
    </button>
    {open && <div role="dialog" aria-label={t('wirdTitle')} data-quran-wird-panel className={`absolute end-0 top-full z-50 mt-2 max-h-[75dvh] max-w-[calc(100vw-1.5rem)] overflow-y-auto rounded-2xl border border-subtle bg-surface p-4 text-main shadow-xl ${open === 'setup' ? 'w-96' : 'w-72'}`}>
      {open === 'setup' ? <><h2 className="mb-3 text-base font-bold leading-relaxed">{t('wirdTitle')}</h2><WirdSetup khatmah={khatmah} source={source} page={page} onDone={() => setOpen(null)} /></>
        : plan && stats && <div className="space-y-3">
          <h2 className="text-sm font-bold leading-relaxed">{t(done ? 'wirdFinishedNote' : 'wirdAsk')}</h2>
          {total > 0 && <p className="text-xs leading-relaxed text-muted">{t('khatmahPages', { pages: `\u2066${pageRanges(done ? stats.todayShare : stats.todayPages)}\u2069` })}</p>}
          {done ? <div className="flex flex-wrap gap-2">
            {!whole && <button type="button" data-wird-keep onClick={() => { setOpen(null); onOpenPage(plan, Math.min(604, (stats.todayShare.at(-1) ?? page) + 1)); }} className={`${button} border border-subtle hover:bg-canvas`}>{t('wirdKeepReading')}</button>}
            {marked?.day === khatmah.today && <button type="button" data-wird-undo disabled={khatmah.busy} onClick={() => void mark(marked.pages, false).then(ok => { if (ok) setMarked(null); })} className={`${button} text-muted hover:bg-canvas`}>{t('wirdNotYet')}</button>}
          </div> : <div className="flex flex-wrap gap-2">
            <button type="button" data-wird-yes disabled={khatmah.busy || plan.paused} onClick={() => { const pages = stats.todayPages; void mark(pages, true).then(ok => { if (ok) { setMarked({ day: khatmah.today, pages }); setOpen(null); } }); }} className={`${button} inline-flex items-center gap-1.5 bg-primary text-primary-contrast`}><Check className="size-4" aria-hidden="true" />{t('wirdYes')}</button>
            <button type="button" data-wird-keep onClick={() => { setOpen(null); onOpenPage(plan, stats.todayPages[0]); }} className={`${button} border border-subtle hover:bg-canvas`}>{t('wirdKeepReading')}</button>
          </div>}
          {khatmah.error && <p role="alert" className="text-xs text-danger">{t(khatmah.error)}</p>}
          <button type="button" data-wird-change onClick={() => setOpen('setup')} className="cursor-pointer text-xs text-muted underline-offset-2 hover:text-main hover:underline">{t('wirdChange')}</button>
        </div>}
    </div>}
  </div>;
}

/** The same choices from Settings and from Home. */
export function WirdSettingsModal({ isOpen, onClose }: { isOpen: boolean; onClose: () => void }) {
  const { t } = useThemeLanguage();
  const [revision, setRevision] = useState(false);
  if (revision) return <React.Suspense fallback={null}><Revision isOpen={isOpen} onClose={() => { setRevision(false); onClose(); }} /></React.Suspense>;
  return <Modal open={isOpen} onClose={onClose} title={t('wirdTitle')} size="md">{isOpen && <WirdSettingsBody onClose={onClose} />}{featureEnabled('quranMemorisation') && <button type="button" onClick={() => setRevision(true)} className="mt-3 cursor-pointer text-xs text-muted underline">{t('quranWirdMurajaaSection')}</button>}</Modal>;
}
function WirdSettingsBody({ onClose }: { onClose: () => void }) {
  const { t } = useThemeLanguage();
  const khatmah = useKhatmah();
  const [source, setSource] = useState<Source | null | undefined>();
  useEffect(() => {
    let alive = true;
    void window.electronAPI?.quran?.readerCatalog().then(result => {
      if (!alive || !result.ok) { if (alive) setSource(null); return; }
      const script = result.data.sources.find(item => item.kind === 'script' && item.profile === 'hafs'), layout = result.data.sources.find(item => item.kind === 'mushaf-layout' && item.profile === 'hafs');
      setSource(script && layout ? { script: script.id, layout: layout.id } : null);
    }).catch(() => { if (alive) setSource(null); });
    return () => { alive = false; };
  }, []);
  if (khatmah.loading || source === undefined) return <p role="status" className="text-sm">{t('quranLoading')}</p>;
  if (!source) return <p role="status" className="text-sm leading-loose">{t('quranMushafLayoutRequired')}</p>;
  return <WirdSetup khatmah={khatmah} source={source} onDone={onClose} />;
}
