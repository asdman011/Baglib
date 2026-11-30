'use client';

import React, { useEffect, useMemo, useRef, useState } from 'react';
import { Modal } from '../ui/Modal';
import { Button } from '../ui/Button';
import { useWorkspace } from '../context/WorkspaceContext';
import { firstLetter, hiddenWords, memoriseLevels, memoriseWords, type MemoriseLevel, type MemoriseLine } from '../../../shared/memorise';
import { SURAH_NAMES_AR, SURAH_NAMES_EN } from '../../../shared/quran-wird';
import { MAX_PLANS, MAX_PORTION, learnSteps, newPlan, reviewSteps, weakSteps, type MemoriseSource, type MemoriseStep, type MemoriseTask } from '../../../shared/memorise-plan';
import { civilDate } from '../../../shared/study-planner';
import { changePlans, quranLines, saveSession } from '../../libs/memorise-plans';
import { useToast } from '../ui/Toast';
import type { TranslationKey } from '../../translations';

const LEVEL_KEYS: Record<MemoriseLevel | 'none', TranslationKey> = {
  none: 'memoriseNone', few: 'memoriseFew', half: 'memoriseHalf', second: 'memoriseSecond', letters: 'memoriseLetters', all: 'memoriseAll',
};
const MAX_LINES = 40;

export interface MemoriseText {
  title: string;
  dir: 'rtl' | 'ltr';
  lang: string;
  fontFamily?: string;
  /** Lines in the whole text (the ayahs of the surah, the verses of the poem). One line has no range to choose. */
  total: number;
  from: number;
  to: number;
  load: (from: number, to: number) => MemoriseLine[] | Promise<MemoriseLine[]>;
  /** Where the text is, so that a plan can read it again on another day. */
  source?: MemoriseSource;
  /** A session of a plan (KEY-532): the steps are led, and the result is kept. */
  session?: { planId: string; index: number; kind: MemoriseTask['kind']; weak: number[] };
}

const MEMORISE_EVENT = 'baglib:memorise';

export function openMemorise(text: MemoriseText): void {
  window.dispatchEvent(new CustomEvent<MemoriseText>(MEMORISE_EVENT, { detail: text }));
}

/** Mounted once; every reader opens the same window. */
export function MemoriseHost() {
  const [text, setText] = useState<MemoriseText | null>(null);
  useEffect(() => {
    const open = (event: Event) => setText((event as CustomEvent<MemoriseText>).detail);
    window.addEventListener(MEMORISE_EVENT, open);
    return () => window.removeEventListener(MEMORISE_EVENT, open);
  }, []);
  return text && <MemoriseModal key={text.session ? text.session.planId + text.session.index + text.session.kind : 'free'} text={text} onClose={() => setText(null)} />;
}

/** The ayahs of a surah from the open script, as many as the range asks for. */
export async function openAyahMemorise(input: { script: string; surah: number; ayah: number; language: string }): Promise<void> {
  const read = async (from: number) => {
    const result = await window.electronAPI.quran.read({ script: input.script, surah: input.surah, from });
    if (!result.ok) throw new Error(result.error);
    return result.data;
  };
  const first = await read(input.ayah);
  openMemorise({
    title: (input.language === 'ar' ? SURAH_NAMES_AR : SURAH_NAMES_EN)[input.surah - 1] ?? String(input.surah), dir: 'rtl', lang: 'ar', from: input.ayah, to: input.ayah,
    total: first.surahs.find(item => item.number === input.surah)?.count ?? input.ayah,
    // A plan reads the Hafs text; another reading is memorised without one.
    ...(first.profile === 'hafs' ? { source: { kind: 'quran' as const, surah: input.surah } } : {}),
    load: (from, to) => quranLines(input.script, input.surah, from, to),
  });
}

