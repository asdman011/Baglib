import { calculateHijriDate } from './athan-calculator';
import { matchesStudyQuery, parseBookTarget, validStudyTarget } from './study-notes';

export type PlannerCalendar = 'gregorian' | 'hijri';
export type PlannerPeriod = 'week' | 'month' | 'year';
export interface PlannerReference { target: string; label: string; scope?: 'surah' }
export function plannerReferenceTarget(reference: PlannerReference): string {
  return reference.scope === 'surah' && reference.target.startsWith('quran:') ? reference.target.replace(/:\d+(?:-\d+)?$/u, ':1') : reference.target;
}
export const DEFAULT_TASK_LIST = 'tasks';
export interface TaskList {
  id: string;
  name: string;
  icon: string | null;
  groupName: string | null;
  sortOrder: number;
  /** KEY-469: a theme id from PLANNER_THEMES, or null for the plain look. */
  theme?: string | null;
  createdAt: string;
  updatedAt: string;
}
export type TaskListInput = Pick<TaskList, 'name' | 'icon' | 'groupName' | 'sortOrder'> & Partial<Pick<TaskList, 'theme'>> & { id?: string; expectedUpdatedAt?: string };

/** KEY-469: list themes, like Microsoft To Do: solid colours and a few picture-like gradients. */
export const PLANNER_THEMES = [
  'blue', 'violet', 'rose', 'red', 'green', 'teal', 'slate', 'sky', 'lavender', 'pink', 'peach', 'mint', 'aqua', 'silver',
  'dawn', 'forest', 'sea', 'desert', 'night',
] as const;
export type PlannerTheme = typeof PLANNER_THEMES[number];

/** KEY-469: one step of a task (To Do's "Add step"). */
export interface TaskStep { id: string; title: string; done: boolean }
export const MAX_TASK_STEPS = 50;

/** KEY-469: one finished timer session on a task. */
export interface StudyTimeLog { id: string; taskId: string | null; startedAt: string; endedAt: string; seconds: number }
export interface TaskRecurrence {
  kind: 'daily' | 'weekdays' | 'weekly' | 'monthly' | 'yearly' | 'custom';
  interval?: number;
  unit?: 'days' | 'weeks' | 'months';
  weekdays?: number[];
  anchorDay?: number;
  anchorMonth?: number;
}
export interface StudyTask {
  id: string;
  title: string;
  description: string;
  status: 'open' | 'completed' | 'cancelled';
  startDate: string | null;
  dueDate: string | null;
  priority: number;
  sortOrder: number;
  references: PlannerReference[];
  listId?: string;
  recurrence?: TaskRecurrence | null;
  reminderAt?: string | null;
  subject?: string;
  /** KEY-469: the star. */
  important?: boolean;
  /** KEY-469: the day (YYYY-MM-DD) it was added to My Day; it appears in My Day only on that day. */
  myDay?: string | null;
  /** KEY-469: ordered steps. */
  steps?: TaskStep[];
  completedAt: string | null;
  createdAt: string;
  updatedAt: string;
}
export type StudyTaskInput = Pick<StudyTask, 'title' | 'description' | 'status' | 'startDate' | 'dueDate' | 'priority' | 'sortOrder' | 'references'> & Partial<Pick<StudyTask, 'listId' | 'recurrence' | 'reminderAt' | 'subject' | 'important' | 'myDay' | 'steps'>> & { id?: string; expectedUpdatedAt?: string };
export interface PlannerAPI {
  list(): Promise<StudyTask[]>;
  lists(): Promise<TaskList[]>;
  saveList(input: TaskListInput): Promise<TaskList>;
  removeList(id: string, expectedUpdatedAt: string): Promise<void>;
  renameGroup(name: string, nextName: string | null): Promise<void>;
  save(input: StudyTaskInput): Promise<StudyTask>;
  remove(id: string, expectedUpdatedAt: string): Promise<void>;
  /** KEY-469: record a finished timer session; returns the task's total seconds. */
  logTime(input: { taskId: string | null; startedAt: string; endedAt: string }): Promise<{ log: StudyTimeLog; totalSeconds: number }>;
  /** KEY-469: total logged seconds per task id. */
  timeTotals(): Promise<Record<string, number>>;
  /** KEY-469: open the keep-on-top planner mini window (or close it). */
  toggleMiniWindow(): Promise<{ open: boolean }>;
}

