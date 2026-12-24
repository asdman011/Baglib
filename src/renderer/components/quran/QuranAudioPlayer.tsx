'use client';

import React, { useCallback, useEffect, useRef, useState } from 'react';
import { CheckCircle2, ChevronDown, Download, Pause, Play, Repeat, SkipBack, SkipForward, SlidersHorizontal, Volume2, VolumeX, X } from 'lucide-react';
import type { QuranReaderSource } from '../../../shared/types/quran';
import type { TranslationKey } from '../../translations';
import { RECITE_GAPS, RECITE_SPEEDS, RECITE_TIMES, type ReciteAyah, type ReciteKind } from '../../../shared/quran-recite';
import { quranResourceName } from '../../../shared/quran-resource-names';
import { useRecitation, type QuranAudioState, type ReciteRequest } from './useRecitation';

type Translate = (key: TranslationKey, params?: Record<string, string | number>) => string;
type Surah = { number: number; count: number; arabic?: string; name?: string };
const KINDS: readonly [ReciteKind, TranslationKey][] = [['ayah', 'quranReciteAyah'], ['surah', 'quranReciteSurah'], ['juz', 'quranReciteJuz'], ['range', 'quranReciteRange']];
const TIMES: Record<number, TranslationKey> = { 1: 'quranRepeatOnce', 2: 'quranRepeatTwice', 3: 'quranRepeatThrice', 0: 'quranRepeatForever' };

/** A panel that opens upward from a button of the player. */
function Panel({ open, onClose, label, children, wide = false, name }: { open: boolean; onClose: () => void; label: string; children: React.ReactNode; wide?: boolean; name: string }) {
  const box = useRef<HTMLDivElement>(null);
  const close = useRef(onClose);
  useEffect(() => { close.current = onClose; });
  useEffect(() => {
    if (!open) return;
    const before = document.activeElement as HTMLElement | null;
    box.current?.querySelector<HTMLElement>('[aria-checked=true],button,select,input')?.focus({ preventScroll: true });
    const key = (event: KeyboardEvent) => { if (event.key === 'Escape') { event.preventDefault(); event.stopImmediatePropagation(); close.current(); if (before?.isConnected) before.focus({ preventScroll: true }); } };
    const away = (event: PointerEvent) => { const target = event.target as Element; if (!box.current?.contains(target) && !target.closest(`[data-player-opens="${name}"]`)) close.current(); };
    document.addEventListener('keydown', key, true); document.addEventListener('pointerdown', away, true);
    return () => { document.removeEventListener('keydown', key, true); document.removeEventListener('pointerdown', away, true); };
  }, [open, name]);
  if (!open) return null;
  return <div ref={box} role="dialog" aria-label={label} data-player-panel={name} className={`absolute bottom-full end-20 z-50 mb-2 max-h-[min(26rem,60dvh)] overflow-y-auto overscroll-contain rounded-2xl border border-subtle bg-surface p-3 text-sm text-main shadow-2xl motion-safe:animate-[quran-player-rise_180ms_ease-out] ${wide ? 'w-96' : 'w-72'} max-w-[calc(100%-6rem)]`}>{children}</div>;
}
/** One of a few, moved through with the arrow keys. */
function Choice<Value extends string | number>({ label, value, options, onChange, name }: { label: string; value: Value; options: readonly { value: Value; label: string }[]; onChange: (value: Value) => void; name: string }) {
  return <div className="space-y-1.5"><h3 className="text-xs font-semibold text-muted">{label}</h3>
    <div role="radiogroup" aria-label={label} className="flex rounded-xl bg-canvas p-0.5">{options.map((option, index) => <button key={option.value} type="button" role="radio" aria-checked={option.value === value} tabIndex={option.value === value ? 0 : -1} data-player-choice={`${name}:${option.value}`} onClick={() => onChange(option.value)}
      onKeyDown={event => { if (!['ArrowRight', 'ArrowLeft'].includes(event.key)) return; event.preventDefault(); event.stopPropagation(); const rtl = event.currentTarget.closest('[dir]')?.getAttribute('dir') === 'rtl', next = (index + ((event.key === 'ArrowRight') === rtl ? -1 : 1) + options.length) % options.length; onChange(options[next].value); (event.currentTarget.parentElement?.children[next] as HTMLElement | undefined)?.focus(); }}
      className="min-w-0 flex-1 cursor-pointer rounded-lg px-1.5 py-1.5 text-xs leading-relaxed text-muted focus-visible:outline-2 focus-visible:outline-focus aria-checked:bg-surface aria-checked:font-semibold aria-checked:text-main aria-checked:shadow-sm">{option.label}</button>)}</div></div>;
}

