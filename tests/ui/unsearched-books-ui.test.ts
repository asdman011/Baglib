import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { act, createElement, useState } from 'react';
import { createRoot } from 'react-dom/client';
import { parseHTML } from 'linkedom';
import { WorkspaceProvider, useWorkspace } from '../../src/renderer/components/context/WorkspaceContext';
import { GroupedSearchView } from '../../src/renderer/components/search/GroupedSearchView';
import { UnsearchedBooksNotice } from '../../src/renderer/components/search/UnsearchedBooksNotice';
import { validateGlobalSearchMainAction, type GlobalSearchMainAction, type GlobalSearchProviders } from '../../src/shared/global-search';
import { emptyBookTextStatusCounts, type BookTextStatusSummary, type UnsearchedBookItem } from '../../src/shared/book-text-status';

function installDom() {
  const { window } = parseHTML('<!doctype html><html><body><div id="root"></div></body></html>');
  const globals = {
    window,
    document: window.document,
    CustomEvent: window.CustomEvent,
    Event: window.Event,
    IS_REACT_ACT_ENVIRONMENT: true,
  };
  const previous = new Map(Object.keys(globals).map(k => [k, Object.getOwnPropertyDescriptor(globalThis, k)]));
  for (const [k, v] of Object.entries(globals)) {
    Object.defineProperty(globalThis, k, { configurable: true, writable: true, value: v });
  }
  const restore = () => {
    for (const [k, desc] of previous.entries()) {
      if (desc) Object.defineProperty(globalThis, k, desc);
      else delete (globalThis as Record<string, unknown>)[k];
    }
  };
  return { window, restore };
}

const reactProps = (el: Element) =>
  (el as unknown as Record<string, Record<string, (e?: unknown) => void>>)[
    Object.keys(el).find(k => k.startsWith('__reactProps$'))!
  ];

function makeSummary(books: UnsearchedBookItem[]): BookTextStatusSummary {
  const counts = emptyBookTextStatusCounts();
  for (const b of books) counts[b.status] = (counts[b.status] ?? 0) + 1;
  return { unsearchedCount: books.length, unsearchedBooks: books, counts, running: false };
}

