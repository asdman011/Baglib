import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import React, { act, createElement } from 'react';
import { createRoot } from 'react-dom/client';
import { parseHTML } from 'linkedom';
import { WorkspaceProvider } from '../../src/renderer/components/context/WorkspaceContext';
import { ReaderPluginsModal } from '../../src/renderer/components/plugins/ReaderPluginsModal';
import { ZenTocDrawer } from '../../src/renderer/components/reader/ZenTocDrawer';
import { InBookSearchDrawer } from '../../src/renderer/components/reader/InBookSearchDrawer';
import { AnnotationsDrawer } from '../../src/renderer/components/reader/AnnotationsDrawer';
import { ReaderHeader } from '../../src/renderer/components/reader/ReaderHeader';
import { ReaderShortcutSheet } from '../../src/renderer/components/reader/ReaderMarkupBar';
import { NoteBox } from '../../src/renderer/components/notes/NoteBox';
import { translations, type TranslationKey } from '../../src/renderer/translations';
import type { SearchableSection } from '../../src/renderer/libs/search/in-book-search';
import type { AnnotationDTO } from '../../src/shared/types/annotation';

function makeT(lang: 'en' | 'ar') {
  return (key: TranslationKey, vars?: Record<string, string | number>): string => {
    let text = translations[lang][key] ?? translations.en[key] ?? String(key);
    if (vars) {
      for (const [k, v] of Object.entries(vars)) {
        text = text.replace(new RegExp(`\\{${k}\\}`, 'g'), String(v));
      }
    }
    return text;
  };
}

