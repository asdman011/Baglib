import { test } from 'node:test';
import assert from 'node:assert/strict';
import Database from 'better-sqlite3';
import { migrations } from '../../src/main/database/migrations';
import { runMigrations } from '../../src/main/database/migrator';
import { StudyPlannerRepository } from '../../src/main/database/repositories/study-planner.repository';
import { PLANNER_THEMES, validateTask, validateTaskList, type StudyTaskInput } from '../../src/shared/study-planner';

// KEY-469: star, My Day, steps, list themes and the study-time log (migration 040).
const input = (): StudyTaskInput => ({ title: 'حفظ الأربعين النووية', description: '', status: 'open', startDate: null, dueDate: '2026-11-20', priority: 0, sortOrder: 0, references: [] });
function setup() {
  const db = new Database(':memory:');
  db.pragma('foreign_keys=ON');
  runMigrations(db, migrations);
  return { db, tasks: new StudyPlannerRepository(db) };
}

test('migration 040 adds the columns and table and reverses cleanly', () => {
  const { db } = setup();
  const columns = (table: string) => (db.prepare(`PRAGMA table_info(${table})`).all() as Array<{ name: string }>).map(c => c.name);
  assert.ok(['important', 'my_day', 'steps_json'].every(name => columns('study_task').includes(name)));
  assert.ok(columns('task_list').includes('theme'));
  assert.deepEqual(columns('study_time_log'), ['id', 'task_id', 'started_at', 'ended_at', 'seconds', 'created_at']);
  migrations.find(item => item.id === 40)!.down!(db);
  assert.ok(!columns('study_task').includes('important'));
  assert.equal(db.prepare("SELECT name FROM sqlite_master WHERE name='study_time_log'").get(), undefined);
});

test('star, My Day and steps are saved, and kept when an update leaves them out', () => {
  const { tasks } = setup();
  const saved = tasks.save({ ...input(), important: true, myDay: '2026-11-25', steps: [{ id: 's1', title: 'الحديث الأول', done: true }, { id: 's2', title: 'الحديث الثاني', done: false }] });
  assert.equal(saved.important, true);
  assert.equal(saved.myDay, '2026-11-25');
  assert.deepEqual(saved.steps!.map(s => [s.title, s.done]), [['الحديث الأول', true], ['الحديث الثاني', false]]);
  const edited = tasks.save({ ...input(), id: saved.id, expectedUpdatedAt: saved.updatedAt, title: 'حفظ الأربعين' });
  assert.equal(edited.important, true, 'left out = kept');
  assert.equal(edited.steps!.length, 2);
  const cleared = tasks.save({ ...input(), id: edited.id, expectedUpdatedAt: edited.updatedAt, important: false, myDay: null, steps: [] });
  assert.equal(cleared.important, false); assert.equal(cleared.myDay, null); assert.deepEqual(cleared.steps, []);
});

test('the next occurrence of a repeating task keeps the star and steps (unticked) and is not in My Day', () => {
  const { tasks } = setup();
  const task = tasks.save({ ...input(), recurrence: { kind: 'daily' }, important: true, myDay: '2026-11-20', steps: [{ id: 'a', title: 'step', done: true }] });
  tasks.save({ ...task, status: 'completed', expectedUpdatedAt: task.updatedAt });
  const next = tasks.list().find(item => item.id !== task.id)!;
  assert.equal(next.dueDate, '2026-11-21');
  assert.equal(next.important, true);
  assert.equal(next.myDay, null);
  assert.deepEqual(next.steps, [{ id: 'a', title: 'step', done: false }]);
});

