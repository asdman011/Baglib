import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import React, { act, createElement } from 'react';
import { createRoot } from 'react-dom/client';
import { parseHTML } from 'linkedom';
import {
  filterAndSortBooks,
  getNormalizedBookSearchText,
  matchesSearchQuery,
  type LibrarySortState,
} from '../../src/renderer/components/library/library-filter-model';
import {
  getNormalizedStudyNoteSearchText,
  matchesStudyNoteTokens,
  matchesStudyQuery,
  tokenizeStudyQuery,
  type StudyNote,
} from '../../src/shared/study-notes';
import { SEARCH_DEBOUNCE_MS, useDebouncedSearchQuery } from '../../src/renderer/hooks/useDebouncedValue';
import type { BookItem } from '../../src/shared/types/work';

const DEFAULT_SORT: LibrarySortState = { field: 'newest', direction: 'desc' };

function rawBookSearchable(b: BookItem): string {
  return [
    b.title,
    b.author,
    b.publisher,
    b.edition,
    b.publicationYear,
    b.isbn,
    b.shelf,
    b.room,
    b.digitalFormat,
    b.bookType,
    b.readingStatus,
    ...(Array.isArray(b.categories) ? b.categories : []),
    b.primaryCategory?.nameAr,
    b.primaryCategory?.nameEn,
    ...(Array.isArray(b.tags) ? b.tags : []),
  ]
    .filter(Boolean)
    .join(' ');
}

