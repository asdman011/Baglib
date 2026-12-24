import { test } from 'node:test';
import assert from 'node:assert/strict';
import { KhatmahService } from '../../src/main/services/quran/khatmah';
import { khatmahStats } from '../../src/shared/khatmah';
import { HIZB_STARTS, JUZ_STARTS, RUB_STARTS, partEnds } from '../../src/shared/quran-divisions';
import type { KhatmahBinding, WirdSettings } from '../../src/shared/types/khatmah';

const rub = Array.from({ length: 240 }, (_, index) => Math.min(604, Math.round((index + 1) * 604 / 240)));
const manzils = [106, 207, 281, 366, 445, 517, 604];
const every = (count: number) => rub.filter((_, index) => index % count === count - 1);
const binding: KhatmahBinding = { script: 's', layout: 'l', profile: 'hafs', adapted: false, totalPages: 604, juzPages: [], juzEndPages: [], rubEndPages: rub, manzilEndPages: manzils };
const base = { script: 's', layout: 'l', title: 'My daily wird' };
const settings = (extra: Partial<WirdSettings> = {}): WirdSettings => ({ goal: 30, startPage: 1, prayers: false, reminder: { enabled: false, time: '06:00', language: 'en' }, ...extra });
const make = (start = '2026-12-01T05:00:00') => {
  const store = new Map<string, unknown>(); let now = new Date(start);
  const service = new KhatmahService({ get: (key: string) => store.get(key), set: (key: string, value: unknown) => { store.set(key, structuredClone(value)); } } as never, () => now);
  return { service, at: (value: string) => { now = new Date(value); }, today: (day: string) => khatmahStats(service.daily()!, day),
    read: (pages: number[]) => service.mutate({ action: 'mark', id: service.daily()!.id, script: 's', layout: 'l', pages, read: true }) };
};

test('KEY-814: the divisions are the known ones', () => {
  assert.deepEqual([RUB_STARTS.length, HIZB_STARTS.length, JUZ_STARTS.length], [240, 60, 30]);
  assert.deepEqual([JUZ_STARTS[1], JUZ_STARTS[29], partEnds(JUZ_STARTS)[0], partEnds(JUZ_STARTS)[12], partEnds(JUZ_STARTS)[29]], ['2:142', '78:1', '2:141', '14:52', '114:6']);
});

test('KEY-814: 30 days follow the juz, 60 the hizb and 7 the manzil', () => {
  for (const [goal, end] of [[30, every(8)[0]], [60, every(4)[0]], [7, 106]] as const) {
    const wird = make(); wird.service.setDaily(settings({ goal }), base, binding);
    assert.equal(wird.today('2026-12-01').todayPages.at(-1), end);
  }
});

test('KEY-814: the share stays the same while it is read, then is done, and tomorrow follows', () => {
  const wird = make(); wird.service.setDaily(settings(), base, binding);
  wird.read([1, 2, 3]);
  const now = wird.today('2026-12-01');
  assert.deepEqual([now.todayShare.length, now.todayPages.length], [20, 17]);
  wird.read(now.todayPages);
  assert.deepEqual([wird.today('2026-12-01').todayShare.length, wird.today('2026-12-01').todayPages.length], [20, 0]);
  assert.equal(wird.today('2026-12-02').todayPages[0], 21);
});

test('KEY-814: missed days are spread over the days left, and the plan still ends in time', () => {
  const wird = make(); wird.service.setDaily(settings(), base, binding);
  let total = 0, longest = 0;
  for (let day = 5; day <= 30; day++) {
    const date = `2026-12-${String(day).padStart(2, '0')}`; wird.at(`${date}T05:00:00`);
    const pages = wird.today(date).todayPages; longest = Math.max(longest, pages.length); total += pages.length; if (pages.length) wird.read(pages);
  }
  assert.equal(total, 604);
  assert.ok(longest <= 30, `longest day: ${longest}`);
});

test('KEY-814: a wird can begin where the reader is, and changing its days keeps what was read', () => {
  const wird = make(); wird.service.setDaily(settings({ goal: 14, startPage: 300 }), base, binding);
  assert.equal(wird.today('2026-12-01').todayPages[0], 300);
  wird.read([300, 301]); wird.at('2026-12-02T05:00:00');
  wird.service.setDaily(settings({ goal: 60, startPage: null }), base);
  const plan = wird.service.daily()!;
  assert.deepEqual([plan.reads.length, plan.startPage, plan.targetDate, wird.service.list().length], [2, 300, '2027-01-30', 1]);
  wird.service.setDaily(settings({ startPage: 1 }), base);
  assert.deepEqual([wird.service.daily()!.reads.length, wird.today('2026-12-02').todayPages[0]], [0, 1]);
  assert.throws(() => wird.service.setDaily(settings({ goal: 0 }), base));
});

test('KEY-814: reminders come after Fajr, or after each prayer until its share is read', () => {
  const times = { fajr: '05:00', dhuhr: '12:00', asr: '15:00', maghrib: '17:00', isha: '18:30' };
  const wird = make('2026-12-01T04:00:00'); const shown: string[] = [];
  const check = (clock: string) => wird.service.remind((_plan, slot) => { shown.push(`${clock} ${slot ?? 'day'}`); return true; }, { clock, times });
  wird.service.setDaily(settings({ reminder: { enabled: true, time: '06:00', language: 'en', prayer: 'fajr' } }), base, binding);
  check('05:05'); check('05:10'); check('09:00');
  assert.deepEqual(shown, ['05:10 day']);
  shown.length = 0;
  wird.service.setDaily(settings({ startPage: null, prayers: true, reminder: { enabled: true, time: '06:00', language: 'en', each: true } }), base);
  check('05:10'); check('05:11'); wird.read([1, 2, 3, 4, 5, 6, 7, 8]); check('12:10'); check('15:10'); check('18:40');
  assert.deepEqual(shown, ['05:10 fajr', '15:10 asr', '18:40 isha']);
  // Prayer times are off: a reminder tied to a prayer waits.
  wird.at('2026-12-02T20:00:00'); shown.length = 0; wird.service.remind(() => { shown.push('x'); return true; }, null); assert.deepEqual(shown, []);
});
