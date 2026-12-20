import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import type { BookItem } from '../../src/renderer/types/library';
import { enqueueMissingCoverBackfill, isPageCoverBackfillCandidate } from '../../src/renderer/libs/library/cover-backfill';

function makeBook(index: number, overrides: Partial<BookItem> = {}): BookItem {
  return {
    id: `book-${index}`,
    title: `Book ${index}`,
    author: `Author ${index}`,
    bookType: 'digital',
    digitalFormat: 'PDF',
    filePath: `C:\\library\\book-${index}.pdf`,
    readingStatus: 'unread',
    readingProgress: 0,
    categories: [],
    tags: [],
    lendingHistory: [],
    ...overrides,
  };
}

describe('KEY-759 cover backfill updates in place without full library reloads', () => {
  it('backfills 40 PDF/DOCX and lecture covers in place with zero full library reloads', async () => {
    const books: BookItem[] = Array.from({ length: 40 }, (_, i) =>
      i % 10 === 0
        ? makeBook(i, { digitalFormat: 'MP4', filePath: `C:\\library\\lecture-${i}.mp4` })
        : makeBook(i, { digitalFormat: i % 2 === 0 ? 'PDF' : 'DOCX', filePath: `C:\\library\\doc-${i}.${i % 2 === 0 ? 'pdf' : 'docx'}` })
    );

    let fullReloads = 0;
    const persistedIds: string[] = [];
    const patchedIds: string[] = [];
    const attempted = new Set<string>();
    const queueRef = { current: Promise.resolve() };

    const patchBookInPlace = (bookId: string, patch: Partial<BookItem>) => {
      patchedIds.push(bookId);
      const idx = books.findIndex((b) => b.id === bookId);
      if (idx >= 0) books[idx] = { ...books[idx], ...patch };
    };

    const queued = enqueueMissingCoverBackfill(books, attempted, queueRef, {
      lecturesApi: {
        embeddedCover: async (id) => `baglib-cover://lecture/${id}.png`,
        saveCoverFrame: async () => null,
      },
      extractPdfCover: async (filePath) => ({ success: true, coverUrl: `baglib-cover://page/${filePath}.png` }),
      persistBook: async (book) => {
        persistedIds.push(book.id);
        return book;
      },
      patchBookInPlace,
      getLatestBook: (id) => books.find((b) => b.id === id),
    });

    assert.equal(queued, 40);
    await queueRef.current;

    // Zero full library reloads were triggered.
    assert.equal(fullReloads, 0);
    assert.equal(patchedIds.length, 40);
    assert.equal(persistedIds.length, 36); // 40 total - 4 MP4 lectures
    for (const book of books) {
      assert.ok(book.coverImage && book.coverImage.startsWith('baglib-cover://'), `expected cover on ${book.id}`);
    }

    // Re-running after covers are populated queues nothing.
    const secondRun = enqueueMissingCoverBackfill(books, attempted, queueRef, {
      lecturesApi: { embeddedCover: async () => null, saveCoverFrame: async () => null },
      extractPdfCover: async () => {
        fullReloads += 1;
        return { success: true, coverUrl: 'should-not-run' };
      },
      persistBook: async () => undefined,
      patchBookInPlace,
      getLatestBook: (id) => books.find((b) => b.id === id),
    });
    assert.equal(secondRun, 0);
    assert.equal(fullReloads, 0);
  });

  it('preserves concurrent user edits and skips user_override or manually covered books', async () => {
    const books: BookItem[] = [
      makeBook(1, { title: 'Original Title' }),
      makeBook(2, {
        metadataProvenance: {
          primaryProvider: 'manual',
          discoveredAt: '2026-12-20T00:00:00Z',
          method: 'manual',
          confidence: 1,
          fieldSources: { coverImage: { source: 'manual_cover_selection', status: 'user_override', confidence: 1 } },
        },
      }),
      makeBook(3),
    ];

    assert.equal(isPageCoverBackfillCandidate(books[0]), true);
    assert.equal(isPageCoverBackfillCandidate(books[1]), false);

    const persisted: BookItem[] = [];
    const attempted = new Set<string>();
    const queueRef = { current: Promise.resolve() };

    enqueueMissingCoverBackfill(books, attempted, queueRef, {
      extractPdfCover: async (filePath) => {
        if (filePath.includes('book-1')) {
          // User renames book-1 while cover extraction is in flight
          books[0] = { ...books[0], title: 'User Renamed Title' };
        }
        if (filePath.includes('book-3')) {
          // User manually selects a cover while extraction is in flight
          books[2] = { ...books[2], coverImage: 'manual-cover.png' };
        }
        return { success: true, coverUrl: `generated-${filePath}.png` };
      },
      persistBook: async (book) => {
        persisted.push(book);
        return book;
      },
      patchBookInPlace: (bookId, patch) => {
        const idx = books.findIndex((b) => b.id === bookId);
        if (idx >= 0) books[idx] = { ...books[idx], ...patch };
      },
      getLatestBook: (id) => books.find((b) => b.id === id),
    });

    await queueRef.current;

    // book-1 persisted with the latest user-edited title + generated cover
    assert.equal(persisted.length, 1);
    assert.equal(persisted[0].id, 'book-1');
    assert.equal(persisted[0].title, 'User Renamed Title');
    assert.equal(persisted[0].coverImage, 'generated-C:\\library\\book-1.pdf.png');
    assert.equal(books[0].title, 'User Renamed Title');
    assert.equal(books[0].coverImage, 'generated-C:\\library\\book-1.pdf.png');

    // book-2 (user_override) was never queued; book-3 kept user's manual cover
    assert.equal(books[1].coverImage, undefined);
    assert.equal(books[2].coverImage, 'manual-cover.png');
  });
});
