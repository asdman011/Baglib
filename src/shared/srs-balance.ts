/**
 * Spreading due dates and easy days (KEY-519). A card that would come back in a few days or more may come a little
 * earlier or later, on a day with fewer cards; each weekday can take its full share, less, or as little as possible.
 * The ranges are those of Anki's and the FSRS helper's fuzz: 3 days may become 2 to 4, 90 may become 85 to 95.
 * Off until the user turns it on. The same inputs always give the same day, so the interval shown is the one used.
 */
export const SRS_BALANCE_SETTING_KEY = 'srs.balance.v1';
export const DAY_SHARES = { normal: 1, reduced: 0.5, minimum: 0.08 } as const;
export type DayShare = keyof typeof DAY_SHARES;
/** `days` begins with Sunday, as `Date.getDay()` counts. */
export interface SrsBalance { spread: boolean; days: DayShare[] }
export const NO_BALANCE: SrsBalance = { spread: false, days: ['normal', 'normal', 'normal', 'normal', 'normal', 'normal', 'normal'] };

export function readBalance(value: unknown): SrsBalance {
  const raw = (value && typeof value === 'object' ? value : {}) as { spread?: unknown; days?: unknown };
  const days = Array.isArray(raw.days) && raw.days.length === 7 ? raw.days.map(day => (typeof day === 'string' && day in DAY_SHARES ? day as DayShare : 'normal')) : [...NO_BALANCE.days];
  // A week of nothing but "minimum" is a week of the same share.
  return { spread: raw.spread === true, days: days.every(day => day === 'minimum') ? [...NO_BALANCE.days] : days };
}

/** The days an interval may become. Under 3 days it stays as it is. */
export function spreadRange(interval: number, maximum: number): { from: number; to: number } {
  if (interval < 2.5) return { from: interval, to: interval };
  const part = (from: number, to: number) => Math.max(0, Math.min(interval, to) - from);
  const delta = 1 + 0.15 * part(2.5, 7) + 0.1 * part(7, 20) + 0.05 * part(20, Infinity);
  const to = Math.min(Math.round(interval + delta), maximum);
  return { from: Math.min(Math.max(2, Math.round(interval - delta)), to), to };
}

/**
 * The interval with the most room. `loads` says how many cards are due on each day from today (0), `weekday` is today's,
 * and `floor` is an interval the answer must stay over (a card that was remembered does not come back sooner than before).
 */
export function spreadInterval(interval: number, options: { balance: SrsBalance; maximum: number; loads: ReadonlyMap<number, number>; weekday: number; floor?: number }): number {
  const whole = Math.max(1, Math.round(interval));
  if (!options.balance.spread) return whole;
  const range = spreadRange(whole, options.maximum);
  const from = Math.min(range.to, Math.max(range.from, options.floor !== undefined && options.floor < whole ? options.floor + 1 : range.from));
  let best = whole, least = Infinity;
  for (let day = from; day <= range.to; day++) {
    const share = DAY_SHARES[options.balance.days[(options.weekday + day) % 7]];
    // Cards per share of the day; nearer to the true interval is better when two days are alike.
    const weight = ((options.loads.get(day) ?? 0) + 1) / share + Math.abs(day - whole) * 0.01;
    if (weight < least) { least = weight; best = day; }
  }
  return best;
}
