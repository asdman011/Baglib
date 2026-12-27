'use client';
// KEY-857: the small circle in the bar of a book, a lecture, a course or a review. A click shows what is left and what comes next.

import React, { useRef, useState } from 'react';
import { BookOpen, Check, ChevronLeft, ChevronRight, ExternalLink, GraduationCap, Headphones, Route, Sparkles } from 'lucide-react';
import { useWorkspace } from '../context/WorkspaceContext';
import { AnchoredPopup } from '../ui/Layer';
import { usePartWords } from '../dashboard/pathways/part-words';
import { openPathway } from '../../utils/pathway-navigation';
import { useOpenPart } from '../../utils/use-open-part';
import { useStepProgress, type StepProgress } from '../../hooks/useStepProgress';
import { openPart, partFinished, partPercent, stepFraction, type StepPart, type StepRef } from '../../../shared/step-parts';

export function Ring({ percent, size = 20 }: { percent: number; size?: number }) {
  if (percent >= 100) return <span aria-hidden="true" className="grid shrink-0 place-items-center rounded-full bg-primary text-primary-contrast" style={{ width: size, height: size }}><Check style={{ width: size * .65, height: size * .65 }} strokeWidth={3} /></span>;
  const round = 2 * Math.PI * 8.5;
  return <svg aria-hidden="true" width={size} height={size} viewBox="0 0 20 20" className="shrink-0 -rotate-90">
    <circle cx="10" cy="10" r="8.5" fill="none" className="stroke-border-hover" strokeWidth="3" />
    {percent > 0 && <circle cx="10" cy="10" r="8.5" fill="none" className="stroke-primary-text transition-[stroke-dasharray] motion-reduce:transition-none" strokeWidth="3" strokeLinecap="round" strokeDasharray={`${round * percent / 100} ${round}`} />}
  </svg>;
}

const UnitIcon = ({ part }: { part: StepPart | null }) => {
  const Icon = part?.unit === 'seconds' ? Headphones : part?.unit === 'cards' ? Sparkles : part?.unit === 'parts' ? GraduationCap : part?.unit === 'whole' ? ExternalLink : part ? BookOpen : Route;
  return <Icon className="size-5" aria-hidden="true" />;
};

function Row({ icon, title, note, mark, onClick }: { icon: React.ReactNode; title: string; note: string; mark: string; onClick: () => void }) {
  const { dir } = useWorkspace(), Go = dir === 'rtl' ? ChevronLeft : ChevronRight;
  return <button type="button" data-step-row={mark} onClick={onClick} className="-mx-2 flex min-h-11 cursor-pointer items-center gap-3 rounded-lg px-2 text-start hover:bg-text/5 focus-visible:outline-2 focus-visible:outline-focus">
    <span className="flex w-6 shrink-0 justify-center text-primary-text">{icon}</span>
    <span className="flex min-w-0 flex-1 flex-col"><b dir="auto" className="line-clamp-2 break-words text-[15px] leading-snug">{title}</b>{note && <span className="text-[13px] leading-normal text-text-muted">{note}</span>}</span>
    <Go className="size-[18px] shrink-0 text-text-muted" aria-hidden="true" />
  </button>;
}
const Rule = () => <span aria-hidden="true" className="h-px shrink-0 bg-border" />;

/** Nothing at all when the open material is in no step. */
export function StepCircle({ reference, place, total }: { reference: string | null; /** The page in view, the second being played, or a number that changes with each card. */ place: number | null; total?: number }) {
  return <StepCircleOf key={reference} progress={useStepProgress({ reference, place, total })} />;
}

