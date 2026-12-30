'use client';

import React, { useEffect, useMemo, useRef, useState } from 'react';
import { BookOpen, Calendar, Check, GraduationCap, Plus, Route, Search, Trash2 } from 'lucide-react';
import { useWorkspace } from '../context/WorkspaceContext';
import { useToast } from '../ui/Toast';
import { Button } from '../ui/Button';
import { Modal } from '../ui/Modal';
import { khatmahStats } from '../../../shared/khatmah';
import { addCivilDays, civilDate, parseCivilDate } from '../../../shared/study-planner';
import {
  PACE_SETTING,
  addPaceGoal,
  isDay,
  pace,
  readPaceGoals,
  type PaceAmount,
  type PaceGoal,
  type PaceKind,
  type PaceResult,
  type PaceState,
  type PaceUnit,
} from '../../../shared/pace';
import { selectPluralCategory } from '../../../shared/count-format';
import { normalizeArabicText } from '../../../shared/utils/text-normalizer';
import { formatLibraryNumber, pageCountLabel } from '../../utils/book-count';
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
const KIND_ICON = { book: BookOpen, pathway: Route, course: GraduationCap } as const;
const CHANGED = 'baglib:pace-changed';
/** A large library is found by its search, not by scrolling. */
const SHOWN_CHOICES = 60;

export type PaceDatePreset = 'week' | 'month' | 'threeMonths' | 'other';

export interface PaceChoiceItem {
  kind: PaceKind;
  id: string;
  title: string;
  /** Optional known progress amount for preview subtitles; null when length is unknown. */
  knownAmount: PaceAmount | null;
}

interface Row {
  id: string;
  title: string;
  kind: string;
  amount: PaceAmount;
  state: PaceState;
  share: number;
  plan: number;
  end: string;
  perDay: number;
  forecast: string | null;
  open?: () => void;
  remove?: () => void;
}

const courseAmount = (course: CourseProgress): PaceAmount => course.left?.known && course.left.total > 0
  ? { done: course.left.finished, total: course.left.total, unit: 'items' }
  : { done: course.completed ? 100 : course.progress, total: 100, unit: 'percent' };

/**
 * STA-09: computes the live preview pace before saving using the exact same `pace()` calculation
 * used after saving. Returns null for unknown length or past/invalid dates so no number is invented.
 */
export function previewPaceForDraft(
  amount: PaceAmount | null,
  today: string,
  end: string,
): PaceResult | null {
  if (!amount || amount.total < 1 || !isDay(today) || !isDay(end) || end < today) return null;
  return pace({ start: today, end, startDone: amount.done }, amount, today);
}

/** STA-09: resolve end date for a preset relative to today. */
export function presetEndDate(preset: Exclude<PaceDatePreset, 'other'>, today: string): string {
  const days = preset === 'week' ? 7 : preset === 'month' ? 30 : 90;
  return civilDate(addCivilDays(parseCivilDate(today), days));
}

/** STA-09: filter unified pace choices by title across Arabic & English without altering stored titles. */
export function filterPaceChoices<T extends { title: string }>(items: readonly T[], query: string): T[] {
  const trimmed = normalizeArabicText(query, { normalizeTaaMarbuta: false }).trim();
  if (!trimmed) return [...items];
  const tokens = trimmed.split(/\s+/u).filter(Boolean);
  return items.filter(item => {
    const normalized = normalizeArabicText(item.title, { normalizeTaaMarbuta: false });
    return tokens.every(token => normalized.includes(token));
  });
}

