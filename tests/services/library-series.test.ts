import { test } from 'node:test';
import assert from 'node:assert/strict';
import Database from 'better-sqlite3';
import { runMigrations } from '../../src/main/database/migrator';
import { migrations } from '../../src/main/database/migrations';
import { SqliteWorkRepository } from '../../src/main/database/repositories/work.repository';
import { LectureSeriesRepository } from '../../src/main/database/repositories/lecture-series.repository';
import { LibrarySeriesRepository } from '../../src/main/database/repositories/library-series.repository';
import { librarySeriesEntries } from '../../src/shared/library-series';
import { filterAndSortBooks } from '../../src/renderer/components/library/library-filter-model';

function fixture(run: (works: SqliteWorkRepository, series: LectureSeriesRepository, library: LibrarySeriesRepository) => void) {
  const db = new Database(':memory:');
  db.pragma('foreign_keys=ON'); runMigrations(db, migrations);
  try { run(new SqliteWorkRepository(db), new LectureSeriesRepository(db), new LibrarySeriesRepository(db)); } finally { db.close(); }
}
const add = (works: SqliteWorkRepository, id: string, title: string, extra = {}) => works.addBook({ id, title, workType: 'lecture', bookType: 'digital', filePath: '/media/' + id + '.mp4', digitalFormat: 'mp4', ...extra });

test('library series query collapses before pagination, follows explicit order and uses the first cover', () => fixture((works, series, library) => {
  add(works, 'first', 'Lesson 10', { coverImage: '/first.png' }); add(works, 'second', 'درس ٢'); add(works, 'single', 'Single');
  const group = series.create('عِلْم Mixed course');
  series.assign('second', group.id); series.assign('first', group.id);
  const books = works.getAllWorks();
  const entries = librarySeriesEntries(books, library.list());
  assert.equal(entries.length, 2);
  const entry = entries.find(entry => entry.series)!;
  assert.equal(entry.series!.title, group.name);
  assert.deepEqual(entry.series!.items.map(item => item.id), ['second', 'first']);
  assert.equal(entry.book.coverImage, undefined, 'a later cover does not replace the first item cover');
  series.reorder(group.id, ['first', 'second']);
  assert.equal(librarySeriesEntries(books, library.list()).find(entry => entry.series)!.book.coverImage, '/first.png');
}));

test('individual query results stay individually accessible during search and hidden members stay absent', () => fixture((works, series, library) => {
  add(works, 'one', 'عِلْم Lesson 1'); add(works, 'two', 'Lesson 2');
  const group = series.create('Course'); series.assign('one', group.id); series.assign('two', group.id);
  const found = works.getPaginatedWorks({ search: 'Lesson 2' }).items;
  assert.deepEqual(librarySeriesEntries(found, library.list(), works.getAllWorks(), true).map(entry => entry.book.id), ['two']);
  works.softDeleteBook('one');
  const entries = librarySeriesEntries(works.getAllWorks(), library.list());
  assert.deepEqual(entries[0].series!.items.map(item => item.id), ['two']);
  series.remove(group.id);
  assert.equal(librarySeriesEntries(works.getAllWorks(), library.list())[0].series, undefined);
}));

test('podcast/video/lecture seriesTitle reuse existing metadata and order Arabic ordinals, preserving names', () => fixture((works, series, library) => {
  for (const type of ['podcast', 'video', 'lecture']) {
    add(works, type + '-10', 'Episode 10', { workType: type, seriesTitle: 'سلسلة Series', volumeNumber: '١٠' });
    add(works, type + '-2', 'Episode 2', { workType: type, seriesTitle: 'سلسلة Series', volumeNumber: '٢' });
  }
  add(works, 'unassigned', 'Standalone', { workType: 'podcast' });
  add(works, 'book', 'Book', { workType: 'book', seriesTitle: 'سلسلة Series' });
  const entries = librarySeriesEntries(works.getAllWorks(), library.list());
  assert.equal(entries.length, 5);
  for (const entry of entries.filter(entry => entry.series)) {
    assert.equal(entry.series!.title, 'سلسلة Series');
    assert.ok(entry.series!.items[0].id.endsWith('-2'));
    assert.ok(entry.series!.items[1].id.endsWith('-10'));
  }
}));

test('explicit membership overrides title metadata, filters still group once and empty series emit no entry', () => fixture((works, series, library) => {
  add(works, 'one', 'One', { seriesTitle: 'Metadata' }); add(works, 'two', 'Two', { seriesTitle: 'Metadata' });
  const group = series.create('Explicit'); series.create('Empty'); series.assign('two', group.id); series.assign('one', group.id);
  const books = works.getAllWorks();
  const entries = librarySeriesEntries(books.filter(book => book.id === 'one'), library.list(), books);
  assert.equal(entries.length, 1); assert.equal(entries[0].series!.title, 'Explicit');
  assert.deepEqual(entries[0].series!.items.map(item => item.id), ['two', 'one']);
}));

