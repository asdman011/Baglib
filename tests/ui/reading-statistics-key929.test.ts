import { test } from 'node:test';
import assert from 'node:assert/strict';
import React, { act, createElement } from 'react';
import { createRoot } from 'react-dom/client';
import { parseHTML } from 'linkedom';
import { WorkspaceProvider } from '../../src/renderer/components/context/WorkspaceContext';
import { BooksReadList } from '../../src/renderer/components/statistics/BooksReadList';
import { openStatisticsAtBooks, takeStatisticsAtBooks } from '../../src/renderer/components/statistics/open-statistics';
import { rangeStartSeconds } from '../../src/shared/statistics-workspace';
import '../../src/renderer/translations';
import type { ReadingBookStat, ReadingStreakStats } from '../../src/shared/types/reading-statistics';

const asked: (number | undefined)[] = [];

async function renderList(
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
        getAllBookStats: async (since?: number) => { asked.push(since); return books; },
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
          createElement(BooksReadList, { range: 'week', today: '2026-12-29', streak })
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

test('STA-02: the books stand with their time and their pages, most time first', async () => {
  await renderList(sampleStreak, [...sampleBooks].reverse(), async document => {
    const rows = [...document.querySelectorAll('[data-statistics-book]')].map(row => row.textContent ?? '');
    assert.equal(rows.length, 5);
    assert.ok(rows[0].includes('Book With Total') && rows[0].includes('ساعة') && rows[0].includes('٢٦١ من ٥٤٠ صفحة'), rows[0]);
    assert.ok(rows.some(row => row.includes('Book Without Total') && row.includes('٢٦١ صفحة')));
    assert.ok(rows.some(row => row.includes('One Page Book') && row.includes('صفحة واحدة')));
    assert.ok((document.querySelector('[data-statistics-books]')?.textContent ?? '').includes('٦٠'), 'pages an hour');
  });
});

test('STA-02: a book read to its last page says so, and the list keeps to the chosen time', async () => {
  asked.length = 0;
  await renderList(sampleStreak, [{ ...sampleBooks[0], totalReadPages: 560 }], async document => {
    assert.ok((document.body.textContent ?? '').includes('قُرئ إلى آخره'));
  });
  assert.deepEqual(asked, [rangeStartSeconds('week', '2026-12-29')]);
  assert.equal(rangeStartSeconds('week', '2026-12-29'), new Date(2026, 11, 23).getTime() / 1000);
  assert.equal(rangeStartSeconds('all', '2026-12-29'), undefined);
});

test('STA-02: the Library and Home open Statistics at the books, once', () => {
  const kept = new Map<string, string>();
  const before = Object.getOwnPropertyDescriptor(globalThis, 'window');
  Object.defineProperty(globalThis, 'window', { configurable: true, value: { sessionStorage: { getItem: (key: string) => kept.get(key) ?? null, setItem: (key: string, value: string) => { kept.set(key, value); }, removeItem: (key: string) => { kept.delete(key); } } } });
  try {
    openStatisticsAtBooks();
    assert.equal(takeStatisticsAtBooks(), true);
    assert.equal(takeStatisticsAtBooks(), false);
  } finally {
    if (before) Object.defineProperty(globalThis, 'window', before); else Reflect.deleteProperty(globalThis, 'window');
  }
});
