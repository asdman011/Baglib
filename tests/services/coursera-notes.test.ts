import { test } from 'node:test';
import assert from 'node:assert/strict';
import { courseNoteMarkdown, courseNoteId, lectureUrl, parseCourseraNotes, readCourseraNotes } from '../../src/main/services/courses/coursera-notes';
import { courseraNewWindow } from '../../src/main/services/courses/coursera-personal';
import { courseNoteMoment, courseSlugOf, isCourseraPage } from '../../src/shared/course-notes';

const element = (id: string, over: Record<string, unknown> = {}, definition: Record<string, unknown> = {}) => ({
  id, userText: 'ملاحظة', createdAt: 1764460000000, updatedAt: 1764460000000, ...over,
  details: { typeName: 'video', definition: { itemId: 'i1', itemName: 'الدرس [1]', noteStartTs: 65000, noteEndTs: 100000, snapshotUrl: 'https://s3.example.org/a.png?sig=1', transcriptText: 'words\nmore', ...definition } },
});

test('KEY-507: a Coursera note has its text, moment, marked words and snapshot', () => {
  const [note] = parseCourseraNotes({ elements: [element('u~c~1')] });
  assert.deepEqual([note.text, note.start, note.end, note.transcript, note.snapshotUrl], ['ملاحظة', 65, 100, 'words\nmore', 'https://s3.example.org/a.png?sig=1']);
  assert.equal(courseNoteMarkdown(note, 'a-b', 'دورة', '![x](baglib-image:y)'), '[▶ الدرس 1 · 1:05–1:40](https://www.coursera.org/learn/a-b/lecture/i1?t=65)\n\n![x](baglib-image:y)\n\n> words\n> more\n\nملاحظة');
  assert.deepEqual(parseCourseraNotes({ elements: [element('e', { userText: '' }, { transcriptText: '', snapshotUrl: '' }), null, { id: 3 }] }), [], 'nothing in it');
  assert.equal(parseCourseraNotes({ elements: [element('r', { userText: { typeName: 'cml', definition: { value: '<co-content><text>a &lt; b</text><text>c</text></co-content>' } } })] })[0].text, 'a < b\nc');
  assert.equal(parseCourseraNotes({ elements: [element('j', {}, { snapshotUrl: 'javascript:alert(1)' })] })[0].snapshotUrl, '');
  assert.match(courseNoteId('u~c~1'), /^coursera-[0-9a-f]{32}$/u);
  assert.equal(lectureUrl('a', '', null), 'https://www.coursera.org/learn/a/home/notes');
  assert.equal(courseNoteMoment(3725, null), '1:02:05');
});

test('KEY-507: every page of notes is read, and a refusal is not taken for "no notes"', async () => {
  const asked: string[] = [];
  const answer = (body: unknown, status = 200, type = 'application/json') => new Response(JSON.stringify(body), { status, headers: { 'content-type': type } });
  const pages = async (url: string) => { asked.push(url); const start = Number(new URL(url).searchParams.get('start')); return answer(start === 0 ? { elements: [element('1')], paging: { next: '1', total: 2 } } : { elements: [element('2')], paging: { total: 2 } }); };
  assert.equal((await readCourseraNotes(pages, 'https://www.coursera.org', 'c', 0))?.length, 2);
  assert.equal(asked.length, 2);
  await assert.rejects(readCourseraNotes(async () => answer({}, 403), 'https://www.coursera.org', 'c', 0), /sign-in-required/u);
  assert.equal(await readCourseraNotes(async () => answer('<html>', 200, 'text/html'), 'https://www.coursera.org', 'c', 0), null);
});

test('KEY-507: a new window is the same tab, except for signing in', () => {
  assert.equal(courseraNewWindow('https://www.coursera.org/learn/a/lecture/x'), 'same-page');
  assert.equal(courseraNewWindow('https://accounts.google.com/o/oauth2'), 'window');
  assert.equal(courseraNewWindow('https://accounts.coursera.org/x'), 'window');
  assert.equal(courseraNewWindow('https://example.com/'), 'external');
  assert.equal(courseraNewWindow('javascript:alert(1)'), 'deny');
  assert.ok(isCourseraPage('https://www.coursera.org/learn/a') && !isCourseraPage('https://www.coursera.org.evil.org/'));
  assert.equal(courseSlugOf('[x](https://www.coursera.org/learn/machine-learning/lecture/1)'), 'machine-learning');
});
