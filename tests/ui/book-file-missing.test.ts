import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import React, { act, createElement } from 'react';
import { createRoot } from 'react-dom/client';
import { parseHTML } from 'linkedom';
import { WorkspaceProvider, useWorkspace } from '../../src/renderer/components/context/WorkspaceContext';
import {
  BookFileMissingScreen,
  BookLoadErrorScreen,
  extractLocalPathFromAssetUrl,
  isMissingPdfError,
} from '../../src/renderer/components/reader/BookFileMissingScreen';
import { PdfNativeViewer } from '../../src/renderer/components/reader/PdfNativeViewer';
import { PdfViewDocument } from '../../src/renderer/libs/reader/pdf-view-document';
import { translations, type TranslationKey } from '../../src/renderer/translations';

interface MockElectronApi {
  fileExists?: (filePath: string) => Promise<boolean>;
  locateBookFile?: (formatHint?: string) => Promise<string | null>;
  openFileDialog?: () => Promise<string | null>;
  storage?: {
    relinkFile?: (workId: string, newFilePath: string) => Promise<{ success: boolean; workId: string; newFilePath: string; error?: string }>;
  };
}

async function setupDom(lang: 'en' | 'ar', apiOverrides: MockElectronApi = {}) {
  const { window } = parseHTML('<html><body><div id="root"></div></body></html>');
  window.document.documentElement.lang = lang;
  window.document.documentElement.dir = lang === 'ar' ? 'rtl' : 'ltr';
  const keys = [
    'window',
    'document',
    'HTMLElement',
    'Element',
    'Node',
    'Event',
    'CustomEvent',
    'KeyboardEvent',
    'MouseEvent',
    'ResizeObserver',
    'requestAnimationFrame',
    'cancelAnimationFrame',
  ] as const;
  const saved = new Map<string, unknown>();
  for (const key of keys) {
    saved.set(key, (globalThis as Record<string, unknown>)[key]);
    const val =
      key === 'ResizeObserver'
        ? class { observe() {} unobserve() {} disconnect() {} }
        : key === 'requestAnimationFrame'
          ? (cb: FrameRequestCallback) => setTimeout(() => cb(Date.now()), 0)
          : key === 'cancelAnimationFrame'
            ? (id: number) => clearTimeout(id)
            : (window as unknown as Record<string, unknown>)[key] ?? (key === 'window' ? window : undefined);
    Object.defineProperty(globalThis, key, {
      configurable: true,
      writable: true,
      value: val,
    });
  }
  Object.defineProperty(globalThis, 'IS_REACT_ACT_ENVIRONMENT', { configurable: true, writable: true, value: true });
  const storage = {
    getItem: (k: string) => (k === 'baglib-lang' ? lang : null),
    setItem: () => {},
    removeItem: () => {},
    clear: () => {},
  };
  Object.defineProperty(window, 'localStorage', { configurable: true, value: storage });
  Object.defineProperty(globalThis, 'localStorage', { configurable: true, value: storage });
  Object.defineProperty(window, 'electronAPI', {
    configurable: true,
    value: {
      getAllBooks: async () => [],
      getAllNotes: async () => [],
      categories: { getTree: async () => [] },
      tags: { getAll: async () => [] },
      settings: {
        get: async (_k: string, d: unknown) => d,
        set: async () => {},
      },
      ...apiOverrides,
    },
  });
  return {
    window,
    cleanup: () => {
      for (const [key, val] of saved) {
        Object.defineProperty(globalThis, key, { configurable: true, writable: true, value: val });
      }
    },
  };
}