const DAILY_RATE_KEYS: Record<Exclude<PaceUnit, 'percent'>, Record<'one' | 'two' | 'few' | 'many' | 'other', TranslationKey>> = {
  pages: {
    one: 'paceDailyPagesOne',
    two: 'paceDailyPagesTwo',
    few: 'paceDailyPagesFew',
    many: 'paceDailyPagesMany',
    other: 'paceDailyPagesOther',
  },
  steps: {
    one: 'paceDailyStepsOne',
    two: 'paceDailyStepsTwo',
    few: 'paceDailyStepsFew',
    many: 'paceDailyStepsMany',
    other: 'paceDailyStepsOther',
  },
  items: {
    one: 'paceDailyItemsOne',
    two: 'paceDailyItemsTwo',
    few: 'paceDailyItemsFew',
    many: 'paceDailyItemsMany',
    other: 'paceDailyItemsOther',
  },
};

const UNIT_COUNT_KEYS: Record<'steps' | 'items', Record<'one' | 'two' | 'few' | 'many' | 'other', TranslationKey>> = {
  steps: {
    one: 'paceStepsCountOne',
    two: 'paceStepsCountTwo',
    few: 'paceStepsCountFew',
    many: 'paceStepsCountMany',
    other: 'paceStepsCountOther',
  },
  items: {
    one: 'paceItemsCountOne',
    two: 'paceItemsCountTwo',
    few: 'paceItemsCountFew',
    many: 'paceItemsCountMany',
    other: 'paceItemsCountOther',
  },
};

/** STA-09: localized per-day rate phrase ("7 pages a day") using the right Arabic/English plural form. */
export function formatPacePerDay(
  perDay: number,
  unit: PaceUnit,
  lang: 'ar' | 'en',
  t: (key: TranslationKey, params?: Record<string, string | number>) => string,
): string {
  const locale = lang === 'ar' ? 'ar-EG-u-nu-arab' : 'en-US';
  const rounded = Math.round(perDay * 10) / 10;
  const formatted = rounded.toLocaleString(locale, { maximumFractionDigits: 1 });
  if (unit === 'percent') return t('paceDailyPercent', { percent: formatted });

  const category = Number.isInteger(rounded) ? selectPluralCategory(rounded, lang) : 'other';
  const form = category === 'zero' ? 'other' : category;
  return t(DAILY_RATE_KEYS[unit][form], { count: formatted });
}

function formatUnitTotal(
  total: number,
  unit: 'steps' | 'items',
  lang: 'ar' | 'en',
  t: (key: TranslationKey, params?: Record<string, string | number>) => string,
): string {
  const category = selectPluralCategory(total, lang);
  const form = category === 'zero' ? 'other' : category;
  return t(UNIT_COUNT_KEYS[unit][form], { count: formatLibraryNumber(total, lang) });
}

interface DraftState {
  kind: PaceKind;
  target: string;
  query: string;
  preset: PaceDatePreset;
  end: string;
}