export interface QuranAudioPlayerProps {
  request: ReciteRequest; surahs: readonly Surah[]; reciters: QuranReaderSource[]; activeReciterId: string; onSelectReciter: (id: string) => void;
  t: Translate; lang: 'ar' | 'en'; dir: 'rtl' | 'ltr';
  onAyahChange: (surah: number, ayah: number) => void; onAudioStateChange: (state: QuranAudioState | null) => void; onClose: () => void;
}

/** KEY-817: the player. One row under the page, never over it: what is recited, how it is repeated, and the rest behind a button. */
export function QuranAudioPlayer({ request, surahs, reciters, activeReciterId, onSelectReciter, t, lang, dir, onAyahChange, onAudioStateChange, onClose }: QuranAudioPlayerProps) {
  const recitation = useRecitation({ request, reciter: activeReciterId, counts: surahs, onAyah: onAyahChange, onState: onAudioStateChange });
  const { plan, at, habits } = recitation;
  const [panel, setPanel] = useState<'what' | 'repeat' | 'more' | null>(request.choose ? 'what' : null);
  const [asked, setAsked] = useState(request.key);
  if (asked !== request.key) { setAsked(request.key); if (request.choose) setPanel('what'); }
  const digits = new Intl.NumberFormat(lang, { useGrouping: false }), number = (value: number) => digits.format(value);
  const nameOf = (surah: number) => { const entry = surahs.find(item => item.number === surah); return (lang === 'ar' ? entry?.arabic : entry?.name) || t('quranSurahNumber', { number: surah }); };
  const place = (one: ReciteAyah) => `${nameOf(one.surah)} ${number(one.ayah)}`;
  // What is recited, in the reader's words.
  const what = plan.kind === 'ayah' ? t('quranReciteAyah') : plan.kind === 'surah' ? `${t('quranSurah')}: ${nameOf(plan.from.surah)}` : `${place(plan.from)} – ${place(plan.to)}`;
  const rounds = plan.times === 1 ? '' : plan.times === 0 ? t('quranRepeatRoundForever', { round: number(at.round) }) : t('quranRepeatRound', { round: number(at.round), times: number(plan.times) });
  const repeating = plan.times === 1 ? t('quranRepeatOff') : `${t(plan.each === 'ayah' ? 'quranRepeatEachAyah' : 'quranRepeatWholeRange')} · ${rounds}`;

  const clock = (seconds: number) => { if (!Number.isFinite(seconds) || seconds < 0) seconds = 0; const rest = Math.floor(seconds % 60); return `${number(Math.floor(seconds / 60))}:${rest < 10 ? number(0) : ''}${number(rest)}`; };
  const button = 'inline-flex shrink-0 cursor-pointer items-center justify-center rounded-full p-2 text-muted hover:bg-canvas hover:text-main focus-visible:outline-2 focus-visible:outline-focus disabled:cursor-default disabled:opacity-30';
  const chip = 'inline-flex min-w-0 cursor-pointer items-center gap-1.5 rounded-full border border-subtle px-3 py-1.5 text-xs leading-relaxed hover:bg-canvas focus-visible:outline-2 focus-visible:outline-focus aria-expanded:bg-canvas';
  const opens = (id: 'what' | 'repeat' | 'more') => ({ 'data-player-opens': id, 'aria-haspopup': 'dialog' as const, 'aria-expanded': panel === id, onClick: () => setPanel(before => before === id ? null : id) });
  return <div dir={dir} role="region" aria-label={t('quranPlayer')} data-quran-player data-player-kind={plan.kind} data-player-each={plan.each} data-player-round={at.round} data-player-at={`${at.surah}:${at.ayah}`} data-player-ended={recitation.ended || undefined} className="relative border-t border-subtle bg-surface text-main shadow-[0_-8px_24px_-18px_rgb(0_0_0/.45)]">
    <input type="range" dir="ltr" min={0} max={recitation.duration || 1} step={.1} value={Math.min(recitation.time, recitation.duration || 1)} onChange={event => recitation.seek(Number(event.target.value))} aria-label={t('quranPlayerSeek')} aria-valuetext={`${clock(recitation.time)} / ${clock(recitation.duration)}`} data-player-seek
      className="absolute inset-x-0 -top-[5px] h-[10px] w-full cursor-pointer appearance-none bg-transparent [&::-webkit-slider-runnable-track]:h-[3px] [&::-webkit-slider-runnable-track]:bg-[linear-gradient(to_right,var(--color-primary)_var(--played),var(--color-border)_var(--played))] [&::-webkit-slider-thumb]:-mt-[4px] [&::-webkit-slider-thumb]:size-[11px] [&::-webkit-slider-thumb]:appearance-none [&::-webkit-slider-thumb]:rounded-full [&::-webkit-slider-thumb]:bg-primary [&::-webkit-slider-thumb]:opacity-0 hover:[&::-webkit-slider-thumb]:opacity-100 focus-visible:[&::-webkit-slider-thumb]:opacity-100" style={{ '--played': `${recitation.duration ? recitation.time / recitation.duration * 100 : 0}%` } as React.CSSProperties} />
    <div className="mx-auto flex max-w-5xl items-center gap-2 px-3 py-2 max-xl:pe-20">
      <button type="button" data-player-play onClick={recitation.toggle} title={t(recitation.isPlaying ? 'quranAudioPause' : 'quranPlayerPlay')} aria-label={t(recitation.isPlaying ? 'quranAudioPause' : 'quranPlayerPlay')} className="inline-flex size-11 shrink-0 cursor-pointer items-center justify-center rounded-full bg-primary text-primary-contrast shadow-sm transition-transform hover:scale-105 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-focus motion-reduce:transition-none">{recitation.isPlaying ? <Pause className="size-5" fill="currentColor" /> : <Play className="size-5 translate-x-px" fill="currentColor" />}</button>
      <button type="button" data-player-previous disabled={!recitation.canMove(-1)} onClick={() => recitation.move(-1)} title={t('quranAudioPrev')} aria-label={t('quranAudioPrev')} className={button}><SkipBack className="size-4.5 rtl:rotate-180" /></button>
      <button type="button" data-player-next disabled={!recitation.canMove(1)} onClick={() => recitation.move(1)} title={t('quranAudioNext')} aria-label={t('quranAudioNext')} className={button}><SkipForward className="size-4.5 rtl:rotate-180" /></button>
      <div className="min-w-0 flex-1 px-1" aria-live="polite">
        <p data-player-now className="truncate text-sm font-semibold leading-relaxed"><bdi>{place(at)}</bdi></p>
        <p data-player-status className="truncate text-xs leading-relaxed text-muted">{recitation.failed ? <span role="alert" className="text-danger">{t('quranPlayerFailed')}</span> : recitation.ended ? t('quranPlayerDone') : recitation.waiting ? t('quranPlayerWaiting') : <>{quranResourceName(reciters.find(item => item.id === activeReciterId) ?? { title: '' } as QuranReaderSource, lang)}</>}</p>
      </div>
      <button type="button" data-player-what {...opens('what')} title={t('quranReciteWhat')} className={`${chip} max-w-64 max-sm:hidden`}><span className="truncate">{what}</span><ChevronDown className="size-3.5 shrink-0" aria-hidden="true" /></button>
      <button type="button" data-player-repeat {...opens('repeat')} title={t('quranRepeatTitle')} className={`${chip} ${plan.times === 1 ? '' : 'border-primary text-primary-text'}`}><Repeat className="size-3.5 shrink-0" aria-hidden="true" /><span className="truncate max-md:hidden" data-player-repeat-status>{repeating}</span></button>
      <button type="button" {...opens('more')} title={t('quranPlayerMore')} aria-label={t('quranPlayerMore')} className={button}><SlidersHorizontal className="size-4.5" /></button>
      <button type="button" data-player-close onClick={onClose} title={t('quranPlayerClose')} aria-label={t('quranPlayerClose')} className={button}><X className="size-4.5" /></button>
    </div>
    <Panel name="what" open={panel === 'what'} onClose={() => setPanel(null)} label={t('quranReciteWhat')} wide>
      <WhatToRecite key={`${request.key}:${plan.kind}`} plan={plan} at={at} surahs={surahs} nameOf={nameOf} number={number} place={place} t={t} onKind={recitation.choose} onRange={(from, to) => { recitation.range(from, to); setPanel(null); }} startRange={Boolean(request.choose) || plan.kind === 'range'} />
    </Panel>
    <Panel name="repeat" open={panel === 'repeat'} onClose={() => setPanel(null)} label={t('quranRepeatTitle')}><div className="space-y-3">
      <Choice name="times" label={t('quranRepeatTimes')} value={plan.times} options={RECITE_TIMES.map(value => ({ value, label: t(TIMES[value]) }))} onChange={times => recitation.repeat({ times })} />
      <Choice name="each" label={t('quranRepeatWhat')} value={plan.each} options={[{ value: 'ayah', label: t('quranRepeatEachAyah') }, { value: 'range', label: t('quranRepeatWholeRange') }]} onChange={each => recitation.repeat({ each })} />
      <Choice name="gap" label={t('quranAudioGapDuration')} value={habits.gap} options={RECITE_GAPS.map(value => ({ value, label: value ? t('quranAudioGapSeconds', { seconds: number(value) }) : t('quranAudioGapNone') }))} onChange={recitation.setGap} />
    </div></Panel>
    <Panel name="more" open={panel === 'more'} onClose={() => setPanel(null)} label={t('quranPlayerMore')}><div className="space-y-3">
      <label className="block space-y-1.5"><span className="text-xs font-semibold text-muted">{t('quranAudioReciter')}</span><select data-player-reciter value={activeReciterId} onChange={event => onSelectReciter(event.target.value)} className="w-full rounded-lg border border-subtle bg-canvas px-2 py-1.5 text-sm">{reciters.map(item => <option key={item.id} value={item.id}>{quranResourceName(item, lang)}</option>)}</select></label>
      <Choice name="speed" label={t('quranAudioSpeed')} value={habits.speed} options={RECITE_SPEEDS.map(value => ({ value, label: `${new Intl.NumberFormat(lang).format(value)}×` }))} onChange={recitation.setSpeed} />
      <SleepTimer onEnd={() => void recitation.pause()} number={number} t={t} />
      <div className="flex items-center gap-2"><button type="button" onClick={() => recitation.setVolume(recitation.volume ? 0 : 1)} title={t('islamicMute')} aria-label={t('islamicMute')} aria-pressed={!recitation.volume} className={button}>{recitation.volume ? <Volume2 className="size-4.5" /> : <VolumeX className="size-4.5" />}</button><input type="range" min={0} max={1} step={.05} value={recitation.volume} onChange={event => recitation.setVolume(Number(event.target.value))} aria-label={t('islamicVolume')} className="min-w-0 flex-1 cursor-pointer accent-primary" /></div>
      <OfflineCopy reciter={activeReciterId} surah={at.surah} count={surahs.find(item => item.number === at.surah)?.count ?? 0} number={number} t={t} />
    </div></Panel>
  </div>;
}

