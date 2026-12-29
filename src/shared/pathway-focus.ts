/**
 * KEY-754: the pure model behind the redesigned Pathways screen.
 *
 * - Stages: a pathway's sections in order, with done counts and the lock a prerequisite puts on them.
 * - Deadlines: an exam date (curriculum) or deadline (research) turned into days and study days left,
 *   the work left per study day, and a calm on-pace / behind signal.
 * - Focus: which pathway the screen features. A pathway in its final review comes first, then the
 *   one with the nearest date; with no dates, the one used last.
 * - Sources: sorting and filtering a research project's sources.
 *
 * Nothing here touches the database; dates are civil `YYYY-MM-DD` strings.
 */

import type { PathwayDetail, PathwayItem, PathwayKind } from './pathways';
import { addCivilDays, civilDate, parseCivilDate } from './study-planner';
import { DEFAULT_STEP_MINUTES, DEFAULT_WEEKDAY_MINUTES, nextPathwayDate, pathwayDates, type CurriculumExamConfig } from './curriculum-exam';
import type { PrerequisitesMap } from './study-prerequisites';
import { normalizeArabicForSearch } from './poetry';

const DAY_MS = 86_400_000;

export interface PathwayStage {
  name: string;
  index: number;
  done: number;
  total: number;
  complete: boolean;
  /** True while a prerequisite stage is not complete. */
  locked: boolean;
  /** The stages that must be finished first and are not yet. */
  waitingFor: string[];
  steps: PathwayItem[];
}

/** Steps grouped by section, in pathway order. Sections with no steps are left out. */
export function pathwayStages(items: readonly PathwayItem[], prereqs: PrerequisitesMap = {}): PathwayStage[] {
  const ordered = [...items].sort((a, b) => a.sortOrder - b.sortOrder).filter(item => item.kind === 'step');
  const groups = new Map<string, PathwayItem[]>();
  for (const step of ordered) {
    const list = groups.get(step.section) ?? [];
    list.push(step);
    groups.set(step.section, list);
  }
  const base = [...groups.entries()].map(([name, steps], index) => {
    const done = steps.filter(step => step.done).length;
    return { name, index, steps, done, total: steps.length, complete: done === steps.length };
  });
  const completeByName = new Map(base.map(stage => [stage.name, stage.complete]));
  return base.map(stage => {
    const waitingFor = (prereqs[stage.name] ?? []).filter(dep => completeByName.has(dep) && !completeByName.get(dep));
    return { ...stage, waitingFor, locked: !stage.complete && waitingFor.length > 0 };
  });
}

/** The stage the learner is in: the first open, unlocked one; else the first open one; else the last. */
export function currentStage(stages: readonly PathwayStage[]): PathwayStage | null {
  return stages.find(stage => !stage.complete && !stage.locked) ?? stages.find(stage => !stage.complete) ?? stages[stages.length - 1] ?? null;
}

export function daysBetween(from: string, to: string): number {
  return Math.round((parseCivilDate(to).getTime() - parseCivilDate(from).getTime()) / DAY_MS);
}

const minutesOn = (config: Pick<CurriculumExamConfig, 'availableMinutesPerDay'> | null | undefined, weekday: number): number =>
  config?.availableMinutesPerDay?.[weekday] ?? DEFAULT_WEEKDAY_MINUTES[weekday] ?? 0;

/** Study days from today up to the day before the date; rest days (0 minutes) do not count. */
export function studyDaysBefore(today: string, date: string, config?: Pick<CurriculumExamConfig, 'availableMinutesPerDay'> | null): number {
  const span = daysBetween(today, date);
  let count = 0;
  for (let offset = 0; offset < span; offset += 1) {
    const day = addCivilDays(parseCivilDate(today), offset);
    if (minutesOn(config, day.getDay()) > 0) count += 1;
  }
  return count;
}

/** How many steps fit in one study day, at the pathway's minutes per step. At least one. */
function stepsPerDay(config: Pick<CurriculumExamConfig, 'availableMinutesPerDay' | 'defaultStepMinutes'> | null | undefined): number {
  const days = [0, 1, 2, 3, 4, 5, 6].map(day => minutesOn(config, day)).filter(minutes => minutes > 0);
  const average = days.length ? days.reduce((sum, value) => sum + value, 0) / days.length : 60;
  return Math.max(1, Math.floor(average / (config?.defaultStepMinutes || DEFAULT_STEP_MINUTES)));
}