/** KEY-528 & STA-09: what is done beside the time gone, for what has an end date. */
export function PacePanel({ pathways, plans }: { pathways: Pathway[]; plans: KhatmahPlan[] }) {
  const { t, lang, books, setViewMode, openBookForReading } = useWorkspace();
  const { showToast } = useToast();
  const [goals, setGoals] = useState<PaceGoal[]>([]);
  const [courses, setCourses] = useState<CourseProgress[]>([]);
  const [read, setRead] = useState<Record<string, PaceAmount | null>>({});
  const [draft, setDraft] = useState<DraftState | null>(null);
  const [draftBookLoading, setDraftBookLoading] = useState(false);
  const searchInputRef = useRef<HTMLInputElement>(null);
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
    void Promise.all(bookIds.split('\n').filter(Boolean).map(async id => [id, await bookAmount(id)] as const)).then(list => {
      if (alive) setRead(prev => ({ ...prev, ...Object.fromEntries(list) }));
    });
    return () => { alive = false; };
    // Read again when the goals or the books change.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [bookIds, books]);

  const draftBookTarget = draft?.kind === 'book' && draft.target ? draft.target : '';
  useEffect(() => {
    if (!draftBookTarget) {
      setDraftBookLoading(false);
      return;
    }
    let alive = true;
    setDraftBookLoading(true);
    void bookAmount(draftBookTarget).then(amount => {
      if (!alive) return;
      setRead(prev => ({ ...prev, [draftBookTarget]: amount }));
      setDraftBookLoading(false);
    }, () => {
      if (alive) setDraftBookLoading(false);
    });
    return () => { alive = false; };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [draftBookTarget, books]);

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

  const allChoices: PaceChoiceItem[] = useMemo(() => [
    ...books
      .filter(book => !book.deletedAt && book.readingStatus !== 'completed')
      .map((book): PaceChoiceItem => {
        const cached = read[book.id];
        const total = cached?.total ?? (book.pagesCount && book.pagesCount > 0 ? book.pagesCount : 0);
        const knownAmount: PaceAmount | null = total > 0
          ? { done: cached?.done ?? Math.round(((book.readingProgress ?? 0) / 100) * total), total, unit: 'pages' }
          : null;
        return { kind: 'book', id: book.id, title: book.title, knownAmount };
      }),
    ...pathways
      .filter(path => path.steps > 0)
      .map((path): PaceChoiceItem => ({
        kind: 'pathway',
        id: path.id,
        title: path.name,
        knownAmount: { done: path.done, total: path.steps, unit: 'steps' },
      })),
    ...courses
      .filter(course => !course.completed)
      .map((course): PaceChoiceItem => ({
        kind: 'course',
        id: course.id,
        title: course.name,
        knownAmount: courseAmount(course),
      })),
  ], [books, pathways, courses, read]);

  const filteredChoices = useMemo(
    () => (draft ? filterPaceChoices(allChoices, draft.query) : []),
    [allChoices, draft],
  );

  const begin = () => {
    const first = allChoices[0];
    if (!first) return;
    setDraft({
      kind: first.kind,
      target: first.id,
      query: '',
      preset: 'month',
      end: presetEndDate('month', today),
    });
  };

  const draftAmount = useMemo(() => {
    if (!draft || !draft.target) return null;
    if (draft.kind === 'book') {
      if (draft.target in read) return read[draft.target] ?? null;
      return null;
    }
    return amountOf(draft.kind, draft.target);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [draft, read, pathways, courses]);

  const draftDateInvalid = Boolean(draft && (!isDay(draft.end) || draft.end < today));
  const draftBookUnknown = Boolean(draft && draft.kind === 'book' && draft.target && !draftBookLoading && (draft.target in read) && !read[draft.target]);
  const draftPreview = useMemo(
    () => (draft && draft.target && !draftBookLoading ? previewPaceForDraft(draftAmount, today, draft.end) : null),
    [draft, draftAmount, draftBookLoading, today],
  );

  const ready = Boolean(
    draft &&
    draft.target &&
    isDay(draft.end) &&
    draft.end >= today &&
    !draftBookLoading &&
    !draftBookUnknown &&
    (draft.kind !== 'book' || (draft.target in read ? Boolean(read[draft.target]) : true)),
  );

  const submit = async (event: React.FormEvent) => {
    event.preventDefault();
    if (!draft || !ready) return;
    const amount = draft.kind === 'book' ? await bookAmount(draft.target) : amountOf(draft.kind, draft.target);
    if (!amount) { showToast({ message: t('paceNoLength'), type: 'danger' }); return; }
    const title = choices[draft.kind].find(item => item.id === draft.target)?.title ?? '';
    await write(addPaceGoal(goals, {
      id: crypto.randomUUID(),
      kind: draft.kind,
      target: draft.target,
      title,
      start: today,
      end: draft.end,
      startDone: amount.done,
    }));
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
  const shortDate = (value: string) => new Intl.DateTimeFormat(locale, { month: 'long', day: 'numeric' }).format(parseCivilDate(value));
  const percent = (value: number) => value.toLocaleString(locale, { style: 'percent', maximumFractionDigits: 0 });

  const subtitleOf = (item: PaceChoiceItem): string => {
    const kindWord = t(KIND[item.kind]);
    if (!item.knownAmount || item.knownAmount.total < 1) return kindWord;
    if (item.knownAmount.unit === 'pages') {
      const doneStr = formatLibraryNumber(item.knownAmount.done, lang);
      const totalStr = pageCountLabel(String(item.knownAmount.total), lang, t);
      return `${kindWord} · ${t('statisticsFraction', { value: doneStr, total: totalStr })}`;
    }
    if (item.knownAmount.unit === 'percent') {
      return `${kindWord} · ${percent(item.knownAmount.done / 100)}`;
    }
    const doneStr = formatLibraryNumber(item.knownAmount.done, lang);
    const totalStr = formatUnitTotal(item.knownAmount.total, item.knownAmount.unit, lang, t);
    return `${kindWord} · ${t('statisticsFraction', { value: doneStr, total: totalStr })}`;
  };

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

      {allChoices.length > 0 && (
        <Button type="button" size="sm" variant="secondary" data-pace-add icon={<Plus className="size-4" />} onClick={begin}>
          {t('paceAdd')}
        </Button>
      )}

      <Modal
        open={draft !== null}
        onClose={() => setDraft(null)}
        title={t('paceModalTitle')}
        size="md"
        initialFocus={searchInputRef}
      >
        {draft && (
          <form data-pace-form onSubmit={event => void submit(event)} className="space-y-4">
            <div className="space-y-2">
              <label htmlFor="pace-find-input" className="block text-sm font-semibold text-text">
                {t('paceFindLabel')}
              </label>
              <div className="relative">
                <Search className="pointer-events-none absolute top-1/2 start-3 size-4 -translate-y-1/2 text-text-muted" aria-hidden="true" />
                <input
                  id="pace-find-input"
                  ref={searchInputRef}
                  type="search"
                  data-pace-search
                  dir="auto"
                  value={draft.query}
                  onChange={event => {
                    // What is chosen is always one of the shown ones, so that nothing unseen is planned.
                    const query = event.target.value, found = filterPaceChoices(allChoices, query);
                    const keep = found.find(item => item.kind === draft.kind && item.id === draft.target) ?? found[0];
                    setDraft({ ...draft, query, kind: keep?.kind ?? draft.kind, target: keep?.id ?? '' });
                  }}
                  onKeyDown={event => { if (event.key === 'Enter') event.preventDefault(); }}
                  placeholder={t('paceFindPlaceholder')}
                  className="w-full rounded-xl border border-border bg-canvas py-2.5 ps-9 pe-3 text-sm text-text placeholder:text-text-muted focus:border-primary focus:outline-none focus-visible:outline-2 focus-visible:outline-focus"
                />
              </div>
              <div
                role="listbox"
                aria-label={t('paceFindLabel')}
                data-pace-choices
                className="max-h-48 overflow-y-auto rounded-xl border border-border bg-canvas/50 divide-y divide-border/70"
              >
                {filteredChoices.length === 0 ? (
                  <p className="px-3 py-4 text-center text-xs text-text-muted">{t('paceFindEmpty')}</p>
                ) : (
                  filteredChoices.slice(0, SHOWN_CHOICES).map(item => {
                    const selected = draft.kind === item.kind && draft.target === item.id;
                    const Icon = KIND_ICON[item.kind];
                    return (
                      <button
                        key={`${item.kind}:${item.id}`}
                        type="button"
                        role="option"
                        aria-selected={selected}
                        data-pace-choice={`${item.kind}:${item.id}`}
                        onClick={() => setDraft({ ...draft, kind: item.kind, target: item.id })}
                        className={`flex w-full cursor-pointer items-center gap-3 px-3 py-2.5 text-start transition-colors focus-visible:outline-2 focus-visible:outline-focus ${selected ? 'bg-primary/12 text-text' : 'hover:bg-surface'}`}
                      >
                        <Icon className="size-4 shrink-0 text-text-muted" aria-hidden="true" />
                        <span className="min-w-0 flex-1">
                          <span dir="auto" className="block truncate text-sm font-semibold leading-snug text-text">
                            {item.title}
                          </span>
                          <span className="block truncate text-xs text-text-muted">
                            {subtitleOf(item)}
                          </span>
                        </span>
                        {selected && <Check className="size-4 shrink-0 text-primary-text" aria-hidden="true" />}
                      </button>
                    );
                  })
                )}
              </div>
            </div>

            <div className="space-y-2">
              <p className="text-sm font-semibold text-text">{t('paceUntilLabel')}</p>
              <div className="flex flex-wrap gap-2" role="group" aria-label={t('paceUntilLabel')}>
                {([
                  ['week', 'pacePresetWeek'],
                  ['month', 'pacePresetMonth'],
                  ['threeMonths', 'pacePresetThreeMonths'],
                ] as const).map(([preset, labelKey]) => {
                  const active = draft.preset === preset;
                  return (
                    <button
                      key={preset}
                      type="button"
                      data-pace-preset={preset}
                      aria-pressed={active}
                      onClick={() => setDraft({ ...draft, preset, end: presetEndDate(preset, today) })}
                      className={`cursor-pointer rounded-full border px-3.5 py-1.5 text-xs font-semibold transition-colors focus-visible:outline-2 focus-visible:outline-focus ${active ? 'border-primary bg-primary text-primary-contrast' : 'border-border bg-surface text-text hover:bg-canvas'}`}
                    >
                      {t(labelKey)}
                    </button>
                  );
                })}
                <button
                  type="button"
                  data-pace-preset="other"
                  aria-pressed={draft.preset === 'other'}
                  onClick={() => setDraft({ ...draft, preset: 'other' })}
                  className={`cursor-pointer rounded-full border px-3.5 py-1.5 text-xs font-semibold transition-colors focus-visible:outline-2 focus-visible:outline-focus ${draft.preset === 'other' ? 'border-primary bg-primary text-primary-contrast' : 'border-border bg-surface text-text hover:bg-canvas'}`}
                >
                  {t('pacePresetOther')}
                </button>
              </div>
              {draft.preset === 'other' && (
                <div className="pt-1">
                  <input
                    data-pace-end
                    type="date"
                    required
                    min={today}
                    value={draft.end}
                    aria-label={t('paceEnd')}
                    onChange={event => setDraft({ ...draft, end: event.target.value })}
                    className="rounded-xl border border-border bg-canvas px-3 py-2 text-sm text-text focus:border-primary focus:outline-none focus-visible:outline-2 focus-visible:outline-focus"
                  />
                </div>
              )}
            </div>

            {draftDateInvalid ? (
              <p data-pace-date-error role="alert" className="rounded-xl border border-border bg-canvas px-3.5 py-2.5 text-xs text-danger">
                {t('pacePastDateError')}
              </p>
            ) : draftBookUnknown ? (
              <p data-pace-unknown className="rounded-xl border border-border bg-canvas px-3.5 py-2.5 text-xs leading-relaxed text-text-muted">
                {t('paceNoLength')}
              </p>
            ) : draftPreview && draftAmount && draftPreview.perDay > 0 ? (
              <div
                data-pace-preview
                className="flex items-center gap-2.5 rounded-xl bg-primary/10 px-3.5 py-2.5 text-sm font-medium text-primary-text"
              >
                <Calendar className="size-4 shrink-0" aria-hidden="true" />
                <span>
                  {t('pacePreviewSummary', {
                    rate: formatPacePerDay(draftPreview.perDay, draftAmount.unit, lang, t),
                    date: shortDate(draft.end),
                  })}
                </span>
              </div>
            ) : null}

            <div className="flex items-center justify-end gap-2 pt-1">
              <Button type="button" size="sm" variant="ghost" onClick={() => setDraft(null)}>
                {t('cancel')}
              </Button>
              <Button type="submit" size="sm" variant="primary" disabled={!ready} data-pace-save>
                {t('paceStartPlan')}
              </Button>
            </div>
          </form>
        )}
      </Modal>
    </div>
  );
}
