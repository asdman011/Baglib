import { test } from 'node:test';
import assert from 'node:assert/strict';
import { addPaceGoal, isDay, pace, readPaceGoals, type PaceGoal } from '../../src/shared/pace';

const plan = { start: '2026-12-01', end: '2026-12-10', startDone: 0 };
const pages = (done: number, total = 100) => ({ done, total, unit: 'pages' as const });

test('KEY-528: ahead, on track and behind, within one day of the plan', () => {
  assert.equal(pace(plan, pages(0), '2026-12-01').state, 'on-track', 'the first morning is not behind');
  assert.equal(pace(plan, pages(40), '2026-12-05').state, 'on-track');
  assert.equal(pace(plan, pages(60), '2026-12-05').state, 'on-track');
  assert.equal(pace(plan, pages(39), '2026-12-05').state, 'behind');
  assert.equal(pace(plan, pages(61), '2026-12-05').state, 'ahead');
  assert.equal(pace(plan, pages(100), '2026-12-05').state, 'finished');
  assert.equal(pace(plan, pages(99), '2026-12-11').state, 'overdue');
  assert.equal(pace(plan, pages(5), '2026-11-30').state, 'waiting');
  assert.equal(pace(plan, pages(0, 0), '2026-12-05').state, 'on-track', 'nothing to do is not finished');
});

test('KEY-528: what is needed a day and where the speed leads', () => {
  const behind = pace(plan, pages(20), '2026-12-05');
  assert.equal(behind.left, 80); assert.equal(behind.daysLeft, 6);
  assert.equal(Math.round(behind.perDay * 100) / 100, 13.33);
  assert.equal(behind.difference, -30);
  assert.equal(behind.forecast, '2026-12-25', '4 a day: 20 more days');
  assert.equal(pace(plan, pages(0), '2026-12-05').forecast, null);
  assert.equal(pace(plan, pages(100), '2026-12-05').perDay, 0);
  assert.equal(pace(plan, pages(90), '2026-12-20').perDay, 10, 'after the end, what is left is asked for at once');
  // Pages read before the goal began are not the goal's speed.
  const later = pace({ ...plan, startDone: 50 }, pages(55), '2026-12-01');
  assert.equal(later.expected, 55); assert.equal(later.state, 'on-track'); assert.equal(later.forecast, '2026-12-10');
  assert.equal(pace(plan, pages(500), '2026-12-05').left, 0);
});

test('KEY-528: goals are read safely, one for each thing', () => {
  const goal: PaceGoal = { id: 'a', kind: 'book', target: 'b1', title: 'كتاب', start: '2026-12-01', end: '2026-12-10', startDone: 3 };
  assert.deepEqual(readPaceGoals([goal, { ...goal, id: 'again' }, { ...goal, target: 'x', end: '2026-11-01' }, { ...goal, target: 'y', kind: 'song' }, null, 'z']), [goal]);
  assert.deepEqual(readPaceGoals('x'), []);
  assert.deepEqual(addPaceGoal([goal], { ...goal, id: 'n', end: '2027-01-01' }).map(item => item.id), ['n']);
  assert.ok(isDay('2028-02-29') && !isDay('2026-02-30') && !isDay('26-1-1') && !isDay(5));
});
