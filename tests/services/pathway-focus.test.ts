import test from 'node:test';
import assert from 'node:assert/strict';
import {
  pathwayStages, currentStage, deadlineInfo, pathwayFocus, planFit, presetDate, studyDaysBefore,
  querySources, sourceCounts, sourceType, readSourceMarks, DEFAULT_SOURCE_QUERY,
} from '../../src/shared/pathway-focus';
import { nextPathwayDate, pathwayDates, validateExamConfig, type CurriculumExamConfig } from '../../src/shared/curriculum-exam';
import type { PathwayDetail, PathwayItem } from '../../src/shared/pathways';

let order = 0;
const step = (pathwayId: string, section: string, title: string, done = false): PathwayItem => ({
  id: `${pathwayId}-${order}`, pathwayId, section, kind: 'step', reference: null, title, url: null, pinned: false, sortOrder: order++, createdAt: '2026-12-01T00:00:00Z', done,
});
const source = (id: string, title: string, reference: string | null, extra: Partial<PathwayItem> = {}): PathwayItem => ({
  id, pathwayId: 'r', section: '', kind: reference ? 'resource' : 'link', reference, title, url: reference ? null : 'https://example.org', pinned: false, sortOrder: order++, createdAt: '2026-12-01T00:00:00Z', done: false, ...extra,
});
const pathway = (id: string, items: PathwayItem[], lastActivity = '2026-12-10T00:00:00Z', kind: 'curriculum' | 'research' = 'curriculum'): PathwayDetail => ({
  id, name: id, description: '', kind, steps: items.length, done: items.filter(i => i.done).length, resources: 0, lastActivity, items,
});
const config = (pathwayId: string, examDate: string | null, finalReview = false): CurriculumExamConfig =>
  validateExamConfig({ pathwayId, examDate, finalReview });

const staged = (id: string, doneInStages: [number, number, number]) => {
  const items: PathwayItem[] = [];
  ['One', 'Two', 'Three'].forEach((name, index) => { for (let n = 0; n < 3; n += 1) items.push(step(id, name, `${name} ${n}`, n < doneInStages[index])); });
  return pathway(id, items);
};

test('stages follow the outline order and a prerequisite locks a stage until it is finished', () => {
  const p = staged('a', [3, 1, 0]);
  const stages = pathwayStages(p.items, { Three: ['Two'] });
  assert.deepEqual(stages.map(s => [s.name, s.done, s.total, s.locked]), [['One', 3, 3, false], ['Two', 1, 3, false], ['Three', 0, 3, true]]);
  assert.deepEqual(stages[2]!.waitingFor, ['Two']);
  assert.equal(currentStage(stages)!.name, 'Two');
});

test('Friday is a rest day, so it does not count as a study day', () => {
  // Sat 19 Dec 2026 up to Sat 26 Dec: Sat..Fri = 7 days, one Friday.
  assert.equal(studyDaysBefore('2026-12-19', '2026-12-26', null), 6);
});

test('deadline pace is calm: on pace when the steps fit the study days, behind when they do not', () => {
  const roomy = deadlineInfo(config('a', '2027-01-30'), 5, '2026-12-19')!;
  assert.equal(roomy.pace, 'on-pace');
  const tight = deadlineInfo({ ...config('a', '2026-12-22'), defaultStepMinutes: 60 }, 20, '2026-12-19')!;
  assert.equal(tight.pace, 'behind');
  assert.equal(deadlineInfo(config('a', '2026-12-01'), 3, '2026-12-19')!.pace, 'past');
  assert.equal(deadlineInfo(config('a', null), 3, '2026-12-19'), null);
});

test('a pathway in its final review is featured before one with a nearer exam still in an early stage', () => {
  const early = staged('early', [1, 0, 0]);
  const review = staged('review', [3, 3, 1]);
  const research = pathway('research', [step('research', 'Write', 'Draft')], '2026-12-18T00:00:00Z', 'research');
  const focus = pathwayFocus({
    pathways: [early, review, research],
    configs: { early: config('early', '2026-12-24', true), review: config('review', '2027-01-05', true), research: config('research', '2027-01-14') },
    today: '2026-12-19',
  });
  assert.equal(focus.featured!.id, 'review');
  assert.equal(focus.reason, 'final-review');
  assert.equal(focus.featured!.finalReview, true);
  assert.deepEqual(focus.upcoming.map(e => e.id), ['early', 'research']);
});

