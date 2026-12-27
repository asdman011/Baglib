import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import React, { act, createElement } from 'react';
import { createRoot } from 'react-dom/client';
import { parseHTML } from 'linkedom';
import { WorkspaceProvider, useWorkspace } from '../../src/renderer/components/context/WorkspaceContext';
import { LibraryMoreMenu } from '../../src/renderer/components/library/LibraryMoreMenu';
import { OnlineLibraryHub } from '../../src/renderer/components/library/OnlineLibraryHub';
import { translations } from '../../src/renderer/translations';

for (const language of ['ar', 'en'] as const) {
  test(`KEY-745: LibraryMoreMenu Add group and OnlineLibraryHub without RSS in ${language}`, async () => {
    const { window } = parseHTML('<html><body><div id="root"></div></body></html>');
    const previous = new Map(['window', 'document', 'React', 'IS_REACT_ACT_ENVIRONMENT'].map(key => [key, Object.getOwnPropertyDescriptor(globalThis, key)]));
    for (const [key, value] of Object.entries({ window, document: window.document, React, IS_REACT_ACT_ENVIRONMENT: true })) {
      Object.defineProperty(globalThis, key, { configurable: true, writable: true, value });
    }
    Object.defineProperty(window, 'electronAPI', {
      configurable: true,
      value: {
        getAllBooks: async () => [],
        getAllNotes: async () => [],
        getCategoryTree: async () => [],
        addons: {
          list: async () => [
            { id: 'webClipper', enabled: true },
            { id: 'bookScanner', enabled: true },
            { id: 'pdfTools', enabled: true },
          ],
        },
      },
    });
    let workspace!: ReturnType<typeof useWorkspace>;
    function Harness() { workspace = useWorkspace(); return null; }
    const root = createRoot(window.document.getElementById('root')!);
    const noop = () => {};
    try {
      await act(async () =>
        root.render(
          createElement(
            WorkspaceProvider,
            null,
            createElement(Harness),
            createElement(LibraryMoreMenu, {
              onAddNewBook: noop,
              onNewSeries: noop,
              onImport: noop,
              onOpenScanner: noop,
              onOpenWebClipper: noop,
              onOpenPdfTools: noop,
              onOpenStorageManager: noop,
              onOpenAudit: noop,
              onOpenTrash: noop,
              onOpenStats: noop,
              onOpenSecurity: noop,
              onOpenCloudSync: noop,
              onOpenOpds: noop,
            })
          )
        )
      );
      if (language === 'en') await act(async () => workspace.toggleLanguage());

      // Open the toolbar More menu
      await act(async () => {
        window.document.querySelector<HTMLButtonElement>('[data-library-dialog="more-menu"]')!.click();
      });

      // The other ways to add are in a submenu (KEY-820).
      await act(async () => { window.document.querySelector<HTMLButtonElement>('[data-menu-action="add"]')!.click(); });
      const menuLabels = [...window.document.querySelectorAll<HTMLElement>('[role="menuitem"]')].map(el => el.textContent?.trim() ?? '');
      // Kept Add items
      assert.ok(menuLabels.includes(translations[language].addBook), 'Add material must be present');
      assert.ok(menuLabels.includes(translations[language].seriesNew), 'New series must be present');
      assert.ok(menuLabels.includes(translations[language].addWithOptions), 'Import with options must be present');
      // Removed Add items
      assert.equal(menuLabels.includes(translations[language].importWizardTitle), false, 'Import wizard must be removed');
      assert.equal(menuLabels.includes(translations[language].openLibraryHubBtn), false, 'Online libraries must be removed from toolbar More menu');

      // OnlineLibraryHub renders without any RSS / Inoreader tab
      await act(async () =>
        root.render(
          createElement(
            WorkspaceProvider,
            null,
            createElement(Harness),
            createElement(OnlineLibraryHub, { isOpen: true, onClose: noop, onImportBook: noop })
          )
        )
      );
      if (language === 'en') await act(async () => workspace.toggleLanguage());

      const sourceTabs = [...window.document.querySelectorAll<HTMLElement>('[data-online-source]')].map(el => el.getAttribute('data-online-source'));
      assert.deepEqual(sourceTabs, ['LibGen', 'AnnasArchive', 'Shamela', 'Noor Library']);
      assert.equal(sourceTabs.includes('Inoreader'), false);
    } finally {
      await act(async () => root.unmount());
      for (const [key, descriptor] of previous) {
        if (descriptor) Object.defineProperty(globalThis, key, descriptor);
        else Reflect.deleteProperty(globalThis, key);
      }
    }
  });
}

test('KEY-745: OnlineLibraryHub no longer imports RssFeedsPanel while RssFeedsPanel file remains intact', () => {
  const hubSrc = fs.readFileSync('src/renderer/components/library/OnlineLibraryHub.tsx', 'utf8');
  assert.equal(hubSrc.includes('RssFeedsPanel'), false);
  assert.equal(fs.existsSync('src/renderer/components/library/RssFeedsPanel.tsx'), true);
});
