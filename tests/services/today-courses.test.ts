// KEY-695: rules of the Courses card on Today.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import Database from 'better-sqlite3';
import { migrations } from '../../src/main/database/migrations';
import { runMigrations } from '../../src/main/database/migrator';
import { PathwayService } from '../../src/main/services/pathways';
import { buildTodayCourses, orderPathwayItemsBySection } from '../../src/shared/today-courses';
import type { CourseProgress, CourseSnapshot } from '../../src/shared/courses';
import type { LectureSeries } from '../../src/shared/lecture-series';
import type { PathwayDetail, PathwayItem } from '../../src/shared/pathways';
import type { PaceGoal } from '../../src/shared/pace';

const NOW = Date.parse('2026-12-16T12:00:00.000Z');
const TODAY = '2026-12-16';
const daysAgo = (days: number) => new Date(NOW - days * 86_400_000).toISOString();

const course = (over: Partial<CourseProgress> & Pick<CourseProgress, 'id'>): CourseProgress => ({
  name: over.id, type: 'course', program: '', progress: 30, completed: false, lastActivity: daysAgo(1), url: `https://www.coursera.org/learn/${over.id}`, ...over,
});
const snapshot = (courses: CourseProgress[]): CourseSnapshot => ({ importedAt: daysAgo(0), learner: 'l', organizationId: 'o', courses });

const series = (id: string, items: LectureSeries['items'], updatedAt = daysAgo(3)): LectureSeries => ({
  id, name: `سلسلة ${id}`, autoplayNext: true, createdAt: daysAgo(100), updatedAt, items,
});

const step = (over: Partial<PathwayItem> & Pick<PathwayItem, 'id'>): PathwayItem => ({
  pathwayId: 'p', section: '', kind: 'step', reference: null, title: over.id, url: null, pinned: false, sortOrder: 0, createdAt: daysAgo(5), done: false, ...over,
});
const pathway = (id: string, items: PathwayItem[], lastActivity: string | null = daysAgo(2)): PathwayDetail => ({
  id, name: `Pathway ${id}`, description: '', kind: 'curriculum', steps: items.length, done: items.filter(i => i.done).length, resources: 0, lastActivity, items,
});

test('Coursera course shows its first unlocked item, item progress and opens that item', () => {
  const result = buildTodayCourses({
    nowMs: NOW, today: TODAY,
    coursera: snapshot([course({
      id: 'ml', name: 'Machine Learning',
      left: { known: true, total: 10, finished: 4, minutesLeft: 60, counts: {}, items: [
        { id: 'a', kind: 'quiz', name: 'Locked quiz', module: 'Week 2', minutes: 10, locked: true, optional: false, url: 'https://x/a' },
        { id: 'b', kind: 'assignment', name: 'Assignment 2', module: 'Week 2', minutes: 30, locked: false, optional: false, url: 'https://x/b' },
      ] },
    })]),
  });
  assert.equal(result.visible.length, 1);
  const row = result.visible[0];
  assert.equal(row.kind, 'coursera');
  assert.equal(row.nextTitle, 'Assignment 2');
  assert.equal(row.nextKind, 'assignment');
  assert.deepEqual([row.done, row.total, row.percent, row.progressIsPercent], [4, 10, 40, false]);
  assert.deepEqual(row.openTarget, { kind: 'coursera', courseId: 'ml', url: 'https://x/b' });
});

test('KEY-734: the next item is where the learner stopped; without a resume mark a started item beats an early survey', () => {
  const items = [
    { id: 'sv', kind: 'other' as const, name: 'Complete our short pre-course survey', module: 'Week 1', minutes: 10, locked: false, optional: false, url: 'https://x/sv' },
    { id: 'pr', kind: 'lecture' as const, name: 'Introduction to PageRank', module: 'Week 5', minutes: 8, locked: false, optional: false, url: 'https://x/pr' },
  ];
  const withMark = buildTodayCourses({ nowMs: NOW, today: TODAY, coursera: snapshot([course({ id: 'la', program: 'Imperial College London', left: { known: true, total: 68, finished: 52, minutesLeft: 60, counts: {}, resumeId: 'pr', items } })]) }).visible[0];
  assert.deepEqual([withMark.nextTitle, withMark.nextMinutes, withMark.provider], ['Introduction to PageRank', 8, 'Imperial College London']);
  const oldCopy = buildTodayCourses({ nowMs: NOW, today: TODAY, coursera: snapshot([course({ id: 'la', left: { known: true, total: 68, finished: 52, minutesLeft: 60, counts: {}, items: [items[0], { ...items[1], started: true }] } })]) }).visible[0];
  assert.equal(oldCopy.nextTitle, 'Introduction to PageRank');
  assert.equal(oldCopy.provider, null);
});

