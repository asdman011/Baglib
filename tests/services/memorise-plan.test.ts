import { test } from 'node:test';
import assert from 'node:assert/strict';
import { afterSession, learnSteps, newPlan, nextDue, planLearnt, planTasks, readPlans, reviewSteps, weakSteps, type MemorisePlan } from '../../src/shared/memorise-plan';

const plan = (): MemorisePlan => newPlan('p', { kind: 'quran', surah: 2 }, 'البقرة', 1, 12, 5, '2026-12-01');
const run = (value: MemorisePlan, index: number, seen: number, day: string, weak: number[] = []): MemorisePlan => ({ ...value, portions: value.portions.map((portion, i) => i === index ? afterSession(portion, { seen, words: 50, weak }, day) : portion) });
const tasks = (value: MemorisePlan, day: string) => planTasks(value, day).map(task => task.kind + (task.index + 1));

test('KEY-532: a portion a day, said again on the next day and the third, then further apart', () => {
  let value = plan();
  assert.deepEqual(value.portions.map(portion => [portion.from, portion.to]), [[1, 5], [6, 10], [11, 12]]);
  assert.deepEqual(tasks(value, '2026-12-01'), ['learn1']);
  value = run(value, 0, 30, '2026-12-01');
  assert.deepEqual(tasks(value, '2026-12-01'), [], 'one new portion a day');
  assert.equal(nextDue(value), '2026-12-02'); assert.equal(planLearnt(value), 1);
  assert.deepEqual(tasks(value, '2026-12-02'), ['again1', 'learn2']);
  value = run(value, 0, 5, '2026-12-02');
  assert.equal(value.portions[0].due, '2026-12-03');
  assert.deepEqual(tasks(value, '2026-12-03'), ['again1', 'learn2']);
  value = run(value, 0, 0, '2026-12-03');
  assert.equal(value.portions[0].due, '2026-12-10');
  assert.deepEqual(tasks(value, '2026-12-11'), ['review1', 'learn2'], 'a late one stays due');
  value = run(value, 0, 0, '2026-12-11');
  assert.equal(value.portions[0].due, '2027-01-01');
  for (let i = 0; i < 4; i++) value = run(value, 0, 0, '2027-01-01');
  assert.equal(value.portions[0].due, '2027-03-02', 'never further than sixty days');
  value = run(value, 0, 6, '2027-03-02', [2]);
  assert.deepEqual([value.portions[0].stage, value.portions[0].due, value.portions[0].weak], [1, '2027-03-03', [2]], 'not firm: the next day again');
});

test('KEY-532: the steps of a session', () => {
  const steps = learnSteps(5);
  assert.equal(steps[0].kind, 'read');
  assert.deepEqual(steps.filter(step => step.kind === 'line').map(step => step.from), [0, 1, 2, 3, 4]);
  assert.deepEqual(steps.filter(step => step.kind === 'group').map(step => `${step.from}-${step.to}`), ['0-1', '2-3', '3-4', '0-2', '2-4', '0-3', '1-4']);
  assert.deepEqual(steps.at(-1), { kind: 'whole', from: 0, to: 4 });
  assert.deepEqual(learnSteps(1).map(step => step.kind), ['read', 'half', 'letters', 'whole']);
  assert.ok(learnSteps(20).every(step => step.from >= 0 && step.to < 20 && (step.kind !== 'group' || step.to - step.from < 6)));
  assert.deepEqual(reviewSteps(3, []).map(step => step.kind), ['whole']);
  assert.deepEqual(weakSteps(3, [2, 0, 2, 9]).map(step => step.kind + step.from), ['weak0', 'weak2', 'whole0']);
  assert.deepEqual(weakSteps(3, []), []);
});

test('KEY-532: plans are read back safely', () => {
  const value = run(plan(), 0, 3, '2026-12-01', [1]);
  assert.deepEqual(readPlans([value, value, null, { ...value, id: 'x', source: { kind: 'quran', surah: 115 } }, { ...value, id: 'y', portions: [] }, { ...value, id: 'z', created: 'now' }]), [value]);
  assert.deepEqual(readPlans('x'), []);
  const [odd] = readPlans([{ ...value, portions: [{ from: 1, to: 5, stage: 1, due: 'x', weak: 'x', log: [null, { day: 'x' }] }, { from: 5, to: 1, stage: 0 }, { from: 1, to: 500, stage: 0 }] }]);
  assert.deepEqual(odd.portions, [{ from: 1, to: 5, stage: 1, due: '2026-12-01', weak: [], log: [] }]);
  assert.equal(readPlans([{ ...value, source: { kind: 'hadith', target: 'sunnah:Bukhari:1:Bukhari:1:1' } }]).length, 1);
});
