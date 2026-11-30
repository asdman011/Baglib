import { addCivilDays, civilDate, parseCivilDate } from './study-planner';

/**
 * A text memorised over days (KEY-532): a portion a day, learnt line by line and in growing groups, said whole on the next
 * day and on the third, then further and further apart. A portion that was not firm goes back to the next day.
 * Kept in one setting; only the place of a text is kept, never the text.
 */
export const MEMORISE_PLANS_SETTING = 'study.memorise.v1';
export const MAX_PLANS = 100;
export const MAX_PORTION = 20;
/** Days from a session to the next one. */
export const MEMORISE_GAPS = [1, 1, 7, 21, 60] as const;
/** More words looked at than this part of them is not firm. */
export const FIRM_SHARE = 0.1;

export type MemoriseSource = { kind: 'quran'; surah: number } | { kind: 'poem'; id: number } | { kind: 'hadith'; target: string };
export interface MemoriseResult { day: string; stage: number; seen: number; words: number }
/** `stage` counts the firm sessions: 0 is not learnt yet. `weak` are lines looked at last time. */
export interface MemorisePortion { from: number; to: number; stage: number; due: string | null; weak: number[]; log: MemoriseResult[] }
export interface MemorisePlan { id: string; source: MemoriseSource; title: string; created: string; portions: MemorisePortion[] }

export const sourceKey = (source: MemoriseSource): string => source.kind === 'quran' ? 'quran:' + source.surah : source.kind === 'poem' ? 'poem:' + source.id : 'hadith:' + source.target;

export function newPlan(id: string, source: MemoriseSource, title: string, from: number, to: number, size: number, today: string): MemorisePlan {
  const portions: MemorisePortion[] = [];
  for (let at = from; at <= to; at += size) portions.push({ from: at, to: Math.min(to, at + size - 1), stage: 0, due: null, weak: [], log: [] });
  return { id, source, title, created: today, portions };
}

const isDay = (value: unknown): value is string => {
  if (typeof value !== 'string') return false;
  try { return civilDate(parseCivilDate(value)) === value; } catch { return false; }
};
const count = (value: unknown, max: number): value is number => Number.isInteger(value) && (value as number) >= 0 && (value as number) <= max;
function readSource(value: unknown): MemoriseSource | null {
  const raw = value as Partial<Record<string, unknown>> | null;
  if (raw?.kind === 'quran' && count(raw.surah, 114) && raw.surah > 0) return { kind: 'quran', surah: raw.surah };
  if (raw?.kind === 'poem' && count(raw.id, 1e9) && raw.id > 0) return { kind: 'poem', id: raw.id };
  if (raw?.kind === 'hadith' && typeof raw.target === 'string' && /^sunnah:[^\s[\]|]{3,300}$/u.test(raw.target)) return { kind: 'hadith', target: raw.target };
  return null;
}

export function readPlans(value: unknown): MemorisePlan[] {
  if (!Array.isArray(value)) return [];
  const seen = new Set<string>();
  const plans: MemorisePlan[] = [];
  for (const raw of value as Partial<MemorisePlan>[]) {
    const source = readSource(raw?.source);
    if (!source || typeof raw.id !== 'string' || !/^[\w-]{1,80}$/u.test(raw.id) || seen.has(raw.id) || typeof raw.title !== 'string' || !isDay(raw.created) || !Array.isArray(raw.portions)) continue;
    const portions = raw.portions.flatMap((part): MemorisePortion[] => {
      if (!part || !count(part.from, 100_000) || !count(part.to, 100_000) || part.from < 1 || part.to < part.from || part.to - part.from >= MAX_PORTION || !count(part.stage, 1000)) return [];
      const log = (Array.isArray(part.log) ? part.log : []).filter(item => item && isDay(item.day) && count(item.stage, 1000) && count(item.seen, 100_000) && count(item.words, 100_000)).slice(-50);
      return [{ from: part.from, to: part.to, stage: part.stage, due: part.stage === 0 ? null : isDay(part.due) ? part.due : raw.created as string, weak: (Array.isArray(part.weak) ? part.weak : []).filter(line => count(line, 100_000)).slice(0, MAX_PORTION), log }];
    });
    if (!portions.length) continue;
    seen.add(raw.id);
    plans.push({ id: raw.id, source, title: raw.title.slice(0, 300), created: raw.created, portions });
    if (plans.length === MAX_PLANS) break;
  }
  return plans;
}