export type PacePosition = 'on-pace' | 'behind' | 'past';

export interface PathwayDeadlineInfo {
  date: string;
  daysLeft: number;
  studyDaysLeft: number;
  remaining: number;
  /** Steps per study day needed to finish in time. */
  perDay: number;
  pace: PacePosition;
  /** KEY-756: the user's name for this date (an earlier exam), or null for the main exam date or deadline. */
  label?: string | null;
  /** KEY-756: whether this is the main (last) date, not an earlier exam. */
  main?: boolean;
  /** KEY-756: how many more dates come after this one. */
  later?: number;
}

export function deadlineInfo(
  config: Pick<CurriculumExamConfig, 'examDate' | 'availableMinutesPerDay' | 'defaultStepMinutes'> | null | undefined,
  remaining: number,
  today: string,
): PathwayDeadlineInfo | null {
  if (!config?.examDate) return null;
  const daysLeft = daysBetween(today, config.examDate);
  const studyDaysLeft = daysLeft > 0 ? studyDaysBefore(today, config.examDate, config) : 0;
  const perDay = studyDaysLeft > 0 ? remaining / studyDaysLeft : remaining;
  const pace: PacePosition = daysLeft < 0 ? 'past' : remaining > 0 && perDay > stepsPerDay(config) ? 'behind' : 'on-pace';
  return { date: config.examDate, daysLeft, studyDaysLeft, remaining, perDay, pace };
}

export type FocusReason = 'final-review' | 'deadline' | 'recent';

export interface PathwayFocusEntry {
  id: string;
  name: string;
  kind: PathwayKind;
  stages: PathwayStage[];
  stage: PathwayStage | null;
  done: number;
  total: number;
  complete: boolean;
  /** KEY-965 (PTH-09): true when the user marked the pathway finished after its date passed without altering steps. */
  finishedByUser?: boolean;
  next: PathwayItem | null;
  deadline: PathwayDeadlineInfo | null;
  /** The last stage is reached, kept for review, and the date is still ahead. */
  finalReview: boolean;
  lastActivityMs: number;
}

export interface FocusInput {
  pathways: readonly PathwayDetail[];
  configs?: Readonly<Record<string, CurriculumExamConfig | null | undefined>>;
  prereqs?: Readonly<Record<string, PrerequisitesMap | null | undefined>>;
  today?: string;
}

export function focusEntry(pathway: PathwayDetail, config: CurriculumExamConfig | null | undefined, prereqs: PrerequisitesMap | null | undefined, today: string): PathwayFocusEntry {
  const stages = pathwayStages(pathway.items, prereqs ?? {});
  const stage = currentStage(stages);
  const done = stages.reduce((sum, row) => sum + row.done, 0);
  const total = stages.reduce((sum, row) => sum + row.total, 0);
  const markedFinished = Boolean(config?.finished);
  const complete = (total > 0 && done === total) || markedFinished;
  const ordered = [...pathway.items].sort((a, b) => a.sortOrder - b.sortOrder);
  const next = ordered.find(item => item.kind === 'step' && !item.done) ?? null;
  // KEY-756: the pathway follows its next date; an earlier exam counts only the steps of the stages it covers.
  const nextDate = nextPathwayDate(config, today);
  let remaining = total - done;
  if (nextDate?.untilStage) {
    const until = stages.findIndex(row => row.name === nextDate.untilStage);
    if (until >= 0) remaining = stages.slice(0, until + 1).reduce((sum, row) => sum + row.total - row.done, 0);
  }
  const base = complete || !config || !nextDate ? null : deadlineInfo({ ...config, examDate: nextDate.date }, remaining, today);
  const deadline = base && nextDate
    ? { ...base, label: nextDate.label, main: nextDate.main, later: pathwayDates(config).filter(row => row.date > nextDate.date).length }
    : null;
  const finalReview = Boolean(config?.finalReview) && stages.length >= 2 && !complete && stage?.index === stages.length - 1
    && deadline !== null && deadline.daysLeft >= 0 && deadline.main !== false;
  const lastActivityMs = pathway.lastActivity ? Date.parse(pathway.lastActivity) || 0 : 0;
  return { id: pathway.id, name: pathway.name, kind: pathway.kind, stages, stage, done, total, complete, ...(markedFinished ? { finishedByUser: true } : {}), next, deadline, finalReview, lastActivityMs };
}

