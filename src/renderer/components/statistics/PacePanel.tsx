'use client';

import React, { useEffect, useMemo, useState } from 'react';
import { Plus, Trash2 } from 'lucide-react';
import { useWorkspace } from '../context/WorkspaceContext';
import { useToast } from '../ui/Toast';
import { Button } from '../ui/Button';
import { khatmahStats } from '../../../shared/khatmah';
import { addCivilDays, civilDate, parseCivilDate } from '../../../shared/study-planner';
import { PACE_SETTING, addPaceGoal, isDay, pace, readPaceGoals, type PaceAmount, type PaceGoal, type PaceKind, type PaceState, type PaceUnit } from '../../../shared/pace';
import type { KhatmahPlan } from '../../../shared/types/khatmah';
import type { Pathway } from '../../../shared/pathways';
import type { CourseProgress } from '../../../shared/courses';
import type { TranslationKey } from '../../translations';

const STATE: Record<PaceState, { key: TranslationKey; tone: string }> = {
  finished: { key: 'paceFinished', tone: 'bg-primary/15 text-primary-text' },
  waiting: { key: 'paceWaiting', tone: 'bg-canvas text-text-muted' },
  ahead: { key: 'paceAhead', tone: 'bg-emerald-500/15 text-emerald-700 dark:text-emerald-300' },
  'on-track': { key: 'paceOnTrack', tone: 'bg-sky-500/15 text-sky-700 dark:text-sky-300' },
  behind: { key: 'paceBehind', tone: 'bg-amber-500/15 text-amber-700 dark:text-amber-300' },
  overdue: { key: 'paceOverdue', tone: 'bg-red-500/15 text-red-700 dark:text-red-300' },
};
const PER_DAY: Record<PaceUnit, TranslationKey> = { pages: 'pacePagesDay', steps: 'paceStepsDay', items: 'paceItemsDay', percent: 'pacePercentDay' };
const KIND: Record<PaceKind, TranslationKey> = { book: 'paceBook', pathway: 'pacePathway', course: 'paceCourse' };
const CHANGED = 'baglib:pace-changed';

interface Row { id: string; title: string; kind: string; amount: PaceAmount; state: PaceState; share: number; plan: number; end: string; perDay: number; forecast: string | null; open?: () => void; remove?: () => void }

const courseAmount = (course: CourseProgress): PaceAmount => course.left?.known && course.left.total > 0
  ? { done: course.left.finished, total: course.left.total, unit: 'items' }
  : { done: course.completed ? 100 : course.progress, total: 100, unit: 'percent' };

