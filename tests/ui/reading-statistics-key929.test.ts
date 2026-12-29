import { test } from 'node:test';
import assert from 'node:assert/strict';
import React, { act, createElement } from 'react';
import { createRoot } from 'react-dom/client';
import { parseHTML } from 'linkedom';
import { WorkspaceProvider } from '../../src/renderer/components/context/WorkspaceContext';
import { ReadingStatisticsModal } from '../../src/renderer/components/statistics/ReadingStatisticsModal';
import '../../src/renderer/translations';
import type { ReadingBookStat, ReadingStreakStats } from '../../src/shared/types/reading-statistics';

async function renderModal(
  lang: 'ar' | 'en',
  streak: ReadingStreakStats,
  books: ReadingBookStat[],
  run: (document: Document) => Promise<void>
) {
  const { window } = parseHTML('<html><body><div id="root"></div></body></html>');
  const globals = { React, window, document: window.document, IS_REACT_ACT_ENVIRONMENT: true };
  const previous = new Map(Object.keys(globals).map(key => [key, Object.getOwnPropertyDescriptor(globalThis, key)]));
  for (const [key, value] of Object.entries(globals)) {
    Object.defineProperty(globalThis, key, { configurable: true, writable: true, value });
  }
  Object.defineProperty(window, 'electronAPI', {
    configurable: true,
    value: {
      getAllBooks: async () => [],
      getAllNotes: async () => [],
      statistics: {
        getStreakStats: async () => streak,
        getDailyHeatmap: async () => [],
        getAllBookStats: async () => books,
      },
    },
  });
  const root = createRoot(window.document.getElementById('root')!);
  try {
    await act(async () => {
      root.render(
        createElement(
          WorkspaceProvider,
          null,
          createElement(ReadingStatisticsModal, { isOpen: true, onClose: () => {}, lang })
        )
      );
    });
    await act(async () => { await Promise.resolve(); });
    await run(window.document as unknown as Document);
  } finally {
    await act(async () => root.unmount());
    for (const [key, descriptor] of previous) {
      if (descriptor) Object.defineProperty(globalThis, key, descriptor);
      else Reflect.deleteProperty(globalThis, key);
    }
  }
}

const sampleStreak: ReadingStreakStats = {
  currentStreakDays: 3,
  longestStreakDays: 10,
  totalDaysRead: 12,
  totalReadTimeSeconds: 7200,
  totalReadPages: 1200,
  averagePagesPerHour: 60,
  averageWordsPerMinute: 200,
  subjectBreakdown: [
    { subject: 'Fiqh', timeSeconds: 3600, pagesRead: 1188, bookCount: 2 },
    { subject: 'Hadith', timeSeconds: 1800, pagesRead: 1, bookCount: 1 },
    { subject: 'Tafsir', timeSeconds: 900, pagesRead: 2, bookCount: 1 },
    { subject: 'History', timeSeconds: 900, pagesRead: 5, bookCount: 1 },
  ],
};

const sampleBooks: ReadingBookStat[] = [
  { bookId: 'b1', title: 'Book With Total', totalReadTime: 3600, totalReadPages: 261, lastOpen: 1, pages: 540 },
  { bookId: 'b2', title: 'Book Without Total', totalReadTime: 1800, totalReadPages: 261, lastOpen: 1, pages: 0 },
  { bookId: 'b3', title: 'One Page Book', totalReadTime: 600, totalReadPages: 1, lastOpen: 1, pages: 0 },
  { bookId: 'b4', title: 'Two Pages Book', totalReadTime: 600, totalReadPages: 2, lastOpen: 1, pages: 0 },
  { bookId: 'b5', title: 'Five Pages Book', totalReadTime: 600, totalReadPages: 5, lastOpen: 1, pages: 0 },
];

test('KEY-929: ReadingStatisticsModal counts pages as pages (never Books) with proper English plurals', async () => {
  await renderModal('en', sampleStreak, sampleBooks, async document => {
    const text = document.body.textContent ?? '';
    assert.ok(text.includes('261 of 540 pages'), `expected "261 of 540 pages" in: ${text}`);
    assert.ok(text.includes('261 pages'), `expected "261 pages" for book without total`);
    assert.ok(text.includes('1 page'), `expected "1 page"`);
    assert.ok(text.includes('2 pages'), `expected "2 pages"`);
    assert.ok(text.includes('5 pages'), `expected "5 pages"`);
    assert.ok(text.includes('1,188 pages'), `expected "1,188 pages" in subject breakdown`);
    assert.ok(text.includes('5 books'), `expected "5 books" in library history heading`);
    assert.equal(text.includes('Books'), false, 'must never show "Books" for pages or book count');
    assert.equal(text.includes('261 / 540'), false, 'must use "of" rather than slash');
  });
});

test('KEY-929: ReadingStatisticsModal uses Arabic digits and Arabic plural forms for pages and books', async () => {
  await renderModal('ar', sampleStreak, sampleBooks, async document => {
    const text = document.body.textContent ?? '';
    assert.ok(text.includes('٢٦١ من ٥٤٠ صفحة'), `expected "٢٦١ من ٥٤٠ صفحة" in: ${text}`);
    assert.ok(text.includes('٢٦١ صفحة'), `expected "٢٦١ صفحة" for book without total`);
    assert.ok(text.includes('صفحة واحدة'), `expected singular Arabic page form`);
    assert.ok(text.includes('صفحتان'), `expected dual Arabic page form`);
    assert.ok(text.includes('٥ صفحات'), `expected 3-10 Arabic page form`);
    assert.ok(text.includes('١٬١٨٨ صفحة'), `expected 11+ Arabic page form for 1188`);
    assert.ok(text.includes('٥ كتب'), `expected "٥ كتب" with Arabic digits for 5 books`);
    assert.equal(text.includes('261 / 540'), false);
    assert.equal(text.includes('1188 كتب'), false);
  });
});

test('KEY-929: single book uses singular form in both English and Arabic', async () => {
  const single = [sampleBooks[0]];
  await renderModal('en', sampleStreak, single, async document => {
    assert.ok((document.body.textContent ?? '').includes('1 book'));
  });
  await renderModal('ar', sampleStreak, single, async document => {
    assert.ok((document.body.textContent ?? '').includes('كتاب واحد'));
  });
});
