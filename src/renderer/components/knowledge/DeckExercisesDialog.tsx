'use client';

import { useEffect, useMemo, useState } from 'react';
import { Modal } from '../ui/Modal';
import { Button } from '../ui/Button';
import { FeedbackSkeleton } from '../ui/FeedbackSkeleton';
import { useThemeLanguage } from '../context/WorkspaceContext';
import { formatLocalizedNumber } from '../library/library-filter-model';
import { EXERCISES, NEEDED, available, exerciseItems, makeMatch, makeRound, type ExerciseItem, type ExerciseKind } from '../../../shared/deck-exercises';
import type { TranslationKey } from '../../translations';

const NAME: Record<ExerciseKind, TranslationKey> = { match: 'exerciseMatch', choose: 'exerciseChoose', truth: 'exerciseTruth', gap: 'exerciseGap' };
const ABOUT: Record<ExerciseKind, TranslationKey> = { match: 'exerciseAboutMatch', choose: 'exerciseAboutChoose', truth: 'exerciseAboutTruth', gap: 'exerciseAboutGap' };
const PAGE = 500, MOST = 2000;
const newSeed = (): number => Math.floor(Math.random() * 1e9);
const tile = 'w-full rounded-xl border p-3 text-start text-sm leading-relaxed disabled:cursor-default focus-visible:outline-2 focus-visible:outline-focus ';

/** A deck in other exercises (KEY-535). Practice only: the review schedule is not touched. */
export function DeckExercisesDialog({ deck, onClose }: { deck: { id: string; name: string }; onClose: () => void }) {
  const { t, lang } = useThemeLanguage();
  const [items, setItems] = useState<ExerciseItem[] | null>(null);
  const [failed, setFailed] = useState(false);
  const [round, setRound] = useState<{ kind: ExerciseKind; seed: number; items: ExerciseItem[] } | null>(null);
  useEffect(() => {
    let alive = true;
    void (async () => {
      const cards: { id: string; front: string; back: string }[] = [];
      for (let offset = 0; offset < MOST; offset += PAGE) {
        const result = await window.electronAPI.knowledgeCards.browse({ deckId: deck.id, limit: PAGE, offset });
        cards.push(...result.items);
        if (cards.length >= result.total || !result.items.length) break;
      }
      if (alive) setItems(exerciseItems(cards));
    })().catch(() => { if (alive) setFailed(true); });
    return () => { alive = false; };
  }, [deck.id]);
  const number = (value: number) => formatLocalizedNumber(value, lang);
  const can = items ? available(items) : null;
  const start = (kind: ExerciseKind, from = items ?? []) => setRound({ kind, items: from, seed: newSeed() });
  return <Modal open onClose={onClose} title={t('exerciseTitle')} description={deck.name} size="xl">
    <div data-deck-exercises className="space-y-4">
      {failed ? <p role="alert" className="text-sm text-danger">{t('feedbackActionFailed')}</p> : !items || !can ? <FeedbackSkeleton /> : !round ? <>
        <p className="text-xs leading-relaxed text-muted">{t('exerciseHint', { value: number(items.length) })}</p>
        <ul className="grid gap-2 sm:grid-cols-2">{EXERCISES.map(kind => {
          const enough = can[kind] >= NEEDED[kind];
          return <li key={kind}><button type="button" data-exercise={kind} disabled={!enough} onClick={() => start(kind)} className={tile + (enough ? 'border-border bg-canvas/50 hover:border-primary' : 'border-dashed border-border opacity-60')}><span className="block font-bold">{t(NAME[kind])}</span><span className="text-xs text-muted">{enough ? t(ABOUT[kind]) : t('exerciseNeeds', { needed: number(NEEDED[kind]), found: number(can[kind]) })}</span></button></li>;
        })}</ul>
      </> : round.kind === 'match' ? <Match key={round.seed} items={round.items} seed={round.seed} onAgain={() => start('match')} onBack={() => setRound(null)} />
        : <Questions key={round.seed} kind={round.kind} items={round.items} seed={round.seed} onAgain={() => start(round.kind)} onBack={() => setRound(null)} />}
    </div>
  </Modal>;
}

function Ending({ right, total, missed, onAgain, onBack }: { right: number; total: number; missed: ExerciseItem[]; onAgain: () => void; onBack: () => void }) {
  const { t, lang } = useThemeLanguage();
  const number = (value: number) => formatLocalizedNumber(value, lang);
  return <div data-exercise-end className="space-y-3">
    <p role="status" data-exercise-score className="text-lg font-bold">{t('exerciseScore', { right: number(right), total: number(total) })}</p>
    {missed.length > 0 && <><h3 className="text-sm font-bold">{t('exerciseMissed')}</h3><ul className="max-h-72 space-y-1.5 overflow-y-auto">{missed.map(item => <li key={item.id} data-exercise-missed className="rounded-xl border border-border p-2.5 text-sm leading-relaxed"><bdi className="block font-semibold">{item.front}</bdi><bdi className="block text-muted">{item.back}</bdi></li>)}</ul></>}
    <div className="flex flex-wrap gap-2"><Button type="button" size="sm" variant="primary" data-exercise-again onClick={onAgain}>{t('exerciseAgain')}</Button><Button type="button" size="sm" variant="ghost" data-exercise-others onClick={onBack}>{t('exerciseOthers')}</Button></div>
  </div>;
}