test('KEY-529: a series holds any material, a work is in one, and lectures go on showing their own', () => fixture((works, series, library) => {
  for (const id of ['b1', 'b2', 'b3']) works.addBook({ id, title: id, workType: 'book', bookType: 'digital' });
  add(works, 'l1', 'Lecture');
  const empty = library.create('فارغة');
  assert.deepEqual(empty.workIds, []);
  assert.equal(series.list().length, 1, 'an empty series is open to lectures too');
  const set = library.create(' Set ', ['b2', 'b1']);
  assert.equal(set.name, 'Set'); assert.deepEqual(set.workIds, ['b2', 'b1']);
  assert.deepEqual(series.list().map(item => item.id), [empty.id]);
  library.add(set.id, ['b1', 'b3']); library.reorder(set.id, ['b1', 'b2', 'b3']);
  assert.deepEqual(library.list().find(item => item.id === set.id)!.workIds, ['b1', 'b2', 'b3']);
  library.add(empty.id, ['b2', 'l1']);
  assert.deepEqual(library.list().find(item => item.id === set.id)!.workIds, ['b1', 'b3'], 'moved');
  assert.deepEqual(series.list().find(item => item.id === empty.id)!.items.map(item => item.workId), ['l1']);
  library.take(empty.id, 'b2');
  works.softDeleteBook('b3'); library.reorder(set.id, ['b1']); works.restoreBook?.('b3');
  library.rename(set.id, 'New'); library.remove(set.id);
  assert.equal(works.getAllWorks().some(book => book.id === 'b1'), true, 'its books stay');
  assert.equal(library.create('New', ['b1'], set.id).id, set.id, 'undo keeps the id');
  for (const bad of [() => library.create('  '), () => library.add(set.id, ['none']), () => library.add('x', ['b1']), () => library.reorder(set.id, ['b1', 'b1']), () => library.reorder(set.id, []), () => library.add(set.id, 'b1')]) assert.throws(bad);
}));

test('KEY-529: empty series are entries when asked, and the volumes of a set are put together', () => fixture((works, series, library) => {
  library.create('Empty');
  for (const number of [2, 1]) works.addBook({ id: 'v' + number, title: 'Volume ' + number, author: 'A', seriesTitle: 'Set', volumeNumber: String(number), workType: 'book', bookType: 'digital' });
  works.addBook({ id: 'other', title: 'Other', author: 'B', seriesTitle: 'Set', volumeNumber: '2', workType: 'book', bookType: 'digital' });
  const entries = librarySeriesEntries(works.getAllWorks(), library.list(), works.getAllWorks(), false, { empty: true });
  assert.equal(entries[0].series!.title, 'Empty'); assert.equal(entries[0].book, undefined);
  const set = entries.find(entry => entry.series?.title === 'Set')!.series!;
  assert.deepEqual(set.items.map(item => item.id), ['v1', 'v2']); assert.equal(set.seriesId, undefined);
  assert.ok(entries.some(entry => !entry.series && entry.book.id === 'other'), 'another author with the same volume');
  assert.equal(series.list().length, 1);
}));

test('KEY-927: a search keeps a series together and finds it by its name; one hit is shown itself', () => fixture((works, series, library) => {
  for (const id of ['v1', 'v2', 'v3']) add(works, id, 'مجلس ' + id, { author: 'قناة العلم' });
  add(works, 'loose', 'Loose'); library.create('مجالس فارغة');
  const group = library.create('مجالس القرآن', ['v1', 'v2', 'v3']);
  const books = works.getAllWorks(), names = new Map(library.list().flatMap(item => item.workIds.map(id => [id, item.name] as const)));
  const search = (searchQuery: string) => librarySeriesEntries(filterAndSortBooks(books, { searchQuery }, { field: 'title', direction: 'asc' }, undefined, id => names.get(id)), library.list(), books, true, { empty: title => title.includes(searchQuery) });
  const byName = search('مجالس');
  assert.deepEqual(byName.map(entry => entry.series?.title), ['مجالس فارغة', 'مجالس القرآن']);
  assert.equal(byName[1].series!.found, undefined, 'all of it');
  assert.deepEqual(search('قناة العلم').map(entry => entry.series?.seriesId), [group.id], 'the channel, not every video');
  assert.deepEqual(search('v2').map(entry => entry.series ? 'series' : entry.book.id), ['v2']);
  assert.deepEqual(search('القرآن v2').map(entry => entry.series ? 'series' : entry.book.id), ['v2'], 'words of the series and of the item together');
  const some = librarySeriesEntries(books.filter(book => ['v1', 'v3'].includes(book.id)), library.list(), books, true);
  assert.deepEqual([some.length, some[0].series!.found!.length, some[0].series!.items.length], [1, 2, 3]);
}));

test('KEY-927: one series title is one series without volume numbers, whatever the kind; one item alone is none', () => fixture((works, _series, library) => {
  const book = (id: string, extra = {}) => works.addBook({ id, title: id, workType: 'book', bookType: 'digital', seriesTitle: 'عالم المعرفة', ...extra });
  book('b1', { author: 'A' }); book('b2', { author: 'B', seriesTitle: ' عالم  المعرفة' });
  for (const id of ['a1', 'a2']) works.addBook({ id, title: id, workType: 'article', bookType: 'digital', seriesTitle: 'Essays' });
  add(works, 'alone', 'Alone', { seriesTitle: 'Only one' });
  const entries = librarySeriesEntries(works.getAllWorks(), library.list());
  assert.deepEqual(entries.map(entry => entry.series?.items.length ?? 0).sort(), [0, 2, 2]);
  // Two sets of one name: each author has a set of their own.
  for (const [id, author] of [['m1', 'X'], ['m2', 'X'], ['n1', 'Y'], ['n2', 'Y']]) book(id, { author, seriesTitle: 'Tafsir', volumeNumber: id[1] });
  const sets = librarySeriesEntries(works.getAllWorks(), library.list()).filter(entry => entry.series?.title === 'Tafsir').map(entry => entry.series!);
  assert.deepEqual(sets.map(set => set.items.map(item => item.id).join()).sort(), ['m1,m2', 'n1,n2']);
  assert.equal(new Set(sets.map(set => set.id)).size, 2);
}));
