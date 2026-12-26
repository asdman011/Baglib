import { test } from 'node:test';
import assert from 'node:assert/strict';
import { filedShots, lectureNoteParts, shotsAsPictures } from '../../src/shared/lecture-note';
import { courseNoteOwnWords } from '../../src/shared/course-notes';
import { firstRows, lectureGroups, readFolded, lectureLength, lectureToGoOn, nextInSeries } from '../../src/renderer/components/lectures/lecture-list';
import { lectureRows, matches, notesOfLecture, saidAt, timelineParts } from '../../src/renderer/components/lectures/lecture-notes';
import type { Lecture } from '../../src/shared/lectures';
import type { LectureSeries } from '../../src/shared/lecture-series';
import type { StudyNote } from '../../src/shared/study-notes';

// KEY-823: what the lecture page and all lectures are made of.
const ONE = '11111111-1111-4111-8111-111111111111', OTHER = '22222222-2222-4222-8222-222222222222', SHOT = '33333333-3333-4333-8333-333333333333';
const lecture = (id: string, more: Partial<Lecture> = {}): Lecture => ({ id, title: id, path: `D:/${id}.mp4`, kind: 'video', sections: [], sectionSource: 'none', addedAt: '', ...more });
const series = (id: string, items: string[]): LectureSeries => ({ id, name: `Series ${id}`, autoplayNext: false, createdAt: '', updatedAt: '', items: items.map(workId => ({ workId, title: workId, completed: false })) });
const note = (id: string, content: string): StudyNote => ({ id, title: id, content, aliases: [], tags: [], createdAt: '', updatedAt: '', revision: 1 } as unknown as StudyNote);
const cues = [0, 5, 10, 15].map(start => ({ start, end: start + 4, text: `عِلْم ${start}` }));

test('KEY-823: the sentence is the last one that has begun', () => {
  assert.deepEqual([-1, 0, 4.5, 5, 12, 99].map(at => saidAt(cues, at)), [-1, 0, 0, 1, 2, 3]);
  assert.equal(saidAt([], 4), -1);
});

test('KEY-823: notes of a lecture, by moment, with their picture and only their own words', () => {
  const notes = [note('b', `[[media:${ONE}:12|One · 0:12]]\n\nlate`), note('a', `![[media:${ONE}:3:${SHOT}|One · 0:03]]\n\nearly`), note('x', `[[media:${OTHER}:3|Other]]\n\nno`), note('m', `Both [[media:${ONE}:4|a]] and [[media:${ONE}:9|b]] here`)];
  const found = notesOfLecture(notes, ONE);
  assert.deepEqual(found.map(entry => [entry.note.id, entry.seconds, entry.simple]), [['a', 3, true], ['m', 4, false], ['m', 9, false], ['b', 12, true]]);
  assert.equal(found[0].shot, `${SHOT}`); assert.equal(found[0].words, 'early'); assert.ok(!found[1].words.includes('media:'));
});

test('KEY-823: sections, sentences and notes stand in the order they are heard', () => {
  const found = notesOfLecture([note('a', `[[media:${ONE}:7|x]]\n\nmine`)], ONE), sections = [{ title: 'First', start: 0 }, { title: 'Second', start: 10 }];
  assert.deepEqual(lectureRows('said', cues, sections, found, '').map(row => row.key), ['s-0', 'c-0', 'c-1', 'n-a-7', 's-1', 'c-2', 'c-3']);
  assert.deepEqual(lectureRows('notes', cues, sections, found, '').map(row => row.key), ['n-a-7']);
  // Diacritics are not needed to find a sentence; the names of the sections are left out while one searches.
  assert.deepEqual(lectureRows('said', cues, sections, found, 'علم 1').map(row => row.key), ['c-2', 'c-3']);
  assert.deepEqual(lectureRows('said', [], sections, found, '').map(row => row.key), ['s-0', 'n-a-7', 's-1']);
});

test('KEY-823: the timeline is split where the sections begin', () => {
  assert.deepEqual(timelineParts([{ title: 'B', start: 20 }], 100, 60).map(part => [part.title, part.start, part.length, part.done]), [['', 0, 20, 1], ['B', 20, 80, .5]]);
  assert.equal(timelineParts([], 100, 25)[0].done, .25);
  assert.equal(timelineParts([{ title: 'late', start: 500 }], 100, 0).length, 1);
  assert.equal(timelineParts([], 0, 0).length, 1);
});