function Questions({ kind, items, seed, onAgain, onBack }: { kind: Exclude<ExerciseKind, 'match'>; items: ExerciseItem[]; seed: number; onAgain: () => void; onBack: () => void }) {
  const { t, lang } = useThemeLanguage();
  const questions = useMemo(() => makeRound(kind, items, seed), [kind, items, seed]);
  const [at, setAt] = useState(0);
  const [chosen, setChosen] = useState<number | null>(null);
  const [missed, setMissed] = useState<ExerciseItem[]>([]);
  const question = questions[at];
  if (!question) return <Ending right={questions.length - missed.length} total={questions.length} missed={missed} onAgain={onAgain} onBack={onBack} />;
  const choose = (index: number) => { if (chosen !== null) return; setChosen(index); if (index !== question.answer) setMissed(list => [...list, question.item]); };
  const [prompt, second] = kind === 'truth' ? question.prompt.split('\n') : [question.prompt];
  const number = (value: number) => formatLocalizedNumber(value, lang);
  return <div data-exercise-question={at} data-exercise-answer={question.answer} className="space-y-3">
    <p className="text-xs text-muted">{t('exerciseAt', { at: number(at + 1), total: number(questions.length) })}</p>
    <p dir="auto" className="rounded-xl border border-border bg-canvas/50 p-4 text-lg leading-loose">{prompt}</p>
    {second !== undefined && <p dir="auto" className="rounded-xl border border-border p-4 text-lg leading-loose">{second}</p>}
    {kind === 'gap' && <p dir="auto" className="text-xs text-muted">{question.item.front}</p>}
    <ul className="grid gap-2 sm:grid-cols-2">{question.options.map((option, index) => {
      const state = chosen === null ? 'border-border hover:border-primary' : index === question.answer ? 'border-emerald-500 bg-emerald-500/10' : index === chosen ? 'border-red-500 bg-red-500/10' : 'border-border opacity-60';
      return <li key={option}><button type="button" data-exercise-option={index} disabled={chosen !== null} onClick={() => choose(index)} className={tile + state}><bdi>{kind === 'truth' ? t(option === 'true' ? 'exerciseTrue' : 'exerciseFalse') : option}</bdi></button></li>;
    })}</ul>
    {chosen !== null && <div className="space-y-2"><p role="status" data-exercise-result={chosen === question.answer ? 'right' : 'wrong'} className="text-sm font-semibold">{t(chosen === question.answer ? 'exerciseRight' : 'exerciseWrong')}</p>
      {chosen !== question.answer && kind !== 'choose' && <p dir="auto" className="text-sm leading-relaxed text-muted">{question.item.front} — {question.item.back}</p>}
      <Button type="button" size="sm" variant="primary" autoFocus data-exercise-next onClick={() => { setAt(at + 1); setChosen(null); }}>{t('exerciseNext')}</Button></div>}
  </div>;
}

function Match({ items, seed, onAgain, onBack }: { items: ExerciseItem[]; seed: number; onAgain: () => void; onBack: () => void }) {
  const { t } = useThemeLanguage();
  const { pairs, backs } = useMemo(() => makeMatch(items, seed), [items, seed]);
  const [front, setFront] = useState<string | null>(null);
  const [done, setDone] = useState<ReadonlySet<string>>(new Set());
  const [wrong, setWrong] = useState<string | null>(null);
  const [missed, setMissed] = useState<ReadonlySet<string>>(new Set());
  if (done.size === pairs.length) return <Ending right={pairs.length - missed.size} total={pairs.length} missed={pairs.filter(item => missed.has(item.id))} onAgain={onAgain} onBack={onBack} />;
  const pick = (back: string) => {
    if (!front) return;
    if (front === back) { setDone(current => new Set(current).add(back)); setFront(null); setWrong(null); }
    else { setWrong(back); setMissed(current => new Set(current).add(front)); }
  };
  return <div data-exercise-match className="space-y-3">
    <p className="text-xs text-muted">{t('exerciseMatchHow')}</p>
    <div className="grid grid-cols-2 gap-3">
      <ul className="space-y-2">{pairs.map(item => <li key={item.id}><button type="button" data-match-front={item.id} aria-pressed={front === item.id} disabled={done.has(item.id)} onClick={() => { setFront(item.id); setWrong(null); }} className={tile + (done.has(item.id) ? 'border-emerald-500 bg-emerald-500/10 opacity-60' : front === item.id ? 'border-primary bg-primary/10' : 'border-border hover:border-primary')}><bdi>{item.front}</bdi></button></li>)}</ul>
      <ul className="space-y-2">{backs.map(item => <li key={item.id}><button type="button" data-match-back={item.id} disabled={done.has(item.id) || !front} onClick={() => pick(item.id)} className={tile + (done.has(item.id) ? 'border-emerald-500 bg-emerald-500/10 opacity-60' : wrong === item.id ? 'border-red-500 bg-red-500/10' : 'border-border hover:border-primary')}><bdi>{item.back}</bdi></button></li>)}</ul>
    </div>
    <p role="status" className="min-h-5 text-sm">{wrong && t('exerciseWrong')}</p>
  </div>;
}
