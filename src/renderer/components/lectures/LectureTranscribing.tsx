'use client';

import React, { useEffect, useState, useSyncExternalStore } from 'react';
import { Captions, Minus, X } from 'lucide-react';
import { useThemeLanguage } from '../context/WorkspaceContext';
import { localizeDigits } from '../dashboard/planner-helpers';
import { Button } from '../ui/Button';
import { Modal } from '../ui/Modal';
import { FeatureNotice } from '../features/FeatureNotice';
import { formatCountText } from '../../../shared/count-format';
import type { WhisperLanguage } from '../../../shared/transcription';
import { answerTranscription, dismissTranscribing, lectureTranscribing, stopTranscribing, transcribingTime, type LectureToTranscribe } from '../../libs/lecture-transcribing';

/** How long the note that all went well stays. */
const DONE_FOR = 8000;

/** KEY-839: the question when lectures are added, and how far the writing down is. Mounted once in the app's layout. */
export function LectureTranscribing() {
  const { t, dir, lang } = useThemeLanguage();
  const [folded, setFolded] = useState(false);
  const { asked, wanted, queue } = useSyncExternalStore(lectureTranscribing.subscribe, lectureTranscribing.state, lectureTranscribing.state);
  const now = queue.find(item => item.state === 'working') ?? queue.find(item => item.state === 'waiting');
  const done = queue.filter(item => item.state === 'done').length, failed = queue.filter(item => item.state === 'failed').length, stopped = queue.some(item => item.state === 'stopped');
  const well = queue.length > 0 && !now && !failed;
  useEffect(() => {
    if (!well) return;
    const timer = window.setTimeout(dismissTranscribing, stopped ? 0 : DONE_FOR);
    return () => window.clearTimeout(timer);
  }, [well, stopped]);
  return <>
    {asked.length > 0 && <TranscribeQuestion key={asked.map(item => item.id).join()} lectures={asked} wanted={wanted} />}
    {/* It may take an hour: folded, it leaves the page free. It stands over the assistant's button. */}
    {now && folded && <button type="button" data-lecture-transcribing="working" data-lecture-transcribing-folded onClick={() => setFolded(false)} aria-label={`${t('lectureTranscribingLabel')}: ${now.title}`} title={now.title}
      className="fixed bottom-[calc(var(--assistant-bottom,3rem)+4rem)] end-5 z-[70] inline-flex items-center gap-1.5 rounded-full border border-border bg-surface-raised px-3 py-1.5 text-sm text-text shadow-lg"><Captions className="size-4 text-text-muted" aria-hidden="true" /><bdi>{localizeDigits(String(now.percent), lang)}{dir === 'rtl' ? "\u066a" : "%"}</bdi></button>}
    {queue.length > 0 && !(stopped && well) && !(now && folded) && <aside dir={dir} data-lecture-transcribing={now ? 'working' : 'ended'} aria-label={t('lectureTranscribingLabel')} className="fixed bottom-[calc(var(--assistant-bottom,3rem)+4rem)] end-5 z-[70] w-[min(330px,calc(100vw-32px))] space-y-2 rounded-xl border border-border bg-surface-raised p-3 text-start leading-relaxed text-text shadow-lg">
      <div className="flex items-start gap-2">
        <Captions className="mt-1 size-4 shrink-0 text-text-muted" aria-hidden="true" />
        <div className="min-w-0 flex-1" role="status">
          {now ? <><p className="text-sm font-semibold">{queue.length > 1 ? t('lectureTranscribingSome', { number: Math.min(queue.length, queue.filter(item => item.state !== 'waiting' && item.state !== 'working').length + 1), count: queue.length }) : t('lectureTranscribingOne')}</p>
            <p dir="auto" title={now.title} className="truncate text-sm text-text-muted">{now.title}</p></>
            : <><p data-lecture-transcribing-end className="text-sm font-semibold">{done ? t(done === 1 ? 'lectureTranscribedOne' : 'lectureTranscribedSome', { count: done }) : t('transcribeFailed')}</p>
              {failed > 0 && <p className="text-sm text-danger"><bdi>{t('lectureTranscribeFailedNames', { names: queue.filter(item => item.state === 'failed').map(item => item.title).join(dir === 'rtl' ? '، ' : ', ') })}</bdi></p>}</>}
        </div>
        {now ? <><button type="button" data-lecture-transcribing-stop onClick={stopTranscribing} className="shrink-0 rounded-lg border border-border px-2 py-0.5 text-sm hover:bg-text/7">{t('lectureTranscribingStop')}</button>
          <button type="button" data-lecture-transcribing-fold aria-label={t('lectureTranscribingFold')} title={t('lectureTranscribingFold')} onClick={() => setFolded(true)} className="shrink-0 rounded-lg p-1 text-text-muted hover:bg-text/7 hover:text-text"><Minus className="size-4" aria-hidden="true" /></button></>
          : <button type="button" data-lecture-transcribing-close aria-label={t('close')} title={t('close')} onClick={dismissTranscribing} className="shrink-0 rounded-lg p-1 text-text-muted hover:bg-text/7 hover:text-text"><X className="size-4" aria-hidden="true" /></button>}
      </div>
      {now && <div role="progressbar" aria-label={now.title} aria-valuemin={0} aria-valuemax={100} aria-valuenow={now.percent} className="h-1.5 overflow-hidden rounded-full bg-text/10"><div className="h-full rounded-full bg-primary transition-[width]" style={{ width: `${Math.max(3, now.percent)}%` }} /></div>}
    </aside>}
  </>;
}