export function civilDate(date: Date): string {
  return `${date.getFullYear()}-${String(date.getMonth() + 1).padStart(2, '0')}-${String(date.getDate()).padStart(2, '0')}`;
}

export function parseCivilDate(value: string): Date {
  if (!/^\d{4}-\d{2}-\d{2}$/u.test(value)) throw new Error('invalid-request');
  const [year, month, day] = value.split('-').map(Number);
  const date = new Date(year, month - 1, day, 12);
  if (year < 1900 || year > 2200 || civilDate(date) !== value) throw new Error('invalid-request');
  return date;
}

export function addCivilDays(date: Date, days: number): Date {
  const next = new Date(date.getFullYear(), date.getMonth(), date.getDate(), 12);
  next.setDate(next.getDate() + days);
  return next;
}

export function calendarParts(date: Date, calendar: PlannerCalendar, adjustment = 0): { year: number; month: number; day: number } {
  if (calendar === 'hijri') {
    const parts = calculateHijriDate(date, adjustment);
    return { year: parts.year, month: parts.month, day: parts.day };
  }
  return { year: date.getFullYear(), month: date.getMonth() + 1, day: date.getDate() };
}

export function plannerRange(anchor: Date, period: PlannerPeriod, calendar: PlannerCalendar, adjustment = 0): { start: Date; end: Date } {
  let start = addCivilDays(anchor, 0);
  let end = addCivilDays(anchor, 0);
  if (period === 'week') {
    start = addCivilDays(start, -((start.getDay() + 1) % 7));
    return { start, end: addCivilDays(start, 6) };
  }
  const selected = calendarParts(anchor, calendar, adjustment);
  const same = (date: Date) => {
    const candidate = calendarParts(date, calendar, adjustment);
    return candidate.year === selected.year && (period === 'year' || candidate.month === selected.month);
  };
  for (let count = 0; count < 370 && same(addCivilDays(start, -1)); count++) start = addCivilDays(start, -1);
  for (let count = 0; count < 370 && same(addCivilDays(end, 1)); count++) end = addCivilDays(end, 1);
  return { start, end };
}

export function validateTask(input: unknown): StudyTaskInput {
  if (!input || typeof input !== 'object') throw new Error('invalid-request');
  const value = input as Record<string, unknown>;
  if (typeof value.title !== 'string' || !value.title.trim() || value.title.length > 300 || typeof value.description !== 'string' || value.description.length > 20000) throw new Error('invalid-request');
  if (!['open', 'completed', 'cancelled'].includes(String(value.status)) || !Number.isInteger(value.priority) || Number(value.priority) < 0 || Number(value.priority) > 3 || !Number.isSafeInteger(value.sortOrder)) throw new Error('invalid-request');
  for (const field of ['startDate', 'dueDate']) {
    if (value[field] !== null) {
      if (typeof value[field] !== 'string') throw new Error('invalid-request');
      parseCivilDate(value[field] as string);
    }
  }
  if (value.startDate && value.dueDate && String(value.startDate) > String(value.dueDate)) throw new Error('invalid-request');
  if (!Array.isArray(value.references) || value.references.length > 20) throw new Error('invalid-request');
  const references = value.references.map((reference: unknown): PlannerReference => {
    if (!reference || typeof reference !== 'object') throw new Error('invalid-request');
    const item = reference as Record<string, unknown>;
    if (typeof item.target !== 'string' || !validStudyTarget(item.target) || typeof item.label !== 'string' || item.label.length > 300 || (item.scope !== undefined && (item.scope !== 'surah' || !item.target.startsWith('quran:')))) throw new Error('invalid-request');
    return { target: item.target, label: item.label, ...(item.scope === 'surah' ? { scope: 'surah' as const } : {}) };
  });
  if (value.id !== undefined && (typeof value.id !== 'string' || !value.id || value.id.length > 100 || typeof value.expectedUpdatedAt !== 'string')) throw new Error('invalid-request');
  if (value.listId !== undefined && (typeof value.listId !== 'string' || !value.listId || value.listId.length > 100)) throw new Error('invalid-request');
  if (value.subject !== undefined && (typeof value.subject !== 'string' || value.subject.length > 300)) throw new Error('invalid-request');
  if (value.reminderAt !== undefined && value.reminderAt !== null) parseLocalDateTime(value.reminderAt);
  if (value.recurrence !== undefined && value.recurrence !== null) validateRecurrence(value.recurrence);
  if (value.important !== undefined && typeof value.important !== 'boolean') throw new Error('invalid-request');
  if (value.myDay !== undefined && value.myDay !== null) { if (typeof value.myDay !== 'string') throw new Error('invalid-request'); parseCivilDate(value.myDay); }
  let steps: TaskStep[] | undefined;
  if (value.steps !== undefined) {
    if (!Array.isArray(value.steps) || value.steps.length > MAX_TASK_STEPS) throw new Error('invalid-request');
    steps = value.steps.map((raw: unknown): TaskStep => {
      const step = raw as Record<string, unknown>;
      if (!step || typeof step.id !== 'string' || !step.id || step.id.length > 100 || typeof step.title !== 'string' || !step.title.trim() || step.title.length > 300 || typeof step.done !== 'boolean') throw new Error('invalid-request');
      return { id: step.id, title: step.title.trim(), done: step.done };
    });
  }
  return { ...value, title: value.title.trim(), references, ...(steps ? { steps } : {}) } as StudyTaskInput;
}


