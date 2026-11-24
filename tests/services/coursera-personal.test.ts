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
import {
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

test('Coursera web response parser merges memberships.v1, onDemandCourseProgresses.v1, and GraphQL', () => {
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
    return new Response(JSON.stringify({
      elements: [{ id: '1~c1', courseId: 'c1', progressPercentage: 40, completed: false }],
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