describe('KEY-764: Cached Arabic normalized search strings and 150ms debounce', () => {
  it('Library search matches uncached matchesSearchQuery identically across Arabic diacritics, variants, and English', () => {
    const books: BookItem[] = [
      {
        id: 'b-1',
        title: 'مُقَدِّمَةُ ابْنِ خَلْدُونَ',
        author: 'عَبْدُ الرَّحْمٰنِ ابْنُ خَلْدُونَ',
        publisher: 'دَارُ الفِكْرِ',
        bookType: 'digital',
        digitalFormat: 'PDF',
        readingStatus: 'reading',
        primaryCategory: { id: 'cat-1', nameAr: 'التَّارِيخُ الإِسْلَامِيُّ', nameEn: 'Islamic History' },
        tags: ['#تَارِيخ', '#عمران'],
        createdAt: '2026-01-01T00:00:00Z',
      },
      {
        id: 'b-2',
        title: 'إِحْيَاءُ عُلُومِ الدِّينِ',
        author: 'أَبُو حَامِدٍ الغَزَّالِيُّ',
        bookType: 'digital',
        digitalFormat: 'EPUB',
        readingStatus: 'unread',
        primaryCategory: { id: 'cat-2', nameAr: 'التَّزْكِيَةُ', nameEn: 'Spirituality' },
        tags: ['#تصوف', '#أخلاق'],
        createdAt: '2026-01-02T00:00:00Z',
      },
      {
        id: 'b-3',
        title: 'The Venture of Islam: Conscience and History',
        author: 'Marshall G. S. Hodgson',
        bookType: 'physical',
        room: 'Main Room',
        shelf: 'B-4',
        readingStatus: 'completed',
        tags: ['#history', '#civilization'],
        createdAt: '2026-01-03T00:00:00Z',
      },
    ];

    const queries = [
      'مقدمة',
      'مقدمه ابن خلدون',
      'احياء علوم الدين',
      'ابو حامد الغزالى',
      'التاريخ الاسلامي',
      'التزكيه',
      'venture islam',
      'hodgson b-4',
      '   ',
      'غير موجود',
    ];

    for (const q of queries) {
      const actual = filterAndSortBooks(books, { searchQuery: q }, DEFAULT_SORT).map((b) => b.id);
      const expected = books
        .filter((b) => matchesSearchQuery(rawBookSearchable(b), q))
        .sort((a, b) => new Date(b.createdAt!).getTime() - new Date(a.createdAt!).getTime())
        .map((b) => b.id);
      assert.deepEqual(actual, expected, `Library search mismatch for query "${q}"`);
    }

    // Recomputes when the book object changes (immutable update)
    const updated = { ...books[0], title: 'تَهَافُتُ الفَلَاسِفَةِ' };
    assert.ok(getNormalizedBookSearchText(updated).includes('تهافت'));
    assert.ok(!getNormalizedBookSearchText(updated).includes('مقدمه'));
    // Original object cache untouched
    assert.ok(getNormalizedBookSearchText(books[0]).includes('مقدمه'));
  });

  it('Notes search matches uncached matchesStudyQuery identically and refreshes on note, book title, or voice transcript changes', () => {
    const notes: StudyNote[] = [
      {
        id: 'n-1',
        title: 'فَائِدَةٌ فِي أُصُولِ الفِقْهِ',
        content: 'إِنَّمَا الأَعْمَالُ بِالنِّيَّاتِ، وَالقَاعِدَةُ الكُبْرَى فِي المَقَاصِدِ.',
        aliases: ['مُلَاحَظَةٌ أُولَى'],
        tags: ['أصول', 'مقاصد'],
        workId: 'b-1',
        createdAt: '2026-01-01T00:00:00Z',
        updatedAt: '2026-01-01T00:00:00Z',
      },
      {
        id: 'n-2',
        title: 'Epistemology & Method',
        content: 'Comparing classical kalām arguments with modern philosophy of science.',
        aliases: ['method-note'],
        tags: ['philosophy', 'kalam'],
        workId: 'b-2',
        createdAt: '2026-01-02T00:00:00Z',
        updatedAt: '2026-01-02T00:00:00Z',
      },
    ];
    const bookTitles: Record<string, string> = {
      'b-1': 'المُوَافَقَاتُ لِلشَّاطِبِيِّ',
      'b-2': 'Tahafut al-Falasifa',
    };
    const voices: Record<string, string> = {
      'n-1': 'تَسْجِيلٌ صَوْتِيٌّ حَوْلَ الإِخْلَاصِ',
      'n-2': 'audio reflection on causation',
    };

    const queries = [
      'اصول الفقه',
      'انما الاعمال بالنيات',
      'الموافقات للشاطبي',
      'تسجيل صوتي الاخلاص',
      'فائدة', // Taa marbuta preserved (normalizeTaaMarbuta: false)
      'فائده', // Must match uncached behavior (false when Taa marbuta not normalized!)
      'epistemology tahafut',
      'causation reflection',
      'ملاحظة اولى',
    ];

    for (const q of queries) {
      const tokens = tokenizeStudyQuery(q);
      for (const note of notes) {
        const bookTitle = note.workId ? bookTitles[note.workId] : '';
        const voiceText = voices[note.id] || '';
        const haystack = `${note.title} ${note.content} ${voiceText} ${note.aliases.join(' ')} ${note.tags.join(' ')} ${bookTitle}`;
        const expected = matchesStudyQuery(haystack, q);
        const actual = matchesStudyNoteTokens(note, tokens, { bookTitle, voiceText });
        assert.equal(actual, expected, `Notes search mismatch for note ${note.id} query "${q}"`);
      }
    }

    // Dynamic extra update (book renamed or voice finalized) refreshes cached suffix
    assert.ok(
      getNormalizedStudyNoteSearchText(notes[0], { bookTitle: 'كتاب جديد', voiceText: 'صوت محدث' }).includes('صوت محدث')
    );
    assert.ok(
      !getNormalizedStudyNoteSearchText(notes[0], { bookTitle: 'كتاب جديد', voiceText: '' }).includes('صوت محدث')
    );
  });

  it('useDebouncedSearchQuery debounces typing by ~150 ms while clearing and immediate updates apply synchronously', async () => {
    assert.equal(SEARCH_DEBOUNCE_MS, 150);
    const { window } = parseHTML('<html><body><div id="root"></div></body></html>');
    const prev = new Map(
      ['window', 'document', 'IS_REACT_ACT_ENVIRONMENT'].map((k) => [k, Object.getOwnPropertyDescriptor(globalThis, k)])
    );
    Object.defineProperty(globalThis, 'window', { configurable: true, writable: true, value: window });
    Object.defineProperty(globalThis, 'document', { configurable: true, writable: true, value: window.document });
    Object.defineProperty(globalThis, 'IS_REACT_ACT_ENVIRONMENT', { configurable: true, writable: true, value: true });

    let api!: ReturnType<typeof useDebouncedSearchQuery>;
    const settledValues: string[] = [];

    function Harness() {
      api = useDebouncedSearchQuery('', 150);
      React.useEffect(() => {
        settledValues.push(api.debouncedQuery);
      }, [api.debouncedQuery]);
      return createElement('div', null, `${api.query}|${api.debouncedQuery}`);
    }

    const root = createRoot(window.document.getElementById('root')!);
    try {
      await act(async () => root.render(createElement(Harness)));
      assert.deepEqual(settledValues, ['']);

      // Rapid keystrokes collapse into one debounced query
      await act(async () => api.setQuery('م'));
      await act(async () => api.setQuery('مق'));
      await act(async () => api.setQuery('مقد'));
      await act(async () => api.setQuery('مقدمة'));
      assert.equal(api.query, 'مقدمة');
      assert.equal(api.debouncedQuery, '');

      // Wait ~200 ms (> 150 ms) for debounce to settle
      await act(async () => new Promise((r) => setTimeout(r, 210)));
      assert.equal(api.debouncedQuery, 'مقدمة');
      assert.deepEqual(settledValues, ['', 'مقدمة']);

      // Clearing to '' settles immediately (0 ms)
      await act(async () => api.setQuery(''));
      assert.equal(api.query, '');
      assert.equal(api.debouncedQuery, '');

      // Programmatic immediate update settles synchronously
      await act(async () => api.setQueryImmediate('التاريخ'));
      assert.equal(api.query, 'التاريخ');
      assert.equal(api.debouncedQuery, 'التاريخ');
    } finally {
      await act(async () => root.render(null));
      for (const [k, d] of prev) {
        if (d) Object.defineProperty(globalThis, k, d);
        else delete (globalThis as Record<string, unknown>)[k];
      }
    }
  });
});
