'use client';

import React, { useEffect, useState, useSyncExternalStore } from 'react';
import { Captions, Minus, X } from 'lucide-react';
import { useThemeLanguage } from '../context/WorkspaceContext';
import { Button } from '../ui/Button';
import { Modal } from '../ui/Modal';
import type { WhisperLanguage } from '../../../shared/transcription';
import { answerTranscription, dismissTranscribing, lectureTranscribing, stopTranscribing, type LectureToTranscribe } from '../../libs/lecture-transcribing';

/** How long the note that all went well stays. */
const DONE_FOR = 8000;

/** KEY-839: the question when lectures are added, and how far the writing down is. Mounted once in the app's layout. */
export function LectureTranscribing() {
  const { t, dir } = useThemeLanguage();
  const [folded, setFolded] = useState(false);
  const { asked, queue } = useSyncExternalStore(lectureTranscribing.subscribe, lectureTranscribing.state, lectureTranscribing.state);
  const now = queue.find(item => item.state === 'working') ?? queue.find(item => item.state === 'waiting');
  const done = queue.filter(item => item.state === 'done').length, failed = queue.filter(item => item.state === 'failed').length, stopped = queue.some(item => item.state === 'stopped');
  const well = queue.length > 0 && !now && !failed;
  useEffect(() => {
    if (!well) return;
    const timer = window.setTimeout(dismissTranscribing, stopped ? 0 : DONE_FOR);
    return () => window.clearTimeout(timer);
  }, [well, stopped]);
  return <>
    {asked.length > 0 && <TranscribeQuestion key={asked.map(item => item.id).join()} lectures={asked} />}
    {/* It may take an hour: folded, it leaves the page free. It stands over the assistant's button. */}
    {now && folded && <button type="button" data-lecture-transcribing="working" data-lecture-transcribing-folded onClick={() => setFolded(false)} aria-label={`${t('lectureTranscribingLabel')}: ${now.title}`} title={now.title}
      className="fixed bottom-[calc(var(--assistant-bottom,3rem)+4rem)] end-5 z-[70] inline-flex items-center gap-1.5 rounded-full border border-border bg-surface-raised px-3 py-1.5 text-sm text-text shadow-lg"><Captions className="size-4 text-text-muted" aria-hidden="true" /><bdi>{now.percent}%</bdi></button>}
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

function TranscribeQuestion({ lectures }: { lectures: LectureToTranscribe[] }) {
  const { t } = useThemeLanguage();
  const many = lectures.length > 1;
  const [chosen, setChosen] = useState(() => new Set(lectures.map(item => item.id)));
  const [language, setLanguage] = useState<WhisperLanguage>('auto');
  const [always, setAlways] = useState(false);
  useEffect(() => { void window.electronAPI.transcription?.getSettings().then(settings => setLanguage(settings.language), () => {}); }, []);
  const no = (forGood = false) => answerTranscription([], language, forGood);
  const pick = (id: string) => setChosen(current => { const next = new Set(current); if (!next.delete(id)) next.add(id); return next; });
  return <Modal open onClose={() => no()} size="md" closeOnBackdropClick={false} title={many ? t('lectureAskTranscribeSome', { count: lectures.length }) : t('lectureAskTranscribeOne')}>
    <div data-lecture-ask-transcribe className="space-y-4 text-start leading-relaxed">
      {!many && <p dir="auto" className="font-semibold">{lectures[0].title}</p>}
      <p className="text-text-muted">{t(many ? 'lectureAskTranscribeSomeHint' : 'lectureAskTranscribeOneHint')}</p>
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
      <label className="flex cursor-pointer items-start gap-2.5 text-sm"><input type="checkbox" data-lecture-ask-always className="mt-1.5" checked={always} onChange={event => setAlways(event.target.checked)} /><span>{t('lectureAskAlways')}</span></label>
      <div className="flex flex-wrap justify-end gap-2.5 pt-1">
        <Button type="button" variant="secondary" data-lecture-ask-no autoFocus onClick={() => no(always)}>{t('lectureAskNo')}</Button>
        <Button type="button" variant="primary" data-lecture-ask-yes disabled={!chosen.size} onClick={() => answerTranscription([...chosen], language, always)}>{t('transcribeStart')}</Button>
      </div>
    </div>
  </Modal>;
}