test('Coursera course without item names falls back to its percentage and course link', () => {
  const row = buildTodayCourses({ nowMs: NOW, today: TODAY, coursera: snapshot([course({ id: 'c1', progress: 55 })]) }).visible[0];
  assert.equal(row.nextTitle, null);
  assert.equal(row.progressIsPercent, true);
  assert.equal(row.percent, 55);
  assert.equal(row.openTarget.kind === 'coursera' && row.openTarget.url, 'https://www.coursera.org/learn/c1');
});

test('lecture series shows the next unfinished lecture and opens it at its saved position', () => {
  const result = buildTodayCourses({
    nowMs: NOW, today: TODAY,
    lectureSeries: [series('s1', [
      { workId: 'w1', title: 'الدرس الأول', completed: true },
      { workId: 'w2', title: 'الدرس الثاني', completed: false, position: 754.6, lastPlayedAt: daysAgo(1) },
      { workId: 'w3', title: 'الدرس الثالث', completed: false },
    ])],
  });
  const row = result.visible[0];
  assert.equal(row.nextTitle, 'الدرس الثاني');
  assert.equal(row.resumeSeconds, 754);
  assert.deepEqual([row.done, row.total, row.percent], [1, 3, 33]);
  assert.deepEqual(row.openTarget, { kind: 'lecture-series', seriesId: 's1', lectureId: 'w2', positionSeconds: 754 });
});

test('pathway (offline course) shows its next step in section order, skipping cancelled steps', () => {
  const items = [
    step({ id: 'b1', section: 'B', sortOrder: 3 }),
    step({ id: 'a1', section: 'A', sortOrder: 1, done: true }),
    step({ id: 'a2', section: 'A', sortOrder: 2, cancelled: true }),
    step({ id: 'a3', section: 'A', sortOrder: 4 }),
    { ...step({ id: 'r1', section: 'A', sortOrder: 0 }), kind: 'resource' as const },
  ];
  assert.deepEqual(orderPathwayItemsBySection(items).map(i => i.id), ['r1', 'a1', 'a2', 'a3', 'b1']);
  const row = buildTodayCourses({ nowMs: NOW, today: TODAY, pathways: [pathway('p1', items)] }).visible[0];
  assert.equal(row.nextTitle, 'a3');
  assert.equal(row.nextSection, 'A');
  assert.deepEqual([row.done, row.total], [1, 3]);
  assert.deepEqual(row.openTarget, { kind: 'pathway', pathwayId: 'p1', stepId: 'a3' });
});

test('finished courses of every kind are hidden', () => {
  const result = buildTodayCourses({
    nowMs: NOW, today: TODAY,
    coursera: snapshot([course({ id: 'done', completed: true }), course({ id: 'full', progress: 100 })]),
    lectureSeries: [series('s', [{ workId: 'w', title: 'x', completed: true }]), series('empty', [])],
    pathways: [pathway('p', [step({ id: 's', done: true })]), pathway('none', [])],
  });
  assert.equal(result.totalUnfinished, 0);
  assert.equal(result.visible.length, 0);
  assert.equal(result.hasMore, false);
});

test('most recently active first, at most 4 rows, idle 60+ days moves to stale behind "Show all"', () => {
  const result = buildTodayCourses({
    nowMs: NOW, today: TODAY,
    coursera: snapshot([
      course({ id: 'c-old', lastActivity: daysAgo(61) }),
      course({ id: 'c-1', lastActivity: daysAgo(1) }),
      course({ id: 'c-5', lastActivity: daysAgo(5) }),
    ]),
    lectureSeries: [series('s-2', [{ workId: 'w', title: 'l', completed: false, lastPlayedAt: daysAgo(2) }], daysAgo(20))],
    pathways: [pathway('p-3', [step({ id: 'x', createdAt: daysAgo(40) })], daysAgo(3)), pathway('p-10', [step({ id: 'y', createdAt: daysAgo(40) })], daysAgo(10))],
  });
  assert.deepEqual(result.visible.map(r => r.id), ['coursera:c-1', 'series:s-2', 'pathway:p-3', 'coursera:c-5']);
  assert.deepEqual(result.active.map(r => r.id).slice(4), ['pathway:p-10']);
  assert.deepEqual(result.stale.map(r => r.id), ['coursera:c-old']);
  assert.equal(result.hasMore, true);
  assert.equal(result.totalUnfinished, 6);
});

