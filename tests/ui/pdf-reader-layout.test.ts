import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import React, { act, createElement } from 'react';
import { createRoot } from 'react-dom/client';
import { parseHTML } from 'linkedom';
import { WorkspaceProvider } from '../../src/renderer/components/context/WorkspaceContext';
import { ReaderHeader } from '../../src/renderer/components/reader/ReaderHeader';
import { translations } from '../../src/renderer/translations';

for (const language of ['ar', 'en'] as const) {
  test(`ReaderHeader organizes controls, prev/next navigation, and grouped overflow in ${language}`, async () => {
    const { window } = parseHTML('<html><body><div role="region"><div id="root"></div></div></body></html>');
    window.HTMLElement.prototype.focus = function () {
      Object.defineProperty(window.document, 'activeElement', { configurable: true, value: this });
    };
    window.HTMLElement.prototype.getBoundingClientRect = () => ({
      x: 20, y: 10, left: 20, right: 320, top: 10, bottom: 54, width: 300, height: 44, toJSON() {},
    });
    window.HTMLElement.prototype.getClientRects = () =>
      [{ left: 20, top: 10, right: 320, bottom: 54, width: 300, height: 44 }] as unknown as DOMRectList;
    Object.assign(window, { innerWidth: 1200, innerHeight: 800 });

    const globals = {
      window,
      document: window.document,
      HTMLElement: window.HTMLElement,
      Element: window.Element,
      Node: window.Node,
      CustomEvent: window.CustomEvent,
      Event: window.Event,
      IS_REACT_ACT_ENVIRONMENT: true,
      ResizeObserver: class { observe() {} disconnect() {} },
    };
    const previous = new Map(Object.keys(globals).map((k) => [k, Object.getOwnPropertyDescriptor(globalThis, k)]));
    for (const [k, v] of Object.entries(globals)) {
      Object.defineProperty(globalThis, k, { configurable: true, writable: true, value: v });
    }
    Object.defineProperty(window, 'electronAPI', {
      configurable: true,
      value: { getAllBooks: async () => [], getAllNotes: async () => [], getCategoryTree: async () => [] },
    });

    const pages: number[] = [];
    const t = (key: keyof typeof translations.en) => translations[language][key];
    const root = createRoot(window.document.getElementById('root')!);

    try {
      await act(async () => {
        root.render(
          createElement(
            WorkspaceProvider,
            { key: language },
            createElement(ReaderHeader, {
              title: 'الرسالة',
              author: 'الشافعي',
              format: 'PDF',
              dir: language === 'ar' ? 'rtl' : 'ltr',
              page: 5,
              total: 40,
              onPage: (next) => pages.push(next),
              viewMode: 'single',
              onViewMode: () => {},
              zoom: 100,
              onZoom: () => {},
              fitMode: 'page',
              onFitMode: () => {},
              onClose: () => {},
              onPanel: () => {},
              onSearch: () => {},
              onTools: () => {},
              overflowItems: [
                {
                  id: 'menu-navigate',
                  label: t('readerMenuNavigate'),
                  children: [{ label: t('pdfNavFirst'), onClick: () => {} }],
                },
                {
                  id: 'menu-document',
                  label: t('readerMenuDocument'),
                  children: [{ label: t('exportPdfMenu'), onClick: () => {} }],
                },
              ],
              t,
            }),
          ),
        );
      });

      const prevBtn = window.document.querySelector<HTMLButtonElement>(`button[aria-label="${t('pdfNavPrevious')}"]`)!;
      const nextBtn = window.document.querySelector<HTMLButtonElement>(`button[aria-label="${t('pdfNavNext')}"]`)!;
      assert.ok(prevBtn, 'Previous page button is rendered');
      assert.ok(nextBtn, 'Next page button is rendered');

      await act(async () => { prevBtn.click(); });
      await act(async () => { nextBtn.click(); });
      assert.deepEqual(pages, [4, 6]);

      // Open overflow menu and verify options are grouped into submenus rather than a flat wall of items
      const moreBtn = window.document.querySelector<HTMLButtonElement>('[data-pdf-header-more]')!;
      await act(async () => { moreBtn.click(); });

      const menuItems = Array.from(window.document.querySelectorAll<HTMLElement>('[role="menu"] [role="menuitem"]'));
      const labels = menuItems.map((el) => el.textContent?.trim() || '');
      assert.ok(labels.some((text) => text.includes(t('readerMenuView'))), 'View & layout group present');
      assert.ok(labels.some((text) => text.includes(t('readerMenuNavigate'))), 'Navigate group present');
      assert.ok(labels.some((text) => text.includes(t('readerMenuDocument'))), 'Document & PDF tools group present');
      assert.ok(menuItems.length <= 5, `Top-level overflow menu should be compact (got ${menuItems.length})`);
    } finally {
      await act(async () => root.unmount());
      for (const [k, d] of previous) {
        if (d) Object.defineProperty(globalThis, k, d);
        else Reflect.deleteProperty(globalThis, k);
      }
    }
  });
}

test('high-quality PDF raster worker gracefully scales oversized bitmaps instead of throwing raster-size-limit', () => {
  const workerSrc = fs.readFileSync(path.resolve('assets/pdf-raster-worker.ts'), 'utf8');
  assert.equal(workerSrc.includes('raster-size-limit'), false);
  assert.equal(workerSrc.includes('effectiveDpr'), true);
  assert.equal(workerSrc.includes('useSystemFonts: true'), true);
});