export function parseLocalDateTime(value: unknown): Date {
  if (typeof value !== 'string' || !/^\d{4}-\d{2}-\d{2}T([01]\d|2[0-3]):[0-5]\d$/u.test(value)) throw new Error('invalid-request');
  parseCivilDate(value.slice(0, 10));
  const date = new Date(value);
  if (!Number.isFinite(date.getTime()) || localDateTime(date) !== value) throw new Error('invalid-request');
  return date;
}

export function localDateTime(date: Date): string {
  return `${civilDate(date)}T${String(date.getHours()).padStart(2, '0')}:${String(date.getMinutes()).padStart(2, '0')}`;
}

export function validateRecurrence(raw: unknown): TaskRecurrence {
  if (!raw || typeof raw !== 'object') throw new Error('invalid-request');
  const value = raw as TaskRecurrence;
  if (!['daily', 'weekdays', 'weekly', 'monthly', 'yearly', 'custom'].includes(value.kind)) throw new Error('invalid-request');
  if (value.kind === 'custom' && (!Number.isInteger(value.interval) || value.interval! < 1 || value.interval! > 365 || !['days', 'weeks', 'months'].includes(value.unit!))) throw new Error('invalid-request');
  if (value.weekdays !== undefined && (!Array.isArray(value.weekdays) || value.weekdays.length > 7 || value.weekdays.some(day => !Number.isInteger(day) || day < 0 || day > 6))) throw new Error('invalid-request');
  if (value.anchorDay !== undefined && (!Number.isInteger(value.anchorDay) || value.anchorDay < 1 || value.anchorDay > 31)) throw new Error('invalid-request');
  if (value.anchorMonth !== undefined && (!Number.isInteger(value.anchorMonth) || value.anchorMonth < 0 || value.anchorMonth > 11)) throw new Error('invalid-request');
  return value;
}

/** Uses civil arithmetic, preserving the intended month day across short months. */
export function nextTaskDate(value: string, raw: TaskRecurrence): string {
  const repeat = validateRecurrence(raw);
  const date = parseCivilDate(value);
  if (repeat.kind === 'monthly' || repeat.kind === 'yearly' || repeat.kind === 'custom' && repeat.unit === 'months') {
    const months = repeat.kind === 'yearly' ? 12 : repeat.kind === 'custom' ? repeat.interval! : 1;
    const next = new Date(date.getFullYear(), date.getMonth() + months, 1, 12);
    if (repeat.kind === 'yearly' && repeat.anchorMonth !== undefined) next.setMonth(repeat.anchorMonth);
    const last = new Date(next.getFullYear(), next.getMonth() + 1, 0, 12).getDate();
    next.setDate(Math.min(repeat.anchorDay ?? date.getDate(), last));
    return civilDate(next);
  }
  const interval = repeat.kind === 'weekly' ? 7 : repeat.kind === 'custom' ? repeat.interval! * (repeat.unit === 'weeks' ? 7 : 1) : 1;
  if (repeat.kind === 'weekdays') {
    let next = addCivilDays(date, 1);
    while (next.getDay() === 0 || next.getDay() === 6) next = addCivilDays(next, 1);
    return civilDate(next);
  }
  if (repeat.kind === 'custom' && repeat.unit === 'weeks' && repeat.weekdays?.length) {
    // Weeks are Monday-based. Chosen days in the current active week precede the next interval week.
    const origin = (date.getDay() + 6) % 7;
    for (let offset = 1; offset <= interval + 7; offset++) {
      const next = addCivilDays(date, offset);
      const weeks = Math.floor((origin + offset) / 7);
      if (weeks % repeat.interval! === 0 && repeat.weekdays.includes(next.getDay())) return civilDate(next);
    }
  }
  return civilDate(addCivilDays(date, interval));
}