describe('Reader missing-file screen & error classification (KEY-687)', () => {
  it('detects MissingPDFException by name or Missing PDF message and ignores corrupt PDF errors', () => {
    const byName = Object.assign(new Error('anything'), { name: 'MissingPDFException' });
    const byMessage = new Error('Missing PDF "baglib-asset:///C:/books/gone.pdf".');
    const corrupt = Object.assign(new Error('Invalid PDF structure.'), { name: 'InvalidPDFException' });

    assert.equal(isMissingPdfError(byName), true);
    assert.equal(isMissingPdfError(byMessage), true);
    assert.equal(isMissingPdfError(corrupt), false);
    assert.equal(isMissingPdfError(null), false);

    assert.equal(
      extractLocalPathFromAssetUrl('baglib-asset:///C:/books/sample%20book.pdf?revision=2'),
      'C:/books/sample book.pdf',
    );
    assert.equal(extractLocalPathFromAssetUrl('https://example.com/book.pdf'), null);
  });

  it('has all required missing-file and calm error translation keys in both Arabic and English', () => {
    const requiredKeys: TranslationKey[] = [
      'readerMissingFileMessage',
      'readerMissingFileLocate',
      'readerMissingFileLocating',
      'readerMissingFileRemove',
      'readerMissingFileBack',
      'readerMissingFileRemoveConfirmTitle',
      'readerMissingFileRemoveConfirmBody',
      'readerMissingFileRemoveConfirmAction',
      'readerMissingFileRelinkFailed',
      'pdfDocumentLoadFailed',
      'pdfDocumentLoadHelp',
      'readerRetryPage',
    ];
    for (const key of requiredKeys) {
      assert.ok(translations.en[key] && translations.en[key].trim().length > 0, `Missing EN key: ${key}`);
      assert.ok(translations.ar[key] && translations.ar[key].trim().length > 0, `Missing AR key: ${key}`);
    }
    assert.equal(
      translations.en.readerMissingFileMessage,
      'The file is no longer where it was. It may have been moved or renamed. Your marks and notes are safe.',
    );
  });

  for (const lang of ['en', 'ar'] as const) {
    it(`Locate calls relinkFile and reopens, and Remove asks for confirmation first (${lang})`, async () => {
      let openDialogFormat: string | undefined;
      let relinkCall: { workId: string; path: string } | null = null;
      let relinkedPath: string | null = null;
      let removeCount = 0;
      let backCount = 0;

      const { window, cleanup } = await setupDom(lang, {
        locateBookFile: async (formatHint?: string) => {
          openDialogFormat = formatHint;
          return 'D:/Books/relocated.pdf';
        },
        storage: {
          relinkFile: async (workId: string, newFilePath: string) => {
            relinkCall = { workId, path: newFilePath };
            return { success: true, workId, newFilePath };
          },
        },
      });

      try {
        const t = (key: TranslationKey) => translations[lang][key];
        const root = createRoot(window.document.getElementById('root')!);
        await act(async () => {
          root.render(
            createElement(BookFileMissingScreen, {
              bookTitle: lang === 'ar' ? 'مآلات الخطاب المدني' : 'Why lyrics last',
              workId: 'work-123',
              formatHint: 'PDF',
              t,
              dir: lang === 'ar' ? 'rtl' : 'ltr',
              onRelinked: (p) => { relinkedPath = p; },
              onRemoveFromLibrary: () => { removeCount += 1; },
              onBackToLibrary: () => { backCount += 1; },
            }),
          );
        });

        const screen = window.document.querySelector('[data-book-file-missing]');
        assert.ok(screen, 'missing-file screen renders');
        assert.equal(screen.getAttribute('dir'), lang === 'ar' ? 'rtl' : 'ltr');
        assert.ok(window.document.body.textContent?.includes(translations[lang].readerMissingFileMessage));
        assert.ok(window.document.body.textContent?.includes(lang === 'ar' ? 'مآلات الخطاب المدني' : 'Why lyrics last'));

        // Click Remove -> must ask for confirmation first, NOT remove immediately
        const removeBtn = window.document.querySelector('[data-missing-file-remove]') as HTMLButtonElement;
        assert.ok(removeBtn, 'Remove button renders');
        await act(async () => { removeBtn.click(); });
        assert.equal(removeCount, 0, 'Remove does not execute before confirmation');
        const confirmBox = window.document.querySelector('[data-missing-file-remove-confirm-box]');
        assert.ok(confirmBox, 'Confirmation box renders');
        assert.ok(confirmBox.textContent?.includes(translations[lang].readerMissingFileRemoveConfirmBody));

        // Cancel returns to actions without removing
        const cancelBtn = window.document.querySelector('[data-missing-file-remove-cancel]') as HTMLButtonElement;
        await act(async () => { cancelBtn.click(); });
        assert.equal(window.document.querySelector('[data-missing-file-remove-confirm-box]'), null);
        assert.equal(removeCount, 0);

        // Locate calls openFileDialog(formatHint) + relinkFile(workId, path) + onRelinked
        const locateBtn = window.document.querySelector('[data-missing-file-locate]') as HTMLButtonElement;
        assert.ok(locateBtn, 'Locate button renders');
        await act(async () => { locateBtn.click(); });
        assert.equal(openDialogFormat, 'PDF');
        assert.deepEqual(relinkCall, { workId: 'work-123', path: 'D:/Books/relocated.pdf' });
        assert.equal(relinkedPath, 'D:/Books/relocated.pdf');

        // Confirm Remove actually calls onRemoveFromLibrary
        const removeBtn2 = window.document.querySelector('[data-missing-file-remove]') as HTMLButtonElement;
        await act(async () => { removeBtn2.click(); });
        const confirmBtn = window.document.querySelector('[data-missing-file-remove-confirm]') as HTMLButtonElement;
        await act(async () => { confirmBtn.click(); });
        assert.equal(removeCount, 1);

        // Back button
        const cancelBtn2 = window.document.querySelector('[data-missing-file-remove-cancel]') as HTMLButtonElement;
        await act(async () => { cancelBtn2.click(); });
        const backBtn = window.document.querySelector('[data-missing-file-back]') as HTMLButtonElement;
        await act(async () => { backBtn.click(); });
        assert.equal(backCount, 1);

        await act(async () => { root.unmount(); });
      } finally {
        cleanup();
      }
    });
  }

  it('shows the missing-file screen on pre-check failure without starting pdf.js', async () => {
    const origOpen = PdfViewDocument.open;
    let pdfOpenCalls = 0;
    PdfViewDocument.open = (async () => {
      pdfOpenCalls += 1;
      throw new Error('should not be called when pre-check fails');
    }) as typeof PdfViewDocument.open;

    const { window, cleanup } = await setupDom('en', {
      fileExists: async () => false,
    });
    try {
      let workspace!: ReturnType<typeof useWorkspace>;
      let missingCallbackCount = 0;
      function Harness() {
        workspace = useWorkspace();
        return createElement(PdfNativeViewer, {
          fileUrl: 'baglib-asset:///C:/missing/book.pdf',
          useViewCache: false,
          currentPage: 1,
          totalPages: 10,
          onPageChange: () => {},
          bookTitle: 'Missing Precheck Book',
          workId: 'work-precheck',
          onFileMissing: () => { missingCallbackCount += 1; },
        });
      }
      const root = createRoot(window.document.getElementById('root')!);
      await act(async () => {
        root.render(createElement(WorkspaceProvider, null, createElement(Harness)));
      });
      if (workspace.lang !== 'en') {
        await act(async () => workspace.toggleLanguage());
      }
      await act(async () => { await new Promise(r => setTimeout(r, 40)); });

      assert.equal(pdfOpenCalls, 0, 'pdf.js PdfViewDocument.open must not run when fileExists returns false');
      assert.equal(missingCallbackCount, 1, 'onFileMissing fired');
      assert.ok(window.document.querySelector('[data-book-file-missing]'), 'missing-file screen shown');
      assert.equal(window.document.querySelector('[data-book-load-error]'), null, 'generic error not shown');

      await act(async () => { root.unmount(); });
    } finally {
      PdfViewDocument.open = origOpen;
      cleanup();
    }
  });

  it('shows the missing-file screen when pdf.js throws MissingPDFException', async () => {
    const origOpen = PdfViewDocument.open;
    PdfViewDocument.open = (async () => {
      const err = new Error('Missing PDF "baglib-asset:///C:/gone/book.pdf".');
      err.name = 'MissingPDFException';
      throw err;
    }) as typeof PdfViewDocument.open;

    const { window, cleanup } = await setupDom('en', {
      fileExists: async () => true,
    });
    try {
      let workspace!: ReturnType<typeof useWorkspace>;
      function Harness() {
        workspace = useWorkspace();
        return createElement(PdfNativeViewer, {
          fileUrl: 'baglib-asset:///C:/gone/book.pdf',
          useViewCache: false,
          currentPage: 1,
          totalPages: 10,
          onPageChange: () => {},
          bookTitle: 'Missing Exception Book',
          workId: 'work-exc',
        });
      }
      const root = createRoot(window.document.getElementById('root')!);
      await act(async () => {
        root.render(createElement(WorkspaceProvider, null, createElement(Harness)));
      });
      if (workspace.lang !== 'en') {
        await act(async () => workspace.toggleLanguage());
      }
      await act(async () => { await new Promise(r => setTimeout(r, 40)); });

      assert.ok(window.document.querySelector('[data-book-file-missing]'), 'missing-file screen shown for MissingPDFException');
      assert.equal(window.document.querySelector('[data-book-load-error]'), null);

      await act(async () => { root.unmount(); });
    } finally {
      PdfViewDocument.open = origOpen;
      cleanup();
    }
  });

  it('shows the calm generic load-error screen (with Retry, no technical text) for corrupt PDFs', async () => {
    const origOpen = PdfViewDocument.open;
    PdfViewDocument.open = (async () => {
      const err = new Error('Invalid PDF structure: XRef table broken at byte 0xDEAD');
      err.name = 'InvalidPDFException';
      throw err;
    }) as typeof PdfViewDocument.open;

    const { window, cleanup } = await setupDom('en', {
      fileExists: async () => true,
    });
    try {
      let workspace!: ReturnType<typeof useWorkspace>;
      function Harness() {
        workspace = useWorkspace();
        return createElement(PdfNativeViewer, {
          fileUrl: 'baglib-asset:///C:/corrupt/book.pdf',
          useViewCache: false,
          currentPage: 1,
          totalPages: 10,
          onPageChange: () => {},
          bookTitle: 'Corrupt Book',
          workId: 'work-corrupt',
        });
      }
      const root = createRoot(window.document.getElementById('root')!);
      await act(async () => {
        root.render(createElement(WorkspaceProvider, null, createElement(Harness)));
      });
      if (workspace.lang !== 'en') {
        await act(async () => workspace.toggleLanguage());
      }
      await act(async () => { await new Promise(r => setTimeout(r, 40)); });

      assert.equal(window.document.querySelector('[data-book-file-missing]'), null, 'missing-file screen must NOT show for corrupt PDF');
      const errorBox = window.document.querySelector('[data-book-load-error]');
      assert.ok(errorBox, 'calm generic error screen shown');
      assert.ok(errorBox.textContent?.includes(translations.en.pdfDocumentLoadFailed));
      assert.ok(errorBox.textContent?.includes(translations.en.pdfDocumentLoadHelp));
      assert.ok(!errorBox.textContent?.includes('0xDEAD'), 'no technical error text shown to user');
      assert.ok(window.document.querySelector('[data-pdf-doc-retry]'), 'Retry button present');

      // Direct BookLoadErrorScreen retry callback check
      let retried = 0;
      await act(async () => {
        root.render(createElement(BookLoadErrorScreen, {
          t: (key: TranslationKey) => translations.en[key],
          dir: 'ltr',
          onRetry: () => { retried += 1; },
        }));
      });
      const retryBtn = window.document.querySelector('[data-pdf-doc-retry]') as HTMLButtonElement;
      await act(async () => { retryBtn.click(); });
      assert.equal(retried, 1);

      await act(async () => { root.unmount(); });
    } finally {
      PdfViewDocument.open = origOpen;
      cleanup();
    }
  });
});