/** KEY-528: what is done beside the time gone, for what has an end date. */
export function PacePanel({ pathways, plans }: { pathways: Pathway[]; plans: KhatmahPlan[] }) {
  const { t, lang, books, setViewMode, openBookForReading } = useWorkspace();
  const { showToast } = useToast();
  const [goals, setGoals] = useState<PaceGoal[]>([]);
  const [courses, setCourses] = useState<CourseProgress[]>([]);
  const [read, setRead] = useState<Record<string, PaceAmount | null>>({});
  const [draft, setDraft] = useState<{ kind: PaceKind; target: string; start: string; end: string } | null>(null);
  const today = civilDate(new Date());
  useEffect(() => {
    let alive = true;
    const load = () => void window.electronAPI?.settings?.get(PACE_SETTING).then((value: unknown) => { if (alive) setGoals(readPaceGoals(value)); }, () => {});
    load();
    void window.electronAPI?.courses?.snapshot?.().then(value => { if (alive) setCourses(value?.courses ?? []); }, () => {});
    window.addEventListener(CHANGED, load);
    return () => { alive = false; window.removeEventListener(CHANGED, load); };
  }, []);

  /** Pages read long enough to count, as the study progress counts them; a finished book is all read. */
  const bookAmount = async (id: string): Promise<PaceAmount | null> => {
    const book = books.find(item => item.id === id);
    const summary = await window.electronAPI.studyInsights?.progressSummary?.('book', id).catch(() => null);
    const counted = summary?.readingCoverage;
    const total = Math.max(counted && counted.totalBookPages > 1 ? counted.totalBookPages : 0, book?.pagesCount ?? 0);
    if (total < 1) return null;
    return { done: book?.readingStatus === 'completed' ? total : Math.min(total, counted?.readPagesCount ?? 0), total, unit: 'pages' };
  };
  const bookIds = goals.filter(goal => goal.kind === 'book').map(goal => goal.target).join('\n');
  useEffect(() => {
    let alive = true;
    void Promise.all(bookIds.split('\n').filter(Boolean).map(async id => [id, await bookAmount(id)] as const)).then(list => { if (alive) setRead(Object.fromEntries(list)); });
    return () => { alive = false; };
    // Read again when the goals or the books change.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [bookIds, books]);

  const amountOf = (kind: PaceKind, target: string): PaceAmount | null => {
    if (kind === 'book') return read[target] ?? null;
    if (kind === 'pathway') { const path = pathways.find(item => item.id === target); return path && path.steps > 0 ? { done: path.done, total: path.steps, unit: 'steps' } : null; }
    const course = courses.find(item => item.id === target);
    return course ? courseAmount(course) : null;
  };
  const write = async (next: PaceGoal[]) => {
    const before = goals;
    setGoals(next);
    try { await window.electronAPI.settings.set(PACE_SETTING, next); window.dispatchEvent(new Event(CHANGED)); }
    catch { setGoals(before); showToast({ message: t('feedbackActionFailed'), type: 'danger' }); }
  };
  const remove = (goal: PaceGoal) => {
    const before = goals;
    void write(goals.filter(item => item.id !== goal.id));
    showToast({ message: t('paceRemoved', { name: goal.title }), duration: 8000, action: { label: t('undo'), onClick: () => void write(before) } });
  };

  const choices = useMemo(() => ({
    book: books.filter(book => !book.deletedAt && book.readingStatus !== 'completed').map(book => ({ id: book.id, title: book.title })),
    pathway: pathways.filter(path => path.steps > 0).map(path => ({ id: path.id, title: path.name })),
    course: courses.filter(course => !course.completed).map(course => ({ id: course.id, title: course.name })),
  }), [books, pathways, courses]);
  const kinds = (['book', 'pathway', 'course'] as const).filter(kind => choices[kind].length > 0);
  const begin = () => setDraft({ kind: kinds[0], target: '', start: today, end: civilDate(addCivilDays(parseCivilDate(today), 30)) });
  const ready = draft && draft.target && isDay(draft.start) && isDay(draft.end) && draft.end >= draft.start && draft.end >= today;
  const submit = async (event: React.FormEvent) => {
    event.preventDefault();
    if (!draft || !ready) return;
    const amount = draft.kind === 'book' ? await bookAmount(draft.target) : amountOf(draft.kind, draft.target);
    if (!amount) { showToast({ message: t('paceNoLength'), type: 'danger' }); return; }
    const title = choices[draft.kind].find(item => item.id === draft.target)?.title ?? '';
    await write(addPaceGoal(goals, { id: crypto.randomUUID(), kind: draft.kind, target: draft.target, title, start: draft.start, end: draft.end, startDone: amount.done }));
    setDraft(null);
  };

  const rows: Row[] = [
    ...goals.map((goal): Row | null => {
      const amount = amountOf(goal.kind, goal.target);
      const title = choices[goal.kind].find(item => item.id === goal.target)?.title || goal.title;
      const unknown: PaceAmount = { done: 0, total: 0, unit: 'pages' };
      const result = pace(goal, amount ?? unknown, today);
      const book = goal.kind === 'book' ? books.find(item => item.id === goal.target) : undefined;
      const total = amount?.total ?? 0;
      return {
        id: goal.id, title, kind: t(KIND[goal.kind]), amount: amount ?? unknown, state: result.state, end: goal.end, perDay: result.perDay, forecast: result.forecast,
        share: total ? Math.min(1, amount!.done / total) : 0, plan: total ? Math.min(1, result.expected / total) : 0,
        open: goal.kind === 'book' ? (book ? () => openBookForReading(book) : undefined) : () => setViewMode(goal.kind === 'pathway' ? 'pathways' : 'coursera'),
        remove: () => remove(goal),
      };
    }).filter((row): row is Row => row !== null),
    // A khatmah has a date and a plan of its own, kept in the Quran.
    ...plans.filter(plan => !plan.paused).map((plan): Row => {
      const stats = khatmahStats(plan, today);
      const result = pace({ start: plan.startDate, end: plan.targetDate, startDone: 0 }, { done: stats.completed, total: 604, unit: 'pages' }, today);
      const state: PaceState = result.state === 'finished' || result.state === 'waiting' || result.state === 'overdue' ? result.state : stats.schedule;
      return { id: plan.id, title: plan.title || t('statisticsKhatmah'), kind: t('navQuran'), amount: { done: stats.completed, total: 604, unit: 'pages' }, state, end: plan.targetDate, perDay: result.perDay, forecast: stats.completed ? stats.forecastDate : null, share: stats.completed / 604, plan: Math.min(1, result.expected / 604), open: () => setViewMode('quran') };
    }),
  ];
  const order: PaceState[] = ['overdue', 'behind', 'on-track', 'ahead', 'waiting', 'finished'];
  rows.sort((a, b) => order.indexOf(a.state) - order.indexOf(b.state) || a.end.localeCompare(b.end));

  const locale = lang === 'ar' ? 'ar-EG-u-nu-arab' : 'en-US';
  const number = (value: number) => value.toLocaleString(locale, { maximumFractionDigits: 1 });
  const date = (value: string) => new Intl.DateTimeFormat(locale, { year: 'numeric', month: 'short', day: 'numeric' }).format(parseCivilDate(value));
  const percent = (value: number) => value.toLocaleString(locale, { style: 'percent', maximumFractionDigits: 0 });
  const field = 'rounded-lg border border-border bg-canvas p-2 text-sm text-text min-w-0';
  return (
    <div data-pace className="space-y-3">
      <p className="text-xs leading-relaxed text-text-muted">{t('paceHint')}</p>
      {rows.length === 0 && !draft && <p data-pace-empty className="text-sm leading-relaxed text-text-muted">{t('paceEmpty')}</p>}
      <ul className="grid gap-3 lg:grid-cols-2">
        {rows.map(row => {
          const status = STATE[row.state];
          return (
            <li key={row.id} data-pace-row={row.id} data-pace-state={row.state} className="min-w-0 space-y-2 rounded-2xl border border-border bg-canvas/50 p-3">
              <div className="flex items-start gap-2">
                <div className="min-w-0 flex-1">
                  {row.open ? <button type="button" dir="auto" onClick={row.open} className="block max-w-full cursor-pointer truncate text-start text-sm font-bold leading-relaxed hover:text-primary-text focus-visible:outline-2 focus-visible:outline-focus">{row.title}</button> : <span dir="auto" className="block truncate text-sm font-bold leading-relaxed">{row.title}</span>}
                  <span className="text-xs text-text-muted">{row.kind} · {t('paceUntil', { date: date(row.end) })}</span>
                </div>
                <span data-pace-label className={`shrink-0 rounded-full px-2.5 py-1 text-xs font-bold ${status.tone}`}>{t(status.key)}</span>
                {row.remove && <button type="button" data-pace-remove onClick={row.remove} title={t('paceRemove')} aria-label={t('paceRemove')} className="shrink-0 cursor-pointer rounded-lg p-1.5 text-text-muted hover:bg-surface hover:text-text focus-visible:outline-2 focus-visible:outline-focus"><Trash2 className="size-4" aria-hidden="true" /></button>}
              </div>
              {row.amount.total > 0 ? <>
                <div className="relative h-2.5 rounded-full bg-border" role="img" aria-label={t('paceBar', { done: percent(row.share), plan: percent(row.plan) })} title={t('paceBar', { done: percent(row.share), plan: percent(row.plan) })}>
                  <div className="h-full rounded-full bg-primary-text" style={{ width: `${row.share * 100}%` }} />
                  {/* Where the plan is tonight. */}
                  <div className="absolute -top-1 h-4.5 w-0.5 bg-text" style={{ insetInlineStart: `calc(${row.plan * 100}% - 1px)` }} />
                </div>
                <p className="flex flex-wrap gap-x-4 gap-y-1 text-xs text-text-muted tabular-nums">
                  <span>{t('statisticsFraction', { value: number(row.amount.done), total: number(row.amount.total) })}</span>
                  {row.perDay > 0 && <span data-pace-need>{t(PER_DAY[row.amount.unit], { value: number(row.perDay) })}</span>}
                  {row.state !== 'finished' && row.forecast && <span>{t('paceForecast', { date: date(row.forecast) })}</span>}
                </p>
              </> : <p className="text-xs text-text-muted">{t('paceNoLength')}</p>}
            </li>
          );
        })}
      </ul>
      {draft ? (
        <form data-pace-form onSubmit={event => void submit(event)} className="flex flex-wrap items-end gap-3 rounded-2xl border border-border p-3 text-xs">
          <label className="flex flex-col gap-1">{t('paceKind')}<select data-pace-kind value={draft.kind} onChange={event => setDraft({ ...draft, kind: event.target.value as PaceKind, target: '' })} className={field}>{kinds.map(kind => <option key={kind} value={kind}>{t(KIND[kind])}</option>)}</select></label>
          <label className="flex min-w-48 flex-1 flex-col gap-1">{t('paceTarget')}<select data-pace-target dir="auto" required value={draft.target} onChange={event => setDraft({ ...draft, target: event.target.value })} className={field}><option value="">{t('paceChoose')}</option>{choices[draft.kind].map(item => <option key={item.id} value={item.id}>{item.title}</option>)}</select></label>
          <label className="flex flex-col gap-1">{t('paceStart')}<input data-pace-start type="date" required value={draft.start} onChange={event => setDraft({ ...draft, start: event.target.value })} className={field} /></label>
          <label className="flex flex-col gap-1">{t('paceEnd')}<input data-pace-end type="date" required min={draft.start > today ? draft.start : today} value={draft.end} onChange={event => setDraft({ ...draft, end: event.target.value })} className={field} /></label>
          <Button type="submit" size="sm" variant="primary" disabled={!ready} data-pace-save>{t('save')}</Button>
          <Button type="button" size="sm" variant="ghost" onClick={() => setDraft(null)}>{t('cancel')}</Button>
        </form>
      ) : kinds.length > 0 && <Button type="button" size="sm" variant="secondary" data-pace-add icon={<Plus className="size-4" />} onClick={begin}>{t('paceAdd')}</Button>}
    </div>
  );
}
