import { test } from 'node:test';
import assert from 'node:assert/strict';
import { applyMyLearning, durationMinutes, isMyLearningRequest, myLearningBody, MY_LEARNING_PATH, parseMyLearning } from '../../src/main/services/courses/coursera-my-learning';
import { CourseraPersonalClient } from '../../src/main/services/courses/coursera-personal';
import { buildTodayCourses } from '../../src/shared/today-courses';
import type { CourseProgress } from '../../src/shared/courses';

const BASE = 'https://www.coursera.org';
// The shape Coursera answered with on 2026-12-17, cut to the fields the query asks for.
const item = (id: string, name: string, itemType: string, time: string, path: string) => ({ nextItem: { id, name, itemType, estimatedTimeToComplete: time, resourcePath: path } });
const single = {
  __typename: 'UnifiedHome_EnterpriseEnrolledCourseCard',
  course: { id: 'la', slug: 'linear-algebra', name: 'Linear Algebra', promoPhotoUrl: 'https://img.example/la.jpg', partners: [{ name: 'Imperial College London', squareLogo: 'http://img.example/logo.png' }] },
  courseProgressPercentage: 76, courseProgressState: 'STARTED', lastActivityTimeUTC: '2026-12-16T20:29:24.000Z', estimatedCompletionDate: '2026-12-17T21:59:59.000Z',
  nextCourseItem: item('hExUC', 'Introduction to PageRank', 'LECTURE', 'PT8M44S', '/learn/linear-algebra/lecture/hExUC/introduction-to-pagerank'),
};
const inside = (id: string, name: string, progress: number, state: string, next: unknown = { nextItem: null }) => ({
  __typename: 'UnifiedHome_ConsumerEnrolledCourseCard', course: { id, slug: id, name, promoPhotoUrl: null, partners: [{ name: 'Macquarie University', squareLogo: null }] },
  courseProgressPercentage: progress, courseProgressState: state, lastActivityTimeUTC: null, estimatedCompletionDate: null, nextCourseItem: next,
});
const certificate = {
  __typename: 'UnifiedHome_ConsumerEnrolledSpecializationCard', lastActivityTimeUTC: '2026-02-26T21:49:55.000Z',
  specialization: { id: 's', name: 'Excel Skills for Business', partners: [{ name: 'Macquarie University', squareLogo: 'https://img.example/mq.png' }] },
  coursesInS12n: [
    inside('ex1', 'Essentials', 1, 'STARTED', item('AoWrh', 'Taking Charge of Excel', 'STAFF_GRADED', 'PT30M', '/learn/ex1/team/AoWrh/x')),
    inside('ex2', 'Intermediate I', 0, 'NOT_STARTED'),
  ],
};
const answer = (elements: unknown[], cursor: string | null = null) => [{ data: { UnifiedHome: { queryEnrolledProductCardsByTab: { pagination: { cursor, totalElements: 9 }, elements } } } }];

test('reads the In Progress cards: next item, percentage, estimate, partner and place in a certificate', () => {
  const { courses, cursor } = parseMyLearning(answer([single, certificate], '8'), BASE)!;
  assert.equal(cursor, '8');
  assert.deepEqual(courses.map(course => [course.id, course.progress, course.next?.name, course.partner, course.program, course.position]), [
    ['la', 76, 'Introduction to PageRank', 'Imperial College London', '', undefined],
    ['ex1', 1, 'Taking Charge of Excel', 'Macquarie University', 'Excel Skills for Business', { index: 1, total: 2 }],
    ['ex2', 0, undefined, 'Macquarie University', 'Excel Skills for Business', { index: 2, total: 2 }],
  ]);
  assert.deepEqual(courses[0].next, { id: 'hExUC', name: 'Introduction to PageRank', kind: 'lecture', detail: 'video', minutes: 8, url: `${BASE}/learn/linear-algebra/lecture/hExUC/introduction-to-pagerank` });
  assert.equal(courses[0].partnerLogo, 'https://img.example/logo.png');
  assert.equal(courses[0].estimatedCompletion, '2026-12-17T21:59:59.000Z');
  // The certificate's visit belongs to the course being taken, not to the ones not started.
  assert.deepEqual([courses[1].lastActivity, courses[2].lastActivity], ['2026-02-26T21:49:55.000Z', null]);
  assert.equal(parseMyLearning([{ errors: [{ message: 'no' }] }], BASE), null);
});

