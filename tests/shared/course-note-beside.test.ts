import { test } from 'node:test';
import assert from 'node:assert/strict';
import { courseNoteLead, courseNoteOfPage, coursePageName, courseSlugOf, splitCourseNote } from '../../src/shared/course-notes';

// KEY-824: a note written beside a course page.
const url = 'https://www.coursera.org/learn/history/lecture/x1/intro';

test('KEY-824: a note beside a course is the words of the page, the page, then one\'s own words', () => {
  const lead = courseNoteLead(' العصبية رابطة.\n\nSecond line ', 'Intro', url), content = `${lead}\n\nmine\n\n> my own quote`;
  assert.equal(lead, `> العصبية رابطة.\n>\n> Second line\n— [Intro](${url})`);
  assert.deepEqual(splitCourseNote(content), { lead, words: 'mine\n\n> my own quote', url });
  assert.equal(courseSlugOf(content), 'history', 'it is among the notes of its course');
  assert.equal(courseNoteLead('', 'Intro', url), `— [Intro](${url})`);
  assert.deepEqual(splitCourseNote(`— [Intro](${url})`)?.words, '');
  assert.equal(splitCourseNote(courseNoteLead('', 'A', 'https://a.org/x_(y)'))?.url, 'https://a.org/x_%28y%29');
});

test('KEY-824: other notes are not taken for one', () => {
  for (const content of ['', 'plain words', '> a quote alone', `[Intro](${url}) words`, `mine\n— [Intro](${url})`]) assert.equal(splitCourseNote(content), null, content);
});

test('KEY-824: the notes of a page, whatever its address ends with', () => {
  const content = `${courseNoteLead('', 'Intro', `${url}?t=4`)}\n\nmine`;
  assert.ok(courseNoteOfPage(content, `${url}/#top`));
  assert.ok(!courseNoteOfPage(content, 'https://www.coursera.org/learn/history'));
  assert.ok(!courseNoteOfPage(content, '')); assert.ok(!courseNoteOfPage('words', url));
});

test('KEY-824: the site\'s name is left out of the page\'s', () => {
  assert.equal(coursePageName('Intro - Week 1 | Coursera'), 'Intro - Week 1'); assert.equal(coursePageName('[A] المقدمة'), 'A المقدمة'); assert.equal(coursePageName('Coursera'), 'Coursera');
});