test('steps and themes are validated', () => {
  assert.throws(() => validateTask({ ...input(), steps: [{ id: '', title: 'x', done: false }] }), /invalid-request/);
  assert.throws(() => validateTask({ ...input(), steps: Array.from({ length: 51 }, (_, i) => ({ id: `s${i}`, title: 't', done: false })) }), /invalid-request/);
  assert.throws(() => validateTask({ ...input(), important: 'yes' as unknown as boolean }), /invalid-request/);
  assert.throws(() => validateTask({ ...input(), myDay: '2026-13-01' }), /invalid-request/);
  assert.throws(() => validateTaskList({ name: 'L', icon: null, groupName: null, sortOrder: 0, theme: 'neon' }), /invalid-request/);
  assert.equal(validateTaskList({ name: 'L', icon: null, groupName: null, sortOrder: 0, theme: PLANNER_THEMES[0] }).theme, 'blue');
});

test('a list theme is saved and kept when a later edit leaves it out', () => {
  const { tasks } = setup();
  const list = tasks.saveList({ name: 'القرآن', icon: null, groupName: null, sortOrder: 1, theme: 'forest' });
  assert.equal(list.theme, 'forest');
  const renamed = tasks.saveList({ name: 'القرآن الكريم', icon: null, groupName: null, sortOrder: 1, id: list.id, expectedUpdatedAt: list.updatedAt });
  assert.equal(renamed.theme, 'forest');
});

test('timer sessions add up per task, survive the task being deleted, and bad sessions are refused', () => {
  const { tasks, db } = setup();
  const task = tasks.save(input());
  const first = tasks.logTime({ taskId: task.id, startedAt: '2026-11-25T10:00:00.000Z', endedAt: '2026-11-25T10:25:00.000Z' });
  assert.equal(first.log.seconds, 1500);
  const second = tasks.logTime({ taskId: task.id, startedAt: '2026-11-25T11:00:00.000Z', endedAt: '2026-11-25T11:05:00.000Z' });
  assert.equal(second.totalSeconds, 1800);
  assert.deepEqual(tasks.timeTotals(), { [task.id]: 1800 });
  assert.throws(() => tasks.logTime({ taskId: task.id, startedAt: '2026-11-25T11:00:00Z', endedAt: '2026-11-25T10:00:00Z' }), /invalid-request/);
  assert.throws(() => tasks.logTime({ taskId: task.id, startedAt: '2026-11-25T00:00:00Z', endedAt: '2026-11-25T13:00:01Z' }), /invalid-request/, 'over 12 hours');
  assert.throws(() => tasks.logTime({ taskId: 'missing', startedAt: '2026-11-25T10:00:00Z', endedAt: '2026-11-25T10:01:00Z' }), /invalid-request/);
  tasks.remove(task.id, tasks.list()[0].updatedAt);
  assert.equal((db.prepare('SELECT COUNT(*) AS n FROM study_time_log WHERE task_id IS NULL').get() as { n: number }).n, 2, 'logged time is kept');
});

// Pure helpers behind My Day, Sort by, suggestions and "Clean up incomplete tasks".
import { currentOccurrence, daysBetweenCivilDates, isInMyDay, parsePlannerSortConfig, plannerSuggestions, sortPlannerTasks, type StudyTask } from '../../src/shared/study-planner';
const task = (over: Partial<StudyTask>): StudyTask => ({ id: over.id ?? 'x', title: 'T', description: '', status: 'open', startDate: null, dueDate: null, priority: 0, sortOrder: 0, references: [], completedAt: null, createdAt: '2026-11-01T00:00:00Z', updatedAt: '2026-11-01T00:00:00Z', ...over });

test('My Day holds tasks added today or due today', () => {
  assert.equal(isInMyDay(task({ myDay: '2026-11-25' }), '2026-11-25'), true);
  assert.equal(isInMyDay(task({ dueDate: '2026-11-25' }), '2026-11-25'), true);
  assert.equal(isInMyDay(task({ myDay: '2026-11-24' }), '2026-11-25'), false, 'yesterday\'s My Day has expired');
});

