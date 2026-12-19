import test from 'node:test';
import assert from 'node:assert/strict';
import { detailsPatch, fillDetailsLater, quickBookFromPath, samePath, splitPickedFiles } from '../../src/renderer/libs/library/open-files';
import type { BookItem } from '../../src/renderer/types/library';

test('a picked file becomes a book at once, named after the file, its type from the extension', () => {
  const book = quickBookFromPath('D:\\Books\\الرسالة للشافعي.PDF', 'Unknown', 'id-1');
  assert.equal(book.title, 'الرسالة للشافعي'); assert.equal(book.digitalFormat, 'PDF'); assert.equal(book.bookType, 'digital');
  assert.equal(book.filePath, 'D:\\Books\\الرسالة للشافعي.PDF'); assert.equal(book.author, 'Unknown');
  assert.equal(quickBookFromPath('/x/novel.htm', 'U', 'b').digitalFormat, 'HTML');
  assert.equal(quickBookFromPath('/x/old.azw', 'U', 'c').digitalFormat, 'AZW3');
});

test('files already in the Library are opened, not added again; repeats are dropped', () => {
  const inLibrary = { id: 'a', title: 'A', filePath: 'D:\\Books\\a.pdf' } as BookItem;
  assert.ok(samePath('d:/books/A.PDF', 'D:\\Books\\a.pdf'));
  const split = splitPickedFiles(['D:/books/A.pdf', 'D:\\Books\\b.epub', 'd:\\books\\B.EPUB'], [inLibrary]);
  assert.deepEqual(split.existing.map(book => book.id), ['a']);
  assert.deepEqual(split.fresh, ['D:\\Books\\b.epub']);
});

test('details read later fill only what the reader has not changed', () => {
  const first = quickBookFromPath('D:\\a.pdf', 'Unknown', 'a');
  const found = { title: 'Real title', authors: ['One', 'Two'], publisher: 'P', pagesCount: 12 };
  assert.deepEqual(detailsPatch(first, first, found, 'cover.jpg'), { title: 'Real title', author: 'One، Two', coverImage: 'cover.jpg', publisher: 'P', pagesCount: 12 });
  const edited = { ...first, title: 'My title', author: 'Me', coverImage: 'mine.jpg' };
  assert.deepEqual(detailsPatch(edited, first, found, 'cover.jpg'), { publisher: 'P', pagesCount: 12 });
});

test('the background pass reads each new book in turn and saves what it found', async () => {
  const first = quickBookFromPath('D:\\a.pdf', 'Unknown', 'a');
  const saved: BookItem[] = [];
  const calls: string[] = [];
  await fillDetailsLater([first], {
    extractOfflineMetadata: async params => { calls.push(`meta:${params.filename}`); return { title: 'Found' }; },
    extractPdfCover: async (path, page) => { calls.push(`cover:${page}`); return { success: true, coverUrl: 'c.jpg' }; },
  }, () => first, book => saved.push(book));
  assert.deepEqual(calls, ['meta:a.pdf', 'cover:1']);
  assert.equal(saved[0].title, 'Found'); assert.equal(saved[0].coverImage, 'c.jpg');
  // A failing reader leaves the book as it was.
  const untouched: BookItem[] = [];
  await fillDetailsLater([first], { extractOfflineMetadata: async () => { throw new Error('x'); } }, () => first, book => untouched.push(book));
  assert.deepEqual(untouched, []);
});