function TranscribeQuestion({ lectures, wanted }: { lectures: LectureToTranscribe[]; wanted: boolean }) {
  const { t, lang } = useThemeLanguage();
  const locale = lang === 'ar' ? 'ar' : 'en';
  /** Lectures that were added are only asked about when the engine is there; one that was asked for says so when it is not. */
  const [missing, setMissing] = useState(false);
  const [replaces, setReplaces] = useState(false);
  useEffect(() => {
    if (!wanted) return;
    let alive = true;
    const api = window.electronAPI;
    void (api.transcription?.status() ?? Promise.reject()).then(status => { if (alive) setMissing(!status.available); }, () => { if (alive) setMissing(true); });
    void api.lectures.subtitles(lectures[0].id).then(found => { if (alive) setReplaces(!!found?.cues.length); }, () => {});
    return () => { alive = false; };
  }, [wanted, lectures]);
  const many = lectures.length > 1;
  const [chosen, setChosen] = useState(() => new Set(lectures.map(item => item.id)));
  const [language, setLanguage] = useState<WhisperLanguage>('auto');
  const [always, setAlways] = useState(false);
  useEffect(() => { void window.electronAPI.transcription?.getSettings().then(settings => setLanguage(settings.language), () => {}); }, []);
  const picked = lectures.filter(item => chosen.has(item.id));
  const time = picked.some(item => !item.duration) ? null : transcribingTime(picked.reduce((sum, item) => sum + (item.duration ?? 0), 0));
  const forms = (kind: 'Minutes' | 'Hours') => {
    const form = (name: 'one' | 'two' | 'few' | 'many' | 'other') => t(`lectureAsk${kind}_${name}`);
    return { ar: { zero: form('other'), one: form('one'), two: form('two'), few: form('few'), many: form('many'), other: form('other') }, en: { one: form('one'), other: form('other') } };
  };
  const minutes = time === null ? 0 : Math.max(1, Math.round(time / 60));
  const takes = !minutes ? t('lectureAskTimeUnknown') : t('lectureAskTime', { time: minutes < 90 ? formatCountText(minutes, locale, forms('Minutes'), { localizeDigits: true }) : formatCountText(Math.round(minutes / 60), locale, forms('Hours'), { localizeDigits: true }) });
  const no = (forGood = false) => answerTranscription([], language, forGood);
  const pick = (id: string) => setChosen(current => { const next = new Set(current); if (!next.delete(id)) next.add(id); return next; });
  return <Modal open onClose={() => no()} size="md" closeOnBackdropClick={false} title={many ? t('lectureAskTranscribeSome', { count: lectures.length }) : t('lectureAskTranscribeOne')}>
    {missing ? <div data-lecture-ask-transcribe data-transcribe-unavailable className="space-y-4 text-start leading-relaxed">
      <p className="text-text-muted">{t('transcribeUnavailableDesc')}</p>
      <FeatureNotice id="transcription" />
      <div className="flex justify-end pt-1"><Button type="button" variant="secondary" data-lecture-ask-no onClick={() => no()}>{t('close')}</Button></div>
    </div> :
    <div data-lecture-ask-transcribe className="space-y-4 text-start leading-relaxed">
      {!many && <p dir="auto" className="font-semibold">{lectures[0].title}</p>}
      <p className="text-text-muted">{t(many ? 'lectureAskTranscribeSomeHint' : 'lectureAskTranscribeOneHint')} <span data-lecture-ask-time>{takes}</span></p>
      {replaces && <p data-lecture-ask-replaces className="text-sm text-text-muted">{t('lectureAskReplaces')}</p>}
      {many && <fieldset className="space-y-1.5">
        <legend className="flex w-full items-center justify-between gap-3 text-sm text-text-muted">
          <span data-lecture-ask-count>{t('lectureAskChosen', { chosen: chosen.size, count: lectures.length })}</span>
          <button type="button" data-lecture-ask-all className="text-primary-text hover:underline" onClick={() => setChosen(chosen.size === lectures.length ? new Set() : new Set(lectures.map(item => item.id)))}>{t(chosen.size === lectures.length ? 'lectureAskNone' : 'lectureAskAll')}</button>
        </legend>
        <ul className="max-h-52 overflow-y-auto rounded-xl border border-border">{lectures.map(item => <li key={item.id} className="border-b border-border/60 last:border-b-0">
          <label className="flex cursor-pointer items-center gap-2.5 px-3 py-2 hover:bg-text/5"><input type="checkbox" data-lecture-ask-item={item.id} checked={chosen.has(item.id)} onChange={() => pick(item.id)} /><span dir="auto" title={item.title} className="min-w-0 flex-1 truncate">{item.title}</span></label>
        </li>)}</ul>
      </fieldset>}
      <label className="flex flex-wrap items-center gap-2.5 text-sm">{t('transcribeLanguageLabel')}
        <select data-lecture-ask-language value={language} onChange={event => setLanguage(event.target.value as WhisperLanguage)} className="rounded-lg border border-border bg-surface px-2.5 py-1.5 text-sm">
          <option value="auto">{t('transcribeLangAuto')}</option><option value="ar">{t('transcribeLangAr')}</option><option value="en">{t('transcribeLangEn')}</option>
        </select></label>
      {!wanted && <label className="flex cursor-pointer items-start gap-2.5 text-sm"><input type="checkbox" data-lecture-ask-always className="mt-1.5" checked={always} onChange={event => setAlways(event.target.checked)} /><span>{t('lectureAskAlways')}</span></label>}
      <div className="flex flex-wrap justify-end gap-2.5 pt-1">
        <Button type="button" variant="secondary" data-lecture-ask-no autoFocus onClick={() => no(always)}>{t(wanted ? 'lectureAskNotNow' : 'lectureAskNo')}</Button>
        <Button type="button" variant="primary" data-lecture-ask-yes disabled={!chosen.size} onClick={() => answerTranscription([...chosen], language, always)}>{t('transcribeStart')}</Button>
      </div>
    </div>}
  </Modal>;
}