export interface PathwayFocus {
  /** The pathway the screen features, or null when there is nothing open. */
  featured: PathwayFocusEntry | null;
  reason: FocusReason | null;
  /** Other open pathways with a date still ahead, nearest first. */
  upcoming: PathwayFocusEntry[];
  /** Every pathway, in the order the user sees them by default. */
  all: PathwayFocusEntry[];
}

const byDate = (a: PathwayFocusEntry, b: PathwayFocusEntry) =>
  (a.deadline!.daysLeft - b.deadline!.daysLeft) || (b.deadline!.perDay - a.deadline!.perDay) || (b.lastActivityMs - a.lastActivityMs);

/** Final review first, then the nearest date; with no dates the most recently used open pathway. */
export function pathwayFocus(input: FocusInput): PathwayFocus {
  const today = input.today ?? civilDate(new Date());
  const all = input.pathways.map(pathway => focusEntry(pathway, input.configs?.[pathway.id], input.prereqs?.[pathway.id], today));
  const dated = all.filter(entry => entry.deadline && entry.deadline.daysLeft >= 0);
  const review = dated.filter(entry => entry.finalReview).sort(byDate);
  const rest = dated.filter(entry => !entry.finalReview).sort(byDate);
  const ranked = [...review, ...rest];
  let featured: PathwayFocusEntry | null = ranked[0] ?? null;
  let reason: FocusReason | null = featured ? (featured.finalReview ? 'final-review' : 'deadline') : null;
  if (!featured) {
    featured = [...all].filter(entry => !entry.complete && entry.total > 0).sort((a, b) => b.lastActivityMs - a.lastActivityMs)[0] ?? null;
    reason = featured ? 'recent' : null;
  }
  const upcoming = ranked.filter(entry => entry !== featured);
  const order = [...all].sort((a, b) => Number(a.complete) - Number(b.complete) || b.lastActivityMs - a.lastActivityMs);
  return { featured, reason, upcoming, all: order };
}

/** The study days left before the date, from today, as civil dates (at most `limit`). */
export function reviewDays(today: string, date: string, config?: Pick<CurriculumExamConfig, 'availableMinutesPerDay'> | null, limit = 6): string[] {
  const days: string[] = [];
  const span = daysBetween(today, date);
  for (let offset = 0; offset < span && days.length < limit; offset += 1) {
    const day = addCivilDays(parseCivilDate(today), offset);
    if (minutesOn(config, day.getDay()) > 0) days.push(civilDate(day));
  }
  return days;
}

export interface PlanFit {
  steps: number;
  studyDays: number;
  fits: boolean;
  /** Days between two steps when there are more days than steps, else steps per day. */
  everyDays: number;
  perDay: number;
  /** The day the final review stage starts, when it is kept for review. */
  reviewStart: string | null;
}

/** The check shown before a pathway with a date is created: do the steps fit the study days? */
export function planFit(
  outline: readonly { section: string }[],
  today: string,
  date: string,
  config: Pick<CurriculumExamConfig, 'availableMinutesPerDay' | 'defaultStepMinutes'> | null,
  keepFinalReview: boolean,
): PlanFit {
  const steps = outline.length;
  const studyDays = daysBetween(today, date) > 0 ? studyDaysBefore(today, date, config) : 0;
  const fits = studyDays > 0 && steps <= studyDays * stepsPerDay(config);
  const lastSection = outline.length ? outline[outline.length - 1]!.section : '';
  const sections = new Set(outline.map(row => row.section));
  const reviewSteps = keepFinalReview && sections.size >= 2 ? outline.filter(row => row.section === lastSection).length : 0;
  let reviewStart: string | null = null;
  if (reviewSteps > 0 && studyDays > 0) {
    const reviewShare = Math.max(1, Math.round((reviewSteps / Math.max(steps, 1)) * studyDays));
    const days = reviewDays(today, date, config, studyDays);
    reviewStart = days[Math.max(0, days.length - reviewShare)] ?? null;
  }
  return {
    steps,
    studyDays,
    fits,
    everyDays: steps > 0 && studyDays >= steps ? Math.floor(studyDays / steps) : 0,
    perDay: studyDays > 0 ? Math.ceil(steps / studyDays) : steps,
    reviewStart,
  };
}

