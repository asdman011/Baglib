import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import React, { act, createElement, useState } from 'react';
import { createRoot } from 'react-dom/client';
import { parseHTML } from 'linkedom';
import { WorkspaceProvider, useWorkspace } from '../../src/renderer/components/context/WorkspaceContext';
import { PdfModestyNoticeModal } from '../../src/renderer/components/reader/PdfModestyNoticeModal';
import { useBookModesty } from '../../src/renderer/components/reader/book-modesty';
import { translations } from '../../src/renderer/translations';
import { MODESTY_BOOKS_SETTING } from '../../src/shared/modesty';

async function setupDom(lang: 'en' | 'ar', initialChoices: Record<string, boolean> = {}) {
  const { window } = parseHTML('<html><body><div id="root"></div></body></html>');
  const store = new Map<string, unknown>([[MODESTY_BOOKS_SETTING, initialChoices]]);
  const keys = ['window', 'document', 'HTMLElement', 'Element', 'Node', 'Event', 'CustomEvent', 'KeyboardEvent', 'MouseEvent'] as const;
  const saved = new Map<string, unknown>();
  for (const key of keys) {
    saved.set(key, (globalThis as Record<string, unknown>)[key]);
    Object.defineProperty(globalThis, key, {
      configurable: true,
      writable: true,
      value: (window as unknown as Record<string, unknown>)[key] ?? (key === 'window' ? window : undefined),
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
        get: async (k: string, d: unknown) => (store.has(k) ? store.get(k) : d),
        set: async (k: string, v: unknown) => { store.set(k, v); },
      },
      modesty: {
        status: async () => ({ active: true, ready: true }),
      },
    },
  });
  return {
    window,
    store,
    cleanup: () => {
      for (const [key, val] of saved) {
        Object.defineProperty(globalThis, key, { configurable: true, writable: true, value: val });
      }
    },
  };
}

describe('PdfModestyNoticeModal & PDF default-off flow (KEY-685)', () => {
  for (const lang of ['en', 'ar'] as const) {
    it(`starts OFF for an English PDF, shows calm notice each time it is turned ON, and dismisses with Got it (${lang})`, async () => {
      const { window, cleanup } = await setupDom(lang);
      try {
        let workspace!: ReturnType<typeof useWorkspace>;
        const book = { id: `pdf-en-${lang}`, title: 'Why lyrics last', language: 'en', digitalFormat: 'PDF' };

        function Harness() {
          workspace = useWorkspace();
          const bookModesty = useBookModesty(book);
          const [showNotice, setShowNotice] = useState(false);
          return createElement(
            'div',
            null,
            createElement(
              'button',
              {
                type: 'button',
                'data-toggle-modesty': '1',
                'data-modesty-on': String(bookModesty.on),
                onClick: () => {
                  const nextOn = bookModesty.toggle();
                  setShowNotice(nextOn);
                },
              },
              bookModesty.on ? 'off' : 'on',
            ),
            createElement(PdfModestyNoticeModal, {
              open: showNotice,
              onClose: () => setShowNotice(false),
            }),
          );
        }

        const root = createRoot(window.document.getElementById('root')!);
        await act(async () => {
          root.render(createElement(WorkspaceProvider, null, createElement(Harness)));
        });
        if (lang === 'en' && workspace.lang !== 'en') {
          await act(async () => workspace.toggleLanguage());
        } else if (lang === 'ar' && workspace.lang !== 'ar') {
          await act(async () => workspace.toggleLanguage());
        }
        await act(async () => { await new Promise(r => setTimeout(r, 40)); });

        const toggleBtn = window.document.querySelector('[data-toggle-modesty]') as HTMLButtonElement;
        assert.equal(toggleBtn.getAttribute('data-modesty-on'), 'false', 'English PDF starts OFF by default');
        assert.equal(window.document.querySelector('[data-pdf-modesty-notice]'), null, 'notice hidden initially');

        // Turn ON from menu -> notice appears
        await act(async () => { toggleBtn.click(); });
        assert.equal(toggleBtn.getAttribute('data-modesty-on'), 'true', 'filter turns ON');
        const notice = window.document.querySelector('[data-pdf-modesty-notice]');
        assert.ok(notice, 'notice appears on turning ON');
        assert.equal(notice.getAttribute('dir'), lang === 'ar' ? 'rtl' : 'ltr');
        const text = window.document.body.textContent || '';
        assert.ok(text.includes(translations[lang].readerModestyPdfNoticeTitle), 'includes title');
        assert.ok(text.includes(translations[lang].readerModestyPdfNoticeBody), 'includes experimental warning');
        assert.ok(text.includes(translations[lang].readerModestyPdfNoticeTip), 'includes Alt+click tip');

        // Dismiss with Got it
        const dismiss = window.document.querySelector('[data-pdf-modesty-notice-dismiss]') as HTMLButtonElement;
        assert.ok(dismiss, 'Got it button renders');
        assert.equal(dismiss.textContent?.trim(), translations[lang].readerModestyPdfNoticeGotIt);
        await act(async () => { dismiss.click(); });
        assert.equal(window.document.querySelector('[data-pdf-modesty-notice]'), null, 'Got it closes notice');

        // Turn OFF -> no notice
        await act(async () => { toggleBtn.click(); });
        assert.equal(toggleBtn.getAttribute('data-modesty-on'), 'false', 'filter turns OFF');
        assert.equal(window.document.querySelector('[data-pdf-modesty-notice]'), null, 'no notice on turning OFF');

        // Turn ON again -> notice appears again
        await act(async () => { toggleBtn.click(); });
        assert.equal(toggleBtn.getAttribute('data-modesty-on'), 'true', 'filter turns ON again');
        assert.ok(window.document.querySelector('[data-pdf-modesty-notice]'), 'notice shows each time turned ON');

        await act(async () => { root.unmount(); });
      } finally {
        cleanup();
      }
    });
  }
});