/** This ayah, its surah, its juz, or from any ayah to any other. */
function WhatToRecite({ plan, at, surahs, nameOf, number, place, t, onKind, onRange, startRange }: { plan: { kind: ReciteKind; from: ReciteAyah; to: ReciteAyah }; at: ReciteAyah; surahs: readonly Surah[]; nameOf: (surah: number) => string; number: (value: number) => string; place: (at: ReciteAyah) => string; t: Translate; onKind: (kind: Exclude<ReciteKind, 'range'>) => void; onRange: (from: ReciteAyah, to: ReciteAyah) => void; startRange: boolean }) {
  const [ranging, setRanging] = useState(startRange);
  const [from, setFrom] = useState(plan.kind === 'range' ? plan.from : at);
  const [to, setTo] = useState(plan.kind === 'range' && plan.to.surah >= plan.from.surah && (plan.to.surah !== plan.from.surah || plan.to.ayah !== plan.from.ayah) ? plan.to : { surah: at.surah, ayah: surahs.find(item => item.number === at.surah)?.count ?? at.ayah });
  const end = (label: TranslationKey, id: string, value: ReciteAyah, change: (value: ReciteAyah) => void) => <div className="flex items-center gap-2"><span className="w-10 shrink-0 text-xs text-muted">{t(label)}</span>
    <select data-recite-surah={id} aria-label={`${t(label)}: ${t('quranSurah')}`} value={value.surah} onChange={event => change({ surah: Number(event.target.value), ayah: 1 })} className="min-w-0 flex-1 rounded-lg border border-subtle bg-canvas px-2 py-1.5 text-sm">{surahs.map(item => <option key={item.number} value={item.number}>{number(item.number)} · {nameOf(item.number)}</option>)}</select>
    <select data-recite-ayah={id} aria-label={`${t(label)}: ${t('quranVerse')}`} value={value.ayah} onChange={event => change({ ...value, ayah: Number(event.target.value) })} className="w-20 rounded-lg border border-subtle bg-canvas px-2 py-1.5 text-sm">{Array.from({ length: surahs.find(item => item.number === value.surah)?.count ?? value.ayah }, (_, index) => <option key={index + 1} value={index + 1}>{number(index + 1)}</option>)}</select></div>;
  return <div className="space-y-3">
    <Choice name="kind" label={t('quranReciteWhat')} value={ranging ? 'range' : plan.kind} options={KINDS.map(([value, label]) => ({ value, label: t(label) }))} onChange={kind => { if (kind === 'range') setRanging(true); else { setRanging(false); onKind(kind); } }} />
    {ranging ? <div className="space-y-2" data-recite-range>{end('quranReciteFrom', 'from', from, setFrom)}{end('quranReciteTo', 'to', to, setTo)}
      <button type="button" data-recite-start onClick={() => onRange(from, to)} className="w-full cursor-pointer rounded-xl bg-primary px-3 py-2 text-sm font-semibold text-primary-contrast focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-focus">{t('quranReciteStart')}</button></div>
      : <p data-recite-extent className="text-xs leading-relaxed text-muted"><bdi>{place(plan.from)}</bdi>{plan.kind !== 'ayah' && <> – <bdi>{place(plan.to)}</bdi></>}</p>}
  </div>;
}

