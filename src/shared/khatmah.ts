import type { KhatmahBinding, KhatmahConfig, KhatmahPlan, KhatmahStats, WirdPrayer, WirdSettings } from './types/khatmah';

export const WIRD_PRAYERS: readonly WirdPrayer[] = ['fajr', 'dhuhr', 'asr', 'maghrib', 'isha'];

export function localDate(now = new Date()): string {
  return `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, '0')}-${String(now.getDate()).padStart(2, '0')}`;
}

export function dateDay(value: string): number {
  if (typeof value !== 'string' || !/^\d{4}-\d{2}-\d{2}$/.test(value)) throw new Error('invalid-resource');
  const date = new Date(`${value}T12:00:00Z`);
  if (!Number.isFinite(date.getTime()) || date.toISOString().slice(0, 10) !== value || value < '2000-01-01' || value > '2200-12-31') throw new Error('invalid-resource');
  return Math.floor(date.getTime() / 86_400_000);
}

export function addDays(value: string, days: number): string {
  return new Date((dateDay(value) + days) * 86_400_000).toISOString().slice(0, 10);
}

const integer = (value: number, min: number, max: number) => Number.isInteger(value) && value >= min && value <= max;

export function khatmahTargetDate(config: KhatmahConfig): string {
  const start = dateDay(config.startDate);
  let days = config.durationDays;
  if (config.mode === 'date') days = dateDay(config.targetDate) - start + 1;
  if (config.mode === 'pages') days = Math.ceil(604 / (config.pagesPerSession * config.sessionsPerDay));
  if (config.mode === 'juz') days = Math.ceil(30 / config.juzPerDay);
  if (!integer(days, 1, 3660)) throw new Error('invalid-resource');
  const target = addDays(config.startDate, days - 1);
  dateDay(target);
  return target;
}

export function validateKhatmah(config: KhatmahConfig, binding: KhatmahBinding): KhatmahConfig {
  if (!config || !binding || typeof binding.script !== 'string' || !binding.script || typeof binding.layout !== 'string' || !binding.layout || !['hafs', 'warsh'].includes(binding.profile) || typeof binding.adapted !== 'boolean' || !Array.isArray(binding.juzPages) || typeof config.title !== 'string' || !config.title.trim() || config.title.length > 80 || config.script !== binding.script || config.layout !== binding.layout || binding.totalPages !== 604 || !['duration', 'date', 'pages', 'juz'].includes(config.mode) || typeof config.automatic !== 'boolean') throw new Error('invalid-resource');
  dateDay(config.startDate);
  if (!integer(config.durationDays, 1, 3660) || !integer(config.pagesPerSession, 1, 604) || !integer(config.sessionsPerDay, 1, 24) || !integer(config.juzPerDay, 1, 30)) throw new Error('invalid-resource');
  if (!config.reminder || typeof config.reminder.enabled !== 'boolean' || !/^([01]\d|2[0-3]):[0-5]\d$/.test(config.reminder.time) || !['ar', 'en'].includes(config.reminder.language)) throw new Error('invalid-resource');
  if (config.reminder.prayer !== undefined && !WIRD_PRAYERS.includes(config.reminder.prayer)) throw new Error('invalid-resource');
  if (config.daily && (config.mode !== 'duration' || !integer(config.goal ?? 0, 1, 3660) || !integer(config.startPage ?? 1, 1, 604))) throw new Error('invalid-resource');
  if (config.mode === 'juz') {
    if (binding.profile !== 'hafs' || binding.adapted || binding.juzPages.length !== 30 || binding.juzEndPages?.length !== 30 || binding.juzPages[0] !== 1 || binding.juzEndPages[29] !== 604 || binding.juzPages.some((page, index) => !integer(page, 1, 604) || (index > 0 && page <= binding.juzPages[index - 1])) || binding.juzEndPages.some((page, index) => !integer(page, binding.juzPages[index], 604) || (index > 0 && page <= binding.juzEndPages[index - 1]))) throw new Error('unsupported-format');
  }
  const targetDate = khatmahTargetDate(config);
  const days = dateDay(targetDate) - dateDay(config.startDate) + 1;
  return { title: config.title.trim(), script: config.script, layout: config.layout, startDate: config.startDate, mode: config.mode, durationDays: days, targetDate, pagesPerSession: config.pagesPerSession, sessionsPerDay: config.sessionsPerDay, juzPerDay: config.juzPerDay, automatic: config.automatic,
    reminder: { enabled: config.reminder.enabled, time: config.reminder.time, language: config.reminder.language, ...(config.reminder.prayer ? { prayer: config.reminder.prayer } : {}), ...(config.reminder.each ? { each: true } : {}) },
    ...(config.daily ? { daily: true, goal: config.goal, startPage: config.startPage ?? 1, prayers: config.prayers === true } : {}) };
}

/**
 * The daily wird's share of today. What is left is spread over the days left, so a missed day only makes the next ones a
 * little longer. The share ends where a manzil (7 days), a juz (30) or a hizb (60) ends while the reader is on time, and
 * otherwise at the nearest quarter of a hizb.
 */