test('a missed repeating task skips to its current date; others have nothing to skip', () => {
  assert.equal(currentOccurrence(task({ recurrence: { kind: 'daily' }, dueDate: '2026-11-20' }), '2026-11-25'), '2026-11-25');
  assert.equal(currentOccurrence(task({ recurrence: { kind: 'weekly' }, dueDate: '2026-11-04' }), '2026-11-25'), '2026-11-25');
  assert.equal(currentOccurrence(task({ recurrence: { kind: 'weekly' }, dueDate: '2026-11-05' }), '2026-11-25'), '2026-11-26');
  assert.equal(currentOccurrence(task({ dueDate: '2026-11-20' }), '2026-11-25'), null, 'not repeating');
  assert.equal(currentOccurrence(task({ recurrence: { kind: 'daily' }, dueDate: '2026-11-25' }), '2026-11-25'), null, 'not missed');
  assert.equal(currentOccurrence(task({ recurrence: { kind: 'daily' }, dueDate: '2026-11-20', status: 'completed' }), '2026-11-25'), null);
});

test('Sort by orders open tasks and keeps completed ones last', () => {
  const rows = [
    task({ id: 'a', title: 'ب', sortOrder: 2, dueDate: '2026-12-01', createdAt: '2026-11-01T00:00:00Z' }),
    task({ id: 'b', title: 'أ', sortOrder: 1, important: true, createdAt: '2026-11-03T00:00:00Z' }),
    task({ id: 'c', title: 'ت', sortOrder: 0, dueDate: '2026-11-26', status: 'completed', createdAt: '2026-11-02T00:00:00Z' }),
  ];
  assert.deepEqual(sortPlannerTasks(rows, 'manual').map(t => t.id), ['b', 'a', 'c']);
  assert.deepEqual(sortPlannerTasks(rows, 'importance').map(t => t.id), ['b', 'a', 'c']);
  assert.deepEqual(sortPlannerTasks(rows, 'due').map(t => t.id), ['a', 'b', 'c']);
  assert.deepEqual(sortPlannerTasks(rows, 'alpha', 'ar').map(t => t.id), ['b', 'a', 'c']);
  assert.deepEqual(sortPlannerTasks(rows, 'created').map(t => t.id), ['b', 'a', 'c']);
});

test('suggestions offer overdue, then due soon, then starred tasks that are not in My Day', () => {
  const rows = [
    task({ id: 'starred', important: true }),
    task({ id: 'soon', dueDate: '2026-11-27' }),
    task({ id: 'late', dueDate: '2026-11-20' }),
    task({ id: 'later', dueDate: '2026-12-20' }),
    task({ id: 'mine', dueDate: '2026-11-20', myDay: '2026-11-25' }),
    task({ id: 'done', dueDate: '2026-11-20', status: 'completed' }),
  ];
  assert.deepEqual(plannerSuggestions(rows, '2026-11-25').map(t => t.id), ['late', 'soon', 'starred']);
});

test('KEY-478: sort config reads old strings and new direction objects, and sort direction flips open tasks', () => {
  assert.deepEqual(parsePlannerSortConfig('alpha'), { by: 'alpha', dir: 'asc' });
  assert.deepEqual(parsePlannerSortConfig('created'), { by: 'created', dir: 'desc' });
  assert.deepEqual(parsePlannerSortConfig({ by: 'alpha', dir: 'desc' }), { by: 'alpha', dir: 'desc' });
  assert.deepEqual(parsePlannerSortConfig('invalid'), { by: 'manual', dir: 'asc' });
  const rows = [
    task({ id: 'a', title: 'Alpha', sortOrder: 0, createdAt: '2026-11-01T00:00:00Z' }),
    task({ id: 'b', title: 'Beta', sortOrder: 1, createdAt: '2026-11-02T00:00:00Z' }),
    task({ id: 'c', title: 'Gamma', status: 'completed', createdAt: '2026-11-03T00:00:00Z' }),
  ];
  assert.deepEqual(sortPlannerTasks(rows, 'alpha', 'en', 'asc').map(t => t.id), ['a', 'b', 'c']);
  assert.deepEqual(sortPlannerTasks(rows, 'alpha', 'en', 'desc').map(t => t.id), ['b', 'a', 'c']);
  assert.equal(daysBetweenCivilDates('2026-11-19', '2026-11-25'), 6);
});