test('KEY-823: groups, filters and what comes next', () => {
  const all = [lecture('a', { completed: true }), lecture('b'), lecture('c'), lecture('lone', { title: 'Lone talk' })], groups = [series('1', ['b', 'a', 'gone']), series('2', [])];
  const base = { order: 'series' as const, shown: 'all' as const, noted: (id: string) => id === 'c', fits: matches(''), searching: false };
  const shown = lectureGroups(all, groups, base);
  assert.deepEqual(shown.map(group => [group.series?.id ?? null, group.lectures.map(item => item.id), group.heard, group.total]), [['1', ['b', 'a'], 1, 2], ['2', [], 0, 0], [null, ['c', 'lone'], 0, 2]]);
  assert.equal(nextInSeries(shown[0]), 'b'); assert.equal(nextInSeries(shown[2]), null);
  assert.deepEqual(lectureGroups(all, groups, { ...base, shown: 'heard' }).map(group => group.lectures.map(item => item.id)), [['a']]);
  assert.deepEqual(lectureGroups(all, groups, { ...base, shown: 'noted' }).map(group => group.lectures.map(item => item.id)), [['c']]);
  assert.deepEqual(lectureGroups(all, groups, { ...base, fits: matches('series 1'), searching: true }).map(group => group.lectures.length), [2]);
  assert.deepEqual(lectureGroups(all, groups, { ...base, order: 'title' })[0].lectures.map(item => item.id), ['a', 'b']);
});

test('KEY-823: going on: the last one heard, or the one after it', () => {
  const groups = [series('1', ['a', 'b'])];
  assert.equal(lectureToGoOn([lecture('a'), lecture('b')], groups), null);
  const a = lecture('a', { lastPlayedAt: '2026-12-02', position: 30 }), b = lecture('b', { lastPlayedAt: '2026-12-01', position: 0 });
  assert.deepEqual([lectureToGoOn([a, b], groups)?.lecture.id, lectureToGoOn([a, b], groups)?.begun], ['a', true]);
  assert.deepEqual([lectureToGoOn([{ ...a, completed: true }, b], groups)?.lecture.id, lectureToGoOn([{ ...a, completed: true }, b], groups)?.begun], ['b', false]);
  assert.equal(lectureToGoOn([{ ...a, completed: true }, { ...b, completed: true }], groups), null);
});

test('KEY-823: lengths in the words and numbers of the language', () => {
  assert.equal(lectureLength(20, 'en'), '1 min'); assert.equal(lectureLength(72 * 60, 'en'), '1 hr 12 min'); assert.equal(lectureLength(3600, 'en'), '1 hr');
  assert.match(lectureLength(18 * 60, 'ar'), /١٨/u);
});

test('KEY-831: a long series shows two rows, and one that is hardly longer is shown whole', () => {
  assert.deepEqual([[100, 4], [100, 1], [9, 4], [10, 4], [3, 4], [0, 4]].map(([total, columns]) => firstRows(total, columns)), [8, 3, 9, 8, 3, 0]);
  assert.deepEqual([null, '["a","b"]', '{"a":1}', 'nonsense', '["a",2]'].map(readFolded), [[], ['a', 'b'], [], [], ['a']]);
});

test('KEY-831: a picture of a lecture is a picture of its note, also in notes from before', () => {
  const old = `![[media:${ONE}:34:${SHOT}|A talk · 0:34]]\n\nThis board`;
  assert.deepEqual(filedShots(old), [SHOT]);
  assert.equal(shotsAsPictures(old, () => undefined), old, 'its file is gone: nothing changes');
  const now = shotsAsPictures(old, () => ({ id: 'pic1', width: 640, height: 360 }));
  assert.equal(now, `[[media:${ONE}:34|A talk · 0:34]]\n\n![0:34|640x360](baglib-image:pic1)\n\nThis board`);
  assert.equal(shotsAsPictures(now, () => ({ id: 'other', width: 1, height: 1 })), now, 'only once');
  const parts = lectureNoteParts(now, ONE)!;
  assert.equal(parts.words, 'This board');
  assert.equal(parts.moment + parts.words, now, 'the words are edited, the picture stays');
  const [entry] = notesOfLecture([{ id: 'n', title: '', content: now, aliases: [], tags: [], createdAt: '', updatedAt: '' } as StudyNote], ONE);
  assert.deepEqual([entry.seconds, entry.picture?.id, entry.shot, entry.words, entry.simple], [34, 'pic1', undefined, 'This board', true]);
  assert.equal(lectureNoteParts(`[[media:${ONE}:3|x]]\n\nonly words`, ONE)?.words, 'only words');
  assert.equal(courseNoteOwnWords('![0:01|64x36](baglib-image:a)\n[▶ 0:01](https://www.coursera.org/learn/a?t=1)\nmy words'), 'my words');
});