test('a passed pace end date marks the row "behind pace"; a future one shows its end date', () => {
  const goals: PaceGoal[] = [
    { id: 'g1', kind: 'course', target: 'late', title: 'late', start: '2026-11-01', end: '2026-12-01', startDone: 0 },
    { id: 'g2', kind: 'pathway', target: 'p', title: 'p', start: '2026-12-01', end: '2027-01-31', startDone: 0 },
  ];
  const result = buildTodayCourses({
    nowMs: NOW, today: TODAY, paceGoals: goals,
    coursera: snapshot([course({ id: 'late' })]),
    pathways: [pathway('p', [step({ id: 'a' }), step({ id: 'b', done: true })])],
  });
  const late = result.active.find(r => r.sourceId === 'late')!;
  const onTime = result.active.find(r => r.sourceId === 'p')!;
  assert.equal(late.pace?.isBehindPace, true);
  assert.equal(onTime.pace?.endDate, '2027-01-31');
  assert.equal(onTime.pace?.isBehindPace, false);
});

test('a source that is missing or failed only hides its own rows', () => {
  const result = buildTodayCourses({ nowMs: NOW, today: TODAY, coursera: null, lectureSeries: undefined, pathways: [pathway('p', [step({ id: 'a' })])] });
  assert.deepEqual(result.visible.map(r => r.kind), ['pathway']);
});

test('PathwayService reports cancelled steps and a last-activity time for the card', () => {
  const db = new Database(':memory:');
  db.pragma('foreign_keys=ON'); runMigrations(db, migrations);
  const service = new PathwayService(db);
  const created = service.save({ name: 'Nahw', description: '', kind: 'curriculum', outline: '# Part one\nLesson 1\nLesson 2' });
  const detail = service.get(created.id);
  const steps = detail.items.filter(item => item.kind === 'step');
  assert.equal(steps.length, 2);
  const listed = service.list().find(row => row.id === created.id)!;
  assert.equal(typeof listed.lastActivity, 'string');
  assert.ok(Date.parse(listed.lastActivity!) > 0);
  db.close();
});

test('KEY-717/718: Coursera shows where the learner is, labelled Current when partway and Next otherwise', () => {
  const items = [
    { id: 'survey', kind: 'other' as const, name: 'Pre-course survey', module: 'Module 1', minutes: 5, locked: false, optional: false, url: 'https://x/survey' },
    { id: 'pagerank', kind: 'lecture' as const, name: 'Introduction to PageRank', module: 'Module 5', minutes: 10, locked: false, optional: false, url: 'https://x/pagerank' },
  ];
  const at = (started: boolean) => buildTodayCourses({ nowMs: NOW, today: TODAY, coursera: snapshot([course({
    id: 'm4ml', left: { known: true, total: 40, finished: 28, minutesLeft: 15, counts: {}, resumeId: 'pagerank', items: started ? [items[0], { ...items[1], started: true }] : items },
  })]) }).visible[0];
  assert.equal(at(false).nextTitle, 'Introduction to PageRank');
  assert.deepEqual(at(false).openTarget, { kind: 'coursera', courseId: 'm4ml', url: 'https://x/pagerank' });
  assert.equal(at(false).nextState, 'next');
  assert.equal(at(true).nextState, 'current');
  // Lectures: partway through is Current, not started is Next.
  const lectures = (position: number) => buildTodayCourses({ nowMs: NOW, today: TODAY, lectureSeries: [series('s', [{ workId: 'w1', title: 'One', position, completed: false } as LectureSeries['items'][number]])] }).visible[0];
  assert.equal(lectures(120).nextState, 'current');
  assert.equal(lectures(0).nextState, 'next');
});

test('KEY-734: a Coursera copy older than six hours (or without a date) counts as stale', async () => {
  const { courseraSnapshotStale, COURSERA_STALE_MS } = await import('../../src/renderer/components/courses/CoursesLeft');
  const at = (ms: number) => ({ importedAt: new Date(ms).toISOString(), learner: '', organizationId: '', courses: [] });
  assert.equal(courseraSnapshotStale(at(NOW - COURSERA_STALE_MS + 60_000), NOW), false);
  assert.equal(courseraSnapshotStale(at(NOW - COURSERA_STALE_MS - 60_000), NOW), true);
  assert.equal(courseraSnapshotStale({ importedAt: '', learner: '', organizationId: '', courses: [] }, NOW), true);
});
