import { test } from 'node:test';
import assert from 'node:assert/strict';
import { specialDaysForHijri, specialDaysOn } from '../../src/shared/hijri-special-days';
import { calculateHijriDate } from '../../src/shared/athan-calculator';

// KEY-466: Hijri holidays and special days on the dashboard calendar.
const ids = (month: number, day: number) => specialDaysForHijri(month, day).map(d => d.id);

test('the two Eids, Arafah, Tashreeq and the start of Ramadan fall on their Hijri dates', () => {
  assert.deepEqual(ids(10, 1), ['eid-fitr']);
  assert.deepEqual(ids(12, 9), ['arafah']);
  assert.deepEqual(ids(12, 10), ['eid-adha']);
  assert.deepEqual(ids(12, 11), ['tashreeq']);
  assert.deepEqual(ids(12, 13), ['tashreeq'], 'no white-day fasting on a day of Tashreeq');
  assert.deepEqual(ids(9, 1), ['ramadan-start']);
  assert.deepEqual(ids(9, 21), ['last-ten']);
  assert.deepEqual(ids(1, 1), ['new-year']);
  assert.deepEqual(ids(1, 9), ['tasua']);
  assert.deepEqual(ids(1, 10), ['ashura']);
  assert.deepEqual(ids(12, 1), ['dhulhijjah-ten']);
});

test('the white days are the 13th to 15th, except in Ramadan', () => {
  for (const day of [13, 14, 15]) assert.deepEqual(ids(6, day), ['white-days']);
  assert.deepEqual(ids(6, 12), []);
  assert.deepEqual(ids(6, 16), []);
  assert.deepEqual(ids(9, 14), []);
  assert.deepEqual(ids(12, 14), ['white-days'], '14 and 15 Dhul Hijjah are white days after Tashreeq ends on the 13th');
});

test('disputed observances are not listed', () => {
  assert.deepEqual(ids(3, 12), [], 'no Mawlid');
  assert.deepEqual(ids(8, 15), ['white-days'], '15 Sha‘ban is only a white day, with no separate mid-Sha‘ban observance');
  assert.deepEqual(ids(7, 27), [], 'no Isra’ and Mi‘raj date');
});

test('a Gregorian date maps through the same Hijri calculation and the user adjustment', () => {
  // Find a date in 2027 whose Umm al-Qura date is 10 Dhul Hijjah, then check the adjustment shifts it.
  let eid: Date | null = null;
  for (let offset = 0; offset < 400 && !eid; offset++) {
    const date = new Date(2027, 0, 1 + offset, 12);
    const hijri = calculateHijriDate(date);
    if (hijri.month === 12 && hijri.day === 10) eid = date;
  }
  assert.ok(eid, 'found Eid al-Adha in 2027');
  assert.deepEqual(specialDaysOn(eid!).map(d => d.id), ['eid-adha']);
  const dayBefore = new Date(eid!.getFullYear(), eid!.getMonth(), eid!.getDate() - 1, 12);
  assert.deepEqual(specialDaysOn(dayBefore, 1).map(d => d.id), ['eid-adha'], '+1 day adjustment moves Eid a day earlier in Gregorian terms');
});
