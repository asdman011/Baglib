import { calculateHijriDate } from './athan-calculator';

/**
 * KEY-466: Hijri holidays and special days shown on the dashboard calendar.
 *
 * Computed offline from the same Umm al-Qura calculation (and the user's Hijri day adjustment) the calendar already
 * shows, so the marks always agree with the Hijri numbers on screen and work without a connection. The aladhan.com
 * Islamic calendar API was evaluated and not used: it offers the same fixed-date list from its own calculation, which
 * would ignore the user's adjustment and need the network.
 *
 * Only days with a clear basis in the Sunnah are listed. Days whose observance is disputed among scholars (the
 * Mawlid, the night of mid-Sha'ban, the Isra' and Mi'raj date) are deliberately left out.
 */
export type HijriSpecialKind = 'eid' | 'fast' | 'season';
export type HijriSpecialId =
  | 'new-year' | 'tasua' | 'ashura' | 'ramadan-start' | 'last-ten' | 'eid-fitr'
  | 'dhulhijjah-ten' | 'arafah' | 'eid-adha' | 'tashreeq' | 'white-days';

export interface HijriSpecialDay { id: HijriSpecialId; kind: HijriSpecialKind }

/** The special days that fall on a Hijri month (1–12) and day (1–30). */
export function specialDaysForHijri(month: number, day: number): HijriSpecialDay[] {
  const days: HijriSpecialDay[] = [];
  const add = (id: HijriSpecialId, kind: HijriSpecialKind) => days.push({ id, kind });
  if (month === 1 && day === 1) add('new-year', 'season');
  if (month === 1 && day === 9) add('tasua', 'fast');
  if (month === 1 && day === 10) add('ashura', 'fast');
  if (month === 9 && day === 1) add('ramadan-start', 'season');
  if (month === 9 && day === 21) add('last-ten', 'season');
  if (month === 10 && day === 1) add('eid-fitr', 'eid');
  if (month === 12 && day === 1) add('dhulhijjah-ten', 'season');
  if (month === 12 && day === 9) add('arafah', 'fast');
  if (month === 12 && day === 10) add('eid-adha', 'eid');
  if (month === 12 && day >= 11 && day <= 13) add('tashreeq', 'eid');
  // The white days (13th–15th): not in Ramadan (already fasting) and not on the days of Tashreeq, when fasting is forbidden.
  if (day >= 13 && day <= 15 && month !== 9 && !(month === 12 && day === 13)) add('white-days', 'fast');
  return days;
}

/** The special days on a Gregorian date, using the user's Hijri day adjustment. */
export function specialDaysOn(date: Date, adjustmentDays = 0): HijriSpecialDay[] {
  const hijri = calculateHijriDate(date, adjustmentDays);
  return specialDaysForHijri(hijri.month, hijri.day);
}