async function setupDom(lang: 'en' | 'ar', apiOverrides: Record<string, unknown> = {}) {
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
    Object.defineProperty(globalThis, key, { configurable: true, writable: true, value: val });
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
      settings: { get: async (_k: string, d: unknown) => d, set: async () => {} },
      plugins: { list: async () => [], enable: async () => true },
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

function reactProps(element: Element): Record<string, (...args: unknown[]) => void> {
  const key = Object.keys(element).find(k => k.startsWith('__reactProps$'));
  return key ? (element as unknown as Record<string, Record<string, (...args: unknown[]) => void>>)[key] : {};
}

describe('Reader design suggestions (KEY-967)', () => {
  for (const lang of ['en', 'ar'] as const) {
    it(`RDR-10: ReaderPluginsModal shows plain names, descriptions, and accessible switches without CSS or author noise (${lang})`, async () => {
      const toggled: Array<{ id: string; enabled: boolean }> = [];
      const mockPlugins = [
        {
          id: 'turath-typography',
          name: 'Classical Turath Typography',
          version: '1.0.0',
          author: 'Baglib Core',
          description: 'Optimized typography for classical Arabic treatises, manuscripts, and footnotes.',
          type: 'theme',
          enabled: true,
          styles: '.book-content { line-height: 2.1; }',
        },
        {
          id: 'parchment-theme',
          name: 'Warm Parchment (Turath)',
          version: '1.0.0',
          author: 'Baglib Core',
          description: 'Historical warm paper palette inspired by ancient manuscripts for reduced eye strain.',
          type: 'theme',
          enabled: false,
          styles: '.book-content { background: #fdf6e3; }',
        },
      ];
      const { window, cleanup } = await setupDom(lang, {
        plugins: {
          list: async () => mockPlugins,
          enable: async (id: string, enabled: boolean) => {
            toggled.push({ id, enabled });
            return true;
          },
        },
      });
      const rootEl = window.document.getElementById('root')!;
      const root = createRoot(rootEl);
      try {
        await act(async () => {
          root.render(
            createElement(
              WorkspaceProvider,
              null,
              createElement(ReaderPluginsModal, { isOpen: true, onClose: () => {}, lang }),
            ),
          );
          await new Promise(resolve => setTimeout(resolve, 25));
        });

        const text = window.document.body.textContent ?? '';
        assert.ok(text.includes(translations[lang].pluginsModalTitle));
        assert.ok(text.includes(translations[lang].uiPluginTurathTypography));
        assert.ok(text.includes(translations[lang].uiPluginParchment));
        assert.equal(text.includes('Baglib Core'), false, 'author noise should be removed');
        assert.equal(text.includes('v1.0.0'), false, 'version badge should be removed');
        assert.equal(text.includes('.book-content'), false, 'raw CSS code block should be removed');
        assert.equal(window.document.querySelectorAll('pre').length, 0);

        const switches = [...window.document.querySelectorAll<HTMLButtonElement>('button[role="switch"]')];
        assert.equal(switches.length, 2);
        assert.equal(switches[0].getAttribute('aria-checked'), 'true');
        assert.equal(switches[1].getAttribute('aria-checked'), 'false');
        assert.ok(switches[0].getAttribute('aria-label'));

        await act(async () => {
          switches[1].click();
          await new Promise(resolve => setTimeout(resolve, 15));
        });
        assert.deepEqual(toggled, [{ id: 'parchment-theme', enabled: true }]);
        assert.equal(switches[1].getAttribute('aria-checked'), 'true');
      } finally {
        await act(async () => { root.unmount(); });
        cleanup();
      }
    });

    it(`RDR-15: embedded ZenTocDrawer uses short one-row sub-tabs and omits duplicate header, Pin, and Close (${lang})`, async () => {
      const { window, cleanup } = await setupDom(lang);
      const t = makeT(lang);
      const rootEl = window.document.getElementById('root')!;
      const root = createRoot(rootEl);
      try {
        await act(async () => {
          root.render(
            createElement(ZenTocDrawer, {
              isOpen: true,
              embedded: true,
              isPinned: false,
              onTogglePin: () => {},
              onClose: () => {},
              onMouseEnter: () => {},
              onMouseLeave: () => {},
              toc: [{ id: 'ch-1', label: 'Chapter 1', href: '1' }],
              tocPageMap: new Map([['1', 1]]),
              onJumpToTOC: () => {},
              readingPage: 1,
              totalPages: 5,
              bookmarkedPages: [2],
              onJumpToPage: () => {},
              t,
            }),
          );
        });

        const tablist = window.document.querySelector('[role="tablist"]');
        assert.ok(tablist, 'sub-tab bar should be rendered');
        const tabs = [...tablist!.querySelectorAll('[role="tab"]')];
        assert.equal(tabs.length, 3);
        assert.ok(tabs[0].textContent?.includes(translations[lang].readerTocChapters));
        assert.ok(tabs[1].textContent?.includes(translations[lang].stirlingOptPages));
        assert.ok(tabs[2].textContent?.includes(translations[lang].bookmarksTitle));

        // Embedded mode omits duplicate Pin and Close buttons
        assert.equal(window.document.querySelector(`button[aria-label="${translations[lang].close}"]`), null);
        assert.equal(window.document.querySelector(`button[aria-label="${translations[lang].pinDrawer}"]`), null);
      } finally {
        await act(async () => { root.unmount(); });
        cleanup();
      }
    });

    it(`RDR-16: AnnotationsDrawer shows plain unified mark names including Underline and Note without duplicate embedded header (${lang})`, async () => {
      const { window, cleanup } = await setupDom(lang);
      const t = makeT(lang);
      const annotations: AnnotationDTO[] = [
        {
          id: 'hl-1',
          sourceId: 'src-1',
          type: 'highlight',
          selectedText: 'Highlighted passage',
          locationCfiOrPage: JSON.stringify({ page: 3, style: 'highlight', color: 'amber' }),
          color: 'amber',
          createdAt: '2026-12-01',
        },
        {
          id: 'ul-1',
          sourceId: 'src-1',
          type: 'highlight',
          selectedText: 'Underlined passage',
          locationCfiOrPage: JSON.stringify({ page: 4, style: 'underline', color: 'sky' }),
          color: 'sky',
          createdAt: '2026-12-01',
        },
        {
          id: 'nt-1',
          sourceId: 'src-1',
          type: 'note',
          noteText: 'Reader reflection',
          locationCfiOrPage: JSON.stringify({ page: 5 }),
          createdAt: '2026-12-01',
        },
      ];
      const rootEl = window.document.getElementById('root')!;
      const root = createRoot(rootEl);
      try {
        await act(async () => {
          root.render(
            createElement(AnnotationsDrawer, {
              isOpen: true,
              embedded: true,
              onClose: () => {},
              annotations,
              currentPage: 1,
              bookTitle: 'Test Book',
              onJumpToPage: () => {},
              onDeleteAnnotation: () => {},
              t,
              direction: lang === 'ar' ? 'rtl' : 'ltr',
            }),
          );
        });

        // Embedded mode omits duplicate header heading and close button
        assert.equal(window.document.querySelector('h3'), null);
        assert.equal(window.document.querySelector(`button[aria-label="${translations[lang].close}"]`), null);

        const text = window.document.body.textContent ?? '';
        assert.ok(text.includes(translations[lang].markupToolHighlight));
        assert.ok(text.includes(translations[lang].markupToolUnderline));
        assert.ok(text.includes(translations[lang].markKindNote));
        assert.equal(translations[lang].navReader.includes('Radiant'), false);
        assert.equal(translations[lang].pdfVersionHistoryDesc.includes('.baglib-data'), false);
        assert.equal(translations[lang].markupToolUnderline.includes('(U)'), false);
        assert.equal(translations[lang].markupToolComment.includes('(C)'), false);
      } finally {
        await act(async () => { root.unmount(); });
        cleanup();
      }
    });

    it(`RDR-17: ReaderHeader keeps save status sr-only and shows steady tick on the Save button (${lang})`, async () => {
      const { window, cleanup } = await setupDom(lang);
      const t = makeT(lang);
      const rootEl = window.document.getElementById('root')!;
      const root = createRoot(rootEl);
      const renderHeader = async (saveState: string) => {
        await act(async () => {
          root.render(
            createElement(
              WorkspaceProvider,
              null,
              createElement(ReaderHeader, {
                title: 'Test Book',
                format: 'PDF',
                dir: lang === 'ar' ? 'rtl' : 'ltr',
                viewMode: 'single',
                onViewMode: () => {},
                onClose: () => {},
                onPanel: () => {},
                onSearch: () => {},
                onSave: () => {},
                saveState,
                saveLabel: translations[lang].saveStateSaving,
                t,
              }),
            ),
          );
        });
      };
      try {
        for (const state of ['saving', 'saved', 'staged', 'incident']) {
          await renderHeader(state);
          const statusEl = window.document.querySelector('[data-pdf-save-state]');
          assert.ok(statusEl, `status live region should exist for ${state}`);
          assert.equal(statusEl!.className, 'sr-only', `save pill must stay sr-only for ${state} so the bar never jumps`);
        }

        await renderHeader('saved');
        assert.ok(window.document.querySelector('[data-reader-save] [data-reader-save-tick]'), 'saved state shows steady tick on Save button');

        await renderHeader('staged');
        assert.equal(window.document.querySelector('[data-reader-save] [data-reader-save-tick]'), null);
        assert.ok(window.document.querySelector('[data-reader-save] [data-reader-save-dot="staged"]'));
      } finally {
        await act(async () => { root.unmount(); });
        cleanup();
      }
    });

    it(`RDR-20: NoteBox head renders page-first book header with full hover title while keeping default cite for other callers (${lang})`, async () => {
      const { window, cleanup } = await setupDom(lang);
      const rootEl = window.document.getElementById('root')!;
      const root = createRoot(rootEl);
      const bookHeadText = lang === 'ar' ? 'ص ١١ · الورقات في أصول الفقه' : 'p. 11 · Introduction to Linear Algebra';
      const bookHeadNode =
        lang === 'ar'
          ? createElement(React.Fragment, null, 'ص ١١', ' · ', createElement('bdi', null, 'الورقات في أصول الفقه'))
          : createElement(React.Fragment, null, 'p. 11', ' · ', createElement('bdi', null, 'Introduction to Linear Algebra'));
      try {
        await act(async () => {
          root.render(
            createElement(
              WorkspaceProvider,
              null,
              createElement(NoteBox, {
                cite: 'Gilbert Strang, Introduction to Linear Algebra, p. 11',
                head: bookHeadNode,
                headTitle: bookHeadText,
                label: 'Note',
                place: () => ({ words: { left: 100, right: 200, top: 100, bottom: 120 }, page: null }),
                words: 'Test note',
                save: async () => {},
                onClose: () => {},
                onOpenNotes: () => {},
                card: { kind: 'book', ref: 'book:b1#p=11', label: 'p. 11' },
                autoFocus: false,
              }),
            ),
          );
        });

        const headEl = window.document.querySelector('[data-note-head]');
        assert.ok(headEl, 'note head should render');
        assert.equal(headEl!.textContent, bookHeadText);
        assert.equal(headEl!.getAttribute('title'), bookHeadText);

        // Default caller without custom head keeps "— {cite}"
        await act(async () => {
          root.render(
            createElement(
              WorkspaceProvider,
              null,
              createElement(NoteBox, {
                cite: 'Al-Fatihah 1:1',
                label: 'Note',
                place: () => ({ words: { left: 100, right: 200, top: 100, bottom: 120 }, page: null }),
                words: 'Test ayah note',
                save: async () => {},
                onClose: () => {},
                onOpenNotes: () => {},
                card: { kind: 'quran', ref: 'quran:1:1', label: 'Al-Fatihah 1:1' },
                autoFocus: false,
              }),
            ),
          );
        });
        const defaultHead = window.document.querySelector('[data-note-head]');
        assert.equal(defaultHead?.textContent, '— Al-Fatihah 1:1');
        assert.equal(defaultHead?.getAttribute('title'), 'Al-Fatihah 1:1');
      } finally {
        await act(async () => { root.unmount(); });
        cleanup();
      }
    });

    it(`RDR-22: ReaderShortcutSheet shows 3 groups, one colour row (1-5), truthful H key, and no Radiant Reader (${lang})`, async () => {
      const { window, cleanup } = await setupDom(lang);
      const t = makeT(lang);
      const rootEl = window.document.getElementById('root')!;
      const root = createRoot(rootEl);
      try {
        await act(async () => {
          root.render(
            createElement(
              WorkspaceProvider,
              null,
              createElement(ReaderShortcutSheet, { onClose: () => {}, t }),
            ),
          );
        });

        const sheet = window.document.querySelector('[data-reader-shortcuts]');
        assert.ok(sheet);
        const groups = [...sheet!.querySelectorAll('[data-shortcut-group]')].map(el => el.getAttribute('data-shortcut-group'));
        assert.deepEqual(groups, ['marking', 'reading', 'file']);

        const text = window.document.body.textContent ?? '';
        assert.equal(text.includes('Radiant Reader'), false);
        assert.ok(text.includes(translations[lang].readerShortcutsTitle));

        // Exactly one row for highlight colours, containing all 5 keys 1-5
        const colorLabels = [...sheet!.querySelectorAll('dt')].filter(el => el.textContent === translations[lang].shortcutColors);
        assert.equal(colorLabels.length, 1);
        for (const n of ['1', '2', '3', '4', '5']) {
          const kbd = sheet!.querySelector(`[data-shortcut-id="reader-color-${n}"]`);
          assert.equal(kbd?.textContent, n);
        }

        // Highlighter is truthfully H (not M)
        const hlKey = sheet!.querySelector('[data-shortcut-id="reader-highlight"]');
        assert.equal(hlKey?.textContent, 'H');
        assert.equal(sheet!.querySelector('[data-shortcut-id="reader-underline"]')?.textContent, 'U');
        assert.equal(sheet!.querySelector('[data-shortcut-id="reader-comment"]')?.textContent, 'C');
        assert.equal(sheet!.querySelector('[data-shortcut-id="reader-stop"]')?.textContent, 'Esc');
        assert.ok(sheet!.querySelector('[data-shortcut-id="reader-save"]'));
        assert.ok(sheet!.querySelector('[data-shortcut-id="reader-undo"]'));
        assert.ok(sheet!.querySelector('[data-shortcut-id="reader-open"]'));
      } finally {
        await act(async () => { root.unmount(); });
        cleanup();
      }
    });

    it(`RDR-23: InBookSearchDrawer hides options behind one toggle, keeps defaults, groups matches by page, and omits embedded duplicate header (${lang})`, async () => {
      const { window, cleanup } = await setupDom(lang);
      const t = makeT(lang);
      let closeCount = 0;
      const sections: SearchableSection[] = [
        {
          pageNumber: 2,
          locationCfiOrPage: '2',
          text: 'The first vector appears here and a second vector appears on the same page.',
        },
        {
          pageNumber: 5,
          locationCfiOrPage: '5',
          text: 'Another vector example on page five.',
        },
      ];
      const rootEl = window.document.getElementById('root')!;
      const root = createRoot(rootEl);
      try {
        await act(async () => {
          root.render(
            createElement(InBookSearchDrawer, {
              isOpen: true,
              embedded: true,
              onClose: () => { closeCount++; },
              sections,
              currentPage: 1,
              onJumpToPage: () => {},
              t,
              direction: lang === 'ar' ? 'rtl' : 'ltr',
            }),
          );
        });

        // Embedded mode omits duplicate header & close button
        assert.equal(window.document.querySelector('h3'), null);
        assert.equal(window.document.querySelector(`button[aria-label="${translations[lang].close}"]`), null);

        // Options start hidden behind a single options button
        assert.equal(window.document.querySelector('[data-search-options-panel]'), null);
        const toggle = window.document.querySelector<HTMLButtonElement>('[data-search-options-toggle]');
        assert.ok(toggle);
        assert.equal(toggle!.getAttribute('aria-expanded'), 'false');

        // Type a query so the real in-book search finds 2 hits on page 2 and 1 hit on page 5
        const input = window.document.querySelector<HTMLInputElement>('input[type="text"]');
        assert.ok(input);
        await act(async () => {
          reactProps(input!).onChange?.({ target: { value: 'vector' } });
        });
        await act(async () => {
          await new Promise(resolve => setTimeout(resolve, 300));
        });

        // Matches on page 2 are grouped under ONE page heading (2 groups total: page 2 and page 5)
        const groups = [...window.document.querySelectorAll('[data-search-page-group]')];
        assert.equal(groups.length, 2);
        assert.equal(groups[0].getAttribute('data-search-page-group'), '2');
        assert.equal(groups[1].getAttribute('data-search-page-group'), '5');
        assert.equal(groups[0].querySelectorAll('[data-search-match]').length, 2, 'page 2 group contains both matches');
        assert.equal(groups[1].querySelectorAll('[data-search-match]').length, 1, 'page 5 group contains one match');
        assert.equal(groups[0].querySelectorAll('h4').length, 1, 'page 2 heading appears once');

        // Open options and verify exact defaults: normalizeArabic=true, matchWholeWord=false, caseSensitive=false
        await act(async () => { toggle!.click(); });
        const panel = window.document.querySelector('[data-search-options-panel]');
        assert.ok(panel);
        const checkboxes = [...panel!.querySelectorAll<HTMLInputElement>('input[type="checkbox"]')];
        assert.equal(checkboxes.length, 3);
        assert.equal(checkboxes[0].checked, true, 'normalizeArabic default is true');
        assert.equal(checkboxes[1].checked, false, 'matchWholeWord default is false');
        assert.equal(checkboxes[2].checked, false, 'caseSensitive default is false');

        // Escape inside search input still calls onClose
        await act(async () => {
          reactProps(input!).onKeyDown?.({ key: 'Escape', preventDefault: () => {} });
        });
        assert.equal(closeCount, 1);
      } finally {
        await act(async () => { root.unmount(); });
        cleanup();
      }
    });
  }
});