export const isFirm = (result: Pick<MemoriseResult, 'seen' | 'words'>): boolean => result.seen <= result.words * FIRM_SHARE;

/** What a session does to its portion. Learning always leads to the next day. */
export function afterSession(portion: MemorisePortion, result: { seen: number; words: number; weak: number[] }, today: string): MemorisePortion {
  const firm = isFirm(result);
  const stage = portion.stage === 0 ? 1 : firm ? portion.stage + 1 : 1;
  const gap = MEMORISE_GAPS[Math.min(stage, MEMORISE_GAPS.length) - 1];
  return { ...portion, stage, due: civilDate(addCivilDays(parseCivilDate(today), gap)), weak: result.weak, log: [...portion.log, { day: today, stage: portion.stage, seen: result.seen, words: result.words }].slice(-50) };
}

export interface MemoriseTask { plan: MemorisePlan; index: number; portion: MemorisePortion; kind: 'learn' | 'again' | 'review'; due: string }
/** What a plan asks for today: what is due first, oldest first; then one new portion, if none was begun today. */
export function planTasks(plan: MemorisePlan, today: string): MemoriseTask[] {
  const tasks: MemoriseTask[] = plan.portions.flatMap((portion, index): MemoriseTask[] => portion.stage > 0 && portion.due !== null && portion.due <= today
    ? [{ plan, index, portion, kind: portion.stage <= 2 ? 'again' : 'review', due: portion.due }] : []).sort((a, b) => a.due.localeCompare(b.due) || a.index - b.index);
  const next = plan.portions.findIndex(portion => portion.stage === 0);
  const begunToday = plan.portions.some(portion => portion.log.some(item => item.stage === 0 && item.day === today));
  if (next >= 0 && !begunToday) tasks.push({ plan, index: next, portion: plan.portions[next], kind: 'learn', due: today });
  return tasks;
}
export const planLearnt = (plan: MemorisePlan): number => plan.portions.filter(portion => portion.stage > 0).length;
export function nextDue(plan: MemorisePlan): string | null {
  return plan.portions.map(portion => portion.due).filter((due): due is string => due !== null).sort()[0] ?? null;
}

/** One step of a session: which lines are said from memory. */
export interface MemoriseStep { kind: 'read' | 'line' | 'group' | 'half' | 'letters' | 'whole' | 'weak'; from: number; to: number }
const MAX_GROUP = 6;
/** Lines are counted from 0 within the portion. A portion of one line is covered little by little instead. */
export function learnSteps(lines: number): MemoriseStep[] {
  const steps: MemoriseStep[] = [{ kind: 'read', from: 0, to: lines - 1 }];
  if (lines === 1) return [...steps, { kind: 'half', from: 0, to: 0 }, { kind: 'letters', from: 0, to: 0 }, { kind: 'whole', from: 0, to: 0 }];
  for (let size = 1; size <= Math.min(MAX_GROUP, lines - 1); size++) {
    for (let at = 0; at < lines; at += size) {
      const from = Math.max(0, Math.min(at, lines - size));
      steps.push({ kind: size === 1 ? 'line' : 'group', from, to: from + size - 1 });
    }
  }
  return [...steps, { kind: 'whole', from: 0, to: lines - 1 }];
}
/** The lines that were weak are said alone, then the whole. */
export function reviewSteps(lines: number, weak: readonly number[]): MemoriseStep[] {
  return [{ kind: 'whole', from: 0, to: lines - 1 }, ...weakSteps(lines, weak)];
}
export function weakSteps(lines: number, weak: readonly number[]): MemoriseStep[] {
  const chosen = [...new Set(weak)].filter(line => line >= 0 && line < lines).sort((a, b) => a - b);
  return chosen.length ? [...chosen.map((line): MemoriseStep => ({ kind: 'weak', from: line, to: line })), { kind: 'whole', from: 0, to: lines - 1 }] : [];
}
