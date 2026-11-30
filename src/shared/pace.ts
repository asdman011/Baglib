/**
 * Pace (KEY-528): a book, a pathway or a course with an end date, and whether what is done keeps up with the time gone.
 * Goals are kept in one setting; what is done is read each time from where it is already kept.
 */
export const PACE_SETTING = 'study.pace.v1';
export const PACE_KINDS = ['book', 'pathway', 'course'] as const;
export type PaceKind = typeof PACE_KINDS[number];
export const MAX_PACE_GOALS = 50;

export interface PaceGoal { id: string; kind: PaceKind; target: string; title: string; start: string; end: string; startDone: number }
export type PaceUnit = 'pages' | 'steps' | 'items' | 'percent';
export interface PaceAmount { done: number; total: number; unit: PaceUnit }
export type PaceState = 'finished' | 'waiting' | 'ahead' | 'on-track' | 'behind' | 'overdue';
export interface PaceResult {
  state: PaceState;
  /** How much should be done by tonight, and how far from it, in units (under zero is behind). */
  expected: number; difference: number;
  left: number; daysLeft: number;
  /** What each day left asks for; 0 when finished. */
  perDay: number;
  /** The day it ends at the speed so far; null while nothing has been done. */
  forecast: string | null;
}

const DAY = 86_400_000;
export const isDay = (value: unknown): value is string => typeof value === 'string' && /^\d{4}-\d{2}-\d{2}$/u.test(value) && value >= '2000-01-01' && value <= '2200-12-31' && new Date(value + 'T00:00:00Z').toJSON()?.slice(0, 10) === value;
const dayNumber = (value: string) => Date.parse(value + 'T00:00:00Z') / DAY;
const dayOf = (number: number) => new Date(number * DAY).toISOString().slice(0, 10);

export function readPaceGoals(value: unknown): PaceGoal[] {
  if (!Array.isArray(value)) return [];
  const seen = new Set<string>();
  return value.filter((goal): goal is PaceGoal => {
    if (!goal || typeof goal !== 'object') return false;
    const { id, kind, target, title, start, end, startDone } = goal as Record<string, unknown>;
    const ok = typeof id === 'string' && Boolean(id) && PACE_KINDS.includes(kind as PaceKind) && typeof target === 'string' && Boolean(target) && typeof title === 'string'
      && isDay(start) && isDay(end) && end >= start && typeof startDone === 'number' && Number.isFinite(startDone) && startDone >= 0 && !seen.has(`${kind}:${target}`);
    if (ok) seen.add(`${kind}:${target}`);
    return ok;
  }).slice(0, MAX_PACE_GOALS);
}

/** A goal for the same thing takes the place of the one before. */
export function addPaceGoal(goals: PaceGoal[], goal: PaceGoal): PaceGoal[] {
  return [...goals.filter(item => item.kind !== goal.kind || item.target !== goal.target), goal].slice(-MAX_PACE_GOALS);
}

/** On track is within one day's share of the plan, so a page read in the evening does not make the morning "behind". */
export function pace(goal: Pick<PaceGoal, 'start' | 'end' | 'startDone'>, amount: PaceAmount, today: string): PaceResult {
  const start = dayNumber(goal.start), end = dayNumber(goal.end), now = dayNumber(today);
  const total = Math.max(0, amount.total), done = Math.min(total, Math.max(0, amount.done));
  const from = Math.min(total, goal.startDone);
  const days = end - start + 1, share = (total - from) / days;
  const elapsed = Math.min(days, Math.max(0, now - start + 1));
  const expected = from + share * elapsed;
  const left = total - done, daysLeft = Math.max(0, end - now + 1);
  const difference = done - expected;
  const gained = done - from;
  const speed = elapsed > 0 && gained > 0 ? gained / elapsed : 0;
  const forecast = left <= 0 ? null : speed > 0 ? dayOf(Math.min(dayNumber('2200-12-31'), Math.max(now, start) + Math.ceil(left / speed))) : null;
  const perDay = left <= 0 ? 0 : left / Math.max(1, Math.min(daysLeft, days));
  let state: PaceState;
  if (total > 0 && left <= 0) state = 'finished';
  else if (now > end) state = 'overdue';
  else if (now < start) state = 'waiting';
  else if (difference < -share - 1e-9) state = 'behind';
  else if (difference > share + 1e-9) state = 'ahead';
  else state = 'on-track';
  return { state, expected, difference, left, daysLeft, perDay, forecast };
}
