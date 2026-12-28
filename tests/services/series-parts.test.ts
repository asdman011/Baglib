import { test } from 'node:test';
import assert from 'node:assert/strict';
import { byPart, channelSeries, missingParts, otherParts, sameChannel, seriesName, suggestedSeries, titlePart } from '../../src/shared/series-parts';
import type { BookItem } from '../../src/shared/types/work';

const book = (id: string, title: string, more: Partial<BookItem> = {}): BookItem => ({ id, title, author: '', bookType: 'digital', categories: [], tags: [], lendingHistory: [], ...more });
const names = ['الأول', 'الثالث', 'الثاني', 'الرابع'].map(word => `ك دراسات المعايير الشرعية المجلد ${word}`);

test('KEY-529: the part is read from the title, in both languages', () => {
  const part = (title: string) => titlePart(title)?.number;
  assert.deepEqual(names.map(part), [1, 3, 2, 4]);
  assert.equal(part('ك_دراسات_المعايير_الشرعية_المجلد_الثالث.pdf'), 3);
  assert.equal(new Set(names.map(name => titlePart(name)!.base)).size, 1);
  for (const [title, number] of [['الجزء الحادي عشر من الكتاب', 11], ['فتح الباري ج2', 2], ['فتح الباري جـ ١٣', 13], ['المغني - الجزء الثاني والعشرون', 22], ['المجموع المجلد العشرون', 20],
    ['Medieval Islamic Civilization: An Encyclopedia Volume II L - Z Index', 2], ['Capital, Vol.3', 3], ['The Beginning and the End (Ep 12)', 12], ['Part Four: On war', 4], ['History, 2nd volume', 2], ['The second part of X', 2]] as const) assert.equal(part(title), number, title);
  for (const title of ['Volume', 'كتاب الصبر', '1984', 'The Book of Mill', 'المعايير الشرعية للأيوفي طبعة 2017', 'A part of me', 'جزء عم']) assert.equal(titlePart(title), null, title);
});

test('KEY-529: other parts, their name, their order and what is missing', () => {
  const books = [...names.map((name, i) => book('b' + i, name)), book('x', 'كتاب آخر المجلد الثاني'), book('lecture', names[1], { workTypeId: 'wt-lecture' }), book('gone', names[2], { deletedAt: 'today' })];
  assert.deepEqual(otherParts(books[0], books).map(item => item.id), ['b2', 'b1', 'b3']);
  assert.equal(seriesName(names[0]), 'ك دراسات المعايير الشرعية');
  assert.equal(seriesName('ك_دراسات_المعايير_الشرعية_المجلد_الأول'), 'ك دراسات المعايير الشرعية');
  assert.equal(seriesName('The Beginning and the End (Ep 1)'), 'The Beginning and the End');
  assert.equal(seriesName('1984'), '1984');
  const [only, ...rest] = suggestedSeries(books, new Set());
  assert.equal(rest.length, 0); assert.deepEqual(only.items.map(item => item.id), ['b0', 'b2', 'b1', 'b3']);
  assert.deepEqual(suggestedSeries(books, new Set(['b0', 'b1', 'b2'])), []);
  assert.deepEqual(missingParts([books[0], books[3]]), [2, 3]);
  assert.deepEqual(missingParts([books[0]]), []);
  assert.deepEqual(missingParts([books[0], books[3], book('n', 'بلا رقم')]), [3], 'one without a number stands for the first gap');
  assert.deepEqual(missingParts([book('n', 'One'), book('m', 'Two')]), []);
  assert.deepEqual(missingParts([]), []);
  assert.deepEqual(missingParts([book('x1', 'Lesson 1', { workTypeId: 'wt-lecture' }), book('x9', 'Lesson 9', { workTypeId: 'wt-lecture' })]), [], 'only books have gaps');
  assert.deepEqual(missingParts([book('t', 'x', { volumeNumber: '٢', totalVolumes: 3 })]), [1, 3]);
  assert.ok(byPart(book('a', 'Item 2'), book('b', 'Item 10')) < 0);
  assert.deepEqual(otherParts(book('s', 'ab'), [book('t', 'ab part 2')]), [], 'a name too short says nothing');
});

test('KEY-927: videos of one channel that were added one by one are offered as a series', () => {
  const video = (id: string, author: string, more: Partial<BookItem> = {}) => book(id, 'Video ' + id, { author, workType: 'lecture', workTypeId: 'wt-lecture', onlineSource: 'YouTube', ...more });
  const books = [video('1', 'قناة العلم'), video('2', 'قناة العلم '), video('3', 'قناة العلم'), video('4', 'Other'), video('5', 'Other'), book('6', 'Book', { author: 'قناة العلم' }), video('7', 'قناة العلم', { deletedAt: 'today' })];
  assert.deepEqual(channelSeries(books, new Set()).map(group => [group.name, group.items.length]), [['قناة العلم', 3]]);
  assert.deepEqual(channelSeries(books, new Set(['1'])), [], 'two are too few');
  assert.deepEqual(sameChannel(books[0], books, new Set(['3'])).map(item => item.id), ['2']);
  assert.deepEqual(sameChannel(books[5], books, new Set()), [], 'a book has no channel');
});