export function StepCircleOf({ progress }: { progress: StepProgress | null }) {
  const { t, lang, setViewMode } = useWorkspace();
  const words = usePartWords(), openStep = useOpenPart();
  const [asked, setOpen] = useState(false);
  const button = useRef<HTMLButtonElement>(null);
  const open = asked || Boolean(progress?.news), close = () => { setOpen(false); progress?.seen(); };
  if (!progress) return null;
  const { state, part, finished } = progress, { step, next, underWay } = state;
  const percent = finished ? 100 : partPercent(part), shown = `\u2066${percent.toLocaleString(lang === 'ar' ? 'ar' : 'en-GB')}${lang === 'ar' ? '٪' : '%'}\u2069`;
  const go = (target: StepRef, piece: StepPart | null) => {
    close();
    if (piece) void openStep(piece, target.id).catch(() => {});
    else { setViewMode('pathways'); openPathway({ id: target.pathwayId, stepId: target.id }); }
  };
  // A step with a book and a lecture: after the one comes the other.
  const sibling = finished ? null : step.parts.find(row => row.id !== part.id && !partFinished(row)) ?? null;
  const nextPart = sibling ?? (next ? openPart(next) : null);
  return <>
    <button ref={button} type="button" data-step-circle={percent} aria-haspopup="dialog" aria-expanded={open} aria-label={t('stepProgressLabel', { percent: shown })} title={step.title} onClick={() => open ? close() : setOpen(true)}
      className={`inline-flex h-9 shrink-0 cursor-pointer items-center gap-[7px] rounded-[10px] border px-2.5 text-sm font-bold text-text focus-visible:outline-2 focus-visible:outline-focus ${open ? 'border-border-hover bg-here' : 'border-transparent hover:bg-text/6'}`}>
      <Ring percent={percent} /><bdi className="tabular-nums">{shown}</bdi></button>
    {open && <AnchoredPopup anchor={button} align="end" onClose={close} role="dialog" aria-label={t('stepProgressTitle')} data-step-window-small
      className="flex w-[340px] max-w-[calc(100vw-16px)] flex-col gap-3.5 rounded-2xl border border-border-hover bg-surface-raised p-4 font-sans text-text shadow-xl">
      {finished ? <div className="flex items-center gap-3"><b role="status" className="flex-1 text-base">{t('stepFinished')}</b>
        <button type="button" data-step-undo onClick={() => { close(); progress.undo(); }} className="min-h-9 cursor-pointer rounded-xl px-2 text-sm font-bold text-primary-text hover:bg-text/5 focus-visible:outline-2 focus-visible:outline-focus">{t('addUndo')}</button></div>
        : <div className="flex flex-col gap-2">
          <span className="flex items-baseline gap-3"><b dir="auto" className="min-w-0 flex-1 break-words text-base leading-snug">{step.title}</b><bdi className="text-sm text-text-muted">{shown}</bdi></span>
          <span aria-hidden="true" className="block h-[5px] overflow-hidden rounded-full bg-border"><span className="block h-full bg-primary-text" style={{ width: `${percent}%` }} /></span>
          <span className="flex items-center gap-3"><span data-step-left className="flex-1 text-[15px]">{words.left(part)}</span>
            <button type="button" data-step-done onClick={() => progress.markDone()} className="min-h-9 cursor-pointer rounded-xl px-2 text-sm font-bold text-primary-text hover:bg-text/5 focus-visible:outline-2 focus-visible:outline-focus">{t('pathwayMenuMarkDone')}</button></span>
        </div>}
      {(sibling || next) && <><Rule /><div className="flex flex-col gap-1"><span className="text-[13px] text-text-muted">{t('stepNext')}</span>
        <Row mark="next" icon={<UnitIcon part={nextPart} />} title={sibling ? sibling.title : next!.title} note={nextPart ? words.size(nextPart) : ''} onClick={() => sibling ? go(step, sibling) : go(next!, nextPart)} /></div></>}
      {underWay.length > 0 && !finished && <><Rule /><div className="flex flex-col gap-1"><span className="text-[13px] text-text-muted">{t('stepUnderWay')}</span>
        {underWay.map(row => { const piece = openPart(row); return <Row key={row.id} mark="under-way" icon={<Ring percent={Math.round(stepFraction(row) * 100)} />} title={row.title} note={piece ? words.left(piece) : ''} onClick={() => go(row, piece)} />; })}</div></>}
      <Rule />
      <button type="button" data-step-pathway onClick={() => go(step, null)} className="-my-1.5 inline-flex min-h-9 max-w-full cursor-pointer items-center gap-3 self-start rounded-lg text-sm text-focus hover:underline focus-visible:outline-2 focus-visible:outline-focus"><Route className="mx-1 size-4 shrink-0" aria-hidden="true" /><span dir="auto" className="truncate">{state.pathwayName}</span></button>
    </AnchoredPopup>}
  </>;
}
