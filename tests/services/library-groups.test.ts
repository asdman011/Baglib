import { test } from 'node:test';
import assert from 'node:assert/strict';
import { NO_GROUP, SORT_FIELDS, defaultDirection, groupBooks, isGrouped, pageGroups } from '../../src/shared/library-groups';
import { lastOpened } from '../../src/shared/recent-books';
import { filterAndSortBooks } from '../../src/renderer/components/library/library-filter-model';
import type { BookItem } from '../../src/shared/types/work';

const book = (id: string, more: Partial<BookItem> = {}): BookItem => ({ id, title: id, author: '', bookType: 'digital', categories: [], tags: [], lendingHistory: [], ...more });
const shape = (groups: { key: string; books: BookItem[] }[]) => groups.map(group => [group.key, group.books.map(item => item.id).join('')]);

test('KEY-530: a list for each tag, topic, author, status, type and format; what says nothing comes last', () => {
  const books = [book('b', { tags: ['#فقه', 'Law', '#new'], author: 'زيد', readingStatus: 'completed', digitalFormat: 'PDF', publicationYear: '2001' }),
    book('a', { tags: ['law'], author: 'أحمد', readingStatus: 'reading', digitalFormat: 'EPUB', workType: 'lecture', publicationYear: 1999 }),
    book('c', { author: 'Unknown Author', bookType: 'physical', categories: ['cat'], primaryCategory: { id: 'p', nameAr: 'الفقه', nameEn: 'Fiqh' } })];
  assert.deepEqual(shape(groupBooks(books, 'tags', 'asc', 'ar')).slice(-1), [[NO_GROUP, 'c']]);
  assert.equal(groupBooks(books, 'tags', 'asc', 'en').find(group => group.key === 'law')!.books.length, 2);
  assert.deepEqual(shape(groupBooks(books, 'author', 'asc', 'ar')).map(item => item[1]), ['a', 'b', 'c']);
  assert.deepEqual(shape(groupBooks(books, 'author', 'desc', 'ar')).map(item => item[1]), ['b', 'a', 'c']);
  assert.deepEqual(shape(groupBooks(books, 'status', 'asc', 'ar')), [['reading', 'a'], ['unread', 'c'], ['completed', 'b']]);
  assert.equal(groupBooks(books, 'workType', 'asc', 'en').length, 2);
  assert.deepEqual(shape(groupBooks(books, 'format', 'asc', 'en')).map(item => item[0]), ['paper', 'epub', 'pdf']);
  assert.deepEqual(shape(groupBooks(books, 'year', 'desc', 'en')), [['2001', 'b'], ['1999', 'a'], [NO_GROUP, 'c']]);
  const topics = groupBooks(books, 'category', 'asc', 'en', [{ id: 'cat', nameAr: 'تصنيف', nameEn: 'Topic' }]);
  assert.deepEqual(topics.map(group => group.label), ['Fiqh', 'Topic', '']);
  for (const field of SORT_FIELDS) assert.ok(!isGrouped(field) || groupBooks(books, field, defaultDirection(field), 'ar').reduce((sum, group) => sum + group.books.length, 0) >= 3, field);
});

test('KEY-530: pages of lists, and a closed list takes no place', () => {
  const groups = ['a', 'b', 'c'].map(key => ({ key, label: key, entries: [1, 2, 3] }));
  const page = (number: number, closed: string[] = []) => { const result = pageGroups(groups, new Set(closed), number, 4); return [result.pages, result.groups.map(group => group.key + group.entries.length).join(' ')]; };
  assert.deepEqual(page(1), [3, 'a3 b1']);
  assert.deepEqual(page(2), [3, 'b2 c2']);
  assert.deepEqual(page(3), [3, 'c1']);
  assert.deepEqual(page(9), [3, 'c1']);
  assert.deepEqual(page(1, ['b']), [2, 'a3 b0 c1']);
  assert.deepEqual(page(2, ['b']), [2, 'c2']);
  assert.deepEqual(page(1, ['a', 'b', 'c']), [1, 'a0 b0 c0']);
  assert.deepEqual(pageGroups([], new Set(), 1, 4), { pages: 1, groups: [] });
});

test('KEY-530: sorting by the last opening and by pages', () => {
  const books = [book('a', { pagesCount: 5 }), book('b', { pagesCount: 50 }), book('c')];
  const times = lastOpened([{ workId: 'a', lastOpenedAt: 1 }, { workId: 'a', lastOpenedAt: 9 }, { workId: 'b', lastOpenedAt: 5 }, { workId: 'c', lastOpenedAt: NaN }]);
  assert.deepEqual(filterAndSortBooks(books, {}, { field: 'opened', direction: 'desc' }, times).map(item => item.id), ['a', 'b', 'c']);
  assert.deepEqual(filterAndSortBooks(books, {}, { field: 'pages', direction: 'desc' }).map(item => item.id), ['b', 'a', 'c']);
});