/** Quick dates offered when a pathway is created. */
export const DEADLINE_PRESETS = [
  { id: 'none', days: null },
  { id: 'twoWeeks', days: 14 },
  { id: 'month', days: 30 },
  { id: 'threeMonths', days: 90 },
] as const;
export type DeadlinePresetId = typeof DEADLINE_PRESETS[number]['id'];

export function presetDate(today: string, id: DeadlinePresetId): string | null {
  const preset = DEADLINE_PRESETS.find(row => row.id === id);
  return preset?.days ? civilDate(addCivilDays(parseCivilDate(today), preset.days)) : null;
}

// ---------- Sources of a research project ----------

export type SourceType = 'book' | 'note' | 'ayah' | 'hadith' | 'link' | 'other';
export const SOURCE_TYPES: readonly SourceType[] = ['book', 'note', 'ayah', 'hadith', 'link', 'other'];

export function sourceType(item: Pick<PathwayItem, 'kind' | 'reference' | 'url'>): SourceType {
  if (item.kind === 'link' || (!item.reference && item.url)) return 'link';
  const ref = item.reference ?? '';
  if (ref.startsWith('book:')) return 'book';
  if (ref.startsWith('note:')) return 'note';
  if (ref.startsWith('quran:') || ref.startsWith('ayah:')) return 'ayah';
  if (ref.startsWith('hadith:') || ref.startsWith('sunnah:')) return 'hadith';
  return 'other';
}

export type SourceSort = 'added' | 'title' | 'author' | 'type' | 'manual';
export const SOURCE_SORTS: readonly SourceSort[] = ['added', 'title', 'author', 'type', 'manual'];
export type SourceFilter = 'all' | 'unread' | 'pinned';
export const SOURCE_FILTERS: readonly SourceFilter[] = ['all', 'unread', 'pinned'];

export interface SourceQuery {
  filter: SourceFilter;
  sort: SourceSort;
  /** Types to show; empty shows every type. */
  types: readonly SourceType[];
}

export const DEFAULT_SOURCE_QUERY: SourceQuery = { filter: 'all', sort: 'added', types: [] };

/** What the screen knows about a source beyond the pathway item: read or not, and its author. */
export interface SourceFacts {
  isRead: (item: PathwayItem) => boolean;
  author?: (item: PathwayItem) => string;
}

/** Sources are every item of a pathway that is not a step. */
export function pathwaySources(items: readonly PathwayItem[]): PathwayItem[] {
  return items.filter(item => item.kind !== 'step');
}

export function querySources(items: readonly PathwayItem[], query: SourceQuery, facts: SourceFacts, lang: 'ar' | 'en' = 'en'): PathwayItem[] {
  const typeOrder = new Map(SOURCE_TYPES.map((type, index) => [type, index]));
  const collator = new Intl.Collator(lang, { sensitivity: 'base', numeric: true });
  const author = facts.author ?? (() => '');
  const rows = pathwaySources(items).filter(item =>
    (query.filter === 'all' || (query.filter === 'unread' ? !facts.isRead(item) : item.pinned))
    && (query.types.length === 0 || query.types.includes(sourceType(item))));
  const byTitle = (a: PathwayItem, b: PathwayItem) => collator.compare(a.title, b.title);
  const sorted = [...rows];
  switch (query.sort) {
    case 'title': sorted.sort(byTitle); break;
    case 'author': sorted.sort((a, b) => {
      const left = author(a); const right = author(b);
      if (!left !== !right) return left ? -1 : 1;
      return collator.compare(left, right) || byTitle(a, b);
    }); break;
    case 'type': sorted.sort((a, b) => (typeOrder.get(sourceType(a))! - typeOrder.get(sourceType(b))!) || byTitle(a, b)); break;
    case 'manual': sorted.sort((a, b) => a.sortOrder - b.sortOrder); break;
    default: sorted.sort((a, b) => (Date.parse(b.createdAt) || 0) - (Date.parse(a.createdAt) || 0) || b.sortOrder - a.sortOrder);
  }
  return sorted;
}

export function sourceCounts(items: readonly PathwayItem[], isRead: (item: PathwayItem) => boolean): Record<SourceFilter, number> {
  const rows = pathwaySources(items);
  return { all: rows.length, unread: rows.filter(item => !isRead(item)).length, pinned: rows.filter(item => item.pinned).length };
}