export function validateTaskList(raw: unknown): TaskListInput {
  if (!raw || typeof raw !== 'object') throw new Error('invalid-request');
  const value = raw as TaskListInput;
  if (typeof value.name !== 'string' || !value.name.trim() || value.name.length > 100 || !Number.isSafeInteger(value.sortOrder)) throw new Error('invalid-request');
  for (const field of ['icon', 'groupName'] as const) {
    if (value[field] !== null && (typeof value[field] !== 'string' || value[field]!.length > 100)) throw new Error('invalid-request');
  }
  if (value.id !== undefined && (typeof value.id !== 'string' || !value.id || value.id.length > 100 || typeof value.expectedUpdatedAt !== 'string')) throw new Error('invalid-request');
  if (value.theme !== undefined && value.theme !== null && !(PLANNER_THEMES as readonly string[]).includes(value.theme)) throw new Error('invalid-request');
  return { ...value, name: value.name.trim(), groupName: value.groupName?.trim() || null };
}

export function inferTaskSubject(title: string, known: string[]): string {
  return known.find(subject => subject.trim() && matchesStudyQuery(title, subject)) ?? '';
}

export function referenceTaskSubject(target: string, books: { id: string; title: string; categories?: string[] }[], labels: { quran: string; sunnah: string; poetry: string }): string {
  if (target.startsWith('book:')) {
    const book = books.find(item => item.id === parseBookTarget(target)?.id);
    return book?.categories?.[0] || book?.title || '';
  }
  for (const kind of ['quran', 'sunnah', 'poetry'] as const) if (target.startsWith(`${kind}:`)) return labels[kind];
  return '';
}

/** KEY-469: a task shows in My Day when it was added to today's My Day or (when enabled) is due today. */
export function isInMyDay(task: Pick<StudyTask, 'myDay' | 'dueDate'>, today: string, includeDueToday = true): boolean {
  return task.myDay === today || (includeDueToday && task.dueDate === today);
}

/** KEY-480: Planner preferences persisted in app settings under `planner.prefs.v1`. */
export const PLANNER_PREFS_KEY = 'planner.prefs.v1';

export interface PlannerPreferences {
  addNewTasksOnTop: boolean;
  moveStarredToTop: boolean;
  confirmBeforeDeleting: boolean;
  playCompletionSound: boolean;
  recognizeDatesInTitles: boolean;
  removeDatesFromTitles: boolean;
  showDueTodayInMyDay: boolean;
  hideCompletedInSearch: boolean;
}

export const DEFAULT_PLANNER_PREFERENCES: PlannerPreferences = {
  addNewTasksOnTop: true,
  moveStarredToTop: true,
  confirmBeforeDeleting: true,
  playCompletionSound: false,
  recognizeDatesInTitles: true,
  removeDatesFromTitles: false,
  showDueTodayInMyDay: true,
  hideCompletedInSearch: false,
};

