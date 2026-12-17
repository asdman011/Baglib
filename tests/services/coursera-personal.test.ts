import { test } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { zipSync, strToU8 } from 'fflate';
import {
  importPersonalExportFile,
  parsePersonalExportCsv,
  parsePersonalExportJson,
} from '../../src/main/services/courses/personal-export';
import { courseLeft, finishedItems, overallProgress } from '../../src/main/services/courses/coursera-outline';
import {
  enrolledCourses,
  classifyCourseraWindowUrl,
  CourseraPersonalClient,
  parseCourseraWebResponses,
} from '../../src/main/services/courses/coursera-personal';

test('personal export JSON parser handles Arabic/English courses, clamps progress, and rejects unsafe payloads', () => {
  const courses = parsePersonalExportJson(JSON.stringify({
    courses: [
      {
        course_id: 'c1',
        course_name: 'أصول الفقه',
        course_slug: 'usul-al-fiqh',
        progress: 0.72,
        last_activity_at: 1732400000,
      },
      {
        id: 'c2',
        name: 'Algorithms, Part I',
        slug: 'algorithms-part1',
        overallProgress: 120,
        url: 'javascript:alert(1)',
      },
    ],
  }));

  assert.equal(courses.length, 2);
  assert.deepEqual(
    courses.map(c => [c.id, c.name, c.progress, c.completed, c.url]),
    [
      ['c1', 'أصول الفقه', 72, false, 'https://www.coursera.org/learn/usul-al-fiqh'],
      ['c2', 'Algorithms, Part I', 100, true, null],
    ],
  );
  assert.ok(courses[0].lastActivity?.startsWith('2024-11-'));

  assert.throws(
    () => parsePersonalExportJson('{"courses":[{"__proto__":{"polluted":true},"name":"x","progress":10}]}'),
    /invalid-export-file/,
  );
  assert.throws(() => parsePersonalExportJson('not-json'), /invalid-export-file/);
});

test('personal export CSV parser handles BOM, quoted commas, and percentage strings', () => {
  const csv = '\uFEFFcourse_id,course_name,course_slug,percent_complete,completed,program\r\n'
    + 'c1,"Machine Learning, Intro",ml-intro,45%,false,AI Track\r\n'
    + 'c2,"مقدمة في المنطق",logic-ar,100,true,\r\n';
  const courses = parsePersonalExportCsv(csv);
  assert.deepEqual(
    courses.map(c => [c.id, c.name, c.progress, c.completed, c.program, c.url]),
    [
      ['c1', 'Machine Learning, Intro', 45, false, 'AI Track', 'https://www.coursera.org/learn/ml-intro'],
      ['c2', 'مقدمة في المنطق', 100, true, '', 'https://www.coursera.org/learn/logic-ar'],
    ],
  );
});