test('durations read as Coursera writes them, and an odd address is refused', () => {
  assert.deepEqual(['PT8M44S', 'PT1H30M', 'PT2H', 'PT40S', 'P1D', null].map(durationMinutes), [8, 90, 120, 1, null, null]);
  const odd = { ...single, nextCourseItem: item('x', 'X', 'LECTURE', 'PT1M', '//evil.example/learn/a') };
  assert.equal(parseMyLearning(answer([odd]), BASE)!.courses[0].next, undefined);
});

test('the sync page may POST this one query and nothing else', () => {
  assert.equal(isMyLearningRequest(`${BASE}${MY_LEARNING_PATH}`, myLearningBody('8')), true);
  assert.equal(isMyLearningRequest(`${BASE}/graphql-gateway?opname=Other`, myLearningBody('8')), false);
  assert.equal(isMyLearningRequest(`${BASE}${MY_LEARNING_PATH}`, myLearningBody('8').replace('query BagLib', 'mutation BagLib')), false);
  assert.equal(isMyLearningRequest(`${BASE}${MY_LEARNING_PATH}`, undefined), false);
});

test('Coursera\'s card wins over the outline; only a course being taken is added', () => {
  const known: CourseProgress[] = [{ id: 'la', name: 'Linear Algebra', type: 'v2.ondemand', program: '', progress: 80, completed: false, lastActivity: null, url: `${BASE}/learn/linear-algebra` }];
  const merged = applyMyLearning(known, parseMyLearning(answer([single, certificate]), BASE)!.courses);
  assert.deepEqual(merged.map(course => [course.id, course.progress, course.type]), [['la', 76, 'v2.ondemand'], ['ex1', 1, 'v2.ondemand']]);
});

test('a sync asks for every page of cards and keeps the last visits; without the cards it still works', async () => {
  const json = (value: unknown) => new Response(JSON.stringify(value), { headers: { 'content-type': 'application/json' } });
  const visit = Date.parse('2026-12-10T10:00:00Z');
  const posts: string[] = [];
  const site = (cards: boolean) => async (url: string, init?: RequestInit) => {
    if (init?.method === 'POST') {
      posts.push(String(init.body));
      if (!cards) return new Response('<html>', { headers: { 'content-type': 'text/html' } });
      return json(/"cursor":"0"/u.test(String(init.body)) ? answer([single], '8') : answer([certificate]));
    }
    if (url.includes('memberships.v1')) return json({ elements: [{ id: 'u~la', courseId: 'la', role: 'LEARNER', lastAccessedTimestamp: visit }], linked: { 'courses.v1': [{ id: 'la', name: 'Linear Algebra', slug: 'linear-algebra' }] } });
    return new Response('', { status: 404 });
  };
  const full = await new CourseraPersonalClient(BASE, 0).sync(site(true));
  assert.equal(posts.length, 2);
  assert.deepEqual(full.courses.map(course => course.id), ['la', 'ex1']);
  assert.equal(full.courses[0].lastActivity, '2026-12-16T20:29:24.000Z');
  const without = await new CourseraPersonalClient(BASE, 0).sync(site(false));
  assert.deepEqual([without.courses.length, without.courses[0].lastActivity, without.courses[0].next], [1, new Date(visit).toISOString(), undefined]);

  // The Today card says what Coursera's card says, the latest course first.
  const today = buildTodayCourses({ nowMs: Date.parse('2026-12-17T12:00:00Z'), today: '2026-12-17', coursera: full });
  assert.deepEqual([today.active.map(row => row.sourceId), today.stale.map(row => row.sourceId)], [['la'], ['ex1']]);
  const [row] = today.active;
  assert.deepEqual([row.provider, row.percent, row.nextTitle, row.nextDetail, row.nextMinutes, row.estimatedCompletion], ['Imperial College London', 76, 'Introduction to PageRank', 'video', 8, '2026-12-17T21:59:59.000Z']);
  assert.deepEqual([today.stale[0].provider, today.stale[0].position], ['Excel Skills for Business', { index: 1, total: 2 }]);
});

test('KEY-735: courses keep the order Coursera shows them in; others follow', () => {
  const course = (id: string): CourseProgress => ({ id, name: id, type: 'v2.ondemand', program: '', progress: 10, completed: false, lastActivity: null, url: `${BASE}/learn/${id}` });
  const merged = applyMyLearning([course('old'), course('la'), course('ex1')], parseMyLearning(answer([single, certificate]), BASE)!.courses);
  assert.deepEqual(merged.map(item => item.id), ['la', 'ex1', 'old']);
});