function SleepTimer({ onEnd, number, t }: { onEnd: () => void; number: (value: number) => string; t: Translate }) {
  const [until, setUntil] = useState<{ minutes: number; at: number } | null>(null);
  const end = useRef(onEnd);
  useEffect(() => { end.current = onEnd; });
  useEffect(() => { if (!until) return; const timer = setTimeout(() => { end.current(); setUntil(null); }, until.at - Date.now()); return () => clearTimeout(timer); }, [until]);
  return <Choice name="sleep" label={t('quranAudioSleepTimer')} value={until?.minutes ?? 0} options={[0, 15, 30, 60].map(value => ({ value, label: value ? t('quranAudioSleepMinutes', { minutes: number(value) }) : t('quranOff') }))} onChange={minutes => setUntil(minutes ? { minutes, at: Date.now() + minutes * 60_000 } : null)} />;
}

/** Keeps a surah, or the whole recitation, on this computer. */
function OfflineCopy({ reciter, surah, count, number, t }: { reciter: string; surah: number; count: number; number: (value: number) => string; t: Translate }) {
  const [scope, setScope] = useState<'surah' | 'quran'>('surah');
  const [job, setJob] = useState('');
  const [progress, setProgress] = useState<{ done: number; all: number } | null>(null);
  const [failed, setFailed] = useState(false);
  const [complete, setComplete] = useState('');
  const key = `${reciter}:${surah}`;
  const check = useCallback(async () => { if (!reciter) return; const result = await window.electronAPI.quran.surahAudioStatus?.({ pack: reciter, surah }).catch(() => null); if (result?.ok) setComplete(result.data.isComplete ? `${reciter}:${surah}` : ''); }, [reciter, surah]);
  useEffect(() => { const timer = setTimeout(() => void check(), 0); return () => clearTimeout(timer); }, [check]);
  useEffect(() => {
    if (!job) return;
    let alive = true;
    const load = async () => {
      const result = await window.electronAPI.quran.library({ view: 'downloads' });
      const found = result.ok ? result.data.jobs.find(value => value.id === job) : undefined;
      if (!alive || !found) return;
      if (found.progressUnit === 'files') setProgress({ done: found.received, all: found.total });
      if (['complete', 'failed', 'cancelled'].includes(found.state)) { setJob(''); setProgress(null); setFailed(found.state === 'failed'); if (found.state === 'complete') void check(); }
    };
    void load().catch(() => {});
    const unsubscribe = window.electronAPI.quran.onChanged(() => { void load().catch(() => {}); });
    return () => { alive = false; unsubscribe(); };
  }, [job, check]);
  const start = async () => {
    setFailed(false); setProgress({ done: 0, all: scope === 'surah' ? count : 6236 });
    try { const result = await window.electronAPI.quran.downloadRecitation({ pack: reciter, surah: scope === 'surah' ? surah : undefined }); if (!result.ok) throw new Error(result.error); setJob(result.data); } catch { setProgress(null); setFailed(true); }
  };
  const have = scope === 'surah' && complete === key;
  return <div className="space-y-1.5 border-t border-subtle pt-3"><h3 className="text-xs font-semibold text-muted">{t('quranPlayerOffline')}</h3>
    <div className="flex items-center gap-2"><select aria-label={t('quranAudioDownloadScope')} value={scope} disabled={progress !== null} onChange={event => setScope(event.target.value as 'surah' | 'quran')} className="min-w-0 flex-1 rounded-lg border border-subtle bg-canvas px-2 py-1.5 text-xs"><option value="surah">{t('quranAudioThisSurah')}</option><option value="quran">{t('quranAudioWholeQuran')}</option></select>
      {progress ? <button type="button" onClick={() => { if (job) void window.electronAPI.quran.cancel(job); }} className="inline-flex cursor-pointer items-center gap-1.5 rounded-lg border border-subtle px-2.5 py-1.5 text-xs hover:bg-canvas"><X className="size-3.5" aria-hidden="true" />{t('quranCancel')} <span className="tabular-nums text-muted">{number(progress.done)}/{number(progress.all)}</span></button>
        : have ? <span className="inline-flex items-center gap-1.5 text-xs text-muted"><CheckCircle2 className="size-4 text-emerald-600" aria-hidden="true" />{t('quranAudioOfflineReady')}</span>
          : <button type="button" data-player-download disabled={!reciter} onClick={() => void start()} className="inline-flex cursor-pointer items-center gap-1.5 rounded-lg border border-subtle px-2.5 py-1.5 text-xs hover:bg-canvas"><Download className="size-3.5" aria-hidden="true" />{t('quranDownload')}</button>}</div>
    {failed && <p role="alert" className="text-xs leading-relaxed text-danger">{t('quranAudioDownloadFailed')}</p>}</div>;
}
export type { QuranAudioState } from './useRecitation';
