import { test } from 'node:test';
import assert from 'node:assert/strict';
import { cleanShelfFilters, hasFilters, moveShelf, readShelves, sameFilters, saveShelf, shelfState, type LibraryShelf } from '../../src/shared/library-shelves';
import { filterAndSortBooks } from '../../src/renderer/components/library/library-filter-model';
import type { BookItem } from '../../src/shared/types/work';

const shelf = (id: string, name: string, filters: LibraryShelf['filters']): LibraryShelf => ({ id, name, filters, sort: null });

test('KEY-517: a shelf keeps only what narrows the library', () => {
  assert.deepEqual(cleanShelfFilters({ searchQuery: '  ', selectedTopics: [], selectedFormat: 'ALL', selectedAuthors: ['ابن تيمية', 'ابن تيمية', 3], selectedReadingStatus: 'reading', other: 'x' }), { selectedReadingStatus: 'reading', selectedAuthors: ['ابن تيمية'] });
  assert.equal(hasFilters({ selectedFormat: 'ALL', selectedTopics: [] }), false);
  assert.equal(sameFilters({ selectedTopics: ['a', 'b'], selectedFormat: 'ALL' }, { selectedTopics: ['b', 'a'] }), true);
  assert.equal(sameFilters({ selectedTopics: ['a'] }, { selectedTopics: ['b'] }), false);
  assert.deepEqual(shelfState({ selectedFormat: 'PDF' }).selectedTopics, []);
  assert.equal(shelfState({ selectedFormat: 'PDF' }).selectedReadingStatus, 'ALL');
});

test('KEY-517: shelves are read back safely, saved, renamed and moved', () => {
  let shelves = saveShelf([], shelf('a', '  قيد   القراءة ', { selectedReadingStatus: 'reading' }));
  shelves = saveShelf(shelves, shelf('b', 'PDF', { selectedFormat: 'PDF' }));
  assert.deepEqual(shelves.map(item => item.name), ['قيد القراءة', 'PDF']);
  assert.deepEqual(saveShelf(shelves, { ...shelves[1], name: 'Files' }).map(item => item.name), ['قيد القراءة', 'Files']);
  assert.deepEqual(moveShelf(shelves, 'b', -1).map(item => item.id), ['b', 'a']);
  assert.deepEqual(moveShelf(shelves, 'a', -1).map(item => item.id), ['a', 'b']);
  assert.deepEqual(readShelves([{ id: '../x', name: 'x', filters: { selectedFormat: 'PDF' } }, { id: 'n', name: ' ', filters: { selectedFormat: 'PDF' } }, { id: 'e', name: 'empty', filters: {} }, null, 4]), []);
  assert.deepEqual(readShelves('broken'), []);
  assert.deepEqual(readShelves([{ id: 'a', name: 'A', filters: { selectedFormat: 'PDF' }, sort: { field: 'evil', direction: 'asc' } }])[0].sort, null);
});

test('KEY-517: a shelf holds what fits it now', () => {
  const book = (id: string, extra: Partial<BookItem>) => ({ id, title: id, author: '', bookType: 'digital', ...extra }) as BookItem;
  const books = [book('1', { digitalFormat: 'PDF', readingStatus: 'reading' } as Partial<BookItem>), book('2', { digitalFormat: 'EPUB', readingStatus: 'reading' } as Partial<BookItem>), book('3', { digitalFormat: 'PDF', readingStatus: 'unread' } as Partial<BookItem>)];
  const inShelf = (filters: LibraryShelf['filters']) => filterAndSortBooks(books, filters, { field: 'title', direction: 'asc' }).map(item => item.id);
  assert.deepEqual(inShelf({ selectedFormat: 'PDF' }), ['1', '3']);
  assert.deepEqual(inShelf({ selectedFormat: 'PDF', selectedReadingStatus: 'reading' }), ['1']);
});