export function parsePlannerPreferences(raw: unknown): PlannerPreferences {
  if (!raw || typeof raw !== 'object') return { ...DEFAULT_PLANNER_PREFERENCES };
  const record = raw as Record<string, unknown>;
  return {
    addNewTasksOnTop: typeof record.addNewTasksOnTop === 'boolean' ? record.addNewTasksOnTop : DEFAULT_PLANNER_PREFERENCES.addNewTasksOnTop,
    moveStarredToTop: typeof record.moveStarredToTop === 'boolean' ? record.moveStarredToTop : DEFAULT_PLANNER_PREFERENCES.moveStarredToTop,
    confirmBeforeDeleting: typeof record.confirmBeforeDeleting === 'boolean' ? record.confirmBeforeDeleting : DEFAULT_PLANNER_PREFERENCES.confirmBeforeDeleting,
    playCompletionSound: typeof record.playCompletionSound === 'boolean' ? record.playCompletionSound : DEFAULT_PLANNER_PREFERENCES.playCompletionSound,
    recognizeDatesInTitles: typeof record.recognizeDatesInTitles === 'boolean' ? record.recognizeDatesInTitles : DEFAULT_PLANNER_PREFERENCES.recognizeDatesInTitles,
    removeDatesFromTitles: typeof record.removeDatesFromTitles === 'boolean' ? record.removeDatesFromTitles : DEFAULT_PLANNER_PREFERENCES.removeDatesFromTitles,
    showDueTodayInMyDay: typeof record.showDueTodayInMyDay === 'boolean' ? record.showDueTodayInMyDay : DEFAULT_PLANNER_PREFERENCES.showDueTodayInMyDay,
    hideCompletedInSearch: typeof record.hideCompletedInSearch === 'boolean' ? record.hideCompletedInSearch : DEFAULT_PLANNER_PREFERENCES.hideCompletedInSearch,
  };
}

/**
 * KEY-469 "Clean up incomplete tasks": the due date of a repeating task's current occurrence, when the task was left
 * open past its due date; null when there is nothing to skip.
 */
export function currentOccurrence(task: Pick<StudyTask, 'recurrence' | 'dueDate' | 'status'>, today: string): string | null {
  if (task.status !== 'open' || !task.recurrence || !task.dueDate || task.dueDate >= today) return null;
  let date = task.dueDate;
  for (let step = 0; step < 2000 && date < today; step++) date = nextTaskDate(date, task.recurrence);
  return date >= today ? date : null;
}

export type PlannerSort = 'manual' | 'importance' | 'due' | 'alpha' | 'created';
export type PlannerSortDirection = 'asc' | 'desc';
export type PlannerSortConfig = { by: PlannerSort; dir: PlannerSortDirection };
export const PLANNER_SORTS: readonly PlannerSort[] = ['manual', 'importance', 'due', 'alpha', 'created'];

export function defaultSortDirection(sort: PlannerSort): PlannerSortDirection {
  return sort === 'importance' || sort === 'created' ? 'desc' : 'asc';
}

export function parsePlannerSortConfig(raw: unknown): PlannerSortConfig {
  if (typeof raw === 'string' && (PLANNER_SORTS as readonly string[]).includes(raw)) {
    const by = raw as PlannerSort;
    return { by, dir: defaultSortDirection(by) };
  }
  if (raw && typeof raw === 'object') {
    const record = raw as Record<string, unknown>;
    if (typeof record.by === 'string' && (PLANNER_SORTS as readonly string[]).includes(record.by)) {
      const by = record.by as PlannerSort;
      const dir = record.dir === 'asc' || record.dir === 'desc' ? record.dir : defaultSortDirection(by);
      return { by, dir };
    }
  }
  return { by: 'manual', dir: 'asc' };
}

export function daysBetweenCivilDates(from: string, to: string): number {
  return Math.round((parseCivilDate(to).getTime() - parseCivilDate(from).getTime()) / 86_400_000);
}

/** KEY-469: the list's "Sort by" order; completed tasks always go last. */
export function sortPlannerTasks<T extends Pick<StudyTask, 'sortOrder' | 'createdAt' | 'title' | 'dueDate' | 'important' | 'status'>>(tasks: T[], sort: PlannerSort, locale = 'en', direction: PlannerSortDirection = defaultSortDirection(sort)): T[] {
  const manual = (a: T, b: T) => a.sortOrder - b.sortOrder || b.createdAt.localeCompare(a.createdAt);
  const compare: Record<PlannerSort, (a: T, b: T) => number> = {
    manual,
    importance: (a, b) => Number(!!b.important) - Number(!!a.important),
    due: (a, b) => (a.dueDate ?? '9999').localeCompare(b.dueDate ?? '9999'),
    alpha: (a, b) => a.title.localeCompare(b.title, locale),
    created: (a, b) => b.createdAt.localeCompare(a.createdAt),
  };
  const sign = sort === 'manual' || direction === defaultSortDirection(sort) ? 1 : -1;
  return [...tasks].sort((a, b) => Number(a.status !== 'open') - Number(b.status !== 'open') || compare[sort](a, b) * sign || manual(a, b));
}

