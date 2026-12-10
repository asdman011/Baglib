import type { AthanSettings, DailyPrayerTimes, MandatoryPrayerName } from './types/athan';

/**
 * KEY-606: quiet times and the prayer-time lock (Settings > Notifications).
 *
 * - A quiet time silences every notification, with no focus exceptions. It may also lock BagLib (for a wird,
 *   sleep or study time the user sets).
 * - The prayer-time lock covers BagLib from the Athan (or a few minutes before) until some minutes after the Iqamah.
 *   The Athan still plays; notifications wait silently.
 * - Everything is off by default. "Bypass now" is allowed by default; the user may turn it off.
 */
export interface QuietTime { id: string; label: string; enabled: boolean; start: string; end: string; lock: boolean }
export interface PrayerLock {
  enabled: boolean;
  /** Minutes before the Athan the lock starts. */
  startBefore: 0 | 5 | 10;
  /** Minutes after the Iqamah the lock ends. */
  afterIqamah: 10 | 15 | 20 | 30;
  prayers: Record<MandatoryPrayerName, boolean>;
}
export interface QuietPreferences { times: QuietTime[]; prayerLock: PrayerLock; allowBypass: boolean }

/** Asks the Athan player (in the main window) to stop the Athan sound, from the lock screen. */
export const ATHAN_STOP_EVENT = 'baglib:athan-stop';
export const LOCK_PRAYERS: readonly MandatoryPrayerName[] = ['fajr', 'dhuhr', 'asr', 'maghrib', 'isha'];
export const LOCK_START_BEFORE = [0, 5, 10] as const;
export const LOCK_AFTER_IQAMAH = [10, 15, 20, 30] as const;
export const QUIET_TIMES_MAX = 12;
const TIME = /^([01]\d|2[0-3]):[0-5]\d$/u;

export function defaultQuietPreferences(): QuietPreferences {
  return {
    times: [],
    prayerLock: { enabled: false, startBefore: 5, afterIqamah: 15, prayers: { fajr: true, dhuhr: true, asr: true, maghrib: true, isha: true } },
    allowBypass: true,
  };
}

const record = (value: unknown): Record<string, unknown> => (value && typeof value === 'object' && !Array.isArray(value) ? value as Record<string, unknown> : {});

/** Reads stored (possibly old or hand-edited) values. The older single quiet window from Prayer times carries over. */
export function normalizeQuietPreferences(raw: unknown, athan?: Pick<AthanSettings, 'notifications'> | null): QuietPreferences {
  const stored = record(raw);
  const base = defaultQuietPreferences();
  if (Array.isArray(stored.times)) {
    base.times = stored.times.map(record).filter(each => TIME.test(String(each.start)) && TIME.test(String(each.end)))
      .slice(0, QUIET_TIMES_MAX)
      .map((each, index) => ({
        id: typeof each.id === 'string' && each.id ? each.id.slice(0, 64) : `quiet-${index}`,
        label: typeof each.label === 'string' ? each.label.slice(0, 80) : '',
        enabled: each.enabled === true, start: String(each.start), end: String(each.end), lock: each.lock === true,
      }));
  } else {
    const old = athan?.notifications?.quietWindow;
    if (old && TIME.test(old.start) && TIME.test(old.end)) base.times = [{ id: 'quiet-hours', label: '', enabled: old.enabled === true, start: old.start, end: old.end, lock: false }];
  }
  const lock = record(stored.prayerLock);
  if (typeof lock.enabled === 'boolean') base.prayerLock.enabled = lock.enabled;
  if ((LOCK_START_BEFORE as readonly number[]).includes(Number(lock.startBefore))) base.prayerLock.startBefore = Number(lock.startBefore) as PrayerLock['startBefore'];
  if ((LOCK_AFTER_IQAMAH as readonly number[]).includes(Number(lock.afterIqamah))) base.prayerLock.afterIqamah = Number(lock.afterIqamah) as PrayerLock['afterIqamah'];
  const prayers = record(lock.prayers);
  for (const prayer of LOCK_PRAYERS) if (typeof prayers[prayer] === 'boolean') base.prayerLock.prayers[prayer] = prayers[prayer] as boolean;
  if (typeof stored.allowBypass === 'boolean') base.allowBypass = stored.allowBypass;
  return base;
}

export const timeMinutes = (time: string): number => { const [hours, minutes] = time.split(':').map(Number); return hours * 60 + minutes; };
const clock = (minutes: number): string => { const day = ((minutes % 1440) + 1440) % 1440; return `${String(Math.floor(day / 60)).padStart(2, '0')}:${String(day % 60).padStart(2, '0')}`; };
/** Whether minute-of-day `now` is inside [start, end), where the span may run past midnight. */
function inside(now: number, start: number, end: number): boolean {
  return [now - 1440, now, now + 1440].some(at => at >= start && at < end);
}

export interface LockInfo {
  /** Same for the whole of one lock, so a bypass lasts until that lock ends. */
  key: string;
  reason: 'prayer' | 'quiet';
  prayer?: MandatoryPrayerName;
  label?: string;
  /** When it ends, HH:mm in the prayer-times clock. */
  until: string;
  minutesLeft: number;
}
export interface QuietState { quiet: QuietTime | null; lock: LockInfo | null }
/** What every BagLib window shows: the active lock (if any), whether it was bypassed, and whether bypass is allowed. */
export interface LockStatus { lock: LockInfo | null; bypassed: boolean; allowBypass: boolean }

/**
 * What is active at `minutes` (minute of the day in the prayer-times clock) on `date`.
 * `times` is null when prayer times are unavailable or the Athan add-on is off: then there is no prayer lock.
 */
export function quietState(date: string, minutes: number, prefs: QuietPreferences, times: DailyPrayerTimes | null): QuietState {
  let quiet: QuietTime | null = null;
  let quietLock: LockInfo | null = null;
  for (const each of prefs.times) {
    if (!each.enabled) continue;
    const start = timeMinutes(each.start);
    let end = timeMinutes(each.end);
    if (end === start) continue;
    if (end < start) end += 1440;
    if (!inside(minutes, start, end)) continue;
    quiet ??= each;
    if (each.lock && !quietLock) {
      const left = ((end - minutes) % 1440 + 1440) % 1440;
      quietLock = { key: `quiet:${each.id}:${date}:${each.start}`, reason: 'quiet', label: each.label, until: each.end, minutesLeft: left };
    }
  }
  let prayerLock: LockInfo | null = null;
  if (times && prefs.prayerLock.enabled) {
    for (const prayer of LOCK_PRAYERS) {
      if (!prefs.prayerLock.prayers[prayer] || !TIME.test(times[prayer])) continue;
      const athan = timeMinutes(times[prayer]);
      const start = athan - prefs.prayerLock.startBefore;
      const iqamah = TIME.test(times.iqamah?.[prayer] ?? '') ? timeMinutes(times.iqamah[prayer]) : athan + 15;
      let end = iqamah + prefs.prayerLock.afterIqamah;
      while (end <= start) end += 1440;
      if (!inside(minutes, start, end)) continue;
      const left = [minutes - 1440, minutes, minutes + 1440].map(at => end - at).find(value => value > 0 && value <= end - start) ?? 0;
      prayerLock = { key: `prayer:${prayer}:${times.date}`, reason: 'prayer', prayer, until: clock(end), minutesLeft: left };
      break;
    }
  }
  return { quiet, lock: prayerLock ?? quietLock };
}