describe('KEY-582: UnsearchedBooksNotice & GroupedSearchView footer slot UI', () => {
  it('validates open-book-ocr action strictly', () => {
    assert.deepEqual(
      validateGlobalSearchMainAction({ type: 'open-book-ocr', workId: 'w-scan', title: 'تفسير المعوذتين' }),
      { type: 'open-book-ocr', workId: 'w-scan', title: 'تفسير المعوذتين' }
    );
    assert.equal(validateGlobalSearchMainAction({ type: 'open-book-ocr', workId: '' }), null);
    assert.equal(validateGlobalSearchMainAction({ type: 'open-book-ocr', workId: 'x'.repeat(250) }), null);
  });

  for (const lang of ['ar', 'en'] as const) {
    it(`renders pluralized notice, expandable list, corrupt explanation, Run OCR and Index now (${lang})`, async () => {
      const { window, restore } = installDom();
      const indexRequested: string[] = [];
      const ocrClicked: UnsearchedBookItem[] = [];

      Object.defineProperty(window, 'electronAPI', {
        configurable: true,
        value: {
          getAllBooks: async () => [],
          getAllNotes: async () => [],
          getCategoryTree: async () => [],
          studyNotes: { list: async () => [], onChanged: () => () => {} },
          knowledge: { getAll: async () => [] },
          searchIndex: {
            request: async (id: string) => { indexRequested.push(id); },
            setAll: async () => {},
            onChanged: () => () => {},
          },
        },
      });

      const sampleBooks: UnsearchedBookItem[] = [
        { workId: 'w-scan', title: 'تفسير المعوذتين', author: 'ابن تيمية', format: 'PDF', status: 'needs_ocr', pagesWithText: 0, pageCount: 42, checkedAt: '2026-12-08T00:00:00Z' },
        { workId: 'w-corrupt', title: 'مآلات الخطاب المدني', author: 'إبراهيم السكران', format: 'PDF', status: 'corrupt_text', pagesWithText: 0, pageCount: 359, checkedAt: '2026-12-08T00:00:00Z' },
        { workId: 'w-wait', title: 'Unindexed Manual', author: null, format: 'PDF', status: 'not_indexed', pagesWithText: 0, pageCount: 0, checkedAt: null },
      ];

      let ws!: ReturnType<typeof useWorkspace>;
      let setActiveFn!: (v: boolean) => void;
      let setSummaryFn!: (s: BookTextStatusSummary) => void;

      function Harness() {
        ws = useWorkspace();
        const [active, setActive] = useState(false);
        const [summary, setSummary] = useState<BookTextStatusSummary>(() => makeSummary(sampleBooks));
        setActiveFn = setActive;
        setSummaryFn = setSummary;
        return createElement(UnsearchedBooksNotice, {
          active,
          summaryOverride: summary,
          onRunOcr: (b: UnsearchedBookItem) => ocrClicked.push(b),
        });
      }

      const root = createRoot(window.document.getElementById('root')!);
      try {
        await act(async () => {
          root.render(createElement(WorkspaceProvider, null, createElement(Harness)));
        });
        await act(async () => {
          if (ws.lang !== lang) ws.toggleLanguage();
        });

        // Hidden when active === false
        assert.equal(window.document.querySelector('[data-unsearched-books-notice]'), null);

        // Activate -> shows 3-book plural notice
        await act(async () => {
          setActiveFn(true);
        });
        const msg3 = window.document.querySelector('[data-unsearched-books-message]')?.textContent ?? '';
        assert.ok(lang === 'ar' ? msg3.includes('3 كتب') : msg3.includes('3 books'), `unexpected 3-book text: ${msg3}`);

        // Expand "Show them"
        const toggleBtn = window.document.querySelector('[data-unsearched-books-toggle]');
        assert.ok(toggleBtn);
        await act(async () => {
          reactProps(toggleBtn).onClick();
        });

        const rows = [...window.document.querySelectorAll('[data-unsearched-book-row]')];
        assert.equal(rows.length, 3);

        // needs_ocr row has Run OCR button
        const scanOcrBtn = window.document.querySelector('[data-unsearched-book-row="w-scan"] [data-unsearched-action="ocr"]');
        assert.ok(scanOcrBtn);
        await act(async () => {
          reactProps(scanOcrBtn).onClick();
        });
        assert.equal(ocrClicked[0]?.workId, 'w-scan');

        // corrupt_text row has explanation AND Run OCR button
        const corruptNote = window.document.querySelector('[data-unsearched-book-row="w-corrupt"] [data-unsearched-corrupt-note]');
        assert.ok(corruptNote && corruptNote.textContent && corruptNote.textContent.length > 10);
        const corruptOcrBtn = window.document.querySelector('[data-unsearched-book-row="w-corrupt"] [data-unsearched-action="ocr"]');
        assert.ok(corruptOcrBtn);

        // not_indexed row has Index now button (NOT Run OCR)
        assert.equal(window.document.querySelector('[data-unsearched-book-row="w-wait"] [data-unsearched-action="ocr"]'), null);
        const indexBtn = window.document.querySelector('[data-unsearched-book-row="w-wait"] [data-unsearched-action="index"]');
        assert.ok(indexBtn);
        await act(async () => {
          reactProps(indexBtn).onClick();
        });
        assert.deepEqual(indexRequested, ['w-wait']);

        // Check Arabic dual (2 books) and singular (1 book)
        await act(async () => {
          setSummaryFn(makeSummary(sampleBooks.slice(0, 2)));
        });
        const msg2 = window.document.querySelector('[data-unsearched-books-message]')?.textContent ?? '';
        assert.ok(lang === 'ar' ? msg2.includes('كتابين') : msg2.includes('2 books'), `unexpected 2-book text: ${msg2}`);

        await act(async () => {
          setSummaryFn(makeSummary(sampleBooks.slice(0, 1)));
        });
        const msg1 = window.document.querySelector('[data-unsearched-books-message]')?.textContent ?? '';
        assert.ok(lang === 'ar' ? msg1.includes('كتاب واحد') : msg1.includes('1 book was'), `unexpected 1-book text: ${msg1}`);

        // N = 0 hides notice completely
        await act(async () => {
          setSummaryFn(makeSummary([]));
        });
        assert.equal(window.document.querySelector('[data-unsearched-books-notice]'), null);
      } finally {
        await act(async () => {
          root.unmount();
        });
        restore();
      }
    });
  }

  it('mounts unsearched notice inside GroupedSearchView [data-global-search-footer-slot] only when insideBooks ran', async () => {
    const { window, restore } = installDom();
    const actions: GlobalSearchMainAction[] = [];

    Object.defineProperty(window, 'electronAPI', {
      configurable: true,
      value: {
        getAllBooks: async () => [],
        getAllNotes: async () => [],
        getCategoryTree: async () => [],
        studyNotes: { list: async () => [], onChanged: () => () => {} },
        knowledge: { getAll: async () => [] },
        searchIndex: {
          unsearchedSummary: async (): Promise<BookTextStatusSummary> =>
            makeSummary([
              { workId: 'w-scan', title: 'Scanned Book', author: null, format: 'PDF', status: 'needs_ocr', pagesWithText: 0, pageCount: 20, checkedAt: '2026-12-08T00:00:00Z' },
            ]),
          onChanged: () => () => {},
        },
      },
    });

    const providersWithBooks: GlobalSearchProviders = {
      insideBooks: async () => [],
    };
    const providersWithoutBooks: GlobalSearchProviders = {
      settings: async () => [],
    };

    let setProvidersFn!: (p: GlobalSearchProviders) => void;
    function Harness() {
      const [q, setQ] = useState('test');
      const [provs, setProvs] = useState<GlobalSearchProviders>(providersWithBooks);
      setProvidersFn = setProvs;
      return createElement(GroupedSearchView, {
        query: q,
        onQueryChange: setQ,
        mode: 'modal',
        hasOpenNote: false,
        providersOverride: provs,
        onExecuteAction: (a: GlobalSearchMainAction) => actions.push(a),
        onClose: () => {},
      });
    }

    const root = createRoot(window.document.getElementById('root')!);
    try {
      await act(async () => {
        root.render(createElement(WorkspaceProvider, null, createElement(Harness)));
      });
      await act(async () => {
        await new Promise(resolve => setTimeout(resolve, 220));
      });

      // Nothing was found, so the empty card names the books; the list opens below it, and the number is not said twice.
      assert.equal(window.document.querySelector('[data-unsearched-books-notice]'), null);
      await act(async () => (window.document.querySelector('[data-global-search-empty-show-unsearched]') as HTMLElement).click());
      assert.ok(window.document.querySelector('[data-global-search-footer-slot] [data-unsearched-books-notice]'), 'the list opens in the footer');

      const ocrBtn = window.document.querySelector('[data-unsearched-action="ocr"]');
      assert.ok(ocrBtn);
      await act(async () => {
        reactProps(ocrBtn).onClick();
      });
      assert.equal(actions[0]?.type, 'open-book-ocr');

      // Switch to providers without insideBooks -> notice hides
      await act(async () => {
        setProvidersFn(providersWithoutBooks);
        await new Promise(resolve => setTimeout(resolve, 220));
      });
      assert.equal(window.document.querySelector('[data-unsearched-books-notice]'), null);
    } finally {
      await act(async () => {
        root.unmount();
      });
      restore();
    }
  });
});