test('without a final review the nearest date leads; without dates the last used pathway does', () => {
  const a = staged('a', [1, 0, 0]);
  const b = staged('b', [2, 0, 0]);
  const dated = pathwayFocus({ pathways: [a, b], configs: { a: config('a', '2027-02-01'), b: config('b', '2026-12-29') }, today: '2026-12-19' });
  assert.equal(dated.featured!.id, 'b');
  assert.equal(dated.reason, 'deadline');
  const later = pathway('later', [step('later', 'S', 'x')], '2026-12-18T00:00:00Z');
  const sooner = pathway('sooner', [step('sooner', 'S', 'y')], '2026-12-01T00:00:00Z');
  const undated = pathwayFocus({ pathways: [sooner, later], today: '2026-12-19' });
  assert.equal(undated.featured!.id, 'later');
  assert.equal(undated.reason, 'recent');
  assert.deepEqual(undated.upcoming, []);
});

test('the final review needs the box ticked, more than one stage, and a date still ahead', () => {
  const review = staged('r', [3, 3, 1]);
  assert.equal(pathwayFocus({ pathways: [review], configs: { r: config('r', '2027-01-05', false) }, today: '2026-12-19' }).featured!.finalReview, false);
  assert.equal(pathwayFocus({ pathways: [review], configs: { r: config('r', '2026-12-01', true) }, today: '2026-12-19' }).featured!.finalReview, false);
  const finished = staged('f', [3, 3, 3]);
  assert.equal(pathwayFocus({ pathways: [finished], configs: { f: config('f', '2027-01-05', true) }, today: '2026-12-19' }).featured, null);
});

test('the fit check before creating says whether the steps fit and when the final review starts', () => {
  const outline = ['A', 'A', 'A', 'B', 'B', 'B', 'C', 'C', 'C'].map(section => ({ section }));
  const fit = planFit(outline, '2026-12-19', '2027-01-19', null, true);
  assert.equal(fit.steps, 9);
  assert.equal(fit.fits, true);
  assert.ok(fit.studyDays >= 25 && fit.studyDays <= 27);
  assert.ok(fit.reviewStart && fit.reviewStart > '2027-01-05' && fit.reviewStart < '2027-01-19');
  assert.equal(planFit(outline, '2026-12-19', '2027-01-19', null, false).reviewStart, null);
  assert.equal(planFit(outline, '2026-12-19', '2026-12-20', { availableMinutesPerDay: { 0: 30, 1: 30, 2: 30, 3: 30, 4: 30, 5: 0, 6: 30 }, defaultStepMinutes: 30 }, false).fits, false);
  assert.equal(presetDate('2026-12-19', 'twoWeeks'), '2027-01-02');
  assert.equal(presetDate('2026-12-19', 'none'), null);
});

test('the exam settings keep the final review choice and refuse a wrong value', () => {
  assert.equal(validateExamConfig({ pathwayId: 'a', examDate: null, finalReview: true }).finalReview, true);
  assert.equal('finalReview' in validateExamConfig({ pathwayId: 'a', examDate: null }), false);
  assert.throws(() => validateExamConfig({ pathwayId: 'a', examDate: null, finalReview: 'yes' }));
});

