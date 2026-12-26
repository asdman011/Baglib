import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFilm, sanitizeBounds, toWindowBounds } from '../../src/main/services/courses/coursera-embed';
import { SINGLE_INSTANCE_VIEWS, WORKSPACE_VIEWS } from '../../src/shared/workspace-tabs';
import { courseMomentUrl } from '../../src/shared/course-notes';
import { classifyCourseraWindowUrl } from '../../src/main/services/courses/coursera-personal';

// KEY-461: Coursera inside a BagLib tab.

test('placeholder bounds are rounded, clamped and refused when empty or malformed', () => {
  assert.deepEqual(sanitizeBounds({ x: 10.4, y: 20.6, width: 800.2, height: 600.5 }), { x: 10, y: 21, width: 800, height: 601 });
  assert.deepEqual(sanitizeBounds({ x: -5, y: 0, width: 99999, height: 300 }), { x: 0, y: 0, width: 16384, height: 300 });
  assert.equal(sanitizeBounds({ x: 0, y: 0, width: 0, height: 300 }), null);
  assert.equal(sanitizeBounds({ x: 0, y: 0, width: Number.NaN, height: 300 }), null);
  assert.equal(sanitizeBounds({ x: '0', y: 0, width: 10, height: 10 }), null);
  assert.equal(sanitizeBounds(null), null);
});

test('CSS-pixel bounds scale by the renderer zoom factor', () => {
  assert.deepEqual(toWindowBounds({ x: 100, y: 50, width: 400, height: 300 }, 1.25), { x: 125, y: 63, width: 500, height: 375 });
  assert.deepEqual(toWindowBounds({ x: 100, y: 50, width: 400, height: 300 }, 0), { x: 100, y: 50, width: 400, height: 300 });
});

test('Coursera is a single-instance workspace view', () => {
  assert.ok(WORKSPACE_VIEWS.includes('coursera'));
  assert.ok(SINGLE_INSTANCE_VIEWS.includes('coursera'));
});

test('the embedded view keeps the sign-in allow-list: Coursera and its sign-in providers only', () => {
  assert.equal(classifyCourseraWindowUrl('https://www.coursera.org/learn/x'), 'allow');
  assert.equal(classifyCourseraWindowUrl('https://accounts.google.com/o/oauth2'), 'allow');
  assert.equal(classifyCourseraWindowUrl('https://example.com/'), 'external');
  assert.equal(classifyCourseraWindowUrl('file:///C:/Windows'), 'deny');
  assert.equal(classifyCourseraWindowUrl('javascript:alert(1)'), 'deny');
});

test('KEY-831: the place of a lecture is taken from the page only as sound numbers, and its moment goes into the address', () => {
  assert.deepEqual(readFilm({ x: 10, y: 0, width: 640, height: 360, at: 65.4, more: 'x' }), { x: 10, y: 0, width: 640, height: 360, at: 65.4 });
  assert.equal(readFilm({ x: 0, y: 0, width: 640, height: 360, at: Number.NaN })?.at, 0);
  for (const bad of [null, 'x', {}, { x: -1, y: 0, width: 10, height: 10 }, { x: 0, y: 0, width: 0, height: 10 }, { x: 0, y: 0, width: 1e9, height: 10 }, { x: '0', y: 0, width: 10, height: 10 }]) assert.equal(readFilm(bad), null);
  assert.equal(courseMomentUrl('https://www.coursera.org/learn/a/lecture/b?t=3&x=1', 65.4), 'https://www.coursera.org/learn/a/lecture/b?t=65&x=1');
  assert.equal(courseMomentUrl('https://www.coursera.org/learn/a(b)', 0), 'https://www.coursera.org/learn/a%28b%29?t=0');
});
