import { test } from 'node:test';
import assert from 'node:assert/strict';
import { defaultQuietPreferences, normalizeQuietPreferences, quietState, timeMinutes } from '../../src/shared/quiet-times';
import { normalizeNotificationPreferences } from '../../src/shared/notification-preferences';
import { DEFAULT_ATHAN_SETTINGS } from '../../src/shared/athan-calculator';
import type { DailyPrayerTimes } from '../../src/shared/types/athan';

const times: DailyPrayerTimes = {
  date: '2026-12-10', fajr: '05:10', sunrise: '06:35', dhuhr: '11:50', asr: '14:40', maghrib: '17:00', isha: '23:50',
  iqamah: { fajr: '05:30', dhuhr: '12:05', asr: '14:55', maghrib: '17:05', isha: '00:05' },
};
const at = (time: string) => timeMinutes(time);

test('KEY-606: everything is off by default, bypass is allowed, and the old quiet window carries over', () => {
  const prefs = defaultQuietPreferences();
  assert.deepEqual(prefs.times, []);
  assert.equal(prefs.prayerLock.enabled, false);
  assert.equal(prefs.allowBypass, true);
  assert.deepEqual(quietState('2026-12-10', at('12:00'), prefs, times), { quiet: null, lock: null });
  const athan = structuredClone(DEFAULT_ATHAN_SETTINGS);
  athan.notifications.quietWindow = { enabled: true, start: '21:00', end: '05:00' };
  const migrated = normalizeQuietPreferences(undefined, athan);
  assert.deepEqual(migrated.times, [{ id: 'quiet-hours', label: '', enabled: true, start: '21:00', end: '05:00', lock: false }]);
  // Once the user has their own list, the old window is not added back.
  assert.deepEqual(normalizeQuietPreferences({ times: [] }, athan).times, []);
  assert.deepEqual(normalizeNotificationPreferences(undefined).quiet, defaultQuietPreferences());
});

test('KEY-606: bad stored values are dropped or replaced by defaults', () => {
  const prefs = normalizeQuietPreferences({
    times: [{ id: 'a', start: '25:00', end: '06:00' }, { start: '07:00', end: '07:30', enabled: true, lock: 'yes', label: 5 }],
    prayerLock: { enabled: true, startBefore: 7, afterIqamah: 15, prayers: { fajr: false, dhuhr: 'no' } },
    allowBypass: 'sure',
  });
  assert.deepEqual(prefs.times, [{ id: 'quiet-0', label: '', enabled: true, start: '07:00', end: '07:30', lock: false }]);
  assert.equal(prefs.prayerLock.enabled, true);
  assert.equal(prefs.prayerLock.startBefore, 5);
  assert.equal(prefs.prayerLock.prayers.fajr, false);
  assert.equal(prefs.prayerLock.prayers.dhuhr, true);
  assert.equal(prefs.allowBypass, true);
});

test('KEY-606: a quiet time silences; it locks only when the user asked, also across midnight', () => {
  const prefs = normalizeQuietPreferences({ times: [
    { id: 'night', label: '', enabled: true, start: '22:00', end: '06:00', lock: false },
    { id: 'wird', label: 'Quran wird', enabled: true, start: '06:30', end: '07:15', lock: true },
    { id: 'off', label: '', enabled: false, start: '12:00', end: '13:00', lock: true },
  ] });
  assert.equal(quietState('d', at('23:30'), prefs, null).quiet?.id, 'night');
  assert.equal(quietState('d', at('03:00'), prefs, null).quiet?.id, 'night');
  assert.equal(quietState('d', at('03:00'), prefs, null).lock, null);
  const wird = quietState('d', at('06:45'), prefs, null);
  assert.equal(wird.quiet?.id, 'wird');
  assert.deepEqual(wird.lock, { key: 'quiet:wird:d:06:30', reason: 'quiet', label: 'Quran wird', until: '07:15', minutesLeft: 30 });
  assert.deepEqual(quietState('d', at('12:30'), prefs, null), { quiet: null, lock: null });
  assert.deepEqual(quietState('d', at('07:15'), prefs, null), { quiet: null, lock: null });
});

test('KEY-606: prayer lock runs from before the Athan to minutes after the Iqamah, only for chosen prayers', () => {
  const prefs = normalizeQuietPreferences({ prayerLock: { enabled: true, startBefore: 5, afterIqamah: 15, prayers: { asr: false } } });
  assert.equal(quietState('d', at('11:44'), prefs, times).lock, null);
  const dhuhr = quietState('d', at('11:45'), prefs, times);
  assert.equal(dhuhr.quiet, null, 'the prayer lock is not a quiet time: the Athan still plays');
  assert.deepEqual(dhuhr.lock, { key: 'prayer:dhuhr:2026-12-10', reason: 'prayer', prayer: 'dhuhr', until: '12:20', minutesLeft: 35 });
  assert.equal(quietState('d', at('12:19'), prefs, times).lock?.minutesLeft, 1);
  assert.equal(quietState('d', at('12:20'), prefs, times).lock, null);
  assert.equal(quietState('d', at('14:45'), prefs, times).lock, null, 'Asr not chosen');
  // Isha's Iqamah is after midnight: the lock runs over midnight.
  const isha = quietState('d', at('00:10'), prefs, times);
  assert.equal(isha.lock?.prayer, 'isha');
  assert.equal(isha.lock?.until, '00:20');
  assert.equal(isha.lock?.minutesLeft, 10);
  // No prayer times (Athan add-on off): no prayer lock.
  assert.equal(quietState('d', at('11:50'), prefs, null).lock, null);
  // Turned off: nothing.
  assert.equal(quietState('d', at('11:50'), normalizeQuietPreferences({}), times).lock, null);
});

test('KEY-606: the prayer lock wins over a quiet-time lock at the same moment', () => {
  const prefs = normalizeQuietPreferences({
    times: [{ id: 'study', label: '', enabled: true, start: '11:00', end: '13:00', lock: true }],
    prayerLock: { enabled: true, startBefore: 0, afterIqamah: 10 },
  });
  const both = quietState('d', at('11:55'), prefs, times);
  assert.equal(both.quiet?.id, 'study');
  assert.equal(both.lock?.reason, 'prayer');
  assert.equal(quietState('d', at('12:30'), prefs, times).lock?.reason, 'quiet');
});