test('personal export file importer reads JSON, CSV, and ZIP archives and rejects invalid files', () => {
  const dir = mkdtempSync(path.join(os.tmpdir(), 'baglib-course-export-'));
  try {
    const zipBytes = zipSync({
      '__MACOSX/._enrollments.csv': strToU8('bad'),
      'enrollments.csv': strToU8('course_id,course_name,course_slug,progress\nc1,Arabic Rhetoric,balagha,30\n'),
      'course_progress.json': strToU8(JSON.stringify([{ id: 'c1', name: 'Arabic Rhetoric', slug: 'balagha', progress: 65 }])),
    });
    const zipPath = path.join(dir, 'coursera-data-release.zip');
    writeFileSync(zipPath, Buffer.from(zipBytes));

    const snap = importPersonalExportFile(zipPath, 'coursera');
    assert.equal(snap.importMode, 'personal-export');
    assert.equal(snap.provider, 'coursera');
    assert.equal(snap.courses.length, 1);
    assert.equal(snap.courses[0].progress, 65);
    assert.equal(snap.courses[0].url, 'https://www.coursera.org/learn/balagha');

    const badPath = path.join(dir, 'notes.txt');
    writeFileSync(badPath, 'hello');
    assert.throws(() => importPersonalExportFile(badPath), /invalid-export-file/);

    const emptyJson = path.join(dir, 'empty.json');
    writeFileSync(emptyJson, JSON.stringify({ courses: [] }));
    assert.throws(() => importPersonalExportFile(emptyJson), /invalid-export-file/);
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});

test('Coursera web response parser merges memberships.v1, progress records and GraphQL', () => {
  const memberships = {
    elements: [
      { id: '999~c1', courseId: 'c1', role: 'LEARNER', enrolledTimestamp: 1732400000000 },
    ],
    linked: {
      'courses.v1': [
        { id: 'c1', slug: 'islamic-history', name: 'تاريخ الحضارة الإسلامية', courseType: 'Course' },
      ],
    },
  };
  const progress = {
    elements: [
      { id: '999~c1', courseId: 'c1', progressPercentage: 58, completed: false, lastActivityTimestamp: 1732450000000 },
    ],
  };
  const graphql = {
    data: {
      LearnerCourseProgress: [
        { courseId: 'c2', name: 'Foundations of Data', slug: 'foundations-data', overallProgress: 100, isCompleted: true },
      ],
    },
  };

  const parsed = parseCourseraWebResponses([memberships, progress, graphql]);
  assert.deepEqual(
    parsed.map(c => [c.id, c.name, c.progress, c.completed, c.url]),
    [
      ['c1', 'تاريخ الحضارة الإسلامية', 58, false, 'https://www.coursera.org/learn/islamic-history'],
      ['c2', 'Foundations of Data', 100, true, 'https://www.coursera.org/learn/foundations-data'],
    ],
  );
});

test('CourseraPersonalClient enforces rate limits, auth failures, and merges passive captures', async () => {
  const okFetch = (async (url: string) => {
    if (url.includes('memberships.v1')) {
      return new Response(JSON.stringify({
        elements: [{ id: '1~c1', courseId: 'c1' }],
        linked: { 'courses.v1': [{ id: 'c1', slug: 'fiqh-101', name: 'Fiqh 101', courseType: 'Course' }] },
      }), { status: 200, headers: { 'Content-Type': 'application/json' } });
    }
    if (url.includes('onDemandCourseMaterials.v2')) return new Response('<html>', { status: 200, headers: { 'Content-Type': 'text/html' } });
    return new Response(JSON.stringify({
      elements: [{ id: '1~c1', overall: 0.4 }],
    }), { status: 200, headers: { 'Content-Type': 'application/json' } });
  });

  const limitedClient = new CourseraPersonalClient('https://example.test', 60_000);
  const snap = await limitedClient.sync(okFetch);
  assert.equal(snap.importMode, 'personal-session');
  assert.equal(snap.courses.length, 1);
  assert.equal(snap.courses[0].progress, 40);

  await assert.rejects(() => limitedClient.sync(okFetch), /coursera-rate-limited/);

  const unauthClient = new CourseraPersonalClient('https://example.test', 0);
  await assert.rejects(
    () => unauthClient.sync(async () => new Response('{}', { status: 401 })),
    /coursera-sign-in-required/,
  );

  // Passive capture still succeeds even if active endpoints return 403
  const withPassive = await unauthClient.sync(
    async () => new Response('{}', { status: 403 }),
    [{ data: { items: [{ courseId: 'p1', name: 'Passive Course', slug: 'passive', progress: 25 }] } }],
  );
  assert.equal(withPassive.courses.length, 1);
  assert.equal(withPassive.courses[0].progress, 25);
});

test('classifyCourseraWindowUrl allows Coursera + OAuth providers, routes other http(s) externally, and denies unsafe schemes', () => {
  assert.equal(classifyCourseraWindowUrl('https://www.coursera.org/my-learning'), 'allow');
  assert.equal(classifyCourseraWindowUrl('https://accounts.coursera.org/oauth2/v1/auth'), 'allow');
  assert.equal(classifyCourseraWindowUrl('https://auth.coursera.org/login'), 'allow');
  assert.equal(classifyCourseraWindowUrl('https://accounts.google.com/o/oauth2/v2/auth'), 'allow');
  assert.equal(classifyCourseraWindowUrl('https://appleid.apple.com/auth/authorize'), 'allow');
  assert.equal(classifyCourseraWindowUrl('https://www.facebook.com/v18.0/dialog/oauth'), 'allow');
  assert.equal(classifyCourseraWindowUrl('https://login.microsoftonline.com/common/oauth2/v2.0/authorize'), 'allow');

  // Local dev stand-in override allowed only for that exact origin
  assert.equal(classifyCourseraWindowUrl('http://127.0.0.1:54321/login', 'http://127.0.0.1:54321'), 'allow');
  assert.equal(classifyCourseraWindowUrl('http://127.0.0.1:9999/other', 'http://127.0.0.1:54321'), 'external');

  // Other http(s) go to system browser
  assert.equal(classifyCourseraWindowUrl('https://example.com/help'), 'external');
  assert.equal(classifyCourseraWindowUrl('http://evil.example.org/phish'), 'external');

  // Non-http(s), credentials-in-URL, and malformed URLs are denied
  assert.equal(classifyCourseraWindowUrl('file:///etc/passwd'), 'deny');
  assert.equal(classifyCourseraWindowUrl('javascript:alert(1)'), 'deny');
  assert.equal(classifyCourseraWindowUrl('data:text/html,hi'), 'deny');
  assert.equal(classifyCourseraWindowUrl('mailto:test@example.com'), 'deny');
  assert.equal(classifyCourseraWindowUrl('https://user:pass@www.coursera.org/'), 'deny');
  assert.equal(classifyCourseraWindowUrl('not a url'), 'deny');
});

// The outline below keeps the real field names and order of onDemandCourseMaterials.v2 (read 2026-11-29).
const outline = {
  elements: [{ id: 'c1', moduleIds: ['m1', 'm2'] }],
  linked: {
    'onDemandCourseMaterialModules.v1': [{ id: 'm2', name: 'Second', lessonIds: ['l2'] }, { id: 'm1', name: 'الأولى', lessonIds: ['l1'] }],
    'onDemandCourseMaterialLessons.v1': [{ id: 'l2', itemIds: ['d', 'e'] }, { id: 'l1', elementIds: ['item~a', 'item~b', 'item~c'] }],
    'onDemandCourseMaterialItems.v2': [
      { id: 'e', name: 'Honors task', moduleId: 'm2', trackId: 'honors', timeCommitment: 60000, contentSummary: { typeName: 'phasedPeer' }, isLocked: true },
      { id: 'd', name: 'Quiz', moduleId: 'm2', contentSummary: { typeName: 'staffGraded' } },
      { id: 'a', name: 'محاضرة', moduleId: 'm1', timeCommitment: 280000, contentSummary: { typeName: 'lecture' } },
      { id: 'b', name: 'Reading', moduleId: 'm1', timeCommitment: 600000, contentSummary: { typeName: 'supplement' } },
      { id: 'c', name: 'New kind', moduleId: 'm1', contentSummary: { typeName: 'somethingNew' } },
    ],
  },
};

test('KEY-257: what is left in a course, in course order, with lectures and assignments told apart', () => {
  const left = courseLeft(outline, { elements: [{ id: '1~c1', overall: 0.2, items: { a: { progressState: 'Completed' }, b: { progressState: 'Started' } } }] }, 'fiqh-101', 'https://www.coursera.org')!;
  assert.deepEqual(left.items.map(item => [item.id, item.kind, item.locked, item.optional]), [['b', 'reading', false, false], ['c', 'other', false, false], ['d', 'assignment', false, false], ['e', 'assignment', true, true]]);
  assert.deepEqual([left.known, left.total, left.finished, left.minutesLeft], [true, 5, 1, 11]);
  assert.deepEqual(left.counts, { reading: 1, other: 1, assignment: 2 });
  assert.equal(left.items[0].url, 'https://www.coursera.org/learn/fiqh-101/item/b');
  assert.equal(left.items[0].module, 'الأولى');
  // No answer per item: it says so instead of calling everything unfinished.
  assert.equal(courseLeft(outline, null, 'fiqh-101', 'https://www.coursera.org')!.known, false);
  assert.equal(courseLeft({ elements: [] }, null, 'fiqh-101', 'https://www.coursera.org'), null);
  assert.equal(courseLeft(outline, null, '../evil', 'https://www.coursera.org'), null);
});

test('KEY-257: progress answers in several shapes', () => {
  assert.deepEqual([...finishedItems({ elements: [{ items: [{ itemId: 'x', completed: true }, { itemId: 'y', completed: false }] }] })!], ['x']);
  assert.deepEqual([...finishedItems({ elements: [{ itemId: '9~c~x', progressState: 'Completed' }, { itemId: 'y', progressState: 'NotStarted' }] })!], ['x']);
  assert.equal(finishedItems({ elements: [{ overall: 0.4 }] }), null);
  assert.equal(overallProgress({ elements: [{ overall: 0.4 }] }), 40);
  assert.equal(overallProgress({ elements: [{ percentComplete: 63.4 }] }), 63);
  assert.equal(overallProgress({}), null);
});

test('KEY-257: sync reads only enrolled courses and leaves out what was merely browsed', async () => {
  const asked: string[] = [];
  const json = (body: unknown) => new Response(JSON.stringify(body), { status: 200, headers: { 'Content-Type': 'application/json' } });
  const memberships = { elements: [
    { id: '7~c1', courseId: 'c1', role: 'LEARNER', lastAccessedTimestamp: 2 },
    { id: '7~c2', courseId: 'c2', role: 'BROWSER' },
    { id: '7~c3', courseId: 'c3', role: 'PRE_ENROLLED_LEARNER', lastAccessedTimestamp: 3 },
  ], linked: { 'courses.v1': [{ id: 'c1', slug: 'one', name: 'One' }, { id: 'c2', slug: 'two', name: 'Two' }, { id: 'c3', slug: 'three', name: 'Three' }] } };
  assert.deepEqual(enrolledCourses(memberships).map(item => [item.userId, item.courseId, item.slug]), [['7', 'c3', 'three'], ['7', 'c1', 'one']]);
  const snapshot = await new CourseraPersonalClient('https://example.test', 0).sync(async url => {
    asked.push(url);
    if (url.includes('memberships.v1')) return json(memberships);
    if (url.includes('onDemandCoursesProgress.v1/7~c1')) return json({ elements: [{ id: '7~c1', items: { a: { progressState: 'Completed' } } }] });
    if (url.includes('onDemandCoursesProgress')) return json({ elements: [] });
    return json(outline);
  }, [{ data: { items: [{ courseId: 'p1', name: 'Only looked at', slug: 'p', progress: 25 }] } }]);
  assert.deepEqual(snapshot.courses.map(course => course.id).sort(), ['c1', 'c3']);
  const one = snapshot.courses.find(course => course.id === 'c1')!;
  assert.deepEqual([one.progress, one.left?.items.length, one.left?.items[0].url], [20, 4, 'https://example.test/learn/one/item/b']);
  assert.equal(snapshot.courses.find(course => course.id === 'c3')!.left?.known, false);
  assert.equal(asked.length, 6); // The list, the In Progress cards (KEY-735, not answered here), and two for each course.
});

test('KEY-718: "up next" is after the furthest item finished, not an item skipped early; KEY-717: an opened item is marked started', () => {
  // a (module 1, a survey) was skipped; b and d were finished, so the learner is at e... which is locked, so nothing after d is open.
  const skipped = courseLeft(outline, { elements: [{ items: { b: { progressState: 'Completed' }, c: { progressState: 'Completed' } } }] }, 'fiqh-101', 'https://www.coursera.org')!;
  assert.equal(skipped.items[0].id, 'a');
  assert.equal(skipped.resumeId, 'd');
  // Partway through d.
  const partway = courseLeft(outline, { elements: [{ items: { a: { progressState: 'Completed' }, d: { progressState: 'Started' } } }] }, 'fiqh-101', 'https://www.coursera.org')!;
  assert.equal(partway.resumeId, 'b');
  assert.equal(partway.items.find(item => item.id === 'd')!.started, true);
  assert.equal(partway.items.find(item => item.id === 'b')!.started, undefined);
  // Nothing finished yet: the first item.
  assert.equal(courseLeft(outline, { elements: [{ items: { a: { progressState: 'NotStarted' } } }] }, 'fiqh-101', 'https://www.coursera.org')!.resumeId, 'a');
});

test('KEY-720: the course picture comes through when it is an https address, and is dropped otherwise', () => {
  const parsed = parseCourseraWebResponses([{
    elements: [{ id: '1~c1', courseId: 'c1' }, { id: '1~c2', courseId: 'c2' }],
    linked: { 'courses.v1': [
      { id: 'c1', slug: 'one', name: 'One', photoUrl: 'https://d3njjcbhbojbot.cloudfront.net/api/one.png' },
      { id: 'c2', slug: 'two', name: 'Two', photoUrl: 'javascript:alert(1)' },
    ] },
  }, { elements: [{ id: '1~c1', overall: 0.2 }, { id: '1~c2', overall: 0.5 }] }]);
  const one = parsed.find(course => course.id === 'c1');
  const two = parsed.find(course => course.id === 'c2');
  assert.equal(one?.imageUrl, 'https://d3njjcbhbojbot.cloudfront.net/api/one.png');
  assert.equal(two?.imageUrl, undefined);
});
