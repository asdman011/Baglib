import { test } from 'node:test';
import assert from 'node:assert/strict';
import { matchQueryRanges, parsePlannerTitleDate } from '../../src/shared/planner-date-parser';
import { DEFAULT_PLANNER_PREFERENCES, isInMyDay, parsePlannerPreferences } from '../../src/shared/study-planner';

// Wednesday 2026-11-25 10:00 local
const wednesday = new Date(2026, 10, 25, 10, 0, 0);

test('English date phrases: today, tomorrow, next week, weekdays', () => {
  const todayRes = parsePlannerTitleDate('Review notes today', wednesday);
  assert.ok(todayRes);
  assert.equal(todayRes.matchedText, 'today');
  assert.equal(todayRes.dueDate, '2026-11-25');
  assert.equal(todayRes.reminderAt, null);
  assert.equal(todayRes.strippedTitle, 'Review notes');

  const tmrRes = parsePlannerTitleDate('Call Ahmad tomorrow', wednesday);
  assert.ok(tmrRes);
  assert.equal(tmrRes.matchedText, 'tomorrow');
  assert.equal(tmrRes.dueDate, '2026-11-26');
  assert.equal(tmrRes.reminderAt, null);
  assert.equal(tmrRes.strippedTitle, 'Call Ahmad');

  const nextWeekRes = parsePlannerTitleDate('Submit draft next week', wednesday);
  assert.ok(nextWeekRes);
  assert.equal(nextWeekRes.matchedText, 'next week');
  assert.equal(nextWeekRes.dueDate, '2026-12-02');
  assert.equal(nextWeekRes.strippedTitle, 'Submit draft');

  const friRes = parsePlannerTitleDate('Pay bill by Friday', wednesday);
  assert.ok(friRes);
  assert.equal(friRes.matchedText, 'Friday');
  assert.equal(friRes.dueDate, '2026-11-27');
  assert.equal(friRes.strippedTitle, 'Pay bill by');
});

test('English time and combined date+time phrases fill reminderAt', () => {
  const combined = parsePlannerTitleDate('Study fiqh tomorrow at 5pm', wednesday);
  assert.ok(combined);
  assert.equal(combined.matchedText, 'tomorrow at 5pm');
  assert.equal(combined.dueDate, '2026-11-26');
  assert.equal(combined.reminderAt, '2026-11-26T17:00');
  assert.equal(combined.strippedTitle, 'Study fiqh');

  const time24 = parsePlannerTitleDate('Standup at 17:00', wednesday);
  assert.ok(time24);
  assert.equal(time24.matchedText, 'at 17:00');
  assert.equal(time24.dueDate, '2026-11-25');
  assert.equal(time24.reminderAt, '2026-11-25T17:00');
  assert.equal(time24.strippedTitle, 'Standup');
});

test('Arabic date and time phrases with tashkeel and without ة/ه substitution', () => {
  const todayAr = parsePlannerTitleDate('مراجعة الدرس اليوم', wednesday);
  assert.ok(todayAr);
  assert.equal(todayAr.matchedText, 'اليوم');
  assert.equal(todayAr.dueDate, '2026-11-25');
  assert.equal(todayAr.reminderAt, null);
  assert.equal(todayAr.strippedTitle, 'مراجعة الدرس');

  const tmrTashkeel = parsePlannerTitleDate('حفظ السورة غدًا', wednesday);
  assert.ok(tmrTashkeel);
  assert.equal(tmrTashkeel.matchedText, 'غدًا');
  assert.equal(tmrTashkeel.dueDate, '2026-11-26');
  assert.equal(tmrTashkeel.strippedTitle, 'حفظ السورة');

  const tmrPlain = parsePlannerTitleDate('حفظ السورة غدا', wednesday);
  assert.ok(tmrPlain);
  assert.equal(tmrPlain.matchedText, 'غدا');
  assert.equal(tmrPlain.dueDate, '2026-11-26');

  const nextWeekAr = parsePlannerTitleDate('اختبار الأسبوع القادم', wednesday);
  assert.ok(nextWeekAr);
  assert.equal(nextWeekAr.matchedText, 'الأسبوع القادم');
  assert.equal(nextWeekAr.dueDate, '2026-12-02');
  assert.equal(nextWeekAr.strippedTitle, 'اختبار');

  const arCombined = parsePlannerTitleDate('قراءة غدًا الساعة 5 مساءً', wednesday);
  assert.ok(arCombined);
  assert.equal(arCombined.matchedText, 'غدًا الساعة 5 مساءً');
  assert.equal(arCombined.dueDate, '2026-11-26');
  assert.equal(arCombined.reminderAt, '2026-11-26T17:00');
  assert.equal(arCombined.strippedTitle, 'قراءة');

  const arHourOnly = parsePlannerTitleDate('موعد الساعة 5', wednesday);
  assert.ok(arHourOnly);
  assert.equal(arHourOnly.matchedText, 'الساعة 5');
  assert.equal(arHourOnly.reminderAt, '2026-11-25T05:00');

  const fridayAr = parsePlannerTitleDate('درس الجمعة', wednesday);
  assert.ok(fridayAr);
  assert.equal(fridayAr.matchedText, 'الجمعة');
  assert.equal(fridayAr.dueDate, '2026-11-27');

  // No ة/ه substitution: جمعه should NOT match الجمعة
  const noTaaSubstitution = parsePlannerTitleDate('رتب جمعه', wednesday);
  assert.equal(noTaaSubstitution, null);
});

test('Bare numbers without time markers do not falsely trigger time parsing', () => {
  assert.equal(parsePlannerTitleDate('Read 5 pages', wednesday), null);
  assert.equal(parsePlannerTitleDate('قراءة 5 صفحات', wednesday), null);
});

test('matchQueryRanges highlights Arabic and English matches without ة/ه substitution', () => {
  const ranges = matchQueryRanges('حفظ الأربعين النووية', 'الاربعين');
  assert.deepEqual(ranges, [[4, 12]]);
  const enRanges = matchQueryRanges('Memorise Forty Hadith', 'forty');
  assert.deepEqual(enRanges, [[9, 14]]);
  assert.deepEqual(matchQueryRanges('الجمعة', 'الجمعه'), []);
});

test('parsePlannerPreferences defaults and isInMyDay respects showDueTodayInMyDay', () => {
  const defaults = parsePlannerPreferences(null);
  assert.deepEqual(defaults, DEFAULT_PLANNER_PREFERENCES);
  assert.equal(defaults.addNewTasksOnTop, true);
  assert.equal(defaults.moveStarredToTop, true);
  assert.equal(defaults.confirmBeforeDeleting, true);
  assert.equal(defaults.playCompletionSound, false);
  assert.equal(defaults.recognizeDatesInTitles, true);
  assert.equal(defaults.removeDatesFromTitles, false);
  assert.equal(defaults.showDueTodayInMyDay, true);
  assert.equal(defaults.hideCompletedInSearch, false);

  const taskDueToday = { myDay: null, dueDate: '2026-11-25' };
  assert.equal(isInMyDay(taskDueToday, '2026-11-25', true), true);
  assert.equal(isInMyDay(taskDueToday, '2026-11-25', false), false);
});