/** KEY-521: say a text from memory while more of its words are covered. The text is not changed. */
export function MemoriseModal({ text, onClose }: { text: MemoriseText; onClose: () => void }) {
  const { t, lang } = useWorkspace();
  const { showToast } = useToast();
  const session = text.session;
  const [steps, setSteps] = useState<MemoriseStep[]>([]);
  const [step, setStep] = useState(0);
  const [result, setResult] = useState<{ seen: number; words: number; weak: number[] } | null>(null);
  const [saving, setSaving] = useState(false);
  const [planning, setPlanning] = useState<{ from: number; to: number; size: number } | null>(null);
  const [range, setRange] = useState({ from: text.from, to: text.to });
  const [lines, setLines] = useState<MemoriseLine[] | null>(null);
  const [failed, setFailed] = useState(false);
  const [level, setLevel] = useState<MemoriseLevel | 'none'>('none');
  const [seed, setSeed] = useState(0);
  const [seen, setSeen] = useState<ReadonlySet<number>>(new Set());
  const load = useRef(text.load);
  useEffect(() => { load.current = text.load; });
  const valid = Number.isInteger(range.from) && Number.isInteger(range.to) && range.from >= 1 && range.to >= range.from && range.to <= text.total && range.to - range.from < MAX_LINES;
  useEffect(() => {
    if (!valid) return;
    let alive = true;
    void Promise.resolve().then(() => load.current(range.from, range.to)).then(
      result => { if (alive) { setLines(result); setFailed(result.length === 0); setSeen(new Set()); if (session && result.length) { setSteps(session.kind === 'learn' ? learnSteps(result.length) : reviewSteps(result.length, session.weak)); setStep(0); setResult(null); } } },
      () => { if (alive) { setLines([]); setFailed(true); } },
    );
    return () => { alive = false; };
  }, [range, valid, session]);
  const words = useMemo(() => memoriseWords(lines ?? []), [lines]);
  const current = session ? steps[step] : undefined;
  const hidden = useMemo(() => {
    if (!session) return hiddenWords(words, level, seed);
    if (!current || current.kind === 'read') return new Set<number>();
    const chosen = words.slice(current.from, current.to + 1);
    return hiddenWords(chosen, current.kind === 'half' ? 'half' : 'all', seed);
  }, [words, level, seed, session, current]);
  const levels = useMemo(() => ['none', ...memoriseLevels(lines ?? [])] as const, [lines]);
  const number = (value: number) => value.toLocaleString(lang === 'ar' ? 'ar-EG-u-nu-arab' : 'en-US', { useGrouping: false });
  const covered = [...hidden].filter(index => !seen.has(index)).sort((a, b) => a - b);
  const choose = (next: MemoriseLevel | 'none') => { setLevel(next); setSeen(new Set()); };
  const at = levels.indexOf(level as typeof levels[number]);
  const last = step >= steps.length - 1;
  /** The first saying of the whole is the result; the lines looked at are then said alone. */
  const nextStep = () => {
    if (!session || !current) return;
    let list = steps;
    if (current.kind === 'whole' && !result) {
      const weak = words.flatMap((line, i) => line.some(word => seen.has(word.index)) ? [i] : []);
      setResult({ seen: [...seen].filter(index => hidden.has(index)).length, words: hidden.size, weak });
      const extra = weakSteps(words.length, weak);
      if (extra.length) list = [...steps.slice(0, step + 1), ...extra];
      setSteps(list);
    }
    setSeen(new Set());
    if (step + 1 < list.length) setStep(step + 1);
  };
  const finish = async () => {
    if (!session) return;
    const weak = words.flatMap((line, i) => line.some(word => seen.has(word.index)) ? [i] : []);
    setSaving(true);
    try { await saveSession(session.planId, session.index, result ?? { seen: seen.size, words: hidden.size, weak }, civilDate(new Date())); showToast({ message: t('memoriseSaved'), type: 'success' }); onClose(); }
    catch { showToast({ message: t('feedbackActionFailed'), type: 'danger' }); setSaving(false); }
  };
  const plan = async () => {
    if (!planning || !text.source) return;
    const { from, to, size } = planning, source = text.source;
    try {
      await changePlans(plans => plans.length >= MAX_PLANS ? plans : [...plans, newPlan(crypto.randomUUID(), source, text.title, from, to, size, civilDate(new Date()))]);
      setPlanning(null);
      showToast({ message: t('memorisePlanMade'), type: 'success' });
    } catch { showToast({ message: t('feedbackActionFailed'), type: 'danger' }); }
  };
  const planValid = planning && [planning.from, planning.to, planning.size].every(Number.isInteger) && planning.from >= 1 && planning.to >= planning.from && planning.to <= text.total && planning.size >= 1 && planning.size <= MAX_PORTION;
  const name = (line: number) => lines?.[line]?.number ?? range.from + line;
  const stepText = !current ? '' : current.kind === 'read' ? t('memoriseStepRead') : current.kind === 'whole' ? t('memoriseStepWhole') : current.from === current.to
    ? t(current.kind === 'weak' ? 'memoriseStepWeak' : current.kind === 'half' || current.kind === 'letters' ? 'memoriseStepHalf' : 'memoriseStepLine', { line: number(name(current.from)) }) : t('memoriseStepGroup', { from: number(name(current.from)), to: number(name(current.to)) });
  const show = (index: number) => setSeen(current => new Set(current).add(index));
  return (
    <Modal open onClose={onClose} title={text.title} description={t('memoriseHint')} size="xl" className="sm:!max-w-4xl">
      <div data-memorise className="flex min-h-0 flex-col gap-3">
        <div className="flex flex-wrap items-center gap-2">
          {session && <p data-memorise-step={current?.kind} role="status" className="text-sm font-semibold">{stepText} <span className="text-xs font-normal text-muted">{t('memoriseStepOf', { at: number(step + 1), total: number(steps.length) })}</span></p>}
          {!session && <div role="group" aria-label={t('memoriseLevel')} className="flex flex-wrap gap-1 rounded-xl border border-subtle bg-canvas p-1">
            {levels.map(item => (
              <button key={item} type="button" data-memorise-level={item} aria-pressed={level === item} onClick={() => choose(item)}
                className={`rounded-lg px-3 py-1.5 text-xs font-semibold focus-visible:outline-2 focus-visible:outline-focus ${level === item ? 'bg-primary/15 text-primary-text' : 'text-muted hover:bg-surface'}`}>{t(LEVEL_KEYS[item])}</button>
            ))}
          </div>}
          {!session && text.source && <Button type="button" size="sm" variant="ghost" data-memorise-plan-open aria-expanded={!!planning} onClick={() => setPlanning(planning ? null : { from: range.from, to: text.total, size: 5 })}>{t('memorisePlanOpen')}</Button>}
          {!session && text.total > 1 && (
            <div className="flex items-center gap-2 text-xs">
              {(['from', 'to'] as const).map(end => (
                <label key={end} className="flex items-center gap-1">{t(end === 'from' ? 'memoriseFrom' : 'memoriseTo')}
                  <input data-memorise-range={end} type="number" min={1} max={text.total} value={range[end]} onChange={event => setRange({ ...range, [end]: Number(event.target.value) })} className="w-20 rounded-lg border border-subtle bg-canvas p-1.5" />
                </label>
              ))}
            </div>
          )}
        </div>
        {planning && <form data-memorise-plan-form className="flex flex-wrap items-center gap-3 rounded-xl border border-subtle p-3 text-xs" onSubmit={event => { event.preventDefault(); void plan(); }}>
          {([['from', 'memoriseFrom', text.total], ['to', 'memoriseTo', text.total], ['size', 'memorisePlanSize', MAX_PORTION]] as const).filter(() => text.total > 1).map(([field, key, max]) => <label key={field} className="flex items-center gap-1">{t(key)}<input data-memorise-plan-field={field} type="number" min={1} max={max} value={planning[field]} onChange={event => setPlanning({ ...planning, [field]: Number(event.target.value) })} className="w-20 rounded-lg border border-subtle bg-canvas p-1.5" /></label>)}
          <p className="basis-full leading-relaxed text-muted">{t('memorisePlanHint')}</p>
          <Button type="submit" size="sm" variant="primary" data-memorise-plan-save disabled={!planValid}>{t('memorisePlanMake')}</Button>
        </form>}
        {!valid && <p role="alert" data-memorise-range-error className="text-xs text-red-600 dark:text-red-400">{t('memoriseRange', { max: number(MAX_LINES), total: number(text.total) })}</p>}
        {failed && <p role="alert" className="text-sm">{t('memoriseFailed')}</p>}
        <div data-memorise-text dir={text.dir} lang={text.lang} style={{ fontFamily: text.fontFamily }} className="min-h-32 rounded-xl border border-subtle bg-canvas p-4 font-reading text-2xl leading-[2.4]">
          {(lines ?? []).map((line, row) => (
            <p key={row} data-memorise-line className="break-words">
              {words[row]?.map((word, place) => {
                const gap = place > 0 && word.half !== words[row][place - 1].half;
                const closed = hidden.has(word.index) && !seen.has(word.index);
                return (
                  <React.Fragment key={word.index}>
                    {gap && <span aria-hidden="true" className="inline-block w-8" />}
                    {closed ? (
                      <button type="button" data-memorise-hidden={word.index} aria-label={t('memoriseHidden')} title={t('memoriseHidden')} onClick={() => show(word.index)}
                        className="relative cursor-pointer rounded-md border-b-2 border-dashed border-primary/60 bg-primary/5 px-1 hover:bg-primary/15 focus-visible:outline-2 focus-visible:outline-focus">
                        {/* The word keeps its place while it is covered. */}
                        <span aria-hidden="true" className="invisible select-none">{word.text}</span>
                        {(level === 'letters' || current?.kind === 'letters') && <span aria-hidden="true" data-memorise-letter className="absolute inset-y-0 start-1 text-primary-text">{firstLetter(word.text)}</span>}
                      </button>
                    ) : <span data-memorise-word={word.index} className={hidden.has(word.index) ? 'rounded-md bg-amber-500/15 px-1' : undefined}>{word.text}</span>}{' '}
                  </React.Fragment>
                );
              })}
              {line.number !== undefined && <span className="px-1 text-base text-muted">({number(line.number)})</span>}
            </p>
          ))}
        </div>
        <div className="sticky -bottom-4 -mb-4 flex flex-wrap items-center justify-between gap-2 bg-surface py-3 sm:-bottom-5 sm:-mb-5">
          <p role="status" data-memorise-count className="text-xs text-muted">{hidden.size === 0 ? t('memoriseRead') : t('memoriseCount', { seen: number(hidden.size - covered.length), total: number(hidden.size) })}</p>
          <div className="flex flex-wrap gap-2">
            {!session && level !== 'none' && <Button type="button" size="sm" variant="ghost" data-memorise-other onClick={() => { setSeed(value => value + 1); setSeen(new Set()); }}>{t(level === 'few' || level === 'half' ? 'memoriseOther' : 'memoriseAgain')}</Button>}
            {covered.length > 0 && <Button type="button" size="sm" variant="ghost" data-memorise-next-word onClick={() => show(covered[0])}>{t('memoriseNextWord')}</Button>}
            {covered.length > 0 && <Button type="button" size="sm" variant="ghost" data-memorise-show-all onClick={() => setSeen(new Set(hidden))}>{t('memoriseShowAll')}</Button>}
            {session && step > 0 && <Button type="button" size="sm" variant="ghost" data-memorise-step-back onClick={() => { setSeen(new Set()); setStep(step - 1); }}>{t('memoriseStepBack')}</Button>}
            {session && steps.length > 0 && (last && (result || current?.kind === 'whole' && seen.size === 0) ? <Button type="button" size="sm" variant="primary" data-memorise-finish disabled={saving} onClick={() => void finish()}>{t('memoriseFinish')}</Button> : <Button type="button" size="sm" variant="primary" data-memorise-step-next onClick={nextStep}>{t('memoriseStepNext')}</Button>)}
            {!session && at < levels.length - 1 && <Button type="button" size="sm" variant="primary" data-memorise-next-level onClick={() => choose(levels[at + 1])}>{t('memoriseNext')}</Button>}
          </div>
        </div>
      </div>
    </Modal>
  );
}