type SuggestionTask = Pick<StudyTask, 'id' | 'status' | 'dueDate' | 'myDay' | 'important' | 'createdAt'> & Partial<Pick<StudyTask, 'title' | 'listId' | 'recurrence'>>;

function repeatingSeriesKey(task: SuggestionTask): string | null {
  if (!task.recurrence) return null;
  const r = task.recurrence;
  const weekdays = r.weekdays ? [...r.weekdays].sort((a, b) => a - b) : null;
  return JSON.stringify([
    (task.title ?? '').trim().toLowerCase(),
    task.listId || DEFAULT_TASK_LIST,
    r.kind,
    r.interval ?? null,
    r.unit ?? null,
    weekdays,
  ]);
}

/**
 * KEY-733: Ensure a repeating task series never appears more than once among open suggestions.
 * Keeps only the single earliest open occurrence (smallest dueDate, then earliest createdAt, then id).
 */
export function deduplicateRepeatingTasks<T extends SuggestionTask>(tasks: T[]): T[] {
  const earliestBySeries = new Map<string, T>();
  for (const task of tasks) {
    const key = repeatingSeriesKey(task);
    if (!key) continue;
    const existing = earliestBySeries.get(key);
    if (!existing) {
      earliestBySeries.set(key, task);
    } else {
      const cmp = (task.dueDate ?? '9999-99-99').localeCompare(existing.dueDate ?? '9999-99-99')
        || task.createdAt.localeCompare(existing.createdAt)
        || task.id.localeCompare(existing.id);
      if (cmp < 0) earliestBySeries.set(key, task);
    }
  }
  const keptRepeating = new Set(earliestBySeries.values());
  return tasks.filter(task => !task.recurrence || keptRepeating.has(task));
}

/** KEY-469 My Day suggestions: open tasks not in today's My Day, overdue first, then due soon, then starred. */
export function plannerSuggestions<T extends SuggestionTask>(tasks: T[], today: string, limit = 10): T[] {
  const soon = civilDate(addCivilDays(parseCivilDate(today), 3));
  const rank = (task: T) => task.dueDate && task.dueDate < today ? 0 : task.dueDate && task.dueDate <= soon ? 1 : task.important ? 2 : 3;
  const openNotMyDay = deduplicateRepeatingTasks(
    tasks.filter(task => task.status === 'open' && !isInMyDay(task, today))
  );
  return openNotMyDay
    .filter(task => rank(task) < 3)
    .sort((a, b) => rank(a) - rank(b) || (a.dueDate ?? '').localeCompare(b.dueDate ?? '') || a.createdAt.localeCompare(b.createdAt))
    .slice(0, limit);
}

/** KEY-733: Microsoft To Do style grouped suggestions for the My Day side panel. */
export function plannerSuggestionSections<T extends SuggestionTask>(
  tasks: T[],
  today: string,
  options?: { recentDays?: number; includeDueTodayInMyDay?: boolean },
): { earlier: T[]; later: T[]; recent: T[] } {
  const recentDays = options?.recentDays ?? 7;
  const includeDueToday = options?.includeDueTodayInMyDay ?? true;
  const cutoff = civilDate(addCivilDays(parseCivilDate(today), -recentDays));
  const candidates = deduplicateRepeatingTasks(
    tasks.filter(task => task.status === 'open' && !isInMyDay(task, today, includeDueToday))
  );
  const earlier: T[] = [];
  const later: T[] = [];
  const recent: T[] = [];
  for (const task of candidates) {
    if (task.dueDate && task.dueDate < today) {
      earlier.push(task);
    } else if (task.dueDate && task.dueDate > today) {
      later.push(task);
    } else if (task.createdAt.slice(0, 10) >= cutoff) {
      recent.push(task);
    }
  }
  earlier.sort((a, b) => (b.dueDate ?? '').localeCompare(a.dueDate ?? '') || a.createdAt.localeCompare(b.createdAt));
  later.sort((a, b) => (a.dueDate ?? '').localeCompare(b.dueDate ?? '') || a.createdAt.localeCompare(b.createdAt));
  recent.sort((a, b) => b.createdAt.localeCompare(a.createdAt));
  return { earlier, later, recent };
}