test('sources sort by date added, title, author, type or hand order and filter by read, pin and type', () => {
  const book = source('b1', 'Khitat al-Sham', 'book:k1', { createdAt: '2026-12-03T00:00:00Z' });
  const ayah = source('q1', 'Al-Baqara 261', 'quran:2:261', { createdAt: '2026-12-05T00:00:00Z', pinned: true });
  const hadith = source('h1', 'Muslim 1631', 'sunnah:muslim:1631:x', { createdAt: '2026-12-01T00:00:00Z' });
  const link = source('l1', 'Court records archive', null, { createdAt: '2026-12-04T00:00:00Z', pinned: true });
  const items = [book, ayah, hadith, link, step('r', 'Write', 'Draft')];
  const read = new Set(['b1']);
  const facts = { isRead: (item: PathwayItem) => read.has(item.id), author: (item: PathwayItem) => (item.id === 'b1' ? 'Kurd Ali' : '') };
  const ids = (rows: PathwayItem[]) => rows.map(r => r.id);
  assert.deepEqual(ids(querySources(items, DEFAULT_SOURCE_QUERY, facts)), ['q1', 'l1', 'b1', 'h1']);
  assert.deepEqual(ids(querySources(items, { ...DEFAULT_SOURCE_QUERY, sort: 'title' }, facts)), ['q1', 'l1', 'b1', 'h1']);
  assert.deepEqual(ids(querySources(items, { ...DEFAULT_SOURCE_QUERY, sort: 'author' }, facts))[0], 'b1');
  assert.deepEqual(ids(querySources(items, { ...DEFAULT_SOURCE_QUERY, sort: 'type' }, facts)), ['b1', 'q1', 'h1', 'l1']);
  assert.deepEqual(ids(querySources(items, { ...DEFAULT_SOURCE_QUERY, sort: 'manual' }, facts)), ['b1', 'q1', 'h1', 'l1']);
  assert.deepEqual(ids(querySources(items, { ...DEFAULT_SOURCE_QUERY, filter: 'unread' }, facts)).sort(), ['h1', 'l1', 'q1']);
  assert.deepEqual(ids(querySources(items, { ...DEFAULT_SOURCE_QUERY, filter: 'pinned' }, facts)).sort(), ['l1', 'q1']);
  assert.deepEqual(ids(querySources(items, { ...DEFAULT_SOURCE_QUERY, types: ['ayah', 'hadith'] }, facts)).sort(), ['h1', 'q1']);
  assert.deepEqual(sourceCounts(items, facts.isRead), { all: 4, unread: 3, pinned: 2 });
  assert.deepEqual([book, ayah, hadith, link].map(sourceType), ['book', 'ayah', 'hadith', 'link']);
});

test('Arabic titles sort in Arabic order', () => {
  const rows = [source('1', 'خطط الشام', 'book:a'), source('2', 'الدارس في تاريخ المدارس', 'book:b'), source('3', 'تاريخ دمشق', 'book:c')];
  assert.deepEqual(querySources(rows, { ...DEFAULT_SOURCE_QUERY, sort: 'title' }, { isRead: () => false }, 'ar').map(r => r.id), ['2', '3', '1']);
});

test('read marks load only valid ids', () => {
  assert.deepEqual([...readSourceMarks(['a', 3, '', 'b'])], ['a', 'b']);
  assert.equal(readSourceMarks('x').size, 0);
});

test('KEY-756: several dates in one pathway; it follows the next one and an earlier exam counts only its stages', () => {
  const stored = validateExamConfig({
    pathwayId: 'uni', examDate: '2027-06-20', finalReview: true,
    milestones: [
      { id: 'mid2', label: 'Midterm 2', date: '2027-04-10' },
      { id: 'mid1', label: 'Midterm 1', date: '2026-12-30', untilStage: 'One' },
      { id: 'fin1', label: 'Final 1', date: '2027-02-01', untilStage: 'Two' },
    ],
  });
  // Kept earliest first, the main date last.
  assert.deepEqual(pathwayDates(stored).map(row => row.label ?? 'main'), ['Midterm 1', 'Final 1', 'Midterm 2', 'main']);
  assert.equal(nextPathwayDate(stored, '2026-12-19')!.id, 'mid1');
  assert.equal(nextPathwayDate(stored, '2027-01-02')!.id, 'fin1');
  assert.equal(nextPathwayDate(stored, '2027-06-20')!.main, true);
  // Every date has passed: the last one, so the pathway shows as past.
  assert.equal(nextPathwayDate(stored, '2027-07-01')!.main, true);

  const p = staged('uni', [1, 0, 0]);
  const entry = pathwayFocus({ pathways: [p], configs: { uni: stored }, today: '2026-12-19' }).featured!;
  assert.equal(entry.deadline!.date, '2026-12-30');
  assert.equal(entry.deadline!.label, 'Midterm 1');
  assert.equal(entry.deadline!.remaining, 2, 'only stage One counts for Midterm 1');
  assert.equal(entry.deadline!.later, 3);
  assert.equal(entry.finalReview, false, 'final review belongs to the main date only');

  // Saving without the earlier dates keeps none; bad rows are refused.
  assert.equal(validateExamConfig({ pathwayId: 'uni', examDate: '2027-06-20' }).milestones, undefined);
  assert.throws(() => validateExamConfig({ pathwayId: 'uni', examDate: null, milestones: [{ id: 'x', label: '', date: '2027-13-40' }] }));
  assert.throws(() => validateExamConfig({ pathwayId: 'uni', examDate: null, milestones: [{ id: 'x', date: '2027-01-01' }, { id: 'x', date: '2027-02-01' }] }));
});