export function wirdShare(plan: KhatmahPlan, today: string): number[] {
  const before = new Set(plan.reads.filter(read => read.date < today).map(read => read.page));
  const open = Array.from({ length: 604 }, (_, index) => index + 1).filter(page => page >= (plan.startPage ?? 1) && !before.has(page));
  if (!open.length) return [];
  const days = Math.max(1, dateDay(plan.targetDate) - dateDay(today) + 1);
  if (days === 1) return open;
  const quota = Math.ceil(open.length / days);
  let last = open[quota - 1];
  const { rubEndPages: quarters, manzilEndPages: manzils } = plan.binding;
  if (quarters?.length === 240) {
    const every = (count: number) => quarters.filter((_, index) => index % count === count - 1);
    const parts = (plan.goal === 7 ? manzils : plan.goal === 30 ? every(8) : plan.goal === 60 ? every(4) : undefined)?.filter(end => end >= open[0]);
    if (parts?.length === days) last = parts[0];
    else {
      const near = quarters.filter(end => end >= open[0]).reduce((best, end) => Math.abs(end - last) < Math.abs(best - last) ? end : best, 604);
      if (Math.abs(near - last) <= Math.max(2, quota / 4)) last = near;
    }
  }
  return open.filter(page => page <= last);
}

/** The wird's settings as a plan's configuration, counted from today. */
export function wirdConfig(settings: WirdSettings, base: { script: string; layout: string; title: string }, today: string): KhatmahConfig {
  return { title: base.title, script: base.script, layout: base.layout, startDate: today, mode: 'duration', durationDays: settings.goal, targetDate: addDays(today, settings.goal - 1), pagesPerSession: 2, sessionsPerDay: 5, juzPerDay: 1,
    automatic: true, daily: true, goal: settings.goal, startPage: settings.startPage ?? 1, prayers: settings.prayers, reminder: settings.reminder };
}

export function khatmahStats(plan: KhatmahPlan, today = localDate()): KhatmahStats {
  const day = dateDay(today);
  const start = dateDay(plan.startDate);
  const target = dateDay(plan.targetDate);
  const base = plan.daily ? (plan.startPage ?? 1) - 1 : 0;
  const completed = new Set([...Array.from({ length: base }, (_, index) => index + 1), ...plan.reads.map(read => read.page)]);
  const unread = Array.from({ length: 604 }, (_, index) => index + 1).filter(page => !completed.has(page));
  const readToday = plan.reads.filter(read => read.date === today).length;
  const future = day < start;
  const elapsed = Math.max(1, day - start + 1);
  const daysRemaining = Math.max(0, target - day + 1);
  let quota = Math.max(0, Math.ceil((unread.length + readToday) / Math.max(1, daysRemaining)) - readToday);
  if (plan.mode === 'pages') quota = Math.max(0, plan.pagesPerSession * plan.sessionsPerDay - readToday);
  if (plan.mode === 'juz' && unread.length) {
    const firstToday = Math.min(unread[0], ...plan.reads.filter(read => read.date === today).map(read => read.page));
    const currentJuz = Math.max(0, plan.binding.juzEndPages.findIndex(page => page >= firstToday));
    const end = plan.binding.juzEndPages[Math.min(29, currentJuz + plan.juzPerDay - 1)];
    quota = unread.filter(page => page <= end).length;
  }
  const share = plan.daily && !future && !plan.paused ? wirdShare(plan, today) : null;
  const todayPages = share ? share.filter(page => !completed.has(page)) : future || plan.paused ? [] : unread.slice(0, quota);
  const todayShare = share ?? [...plan.reads.filter(read => read.date === today).map(read => read.page), ...todayPages].sort((a, b) => a - b);
  const dates = new Set(plan.reads.map(read => read.date));
  let cursor = dates.has(today) ? today : addDays(today, -1);
  let streak = 0;
  while (dates.has(cursor)) { streak++; cursor = addDays(cursor, -1); }
  const plannedPace = plan.mode === 'pages' ? plan.pagesPerSession * plan.sessionsPerDay : (604 - base) / plan.durationDays;
  const pace = plan.reads.length ? plan.reads.length / elapsed : plannedPace;
  const forecastDate = unread.length ? addDays(future ? plan.startDate : today, Math.max(0, Math.ceil(unread.length / pace) - 1)) : [...plan.reads].sort((first, second) => second.date.localeCompare(first.date))[0]?.date || today;
  const expectedYesterday = Math.min(604, base + Math.max(0, day - start) * ((604 - base) / plan.durationDays));
  const expectedTonight = Math.min(604, base + Math.max(0, day - start + 1) * ((604 - base) / plan.durationDays));
  return { completed: completed.size, percent: completed.size / 604 * 100, streak, todayPages, todayShare, readToday, targetDate: plan.targetDate, forecastDate, schedule: completed.size > Math.ceil(expectedTonight) ? 'ahead' : completed.size < Math.floor(expectedYesterday) ? 'behind' : 'on-track', daysRemaining, future };
}

export function khatmahReadingDwell(mark: () => void, schedule: (callback: () => void, milliseconds: number) => ReturnType<typeof setTimeout> = setTimeout, cancel: (timer: ReturnType<typeof setTimeout>) => void = clearTimeout) {
  let timer: ReturnType<typeof setTimeout> | undefined;
  let active = false;
  let disposed = false;
  let marked = false;
  return {
    update(next: boolean) {
      if (disposed || marked || next === active) return;
      active = next;
      if (timer !== undefined) cancel(timer);
      timer = undefined;
      if (active) timer = schedule(() => { timer = undefined; marked = true; mark(); }, 20_000);
    },
    dispose() { disposed = true; if (timer !== undefined) cancel(timer); timer = undefined; },
  };
}

export function pageRanges(pages: number[]): string {
  const ranges: string[] = [];
  for (let index = 0; index < pages.length; index++) {
    const start = pages[index];
    let end = start;
    while (pages[index + 1] === end + 1) { index++; end = pages[index]; }
    ranges.push(start === end ? String(start) : `${start}–${end}`);
  }
  return ranges.join(', ');
}

/** Asks the wird's button in the Quran to show a ring for a moment. */
export const WIRD_RING_EVENT = 'baglib:wird-ring';
