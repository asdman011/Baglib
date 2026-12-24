import { JUZ_STARTS } from './quran-divisions';

/** What is recited, how often, and where it is now. The player only plays; these rules say what comes next. */
export interface ReciteAyah { surah: number; ayah: number }
export type ReciteKind = 'ayah' | 'surah' | 'juz' | 'range';
export type ReciteEach = 'ayah' | 'range';
export interface RecitePlan {
  kind: ReciteKind; from: ReciteAyah; to: ReciteAyah;
  /** What is repeated: each ayah before going on, or the whole range from its start. */
  each: ReciteEach;
  /** How many times; 0 is without end. */
  times: number;
}
export interface RecitePlace extends ReciteAyah { /** Which time this is, from 1. */ round: number }
type Counts = readonly { number: number; count: number }[];

export const RECITE_TIMES = [1, 2, 3, 0] as const;
export const compareAyahs = (a: ReciteAyah, b: ReciteAyah) => a.surah - b.surah || a.ayah - b.ayah;
const countOf = (counts: Counts, surah: number) => counts.find(item => item.number === surah)?.count ?? 0;

/** The ayah after or before, across surahs; null at the ends of the Quran. */
export function stepAyah(at: ReciteAyah, by: 1 | -1, counts: Counts): ReciteAyah | null {
  const next = at.ayah + by;
  if (next >= 1 && next <= countOf(counts, at.surah)) return { surah: at.surah, ayah: next };
  const surah = at.surah + by, count = countOf(counts, surah);
  return count ? { surah, ayah: by === 1 ? 1 : count } : null;
}

export function juzOf(at: ReciteAyah): number {
  let juz = 1;
  JUZ_STARTS.forEach((start, index) => { const [surah, ayah] = start.split(':').map(Number); if (compareAyahs({ surah, ayah }, at) <= 0) juz = index + 1; });
  return juz;
}

/** The first and last ayah of what was chosen, around the ayah the reader is on. */
export function reciteRange(kind: Exclude<ReciteKind, 'range'>, at: ReciteAyah, counts: Counts): { from: ReciteAyah; to: ReciteAyah } {
  if (kind === 'ayah') return { from: at, to: at };
  if (kind === 'surah') return { from: { surah: at.surah, ayah: 1 }, to: { surah: at.surah, ayah: countOf(counts, at.surah) || at.ayah } };
  const juz = juzOf(at), [surah, ayah] = JUZ_STARTS[juz - 1].split(':').map(Number);
  const next = JUZ_STARTS[juz]?.split(':').map(Number);
  const last = next ? stepAyah({ surah: next[0], ayah: next[1] }, -1, counts) : { surah: 114, ayah: countOf(counts, 114) || 6 };
  return { from: { surah, ayah }, to: last ?? at };
}

/** A range chosen the wrong way round is read in the order of the Quran, and never past the end of a surah. */
export function orderedRange(from: ReciteAyah, to: ReciteAyah, counts: Counts): { from: ReciteAyah; to: ReciteAyah } {
  const inside = (at: ReciteAyah) => ({ surah: at.surah, ayah: Math.max(1, Math.min(at.ayah, countOf(counts, at.surah) || at.ayah)) });
  const [first, last] = [inside(from), inside(to)].sort(compareAyahs);
  return { from: first, to: last };
}

export const inPlan = (plan: Pick<RecitePlan, 'from' | 'to'>, at: ReciteAyah) => compareAyahs(plan.from, at) <= 0 && compareAyahs(at, plan.to) <= 0;

/** What is played when an ayah has ended; null when everything chosen has been recited. */
export function nextRecited(plan: RecitePlan, at: RecitePlace, counts: Counts): RecitePlace | null {
  const again = plan.times === 0 || at.round < plan.times;
  if (plan.each === 'ayah' && again) return { surah: at.surah, ayah: at.ayah, round: at.round + 1 };
  const next = compareAyahs(at, plan.to) < 0 ? stepAyah(at, 1, counts) : null;
  if (next && inPlan(plan, next)) return { ...next, round: plan.each === 'ayah' ? 1 : at.round };
  return plan.each === 'range' && again ? { ...plan.from, round: at.round + 1 } : null;
}

/** Moving by hand: inside a chosen from-and-to it stays inside; otherwise what is recited moves along. */
export function moveRecited(plan: RecitePlan, at: RecitePlace, by: 1 | -1, counts: Counts): { plan: RecitePlan; at: RecitePlace } | null {
  const next = stepAyah(at, by, counts);
  if (!next) return null;
  if (inPlan(plan, next)) return { plan, at: { ...next, round: plan.each === 'ayah' ? 1 : at.round } };
  if (plan.kind === 'range') return null;
  return { plan: { ...plan, ...reciteRange(plan.kind, next, counts) }, at: { ...next, round: 1 } };
}

export const QURAN_RECITE_SETTING = 'quran.recite.v1';
/** What is remembered between visits: how it was repeated and how fast, never where. */
export interface ReciteHabits { kind: Exclude<ReciteKind, 'range'>; each: ReciteEach; times: number; speed: number; gap: number }
export const RECITE_SPEEDS = [0.75, 1, 1.25, 1.5] as const;
export const RECITE_GAPS = [0, 1, 2, 3, 5] as const;
export function parseReciteHabits(value: unknown): ReciteHabits {
  const saved = value && typeof value === 'object' ? value as Partial<ReciteHabits> : {};
  const one = <Value>(all: readonly Value[], chosen: unknown, other: Value) => all.includes(chosen as Value) ? chosen as Value : other;
  return { kind: one(['ayah', 'surah', 'juz'] as const, saved.kind, 'surah'), each: one(['ayah', 'range'] as const, saved.each, 'ayah'), times: one<number>(RECITE_TIMES, saved.times, 1), speed: one<number>(RECITE_SPEEDS, saved.speed, 1), gap: one<number>(RECITE_GAPS, saved.gap, 0) };
}