/** KEY-754: sources the user marked as read by hand, by pathway item id (settings store, no schema change). */
export const SOURCE_READ_SETTING = 'pathways.sourcesRead.v1';

export function readSourceMarks(raw: unknown): Set<string> {
  return new Set(Array.isArray(raw) ? raw.filter((id): id is string => typeof id === 'string' && id.length > 0 && id.length <= 100).slice(0, 5000) : []);
}

/** KEY-965 (PTH-05): moves a stage up or down using existing pathway_item sort_order; keeps non-step items in their slots. */
export function reorderStageIds(items: readonly PathwayItem[], stageName: string, delta: -1 | 1): string[] | null {
  const ordered = [...items].sort((a, b) => a.sortOrder - b.sortOrder);
  const stageOrder: string[] = [];
  const byStage = new Map<string, PathwayItem[]>();
  for (const item of ordered) {
    if (item.kind !== 'step') continue;
    if (!byStage.has(item.section)) stageOrder.push(item.section);
    byStage.set(item.section, [...(byStage.get(item.section) ?? []), item]);
  }
  const index = stageOrder.indexOf(stageName);
  const target = index + delta;
  if (index < 0 || target < 0 || target >= stageOrder.length) return null;
  const swapped = [...stageOrder];
  [swapped[index], swapped[target]] = [swapped[target]!, swapped[index]!];
  const nextSteps = swapped.flatMap(name => byStage.get(name) ?? []);
  let cursor = 0;
  return ordered.map(item => (item.kind === 'step' ? nextSteps[cursor++]!.id : item.id));
}

/** KEY-965 (PTH-12): matches a pathway by its name (and optional extra text) ignoring Arabic vowel signs and case. */
export function matchesPathwaySearch(entry: Pick<PathwayFocusEntry, 'name'>, query: string, extraText = ''): boolean {
  const needle = normalizeArabicForSearch(query);
  if (!needle) return true;
  if (normalizeArabicForSearch(entry.name).includes(needle)) return true;
  return Boolean(extraText && normalizeArabicForSearch(extraText).includes(needle));
}

const ARABIC_MARK_OR_TATWEEL = /[\u064B-\u065F\u0670\u0640]/u;
const normalizeSearchChar = (ch: string): string => {
  if ('أإآٱ'.includes(ch)) return 'ا';
  if (ch === 'ة') return 'ه';
  if (ch === 'ى') return 'ي';
  return ch.toLowerCase();
};

/** KEY-965 (PTH-12): splits `text` into matched and plain parts, matching Arabic without vowel signs and keeping diacritics intact. */
export function highlightSearchParts(text: string, query: string): { text: string; hit: boolean }[] {
  const needle = normalizeArabicForSearch(query);
  if (!needle || !text) return text ? [{ text, hit: false }] : [];
  let norm = '';
  const starts: number[] = [];
  for (let i = 0; i < text.length; i += 1) {
    const ch = text[i]!;
    if (ARABIC_MARK_OR_TATWEEL.test(ch)) continue;
    if (/\s/u.test(ch)) {
      if (norm.length > 0 && norm[norm.length - 1] !== ' ') {
        norm += ' ';
        starts.push(i);
      }
      continue;
    }
    const mapped = normalizeSearchChar(ch);
    for (let j = 0; j < mapped.length; j += 1) {
      norm += mapped[j]!;
      starts.push(i);
    }
  }
  while (norm.endsWith(' ')) {
    norm = norm.slice(0, -1);
    starts.pop();
  }
  const ranges: [number, number][] = [];
  let from = 0;
  while (from <= norm.length - needle.length) {
    const hit = norm.indexOf(needle, from);
    if (hit < 0) break;
    const origStart = starts[hit]!;
    let origEnd = starts[hit + needle.length - 1]! + 1;
    while (origEnd < text.length && ARABIC_MARK_OR_TATWEEL.test(text[origEnd]!)) origEnd += 1;
    ranges.push([origStart, origEnd]);
    from = hit + needle.length;
  }
  if (!ranges.length) return [{ text, hit: false }];
  const parts: { text: string; hit: boolean }[] = [];
  let pos = 0;
  for (const [start, end] of ranges) {
    if (start > pos) parts.push({ text: text.slice(pos, start), hit: false });
    parts.push({ text: text.slice(start, end), hit: true });
    pos = end;
  }
  if (pos < text.length) parts.push({ text: text.slice(pos), hit: false });
  return parts;
}
